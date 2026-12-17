import type {
  AckResult,
  ConversationListItem,
  Message,
  SyncedEvent,
} from '@shoppulse/shared-types';
import { act, screen, within } from '@testing-library/react';
import { expect } from 'vitest';

import { mockOrdersApi, page } from '@/features/orders/orders.fixtures';
import { createFakeClientFactory, type FakeRealtimeClient } from '@/socket/fakeRealtimeClient';
import { socketConnect } from '@/socket/socketActions';
import { startHistory } from '@/test/navigation';
import { authenticated, renderWithStore } from '@/test/render';

import { mockInboxApi, pagedHistory } from './inbox.fixtures';
import { InboxPage } from './InboxPage';

export type InboxSetup = {
  conversations: ConversationListItem[];
  /** Lịch sử theo id hội thoại (cũ → mới); server giả phân trang ngược như thật. */
  histories?: Record<string, Message[]>;
  url?: string;
  /** Thay server giả của lịch sử (giữ response bằng `deferred`…). */
  messages?: Parameters<typeof mockInboxApi>[0]['messages'];
  /** `GET /orders` cho cột tóm tắt; mặc định khách chưa có đơn. */
  orders?: Parameters<typeof mockOrdersApi>[0]['list'];
};

/** Render `InboxPage` với store thật, client realtime giả đã `connected`, MSW cho REST. */
export function setupInbox({
  conversations,
  histories = {},
  url = '/admin/inbox',
  messages,
  orders = () => page([]),
}: InboxSetup) {
  const ordersCalls = mockOrdersApi({ list: orders });
  const calls = mockInboxApi({
    conversations: () => conversations,
    messages: messages ?? ((id, requestUrl) => pagedHistory(histories[id] ?? [])(requestUrl)),
  });
  const factory = createFakeClientFactory();
  startHistory(['/admin', url]);
  const view = renderWithStore(<InboxPage />, {
    auth: authenticated(),
    realtime: { createClient: factory.createClient },
  });
  act(() => {
    view.store.dispatch(socketConnect());
  });
  const client = factory.clients[0];
  if (!client) throw new Error('Không có client realtime');
  act(() => {
    client.emitStatus('connected');
  });
  const receive = (...events: SyncedEvent[]) => {
    act(() => {
      client.emitBatch(events);
    });
  };
  return { ...view, calls, ordersCalls, client, receive };
}

/** Sự kiện không ack đã gửi, lọc theo tên. */
export const sentOf = (client: FakeRealtimeClient, event: 'chat:read' | 'chat:typing') =>
  client.sent.filter((item) => item.event === event).map((item) => item.payload);

/** Lời gọi `chat:send` đã gửi. */
export const sendsOf = (client: FakeRealtimeClient) =>
  client.emitted
    .filter((item) => item.event === 'chat:send')
    .map((item) => item.payload as { conversationId: string; text: string; clientId: string });

/** Ack của `chat:send` giữ tới khi test trả lời. */
export function holdSendAcks(client: FakeRealtimeClient) {
  const pending: ((result: AckResult<Message>) => void)[] = [];
  client.ackHandlers['chat:send'] = () =>
    new Promise((resolve) => {
      pending.push(resolve);
    });
  return {
    get waiting() {
      return pending.length;
    },
    reply: async (result: AckResult<Message>) => {
      const next = pending.shift();
      if (!next) throw new Error('Không có ack chat:send nào đang chờ');
      await act(async () => {
        next(result);
        await Promise.resolve();
      });
    },
  };
}

export const conversationButton = (name: string | RegExp) =>
  within(screen.getByRole('list', { name: 'Danh sách hội thoại' })).getByRole('button', { name });

export const messageLog = () => screen.getByTestId('message-scroll');

export const composer = () => screen.getByRole('textbox', { name: 'Nội dung tin nhắn' });

/** Bong bóng có đúng nội dung `text`. */
export function bubblesWithText(text: string): HTMLElement[] {
  return within(messageLog())
    .queryAllByText(text, { selector: 'div' })
    .map((node) => {
      const item = node.closest('li');
      expect(item).not.toBeNull();
      return item as HTMLElement;
    });
}

/**
 * jsdom không tính layout. Giả lập vùng cuộn của khung chat: mỗi `<li>` (tin hoặc nhãn ngày) cao
 * `rowHeight`, vùng nhìn thấy cao `clientHeight`, `scrollTop` bị kẹp trong [0, scrollHeight −
 * clientHeight] như trình duyệt. Chỉ áp cho phần tử `data-testid="message-scroll"`.
 */
export function mockChatGeometry({ rowHeight = 40, clientHeight = 400 } = {}) {
  const proto = HTMLElement.prototype;
  const positions = new WeakMap<Element, number>();
  const isChat = (element: Element) =>
    element instanceof HTMLElement && element.dataset.testid === 'message-scroll';
  const heightOf = (element: Element) => element.querySelectorAll('li').length * rowHeight;

  Object.defineProperty(proto, 'scrollHeight', {
    configurable: true,
    get(this: Element) {
      return isChat(this) ? heightOf(this) : 0;
    },
  });
  Object.defineProperty(proto, 'clientHeight', {
    configurable: true,
    get(this: Element) {
      return isChat(this) ? clientHeight : 0;
    },
  });
  Object.defineProperty(proto, 'scrollTop', {
    configurable: true,
    get(this: Element) {
      return positions.get(this) ?? 0;
    },
    set(this: Element, value: number) {
      const max = isChat(this) ? Math.max(0, heightOf(this) - clientHeight) : 0;
      positions.set(this, Math.min(Math.max(0, value), max));
    },
  });

  return {
    rowHeight,
    clientHeight,
    /** Gỡ các accessor giả trên `HTMLElement.prototype`; bản gốc ở `Element.prototype` lại có hiệu lực. */
    restore() {
      Reflect.deleteProperty(proto, 'scrollHeight');
      Reflect.deleteProperty(proto, 'clientHeight');
      Reflect.deleteProperty(proto, 'scrollTop');
    },
  };
}
