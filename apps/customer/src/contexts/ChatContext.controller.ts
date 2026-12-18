import { chatSendSchema, type MessagesPage } from '@shoppulse/shared-types';
import type { Dispatch } from 'react';

import { requestJson } from '@/hooks/requestJson';
import type { ApiFetch } from '@/lib/auth/apiFetch';
import type { SocketApi } from '@/lib/realtime/socketController';

import { createClientId } from './ChatContext.clientId';
import { initialChatState, type ChatAction, type ChatState } from './ChatContext.reducer';
import { TypingEmitter } from './ChatContext.typing';

/** Số tin mỗi trang (khớp mặc định của server, `messagesQuerySchema`). */
export const MESSAGES_PAGE_SIZE = 30;

const textSchema = chatSendSchema.shape.text;

/** Value của `ChatDispatchContext`: hàm hành động, tạo **một lần** cho cả đời provider. */
export type ChatDispatchValue = {
  dispatch: Dispatch<ChatAction>;
  /** Mở widget chat; `prefill` điền sẵn nháp (ví dụ "Đơn SP1024: ", T18) theo quy tắc `applyPrefill`. */
  openChat: (prefill?: string) => void;
  closeChat: () => void;
  /**
   * Gửi tin optimistic. `text` mặc định là nháp hiện tại (nút gửi không đọc state); ô nhập truyền nội dung nó
   * đang hiện. Không hợp lệ (trim 1–1000) hoặc chưa biết hội thoại → không làm gì.
   */
  send: (text?: string) => void;
  /** Gửi lại tin lỗi với **cùng** `clientId` (server trả tin đã có nếu lần trước thực ra đã lưu, D-020). */
  retry: (clientId: string) => void;
  /** Bỏ một tin gửi lỗi (chỉ ở client). */
  discard: (clientId: string) => void;
  /** Tải trang tin cũ hơn (cuộn lên). Trả Promise xong khi request hạ cánh. */
  loadOlder: () => Promise<void>;
  /** "Thử lại" sau lỗi tải hội thoại/lịch sử. */
  retryLoad: () => void;
  setDraft: (text: string) => void;
  /** Báo "đang gõ" theo nội dung ô nhập (throttle 2 giây, `false` sau 3 giây ngừng gõ). */
  notifyTyping: (text: string) => void;
  /** Nháp hiện tại, đọc lúc gọi (không đăng ký render lại). */
  getDraft: () => string;
};

export type ChatControllerDeps = {
  dispatch: Dispatch<ChatAction>;
  socket: SocketApi;
  apiFetch: ApiFetch;
};

/**
 * Phần có tác dụng phụ của chat (gửi, tải trang cũ, typing), tạo **một lần** trong `ChatProvider` bằng
 * `useState` lười, như `SessionCore` (D-117): state mới nhất được ghi vào đây ở `useLayoutEffect` (`sync`) nên
 * hàm hành động đọc được mà không phải nằm trong deps, và luật `react-hooks/refs` không bị vi phạm (không đọc
 * ref lúc render).
 */
export class ChatController {
  private state: ChatState = initialChatState;
  private olderRequest: AbortController | null = null;
  readonly typing: TypingEmitter;
  readonly api: ChatDispatchValue;

  constructor(private readonly deps: ChatControllerDeps) {
    this.typing = new TypingEmitter((isTyping) => {
      const conversationId = this.state.conversationId;
      if (conversationId !== null) deps.socket.emit('chat:typing', { conversationId, isTyping });
    });
    const { dispatch } = deps;
    this.api = {
      dispatch,
      openChat: (prefill) => {
        dispatch({ type: 'opened', prefill });
      },
      closeChat: () => {
        dispatch({ type: 'closed' });
      },
      send: (text) => {
        this.send(text);
      },
      retry: (clientId) => {
        this.retry(clientId);
      },
      discard: (clientId) => {
        dispatch({ type: 'sendDiscarded', clientId });
      },
      loadOlder: () => this.loadOlder(),
      retryLoad: () => {
        dispatch({ type: 'retryLoad' });
      },
      setDraft: (text) => {
        dispatch({ type: 'draftChanged', text });
      },
      notifyTyping: (text) => {
        this.typing.onTextChange(text);
      },
      getDraft: () => this.state.draft,
    };
  }

  /** Ghi state mới nhất (gọi trong `useLayoutEffect` của provider). */
  sync(state: ChatState): void {
    this.state = state;
  }

  /** Đăng xuất/đổi người dùng/unmount: huỷ request trang cũ, dừng báo "đang gõ". Gọi lại được. */
  reset(): void {
    this.olderRequest?.abort();
    this.olderRequest = null;
    this.typing.stop();
  }

  private send(text?: string): void {
    const parsed = textSchema.safeParse(text ?? this.state.draft);
    const { conversationId } = this.state;
    if (!parsed.success || conversationId === null) return;
    const clientId = createClientId();
    this.deps.dispatch({
      type: 'sendStarted',
      clientId,
      text: parsed.data,
      createdAt: new Date().toISOString(),
    });
    this.typing.stop();
    void this.emitSend(conversationId, clientId, parsed.data);
  }

  private retry(clientId: string): void {
    const entry = this.state.outbox.find(
      (item) => item.clientId === clientId && item.status === 'failed',
    );
    const { conversationId } = this.state;
    if (!entry || conversationId === null) return;
    this.deps.dispatch({
      type: 'sendStarted',
      clientId,
      text: entry.text,
      createdAt: entry.createdAt,
    });
    void this.emitSend(conversationId, clientId, entry.text);
  }

  /** `emitWithAck` luôn resolve (D-050): `NOT_CONNECTED`, `ACK_TIMEOUT`, lỗi server đều thành `sendFailed`. */
  private async emitSend(conversationId: string, clientId: string, text: string): Promise<void> {
    const result = await this.deps.socket.emitWithAck('chat:send', {
      conversationId,
      text,
      clientId,
    });
    this.deps.dispatch(
      result.ok
        ? { type: 'sendSucceeded', clientId, message: result.data }
        : { type: 'sendFailed', clientId },
    );
  }

  private async loadOlder(): Promise<void> {
    const { conversationId, messages, hasMore, olderStatus } = this.state;
    const before = messages[0]?.id;
    if (
      conversationId === null ||
      before === undefined ||
      !hasMore ||
      olderStatus === 'loading' ||
      this.olderRequest !== null
    ) {
      return;
    }
    const controller = new AbortController();
    this.olderRequest = controller;
    this.deps.dispatch({ type: 'olderStarted' });
    const query = new URLSearchParams({ before, limit: String(MESSAGES_PAGE_SIZE) });
    const result = await requestJson<MessagesPage>(
      this.deps.apiFetch,
      `/conversations/${encodeURIComponent(conversationId)}/messages?${query.toString()}`,
      controller.signal,
    );
    if (this.olderRequest === controller) this.olderRequest = null;
    if (result.kind === 'aborted' || controller.signal.aborted) return;
    this.deps.dispatch(
      result.kind === 'ok'
        ? { type: 'olderLoaded', before, page: result.data }
        : { type: 'olderFailed', before },
    );
  }
}
