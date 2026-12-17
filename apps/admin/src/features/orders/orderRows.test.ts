import { createNextState } from '@reduxjs/toolkit';
import { describe, expect, it } from 'vitest';

import { orderUpdated, toOrder } from '@/socket/realtimeEvents.fixtures';

import { detailOf, makeOrder } from './orders.fixtures';
import { mergeOrderFields, orderRowFromCreated } from './orderRows';

describe('orderRowFromCreated', () => {
  it('dòng mới mang tên khách của payload', () => {
    const payload = makeOrder({ customerName: 'Trần Văn A' });
    expect(orderRowFromCreated(payload)).toEqual(payload);
  });
});

describe('mergeOrderFields: Order (order:updated, ack cập nhật trạng thái) gộp vào bản cache', () => {
  const row = makeOrder({ status: 'pending', version: 1 });
  const saved = toOrder({ ...row, status: 'confirmed', version: 2 });

  it('dòng danh sách: đổi trường của Order, giữ customerName', () => {
    const next = createNextState(row, (draft) => {
      mergeOrderFields(draft, saved);
    });
    expect(next).toEqual({ ...saved, customerName: row.customerName });
  });

  it('chi tiết: đổi trường của Order, giữ customer', () => {
    const detail = detailOf(row);
    const next = createNextState(detail, (draft) => {
      mergeOrderFields(draft, saved);
    });
    expect(next).toEqual({ ...saved, customer: detail.customer });
  });

  it('payload order:updated đúng là Order (không có tên khách)', () => {
    const event = orderUpdated(saved);
    expect(event.envelope.payload).not.toHaveProperty('customerName');
  });
});
