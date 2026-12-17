import { createAsyncThunk } from '@reduxjs/toolkit';

import type { EmitRequest, RealtimeExtra } from './realtimeClient';

/**
 * `socket/emitWithAck`: gửi sự kiện có ack qua client của `socketMiddleware`. Promise luôn
 * resolve (D-050): lỗi đường truyền là `{ ok: false, error: { code: 'UNAVAILABLE' } }`.
 */
export const emitWithAck = createAsyncThunk.withTypes<{ extra: RealtimeExtra }>()(
  'socket/emitWithAck',
  (request: EmitRequest, { extra }) => extra.realtime.emitWithAck(request),
);
