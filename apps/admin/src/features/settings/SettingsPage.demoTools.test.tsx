import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConnectionBadge } from '@/features/connection/ConnectionBadge';
import { createFakeClientFactory, type FakeRealtimeClient } from '@/socket/fakeRealtimeClient';
import { socketConnect } from '@/socket/socketActions';
import { disableRtlFakeTimers, enableRtlFakeTimers } from '@/test/fakeTimers';
import { authenticated, renderWithStore } from '@/test/render';

import { PERF_TOGGLE_KEY } from '@/features/perf/perfToggle';
import { renderStats } from '@/features/perf/renderStats';

import { DemoToolsCard } from './DemoToolsCard';
import { mockSimulatorApi } from './settings.fixtures';
import { SettingsPage } from './SettingsPage';
import { PerformanceCard } from './PerformanceCard';

function renderWithClient(ui: React.ReactElement) {
  const factory = createFakeClientFactory();
  const view = renderWithStore(ui, {
    auth: authenticated(),
    realtime: { createClient: factory.createClient },
  });
  view.store.dispatch(socketConnect());
  const [client] = factory.clients;
  if (!client) throw new Error('chưa có client');
  const status = (value: Parameters<FakeRealtimeClient['emitStatus']>[0]) => {
    act(() => {
      client.emitStatus(value, 0);
    });
  };
  return { ...view, client, status };
}

/** Như client thật (D-052): đóng socket, báo `reconnecting` (attempt 0) rồi trả `true`. */
function behaveLikeRealClient(client: FakeRealtimeClient) {
  client.simulateOffline = (ms: number) => {
    client.simulateOfflineCalls.push(ms);
    client.emitStatus('reconnecting', 0);
    return true;
  };
}

const offlineButton = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: /mất mạng|kết nối lại/ });
const badge = (container: HTMLElement) => container.querySelector('[aria-live="polite"]');

afterEach(() => {
  vi.unstubAllEnvs();
  disableRtlFakeTimers();
  renderStats.resetAll();
  window.sessionStorage.clear();
});

describe('Card Công cụ demo: Giả lập mất mạng 10 giây', () => {
  it('(bắt buộc 2) badge vàng rồi xanh; nút đếm ngược, disable tới khi client thật sự connected', async () => {
    enableRtlFakeTimers();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { client, status, container } = renderWithClient(
      <>
        <ConnectionBadge />
        <DemoToolsCard />
      </>,
    );
    behaveLikeRealClient(client);
    status('connected');
    expect(badge(container)?.getAttribute('data-status')).toBe('connected');
    expect(offlineButton().textContent).toBe('Giả lập mất mạng 10 giây');
    expect(offlineButton().disabled).toBe(false);
    expect(
      screen.getByText('Đơn phát sinh trong lúc mất mạng sẽ được bù khi kết nối lại'),
    ).toBeTruthy();

    await user.click(offlineButton());

    expect(client.simulateOfflineCalls).toEqual([10_000]);
    expect(badge(container)?.getAttribute('data-status')).toBe('reconnecting');
    expect(screen.getByText('Đang kết nối lại…').closest('.ant-tag')?.className).toMatch(/warning/);
    expect(offlineButton().disabled).toBe(true);
    expect(offlineButton().textContent).toBe('Đang mất mạng… còn 10 giây');

    act(() => {
      vi.advanceTimersByTime(3_000);
    });
    expect(offlineButton().textContent).toBe('Đang mất mạng… còn 7 giây');
    expect(offlineButton().disabled).toBe(true);

    // Hết 10 giây nhưng client chưa nối lại: nút vẫn disable, chờ trạng thái thật.
    act(() => {
      vi.advanceTimersByTime(7_000);
    });
    expect(offlineButton().textContent).toBe('Đang kết nối lại…');
    expect(offlineButton().disabled).toBe(true);

    status('connected');
    expect(badge(container)?.textContent).toBe('Live');
    expect(screen.getByText('Live').closest('.ant-tag')?.className).toMatch(/success/);
    expect(offlineButton().textContent).toBe('Giả lập mất mạng 10 giây');
    expect(offlineButton().disabled).toBe(false);
  });

  it('client trả false (demo tools tắt ở client) → cảnh báo, không đếm ngược, nút vẫn bật', async () => {
    const user = userEvent.setup();
    const { client, status } = renderWithClient(<DemoToolsCard />);
    status('connected');
    client.simulateOfflineResult = false;

    await user.click(offlineButton());

    expect(await screen.findByText('Công cụ demo đang tắt ở bản này.')).toBeTruthy();
    expect(client.simulateOfflineCalls).toEqual([10_000]);
    expect(offlineButton().textContent).toBe('Giả lập mất mạng 10 giây');
    expect(offlineButton().disabled).toBe(false);
  });

  it('chưa kết nối → nút disable kèm ghi chú', () => {
    const { status } = renderWithClient(<DemoToolsCard />);
    status('reconnecting');
    expect(offlineButton().disabled).toBe(true);
    expect(screen.getByText('Chỉ dùng được khi đang kết nối (Live).')).toBeTruthy();
  });
});

describe('demoToolsAvailable(): card Demo và card Hiệu năng', () => {
  it('production KHÔNG có cờ → nút disable kèm ghi chú env, không có card Hiệu năng', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_DEMO_TOOLS', '');
    mockSimulatorApi({ current: () => ({ mode: 'normal' }) });
    const { status } = renderWithClient(<SettingsPage />);
    status('connected');
    expect(screen.getByText('Công cụ demo')).toBeTruthy();
    expect(offlineButton().disabled).toBe(true);
    expect(
      screen.getByText('Công cụ demo chưa bật ở bản này (NEXT_PUBLIC_DEMO_TOOLS).'),
    ).toBeTruthy();
    expect(screen.queryByText('Hiệu năng')).toBeNull();
    await screen.findByRole('radio', { name: 'Bình thường' });
  });

  it('production CÓ cờ → nút bật, có card Hiệu năng', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_DEMO_TOOLS', 'true');
    mockSimulatorApi({ current: () => ({ mode: 'normal' }) });
    const { status } = renderWithClient(<SettingsPage />);
    status('connected');
    expect(offlineButton().disabled).toBe(false);
    expect(screen.getByText('Hiệu năng')).toBeTruthy();
    await screen.findByRole('radio', { name: 'Bình thường' });
  });

  it('không phải production (dev/test) → card Hiệu năng hiện dù không có cờ', async () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO_TOOLS', '');
    mockSimulatorApi({ current: () => ({ mode: 'normal' }) });
    renderWithClient(<SettingsPage />);
    expect(screen.getByText('Hiệu năng')).toBeTruthy();
    await screen.findByRole('radio', { name: 'Bình thường' });
  });
});

describe('Card Hiệu năng: Batch sự kiện', () => {
  it('gạt tắt → client.setBatchWindow(0); gạt bật → 250', async () => {
    const user = userEvent.setup();
    const { client, store } = renderWithClient(<PerformanceCard />);
    const toggle = screen.getByRole('switch', { name: 'Batch sự kiện' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');

    await user.click(toggle);
    expect(client.batchWindowCalls).toEqual([0]);
    expect(store.getState().settings.batchWindowMs).toBe(0);
    expect(toggle.getAttribute('aria-checked')).toBe('false');

    await user.click(toggle);
    expect(client.batchWindowCalls).toEqual([0, 250]);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
  });
});

describe('Card Hiệu năng: Bộ đếm render (T21)', () => {
  it('mặc định tắt; gạt bật → bật đo và lưu sessionStorage; gạt tắt → xoá', async () => {
    const user = userEvent.setup();
    renderWithClient(<PerformanceCard />);
    const toggle = screen.getByRole('switch', { name: 'Bộ đếm render' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(renderStats.isEnabled()).toBe(false);

    await user.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(renderStats.isEnabled()).toBe(true);
    expect(window.sessionStorage.getItem(PERF_TOGGLE_KEY)).toBe('true');

    await user.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(renderStats.isEnabled()).toBe(false);
    expect(window.sessionStorage.getItem(PERF_TOGGLE_KEY)).toBeNull();
  });

  it('switch batch và switch bộ đếm độc lập nhau', async () => {
    const user = userEvent.setup();
    const { client } = renderWithClient(<PerformanceCard />);
    await user.click(screen.getByRole('switch', { name: 'Bộ đếm render' }));
    expect(client.batchWindowCalls).toEqual([]);
    expect(screen.getByRole('switch', { name: 'Batch sự kiện' }).getAttribute('aria-checked')).toBe(
      'true',
    );
  });
});
