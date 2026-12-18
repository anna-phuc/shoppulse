'use client';

import SendOutlined from '@mui/icons-material/SendOutlined';
import IconButton from '@mui/material/IconButton';
import { memo } from 'react';

import { useChatDispatch } from '@/contexts/ChatContext';
import { useT } from '@/contexts/LocaleContext';

/**
 * Nút gửi: chỉ dùng `ChatDispatchContext` (value không đổi) và một prop boolean, bọc `memo`. Tin mới tới làm ô
 * nhập (consumer của state) render lại nhưng nút này thì không; chỉ render khi `disabled` đổi (D-121). `send()`
 * không tham số: provider đọc nháp mới nhất lúc bấm.
 */
export const SendButton = memo(function SendButton({ disabled }: { disabled: boolean }) {
  const { send } = useChatDispatch();
  const t = useT();
  return (
    <IconButton
      color="primary"
      aria-label={t('chat.send')}
      disabled={disabled}
      onClick={() => {
        send();
      }}
    >
      <SendOutlined />
    </IconButton>
  );
});
