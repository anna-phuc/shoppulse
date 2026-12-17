'use client';

import { Alert, Button, Flex, Input, Segmented } from 'antd';
import { useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';

import { PageTitle } from '@/shared/PageTitle';

import { InventoryTable } from './InventoryTable';
import { isLowStock } from './productCache';
import {
  filterProducts,
  parseInventoryView,
  urlWithView,
  type InventoryView,
} from './productFilter';
import { useGetProductsQuery } from './productsApi';
import { useInventoryLowNotice } from './useInventoryLowNotice';

/** Cùng một object mỗi lần render để hook không đổi args. */
const ALL_PRODUCTS = {};

export function InventoryPage() {
  const searchParams = useSearchParams();
  const view = parseInventoryView(searchParams);
  const [query, setQuery] = useState('');
  const { data, isLoading, isFetching, isError, refetch } = useGetProductsQuery(ALL_PRODUCTS);
  useInventoryLowNotice();

  const products = useMemo(() => data ?? [], [data]);
  const lowCount = useMemo(() => products.filter(isLowStock).length, [products]);
  const visible = useMemo(() => filterProducts(products, { view, query }), [products, view, query]);

  // Tab nằm trên URL (F5, gửi link vẫn giữ), đổi bằng `replaceState` như màn Orders (D-046):
  // không thêm mục lịch sử, không điều hướng của Next.
  const changeView = (next: InventoryView) => {
    window.history.replaceState(null, '', urlWithView(window.location, next));
  };

  return (
    <>
      <PageTitle>Tồn kho</PageTitle>
      <Flex gap={12} wrap align="center" style={{ marginBottom: 16 }}>
        <Segmented<InventoryView>
          aria-label="Lọc sản phẩm"
          value={view}
          onChange={changeView}
          options={[
            { label: `Tất cả (${String(products.length)})`, value: 'all' },
            { label: `Sắp hết (${String(lowCount)})`, value: 'low' },
          ]}
        />
        <Input.Search
          allowClear
          aria-label="Tìm theo tên hoặc SKU"
          placeholder="Tìm theo tên hoặc SKU"
          style={{ maxWidth: 320 }}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
        />
      </Flex>
      {isError && !isFetching && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 16 }}
          title={
            data
              ? 'Không tải được dữ liệu mới, đang hiện dữ liệu cũ.'
              : 'Không tải được danh sách sản phẩm.'
          }
          action={
            <Button size="small" onClick={() => void refetch()}>
              Thử lại
            </Button>
          }
        />
      )}
      <InventoryTable
        products={visible}
        loading={isLoading || (isFetching && !data)}
        emptyText={
          query.trim() !== ''
            ? 'Không có sản phẩm nào khớp từ khoá'
            : view === 'low'
              ? 'Không có sản phẩm nào sắp hết'
              : 'Chưa có sản phẩm'
        }
      />
    </>
  );
}
