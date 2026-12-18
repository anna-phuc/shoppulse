/**
 * Handler MSW dùng chung cho Admin (T20), dữ liệu lấy từ `factories.ts`. Không có handler mặc định
 * (như trước T20): test tự `server.use(...)`.
 */
import type { OrderDetail, OrderListItem, Paginated } from '@shoppulse/shared-types';
import { http, HttpResponse } from 'msw';

import { makeAdminUser } from './factories';
import { api } from './index';

/** `GET /orders`: một trang danh sách. */
export const ordersPage = (
  items: OrderListItem[],
  extra: Partial<Omit<Paginated<OrderListItem>, 'items'>> = {},
) =>
  http.get(api('/orders'), () =>
    HttpResponse.json<Paginated<OrderListItem>>({
      items,
      page: 1,
      pageSize: 20,
      total: items.length,
      ...extra,
    }),
  );

/** `GET /orders/:id`: trả `detail` khi đúng id, không thì 404 như server. */
export const orderDetail = (detail: OrderDetail) =>
  http.get(api('/orders/:id'), ({ params }) =>
    params.id === detail.id
      ? HttpResponse.json(detail)
      : HttpResponse.json(
          { error: { code: 'NOT_FOUND', message: 'Không tìm thấy đơn hàng' } },
          { status: 404 },
        ),
  );

/** `/auth/refresh` trả phiên admin với token cho trước. */
export const refreshOk = (accessToken = 'tok-admin') =>
  http.post(api('/auth/refresh'), () => HttpResponse.json({ accessToken, user: makeAdminUser() }));

/** `/auth/refresh` trả 401 (không có cookie, cookie hết hạn). */
export const refreshRejected = () =>
  http.post(api('/auth/refresh'), () =>
    HttpResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn' } },
      { status: 401 },
    ),
  );
