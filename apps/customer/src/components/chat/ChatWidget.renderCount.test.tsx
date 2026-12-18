import { act, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type * as AppHeaderModule from '@/components/layout/AppHeader';
import type * as OrdersScreenModule from '@/components/orders/OrdersScreen';
import { OrdersScreen } from '@/components/orders/OrdersScreen';
import { useChatDispatch, useChatState } from '@/contexts/ChatContext';
import { server } from '@/test/msw';
import { setLocation } from '@/test/navigation';
import { makeOrder, serveMyOrders } from '@/test/orders';

import { makeMessages } from './chat.fixtures';
import type * as MessageListModule from './MessageList';
import type * as SendButtonModule from './SendButton';
import {
  chatDialog,
  chatInput,
  emitChat,
  openByFab,
  renderChat,
  shopMessage,
} from './chat.test-utils';

/**
 * Test bắt buộc 2 của T19 (D-107, D-117): tin mới đến → AppBar và danh sách đơn **không** render lại; nút gửi
 * (chỉ dùng dispatch) không render lại. Đếm bằng cách thay module bằng bản bọc **chính** component thật
 * (`countingComponent`: gọi hàm component trong wrapper, giữ `memo`), không thêm code chỉ để test. Đối chứng:
 * `MessageList` (consumer của ChatState) có render lại, để probe chết không làm test xanh giả.
 */
const renders = vi.hoisted(() => ({ header: 0, orders: 0, send: 0, list: 0 }));

vi.mock('@/components/layout/AppHeader', async () => {
  const actual = await vi.importActual<typeof AppHeaderModule>('@/components/layout/AppHeader');
  const { countingComponent } = await import('./chat.test-utils');
  return {
    AppHeader: countingComponent(actual.AppHeader, () => {
      renders.header += 1;
    }),
  };
});
vi.mock('@/components/orders/OrdersScreen', async () => {
  const actual = await vi.importActual<typeof OrdersScreenModule>(
    '@/components/orders/OrdersScreen',
  );
  const { countingComponent } = await import('./chat.test-utils');
  return {
    ...actual,
    OrdersScreen: countingComponent(actual.OrdersScreen, () => {
      renders.orders += 1;
    }),
  };
});
vi.mock('./SendButton', async () => {
  const actual = await vi.importActual<typeof SendButtonModule>('./SendButton');
  const { countingComponent } = await import('./chat.test-utils');
  return {
    SendButton: countingComponent(actual.SendButton, () => {
      renders.send += 1;
    }),
  };
});
vi.mock('./MessageList', async () => {
  const actual = await vi.importActual<typeof MessageListModule>('./MessageList');
  const { countingComponent } = await import('./chat.test-utils');
  return {
    MessageList: countingComponent(actual.MessageList, () => {
      renders.list += 1;
    }),
  };
});

const probes = { state: 0, dispatch: 0 };
type ProbeProps = { onRender: () => void };
function ChatStateProbe({ onRender }: ProbeProps) {
  useChatState();
  onRender();
  return null;
}
function ChatDispatchProbe({ onRender }: ProbeProps) {
  useChatDispatch();
  onRender();
  return null;
}

async function setup() {
  setLocation('/orders');
  server.use(serveMyOrders({ processing: [makeOrder(1024), makeOrder(1025)] }));
  const view = await renderChat({
    history: makeMessages(1, 3),
    desktop: true,
    page: (
      <>
        <OrdersScreen />
        <ChatStateProbe onRender={() => (probes.state += 1)} />
        <ChatDispatchProbe onRender={() => (probes.dispatch += 1)} />
      </>
    ),
  });
  await screen.findByRole('link', { name: /#SP1025\b/ });
  await openByFab(view.user);
  await within(chatDialog()).findByText('Tin 3');
  // Nháp có chữ: nút gửi đang bật, ổn định.
  act(() => {
    chatInput().focus();
  });
  return view;
}

describe('ChatWidget: render count', () => {
  it('(2, M8, M9) tin mới, typing, presence, đã xem → AppBar, danh sách đơn, nút gửi không render lại', async () => {
    const { client, user } = await setup();
    await user.type(chatInput(), 'đang hỏi');
    const before = { ...renders };

    emitChat(
      client,
      { event: 'chat:message', payload: shopMessage(4) },
      { event: 'chat:typing', payload: { sender: 'admin', isTyping: true } },
    );
    emitChat(client, { event: 'chat:message', payload: shopMessage(5) });
    emitChat(client, { event: 'chat:message', payload: shopMessage(6) });
    emitChat(client, { event: 'presence:admins', payload: { online: true } });
    emitChat(client, {
      event: 'chat:read',
      payload: { reader: 'admin', readAt: '2026-12-18T09:00:00.000Z' },
    });
    await within(chatDialog()).findByText('Tin 6');

    expect(renders.header).toBe(before.header);
    expect(renders.orders).toBe(before.orders);
    expect(renders.send).toBe(before.send);
    // Đối chứng: danh sách tin có render lại.
    expect(renders.list).toBeGreaterThan(before.list);
  });

  it('(M21) đổi trạng thái kết nối → consumer của ChatState/ChatDispatch không render lại', async () => {
    const { client } = await setup();
    const before = { ...probes, header: renders.header };
    act(() => {
      client.emitStatus('connecting');
    });
    act(() => {
      client.emitStatus('connected');
    });
    act(() => {
      client.emitStatus('reconnecting', 1);
    });
    act(() => {
      client.emitStatus('connected');
    });
    expect(probes.state).toBe(before.state);
    expect(probes.dispatch).toBe(before.dispatch);
    // AppHeader tự nó không render lại (chỉ huy hiệu kết nối bên trong nó).
    expect(renders.header).toBe(before.header);
  });
});
