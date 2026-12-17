import type { SimulatorModeState, SyncedEvent } from '@shoppulse/shared-types';
import { http, HttpResponse } from 'msw';

import { api, server } from '@/test/msw';

let seq = 70_000;

/** `simulator:mode` với `ts` cho trước (giờ server lúc phát; sự kiện phát lại mang `ts` cũ). */
export function simulatorModeEvent(state: SimulatorModeState, ts: string): SyncedEvent {
  seq += 1;
  return { event: 'simulator:mode', envelope: { seq, ts, payload: state } };
}

type Responder = (body: unknown) => Response | SimulatorModeState;

/**
 * Handler MSW cho `/simulator/mode`. `GET` trả `current()`; `POST` ghi lại body **thô** (để kiểm
 * đúng `{ mode }`, không thừa key) rồi trả `post(body)`.
 */
export function mockSimulatorApi(options: {
  current: () => SimulatorModeState | Response;
  post?: Responder;
}) {
  const calls = { get: 0, posts: [] as unknown[] };
  server.use(
    http.get(api('/simulator/mode'), () => {
      calls.get += 1;
      const value = options.current();
      return value instanceof Response ? value : HttpResponse.json(value);
    }),
    http.post(api('/simulator/mode'), async ({ request }) => {
      const body: unknown = await request.json();
      calls.posts.push(body);
      const value = options.post ? options.post(body) : options.current();
      return value instanceof Response ? value : HttpResponse.json(value);
    }),
  );
  return calls;
}
