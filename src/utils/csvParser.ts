import Papa from 'papaparse';
import { differenceInCalendarDays, isValid, parse, parseISO } from 'date-fns';
import {
  Bank,
  CategoryRule,
  CSVColumnMapping,
  ImportedTransaction,
  PotentialDuplicate,
  Transaction,
} from '@/types/finance';
import { createId } from '@/lib/ids';
import { createMatcher } from './categoryMatcher';

/**
 * CSV import pipeline (pure — unit-tested with fixtures in `src/test/fixtures`):
 *
 *   text ─▶ readCsvHeaders ─▶ getBankColumnMapping / detectColumns ─▶ CSVColumnMapping
 *   text + mapping ─▶ parseCsvText ─▶ ImportedTransaction[] (+ skipped row count)
 *   imported ─▶ findPotentialDuplicates (user resolves) ─▶ buildTransactions ─▶ Transaction[]
 *
 * Column references in a mapping are header names, or stringified 0-based
 * column indices ("0", "1", …) for headerless files (e.g. CBA exports).
 */

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

/**
 * Date formats grouped by family. A whole file is parsed with ONE family, so an
 * ambiguous "01/02/2025" can't be read as 1 Feb on one row and 2 Jan on another.
 * Families are tried in order: day-first (Australian banks) wins ties.
 */
const DATE_FORMAT_FAMILIES: { name: string; formats: string[] }[] = [
  {
    name: 'day-first',
    formats: [
      'dd/MM/yyyy', 'd/M/yyyy', 'dd-MM-yyyy', 'd-M-yyyy', 'dd.MM.yyyy',
      'dd MMM yyyy', 'd MMM yyyy', 'dd-MMM-yyyy', 'd-MMM-yyyy', 'dd/MM/yy', 'd/M/yy', 'dd-MM-yy',
    ],
  },
  { name: 'iso', formats: ['yyyy-MM-dd', 'yyyy/MM/dd', 'yyyyMMdd'] },
  { name: 'month-first', formats: ['MM/dd/yyyy', 'M/d/yyyy', 'MM-dd-yyyy', 'MMM d, yyyy', 'MM/dd/yy', 'M/d/yy'] },
];

const MIN_YEAR = 1970;
const MAX_YEAR = 2100;

function tryParse(value: string, formats: string[], referenceDate: Date): Date | null {
  // Also try without a trailing time component ("31/01/2025 10:23", "2025-01-31T10:23").
  const candidates = [value];
  const datePart = value.split(/[T ](?=\d{1,2}:)/)[0];
  if (datePart !== value) candidates.push(datePart);
  for (const candidate of candidates) {
    for (const fmt of formats) {
      const d = parse(candidate, fmt, referenceDate);
      if (isValid(d) && d.getFullYear() >= MIN_YEAR && d.getFullYear() <= MAX_YEAR) return d;
    }
  }
  return null;
}

/**
 * Pick the date-format family that parses every value (or, failing that, the
 * most values). Returns the formats to use for the whole file.
 */
export function detectDateFormats(values: string[], referenceDate: Date = new Date()): string[] {
  const sample = values.map(v => v.trim()).filter(Boolean);
  let best = DATE_FORMAT_FAMILIES[0].formats;
  let bestCount = -1;
  for (const family of DATE_FORMAT_FAMILIES) {
    const count = sample.filter(v => tryParse(v, family.formats, referenceDate)).length;
    if (count === sample.length) return family.formats;
    if (count > bestCount) {
      best = family.formats;
      bestCount = count;
    }
  }
  return best;
}

/**
 * Parse a bank date string to the stored ISO form (local midnight → UTC instant).
 * Returns null when unparseable. `formats` defaults to day-first.
 */
export function parseDate(
  value: string,
  formats: string[] = DATE_FORMAT_FAMILIES[0].formats,
  referenceDate: Date = new Date(),
): string | null {
  const d = tryParse(value.trim(), formats, referenceDate);
  return d ? d.toISOString() : null;
}

// ---------------------------------------------------------------------------
// Amounts
// ---------------------------------------------------------------------------

/**
 * Parse a money string. Handles "$1,234.56", "-5.26", "+212.62", "(5.26)"
 * (accounting negative), "5.26-", "5.26 DR" / "5.26 CR", and Unicode minus.
 * Returns null for empty or non-numeric input — never silently 0.
 */
export function parseAmount(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  let s = String(raw).trim().replace(/[−‒–—]/g, '-');
  if (!s) return null;

  let negative = false;
  const parens = /^\((.*)\)$/.exec(s);
  if (parens) {
    negative = true;
    s = parens[1];
  }
  const suffix = /\s*(CR|DR)\.?$/i.exec(s);
  if (suffix) {
    if (suffix[1].toUpperCase() === 'DR') negative = true;
    s = s.slice(0, suffix.index);
  }
  if (s.includes('-')) negative = true;

  const digits = s.replace(/[^0-9.]/g, '');
  if (!/\d/.test(digits) || (digits.match(/\./g)?.length ?? 0) > 1) return null;
  const n = parseFloat(digits);
  if (!Number.isFinite(n)) return null;
  return negative && n !== 0 ? -n : n;
}

// ---------------------------------------------------------------------------
// Headers & column mapping
// ---------------------------------------------------------------------------

/** The first row of a CSV, parsed properly (quoted fields may contain commas). */
export function readCsvHeaders(text: string): string[] {
  // Papa's `preview` counts blank rows before `skipEmptyLines` drops them, so strip leading blank lines (and a BOM) first.
  const trimmed = text.replace(/^\uFEFF?(?:[ \t]*\r?\n)+/, '');
  const result = Papa.parse<string[]>(trimmed, { preview: 1, skipEmptyLines: 'greedy' });
  return (result.data[0] ?? []).map(h => String(h ?? '').trim());
}

/** True when the first row looks like data rather than headers (its first cell is a date). */
export function looksHeaderless(firstRow: string[]): boolean {
  const first = firstRow[0]?.trim() ?? '';
  return !!first && DATE_FORMAT_FAMILIES.some(f => tryParse(first, f.formats, new Date()) !== null);
}

type Matcher = { exact?: string[]; contains?: string[]; words?: string[]; exclude?: string[] };

/**
 * Index of the best header for a matcher, skipping already-used columns.
 * Priority: exact name, then substring, then whole word.
 */
function findHeader(headers: string[], m: Matcher, used: Set<number> = new Set()): number {
  const norm = headers.map(h => h.trim().toLowerCase());
  const allowed = (i: number) => !used.has(i) && !(m.exclude ?? []).some(x => norm[i].includes(x));
  const pick = (test: (h: string) => boolean) => norm.findIndex((h, i) => allowed(i) && test(h));
  let i = m.exact ? pick(h => m.exact!.includes(h)) : -1;
  if (i === -1 && m.contains) i = pick(h => m.contains!.some(k => h.includes(k)));
  if (i === -1 && m.words) i = pick(h => m.words!.some(w => new RegExp(`\\b${w}\\b`).test(h)));
  return i;
}

const DATE_MATCHER: Matcher = {
  exact: ['date', 'transaction date', 'posted date', 'posting date', 'value date', 'effective date'],
  contains: ['date'],
};
const DESCRIPTION_MATCHER: Matcher = {
  exact: ['description', 'narration', 'narrative', 'details', 'transaction details', 'memo', 'payee'],
  contains: ['description', 'narration', 'narrative', 'details', 'merchant', 'payee', 'memo'],
};
const AMOUNT_MATCHER: Matcher = {
  exact: ['amount', 'transaction amount', 'value', 'amount (aud)'],
  contains: ['amount'],
  // "Debit Amount"/"Credit Amount" are one-sided columns, not a signed amount.
  exclude: ['balance', 'date', 'debit', 'credit', 'withdrawal', 'deposit'],
};
const DEBIT_MATCHER: Matcher = {
  exact: ['debit', 'debits', 'withdrawal', 'withdrawals', 'debit amount', 'money out', 'paid out'],
  contains: ['debit', 'withdrawal'],
  words: ['out'],
  exclude: ['balance', 'date'],
};
const CREDIT_MATCHER: Matcher = {
  exact: ['credit', 'credits', 'deposit', 'deposits', 'credit amount', 'money in', 'paid in'],
  contains: ['credit', 'deposit'],
  words: ['in'],
  exclude: ['balance', 'date'],
};
const BALANCE_MATCHER: Matcher = { exact: ['balance', 'running balance'], contains: ['balance'] };

/** Auto-detect a column mapping from header names (the "Other bank" path). */
export function detectColumns(headers: string[]): CSVColumnMapping {
  const used = new Set<number>();
  const take = (m: Matcher): string | null => {
    const i = findHeader(headers, m, used);
    if (i === -1) return null;
    used.add(i);
    return headers[i];
  };
  const dateColumn = take(DATE_MATCHER);
  const descriptionColumn = take(DESCRIPTION_MATCHER);
  const balanceColumn = take(BALANCE_MATCHER);
  const amountColumn = take(AMOUNT_MATCHER);
  // Debit/credit are only needed when there's no single signed amount column.
  const debitColumn = amountColumn ? null : take(DEBIT_MATCHER);
  const creditColumn = amountColumn ? null : take(CREDIT_MATCHER);
  return { dateColumn, descriptionColumn, amountColumn, debitColumn, creditColumn, balanceColumn };
}

/** A mapping is usable when it has a date, a description and at least one amount source. */
export function isMappingUsable(mapping: CSVColumnMapping | null): mapping is CSVColumnMapping {
  return (
    !!mapping &&
    !!mapping.dateColumn &&
    !!mapping.descriptionColumn &&
    !!(mapping.amountColumn || mapping.debitColumn || mapping.creditColumn)
  );
}

const CBA_HEADERLESS: CSVColumnMapping = {
  // CBA everyday/savings export: Date, Amount (signed), Description, Balance — no header row.
  dateColumn: '0',
  amountColumn: '1',
  descriptionColumn: '2',
  balanceColumn: '3',
  debitColumn: null,
  creditColumn: null,
};

/**
 * Column mapping for a known bank format. `headers` is the file's first row
 * (which is data, not headers, for headerless exports). Returns null when the
 * file doesn't match the bank's format.
 */
export function getBankColumnMapping(bankId: Bank, headers: string[]): CSVColumnMapping | null {
  switch (bankId) {
    case 'CBA': {
      if (headers.length === 0 || looksHeaderless(headers)) return CBA_HEADERLESS;
      const mapping = detectColumns(headers);
      return mapping.dateColumn && mapping.descriptionColumn && mapping.amountColumn ? mapping : CBA_HEADERLESS;
    }
    case 'CBA_CC':
    // CBA credit card: BSB Number, Account Number, Transaction Date, Narration, Cheque Number, Debit, Credit, Balance, Transaction Type
    // falls through — same shape as St.George
    case 'STGEORGE': {
      // Date, Description, Debit, Credit, Balance
      const used = new Set<number>();
      const take = (m: Matcher): string | null => {
        const i = findHeader(headers, m, used);
        if (i === -1) return null;
        used.add(i);
        return headers[i];
      };
      const mapping: CSVColumnMapping = {
        dateColumn: take(DATE_MATCHER),
        descriptionColumn: take(DESCRIPTION_MATCHER),
        balanceColumn: take(BALANCE_MATCHER),
        debitColumn: take({ ...DEBIT_MATCHER, words: undefined }),
        creditColumn: take({ ...CREDIT_MATCHER, words: undefined }),
        amountColumn: null,
      };
      return isMappingUsable(mapping) ? mapping : null;
    }
    case 'OTHER':
    default:
      return detectColumns(headers);
  }
}

// ---------------------------------------------------------------------------
// Parsing rows
// ---------------------------------------------------------------------------

export interface ParseResult {
  transactions: ImportedTransaction[];
  /** Data rows that couldn't be read (no/invalid date, no amount). */
  skippedRows: number;
}

function isIndexMapping(mapping: CSVColumnMapping): boolean {
  return !!mapping.dateColumn && /^\d+$/.test(mapping.dateColumn);
}

/** Parse CSV text with a column mapping. Pure and synchronous. */
export function parseCsvText(text: string, mapping: CSVColumnMapping, referenceDate: Date = new Date()): ParseResult {
  const rows = Papa.parse<string[]>(text, { skipEmptyLines: 'greedy' }).data;
  if (rows.length === 0) return { transactions: [], skippedRows: 0 };

  const byIndex = isIndexMapping(mapping);
  const headers = byIndex ? [] : rows[0].map(h => String(h ?? '').trim());
  const dataRows = byIndex ? rows : rows.slice(1);

  const col = (ref: string | null): number => {
    if (!ref) return -1;
    if (byIndex) return /^\d+$/.test(ref) ? Number(ref) : -1;
    return headers.indexOf(ref.trim());
  };
  const dateIdx = col(mapping.dateColumn);
  const descIdx = col(mapping.descriptionColumn);
  const amountIdx = col(mapping.amountColumn);
  const debitIdx = col(mapping.debitColumn);
  const creditIdx = col(mapping.creditColumn);

  const cell = (row: string[], i: number): string => (i >= 0 ? String(row[i] ?? '').trim() : '');
  const dateFormats = detectDateFormats(dataRows.map(r => cell(r, dateIdx)), referenceDate);

  const transactions: ImportedTransaction[] = [];
  let skippedRows = 0;

  for (const row of dataRows) {
    const date = parseDate(cell(row, dateIdx), dateFormats, referenceDate);
    if (!date) {
      skippedRows++;
      continue;
    }

    let amount: number | null;
    if (amountIdx >= 0) {
      amount = parseAmount(cell(row, amountIdx));
    } else {
      const debit = parseAmount(cell(row, debitIdx));
      const credit = parseAmount(cell(row, creditIdx));
      amount = debit === null && credit === null ? null : Math.abs(credit ?? 0) - Math.abs(debit ?? 0);
    }
    if (amount === null || !Number.isFinite(amount)) {
      skippedRows++;
      continue;
    }

    const rawData: Record<string, string> = {};
    row.forEach((value, i) => {
      rawData[byIndex ? String(i) : headers[i] || String(i)] = String(value ?? '');
    });

    transactions.push({
      date,
      description: cell(row, descIdx) || 'Unknown',
      amount: Math.round(amount * 100) / 100,
      rawData,
    });
  }

  return { transactions, skippedRows };
}

/** Read a File and parse it. */
export async function parseCSV(file: File, mapping: CSVColumnMapping): Promise<ParseResult> {
  return parseCsvText(await file.text(), mapping);
}

/** Accept by extension or MIME type: Windows reports CSVs as `application/vnd.ms-excel` or "". */
export function isCsvFile(file: Pick<File, 'name' | 'type'>): boolean {
  return /\.csv$/i.test(file.name) || file.type === 'text/csv' || file.type === 'application/csv';
}

// ---------------------------------------------------------------------------
// Duplicates
// ---------------------------------------------------------------------------

const toCents = (amount: number) => Math.round(amount * 100);

/**
 * Potential duplicates of already-stored transactions: same account, same
 * amount (to the cent), date within ±1 calendar day. Each existing transaction
 * can be claimed by at most one imported row, so two identical coffees on the
 * same day only flag one duplicate if only one is already stored. The closest
 * date wins, then an identical description.
 */
export function findPotentialDuplicates(
  existingTransactions: Transaction[],
  newTransactions: ImportedTransaction[],
  accountId: string,
): PotentialDuplicate[] {
  const byAmount = new Map<number, Transaction[]>();
  for (const t of existingTransactions) {
    if (t.accountId !== accountId) continue;
    const key = toCents(t.amount);
    const list = byAmount.get(key);
    if (list) list.push(t);
    else byAmount.set(key, [t]);
  }

  const claimed = new Set<string>();
  const out: PotentialDuplicate[] = [];

  newTransactions.forEach((newTxn, index) => {
    const candidates = byAmount.get(toCents(newTxn.amount));
    if (!candidates) return;
    const newDate = parseISO(newTxn.date);
    let best: Transaction | null = null;
    let bestScore = Infinity;
    for (const existing of candidates) {
      if (claimed.has(existing.id)) continue;
      const days = Math.abs(differenceInCalendarDays(newDate, parseISO(existing.date)));
      if (days > 1) continue;
      const score = days * 2 + (existing.description === newTxn.description ? 0 : 1);
      if (score < bestScore) {
        best = existing;
        bestScore = score;
      }
    }
    if (best) {
      claimed.add(best.id);
      out.push({ existingTransaction: best, newTransaction: newTxn, newTransactionIndex: index });
    }
  });

  return out;
}

// ---------------------------------------------------------------------------
// Building transactions
// ---------------------------------------------------------------------------

export interface BuildTransactionsOptions {
  accountId: string;
  currency: string;
  rules: CategoryRule[];
  /** Indices into `imported` to leave out (merged or "keep existing" duplicates). */
  skipIndices?: Set<number>;
}

/** Turn parsed rows into stored transactions, auto-categorised by the rules. */
export function buildTransactions(
  imported: ImportedTransaction[],
  { accountId, currency, rules, skipIndices }: BuildTransactionsOptions,
): Transaction[] {
  const match = createMatcher(rules);
  const out: Transaction[] = [];
  imported.forEach((row, i) => {
    if (skipIndices?.has(i)) return;
    out.push({
      id: createId('txn'),
      date: row.date,
      description: row.description,
      amount: row.amount,
      currency,
      accountId,
      categoryId: match(row.description, row.amount),
      isManualEntry: false,
      originalData: row.rawData,
    });
  });
  return out;
}

// ---------------------------------------------------------------------------
// Applying duplicate decisions
// ---------------------------------------------------------------------------

export type DuplicateDecision = 'merge' | 'keep' | 'add';

export interface ImportPlan {
  /** Imported row indices NOT to add as new transactions. */
  skipIndices: Set<number>;
  /** Existing transactions to update from their CSV twin. */
  merges: { id: string; csvData: { date: string; description: string } }[];
  keptCount: number;
}

/**
 * Turn the user's per-duplicate decisions (parallel to `duplicates`) into an
 * import plan. Undecided duplicates default to "keep existing" — the safe
 * choice that never creates a double entry.
 */
export function planImport(duplicates: PotentialDuplicate[], decisions: DuplicateDecision[]): ImportPlan {
  const skipIndices = new Set<number>();
  const merges: ImportPlan['merges'] = [];
  let keptCount = 0;
  duplicates.forEach((dup, i) => {
    const decision = decisions[i] ?? 'keep';
    if (decision === 'add') return;
    skipIndices.add(dup.newTransactionIndex);
    if (decision === 'merge') {
      merges.push({
        id: dup.existingTransaction.id,
        csvData: { date: dup.newTransaction.date, description: dup.newTransaction.description },
      });
    } else {
      keptCount++;
    }
  });
  return { skipIndices, merges, keptCount };
}
