import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { at, makeConversation } from './chat.fixtures';
import {
  chatDialog,
  chatInput,
  fab,
  findFab,
  openByFab,
  queryChatDialog,
  renderChat,
} from './chat.test-utils';
import { chatPanelModule, findChatDialog, queryPanelPending } from './chatPanel.test-utils';

vi.mock('./ChatPanel', async (importOriginal) =>
  (await import('./chatPanel.test-utils')).mockChatPanelModule(importOriginal),
);

/**
 * D-135: panel chat (Paper/Drawer + nội dung) tải lười; Fab, Badge, live region tải cùng trang. Đếm số lần module
 * `./ChatPanel` được tải bằng factory của `vi.mock`. Vitest chạy các `it` trong một file theo thứ tự khai báo:
 * test (1) phải đứng đầu vì nó cần "chưa tải lần nào" (các test sau tải panel). Đổi thứ tự thì (1) đỏ, không
 * xanh nhầm.
 */
describe('ChatWidget: panel tải lười (D-135)', () => {
  it('(1, C1, C2) đăng nhập: Fab và badge tin chưa đọc có ngay, panel chưa tải', async () => {
    const { conv } = await renderChat({
      desktop: true,
      conversation: makeConversation({ unreadByCustomer: 2, lastMessageAt: at(2) }),
    });
    await conv.counter.until(1);
    await findFab('Chat với shop, 2 tin chưa đọc');
    expect(screen.getByText('2')).toBeTruthy();
    expect(queryChatDialog()).toBeNull();
    expect(chatPanelModule.loads).toBe(0);
  });

  it('(2) bấm Fab: tải panel một lần, mở dialog "Chat với shop", focus ô nhập, aria-controls trỏ tới panel', async () => {
    const { user } = await renderChat({ desktop: true });
    await user.click(fab());
    const dialog = await findChatDialog();
    await waitFor(() => {
      expect(document.activeElement).toBe(chatInput());
    });
    expect(fab().getAttribute('aria-controls')).toBe(dialog.id);
    expect(chatPanelModule.loads).toBe(1);
  });

  it('(3, C5) Esc đóng, focus về Fab; mở lại: panel hiện ngay (không qua "đang tải"), không tải lại', async () => {
    const { user } = await renderChat({ desktop: true });
    await openByFab(user);
    await user.keyboard('{Escape}');
    expect(queryChatDialog()).toBeNull();
    expect(document.activeElement).toBe(fab());
    expect(fab().hasAttribute('aria-controls')).toBe(false);

    await user.click(fab());
    expect(chatDialog()).toBeTruthy();
    expect(queryPanelPending()).toBeNull();
    expect(chatPanelModule.loads).toBe(1);
  });

  it('(5) mobile: Drawer giữ aria-modal và focus trap; Esc đóng, focus về Fab', async () => {
    const { user } = await renderChat();
    await openByFab(user);
    const dialog = chatDialog();
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    // Focus trap: Tab, Shift+Tab nhiều vòng vẫn ở trong Drawer.
    for (let i = 0; i < 6; i += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    for (let i = 0; i < 6; i += 1) {
      await user.tab({ shift: true });
      expect(dialog.contains(document.activeElement)).toBe(true);
    }

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(queryChatDialog()).toBeNull();
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(fab());
    });
  });
});
