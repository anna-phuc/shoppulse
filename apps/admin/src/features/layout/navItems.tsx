import {
  DashboardOutlined,
  InboxOutlined,
  MessageOutlined,
  SettingOutlined,
  ShoppingCartOutlined,
} from '@ant-design/icons';
import type { ReactNode } from 'react';

export type NavItem = { href: string; label: string; icon: ReactNode };

export const NAV_ITEMS: readonly NavItem[] = [
  { href: '/admin', label: 'Tổng quan', icon: <DashboardOutlined /> },
  { href: '/admin/orders', label: 'Đơn hàng', icon: <ShoppingCartOutlined /> },
  { href: '/admin/inventory', label: 'Tồn kho', icon: <InboxOutlined /> },
  { href: '/admin/inbox', label: 'Hộp thư', icon: <MessageOutlined /> },
  { href: '/admin/settings', label: 'Cài đặt', icon: <SettingOutlined /> },
];

/** Mục menu ứng với route: `/admin` chỉ khớp đúng; các mục khác khớp cả trang con. */
export function activeNavHref(pathname: string): string | undefined {
  if (pathname === '/admin' || pathname === '/admin/') return '/admin';
  return NAV_ITEMS.find(
    (item) =>
      item.href !== '/admin' && (pathname === item.href || pathname.startsWith(`${item.href}/`)),
  )?.href;
}
