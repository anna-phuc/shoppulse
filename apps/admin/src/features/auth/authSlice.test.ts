import { describe, expect, it } from 'vitest';

import { ADMIN } from '@/test/render';

import {
  authReducer,
  initialAuthState,
  sessionEnded,
  sessionStarted,
  tokenRefreshed,
} from './authSlice';

describe('authSlice', () => {
  it('unknown → authenticated → token mới → anonymous', () => {
    let state = authReducer(undefined, { type: 'init' });
    expect(state).toEqual(initialAuthState);
    expect(state.status).toBe('unknown');

    state = authReducer(state, sessionStarted({ accessToken: 'a', user: ADMIN }));
    expect(state).toEqual({ user: ADMIN, accessToken: 'a', status: 'authenticated' });

    state = authReducer(state, tokenRefreshed({ accessToken: 'b', user: ADMIN }));
    expect(state.accessToken).toBe('b');

    state = authReducer(state, sessionEnded());
    expect(state).toEqual({ user: null, accessToken: null, status: 'anonymous' });
  });
});
