import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { createFakeClientFactory } from '@/socket/fakeRealtimeClient';
import { statusChanged } from '@/socket/socketActions';
import { authenticated, renderWithStore } from '@/test/render';

import { ConnectionBadge } from './ConnectionBadge';

function renderBadge() {
  const factory = createFakeClientFactory();
  const view = renderWithStore(<ConnectionBadge />, {
    auth: authenticated(),
    realtime: { createClient: factory.createClient },
  });
  const setStatus = (status: Parameters<typeof statusChanged>[0]['status'], attempt = 0) => {
    act(() => {
      view.store.dispatch(statusChanged({ status, attempt }));
    });
  };
  const region = () => view.container.querySelector('[aria-live="polite"]');
  return { ...view, factory, setStatus, region };
}

const tagClass = (text: string) => screen.getByText(text).closest('.ant-tag')?.className ?? '';

describe('ConnectionBadge', () => {
  it('(7) hiện đúng 3 trạng thái trong vùng aria-live="polite"', () => {
    const { setStatus, region } = renderBadge();
    expect(region()).not.toBeNull();

    setStatus('connected');
    expect(tagClass('Live')).toMatch(/success/);
    expect(region()?.textContent).toBe('Live');

    setStatus('reconnecting', 3);
    expect(tagClass('Đang kết nối lại (lần 3)…')).toMatch(/warning/);

    setStatus('offline');
    expect(tagClass('Mất kết nối')).toMatch(/error/);
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeTruthy();
    expect(region()?.textContent).toContain('Mất kết nối');
  });

  it('(7) nút "Thử lại" dispatch socket/connect → client kết nối lại', async () => {
    const user = userEvent.setup();
    const { setStatus, factory } = renderBadge();
    setStatus('offline');

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(factory.clients).toHaveLength(1);
    expect(factory.clients[0]?.connectCalls).toBe(1);
  });

  it('connecting → vàng "Đang kết nối…"; idle → không hiện gì; chỉ offline mới có "Thử lại"', () => {
    const { setStatus, region } = renderBadge();
    expect(region()?.textContent).toBe('');

    setStatus('connecting');
    expect(tagClass('Đang kết nối…')).toMatch(/warning/);
    expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();
  });

  it('(T16) reconnecting với attempt 0 (giả lập mất mạng) → "Đang kết nối lại…", không có "(lần 0)"', () => {
    const { setStatus, region } = renderBadge();
    setStatus('reconnecting', 0);
    expect(tagClass('Đang kết nối lại…')).toMatch(/warning/);
    expect(region()?.textContent).toBe('Đang kết nối lại…');
    expect(region()?.textContent).not.toContain('lần');

    setStatus('reconnecting', 1);
    expect(region()?.textContent).toBe('Đang kết nối lại (lần 1)…');
  });
});
