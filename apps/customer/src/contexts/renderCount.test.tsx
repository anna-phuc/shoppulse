import { act, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Profiler } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { AppHeader } from '@/components/layout/AppHeader';
import { useMyOrders } from '@/hooks/useMyOrders';
import { useOrder } from '@/hooks/useOrder';
import type { ApiFetch } from '@/lib/auth/apiFetch';
import { AuthProbe, createAuthLog } from '@/test/authProbe';
import { onlyFakeClient } from '@/test/FakeRealtimeClient';
import { api, recordRequests, refreshOk, server } from '@/test/msw';
import { makeOrder, makeOrderDetail } from '@/test/orders';
import { renderApp } from '@/test/renderApp';

import { useApiFetch } from './AuthContext';
import { useChatDispatch, useChatState, type ChatDispatchValue } from './ChatContext';
import { useConnectionStatus, useSocket } from './SocketContext';

/**
 * jsdom không có `IntersectionObserver`. Khi đó `next/link` (`useIntersection`) thay bằng
 * `requestIdleCallback` giả = `setTimeout(1)` rồi `setVisible(true)`: mỗi Link trong AppBar tự commit
 * một lần nữa theo đồng hồ, không liên quan tới token. Tuỳ lúc timer chạy, các commit đó gộp lại hay
 * tách ra, và dưới tải có lần rơi vào sau khi test chụp `before` (CI: "expected 5 to be 4"). Cho
 * jsdom một `IntersectionObserver` không bao giờ báo giao nhau (như Link nằm ngoài màn hình): Link
 * không còn commit theo thời gian, nên số commit chỉ đổi theo dữ liệu AppBar dùng. Phải có trước
 * khi `next/link` được nạp (module đọc biến này một lần), nên đặt trong `vi.hoisted`.
 */
vi.hoisted(() => {
  class NeverIntersecting {
    readonly root = null;
    readonly rootMargin = '0px';
    readonly thresholds: readonly number[] = [];
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }
  Object.defineProperty(globalThis, 'IntersectionObserver', {
    configurable: true,
    writable: true,
    value: NeverIntersecting,
  });
});

/**
 * Đếm render bằng biến đếm trong component thăm dò (D-107, D-117). Không bật StrictMode ở file này
 * để mỗi render đếm đúng một lần. Các probe là element tạo ở gốc test, nên chỉ render lại khi context
 * chúng dùng đổi.
 */
function createCounters() {
  return { socket: 0, status: 0, chatDispatch: 0, chatState: 0 };
}

type ProbeProps = { onRender: () => void };

function SocketProbe({ onRender }: ProbeProps) {
  useSocket();
  onRender();
  return null;
}

function StatusProbe({ onRender }: ProbeProps) {
  useConnectionStatus();
  onRender();
  return null;
}

function ChatDispatchProbe({
  onRender,
  capture,
}: ProbeProps & { capture: (value: ChatDispatchValue) => void }) {
  capture(useChatDispatch());
  onRender();
  return null;
}

function ChatStateProbe({ onRender }: ProbeProps) {
  useChatState();
  onRender();
  return null;
}

function ApiFetchProbe({ capture }: { capture: (apiFetch: ApiFetch) => void }) {
  capture(useApiFetch());
  return null;
}

async function renderAuthenticated(ui: React.ReactNode) {
  server.use(refreshOk('tok-1'));
  const log = createAuthLog();
  renderApp(
    <>
      <AuthProbe log={log} />
      {ui}
    </>,
  );
  await log.until('authenticated:pending');
}

describe('render count: mỗi component chỉ render lại vì dữ liệu nó dùng', () => {
  it('component chỉ dùng useSocket() không render lại khi ConnectionStatus đổi', async () => {
    const counts = createCounters();
    await renderAuthenticated(
      <>
        <SocketProbe onRender={() => (counts.socket += 1)} />
        <StatusProbe onRender={() => (counts.status += 1)} />
      </>,
    );
    const before = { ...counts };
    const client = onlyFakeClient();
    act(() => client.emitStatus('connecting'));
    act(() => client.emitStatus('connected'));
    act(() => client.emitStatus('reconnecting', 1));
    act(() => client.emitStatus('reconnecting', 2));
    act(() => client.emitStatus('connected'));

    // Đối chứng: consumer của ConnectionStatus render lại mỗi lần đổi.
    expect(counts.status - before.status).toBe(5);
    expect(counts.socket).toBe(before.socket);
  });

  it('component chỉ dùng useChatDispatch() không render lại khi chat state đổi', async () => {
    const counts = createCounters();
    const captured: ChatDispatchValue[] = [];
    await renderAuthenticated(
      <>
        <ChatDispatchProbe
          onRender={() => (counts.chatDispatch += 1)}
          capture={(value) => captured.push(value)}
        />
        <ChatStateProbe onRender={() => (counts.chatState += 1)} />
      </>,
    );
    const before = { ...counts };
    const actions = captured.at(-1);
    if (!actions) throw new Error('chưa có ChatDispatch');
    act(() => actions.openChat('Đơn SP1024: '));
    act(() => actions.closeChat());
    act(() => actions.dispatch({ type: 'opened' }));

    expect(counts.chatState - before.chatState).toBe(3);
    expect(counts.chatDispatch).toBe(before.chatDispatch);
    // Value của ChatDispatchContext giữ nguyên identity suốt vòng đời.
    expect(new Set(captured).size).toBe(1);
  });

  it('đổi access token (refresh giữa phiên) không render lại AppBar', async () => {
    const requests = recordRequests();
    let commits = 0;
    let apiFetch: ApiFetch | null = null;
    await renderAuthenticated(
      <>
        <ApiFetchProbe
          capture={(value) => {
            apiFetch = value;
          }}
        />
        <Profiler
          id="AppBar"
          onRender={() => {
            commits += 1;
          }}
        >
          <AppHeader />
        </Profiler>
      </>,
    );
    expect(screen.getByRole('link', { name: 'Tài khoản của khach@shoppulse.dev' })).toBeTruthy();
    const before = commits;

    // Token tok-1 hết hạn → 401 → refresh trả tok-2 (cùng người dùng, object mới) → gửi lại 200.
    server.use(
      http.get(api('/me/orders'), async ({ request }) => {
        await requests.record(request);
        return request.headers.get('Authorization') === 'Bearer tok-2'
          ? HttpResponse.json({ items: [] })
          : HttpResponse.json(
              { error: { code: 'UNAUTHORIZED', message: 'Token hết hạn' } },
              { status: 401 },
            );
      }),
      refreshOk('tok-2'),
    );
    const fetcher = apiFetch as ApiFetch | null;
    if (!fetcher) throw new Error('chưa có apiFetch');
    const response = await act(() => fetcher('/me/orders'));

    expect(response.status).toBe(200);
    expect(requests.to('/me/orders').map((entry) => entry.authorization)).toEqual([
      'Bearer tok-1',
      'Bearer tok-2',
    ]);
    expect(commits).toBe(before);
  });
});

/** Component dữ liệu đơn (hook trang của T18) có nghe "nối lại" (D-123). */
function OrdersDataProbe({ onRender }: ProbeProps) {
  const list = useMyOrders('processing');
  const order = useOrder('o_1');
  onRender();
  return <output data-testid="orders-data">{`${list.status}|${order.status}`}</output>;
}

describe('render count: tải lại khi nối lại (D-123)', () => {
  it('useMyOrders + useOrder đã có dữ liệu: mạng chập chờn (nối lại nhiều lần) không làm component render lại', async () => {
    let renders = 0;
    server.use(
      http.get(api('/me/orders'), () =>
        HttpResponse.json({ items: [makeOrder(1)], truncated: false }),
      ),
      http.get(api('/orders/o_1'), () => HttpResponse.json(makeOrderDetail(1))),
    );
    await renderAuthenticated(<OrdersDataProbe onRender={() => (renders += 1)} />);
    expect(await screen.findByText('ready|ready')).toBeTruthy();
    const before = renders;
    const client = onlyFakeClient();
    act(() => client.emitStatus('connecting'));
    act(() => client.emitStatus('connected'));
    act(() => client.emitStatus('reconnecting', 1));
    act(() => client.emitStatus('offline'));
    act(() => client.emitStatus('connected'));

    expect(renders).toBe(before);
  });
});
