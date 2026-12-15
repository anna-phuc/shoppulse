import { describe, expect, it } from 'vitest';

import { ADMIN, anonymous, authenticated } from '@/test/render';

import {
  authReducer,
  initialAuthState,
  sessionEnded,
  sessionRestoreStarted,
  sessionRestoreUnavailable,
  sessionStarted,
  tokenRefreshed,
} from './authSlice';

describe('authSlice', () => {
  it('unknown → authenticated → token mới → anonymous', () => {
    let state = authReducer(undefined, { type: 'init' });
    expect(state).toEqual(initialAuthState);
    expect(state.status).toBe('unknown');

    state = authReducer(state, sessionStarted({ accessToken: 'a', user: ADMIN }));
    expect(state).toEqual(authenticated('a'));

    state = authReducer(state, tokenRefreshed({ accessToken: 'b', user: ADMIN }));
    expect(state.accessToken).toBe('b');

    state = authReducer(state, sessionEnded());
    expect(state).toEqual(anonymous);
  });

  it('khôi phục không có câu trả lời → vẫn unknown, bật cờ; thử lại thì tắt; phiên bắt đầu thì tắt', () => {
    let state = authReducer(undefined, sessionRestoreUnavailable());
    expect(state).toEqual({ ...initialAuthState, restoreUnavailable: true });
    expect(authReducer(state, sessionRestoreStarted())).toEqual(initialAuthState);
    state = authReducer(state, sessionStarted({ accessToken: 'a', user: ADMIN }));
    expect(state).toEqual(authenticated('a'));
    expect(authReducer({ ...initialAuthState, restoreUnavailable: true }, sessionEnded())).toEqual(
      anonymous,
    );
  });
});
