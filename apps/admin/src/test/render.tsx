import type { AuthUser } from '@shoppulse/shared-types';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { Provider } from 'react-redux';

import type { AuthState } from '@/features/auth/authSlice';
import { makeStore, type AppStore, type MakeStoreOptions } from '@/store';
import { ThemeProvider } from '@/theme/ThemeProvider';

export const ADMIN: AuthUser = {
  id: 'u_admin',
  email: 'admin@shoppulse.dev',
  role: 'admin',
  customerId: null,
};

export const CUSTOMER: AuthUser = {
  id: 'u_khach',
  email: 'khach@shoppulse.dev',
  role: 'customer',
  customerId: 'c_1',
};

export const authenticated = (accessToken = 'old'): AuthState => ({
  user: ADMIN,
  accessToken,
  status: 'authenticated',
  restoreUnavailable: false,
  restoreWaking: false,
});

export const anonymous: AuthState = {
  user: null,
  accessToken: null,
  status: 'anonymous',
  restoreUnavailable: false,
  restoreWaking: false,
};

/** Render trong Provider + ThemeProvider như app thật (không có SessionBootstrap). */
export function renderWithStore(
  ui: ReactElement,
  options: MakeStoreOptions & { store?: AppStore } = {},
) {
  const store = options.store ?? makeStore(options);
  const view = render(
    <Provider store={store}>
      <ThemeProvider>{ui}</ThemeProvider>
    </Provider>,
  );
  return { store, ...view };
}
