import enJson from './en.json';
import viJson from './vi.json';

export const LOCALES = ['vi', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'vi';

export type MessageKey = keyof typeof viJson;
export type Messages = Readonly<Record<MessageKey, string>>;
/** Biến chèn vào câu: `{email}` → `vars.email`. */
export type MessageVars = Readonly<Record<string, string | number>>;

/**
 * Từ điển import tĩnh: nhỏ, và tải động sẽ thêm trạng thái chờ + lệch hydration. Khai báo kiểu
 * `Messages` cho `en` để thiếu key thì typecheck báo lỗi.
 */
const vi: Messages = viJson;
const en: Messages = enJson;
export const MESSAGES: Readonly<Record<Locale, Messages>> = { vi, en };

export function isLocale(value: unknown): value is Locale {
  return value === 'vi' || value === 'en';
}

/** Thay `{name}` bằng `vars.name`; biến không có giữ nguyên `{name}` để dễ thấy khi thiếu. */
export function format(template: string, vars?: MessageVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}
