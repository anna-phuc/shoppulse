/**
 * Fixture và factory của test Admin phải khớp hợp đồng runtime trong shared-types (T20, D-122).
 *
 * Fixture cũ (`features/<tên>/<tên>.fixtures.ts`) là object literal có kiểu TS, không qua `parse`: kiểu
 * đúng không bảo đảm ngày ISO có múi giờ, tiền nguyên không âm, `items` không rỗng… File này chạy
 * chúng qua schema, nên fixture lệch hợp đồng làm đỏ ở đây thay vì làm test component xanh với dữ liệu
 * server không bao giờ gửi.
 */
import {
  conversationSchema,
  customerSchema,
  kpiSnapshotSchema,
  messageSchema,
  orderSchema,
  productSchema,
} from '@shoppulse/shared-types';
import { describe, expect, it } from 'vitest';

import {
  makeConversation as inboxConversation,
  makeMessage as inboxMessage,
  makeMessages as inboxMessages,
} from '@/features/inbox/inbox.fixtures';
import {
  makeProduct as inventoryProduct,
  productCatalog,
} from '@/features/inventory/inventory.fixtures';
import { kpiToday, snapshot } from '@/features/kpi/kpi.fixtures';
import { CUSTOMER, detailOf, makeOrder as ordersRow } from '@/features/orders/orders.fixtures';
import { RECENT_ROWS } from '@/features/overview/overview.fixtures';
import { toOrder } from '@/socket/realtimeEvents.fixtures';

import {
  makeAdminUser,
  makeConversation,
  makeCustomer,
  makeKpiSnapshot,
  makeMessage,
  makeOrder,
  makeOrderDetail,
  makeOrderListItem,
  makeProduct,
} from './factories';
import { orderDetail, ordersPage, refreshOk, refreshRejected } from './handlers';
import { api, server } from './index';

const orderListItemSchema = orderSchema.extend({ customerName: customerSchema.shape.name });
const orderDetailSchema = orderSchema.extend({ customer: customerSchema });
const conversationListItemSchema = conversationSchema.extend({
  customerName: customerSchema.shape.name,
});

describe('fixture cũ khớp schema shared-types', () => {
  it('orders: dòng danh sách, chi tiết, khách', () => {
    const row = ordersRow();
    expect(() => orderListItemSchema.parse(row)).not.toThrow();
    expect(() => orderDetailSchema.parse(detailOf(row))).not.toThrow();
    expect(() => customerSchema.parse(CUSTOMER)).not.toThrow();
    expect(() => orderSchema.parse(toOrder(row))).not.toThrow();
  });

  it('overview: 10 dòng "Đơn mới nhất"', () => {
    for (const row of RECENT_ROWS) expect(() => orderListItemSchema.parse(row)).not.toThrow();
  });

  it('inbox: hội thoại và tin nhắn', () => {
    expect(() => conversationListItemSchema.parse(inboxConversation({ id: 'cv_9' }))).not.toThrow();
    expect(() => messageSchema.parse(inboxMessage({ conversationId: 'cv_9' }))).not.toThrow();
    for (const message of inboxMessages('cv_9', 3)) {
      expect(() => messageSchema.parse(message)).not.toThrow();
    }
  });

  it('inventory: sản phẩm và danh mục', () => {
    expect(() => productSchema.parse(inventoryProduct({ id: 'p_9' }))).not.toThrow();
    for (const product of productCatalog())
      expect(() => productSchema.parse(product)).not.toThrow();
  });

  it('kpi: snapshot và today', () => {
    expect(() => kpiSnapshotSchema.parse(snapshot())).not.toThrow();
    expect(() => kpiSnapshotSchema.parse(kpiToday())).not.toThrow();
  });
});

describe('factory mới: parse ngay lúc tạo', () => {
  it('mặc định hợp lệ, ghi đè được từng field', () => {
    expect(makeOrder({ status: 'shipping' }).status).toBe('shipping');
    expect(makeOrderListItem({ customerName: 'Trần Thị Bình' }).customerName).toBe('Trần Thị Bình');
    expect(makeOrderDetail({ customerId: 'c_7' }).customer.id).toBe('c_7');
    expect(makeCustomer().email).toBe('an@example.com');
    expect(makeProduct({ stock: 0 }).stock).toBe(0);
    expect(makeConversation({ unreadByAdmin: 2 }).unreadByAdmin).toBe(2);
    expect(makeMessage({ sender: 'admin' }).sender).toBe('admin');
    expect(makeKpiSnapshot({ estimatedProfit: -1 }).estimatedProfit).toBe(-1);
    expect(makeAdminUser().customerId).toBeNull();
  });

  it.each([
    ['tiền âm', () => makeOrder({ total: -1 })],
    ['đơn không có dòng hàng', () => makeOrder({ items: [] })],
    ['ngày không có múi giờ', () => makeOrder({ createdAt: '2026-12-18 10:00' })],
    ['version 0', () => makeOrder({ version: 0 })],
    ['tên khách rỗng', () => makeOrderListItem({ customerName: '  ' })],
    ['email sai', () => makeCustomer({ email: 'không-phải-email' })],
    ['tồn kho âm', () => makeProduct({ stock: -1 })],
    ['tin quá 1.000 ký tự', () => makeMessage({ text: 'a'.repeat(1001) })],
    ['tin chỉ có khoảng trắng', () => makeMessage({ text: '   ' })],
    ['đếm chưa đọc âm', () => makeConversation({ unreadByCustomer: -1 })],
    ['số đơn KPI lẻ', () => makeKpiSnapshot({ orders: 1.5 })],
  ])('ném lỗi khi dữ liệu lệch hợp đồng: %s', (_name, build) => {
    expect(build).toThrow();
  });
});

describe('handler dùng chung', () => {
  it('ordersPage trả trang với total mặc định bằng số dòng', async () => {
    const items = [makeOrderListItem(), makeOrderListItem({ id: 'o_2', code: 'SP0002' })];
    server.use(ordersPage(items));
    const body: unknown = await (await fetch(api('/orders?page=1'))).json();
    expect(body).toEqual({ items, page: 1, pageSize: 20, total: 2 });
  });

  it('orderDetail trả đúng đơn, id khác thì 404', async () => {
    const detail = makeOrderDetail({ id: 'o_5' });
    server.use(orderDetail(detail));
    expect(await (await fetch(api('/orders/o_5'))).json()).toEqual(detail);
    expect((await fetch(api('/orders/o_6'))).status).toBe(404);
  });

  it('refreshOk trả phiên admin, refreshRejected trả 401', async () => {
    server.use(refreshOk('tok-9'));
    expect(await (await fetch(api('/auth/refresh'), { method: 'POST' })).json()).toEqual({
      accessToken: 'tok-9',
      user: makeAdminUser(),
    });
    server.use(refreshRejected());
    expect((await fetch(api('/auth/refresh'), { method: 'POST' })).status).toBe(401);
  });
});
