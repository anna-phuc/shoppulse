'use client';

import type { Message } from '@shoppulse/shared-types';
import { ClockCircleOutlined, ExclamationCircleFilled } from '@ant-design/icons';
import { Button, Tooltip } from 'antd';
import { Fragment, memo } from 'react';

import { useNow } from '@/shared/clock';

import { dayKey, dayLabel, timeLabel } from './chatFormat';
import type { OutboxItem } from './chatSlice';
import styles from './Inbox.module.css';
import { createdAtOf, lastAdminMessageId, type ThreadItem } from './thread';

const SentMessage = memo(function SentMessage({
  message,
  seen,
}: {
  message: Message;
  /** Tin cuối của admin đã được khách đọc. */
  seen: boolean;
}) {
  return (
    <li className={styles.message} data-sender={message.sender} data-status="sent">
      {/* Văn bản thuần, không bao giờ dangerouslySetInnerHTML (SPEC Bảo mật). */}
      <div className={styles.bubble}>{message.text}</div>
      <div className={styles.meta}>
        <time dateTime={message.createdAt}>{timeLabel(message.createdAt)}</time>
        {seen ? <span>· Đã xem</span> : null}
      </div>
    </li>
  );
});

const PendingMessage = memo(function PendingMessage({
  entry,
  onRetry,
  onDiscard,
}: {
  entry: OutboxItem;
  onRetry: (clientId: string) => void;
  onDiscard: (clientId: string) => void;
}) {
  const failed = entry.status === 'failed';
  return (
    <li
      className={styles.message}
      data-sender="admin"
      data-status={entry.status}
      data-client-id={entry.clientId}
    >
      <div className={styles.bubble}>{entry.text}</div>
      <div className={styles.meta}>
        {failed ? (
          <>
            <Tooltip title={entry.errorMessage}>
              <span className={styles.failed}>
                <ExclamationCircleFilled aria-hidden /> Không gửi được
              </span>
            </Tooltip>
            <Button
              size="small"
              type="link"
              onClick={() => {
                onRetry(entry.clientId);
              }}
            >
              Gửi lại
            </Button>
            <Button
              size="small"
              type="link"
              danger
              onClick={() => {
                onDiscard(entry.clientId);
              }}
            >
              Xoá
            </Button>
          </>
        ) : (
          <span>
            <ClockCircleOutlined aria-hidden /> Đang gửi…
          </span>
        )}
      </div>
    </li>
  );
});

/** `true` ở tin đầu tiên của mỗi ngày (giờ VN): chỗ đặt nhãn ngày. */
function startsOfDay(items: readonly ThreadItem[]): boolean[] {
  return items.map((item, index) => {
    const previous = items[index - 1];
    return !previous || dayKey(createdAtOf(previous)) !== dayKey(createdAtOf(item));
  });
}

/** Tin nhóm theo ngày (giờ VN), bong bóng trái (khách) / phải (admin), "Đã xem" ở tin cuối của admin. */
export function MessageList({
  items,
  onRetry,
  onDiscard,
}: {
  items: readonly ThreadItem[];
  onRetry: (clientId: string) => void;
  onDiscard: (clientId: string) => void;
}) {
  const now = useNow();
  const lastAdminId = lastAdminMessageId(items);
  const startsDay = startsOfDay(items);

  return (
    <ol className={styles.thread}>
      {items.map((item, index) => {
        const createdAt = createdAtOf(item);
        const divider = startsDay[index] ? (
          <li className={styles.day} role="separator" aria-label={dayLabel(createdAt, now)}>
            {dayLabel(createdAt, now)}
          </li>
        ) : null;
        return (
          <Fragment key={item.key}>
            {divider}
            {item.kind === 'message' ? (
              <SentMessage
                message={item.message}
                seen={item.message.id === lastAdminId && item.message.readAt !== null}
              />
            ) : (
              <PendingMessage entry={item.entry} onRetry={onRetry} onDiscard={onDiscard} />
            )}
          </Fragment>
        );
      })}
    </ol>
  );
}
