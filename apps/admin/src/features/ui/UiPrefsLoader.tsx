'use client';

import { useEffect } from 'react';

import { useAppDispatch } from '@/store/hooks';

import { readSoundPref, readUiPrefs } from './uiPersistence';
import { uiPrefsRestored } from './uiSlice';

/** Đọc localStorage sau khi mount (không đọc lúc render, tránh lệch hydration, D-112). */
export function UiPrefsLoader() {
  const dispatch = useAppDispatch();
  useEffect(() => {
    const prefs = readUiPrefs(window.localStorage);
    const sound = readSoundPref(window.localStorage);
    if (prefs === null && sound === null) return;
    dispatch(
      uiPrefsRestored({
        ...(prefs ?? {}),
        ...(sound === null ? {} : { soundEnabled: sound }),
      }),
    );
  }, [dispatch]);
  return null;
}
