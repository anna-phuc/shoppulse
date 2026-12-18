/**
 * Fixture và factory của test Customer phải khớp hợp đồng runtime trong shared-types (T20, D-122).
 * Fixture cũ là object literal có kiểu TS, không qua `parse`; file này chạy chúng qua schema.
 */
import {
  authUserSchema,
  conversationSchema,
  customerSchema,
  messageSchema,
  orderSchema,
} from '@shoppulse/shared-types';
import { describe, expect, it } from 'vitest';

import {
  makeConversation as chatConversation,
  makeMessage as chatMessage,
  makeMessages as chatMessages,
} from '@/components/chat/chat.fixtures';

import {
  CUSTOMER_PROFILE,
  makeOrder as numberedOrder,
  makeOrderDetail as numberedDetail,
  nextVersion,
} from '../orders';
import {
  makeConversation,
  makeCustomer,
  makeCustomerUser,
  makeMessage,
  makeOrder,
  makeOrderDetail,
} from './factories';
import { api, CUSTOMER, server } from './index';

const orderDetailSchema = orderSchema.extend({ customer: customerSchema });

describe('fixture cũ khớp schema shared-types', () => {
  it('phiên và khách của test', () => {
    expect(() => authUserSchema.parse(CUSTOMER)).not.toThrow();
    expect(() => customerSchema.parse(CUSTOMER_PROFILE)).not.toThrow();
  });

  it('đơn đánh số, chi tiết, bản kế tiếp', () => {
    const order = numberedOrder(3);
    expect(() => orderSchema.parse(order)).not.toThrow();
    expect(() => orderDetailSchema.parse(numberedDetail(3))).not.toThrow();
    expect(() => orderSchema.parse(nextVersion(order, 'confirmed'))).not.toThrow();
  });

  it('chat: hội thoại và tin nhắn', () => {
    expect(() => conversationSchema.parse(chatConversation())).not.toThrow();
    expect(() => messageSchema.parse(chatMessage(1))).not.toThrow();
    for (const message of chatMessages(1, 6, true)) {
      expect(() => messageSchema.parse(message)).not.toThrow();
    }
  });

  it('handler mặc định: GET /me/conversation trả hội thoại hợp lệ', async () => {
    const body: unknown = await (await fetch(api('/me/conversation'))).json();
    expect(conversationSchema.parse(body)).toEqual(makeConversation());
    // `server` mặc định vẫn trả danh sách đơn rỗng như trước T20.
    expect(await (await fetch(api('/me/orders'))).json()).toEqual({ items: [], truncated: false });
    expect(server.listHandlers().length).toBeGreaterThanOrEqual(3);
  });
});

describe('factory mới: parse ngay lúc tạo', () => {
  it('mặc định hợp lệ, ghi đè được từng field', () => {
    expect(makeOrder({ status: 'delivered' }).status).toBe('delivered');
    expect(makeOrderDetail({ customerId: 'c_7' }).customer.id).toBe('c_7');
    expect(makeCustomer().name).toBe('Nguyễn Văn Khách');
    expect(makeConversation({ unreadByCustomer: 3 }).unreadByCustomer).toBe(3);
    expect(makeMessage({ sender: 'customer', clientId: 'k_1' }).clientId).toBe('k_1');
    expect(makeCustomerUser()).toEqual(CUSTOMER);
  });

  it.each([
    ['tiền âm', () => makeOrder({ total: -1 })],
    ['trạng thái lạ', () => makeOrder({ status: 'lost' as never })],
    ['ngày không có múi giờ', () => makeOrder({ updatedAt: '18/12/2026' })],
    ['email sai', () => makeCustomer({ email: 'khach' })],
    ['tin quá 1.000 ký tự', () => makeMessage({ text: 'a'.repeat(1001) })],
    ['readAt không phải ISO', () => makeMessage({ readAt: 'hôm qua' })],
    ['hội thoại thiếu customerId', () => makeConversation({ customerId: '' })],
    ['khách thiếu customerId', () => makeCustomerUser({ customerId: '' })],
  ])('ném lỗi khi dữ liệu lệch hợp đồng: %s', (_name, build) => {
    expect(build).toThrow();
  });
});
