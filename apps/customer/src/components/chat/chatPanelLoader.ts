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

let pending: Promise<void> | null = null;

/**
 * Tải lười `ChatPanel` (D-135): chunk riêng, không nằm trong first-load của trang.
 * - Một promise dùng chung cho mọi lần gọi (tải trước, mở, mở lại): chỉ một lần `import()` đang chạy.
 * - Tải lỗi (mạng, chunk cũ sau deploy): bỏ promise đã lỗi, lần gọi sau ("Thử lại", mở lại) tạo `import()` mới.
 * - Promise trả về không bao giờ reject: lỗi nằm ở trạng thái `failed` (widget hiện "Thử lại").
 * **Chỉ import động ở đây**: import tĩnh `./ChatPanel` ở bất kỳ đâu kéo panel về lại first-load
 * (`ChatWidget.lazy.test` bắt). Chỉ gọi từ effect hoặc sự kiện, không gọi khi render (server không tải).
 */
export function loadChatPanel(): Promise<void> {
  if (!pending) {
    setState({ status: 'loading', Panel: null });
    pending = import('./ChatPanel').then(
      (module) => {
        setState({ status: 'loaded', Panel: module.ChatPanel });
      },
      () => {
        pending = null;
        setState({ status: 'failed', Panel: null });
      },
    );
  }
  return pending;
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
function preload(): void {
  void loadChatPanel();
}

export const preloadChatPanelProps = {
  onPointerEnter: preload,
  onFocus: preload,
  onTouchStart: preload,
} as const;
