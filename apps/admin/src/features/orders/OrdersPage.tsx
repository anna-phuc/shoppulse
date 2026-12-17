'use client';

import { Alert, Button } from 'antd';
import { useState } from 'react';

import { PageTitle } from '@/shared/PageTitle';

import { BulkActionBar } from './BulkActionBar';
import { OrderDrawer } from './OrderDrawer';
import { OrderFiltersBar } from './OrderFiltersBar';
import { orderFiltersToParams } from './orderFilters';
import { useGetOrdersQuery } from './ordersApi';
import { OrdersTable } from './OrdersTable';
import { useOrderFilters } from './useOrderFilters';

export function OrdersPage() {
  const { filters, openOrderId, setFilters, setPage, clearFilters, openOrder, closeOrder } =
    useOrderFilters();
  const { data, isFetching, isError, refetch } = useGetOrdersQuery(filters);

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
      <OrdersTable
        data={data}
        isFetching={isFetching}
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
      <OrderDrawer orderId={openOrderId} onClose={closeOrder} />
    </>
  );
}
