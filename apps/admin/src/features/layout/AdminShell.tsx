'use client';

import { Flex, Layout, Menu, theme } from 'antd';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

import { ConnectionBadge } from '@/features/connection/ConnectionBadge';
import { NotificationBell } from '@/features/notifications/NotificationBell';
import { siderCollapsedChanged } from '@/features/ui/uiSlice';
import { useAppDispatch, useAppSelector } from '@/store/hooks';

import { AccountMenu } from './AccountMenu';
import { NAV_ITEMS, activeNavHref } from './navItems';
import { ThemeToggle } from './ThemeToggle';

/** Khung chung của các trang dashboard: Sider thu gọn được + Header + nội dung. */
export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const collapsed = useAppSelector((state) => state.ui.siderCollapsed);
  const dispatch = useAppDispatch();
  const { token } = theme.useToken();
  const active = activeNavHref(pathname);

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Layout.Sider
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
            color: token.colorPrimary,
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
          style={{ borderInlineEnd: 'none' }}
        />
      </Layout.Sider>
      <Layout>
        <Layout.Header
          style={{
            background: token.colorBgContainer,
            borderBottom: `1px solid ${token.colorBorderSecondary}`,
            paddingInline: 24,
          }}
        >
          <Flex align="center" justify="flex-end" gap={8} style={{ height: '100%' }}>
            <ConnectionBadge />
            <NotificationBell />
            <ThemeToggle />
            <AccountMenu />
          </Flex>
        </Layout.Header>
        <Layout.Content style={{ padding: 24 }}>{children}</Layout.Content>
      </Layout>
    </Layout>
  );
}
