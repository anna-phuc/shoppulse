import { describe, expect, it } from 'vitest';

import { ORDER_STATUSES, canTransition, isTerminal, nextStatuses } from './order-status';
import type { OrderStatus } from './order-status';

/**
 * Bảng kỳ vọng viết tay theo SPEC, KHÔNG sinh từ ORDER_TRANSITIONS
 * để test không tự khẳng định chính nó. Hàng = from, cột = to.
 */
const EXPECTED: Record<OrderStatus, Record<OrderStatus, boolean>> = {
  pending: {
    pending: false,
    confirmed: true,
    packing: false,
    shipping: false,
    delivered: false,
    cancelled: true,
  },
  confirmed: {
    pending: false,
    confirmed: false,
    packing: true,
    shipping: false,
    delivered: false,
    cancelled: true,
  },
  packing: {
    pending: false,
    confirmed: false,
    packing: false,
    shipping: true,
    delivered: false,
    cancelled: false,
  },
  shipping: {
    pending: false,
    confirmed: false,
    packing: false,
    shipping: false,
    delivered: true,
    cancelled: false,
  },
  delivered: {
    pending: false,
    confirmed: false,
    packing: false,
    shipping: false,
    delivered: false,
    cancelled: false,
  },
  cancelled: {
    pending: false,
    confirmed: false,
    packing: false,
    shipping: false,
    delivered: false,
    cancelled: false,
  },
};

const PAIRS = ORDER_STATUSES.flatMap((from) =>
  ORDER_STATUSES.map((to) => ({ from, to, expected: EXPECTED[from][to] })),
);

describe('canTransition', () => {
  it('phủ đủ 36 cặp (6 × 6)', () => {
    expect(PAIRS).toHaveLength(36);
  });

  it.each(PAIRS)('$from → $to: $expected', ({ from, to, expected }) => {
    expect(canTransition(from, to)).toBe(expected);
  });
});

describe('isTerminal', () => {
  it.each([
    ['pending', false],
    ['confirmed', false],
    ['packing', false],
    ['shipping', false],
    ['delivered', true],
    ['cancelled', true],
  ] as const)('%s → %s', (status, expected) => {
    expect(isTerminal(status)).toBe(expected);
  });
});

describe('nextStatuses', () => {
  it.each([
    ['pending', ['confirmed', 'cancelled']],
    ['confirmed', ['packing', 'cancelled']],
    ['packing', ['shipping']],
    ['shipping', ['delivered']],
    ['delivered', []],
    ['cancelled', []],
  ] as const)('%s → %j', (status, expected) => {
    expect(nextStatuses(status)).toEqual(expected);
  });

  it('trả mảng chỉ đọc, không sửa được luật chuyển', () => {
    const next = nextStatuses('pending') as OrderStatus[];
    expect(() => next.push('delivered')).toThrow(TypeError);
    expect(canTransition('pending', 'delivered')).toBe(false);
  });
});
