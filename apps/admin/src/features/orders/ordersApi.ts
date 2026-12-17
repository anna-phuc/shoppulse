import type {
  BulkStatusResponse,
  Order,
  OrderDetail,
  OrderListItem,
  OrderStatus,
  Paginated,
} from '@shoppulse/shared-types';

import { api } from '@/services/api';
import type { AppThunk } from '@/store';

import { orderFiltersToParams, type OrderFilters } from './orderFilters';
import { mergeOrderFields } from './orderRows';

export type UpdateOrderStatusArgs = { id: string; to: OrderStatus; version: number };
export type BulkUpdateStatusArgs = { items: { id: string; version: number }[]; to: OrderStatus };

export const ordersApi = api.injectEndpoints({
  endpoints: (build) => ({
    getOrders: build.query<Paginated<OrderListItem>, OrderFilters>({
      query: (filters) => ({
        url: '/orders',
        params: Object.fromEntries(orderFiltersToParams(filters)),
      }),
      providesTags: (result) => [
        ...(result?.items.map((order) => ({ type: 'Order' as const, id: order.id })) ?? []),
        { type: 'Order' as const, id: 'LIST' },
      ],
    }),

    getOrder: build.query<OrderDetail, string>({
      query: (id) => `/orders/${encodeURIComponent(id)}`,
      providesTags: (_result, _error, id) => [{ type: 'Order', id }],
    }),

    /** Chờ server trả về rồi mới cập nhật (optimistic để T12). */
    updateOrderStatus: build.mutation<Order, UpdateOrderStatusArgs>({
      query: ({ id, to, version }) => ({
        url: `/orders/${encodeURIComponent(id)}/status`,
        method: 'PATCH',
        body: { to, version },
      }),
      async onQueryStarted(_args, { dispatch, queryFulfilled }) {
        const { data: order } = await queryFulfilled.catch(() => ({ data: null }));
        if (order) dispatch(orderSaved(order));
      },
      invalidatesTags: (result) => (result ? [{ type: 'Order', id: 'LIST' }] : []),
    }),

    bulkUpdateStatus: build.mutation<BulkStatusResponse, BulkUpdateStatusArgs>({
      query: (body) => ({ url: '/orders/bulk-status', method: 'POST', body }),
      async onQueryStarted(_args, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled.catch(() => ({ data: null }));
        for (const result of data?.results ?? []) {
          if (result.ok) dispatch(orderSaved(result.order));
        }
      },
      invalidatesTags: (result) =>
        result?.results.some((r) => r.ok) ? [{ type: 'Order', id: 'LIST' }] : [],
    }),
  }),
});

/**
 * Ghi một đơn server vừa trả về vào cache chi tiết (giữ `customer`, vì PATCH chỉ trả `Order`) và
 * vào mọi trang danh sách đang có đơn đó (giữ `customerName`). Bỏ qua bản cũ hơn bản trong cache.
 * Không invalidate tag: chỉ đúng một đơn đổi, không tải lại cả bảng.
 */
export const orderSaved =
  (order: Order): AppThunk =>
  (dispatch, getState) => {
    dispatch(
      ordersApi.util.updateQueryData('getOrder', order.id, (draft) => {
        if (order.version >= draft.version) mergeOrderFields(draft, order);
      }),
    );
    for (const args of ordersApi.util.selectCachedArgsForQuery(getState(), 'getOrders')) {
      dispatch(
        ordersApi.util.updateQueryData('getOrders', args, (draft) => {
          const row = draft.items.find((item) => item.id === order.id);
          if (row && order.version >= row.version) mergeOrderFields(row, order);
        }),
      );
    }
  };

/**
 * Tải lại **một** đơn (sau 409): gọi lại `GET /orders/:id` rồi vá đơn đó trong các trang danh sách.
 * Lỗi tải lại được bỏ qua: Drawer tự hiện trạng thái lỗi của query.
 */
export const reloadOrder =
  (id: string): AppThunk<Promise<void>> =>
  async (dispatch) => {
    const request = dispatch(
      ordersApi.endpoints.getOrder.initiate(id, { forceRefetch: true, subscribe: false }),
    );
    const result = await request;
    if (result.data) dispatch(orderSaved(result.data));
  };

export const {
  useGetOrdersQuery,
  useGetOrderQuery,
  useUpdateOrderStatusMutation,
  useBulkUpdateStatusMutation,
} = ordersApi;
