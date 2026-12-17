import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { AccountScreen } from '@/components/account/AccountScreen';
import { LOCALE_STORAGE_KEY } from '@/i18n/localeStore';
import { AuthProbe, createAuthLog } from '@/test/authProbe';
import { refreshOk, server } from '@/test/msw';
import { setLocation } from '@/test/navigation';
import { renderApp } from '@/test/renderApp';
import { TestRoutes } from '@/test/routes';

import { LocaleProvider, useLocale, useT, type LocaleValue, type Translate } from './LocaleContext';

async function renderAccount() {
  server.use(refreshOk('tok-1'));
  setLocation('/account');
  const log = createAuthLog();
  const view = renderApp(
    <>
      <AuthProbe log={log} />
      <TestRoutes>
        <AccountScreen />
      </TestRoutes>
    </>,
  );
  await log.until('authenticated:pending');
  return view;
}

/** Nhãn điều hướng trên AppBar (tab ngang) – cùng chữ với BottomNavigation. */
function appBarNav() {
  return within(screen.getByRole('banner')).getByRole('tablist');
}

describe('đổi ngôn ngữ', () => {
  it('chọn English → chữ trên AppBar đổi, <html lang="en">; F5 vẫn giữ English', async () => {
    const view = await renderAccount();
    expect(within(appBarNav()).getByRole('tab', { name: 'Đơn hàng' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('vi');

    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Ngôn ngữ' }));
    await user.click(screen.getByRole('option', { name: 'English' }));

    expect(within(appBarNav()).getByRole('tab', { name: 'Orders' })).toBeTruthy();
    expect(within(appBarNav()).queryByRole('tab', { name: 'Đơn hàng' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Account' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('en');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en');

    // F5: unmount toàn bộ app rồi tải lại; lựa chọn đọc từ localStorage.
    view.unmount();
    await renderAccount();
    expect(within(appBarNav()).getByRole('tab', { name: 'Orders' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('en');
  });

  it('giá trị lạ trong localStorage → vi', async () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'fr');
    await renderAccount();
    expect(within(appBarNav()).getByRole('tab', { name: 'Đơn hàng' })).toBeTruthy();
  });
});

describe('LocaleContext', () => {
  it('t giữ nguyên identity khi provider render lại cùng ngôn ngữ; đổi ngôn ngữ thì t đổi', () => {
    const seen: Translate[] = [];
    let api: LocaleValue | null = null;
    function Capture() {
      const value = useLocale();
      api = value;
      seen.push(value.t);
      return null;
    }
    // `children` mới mỗi lần → LocaleProvider render lại.
    const view = render(
      <LocaleProvider>
        <Capture />
      </LocaleProvider>,
    );
    view.rerender(
      <LocaleProvider>
        <Capture />
      </LocaleProvider>,
    );
    expect(seen).toHaveLength(2);
    expect(seen[1]).toBe(seen[0]);

    const current = api as LocaleValue | null;
    act(() => current?.setLocale('en'));
    expect(seen.at(-1)).not.toBe(seen[0]);
    expect(seen.at(-1)?.('nav.orders')).toBe('Orders');
  });

  it('chèn biến vào câu', () => {
    let t: Translate | null = null;
    function Capture() {
      t = useT();
      return null;
    }
    render(
      <LocaleProvider>
        <Capture />
      </LocaleProvider>,
    );
    const translate = t as Translate | null;
    expect(translate?.('connection.reconnecting', { attempt: 3 })).toBe(
      'Đang kết nối lại (lần 3)…',
    );
  });

  it('hydrate: HTML server là vi, đã lưu en → không lệch hydration, sau hydrate hiện en (D-118)', async () => {
    function Label() {
      const t = useT();
      return <p>{t('nav.orders')}</p>;
    }
    const tree = (
      <LocaleProvider>
        <Label />
      </LocaleProvider>
    );
    const container = document.createElement('div');
    container.innerHTML = renderToString(tree);
    document.body.appendChild(container);
    expect(container.textContent).toBe('Đơn hàng');

    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'en');
    const recoverable: unknown[] = [];
    let hydrated = false;
    function Done() {
      useEffect(() => {
        hydrated = true;
      }, []);
      return null;
    }
    // act async: chờ hydrate xong và mọi render lại sau đó (snapshot client khác server).
    const root = await act(() =>
      Promise.resolve(
        hydrateRoot(
          container,
          <>
            {tree}
            <Done />
          </>,
          { onRecoverableError: (error) => recoverable.push(error) },
        ),
      ),
    );
    expect(hydrated).toBe(true);
    expect(recoverable).toEqual([]);
    expect(container.textContent).toBe('Orders');
    act(() => root.unmount());
    container.remove();
  });
});
