import { act, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { deferred } from '@/test/msw';

import { chatInput, fab, renderChat } from './chat.test-utils';
import {
  chatPanelModule,
  findChatDialog,
  findPanelPending,
  queryPanelPending,
} from './chatPanel.test-utils';

vi.mock('./ChatPanel', async (importOriginal) =>
  (await import('./chatPanel.test-utils')).mockChatPanelModule(importOriginal),
);

describe('ChatWidget: mở chat khi panel chưa về (D-135, Q38)', () => {
  it('(6, C4, C6) bấm Fab khi chunk còn trên đường → "đang tải" có nhãn; panel tới → dialog, focus ô nhập', async () => {
    const gate = deferred();
    chatPanelModule.gate = gate.promise;
    const { user } = await renderChat({ desktop: true });

    await user.click(fab());
    const pending = await findPanelPending();
    expect(within(pending).getByText('Đang tải tin nhắn…')).toBeTruthy();
    expect(fab().getAttribute('aria-expanded')).toBe('true');
    // Panel chưa có trong DOM thì Fab không trỏ tới nó.
    expect(fab().hasAttribute('aria-controls')).toBe(false);

    await act(async () => {
      gate.resolve();
      await gate.promise;
    });
    const dialog = await findChatDialog();
    expect(queryPanelPending()).toBeNull();
    expect(fab().getAttribute('aria-controls')).toBe(dialog.id);
    await waitFor(() => {
      expect(document.activeElement).toBe(chatInput());
    });
  });
});
