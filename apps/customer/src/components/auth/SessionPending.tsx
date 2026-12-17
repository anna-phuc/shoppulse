'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';

import { useAuth } from '@/contexts/AuthContext';
import { useT } from '@/contexts/LocaleContext';

import { FullScreenLoader } from '../FullScreenLoader';

/**
 * Màn hình khi chưa biết phiên (`status: 'unknown'`), dùng cho cả trang cần đăng nhập lẫn `/login`:
 * - đang khôi phục → màn chờ (HTML SSR cũng là màn này, nên không nháy form đăng nhập);
 * - máy chủ chưa trả lời, còn lượt tự thử lại → màn chờ kèm "Máy chủ đang khởi động…" (D-119);
 * - hết lượt → báo lỗi + "Thử lại" (chuỗi mới), không đưa về trang đăng nhập vì phiên có thể còn
 *   (D-045).
 */
export function SessionPending() {
  const { restore, retryRestore } = useAuth();
  const t = useT();
  if (restore === 'unavailable') {
    return (
      <Box
        role="alert"
        sx={{
          minHeight: '100dvh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 2,
          px: 3,
          textAlign: 'center',
        }}
      >
        <Typography variant="h2" component="h1">
          {t('session.unavailableTitle')}
        </Typography>
        <Typography color="text.secondary" sx={{ maxWidth: 360 }}>
          {t('session.unavailableBody')}
        </Typography>
        <Button variant="contained" onClick={retryRestore}>
          {t('session.retry')}
        </Button>
      </Box>
    );
  }
  return (
    <FullScreenLoader label={t(restore === 'waking' ? 'session.waking' : 'session.loading')} />
  );
}
