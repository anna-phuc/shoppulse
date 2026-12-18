'use client';

import ErrorOutlineOutlined from '@mui/icons-material/ErrorOutlineOutlined';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { memo } from 'react';

import { useChatDispatch } from '@/contexts/ChatContext';
import { useT } from '@/contexts/LocaleContext';

import { visuallyHidden } from '../orders/visuallyHidden';

export type BubbleProps = {
  /** Tin của khách (phải) hay của shop (trái). */
  own: boolean;
  text: string;
  /** Giờ đã định dạng. */
  time: string;
  /** Nhãn ngày khi tin này mở đầu một ngày mới ("Hôm nay"…), ngược lại `null`. */
  dayLabel: string | null;
  /** Trạng thái tin của khách: đã lưu, đang gửi, lỗi; `seen` = hiện "Đã xem" dưới tin này. */
  status: 'sent' | 'sending' | 'failed';
  seen: boolean;
  /** `clientId` của mục outbox (để "Gửi lại"/"Xoá"). */
  clientId: string | null;
};

/**
 * Một tin (`React.memo`, SPEC "Hiệu năng"): chỉ render lại khi chính tin đó đổi (đang gửi → đã lưu, lỗi, "Đã xem").
 * Nội dung là text thuần (không `dangerouslySetInnerHTML`, SPEC "Bảo mật"), giữ xuống dòng của khách.
 */
export const MessageBubble = memo(function MessageBubble({
  own,
  text,
  time,
  dayLabel,
  status,
  seen,
  clientId,
}: BubbleProps) {
  const t = useT();
  const { retry, discard } = useChatDispatch();
  const failed = status === 'failed';

  return (
    <Box component="li" sx={{ display: 'flex', flexDirection: 'column', py: 0.5 }}>
      {dayLabel ? (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ alignSelf: 'center', my: 1 }}
          data-day-label
        >
          {dayLabel}
        </Typography>
      ) : null}
      <Box
        sx={{
          alignSelf: own ? 'flex-end' : 'flex-start',
          maxWidth: '80%',
          px: 1.5,
          py: 1,
          borderRadius: 2,
          bgcolor: own ? 'primary.main' : 'action.hover',
          color: own ? 'primary.contrastText' : 'text.primary',
          opacity: status === 'sending' ? 0.7 : 1,
          border: failed ? 1 : 0,
          borderColor: 'error.main',
        }}
      >
        <Box component="span" sx={visuallyHidden}>
          {`${own ? t('chat.you') : t('chat.shop')}: `}
        </Box>
        <Typography
          component="p"
          variant="body2"
          sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', m: 0 }}
        >
          {text}
        </Typography>
      </Box>
      <Stack
        direction="row"
        spacing={1}
        sx={{ alignSelf: own ? 'flex-end' : 'flex-start', alignItems: 'center', mt: 0.25 }}
      >
        <Typography variant="caption" color="text.secondary">
          {status === 'sending' ? t('chat.sending') : time}
        </Typography>
        {seen ? (
          <Typography variant="caption" color="text.secondary">
            {t('chat.seen')}
          </Typography>
        ) : null}
        {failed && clientId !== null ? (
          <>
            <Typography
              variant="caption"
              color="error"
              sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25 }}
            >
              <ErrorOutlineOutlined fontSize="inherit" aria-hidden="true" />
              {t('chat.failed')}
            </Typography>
            <Button
              size="small"
              color="error"
              onClick={() => {
                retry(clientId);
              }}
            >
              {t('chat.retrySend')}
            </Button>
            <Button
              size="small"
              color="inherit"
              onClick={() => {
                discard(clientId);
              }}
            >
              {t('chat.discard')}
            </Button>
          </>
        ) : null}
      </Stack>
    </Box>
  );
});
