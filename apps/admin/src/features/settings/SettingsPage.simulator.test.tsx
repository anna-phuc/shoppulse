import type { SimulatorModeState } from '@shoppulse/shared-types';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { kpiTick } from '@/features/notifications/notifications.fixtures';
import { createFakeClientFactory } from '@/socket/fakeRealtimeClient';
import { socketConnect } from '@/socket/socketActions';
import { authenticated, renderWithStore } from '@/test/render';

import { mockSimulatorApi, simulatorModeEvent } from './settings.fixtures';
import { SimulatorCard } from './SimulatorCard';

function renderCard() {
  const factory = createFakeClientFactory();
  const view = renderWithStore(<SimulatorCard />, {
    auth: authenticated(),
    realtime: { createClient: factory.createClient },
  });
  view.store.dispatch(socketConnect());
  const [client] = factory.clients;
  if (!client) throw new Error('chưa có client');
  return { ...view, client };
}

/** Ô của Segmented: input radio có `pointer-events: none`, người dùng bấm vào label bọc ngoài. */
const segment = (name: string) => {
  const label = screen.getByRole('radio', { name }).closest('label');
  if (!label) throw new Error(`không có ô ${name}`);
  return label;
};
const checkedMode = () =>
  screen
    .getAllByRole<HTMLInputElement>('radio')
    .find((input) => input.checked)
    ?.closest('label')?.textContent;
const countdown = () => screen.queryByTestId('burst-countdown')?.textContent ?? null;

afterEach(() => {
  vi.useRealTimers();
});

describe('Card Simulator', () => {
  it('(bắt buộc 1) đổi chế độ → POST đúng body; nhận simulator:mode (tab khác) → UI cập nhật', async () => {
    const user = userEvent.setup();
    let state: SimulatorModeState = { mode: 'normal' };
    const calls = mockSimulatorApi({
      current: () => state,
      post: (body) => {
        state = { mode: 'burst', burstEndsAt: new Date(Date.now() + 30_000).toISOString() };
        return body !== null && typeof body === 'object' && 'mode' in body
          ? state
          : HttpResponse.json({ error: { code: 'VALIDATION', message: 'sai' } }, { status: 400 });
      },
    });
    const { client } = renderCard();
    await waitFor(() => {
      expect(checkedMode()).toBe('Bình thường');
    });
    expect(countdown()).toBeNull();

    await user.click(segment('Burst'));

    await waitFor(() => {
      expect(countdown()).toBe('Burst còn 30 giây');
    });
    expect(calls.posts).toEqual([{ mode: 'burst' }]);
    expect(checkedMode()).toBe('Burst');

    // Tab Admin khác đổi sang paused: chỉ có sự kiện, không có POST từ tab này.
    act(() => {
      client.emitBatch([simulatorModeEvent({ mode: 'paused' }, new Date().toISOString())]);
    });
    await waitFor(() => {
      expect(checkedMode()).toBe('Tạm dừng');
    });
    expect(countdown()).toBeNull();
    expect(screen.getByText('Simulator dừng: không có đơn hay tin nhắn mới.')).toBeTruthy();

    // Burst tự kết thúc: server phát normal.
    act(() => {
      client.emitBatch([simulatorModeEvent({ mode: 'normal' }, new Date().toISOString())]);
    });
    await waitFor(() => {
      expect(checkedMode()).toBe('Bình thường');
    });
    expect(calls.posts).toHaveLength(1);
  });

  it('đồng hồ client nhanh 60 giây: đếm ngược theo giờ server (độ lệch từ kpi:tick)', async () => {
    const serverNow = Date.parse('2026-12-18T03:00:00.000Z');
    // Chỉ giả Date: hẹn giờ thật để MSW/React chạy bình thường; đồng hồ client đứng ở server + 60 s.
    vi.useFakeTimers({ toFake: ['Date'], now: serverNow + 60_000 });
    mockSimulatorApi({
      current: () => ({
        mode: 'burst',
        burstEndsAt: new Date(serverNow + 30_000).toISOString(),
      }),
    });
    const { client } = renderCard();
    act(() => {
      client.emitBatch([kpiTick(new Date(serverNow).toISOString())]);
    });

    await waitFor(() => {
      expect(countdown()).toBe('Burst còn 30 giây');
    });
  });

  it('đối chứng: không có mẫu giờ server → dùng đồng hồ client (mốc đã qua → "Đang kết thúc…")', async () => {
    const serverNow = Date.parse('2026-12-18T03:00:00.000Z');
    vi.useFakeTimers({ toFake: ['Date'], now: serverNow + 60_000 });
    mockSimulatorApi({
      current: () => ({
        mode: 'burst',
        burstEndsAt: new Date(serverNow + 30_000).toISOString(),
      }),
    });
    renderCard();
    await waitFor(() => {
      expect(countdown()).toBe('Đang kết thúc…');
    });
    expect(checkedMode()).toBe('Burst');
  });

  it('POST lỗi → báo lỗi, giữ chế độ cũ', async () => {
    const user = userEvent.setup();
    const calls = mockSimulatorApi({
      current: () => ({ mode: 'normal' }),
      post: () => new HttpResponse(null, { status: 500 }),
    });
    renderCard();
    await waitFor(() => {
      expect(checkedMode()).toBe('Bình thường');
    });
    await user.click(segment('Tạm dừng'));
    expect(
      await screen.findByText('Không đổi được chế độ simulator. Vui lòng thử lại.'),
    ).toBeTruthy();
    expect(checkedMode()).toBe('Bình thường');
    expect(calls.posts).toEqual([{ mode: 'paused' }]);
  });

  it('GET lỗi → "Thử lại" gọi lại GET', async () => {
    const user = userEvent.setup();
    let fail = true;
    const calls = mockSimulatorApi({
      current: () => (fail ? new HttpResponse(null, { status: 500 }) : { mode: 'paused' }),
    });
    renderCard();
    expect(await screen.findByText('Không tải được chế độ simulator')).toBeTruthy();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => {
      expect(checkedMode()).toBe('Tạm dừng');
    });
    expect(calls.get).toBe(2);
  });
});
