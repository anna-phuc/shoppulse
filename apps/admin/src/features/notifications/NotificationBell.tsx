'use client';

import { BellOutlined } from '@ant-design/icons';
import { Badge, Button, Empty, Popover, Typography, theme } from 'antd';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type CSSProperties } from 'react';

import { RelativeTime } from '@/shared/RelativeTime';
import { useAppDispatch, useAppSelector } from '@/store/hooks';

import styles from './NotificationBell.module.css';
import {
  allNotificationsRead,
  notificationRead,
  selectNotifications,
  selectUnreadCount,
  type AppNotification,
} from './notificationsSlice';

type PanelStyle = CSSProperties & Record<`--bell-${string}`, string>;

export function bellLabel(unread: number): string {
  return unread > 0
    ? `Thông báo, ${String(unread)} chưa đọc`
    : 'Thông báo, không có thông báo chưa đọc';
}

function NotificationItem({
  item,
  onOpen,
}: {
  item: AppNotification;
  onOpen: (item: AppNotification) => void;
}) {
  return (
    <li>
      <button
        type="button"
        className={styles.item}
        onClick={() => {
          onOpen(item);
        }}
      >
        <span className={styles.itemHead}>
          {item.read ? null : (
            <>
              <span className={styles.dot} aria-hidden />
              <span className={styles.visuallyHidden}>Chưa đọc: </span>
            </>
          )}
          <Typography.Text strong={!item.read}>{item.title}</Typography.Text>
          {item.count > 1 ? (
            <Typography.Text type="secondary">{`(${String(item.count)} tin)`}</Typography.Text>
          ) : null}
        </span>
        <Typography.Text type="secondary" className={styles.body}>
          {item.body}
        </Typography.Text>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          <RelativeTime iso={item.createdAt} />
        </Typography.Text>
      </button>
    </li>
  );
}

function NotificationList({ onOpen }: { onOpen: (item: AppNotification) => void }) {
  const items = useAppSelector(selectNotifications);
  if (items.length === 0) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có thông báo" />;
  }
  return (
    <ul className={styles.list} aria-label="Danh sách thông báo">
      {items.map((item) => (
        <NotificationItem key={item.id} item={item} onOpen={onOpen} />
      ))}
    </ul>
  );
}

/**
 * Chuông ở Header (T16, D-058): `Badge` số chưa đọc, `Popover` danh sách (mới nhất trước).
 * - Click một mục → đánh dấu đã đọc, đóng, `router.push(link)` (sang route khác: Next tải segment
 *   trang mới, khác việc đổi URL trong cùng trang của D-046).
 * - "Đánh dấu tất cả đã đọc". Escape đóng và trả focus về nút chuông.
 * - Danh sách chỉ render khi mở: burst không render lại danh sách đang đóng; nút chỉ đọc con số.
 * - `aria-label` của nút có số chưa đọc; mục chưa đọc có chữ ẩn "Chưa đọc", không chỉ báo bằng màu.
 */
export function NotificationBell() {
  const unread = useAppSelector(selectUnreadCount);
  const dispatch = useAppDispatch();
  const router = useRouter();
  const { token } = theme.useToken();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const openItem = (item: AppNotification) => {
    dispatch(notificationRead(item.id));
    setOpen(false);
    router.push(item.link);
  };

  const panelStyle: PanelStyle = {
    '--bell-hover-bg': token.controlItemBgHover,
    '--bell-unread-dot': token.colorPrimary,
  };

  return (
    <Popover
      trigger="click"
      // `bottom` (không phải `bottomRight`): AntD chỉ cho dịch ngang (shiftX) với top/bottom. Dưới md
      // chuông không sát mép phải (còn nút tài khoản), `bottomRight` làm panel tràn mép trái ở 375 px.
      placement="bottom"
      open={open}
      onOpenChange={setOpen}
      classNames={{ container: styles.panel }}
      styles={{ container: panelStyle }}
      title={
        <div className={styles.header}>
          <span>Thông báo</span>
          <Button
            type="link"
            size="small"
            disabled={unread === 0}
            onClick={() => dispatch(allNotificationsRead())}
          >
            Đánh dấu tất cả đã đọc
          </Button>
        </div>
      }
      content={open ? <NotificationList onOpen={openItem} /> : null}
    >
      <Button
        ref={buttonRef}
        type="text"
        aria-label={bellLabel(unread)}
        aria-haspopup="dialog"
        aria-expanded={open}
        icon={
          <Badge count={unread} overflowCount={99} size="small">
            <BellOutlined style={{ fontSize: 16 }} />
          </Badge>
        }
      />
    </Popover>
  );
}
