import { describe, expect, it, vi } from 'vitest';
import { createId, isHexColor, randomHexColor } from './ids';

describe('createId', () => {
  it('prefixes the id', () => {
    expect(createId('txn')).toMatch(/^txn-.+/);
    expect(createId('acc')).toMatch(/^acc-.+/);
  });

  it('produces 1000 unique ids', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => createId('txn')));
    expect(ids.size).toBe(1000);
  });

  it('stays unique without crypto.randomUUID, even within the same millisecond', () => {
    vi.stubGlobal('crypto', {});
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    try {
      const ids = new Set(Array.from({ length: 1000 }, () => createId('cat')));
      expect(ids.size).toBe(1000);
      for (const id of ids) expect(id).toMatch(/^cat-/);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('randomHexColor', () => {
  it.each([
    [0, '#000000'],
    [0.999999, '#ffffef'],
    [0.9999999999, '#ffffff'],
    [0.5, '#800000'],
    [1 / 0x1000000, '#000001'],
  ])('random() → %s gives %s', (r, expected) => {
    expect(randomHexColor(() => r)).toBe(expected);
  });

  it('is always a valid #rrggbb colour', () => {
    for (let i = 0; i < 500; i++) expect(isHexColor(randomHexColor())).toBe(true);
  });
});

describe('isHexColor', () => {
  it.each(['#000000', '#FFFFFF', '#3b82f6', '#AbC123'])('accepts %s', value => {
    expect(isHexColor(value)).toBe(true);
  });

  it.each(['', '#fff', '000000', '#0000000', '#gggggg', 'red', 'hsl(0, 0%, 0%)', ' #000000'])('rejects %j', value => {
    expect(isHexColor(value)).toBe(false);
  });
});
