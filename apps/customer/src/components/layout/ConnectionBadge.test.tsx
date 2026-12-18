import type { ConnectionStatus } from '@shoppulse/realtime-client';
import { act, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { LOCALE_STORAGE_KEY } from '@/i18n/localeStore';
import { onlyFakeClient } from '@/test/FakeRealtimeClient';
import { setLocation } from '@/test/navigation';
import { renderSignedIn } from '@/test/orders';

import { ConnectionBadge } from './ConnectionBadge';

async function renderBadge() {
  setLocation('/orders');
  await renderSignedIn(<ConnectionBadge />);
}

function emit(status: ConnectionStatus, attempt = 0) {
  act(() => {
    onlyFakeClient().emitStatus(status, attempt);
  });
}

describe('ConnectionBadge (Customer)', () => {
  it.each<[ConnectionStatus, number, string]>([
    ['idle', 0, 'Chưa kết nối'],
    ['connecting', 0, 'Đang kết nối…'],
    ['connected', 0, 'Đã kết nối'],
    ['reconnecting', 3, 'Đang kết nối lại (lần 3)…'],
    ['offline', 0, 'Mất kết nối'],
  ])('%s → role="img" có tên "%s" (không chỉ báo bằng màu)', async (status, attempt, label) => {
    await renderBadge();
    emit(status, attempt);
    const badge = screen.getByRole('img', { name: label });
    // Chữ hiện ra (từ `sm`) trùng tên truy cập và bị ẩn khỏi cây a11y để không đọc hai lần.
    const caption = badge.querySelector('[aria-hidden="true"]');
    expect(caption?.textContent).toBe(label);
  });

  it('đổi trạng thái liên tiếp: tên truy cập theo trạng thái mới nhất, số lần thử cập nhật', async () => {
    await renderBadge();
    emit('reconnecting', 1);
    expect(screen.getByRole('img', { name: 'Đang kết nối lại (lần 1)…' })).toBeTruthy();
    emit('reconnecting', 2);
    expect(screen.getByRole('img', { name: 'Đang kết nối lại (lần 2)…' })).toBeTruthy();
    emit('connected');
    expect(screen.getByRole('img', { name: 'Đã kết nối' })).toBeTruthy();
    expect(screen.queryByRole('img', { name: /Đang kết nối lại/ })).toBeNull();
  });

  it('tiếng Anh: nhãn theo ngôn ngữ đang chọn', async () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'en');
    await renderBadge();
    emit('reconnecting', 2);
    expect(screen.getByRole('img', { name: 'Reconnecting (attempt 2)…' })).toBeTruthy();
    emit('offline');
    expect(screen.getByRole('img', { name: 'Offline' })).toBeTruthy();
  });
});
