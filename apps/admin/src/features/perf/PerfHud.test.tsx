import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { disableRtlFakeTimers, enableRtlFakeTimers } from '@/test/fakeTimers';

import { HUD_REFRESH_MS, PerfHud } from './PerfHud';
import { PERF_HUD_HIDDEN_KEY, PERF_TOGGLE_KEY } from './perfToggle';
import { renderStats, type RenderSample } from './renderStats';

const commit = (id: string, actualDuration: number): RenderSample => ({
  id,
  phase: 'update',
  actualDuration,
  baseDuration: actualDuration,
  startTime: 0,
  commitTime: 0,
});

const hud = () => screen.queryByRole('complementary', { name: 'Bộ đếm render' });
const row = (id: string) => {
  const region = hud();
  if (!region) throw new Error('HUD không hiện');
  const cell = within(region).getByText(id);
  const tr = cell.closest('tr');
  if (!tr) throw new Error(`không có dòng ${id}`);
  return Array.from(tr.querySelectorAll('td')).map((td) => td.textContent);
};

afterEach(() => {
  renderStats.resetAll();
  delete window.__SHOPPULSE_PERF__;
  window.sessionStorage.clear();
  vi.unstubAllEnvs();
  disableRtlFakeTimers();
});

describe('PerfHud', () => {
  it('mặc định tắt: không hiện HUD', () => {
    render(<PerfHud />);
    expect(hud()).toBeNull();
    expect(renderStats.isEnabled()).toBe(false);
  });

  it('switch đã bật trong tab (sessionStorage) → sau mount bật đo và hiện HUD', async () => {
    window.sessionStorage.setItem(PERF_TOGGLE_KEY, 'true');
    render(<PerfHud />);
    expect(await screen.findByRole('complementary', { name: 'Bộ đếm render' })).toBeTruthy();
    expect(renderStats.isEnabled()).toBe(true);
  });

  it('tab đặt khoá ẩn HUD → vẫn bật đo nhưng không hiện HUD (đo không HUD)', async () => {
    window.sessionStorage.setItem(PERF_TOGGLE_KEY, 'true');
    window.sessionStorage.setItem(PERF_HUD_HIDDEN_KEY, 'true');
    render(<PerfHud />);
    await vi.waitFor(() => {
      expect(renderStats.isEnabled()).toBe(true);
    });
    expect(hud()).toBeNull();
    act(() => {
      renderStats.record(commit('orders-table', 3));
    });
    expect(hud()).toBeNull();
    expect(renderStats.summary().byId['orders-table']?.commits).toBe(1);
  });

  it('production không có cờ demo → không hiện, không bật đo dù đã lưu bật', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_DEMO_TOOLS', '');
    window.sessionStorage.setItem(PERF_TOGGLE_KEY, 'true');
    render(<PerfHud />);
    expect(hud()).toBeNull();
    expect(renderStats.isEnabled()).toBe(false);
  });

  it(`cập nhật số theo nhịp ${String(HUD_REFRESH_MS)} ms, không theo từng commit`, () => {
    enableRtlFakeTimers();
    renderStats.setEnabled(true);
    render(<PerfHud />);
    expect(screen.getByText('Chưa có commit nào từ lần đặt lại gần nhất.')).toBeTruthy();

    act(() => {
      renderStats.record(commit('orders-table', 2));
      renderStats.record(commit('orders-table', 3.5));
      vi.advanceTimersByTime(HUD_REFRESH_MS - 1);
    });
    // Chưa tới nhịp: HUD vẫn hiện số cũ.
    expect(screen.getByText('Chưa có commit nào từ lần đặt lại gần nhất.')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(row('orders-table')).toEqual(['orders-table', '2', '5,5 ms', '3,5 ms']);
  });

  it('"Đặt lại" xoá số ngay', async () => {
    renderStats.setEnabled(true);
    renderStats.record(commit('overview', 1));
    const user = userEvent.setup();
    render(<PerfHud />);
    expect(row('overview')[1]).toBe('1');

    await user.click(screen.getByRole('button', { name: 'Đặt lại' }));
    expect(screen.getByText('Chưa có commit nào từ lần đặt lại gần nhất.')).toBeTruthy();
    expect(renderStats.sampleCount()).toBe(0);
  });

  it('Profiler không đo (bản build không profiling) → báo rõ thay vì hiện 0', () => {
    renderStats.setEnabled(true);
    renderStats.checkMounted('overview');
    render(<PerfHud />);
    expect(screen.getByText(/Profiler không đo/)).toBeTruthy();
  });

  it('không là live region: số đổi liên tục không được đọc cho trình đọc màn hình', () => {
    renderStats.setEnabled(true);
    renderStats.record(commit('overview', 1));
    render(<PerfHud />);
    const region = hud();
    expect(region).toBeTruthy();
    expect(
      region?.querySelector('[aria-live], [role="status"], [role="alert"], [role="log"]'),
    ).toBeNull();
    expect(region?.getAttribute('aria-live')).toBeNull();
    expect(region?.getAttribute('role')).toBeNull();
  });
});
