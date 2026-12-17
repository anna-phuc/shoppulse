import { describe, expect, it } from 'vitest';

import { ADMIN, anonymous, authenticated } from '@/test/render';

import {
  authReducer,
  initialAuthState,
  sessionEnded,
  sessionRestoreStarted,
  sessionRestoreUnavailable,
  sessionRestoreWaking,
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

  it('đang tự thử lại (D-116) → bật restoreWaking; hết lượt, chuỗi mới, vào app hoặc kết thúc thì tắt', () => {
    const waking = authReducer(undefined, sessionRestoreWaking({ retry: 1, delayMs: 3_000 }));
    expect(waking).toEqual({ ...initialAuthState, restoreWaking: true });
    expect(authReducer(waking, sessionRestoreUnavailable())).toEqual({
      ...initialAuthState,
      restoreUnavailable: true,
    });
    expect(authReducer(waking, sessionRestoreStarted())).toEqual(initialAuthState);
    expect(authReducer(waking, sessionStarted({ accessToken: 'a', user: ADMIN }))).toEqual(
      authenticated('a'),
    );
    expect(authReducer(waking, sessionEnded())).toEqual(anonymous);
  });
});
