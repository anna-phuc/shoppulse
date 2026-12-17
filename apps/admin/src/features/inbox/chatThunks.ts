import type { Message } from '@shoppulse/shared-types';

import { emitAck } from '@/socket/emitWithAck';
import { socketEmit } from '@/socket/socketActions';
import type { AppThunk } from '@/store';

import { chatCacheWrites } from './chatCacheWrites';
import { outboxAdded, outboxFailed, outboxRemoved, outboxRetrying } from './chatSlice';
import { createClientId } from './clientId';
import { inboxApi } from './inboxApi';
import { clearUnread } from './messageCache';

/** Ghi tin server vừa xác nhận (ack) vào cache: cùng đường với `chat:message` (khớp id/`clientId`). */
export const messageDelivered =
  (message: Message): AppThunk =>
  (dispatch, getState) => {
    for (const write of chatCacheWrites(getState(), [{ kind: 'message', message }])) {
      dispatch(write);
    }
  };

/**
 * Gửi mục outbox `clientId` qua `chat:send` (có ack, luôn resolve – D-050):
 * - `ok` → ghi tin thật vào cache rồi bỏ mục outbox;
 * - lỗi (server từ chối, `NOT_CONNECTED`, `ACK_TIMEOUT`) → `failed`, chỉ khi mục còn đó.
 * Không tự gửi lại: hết giờ ack không có nghĩa server chưa lưu, người dùng bấm "Gửi lại" với
 * **cùng** `clientId` (server trả tin đã có, D-020).
 */
const transmit =
  (clientId: string): AppThunk<Promise<void>> =>
  async (dispatch, getState) => {
    const entry = getState().chat.outbox[clientId];
    if (!entry) return;
    const ack = await dispatch(
      emitAck({
        event: 'chat:send',
        payload: { conversationId: entry.conversationId, text: entry.text, clientId },
      }),
    );
    if (ack.ok) {
      dispatch(messageDelivered(ack.data));
      dispatch(outboxRemoved(clientId));
      return;
    }
    dispatch(outboxFailed({ clientId, code: ack.error.code, message: ack.error.message }));
  };

/** Gửi tin mới: hiện ngay (`sending`) rồi chờ ack. `text` đã qua `messageTextSchema` (đã trim). */
export const sendMessage =
  ({ conversationId, text }: { conversationId: string; text: string }): AppThunk<Promise<void>> =>
  async (dispatch) => {
    const clientId = createClientId();
    dispatch(outboxAdded({ clientId, conversationId, text, createdAt: new Date().toISOString() }));
    await dispatch(transmit(clientId));
  };

/** "Gửi lại" tin lỗi: đúng nội dung và `clientId` cũ. */
export const retryMessage =
  (clientId: string): AppThunk<Promise<void>> =>
  async (dispatch, getState) => {
    if (getState().chat.outbox[clientId]?.status !== 'failed') return;
    dispatch(outboxRetrying(clientId));
    await dispatch(transmit(clientId));
  };

/**
 * Admin đã đọc hội thoại: gửi `chat:read` (không ack) và đặt `unreadByAdmin = 0` ngay trong cache.
 * Server phát lại `chat:read` (reader `admin`) xác nhận cùng giá trị; không đổi gì thì server không
 * phát (D-026).
 */
export const markConversationRead =
  (conversationId: string): AppThunk =>
  (dispatch, getState) => {
    dispatch(socketEmit({ event: 'chat:read', payload: { conversationId } }));
    const list = inboxApi.endpoints.getConversations.select()(getState()).data;
    if (!list) return;
    const next = clearUnread(list, conversationId);
    if (next === list) return;
    dispatch(
      inboxApi.util.upsertQueryEntries(
        [{ endpointName: 'getConversations', arg: undefined, value: next }],
        { keepRequestState: true, keepUnusedDataTimer: true },
      ),
    );
  };
