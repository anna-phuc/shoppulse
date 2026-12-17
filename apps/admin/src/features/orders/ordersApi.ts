import {
  orderSchema,
  type AckResult,
  type BulkStatusResponse,
  type Order,
  type OrderStatus,
  type Paginated,
} from '@shoppulse/shared-types';

import { api } from '@/services/api';
import { emitAck } from '@/socket/emitWithAck';
import type { AppThunk } from '@/store';

import {
  ackErrorToQueryError,
  conflictCurrent,
  isAckTimeout,
  readApiError,
  type ReadApiError,
} from './apiError';
import { orderFiltersToParams, type OrderFilters } from './orderFilters';
import { mergeOrderFields, type OrderDetailView, type OrderRow } from './orderRows';
import { applyToCachedOrder, revertCachedOrder, type OptimisticOp } from './optimisticStatus';

export type UpdateOrderStatusArgs = { id: string; to: OrderStatus; version: number };
export type BulkUpdateStatusArgs = { items: { id: string; version: number }[]; to: OrderStatus };

const statusUrl = (id: string) => `/orders/${encodeURIComponent(id)}/status`;

export const ordersApi = api.injectEndpoints({
  endpoints: (build) => ({
    getOrders: build.query<Paginated<OrderRow>, OrderFilters>({
      query: (filters) => ({
        url: '/orders',
        params: Object.fromEntries(orderFiltersToParams(filters)),
      }),
      providesTags: (result) => [
        ...(result?.items.map((order) => ({ type: 'Order' as const, id: order.id })) ?? []),
        { type: 'Order' as const, id: 'LIST' },
      ],
    }),

    getOrder: build.query<OrderDetailView, string>({
      query: (id) => `/orders/${encodeURIComponent(id)}`,
      providesTags: (_result, _error, id) => [{ type: 'Order', id }],
    }),

    /**
     * Đổi trạng thái optimistic (T12, D-054). Gửi `order:updateStatus` qua socket; client chưa
     * kết nối (`UNAVAILABLE`/`NOT_CONNECTED`: tin **chưa** gửi, D-050) → rơi về `PATCH` của T08.
     * Hết giờ ack thì **không** gửi lại: server có thể đã xử lý.
     *
     * Không invalidate `Order/LIST` (thay phần đó của D-048): dòng giữ nguyên chỗ như khi đổi qua
     * realtime (T11), và refetch không ghi đè bản optimistic của đơn khác đang chờ.
     */
    updateOrderStatus: build.mutation<Order, UpdateOrderStatusArgs>({
      async queryFn({ id, to, version }, queryApi, _extraOptions, baseQuery) {
        const ack = await queryApi.dispatch<Promise<AckResult<Order>>>(
          emitAck({ event: 'order:updateStatus', payload: { orderId: id, to, version } }),
        );
        if (ack.ok) return { data: ack.data };
        if (ack.error.code !== 'UNAVAILABLE' || ack.error.message !== 'NOT_CONNECTED') {
          return { error: ackErrorToQueryError(ack.error) };
        }
        const result = await baseQuery({
          url: statusUrl(id),
          method: 'PATCH',
          body: { to, version },
        });
        if (result.error) return { error: result.error };
        const order = orderSchema.safeParse(result.data);
        return order.success
          ? { data: order.data }
          : { error: { status: 'CUSTOM_ERROR', error: 'INVALID_RESPONSE', data: result.data } };
      },
      async onQueryStarted(args, { dispatch, queryFulfilled }) {
        const op: OptimisticOp = { id: args.id, to: args.to, version: args.version };
        const handle = dispatch(applyOptimisticStatus([op]));
        try {
          const { data } = await queryFulfilled;
          dispatch(orderSaved(data));
        } catch (rejection) {
          dispatch(optimisticFailed(handle, op, readRejection(rejection)));
        }
      },
    }),

    /** Bulk vẫn qua REST (một request, server chạy tuần tự từng đơn); optimistic từng đơn. */
    bulkUpdateStatus: build.mutation<BulkStatusResponse, BulkUpdateStatusArgs>({
      query: (body) => ({ url: '/orders/bulk-status', method: 'POST', body }),
      async onQueryStarted(args, { dispatch, queryFulfilled }) {
        const ops: OptimisticOp[] = args.items.map((item) => ({ ...item, to: args.to }));
        const handle = dispatch(applyOptimisticStatus(ops));
        let results: BulkStatusResponse['results'] = [];
        let requestError: ReadApiError = { status: undefined };
        try {
          results = (await queryFulfilled).data.results;
        } catch (rejection) {
          requestError = readRejection(rejection);
        }
        for (const op of ops) {
          const result = results.find((item) => item.id === op.id);
          if (result?.ok) dispatch(orderSaved(result.order));
          else {
            const error = result ? { status: undefined, ...result.error } : requestError;
            dispatch(optimisticFailed(handle, op, error));
          }
        }
      },
    }),
  }),
});

/** Lý do `queryFulfilled` bị từ chối (`{ error }` của RTK Query, hoặc lỗi lạ) → lỗi đã đọc. */
function readRejection(rejection: unknown): ReadApiError {
  const error =
    typeof rejection === 'object' && rejection !== null && 'error' in rejection
      ? rejection.error
      : rejection;
  return readApiError(error);
}

type PatchCollection = ReturnType<ReturnType<typeof ordersApi.util.updateQueryData>>;

/** Một entry cache đã bị vá optimistic. */
type PatchedEntry =
  | { endpoint: 'getOrders'; args: OrderFilters; patch: PatchCollection }
  | { endpoint: 'getOrder'; id: string; patch: PatchCollection };

/** Kết quả của `applyOptimisticStatus`. */
export type OptimisticHandle = {
  /** Trạng thái trước khi vá, theo id đơn. */
  previous: ReadonlyMap<string, OrderStatus>;
  /**
   * Các entry đã bị vá. Chỉ dùng để biết hoàn tác ở đâu; không gọi `patch.undo()`, vì
   * `inversePatches` trỏ theo chỉ số mảng và `undo({ ifUnchanged })` bỏ qua cả entry (D-054).
   */
  entries: readonly PatchedEntry[];
};

/**
 * Vá optimistic mọi bản cache của các đơn: mọi trang `getOrders` đang cache và chi tiết
 * `getOrder`. Bản cache không đúng version người dùng đã thấy thì không vá.
 */
export const applyOptimisticStatus =
  (ops: readonly OptimisticOp[]): AppThunk<OptimisticHandle> =>
  (dispatch, getState) => {
    const previous = new Map<string, OrderStatus>();
    const entries: PatchedEntry[] = [];
    const remember = (id: string, status: OrderStatus | null) => {
      if (status !== null && !previous.has(id)) previous.set(id, status);
    };
    for (const args of ordersApi.util.selectCachedArgsForQuery(getState(), 'getOrders')) {
      const patch = dispatch(
        ordersApi.util.updateQueryData('getOrders', args, (draft) => {
          for (const op of ops) {
            const row = draft.items.find((item) => item.id === op.id);
            if (row) remember(op.id, applyToCachedOrder(row, op));
          }
        }),
      );
      if (patch.patches.length > 0) entries.push({ endpoint: 'getOrders', args, patch });
    }
    for (const op of ops) {
      const patch = dispatch(
        ordersApi.util.updateQueryData('getOrder', op.id, (draft) => {
          remember(op.id, applyToCachedOrder(draft, op));
        }),
      );
      if (patch.patches.length > 0) entries.push({ endpoint: 'getOrder', id: op.id, patch });
    }
    return { previous, entries };
  };

/** Hoàn tác optimistic của một đơn **theo id**, trên các entry đã vá (D-054). */
export const revertOptimisticStatus =
  (handle: OptimisticHandle, op: OptimisticOp): AppThunk =>
  (dispatch) => {
    const previous = handle.previous.get(op.id);
    if (previous === undefined) return;
    for (const entry of handle.entries) {
      if (entry.endpoint === 'getOrders') {
        dispatch(
          ordersApi.util.updateQueryData('getOrders', entry.args, (draft) => {
            const row = draft.items.find((item) => item.id === op.id);
            if (row) revertCachedOrder(row, op, previous);
          }),
        );
      } else if (entry.id === op.id) {
        dispatch(
          ordersApi.util.updateQueryData('getOrder', entry.id, (draft) => {
            revertCachedOrder(draft, op, previous);
          }),
        );
      }
    }
  };

/**
 * Server từ chối hoặc không trả lời: hoàn tác theo id, rồi
 * - `CONFLICT` có `details.current` → ghi bản đó ngay (cùng tick, sau hoàn tác); thiếu → tải lại;
 * - hết giờ ack → tải lại đơn: server có thể đã đổi mà `order:updated` của chính lần này đã bị bỏ
 *   qua vì trùng version tạm.
 */
export const optimisticFailed =
  (handle: OptimisticHandle, op: OptimisticOp, error: ReadApiError): AppThunk =>
  (dispatch) => {
    dispatch(revertOptimisticStatus(handle, op));
    if (error.code === 'CONFLICT') {
      const current = conflictCurrent(error.details);
      if (current) dispatch(orderSaved(current));
      else void dispatch(reloadOrder(op.id));
    } else if (isAckTimeout(error)) {
      void dispatch(reloadOrder(op.id));
    }
  };

/**
 * Ghi một đơn server vừa trả về vào cache chi tiết (giữ `customer`, vì PATCH/ack chỉ trả `Order`)
 * và vào mọi trang danh sách đang có đơn đó (giữ `customerName`), bỏ cờ `saving`. Bản cũ hơn bản
 * trong cache thì không gộp (vẫn bỏ cờ). Không invalidate tag: chỉ đúng một đơn đổi.
 */
export const orderSaved =
  (order: Order): AppThunk =>
  (dispatch, getState) => {
    dispatch(
      ordersApi.util.updateQueryData('getOrder', order.id, (draft) => {
        if (order.version >= draft.version) mergeOrderFields(draft, order);
        delete draft.saving;
      }),
    );
    for (const args of ordersApi.util.selectCachedArgsForQuery(getState(), 'getOrders')) {
      dispatch(
        ordersApi.util.updateQueryData('getOrders', args, (draft) => {
          const row = draft.items.find((item) => item.id === order.id);
          if (!row) return;
          if (order.version >= row.version) mergeOrderFields(row, order);
          delete row.saving;
        }),
      );
    }
  };

/**
 * Tải lại **một** đơn: gọi lại `GET /orders/:id` rồi vá đơn đó trong các trang danh sách.
 * Lỗi tải lại được nuốt (không có thông báo thứ hai): Drawer tự hiện trạng thái lỗi của query.
 */
export const reloadOrder =
  (id: string): AppThunk<Promise<void>> =>
  async (dispatch) => {
    try {
      const result = await dispatch(
        ordersApi.endpoints.getOrder.initiate(id, { forceRefetch: true, subscribe: false }),
      );
      if (result.data) dispatch(orderSaved(result.data));
    } catch {
      // Dữ liệu cũ vẫn trong cache; không có gì để làm thêm.
    }
  };

export const {
  useGetOrdersQuery,
  useGetOrderQuery,
  useUpdateOrderStatusMutation,
  useBulkUpdateStatusMutation,
} = ordersApi;
