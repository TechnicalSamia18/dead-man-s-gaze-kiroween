/**
 * Tests for src/input/voice/listenerSet.ts
 * Validates: spell-feedback requirement REQ-09 (several listeners, isolation, safe removal).
 */
import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { createListenerSet } from '../src/input/voice/listenerSet';

const silent = (): void => {};

describe('createListenerSet', () => {
  it('calls listeners in registration order with the value', () => {
    const set = createListenerSet<number>(silent);
    const calls: string[] = [];
    set.add((v) => calls.push(`a${v}`));
    set.add((v) => calls.push(`b${v}`));
    set.add((v) => calls.push(`c${v}`));
    set.emit(1);
    expect(calls).toEqual(['a1', 'b1', 'c1']);
  });

  it('stops calling a removed listener only; removing twice is harmless', () => {
    const set = createListenerSet<number>(silent);
    const a: number[] = [];
    const b: number[] = [];
    const removeA = set.add((v) => a.push(v));
    set.add((v) => b.push(v));
    set.emit(1);
    removeA();
    removeA();
    set.emit(2);
    expect(a).toEqual([1]);
    expect(b).toEqual([1, 2]);
    expect(set.size).toBe(1);
  });

  it('keeps going when a listener throws, and reports the error', () => {
    const errors: unknown[] = [];
    const set = createListenerSet<number>((err) => errors.push(err));
    const heard: number[] = [];
    const boom = new Error('boom');
    set.add(() => {
      throw boom;
    });
    set.add((v) => heard.push(v));
    set.emit(7);
    expect(heard).toEqual([7]);
    expect(errors).toEqual([boom]);
  });

  it('survives an error handler that throws', () => {
    const set = createListenerSet<number>(() => {
      throw new Error('handler');
    });
    const heard: number[] = [];
    set.add(() => {
      throw new Error('listener');
    });
    set.add((v) => heard.push(v));
    expect(() => set.emit(1)).not.toThrow();
    expect(heard).toEqual([1]);
  });

  it('does not skip the next listener when one removes itself during emit', () => {
    const set = createListenerSet<number>(silent);
    const heard: string[] = [];
    const removeFirst = set.add(() => {
      heard.push('first');
      removeFirst();
    });
    set.add(() => heard.push('second'));
    set.add(() => heard.push('third'));
    set.emit(1);
    expect(heard).toEqual(['first', 'second', 'third']);
    heard.length = 0;
    set.emit(2);
    expect(heard).toEqual(['second', 'third']);
  });

  it('does not call a listener added during emit until the next value', () => {
    const set = createListenerSet<number>(silent);
    const late: number[] = [];
    let added = false;
    set.add(() => {
      if (!added) {
        added = true;
        set.add((v) => late.push(v));
      }
    });
    set.emit(1);
    expect(late).toEqual([]);
    set.emit(2);
    expect(late).toEqual([2]);
  });

  it('still calls a listener removed by another listener during the same emit', () => {
    const set = createListenerSet<number>(silent);
    const heard: string[] = [];
    let removeSecond: () => void = silent;
    set.add(() => {
      heard.push('first');
      removeSecond();
    });
    removeSecond = set.add(() => heard.push('second'));
    set.emit(1);
    expect(heard).toEqual(['first', 'second']);
    set.emit(2);
    expect(heard).toEqual(['first', 'second', 'first']);
  });

  it('treats the same function added twice as two registrations', () => {
    const set = createListenerSet<number>(silent);
    const heard: number[] = [];
    const listener = (v: number): void => {
      heard.push(v);
    };
    const removeOne = set.add(listener);
    set.add(listener);
    set.emit(1);
    expect(heard).toEqual([1, 1]);
    removeOne();
    set.emit(2);
    expect(heard).toEqual([1, 1, 2]);
  });

  it('does nothing when emitting with no listeners', () => {
    const set = createListenerSet<number>(silent);
    expect(() => set.emit(1)).not.toThrow();
    expect(set.size).toBe(0);
  });
});

describe('createListenerSet properties', () => {
  type Op =
    { kind: 'add'; id: number } | { kind: 'remove'; id: number } | { kind: 'emit'; value: number };

  const opArb: fc.Arbitrary<Op> = fc.oneof(
    fc.record({ kind: fc.constant('add' as const), id: fc.integer({ min: 0, max: 5 }) }),
    fc.record({ kind: fc.constant('remove' as const), id: fc.integer({ min: 0, max: 5 }) }),
    fc.record({ kind: fc.constant('emit' as const), value: fc.integer({ min: 0, max: 99 }) }),
  );

  it('each listener gets exactly the values emitted while it was registered, in order', () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 60 }), (ops) => {
        const set = createListenerSet<number>(silent);
        const received = new Map<number, number[]>();
        const removers = new Map<number, () => void>();
        // Model: which listener ids are registered, and what each should have heard.
        const registered = new Set<number>();
        const expected = new Map<number, number[]>();
        for (const op of ops) {
          if (op.kind === 'add') {
            if (registered.has(op.id)) continue; // one live registration per id
            registered.add(op.id);
            const log: number[] = received.get(op.id) ?? [];
            received.set(op.id, log);
            expected.set(op.id, expected.get(op.id) ?? []);
            removers.set(
              op.id,
              set.add((v) => log.push(v)),
            );
          } else if (op.kind === 'remove') {
            removers.get(op.id)?.();
            registered.delete(op.id);
          } else {
            for (const id of registered) expected.get(id)?.push(op.value);
            set.emit(op.value);
          }
        }
        expect(set.size).toBe(registered.size);
        for (const [id, log] of received) expect(log).toEqual(expected.get(id));
      }),
      { numRuns: 200 },
    );
  });

  it('every non-throwing listener gets every value, whatever the others do', () => {
    fc.assert(
      fc.property(
        fc.array(fc.boolean(), { minLength: 1, maxLength: 10 }),
        fc.array(fc.integer(), { maxLength: 10 }),
        (throwers, values) => {
          const set = createListenerSet<number>(silent);
          const logs = throwers.map(() => [] as number[]);
          throwers.forEach((throws, i) => {
            set.add((v) => {
              if (throws) throw new Error('listener failed');
              logs[i]?.push(v);
            });
          });
          for (const value of values) set.emit(value);
          throwers.forEach((throws, i) => {
            if (!throws) expect(logs[i]).toEqual(values);
          });
        },
      ),
      { numRuns: 200 },
    );
  });
});
