import { AntdRegistry } from '@ant-design/nextjs-registry';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';

import { THEME_COOKIE, parseThemeMode } from '@/theme/themeCookie';
import { PAGE_BACKGROUND } from '@/theme/tokens';

import { Providers } from './providers';

export const metadata: Metadata = {
  title: 'ShopPulse Admin',
};

/**
 * Theme đọc từ cookie ngay ở server (D-042): HTML SSR và CSS AntD (AntdRegistry) đã đúng theme
 * từ lần paint đầu, nên bật dark mode rồi F5 không thấy nền trắng chớp qua.
 */
export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const mode = parseThemeMode((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html
      lang="vi"
      data-theme={mode}
      style={{ colorScheme: mode, background: PAGE_BACKGROUND[mode] }}
    >
      <body style={{ margin: 0 }}>
        <AntdRegistry>
          <Providers initialTheme={mode}>{children}</Providers>
        </AntdRegistry>
      </body>
    </html>
  );
}
