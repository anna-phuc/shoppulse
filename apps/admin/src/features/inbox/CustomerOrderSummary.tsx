'use client';

import { Alert, Button, Descriptions, Empty, Skeleton } from 'antd';
import Link from 'next/link';
import { useMemo } from 'react';

import { DEFAULT_ORDER_FILTERS, type OrderFilters } from '@/features/orders/orderFilters';
import { useGetOrdersQuery } from '@/features/orders/ordersApi';
import { formatVnd } from '@/shared/formatVnd';
import { formatDateTime } from '@/shared/RelativeTime';
import { StatusTag } from '@/shared/StatusTag';

import styles from './Inbox.module.css';

/** Số đơn mỗi trang cho cột tóm tắt (Q3): chỉ dùng đơn đầu tiên, `total` cho biết khách có bao nhiêu đơn. */
export const SUMMARY_PAGE_SIZE = 10;

/** Tham số `GET /orders` của cột tóm tắt: bộ lọc `customerId` thật (D-111), mới nhất trước. */
export function summaryFilters(customerId: string): OrderFilters {
  return { ...DEFAULT_ORDER_FILTERS, customerId, pageSize: SUMMARY_PAGE_SIZE };
}

/**
 * Cột tóm tắt (từ 1280 px, D-057): đơn mới nhất của khách đang chat. Dùng chung cache `getOrders`
 * của màn Orders; listener T11 chèn `order:created` của đúng khách này vào entry (`acceptsNewOrder`
 * so `customerId`) và cập nhật `order:updated`, nên cột tự đổi mà không cần code realtime riêng.
 * Không lọc phía client.
 */
export function CustomerOrderSummary({ customerId }: { customerId: string }) {
  const filters = useMemo(() => summaryFilters(customerId), [customerId]);
  const { data, isLoading, isError, refetch } = useGetOrdersQuery(filters);
  const latest = data?.items[0];

  let body;
  if (isLoading) {
    body = <Skeleton active paragraph={{ rows: 3 }} title={false} />;
  } else if (isError && !data) {
    body = (
      <Alert
        type="error"
        title="Không tải được đơn của khách"
        action={
          <Button size="small" onClick={() => void refetch()}>
            Thử lại
          </Button>
        }
      />
    );
  } else if (!latest) {
    body = <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Khách chưa có đơn nào" />;
  } else {
    body = (
      <>
        <Descriptions
          column={1}
          size="small"
          items={[
            { key: 'code', label: 'Mã đơn', children: latest.code },
            { key: 'status', label: 'Trạng thái', children: <StatusTag status={latest.status} /> },
            { key: 'total', label: 'Tổng tiền', children: formatVnd(latest.total) },
            { key: 'createdAt', label: 'Đặt lúc', children: formatDateTime(latest.createdAt) },
          ]}
        />
        <p className={styles.summaryFooter}>
          {data.total > 1 ? `Khách có ${String(data.total)} đơn. ` : null}
          <Link href={`/admin/orders?order=${encodeURIComponent(latest.id)}`}>
            Xem chi tiết đơn
          </Link>
        </p>
      </>
    );
  }

  return (
    <aside className={styles.summary} aria-label="Tóm tắt đơn của khách">
      <h3 className={styles.summaryTitle}>Đơn gần nhất</h3>
      {body}
    </aside>
  );
}
