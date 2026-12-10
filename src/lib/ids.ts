/**
 * Collision-safe id for a new entity. Prefixes keep ids readable in exported JSON
 * (`txn-…`, `acc-…`, `cat-…`, `rule-…`). Never build ids from `Date.now()` alone:
 * two entities created in the same millisecond would collide.
 */
export function createId(prefix: string): string {
  const uuid =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${uuid}`;
}

/** A random, always-valid `#rrggbb` colour (for new accounts/categories). */
export function randomHexColor(random: () => number = Math.random): string {
  const n = Math.floor(random() * 0x1000000);
  return `#${n.toString(16).padStart(6, '0')}`;
}

/** True for a `#rrggbb` colour — the only format `<input type="color">` accepts. */
export function isHexColor(value: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(value);
}
