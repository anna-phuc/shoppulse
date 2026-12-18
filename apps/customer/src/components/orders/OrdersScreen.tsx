'use client';

import Box from '@mui/material/Box';
import Collapse from '@mui/material/Collapse';
import LinearProgress from '@mui/material/LinearProgress';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { ORDER_GROUPS, type OrderGroup } from '@shoppulse/shared-types';
import { useRouter, useSearchParams } from 'next/navigation';
import type { SyntheticEvent } from 'react';

import { useT } from '@/contexts/LocaleContext';
import { useMyOrders, type MyOrdersView } from '@/hooks/useMyOrders';

import { LoadError } from './LoadError';
import { OrderCard } from './OrderCard';
import { OrdersEmpty } from './OrdersEmpty';
import { GROUP_EMPTY_TEXT, GROUP_TAB_LABEL } from './statusMeta';
import { visuallyHidden } from './visuallyHidden';

const DEFAULT_GROUP: OrderGroup = 'processing';
/** Thời gian thu gọn một đơn rời tab. */
export const LEAVE_MS = 300;
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function parseGroup(value: string | null): OrderGroup {
  return ORDER_GROUPS.find((group) => group === value) ?? DEFAULT_GROUP;
}

const tabId = (group: OrderGroup) => `orders-tab-${group}`;
const PANEL_ID = 'orders-panel';

function OrdersSkeleton() {
  return (
    <Stack spacing={1.5} aria-hidden="true">
      {[0, 1, 2].map((key) => (
        <Skeleton key={key} variant="rounded" height={112} />
      ))}
    </Stack>
  );
}

function OrderList({ view }: { view: MyOrdersView }) {
  const reduceMotion = useMediaQuery(REDUCED_MOTION_QUERY);
  return (
    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
      {view.items.map(({ order, leaving }) => (
        <Collapse
          key={order.id}
          component="li"
          in={!leaving}
          appear={false}
          timeout={reduceMotion ? 0 : LEAVE_MS}
          onExited={() => {
            view.markExited(order.id);
          }}
          data-leaving={leaving || undefined}
        >
          <Box sx={{ pb: 1.5 }}>
            <OrderCard order={order} />
          </Box>
        </Collapse>
      ))}
    </Box>
  );
}

function PanelContent({ group, view }: { group: OrderGroup; view: MyOrdersView }) {
  const t = useT();
  if (view.status === 'loading') {
    return (
      <>
        <Box sx={visuallyHidden}>{t('orders.loading')}</Box>
        <OrdersSkeleton />
      </>
    );
  }
  if (view.status === 'error') {
    return <LoadError message={t('orders.error')} onRetry={view.retry} />;
  }
  return (
    <Stack spacing={1.5}>
      {view.backgroundError && (
        <LoadError severity="warning" message={t('orders.refreshFailed')} onRetry={view.retry} />
      )}
      {view.items.length === 0 ? (
        <OrdersEmpty text={t(GROUP_EMPTY_TEXT[group])} />
      ) : (
        <OrderList view={view} />
      )}
      {view.truncated && (
        <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center' }}>
          {t('orders.truncated')}
        </Typography>
      )}
    </Stack>
  );
}

/**
 * `/orders`: đơn của khách theo tab (đồng bộ `?tab=`), cập nhật realtime qua `useMyOrders`. Chỉ dùng
 * `SocketContext` (qua hook), không dùng `ConnectionStatusContext`/chat state: mạng chập chờn hay tin chat
 * mới không làm danh sách render lại (SPEC tiêu chí nghiệm thu, D-117).
 */
export function OrdersScreen() {
  const t = useT();
  const router = useRouter();
  const group = parseGroup(useSearchParams().get('tab'));
  const view = useMyOrders(group);

  const onTabChange = (_event: SyntheticEvent, next: OrderGroup) => {
    // Bộ lọc đổi bằng replace (như D-046): nút Back không đi qua từng tab.
    router.replace(`/orders?tab=${next}`, { scroll: false });
  };

  return (
    <Stack spacing={2}>
      <Typography variant="h1">{t('orders.title')}</Typography>
      <Tabs
        value={group}
        onChange={onTabChange}
        variant="fullWidth"
        aria-label={t('orders.tabsLabel')}
        sx={{ borderBottom: 1, borderColor: 'divider' }}
      >
        {ORDER_GROUPS.map((item) => (
          <Tab
            key={item}
            value={item}
            label={t(GROUP_TAB_LABEL[item])}
            id={tabId(item)}
            aria-controls={PANEL_ID}
            sx={{ minWidth: 0, px: 1 }}
          />
        ))}
      </Tabs>
      <Box
        role="tabpanel"
        id={PANEL_ID}
        aria-labelledby={tabId(group)}
        aria-busy={view.status === 'loading' || view.refreshing}
        sx={{ position: 'relative' }}
      >
        {view.refreshing && (
          <LinearProgress sx={{ position: 'absolute', top: -8, left: 0, right: 0, height: 2 }} />
        )}
        <PanelContent group={group} view={view} />
      </Box>
      <Box aria-live="polite" sx={visuallyHidden}>
        {view.lastCreated ? t('orders.newOrder', { code: view.lastCreated.code }) : ''}
      </Box>
    </Stack>
  );
}
