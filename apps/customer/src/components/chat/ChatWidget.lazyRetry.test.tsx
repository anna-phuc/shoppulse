import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  chatPanelModule,
  findChatDialog,
  findPanelPending,
  queryPanelPending,
} from './chatPanel.test-utils';
import { deferred } from '@/test/msw';

import { chatInput, renderChat } from './chat.test-utils';

vi.mock('./ChatPanel', async (importOriginal) =>
  (await import('./chatPanel.test-utils')).mockChatPanelModule(importOriginal),
);

describe('ChatWidget: tải panel lỗi (D-135, Q40)', () => {
  it('(8, C8) tải panel lỗi → báo lỗi + "Thử lại"; bấm → tải lại (import mới), panel mở, focus ô nhập', async () => {
    // Giữ lần tải đầu tới khi đã mở chat: lần tải do trỏ chuột (tải trước) và lần do mở dùng chung một promise,
    // rồi mới cho lần đó lỗi. Không giữ thì lần tải trước lỗi im lặng và lần mở tự tải lại.
    const gate = deferred();
    chatPanelModule.gate = gate.promise;
    const { user } = await renderChat({ desktop: true });

    await user.click(screen.getByRole('button', { name: /^Chat với shop/ }));
    const pending = await findPanelPending();
    chatPanelModule.failNext = 1;
    await act(async () => {
      gate.resolve();
      await gate.promise;
    });
    await within(pending).findByText('Không tải được tin nhắn. Kiểm tra kết nối mạng rồi thử lại.');
    expect(chatPanelModule.loads).toBe(1);

    await user.click(within(pending).getByRole('button', { name: 'Thử lại' }));
    expect(await findChatDialog()).toBeTruthy();
    expect(queryPanelPending()).toBeNull();
    expect(chatPanelModule.loads).toBe(2);
    await waitFor(() => {
      expect(document.activeElement).toBe(chatInput());
    });
  });
});
