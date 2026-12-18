'use client';

import Container from '@mui/material/Container';
import type { ReactNode } from 'react';

import { ChatWidget } from '../chat/ChatWidget';
import { OrderUpdatesSnackbar } from '../orders/OrderUpdatesSnackbar';
import { AppHeader } from './AppHeader';
import { BottomNav } from './BottomNav';

/**
 * Khung chung của các trang đã đăng nhập (mobile-first). Snackbar cập nhật đơn nằm ở đây để hiện ở mọi trang
 * và tự huỷ khi đăng xuất.
 */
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
      <OrderUpdatesSnackbar />
      <ChatWidget />
    </>
  );
}
