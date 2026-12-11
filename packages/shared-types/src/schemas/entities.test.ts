import { describe, expect, it } from 'vitest';

import {
  authUserSchema,
  conversationSchema,
  kpiSnapshotSchema,
  messageSchema,
  orderSchema,
  productSchema,
} from './entities';

const NOW = '2026-12-11T08:00:00.000Z';

const validOrder = {
  id: 'ord_1',
  code: 'SP-0001',
  customerId: 'cus_1',
  items: [{ productId: 'prd_1', name: 'Áo thun', qty: 2, price: 150_000, cost: 90_000 }],
  total: 300_000,
  status: 'pending',
  createdAt: NOW,
  updatedAt: '2026-12-11T15:00:00+07:00',
  version: 1,
};

describe('orderSchema', () => {
  it('nhận đơn hợp lệ', () => {
    expect(orderSchema.parse(validOrder)).toEqual(validOrder);
  });

  it.each([
    ['tiền có phần lẻ', { total: 300_000.5 }],
    ['tiền âm', { total: -1 }],
    ['version = 0', { version: 0 }],
    ['không có dòng hàng', { items: [] }],
    ['createdAt không phải ISO', { createdAt: '11/12/2026' }],
    ['createdAt thiếu múi giờ', { createdAt: '2026-12-11T08:00:00' }],
    ['status lạ', { status: 'refunded' }],
    ['qty = 0', { items: [{ ...validOrder.items[0], qty: 0 }] }],
  ])('từ chối: %s', (_label, patch) => {
    expect(orderSchema.safeParse({ ...validOrder, ...patch }).success).toBe(false);
  });
});

describe('productSchema', () => {
  const product = {
    id: 'prd_1',
    name: 'Áo thun',
    sku: 'AT-01',
    price: 150_000,
    cost: 90_000,
    stock: 0,
    lowStockThreshold: 5,
  };

  it('nhận sản phẩm hợp lệ (stock = 0)', () => {
    expect(productSchema.parse(product)).toEqual(product);
  });

  it('từ chối stock âm và giá có phần lẻ', () => {
    expect(productSchema.safeParse({ ...product, stock: -1 }).success).toBe(false);
    expect(productSchema.safeParse({ ...product, price: 1.5 }).success).toBe(false);
  });
});

describe('messageSchema', () => {
  const message = {
    id: 'msg_1',
    conversationId: 'conv_1',
    sender: 'customer',
    text: 'Đơn của tôi đâu rồi?',
    clientId: null,
    createdAt: NOW,
    readAt: null,
  };

  it('nhận tin do server tạo (clientId, readAt = null)', () => {
    expect(messageSchema.parse(message)).toEqual(message);
  });

  it('từ chối sender lạ và text toàn khoảng trắng', () => {
    expect(messageSchema.safeParse({ ...message, sender: 'bot' }).success).toBe(false);
    expect(messageSchema.safeParse({ ...message, text: '   ' }).success).toBe(false);
  });
});

describe('conversationSchema', () => {
  it('lastMessageAt có thể null', () => {
    const conversation = {
      id: 'conv_1',
      customerId: 'cus_1',
      unreadByAdmin: 0,
      unreadByCustomer: 2,
      lastMessageAt: null,
    };
    expect(conversationSchema.parse(conversation)).toEqual(conversation);
    expect(conversationSchema.safeParse({ ...conversation, unreadByAdmin: -1 }).success).toBe(
      false,
    );
  });
});

describe('kpiSnapshotSchema', () => {
  it('estimatedProfit được âm, revenue thì không', () => {
    const kpi = { revenue: 0, orders: 0, aov: 0, estimatedProfit: -50_000, at: NOW };
    expect(kpiSnapshotSchema.parse(kpi)).toEqual(kpi);
    expect(kpiSnapshotSchema.safeParse({ ...kpi, revenue: -1 }).success).toBe(false);
  });
});

describe('authUserSchema', () => {
  it('nhận admin với customerId = null và customer có customerId', () => {
    const admin = { id: 'u_1', email: 'admin@shoppulse.dev', role: 'admin', customerId: null };
    const customer = {
      id: 'u_2',
      email: 'an@shoppulse.dev',
      role: 'customer',
      customerId: 'cus_1',
    };
    expect(authUserSchema.parse(admin)).toEqual(admin);
    expect(authUserSchema.parse(customer)).toEqual(customer);
  });

  it.each([
    [
      'admin thiếu field customerId (JSON phải phẳng)',
      { id: 'u_1', email: 'a@b.vn', role: 'admin' },
    ],
    ['admin có customerId', { id: 'u_1', email: 'a@b.vn', role: 'admin', customerId: 'cus_1' }],
    [
      'customer thiếu customerId',
      { id: 'u_2', email: 'a@b.vn', role: 'customer', customerId: null },
    ],
    ['role lạ', { id: 'u_3', email: 'a@b.vn', role: 'staff', customerId: null }],
  ])('từ chối: %s', (_label, input) => {
    expect(authUserSchema.safeParse(input).success).toBe(false);
  });
});
