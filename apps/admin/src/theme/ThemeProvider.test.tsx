import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { theme } from 'antd';
import { describe, expect, it } from 'vitest';

import { ThemeToggle } from '@/features/layout/ThemeToggle';
import { renderWithStore } from '@/test/render';

import { THEMES } from './tokens';

/** Đọc token mà ConfigProvider đang cấp cho component AntD. */
function TokenProbe() {
  const { token } = theme.useToken();
  return <output data-testid="bg">{token.colorBgContainer}</output>;
}

const darkBg = theme.getDesignToken(THEMES.dark).colorBgContainer;
const lightBg = theme.getDesignToken(THEMES.light).colorBgContainer;

describe('ThemeProvider + ThemeToggle', () => {
  it('(5) đổi theme → ConfigProvider dùng darkAlgorithm; lựa chọn lưu vào cookie, không reload', async () => {
    const { store } = renderWithStore(
      <>
        <ThemeToggle />
        <TokenProbe />
      </>,
    );
    expect(screen.getByTestId('bg').textContent).toBe(lightBg);

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Chuyển sang giao diện tối' }));

    expect(screen.getByTestId('bg').textContent).toBe(darkBg);
    expect(store.getState().ui.theme).toBe('dark');
    expect(document.cookie).toContain('sp_admin_theme=dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
  });

  it('khởi tạo từ theme của server (cookie) → dark ngay lần render đầu; đổi lại sáng được', async () => {
    renderWithStore(
      <>
        <ThemeToggle />
        <TokenProbe />
      </>,
      { ui: { theme: 'dark' } },
    );
    expect(screen.getByTestId('bg').textContent).toBe(darkBg);

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Chuyển sang giao diện sáng' }));

    expect(screen.getByTestId('bg').textContent).toBe(lightBg);
    expect(document.cookie).toContain('sp_admin_theme=light');
  });
});
