import type { AckData } from '@shoppulse/realtime-client';
import type { AckResult } from '@shoppulse/shared-types';
import { createAsyncThunk, type ThunkAction, type UnknownAction } from '@reduxjs/toolkit';

import type { AppAckEvent, EmitRequest, EmitRequestOf, RealtimeExtra } from './realtimeClient';

/**
 * `socket/emitWithAck`: gửi sự kiện có ack qua client của `socketMiddleware`. Promise luôn
 * resolve (D-050): lỗi đường truyền là `{ ok: false, error: { code: 'UNAVAILABLE' } }`.
 */
export const emitWithAck = createAsyncThunk.withTypes<{ extra: RealtimeExtra }>()(
  'socket/emitWithAck',
  (request: EmitRequest, { extra }) => extra.realtime.emitWithAck(request),
);

/**
 * Như `socket/emitWithAck` nhưng giữ kiểu ack theo sự kiện (`order:updateStatus` → `AckResult<Order>`)
 * và không dispatch action vòng đời: dùng bên trong `queryFn` của RTK Query, nơi mutation đã có
 * vòng đời riêng.
 */
export const emitAck =
  <E extends AppAckEvent>(
    request: EmitRequestOf<E>,
  ): ThunkAction<Promise<AckResult<AckData<E>>>, unknown, RealtimeExtra, UnknownAction> =>
  (_dispatch, _getState, extra) =>
    extra.realtime.emitWithAck(request);
