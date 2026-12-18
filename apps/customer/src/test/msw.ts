import type { Conversation, MessagesPage } from '@shoppulse/shared-types';
import { http, HttpResponse } from 'msw';
import { vi } from 'vitest';
import { setupServer } from 'msw/node';

import { API_URL } from '@/lib/config';
import type { CustomerUser } from '@/lib/auth/session';

export const api = (path: string) => `${API_URL}${path}`;

/**
 * Handler mặc định (giữ lại qua `resetHandlers()`): trang `/orders` là trang mặc định của `TestRoutes`, nên
 * test chỉ kiểm phiên (T17) vẫn có câu trả lời cho `GET /me/orders`. Test đơn hàng (T18) ghi đè bằng
 * `server.use(...)`.
 *
 * Chat (T19): khách đã đăng nhập luôn lấy `GET /me/conversation` (badge chưa đọc), mở widget thì lấy trang tin
 * mới nhất. Mặc định: hội thoại chưa có tin, không có gì chưa đọc. Test chat ghi đè bằng `server.use(...)`.
 */
const defaultConversation: Conversation = {
  id: 'cv_1',
  customerId: 'c_1',
  unreadByAdmin: 0,
  unreadByCustomer: 0,
  lastMessageAt: null,
};
const emptyMessagesPage: MessagesPage = { items: [], hasMore: false };

const defaultHandlers = [
  http.get(api('/me/orders'), () => HttpResponse.json({ items: [], truncated: false })),
  http.get(api('/me/conversation'), () => HttpResponse.json(defaultConversation)),
  http.get(api('/conversations/:id/messages'), () => HttpResponse.json(emptyMessagesPage)),
];

/** Server MSW dùng chung; mỗi test tự `server.use(...)` handler của mình. */
export const server = setupServer(...defaultHandlers);

export const CUSTOMER: CustomerUser = {
  id: 'u_khach',
  email: 'khach@shoppulse.dev',
  role: 'customer',
  customerId: 'c_1',
};

/** Promise mở từ bên ngoài: chờ "server đã nhận request" hoặc giữ response tới khi muốn. */
export function deferred<T = void>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

export type RecordedRequest = {
  path: string;
  body: unknown;
  authorization: string | null;
};

/**
 * Ghi lại request mà server nhận (body JSON, header Authorization) để kiểm hợp đồng D-049. MSW dựng
 * lại `Request` nên không thấy `credentials`; xem `recordFetchCredentials`.
 */
export function recordRequests() {
  const list: RecordedRequest[] = [];
  const record = async (request: Request) => {
    const text = await request.clone().text();
    list.push({
      path: new URL(request.url).pathname,
      body: text ? (JSON.parse(text) as unknown) : undefined,
      authorization: request.headers.get('Authorization'),
    });
  };
  const to = (path: string) => list.filter((entry) => entry.path === path);
  return { list, record, to };
}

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

/**
 * `credentials` mà code đưa cho `fetch`, theo đường dẫn (MSW ở Node không giữ field này). Chỉ quan
 * sát, vẫn gọi `fetch` thật để MSW trả lời.
 */
export function recordFetchCredentials() {
  const seen: { path: string; credentials: RequestCredentials | undefined }[] = [];
  const realFetch = globalThis.fetch;
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    seen.push({ path: new URL(url).pathname, credentials: init?.credentials });
    return realFetch(input, init);
  });
  return seen;
}
