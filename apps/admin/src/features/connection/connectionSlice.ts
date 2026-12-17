import type { ConnectionStatus } from '@shoppulse/realtime-client';
import { createSlice } from '@reduxjs/toolkit';

import { statusChanged } from '@/socket/socketActions';

export type ConnectionState = {
  status: ConnectionStatus;
  /** Lần thử lại hiện tại (`reconnecting`), 0 khi đã kết nối. */
  attempt: number;
  /** Thời điểm (ms) gần nhất chuyển sang `connected`; `null` nếu chưa từng. */
  lastConnectedAt: number | null;
};

export const initialConnectionState: ConnectionState = {
  status: 'idle',
  attempt: 0,
  lastConnectedAt: null,
};

const connectionSlice = createSlice({
  name: 'connection',
  initialState: initialConnectionState,
  reducers: {},
  extraReducers: (builder) => {
    builder.addCase(statusChanged, (state, action) => {
      state.status = action.payload.status;
      state.attempt = action.payload.attempt;
      if (action.payload.status === 'connected') state.lastConnectedAt = action.payload.at;
    });
  },
});

export const connectionReducer = connectionSlice.reducer;

type WithConnection = { connection: ConnectionState };
export const selectConnection = (state: WithConnection) => state.connection;
