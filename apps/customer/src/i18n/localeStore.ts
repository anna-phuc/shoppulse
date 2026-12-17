import { DEFAULT_LOCALE, isLocale, type Locale } from './messages';

/** Khoá localStorage của ngôn ngữ (theo origin, không đụng Admin). */
export const LOCALE_STORAGE_KEY = 'shoppulse.customer.locale';

const listeners = new Set<() => void>();

/** Ngôn ngữ đã lưu; không có, sai giá trị hoặc storage bị chặn → `vi`. */
export function readLocale(): Locale {
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return isLocale(stored) ? stored : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

/** Server luôn render `vi`: HTML SSR và lần hydrate dùng cùng giá trị (D-112, D-118). */
export function readServerLocale(): Locale {
  return DEFAULT_LOCALE;
}

export function writeLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Storage bị chặn (chế độ riêng tư…): vẫn báo listener, nhưng `readLocale` sẽ trả `vi`.
  }
  for (const listener of listeners) listener();
}

/** Cho `useSyncExternalStore`: đổi ở tab này (`writeLocale`) hoặc tab khác (sự kiện `storage`). */
export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === LOCALE_STORAGE_KEY || event.key === null) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}
