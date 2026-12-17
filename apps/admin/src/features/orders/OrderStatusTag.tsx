'use client';

import type { OrderStatus } from '@shoppulse/shared-types';
import { LoadingOutlined } from '@ant-design/icons';
import { Flex } from 'antd';

import { StatusTag } from '@/shared/StatusTag';

/** Tag trạng thái của màn Orders; `saving` (đang chờ server, T12) → thêm spinner nhỏ. */
export function OrderStatusTag({ status, saving }: { status: OrderStatus; saving?: boolean }) {
  if (!saving) return <StatusTag status={status} />;
  return (
    <Flex component="span" align="center" gap={4} style={{ display: 'inline-flex' }}>
      <StatusTag status={status} />
      <LoadingOutlined spin role="img" aria-label="Đang cập nhật" />
    </Flex>
  );
}
