import type { ChatPanel as ChatPanelComponent } from './ChatPanel';

export type ChatPanelLoad =
  | { status: 'idle' | 'loading' | 'failed'; Panel: null }
  | { status: 'loaded'; Panel: typeof ChatPanelComponent };

const IDLE: ChatPanelLoad = { status: 'idle', Panel: null };

let state: ChatPanelLoad = IDLE;
const listeners = new Set<() => void>();

function setState(next: ChatPanelLoad): void {
  state = next;
  for (const listener of listeners) listener();
}

/**
 * Tải lười `ChatPanel` (D-135): chunk riêng, không nằm trong first-load của trang. Đang tải hoặc đã tải thì không
 * làm gì; tải lỗi (mạng, chunk cũ sau deploy) thì lần gọi sau tải lại. **Chỉ import động ở đây**: import tĩnh
 * `./ChatPanel` ở bất kỳ đâu kéo panel về lại first-load (`ChatWidget.lazy.test` bắt).
 */
export function loadChatPanel(): void {
  if (state.status === 'loading' || state.status === 'loaded') return;
  setState({ status: 'loading', Panel: null });
  import('./ChatPanel').then(
    (module) => {
      setState({ status: 'loaded', Panel: module.ChatPanel });
    },
    () => {
      setState({ status: 'failed', Panel: null });
    },
  );
}

/** Cho `useSyncExternalStore`: widget render lại khi panel tải xong hoặc lỗi. */
export function subscribeChatPanel(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function chatPanelSnapshot(): ChatPanelLoad {
  return state;
}

/** Server không tải panel (widget chỉ render sau đăng nhập, ở client). */
export function chatPanelServerSnapshot(): ChatPanelLoad {
  return IDLE;
}

/**
 * Tải trước theo ý định (Q35, Q38): trỏ chuột, focus hoặc chạm vào nút mở chat. Không tải khi idle: gần như ai mở
 * trang cũng sẽ tải, lợi ích first-load chỉ còn trên giấy. Gắn vào mọi nút mở chat (Fab, tab Chat ở header và
 * BottomNav, nút hỏi shop ở chi tiết đơn).
 */
export const preloadChatPanelProps = {
  onPointerEnter: loadChatPanel,
  onFocus: loadChatPanel,
  onTouchStart: loadChatPanel,
} as const;
