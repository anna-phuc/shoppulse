'use client';

import { chatSendSchema, LIMITS } from '@shoppulse/shared-types';
import { SendOutlined } from '@ant-design/icons';
import { Button, Input } from 'antd';
import type { KeyboardEvent } from 'react';

import { useAppDispatch, useAppSelector } from '@/store/hooks';

import { draftChanged, selectDraft } from './chatSlice';
import { sendMessage } from './chatThunks';
import styles from './Inbox.module.css';
import { useTypingEmitter } from './useTypingEmitter';

/** Hiện bộ đếm ký tự từ 90% giới hạn. */
export const COUNTER_FROM = Math.floor(LIMITS.CHAT_MAX_LENGTH * 0.9);

const textSchema = chatSendSchema.shape.text;

/**
 * Ô nhập của một hội thoại (component được key theo hội thoại). Nháp nằm trong `chatSlice.drafts`
 * (giữ khi chuyển hội thoại). Hợp lệ theo đúng `messageTextSchema` của server (trim, 1–1000), nên
 * bộ đếm tính độ dài **sau trim**. Không dùng `maxLength` (cắt ngầm khi dán).
 */
export function Composer({ conversationId }: { conversationId: string }) {
  const dispatch = useAppDispatch();
  const draft = useAppSelector((state) => selectDraft(state, conversationId));
  const typing = useTypingEmitter(conversationId);
  const parsed = textSchema.safeParse(draft);
  const length = draft.trim().length;
  const over = length > LIMITS.CHAT_MAX_LENGTH;
  const counterId = `composer-counter-${conversationId}`;

  const submit = () => {
    if (!parsed.success) return;
    typing.onSent();
    dispatch(draftChanged({ conversationId, text: '' }));
    void dispatch(sendMessage({ conversationId, text: parsed.data }));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey) return;
    // Bộ gõ tiếng Việt (Telex/VNI) đang ghép chữ: Enter để chốt chữ, không phải để gửi.
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };

  return (
    <div className={styles.composer}>
      <div className={styles.composerInput}>
        <Input.TextArea
          value={draft}
          autoSize={{ minRows: 1, maxRows: 5 }}
          placeholder="Nhập tin nhắn… (Enter để gửi, Shift+Enter xuống dòng)"
          aria-label="Nội dung tin nhắn"
          aria-invalid={over || undefined}
          aria-describedby={length >= COUNTER_FROM ? counterId : undefined}
          status={over ? 'error' : undefined}
          onChange={(event) => {
            const text = event.target.value;
            dispatch(draftChanged({ conversationId, text }));
            typing.onTextChange(text);
          }}
          onKeyDown={onKeyDown}
        />
        {length >= COUNTER_FROM ? (
          <span id={counterId} className={styles.counter} data-over={over || undefined}>
            {`${String(length)}/${String(LIMITS.CHAT_MAX_LENGTH)}`}
            {over ? ' · Vượt giới hạn, không gửi được' : ''}
          </span>
        ) : null}
      </div>
      <Button
        type="primary"
        icon={<SendOutlined />}
        aria-label="Gửi"
        disabled={!parsed.success}
        onClick={submit}
      />
    </div>
  );
}
