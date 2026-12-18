'use client';

import Chip from '@mui/material/Chip';
import type { OrderStatus } from '@shoppulse/shared-types';

import { useT } from '@/contexts/LocaleContext';

import { STATUS_META } from './statusMeta';

/** Trạng thái đơn: màu + icon + chữ (không chỉ màu). `data-status` để test và CSS bám vào. */
export function StatusChip({ status }: { status: OrderStatus }) {
  const t = useT();
  const meta = STATUS_META[status];
  return (
    <Chip
      size="small"
      color={meta.color}
      icon={meta.icon}
      label={t(meta.label)}
      data-status={status}
      sx={{ flexShrink: 0 }}
    />
  );
}
