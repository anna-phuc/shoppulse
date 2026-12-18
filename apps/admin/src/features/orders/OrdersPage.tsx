'use client';

import { Alert, Button } from 'antd';
import { useEffect, useState } from 'react';

import { RenderCounter } from '@/features/perf/RenderCounter';
import { PageTitle } from '@/shared/PageTitle';
import { useAppDispatch } from '@/store/hooks';

import { BulkActionBar } from './BulkActionBar';
import { NewOrdersBanner } from './NewOrdersBanner';
import { ordersViewChanged } from './newOrdersSlice';
import { OrderDrawer } from './OrderDrawer';
import { OrderFiltersBar } from './OrderFiltersBar';
import { orderFiltersToParams } from './orderFilters';
import { ordersApi, useGetOrdersQuery } from './ordersApi';
import { OrdersTable } from './OrdersTable';
import { useHighlightedOrders } from './useHighlightedOrders';
import { useOrderFilters } from './useOrderFilters';

export function OrdersPage() {
  const {
    filters,
    openOrderId,
    setFilters,
    setPage,
    clearFilters,
    showNewest,
    openOrder,
    closeOrder,
  } = useOrderFilters();
  const { data, isFetching, isError, refetch } = useGetOrdersQuery(filters);
  const dispatch = useAppDispatch();
  const highlightedIds = useHighlightedOrders();

  // Báo bảng đang xem cho banner đơn mới (đếm đơn bảng này không hiện được; về trang 1 không lọc
  // thì về 0). Rời màn Orders → không còn bảng nào.
  useEffect(() => {
    dispatch(ordersViewChanged(filters));
    return () => {
      dispatch(ordersViewChanged(null));
    };
  }, [dispatch, filters]);

  // Lựa chọn gắn với đúng trang/bộ lọc đang xem: đổi trang hay bộ lọc là bỏ chọn.
  const viewKey = orderFiltersToParams(filters).toString();
  const [selection, setSelection] = useState<{ viewKey: string; ids: string[] }>({
    viewKey,
    ids: [],
  });
  if (selection.viewKey !== viewKey) {
    // Xoá hẳn (không chỉ ẩn), để quay lại trang/bộ lọc cũ không hiện lại lựa chọn cũ.
    setSelection({ viewKey, ids: [] });
  }
  const selectedIds = selection.viewKey === viewKey ? selection.ids : [];
  const selectedRows = (data?.items ?? []).filter((order) => selectedIds.includes(order.id));

  return (
    <>
      <PageTitle>Đơn hàng</PageTitle>
      <OrderFiltersBar filters={filters} onChange={setFilters} onClear={clearFilters} />
      <NewOrdersBanner
        onView={() => {
          const newest = showNewest();
          // Tải lại đúng bảng đó (kể cả khi còn cache cũ); hook sẽ dùng chung request này.
          void dispatch(
            ordersApi.endpoints.getOrders.initiate(newest, {
              forceRefetch: true,
              subscribe: false,
            }),
          );
        }}
      />
      {isError && !isFetching && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 16 }}
          title={
            data
              ? 'Không tải được dữ liệu mới, đang hiện dữ liệu cũ.'
              : 'Không tải được danh sách đơn.'
          }
          action={
            <Button size="small" onClick={() => void refetch()}>
              Thử lại
            </Button>
          }
        />
      )}
      <BulkActionBar
        selected={selectedRows}
        onDone={() => {
          setSelection({ viewKey, ids: [] });
        }}
      />
      {/* Đếm render khi burst (T21): chỉ bảng, không gồm Drawer và thanh lọc. */}
      <RenderCounter id="orders-table">
        <OrdersTable
          data={data}
          isFetching={isFetching}
          highlightedIds={highlightedIds}
          filters={filters}
          selectedIds={selectedIds}
          onSelect={(ids) => {
            setSelection({ viewKey, ids });
          }}
          onPageChange={setPage}
          onSortChange={(sort) => {
            setFilters({ sort });
          }}
          onOpen={openOrder}
          onClear={clearFilters}
          onFirstPage={() => {
            setPage(1, filters.pageSize);
          }}
        />
      </RenderCounter>
      <OrderDrawer orderId={openOrderId} onClose={closeOrder} />
    </>
  );
}
