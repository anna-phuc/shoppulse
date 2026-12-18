'use client';

import { LogoutOutlined, UserOutlined } from '@ant-design/icons';
import { Button, Dropdown, type MenuProps } from 'antd';

import { selectAuth } from '@/features/auth/authSlice';
import { logout } from '@/features/auth/session';
import { useAppDispatch, useAppSelector } from '@/store/hooks';

/** Menu tài khoản: email + Đăng xuất. Đăng xuất xong AuthGate đưa về trang đăng nhập. */
export function AccountMenu() {
  const { user } = useAppSelector(selectAuth);
  const dispatch = useAppDispatch();
  const items: MenuProps['items'] = [
    { key: 'email', label: user?.email ?? '', disabled: true },
    { type: 'divider' },
    { key: 'logout', label: 'Đăng xuất', icon: <LogoutOutlined />, danger: true },
  ];
  return (
    <Dropdown
      trigger={['click']}
      menu={{
        items,
        onClick: ({ key }) => {
          if (key === 'logout') void dispatch(logout());
        },
      }}
    >
      {/* Tên đọc được phải chứa chữ đang hiện (email), WCAG 2.5.3: người dùng điều khiển bằng giọng nói gọi
          nút theo chữ họ thấy. */}
      <Button
        type="text"
        icon={<UserOutlined />}
        aria-label={user?.email ? `Tài khoản ${user.email}` : 'Tài khoản'}
      >
        {user?.email}
      </Button>
    </Dropdown>
  );
}
