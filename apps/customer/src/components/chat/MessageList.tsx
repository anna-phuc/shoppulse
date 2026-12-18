'use client';

import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useMemo } from 'react';

import { useChatDispatch, useChatState } from '@/contexts/ChatContext';
import { historyStatus } from '@/contexts/ChatContext.reducer';
import { buildThread, lastSeenOwnId, type ThreadItem } from '@/contexts/ChatContext.selectors';
import { useT } from '@/contexts/LocaleContext';
import { useChatScroll } from '@/hooks/useChatScroll';

import { visuallyHidden } from '../orders/visuallyHidden';
import { useChatFormat } from './chatFormat';
import { MessageBubble } from './MessageBubble';

const isOwn = (item: ThreadItem) => item.kind === 'outbox' || item.message.sender === 'customer';
const createdAtOf = (item: ThreadItem) =>
  item.kind === 'outbox' ? item.entry.createdAt : item.message.createdAt;

/**
 * Danh sách tin (consumer của `ChatStateContext`: render lại mỗi tin mới; từng bong bóng là `memo`).
 * Tin thật + outbox (`buildThread`), nhóm theo ngày, "Đã xem" dưới tin cuối của khách mà shop đã xem.
 * Cuộn: `useChatScroll` (giữ vị trí khi tải tin cũ, bám đáy, "Có tin mới"). Không phải live region: tải tin cũ
 * chèn lên đầu sẽ bị đọc hết; tin mới của shop đọc qua `ChatLiveRegion`.
 */
export function MessageList() {
  const state = useChatState();
  const { loadOlder, retryLoad } = useChatDispatch();
  const t = useT();
  const format = useChatFormat();
  const { messages, outbox, shopReadAt, hasMore, olderStatus, conversationStatus } = state;
  const status = historyStatus(state);

  const thread = useMemo(() => buildThread(messages, outbox), [messages, outbox]);
  const seenId = useMemo(() => lastSeenOwnId(messages, shopReadAt), [messages, shopReadAt]);
  const oldest = thread[0];
  const newest = thread.at(-1);

  const { containerRef, onScroll, scrollToBottom, showNewMessages } = useChatScroll({
    oldestKey: oldest?.key ?? null,
    newestKey: newest?.key ?? null,
    newestIsOwn: newest ? isOwn(newest) : false,
    canLoadOlder: hasMore && olderStatus === 'idle' && status === 'ready',
    loadOlder,
  });

  // Nhãn ngày ở tin đầu của mỗi ngày (giờ Việt Nam).
  const dayLabels = useMemo(
    () =>
      thread.map((item, index) => {
        const previous = index > 0 ? thread[index - 1] : undefined;
        const day = format.dayKey(createdAtOf(item));
        return previous && format.dayKey(createdAtOf(previous)) === day
          ? null
          : format.dayLabel(createdAtOf(item));
      }),
    [thread, format],
  );

  const failed = conversationStatus === 'error' || status === 'error';
  const empty = thread.length === 0;

  let body;
  if (empty && failed) {
    body = (
      <Alert
        severity="error"
        sx={{ m: 2 }}
        action={
          <Button color="inherit" size="small" onClick={retryLoad}>
            {t('chat.retryLoad')}
          </Button>
        }
      >
        {t('chat.loadError')}
      </Alert>
    );
  } else if (empty && (status === 'loading' || conversationStatus !== 'ready')) {
    body = (
      <Stack spacing={1} sx={{ p: 2 }}>
        <Box sx={visuallyHidden}>{t('chat.loading')}</Box>
        <Skeleton variant="rounded" width="60%" height={36} aria-hidden="true" />
        <Skeleton
          variant="rounded"
          width="50%"
          height={36}
          sx={{ alignSelf: 'flex-end' }}
          aria-hidden="true"
        />
        <Skeleton variant="rounded" width="70%" height={36} aria-hidden="true" />
      </Stack>
    );
  } else if (empty) {
    body = (
      <Typography color="text.secondary" sx={{ p: 3, textAlign: 'center' }}>
        {t('chat.empty')}
      </Typography>
    );
  } else {
    body = (
      <>
        {olderStatus === 'error' ? (
          <Stack
            direction="row"
            spacing={1}
            sx={{ justifyContent: 'center', alignItems: 'center' }}
          >
            <Typography variant="caption" color="error">
              {t('chat.olderError')}
            </Typography>
            <Button size="small" onClick={() => void loadOlder()}>
              {t('chat.retryLoad')}
            </Button>
          </Stack>
        ) : null}
        {failed ? (
          <Alert
            severity="warning"
            sx={{ mb: 1 }}
            action={
              <Button color="inherit" size="small" onClick={retryLoad}>
                {t('chat.retryLoad')}
              </Button>
            }
          >
            {t('chat.loadError')}
          </Alert>
        ) : null}
        <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0 }}>
          {thread.map((item, index) => {
            const createdAt = createdAtOf(item);
            const dayLabel = dayLabels[index] ?? null;
            return item.kind === 'message' ? (
              <MessageBubble
                key={item.key}
                own={item.message.sender === 'customer'}
                text={item.message.text}
                time={format.time(createdAt)}
                dayLabel={dayLabel}
                status="sent"
                seen={item.message.id === seenId}
                clientId={null}
              />
            ) : (
              <MessageBubble
                key={item.key}
                own
                text={item.entry.text}
                time={format.time(createdAt)}
                dayLabel={dayLabel}
                status={item.entry.status}
                seen={false}
                clientId={item.entry.clientId}
              />
            );
          })}
        </Box>
      </>
    );
  }

  return (
    <Box sx={{ position: 'relative', flex: 1, minHeight: 0 }}>
      <Box
        ref={containerRef}
        onScroll={onScroll}
        data-testid="message-scroll"
        role="region"
        aria-label={t('chat.messages')}
        // Vùng cuộn nhận focus để cuộn bằng bàn phím.
        tabIndex={0}
        sx={{
          height: '100%',
          overflowY: 'auto',
          // Tự bù `scrollTop` khi chèn tin cũ (useChatScroll); trình duyệt không được bù thêm.
          overflowAnchor: 'none',
          px: 2,
          py: 1,
        }}
      >
        {body}
      </Box>
      {olderStatus === 'loading' ? (
        // Lớp phủ ngoài vùng cuộn: hiện/ẩn không đẩy tin (như T15).
        <Typography
          variant="caption"
          role="status"
          sx={{
            position: 'absolute',
            top: 8,
            left: '50%',
            transform: 'translateX(-50%)',
            px: 1.5,
            py: 0.5,
            borderRadius: 2,
            bgcolor: 'background.paper',
            boxShadow: 1,
          }}
        >
          {t('chat.loadingOlder')}
        </Typography>
      ) : null}
      {showNewMessages ? (
        <Button
          variant="contained"
          size="small"
          onClick={scrollToBottom}
          sx={{ position: 'absolute', bottom: 8, left: '50%', transform: 'translateX(-50%)' }}
        >
          {t('chat.newMessages')}
        </Button>
      ) : null}
    </Box>
  );
}
