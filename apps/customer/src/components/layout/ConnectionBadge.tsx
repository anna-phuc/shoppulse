'use client';

import Box from '@mui/material/Box';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import type { ConnectionStatus } from '@shoppulse/realtime-client';

import { useT } from '@/contexts/LocaleContext';
import { useConnectionStatus } from '@/contexts/SocketContext';

const DOT_COLOR: Record<ConnectionStatus, string> = {
  idle: 'text.disabled',
  connecting: 'warning.main',
  connected: 'success.main',
  reconnecting: 'warning.main',
  offline: 'error.main',
};

/**
 * Huy hiệu kết nối: consumer duy nhất của `ConnectionStatusContext` (D-107), nên khi mạng chập chờn
 * chỉ component này render lại. Không chỉ báo bằng màu: luôn có chữ (hiện từ `sm`, dưới đó nằm trong
 * nhãn truy cập + tooltip).
 */
export function ConnectionBadge() {
  const { status, attempt } = useConnectionStatus();
  const t = useT();
  const label = t(`connection.${status}`, { attempt });
  return (
    <Tooltip title={label}>
      <Box
        role="img"
        aria-label={label}
        sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}
      >
        <Box
          component="span"
          sx={{
            width: 10,
            height: 10,
            borderRadius: '50%',
            bgcolor: DOT_COLOR[status],
            flexShrink: 0,
          }}
        />
        <Typography
          component="span"
          variant="caption"
          aria-hidden
          noWrap
          sx={{ display: { xs: 'none', sm: 'inline' }, color: 'inherit' }}
        >
          {label}
        </Typography>
      </Box>
    </Tooltip>
  );
}
