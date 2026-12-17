'use client';

import { skipToken } from '@reduxjs/toolkit/query';
import type { OrderItem } from '@shoppulse/shared-types';
import { Button, Descriptions, Drawer, Flex, Result, Skeleton, Table, Typography } from 'antd';
import { MessageOutlined } from '@ant-design/icons';
import Link from 'next/link';

import { formatVnd } from '@/shared/formatVnd';
import { formatDateTime } from '@/shared/RelativeTime';

import { readApiError } from './apiError';
import { OrderActions } from './OrderActions';
import { useGetOrderQuery } from './ordersApi';
import { OrderStatusSteps } from './OrderStatusSteps';
import { OrderStatusTag } from './OrderStatusTag';

type ItemRow = OrderItem & { key: string };

const itemColumns = [
  { title: 'Sản phẩm', dataIndex: 'name' },
  { title: 'SL', dataIndex: 'qty', align: 'right' as const },
  {
    title: 'Đơn giá',
    dataIndex: 'price',
    align: 'right' as const,
    render: (v: number) => formatVnd(v),
  },
  {
    title: 'Thành tiền',
    key: 'amount',
    align: 'right' as const,
    render: (_: unknown, item: ItemRow) => formatVnd(item.price * item.qty),
  },
];

/** Chi tiết đơn, mở bằng `?order=<id>` (F5 / gửi link vẫn mở đúng đơn). */
export function OrderDrawer({ orderId, onClose }: { orderId: string | null; onClose: () => void }) {
  // `currentData`: đổi sang đơn khác thì không hiện tạm chi tiết của đơn trước.
  const { currentData: order, error, isFetching, refetch } = useGetOrderQuery(orderId ?? skipToken);

  let body;
  if (order) {
    const rows: ItemRow[] = order.items.map((item, index) => ({
      ...item,
      key: `${item.productId}-${String(index)}`,
    }));
    body = (
      <Flex vertical gap={24}>
        <OrderStatusSteps order={order} />
        <Descriptions
          column={1}
          size="small"
          items={[
            {
              key: 'status',
              label: 'Trạng thái',
              children: <OrderStatusTag status={order.status} saving={order.saving} />,
            },
            { key: 'createdAt', label: 'Đặt lúc', children: formatDateTime(order.createdAt) },
            { key: 'name', label: 'Khách hàng', children: order.customer.name },
            { key: 'email', label: 'Email', children: order.customer.email },
            { key: 'phone', label: 'Điện thoại', children: order.customer.phone },
          ]}
        />
        <Table<ItemRow>
          size="small"
          pagination={false}
          columns={itemColumns}
          dataSource={rows}
          summary={() => (
            <Table.Summary.Row>
              <Table.Summary.Cell index={0} colSpan={3}>
                <Typography.Text strong>Tổng cộng</Typography.Text>
              </Table.Summary.Cell>
              <Table.Summary.Cell index={1} align="right">
                <Typography.Text strong>{formatVnd(order.total)}</Typography.Text>
              </Table.Summary.Cell>
            </Table.Summary.Row>
          )}
        />
      </Flex>
    );
  } else if (error && !isFetching) {
    const notFound = readApiError(error).status === 404;
    body = (
      <Result
        status={notFound ? '404' : 'error'}
        title={notFound ? 'Không tìm thấy đơn hàng' : 'Không tải được đơn hàng'}
        extra={notFound ? null : <Button onClick={() => void refetch()}>Thử lại</Button>}
      />
    );
  } else {
    body = <Skeleton active paragraph={{ rows: 8 }} />;
  }

  return (
    <Drawer
      open={orderId !== null}
      onClose={onClose}
      size={640}
      title={order ? `Đơn ${order.code}` : 'Chi tiết đơn hàng'}
      footer={
        order ? (
          <Flex justify="space-between" gap={8} wrap>
            <OrderActions order={order} />
            <Link href={`/admin/inbox?customer=${encodeURIComponent(order.customerId)}`}>
              <Button icon={<MessageOutlined />}>Chat với khách</Button>
            </Link>
          </Flex>
        ) : null
      }
    >
      {body}
    </Drawer>
  );
}
