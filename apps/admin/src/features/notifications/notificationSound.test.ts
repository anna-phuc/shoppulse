import type { SyncedEvent } from '@shoppulse/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { inventoryLow, orderWithItems } from '@/features/inventory/inventory.fixtures';
import { soundEnabledChanged, uiPrefsRestored } from '@/features/ui/uiSlice';
import { eventsReceived } from '@/socket/socketActions';
import { makeStore } from '@/store';
import { authenticated } from '@/test/render';

import { T0 } from './notifications.fixtures';
import { SOUND_MIN_INTERVAL_MS } from './notificationListeners';

function setup({ sound }: { sound: boolean }) {
  const chime = { play: vi.fn<() => void>(), preview: vi.fn<() => void>() };
  const store = makeStore({ auth: authenticated(), chime });
  if (sound) store.dispatch(uiPrefsRestored({ soundEnabled: true }));
  // `receivedAt` của action đọc Date.now() (đồng hồ giả).
  const receive = (...events: SyncedEvent[]) => store.dispatch(eventsReceived(events));
  const newOrder = () => receive(orderWithItems([['p_ao', 1]]));
  return { store, chime, receive, newOrder };
}

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('âm báo đơn mới', () => {
  it('(bắt buộc 6) 20 đơn trong 1 giây → phát đúng 1 lần, ngay ở đơn đầu (cạnh đầu)', () => {
    const { chime, newOrder } = setup({ sound: true });
    newOrder();
    expect(chime.play).toHaveBeenCalledTimes(1);
    for (let i = 1; i < 20; i += 1) {
      vi.advanceTimersByTime(50);
      newOrder();
    }
    expect(Date.now() - T0).toBe(950);
    expect(chime.play).toHaveBeenCalledTimes(1);
  });

  it('(M6) đúng 3 000 ms sau lần kêu trước → kêu lại; 2 999 ms → chưa', () => {
    const { chime, newOrder } = setup({ sound: true });
    expect(SOUND_MIN_INTERVAL_MS).toBe(3_000);
    newOrder();
    vi.advanceTimersByTime(2_999);
    newOrder();
    expect(chime.play).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    newOrder();
    expect(chime.play).toHaveBeenCalledTimes(2);
    // Cửa sổ tính lại từ lần kêu thứ hai, không từ đơn bị bỏ.
    vi.advanceTimersByTime(2_000);
    newOrder();
    expect(chime.play).toHaveBeenCalledTimes(2);
  });

  it('âm báo tắt → không phát; lô không có order:created → không phát', () => {
    const off = setup({ sound: false });
    off.newOrder();
    expect(off.chime.play).not.toHaveBeenCalled();

    const on = setup({ sound: true });
    on.receive(inventoryLow({ productId: 'p_ao', stock: 1, threshold: 10 }));
    expect(on.chime.play).not.toHaveBeenCalled();
  });

  it('bật âm báo bằng switch → preview (mở khoá trong thao tác người dùng); khôi phục từ localStorage → không', () => {
    const { store, chime } = setup({ sound: false });
    store.dispatch(uiPrefsRestored({ soundEnabled: true }));
    expect(chime.preview).not.toHaveBeenCalled();
    store.dispatch(soundEnabledChanged(false));
    store.dispatch(soundEnabledChanged(true));
    expect(chime.preview).toHaveBeenCalledTimes(1);
    expect(chime.play).not.toHaveBeenCalled();
  });
});
