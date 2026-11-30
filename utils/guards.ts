export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export const isPresent = <T>(value: T | null | undefined): value is T => value !== null && value !== undefined;

export function isStringOrNull(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}
