const BYTE_UNITS = ['KiB', 'MiB', 'GiB', 'TiB', 'PiB'] as const;

function toNonNegativeNumber(value: string | number | undefined): number | undefined {
  if (value === undefined || value === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : undefined;
}

/**
 * Format a byte count with binary units. uint64 fields arrive as strings
 * (ts-proto forceLong=string); precision lost beyond 2^53 does not matter for display.
 */
export function formatBytes(value: string | number | undefined): string {
  const bytes = toNonNegativeNumber(value);
  if (bytes === undefined) return '-';
  if (bytes < 1024) return `${bytes} B`;

  let scaled = bytes / 1024;
  let unit = 0;
  // Compare the rounded value so that e.g. 1048575 B shows as "1.0 MiB", not "1024.0 KiB".
  while (Number(scaled.toFixed(1)) >= 1024 && unit < BYTE_UNITS.length - 1) {
    scaled /= 1024;
    unit += 1;
  }
  return `${scaled.toFixed(1)} ${BYTE_UNITS[unit]}`;
}

export function formatPercent(ratio: number | undefined): string {
  if (ratio === undefined || !Number.isFinite(ratio)) return '-';
  return `${Math.round(ratio * 100)}%`;
}

/** Parse a Unix millisecond timestamp, treating zero and malformed values as unset. */
export function parseTimestamp(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const timestamp = Number(value);
  return Number.isSafeInteger(timestamp) && timestamp > 0 ? timestamp : undefined;
}

export function formatTimestamp(value: string | undefined): string {
  const timestamp = parseTimestamp(value);
  return timestamp === undefined ? '-' : new Date(timestamp).toLocaleString();
}
