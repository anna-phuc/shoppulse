import { cleanup, configure } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';

import { disableRtlFakeTimers } from './fakeTimers';
import { server } from './msw';
import { resetNavigation } from './navigation';

vi.mock('next/navigation', async () => (await import('./navigation')).nextNavigationMock);

// D-128: `findBy*`/`waitFor` chờ tối đa 5 s thay vì 1 s mặc định. Phần lớn lần chờ trong test là một
// vòng REST qua MSW rồi render; khi turbo chạy test cùng typecheck/lint/build, lần tải đầu của một file
// đo được tới 1489 ms ở local và 1821 ms trên CI. Chỉ là trần chờ: điều kiện đạt sớm thì xong sớm.
// Khẳng định phủ định không dựa vào hết giờ mà dùng mốc (sentinel). `testTimeout` giữ 15 s.
configure({ asyncUtilTimeout: 5_000 });

// Mặc định không store nào trong test mở socket thật (đăng nhập → `socket/connect`, T11). Test cần
// điều khiển client thì truyền `makeStore({ realtime: { createClient } })`.
vi.mock('@/socket/realtimeClient', async () => {
  // Module này chỉ có một export lúc chạy (còn lại là type).
  const { createFakeClientFactory } = await import('@/socket/fakeRealtimeClient');
  return { createRealtimeClient: createFakeClientFactory().createClient };
});

// AntD (Grid, Sider responsive) cần matchMedia; jsdom không có.
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string): MediaQueryList => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }),
});

// Tooltip/Dropdown của AntD (rc-resize-observer) cần ResizeObserver; jsdom không có, và không đo layout.
class NoopResizeObserver implements ResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
Object.defineProperty(window, 'ResizeObserver', { writable: true, value: NoopResizeObserver });

// Request không có handler là lỗi: test không được gọi mạng ngoài ý muốn. msw 3 đổi tên tuỳ chọn
// thành `onUnhandledFrame`; ghi lại rồi làm fail test ở afterEach (lỗi trong fetch có thể bị
// code bắt mất nên không đủ).
const unhandled: string[] = [];
beforeAll(() => {
  server.listen({
    onUnhandledFrame: async ({ frame, defaults }) => {
      unhandled.push(await frame.getUnhandledMessage());
      defaults.error();
    },
  });
});

afterEach(() => {
  const leaked = unhandled.splice(0);
  if (leaked.length > 0) {
    throw new Error(`Request không có handler MSW:\n${leaked.join('\n')}`);
  }
});

afterEach(() => {
  cleanup();
  server.resetHandlers();
  resetNavigation();
  disableRtlFakeTimers();
  window.localStorage.clear();
  for (const pair of document.cookie.split(';')) {
    const name = pair.split('=')[0]?.trim();
    if (name) document.cookie = `${name}=; Path=/; Max-Age=0`;
  }
});

afterAll(() => {
  server.close();
});
