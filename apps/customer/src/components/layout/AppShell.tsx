'use client';

import Container from '@mui/material/Container';
import type { ReactNode } from 'react';

import { AppHeader } from './AppHeader';
import { BottomNav } from './BottomNav';

/** Khung chung của các trang đã đăng nhập (mobile-first). */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <>
      <AppHeader />
      <Container
        component="main"
        maxWidth="md"
        sx={{ pt: 2, pb: { xs: 11, md: 4 }, px: { xs: 2 } }}
      >
        {children}
      </Container>
      <BottomNav />
    </>
  );
}
