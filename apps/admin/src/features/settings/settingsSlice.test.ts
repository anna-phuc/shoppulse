import { describe, expect, it } from 'vitest';

import { kpiTick } from '@/features/notifications/notifications.fixtures';
import {
  eventsReceived,
  simulateOfflineStarted,
  socketSetBatchWindow,
  statusChanged,
} from '@/socket/socketActions';

import { simulatorModeEvent } from './settings.fixtures';
import { initialSettingsState, settingsReducer, type SettingsState } from './settingsSlice';

const SERVER_NOW = Date.parse('2026-12-18T03:00:00.000Z');

/** Action với `receivedAt` cố định (prepare của action đọc Date.now()). */
function received(events: Parameters<typeof eventsReceived>[0], receivedAt: number) {
  const action = eventsReceived(events);
  return { ...action, payload: { ...action.payload, receivedAt } };
}

describe('settingsSlice', () => {
  it('kpi:tick đặt serverOffsetMs; mẫu lệch < 1 giây giữ NGUYÊN state (không render thừa)', () => {
    let state = settingsReducer(
      initialSettingsState,
      received([kpiTick(new Date(SERVER_NOW).toISOString())], SERVER_NOW + 60_000),
    );
    expect(state.serverOffsetMs).toBe(-60_000);

    const before = state;
    state = settingsReducer(
      state,
      received([kpiTick(new Date(SERVER_NOW + 5_000).toISOString())], SERVER_NOW + 65_300),
    );
    expect(state).toBe(before);
  });

  it('(Q11) lô chỉ có simulator:mode phát lại (ts cũ 60 giây) không đổi độ lệch', () => {
    const start: SettingsState = { ...initialSettingsState, serverOffsetMs: 0 };
    const replay = received(
      [simulatorModeEvent({ mode: 'normal' }, new Date(SERVER_NOW - 60_000).toISOString())],
      SERVER_NOW,
    );
    expect(settingsReducer(start, replay)).toBe(start);
  });

  it('giả lập mất mạng: started đặt mốc; connected SAU mốc mới xoá; idle (đăng xuất) xoá', () => {
    const started = simulateOfflineStarted(10_000);
    let state = settingsReducer(initialSettingsState, {
      ...started,
      payload: { ms: 10_000, endsAt: SERVER_NOW + 10_000 },
    });
    expect(state.offlineSimulationEndsAt).toBe(SERVER_NOW + 10_000);

    const status = (s: 'connected' | 'reconnecting' | 'idle', at: number) => ({
      ...statusChanged({ status: s, attempt: 0 }),
      payload: { status: s, attempt: 0, at },
    });
    state = settingsReducer(state, status('reconnecting', SERVER_NOW + 1));
    state = settingsReducer(state, status('connected', SERVER_NOW + 5_000));
    expect(state.offlineSimulationEndsAt).toBe(SERVER_NOW + 10_000);
    state = settingsReducer(state, status('connected', SERVER_NOW + 10_200));
    expect(state.offlineSimulationEndsAt).toBeNull();

    state = settingsReducer(state, { ...started, payload: { ms: 10_000, endsAt: 5 } });
    expect(settingsReducer(state, status('idle', 1)).offlineSimulationEndsAt).toBeNull();
  });

  it('socket/setBatchWindow ghi batchWindowMs (mặc định 250)', () => {
    expect(initialSettingsState.batchWindowMs).toBe(250);
    const off = settingsReducer(initialSettingsState, socketSetBatchWindow(0));
    expect(off.batchWindowMs).toBe(0);
  });
});
