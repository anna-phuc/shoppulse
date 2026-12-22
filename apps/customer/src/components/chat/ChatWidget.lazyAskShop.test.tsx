import { act, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { OrderDetailScreen } from '@/components/orders/OrderDetailScreen';
import { api, deferred, server } from '@/test/msw';
import { setLocation } from '@/test/navigation';
import { makeOrderDetail } from '@/test/orders';

import { chatInput, renderChat } from './chat.test-utils';
import {
  chatPanelModule,
  findChatDialog,
  findPanelPending,
  queryPanelPending,
} from './chatPanel.test-utils';

vi.mock('./ChatPanel', async (importOriginal) =>
  (await import('./chatPanel.test-utils')).mockChatPanelModule(importOriginal),
);

describe('ChatWidget: "Hỏi shop" khi panel chưa về (D-135, Q40)', () => {
  it('(7, C7) bấm "Hỏi shop về đơn này" khi chunk còn trên đường → "đang tải"; panel tới → ô có "Đơn SP1024: ", có focus', async () => {
    const order = makeOrderDetail(1024);
    setLocation(`/orders/${order.id}`);
    server.use(http.get(api(`/orders/${order.id}`), () => HttpResponse.json(order)));
    const gate = deferred();
    chatPanelModule.gate = gate.promise;
    const { user } = await renderChat({ page: <OrderDetailScreen id={order.id} /> });

    await user.click(await screen.findByRole('button', { name: 'Hỏi shop về đơn này' }));
    expect(await findPanelPending()).toBeTruthy();

    await act(async () => {
      gate.resolve();
      await gate.promise;
    });
    expect(await findChatDialog()).toBeTruthy();
    expect(queryPanelPending()).toBeNull();
    expect((chatInput() as HTMLTextAreaElement).value).toBe('Đơn SP1024: ');
    await waitFor(() => {
      expect(document.activeElement).toBe(chatInput());
    });
  });
});
