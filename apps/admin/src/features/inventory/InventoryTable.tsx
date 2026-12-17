'use client';

import type { Product } from '@shoppulse/shared-types';
import { Empty, Table, Tag, type TableColumnsType } from 'antd';

import { formatVnd } from '@/shared/formatVnd';

import { isLowStock } from './productCache';
import { StockProgress } from './StockProgress';
import { ThresholdCell } from './ThresholdCell';

const columns: TableColumnsType<Product> = [
  { title: 'SKU', dataIndex: 'sku', key: 'sku', width: 120 },
  { title: 'Tên', dataIndex: 'name', key: 'name' },
  {
    title: 'Giá',
    dataIndex: 'price',
    key: 'price',
    align: 'right',
    width: 140,
    render: (price: number) => formatVnd(price),
  },
  {
    title: 'Tồn kho',
    key: 'stock',
    width: 220,
    render: (_value, product) => <StockProgress product={product} />,
  },
  {
    title: 'Ngưỡng',
    key: 'threshold',
    width: 140,
    render: (_value, product) => <ThresholdCell product={product} />,
  },
  {
    title: 'Trạng thái',
    key: 'status',
    width: 120,
    render: (_value, product) => (isLowStock(product) ? <Tag color="orange">Sắp hết</Tag> : null),
  },
];

/**
 * Bảng sản phẩm. Giữ thứ tự server trả về, không tự sắp lại khi tồn kho đổi theo realtime để dòng
 * không nhảy dưới con trỏ hay dưới ô đang sửa (D-056).
 */
export function InventoryTable({
  products,
  loading,
  emptyText,
}: {
  products: Product[];
  loading: boolean;
  emptyText: string;
}) {
  return (
    <Table<Product>
      rowKey="id"
      size="middle"
      columns={columns}
      dataSource={products}
      loading={loading}
      pagination={false}
      scroll={{ x: 860 }}
      locale={{ emptyText: <Empty description={emptyText} /> }}
    />
  );
}
