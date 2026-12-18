import type { TypedStartListening } from '@reduxjs/toolkit';

import { ordersApi } from '@/features/orders/ordersApi';
import { api } from '@/services/api';
import { eventsReceived, resyncRequired } from '@/socket/socketActions';
import type { RootState } from '@/store';

import { patchOrderDetail, patchOrdersPage } from './ordersCachePatch';
import { registerReloadOnReconnect } from './reloadOnReconnect';

/** Ghi đè `data`, giữ nguyên trạng thái request và hẹn giờ dọn cache của entry đang có. */
const UPSERT_OPTIONS = { keepRequestState: true, keepUnusedDataTimer: true } as const;

/**
 * Listener realtime (D-106): socket → `socket/eventsReceived` → vá cache RTK Query.
 *
 * Mỗi lô chỉ có **một** action ghi cache: tính dữ liệu mới của mọi entry bị ảnh hưởng
 * (`createNextState`), rồi ghi tất cả bằng một `upsertQueryEntries`. `updateQueryData` sẽ là một
 * action cho mỗi entry, còn `batch` của react-redux 9 không làm gì (React 18+ tự gom render) nên
 * không giảm số lần store báo subscriber.
 */
export function registerRealtimeListeners(startListening: TypedStartListening<RootState>) {
  startListening({
    actionCreator: eventsReceived,
    effect: (action, listenerApi) => {
      const { events } = action.payload;
      if (!events.some((item) => item.event === 'order:created' || item.event === 'order:updated'))
        return;

      const state = listenerApi.getState();
      const pages = [];
      for (const entry of ordersApi.util.selectEntriesForEndpoint(state, 'getOrders')) {
        if (!entry.data) continue;
        const next = patchOrdersPage(entry.data, entry.originalArgs, events);
        if (next !== entry.data) {
          pages.push({ endpointName: 'getOrders' as const, arg: entry.originalArgs, value: next });
        }
      }
      const details = [];
      for (const entry of ordersApi.util.selectEntriesForEndpoint(state, 'getOrder')) {
        if (!entry.data) continue;
        const next = patchOrderDetail(entry.data, events);
        if (next !== entry.data) {
          details.push({ endpointName: 'getOrder' as const, arg: entry.originalArgs, value: next });
        }
      }
      if (pages.length === 0 && details.length === 0) return;
      listenerApi.dispatch(
        ordersApi.util.upsertQueryEntries([...pages, ...details], UPSERT_OPTIONS),
      );
    },
  });

  // `sync:since` không bù được: tải lại qua REST. Cả type `Order` (không chỉ `LIST`) để Drawer
  // đang mở (`getOrder`) cũng tải lại, vì nó có thể đã lỡ `order:updated` (D-053).
  startListening({
    actionCreator: resyncRequired,
    effect: (_action, { dispatch }) => {
      dispatch(api.util.invalidateTags(['Order', 'Kpi', 'Product', 'Conversation', 'Message']));
    },
  });

  // Lần tải đầu lỗi → tải lại khi socket về `connected` (D-123).
  registerReloadOnReconnect(startListening);
}
