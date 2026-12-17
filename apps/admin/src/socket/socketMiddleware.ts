import type { RealtimeClientOptions, RefreshResult } from '@shoppulse/realtime-client';
import { LIMITS } from '@shoppulse/shared-types';
import type { Middleware, ThunkDispatch, UnknownAction } from '@reduxjs/toolkit';

import { tokenRefreshed } from '@/features/auth/authSlice';
import { logout } from '@/features/auth/session';
import type { SessionRefresher } from '@/features/auth/sessionRefresher';
import type { AppThunkExtra, RootState } from '@/store';

import { demoToolsEnabled, realtimeUrl } from './config';
import {
  createRealtimeClient,
  type CreateRealtimeClient,
  type EmitRequest,
  type EmitResult,
  type RealtimeClientLike,
  type RealtimePort,
} from './realtimeClient';
import {
  eventsReceived,
  resyncRequired,
  socketConnect,
  socketDisconnect,
  statusChanged,
} from './socketActions';

export type SocketMiddlewareOptions = {
  /** Refresher có mutex của store (D-104), dùng chung với `baseQueryWithReauth`. */
  session: SessionRefresher;
  /** Mặc định `new RealtimeClient(...)`; test truyền client giả. */
  createClient?: CreateRealtimeClient;
  /** Mặc định `NEXT_PUBLIC_WS_URL`. */
  url?: string;
  /** Mặc định đọc cờ `NEXT_PUBLIC_DEMO_TOOLS`. */
  enableDemoTools?: boolean;
  /** Lỗi từ callback của app mà client gọi; mặc định `console.error`. */
  onListenerError?: (error: unknown) => void;
};

type AppDispatchLike = ThunkDispatch<RootState, AppThunkExtra, UnknownAction>;

const NOT_CONNECTED: EmitResult = {
  ok: false,
  error: { code: 'UNAVAILABLE', message: 'NOT_CONNECTED' },
};

function send(client: RealtimeClientLike, request: EmitRequest): Promise<EmitResult> {
  // Mỗi nhánh có `event` cụ thể nên kiểu payload/ack của từng sự kiện được kiểm đúng.
  switch (request.event) {
    case 'order:updateStatus':
      return client.emitWithAck(request.event, request.payload);
    case 'chat:send':
      return client.emitWithAck(request.event, request.payload);
  }
}

/**
 * `socketMiddleware` (D-106): giữ **một** `RealtimeClient` cho mỗi store.
 *
 * - Client tạo lười ở `socket/connect` đầu tiên, trong closure này (không ở cấp module): render
 *   phía server và store thừa do StrictMode tạo không bao giờ mở socket; mỗi test có client riêng.
 *   Các callback của client đăng ký đúng một lần, ngay khi tạo; connect/disconnect sau đó dùng lại.
 * - Tự `socket/connect` khi phiên chuyển sang `authenticated`, `socket/disconnect` khi rời trạng
 *   thái đó (đăng xuất, server từ chối refresh).
 * - Callback app đưa cho client (`refreshToken`, `onAuthFailed`) không bao giờ ném/reject: lỗi
 *   chuyển sang `onListenerError`, không thành unhandled rejection trong promise của client (F2).
 */
export function createSocketMiddleware(options: SocketMiddlewareOptions): {
  middleware: Middleware<object, RootState, AppDispatchLike>;
  port: RealtimePort;
} {
  const createClient = options.createClient ?? createRealtimeClient;
  const report =
    options.onListenerError ??
    ((error: unknown) => {
      console.error('[realtime]', error);
    });
  let client: RealtimeClientLike | null = null;

  const port: RealtimePort = {
    emitWithAck: (request) =>
      client ? send(client, request) : Promise.resolve(NOT_CONNECTED),
  };

  const middleware: Middleware<object, RootState, AppDispatchLike> = (api) => {
    const refreshToken = async (): Promise<RefreshResult> => {
      try {
        const outcome = await options.session.refresh();
        if (outcome.kind === 'admin') {
          api.dispatch(tokenRefreshed(outcome.session));
          return true;
        }
        // `rejected` → client gọi onAuthFailed (đăng xuất); `unavailable` → offline, không đăng
        // xuất, thử lại khi `online` hoặc connect() (D-045, D-051 mục 6).
        return outcome.kind === 'rejected' ? false : 'unavailable';
      } catch (error) {
        report(error);
        // Giữ nghĩa D-051: refresh ném lỗi = phiên hết.
        return false;
      }
    };

    const onAuthFailed = (): void => {
      try {
        api.dispatch(logout()).catch(report);
      } catch (error) {
        report(error);
      }
    };

    const ensureClient = (): RealtimeClientLike => {
      if (client) return client;
      const clientOptions: RealtimeClientOptions = {
        url: options.url ?? realtimeUrl(),
        getToken: () => api.getState().auth.accessToken,
        refreshToken,
        onAuthFailed,
        onListenerError: report,
        batchWindowMs: LIMITS.BATCH_WINDOW_MS,
        enableDemoTools: options.enableDemoTools ?? demoToolsEnabled(),
      };
      const created = createClient(clientOptions);
      created.onStatusChange((status, attempt) => {
        api.dispatch(statusChanged({ status, attempt }));
      });
      // Một dispatch cho cả lô (chat:* đã được client xả ngay, không chờ cửa sổ).
      created.onBatch((events) => {
        api.dispatch(eventsReceived(events));
      });
      created.onResyncRequired(() => {
        api.dispatch(resyncRequired());
      });
      client = created;
      return created;
    };

    return (next) => (action) => {
      const before = api.getState().auth.status;
      const result = next(action);

      if (socketConnect.match(action)) {
        if (api.getState().auth.status === 'authenticated') ensureClient().connect();
        return result;
      }
      if (socketDisconnect.match(action)) {
        client?.disconnect();
        return result;
      }

      const after = api.getState().auth.status;
      if (before !== after) {
        if (after === 'authenticated') api.dispatch(socketConnect());
        else if (before === 'authenticated') api.dispatch(socketDisconnect());
      }
      return result;
    };
  };

  return { middleware, port };
}
