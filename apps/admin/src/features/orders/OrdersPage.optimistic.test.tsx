import type {
  AckResult,
  BulkStatusResponse,
  Order,
  OrderListItem,
  OrderStatus,
} from '@shoppulse/shared-types';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { createFakeClientFactory, type FakeRealtimeClient } from '@/socket/fakeRealtimeClient';
import { orderUpdated, toOrder } from '@/socket/realtimeEvents.fixtures';
import { socketConnect } from '@/socket/socketActions';
import { enableRtlFakeTimers } from '@/test/fakeTimers';
import { deferred } from '@/test/msw';
import { startHistory } from '@/test/navigation';
import { authenticated, renderWithStore } from '@/test/render';
import type * as StatusTagModule from '@/shared/StatusTag';

import { detailOf, makeOrder, mockOrdersApi, page } from './orders.fixtures';
import { OrdersPage } from './OrdersPage';

/** Mỗi lần `StatusTag` render ghi lại trạng thái nó hiện (đếm render của Tag ở test 5). */
const tagRenders = vi.hoisted(() => [] as string[]);

vi.mock('@/shared/StatusTag', async (importOriginal) => {
  const actual = await importOriginal<typeof StatusTagModule>();
  return {
    StatusTag: (props: { status: OrderStatus }) => {
      tagRenders.push(props.status);
      return actual.StatusTag(props);
    },
  };
});

type Setup = {
  rows: OrderListItem[];
  url?: string;
  /** Socket đã kết nối (mặc định). `false`: client trả `NOT_CONNECTED` như client thật chưa nối. */
  connected?: boolean;
  bulk?: Parameters<typeof mockOrdersApi>[0]['bulk'];
};

function setup({ rows, url = '/admin/orders', connected = true, bulk }: Setup) {
  const calls = mockOrdersApi({
    list: () => page(rows),
    detail: (id) => detailOf(rows.find((row) => row.id === id) ?? makeOrder({ id })),
    patch: (id, body) => {
      const row = rows.find((item) => item.id === id) ?? makeOrder({ id });
      return Response.json(toOrder({ ...row, status: body.to, version: body.version + 1 }));
    },
    ...(bulk ? { bulk } : {}),
  });
  const factory = createFakeClientFactory();
  startHistory(['/admin', url]);
  const view = renderWithStore(<OrdersPage />, {
    auth: authenticated(),
    realtime: { createClient: factory.createClient },
  });
  act(() => {
    view.store.dispatch(socketConnect());
  });
  const client = factory.clients[0];
  if (!client) throw new Error('Không có client realtime');
  if (connected) {
    act(() => {
      client.emitStatus('connected');
    });
  }
  return { ...view, calls, client };
}

/** Ack của `order:updateStatus` giữ tới khi test trả (deferred). */
function holdAcks(client: FakeRealtimeClient) {
  const pending: ((result: AckResult<Order>) => void)[] = [];
  client.ackHandlers['order:updateStatus'] = () =>
    new Promise((resolve) => {
      pending.push(resolve);
    });
  return {
    reply: (result: AckResult<Order>) => {
      const next = pending.shift();
      if (!next) throw new Error('Không có ack nào đang chờ');
      act(() => {
        next(result);
      });
    },
  };
}

const rowOf = (code: string) => {
  const row = screen.getByText(code).closest('tr');
  if (!row) throw new Error(`Không thấy dòng ${code}`);
  return row;
};

const drawer = () => screen.getByRole('dialog');

function drawerCloseButton() {
  const button = document.querySelector<HTMLButtonElement>('.ant-drawer-close');
  if (!button) throw new Error('Không thấy nút đóng Drawer');
  return button;
}

async function clickInDrawer(name: string, user = userEvent.setup()) {
  await user.click(await within(await screen.findByRole('dialog')).findByRole('button', { name }));
}

const confirmedAck = (row: OrderListItem): AckResult<Order> => ({
  ok: true,
  data: toOrder({ ...row, status: 'confirmed', version: row.version + 1 }),
});

describe('Orders: đổi trạng thái optimistic qua socket', () => {
  it('(1) bấm "Xác nhận" → Tag đổi ngay, trước khi ack (trễ 500 ms) về; ack về thì hết spinner', async () => {
    enableRtlFakeTimers();
    const order = makeOrder({ id: 'o_1', code: 'SP0001', status: 'pending', version: 1 });
    const { client } = setup({ rows: [order], url: '/admin/orders?order=o_1' });
    // Kịch bản của task: server trả ack sau 500 ms. Thời gian ở đây là một phần kịch bản
    // (đồng hồ giả), không phải chờ cho "chắc"; test kiểm trạng thái trước và sau mốc đó.
    let sentAt = 0;
    client.ackHandlers['order:updateStatus'] = () =>
      new Promise((resolve) => {
        sentAt = Date.now();
        setTimeout(() => {
          resolve(confirmedAck(order));
        }, 500);
      });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    await clickInDrawer('Xác nhận', user);

    expect(client.emitted).toEqual([
      { event: 'order:updateStatus', payload: { orderId: 'o_1', to: 'confirmed', version: 1 } },
    ]);
    await waitFor(() => {
      expect(within(rowOf('SP0001')).getByText('Đã xác nhận')).toBeTruthy();
    });
    expect(within(rowOf('SP0001')).getByLabelText('Đang cập nhật')).toBeTruthy();
    expect(within(drawer()).getByLabelText('Đang cập nhật')).toBeTruthy();
    expect(
      within(drawer()).getByRole('button', { name: 'Đóng gói' }).hasAttribute('disabled'),
    ).toBe(true);
    // 499 ms sau lúc gửi (waitFor ở trên có thể đã tua đồng hồ giả một ít): ack chưa về.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(sentAt + 499 - Date.now());
    });
    expect(within(rowOf('SP0001')).getByLabelText('Đang cập nhật')).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    await waitFor(() => {
      expect(within(rowOf('SP0001')).queryByLabelText('Đang cập nhật')).toBeNull();
    });
    expect(within(rowOf('SP0001')).getByText('Đã xác nhận')).toBeTruthy();
    expect(
      within(drawer()).getByRole('button', { name: 'Đóng gói' }).hasAttribute('disabled'),
    ).toBe(false);
  });

  it('(2) ack CONFLICT → trạng thái theo bản server trong details, có cảnh báo, không GET lại', async () => {
    const order = makeOrder({ id: 'o_2', code: 'SP0002', status: 'pending', version: 1 });
    const { client, calls } = setup({ rows: [order], url: '/admin/orders?order=o_2' });
    const acks = holdAcks(client);

    await clickInDrawer('Xác nhận');
    await waitFor(() => {
      expect(within(rowOf('SP0002')).getByText('Đã xác nhận')).toBeTruthy();
    });
    acks.reply({
      ok: false,
      error: {
        code: 'CONFLICT',
        message: 'Đơn đã được cập nhật bởi người khác',
        details: { current: toOrder({ ...order, status: 'cancelled', version: 2 }) },
      },
    });

    expect(
      await screen.findByText(
        'Đơn SP0002 vừa được cập nhật bởi người khác. Đã tải trạng thái mới nhất.',
      ),
    ).toBeTruthy();
    await waitFor(() => {
      expect(within(rowOf('SP0002')).getByText('Đã huỷ')).toBeTruthy();
    });
    expect(within(drawer()).getByText('Đã huỷ', { selector: '.ant-tag' })).toBeTruthy();
    expect(within(drawer()).queryByRole('button', { name: 'Xác nhận' })).toBeNull();
    expect(calls.detail).toEqual(['o_2']);
    expect(calls.patch).toHaveLength(0);
  });

  it('(3) ack INVALID_TRANSITION → về trạng thái cũ, báo lỗi bằng thông điệp server', async () => {
    const order = makeOrder({ id: 'o_3', code: 'SP0003', status: 'pending', version: 1 });
    const { client } = setup({ rows: [order], url: '/admin/orders?order=o_3' });
    const acks = holdAcks(client);

    await clickInDrawer('Xác nhận');
    await waitFor(() => {
      expect(within(rowOf('SP0003')).getByText('Đã xác nhận')).toBeTruthy();
    });
    acks.reply({
      ok: false,
      error: { code: 'INVALID_TRANSITION', message: 'Không thể chuyển từ pending sang confirmed' },
    });

    expect(await screen.findByText('Không thể chuyển từ pending sang confirmed')).toBeTruthy();
    await waitFor(() => {
      expect(within(rowOf('SP0003')).getByText('Chờ xác nhận')).toBeTruthy();
    });
    expect(within(rowOf('SP0003')).queryByLabelText('Đang cập nhật')).toBeNull();
    expect(
      within(drawer()).getByRole('button', { name: 'Xác nhận' }).hasAttribute('disabled'),
    ).toBe(false);
  });

  it('(3b) hết giờ ack → hoàn tác, "Không có phản hồi, vui lòng thử lại", GET lại đơn, không gửi lại', async () => {
    const order = makeOrder({ id: 'o_4', code: 'SP0004', status: 'pending', version: 1 });
    const { client, calls } = setup({ rows: [order], url: '/admin/orders?order=o_4' });
    const acks = holdAcks(client);

    await clickInDrawer('Xác nhận');
    acks.reply({ ok: false, error: { code: 'UNAVAILABLE', message: 'ACK_TIMEOUT' } });

    expect(await screen.findByText('Không có phản hồi, vui lòng thử lại')).toBeTruthy();
    await waitFor(() => {
      expect(calls.detail).toEqual(['o_4', 'o_4']);
    });
    await waitFor(() => {
      expect(within(rowOf('SP0004')).getByText('Chờ xác nhận')).toBeTruthy();
    });
    expect(client.emitted).toHaveLength(1);
    expect(calls.patch).toHaveLength(0);
  });

  it('(4) socket chưa kết nối → rơi về PATCH REST (MSW nhận request), bảng vẫn đổi', async () => {
    const order = makeOrder({ id: 'o_5', code: 'SP0005', status: 'pending', version: 1 });
    const { calls } = setup({
      rows: [order],
      url: '/admin/orders?order=o_5',
      connected: false,
    });

    await clickInDrawer('Xác nhận');

    await waitFor(() => {
      expect(calls.patch).toEqual([{ id: 'o_5', to: 'confirmed', version: 1 }]);
    });
    await waitFor(() => {
      expect(within(rowOf('SP0005')).getByText('Đã xác nhận')).toBeTruthy();
      expect(within(rowOf('SP0005')).queryByLabelText('Đang cập nhật')).toBeNull();
    });
    expect(calls.list).toHaveLength(1);
  });

  it('(5) order:updated cùng version tới trước ack → không render lại Tag, không nhấp nháy', async () => {
    const order = makeOrder({ id: 'o_6', code: 'SP0006', status: 'pending', version: 1 });
    const { client, calls } = setup({ rows: [order], url: '/admin/orders?order=o_6' });
    const acks = holdAcks(client);
    await screen.findByText('SP0006');

    const rendersBeforeClick = tagRenders.length;
    await clickInDrawer('Xác nhận');
    await waitFor(() => {
      expect(within(rowOf('SP0006')).getByLabelText('Đang cập nhật')).toBeTruthy();
    });
    const rendersBeforeEvent = tagRenders.length;

    // Sự kiện của chính lần đổi này tới trước ack: cùng version với bản tạm (2), `updatedAt` thật
    // của server (khác bản trong cache).
    const saved = toOrder({
      ...order,
      status: 'confirmed',
      version: 2,
      updatedAt: '2026-12-16T09:00:00.000Z',
    });
    act(() => {
      client.emitBatch([orderUpdated(saved)]);
    });
    // Lần ghi cache (nếu có) báo cho UI ở khung hình kế tiếp (autoBatch 'raf'): chờ đúng một
    // requestAnimationFrame rồi mới đếm, không chờ theo thời gian.
    await act(async () => {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    });

    expect(tagRenders.length).toBe(rendersBeforeEvent);

    acks.reply({ ok: true, data: saved });
    await waitFor(() => {
      expect(within(rowOf('SP0006')).queryByLabelText('Đang cập nhật')).toBeNull();
    });
    // Từ lúc bấm: Tag chỉ đi pending → confirmed, không lần nào quay lại "pending".
    const sinceClick = tagRenders.slice(rendersBeforeClick);
    const afterClick = sinceClick.slice(sinceClick.indexOf('confirmed'));
    expect(afterClick).not.toContain('pending');
    expect(within(rowOf('SP0006')).getByText('Đã xác nhận')).toBeTruthy();
    expect(calls.list).toHaveLength(1);
  });

  it('nút bị disable khi đơn đang chờ: bấm 2 lần chỉ gửi 1 lần', async () => {
    const order = makeOrder({ id: 'o_7', code: 'SP0007', status: 'pending', version: 1 });
    const { client } = setup({ rows: [order], url: '/admin/orders?order=o_7' });
    const acks = holdAcks(client);
    const user = userEvent.setup();

    await clickInDrawer('Xác nhận', user);
    const next = await within(drawer()).findByRole('button', { name: 'Đóng gói' });
    expect(next.hasAttribute('disabled')).toBe(true);
    await user.click(next);
    await user.click(within(drawer()).getByRole('button', { name: 'Huỷ' }));

    expect(client.emitted).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Huỷ đơn' })).toBeNull();
    acks.reply(confirmedAck(order));
    await waitFor(() => {
      expect(next.hasAttribute('disabled')).toBe(false);
    });
  });
  it('đóng Drawer rồi mở lại khi đơn còn chờ → nút vẫn disable (theo cờ saving của cache), bấm không gửi', async () => {
    const order = makeOrder({ id: 'o_8', code: 'SP0008', status: 'pending', version: 1 });
    const { client } = setup({ rows: [order], url: '/admin/orders?order=o_8' });
    const acks = holdAcks(client);
    const user = userEvent.setup();

    await clickInDrawer('Xác nhận', user);
    await user.click(drawerCloseButton());
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    // Mở lại: OrderActions mới, mutation của nó chưa chạy gì (isLoading = false).
    await user.click(screen.getByText('SP0008'));
    const next = await within(await screen.findByRole('dialog')).findByRole('button', {
      name: 'Đóng gói',
    });
    expect(next.hasAttribute('disabled')).toBe(true);
    await user.click(next);
    expect(client.emitted).toHaveLength(1);

    acks.reply(confirmedAck(order));
    await waitFor(() => {
      expect(next.hasAttribute('disabled')).toBe(false);
    });
  });
});

describe('Orders: xác nhận hàng loạt optimistic', () => {
  it('(6) bulk 3 đơn, 1 conflict → cả 3 đổi ngay; xong thì 2 giữ trạng thái mới, 1 theo bản server', async () => {
    const a = makeOrder({ id: 'o_a', code: 'SPA', status: 'pending', version: 1 });
    const b = makeOrder({ id: 'o_b', code: 'SPB', status: 'pending', version: 3 });
    const c = makeOrder({ id: 'o_c', code: 'SPC', status: 'pending', version: 1 });
    const held = deferred();
    const { calls } = setup({
      rows: [a, b, c],
      bulk: async (): Promise<BulkStatusResponse> => {
        await held.promise;
        return {
          results: [
            { id: 'o_a', ok: true, order: toOrder({ ...a, status: 'confirmed', version: 2 }) },
            {
              id: 'o_b',
              ok: false,
              error: {
                code: 'CONFLICT',
                message: 'Đơn đã được cập nhật bởi người khác',
                details: { current: toOrder({ ...b, status: 'cancelled', version: 4 }) },
              },
            },
            { id: 'o_c', ok: true, order: toOrder({ ...c, status: 'confirmed', version: 2 }) },
          ],
        };
      },
    });
    const user = userEvent.setup();
    await screen.findByText('SPA');
    for (const code of ['SPA', 'SPB', 'SPC']) {
      await user.click(within(rowOf(code)).getByRole('checkbox'));
    }

    await user.click(screen.getByRole('button', { name: 'Xác nhận 3 đơn' }));

    await waitFor(() => {
      expect(calls.bulk).toHaveLength(1);
      for (const code of ['SPA', 'SPB', 'SPC']) {
        expect(within(rowOf(code)).getByText('Đã xác nhận')).toBeTruthy();
        expect(within(rowOf(code)).getByLabelText('Đang cập nhật')).toBeTruthy();
      }
    });

    held.resolve();

    expect(await screen.findByText('Đã xác nhận 2 đơn, 1 đơn lỗi')).toBeTruthy();
    await waitFor(() => {
      expect(within(rowOf('SPB')).getByText('Đã huỷ')).toBeTruthy();
    });
    expect(within(rowOf('SPA')).getByText('Đã xác nhận')).toBeTruthy();
    expect(within(rowOf('SPC')).getByText('Đã xác nhận')).toBeTruthy();
    expect(screen.queryByLabelText('Đang cập nhật')).toBeNull();
    expect(calls.list).toHaveLength(1);
    expect(calls.detail).toHaveLength(0);
  });

  it('cả request bulk lỗi → hoàn tác hết', async () => {
    const a = makeOrder({ id: 'o_x', code: 'SPX', status: 'pending', version: 1 });
    const b = makeOrder({ id: 'o_y', code: 'SPY', status: 'pending', version: 1 });
    // Không truyền `bulk`: handler mặc định của fixture trả 500.
    setup({ rows: [a, b] });
    const user = userEvent.setup();
    await screen.findByText('SPX');
    await user.click(within(rowOf('SPX')).getByRole('checkbox'));
    await user.click(within(rowOf('SPY')).getByRole('checkbox'));

    await user.click(screen.getByRole('button', { name: 'Xác nhận 2 đơn' }));

    expect(await screen.findByText('Không xác nhận được các đơn đã chọn')).toBeTruthy();
    await waitFor(() => {
      expect(within(rowOf('SPX')).getByText('Chờ xác nhận')).toBeTruthy();
    });
    expect(within(rowOf('SPY')).getByText('Chờ xác nhận')).toBeTruthy();
    expect(screen.queryByLabelText('Đang cập nhật')).toBeNull();
  });
});
