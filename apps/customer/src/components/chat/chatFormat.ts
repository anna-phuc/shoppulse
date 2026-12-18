'use client';

import { useMemo } from 'react';

import { useLocale, useT, type Translate } from '@/contexts/LocaleContext';
import type { Locale } from '@/i18n/messages';

/** Giờ của shop (D-102), không theo múi giờ máy. */
const TIME_ZONE = 'Asia/Ho_Chi_Minh';
const INTL_LOCALE: Readonly<Record<Locale, string>> = { vi: 'vi-VN', en: 'en-US' };
const DAY_MS = 86_400_000;

export type ChatFormat = {
  /** "14:05" */
  time: (iso: string) => string;
  /** Khoá ngày theo giờ Việt Nam ("2026-12-18") để nhóm tin. */
  dayKey: (iso: string) => string;
  /** "Hôm nay" / "Hôm qua" / "16/12" (như T15). */
  dayLabel: (iso: string, now?: number) => string;
};

export function createChatFormat(locale: Locale, t: Translate): ChatFormat {
  const time = new Intl.DateTimeFormat(INTL_LOCALE[locale], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: TIME_ZONE,
  });
  // en-CA cho dạng yyyy-mm-dd ổn định, chỉ dùng làm khoá.
  const key = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: TIME_ZONE,
  });
  const short = new Intl.DateTimeFormat(INTL_LOCALE[locale], {
    day: '2-digit',
    month: '2-digit',
    timeZone: TIME_ZONE,
  });
  const dayKey = (iso: string) => key.format(new Date(iso));
  return {
    time: (iso) => time.format(new Date(iso)),
    dayKey,
    dayLabel: (iso, now = Date.now()) => {
      const day = dayKey(iso);
      if (day === key.format(new Date(now))) return t('chat.today');
      if (day === key.format(new Date(now - DAY_MS))) return t('chat.yesterday');
      return short.format(new Date(iso));
    },
  };
}

/** Bộ định dạng theo ngôn ngữ đang chọn; tạo lại chỉ khi đổi ngôn ngữ. */
export function useChatFormat(): ChatFormat {
  const { locale } = useLocale();
  const t = useT();
  return useMemo(() => createChatFormat(locale, t), [locale, t]);
}
