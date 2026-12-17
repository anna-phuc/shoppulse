import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { theme } from 'antd';
import { http, HttpResponse } from 'msw';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { UI_PREFS_KEY, writeUiPrefs } from '@/features/ui/uiPersistence';
import { api, server } from '@/test/msw';
import { setLocation } from '@/test/navigation';
import { authenticated, renderWithStore } from '@/test/render';
import { THEMES, type ThemeMode } from '@/theme/tokens';

import { AdminShell } from './AdminShell';
import styles from './AdminShell.module.css';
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

/**
 * `matchMedia` giả theo bề rộng viewport, chỉ trong file này (test/setup.ts luôn trả `false`).
 * Hiểu `(min-width: Npx)` / `(max-width: Npx)`; `resizeTo` phát `change` cho query đổi kết quả.
 */
class FakeMediaQueryList extends EventTarget implements MediaQueryList {
  onchange: ((this: MediaQueryList, ev: MediaQueryListEvent) => void) | null = null;
  readonly media: string;
  matches: boolean;

  constructor(media: string, width: number) {
    super();
    this.media = media;
    this.matches = evaluateQuery(media, width);
  }

  update(width: number): void {
    const next = evaluateQuery(this.media, width);
    if (next === this.matches) return;
    this.matches = next;
    this.dispatchEvent(Object.assign(new Event('change'), { matches: next, media: this.media }));
  }

  addListener(listener: ((this: MediaQueryList, ev: MediaQueryListEvent) => void) | null): void {
    if (listener) this.addEventListener('change', listener as EventListener);
  }

  removeListener(listener: ((this: MediaQueryList, ev: MediaQueryListEvent) => void) | null): void {
    if (listener) this.removeEventListener('change', listener as EventListener);
  }
}

function evaluateQuery(media: string, width: number): boolean {
  const conditions = [...media.matchAll(/\((min|max)-width:\s*([\d.]+)px\)/g)];
  return (
    conditions.length > 0 &&
    conditions.every(([, kind, value]) =>
      kind === 'min' ? width >= Number(value) : width <= Number(value),
    )
  );
}

const originalMatchMedia = window.matchMedia.bind(window);
let viewport: { width: number; lists: FakeMediaQueryList[] } = { width: 1440, lists: [] };

function mockViewport(width: number): void {
  viewport = { width, lists: [] };
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string): MediaQueryList => {
      const list = new FakeMediaQueryList(query, viewport.width);
      viewport.lists.push(list);
      return list;
    },
  });
}

afterEach(() => {
  Object.defineProperty(window, 'matchMedia', { writable: true, value: originalMatchMedia });
});

function resizeTo(width: number): void {
  act(() => {
    viewport.width = width;
    for (const list of viewport.lists) list.update(width);
  });
}

const siderOf = (container: HTMLElement) => {
  const aside = container.querySelector('aside');
  expect(aside).not.toBeNull();
  return aside as HTMLElement;
};
const menuButton = () => screen.getByRole('button', { name: 'Mở menu điều hướng' });
const moduleClass = (name: string): string => {
  const value = styles[name];
  if (!value) throw new Error(`AdminShell.module.css không có class ${name}`);
  return value;
};
const isMobileOpen = (container: HTMLElement) =>
  siderOf(container).classList.contains(moduleClass('siderOpen'));

describe('AdminShell dưới md (375 px)', () => {
  beforeEach(() => {
    mockViewport(375);
  });

  it('Sider mặc định đóng; nút ở Header mở lớp phủ; chọn mục menu hoặc bấm nền thì đóng', async () => {
    setLocation('/admin');
    const { container } = renderWithStore(<AdminShell>x</AdminShell>, { auth: authenticated() });
    const user = userEvent.setup();

    expect(isMobileOpen(container)).toBe(false);
    expect(menuButton().getAttribute('aria-expanded')).toBe('false');
    expect(menuButton().getAttribute('aria-controls')).toBe(siderOf(container).id);
    expect(screen.queryByTestId('sider-backdrop')).toBeNull();

    await user.click(menuButton());
    expect(isMobileOpen(container)).toBe(true);
    expect(menuButton().getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('sider-backdrop')).toBeTruthy();

    // Chọn mục đang mở (không điều hướng) vẫn đóng lớp phủ.
    await user.click(within(screen.getByRole('menu')).getByText('Tổng quan'));
    expect(isMobileOpen(container)).toBe(false);
    expect(menuButton().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('sider-backdrop')).toBeNull();

    await user.click(menuButton());
    await user.click(screen.getByTestId('sider-backdrop'));
    expect(isMobileOpen(container)).toBe(false);
    expect(screen.queryByTestId('sider-backdrop')).toBeNull();
  });

  it('tuỳ chọn đã lưu là "thu gọn": Sider mở ở mobile vẫn hiện đủ chữ', async () => {
    const { container } = renderWithStore(<AdminShell>x</AdminShell>, {
      auth: authenticated(),
      ui: { siderCollapsed: true },
    });

    await userEvent.setup().click(menuButton());

    expect(siderOf(container).classList.contains('ant-layout-sider-collapsed')).toBe(false);
    expect(within(siderOf(container)).getByText('ShopPulse')).toBeTruthy();
  });

  it.each([true, false])(
    'mở rồi đóng Sider không đổi tuỳ chọn đã lưu (siderCollapsed=%s)',
    async (stored) => {
      writeUiPrefs(window.localStorage, { siderCollapsed: stored });
      const before = window.localStorage.getItem(UI_PREFS_KEY);
      const { store } = renderWithStore(<AdminShell>x</AdminShell>, {
        auth: authenticated(),
        ui: { siderCollapsed: stored },
      });
      const user = userEvent.setup();
      // Kiểm sau từng bước: ghi rồi ghi lại đúng giá trị cũ khi đóng cũng là ghi đè.
      const expectUnchanged = () => {
        expect(window.localStorage.getItem(UI_PREFS_KEY)).toBe(before);
        expect(store.getState().ui.siderCollapsed).toBe(stored);
      };

      await user.click(menuButton());
      expectUnchanged();
      await user.click(within(screen.getByRole('menu')).getByText('Tổng quan'));
      expectUnchanged();
      await user.click(menuButton());
      expectUnchanged();
      await user.click(screen.getByTestId('sider-backdrop'));
      expectUnchanged();
    },
  );

  it('chưa có tuỳ chọn đã lưu: mở/đóng ở mobile không tạo bản ghi localStorage', async () => {
    renderWithStore(<AdminShell>x</AdminShell>, { auth: authenticated() });
    const user = userEvent.setup();

    await user.click(menuButton());
    await user.click(screen.getByTestId('sider-backdrop'));

    expect(window.localStorage.getItem(UI_PREFS_KEY)).toBeNull();
  });

  it('Escape đóng lớp phủ và trả focus về nút mở menu; body khoá cuộn khi mở, bỏ khoá khi đóng', async () => {
    const { container } = renderWithStore(<AdminShell>x</AdminShell>, { auth: authenticated() });
    const user = userEvent.setup();
    expect(document.body.style.overflow).toBe('');

    await user.click(menuButton());
    expect(isMobileOpen(container)).toBe(true);
    expect(document.body.style.overflow).toBe('hidden');

    // Focus đang ở trong Sider (không phải nút mở), nên trả focus là việc của Escape.
    const link = within(screen.getByRole('menu')).getByRole('link', { name: 'Đơn hàng' });
    link.focus();
    expect(document.activeElement).toBe(link);

    await user.keyboard('{Escape}');

    expect(isMobileOpen(container)).toBe(false);
    expect(menuButton().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('sider-backdrop')).toBeNull();
    expect(document.activeElement).toBe(menuButton());
    expect(document.body.style.overflow).toBe('');
  });

  it('đóng bằng nền, chọn mục menu hay rộng ra ≥ md đều bỏ khoá cuộn, trả lại overflow cũ của body', async () => {
    document.body.style.overflow = 'scroll';
    try {
      renderWithStore(<AdminShell>x</AdminShell>, { auth: authenticated() });
      const user = userEvent.setup();

      await user.click(menuButton());
      expect(document.body.style.overflow).toBe('hidden');
      await user.click(screen.getByTestId('sider-backdrop'));
      expect(document.body.style.overflow).toBe('scroll');

      await user.click(menuButton());
      expect(document.body.style.overflow).toBe('hidden');
      await user.click(within(screen.getByRole('menu')).getByText('Tổng quan'));
      expect(document.body.style.overflow).toBe('scroll');

      await user.click(menuButton());
      expect(document.body.style.overflow).toBe('hidden');
      resizeTo(1024);
      expect(document.body.style.overflow).toBe('scroll');
    } finally {
      document.body.style.overflow = '';
    }
  });

  it('đang mở lớp phủ mà màn hình rộng ra ≥ md: đóng, Sider về đúng tuỳ chọn đã lưu', async () => {
    const { container } = renderWithStore(<AdminShell>x</AdminShell>, {
      auth: authenticated(),
      ui: { siderCollapsed: true },
    });
    await userEvent.setup().click(menuButton());
    expect(siderOf(container).classList.contains('ant-layout-sider-collapsed')).toBe(false);

    resizeTo(1024);

    expect(isMobileOpen(container)).toBe(false);
    expect(siderOf(container).classList.contains('ant-layout-sider-collapsed')).toBe(true);
    expect(screen.queryByTestId('sider-backdrop')).toBeNull();
  });
});

describe('AdminShell từ md (1440 px): hành vi thu gọn như T07', () => {
  beforeEach(() => {
    mockViewport(1440);
  });

  it('nút thu gọn của Sider đổi 200 ↔ 80 px và ghi tuỳ chọn đã lưu', async () => {
    const { store, container } = renderWithStore(<AdminShell>x</AdminShell>, {
      auth: authenticated(),
    });
    const trigger = container.querySelector('.ant-layout-sider-trigger');
    expect(trigger).not.toBeNull();
    const user = userEvent.setup();

    expect(siderOf(container).style.width).toBe('200px');
    await user.click(trigger as HTMLElement);
    expect(store.getState().ui.siderCollapsed).toBe(true);
    expect(siderOf(container).style.width).toBe('80px');
    expect(window.localStorage.getItem(UI_PREFS_KEY)).toBe('{"siderCollapsed":true}');

    await user.click(trigger as HTMLElement);
    expect(siderOf(container).style.width).toBe('200px');
    expect(window.localStorage.getItem(UI_PREFS_KEY)).toBe('{"siderCollapsed":false}');
    expect(isMobileOpen(container)).toBe(false);
  });

  it('Escape và khoá cuộn của lớp phủ mobile không có tác dụng', async () => {
    const { container } = renderWithStore(<AdminShell>x</AdminShell>, { auth: authenticated() });
    const user = userEvent.setup();
    // Nút mở menu bị CSS ẩn từ md; jsdom không áp CSS nên vẫn bấm được: state mở nhưng không khoá.
    await user.click(menuButton());
    expect(document.body.style.overflow).toBe('');

    const link = within(screen.getByRole('menu')).getByRole('link', { name: 'Đơn hàng' });
    link.focus();
    await user.keyboard('{Escape}');

    expect(isMobileOpen(container)).toBe(true);
    expect(document.activeElement).toBe(link);
    expect(document.body.style.overflow).toBe('');
  });

  it('tuỳ chọn đã lưu "thu gọn" được giữ: Sider 80 px, logo "SP"', () => {
    const { container } = renderWithStore(<AdminShell>x</AdminShell>, {
      auth: authenticated(),
      ui: { siderCollapsed: true },
    });
    expect(siderOf(container).style.width).toBe('80px');
    expect(within(siderOf(container)).getByText('SP')).toBeTruthy();
  });
});

/**
 * jsdom không tính layout hay media query, nên phần "Sider phủ lên, không ép nội dung" được kiểm ở
 * mức hợp đồng CSS: đọc AdminShell.module.css bằng CSSOM của jsdom và xem các luật trong
 * `@media (max-width: 767.98px)`. Bố cục thật được thử ở 375/1440 px trong trình duyệt (PR).
 */
describe('AdminShell.module.css', () => {
  // `URL` trong jsdom không phải của Node, nên đổi đường dẫn bằng chuỗi.
  const cssPath = fileURLToPath(import.meta.url).replace(
    /AdminShell\.test\.tsx$/,
    'AdminShell.module.css',
  );
  const loadSheet = () => {
    const style = document.createElement('style');
    style.textContent = readFileSync(cssPath, 'utf8');
    document.head.append(style);
    const parsed = style.sheet;
    style.remove();
    expect(parsed).not.toBeNull();
    return parsed as CSSStyleSheet;
  };
  const rulesIn = (rules: CSSRuleList, selector: string) =>
    [...rules].filter(
      (rule): rule is CSSStyleRule =>
        rule instanceof CSSStyleRule && rule.selectorText === selector,
    );
  const mobileRules = (sheet: CSSStyleSheet) => {
    const media = [...sheet.cssRules].find(
      (rule): rule is CSSMediaRule =>
        rule instanceof CSSMediaRule && rule.media.mediaText === '(max-width: 767.98px)',
    );
    expect(media).toBeDefined();
    return (media as CSSMediaRule).cssRules;
  };

  it('dưới md: Sider ra khỏi luồng (fixed) trên nội dung, đóng thì ẩn, nền nằm dưới Sider', () => {
    const rules = mobileRules(loadSheet());
    const [sider] = rulesIn(rules, 'aside.sider');
    const [open] = rulesIn(rules, 'aside.siderOpen');
    const [backdrop] = rulesIn(rules, 'div.backdrop');
    expect(sider?.style.position).toBe('fixed');
    expect(sider?.style.display).toBe('none');
    expect(open?.style.display).toBe('block');
    expect(backdrop?.style.position).toBe('fixed');
    expect(Number(sider?.style.zIndex)).toBeGreaterThan(Number(backdrop?.style.zIndex));
    expect(Number(backdrop?.style.zIndex)).toBeGreaterThan(0);
  });

  it('lớp phủ lấy màu từ biến token: nền mờ `--shell-mask`, Sider mở có bóng `--shell-overlay-shadow`', () => {
    const rules = mobileRules(loadSheet());
    const [open] = rulesIn(rules, 'aside.siderOpen');
    const [backdrop] = rulesIn(rules, 'div.backdrop');
    expect(backdrop?.style.background).toBe('var(--shell-mask)');
    expect(open?.style.boxShadow).toBe('var(--shell-overlay-shadow)');
  });

  it('không viết cứng màu (hex, rgb/rgba, hsl/hsla) ngoài comment', () => {
    const css = readFileSync(cssPath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(/i);
  });

  it('từ md: nút mở menu và lớp nền bị ẩn', () => {
    const [hidden] = rulesIn(loadSheet().cssRules, 'button.menuButton, div.backdrop');
    expect(hidden?.style.display).toBe('none');
  });

  it('đệm ngang 12 px ở mobile, 24 px từ md', () => {
    const sheet = loadSheet();
    const [desktop] = rulesIn(sheet.cssRules, '.shell');
    const [narrow] = rulesIn(mobileRules(sheet), '.shell');
    expect(desktop?.style.getPropertyValue('--shell-gutter').trim()).toBe('24px');
    expect(narrow?.style.getPropertyValue('--shell-gutter').trim()).toBe('12px');
  });

  it.each<ThemeMode>(['light', 'dark'])(
    'theme %s: biến `--shell-*` trên khung bằng token colorBgMask/boxShadowSecondary, viền Sider colorBorderSecondary',
    (mode) => {
      const token = theme.getDesignToken(THEMES[mode]);
      const { container } = renderWithStore(<AdminShell>x</AdminShell>, {
        auth: authenticated(),
        ui: { theme: mode },
      });
      const shell = container.querySelector<HTMLElement>(`.${moduleClass('shell')}`);
      expect(shell).not.toBeNull();
      const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
      expect(shell?.style.getPropertyValue('--shell-mask')).toBe(token.colorBgMask);
      expect(normalize(shell?.style.getPropertyValue('--shell-overlay-shadow') ?? '')).toBe(
        normalize(token.boxShadowSecondary),
      );
      // jsdom đổi màu hex sang rgb() khi đọc lại; so với chính token đã qua cùng phép đổi.
      const probe = document.createElement('div');
      probe.style.borderInlineEnd = `1px solid ${token.colorBorderSecondary}`;
      expect(siderOf(container).style.borderInlineEnd).toBe(probe.style.borderInlineEnd);
    },
  );

  it('Sider mang class `sider` của module (luật mobile ở trên áp vào nó)', () => {
    mockViewport(375);
    const { container } = renderWithStore(<AdminShell>x</AdminShell>, { auth: authenticated() });
    expect(siderOf(container).classList.contains(moduleClass('sider'))).toBe(true);
  });
});
