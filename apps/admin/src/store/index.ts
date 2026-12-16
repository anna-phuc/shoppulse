import {
  combineReducers,
  configureStore,
  createListenerMiddleware,
  type ThunkAction,
  type UnknownAction,
} from '@reduxjs/toolkit';

import { authReducer } from '@/features/auth/authSlice';
import { createSessionRefresher, type ThunkExtra } from '@/features/auth/sessionRefresher';
import { initialUiState, uiReducer, type UiState } from '@/features/ui/uiSlice';
import { api } from '@/services/api';

import { registerListeners } from './listeners';

const rootReducer = combineReducers({
  [api.reducerPath]: api.reducer,
  auth: authReducer,
  ui: uiReducer,
});

export type RootState = ReturnType<typeof rootReducer>;

export type MakeStoreOptions = {
  /** Theme đọc từ cookie ở server (D-042), để store client và HTML SSR cùng một theme. */
  ui?: Partial<UiState>;
  auth?: RootState['auth'];
};

/** Tạo store mới; StoreProvider gọi một lần cho mỗi phiên trình duyệt / mỗi request SSR. */
export function makeStore(options: MakeStoreOptions = {}) {
  const listener = createListenerMiddleware();
  const extra: ThunkExtra = { session: createSessionRefresher() };
  const store = configureStore({
    reducer: rootReducer,
    preloadedState: {
      ui: { ...initialUiState, ...options.ui },
      ...(options.auth ? { auth: options.auth } : {}),
    },
    middleware: (getDefault) =>
      getDefault({ thunk: { extraArgument: extra } })
        .prepend(listener.middleware)
        .concat(api.middleware),
  });
  registerListeners(listener.startListening.withTypes<RootState, typeof store.dispatch>());
  return store;
}

export type AppStore = ReturnType<typeof makeStore>;
export type AppDispatch = AppStore['dispatch'];
export type AppThunk<R = void> = ThunkAction<R, RootState, ThunkExtra, UnknownAction>;
