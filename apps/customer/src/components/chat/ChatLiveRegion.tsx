'use client';

import Box from '@mui/material/Box';

import { useChatState } from '@/contexts/ChatContext';
import { useT } from '@/contexts/LocaleContext';

import { visuallyHidden } from '../orders/visuallyHidden';

/**
 * Live region (`aria-live="polite"`) chỉ đọc tin **mới** của shop và tin gửi lỗi (`liveNotice` của reducer); tin
 * tải từ lịch sử không được đọc. Luôn có mặt trong DOM (live region phải tồn tại trước khi nội dung đổi).
 */
export function ChatLiveRegion() {
  const { liveNotice } = useChatState();
  const t = useT();
  let text = '';
  if (liveNotice?.kind === 'shopMessage') text = t('chat.announceShop', { text: liveNotice.text });
  else if (liveNotice?.kind === 'sendFailed') text = t('chat.announceFailed');
  return (
    <Box sx={visuallyHidden} aria-live="polite" data-testid="chat-live">
      {text}
    </Box>
  );
}
