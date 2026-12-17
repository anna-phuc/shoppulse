'use client';

import type { ConversationListItem } from '@shoppulse/shared-types';
import { Avatar, Badge, Typography } from 'antd';
import { memo } from 'react';

import { useNow } from '@/shared/clock';
import { useAppSelector } from '@/store/hooks';

import { initialOf, listTimeLabel } from './chatFormat';
import { selectIsTyping } from './chatSlice';
import styles from './Inbox.module.css';

const ConversationRow = memo(function ConversationRow({
  conversation,
  active,
  now,
  onSelect,
}: {
  conversation: ConversationListItem;
  active: boolean;
  now: number;
  onSelect: (customerId: string) => void;
}) {
  const typing = useAppSelector((state) => selectIsTyping(state, conversation.id));
  const { lastMessage, unreadByAdmin } = conversation;
  const preview = typing
    ? 'Đang gõ…'
    : lastMessage
      ? `${lastMessage.sender === 'admin' ? 'Bạn: ' : ''}${lastMessage.text}`
      : 'Chưa có tin nhắn';

  return (
    <li>
      <button
        type="button"
        className={styles.conversation}
        aria-current={active ? 'true' : undefined}
        data-conversation-id={conversation.id}
        onClick={() => {
          onSelect(conversation.customerId);
        }}
      >
        <Avatar aria-hidden className={styles.avatar}>
          {initialOf(conversation.customerName)}
        </Avatar>
        <span className={styles.conversationText}>
          <span className={styles.conversationTop}>
            <Typography.Text strong={unreadByAdmin > 0} className={styles.ellipsis}>
              {conversation.customerName}
            </Typography.Text>
            {lastMessage ? (
              <Typography.Text type="secondary" className={styles.time}>
                <time dateTime={lastMessage.createdAt}>
                  {listTimeLabel(lastMessage.createdAt, now)}
                </time>
              </Typography.Text>
            ) : null}
          </span>
          <span className={styles.conversationBottom}>
            <Typography.Text
              type={typing ? 'success' : 'secondary'}
              className={styles.ellipsis}
              italic={typing}
            >
              {preview}
            </Typography.Text>
            {unreadByAdmin > 0 ? (
              <>
                <span aria-hidden>
                  <Badge count={unreadByAdmin} />
                </span>
                <span className={styles.srOnly}>{`${String(unreadByAdmin)} tin chưa đọc`}</span>
              </>
            ) : null}
          </span>
        </span>
      </button>
    </li>
  );
});

/** Danh sách hội thoại (đã sắp, tin mới nhất trước). `<ul>` có ngữ nghĩa, không dùng `List` (D-055). */
export function ConversationList({
  conversations,
  activeConversationId,
  onSelect,
}: {
  conversations: readonly ConversationListItem[];
  activeConversationId: string | null;
  onSelect: (customerId: string) => void;
}) {
  const now = useNow();
  return (
    <ul className={styles.conversations} aria-label="Danh sách hội thoại">
      {conversations.map((conversation) => (
        <ConversationRow
          key={conversation.id}
          conversation={conversation}
          active={conversation.id === activeConversationId}
          now={now}
          onSelect={onSelect}
        />
      ))}
    </ul>
  );
}
