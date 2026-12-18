import { vi } from 'vitest';
import { setupServer } from 'msw/node';

import { defaultHandlers } from './handlers';

export { api, CUSTOMER, refreshOk, refreshRejected, sessionBody } from './handlers';

/** Server MSW dùng chung; mỗi test tự `server.use(...)` handler của mình. */
export const server = setupServer(...defaultHandlers);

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
