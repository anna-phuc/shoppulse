import InitColorSchemeScript from '@mui/material/InitColorSchemeScript';
import { AppRouterCacheProvider } from '@mui/material-nextjs/v16-appRouter';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

import { COLOR_SCHEME_ATTRIBUTE, DEFAULT_COLOR_MODE } from '@/theme/colorMode';
import { PAGE_BACKGROUND } from '@/theme/palette';

import { Providers } from './providers';

export const metadata: Metadata = {
  title: 'ShopPulse',
  description: 'Theo dõi đơn hàng và trò chuyện với shop theo thời gian thực.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: PAGE_BACKGROUND.light },
    { media: '(prefers-color-scheme: dark)', color: PAGE_BACKGROUND.dark },
  ],
};

/**
 * `InitColorSchemeScript` chạy trước lần paint đầu: đọc mode đã lưu (hoặc theo hệ điều hành) và đặt
 * class `light`/`dark` lên `<html>` (D-118). CSS variables của cả hai scheme đã có trong HTML SSR
 * (`AppRouterCacheProvider` gom CSS của Emotion), nên dark mode + F5 không chớp nền sáng.
 * `suppressHydrationWarning`: script đổi thuộc tính của `<html>` trước khi React hydrate.
 */
export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <body>
        <InitColorSchemeScript
          attribute={COLOR_SCHEME_ATTRIBUTE}
          defaultMode={DEFAULT_COLOR_MODE}
        />
        <AppRouterCacheProvider>
          <Providers>{children}</Providers>
        </AppRouterCacheProvider>
      </body>
    </html>
  );
}
