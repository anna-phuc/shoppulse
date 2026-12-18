import type { ThunkDispatch, TypedStartListening, UnknownAction } from '@reduxjs/toolkit';
import { QueryStatus } from '@reduxjs/toolkit/query';

import { inboxApi } from '@/features/inbox/inboxApi';
import { productsApi } from '@/features/inventory/productsApi';
import { kpiApi } from '@/features/kpi/kpiApi';
import { ordersApi } from '@/features/orders/ordersApi';
import { simulatorApi } from '@/features/settings/simulatorApi';
import { api } from '@/services/api';
import { statusChanged } from '@/socket/socketActions';
import type { RootState } from '@/store';

/** `subscribe: false`: hook của trang đã giữ subscription, request này không tạo thêm subscription mồ côi. */
const RELOAD = { subscribe: false, forceRefetch: true } as const;

type Entry<A> = {
  status: QueryStatus;
  data?: unknown;
  queryCacheKey: string;
  originalArgs: A;
};

/**
 * Tham số của các entry "lỗi lần đầu" còn người xem: lần tải gần nhất lỗi, **chưa từng có dữ liệu** (RTK giữ
 * `data` cũ khi tải lại lỗi, nên entry đã có dữ liệu không bao giờ khớp) và còn subscription. Entry đang
 * `pending` không khớp: request đó tự hạ cánh.
 */
function failedArgs<A>(entries: readonly Entry<A>[], isSubscribed: (key: string) => boolean): A[] {
  return entries
    .filter(
      (entry) =>
        entry.status === QueryStatus.rejected &&
        entry.data === undefined &&
        isSubscribed(entry.queryCacheKey),
    )
    .map((entry) => entry.originalArgs);
}

type Reloader = (
  state: RootState,
  isSubscribed: (key: string) => boolean,
  dispatch: ThunkDispatch<RootState, unknown, UnknownAction>,
) => void;

/**
 * Mọi endpoint query/infiniteQuery của Admin, mỗi dòng có kiểu riêng (`api` gốc khai báo `endpoints: () => ({})`
 * nên tra `api.endpoints[name]` theo chuỗi sẽ phải ép kiểu). Test "đủ endpoint" so bảng này với `api.endpoints`
 * lúc chạy: thêm endpoint mà quên khai ở đây thì test đỏ.
 */
export const RELOADERS = {
  getOrders: (state, isSubscribed, dispatch) => {
    const entries = ordersApi.util.selectEntriesForEndpoint(state, 'getOrders');
    for (const arg of failedArgs(entries, isSubscribed)) {
      void dispatch(ordersApi.endpoints.getOrders.initiate(arg, RELOAD));
    }
  },
  getOrder: (state, isSubscribed, dispatch) => {
    const entries = ordersApi.util.selectEntriesForEndpoint(state, 'getOrder');
    for (const arg of failedArgs(entries, isSubscribed)) {
      void dispatch(ordersApi.endpoints.getOrder.initiate(arg, RELOAD));
    }
  },
  getProducts: (state, isSubscribed, dispatch) => {
    const entries = productsApi.util.selectEntriesForEndpoint(state, 'getProducts');
    for (const arg of failedArgs(entries, isSubscribed)) {
      void dispatch(productsApi.endpoints.getProducts.initiate(arg, RELOAD));
    }
  },
  getKpiToday: (state, isSubscribed, dispatch) => {
    const entries = kpiApi.util.selectEntriesForEndpoint(state, 'getKpiToday');
    for (const arg of failedArgs(entries, isSubscribed)) {
      void dispatch(kpiApi.endpoints.getKpiToday.initiate(arg, RELOAD));
    }
  },
  getKpiSeries: (state, isSubscribed, dispatch) => {
    const entries = kpiApi.util.selectEntriesForEndpoint(state, 'getKpiSeries');
    for (const arg of failedArgs(entries, isSubscribed)) {
      void dispatch(kpiApi.endpoints.getKpiSeries.initiate(arg, RELOAD));
    }
  },
  getConversations: (state, isSubscribed, dispatch) => {
    const entries = inboxApi.util.selectEntriesForEndpoint(state, 'getConversations');
    for (const arg of failedArgs(entries, isSubscribed)) {
      void dispatch(inboxApi.endpoints.getConversations.initiate(arg, RELOAD));
    }
  },
  getMessages: (state, isSubscribed, dispatch) => {
    // Infinite query: tải lại từ `initialPageParam` (trang mới nhất), đúng như lần tải đầu.
    const entries = inboxApi.util.selectEntriesForEndpoint(state, 'getMessages');
    for (const arg of failedArgs(entries, isSubscribed)) {
      void dispatch(inboxApi.endpoints.getMessages.initiate(arg, RELOAD));
    }
  },
  getSimulatorMode: (state, isSubscribed, dispatch) => {
    const entries = simulatorApi.util.selectEntriesForEndpoint(state, 'getSimulatorMode');
    for (const arg of failedArgs(entries, isSubscribed)) {
      void dispatch(simulatorApi.endpoints.getSimulatorMode.initiate(arg, RELOAD));
    }
  },
} satisfies Record<string, Reloader>;

/**
 * D-123: lần tải đầu lỗi (offline, server đang ngủ…) → khi socket chuyển sang `connected` (lần nối đầu của
 * phiên, sau `offline` hay `reconnecting`) tải lại đúng các query đang lỗi lần đầu và còn người xem.
 *
 * - Không dùng `refetchOnReconnect` của RTK: nó tải lại **mọi** query còn subscription (kể cả đã có dữ liệu,
 *   việc của `sync:since`) và theo `online` của trình duyệt, không theo socket.
 * - Một lần cho mỗi lần chuyển sang `connected`: request tải lại lỗi tiếp thì chờ lần nối sau hoặc "Thử lại",
 *   không tự bắn lại khi vẫn `connected` (tránh vòng lặp khi server lỗi kéo dài).
 */
export function registerReloadOnReconnect(startListening: TypedStartListening<RootState>) {
  startListening({
    predicate: (action, _current, previous) =>
      statusChanged.match(action) &&
      action.payload.status === 'connected' &&
      previous.connection.status !== 'connected',
    effect: (_action, listenerApi) => {
      const middleware = listenerApi.dispatch(api.util.getMiddlewareState());
      if (!middleware) return;
      const isSubscribed = (key: string) => middleware.getSubscriptionCount(key) > 0;
      const state = listenerApi.getState();
      for (const reload of Object.values(RELOADERS)) {
        reload(state, isSubscribed, listenerApi.dispatch);
      }
    },
  });
}
