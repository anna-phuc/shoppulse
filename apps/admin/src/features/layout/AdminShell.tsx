'use client';

import { MenuOutlined } from '@ant-design/icons';
import { Button, Flex, Layout, Menu, theme } from 'antd';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import { OrderLiveRegion } from '@/features/announcements/OrderLiveRegion';
import { ConnectionBadge } from '@/features/connection/ConnectionBadge';
import { NotificationBell } from '@/features/notifications/NotificationBell';
import { PerfHud } from '@/features/perf/PerfHud';
import { siderCollapsedChanged } from '@/features/ui/uiSlice';
import { useAppDispatch, useAppSelector } from '@/store/hooks';

import { AccountMenu } from './AccountMenu';
import styles from './AdminShell.module.css';
import { NAV_ITEMS, activeNavHref } from './navItems';
import { ThemeToggle } from './ThemeToggle';

const SIDER_ID = 'admin-sider';
/** `md` của AntD; khớp media query trong AdminShell.module.css. */
export const WIDE_VIEWPORT_QUERY = '(min-width: 768px)';

/** Inline style kèm custom property `--shell-*` cho AdminShell.module.css đọc (màu lấy từ token). */
type ShellStyle = CSSProperties & Record<`--shell-${string}`, string>;

/**
 * Khung chung của các trang dashboard: Sider + Header + nội dung (D-109).
 * - Từ `md`: Sider trong luồng, thu gọn được, trạng thái thu gọn lưu ở `ui.siderCollapsed` (T07).
 * - Dưới `md`: CSS biến Sider thành lớp phủ, mặc định đóng. Mở/đóng là state cục bộ
 *   `mobileOpen`, không đụng `ui.siderCollapsed`, nên không ghi đè tuỳ chọn đã lưu.
 *   Khi lớp phủ mở: Escape đóng và trả focus về nút mở menu, `body` khoá cuộn (không bẫy focus đầy đủ).
 */
export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const storedCollapsed = useAppSelector((state) => state.ui.siderCollapsed);
  const dispatch = useAppDispatch();
  const { token } = theme.useToken();
  const active = activeNavHref(pathname);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  // Chỉ nút ở Header (ẩn từ `md`) bật được `mobileOpen`, nên Sider mở ở mobile luôn hiện đủ chữ.
  const collapsed = mobileOpen ? false : storedCollapsed;

  // Đang mở lớp phủ mà màn hình rộng ra (xoay ngang tablet): đóng lại để Sider về đúng tuỳ chọn
  // đã lưu. Chỉ dọn state khi đổi kích thước; bố cục lần đầu không phụ thuộc JS.
  useEffect(() => {
    if (!mobileOpen) return;
    const wide = window.matchMedia(WIDE_VIEWPORT_QUERY);
    const onChange = () => {
      if (wide.matches) setMobileOpen(false);
    };
    wide.addEventListener('change', onChange);
    return () => {
      wide.removeEventListener('change', onChange);
    };
  }, [mobileOpen]);

  // Lớp phủ đang mở (chỉ dưới `md`): Escape đóng và trả focus về nút mở menu; khoá cuộn trang phía
  // sau. Từ `md` không làm gì (không có lớp phủ). Dọn effect (đóng bằng mọi cách, rộng ra, unmount)
  // trả `overflow` của `body` về giá trị trước khi khoá.
  useEffect(() => {
    if (!mobileOpen || window.matchMedia(WIDE_VIEWPORT_QUERY).matches) return;
    const { body } = document;
    const previousOverflow = body.style.overflow;
    body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMobileOpen(false);
      menuButtonRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      body.style.overflow = previousOverflow;
    };
  }, [mobileOpen]);

  const closeMobile = () => {
    setMobileOpen(false);
  };

  // Media query không đọc được token AntD, nên màu của lớp phủ đi qua biến CSS lấy từ token của
  // theme hiện tại: không viết cứng màu, đổi theme sáng/tối thì đổi theo.
  const shellStyle: ShellStyle = {
    minHeight: '100vh',
    '--shell-mask': token.colorBgMask,
    '--shell-overlay-shadow': token.boxShadowSecondary,
    // Sider phủ lên là bề mặt nổi: ở theme tối colorBgElevated sáng hơn nền nội dung nên tách khỏi
    // trang; ở theme sáng nó trùng colorBgContainer (nền Sider sẵn có) nên không đổi gì.
    '--shell-overlay-bg': token.colorBgElevated,
    // Chấm trạng thái của huy hiệu kết nối dưới md (cùng màu ngữ nghĩa với Tag).
    '--shell-status-success': token.colorSuccess,
    '--shell-status-warning': token.colorWarning,
    '--shell-status-error': token.colorError,
  };

  return (
    <Layout className={styles.shell} style={shellStyle}>
      <Layout.Sider
        id={SIDER_ID}
        className={mobileOpen ? `${styles.sider} ${styles.siderOpen}` : styles.sider}
        collapsible
        collapsed={collapsed}
        onCollapse={(value) => dispatch(siderCollapsedChanged(value))}
        theme="light"
        style={{ borderInlineEnd: `1px solid ${token.colorBorderSecondary}` }}
      >
        <div
          style={{
            height: 64,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 600,
            // Màu chữ thương hiệu (không phải màu nền nút): theme tối cần sáng hơn để đọc được (T21).
            color: token.colorPrimaryText,
          }}
        >
          {collapsed ? 'SP' : 'ShopPulse'}
        </div>
        <Menu
          mode="inline"
          selectedKeys={active ? [active] : []}
          items={NAV_ITEMS.map((item) => ({
            key: item.href,
            icon: item.icon,
            label: <Link href={item.href}>{item.label}</Link>,
          }))}
          onClick={closeMobile}
          style={{ borderInlineEnd: 'none' }}
        />
      </Layout.Sider>
      {mobileOpen ? (
        <div className={styles.backdrop} data-testid="sider-backdrop" onClick={closeMobile} />
      ) : null}
      <Layout>
        <Layout.Header
          style={{
            background: token.colorBgContainer,
            borderBottom: `1px solid ${token.colorBorderSecondary}`,
            paddingInline: 'var(--shell-gutter)',
          }}
        >
          <Flex align="center" justify="flex-end" gap={8} style={{ height: '100%' }}>
            <Button
              ref={menuButtonRef}
              type="text"
              className={styles.menuButton}
              icon={<MenuOutlined />}
              aria-label="Mở menu điều hướng"
              aria-controls={SIDER_ID}
              aria-expanded={mobileOpen}
              onClick={() => {
                setMobileOpen(true);
              }}
            />
            <span className={styles.badge}>
              <ConnectionBadge />
            </span>
            <NotificationBell />
            <ThemeToggle />
            <span className={styles.account}>
              <AccountMenu />
            </span>
          </Flex>
        </Layout.Header>
        <Layout.Content style={{ padding: 'var(--shell-gutter)' }}>{children}</Layout.Content>
      </Layout>
      {/* Live region đơn mới/đổi trạng thái (D-125): một node cho mọi trang, ngoài các cây được đo. */}
      <OrderLiveRegion />
      {/* Bộ đếm render (T21): ngoài mọi cây được đo; chỉ hiện khi bật ở Settings → Hiệu năng. */}
      <PerfHud />
    </Layout>
  );
}
