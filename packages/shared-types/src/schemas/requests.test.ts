import { describe, expect, it } from 'vitest';

import { LIMITS } from '../constants';
import {
  chatReadSchema,
  chatSendSchema,
  chatTypingSchema,
  loginSchema,
  logoutSchema,
  ordersQuerySchema,
  refreshSchema,
  setSimulatorModeSchema,
  syncSinceSchema,
  updateOrderStatusBodySchema,
  updateOrderStatusSchema,
} from './requests';

describe('updateOrderStatusSchema', () => {
  it('nhận payload hợp lệ', () => {
    const input = { orderId: 'ord_1', to: 'confirmed', version: 3 };
    expect(updateOrderStatusSchema.parse(input)).toEqual(input);
  });

  it.each([
    ['thiếu orderId', { to: 'confirmed', version: 1 }],
    ['trạng thái không tồn tại', { orderId: 'ord_1', to: 'refunded', version: 1 }],
    ['version = 0', { orderId: 'ord_1', to: 'confirmed', version: 0 }],
    ['version không nguyên', { orderId: 'ord_1', to: 'confirmed', version: 1.5 }],
    ['version là chuỗi', { orderId: 'ord_1', to: 'confirmed', version: '2' }],
  ])('từ chối: %s', (_label, input) => {
    expect(updateOrderStatusSchema.safeParse(input).success).toBe(false);
  });

  it('bản body REST không cần orderId', () => {
    expect(updateOrderStatusBodySchema.parse({ to: 'packing', version: 2 })).toEqual({
      to: 'packing',
      version: 2,
    });
    expect(updateOrderStatusBodySchema.safeParse({ to: 'packing' }).success).toBe(false);
  });
});

describe('chatSendSchema', () => {
  const base = { conversationId: 'conv_1', clientId: 'c_1' };

  it('nhận tin hợp lệ và trim khoảng trắng hai đầu', () => {
    expect(chatSendSchema.parse({ ...base, text: '  Xin chào  ' })).toEqual({
      ...base,
      text: 'Xin chào',
    });
  });

  it('từ chối chuỗi rỗng và chuỗi toàn khoảng trắng', () => {
    expect(chatSendSchema.safeParse({ ...base, text: '' }).success).toBe(false);
    expect(chatSendSchema.safeParse({ ...base, text: ' \n\t  ' }).success).toBe(false);
  });

  it(`nhận đúng ${LIMITS.CHAT_MAX_LENGTH} ký tự, từ chối ${LIMITS.CHAT_MAX_LENGTH + 1}`, () => {
    expect(LIMITS.CHAT_MAX_LENGTH).toBe(1000);
    expect(chatSendSchema.safeParse({ ...base, text: 'a'.repeat(1000) }).success).toBe(true);
    expect(chatSendSchema.safeParse({ ...base, text: 'a'.repeat(1001) }).success).toBe(false);
  });

  it('giới hạn tính sau khi trim', () => {
    expect(chatSendSchema.safeParse({ ...base, text: ` ${'a'.repeat(1000)} ` }).success).toBe(true);
  });

  it.each([
    ['thiếu clientId', { conversationId: 'conv_1', text: 'hi' }],
    ['conversationId rỗng', { conversationId: '', clientId: 'c_1', text: 'hi' }],
    ['text không phải chuỗi', { ...base, text: 42 }],
  ])('từ chối: %s', (_label, input) => {
    expect(chatSendSchema.safeParse(input).success).toBe(false);
  });
});

describe('chatTypingSchema', () => {
  it('nhận payload hợp lệ', () => {
    expect(chatTypingSchema.parse({ conversationId: 'conv_1', isTyping: true })).toEqual({
      conversationId: 'conv_1',
      isTyping: true,
    });
  });

  it.each([
    ['thiếu isTyping', { conversationId: 'conv_1' }],
    ['isTyping là chuỗi', { conversationId: 'conv_1', isTyping: 'true' }],
  ])('từ chối: %s', (_label, input) => {
    expect(chatTypingSchema.safeParse(input).success).toBe(false);
  });
});

describe('chatReadSchema', () => {
  it('nhận payload hợp lệ', () => {
    expect(chatReadSchema.parse({ conversationId: 'conv_1' })).toEqual({
      conversationId: 'conv_1',
    });
  });

  it.each([
    ['thiếu conversationId', {}],
    ['conversationId là số', { conversationId: 1 }],
  ])('từ chối: %s', (_label, input) => {
    expect(chatReadSchema.safeParse(input).success).toBe(false);
  });
});

describe('syncSinceSchema', () => {
  it.each([0, 1, 999_999])('nhận lastSeq = %d', (lastSeq) => {
    expect(syncSinceSchema.parse({ lastSeq })).toEqual({ lastSeq });
  });

  it.each([
    ['thiếu lastSeq', {}],
    ['lastSeq âm', { lastSeq: -1 }],
    ['lastSeq không nguyên', { lastSeq: 1.2 }],
    ['lastSeq là chuỗi', { lastSeq: '5' }],
  ])('từ chối: %s', (_label, input) => {
    expect(syncSinceSchema.safeParse(input).success).toBe(false);
  });
});

describe('loginSchema', () => {
  it('nhận thông tin hợp lệ, chuẩn hoá email', () => {
    expect(
      loginSchema.parse({ email: '  Admin@ShopPulse.dev ', password: 'secret', audience: 'admin' }),
    ).toEqual({
      email: 'admin@shoppulse.dev',
      password: 'secret',
      audience: 'admin',
    });
  });

  it('nhận audience customer', () => {
    expect(
      loginSchema.parse({ email: 'a@b.vn', password: 'x', audience: 'customer' }).audience,
    ).toBe('customer');
  });

  // Mỗi trường hợp chỉ sai đúng một field, để biết chắc field đó bị từ chối.
  it.each([
    ['thiếu password', { email: 'a@b.vn', audience: 'admin' }],
    ['email sai định dạng', { email: 'khong-phai-email', password: 'x', audience: 'admin' }],
    ['password rỗng', { email: 'a@b.vn', password: '', audience: 'admin' }],
    ['password quá dài', { email: 'a@b.vn', password: 'x'.repeat(129), audience: 'admin' }],
    ['thiếu audience', { email: 'a@b.vn', password: 'x' }],
    ['audience lạ', { email: 'a@b.vn', password: 'x', audience: 'staff' }],
  ])('từ chối: %s', (_label, input) => {
    expect(loginSchema.safeParse(input).success).toBe(false);
  });
});

describe.each([
  ['refreshSchema', refreshSchema],
  ['logoutSchema', logoutSchema],
])('%s', (_name, schema) => {
  it.each(['admin', 'customer'] as const)('nhận audience %s', (audience) => {
    expect(schema.parse({ audience })).toEqual({ audience });
  });

  it.each([
    ['body rỗng', {}],
    ['audience lạ', { audience: 'staff' }],
    ['audience viết hoa', { audience: 'Admin' }],
    ['không phải object', 'admin'],
  ])('từ chối: %s', (_label, input) => {
    expect(schema.safeParse(input).success).toBe(false);
  });
});

describe('ordersQuerySchema', () => {
  it('query rỗng → giá trị mặc định', () => {
    expect(ordersQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 20,
      sort: 'createdAt:desc',
    });
  });

  it('ép kiểu từ object kiểu query string', () => {
    expect(
      ordersQuerySchema.parse({
        page: '2',
        pageSize: '50',
        status: 'pending,shipping',
        q: '  SP-001 ',
        customerId: 'c_1',
        from: '2026-12-01',
        to: '2026-12-11',
        sort: 'total:asc',
      }),
    ).toEqual({
      page: 2,
      pageSize: 50,
      status: ['pending', 'shipping'],
      q: 'SP-001',
      customerId: 'c_1',
      from: '2026-12-01',
      to: '2026-12-11',
      sort: 'total:asc',
    });
  });

  it('status nhận cả mảng (key lặp lại), bỏ trùng và khoảng trắng', () => {
    expect(
      ordersQuerySchema.parse({ status: ['pending', 'shipping, pending', ' delivered '] }).status,
    ).toEqual(['pending', 'shipping', 'delivered']);
  });

  it('chuỗi rỗng được coi như không truyền', () => {
    expect(
      ordersQuerySchema.parse({ page: '', pageSize: '', status: '', q: '  ', from: '', sort: '' }),
    ).toEqual({ page: 1, pageSize: 20, sort: 'createdAt:desc' });
  });

  it('customerId rỗng hoặc toàn khoảng trắng → không lọc', () => {
    expect(ordersQuerySchema.parse({ customerId: '' }).customerId).toBeUndefined();
    expect(ordersQuerySchema.parse({ customerId: '   ' }).customerId).toBeUndefined();
    expect(ordersQuerySchema.parse({ customerId: 'cm9x0abc' }).customerId).toBe('cm9x0abc');
  });

  it('nhận số thật (không phải chuỗi) cho page/pageSize', () => {
    expect(ordersQuerySchema.parse({ page: 3, pageSize: 10 })).toMatchObject({
      page: 3,
      pageSize: 10,
    });
  });

  it.each([
    ['page = 0', { page: '0' }],
    ['page không phải số', { page: 'abc' }],
    ['page không nguyên', { page: '1.5' }],
    ['pageSize < 10', { pageSize: '9' }],
    ['pageSize > 100', { pageSize: '101' }],
    ['status không tồn tại', { status: 'pending,refunded' }],
    ['q quá 100 ký tự', { q: 'x'.repeat(101) }],
    ['customerId quá 128 ký tự', { customerId: 'c'.repeat(129) }],
    ['customerId lặp lại thành mảng', { customerId: ['c_1', 'c_2'] }],
    ['from không phải ISO date', { from: '11/12/2026' }],
    ['to là datetime thay vì date', { to: '2026-12-11T00:00:00Z' }],
    ['from > to', { from: '2026-12-11', to: '2026-12-01' }],
    ['sort không hỗ trợ', { sort: 'code:asc' }],
    ['page lặp lại thành mảng', { page: ['1', '2'] }],
  ])('từ chối: %s', (_label, input) => {
    expect(ordersQuerySchema.safeParse(input).success).toBe(false);
  });

  it('pageSize nhận biên 10 và 100', () => {
    expect(ordersQuerySchema.parse({ pageSize: '10' }).pageSize).toBe(10);
    expect(ordersQuerySchema.parse({ pageSize: '100' }).pageSize).toBe(100);
  });

  it('bỏ qua key lạ', () => {
    expect(ordersQuerySchema.parse({ foo: 'bar' })).not.toHaveProperty('foo');
  });
});

describe('setSimulatorModeSchema', () => {
  it.each(['normal', 'burst', 'paused'])('nhận mode %s', (mode) => {
    expect(setSimulatorModeSchema.parse({ mode })).toEqual({ mode });
  });

  it.each([
    ['mode không tồn tại', { mode: 'fast' }],
    ['thiếu mode', {}],
    ['mode viết hoa', { mode: 'BURST' }],
    ['key lạ', { mode: 'burst', durationMs: 1000 }],
  ])('từ chối: %s', (_label, input) => {
    expect(setSimulatorModeSchema.safeParse(input).success).toBe(false);
  });
});
