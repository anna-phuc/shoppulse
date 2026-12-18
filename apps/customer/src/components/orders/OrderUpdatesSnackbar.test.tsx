import { act, fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { currentUrl, setLocation } from '@/test/navigation';
import { emitServerEvent, makeOrder, nextVersion, renderSignedIn } from '@/test/orders';

import {
  noticeReducer,
  initialNoticeState,
  OrderUpdatesSnackbar,
  SNACKBAR_MS,
} from './OrderUpdatesSnackbar';

/** Các thông báo đang có trên màn hình (kể cả cái đang chạy hiệu ứng đóng). */
const notices = () =>
  screen.queryAllByText(/^Đơn #SP\d+ đã chuyển sang /).map((el) => el.textContent);

/**
 * Thời gian ở đây là một phần kịch bản (mỗi Snackbar hiện đúng 4 giây, T18.md), nên dùng đồng hồ giả. Bật
 * sau khi phiên đã khôi phục (MSW + waitFor chạy với đồng hồ thật).
 */
async function renderSnackbar() {
  setLocation('/orders');
  await renderSignedIn(<OrderUpdatesSnackbar />);
  vi.useFakeTimers();
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

/**
 * Cho thời gian trôi trong lúc một Snackbar đang hiện, chia nhiều bước `act`: nếu Snackbar đóng sớm hơn
 * 4 giây, hiệu ứng đóng kịp chạy xong trong các bước sau và cái kế tiếp hiện ra (test thấy ngay).
 */
function advanceShown(ms: number) {
  for (let left = ms; left > 0; left -= 1_000) advance(Math.min(1_000, left));
}

/**
 * Hết 4 giây rồi chờ hiệu ứng đóng chạy xong (Grow của MUI < 500 ms). Hai bước `act` riêng: cập nhật state
 * trong một `act` chỉ được React áp khi `act` kết thúc, nên hẹn giờ của bước sau bắt đầu từ mốc đó.
 */
function finishCurrent() {
  advance(SNACKBAR_MS);
  advance(500);
}

describe('OrderUpdatesSnackbar', () => {
  it('3 cập nhật liên tiếp → 3 Snackbar lần lượt, mỗi cái 4 giây, không chồng nhau', async () => {
    await renderSnackbar();
    emitServerEvent('order:updated', nextVersion(makeOrder(1), 'confirmed'));
    emitServerEvent('order:updated', nextVersion(makeOrder(2, { status: 'packing' }), 'shipping'));
    emitServerEvent(
      'order:updated',
      nextVersion(makeOrder(3, { status: 'shipping' }), 'delivered'),
    );

    expect(notices()).toEqual(['Đơn #SP1 đã chuyển sang Đã xác nhận']);
    advanceShown(SNACKBAR_MS - 1);
    expect(notices()).toEqual(['Đơn #SP1 đã chuyển sang Đã xác nhận']);
    advance(1);
    // Đang đóng: cái kế chưa được mở.
    expect(notices()).toEqual(['Đơn #SP1 đã chuyển sang Đã xác nhận']);
    advance(500);
    expect(notices()).toEqual(['Đơn #SP2 đã chuyển sang Đang giao']);
    advanceShown(SNACKBAR_MS - 1);
    expect(notices()).toEqual(['Đơn #SP2 đã chuyển sang Đang giao']);
    advance(1);
    expect(notices()).toEqual(['Đơn #SP2 đã chuyển sang Đang giao']);
    advance(500);
    expect(notices()).toEqual(['Đơn #SP3 đã chuyển sang Đã giao']);
    finishCurrent();
    expect(notices()).toEqual([]);
  });

  it('nhiều bản của cùng đơn A tới khi Snackbar của B đang hiện → sau B chỉ còn 1 Snackbar của A (bản mới nhất)', async () => {
    await renderSnackbar();
    const a = makeOrder(1);
    emitServerEvent('order:updated', nextVersion(makeOrder(2, { status: 'packing' }), 'shipping'));
    const v2 = nextVersion(a, 'confirmed');
    const v3 = nextVersion(v2, 'packing');
    const v4 = nextVersion(v3, 'shipping');
    emitServerEvent('order:updated', v2);
    emitServerEvent('order:updated', v3);
    emitServerEvent('order:updated', v4);
    expect(notices()).toEqual(['Đơn #SP2 đã chuyển sang Đang giao']);

    finishCurrent();
    expect(notices()).toEqual(['Đơn #SP1 đã chuyển sang Đang giao']);
    finishCurrent();
    expect(notices()).toEqual([]);
  });

  it('bản có version cũ hơn bản đã báo → không thông báo', async () => {
    await renderSnackbar();
    const v3 = nextVersion(nextVersion(makeOrder(1), 'confirmed'), 'packing');
    emitServerEvent('order:updated', v3);
    emitServerEvent('order:updated', { ...v3, status: 'confirmed', version: 2 });
    finishCurrent();
    expect(notices()).toEqual([]);
  });

  it('"Xem" → trang chi tiết của đơn', async () => {
    await renderSnackbar();
    emitServerEvent('order:updated', nextVersion(makeOrder(7), 'confirmed'));
    fireEvent.click(screen.getByRole('button', { name: 'Xem' }));
    expect(currentUrl()).toBe('/orders/o_7');
  });
});

describe('noticeReducer', () => {
  const notice = (id: string, version: number) => ({
    key: `${id}:${version}`,
    id,
    code: id,
    status: 'confirmed' as const,
    version,
  });

  it('không thay thông báo đang hiện/đang đóng của cùng đơn; thay bản chờ tại chỗ', () => {
    const shown = noticeReducer(initialNoticeState, { type: 'received', notice: notice('a', 2) });
    const closing = noticeReducer(shown, { type: 'closed' });
    const queued = [notice('a', 3), notice('b', 2), notice('a', 4)].reduce(
      (state, item) => noticeReducer(state, { type: 'received', notice: item }),
      closing,
    );
    expect(queued.queue.map((item) => item.key)).toEqual(['a:2', 'a:4', 'b:2']);
    expect(queued.open).toBe(false);
    const next = noticeReducer(queued, { type: 'exited' });
    expect(next).toMatchObject({ open: true, queue: [{ key: 'a:4' }, { key: 'b:2' }] });
  });
});
