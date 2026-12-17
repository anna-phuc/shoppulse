'use client';

import type { ConversationListItem } from '@shoppulse/shared-types';
import { ArrowDownOutlined, ArrowLeftOutlined } from '@ant-design/icons';
import { Alert, Avatar, Button, Spin } from 'antd';
import { useCallback, useMemo } from 'react';

import { useAppDispatch, useAppSelector } from '@/store/hooks';

import { initialOf } from './chatFormat';
import { outboxRemoved, selectIsTyping, selectOutboxFor } from './chatSlice';
import { retryMessage } from './chatThunks';
import { Composer } from './Composer';
import { useGetMessagesInfiniteQuery } from './inboxApi';
import styles from './Inbox.module.css';
import { flattenMessages } from './messageCache';
import { MessageList } from './MessageList';
import { buildThread } from './thread';
import { useChatScroll } from './useChatScroll';

function TypingIndicator({ conversationId }: { conversationId: string }) {
  const typing = useAppSelector((state) => selectIsTyping(state, conversationId));
  return (
    <div className={styles.typing} role="status">
      {typing ? 'Khách đang gõ…' : ''}
    </div>
  );
}

/** Khung chat của một hội thoại. Trang key component này theo hội thoại (cuộn bắt đầu lại). */
export function ChatPane({
  conversation,
  onBack,
}: {
  conversation: ConversationListItem;
  onBack: () => void;
}) {
  const dispatch = useAppDispatch();
  const { data, isLoading, isError, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } =
    useGetMessagesInfiniteQuery(conversation.id);
  const outbox = useAppSelector((state) => selectOutboxFor(state, conversation.id));
  const items = useMemo(
    () => buildThread(data ? flattenMessages(data) : [], outbox),
    [data, outbox],
  );
  const oldest = items[0];
  const newest = items.at(-1);

  const { containerRef, onScroll, scrollToBottom, showNewMessages } = useChatScroll({
    oldestKey: oldest?.key ?? null,
    newestKey: newest?.key ?? null,
    newestIsOwn: newest?.kind === 'pending',
    canLoadOlder: hasNextPage && !isFetchingNextPage,
    loadOlder: fetchNextPage,
  });

  const onRetry = useCallback(
    (clientId: string) => {
      void dispatch(retryMessage(clientId));
    },
    [dispatch],
  );
  const onDiscard = useCallback(
    (clientId: string) => {
      dispatch(outboxRemoved(clientId));
    },
    [dispatch],
  );

  return (
    <>
      <header className={styles.chatHeader}>
        <Button
          className={styles.backButton}
          type="text"
          icon={<ArrowLeftOutlined />}
          aria-label="Quay lại danh sách"
          onClick={onBack}
        />
        <Avatar aria-hidden className={styles.avatar}>
          {initialOf(conversation.customerName)}
        </Avatar>
        <h2>{conversation.customerName}</h2>
      </header>
      <div className={styles.messagesWrap}>
        <div
          ref={containerRef}
          className={styles.messages}
          onScroll={onScroll}
          role="log"
          aria-label={`Tin nhắn với ${conversation.customerName}`}
          data-testid="message-scroll"
        >
          {data && !hasNextPage && items.length > 0 ? (
            <div className={styles.olderStatus}>Đầu cuộc trò chuyện</div>
          ) : null}
          {isLoading ? (
            <div className={styles.placeholder}>
              <Spin aria-label="Đang tải tin nhắn" />
            </div>
          ) : isError && !data ? (
            <Alert
              type="error"
              title="Không tải được tin nhắn"
              action={
                <Button size="small" onClick={() => void refetch()}>
                  Thử lại
                </Button>
              }
            />
          ) : (
            <MessageList items={items} onRetry={onRetry} onDiscard={onDiscard} />
          )}
        </div>
        {isFetchingNextPage ? (
          // Nằm ngoài vùng cuộn (lớp phủ): hiện/ẩn không đổi chiều cao nội dung, không đẩy tin.
          <div className={styles.loadingOlder} role="status">
            <Spin size="small" /> Đang tải tin cũ hơn…
          </div>
        ) : null}
        {showNewMessages ? (
          <Button
            className={styles.newMessages}
            shape="round"
            icon={<ArrowDownOutlined />}
            onClick={scrollToBottom}
          >
            Có tin mới
          </Button>
        ) : null}
      </div>
      <TypingIndicator conversationId={conversation.id} />
      <Composer key={conversation.id} conversationId={conversation.id} />
    </>
  );
}
