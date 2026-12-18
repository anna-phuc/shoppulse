'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';

import { realtimeUrl } from '@/lib/config';
import { createRealtimeClient } from '@/lib/realtime/createRealtimeClient';
import {
  SocketController,
  type ConnectionState,
  type SocketApi,
} from '@/lib/realtime/socketController';

import { useAuth, useAuthSession } from './AuthContext';
import { createStrictContext, useStrictContext } from './strictContext';

export type { ConnectionState, SocketApi } from '@/lib/realtime/socketController';

const SocketContext = createStrictContext<SocketApi>('SocketContext');
const ConnectionStatusContext = createStrictContext<ConnectionState>('ConnectionStatusContext');

/**
 * Một kết nối realtime cho cả app (D-105, D-117).
 * - `SocketContext`: `{ emit, emitWithAck, subscribe, subscribeResync, subscribeReconnect }`, **không bao
 *   giờ đổi** sau mount → component chỉ gửi/nghe không re-render khi mạng chập chờn. Ai cần biết "vừa nối
 *   lại" (D-123) đăng ký `subscribeReconnect` thay vì đọc `ConnectionStatusContext`.
 * - `ConnectionStatusContext`: `{ status, attempt }`, tách riêng; chỉ huy hiệu kết nối dùng. Provider
 *   render lại khi status đổi nhưng `children` là cùng element, nên chỉ consumer của context này
 *   render lại.
 * - Kết nối khi `status === 'authenticated'`, ngắt khi đăng xuất/unmount, StrictMode an toàn
 *   (`SocketController`).
 */
export function SocketProvider({ children }: { children: ReactNode }) {
  const { status, logout } = useAuth();
  const { getAccessToken, refreshSession } = useAuthSession();

  const [controller] = useState(
    () =>
      new SocketController(() =>
        createRealtimeClient({
          url: realtimeUrl(),
          getToken: getAccessToken,
          refreshToken: async () => {
            const result = await refreshSession();
            // `rejected` → client gọi onAuthFailed (đăng xuất); `unavailable` → offline, không đăng
            // xuất, thử lại khi `online` hoặc connect() (D-045, D-051 mục 6).
            return result === 'refreshed' ? true : result === 'rejected' ? false : 'unavailable';
          },
          // `logout` của SessionCore: identity cố định suốt đời AuthProvider.
          onAuthFailed: () => {
            void logout();
          },
          onListenerError: (error) => {
            console.error('[realtime]', error);
          },
        }),
      ),
  );
  const [connection, setConnection] = useState<ConnectionState>({ status: 'idle', attempt: 0 });

  useEffect(
    () =>
      controller.getClient().onStatusChange((next, attempt) => {
        setConnection({ status: next, attempt });
      }),
    [controller],
  );

  useEffect(() => {
    if (status !== 'authenticated') return;
    controller.start();
    return () => {
      controller.stop();
    };
  }, [status, controller]);

  const connectionValue = useMemo<ConnectionState>(
    () => ({ status: connection.status, attempt: connection.attempt }),
    [connection.status, connection.attempt],
  );

  return (
    <SocketContext value={controller.api}>
      <ConnectionStatusContext value={connectionValue}>{children}</ConnectionStatusContext>
    </SocketContext>
  );
}

export function useSocket(): SocketApi {
  return useStrictContext(SocketContext, 'useSocket', 'SocketProvider');
}

export function useConnectionStatus(): ConnectionState {
  return useStrictContext(ConnectionStatusContext, 'useConnectionStatus', 'SocketProvider');
}
