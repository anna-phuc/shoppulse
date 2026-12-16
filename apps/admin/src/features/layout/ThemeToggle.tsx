'use client';

import { MoonOutlined, SunOutlined } from '@ant-design/icons';
import { Button, Tooltip } from 'antd';

import { themeChanged } from '@/features/ui/uiSlice';
import { useAppDispatch, useAppSelector } from '@/store/hooks';

/** Nút đổi theme tạm ở Header (T16 thêm vào trang Cài đặt). */
export function ThemeToggle() {
  const mode = useAppSelector((state) => state.ui.theme);
  const dispatch = useAppDispatch();
  const label = mode === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối';
  return (
    <Tooltip title={label}>
      <Button
        type="text"
        aria-label={label}
        icon={mode === 'dark' ? <SunOutlined /> : <MoonOutlined />}
        onClick={() => dispatch(themeChanged(mode === 'dark' ? 'light' : 'dark'))}
      />
    </Tooltip>
  );
}
