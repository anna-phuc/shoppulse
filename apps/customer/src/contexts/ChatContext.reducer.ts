/**
 * Khung state chat (T17). T19 thêm tin nhắn, đang gõ, chưa đọc, outbox… và các action tương ứng.
 */
export type ChatState = {
  /** Widget chat đang mở. */
  open: boolean;
  /** Bản nháp trong ô nhập (giữ khi chuyển trang). */
  draft: string;
};

export type ChatAction =
  | { type: 'opened'; prefill?: string }
  | { type: 'closed' }
  /** Đăng xuất / đổi người dùng: không để lại dữ liệu của phiên trước. */
  | { type: 'reset' };

export const initialChatState: ChatState = { open: false, draft: '' };

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'opened': {
      const draft = action.prefill ?? state.draft;
      return state.open && draft === state.draft ? state : { ...state, open: true, draft };
    }
    case 'closed':
      return state.open ? { ...state, open: false } : state;
    case 'reset':
      return state === initialChatState ? state : initialChatState;
  }
}
