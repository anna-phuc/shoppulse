import AccountCircleOutlined from '@mui/icons-material/AccountCircleOutlined';
import ChatBubbleOutlineOutlined from '@mui/icons-material/ChatBubbleOutlineOutlined';
import ReceiptLongOutlined from '@mui/icons-material/ReceiptLongOutlined';
import type { ReactElement } from 'react';

import type { MessageKey } from '@/i18n/messages';

export type NavValue = 'orders' | 'chat' | 'account';

/** Mục điều hướng: trang (`href`) hoặc mở widget chat (không phải route, SPEC mục 4). */
export type NavItem = { value: NavValue; label: MessageKey; icon: ReactElement; href?: string };

export const NAV_ITEMS: readonly NavItem[] = [
  { value: 'orders', label: 'nav.orders', icon: <ReceiptLongOutlined />, href: '/orders' },
  { value: 'chat', label: 'nav.chat', icon: <ChatBubbleOutlineOutlined /> },
  { value: 'account', label: 'nav.account', icon: <AccountCircleOutlined />, href: '/account' },
];

/** Mục đang chọn theo đường dẫn; `false` khi không khớp (MUI Tabs/BottomNavigation chấp nhận). */
export function navValueOf(pathname: string): NavValue | false {
  if (pathname === '/orders' || pathname.startsWith('/orders/')) return 'orders';
  if (pathname === '/account' || pathname.startsWith('/account/')) return 'account';
  return false;
}
