import type { Product, ProductsResponse } from '@shoppulse/shared-types';

import { api } from '@/services/api';

/** `{}`: mọi sản phẩm (màn Inventory). `{ lowStock: true }`: chỉ sản phẩm sắp hết (panel Overview). */
export type ProductsArgs = { lowStock?: boolean };

export type UpdateProductThresholdArgs = { id: string; lowStockThreshold: number };

/** Danh sách đầy đủ. Không invalidate khi có sự kiện hay mutation: socket vá trực tiếp (D-056). */
export const PRODUCT_LIST_TAG = { type: 'Product', id: 'LIST' } as const;
/** Danh sách sắp hết: invalidate khi tập sản phẩm sắp hết có thể đổi. */
export const LOW_STOCK_TAG = { type: 'Product', id: 'LOW_STOCK' } as const;

export const productsApi = api.injectEndpoints({
  endpoints: (build) => ({
    /**
     * Nguồn dữ liệu sản phẩm duy nhất của Admin (Inventory và panel "Sắp hết hàng" của Overview).
     * Không gắn tag theo id: chỉ có hai loại danh sách, invalidate theo loại.
     */
    getProducts: build.query<Product[], ProductsArgs>({
      query: ({ lowStock }) => ({
        url: '/products',
        params: lowStock ? { lowStock: 'true' } : undefined,
      }),
      transformResponse: (response: ProductsResponse) => response.items,
      providesTags: (_result, _error, args) => [args.lowStock ? LOW_STOCK_TAG : PRODUCT_LIST_TAG],
    }),

    /**
     * Sửa ngưỡng, cập nhật lạc quan.
     * - Bắt đầu: đặt ngưỡng mới cho sản phẩm trong mọi entry `getProducts`.
     * - Thành công: không ghi gì từ response. Server lưu đúng ngưỡng đã gửi, còn `stock` trong
     *   response không có thứ tự so với luồng socket nên không được ghi đè cache (D-056); tồn kho
     *   mới tới qua `product:updated` của chính lần sửa này. Invalidate `LOW_STOCK` vì sản phẩm có
     *   thể vào/ra danh sách sắp hết.
     * - Lỗi: hoàn tác **có điều kiện**, chỉ khi entry vẫn giữ giá trị lạc quan. Một
     *   `product:updated` tới trong lúc chờ đã ghi giá trị mới hơn thì giữ nguyên (khác
     *   `patchResult.undo()`).
     */
    updateProductThreshold: build.mutation<Product, UpdateProductThresholdArgs>({
      query: ({ id, lowStockThreshold }) => ({
        url: `/products/${encodeURIComponent(id)}`,
        method: 'PATCH',
        body: { lowStockThreshold },
      }),
      async onQueryStarted({ id, lowStockThreshold }, lifecycle) {
        const { dispatch, queryFulfilled } = lifecycle;
        const cachedArgs = () =>
          productsApi.util.selectCachedArgsForQuery(lifecycle.getState(), 'getProducts');
        const previous = new Map<string, number>();
        for (const args of cachedArgs()) {
          dispatch(
            productsApi.util.updateQueryData('getProducts', args, (draft) => {
              const product = draft.find((item) => item.id === id);
              if (!product) return;
              previous.set(JSON.stringify(args), product.lowStockThreshold);
              product.lowStockThreshold = lowStockThreshold;
            }),
          );
        }
        try {
          await queryFulfilled;
        } catch {
          for (const args of cachedArgs()) {
            const before = previous.get(JSON.stringify(args));
            if (before === undefined) continue;
            dispatch(
              productsApi.util.updateQueryData('getProducts', args, (draft) => {
                const product = draft.find((item) => item.id === id);
                if (product && product.lowStockThreshold === lowStockThreshold) {
                  product.lowStockThreshold = before;
                }
              }),
            );
          }
        }
      },
      invalidatesTags: (result) => (result ? [LOW_STOCK_TAG] : []),
    }),
  }),
});

export const { useGetProductsQuery, useUpdateProductThresholdMutation } = productsApi;
