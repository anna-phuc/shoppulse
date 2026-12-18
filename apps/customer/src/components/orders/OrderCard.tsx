'use client';

import Card from '@mui/material/Card';
import CardActionArea from '@mui/material/CardActionArea';
import CardContent from '@mui/material/CardContent';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Order } from '@shoppulse/shared-types';
import Link from 'next/link';

import { useT } from '@/contexts/LocaleContext';

import { itemCount, useOrderFormat } from './orderFormat';
import { StatusChip } from './StatusChip';

/** Một đơn trong danh sách: mã, ngày, số sản phẩm, tổng tiền, trạng thái; bấm để xem chi tiết. */
export function OrderCard({ order }: { order: Order }) {
  const t = useT();
  const format = useOrderFormat();
  const count = itemCount(order);
  return (
    <Card data-order-id={order.id}>
      <CardActionArea component={Link} href={`/orders/${encodeURIComponent(order.id)}`}>
        <CardContent>
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}
          >
            <Typography component="h2" variant="subtitle1" sx={{ fontWeight: 700 }}>
              {t('orders.code', { code: order.code })}
            </Typography>
            <StatusChip status={order.status} />
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {t('orders.placedAt', { date: format.dateTime(order.createdAt) })}
          </Typography>
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{
              mt: 1,
              justifyContent: 'space-between',
              alignItems: 'baseline',
              flexWrap: 'wrap',
            }}
          >
            <Typography variant="body2">
              {t(count === 1 ? 'orders.itemCountOne' : 'orders.itemCount', { count })}
            </Typography>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              {format.money(order.total)}
            </Typography>
          </Stack>
        </CardContent>
      </CardActionArea>
    </Card>
  );
}
