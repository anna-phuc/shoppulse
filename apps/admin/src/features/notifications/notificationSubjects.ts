import type { ConversationListItem } from '@shoppulse/shared-types';
import type { ThunkDispatch, UnknownAction } from '@reduxjs/toolkit';

import { inboxApi } from '@/features/inbox/inboxApi';
import { productsApi } from '@/features/inventory/productsApi';
import { api } from '@/services/api';
import type { RootState } from '@/store';

/** Dispatch của listener (thunk của RTK Query không cần `extra`). */
export type LookupDispatch = ThunkDispatch<RootState, unknown, UnknownAction>;

/**
 * Tra tên sản phẩm / hội thoại cho chữ của thông báo (D-058). Tìm trong cache RTK Query trước;
 * thiếu thì chờ các request đang chạy (listener của Inventory/Inbox vừa invalidate danh sách vì
 * chính sự kiện này, danh sách mới thường đã có tên) rồi tìm lại; vẫn thiếu mới gọi REST **một** lần (`subscribe: false`: RTK giữ kết quả 60 giây và gộp request trùng
 * đang bay). Mọi lỗi (mạng, phiên vừa kết thúc, reset cache) trả `null`, không ném, không reject:
 * caller rơi về chữ mặc định.
 */

export function cachedProductName(state: RootState, productId: string): string | null {
  for (const entry of productsApi.util.selectEntriesForEndpoint(state, 'getProducts')) {
    const name = entry.data?.find((product) => product.id === productId)?.name;
    if (name !== undefined) return name;
  }
  return null;
}

export async function fetchProductName(
  dispatch: LookupDispatch,
  productId: string,
): Promise<string | null> {
  try {
    // Danh sách đầy đủ (`{}`) chứa mọi sản phẩm; entry này được listener của T14 tự vá tồn kho.
    const result = await dispatch(
      productsApi.endpoints.getProducts.initiate({}, { subscribe: false }),
    );
    return result.data?.find((product) => product.id === productId)?.name ?? null;
  } catch {
    return null;
  }
}

export function cachedConversation(
  state: RootState,
  conversationId: string,
): ConversationListItem | null {
  const list = inboxApi.endpoints.getConversations.select()(state).data;
  return list?.find((item) => item.id === conversationId) ?? null;
}

export async function fetchConversation(
  dispatch: LookupDispatch,
  conversationId: string,
): Promise<ConversationListItem | null> {
  try {
    // `forceRefetch`: danh sách đang cache không có hội thoại này (hội thoại mới) → tải lại.
    const result = await dispatch(
      inboxApi.endpoints.getConversations.initiate(undefined, {
        subscribe: false,
        forceRefetch: true,
      }),
    );
    return result.data?.find((item) => item.id === conversationId) ?? null;
  } catch {
    return null;
  }
}

/** Chờ mọi query đang chạy hạ cánh (không bao giờ reject). */
export async function settleRunningQueries(dispatch: LookupDispatch): Promise<void> {
  try {
    await Promise.all(dispatch(api.util.getRunningQueriesThunk()));
  } catch {
    // Query của RTK resolve cả khi lỗi; phòng hờ để không có unhandled rejection.
  }
}
