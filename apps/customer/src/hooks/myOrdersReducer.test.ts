import type { Order, OrderGroup } from '@shoppulse/shared-types';
import { describe, expect, it } from 'vitest';

import { makeOrder, nextVersion } from '@/test/orders';

import {
  initialMyOrdersState,
  myOrdersReducer,
  type MyOrdersAction,
  type MyOrdersState,
} from './myOrdersReducer';

function ready(group: OrderGroup, orders: Order[], truncated = false): MyOrdersState {
  return run(initialMyOrdersState(group), [
    { type: 'requestStarted', group, reload: 0 },
    { type: 'loaded', group, reload: 0, data: { items: orders, truncated } },
  ]);
}

function run(state: MyOrdersState, actions: MyOrdersAction[]): MyOrdersState {
  return actions.reduce(myOrdersReducer, state);
}

const ids = (state: MyOrdersState) => state.items.map((item) => item.order.id);
const updated = (order: Order): MyOrdersAction => ({
  type: 'event',
  event: { kind: 'updated', order },
});
const created = (order: Order): MyOrdersAction => ({
  type: 'event',
  event: { kind: 'created', order },
});

describe('myOrdersReducer: order:updated', () => {
  const o1 = makeOrder(1, { status: 'confirmed', version: 2 });

  it('chỉ nhận version lớn hơn hẳn: bằng hoặc nhỏ hơn bị bỏ', () => {
    const state = ready('processing', [o1]);
    const same = run(state, [updated({ ...o1, status: 'packing' })]);
    expect(same.items[0]?.order.status).toBe('confirmed');
    const older = run(state, [updated({ ...o1, status: 'pending', version: 1 })]);
    expect(older.items[0]?.order.status).toBe('confirmed');
    const newer = run(state, [updated(nextVersion(o1, 'packing'))]);
    expect(newer.items[0]?.order).toMatchObject({ status: 'packing', version: 3 });
  });

  it('đơn rời nhóm → leaving (trạng thái mới), exitDone mới xoá', () => {
    const state = run(ready('processing', [o1, makeOrder(2)]), [
      updated(nextVersion(o1, 'cancelled')),
    ]);
    expect(state.items[0]).toMatchObject({ leaving: true, order: { status: 'cancelled' } });
    expect(ids(run(state, [{ type: 'exitDone', id: 'o_2' }]))).toEqual(['o_1', 'o_2']);
    expect(ids(run(state, [{ type: 'exitDone', id: 'o_1' }]))).toEqual(['o_2']);
  });

  it('đơn chưa có mà nhóm mới khớp tab → chèn theo createdAt', () => {
    const state = ready('delivered', [
      makeOrder(9, { status: 'delivered' }),
      makeOrder(3, { status: 'delivered' }),
    ]);
    const middle = nextVersion(makeOrder(5, { status: 'shipping' }), 'delivered');
    expect(ids(run(state, [updated(middle)]))).toEqual(['o_9', 'o_5', 'o_3']);
    const oldest = nextVersion(makeOrder(1, { status: 'shipping' }), 'delivered');
    expect(ids(run(state, [updated(oldest)]))).toEqual(['o_9', 'o_3', 'o_1']);
    const other = nextVersion(makeOrder(4), 'confirmed');
    expect(ids(run(state, [updated(other)]))).toEqual(['o_9', 'o_3']);
  });

  it('danh sách bị cắt (truncated): đơn cũ hơn phần tử cuối không chèn, mới hơn thì chèn', () => {
    const state = ready(
      'delivered',
      [makeOrder(9, { status: 'delivered' }), makeOrder(3, { status: 'delivered' })],
      true,
    );
    const oldest = nextVersion(makeOrder(1, { status: 'shipping' }), 'delivered');
    expect(ids(run(state, [updated(oldest)]))).toEqual(['o_9', 'o_3']);
    const newest = nextVersion(makeOrder(20, { status: 'shipping' }), 'delivered');
    expect(ids(run(state, [updated(newest)]))).toEqual(['o_20', 'o_9', 'o_3']);
  });
});

describe('myOrdersReducer: order:created', () => {
  it('chèn đầu tab Đang xử lý, không chèn trùng', () => {
    const state = ready('processing', [makeOrder(1)]);
    const next = run(state, [created(makeOrder(2)), created(makeOrder(2))]);
    expect(ids(next)).toEqual(['o_2', 'o_1']);
    expect(next.lastCreated?.id).toBe('o_2');
  });

  it('tab khác không nhận đơn mới', () => {
    const state = ready('delivered', []);
    expect(ids(run(state, [created(makeOrder(2))]))).toEqual([]);
  });
});

describe('myOrdersReducer: request', () => {
  it('kết quả của khoá cũ (tab khác hoặc lần tải trước) bị bỏ', () => {
    const state = run(initialMyOrdersState('processing'), [
      { type: 'requestStarted', group: 'processing', reload: 0 },
      { type: 'requestStarted', group: 'delivered', reload: 0 },
    ]);
    const stale = run(state, [
      {
        type: 'loaded',
        group: 'processing',
        reload: 0,
        data: { items: [makeOrder(1)], truncated: false },
      },
    ]);
    expect(stale).toBe(state);
    const reloaded = run(ready('processing', [makeOrder(1)]), [{ type: 'reloadRequested' }]);
    const old = run(reloaded, [
      { type: 'loaded', group: 'processing', reload: 0, data: { items: [], truncated: false } },
    ]);
    expect(ids(old)).toEqual(['o_1']);
  });

  it('phát lại sự kiện tới trong lúc tải: mới hơn ảnh chụp thì áp, cũ hơn thì bỏ, đơn mới thì chèn', () => {
    const o1 = makeOrder(1, { status: 'confirmed', version: 2 });
    const o2 = makeOrder(2, { status: 'packing', version: 3 });
    const state = run(initialMyOrdersState('processing'), [
      { type: 'requestStarted', group: 'processing', reload: 0 },
      updated(nextVersion(o1, 'packing')),
      updated({ ...o2, status: 'confirmed', version: 2 }),
      created(makeOrder(3)),
      {
        type: 'loaded',
        group: 'processing',
        reload: 0,
        data: { items: [o2, o1], truncated: false },
      },
    ]);
    expect(state.items.map(({ order }) => [order.id, order.status])).toEqual([
      ['o_3', 'pending'],
      ['o_2', 'packing'],
      ['o_1', 'packing'],
    ]);
    expect(state.held).toEqual([]);
  });

  it('phát lại: đơn rời nhóm bị xoá ngay (không hiệu ứng)', () => {
    const o1 = makeOrder(1, { status: 'shipping', version: 4 });
    const state = run(initialMyOrdersState('processing'), [
      { type: 'requestStarted', group: 'processing', reload: 0 },
      updated(nextVersion(o1, 'delivered')),
      { type: 'loaded', group: 'processing', reload: 0, data: { items: [o1], truncated: false } },
    ]);
    expect(state.items).toEqual([]);
  });

  it('sự kiện tới trước khi request bắt đầu không được phát lại', () => {
    const o1 = makeOrder(1, { status: 'confirmed', version: 2 });
    const before = run(ready('processing', [o1]), [updated(nextVersion(o1, 'packing'))]);
    expect(before.held).toEqual([]);
  });

  it('lỗi khi đang có danh sách → giữ danh sách, báo lỗi nền; lỗi lần đầu → error', () => {
    const shown = run(ready('processing', [makeOrder(1)]), [
      { type: 'reloadRequested' },
      { type: 'requestStarted', group: 'processing', reload: 1 },
      { type: 'failed', group: 'processing', reload: 1 },
    ]);
    expect(shown).toMatchObject({ status: 'ready', backgroundError: true });
    expect(ids(shown)).toEqual(['o_1']);
    const first = run(initialMyOrdersState('processing'), [
      { type: 'requestStarted', group: 'processing', reload: 0 },
      { type: 'failed', group: 'processing', reload: 0 },
    ]);
    expect(first.status).toBe('error');
  });
});
