'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';

import { useAuth } from '@/contexts/AuthContext';
import { useT } from '@/contexts/LocaleContext';
import { loginUrl } from '@/lib/auth/safeNext';

import { FullScreenLoader } from '../FullScreenLoader';
import { SessionPending } from './SessionPending';

/**
 * Bảo vệ các trang cần đăng nhập ở client: server Next không đọc được cookie refresh của domain API
 * (như Admin, D-044). Chưa biết phiên → màn chờ; chưa đăng nhập → `/login?next=<trang hiện tại>`.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();

  useEffect(() => {
    if (status === 'anonymous') {
      router.replace(loginUrl(search ? `${pathname}?${search}` : pathname));
    }
  }, [status, router, pathname, search]);

  if (status === 'unknown') return <SessionPending />;
  if (status === 'anonymous') return <FullScreenLoader label={t('session.loading')} />;
  return children;
}
