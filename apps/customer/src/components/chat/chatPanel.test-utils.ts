import { screen } from '@testing-library/react';

/**
 * Điều khiển module `./ChatPanel` trong test tải lười (D-135). Mỗi file test dùng:
 *
 * ```ts
 * vi.mock('./ChatPanel', async (importOriginal) =>
 *   (await import('./chatPanel.test-utils')).mockChatPanelModule(importOriginal),
 * );
 * ```
 *
 * - `loads`: số lần module panel được tải (factory chạy). Vitest chỉ chạy factory một lần cho mỗi lần tải thành
 *   công trong một file, nên các test cần "chưa tải" nằm ở file riêng (`ChatWidget.lazy*.test.tsx`).
 * - `gate`: promise do test giữ; module chưa về cho tới khi thả (mạng chậm).
 * - `failNext`: số lần tải tới sẽ lỗi (mạng rớt, chunk cũ sau deploy).
 */
export const chatPanelModule = {
  loads: 0,
  gate: null as Promise<void> | null,
  failNext: 0,
};

export async function mockChatPanelModule<T>(importOriginal: () => Promise<T>): Promise<T> {
  chatPanelModule.loads += 1;
  if (chatPanelModule.gate) await chatPanelModule.gate;
  if (chatPanelModule.failNext > 0) {
    chatPanelModule.failNext -= 1;
    throw new Error('Tải chunk ChatPanel lỗi (giả)');
  }
  return importOriginal();
}

/** Khung "đang tải" hiện khi mở chat trước khi panel về. */
export const queryPanelPending = () => screen.queryByRole('status', { name: 'Chat với shop' });
export const findPanelPending = () => screen.findByRole('status', { name: 'Chat với shop' });
export const findChatDialog = () => screen.findByRole('dialog', { name: 'Chat với shop' });
