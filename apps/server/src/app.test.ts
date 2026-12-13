import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';

import { createTestApp, createTestDb } from '../test/setup.js';

const db = createTestDb('app');
const app = createTestApp(db.prisma);

afterAll(async () => {
  await db.cleanup();
});

describe('GET /health', () => {
  it('trả 200 và { status: "ok" }', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('không lộ header x-powered-by', async () => {
    const res = await request(app).get('/health');

    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('trả 404 cho route không tồn tại', async () => {
    const res = await request(app).get('/khong-co');

    expect(res.status).toBe(404);
  });
});
