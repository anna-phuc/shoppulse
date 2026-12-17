'use client';

import { ArrowLeftOutlined } from '@ant-design/icons';
import { Alert, Button, Empty, Spin } from 'antd';
import { useMemo } from 'react';

import { ChatPane } from './ChatPane';
import { ConversationList } from './ConversationList';
import { CustomerOrderSummary } from './CustomerOrderSummary';
import { useGetConversationsQuery } from './inboxApi';
import styles from './Inbox.module.css';
import { sortConversations } from './messageCache';
import { useInboxRealtime } from './useInboxRealtime';
import { useInboxUrl } from './useInboxUrl';

/**
 * Inbox (T15, D-057): danh sách hội thoại | khung chat | (từ 1280 px) tóm tắt đơn của khách.
 * Hội thoại đang mở lấy từ `?customer=<customerId>`; dưới 992 px chỉ hiện một vùng (`data-pane`).
 */
export function InboxPage() {
  const { customerId, select, back } = useInboxUrl();
  const { data, isLoading, isError, refetch } = useGetConversationsQuery();
  const conversations = useMemo(() => (data ? sortConversations(data) : []), [data]);
  const active =
    customerId === null
      ? null
      : (conversations.find((item) => item.customerId === customerId) ?? null);
  useInboxRealtime(active?.id ?? null);

  let chat;
  if (customerId === null) {
    chat = (
      <div className={styles.placeholder}>
        <Empty description="Chọn một hội thoại để bắt đầu" />
      </div>
    );
  } else if (active) {
    chat = <ChatPane key={active.id} conversation={active} onBack={back} />;
  } else if (isLoading) {
    chat = (
      <div className={styles.placeholder}>
        <Spin aria-label="Đang tải hội thoại" />
      </div>
    );
  } else {
    chat = (
      <>
        <header className={styles.chatHeader}>
          <Button
            className={styles.backButton}
            type="text"
            icon={<ArrowLeftOutlined />}
            aria-label="Quay lại danh sách"
            onClick={back}
          />
        </header>
        <div className={styles.placeholder}>
          <Empty description="Khách này chưa có hội thoại nào" />
        </div>
      </>
    );
  }

  return (
    <div className={styles.inbox} data-pane={customerId === null ? 'list' : 'chat'}>
      <section className={styles.list} aria-label="Hội thoại">
        <header className={styles.listHeader}>
          <h2>Hộp thư</h2>
        </header>
        <div className={styles.listBody}>
          {isLoading ? (
            <div className={styles.placeholder}>
              <Spin aria-label="Đang tải danh sách hội thoại" />
            </div>
          ) : isError && !data ? (
            <Alert
              type="error"
              title="Không tải được danh sách hội thoại"
              action={
                <Button size="small" onClick={() => void refetch()}>
                  Thử lại
                </Button>
              }
            />
          ) : conversations.length === 0 ? (
            <div className={styles.placeholder}>
              <Empty description="Chưa có hội thoại nào" />
            </div>
          ) : (
            <ConversationList
              conversations={conversations}
              activeConversationId={active?.id ?? null}
              onSelect={select}
            />
          )}
        </div>
      </section>
      <section className={styles.chat} aria-label="Khung chat">
        {chat}
      </section>
      {customerId === null ? null : (
        <CustomerOrderSummary key={customerId} customerId={customerId} />
      )}
    </div>
  );
}
