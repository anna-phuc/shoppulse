import type { TypedStartListening } from '@reduxjs/toolkit';

import { eventsReceived } from '@/socket/socketActions';
import type { RootState } from '@/store';

import { isProductEvent, patchProducts } from './productCache';
import { LOW_STOCK_TAG, productsApi } from './productsApi';

/** Ghi đè `data`, giữ nguyên trạng thái request và hẹn giờ dọn cache của entry đang có. */
const UPSERT_OPTIONS = { keepRequestState: true, keepUnusedDataTimer: true } as const;

/**
 * Listener realtime của Inventory (D-056), tách khỏi listener đơn hàng của T11 nhưng cùng cách
 * (D-053): áp cả lô lên mọi entry `getProducts` (kể cả entry `lowStock` của panel Overview), rồi
 * ghi **một** `upsertQueryEntries` mỗi lô. Không refetch danh sách đầy đủ.
 *
 * Entry `lowStock` không tự chèn/bỏ dòng: khi tập sản phẩm sắp hết có thể đổi thì invalidate
 * `LOW_STOCK` để server trả lại đúng tập và thứ tự. Việc này hiếm (vượt ngưỡng, nạp kho).
 */
export function registerInventoryListeners(startListening: TypedStartListening<RootState>) {
  startListening({
    actionCreator: eventsReceived,
    effect: (action, listenerApi) => {
      const { events } = action.payload;
      if (!events.some(isProductEvent)) return;
      const mayChangeMembership = events.some(
        (item) => item.event === 'product:updated' || item.event === 'inventory:low',
      );

      const entries = [];
      let invalidateLowStock = false;
      for (const entry of productsApi.util.selectEntriesForEndpoint(
        listenerApi.getState(),
        'getProducts',
      )) {
        const lowStock = entry.originalArgs.lowStock === true;
        if (!entry.data) {
          // Đang tải lần đầu: không biết response có gồm thay đổi này chưa, tải lại cho chắc.
          if (lowStock && mayChangeMembership) invalidateLowStock = true;
          continue;
        }
        const { next, lowStockMembershipMayChange } = patchProducts(entry.data, events, {
          lowStock,
        });
        if (lowStockMembershipMayChange) invalidateLowStock = true;
        if (next !== entry.data) {
          entries.push({
            endpointName: 'getProducts' as const,
            arg: entry.originalArgs,
            value: next,
          });
        }
      }

      if (entries.length > 0) {
        listenerApi.dispatch(productsApi.util.upsertQueryEntries(entries, UPSERT_OPTIONS));
      }
      if (invalidateLowStock)
        listenerApi.dispatch(productsApi.util.invalidateTags([LOW_STOCK_TAG]));
    },
  });
}
