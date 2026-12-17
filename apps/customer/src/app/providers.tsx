'use client';

import type { ReactNode } from 'react';

import { AuthProvider } from '@/contexts/AuthContext';
import { ChatProvider } from '@/contexts/ChatContext';
import { LocaleProvider } from '@/contexts/LocaleContext';
import { SocketProvider } from '@/contexts/SocketContext';
import { ThemeModeProvider } from '@/contexts/ThemeModeContext';
import { AppThemeProvider } from '@/theme/AppThemeProvider';

/**
 * Thứ tự provider (SPEC, D-107): Theme > Locale > Auth > Socket (+ ConnectionStatus) > Chat. Mỗi
 * tầng chỉ dựa vào tầng ngoài nó: Socket cần phiên của Auth, Chat cần người dùng để reset.
 */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <AppThemeProvider>
      <ThemeModeProvider>
        <LocaleProvider>
          <AuthProvider>
            <SocketProvider>
              <ChatProvider>{children}</ChatProvider>
            </SocketProvider>
          </AuthProvider>
        </LocaleProvider>
      </ThemeModeProvider>
    </AppThemeProvider>
  );
}
