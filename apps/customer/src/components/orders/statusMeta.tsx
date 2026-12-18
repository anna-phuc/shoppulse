import CancelOutlined from '@mui/icons-material/CancelOutlined';
import HourglassEmpty from '@mui/icons-material/HourglassEmpty';
import Inventory2Outlined from '@mui/icons-material/Inventory2Outlined';
import LocalShippingOutlined from '@mui/icons-material/LocalShippingOutlined';
import TaskAlt from '@mui/icons-material/TaskAlt';
import ThumbUpOutlined from '@mui/icons-material/ThumbUpOutlined';
import type { OrderGroup, OrderStatus } from '@shoppulse/shared-types';
import type { ReactElement } from 'react';

import type { MessageKey } from '@/i18n/messages';

export type ChipColor = 'default' | 'info' | 'secondary' | 'warning' | 'success' | 'error';

type StatusMeta = { label: MessageKey; color: ChipColor; icon: ReactElement };

/** Nhãn, màu và icon của từng trạng thái: trạng thái luôn có chữ + icon, không chỉ màu (SPEC Accessibility). */
export const STATUS_META: Readonly<Record<OrderStatus, StatusMeta>> = {
  pending: { label: 'orders.status.pending', color: 'default', icon: <HourglassEmpty /> },
  confirmed: { label: 'orders.status.confirmed', color: 'info', icon: <ThumbUpOutlined /> },
  packing: { label: 'orders.status.packing', color: 'secondary', icon: <Inventory2Outlined /> },
  shipping: { label: 'orders.status.shipping', color: 'warning', icon: <LocalShippingOutlined /> },
  delivered: { label: 'orders.status.delivered', color: 'success', icon: <TaskAlt /> },
  cancelled: { label: 'orders.status.cancelled', color: 'error', icon: <CancelOutlined /> },
};

export const GROUP_TAB_LABEL: Readonly<Record<OrderGroup, MessageKey>> = {
  processing: 'orders.tab.processing',
  delivered: 'orders.tab.delivered',
  cancelled: 'orders.tab.cancelled',
};

export const GROUP_EMPTY_TEXT: Readonly<Record<OrderGroup, MessageKey>> = {
  processing: 'orders.empty.processing',
  delivered: 'orders.empty.delivered',
  cancelled: 'orders.empty.cancelled',
};

/** Các bước của Stepper theo thứ tự luồng thường (SPEC "Trạng thái đơn hàng"). */
export const FLOW_STEPS = ['pending', 'confirmed', 'packing', 'shipping', 'delivered'] as const;

export const STEP_LABEL: Readonly<Record<OrderStatus, MessageKey>> = {
  pending: 'orders.step.placed',
  confirmed: 'orders.step.confirmed',
  packing: 'orders.step.packing',
  shipping: 'orders.step.shipping',
  delivered: 'orders.step.delivered',
  cancelled: 'orders.step.cancelled',
};
