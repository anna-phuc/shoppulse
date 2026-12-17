import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { makeStore } from '@/store';
import { StoreProvider } from '@/store/StoreProvider';
import { useAppStore } from '@/store/hooks';

import { UI_PREFS_KEY, readUiPrefs, writeUiPrefs } from './uiPersistence';
import { UiPrefsLoader } from './UiPrefsLoader';
import {
  initialUiState,
  siderCollapsedChanged,
  soundEnabledChanged,
  themeChanged,
  uiPrefsRestored,
  uiReducer,
} from './uiSlice';

const stored = (): unknown => JSON.parse(window.localStorage.getItem(UI_PREFS_KEY) ?? 'null');

describe('uiSlice', () => {
  it('reducer đổi theme, trạng thái Sider và âm báo', () => {
    let state = uiReducer(undefined, { type: 'init' });
    expect(state).toEqual(initialUiState);
    expect(state.soundEnabled).toBe(false);
    state = uiReducer(state, themeChanged('dark'));
    state = uiReducer(state, siderCollapsedChanged(true));
    state = uiReducer(state, soundEnabledChanged(true));
    expect(state).toEqual({ theme: 'dark', siderCollapsed: true, soundEnabled: true });
    expect(uiReducer(state, uiPrefsRestored({ siderCollapsed: false }))).toEqual({
      theme: 'dark',
      siderCollapsed: false,
      soundEnabled: true,
    });
    expect(uiReducer(state, uiPrefsRestored({ soundEnabled: false }))).toEqual({
      theme: 'dark',
      siderCollapsed: true,
      soundEnabled: false,
    });
  });
});

describe('lưu tuỳ chọn UI (localStorage)', () => {
  it('thu gọn Sider → ghi localStorage; theme KHÔNG ghi localStorage (chỉ cookie, D-042)', () => {
    const store = makeStore();
    store.dispatch(siderCollapsedChanged(true));
    store.dispatch(themeChanged('dark'));
    expect(stored()).toEqual({ siderCollapsed: true, soundEnabled: false });
    expect(window.localStorage.length).toBe(1);
  });

  it('(T16, M12) đổi một tuỳ chọn không xoá tuỳ chọn kia', () => {
    const store = makeStore();
    store.dispatch(siderCollapsedChanged(true));
    store.dispatch(soundEnabledChanged(true));
    expect(stored()).toEqual({ siderCollapsed: true, soundEnabled: true });
    store.dispatch(siderCollapsedChanged(false));
    expect(stored()).toEqual({ siderCollapsed: false, soundEnabled: true });
  });

  it('readUiPrefs bỏ qua dữ liệu hỏng; field hỏng chỉ field đó về mặc định', () => {
    expect(readUiPrefs(window.localStorage)).toBeNull();
    for (const raw of ['{', '"x"', '{"siderCollapsed":"yes"}', 'null', '{}']) {
      window.localStorage.setItem(UI_PREFS_KEY, raw);
      expect(readUiPrefs(window.localStorage)).toBeNull();
    }
    // Bản lưu của T07 chưa có soundEnabled.
    window.localStorage.setItem(UI_PREFS_KEY, '{"siderCollapsed":true}');
    expect(readUiPrefs(window.localStorage)).toEqual({ siderCollapsed: true });
    window.localStorage.setItem(UI_PREFS_KEY, '{"siderCollapsed":"yes","soundEnabled":true}');
    expect(readUiPrefs(window.localStorage)).toEqual({ soundEnabled: true });

    writeUiPrefs(window.localStorage, { siderCollapsed: true, soundEnabled: false });
    expect(readUiPrefs(window.localStorage)).toEqual({ siderCollapsed: true, soundEnabled: false });
  });

  it('storage bị chặn (chế độ riêng tư) không làm vỡ app', () => {
    const blocked: Storage = {
      length: 0,
      clear: () => undefined,
      key: () => null,
      removeItem: () => undefined,
      getItem: () => {
        throw new DOMException('denied', 'SecurityError');
      },
      setItem: () => {
        throw new DOMException('quota', 'QuotaExceededError');
      },
    };
    expect(readUiPrefs(blocked)).toBeNull();
    expect(() => {
      writeUiPrefs(blocked, { siderCollapsed: true, soundEnabled: true });
    }).not.toThrow();
  });

  it('UiPrefsLoader khôi phục Sider và âm báo SAU khi mount; state ban đầu không đọc trình duyệt (D-112)', () => {
    writeUiPrefs(window.localStorage, { siderCollapsed: true, soundEnabled: true });
    let captured: ReturnType<typeof useAppStore> | null = null;
    let initialSound: boolean | null = null;
    function Capture() {
      const store = useAppStore();
      captured = store;
      initialSound ??= store.getState().ui.soundEnabled;
      return null;
    }
    render(
      <StoreProvider initialTheme="dark">
        <Capture />
        <UiPrefsLoader />
      </StoreProvider>,
    );
    expect(initialSound).toBe(false);
    expect(captured).not.toBeNull();
    expect(captured!.getState().ui).toEqual({
      theme: 'dark',
      siderCollapsed: true,
      soundEnabled: true,
    });
  });
});
