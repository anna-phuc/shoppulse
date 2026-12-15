'use client';

import type { ReactNode } from 'react';

import { SessionBootstrap } from '@/features/auth/SessionBootstrap';
import { UiPrefsLoader } from '@/features/ui/UiPrefsLoader';
import { StoreProvider } from '@/store/StoreProvider';
import { ThemeProvider } from '@/theme/ThemeProvider';
import type { ThemeMode } from '@/theme/tokens';

export function Providers({
  initialTheme,
  children,
}: {
  initialTheme: ThemeMode;
  children: ReactNode;
}) {
  return (
    <StoreProvider initialTheme={initialTheme}>
      <SessionBootstrap />
      <UiPrefsLoader />
      <ThemeProvider>{children}</ThemeProvider>
    </StoreProvider>
  );
}
