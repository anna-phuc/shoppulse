import type { OrderDetail } from '@shoppulse/shared-types';
import { describe, expect, it } from 'vitest';

import { CUSTOMER_PROFILE, makeOrder, makeOrderDetail, nextVersion } from '@/test/orders';

import { initialOrderState, orderReducer, type OrderAction, type OrderState } from './orderReducer';

const run = (state: OrderState, actions: OrderAction[]) => actions.reduce(orderReducer, state);

function loaded(order: OrderDetail): OrderState {
  return run(initialOrderState(order.id), [
    { type: 'requestStarted', id: order.id, reload: 0 },
    { type: 'loaded', id: order.id, reload: 0, order },
  ]);
}

describe('orderReducer', () => {
  const detail = makeOrderDetail(7, { status: 'confirmed', version: 2 });

  it('tải xong không có pulse; order:updated mới hơn → gộp (giữ customer) và pulse = version', () => {
    const state = loaded(detail);
    expect(state.pulse).toBeNull();
    const next = run(state, [{ type: 'updated', order: nextVersion(detail, 'packing') }]);
    expect(next.order).toMatchObject({ status: 'packing', version: 3, customer: CUSTOMER_PROFILE });
    expect(next.pulse).toBe(3);
  });

  it('bỏ bản cũ/bằng version và sự kiện của đơn khác', () => {
    const state = loaded(detail);
    expect(run(state, [{ type: 'updated', order: { ...detail, status: 'packing' } }])).toBe(state);
    const other = nextVersion(makeOrder(8, { version: 5 }), 'confirmed');
    expect(run(state, [{ type: 'updated', order: other }])).toBe(state);
  });

  it('phát lại sự kiện tới trong lúc tải, không pulse', () => {
    const state = run(initialOrderState(detail.id), [
      { type: 'requestStarted', id: detail.id, reload: 0 },
      { type: 'updated', order: nextVersion(detail, 'packing') },
      { type: 'loaded', id: detail.id, reload: 0, order: detail },
    ]);
    expect(state.order).toMatchObject({ status: 'packing', customer: CUSTOMER_PROFILE });
    expect(state.pulse).toBeNull();
  });

  it('kết quả của id cũ bị bỏ; 404 → notFound', () => {
    const state = run(initialOrderState('o_1'), [
      { type: 'requestStarted', id: 'o_1', reload: 0 },
      { type: 'requestStarted', id: 'o_7', reload: 0 },
    ]);
    expect(run(state, [{ type: 'loaded', id: 'o_1', reload: 0, order: makeOrderDetail(1) }])).toBe(
      state,
    );
    expect(run(state, [{ type: 'failed', id: 'o_7', reload: 0, notFound: true }]).status).toBe(
      'notFound',
    );
  });
});
