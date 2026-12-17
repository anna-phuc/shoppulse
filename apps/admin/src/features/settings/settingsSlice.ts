import { LIMITS } from '@shoppulse/shared-types';
import { createSlice } from '@reduxjs/toolkit';

import {
  eventsReceived,
  simulateOfflineStarted,
  socketSetBatchWindow,
  statusChanged,
} from '@/socket/socketActions';

import { nextServerOffset, sampleServerOffset } from './serverTime';

/** State lúc chạy của màn Settings. Không lưu qua F5 (D-058). */
export type SettingsState = {
  /** `giờServer − giờClient` (ms) lấy từ `kpi:tick`; `null` khi chưa có mẫu. */
  serverOffsetMs: number | null;
  /**
   * Hạn kết thúc lần "Giả lập mất mạng" gần nhất (giờ client); `null` khi không có. Lưu ở slice để
   * rời Settings rồi quay lại vẫn thấy đúng trạng thái.
   */
  offlineSimulationEndsAt: number | null;
  /** Cửa sổ batch đang đặt cho client: `LIMITS.BATCH_WINDOW_MS` hoặc 0. F5 về mặc định. */
  batchWindowMs: number;
};

export const initialSettingsState: SettingsState = {
  serverOffsetMs: null,
  offlineSimulationEndsAt: null,
  batchWindowMs: LIMITS.BATCH_WINDOW_MS,
};

const settingsSlice = createSlice({
  name: 'settings',
  initialState: initialSettingsState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(eventsReceived, (state, action) => {
        const sample = sampleServerOffset(action.payload.events, action.payload.receivedAt);
        const next = nextServerOffset(state.serverOffsetMs, sample);
        // Gán cùng giá trị thì Immer trả lại state cũ: lô thường không tạo state mới.
        if (next !== state.serverOffsetMs) state.serverOffsetMs = next;
      })
      .addCase(simulateOfflineStarted, (state, action) => {
        state.offlineSimulationEndsAt = action.payload.endsAt;
      })
      .addCase(statusChanged, (state, action) => {
        const endsAt = state.offlineSimulationEndsAt;
        if (endsAt === null) return;
        // Xong khi client thật sự nối lại sau mốc; `idle` = phiên realtime kết thúc (đăng xuất).
        const { status, at } = action.payload;
        if ((status === 'connected' && at >= endsAt) || status === 'idle') {
          state.offlineSimulationEndsAt = null;
        }
      })
      .addCase(socketSetBatchWindow, (state, action) => {
        state.batchWindowMs = action.payload;
      });
  },
});

export const settingsReducer = settingsSlice.reducer;

type WithSettings = { settings: SettingsState };

export const selectServerOffsetMs = (state: WithSettings) => state.settings.serverOffsetMs;
export const selectOfflineSimulationEndsAt = (state: WithSettings) =>
  state.settings.offlineSimulationEndsAt;
export const selectBatchWindowMs = (state: WithSettings) => state.settings.batchWindowMs;
