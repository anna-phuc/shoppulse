'use client';

import { useCallback, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';

import { readLocale, readServerLocale, subscribeLocale, writeLocale } from '@/i18n/localeStore';
import { MESSAGES, format, type Locale, type MessageKey, type MessageVars } from '@/i18n/messages';

import { createStrictContext, useStrictContext } from './strictContext';

export type Translate = (key: MessageKey, vars?: MessageVars) => string;

export type LocaleValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  /** Ổn định giữa các render; chỉ đổi khi đổi ngôn ngữ. */
  t: Translate;
};

const LocaleContext = createStrictContext<LocaleValue>('LocaleContext');

/**
 * Ngôn ngữ vi (mặc định) / en, lưu localStorage (D-118). Đọc bằng `useSyncExternalStore` với server
 * snapshot `vi`: HTML SSR và lần hydrate cùng là `vi` (không lệch hydration, tinh thần D-112), xong
 * hydrate React tự render lại theo lựa chọn đã lưu, không cần setState trong effect.
 */
export function LocaleProvider({ children }: { children: ReactNode }) {
  const locale = useSyncExternalStore(subscribeLocale, readLocale, readServerLocale);
  const messages = MESSAGES[locale];
  const t = useCallback<Translate>((key, vars) => format(messages[key], vars), [messages]);
  const setLocale = useCallback((next: Locale) => writeLocale(next), []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const value = useMemo<LocaleValue>(() => ({ locale, setLocale, t }), [locale, setLocale, t]);
  return <LocaleContext value={value}>{children}</LocaleContext>;
}

export function useLocale(): LocaleValue {
  return useStrictContext(LocaleContext, 'useLocale', 'LocaleProvider');
}

/** Chỉ lấy hàm dịch (SPEC "Hook dùng chung"). */
export function useT(): Translate {
  return useStrictContext(LocaleContext, 'useT', 'LocaleProvider').t;
}
