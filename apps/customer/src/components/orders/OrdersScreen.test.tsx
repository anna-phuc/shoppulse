import type { Order, OrderGroup } from '@shoppulse/shared-types';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  waitForElementToBeRemoved,
  within,
} from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Profiler } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { LOCALE_STORAGE_KEY } from '@/i18n/localeStore';
import { onlyFakeClient } from '@/test/FakeRealtimeClient';
import { currentUrl, setLocation } from '@/test/navigation';
import { api, deferred, sessionBody, server } from '@/test/msw';
import {
  emitResync,
  emitServerEvent,
  makeOrder,
  nextVersion,
  renderSignedIn,
  serveMyOrders,
} from '@/test/orders';
import { createRequestCounter } from '@/test/requestWaiter';

import { OrdersScreen, REDUCED_MOTION_QUERY } from './OrdersScreen';
import { OrderUpdatesSnackbar } from './OrderUpdatesSnackbar';

/** Card của đơn theo mã (link tới trang chi tiết). */
const card = (code: string) => screen.getByRole('link', { name: new RegExp(`#${code}\\b`) });
const queryCard = (code: string) => screen.queryByRole('link', { name: new RegExp(`#${code}\\b`) });
const findCard = (code: string) => screen.findByRole('link', { name: new RegExp(`#${code}\\b`) });
const chipOf = (code: string) => card(code).querySelector('[data-status]')?.textContent;
const cardCodes = () =>
  screen
    .queryAllByRole('link')
    .map((link) => /#(SP\d+)/.exec(link.textContent)?.[1])
    .filter(Boolean);

async function showOrders(byGroup: Partial<Record<OrderGroup, Order[]>>, href = '/orders') {
  setLocation(href);
  server.use(serveMyOrders(byGroup));
  const view = await renderSignedIn(<OrdersScreen />);
  return view;
}

describe('OrdersScreen: realtime', () => {
  it('order:updated version mới → Chip đổi; version cũ hơn → bỏ qua', async () => {
    const order = makeOrder(1024, { status: 'confirmed', version: 2 });
    await showOrders({ processing: [order] });
    await findCard('SP1024');
    expect(chipOf('SP1024')).toBe('Đã xác nhận');

    const shipping = { ...nextVersion(order, 'packing'), status: 'shipping' as const, version: 4 };
    emitServerEvent('order:updated', shipping);
    expect(chipOf('SP1024')).toBe('Đang giao');

    emitServerEvent('order:updated', { ...order, status: 'packing', version: 3 });
    expect(chipOf('SP1024')).toBe('Đang giao');
  });

  it('đơn chuyển sang delivered khi đang ở tab Đang xử lý → rời danh sách, đơn khác giữ nguyên', async () => {
    const leaving = makeOrder(1, { status: 'shipping', version: 4 });
    await showOrders({ processing: [makeOrder(2), leaving] });
    await findCard('SP1');

    emitServerEvent('order:updated', nextVersion(leaving, 'delivered'));
    await waitForElementToBeRemoved(() => queryCard('SP1'));
    expect(card('SP2')).toBeTruthy();
  });

  it('prefers-reduced-motion: đơn rời nhóm vẫn biến mất khỏi danh sách', async () => {
    const fallback = window.matchMedia('(min-width: 0px)');
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
      ...fallback,
      media: query,
      matches: query === REDUCED_MOTION_QUERY,
    }));
    const leaving = makeOrder(1, { status: 'confirmed', version: 2 });
    await showOrders({ processing: [leaving] });
    await findCard('SP1');

    emitServerEvent('order:updated', nextVersion(leaving, 'cancelled'));
    await waitFor(() => {
      expect(queryCard('SP1')).toBeNull();
    });
    expect(screen.getByText(/Bạn chưa có đơn nào đang xử lý/)).toBeTruthy();
  });

  it('order:created → chèn đầu tab Đang xử lý, không Snackbar; trùng id không chèn lại', async () => {
    setLocation('/orders');
    server.use(serveMyOrders({ processing: [makeOrder(2), makeOrder(1)] }));
    await renderSignedIn(
      <>
        <OrdersScreen />
        <OrderUpdatesSnackbar />
      </>,
    );
    await findCard('SP2');

    const fresh = { ...makeOrder(3), customerName: 'Nguyễn Văn Khách' };
    emitServerEvent('order:created', fresh);
    emitServerEvent('order:created', fresh);
    expect(cardCodes()).toEqual(['SP3', 'SP2', 'SP1']);
    expect(screen.queryByText(/đã chuyển sang/)).toBeNull();
    expect(screen.getByText('Đơn mới #SP3')).toBeTruthy();
  });

  it('order:created ở tab Đã giao → không chèn', async () => {
    await showOrders(
      { delivered: [makeOrder(1, { status: 'delivered' })] },
      '/orders?tab=delivered',
    );
    await findCard('SP1');
    emitServerEvent('order:created', { ...makeOrder(3), customerName: 'Nguyễn Văn Khách' });
    expect(cardCodes()).toEqual(['SP1']);
  });

  it('tab Đã giao: đơn vừa giao chưa có trong danh sách → chèn đúng chỗ theo ngày tạo', async () => {
    await showOrders(
      { delivered: [makeOrder(9, { status: 'delivered' }), makeOrder(3, { status: 'delivered' })] },
      '/orders?tab=delivered',
    );
    await findCard('SP9');
    emitServerEvent(
      'order:updated',
      nextVersion(makeOrder(5, { status: 'shipping' }), 'delivered'),
    );
    expect(cardCodes()).toEqual(['SP9', 'SP5', 'SP3']);
  });

  it('sự kiện tới khi GET đang chạy (ảnh chụp cũ) → sau khi GET hạ cánh vẫn thấy bản mới (hold-and-replay)', async () => {
    const snapshot = makeOrder(1, { status: 'confirmed', version: 2 });
    const received = deferred();
    const respond = deferred();
    setLocation('/orders');
    server.use(
      http.get(api('/me/orders'), async () => {
        received.resolve();
        await respond.promise;
        return HttpResponse.json({ items: [snapshot], truncated: false });
      }),
    );
    await renderSignedIn(<OrdersScreen />);
    await act(() => received.promise);

    emitServerEvent('order:updated', nextVersion(snapshot, 'packing'));
    emitServerEvent('order:created', { ...makeOrder(2), customerName: 'Nguyễn Văn Khách' });
    respond.resolve();

    await findCard('SP1');
    expect(chipOf('SP1')).toBe('Đang đóng gói');
    expect(cardCodes()).toEqual(['SP2', 'SP1']);
  });

  it('resyncRequired → tải lại danh sách từ REST', async () => {
    const requests = createRequestCounter();
    setLocation('/orders');
    server.use(
      http.get(api('/me/orders'), () => {
        requests.hit();
        const items = requests.count === 1 ? [makeOrder(1)] : [makeOrder(2), makeOrder(1)];
        return HttpResponse.json({ items, truncated: false });
      }),
    );
    await renderSignedIn(<OrdersScreen />);
    await findCard('SP1');

    emitResync();
    await requests.until(2);
    await findCard('SP2');
    expect(cardCodes()).toEqual(['SP2', 'SP1']);
  });
});

describe('OrdersScreen: tab', () => {
  it('đổi tab nhanh → request cũ bị huỷ, không hiện dữ liệu sai tab', async () => {
    const processingReceived = deferred();
    const releaseProcessing = deferred();
    let processingAborted = false;
    setLocation('/orders');
    server.use(
      http.get(api('/me/orders'), async ({ request }) => {
        const group = new URL(request.url).searchParams.get('group');
        if (group === 'processing') {
          request.signal.addEventListener('abort', () => {
            processingAborted = true;
          });
          processingReceived.resolve();
          await releaseProcessing.promise;
          return HttpResponse.json({ items: [makeOrder(1)], truncated: false });
        }
        return HttpResponse.json({
          items: [makeOrder(9, { status: 'delivered' })],
          truncated: false,
        });
      }),
    );
    await renderSignedIn(<OrdersScreen />);
    await act(() => processingReceived.promise);

    fireEvent.click(screen.getByRole('tab', { name: 'Đã giao' }));
    expect(currentUrl()).toBe('/orders?tab=delivered');
    expect(screen.getByRole('tab', { name: 'Đã giao' }).getAttribute('aria-selected')).toBe('true');

    await findCard('SP9');
    await waitFor(() => {
      expect(processingAborted).toBe(true);
    });
    releaseProcessing.resolve();
    expect(cardCodes()).toEqual(['SP9']);
  });

  it('?tab= lạ → tab Đang xử lý', async () => {
    await showOrders({ processing: [makeOrder(1)] }, '/orders?tab=shipping');
    await findCard('SP1');
    expect(screen.getByRole('tab', { name: 'Đang xử lý' }).getAttribute('aria-selected')).toBe(
      'true',
    );
  });
});

describe('OrdersScreen: trạng thái tải', () => {
  it('card hiện mã, số sản phẩm (tổng qty), tổng tiền, chip có chữ', async () => {
    await showOrders({ processing: [makeOrder(1024)] });
    const link = await findCard('SP1024');
    expect(link.getAttribute('href')).toBe('/orders/o_1024');
    expect(within(link).getByText('3 sản phẩm')).toBeTruthy();
    expect(within(link).getByText(/420\.000/)).toBeTruthy();
    expect(within(link).getByText('Chờ xác nhận')).toBeTruthy();
  });

  it('tiếng Anh: số ít/số nhiều của số sản phẩm', async () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'en');
    const single = makeOrder(7, {
      items: [{ productId: 'p_1', name: 'Áo thun', qty: 1, price: 150_000, cost: 90_000 }],
      total: 150_000,
    });
    await showOrders({ processing: [single, makeOrder(6)] });
    expect(within(await findCard('SP7')).getByText('1 item')).toBeTruthy();
    expect(within(card('SP6')).getByText('3 items')).toBeTruthy();
  });

  it('đang tải → Skeleton; rỗng → câu thân thiện theo tab', async () => {
    const respond = deferred();
    setLocation('/orders?tab=cancelled');
    server.use(
      http.get(api('/me/orders'), async () => {
        await respond.promise;
        return HttpResponse.json({ items: [], truncated: false });
      }),
    );
    await renderSignedIn(<OrdersScreen />);
    expect(screen.getByText('Đang tải đơn hàng…')).toBeTruthy();
    expect(screen.getByRole('tabpanel').getAttribute('aria-busy')).toBe('true');
    respond.resolve();
    expect(await screen.findByText('Không có đơn nào bị huỷ. Tốt quá!')).toBeTruthy();
  });

  it('truncated → ghi chú 100 đơn gần nhất', async () => {
    setLocation('/orders');
    server.use(serveMyOrders({ processing: [makeOrder(1)] }, { truncated: true }));
    await renderSignedIn(<OrdersScreen />);
    expect(await screen.findByText('Chỉ hiển thị 100 đơn gần nhất.')).toBeTruthy();
  });

  it('401 vì không làm mới được phiên (unavailable) → lỗi chung, không về trang đăng nhập; Thử lại → có danh sách', async () => {
    const refreshes = createRequestCounter();
    const listRequests = createRequestCounter();
    setLocation('/orders');
    server.use(
      http.post(api('/auth/refresh'), () => {
        refreshes.hit();
        // Lần 1: khôi phục phiên lúc mở trang. Lần 2: làm mới sau 401 → máy chủ lỗi (unavailable).
        return refreshes.count === 1
          ? HttpResponse.json(sessionBody('tok-1'))
          : HttpResponse.json({ error: { code: 'INTERNAL', message: 'down' } }, { status: 503 });
      }),
      http.get(api('/me/orders'), () => {
        listRequests.hit();
        return listRequests.count === 1
          ? HttpResponse.json(
              { error: { code: 'UNAUTHORIZED', message: 'expired' } },
              { status: 401 },
            )
          : HttpResponse.json({ items: [makeOrder(1)], truncated: false });
      }),
    );
    await renderSignedIn(<OrdersScreen />, { refreshHandler: false });

    expect(
      await screen.findByText('Không tải được đơn hàng. Kiểm tra kết nối mạng rồi thử lại.'),
    ).toBeTruthy();
    expect(refreshes.count).toBe(2);
    expect(currentUrl()).toBe('/orders');
    expect(screen.queryByText(/hết hạn/i)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    await findCard('SP1');
    expect(listRequests.count).toBe(2);
  });

  it('mạng chập chờn (ConnectionStatus đổi) không làm danh sách render lại', async () => {
    let renders = 0;
    setLocation('/orders');
    server.use(serveMyOrders({ processing: [makeOrder(1)] }));
    await renderSignedIn(
      <Profiler
        id="orders"
        onRender={() => {
          renders += 1;
        }}
      >
        <OrdersScreen />
      </Profiler>,
    );
    await findCard('SP1');
    const before = renders;
    act(() => {
      onlyFakeClient().emitStatus('reconnecting', 1);
      onlyFakeClient().emitStatus('connected');
    });
    expect(renders).toBe(before);
  });
});
