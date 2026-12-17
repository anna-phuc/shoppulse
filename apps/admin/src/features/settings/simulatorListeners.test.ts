import { addListener } from '@reduxjs/toolkit';
import { describe, expect, it } from 'vitest';

import { eventsReceived, resyncRequired } from '@/socket/socketActions';
import { makeStore } from '@/store';
import { authenticated } from '@/test/render';

import { mockSimulatorApi, simulatorModeEvent } from './settings.fixtures';
import { simulatorApi } from './simulatorApi';

const TS = '2026-12-18T03:00:00.000Z';
const modeOf = (store: ReturnType<typeof makeStore>) =>
  simulatorApi.endpoints.getSimulatorMode.select()(store.getState()).data;

describe('simulatorListeners', () => {
  it('chưa mở Settings (chưa có entry) → simulator:mode không tạo entry, không GET', () => {
    const store = makeStore({ auth: authenticated() });
    store.dispatch(eventsReceived([simulatorModeEvent({ mode: 'paused' }, TS)]));
    expect(simulatorApi.endpoints.getSimulatorMode.select()(store.getState()).isUninitialized).toBe(
      true,
    );
  });

  it('có entry → giữ sự kiện CUỐI của lô, đúng một lần ghi cache', async () => {
    mockSimulatorApi({ current: () => ({ mode: 'normal' }) });
    const store = makeStore({ auth: authenticated() });
    await store.dispatch(simulatorApi.endpoints.getSimulatorMode.initiate());
    let writes = 0;
    store.dispatch(
      addListener({
        matcher: simulatorApi.util.upsertQueryEntries.match,
        effect: () => {
          writes += 1;
        },
      }),
    );

    store.dispatch(
      eventsReceived([
        simulatorModeEvent({ mode: 'burst', burstEndsAt: '2026-12-18T03:00:30.000Z' }, TS),
        simulatorModeEvent({ mode: 'paused' }, TS),
      ]),
    );
    expect(modeOf(store)).toEqual({ mode: 'paused' });
    expect(writes).toBe(1);
  });

  it('resyncRequired → GET lại khi đã có entry; chưa có thì không gọi', async () => {
    let mode: 'normal' | 'paused' = 'normal';
    const calls = mockSimulatorApi({ current: () => ({ mode }) });
    const fresh = makeStore({ auth: authenticated() });
    fresh.dispatch(resyncRequired());
    await Promise.all(fresh.dispatch(simulatorApi.util.getRunningQueriesThunk()));
    expect(calls.get).toBe(0);

    const store = makeStore({ auth: authenticated() });
    await store.dispatch(simulatorApi.endpoints.getSimulatorMode.initiate());
    mode = 'paused';
    store.dispatch(resyncRequired());
    await Promise.all(store.dispatch(simulatorApi.util.getRunningQueriesThunk()));
    expect(calls.get).toBe(2);
    expect(modeOf(store)).toEqual({ mode: 'paused' });
  });
});
