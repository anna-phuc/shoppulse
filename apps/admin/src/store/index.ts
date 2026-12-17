import {
  combineReducers,
  configureStore,
  createListenerMiddleware,
  type ThunkAction,
  type UnknownAction,
} from '@reduxjs/toolkit';

import { authReducer } from '@/features/auth/authSlice';
import { createSessionRefresher, type ThunkExtra } from '@/features/auth/sessionRefresher';
import { connectionReducer } from '@/features/connection/connectionSlice';
import { chatReducer } from '@/features/inbox/chatSlice';
import { registerInboxListeners } from '@/features/inbox/inboxListeners';
import { registerInventoryListeners } from '@/features/inventory/inventoryListeners';
import { registerKpiListeners } from '@/features/kpi/kpiListeners';
import { createWebAudioChime, type ChimePlayer } from '@/features/notifications/chime';
import { registerNotificationListeners } from '@/features/notifications/notificationListeners';
import { notificationsReducer } from '@/features/notifications/notificationsSlice';
import { newOrdersReducer } from '@/features/orders/newOrdersSlice';
import { settingsReducer } from '@/features/settings/settingsSlice';
import { registerSimulatorListeners } from '@/features/settings/simulatorListeners';
import { initialUiState, uiReducer, type UiState } from '@/features/ui/uiSlice';
import { api } from '@/services/api';
import type { RealtimeExtra } from '@/socket/realtimeClient';
import { createSocketMiddleware, type SocketMiddlewareOptions } from '@/socket/socketMiddleware';

import { registerListeners } from './listeners';
import { registerRealtimeListeners } from './realtime/realtimeListeners';

const rootReducer = combineReducers({
  [api.reducerPath]: api.reducer,
  auth: authReducer,
  ui: uiReducer,
  connection: connectionReducer,
  newOrders: newOrdersReducer,
  chat: chatReducer,
  notifications: notificationsReducer,
  settings: settingsReducer,
});

export type RootState = ReturnType<typeof rootReducer>;

/** `extraArgument` của thunk: refresher (D-104) + cổng tới client realtime (`socket/emitWithAck`). */
export type AppThunkExtra = ThunkExtra & RealtimeExtra;

export type MakeStoreOptions = {
  /** Theme đọc từ cookie ở server (D-042), để store client và HTML SSR cùng một theme. */
  ui?: Partial<UiState>;
  auth?: RootState['auth'];
  /** Tuỳ chọn của `socketMiddleware` (test truyền client giả). */
  realtime?: Omit<SocketMiddlewareOptions, 'session'>;
  /** Âm báo đơn mới; mặc định Web Audio (tạo `AudioContext` lười, an toàn khi SSR). Test truyền bản giả. */
  chime?: ChimePlayer;
};

/** Tạo store mới; StoreProvider gọi một lần cho mỗi phiên trình duyệt / mỗi request SSR. */
export function makeStore(options: MakeStoreOptions = {}) {
  const listener = createListenerMiddleware();
  const session = createSessionRefresher();
  const socket = createSocketMiddleware({ ...options.realtime, session });
  const extra: AppThunkExtra = { session, realtime: socket.port };
  const store = configureStore({
    reducer: rootReducer,
    preloadedState: {
      ui: { ...initialUiState, ...options.ui },
      ...(options.auth ? { auth: options.auth } : {}),
    },
    middleware: (getDefault) =>
      getDefault({ thunk: { extraArgument: extra } })
        .prepend(listener.middleware)
        .concat(api.middleware, socket.middleware),
  });
  const startListening = listener.startListening.withTypes<RootState, typeof store.dispatch>();
  registerListeners(startListening);
  registerRealtimeListeners(startListening);
  registerKpiListeners(startListening);
  registerInventoryListeners(startListening);
  registerInboxListeners(startListening);
  registerSimulatorListeners(startListening);
  registerNotificationListeners(startListening, {
    chime: options.chime ?? createWebAudioChime(),
  });
  return store;
}

export type AppStore = ReturnType<typeof makeStore>;
export type AppDispatch = AppStore['dispatch'];
export type AppThunk<R = void> = ThunkAction<R, RootState, AppThunkExtra, UnknownAction>;
