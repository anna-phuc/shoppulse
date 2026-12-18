'use client';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';

import { useT } from '@/contexts/LocaleContext';
import { useConnectionStatus } from '@/contexts/SocketContext';

/**
 * Báo mất kết nối ngay trong khung chat (Drawer toàn màn trên mobile che mất huy hiệu kết nối của AppBar). Consumer
 * riêng của `ConnectionStatusContext`: chỉ component nhỏ này render lại khi mạng chập chờn (D-107). Vùng
 * `role="status"` luôn có mặt, chỉ chữ bên trong đổi.
 */
export function ChatConnectionNotice() {
  const { status } = useConnectionStatus();
  const t = useT();
  const lost = status === 'offline' || status === 'reconnecting';
  return (
    <Box role="status">
      {lost ? (
        <Typography
          variant="body2"
          sx={{ px: 2, py: 0.75, bgcolor: 'warning.light', color: 'warning.contrastText' }}
        >
          {t('chat.connectionLost')}
        </Typography>
      ) : null}
    </Box>
  );
}
