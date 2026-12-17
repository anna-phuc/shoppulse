'use client';

import Typography from '@mui/material/Typography';

import { useT } from '@/contexts/LocaleContext';

/** Chỗ giữ trang: T18 thay bằng danh sách đơn. */
export default function OrdersPage() {
  const t = useT();
  return (
    <>
      <Typography variant="h1" gutterBottom>
        {t('orders.title')}
      </Typography>
      <Typography color="text.secondary">{t('orders.comingSoon')}</Typography>
    </>
  );
}
