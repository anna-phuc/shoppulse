'use client';

import { useEffect } from 'react';

import { useAppDispatch } from '@/store/hooks';

import { readUiPrefs } from './uiPersistence';
import { uiPrefsRestored } from './uiSlice';

/** Đọc localStorage sau khi mount (không đọc lúc render, tránh lệch hydration). */
export function UiPrefsLoader() {
  const dispatch = useAppDispatch();
  useEffect(() => {
    const prefs = readUiPrefs(window.localStorage);
    if (prefs) dispatch(uiPrefsRestored(prefs));
  }, [dispatch]);
  return null;
}
