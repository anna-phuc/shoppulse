import { cleanup, configure } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';

import { fakeClients } from './FakeRealtimeClient';
import { server } from './msw';
import { setLocation } from './navigation';

vi.mock('next/navigation', async () => (await import('./navigation')).nextNavigationMock);

// D-128: `findBy*`/`waitFor` chờ tối đa 5 s thay vì 1 s mặc định. Phần lớn lần chờ trong test là một
// vòng REST qua MSW rồi render; khi turbo chạy test cùng typecheck/lint/build, lần tải đầu của một file
// đo được tới 1489 ms ở local và 1821 ms trên CI. Chỉ là trần chờ: điều kiện đạt sớm thì xong sớm.
// Khẳng định phủ định không dựa vào hết giờ mà dùng mốc (sentinel). `testTimeout` giữ 15 s.
configure({ asyncUtilTimeout: 5_000 });

// Không test nào mở socket thật: mặc định client giả. Test cần RealtimeClient thật thì
// `vi.mocked(createRealtimeClient).mockImplementationOnce(...)`.
vi.mock('@/lib/realtime/createRealtimeClient', async () => {
  const { createFakeClient } = await import('./FakeRealtimeClient');
  return { createRealtimeClient: vi.fn(createFakeClient) };
});

// MUI (`useColorScheme` theo hệ điều hành, `useMediaQuery`) cần matchMedia; jsdom không có.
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

// Request không có handler là lỗi: ghi lại rồi làm fail test ở afterEach (lỗi trong fetch có thể bị
// code bắt mất nên không đủ). msw 3: `onUnhandledFrame`.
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
  fakeClients.length = 0;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  document.documentElement.className = '';
  document.documentElement.lang = 'vi';
  setLocation('/');
});

afterAll(() => {
  server.close();
});
