import { describe, expect, it } from 'vitest';

import {
  BULK_STATUS_MAX_ITEMS,
  bulkUpdateOrderStatusSchema,
  kpiSeriesQuerySchema,
  meOrdersQuerySchema,
  messagesQuerySchema,
  productsQuerySchema,
  updateProductSchema,
} from './requests';

const items = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `ord_${i}`, version: 1 }));

describe('bulkUpdateOrderStatusSchema', () => {
  it('nhận 1 đến 50 đơn', () => {
    expect(
      bulkUpdateOrderStatusSchema.parse({ items: items(1), to: 'confirmed' }).items,
    ).toHaveLength(1);
    expect(
      bulkUpdateOrderStatusSchema.parse({ items: items(BULK_STATUS_MAX_ITEMS), to: 'confirmed' })
        .items,
    ).toHaveLength(50);
  });

  it.each([
    ['rỗng', { items: [], to: 'confirmed' }],
    ['51 đơn', { items: items(51), to: 'confirmed' }],
    [
      'id trùng',
      {
        items: [
          { id: 'a', version: 1 },
          { id: 'a', version: 2 },
        ],
        to: 'confirmed',
      },
    ],
    ['version 0', { items: [{ id: 'a', version: 0 }], to: 'confirmed' }],
    ['trạng thái lạ', { items: items(1), to: 'refunded' }],
  ])('từ chối: %s', (_label, input) => {
    expect(bulkUpdateOrderStatusSchema.safeParse(input).success).toBe(false);
  });
});

describe('productsQuerySchema', () => {
  it.each([
    [{}, undefined],
    [{ lowStock: '' }, undefined],
    [{ lowStock: 'true' }, true],
    [{ lowStock: 'false' }, false],
  ])('%j → lowStock = %s', (input, expected) => {
    expect(productsQuerySchema.parse(input).lowStock).toBe(expected);
  });

  it.each(['1', 'yes', 'TRUE'])('từ chối lowStock=%s', (value) => {
    expect(productsQuerySchema.safeParse({ lowStock: value }).success).toBe(false);
  });
});

describe('updateProductSchema', () => {
  it('chỉ nhận lowStockThreshold nguyên 0–1000', () => {
    expect(updateProductSchema.parse({ lowStockThreshold: 0 })).toEqual({ lowStockThreshold: 0 });
    expect(updateProductSchema.parse({ lowStockThreshold: 1000 })).toEqual({
      lowStockThreshold: 1000,
    });
  });

  it.each([
    ['âm', { lowStockThreshold: -1 }],
    ['quá 1000', { lowStockThreshold: 1001 }],
    ['số thực', { lowStockThreshold: 2.5 }],
    ['chuỗi', { lowStockThreshold: '5' }],
    ['key lạ', { lowStockThreshold: 5, price: 1 }],
    ['thiếu', {}],
  ])('từ chối: %s', (_label, input) => {
    expect(updateProductSchema.safeParse(input).success).toBe(false);
  });
});

describe('kpiSeriesQuerySchema', () => {
  it('mặc định 24h, từ chối range khác', () => {
    expect(kpiSeriesQuerySchema.parse({})).toEqual({ range: '24h' });
    expect(kpiSeriesQuerySchema.parse({ range: '' })).toEqual({ range: '24h' });
    expect(kpiSeriesQuerySchema.safeParse({ range: '7d' }).success).toBe(false);
  });
});

describe('messagesQuerySchema', () => {
  it('mặc định limit 30, before tuỳ chọn', () => {
    expect(messagesQuerySchema.parse({})).toEqual({ before: undefined, limit: 30 });
    expect(messagesQuerySchema.parse({ before: 'msg_1', limit: '50' })).toEqual({
      before: 'msg_1',
      limit: 50,
    });
    expect(messagesQuerySchema.parse({ before: '' }).before).toBeUndefined();
  });

  it.each(['0', '51', 'abc', '2.5'])('từ chối limit=%s', (limit) => {
    expect(messagesQuerySchema.safeParse({ limit }).success).toBe(false);
  });
});

describe('meOrdersQuerySchema', () => {
  it('group tuỳ chọn, chỉ nhận 3 nhóm', () => {
    expect(meOrdersQuerySchema.parse({}).group).toBeUndefined();
    expect(meOrdersQuerySchema.parse({ group: 'processing' }).group).toBe('processing');
    expect(meOrdersQuerySchema.safeParse({ group: 'shipping' }).success).toBe(false);
  });
});
