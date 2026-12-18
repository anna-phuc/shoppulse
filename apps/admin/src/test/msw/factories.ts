/**
 * Factory dữ liệu test cho Admin (T20). Mỗi hàm dựng object mặc định, cho ghi đè từng field, rồi
 * `schema.parse` của shared-types trước khi trả: dữ liệu lệch hợp đồng (ngày không ISO, tiền âm, tin quá
 * 1.000 ký tự, …) ném lỗi ngay tại chỗ tạo thay vì làm test xanh với dữ liệu server không bao giờ gửi.
 *
 * Test mới dùng các hàm này; fixture cũ trong `features/<tên>/<tên>.fixtures.ts` được canh bằng
 * `fixtures.schema.test.ts`.
 */
import {
  authUserSchema,
  conversationSchema,
  customerSchema,
  kpiSnapshotSchema,
  messageSchema,
  orderSchema,
  productSchema,
  type AuthUser,
  type Conversation,
  type Customer,
  type KpiSnapshot,
  type Message,
  type Order,
  type OrderDetail,
  type OrderListItem,
  type Product,
} from '@shoppulse/shared-types';

export const FACTORY_TIME = '2026-12-18T03:00:00.000Z';

/** Tên khách hiển thị: cùng ràng buộc với `customer.name`. */
const nameSchema = customerSchema.shape.name;

export function makeCustomer(overrides: Partial<Customer> = {}): Customer {
  return customerSchema.parse({
    id: 'c_1',
    name: 'Nguyễn Văn An',
    email: 'an@example.com',
    phone: '0901234567',
    ...overrides,
  });
}

export function makeProduct(overrides: Partial<Product> = {}): Product {
  return productSchema.parse({
    id: 'p_1',
    name: 'Áo thun basic',
    sku: 'AT-001',
    price: 150_000,
    cost: 90_000,
    stock: 50,
    lowStockThreshold: 10,
    ...overrides,
  });
}

export function makeOrder(overrides: Partial<Order> = {}): Order {
  return orderSchema.parse({
    id: 'o_1',
    code: 'SP0001',
    customerId: 'c_1',
    items: [{ productId: 'p_1', name: 'Áo thun basic', qty: 2, price: 150_000, cost: 90_000 }],
    total: 300_000,
    status: 'pending',
    createdAt: FACTORY_TIME,
    updatedAt: FACTORY_TIME,
    version: 1,
    ...overrides,
  });
}

/** Dòng của `GET /orders`: đơn kèm `customerName`. */
export function makeOrderListItem(overrides: Partial<OrderListItem> = {}): OrderListItem {
  const { customerName = 'Nguyễn Văn An', ...order } = overrides;
  return { ...makeOrder(order), customerName: nameSchema.parse(customerName) };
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
    sender: 'customer',
    text: 'Shop ơi đơn của mình tới đâu rồi?',
    clientId: null,
    createdAt: FACTORY_TIME,
    readAt: null,
    ...overrides,
  });
}

export function makeKpiSnapshot(overrides: Partial<KpiSnapshot> = {}): KpiSnapshot {
  return kpiSnapshotSchema.parse({
    revenue: 12_500_000,
    orders: 25,
    aov: 500_000,
    estimatedProfit: 3_100_000,
    at: FACTORY_TIME,
    ...overrides,
  });
}

export function makeAdminUser(overrides: Partial<Extract<AuthUser, { role: 'admin' }>> = {}) {
  return authUserSchema.parse({
    id: 'u_admin',
    email: 'admin@shoppulse.dev',
    role: 'admin',
    customerId: null,
    ...overrides,
  });
}
