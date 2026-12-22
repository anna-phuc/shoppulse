'use client';

import Drawer from '@mui/material/Drawer';
import Paper from '@mui/material/Paper';
import type { KeyboardEvent } from 'react';

import { ChatConnectionNotice } from './ChatConnectionNotice';
import { ChatHeader } from './ChatHeader';
import { Composer } from './Composer';
import { MessageList } from './MessageList';
import { TypingIndicator } from './TypingIndicator';

/** Panel desktop nằm ngay trên Fab (24 + 56 + 16): Snackbar giữa đáy không che ô nhập. */
export const PANEL_BOTTOM_DESKTOP = 96;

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

export type ChatPanelProps = {
  open: boolean;
  desktop: boolean;
  panelId: string;
  titleId: string;
  onClose: () => void;
  /** Drawer mobile đóng xong (hết hiệu ứng): `ChatWidget` trả focus. */
  onExited: () => void;
};

/**
 * Phần nặng của widget chat (D-135): khung panel (Paper desktop / Drawer mobile, kéo theo Modal, FocusTrap) và
 * nội dung (TextField, danh sách tin). Tải lười bằng `chatPanelLoader` khi người dùng sắp mở chat, nên không
 * nằm trong first-load của các trang chính. Fab, Badge và live region ở lại `ChatWidget`.
 * - Desktop (≥ md): panel 380 × 560 **không modal** ngay trên Fab, Esc trong panel đóng (gắn ở `onKeyDown` của
 *   panel, không nghe trên `document`).
 * - Mobile (< md): `Drawer` toàn màn (modal, focus trap, Esc đóng).
 */
export function ChatPanel({ open, desktop, panelId, titleId, onClose, onExited }: ChatPanelProps) {
  const onPanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    onClose();
  };

  if (desktop) {
    return open ? (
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
    ) : null;
  }

  return (
    <Drawer
      anchor="bottom"
      open={open}
      onClose={onClose}
      // Tự trả focus (effect của ChatWidget) để hai nhánh cùng một luật.
      disableRestoreFocus
      slotProps={{
        transition: { onExited },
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
  );
}
