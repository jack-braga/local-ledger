import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CSVColumnMapping, ImportedTransaction } from '@/types/finance';
import { toDateInputValue } from '@/lib/dates';
import { isoDate, makeRule, makeTransaction } from '@/test/factories';
import {
  buildTransactions,
  detectColumns,
  detectDateFormats,
  findPotentialDuplicates,
  getBankColumnMapping,
  isCsvFile,
  isMappingUsable,
  looksHeaderless,
  parseAmount,
  parseCsvText,
  parseDate,
  planImport,
  readCsvHeaders,
} from './csvParser';

/** Fixed "today" for 2-digit-year resolution; parsing must never depend on the real clock. */
const REF = new Date(2026, 1, 10);

const fixture = (name: string) => readFileSync(new URL(`../test/fixtures/${name}`, import.meta.url), 'utf8');

/** Civil day, amount and description of parsed rows: the user-visible outcome. */
const summarise = (txns: ImportedTransaction[]) =>
  txns.map(t => [toDateInputValue(t.date), t.amount, t.description] as const);

const mapping = (overrides: Partial<CSVColumnMapping>): CSVColumnMapping => ({
  dateColumn: null,
  descriptionColumn: null,
  amountColumn: null,
  debitColumn: null,
  creditColumn: null,
  balanceColumn: null,
  ...overrides,
});

const imported = (day: string, amount: number, description = 'X'): ImportedTransaction => ({
  date: isoDate(day),
  description,
  amount,
  rawData: {},
});

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

describe('parseDate', () => {
  it.each([
    ['31/01/2025', '2025-01-31'],
    ['1/2/2025', '2025-02-01'],
    ['31-01-2025', '2025-01-31'],
    ['31.01.2025', '2025-01-31'],
    ['31 Jan 2025', '2025-01-31'],
    ['31-Jan-2025', '2025-01-31'],
    ['  31/01/2025  ', '2025-01-31'],
  ])('day-first %j → %s (local midnight)', (value, ymd) => {
    expect(parseDate(value, undefined, REF)).toBe(isoDate(ymd));
  });

  it.each([
    ['31/01/25', '2025-01-31'],
    ['1/2/25', '2025-02-01'],
    ['31-01-25', '2025-01-31'],
    ['31/01/99', '1999-01-31'],
  ])('resolves 2-digit year %j → %s (never year 0025)', (value, ymd) => {
    const iso = parseDate(value, undefined, REF);
    expect(iso).toBe(isoDate(ymd));
    expect(new Date(iso!).getFullYear()).toBeGreaterThanOrEqual(1970);
  });

  it.each([
    ['31/01/2025 10:23', '2025-01-31'],
    ['31/01/2025 9:05:59', '2025-01-31'],
    ['31-Jan-2025 14:05', '2025-01-31'],
  ])('ignores a trailing time: %j → %s', (value, ymd) => {
    expect(parseDate(value, undefined, REF)).toBe(isoDate(ymd));
  });

  it('ignores a trailing ISO time with the iso formats', () => {
    const iso = detectDateFormats(['2025-01-31']);
    expect(parseDate('2025-01-31T10:23:00', iso, REF)).toBe(isoDate('2025-01-31'));
    expect(parseDate('2025-01-31 23:59', iso, REF)).toBe(isoDate('2025-01-31'));
  });

  it.each(['', 'Closing balance', '32/01/2025', '29/02/2025', '00/01/2025', '31/13/2025', '31/01/1900'])(
    'returns null for %j',
    value => {
      expect(parseDate(value, undefined, REF)).toBeNull();
    },
  );

  it('round-trips through toDateInputValue to the same civil day the CSV showed', () => {
    expect(toDateInputValue(parseDate('31/01/2025', undefined, REF))).toBe('2025-01-31');
  });
});

describe('detectDateFormats', () => {
  const parseAll = (values: string[]) => {
    const formats = detectDateFormats(values, REF);
    return values.map(v => toDateInputValue(parseDate(v, formats, REF)));
  };

  it('reads a whole file month-first when any day is > 12', () => {
    expect(parseAll(['01/05/2025', '01/31/2025', '02/03/2025'])).toEqual(['2025-01-05', '2025-01-31', '2025-02-03']);
  });

  it('reads an ambiguous file (all days ≤ 12) day-first, consistently', () => {
    expect(parseAll(['01/02/2025', '03/04/2025', '12/11/2025'])).toEqual(['2025-02-01', '2025-04-03', '2025-11-12']);
  });

  it('reads day-first when any day is > 12 in the first position', () => {
    expect(parseAll(['01/02/2025', '13/02/2025'])).toEqual(['2025-02-01', '2025-02-13']);
  });

  it('detects ISO dates', () => {
    expect(parseAll(['2025-01-31', '2025-02-01'])).toEqual(['2025-01-31', '2025-02-01']);
  });

  it('picks the family that parses the most values when none parses all (junk rows)', () => {
    expect(parseAll(['01/31/2025', '02/28/2025', 'Total'])).toEqual(['2025-01-31', '2025-02-28', '']);
  });

  it('ignores blank values and defaults to day-first for an empty sample', () => {
    expect(parseAll(['', '  ', '01/31/2025'])).toEqual(['', '', '2025-01-31']);
    expect(detectDateFormats([], REF)).toContain('dd/MM/yyyy');
  });
});

// ---------------------------------------------------------------------------
// Amounts
// ---------------------------------------------------------------------------

describe('parseAmount', () => {
  it.each([
    ['$1,234.56', 1234.56],
    ['-5.26', -5.26],
    ['+212.62', 212.62],
    ['(5.26)', -5.26],
    ['($1,234.56)', -1234.56],
    ['5.26-', -5.26],
    ['5.26 DR', -5.26],
    ['5.26DR', -5.26],
    ['5.26 dr.', -5.26],
    ['5.26 CR', 5.26],
    ['5.26 cr', 5.26],
    ['−5.26', -5.26], // U+2212 minus sign
    ['–5.26', -5.26], // en dash
    ['-$1,234.56', -1234.56],
    ['  42  ', 42],
    ['AUD 12.50', 12.5],
    ['.5', 0.5],
    ['1050', 1050],
  ])('%j → %s', (raw, expected) => {
    expect(parseAmount(raw)).toBe(expected);
  });

  it.each([['', null], ['   ', null], ['abc', null], ['1.2.3', null], ['$', null], ['-', null], ['.', null], [null, null], [undefined, null]])(
    '%j → null (never silently 0)',
    (raw, expected) => {
      expect(parseAmount(raw)).toBe(expected);
    },
  );

  it.each(['0', '-0', '0.00', '-0.00', '(0.00)', '0.00 DR'])('%j → 0, not -0', raw => {
    expect(Object.is(parseAmount(raw), 0)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Headers & column mapping
// ---------------------------------------------------------------------------

describe('readCsvHeaders', () => {
  it('parses quoted headers containing commas and trims whitespace', () => {
    expect(readCsvHeaders('"Date"," Description, long ",Amount\n31/01/2025,x,1\n')).toEqual([
      'Date',
      'Description, long',
      'Amount',
    ]);
  });

  it('strips a UTF-8 BOM and handles CRLF', () => {
    expect(readCsvHeaders('﻿Date,Description,Amount\r\n31/01/2025,x,1\r\n')).toEqual(['Date', 'Description', 'Amount']);
  });

  it('returns the first data row for a headerless file', () => {
    expect(readCsvHeaders(fixture('cba-everyday.csv'))).toEqual([
      '31/01/2025',
      '-5.26',
      'WOOLWORTHS 1234 SYDNEY NS AUS Card xx1234 Value Date: 29/01/2025',
      '+1234.56',
    ]);
  });

  it('returns [] for empty text', () => {
    expect(readCsvHeaders('')).toEqual([]);
  });

  // Regression (fixed): src/utils/csvParser.ts:135 — Papa's `preview: 1` counts the leading empty
  // row *before* `skipEmptyLines` drops it, so a file starting with a blank line
  // yields [] headers (the mapping step then can't detect any columns), while
  // parseCsvText reads the same file fine.
  it('skips leading blank lines', () => {
    expect(readCsvHeaders('\n\nDate,Description,Amount\n31/01/2025,x,1\n')).toEqual(['Date', 'Description', 'Amount']);
  });
});

describe('looksHeaderless', () => {
  it.each([
    [['31/01/2025', '-5.26', 'X', '+1.00'], true],
    [['2025-01-31', 'x'], true],
    [['Date', 'Description'], false],
    [['Transaction Date', 'Narration'], false],
    [['', '31/01/2025'], false],
    [[], false],
  ])('%j → %s', (row, expected) => {
    expect(looksHeaderless(row)).toBe(expected);
  });
});

describe('detectColumns', () => {
  it('finds the signed Amount column, not "Transaction Date" (regression)', () => {
    expect(detectColumns(['Transaction Date', 'Description', 'Amount', 'Balance'])).toEqual({
      dateColumn: 'Transaction Date',
      descriptionColumn: 'Description',
      amountColumn: 'Amount',
      debitColumn: null,
      creditColumn: null,
      balanceColumn: 'Balance',
    });
  });

  it('never picks a date or balance column as the amount', () => {
    const m = detectColumns(['Value Date', 'Narrative', 'Value', 'Running Balance']);
    expect(m).toMatchObject({ dateColumn: 'Value Date', descriptionColumn: 'Narrative', amountColumn: 'Value', balanceColumn: 'Running Balance' });
    expect(detectColumns(['Date', 'Details', 'Balance Amount']).amountColumn).toBeNull();
  });

  // Regression (fixed): src/utils/csvParser.ts:171-172 — AMOUNT_MATCHER's `contains: ['amount']` claims
  // "Debit Amount" as the *signed* amount column (exclude only lists balance/date), so the
  // debit/credit matchers never run. Every expense then imports as positive income and
  // every credit row (blank debit) is skipped. DEBIT_MATCHER even lists 'debit amount'
  // exactly, so this is clearly unintended.
  it('uses "Debit Amount"/"Credit Amount" as debit/credit, not as a signed amount', () => {
    expect(detectColumns(['Date', 'Narrative', 'Debit Amount', 'Credit Amount', 'Balance'])).toMatchObject({
      amountColumn: null,
      debitColumn: 'Debit Amount',
      creditColumn: 'Credit Amount',
      balanceColumn: 'Balance',
    });
  });

  it('end to end: a "Debit Amount"/"Credit Amount" file imports expenses as negative', () => {
    const text = 'Date,Narrative,Debit Amount,Credit Amount,Balance\n13/02/2025,COLES,87.15,,1912.85\n14/02/2025,SALARY,,2500.00,4412.85\n';
    const { transactions, skippedRows } = parseCsvText(text, detectColumns(readCsvHeaders(text)), REF);
    expect(skippedRows).toBe(0);
    expect(summarise(transactions)).toEqual([
      ['2025-02-13', -87.15, 'COLES'],
      ['2025-02-14', 2500, 'SALARY'],
    ]);
  });

  it('uses debit/credit columns when there is no signed amount', () => {
    expect(detectColumns(['Date', 'Narrative', 'Debit', 'Credit', 'Balance'])).toMatchObject({
      amountColumn: null,
      debitColumn: 'Debit',
      creditColumn: 'Credit',
      balanceColumn: 'Balance',
    });
    expect(detectColumns(['Posted Date', 'Payee', 'Money Out', 'Money In'])).toMatchObject({
      dateColumn: 'Posted Date',
      descriptionColumn: 'Payee',
      debitColumn: 'Money Out',
      creditColumn: 'Money In',
    });
  });

  it('matches case-insensitively and ignores debit/credit when a signed amount exists', () => {
    expect(detectColumns(['DATE', 'DESCRIPTION', 'AMOUNT (AUD)', 'Debit', 'Credit'])).toMatchObject({
      dateColumn: 'DATE',
      descriptionColumn: 'DESCRIPTION',
      amountColumn: 'AMOUNT (AUD)',
      debitColumn: null,
      creditColumn: null,
    });
  });

  it('never assigns one column to two roles', () => {
    const m = detectColumns(['Date', 'Description', 'Amount', 'Balance', 'Debit', 'Credit']);
    const used = Object.values(m).filter(Boolean);
    expect(new Set(used).size).toBe(used.length);
  });

  it('returns all-null for unrecognised headers', () => {
    expect(isMappingUsable(detectColumns(['foo', 'bar']))).toBe(false);
    expect(isMappingUsable(detectColumns([]))).toBe(false);
  });
});

describe('isMappingUsable', () => {
  it.each([
    [mapping({ dateColumn: 'D', descriptionColumn: 'N', amountColumn: 'A' }), true],
    [mapping({ dateColumn: 'D', descriptionColumn: 'N', debitColumn: 'Dr' }), true],
    [mapping({ dateColumn: 'D', descriptionColumn: 'N', creditColumn: 'Cr' }), true],
    [mapping({ dateColumn: '0', descriptionColumn: '2', amountColumn: '1' }), true],
    [mapping({ descriptionColumn: 'N', amountColumn: 'A' }), false],
    [mapping({ dateColumn: 'D', amountColumn: 'A' }), false],
    [mapping({ dateColumn: 'D', descriptionColumn: 'N', balanceColumn: 'B' }), false],
    [null, false],
  ])('%j → %s', (m, expected) => {
    expect(isMappingUsable(m)).toBe(expected);
  });
});

describe('getBankColumnMapping', () => {
  const CBA_HEADERLESS = mapping({ dateColumn: '0', amountColumn: '1', descriptionColumn: '2', balanceColumn: '3' });

  it('CBA: headerless export → index mapping', () => {
    expect(getBankColumnMapping('CBA', readCsvHeaders(fixture('cba-everyday.csv')))).toEqual(CBA_HEADERLESS);
    expect(getBankColumnMapping('CBA', [])).toEqual(CBA_HEADERLESS);
  });

  it('CBA: a file with recognisable headers uses them', () => {
    expect(getBankColumnMapping('CBA', ['Date', 'Amount', 'Description', 'Balance'])).toMatchObject({
      dateColumn: 'Date',
      amountColumn: 'Amount',
      descriptionColumn: 'Description',
    });
  });

  it('CBA: unrecognised headers fall back to the index mapping', () => {
    expect(getBankColumnMapping('CBA', ['foo', 'bar', 'baz', 'qux'])).toEqual(CBA_HEADERLESS);
  });

  it('CBA credit card: debit/credit columns', () => {
    expect(getBankColumnMapping('CBA_CC', readCsvHeaders(fixture('cba-credit-card.csv')))).toEqual({
      dateColumn: 'Transaction Date',
      descriptionColumn: 'Narration',
      amountColumn: null,
      debitColumn: 'Debit',
      creditColumn: 'Credit',
      balanceColumn: 'Balance',
    });
  });

  it('St.George: debit/credit columns', () => {
    expect(getBankColumnMapping('STGEORGE', readCsvHeaders(fixture('stgeorge.csv')))).toEqual({
      dateColumn: 'Date',
      descriptionColumn: 'Description',
      amountColumn: null,
      debitColumn: 'Debit',
      creditColumn: 'Credit',
      balanceColumn: 'Balance',
    });
  });

  it.each(['STGEORGE', 'CBA_CC'] as const)('%s with only a Debit column is still usable and parses', bank => {
    const text = 'Date,Description,Debit,Balance\n13/02/2025,COLES,87.15,1912.85\n14/02/2025,ATM,20.00,1892.85\n';
    const m = getBankColumnMapping(bank, readCsvHeaders(text));
    expect(isMappingUsable(m)).toBe(true);
    expect(m).toMatchObject({ debitColumn: 'Debit', creditColumn: null });
    const { transactions, skippedRows } = parseCsvText(text, m!, REF);
    expect(skippedRows).toBe(0);
    expect(summarise(transactions)).toEqual([
      ['2025-02-13', -87.15, 'COLES'],
      ['2025-02-14', -20, 'ATM'],
    ]);
  });

  it('St.George: returns null when the file does not match', () => {
    expect(getBankColumnMapping('STGEORGE', ['foo', 'bar'])).toBeNull();
    expect(getBankColumnMapping('STGEORGE', readCsvHeaders(fixture('cba-everyday.csv')))).toBeNull();
  });

  it('OTHER: auto-detects', () => {
    expect(getBankColumnMapping('OTHER', ['Transaction Date', 'Description', 'Amount', 'Balance'])).toEqual(
      detectColumns(['Transaction Date', 'Description', 'Amount', 'Balance']),
    );
  });
});

// ---------------------------------------------------------------------------
// End-to-end parsing of fixtures
// ---------------------------------------------------------------------------

describe('parseCsvText (fixtures)', () => {
  const parseFixture = (name: string, bank: Parameters<typeof getBankColumnMapping>[0]) => {
    const text = fixture(name);
    const m = getBankColumnMapping(bank, readCsvHeaders(text));
    expect(isMappingUsable(m)).toBe(true);
    return parseCsvText(text, m!, REF);
  };

  it('the CBA fixture really has a BOM and CRLF line endings (guards against editor/git normalisation)', () => {
    const text = fixture('cba-everyday.csv');
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text).toContain('\r\n');
  });

  it('CBA everyday: headerless, BOM, CRLF, quoted comma, blank line', () => {
    const { transactions, skippedRows } = parseFixture('cba-everyday.csv', 'CBA');
    expect(skippedRows).toBe(0);
    expect(summarise(transactions)).toEqual([
      ['2025-01-31', -5.26, 'WOOLWORTHS 1234 SYDNEY NS AUS Card xx1234 Value Date: 29/01/2025'],
      ['2025-01-30', 212.62, 'Transfer from J SMITH, rent share'],
      ['2025-01-29', -1050, 'Direct Debit 123456 RENT PTY LTD'],
      ['2025-01-02', -4.5, 'CAFE NERO SYDNEY NS AUS Card xx1234 Value Date: 01/01/2025'],
    ]);
    // Stored as local midnight (UTC+11 in summer → previous UTC day).
    expect(transactions[0].date).toBe('2025-01-30T13:00:00.000Z');
    expect(transactions[0].rawData).toEqual({
      '0': '31/01/2025',
      '1': '-5.26',
      '2': 'WOOLWORTHS 1234 SYDNEY NS AUS Card xx1234 Value Date: 29/01/2025',
      '3': '+1234.56',
    });
  });

  it('CBA credit card: debit → negative, credit → positive', () => {
    const { transactions, skippedRows } = parseFixture('cba-credit-card.csv', 'CBA_CC');
    expect(skippedRows).toBe(0);
    expect(summarise(transactions)).toEqual([
      ['2025-01-15', -23.4, 'UBER *TRIP SYDNEY'],
      ['2025-01-14', 500, 'PAYMENT RECEIVED THANK YOU'],
      ['2025-01-13', -15.99, 'NETFLIX.COM, MELBOURNE'],
    ]);
    expect(transactions[0].rawData).toMatchObject({
      'Transaction Date': '15/01/2025',
      Narration: 'UBER *TRIP SYDNEY',
      Debit: '23.40',
      Credit: '',
      'Transaction Type': 'DEBIT',
    });
  });

  it('St.George: quoted comma, thousands separator in a debit, no stray \\r', () => {
    const { transactions, skippedRows } = parseFixture('stgeorge.csv', 'STGEORGE');
    expect(skippedRows).toBe(0);
    expect(summarise(transactions)).toEqual([
      ['2025-02-13', -87.15, 'COLES 0456, BONDI JUNCTION'],
      ['2025-02-14', 2500, 'SALARY ACME PTY LTD'],
      ['2025-02-15', -1000, 'ATM WITHDRAWAL'],
    ]);
    expect(transactions[0].rawData).toEqual({
      Date: '13/02/2025',
      Description: 'COLES 0456, BONDI JUNCTION',
      Debit: '87.15',
      Credit: '',
      Balance: '1912.85',
    });
  });

  it('generic signed amount: ISO dates, blank lines ignored, pending + footer rows counted as skipped', () => {
    const { transactions, skippedRows } = parseFixture('generic-signed.csv', 'OTHER');
    expect(summarise(transactions)).toEqual([
      ['2025-03-05', -12.99, 'SPOTIFY P0123'],
      ['2025-03-06', 0.42, 'INTEREST CREDIT'],
      ['2025-03-08', -45, 'BUNNINGS 123, ALEXANDRIA'],
    ]);
    expect(skippedRows).toBe(2); // "PENDING AUTHORISATION" (no amount) + "Closing balance" footer
    expect(transactions[0].rawData).toEqual({
      'Transaction Date': '2025-03-05',
      Description: 'SPOTIFY P0123',
      Amount: '-12.99',
      Balance: '987.01',
    });
  });

  it('US dates: a day > 12 forces month-first for the whole file', () => {
    const { transactions } = parseFixture('us-dates.csv', 'OTHER');
    expect(summarise(transactions)).toEqual([
      ['2025-01-05', -25.99, 'AMAZON MKTPLACE'],
      ['2025-01-31', -6.45, 'STARBUCKS'],
      ['2025-02-03', 1500, 'PAYROLL'],
    ]);
  });

  it('ambiguous dates (all days ≤ 12) are read day-first consistently', () => {
    const { transactions } = parseFixture('ambiguous-dates.csv', 'OTHER');
    expect(summarise(transactions)).toEqual([
      ['2025-02-01', -1, 'ALPHA'],
      ['2025-04-03', -2, 'BRAVO'],
      ['2025-11-12', -3, 'CHARLIE'],
    ]);
  });
});

describe('parseCsvText (edge cases)', () => {
  const m = mapping({ dateColumn: 'Date', descriptionColumn: 'Description', amountColumn: 'Amount' });

  it('returns nothing for empty text', () => {
    expect(parseCsvText('', m, REF)).toEqual({ transactions: [], skippedRows: 0 });
    expect(parseCsvText('\n\n', m, REF)).toEqual({ transactions: [], skippedRows: 0 });
  });

  it('a header-only file has no rows', () => {
    expect(parseCsvText('Date,Description,Amount\n', m, REF)).toEqual({ transactions: [], skippedRows: 0 });
  });

  it('defaults a blank description to "Unknown" and rounds amounts to cents', () => {
    const { transactions } = parseCsvText('Date,Description,Amount\n31/01/2025,,-1.006\n31/01/2025,  ,2.344\n', m, REF);
    expect(transactions.map(t => [t.description, t.amount])).toEqual([
      ['Unknown', -1.01],
      ['Unknown', 2.34],
    ]);
  });

  it('skips rows with an invalid date or non-numeric amount', () => {
    const { transactions, skippedRows } = parseCsvText(
      'Date,Description,Amount\n31/01/2025,ok,-1\nnot a date,x,-1\n31/01/2025,bad amount,abc\n',
      m,
      REF,
    );
    expect(transactions.map(t => t.description)).toEqual(['ok']);
    expect(skippedRows).toBe(2);
  });

  it('reads trailing times on dates', () => {
    const { transactions } = parseCsvText('Date,Description,Amount\n31/01/2025 10:23,x,-1\n01/02/2025 23:59:59,y,-2\n', m, REF);
    expect(transactions.map(t => toDateInputValue(t.date))).toEqual(['2025-01-31', '2025-02-01']);
  });

  it('a row with both debit and credit nets them', () => {
    const dc = mapping({ dateColumn: 'Date', descriptionColumn: 'D', debitColumn: 'Debit', creditColumn: 'Credit' });
    const { transactions, skippedRows } = parseCsvText(
      'Date,D,Debit,Credit\n31/01/2025,both,10.00,2.50\n31/01/2025,neither,,\n31/01/2025,negative debit,-5.00,\n',
      dc,
      REF,
    );
    expect(transactions.map(t => [t.description, t.amount])).toEqual([
      ['both', -7.5],
      ['negative debit', -5],
    ]);
    expect(skippedRows).toBe(1);
  });

  it('keys rawData by index for extra cells beyond the header', () => {
    const { transactions } = parseCsvText('Date,Description,Amount\n31/01/2025,x,-1,EXTRA\n', m, REF);
    expect(transactions[0].rawData).toEqual({ Date: '31/01/2025', Description: 'x', Amount: '-1', '3': 'EXTRA' });
  });

  it('a mapping that references a missing header skips every row rather than guessing', () => {
    const { transactions, skippedRows } = parseCsvText(
      'Date,Description,Amount\n31/01/2025,x,-1\n',
      mapping({ dateColumn: 'Posted', descriptionColumn: 'Description', amountColumn: 'Amount' }),
      REF,
    );
    expect(transactions).toEqual([]);
    expect(skippedRows).toBe(1);
  });

  it('a CBA file with a header row parsed with the index mapping counts the header as skipped', () => {
    const cba = mapping({ dateColumn: '0', amountColumn: '1', descriptionColumn: '2', balanceColumn: '3' });
    const { transactions, skippedRows } = parseCsvText('foo,bar,baz,qux\n31/01/2025,-5.26,X,+1.00\n', cba, REF);
    expect(summarise(transactions)).toEqual([['2025-01-31', -5.26, 'X']]);
    expect(skippedRows).toBe(1);
  });
});

describe('isCsvFile', () => {
  it.each([
    [{ name: 'export.csv', type: 'text/csv' }, true],
    [{ name: 'EXPORT.CSV', type: '' }, true],
    [{ name: 'export.csv', type: 'application/vnd.ms-excel' }, true], // Windows
    [{ name: 'export', type: 'text/csv' }, true],
    [{ name: 'export', type: 'application/csv' }, true],
    [{ name: 'export.txt', type: 'text/plain' }, false],
    [{ name: 'export.csv.txt', type: 'text/plain' }, false],
    [{ name: 'export.xlsx', type: 'application/vnd.ms-excel' }, false],
    [{ name: 'export.csvx', type: '' }, false],
  ])('%j → %s', (file, expected) => {
    expect(isCsvFile(file)).toBe(expected);
  });
});

// ---------------------------------------------------------------------------
// Duplicates
// ---------------------------------------------------------------------------

describe('findPotentialDuplicates', () => {
  const existing = (id: string, day: string, amount: number, description = 'X', accountId = 'acc-1') =>
    makeTransaction({ id, day, amount, description, accountId });

  it('matches same account, same amount, same day', () => {
    const ex = existing('e1', '2025-01-31', -5.26);
    const rows = [imported('2025-01-31', -5.26)];
    expect(findPotentialDuplicates([ex], rows, 'acc-1')).toEqual([
      { existingTransaction: ex, newTransaction: rows[0], newTransactionIndex: 0 },
    ]);
  });

  it('ignores transactions in other accounts', () => {
    expect(findPotentialDuplicates([existing('e1', '2025-01-31', -5.26, 'X', 'acc-2')], [imported('2025-01-31', -5.26)], 'acc-1')).toEqual([]);
  });

  it.each([
    ['2025-01-30', true],
    ['2025-02-01', true],
    ['2025-01-29', false],
    ['2025-02-02', false],
  ])('allows ±1 calendar day: new row on %s → duplicate=%s', (day, isDup) => {
    const res = findPotentialDuplicates([existing('e1', '2025-01-31', -5.26)], [imported(day, -5.26)], 'acc-1');
    expect(res.length > 0).toBe(isDup);
  });

  it('counts calendar days across a DST change (Sydney DST ended 6 Apr 2025)', () => {
    const res = findPotentialDuplicates([existing('e1', '2025-04-05', -5)], [imported('2025-04-06', -5)], 'acc-1');
    expect(res).toHaveLength(1);
  });

  it('matches amounts to the cent, and never across signs', () => {
    const ex = existing('e1', '2025-01-31', -10);
    expect(findPotentialDuplicates([ex], [imported('2025-01-31', -10.004)], 'acc-1')).toHaveLength(1);
    expect(findPotentialDuplicates([ex], [imported('2025-01-31', -10.01)], 'acc-1')).toHaveLength(0);
    expect(findPotentialDuplicates([ex], [imported('2025-01-31', 10)], 'acc-1')).toHaveLength(0);
    // Float noise: 0.1 + 0.2 is 0.30000000000000004.
    expect(findPotentialDuplicates([existing('e2', '2025-01-31', 0.3)], [imported('2025-01-31', 0.1 + 0.2)], 'acc-1')).toHaveLength(1);
  });

  it('claims each existing transaction at most once (two identical coffees, one stored)', () => {
    const ex = existing('e1', '2025-01-31', -4.5, 'CAFE');
    const rows = [imported('2025-01-31', -4.5, 'CAFE'), imported('2025-01-31', -4.5, 'CAFE')];
    const res = findPotentialDuplicates([ex], rows, 'acc-1');
    expect(res).toHaveLength(1);
    expect(res[0].newTransactionIndex).toBe(0);
  });

  it('two stored and two imported identical rows pair up one-to-one', () => {
    const exs = [existing('e1', '2025-01-31', -4.5, 'CAFE'), existing('e2', '2025-01-31', -4.5, 'CAFE')];
    const rows = [imported('2025-01-31', -4.5, 'CAFE'), imported('2025-01-31', -4.5, 'CAFE')];
    const res = findPotentialDuplicates(exs, rows, 'acc-1');
    expect(res.map(d => [d.newTransactionIndex, d.existingTransaction.id])).toEqual([
      [0, 'e1'],
      [1, 'e2'],
    ]);
  });

  it('prefers the closest date', () => {
    const exs = [existing('day-before', '2025-01-30', -5, 'SAME'), existing('same-day', '2025-01-31', -5, 'OTHER')];
    const res = findPotentialDuplicates(exs, [imported('2025-01-31', -5, 'SAME')], 'acc-1');
    expect(res[0].existingTransaction.id).toBe('same-day');
  });

  it('then prefers an identical description', () => {
    const exs = [existing('a', '2025-01-31', -5, 'COLES'), existing('b', '2025-01-31', -5, 'WOOLWORTHS')];
    const res = findPotentialDuplicates(exs, [imported('2025-01-31', -5, 'WOOLWORTHS')], 'acc-1');
    expect(res[0].existingTransaction.id).toBe('b');
  });

  it('returns [] with nothing stored or nothing imported', () => {
    expect(findPotentialDuplicates([], [imported('2025-01-31', -5)], 'acc-1')).toEqual([]);
    expect(findPotentialDuplicates([existing('e', '2025-01-31', -5)], [], 'acc-1')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Building & planning
// ---------------------------------------------------------------------------

describe('buildTransactions', () => {
  const rows = [
    { ...imported('2025-01-31', -5.26, 'WOOLWORTHS 1234'), rawData: { '0': '31/01/2025' } },
    imported('2025-01-30', 212.62, 'TRANSFER FROM J SMITH'),
    imported('2025-01-29', -20, 'WOOLWORTHS METRO'),
  ];
  const rules = [
    makeRule({ pattern: 'woolworths', categoryId: 'cat-groceries', targetType: 'EXPENSE' }),
    makeRule({ pattern: 'transfer', categoryId: 'cat-transfers', targetType: 'INCOME' }),
  ];

  it('creates stored transactions with account, currency, rule categories and raw data', () => {
    const out = buildTransactions(rows, { accountId: 'acc-9', currency: 'NZD', rules });
    expect(out).toHaveLength(3);
    expect(out[0]).toEqual({
      id: expect.stringMatching(/^txn-/),
      date: rows[0].date,
      description: 'WOOLWORTHS 1234',
      amount: -5.26,
      currency: 'NZD',
      accountId: 'acc-9',
      categoryId: 'cat-groceries',
      isManualEntry: false,
      originalData: { '0': '31/01/2025' },
    });
    expect(out.map(t => t.categoryId)).toEqual(['cat-groceries', 'cat-transfers', 'cat-groceries']);
  });

  it('gives every transaction a unique id', () => {
    const many = Array.from({ length: 200 }, (_, i) => imported('2025-01-31', -i - 1));
    const out = buildTransactions(many, { accountId: 'a', currency: 'AUD', rules: [] });
    expect(new Set(out.map(t => t.id)).size).toBe(200);
  });

  it('leaves out skipIndices and leaves unmatched rows uncategorised', () => {
    const out = buildTransactions(rows, { accountId: 'a', currency: 'AUD', rules: [], skipIndices: new Set([0, 2]) });
    expect(out.map(t => [t.description, t.categoryId])).toEqual([['TRANSFER FROM J SMITH', null]]);
  });
});

describe('planImport', () => {
  const dups = [0, 1, 2, 3].map(i => ({
    existingTransaction: makeTransaction({ id: `e${i}` }),
    newTransaction: imported('2025-01-31', -i, `CSV ${i}`),
    newTransactionIndex: i * 10,
  }));

  it('merge → skip + merge; keep → skip; add → import; undecided → keep', () => {
    const plan = planImport(dups, ['merge', 'keep', 'add']);
    expect([...plan.skipIndices].sort((a, b) => a - b)).toEqual([0, 10, 30]);
    expect(plan.merges).toEqual([{ id: 'e0', csvData: { date: isoDate('2025-01-31'), description: 'CSV 0' } }]);
    expect(plan.keptCount).toBe(2);
  });

  it('with no decisions everything is kept (never creates a double entry)', () => {
    const plan = planImport(dups, []);
    expect(plan.skipIndices.size).toBe(4);
    expect(plan.merges).toEqual([]);
    expect(plan.keptCount).toBe(4);
  });

  it('all "add" skips nothing', () => {
    expect(planImport(dups, ['add', 'add', 'add', 'add'])).toEqual({ skipIndices: new Set(), merges: [], keptCount: 0 });
  });

  it('end to end: duplicates → plan → build adds only the new rows', () => {
    const stored = [makeTransaction({ id: 'stored', day: '2025-01-31', amount: -5.26, accountId: 'acc-1' })];
    const rows = [imported('2025-01-31', -5.26, 'WOOLWORTHS'), imported('2025-01-30', 212.62, 'TRANSFER')];
    const duplicates = findPotentialDuplicates(stored, rows, 'acc-1');
    const plan = planImport(duplicates, []);
    const out = buildTransactions(rows, { accountId: 'acc-1', currency: 'AUD', rules: [], skipIndices: plan.skipIndices });
    expect(out.map(t => t.description)).toEqual(['TRANSFER']);
  });
});
