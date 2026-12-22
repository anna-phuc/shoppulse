'use client';

import ChatBubbleOutlineOutlined from '@mui/icons-material/ChatBubbleOutlineOutlined';
import Badge from '@mui/material/Badge';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Fab from '@mui/material/Fab';
import Paper from '@mui/material/Paper';
import type { Theme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from 'react';

import { useChatDispatch, useChatState } from '@/contexts/ChatContext';
import { useT } from '@/contexts/LocaleContext';

import { ChatLiveRegion } from './ChatLiveRegion';
import {
  chatPanelServerSnapshot,
  chatPanelSnapshot,
  loadChatPanel,
  preloadChatPanelProps,
  subscribeChatPanel,
} from './chatPanelLoader';

/** Fab 56 px; trên màn nhỏ nằm trên `BottomNavigation` (56 px) cách 16 px. */
export const FAB_BOTTOM_MOBILE = 'calc(56px + 16px + env(safe-area-inset-bottom))';
/** Cùng mốc với panel desktop (`ChatPanel`): khung "đang mở" nằm đúng chỗ panel sẽ hiện. */
const LOADING_BOTTOM_DESKTOP = 96;

/**
 * Mở chat trước khi chunk của panel về (mạng chậm): khung nhỏ cùng chỗ với panel, `role="status"` mang tên
 * "Chat với shop" để trình đọc màn hình đọc "Đang tải tin nhắn…" (Q38). Tải lỗi: báo lỗi + "Thử lại" (tạo lần
 * tải mới, Q40). Panel tới thì Composer tự focus ô nhập; nháp điền sẵn ("Hỏi shop") nằm ở ChatState nên còn
 * nguyên.
 */
function ChatPanelPending({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  const t = useT();
  return (
    <Paper
      elevation={8}
      role="status"
      aria-label={t('chat.title')}
      sx={{
        position: 'fixed',
        right: { xs: 16, md: 24 },
        bottom: { xs: `calc(${FAB_BOTTOM_MOBILE} + 72px)`, md: LOADING_BOTTOM_DESKTOP },
        display: 'flex',
        alignItems: 'center',
        gap: 1.5,
        px: 2,
        py: 1.5,
        zIndex: (theme) => theme.zIndex.speedDial,
      }}
    >
      {failed ? (
        <>
          <Typography variant="body2">{t('chat.loadError')}</Typography>
          <Button size="small" onClick={onRetry}>
            {t('chat.retryLoad')}
          </Button>
        </>
      ) : (
        <>
          <CircularProgress size={20} aria-hidden />
          <Typography variant="body2">{t('chat.loading')}</Typography>
        </>
      )}
    </Paper>
  );
}

/**
 * Widget chat ở mọi trang đã đăng nhập (gắn trong `AppShell`, sống qua mọi lần chuyển trang; tin và nháp nằm ở
 * `ChatProvider` nên còn nguyên kể cả khi widget remount).
 * - `Fab` góc phải dưới + `Badge` số tin chưa đọc + live region: tải cùng trang.
 * - Panel (`ChatPanel`: Paper desktop / Drawer mobile và nội dung) **tải lười** (D-135): tải trước khi người dùng
 *   trỏ, focus hoặc chạm vào nút mở chat; mở trước khi chunk về thì hiện khung "đang tải" (`role="status"`).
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
  // Panel đã tải (lần mount trước, hoặc tải trước theo ý định) thì render ngay, không qua trạng thái đang tải.
  const { status, Panel } = useSyncExternalStore(
    subscribeChatPanel,
    chatPanelSnapshot,
    chatPanelServerSnapshot,
  );

  // Mở chat bằng bất kỳ nút nào (Fab, header, BottomNav, chi tiết đơn) mà panel chưa có thì tải. Chỉ chạy khi
  // `open` đổi: tải lỗi thì không tự thử lại liên tục, người dùng bấm "Thử lại" hoặc đóng rồi mở lại.
  useEffect(() => {
    if (open) void loadChatPanel();
  }, [open]);

  const restoreFocus = useCallback(() => {
    const target = returnTo.current?.isConnected ? returnTo.current : fabRef.current;
    returnTo.current = null;
    target?.focus();
  }, []);

  // Layout effect của widget chạy trước effect (passive) focus ô nhập của Composer, nên lúc mở
  // `document.activeElement` vẫn là phần tử đã mở widget. Đóng: panel desktop gỡ ngay nên trả focus ngay; Drawer
  // mobile còn chạy hiệu ứng đóng và Modal còn làm trơ (`inert`/`aria-hidden`) phần còn lại của trang, nên trả
  // focus ở `onExited`. Panel tới trễ (đang tải): Composer mount lúc đó và tự focus ô nhập.
  useLayoutEffect(() => {
    if (open === wasOpen.current) return;
    wasOpen.current = open;
    if (open) {
      const active = document.activeElement;
      returnTo.current = active instanceof HTMLElement && active !== document.body ? active : null;
      return;
    }
    if (desktop || !Panel) restoreFocus();
  }, [open, desktop, Panel, restoreFocus]);

  const fabLabel = unread > 0 ? t('chat.fabUnread', { count: unread }) : t('chat.fab');

  return (
    <>
      <ChatLiveRegion />
      <Fab
        ref={fabRef}
        color="primary"
        aria-label={fabLabel}
        aria-expanded={open}
        // Chỉ trỏ tới panel khi panel thật sự có trong DOM (đang tải thì chưa có).
        aria-controls={open && Panel ? panelId : undefined}
        aria-haspopup="dialog"
        {...preloadChatPanelProps}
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

      {Panel ? (
        <Panel
          open={open}
          desktop={desktop}
          panelId={panelId}
          titleId={titleId}
          onClose={closeChat}
          onExited={restoreFocus}
        />
      ) : open ? (
        <ChatPanelPending failed={status === 'failed'} onRetry={() => void loadChatPanel()} />
      ) : null}
    </>
  );
}
