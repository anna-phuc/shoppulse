import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { formatEnvErrors, parseEnv } from '../src/config/env.js';
import { SERVER_ROOT } from './paths.js';

const SECRET = 'a'.repeat(32);

function errorsOf(source: Record<string, string | undefined>): string[] {
  const result = parseEnv(source);
  if (result.ok) throw new Error('Mong đợi lỗi nhưng parse thành công');
  return result.errors;
}

describe('parseEnv', () => {
  it('development: chỉ cần JWT_SECRET, còn lại dùng mặc định', () => {
    expect(parseEnv({ JWT_SECRET: SECRET })).toEqual({
      ok: true,
      env: {
        NODE_ENV: 'development',
        PORT: 4000,
        DATABASE_URL: 'file:./dev.db',
        JWT_SECRET: SECRET,
        ALLOWED_ORIGINS: ['http://localhost:3000', 'http://localhost:3001'],
        SIMULATOR_MODE: 'normal',
        TRUST_PROXY_HOPS: 1,
      },
    });
  });

  it('production đủ biến → hợp lệ; origin được trim và chuẩn hoá (bỏ "/" cuối)', () => {
    const result = parseEnv({
      NODE_ENV: 'production',
      PORT: '8080',
      DATABASE_URL: 'file:/var/data/shoppulse.db',
      JWT_SECRET: SECRET,
      ALLOWED_ORIGINS: ' https://shoppulse-admin.vercel.app/ , https://shoppulse.vercel.app,',
    });

    expect(result).toEqual({
      ok: true,
      env: {
        NODE_ENV: 'production',
        PORT: 8080,
        DATABASE_URL: 'file:/var/data/shoppulse.db',
        JWT_SECRET: SECRET,
        ALLOWED_ORIGINS: ['https://shoppulse-admin.vercel.app', 'https://shoppulse.vercel.app'],
        SIMULATOR_MODE: 'normal',
        TRUST_PROXY_HOPS: 1,
      },
    });
  });

  it('SIMULATOR_MODE: nhận normal/burst/paused; giá trị khác → lỗi nêu tên biến', () => {
    const modeOf = (source: Record<string, string>) => {
      const result = parseEnv({ JWT_SECRET: SECRET, ...source });
      return result.ok ? result.env.SIMULATOR_MODE : null;
    };
    expect(modeOf({ SIMULATOR_MODE: 'burst' })).toBe('burst');
    expect(modeOf({ SIMULATOR_MODE: 'paused' })).toBe('paused');
    expect(modeOf({ SIMULATOR_MODE: '  ' })).toBe('normal');
    expect(errorsOf({ JWT_SECRET: SECRET, SIMULATOR_MODE: 'fast' })).toEqual([
      'SIMULATOR_MODE: phải là normal, burst hoặc paused',
    ]);
  });

  it('NODE_ENV=test luôn paused, kể cả khi SIMULATOR_MODE được đặt', () => {
    const result = parseEnv({ NODE_ENV: 'test', JWT_SECRET: SECRET, SIMULATOR_MODE: 'burst' });
    expect(result.ok && result.env.SIMULATOR_MODE).toBe('paused');
  });

  it('thiếu JWT_SECRET → lỗi nêu tên biến', () => {
    const errors = errorsOf({});

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^JWT_SECRET: bắt buộc/);
  });

  it('JWT_SECRET ngắn hơn 32 ký tự → lỗi', () => {
    expect(errorsOf({ JWT_SECRET: 'a'.repeat(31) })).toEqual([
      'JWT_SECRET: phải có ít nhất 32 ký tự',
    ]);
  });

  it('chuỗi rỗng / khoảng trắng coi như chưa đặt', () => {
    expect(errorsOf({ JWT_SECRET: '   ' })[0]).toMatch(/^JWT_SECRET: bắt buộc/);
    const result = parseEnv({ JWT_SECRET: SECRET, PORT: '', ALLOWED_ORIGINS: ' ' });
    expect(result.ok && result.env.PORT).toBe(4000);
  });

  it.each([
    ['NODE_ENV lạ', { NODE_ENV: 'staging' }, 'NODE_ENV'],
    ['PORT không phải số', { PORT: 'abc' }, 'PORT'],
    ['PORT ngoài khoảng', { PORT: '70000' }, 'PORT'],
    ['PORT số thực', { PORT: '40.5' }, 'PORT'],
    ['DATABASE_URL không phải SQLite', { DATABASE_URL: 'postgres://localhost/db' }, 'DATABASE_URL'],
    ['origin có đường dẫn', { ALLOWED_ORIGINS: 'http://localhost:3000/admin' }, 'ALLOWED_ORIGINS'],
    ['origin không phải URL', { ALLOWED_ORIGINS: 'localhost:3000' }, 'ALLOWED_ORIGINS'],
    ['origin sai giao thức', { ALLOWED_ORIGINS: 'ftp://example.com' }, 'ALLOWED_ORIGINS'],
    ['danh sách origin rỗng', { ALLOWED_ORIGINS: ',,' }, 'ALLOWED_ORIGINS'],
  ])('%s → lỗi ở %s', (_label, overrides, key) => {
    const errors = errorsOf({ JWT_SECRET: SECRET, ...overrides });

    expect(errors.some((line) => line.startsWith(key))).toBe(true);
  });

  it('production không dùng giá trị mặc định cho DATABASE_URL và ALLOWED_ORIGINS', () => {
    const errors = errorsOf({ NODE_ENV: 'production', JWT_SECRET: SECRET });

    expect(errors.map((line) => line.split(':')[0])).toEqual(['DATABASE_URL', 'ALLOWED_ORIGINS']);
  });

  it('production thiếu JWT_SECRET → lỗi, dù các biến khác đã đủ', () => {
    const errors = errorsOf({
      NODE_ENV: 'production',
      DATABASE_URL: 'file:/data/shoppulse.db',
      ALLOWED_ORIGINS: 'https://shoppulse-admin.vercel.app',
    });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^JWT_SECRET: bắt buộc/);
  });

  it('TRUST_PROXY_HOPS: mặc định 1, nhận số nguyên 0–3 (D-114)', () => {
    const hopsOf = (value: string | undefined) => {
      const result = parseEnv({ JWT_SECRET: SECRET, TRUST_PROXY_HOPS: value });
      return result.ok ? result.env.TRUST_PROXY_HOPS : null;
    };
    expect(hopsOf(undefined)).toBe(1);
    expect(hopsOf(' ')).toBe(1);
    expect(hopsOf('0')).toBe(0);
    expect(hopsOf('2')).toBe(2);
  });

  it.each([
    ['âm', '-1', 'TRUST_PROXY_HOPS: phải từ 0 đến 3'],
    ['quá 3', '4', 'TRUST_PROXY_HOPS: phải từ 0 đến 3'],
    ['số thực', '1.5', 'TRUST_PROXY_HOPS: phải là số nguyên'],
    ['"true" (không cho tin mọi hop)', 'true', 'TRUST_PROXY_HOPS: phải là số'],
  ])('TRUST_PROXY_HOPS %s → lỗi', (_label, value, message) => {
    expect(errorsOf({ JWT_SECRET: SECRET, TRUST_PROXY_HOPS: value })).toEqual([message]);
  });

  it('formatEnvErrors liệt kê từng lỗi và chỉ tới .env.example', () => {
    const text = formatEnvErrors(['JWT_SECRET: bắt buộc', 'PORT: phải là số']);

    expect(text).toContain('  - JWT_SECRET: bắt buộc');
    expect(text).toContain('  - PORT: phải là số');
    expect(text).toContain('.env.example');
  });
});

describe('khởi động server', () => {
  it('thiếu JWT_SECRET → thoát ngay với mã 1 và thông báo dễ hiểu', () => {
    const tsx = path.join(SERVER_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
    const result = spawnSync(process.execPath, [tsx, 'src/index.ts'], {
      cwd: SERVER_ROOT,
      // Môi trường dựng từ đầu: không kế thừa JWT_SECRET (nếu có) của máy đang chạy test.
      env: { PATH: process.env.PATH, NODE_ENV: 'development' },
      encoding: 'utf8',
      timeout: 15_000,
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Cấu hình môi trường không hợp lệ');
    expect(result.stderr).toContain('JWT_SECRET');
    expect(result.stdout).not.toContain('listening');
  });
});
