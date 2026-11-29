import { describe, expect, it } from 'vitest';
import { formatBytes, formatPercent, formatTimestamp } from './format';

describe('formatBytes', () => {
  it.each([
    [undefined, '-'],
    ['', '-'],
    ['abc', '-'],
    [-1, '-'],
    [Number.NaN, '-'],
  ])('returns a dash for a missing or invalid value %s', (value, expected) => {
    expect(formatBytes(value)).toBe(expected);
  });

  it.each([
    [0, '0 B'],
    ['0', '0 B'],
    [1023, '1023 B'],
    [1024, '1.0 KiB'],
    [1536, '1.5 KiB'],
    [1048524, '1023.9 KiB'],
    [1048525, '1.0 MiB'],
    [1024 ** 2 - 1, '1.0 MiB'],
    [1024 ** 3 - 1, '1.0 GiB'],
    [1024 ** 2, '1.0 MiB'],
    ['17179869184', '16.0 GiB'],
    [2 * 1024 ** 4, '2.0 TiB'],
    [3 * 1024 ** 5, '3.0 PiB'],
    [4096 * 1024 ** 5, '4096.0 PiB'],
  ])('formats %s as %s with binary units', (value, expected) => {
    expect(formatBytes(value)).toBe(expected);
  });
});

describe('formatPercent', () => {
  it.each([
    [undefined, '-'],
    [Number.NaN, '-'],
    [0, '0%'],
    [0.454, '45%'],
    [0.455, '46%'],
    [1, '100%'],
    [1.5, '150%'],
  ])('formats %s as %s', (value, expected) => {
    expect(formatPercent(value)).toBe(expected);
  });
});

describe('formatTimestamp', () => {
  it.each([undefined, '', '0', '-5', 'invalid', '1.5'])('returns a dash for %s', (value) => {
    expect(formatTimestamp(value)).toBe('-');
  });

  it('formats Unix milliseconds as a local date string', () => {
    expect(formatTimestamp('1700000000000')).toBe(new Date(1700000000000).toLocaleString());
  });
});
