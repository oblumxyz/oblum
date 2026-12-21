/*
 * Keeps the last answer of a slow read. Younger than `fresh`: returned as it is. Younger than `stale`: returned at once while a new one
 * is read in the background. Older: the caller waits. One read runs at a time, and a failed one never replaces a good answer. The
 * public RPC limits calls per second, so a full read of every pool can take several seconds; visitors should not wait for each one.
 */
export function snapshot<T>(build: () => Promise<T>, fresh: number, stale: number, now: () => number = Date.now): () => Promise<T> {
  let last: { at: number; value: T } | null = null;
  let running: Promise<T> | null = null;
  const read = () =>
    (running ??= build()
      .then((value) => {
        last = { at: now(), value };
        return value;
      })
      .finally(() => (running = null)));
  return async () => {
    const age = last ? now() - last.at : Infinity;
    if (last && age < fresh) return last.value;
    if (last && age < stale) {
      read().catch(() => undefined);
      return last.value;
    }
    return read();
  };
}
