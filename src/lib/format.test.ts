import { afterEach, describe, expect, it } from 'vitest';
import { formatCurrency, formatCurrency0, getDisplayCurrency, setDisplayCurrency } from './format';

afterEach(() => {
  setDisplayCurrency('AUD');
});

describe('formatCurrency', () => {
  it.each([
    [0, '$0.00'],
    [1, '$1.00'],
    [5.5, '$5.50'],
    [1234.5, '$1,234.50'],
    [1234567.891, '$1,234,567.89'],
    [-5.26, '-$5.26'],
    [-1234.5, '-$1,234.50'],
    [0.005, '$0.01'],
    [-0.004, '$0.00'], // rounds to zero: no "-$0.00"
    [-0, '$0.00'],
  ])('formats %s as %s', (value, expected) => {
    expect(formatCurrency(value)).toBe(expected);
  });

  it('places the minus sign before the currency symbol', () => {
    expect(formatCurrency(-1234.5)).toMatch(/^-\$/);
  });

  it.each([NaN, Infinity, -Infinity])('renders non-finite %s as $0.00', value => {
    expect(formatCurrency(value)).toBe('$0.00');
  });

  describe('signed', () => {
    it.each([
      [212.62, '+$212.62'],
      [-5.26, '-$5.26'],
      [0, '$0.00'],
      [0.001, '$0.00'],
      [-0.001, '$0.00'],
    ])('formats %s as %s', (value, expected) => {
      expect(formatCurrency(value, { signed: true })).toBe(expected);
    });
  });

  it('respects a custom decimals option', () => {
    expect(formatCurrency(1234.5678, { decimals: 3 })).toBe('$1,234.568');
    expect(formatCurrency(-0.4, { decimals: 0 })).toBe('$0');
    expect(formatCurrency(-0.6, { decimals: 0 })).toBe('-$1');
  });

  it('uses the per-call currency override without changing the display currency', () => {
    expect(formatCurrency(10, { currency: 'EUR' })).toBe('€10.00');
    expect(getDisplayCurrency()).toBe('AUD');
  });
});

describe('setDisplayCurrency', () => {
  it('changes the symbol used by later calls', () => {
    setDisplayCurrency('EUR');
    expect(getDisplayCurrency()).toBe('EUR');
    expect(formatCurrency(-1234.5)).toBe('-€1,234.50');
    setDisplayCurrency('GBP');
    expect(formatCurrency(1)).toBe('£1.00');
  });

  it.each(['NOTACURRENCY', '', 'eu'])('falls back to AUD for an invalid code %j', code => {
    setDisplayCurrency('EUR');
    setDisplayCurrency(code);
    expect(getDisplayCurrency()).toBe('AUD');
    expect(formatCurrency(1)).toBe('$1.00');
  });
});

describe('formatCurrency0', () => {
  it.each([
    [1234.5, '$1,235'],
    [1234.4, '$1,234'],
    [-1234.5, '-$1,235'],
    [0.4, '$0'],
    [-0.4, '$0'],
  ])('formats %s as %s', (value, expected) => {
    expect(formatCurrency0(value)).toBe(expected);
  });
});
