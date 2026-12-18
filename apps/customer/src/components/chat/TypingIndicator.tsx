'use client';

import Typography from '@mui/material/Typography';

import { useChatState } from '@/contexts/ChatContext';
import { useT } from '@/contexts/LocaleContext';

/** "Shop đang gõ…" (không đọc bằng live region: đổi liên tục, gây ồn). Giữ chỗ cố định để ô nhập không nhảy. */
export function TypingIndicator() {
  const { typingFromShop } = useChatState();
  const t = useT();
  return (
    <Typography
      variant="caption"
      color="text.secondary"
      sx={{ px: 2, minHeight: 20, display: 'block', fontStyle: 'italic' }}
    >
      {typingFromShop ? t('chat.typing') : ''}
    </Typography>
  );
}
