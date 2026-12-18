import { SIMULATOR_MODES } from '@shoppulse/shared-types';
import { z } from 'zod';

import { DEFAULT_DATABASE_URL } from '../db/sqlite-url.js';

const DEV_DEFAULTS = {
  PORT: '4000',
  /** Số proxy đứng trước server ở production (Railway: 1). Ngoài production không dùng. */
  TRUST_PROXY_HOPS: '1',
  DATABASE_URL: DEFAULT_DATABASE_URL,
  ALLOWED_ORIGINS: 'http://localhost:3000,http://localhost:3001',
} as const;

/** Chuỗi rỗng hoặc toàn khoảng trắng coi như chưa đặt. */
const blankToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const required = (message: string) => z.string({ error: message }).trim();

/** Một origin hợp lệ: http(s)://host[:port], không có đường dẫn, query hay hash. */
const originSchema = z
  .string()
  .trim()
  .refine(
    (value) => {
      if (!URL.canParse(value)) return false;
      const url = new URL(value);
      return (
        (url.protocol === 'http:' || url.protocol === 'https:') &&
        url.pathname === '/' &&
        url.search === '' &&
        url.hash === ''
      );
    },
    { error: (issue) => `"${String(issue.input)}" không phải origin dạng https://example.com` },
  )
  .transform((value) => new URL(value).origin);

export const databaseUrlSchema = required('bắt buộc').startsWith('file:', {
  error: 'phải có dạng file:<đường dẫn> (SQLite)',
});

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production'], {
    error: 'phải là development, test hoặc production',
  }),
  PORT: z.coerce
    .number({ error: 'phải là số' })
    .int({ error: 'phải là số nguyên' })
    .min(1, { error: 'phải từ 1 đến 65535' })
    .max(65535, { error: 'phải từ 1 đến 65535' }),
  DATABASE_URL: databaseUrlSchema,
  JWT_SECRET: required('bắt buộc, tạo bằng: openssl rand -base64 48').min(32, {
    error: 'phải có ít nhất 32 ký tự',
  }),
  ALLOWED_ORIGINS: required('bắt buộc')
    .transform((value) =>
      value
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item !== ''),
    )
    .pipe(z.array(originSchema).min(1, { error: 'cần ít nhất một origin' })),
  /** Chế độ simulator lúc khởi động (T06); NODE_ENV=test luôn `paused`. */
  SIMULATOR_MODE: z.enum(SIMULATOR_MODES, { error: 'phải là normal, burst hoặc paused' }),
  /**
   * Số hop proxy được tin khi đọc `X-Forwarded-For` (`app.set('trust proxy', n)`), **chỉ áp dụng ở
   * production** (D-114). Không dùng `true`: Express khi đó lấy IP trái nhất, client tự ghi được.
   */
  TRUST_PROXY_HOPS: z.coerce
    .number({ error: 'phải là số' })
    .int({ error: 'phải là số nguyên' })
    .min(0, { error: 'phải từ 0 đến 3' })
    .max(3, { error: 'phải từ 0 đến 3' }),
  /**
   * Bật endpoint chỉ dành cho E2E (`POST /__e2e/orders`, T20). Chỉ đúng chuỗi `true` mới bật; giá trị
   * khác (`1`, `false`, rỗng) coi như tắt. Không được bật cùng `NODE_ENV=production` (D-122).
   */
  E2E: z
    .unknown()
    .transform((value) => (value === 'true' ? (true as const) : undefined))
    .optional(),
});

export type Env = z.output<typeof envSchema>;

export type EnvSource = Readonly<Record<string, string | undefined>>;

export type ParseEnvResult = { ok: true; env: Env } | { ok: false; errors: string[] };

const ENV_KEYS = [
  'NODE_ENV',
  'PORT',
  'DATABASE_URL',
  'JWT_SECRET',
  'ALLOWED_ORIGINS',
  'SIMULATOR_MODE',
  'TRUST_PROXY_HOPS',
  'E2E',
] as const;

/**
 * Đọc và kiểm tra biến môi trường. Hàm thuần: không đọc `process.env`, không thoát process.
 * Giá trị mặc định chỉ áp dụng khi NODE_ENV khác production; production phải đặt đủ.
 */
export function parseEnv(source: EnvSource): ParseEnvResult {
  const raw: Record<string, unknown> = {};
  for (const key of ENV_KEYS) {
    raw[key] = blankToUndefined(source[key]);
  }
  raw.NODE_ENV ??= 'development';

  if (raw.NODE_ENV !== 'production') {
    raw.PORT ??= DEV_DEFAULTS.PORT;
    raw.DATABASE_URL ??= DEV_DEFAULTS.DATABASE_URL;
    raw.ALLOWED_ORIGINS ??= DEV_DEFAULTS.ALLOWED_ORIGINS;
  } else {
    raw.PORT ??= DEV_DEFAULTS.PORT;
  }
  raw.TRUST_PROXY_HOPS ??= DEV_DEFAULTS.TRUST_PROXY_HOPS;
  // Test không bao giờ chạy simulator, kể cả khi máy dev có đặt SIMULATOR_MODE.
  raw.SIMULATOR_MODE = raw.NODE_ENV === 'test' ? 'paused' : (raw.SIMULATOR_MODE ?? 'normal');

  // Endpoint E2E tạo dữ liệu không cần đăng nhập: không bao giờ được có trên server thật (D-122).
  if (raw.NODE_ENV === 'production' && raw.E2E === 'true') {
    return { ok: false, errors: ['E2E: không được bật khi NODE_ENV=production'] };
  }

  const result = envSchema.safeParse(raw);
  if (result.success) {
    return { ok: true, env: result.data };
  }
  return {
    ok: false,
    errors: result.error.issues.map((issue) => {
      const key = issue.path.map(String).join('.');
      return `${key}: ${issue.message}`;
    }),
  };
}

/** Thông báo lỗi in ra khi khởi động thất bại. */
export function formatEnvErrors(errors: readonly string[]): string {
  return [
    'Cấu hình môi trường không hợp lệ:',
    ...errors.map((line) => `  - ${line}`),
    'Xem apps/server/.env.example để biết các biến cần đặt.',
  ].join('\n');
}
