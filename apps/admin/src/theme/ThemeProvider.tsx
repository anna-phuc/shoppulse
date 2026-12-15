'use client';

import { App, ConfigProvider } from 'antd';
import viVN from 'antd/locale/vi_VN';
import dayjs from 'dayjs';
import 'dayjs/locale/vi';
import { useEffect, type ReactNode } from 'react';

import { useAppSelector } from '@/store/hooks';

import { applyThemeToDocument } from './themeCookie';
import { PAGE_BACKGROUND, THEMES } from './tokens';

dayjs.locale('vi');

/** ConfigProvider theo `ui.theme`: đổi theme chỉ là dispatch, không reload trang. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const mode = useAppSelector((state) => state.ui.theme);

  useEffect(() => {
    applyThemeToDocument(mode, PAGE_BACKGROUND[mode]);
  }, [mode]);

  return (
    <ConfigProvider locale={viVN} theme={THEMES[mode]}>
      <App>{children}</App>
    </ConfigProvider>
  );
}
