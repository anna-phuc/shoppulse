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
    expect(state).toEqual({ theme: 'dark', siderCollapsed: true });
    expect(uiReducer(state, uiPrefsRestored({ siderCollapsed: false }))).toEqual({
      theme: 'dark',
      siderCollapsed: false,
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
    expect(captured!.getState().ui).toEqual({ theme: 'dark', siderCollapsed: true });
  });
});
