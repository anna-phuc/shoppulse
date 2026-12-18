import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RenderCounter } from './RenderCounter';
import { renderStats } from './renderStats';

function Clicker() {
  const [count, setCount] = useState(0);
  return (
    <button
      type="button"
      onClick={() => {
        setCount((value) => value + 1);
      }}
    >
      {`Bấm ${String(count)}`}
    </button>
  );
}

const ui = (
  <RenderCounter id="orders-table">
    <Clicker />
  </RenderCounter>
);

afterEach(() => {
  renderStats.resetAll();
  delete window.__SHOPPULSE_PERF__;
  window.sessionStorage.clear();
  vi.unstubAllEnvs();
});

// jsdom chạy bản dev của React: Profiler luôn đo (như `next build --profile`).
describe('RenderCounter', () => {
  it('đang bật đo: đếm 1 commit mount và mỗi lần cây con render lại', async () => {
    const user = userEvent.setup();
    renderStats.setEnabled(true);
    render(ui);
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button'));

    const summary = renderStats.snapshot().byId['orders-table'];
    expect(summary).toMatchObject({ commits: 4, mounts: 1, updates: 3 });
    expect(summary?.totalActualMs).toBeGreaterThanOrEqual(0);
    expect(renderStats.profilerStatus()).toBe('active');
  });

  it('tắt đo: không lưu sample; bật lại giữa chừng không remount cây con', async () => {
    const user = userEvent.setup();
    render(ui);
    await user.click(screen.getByRole('button'));
    await user.click(screen.getByRole('button'));
    expect(renderStats.sampleCount()).toBe(0);
    // Có commit được báo (dù không lưu) nên vẫn biết Profiler đang đo.
    expect(renderStats.profilerStatus()).toBe('active');

    act(() => {
      renderStats.setEnabled(true);
    });
    await user.click(screen.getByRole('button'));

    // State của cây con còn nguyên: không bị remount khi bật đo.
    expect(screen.getByRole('button').textContent).toBe('Bấm 3');
    expect(renderStats.snapshot().byId['orders-table']).toMatchObject({ commits: 1, mounts: 0 });
  });

  it('công cụ demo dùng được → gắn window.__SHOPPULSE_PERF__ cho script đo', () => {
    renderStats.setEnabled(true);
    render(ui);
    const bridge = window.__SHOPPULSE_PERF__;
    expect(bridge?.isEnabled()).toBe(true);
    expect(bridge?.snapshot().byId['orders-table']?.commits).toBe(1);
    act(() => {
      bridge?.reset();
    });
    expect(bridge?.snapshot().samples).toEqual([]);
  });

  it('production không có cờ demo → không Profiler, không đếm, không gắn window.__SHOPPULSE_PERF__', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_DEMO_TOOLS', '');
    const user = userEvent.setup();
    renderStats.setEnabled(true);
    render(ui);
    await user.click(screen.getByRole('button'));

    expect(renderStats.sampleCount()).toBe(0);
    expect(renderStats.profilerStatus()).toBe('unknown');
    expect(window.__SHOPPULSE_PERF__).toBeUndefined();
    expect(screen.getByRole('button').textContent).toBe('Bấm 1');
  });
});
