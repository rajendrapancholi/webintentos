import { describe, expect, it } from 'vitest';

import { diffState } from '@/engine/state/diff';

describe('diffState', () => {
  it('lists only the fields that changed, with before and after', () => {
    const d = diffState(
      { paymentStatus: 'CAPTURED', refundedPaise: 0, orderStatus: 'PAID' },
      { paymentStatus: 'REFUNDED', refundedPaise: 37998, orderStatus: 'PAID' },
    );
    expect(d).toEqual([
      { path: 'paymentStatus', from: 'CAPTURED', to: 'REFUNDED' },
      { path: 'refundedPaise', from: 0, to: 37998 },
    ]);
  });

  it('handles nested objects, added and removed fields', () => {
    expect(
      diffState({ a: { b: 1 }, gone: true }, { a: { b: 2 }, added: 'x' }),
    ).toEqual([
      { path: 'a.b', from: 1, to: 2 },
      { path: 'added', from: undefined, to: 'x' },
      { path: 'gone', from: true, to: undefined },
    ]);
  });

  it('treats a missing side as empty (create / delete)', () => {
    expect(diffState(null, { reportId: 'r1' })).toEqual([
      { path: 'reportId', from: undefined, to: 'r1' },
    ]);
    expect(diffState({ x: 1 }, undefined)).toEqual([
      { path: 'x', from: 1, to: undefined },
    ]);
  });

  it('returns nothing when nothing changed', () => {
    expect(diffState({ a: [1, 2] }, { a: [1, 2] })).toEqual([]);
  });
});
