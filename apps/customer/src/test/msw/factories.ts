/**
 * Factory dữ liệu test cho Customer (T20). Mỗi hàm dựng object mặc định, cho ghi đè từng field, rồi
 * `schema.parse` của shared-types trước khi trả: dữ liệu lệch hợp đồng ném lỗi ngay tại chỗ tạo.
 *
 * Mặc định là khách của phiên test (`CUSTOMER`, `c_1`) và hội thoại `cv_1`, giống các handler mặc định.
 * Fixture cũ (`test/orders.ts`, `components/chat/chat.fixtures.ts`) được canh bằng
 * `fixtures.schema.test.ts`.
 */
import {
  authUserSchema,
  conversationSchema,
  customerSchema,
  messageSchema,
  orderSchema,
  type Conversation,
  type Customer,
  type Message,
  type Order,
  type OrderDetail,
} from '@shoppulse/shared-types';

import type { CustomerUser } from '@/lib/auth/session';

export const FACTORY_TIME = '2026-12-18T03:00:00.000Z';

export function makeCustomerUser(overrides: Partial<CustomerUser> = {}): CustomerUser {
  const user = authUserSchema.parse({
    id: 'u_khach',
    email: 'khach@shoppulse.dev',
    role: 'customer',
    customerId: 'c_1',
    ...overrides,
  });
  if (user.role !== 'customer') throw new Error('makeCustomerUser: role phải là customer');
  return user;
}

export function makeCustomer(overrides: Partial<Customer> = {}): Customer {
  return customerSchema.parse({
    id: 'c_1',
    name: 'Nguyễn Văn Khách',
    email: 'khach@shoppulse.dev',
    phone: '0900000001',
    ...overrides,
  });
}

export function makeOrder(overrides: Partial<Order> = {}): Order {
  return orderSchema.parse({
    id: 'o_1',
    code: 'SP0001',
    customerId: 'c_1',
    items: [{ productId: 'p_1', name: 'Áo thun', qty: 2, price: 150_000, cost: 90_000 }],
    total: 300_000,
    status: 'pending',
    createdAt: FACTORY_TIME,
    updatedAt: FACTORY_TIME,
    version: 1,
    ...overrides,
  });
}

/** `GET /orders/:id`: đơn kèm `customer` (khách khớp `customerId` của đơn). */
export function makeOrderDetail(
  overrides: Partial<Order> = {},
  customer: Partial<Customer> = {},
): OrderDetail {
  const order = makeOrder(overrides);
  return { ...order, customer: makeCustomer({ id: order.customerId, ...customer }) };
}

export function makeConversation(overrides: Partial<Conversation> = {}): Conversation {
  return conversationSchema.parse({
    id: 'cv_1',
    customerId: 'c_1',
    unreadByAdmin: 0,
    unreadByCustomer: 0,
    lastMessageAt: null,
    ...overrides,
  });
}

export function makeMessage(overrides: Partial<Message> = {}): Message {
  return messageSchema.parse({
    id: 'm_1',
    conversationId: 'cv_1',
    sender: 'admin',
    text: 'Shop đã nhận đơn của bạn ạ.',
    clientId: null,
    createdAt: FACTORY_TIME,
    readAt: null,
    ...overrides,
  });
}
