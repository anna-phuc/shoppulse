'use client';

import ArrowBack from '@mui/icons-material/ArrowBack';
import ChatBubbleOutlineOutlined from '@mui/icons-material/ChatBubbleOutlineOutlined';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Divider from '@mui/material/Divider';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { orderGroupOf, type OrderDetail } from '@shoppulse/shared-types';
import Link from 'next/link';

import { preloadChatPanelProps } from '@/components/chat/chatPanelLoader';
import { useChatDispatch } from '@/contexts/ChatContext';
import { useT } from '@/contexts/LocaleContext';
import { useOrder } from '@/hooks/useOrder';

import { LoadError } from './LoadError';
import { useOrderFormat } from './orderFormat';
import { OrderStepper } from './OrderStepper';
import { StatusChip } from './StatusChip';
import { visuallyHidden } from './visuallyHidden';

function BackLink({ href }: { href: string }) {
  const t = useT();
  return (
    <Button
      component={Link}
      href={href}
      startIcon={<ArrowBack />}
      sx={{ alignSelf: 'flex-start', ml: -1 }}
    >
      {t('orders.detail.back')}
    </Button>
  );
}

function DetailSkeleton() {
  const t = useT();
  return (
    <Stack spacing={2}>
      <Box sx={visuallyHidden}>{t('orders.detail.loading')}</Box>
      <Skeleton variant="text" width="60%" height={40} aria-hidden="true" />
      <Skeleton variant="rounded" height={260} aria-hidden="true" />
      <Skeleton variant="rounded" height={140} aria-hidden="true" />
    </Stack>
  );
}

function OrderBody({ order, pulse }: { order: OrderDetail; pulse: number | null }) {
  const t = useT();
  const format = useOrderFormat();
  const { openChat } = useChatDispatch();

  return (
    <Stack spacing={2}>
      <Stack
        direction="row"
        spacing={1}
        useFlexGap
        sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}
      >
        <Typography variant="h1">{t('orders.code', { code: order.code })}</Typography>
        <StatusChip status={order.status} />
      </Stack>
      <Typography color="text.secondary">
        {t('orders.placedAt', { date: format.dateTime(order.createdAt) })}
      </Typography>

      <Card component="section" aria-labelledby="order-progress-title">
        <CardContent>
          <Typography id="order-progress-title" variant="h3" component="h2" gutterBottom>
            {t('orders.detail.progress')}
          </Typography>
          <OrderStepper order={order} pulse={pulse} />
        </CardContent>
      </Card>

      <Card component="section" aria-labelledby="order-items-title">
        <CardContent>
          <Typography id="order-items-title" variant="h3" component="h2" gutterBottom>
            {t('orders.detail.items')}
          </Typography>
          <Stack
            component="ul"
            divider={<Divider component="li" />}
            sx={{ listStyle: 'none', m: 0, p: 0 }}
          >
            {order.items.map((item) => (
              <Stack
                component="li"
                key={item.productId}
                direction="row"
                spacing={2}
                sx={{ py: 1, justifyContent: 'space-between', alignItems: 'baseline' }}
              >
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ overflowWrap: 'anywhere' }}>{item.name}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {t('orders.detail.itemLine', {
                      qty: item.qty,
                      price: format.money(item.price),
                    })}
                  </Typography>
                </Box>
                <Typography sx={{ flexShrink: 0 }}>
                  {format.money(item.qty * item.price)}
                </Typography>
              </Stack>
            ))}
          </Stack>
          <Divider sx={{ my: 1 }} />
          <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Typography sx={{ fontWeight: 700 }}>{t('orders.total')}</Typography>
            <Typography variant="h3" component="p">
              {format.money(order.total)}
            </Typography>
          </Stack>
        </CardContent>
      </Card>

      <Button
        variant="contained"
        size="large"
        startIcon={<ChatBubbleOutlineOutlined />}
        {...preloadChatPanelProps}
        onClick={() => {
          openChat(t('orders.chatPrefill', { code: order.code }));
        }}
      >
        {t('orders.detail.askShop')}
      </Button>
    </Stack>
  );
}

/** `/orders/[id]`: chi tiết một đơn, cập nhật realtime qua `useOrder`. */
export function OrderDetailScreen({ id }: { id: string }) {
  const t = useT();
  const view = useOrder(id);
  const backHref = view.order ? `/orders?tab=${orderGroupOf(view.order.status)}` : '/orders';

  return (
    <Stack spacing={1.5}>
      <BackLink href={backHref} />
      {view.status === 'loading' && <DetailSkeleton />}
      {view.status === 'error' && (
        <LoadError message={t('orders.detail.error')} onRetry={view.retry} />
      )}
      {view.status === 'notFound' && (
        <Stack spacing={2} sx={{ textAlign: 'center', py: 4 }}>
          <Typography variant="h1">{t('orders.detail.notFound')}</Typography>
          <Typography color="text.secondary">{t('orders.detail.notFoundHint')}</Typography>
          <Button component={Link} href="/orders" variant="outlined" sx={{ alignSelf: 'center' }}>
            {t('orders.detail.backToList')}
          </Button>
        </Stack>
      )}
      {view.status === 'ready' && view.order && (
        <>
          {view.backgroundError && (
            <LoadError
              severity="warning"
              message={t('orders.detail.refreshFailed')}
              onRetry={view.retry}
            />
          )}
          <OrderBody order={view.order} pulse={view.pulse} />
        </>
      )}
    </Stack>
  );
}
