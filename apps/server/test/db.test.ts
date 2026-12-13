import { mkdirSync, rmSync, symlinkSync, writeFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import { afterAll, describe, expect, it } from 'vitest';

import { ResetRefusedError, deleteSqliteFiles, resolveResetTarget } from '../src/db/reset-guard.js';
import { resolveSqliteUrl } from '../src/db/sqlite-url.js';
import { SERVER_ROOT, TEST_TMP_DIR } from './paths.js';

const workDir = path.join(TEST_TMP_DIR, `guard-${randomUUID()}`);
mkdirSync(workDir, { recursive: true });

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

describe('resolveSqliteUrl', () => {
  it('đường dẫn tương đối → tuyệt đối tính từ baseDir', () => {
    expect(resolveSqliteUrl('file:./dev.db', '/srv/app')).toBe('file:/srv/app/dev.db');
    expect(resolveSqliteUrl('file:data/x.db', '/srv/app')).toBe('file:/srv/app/data/x.db');
  });

  it('đường dẫn tuyệt đối và :memory: giữ nguyên', () => {
    expect(resolveSqliteUrl('file:/var/x.db', '/srv/app')).toBe('file:/var/x.db');
    expect(resolveSqliteUrl('file::memory:', '/srv/app')).toBe('file::memory:');
  });

  it('không phải file: hoặc thiếu đường dẫn → lỗi', () => {
    expect(() => resolveSqliteUrl('postgres://x', '/srv')).toThrow(/file:/);
    expect(() => resolveSqliteUrl('file:', '/srv')).toThrow(/thiếu đường dẫn/);
  });
});

describe('resolveResetTarget (điều kiện chặn của db:reset)', () => {
  const base = { nodeEnv: 'development', serverRoot: SERVER_ROOT };

  it('file:./dev.db trong apps/server → trả đường dẫn tuyệt đối', () => {
    expect(resolveResetTarget({ ...base, databaseUrl: 'file:./dev.db' })).toBe(
      path.join(SERVER_ROOT, 'dev.db'),
    );
  });

  it('file trong thư mục test (bên trong apps/server) → cho phép', () => {
    const target = path.join(workDir, 'x.db');
    expect(resolveResetTarget({ ...base, databaseUrl: `file:${target}` })).toBe(target);
  });

  it.each([
    ['NODE_ENV=production', { nodeEnv: 'production', databaseUrl: 'file:./dev.db' }, /production/],
    ['URL không phải file:', { databaseUrl: 'postgres://localhost/db' }, /file:/],
    ['file: rỗng', { databaseUrl: 'file:' }, /file \.db cụ thể/],
    ['in-memory', { databaseUrl: 'file::memory:' }, /file \.db cụ thể/],
    ['đuôi không phải .db', { databaseUrl: 'file:./dev.sqlite' }, /đuôi \.db/],
    ['không có đuôi', { databaseUrl: 'file:./package' }, /đuôi \.db/],
    ['thoát ra ngoài bằng ../', { databaseUrl: 'file:../outside.db' }, /ngoài thư mục/],
    [
      'đường dẫn tuyệt đối ngoài apps/server',
      { databaseUrl: `file:${path.join(os.tmpdir(), 'x.db')}` },
      /ngoài thư mục/,
    ],
    ['chính thư mục gốc', { databaseUrl: `file:${SERVER_ROOT}` }, /đuôi \.db/],
  ])('%s → từ chối', (_label, overrides, message) => {
    expect(() => resolveResetTarget({ ...base, ...overrides })).toThrow(ResetRefusedError);
    expect(() => resolveResetTarget({ ...base, ...overrides })).toThrow(message);
  });

  it('symlink trong apps/server trỏ ra ngoài → từ chối', () => {
    const outside = path.join(os.tmpdir(), `shoppulse-outside-${randomUUID()}`);
    mkdirSync(outside);
    const link = path.join(workDir, 'link-ra-ngoai');
    symlinkSync(outside, link);
    try {
      expect(() =>
        resolveResetTarget({ ...base, databaseUrl: `file:${path.join(link, 'x.db')}` }),
      ).toThrow(/ngoài thư mục/);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('allowedRoots giới hạn hẹp hơn apps/server', () => {
    expect(() =>
      resolveResetTarget({
        ...base,
        databaseUrl: 'file:./dev.db',
        allowedRoots: [workDir],
      }),
    ).toThrow(/ngoài thư mục/);
  });
});

describe('deleteSqliteFiles', () => {
  it('xoá file .db và các file phụ, bỏ qua file không tồn tại', () => {
    const db = path.join(workDir, 'del.db');
    writeFileSync(db, '');
    writeFileSync(`${db}-journal`, '');

    expect(deleteSqliteFiles(db)).toEqual([db, `${db}-journal`]);
    expect(existsSync(db)).toBe(false);
    expect(deleteSqliteFiles(db)).toEqual([]);
  });
});
