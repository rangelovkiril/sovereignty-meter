// Small type guards shared by everything that reads untrusted data
// (RIPEstat responses, storage contents, messages).

/** A plain object whose fields can be inspected one by one. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A non-negative integer: request and error counters. */
export function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/** A string, or null for "not known". */
export function isStringOrNull(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}
