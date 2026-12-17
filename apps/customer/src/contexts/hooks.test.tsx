import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useApiFetch, useAuth, useAuthSession } from './AuthContext';
import { useChatDispatch, useChatState } from './ChatContext';
import { useLocale, useT } from './LocaleContext';
import { useConnectionStatus, useSocket } from './SocketContext';
import { useThemeMode } from './ThemeModeContext';

const CASES: [string, () => unknown, string][] = [
  ['useThemeMode', useThemeMode, 'ThemeModeProvider'],
  ['useLocale', useLocale, 'LocaleProvider'],
  ['useT', useT, 'LocaleProvider'],
  ['useAuth', useAuth, 'AuthProvider'],
  ['useAuthSession', useAuthSession, 'AuthProvider'],
  ['useApiFetch', useApiFetch, 'AuthProvider'],
  ['useSocket', useSocket, 'SocketProvider'],
  ['useConnectionStatus', useConnectionStatus, 'SocketProvider'],
  ['useChatState', useChatState, 'ChatProvider'],
  ['useChatDispatch', useChatDispatch, 'ChatProvider'],
];

describe('dùng hook ngoài provider → lỗi nói rõ thiếu provider nào', () => {
  beforeEach(() => {
    // React ghi lỗi render ra console; lỗi đó chính là điều test mong đợi.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.mocked(console.error).mockRestore();
  });

  it.each(CASES)('%s()', (name, hook, provider) => {
    expect(() => renderHook(hook)).toThrow(`${name}() phải được dùng bên trong <${provider}>.`);
  });
});
