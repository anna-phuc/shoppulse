import { ROOMS, type SimulatorModeState } from '@shoppulse/shared-types';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { DEMO_ACCOUNTS } from '../prisma/seed.js';
import { errorOf } from './http.js';
import { createTestAppParts, createTestDb, recordingPublisher, tokenFor } from './setup.js';
import { createManualClock } from './simulator/manual-clock.js';

const db = createTestDb('simulator-routes');
const { publisher, events } = recordingPublisher();
const manual = createManualClock(1);
const { app, simulator } = createTestAppParts(db.prisma, {
  publisher,
  simulatorClock: manual.clock,
});
let adminToken = '';
let customerToken = '';

const stateSchema = z.strictObject({
  mode: z.enum(['normal', 'burst', 'paused']),
  burstEndsAt: z.iso.datetime().optional(),
});
const stateOf = (res: request.Response): SimulatorModeState => stateSchema.parse(res.body);

beforeAll(async () => {
  adminToken = await tokenFor(db.prisma, DEMO_ACCOUNTS.admin.email);
  customerToken = await tokenFor(db.prisma, DEMO_ACCOUNTS.customer.email);
});
afterAll(async () => {
  await simulator.stop();
  await db.cleanup();
});
beforeEach(() => {
  events.length = 0;
});

const getMode = (token = adminToken) =>
  request(app).get('/simulator/mode').set('Authorization', `Bearer ${token}`);
const postMode = (body: unknown, token = adminToken) =>
  request(app)
    .post('/simulator/mode')
    .set('Authorization', `Bearer ${token}`)
    .send(body as object);

describe('GET/POST /simulator/mode', () => {
  it('NODE_ENV=test → khởi động ở paused', async () => {
    expect(stateOf(await getMode().expect(200))).toEqual({ mode: 'paused' });
  });

  it('khách → 403 ở cả GET và POST; không token → 401', async () => {
    expect(errorOf(await getMode(customerToken).expect(403)).code).toBe('FORBIDDEN');
    expect(errorOf(await postMode({ mode: 'burst' }, customerToken).expect(403)).code).toBe(
      'FORBIDDEN',
    );
    await request(app).post('/simulator/mode').send({ mode: 'burst' }).expect(401);
    expect(simulator.getMode()).toEqual({ mode: 'paused' });
    expect(events).toEqual([]);
  });

  it.each([
    ['mode không tồn tại', { mode: 'fast' }],
    ['thiếu mode', {}],
    ['key lạ', { mode: 'burst', durationMs: 5 }],
  ])('%s → 400 VALIDATION, không đổi chế độ', async (_label, body) => {
    expect(errorOf(await postMode(body).expect(400)).code).toBe('VALIDATION');
    expect(simulator.getMode()).toEqual({ mode: 'paused' });
    expect(events).toEqual([]);
  });

  it('admin bật burst → trả burstEndsAt (30 giây), phát simulator:mode tới admins; GET thấy cùng trạng thái', async () => {
    const state = stateOf(await postMode({ mode: 'burst' }).expect(200));

    expect(state).toEqual({
      mode: 'burst',
      burstEndsAt: new Date(manual.now() + 30_000).toISOString(),
    });
    expect(events).toEqual([{ event: 'simulator:mode', rooms: [ROOMS.admins], payload: state }]);
    expect(stateOf(await getMode().expect(200))).toEqual(state);
  });

  it('đổi sang chế độ đang dùng (không phải burst) → 200, không phát lại', async () => {
    await postMode({ mode: 'normal' }).expect(200);
    events.length = 0;

    expect(stateOf(await postMode({ mode: 'normal' }).expect(200))).toEqual({ mode: 'normal' });
    expect(events).toEqual([]);
  });
});
