'use client';

import type { Product } from '@shoppulse/shared-types';
import { Card, Empty, Progress, Skeleton, Typography } from 'antd';
import Link from 'next/link';
import { memo, useMemo } from 'react';

import { isLowStock } from '@/features/inventory/productCache';
import { useGetProductsQuery, type ProductsArgs } from '@/features/inventory/productsApi';

import { BlockError } from './BlockError';
import styles from './LowStockPanel.module.css';

/** Hằng số cấp module: object args ổn định thì cache key và subscription không đổi mỗi render. */
const LOW_STOCK_ARGS: ProductsArgs = { lowStock: true };

/** Màn Inventory mở sẵn tab "Sắp hết" (tham số `view` của T14, D-056). */
export const LOW_STOCK_HREF = '/admin/inventory?view=low';

const TITLE = 'Sắp hết hàng';

const LowStockItem = memo(function LowStockItem({ product }: { product: Product }) {
  const { stock, lowStockThreshold } = product;
  const percent = Math.min(100, Math.round((stock / lowStockThreshold) * 100));
  return (
    <li className={styles.item} data-product-id={product.id}>
      <div className={styles.row}>
        <Typography.Text strong className={styles.name}>
          {product.name}
        </Typography.Text>
        <Typography.Text className={styles.count}>
          {stock}/{lowStockThreshold}
        </Typography.Text>
      </div>
      <Progress
        percent={percent}
        status="exception"
        showInfo={false}
        size="small"
        aria-label={`Tồn kho ${String(stock)}, ngưỡng ${String(lowStockThreshold)}`}
      />
    </li>
  );
});

/**
 * Panel sản phẩm dưới ngưỡng. Dùng entry `getProducts({ lowStock: true })` của T14 (D-056): listener
 * inventory đã trừ `stock` theo `order:created` và invalidate `LOW_STOCK` khi tập sản phẩm sắp hết
 * có thể đổi (`inventory:low`, `product:updated`, sửa ngưỡng). Lọc lại bằng `isLowStock` để sản phẩm
 * vừa được nạp kho biến mất ngay, không chờ response tải lại.
 */
export function LowStockPanel() {
  const { data, isError, isFetching, refetch } = useGetProductsQuery(LOW_STOCK_ARGS);
  const products = useMemo(() => data?.filter(isLowStock), [data]);

  let body;
  if (products) {
    body =
      products.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="Không có sản phẩm nào dưới ngưỡng"
        />
      ) : (
        <ul className={styles.list} aria-label={TITLE}>
          {products.map((product) => (
            <LowStockItem key={product.id} product={product} />
          ))}
        </ul>
      );
  } else if (isError) {
    body = (
      <BlockError
        message="Không tải được danh sách sắp hết hàng."
        onRetry={() => void refetch()}
        retrying={isFetching}
      />
    );
  } else {
    body = <Skeleton active title={false} paragraph={{ rows: 4 }} />;
  }

  return (
    <Card
      title={products && products.length > 0 ? `${TITLE} (${String(products.length)})` : TITLE}
      extra={<Link href={LOW_STOCK_HREF}>Xem tất cả</Link>}
      data-block="low-stock"
    >
      {body}
    </Card>
  );
}
