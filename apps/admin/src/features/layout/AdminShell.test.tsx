import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { UI_PREFS_KEY } from '@/features/ui/uiPersistence';
import { api, server } from '@/test/msw';
import { setLocation } from '@/test/navigation';
import { authenticated, renderWithStore } from '@/test/render';

import { AdminShell } from './AdminShell';
import { activeNavHref } from './navItems';

describe('activeNavHref', () => {
  it.each([
    ['/admin', '/admin'],
    ['/admin/', '/admin'],
    ['/admin/orders', '/admin/orders'],
    ['/admin/orders/o_1', '/admin/orders'],
    ['/admin/inbox', '/admin/inbox'],
    ['/admin/ordersx', undefined],
    ['/admin/unknown', undefined],
  ])('%s → %s', (path, expected) => {
    expect(activeNavHref(path)).toBe(expected);
  });
});

describe('AdminShell', () => {
  it('menu tiếng Việt, mục ứng với route được chọn, nội dung trang hiển thị', () => {
    setLocation('/admin/orders/o_1');
    renderWithStore(
      <AdminShell>
        <p>Nội dung</p>
      </AdminShell>,
      { auth: authenticated() },
    );
    const menu = screen.getByRole('menu');
    for (const label of ['Tổng quan', 'Đơn hàng', 'Tồn kho', 'Hộp thư', 'Cài đặt']) {
      expect(within(menu).getByRole('link', { name: label })).toBeTruthy();
    }
    const selected = menu.querySelectorAll('.ant-menu-item-selected');
    expect(selected).toHaveLength(1);
    expect(selected[0]?.textContent).toBe('Đơn hàng');
    expect(screen.getByText('Nội dung')).toBeTruthy();
  });

  it('thu gọn Sider → state ui + localStorage', async () => {
    const { store, container } = renderWithStore(<AdminShell>x</AdminShell>, {
      auth: authenticated(),
    });
    const trigger = container.querySelector('.ant-layout-sider-trigger');
    expect(trigger).not.toBeNull();

    await userEvent.setup().click(trigger as HTMLElement);

    expect(store.getState().ui.siderCollapsed).toBe(true);
    expect(window.localStorage.getItem(UI_PREFS_KEY)).toBe('{"siderCollapsed":true}');
  });

  it('menu tài khoản hiện email; Đăng xuất gọi /auth/logout và kết thúc phiên', async () => {
    let logoutCalls = 0;
    server.use(
      http.post(api('/auth/logout'), () => {
        logoutCalls++;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { store } = renderWithStore(<AdminShell>x</AdminShell>, { auth: authenticated() });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /Tài khoản/ }));
    expect((await screen.findAllByText('admin@shoppulse.dev')).length).toBeGreaterThan(0);
    await user.click(await screen.findByText('Đăng xuất'));

    await waitFor(() => {
      expect(store.getState().auth.status).toBe('anonymous');
    });
    expect(logoutCalls).toBe(1);
  });
});
