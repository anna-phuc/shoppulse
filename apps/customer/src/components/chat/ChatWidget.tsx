'use client';

import ChatBubbleOutlineOutlined from '@mui/icons-material/ChatBubbleOutlineOutlined';
import Badge from '@mui/material/Badge';
import Drawer from '@mui/material/Drawer';
import Fab from '@mui/material/Fab';
import Paper from '@mui/material/Paper';
import type { Theme } from '@mui/material/styles';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useCallback, useId, useLayoutEffect, useRef, type KeyboardEvent } from 'react';

import { useChatDispatch, useChatState } from '@/contexts/ChatContext';
import { useT } from '@/contexts/LocaleContext';

import { ChatConnectionNotice } from './ChatConnectionNotice';
import { ChatHeader } from './ChatHeader';
import { ChatLiveRegion } from './ChatLiveRegion';
import { Composer } from './Composer';
import { MessageList } from './MessageList';
import { TypingIndicator } from './TypingIndicator';

/** Fab 56 px; trên màn nhỏ nằm trên `BottomNavigation` (56 px) cách 16 px. */
export const FAB_BOTTOM_MOBILE = 'calc(56px + 16px + env(safe-area-inset-bottom))';
/** Panel desktop nằm ngay trên Fab (24 + 56 + 16): Snackbar giữa đáy không che ô nhập. */
const PANEL_BOTTOM_DESKTOP = 96;

function ChatBody({ titleId }: { titleId: string }) {
  return (
    <>
      <ChatHeader titleId={titleId} />
      <ChatConnectionNotice />
      <MessageList />
      <TypingIndicator />
      <Composer />
    </>
  );
}

/**
 * Widget chat ở mọi trang đã đăng nhập (gắn trong `AppShell`, sống qua mọi lần chuyển trang; tin và nháp nằm ở
 * `ChatProvider` nên còn nguyên kể cả khi widget remount).
 * - `Fab` góc phải dưới + `Badge` số tin chưa đọc.
 * - Mobile (< md): `Drawer` toàn màn (modal, focus trap, Esc đóng).
 * - Desktop (≥ md): panel 380 × 560 **không modal** ngay trên Fab: vẫn bấm được trang phía sau (chuyển trang khi
 *   đang mở chat), Esc trong panel đóng (gắn ở `onKeyDown` của panel, không nghe trên `document`).
 * - Đóng → focus về phần tử đã mở widget nếu còn trong DOM (Fab khi mở bằng Fab), không thì Fab.
 *
 * Chọn nhánh bằng `useMediaQuery` (`noSsr`): widget chỉ render sau khi đăng nhập (AuthGate hiện màn chờ ở SSR),
 * nên không lệch hydrate như lý do D-118 tránh `useMediaQuery`.
 */
export function ChatWidget() {
  const { open, unread } = useChatState();
  const { openChat, closeChat } = useChatDispatch();
  const t = useT();
  const desktop = useMediaQuery((theme: Theme) => theme.breakpoints.up('md'), { noSsr: true });
  const panelId = useId();
  const titleId = useId();
  const fabRef = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(open);

  const restoreFocus = useCallback(() => {
    const target = returnTo.current?.isConnected ? returnTo.current : fabRef.current;
    returnTo.current = null;
    target?.focus();
  }, []);

  // Layout effect của widget chạy trước effect (passive) focus ô nhập của Composer, nên lúc mở
  // `document.activeElement` vẫn là phần tử đã mở widget. Đóng: panel desktop gỡ ngay nên trả focus ngay; Drawer
  // mobile còn chạy hiệu ứng đóng và Modal còn làm trơ (`inert`/`aria-hidden`) phần còn lại của trang, nên trả
  // focus ở `onExited`.
  useLayoutEffect(() => {
    if (open === wasOpen.current) return;
    wasOpen.current = open;
    if (open) {
      const active = document.activeElement;
      returnTo.current = active instanceof HTMLElement && active !== document.body ? active : null;
      return;
    }
    if (desktop) restoreFocus();
  }, [open, desktop, restoreFocus]);

  const onPanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    closeChat();
  };

  const fabLabel = unread > 0 ? t('chat.fabUnread', { count: unread }) : t('chat.fab');

  return (
    <>
      <ChatLiveRegion />
      <Fab
        ref={fabRef}
        color="primary"
        aria-label={fabLabel}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-haspopup="dialog"
        onClick={() => {
          if (open) closeChat();
          else openChat();
        }}
        sx={{
          position: 'fixed',
          right: { xs: 16, md: 24 },
          bottom: { xs: FAB_BOTTOM_MOBILE, sm: FAB_BOTTOM_MOBILE, md: 24 },
          zIndex: (theme) => theme.zIndex.speedDial,
        }}
      >
        {/* Chỉ render Badge khi có tin chưa đọc: Badge ẩn (`badgeContent` 0) vẫn giữ số cũ trong DOM để chạy
            hiệu ứng thu nhỏ, nên chữ trong nút ("2") không còn khớp tên đọc được "Chat với shop" (WCAG 2.5.3). */}
        {unread > 0 ? (
          <Badge badgeContent={unread} max={99} color="error" overlap="circular">
            <ChatBubbleOutlineOutlined />
          </Badge>
        ) : (
          <ChatBubbleOutlineOutlined />
        )}
      </Fab>

      {desktop ? (
        open ? (
          <Paper
            id={panelId}
            role="dialog"
            aria-modal="false"
            aria-labelledby={titleId}
            elevation={8}
            onKeyDown={onPanelKeyDown}
            sx={{
              position: 'fixed',
              right: 24,
              bottom: PANEL_BOTTOM_DESKTOP,
              width: 380,
              height: 560,
              maxHeight: `calc(100dvh - ${String(PANEL_BOTTOM_DESKTOP)}px - 72px)`,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              zIndex: (theme) => theme.zIndex.speedDial,
            }}
          >
            <ChatBody titleId={titleId} />
          </Paper>
        ) : null
      ) : (
        <Drawer
          anchor="bottom"
          open={open}
          onClose={closeChat}
          // Tự trả focus (effect ở trên) để hai nhánh cùng một luật.
          disableRestoreFocus
          slotProps={{
            transition: { onExited: restoreFocus },
            paper: {
              id: panelId,
              role: 'dialog',
              'aria-modal': true,
              'aria-labelledby': titleId,
              sx: { height: '100dvh', display: 'flex', flexDirection: 'column' },
            },
          }}
        >
          <ChatBody titleId={titleId} />
        </Drawer>
      )}
    </>
  );
}
