import { setupServer } from 'msw/node';

import { API_URL } from '@/config';

/** Server MSW dùng chung; mỗi test tự `server.use(...)` handler của mình. */
export const server = setupServer();
export const api = (path: string) => `${API_URL}${path}`;

/** Promise mở từ bên ngoài: test chờ "server đã nhận request" hoặc giữ response tới khi muốn. */
export function deferred<T = void>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}
