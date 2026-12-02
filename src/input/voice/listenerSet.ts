/**
 * Listener Set — src/input/voice/listenerSet.ts
 *
 * A small registry so any number of places can listen to one stream of values
 * (here: what the microphone heard). Pure: no DOM, no eventBus.
 *
 *  - Listeners are called in registration order.
 *  - `emit` works on a snapshot, so adding or removing a listener from inside a
 *    listener neither skips nor repeats another one for the current value. A
 *    listener removed during `emit` is still called for that value if it was
 *    registered when `emit` began; a listener added during `emit` first hears
 *    the next value.
 *  - A listener that throws is reported to `onError` and never stops the rest.
 */

export type Listener<T> = (value: T) => void;

export interface ListenerSet<T> {
  /** Registers a listener. The returned function removes it; extra calls do nothing. */
  add(listener: Listener<T>): () => void;
  emit(value: T): void;
  /** Number of registered listeners. */
  readonly size: number;
}

function logListenerError(err: unknown): void {
  console.error('[voice] heard listener failed:', err);
}

export function createListenerSet<T>(
  onError: (err: unknown) => void = logListenerError,
): ListenerSet<T> {
  // Each registration is its own object, so the same function added twice
  // gives two independent registrations.
  interface Entry {
    readonly listener: Listener<T>;
  }
  const entries: Entry[] = [];

  return {
    add(listener: Listener<T>): () => void {
      const entry: Entry = { listener };
      entries.push(entry);
      return (): void => {
        const index = entries.indexOf(entry);
        if (index !== -1) entries.splice(index, 1);
      };
    },
    emit(value: T): void {
      const snapshot = entries.slice();
      for (const entry of snapshot) {
        try {
          entry.listener(value);
        } catch (err) {
          try {
            onError(err);
          } catch {
            // An error handler that throws must not break the other listeners.
          }
        }
      }
    },
    get size(): number {
      return entries.length;
    },
  };
}
