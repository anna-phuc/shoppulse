'use client';

import type { OrderSort, Paginated } from '@shoppulse/shared-types';
import { Button, Empty, Table, Typography, type TableColumnsType, type TableProps } from 'antd';
import type { SortOrder } from 'antd/es/table/interface';
import type { HTMLAttributes } from 'react';

import { formatVnd } from '@/shared/formatVnd';
import { RelativeTime } from '@/shared/RelativeTime';

import { DEFAULT_ORDER_FILTERS, hasActiveFilters, type OrderFilters } from './orderFilters';
import type { OrderRow } from './orderRows';
import { OrderStatusTag } from './OrderStatusTag';
import styles from './OrdersTable.module.css';

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

type SortField = 'total' | 'createdAt';

function sortOrderOf(sort: OrderSort, field: SortField): SortOrder {
  const [sortField, direction] = sort.split(':');
  if (sortField !== field) return null;
  return direction === 'asc' ? 'ascend' : 'descend';
}

const totalQuantity = (order: OrderRow) => order.items.reduce((sum, item) => sum + item.qty, 0);

/** Thuộc tính của `<tr>`: thêm `data-*` cho trạng thái dòng (CSS và test đọc). */
type RowProps = HTMLAttributes<HTMLElement> & Record<`data-${string}`, string | undefined>;

/** Đơn đổi trạng thái qua realtime, không còn khớp bộ lọc trạng thái đang chọn (vẫn giữ trong trang). */
function isStale(order: OrderRow, filters: OrderFilters): boolean {
  return Boolean(
    filters.status && filters.status.length > 0 && !filters.status.includes(order.status),
  );
}

type Props = {
  data: Paginated<OrderRow> | undefined;
  isFetching: boolean;
  /** Đơn mới vừa chèn qua realtime, đang được highlight. */
  highlightedIds?: ReadonlySet<string>;
  filters: OrderFilters;
  selectedIds: readonly string[];
  onSelect: (ids: string[]) => void;
  onPageChange: (page: number, pageSize: number) => void;
  onSortChange: (sort: OrderSort) => void;
  onOpen: (id: string) => void;
  onClear: () => void;
  onFirstPage: () => void;
};

/**
 * `data` là kết quả thành công gần nhất (không phải `currentData`): đổi trang hay bộ lọc thì
 * bảng giữ các dòng cũ + spinner cho tới khi có dữ liệu mới, không nháy trống.
 */
export function OrdersTable({
  data,
  isFetching,
  highlightedIds,
  filters,
  selectedIds,
  onSelect,
  onPageChange,
  onSortChange,
  onOpen,
  onClear,
  onFirstPage,
}: Props) {
  const columns: TableColumnsType<OrderRow> = [
    {
      title: 'Mã đơn',
      dataIndex: 'code',
      render: (code: string, order) => (
        <Typography.Link
          strong
          onClick={(event) => {
            event.stopPropagation();
            onOpen(order.id);
          }}
        >
          {code}
        </Typography.Link>
      ),
    },
    { title: 'Khách', dataIndex: 'customerName' },
    {
      title: 'Số lượng',
      key: 'quantity',
      align: 'right',
      render: (_, order) => totalQuantity(order),
    },
    {
      title: 'Tổng tiền',
      dataIndex: 'total',
      key: 'total',
      align: 'right',
      sorter: true,
      sortOrder: sortOrderOf(filters.sort, 'total'),
      render: (total: number) => formatVnd(total),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      render: (status: OrderRow['status'], order) => (
        <OrderStatusTag status={status} saving={order.saving} />
      ),
    },
    {
      title: 'Thời gian',
      dataIndex: 'createdAt',
      key: 'createdAt',
      sorter: true,
      sortOrder: sortOrderOf(filters.sort, 'createdAt'),
      render: (createdAt: string) => <RelativeTime iso={createdAt} />,
    },
  ];

  const handleChange: TableProps<OrderRow>['onChange'] = (pagination, _filters, sorter, extra) => {
    if (extra.action === 'sort') {
      const one = Array.isArray(sorter) ? sorter[0] : sorter;
      const field = one?.columnKey;
      if ((field === 'total' || field === 'createdAt') && one?.order) {
        onSortChange(`${field}:${one.order === 'ascend' ? 'asc' : 'desc'}`);
      } else {
        onSortChange(DEFAULT_ORDER_FILTERS.sort);
      }
      return;
    }
    if (extra.action === 'paginate') {
      onPageChange(pagination.current ?? 1, pagination.pageSize ?? filters.pageSize);
    }
  };

  const emptyText = isFetching ? (
    // Đang tải: chưa kết luận "không có đơn" (không chớp trạng thái rỗng).
    <div style={{ height: 120 }} />
  ) : data && data.total > 0 ? (
    <Empty description="Trang này không còn đơn nào.">
      <Button onClick={onFirstPage}>Về trang 1</Button>
    </Empty>
  ) : hasActiveFilters(filters) ? (
    <Empty description="Không có đơn nào khớp bộ lọc. Thử bỏ bớt điều kiện hoặc xoá lọc.">
      <Button type="primary" onClick={onClear}>
        Xoá lọc
      </Button>
    </Empty>
  ) : (
    <Empty description="Chưa có đơn hàng nào." />
  );

  return (
    <Table<OrderRow>
      rowKey="id"
      className={styles.table}
      columns={columns}
      dataSource={data?.items ?? []}
      loading={isFetching}
      // Bảng rộng hơn màn hình hẹp (375 px): chỉ khung bảng cuộn ngang, trang không tràn.
      scroll={{ x: 'max-content' }}
      locale={{ emptyText }}
      onChange={handleChange}
      rowSelection={{
        selectedRowKeys: [...selectedIds],
        onChange: (keys) => {
          onSelect(keys.map(String));
        },
      }}
      onRow={(order): RowProps => ({
        'data-highlighted': highlightedIds?.has(order.id) ? 'true' : undefined,
        'data-stale': isStale(order, filters) ? 'true' : undefined,
        onClick: (event) => {
          // Bấm ô chọn (checkbox) không mở Drawer.
          if (
            event.target instanceof Element &&
            event.target.closest('.ant-table-selection-column')
          )
            return;
          onOpen(order.id);
        },
        style: { cursor: 'pointer' },
      })}
      pagination={{
        current: filters.page,
        pageSize: filters.pageSize,
        total: data?.total ?? 0,
        showSizeChanger: true,
        pageSizeOptions: PAGE_SIZE_OPTIONS,
        showTotal: (total) => `${String(total)} đơn`,
      }}
    />
  );
}
