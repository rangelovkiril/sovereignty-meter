/**
 * One promise per key while it is pending: a second caller with the same key
 * gets the first caller's promise instead of starting the work again.
 */
export function shareInFlight<K, V>(inFlight: Map<K, Promise<V>>, key: K, start: () => Promise<V>): Promise<V> {
  const existing = inFlight.get(key);
  if (existing !== undefined) return existing;
  const pending = start().finally(() => inFlight.delete(key));
  inFlight.set(key, pending);
  return pending;
}
