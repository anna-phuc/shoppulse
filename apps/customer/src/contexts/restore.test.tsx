import { act, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { RESTORE_RETRY_DELAYS_MS } from '@/lib/auth/restoreSession';
import { AuthProbe, createAuthLog } from '@/test/authProbe';
import { api, server, sessionBody } from '@/test/msw';
import { currentUrl, setLocation } from '@/test/navigation';
import { renderApp } from '@/test/renderApp';
import { createRequestCounter } from '@/test/requestWaiter';
import { TestRoutes } from '@/test/routes';

const WAKING = 'Máy chủ đang khởi động, tự thử lại…';

/**
 * Thời gian là một phần của kịch bản (lịch D-119), nên giả `setTimeout`. Mốc chi tiết (2 999/3 000
 * ms…) đã kiểm ở `restoreSession.test.ts`; ở đây kiểm màn hình và số request. Mỗi bước chờ một sự
 * kiện: server nhận request (MSW), app hẹn lần thử lại (một `setTimeout` với đúng thời gian trong
 * lịch, ghi lại bên dưới), hoặc AuthContext đổi trạng thái. Không đếm `vi.getTimerCount()` vì MUI
 * (`disableTransitionOnChange`) và undici cũng dùng `setTimeout`.
 */
function fakeRetryTimers() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const scheduled: number[] = [];
  const fakeSetTimeout = globalThis.setTimeout;
  vi.stubGlobal(
    'setTimeout',
    Object.assign(
      (handler: () => void, ms?: number) => {
        if (ms !== undefined && RESTORE_RETRY_DELAYS_MS.includes(ms)) scheduled.push(ms);
        return fakeSetTimeout(handler, ms);
      },
      { __promisify__: fakeSetTimeout.__promisify__ },
    ),
  );
  return {
    scheduled,
    /** Chờ app xử lý xong response và hẹn lần thử lại thứ `n`. */
    async untilRetry(n: number) {
      await flushUntil(() => scheduled.length >= n);
      expect(scheduled).toHaveLength(n);
    },
  };
}

/**
 * Xả microtask (trong `act`, để effect của React chạy) cho tới khi điều kiện đúng; không tua đồng
 * hồ. Không dùng `waitFor`/`findBy`/user-event ở file này: với `setTimeout` giả chúng chờ một timer
 * 0 ms không bao giờ chạy (hoặc tự tua đồng hồ và làm lệch mốc).
 */
async function flushUntil(condition: () => boolean) {
  for (let i = 0; i < 500 && !condition(); i++) {
    await act(async () => {
      await Promise.resolve();
    });
  }
  expect(condition()).toBe(true);
}

const reached = (log: ReturnType<typeof createAuthLog>, entry: string) => () =>
  log.entries.includes(entry);

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function renderMain(log: ReturnType<typeof createAuthLog>) {
  return renderApp(
    <>
      <AuthProbe log={log} />
      <TestRoutes />
    </>,
    { strict: true },
  );
}

describe('khôi phục phiên khi máy chủ đang ngủ (D-119)', () => {
  it('lỗi mạng rồi 200 → "đang khởi động" (không về login, không báo lỗi) rồi vào app', async () => {
    const timers = fakeRetryTimers();
    const requests = createRequestCounter();
    server.use(
      http.post(api('/auth/refresh'), () => {
        requests.hit();
        return requests.count === 1
          ? HttpResponse.error()
          : HttpResponse.json(sessionBody('tok-1'));
      }),
    );
    setLocation('/orders');
    const log = createAuthLog();
    renderMain(log);

    console.log('A');
    await flushUntil(reached(log, 'unknown:waking'));
    console.log('B', log.entries);
    expect(screen.getByRole('status').textContent).toContain(WAKING);
    expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();
    await timers.untilRetry(1);
    expect(timers.scheduled).toEqual([3_000]);
    expect(requests.count).toBe(1);

    console.log('C', timers.scheduled);
    await advance(RESTORE_RETRY_DELAYS_MS[0] ?? 0);
    console.log('D', requests.count, log.entries);
    await flushUntil(reached(log, 'authenticated:pending'));
    expect(requests.count).toBe(2);
    expect(screen.getByRole('heading', { name: 'Đơn hàng của tôi' })).toBeTruthy();
    expect(currentUrl()).toBe('/orders');
    expect(log.entries).not.toContain('anonymous:pending');
  });

  it('503 cả chuỗi → 6 request rồi "Không kết nối được máy chủ" + Thử lại; Thử lại → chuỗi mới vào app', async () => {
    const timers = fakeRetryTimers();
    const requests = createRequestCounter();
    let serverUp = false;
    server.use(
      http.post(api('/auth/refresh'), () => {
        requests.hit();
        return serverUp
          ? HttpResponse.json(sessionBody('tok-1'))
          : new HttpResponse(null, { status: 503 });
      }),
    );
    setLocation('/orders');
    const log = createAuthLog();
    renderMain(log);

    for (const [index, delay] of RESTORE_RETRY_DELAYS_MS.entries()) {
      await act(() => requests.until(index + 1));
      await timers.untilRetry(index + 1);
      expect(screen.getByRole('status').textContent).toContain(WAKING);
      expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();
      await advance(delay);
    }
    await flushUntil(reached(log, 'unknown:unavailable'));
    expect(requests.count).toBe(6);
    expect(timers.scheduled).toEqual([...RESTORE_RETRY_DELAYS_MS]);
    expect(screen.getByText('Không kết nối được máy chủ')).toBeTruthy();
    expect(currentUrl()).toBe('/orders');
    expect(screen.queryByRole('heading', { name: 'Đơn hàng của tôi' })).toBeNull();
    // Hết lượt: không hẹn thêm, không có request thứ 7.
    await advance(60_000);
    expect(timers.scheduled).toHaveLength(5);
    expect(requests.count).toBe(6);

    serverUp = true;
    const retry = screen.getByRole('button', { name: 'Thử lại' });
    act(() => {
      retry.click();
    });
    await flushUntil(reached(log, 'authenticated:pending'));
    expect(requests.count).toBe(7);
    expect(screen.getByRole('heading', { name: 'Đơn hàng của tôi' })).toBeTruthy();
  });

  it('lỗi rồi 401 → về trang đăng nhập, không thử lại nữa', async () => {
    const timers = fakeRetryTimers();
    const requests = createRequestCounter();
    server.use(
      http.post(api('/auth/refresh'), () => {
        requests.hit();
        return requests.count === 1
          ? new HttpResponse(null, { status: 502 })
          : HttpResponse.json(
              { error: { code: 'UNAUTHORIZED', message: 'Phiên đăng nhập không hợp lệ' } },
              { status: 401 },
            );
      }),
    );
    setLocation('/orders');
    const log = createAuthLog();
    renderMain(log);
    await act(() => requests.until(1));
    await timers.untilRetry(1);
    await advance(RESTORE_RETRY_DELAYS_MS[0] ?? 0);
    await flushUntil(reached(log, 'anonymous:pending'));
    expect(currentUrl()).toBe(`/login?next=${encodeURIComponent('/orders')}`);
    await advance(60_000);
    expect(requests.count).toBe(2);
    expect(timers.scheduled).toHaveLength(1);
  });

  it('unmount trong lúc chờ → huỷ hẹn giờ, không thử lại', async () => {
    const timers = fakeRetryTimers();
    const requests = createRequestCounter();
    server.use(
      http.post(api('/auth/refresh'), () => {
        requests.hit();
        return new HttpResponse(null, { status: 502 });
      }),
    );
    setLocation('/orders');
    const log = createAuthLog();
    const view = renderMain(log);
    await act(() => requests.until(1));
    await timers.untilRetry(1);
    view.unmount();
    await advance(60_000);
    expect(requests.count).toBe(1);
  });
});
