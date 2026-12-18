/**
 * Handler MSW dùng chung cho Customer: handler mặc định của `server` (T17–T19, giữ nguyên hành vi) và
 * handler phiên đăng nhập. Dữ liệu lấy từ `factories.ts` (T20).
 */
import type { MessagesPage } from '@shoppulse/shared-types';
import { http, HttpResponse } from 'msw';

import { API_URL } from '@/lib/config';
import type { CustomerUser } from '@/lib/auth/session';

import { makeConversation, makeCustomerUser } from './factories';

export const api = (path: string) => `${API_URL}${path}`;

/** Khách của phiên test. */
export const CUSTOMER: CustomerUser = makeCustomerUser();

const emptyMessagesPage: MessagesPage = { items: [], hasMore: false };

/**
 * Handler mặc định (giữ lại qua `resetHandlers()`): trang `/orders` là trang mặc định của `TestRoutes`, nên
 * test chỉ kiểm phiên (T17) vẫn có câu trả lời cho `GET /me/orders`. Test đơn hàng (T18) ghi đè bằng
 * `server.use(...)`.
 *
 * Chat (T19): khách đã đăng nhập luôn lấy `GET /me/conversation` (badge chưa đọc), mở widget thì lấy trang tin
 * mới nhất. Mặc định: hội thoại chưa có tin, không có gì chưa đọc. Test chat ghi đè bằng `server.use(...)`.
 */
export const defaultHandlers = [
  http.get(api('/me/orders'), () => HttpResponse.json({ items: [], truncated: false })),
  http.get(api('/me/conversation'), () => HttpResponse.json(makeConversation())),
  http.get(api('/conversations/:id/messages'), () => HttpResponse.json(emptyMessagesPage)),
];

export const sessionBody = (accessToken: string, user: CustomerUser = CUSTOMER) => ({
  accessToken,
  user,
});

/** `/auth/refresh` trả phiên khách với token cho trước. */
export const refreshOk = (accessToken = 'tok-1', onRequest?: (request: Request) => unknown) =>
  http.post(api('/auth/refresh'), async ({ request }) => {
    await onRequest?.(request);
    return HttpResponse.json(sessionBody(accessToken));
  });

/** `/auth/refresh` trả 401 (không có cookie, cookie hết hạn). */
export const refreshRejected = () =>
  http.post(api('/auth/refresh'), () =>
    HttpResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn' } },
      { status: 401 },
    ),
  );
