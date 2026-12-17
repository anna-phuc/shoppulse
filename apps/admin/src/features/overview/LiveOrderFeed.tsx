'use client';

import type { OrderListItem } from '@shoppulse/shared-types';
import { Card, Empty, Skeleton, Typography } from 'antd';
import Link from 'next/link';
import { memo } from 'react';

import { useHighlightedOrders } from '@/features/orders/useHighlightedOrders';
import { formatVnd } from '@/shared/formatVnd';
import { RelativeTime } from '@/shared/RelativeTime';

import { BlockError } from './BlockError';
import styles from './LiveOrderFeed.module.css';
import { RECENT_ORDERS_LIMIT, useRecentOrders } from './recentOrders';

/** Link mở Drawer của đơn trên màn Orders (D-046: `?order=<id>`). */
export function orderHref(id: string): string {
  return `/admin/orders?order=${encodeURIComponent(id)}`;
}

const FeedItem = memo(function FeedItem({
  order,
  highlighted,
}: {
  order: OrderListItem;
  highlighted: boolean;
}) {
  return (
    <li
      className={styles.item}
      data-order-id={order.id}
      data-highlighted={highlighted || undefined}
    >
      <Link href={orderHref(order.id)} className={styles.link}>
        <div className={styles.row}>
          <Typography.Text strong>{order.code}</Typography.Text>
          <Typography.Text strong className={styles.amount}>
            {formatVnd(order.total)}
          </Typography.Text>
        </div>
        <div className={styles.row}>
          <Typography.Text type="secondary" className={styles.customer}>
            {order.customerName || '—'}
          </Typography.Text>
          <Typography.Text type="secondary" className={styles.time}>
            <RelativeTime iso={order.createdAt} />
          </Typography.Text>
        </div>
      </Link>
    </li>
  );
});

const TITLE = 'Đơn mới nhất';

/**
 * Live feed 10 đơn mới nhất. Dữ liệu là entry `getOrders` mà listener orders vá theo
 * `order:created` (D-055); đơn mới highlight 2 giây theo `newOrders.highlightUntil` (D-053).
 * Dùng `<ol>` thay `List` của AntD (deprecated từ 6.6, D-055).
 */
export function LiveOrderFeed() {
  const { data, isError, isFetching, refetch } = useRecentOrders();
  const highlighted = useHighlightedOrders();

  let body;
  if (data) {
    body =
      data.items.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có đơn nào" />
      ) : (
        <ol className={styles.feed} aria-label={TITLE}>
          {data.items.slice(0, RECENT_ORDERS_LIMIT).map((order) => (
            <FeedItem key={order.id} order={order} highlighted={highlighted.has(order.id)} />
          ))}
        </ol>
      );
  } else if (isError) {
    body = (
      <BlockError
        message="Không tải được đơn mới nhất."
        onRetry={() => void refetch()}
        retrying={isFetching}
      />
    );
  } else {
    body = <Skeleton active title={false} paragraph={{ rows: 8 }} />;
  }

  return (
    <Card
      title={TITLE}
      extra={<Link href="/admin/orders">Xem tất cả</Link>}
      data-block="live-feed"
      styles={{ body: { paddingBlock: 8 } }}
    >
      {body}
    </Card>
  );
}
