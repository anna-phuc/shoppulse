import { ordersQuerySchema } from '@shoppulse/shared-types';
import express from 'express';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import { createPrismaClient } from '../src/db/client.js';
import { deleteSqliteFiles } from '../src/db/reset-guard.js';
import { createErrorHandler, notFoundHandler } from '../src/lib/errors.js';
import { validateQuery } from '../src/lib/validate.js';
import { SERVER_ROOT, TEST_TMP_DIR } from './paths.js';
import { errorOf, issuesOf } from './http.js';
import { createTestApp, createTestDb, silentLogger } from './setup.js';

const db = createTestDb('errors');
const app = createTestApp(db.prisma);

// DB không có bảng nào: mọi truy vấn Prisma đều lỗi → giả lập lỗi không lường trước.
const brokenDbPath = path.join(TEST_TMP_DIR, `broken-${randomUUID()}.db`);
writeFileSync(brokenDbPath, '');
const brokenPrisma = createPrismaClient(`file:${brokenDbPath}`);

afterAll(async () => {
  await db.cleanup();
  await brokenPrisma.$disconnect();
  deleteSqliteFiles(brokenDbPath);
});

describe('error handler', () => {
  it('route không tồn tại → 404 NOT_FOUND', async () => {
    const res = await request(app).get('/khong-co');

    expect(res.status).toBe(404);
    expect(errorOf(res).code).toBe('NOT_FOUND');
  });

  it('JSON hỏng → 400 VALIDATION', async () => {
    const res = await request(app)
      .post('/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": ');

    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION');
  });

  it('body quá 100kb → 413 VALIDATION', async () => {
    const res = await request(app)
      .post('/auth/login')
      .send({ email: 'a@b.co', password: 'x'.repeat(110 * 1024) });

    expect(res.status).toBe(413);
    expect(errorOf(res).code).toBe('VALIDATION');
  });

  it('lỗi không lường trước → 500 INTERNAL, không lộ stack hay đường dẫn file, có log ở server', async () => {
    const logger = silentLogger();
    const brokenApp = createTestApp(brokenPrisma, { logger });

    const res = await request(brokenApp)
      .post('/auth/login')
      .send({ email: 'admin@shoppulse.dev', password: 'Admin@12345', audience: 'admin' });

    expect(res.status).toBe(500);
    expect(errorOf(res)).toEqual({
      code: 'INTERNAL',
      message: 'Máy chủ gặp lỗi, vui lòng thử lại sau',
    });
    const raw = res.text;
    expect(raw).not.toMatch(/stack/i);
    expect(raw).not.toContain(SERVER_ROOT);
    expect(raw).not.toMatch(/\.db|\.ts|node_modules|prisma|sqlite|\bat\s/i);
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it('có header bảo mật của helmet', async () => {
    const res = await request(app).get('/health');

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeDefined();
  });
});

describe('validateQuery', () => {
  const queryApp = express();
  queryApp.get('/orders', validateQuery(ordersQuerySchema), (req, res) => {
    res.json(req.query);
  });
  queryApp.use(notFoundHandler);
  queryApp.use(createErrorHandler(silentLogger()));

  it('query hợp lệ → handler nhận giá trị đã parse', async () => {
    const res = await request(queryApp).get('/orders?page=2&status=pending,confirmed&q=%20ao%20');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      page: 2,
      pageSize: 20,
      status: ['pending', 'confirmed'],
      q: 'ao',
      sort: 'createdAt:desc',
    });
  });

  it('query sai → 400 VALIDATION với path của field', async () => {
    const res = await request(queryApp).get('/orders?page=abc');

    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION');
    expect(issuesOf(res).map((issue) => issue.path)).toContain('page');
  });
});
