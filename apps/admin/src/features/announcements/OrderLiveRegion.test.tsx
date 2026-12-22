import type { AckResult, Order, OrderListItem, SyncedEvent } from '@shoppulse/shared-types';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Profiler, StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AdminShell } from '@/features/layout/AdminShell';
import { detailOf, makeOrder, mockOrdersApi, page } from '@/features/orders/orders.fixtures';
import { OrdersPage } from '@/features/orders/OrdersPage';
import { createFakeClientFactory } from '@/socket/fakeRealtimeClient';
import { orderCreated, orderUpdated, toOrder } from '@/socket/realtimeEvents.fixtures';
import { eventsReceived, socketConnect } from '@/socket/socketActions';
import type { AppStore } from '@/store';
import { enableRtlFakeTimers } from '@/test/fakeTimers';
import { startHistory } from '@/test/navigation';
import { authenticated, renderWithStore } from '@/test/render';

import { ANNOUNCE_MIN_INTERVAL_MS } from './orderAnnouncements';

/**
 * Live region đơn hàng (D-125), kiểm qua đúng thứ trình đọc màn hình nhận: mỗi câu là một node
 * được **chèn** vào vùng `aria-live` (ghi bằng MutationObserver). Một lần chèn = một lần đọc.
 *
 * Thời gian ở các test giới hạn tần suất là một phần của kịch bản (khoảng 5 giây giữa hai câu, lô
 * cách nhau 250 ms như cửa sổ batch), nên dùng đồng hồ giả và tua đúng các mốc đó.
 */

const region = () => screen.getByTestId('order-live');

/** Ghi lại các câu được chèn vào live region từ lúc gọi. */
function listen() {
  const said: string[] = [];
  const collect = (records: MutationRecord[]) => {
    for (const record of records) {
      for (const node of record.addedNodes) said.push(node.textContent ?? '');
    }
  };
  const observer = new MutationObserver(collect);
  observer.observe(region(), { childList: true, subtree: true });
  return () => {
    collect(observer.takeRecords());
    return [...said];
  };
}

function receiveInto(store: AppStore) {
  return (...events: SyncedEvent[]) => {
    act(() => {
      store.dispatch(eventsReceived(events));
    });
  };
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function hideTab(hidden: boolean) {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(hidden ? 'hidden' : 'visible');
}

/** Shell với một trang tĩnh (không fetch). */
function renderShell(url = '/admin', { strict = false } = {}) {
  startHistory([url]);
  const ui = (
    <AdminShell>
      <p>Nội dung</p>
    </AdminShell>
  );
  const view = renderWithStore(strict ? <StrictMode>{ui}</StrictMode> : ui, {
    auth: authenticated(),
  });
  return { ...view, receive: receiveInto(view.store), said: listen() };
}

const newOrder = (code: string) =>
  orderCreated(makeOrder({ code, status: 'pending', customerName: 'Lê Thị Mới' }));

/** `order:updated` của một đơn không có trong cache (tab/admin khác hoặc simulator đổi). */
const otherUpdate = (overrides: Partial<OrderListItem>) =>
  orderUpdated(toOrder(makeOrder({ status: 'confirmed', version: 2, ...overrides })));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('OrderLiveRegion: vị trí và markup', () => {
  it('một vùng polite, atomic, có sẵn và rỗng từ lúc mount, nằm ngoài nội dung trang', () => {
    renderShell('/admin');
    const live = region();
    expect(live.getAttribute('aria-live')).toBe('polite');
    expect(live.getAttribute('aria-atomic')).toBe('true');
    expect(live.textContent).toBe('');
    expect(live.contains(screen.getByText('Nội dung'))).toBe(false);
    expect(screen.getByText('Nội dung').closest('main, .ant-layout-content')?.contains(live)).toBe(
      false,
    );
  });

  it('ở Inbox: vùng vẫn có trong DOM nhưng không đọc đơn (M8)', () => {
    const { receive, said } = renderShell('/admin/inbox');
    receive(newOrder('SP9001'), otherUpdate({ code: 'SP9002' }));
    expect(said()).toEqual([]);
    expect(region().textContent).toBe('');
  });

  it('ở Orders có Drawer đang mở (`?order=`) vẫn đọc', () => {
    const { receive, said } = renderShell('/admin/orders?order=o_x');
    receive(newOrder('SP9001'));
    expect(said()).toEqual(['1 đơn mới']);
  });
});

describe('OrderLiveRegion: gộp theo lô', () => {
  it('một lô 3 đơn mới + 1 đơn đổi trạng thái → đúng một câu (M1)', () => {
    const { receive, said } = renderShell('/admin');
    receive(
      newOrder('SP9001'),
      newOrder('SP9002'),
      otherUpdate({ code: 'SP9010' }),
      newOrder('SP9003'),
    );
    expect(said()).toEqual(['3 đơn mới, 1 đơn đổi trạng thái']);
    expect(region().textContent).toBe('3 đơn mới, 1 đơn đổi trạng thái');
  });

  it('đếm theo đơn: một đơn đổi hai lần trong lô tính một; đơn vừa tạo rồi đổi chỉ tính là mới (M6)', () => {
    const { receive, said } = renderShell('/admin');
    const created = makeOrder({ id: 'o_new', code: 'SP9001', status: 'pending', version: 1 });
    receive(
      otherUpdate({ id: 'o_a', code: 'SP9010', status: 'confirmed', version: 2 }),
      otherUpdate({ id: 'o_a', code: 'SP9010', status: 'packing', version: 3 }),
      otherUpdate({ id: 'o_b', code: 'SP9011', status: 'confirmed', version: 2 }),
      orderCreated(created),
      orderUpdated(toOrder({ ...created, status: 'confirmed', version: 2 })),
    );
    expect(said()).toEqual(['1 đơn mới, 2 đơn đổi trạng thái']);
  });

  it('đúng 1 đơn đổi trạng thái, 0 đơn mới → nêu mã và nhãn trạng thái như bảng (M13)', () => {
    const { receive, said } = renderShell('/admin/orders');
    receive(otherUpdate({ id: 'o_a', code: 'SP1024', status: 'shipping', version: 4 }));
    expect(said()).toEqual(['Đơn SP1024 chuyển sang Đang giao']);
  });

  it('lô cộng dồn chỉ gồm một đơn đổi nhiều lần → một câu nêu trạng thái mới nhất (M13)', () => {
    enableRtlFakeTimers();
    const { receive, said } = renderShell('/admin');
    receive(newOrder('SP9001'));
    receive(otherUpdate({ id: 'o_a', code: 'SP1024', status: 'confirmed', version: 2 }));
    advance(250);
    receive(otherUpdate({ id: 'o_a', code: 'SP1024', status: 'packing', version: 3 }));
    advance(ANNOUNCE_MIN_INTERVAL_MS - 250);
    expect(said()).toEqual(['1 đơn mới', 'Đơn SP1024 chuyển sang Đang đóng gói']);
  });

  it('lô không có sự kiện đơn (chat) → im', () => {
    const { receive, said } = renderShell('/admin');
    receive({
      event: 'chat:typing',
      envelope: {
        seq: 1,
        ts: '2026-12-15T08:00:00.000Z',
        payload: { conversationId: 'cv_1', sender: 'customer', isTyping: true },
      },
    });
    expect(said()).toEqual([]);
  });
});

describe('OrderLiveRegion: giới hạn tần suất (5 giây, cạnh đầu + cạnh cuối)', () => {
  it('burst 10 giây, mỗi 250 ms một lô → 3 câu: ngay lập tức, mốc 5 s, mốc 10 s (M2, M10)', () => {
    enableRtlFakeTimers();
    const { receive, said } = renderShell('/admin/orders');
    for (let index = 0; index < 40; index += 1) {
      if (index > 0) advance(250);
      receive(newOrder(`SP${String(5000 + index)}`));
      if (index === 0) expect(said()).toEqual(['1 đơn mới']);
    }
    // t = 9 750 ms. Lô 1–19 (250…4 750 ms) đã đọc gộp ở mốc 5 000 ms.
    expect(said()).toEqual(['1 đơn mới', '19 đơn mới']);
    advance(249);
    expect(said()).toHaveLength(2);
    advance(1);
    expect(said()).toEqual(['1 đơn mới', '19 đơn mới', '20 đơn mới']);
    // Hết burst: không còn câu nào chờ.
    advance(ANNOUNCE_MIN_INTERVAL_MS * 3);
    expect(said()).toHaveLength(3);
  });

  it('đã yên ≥ 5 giây → lô kế tiếp đọc ngay (cạnh đầu)', () => {
    enableRtlFakeTimers();
    const { receive, said } = renderShell('/admin');
    receive(newOrder('SP9001'));
    advance(ANNOUNCE_MIN_INTERVAL_MS);
    receive(newOrder('SP9002'), newOrder('SP9003'));
    expect(said()).toEqual(['1 đơn mới', '2 đơn mới']);
  });

  it('cùng một câu hai lần → hai lần chèn node, trình đọc màn hình đọc cả hai (M7)', () => {
    enableRtlFakeTimers();
    const { receive, said } = renderShell('/admin');
    receive(newOrder('SP9001'));
    advance(ANNOUNCE_MIN_INTERVAL_MS + 1_000);
    receive(newOrder('SP9002'));
    expect(said()).toEqual(['1 đơn mới', '1 đơn mới']);
  });
});

describe('OrderLiveRegion: tab ẩn', () => {
  it('lô tới khi tab ẩn không được đọc, kể cả khi hiện lại (bỏ qua, không tóm tắt) (M3)', () => {
    enableRtlFakeTimers();
    const { receive, said } = renderShell('/admin');
    hideTab(true);
    receive(newOrder('SP9001'), otherUpdate({ code: 'SP9010' }));
    advance(250);
    receive(newOrder('SP9002'));
    advance(ANNOUNCE_MIN_INTERVAL_MS * 2);
    expect(said()).toEqual([]);

    hideTab(false);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    advance(ANNOUNCE_MIN_INTERVAL_MS * 2);
    expect(said()).toEqual([]);

    // Lô đầu sau khi hiện lại chỉ đếm phần của chính nó.
    receive(newOrder('SP9003'));
    expect(said()).toEqual(['1 đơn mới']);
  });

  it('tab ẩn trước khi tới hẹn → phần đang chờ bị bỏ (M3)', () => {
    enableRtlFakeTimers();
    const { receive, said } = renderShell('/admin');
    receive(newOrder('SP9001'));
    advance(1_000);
    receive(newOrder('SP9002'), newOrder('SP9003'));
    advance(1_000);
    hideTab(true);
    advance(ANNOUNCE_MIN_INTERVAL_MS);
    hideTab(false);
    advance(ANNOUNCE_MIN_INTERVAL_MS);
    expect(said()).toEqual(['1 đơn mới']);
  });
});

describe('OrderLiveRegion: vòng đời', () => {
  it('rời Orders → huỷ câu đang chờ, xoá text; quay lại không đọc câu cũ (M9)', () => {
    enableRtlFakeTimers();
    const { receive, said } = renderShell('/admin/orders');
    receive(newOrder('SP9001'));
    advance(1_000);
    receive(newOrder('SP9002'));

    act(() => {
      window.history.pushState(null, '', '/admin/inventory');
    });
    expect(region().textContent).toBe('');
    advance(ANNOUNCE_MIN_INTERVAL_MS * 2);
    receive(newOrder('SP9003'));

    act(() => {
      window.history.pushState(null, '', '/admin/orders');
    });
    advance(ANNOUNCE_MIN_INTERVAL_MS * 2);
    expect(said()).toEqual(['1 đơn mới']);
    expect(region().textContent).toBe('');
  });

  it('StrictMode (mount, dọn, mount lại): một lô vẫn chỉ một câu (M9)', () => {
    const { receive, said } = renderShell('/admin', { strict: true });
    receive(newOrder('SP9001'));
    expect(said()).toEqual(['1 đơn mới']);
  });
});

/** Một dòng có hành động "Xác nhận" (pending) và một dòng để "admin khác" đổi. */
function setupOrders() {
  const mine = makeOrder({ id: 'o_1', code: 'SP0001', status: 'pending', version: 1 });
  const theirs = makeOrder({ id: 'o_2', code: 'SP0002', status: 'pending', version: 1 });
  const rows = [mine, theirs];
  mockOrdersApi({
    list: () => page(rows),
    detail: (id) => detailOf(rows.find((row) => row.id === id) ?? makeOrder({ id })),
  });
  const factory = createFakeClientFactory();
  startHistory(['/admin', '/admin/orders?order=o_1']);
  const renders: number[] = [];
  const view = renderWithStore(
    <AdminShell>
      <Profiler
        id="page"
        onRender={() => {
          renders.push(1);
        }}
      >
        <OrdersPage />
      </Profiler>
    </AdminShell>,
    { auth: authenticated(), realtime: { createClient: factory.createClient } },
  );
  act(() => {
    view.store.dispatch(socketConnect());
  });
  const client = factory.clients[0];
  if (!client) throw new Error('Không có client realtime');
  act(() => {
    client.emitStatus('connected');
  });
  return { ...view, client, mine, theirs, renders, receive: receiveInto(view.store) };
}

const rowOf = (code: string) => {
  const row = screen.getByText(code).closest('tr');
  if (!row) throw new Error(`Không thấy dòng ${code}`);
  return row;
};

describe('OrderLiveRegion: thay đổi của chính mình và của người khác', () => {
  it('đổi do chính admin này làm không đọc lần hai (đã có message.success); admin khác đổi đơn đang hiện thì đọc (M4, M5)', async () => {
    const { client, mine, theirs, receive } = setupOrders();
    const said = listen();
    let replyAck: ((result: AckResult<Order>) => void) | undefined;
    client.ackHandlers['order:updateStatus'] = () =>
      new Promise((resolve) => {
        replyAck = resolve;
      });
    expect(await screen.findByText('SP0002')).toBeTruthy();

    const user = userEvent.setup();
    const drawer = await screen.findByRole('dialog');
    await user.click(await within(drawer).findByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => {
      expect(within(rowOf('SP0001')).getByText('Đã xác nhận')).toBeTruthy();
    });

    // Sự kiện của chính lần đổi tới trước ack (D-054): không đọc.
    const own = toOrder({ ...mine, status: 'confirmed', version: 2 });
    receive(orderUpdated(own));
    expect(said()).toEqual([]);

    act(() => {
      replyAck?.({ ok: true, data: own });
    });
    expect(await screen.findByText('Đơn SP0001: Đã xác nhận')).toBeTruthy();
    // Sự kiện trùng tới sau ack: cũng không đọc.
    receive(orderUpdated(own));
    expect(said()).toEqual([]);

    // Admin khác đổi một đơn đang có trong bảng (cache v1 → sự kiện v2): đọc.
    receive(orderUpdated(toOrder({ ...theirs, status: 'confirmed', version: 2 })));
    expect(said()).toEqual(['Đơn SP0002 chuyển sang Đã xác nhận']);
    await waitFor(() => {
      expect(within(rowOf('SP0002')).getByText('Đã xác nhận')).toBeTruthy();
    });
  });

  it('live region đọc mà trang Orders (trong Profiler) không có thêm commit nào (M12)', async () => {
    enableRtlFakeTimers();
    const { receive, renders } = setupOrders();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await waitFor(() => {
      expect(screen.getByText('SP0002')).toBeTruthy();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    const said = listen();
    const before = renders.length;

    // Đơn không có trong cache: lô không đổi cache, trang không có việc gì để render.
    receive(otherUpdate({ id: 'o_far', code: 'SP7001', version: 5 }));
    advance(1_000);
    receive(otherUpdate({ id: 'o_far2', code: 'SP7002', version: 5 }));
    advance(ANNOUNCE_MIN_INTERVAL_MS);

    expect(said()).toEqual([
      'Đơn SP7001 chuyển sang Đã xác nhận',
      'Đơn SP7002 chuyển sang Đã xác nhận',
    ]);
    expect(renders.length).toBe(before);
  });
});
