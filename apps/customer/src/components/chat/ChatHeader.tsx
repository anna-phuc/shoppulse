'use client';

import Close from '@mui/icons-material/Close';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';

import { useChatDispatch, useChatState } from '@/contexts/ChatContext';
import { useT } from '@/contexts/LocaleContext';

/**
 * Đầu khung: tiêu đề, trạng thái shop theo `presence:admins` (chưa nhận → như offline), nút đóng. Trạng thái
 * không chỉ bằng màu: luôn có chữ.
 */
export function ChatHeader({ titleId }: { titleId: string }) {
  const { shopOnline } = useChatState();
  const { closeChat } = useChatDispatch();
  const t = useT();
  const online = shopOnline === true;
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        px: 2,
        py: 1,
        borderBottom: 1,
        borderColor: 'divider',
      }}
    >
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography id={titleId} variant="h6" component="h2">
          {t('chat.title')}
        </Typography>
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}
          data-testid="chat-presence"
        >
          {online ? (
            <Box
              component="span"
              aria-hidden="true"
              sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'success.main' }}
            />
          ) : null}
          {online ? t('chat.online') : t('chat.offline')}
        </Typography>
      </Box>
      <IconButton aria-label={t('chat.close')} onClick={closeChat} edge="end">
        <Close />
      </IconButton>
    </Box>
  );
}
