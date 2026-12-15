'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';

import { FullScreenSpinner } from '@/shared/FullScreenSpinner';
import { useAppSelector } from '@/store/hooks';

import { selectAuthStatus } from './authSlice';
import { loginUrl } from './safeNext';
import { SessionPending } from './SessionPending';

/**
 * Bảo vệ `/admin/*` phía client (server Next không đọc được cookie refresh của domain API).
 * Chưa biết phiên → màn chờ (hoặc "Thử lại" nếu máy chủ không trả lời, D-045); chưa đăng nhập →
 * `/admin/login?next=<trang hiện tại>`.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const status = useAppSelector(selectAuthStatus);
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();

  useEffect(() => {
    if (status === 'anonymous') {
      router.replace(loginUrl(search ? `${pathname}?${search}` : pathname));
    }
  }, [status, router, pathname, search]);

  if (status === 'unknown') return <SessionPending />;
  if (status === 'anonymous') return <FullScreenSpinner />; // đang chuyển tới trang đăng nhập
  return children;
}
