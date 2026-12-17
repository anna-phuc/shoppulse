import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { makeStore } from '@/store';
import { StoreProvider } from '@/store/StoreProvider';
import { useAppStore } from '@/store/hooks';

import {
  SOUND_PREF_KEY,
  UI_PREFS_KEY,
  readSoundPref,
  readUiPrefs,
  writeSoundPref,
  writeUiPrefs,
} from './uiPersistence';
import { UiPrefsLoader } from './UiPrefsLoader';
import {
  initialUiState,
  siderCollapsedChanged,
  soundEnabledChanged,
  themeChanged,
  uiPrefsRestored,
  uiReducer,
} from './uiSlice';

describe('uiSlice', () => {
  it('reducer đổi theme và trạng thái Sider', () => {
    let state = uiReducer(undefined, { type: 'init' });
    expect(state).toEqual(initialUiState);
    state = uiReducer(state, themeChanged('dark'));
    state = uiReducer(state, siderCollapsedChanged(true));
    expect(state).toEqual({ theme: 'dark', siderCollapsed: true, soundEnabled: false });
    expect(uiReducer(state, uiPrefsRestored({ siderCollapsed: false }))).toEqual({
      theme: 'dark',
      siderCollapsed: false,
      soundEnabled: false,
    });
    state = uiReducer(state, soundEnabledChanged(true));
    expect(state.soundEnabled).toBe(true);
    expect(uiReducer(state, uiPrefsRestored({ soundEnabled: false }))).toEqual({
      theme: 'dark',
      siderCollapsed: true,
      soundEnabled: false,
    });
  });
});

describe('lưu trạng thái Sider (localStorage)', () => {
  it('thu gọn Sider → ghi localStorage; theme KHÔNG ghi localStorage (chỉ cookie, D-042)', () => {
    const store = makeStore();
    store.dispatch(siderCollapsedChanged(true));
    store.dispatch(themeChanged('dark'));
    expect(JSON.parse(window.localStorage.getItem(UI_PREFS_KEY) ?? 'null')).toEqual({
      siderCollapsed: true,
    });
    expect(window.localStorage.length).toBe(1);
  });

  it('readUiPrefs bỏ qua dữ liệu hỏng', () => {
    expect(readUiPrefs(window.localStorage)).toBeNull();
    for (const raw of ['{', '"x"', '{"siderCollapsed":"yes"}', 'null']) {
      window.localStorage.setItem(UI_PREFS_KEY, raw);
      expect(readUiPrefs(window.localStorage)).toBeNull();
    }
    writeUiPrefs(window.localStorage, { siderCollapsed: true });
    expect(readUiPrefs(window.localStorage)).toEqual({ siderCollapsed: true });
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
      writeUiPrefs(blocked, { siderCollapsed: true });
    }).not.toThrow();
  });

  it('UiPrefsLoader khôi phục trạng thái Sider sau khi mount', () => {
    writeUiPrefs(window.localStorage, { siderCollapsed: true });
    let captured: ReturnType<typeof useAppStore> | null = null;
    function Capture() {
      captured = useAppStore();
      return null;
    }
    render(
      <StoreProvider initialTheme="dark">
        <Capture />
        <UiPrefsLoader />
      </StoreProvider>,
    );
    expect(captured).not.toBeNull();
    expect(captured!.getState().ui).toEqual({
      theme: 'dark',
      siderCollapsed: true,
      soundEnabled: false,
    });
  });
});

describe('lưu tuỳ chọn âm báo (T16, key riêng)', () => {
  it('âm báo mặc định tắt; bật/tắt ghi key riêng, KHÔNG đụng bản lưu của Sider (M12)', () => {
    const store = makeStore();
    expect(store.getState().ui.soundEnabled).toBe(false);
    store.dispatch(siderCollapsedChanged(true));
    store.dispatch(soundEnabledChanged(true));
    expect(window.localStorage.getItem(UI_PREFS_KEY)).toBe('{"siderCollapsed":true}');
    expect(window.localStorage.getItem(SOUND_PREF_KEY)).toBe('true');

    store.dispatch(siderCollapsedChanged(false));
    expect(window.localStorage.getItem(SOUND_PREF_KEY)).toBe('true');
    store.dispatch(soundEnabledChanged(false));
    expect(window.localStorage.getItem(SOUND_PREF_KEY)).toBe('false');
    expect(window.localStorage.getItem(UI_PREFS_KEY)).toBe('{"siderCollapsed":false}');
  });

  it('readSoundPref bỏ qua dữ liệu hỏng; storage bị chặn không ném', () => {
    expect(readSoundPref(window.localStorage)).toBeNull();
    for (const raw of ['{', '"true"', '1', 'null']) {
      window.localStorage.setItem(SOUND_PREF_KEY, raw);
      expect(readSoundPref(window.localStorage)).toBeNull();
    }
    writeSoundPref(window.localStorage, true);
    expect(readSoundPref(window.localStorage)).toBe(true);

    const blocked = {
      getItem: () => {
        throw new DOMException('denied', 'SecurityError');
      },
      setItem: () => {
        throw new DOMException('quota', 'QuotaExceededError');
      },
    } as unknown as Storage;
    expect(readSoundPref(blocked)).toBeNull();
    expect(() => {
      writeSoundPref(blocked, true);
    }).not.toThrow();
  });

  it('UiPrefsLoader khôi phục âm báo SAU khi mount; state ban đầu luôn tắt (D-112)', () => {
    writeSoundPref(window.localStorage, true);
    let captured: ReturnType<typeof useAppStore> | null = null;
    let initialSound: boolean | null = null;
    function Capture() {
      const store = useAppStore();
      captured = store;
      initialSound ??= store.getState().ui.soundEnabled;
      return null;
    }
    render(
      <StoreProvider initialTheme="light">
        <Capture />
        <UiPrefsLoader />
      </StoreProvider>,
    );
    expect(initialSound).toBe(false);
    expect(captured!.getState().ui).toEqual({
      theme: 'light',
      siderCollapsed: false,
      soundEnabled: true,
    });
  });
});
