import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';

import { fakeClients } from './FakeRealtimeClient';
import { server } from './msw';
import { setLocation } from './navigation';

vi.mock('next/navigation', async () => (await import('./navigation')).nextNavigationMock);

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
