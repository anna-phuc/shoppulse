'use client';

import Box from '@mui/material/Box';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { chatSendSchema, LIMITS } from '@shoppulse/shared-types';
import { useEffect, useRef, type KeyboardEvent } from 'react';

import { useChatDispatch, useChatState } from '@/contexts/ChatContext';
import { useT } from '@/contexts/LocaleContext';

import { SendButton } from './SendButton';

/** Hiện bộ đếm ký tự từ 90% giới hạn (như T15). */
export const COUNTER_FROM = Math.floor(LIMITS.CHAT_MAX_LENGTH * 0.9);

const textSchema = chatSendSchema.shape.text;

/**
 * Ô nhập: controlled theo `draft` của ChatState (nháp giữ khi chuyển trang). Hợp lệ theo đúng
 * `messageTextSchema` của server (trim, 1–1000) nên bộ đếm tính **sau trim**; không dùng `maxLength` (cắt ngầm
 * khi dán). Enter gửi, Shift+Enter xuống dòng, Enter khi `isComposing` (Telex/VNI đang ghép chữ) không gửi.
 * Focus vào ô nhập khi widget mở (component mount cùng panel), con trỏ ở cuối nháp (prefill).
 */
export function Composer() {
  const { draft, conversationId } = useChatState();
  const { setDraft, notifyTyping, send } = useChatDispatch();
  const t = useT();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const length = draft.trim().length;
  const over = length > LIMITS.CHAT_MAX_LENGTH;
  const canSend = textSchema.safeParse(draft).success && conversationId !== null;
  const counterId = 'chat-composer-counter';

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter' || event.shiftKey) return;
    // Bộ gõ tiếng Việt đang ghép chữ: Enter để chốt chữ, không phải để gửi.
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (canSend) send(draft);
  };

  return (
    <Box sx={{ px: 1.5, pt: 1, pb: 'calc(8px + env(safe-area-inset-bottom))' }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 1 }}>
        <TextField
          fullWidth
          multiline
          maxRows={5}
          size="small"
          value={draft}
          placeholder={t('chat.placeholder')}
          error={over}
          inputRef={inputRef}
          onChange={(event) => {
            setDraft(event.target.value);
            notifyTyping(event.target.value);
          }}
          onKeyDown={onKeyDown}
          slotProps={{
            htmlInput: {
              'aria-label': t('chat.input'),
              'aria-invalid': over || undefined,
              'aria-describedby': length >= COUNTER_FROM ? counterId : undefined,
            },
          }}
        />
        <SendButton disabled={!canSend} />
      </Box>
      {length >= COUNTER_FROM ? (
        <Typography
          id={counterId}
          variant="caption"
          color={over ? 'error' : 'text.secondary'}
          sx={{ display: 'block', textAlign: 'right', mt: 0.5 }}
        >
          {t('chat.counter', { count: length, max: LIMITS.CHAT_MAX_LENGTH })}
          {over ? ` · ${t('chat.tooLong', { max: LIMITS.CHAT_MAX_LENGTH })}` : ''}
        </Typography>
      ) : null}
    </Box>
  );
}
