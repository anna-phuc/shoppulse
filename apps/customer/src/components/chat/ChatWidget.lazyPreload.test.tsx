import { waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { chatDialog, chatInput, fab, renderChat } from './chat.test-utils';
import { chatPanelModule, queryPanelPending } from './chatPanel.test-utils';
import { loadChatPanel } from './chatPanelLoader';

vi.mock('./ChatPanel', async (importOriginal) =>
  (await import('./chatPanel.test-utils')).mockChatPanelModule(importOriginal),
);

describe('ChatWidget: tải trước theo ý định (D-135, Q35)', () => {
  it('(4, C3) trỏ chuột vào Fab → panel tải trước khi bấm; bấm → dialog hiện ngay, không qua "đang tải"', async () => {
    const { user } = await renderChat({ desktop: true });
    expect(chatPanelModule.loads).toBe(0);

    await user.hover(fab());
    expect(chatPanelModule.loads).toBe(1);
    // Chờ đúng promise dùng chung của loader (lần tải do trỏ chuột), không chờ theo thời gian.
    await loadChatPanel();

    await user.click(fab());
    expect(chatDialog()).toBeTruthy();
    expect(queryPanelPending()).toBeNull();
    expect(chatPanelModule.loads).toBe(1);
    await waitFor(() => {
      expect(document.activeElement).toBe(chatInput());
    });
  });
});
