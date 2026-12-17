'use client';

import type { OrderStatus } from '@shoppulse/shared-types';
import { Tag } from 'antd';

import { ORDER_STATUS_COLOR, ORDER_STATUS_LABEL } from './orderStatus';

export function StatusTag({ status }: { status: OrderStatus }) {
  return <Tag color={ORDER_STATUS_COLOR[status]}>{ORDER_STATUS_LABEL[status]}</Tag>;
}
