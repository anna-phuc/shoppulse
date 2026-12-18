'use client';

import Refresh from '@mui/icons-material/Refresh';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';

import { useT } from '@/contexts/LocaleContext';

/**
 * Lỗi tải dữ liệu kèm "Thử lại". Một thông điệp chung cho mạng, 5xx và 401 `unavailable`: không bao giờ báo
 * "phiên hết hạn" ở đây (D-117: chỉ AuthGate xử lý phiên kết thúc).
 */
export function LoadError({
  message,
  onRetry,
  severity = 'error',
}: {
  message: string;
  onRetry: () => void;
  severity?: 'error' | 'warning';
}) {
  const t = useT();
  return (
    <Alert
      severity={severity}
      action={
        <Button color="inherit" size="small" startIcon={<Refresh />} onClick={onRetry}>
          {t('orders.retry')}
        </Button>
      }
      sx={{ alignItems: 'center' }}
    >
      {message}
    </Alert>
  );
}
