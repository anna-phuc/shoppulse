import type { AckData, AckEvents, EmitPayload } from '@shoppulse/realtime-client';
import type { AckResult, ChatSendPayload, Conversation, Message } from '@shoppulse/shared-types';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { memo, type ComponentType, type ReactElement, type ReactNode } from 'react';
import { expect, vi } from 'vitest';

import { AppShell } from '@/components/layout/AppShell';
import { onlyFakeClient, type FakeRealtimeClient } from '@/test/FakeRealtimeClient';
import { api, deferred, server } from '@/test/msw';
import { envelope, renderSignedIn } from '@/test/orders';
import { createRequestCounter } from '@/test/requestWaiter';

import { CONVERSATION_ID, makeConversation, makeMessage } from './chat.fixtures';

// ------------------------------------------------------------------ màn hình

/**
 * Giả màn hình ≥ md (900 px) cho `useMediaQuery` của widget (panel desktop). `setup.ts` gỡ ở `afterEach`
 * (`vi.unstubAllGlobals`).
 */
export function emulateDesktop(): void {
  vi.stubGlobal('matchMedia', (query: string): MediaQueryList => ({
    matches: query.includes('min-width:900px'),
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }));
}

/** Đặt trạng thái hiện/ẩn của tab rồi phát `visibilitychange`. */
export function setPageVisible(visible: boolean): void {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (visible ? 'visible' : 'hidden'),
  });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

// ------------------------------------------------------------------ server

/** `GET /me/conversation` đếm request; `respond` đổi được câu trả lời giữa test. */
export function conversationEndpoint(conversation: Conversation = makeConversation()) {
  const counter = createRequestCounter();
  let respond: () => Response | Promise<Response> = () => HttpResponse.json(conversation);
  const handler = http.get(api('/me/conversation'), () => {
    counter.hit();
    return respond();
  });
  return {
    handler,
    counter,
    set(next: () => Response | Promise<Response>) {
      respond = next;
    },
  };
}

/**
 * `GET /conversations/:id/messages` phân trang ngược như server trên `history` (đổi được giữa test qua
 * `history.splice`/`push`). `gate(url)` có thể trả Promise để giữ response.
 */
export function historyEndpoint(history: Message[] = []) {
  const counter = createRequestCounter();
  const urls: URL[] = [];
  let gate: (url: URL) => unknown = () => undefined;
  let fail: ((url: URL) => Response | null) | null = null;
  const handler = http.get(api('/conversations/:id/messages'), async ({ request }) => {
    const url = new URL(request.url);
    urls.push(url);
    counter.hit();
    await gate(url);
    const failure = fail?.(url) ?? null;
    if (failure) return failure;
    const limit = Number(url.searchParams.get('limit') ?? '30');
    const before = url.searchParams.get('before');
    const end = before === null ? history.length : history.findIndex((m) => m.id === before);
    const start = Math.max(0, end - limit);
    return HttpResponse.json({ items: history.slice(start, end), hasMore: start > 0 });
  });
  return {
    handler,
    counter,
    urls,
    history,
    setGate(next: (url: URL) => unknown) {
      gate = next;
    },
    setFailure(next: ((url: URL) => Response | null) | null) {
      fail = next;
    },
  };
}

// ------------------------------------------------------------------ render

export type ChatSetup = {
  conversation?: Conversation;
  history?: Message[];
  page?: ReactNode;
  desktop?: boolean;
  /** Chỉnh endpoint trước khi đăng nhập (ví dụ cho `/me/conversation` lỗi ngay lần đầu). */
  prepare?: (endpoints: {
    conv: ReturnType<typeof conversationEndpoint>;
    hist: ReturnType<typeof historyEndpoint>;
  }) => void;
};

/**
 * Đăng nhập rồi render `AppShell` (có ChatWidget) quanh `page`. Trả client giả, endpoint đếm request và
 * `user` của user-event.
 */
export async function renderChat({
  conversation,
  history = [],
  page = <p>Trang</p>,
  desktop = false,
  prepare,
}: ChatSetup = {}) {
  if (desktop) emulateDesktop();
  // Mặc định hội thoại khớp lịch sử: `lastMessageAt` = tin cuối, không có gì chưa đọc.
  const conv = conversationEndpoint(
    conversation ?? makeConversation({ lastMessageAt: history.at(-1)?.createdAt ?? null }),
  );
  const hist = historyEndpoint(history);
  prepare?.({ conv, hist });
  server.use(conv.handler, hist.handler);
  let shellKey = 0;
  const view = await renderSignedIn(<AppShell key={shellKey}>{page}</AppShell>);
  return {
    ...view,
    client: onlyFakeClient(),
    conv,
    hist,
    user: userEvent.setup(),
    /** Render lại với một `AppShell` **mới** (key khác): widget unmount rồi mount lại. */
    remountShell: (next: ReactElement) => {
      shellKey += 1;
      view.rerender(<AppShell key={shellKey}>{next}</AppShell>);
    },
  };
}

// ------------------------------------------------------------------ truy vấn màn hình

export const fab = () => screen.getByRole('button', { name: /^Chat với shop/ });
export const findFab = (name: string | RegExp = /^Chat với shop/) =>
  screen.findByRole('button', { name });
export const chatDialog = () => screen.getByRole('dialog', { name: 'Chat với shop' });
export const queryChatDialog = () => screen.queryByRole('dialog', { name: 'Chat với shop' });
export const chatInput = () => screen.getByRole('textbox', { name: 'Nội dung tin nhắn' });
export const sendButton = () => screen.getByRole('button', { name: 'Gửi' });
export const liveText = () => screen.getByTestId('chat-live').textContent;
export const EMPTY_TEXT = 'Chưa có tin nhắn nào. Hãy hỏi shop bất cứ điều gì!';
export const LOAD_ERROR = 'Không tải được tin nhắn. Kiểm tra kết nối mạng rồi thử lại.';

/** Mở widget bằng Fab và chờ ô nhập nhận focus. */
export async function openByFab(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(fab());
  await waitFor(() => {
    expect(document.activeElement).toBe(chatInput());
  });
}

// ------------------------------------------------------------------ socket

/** Phát sự kiện chat server → client (trong `act`). */
export function emitChat(
  client: FakeRealtimeClient,
  ...events: (
    | { event: 'chat:message'; payload: Message }
    | { event: 'chat:typing'; payload: { sender: 'admin' | 'customer'; isTyping: boolean } }
    | { event: 'chat:read'; payload: { reader: 'admin' | 'customer'; readAt: string } }
    | { event: 'presence:admins'; payload: { online: boolean } }
  )[]
): void {
  act(() => {
    for (const item of events) {
      switch (item.event) {
        case 'chat:message':
          client.emitEvent('chat:message', envelope(item.payload));
          break;
        case 'chat:typing':
          client.emitEvent(
            'chat:typing',
            envelope({ conversationId: CONVERSATION_ID, ...item.payload }),
          );
          break;
        case 'chat:read':
          client.emitEvent(
            'chat:read',
            envelope({ conversationId: CONVERSATION_ID, ...item.payload }),
          );
          break;
        case 'presence:admins':
          client.emitEvent('presence:admins', envelope(item.payload));
          break;
      }
    }
  });
}

/** Tin của shop thứ `n` như server phát. */
export const shopMessage = (n: number, text?: string) =>
  makeMessage(n, text === undefined ? {} : { text });

/** Các lần `emit` (không ack) của một sự kiện. */
export function emitsOf(client: FakeRealtimeClient, event: 'chat:typing' | 'chat:read') {
  return client.emitted.filter((item) => item.event === event).map((item) => item.payload);
}

export type SendCall = {
  payload: ChatSendPayload;
  resolve: (result: AckResult<Message>) => void;
};

/**
 * Điều khiển ack của `chat:send`: mỗi lần gửi tạo một lời gọi chờ test trả lời (`ok`, `ACK_TIMEOUT`…). Client giả
 * mặc định trả `NOT_CONNECTED` ngay. `until(n)` chờ lần gửi thứ n (chờ sự kiện, không chờ thời gian).
 */
export function controlChatAcks(client: FakeRealtimeClient) {
  const calls: SendCall[] = [];
  const counter = createRequestCounter();
  vi.spyOn(client, 'emitWithAck').mockImplementation(
    <E extends AckEvents>(event: E, payload: EmitPayload<E>) => {
      client.emitted.push({ event, payload });
      const ack = deferred<AckResult<Message>>();
      // Chỉ app gửi `chat:send` qua đây (`sync:since` do client thật tự lo): payload/ack là của `chat:send`.
      calls.push({ payload: payload as ChatSendPayload, resolve: ack.resolve });
      counter.hit();
      return ack.promise as Promise<AckResult<AckData<E>>>;
    },
  );
  return {
    calls,
    until: (n: number) => counter.until(n),
    /** Ack `ok` với tin thật của lần gửi thứ `index`. */
    ok(index: number, message: Message): void {
      const call = calls[index];
      if (!call) throw new Error(`Chưa có lần gửi thứ ${String(index)}`);
      call.resolve({ ok: true, data: message });
    },
    fail(index: number, message = 'ACK_TIMEOUT'): void {
      const call = calls[index];
      if (!call) throw new Error(`Chưa có lần gửi thứ ${String(index)}`);
      call.resolve({ ok: false, error: { code: 'UNAVAILABLE', message } });
    },
  };
}

/** Tin thật server lưu cho một lần gửi của khách. */
export function savedMessage(call: SendCall, n: number): Message {
  return makeMessage(n, {
    sender: 'customer',
    text: call.payload.text,
    clientId: call.payload.clientId,
  });
}

// ------------------------------------------------------------------ đếm render

type MemoLike<P> = { $$typeof: symbol; type: (props: P) => ReactNode; compare: unknown };

/**
 * Bọc component thật để đếm **chính nó** render (không tính con): gọi hàm component bên trong wrapper, nên hook
 * của nó gắn vào wrapper và context đổi cũng làm wrapper render (được đếm); con render một mình thì không. Giữ
 * nguyên `memo` nếu component thật là `memo` (bỏ `memo` ở code thật thì đếm thấy ngay).
 */
export function countingComponent<P extends object>(
  component: ComponentType<P>,
  onRender: () => void,
): ComponentType<P> {
  const maybeMemo = component as unknown as Partial<MemoLike<P>>;
  if (maybeMemo.$$typeof === Symbol.for('react.memo') && maybeMemo.type) {
    const inner = maybeMemo.type;
    return memo((props: P) => {
      onRender();
      return inner(props);
    });
  }
  const render = component as (props: P) => ReactNode;
  return (props: P) => {
    onRender();
    return render(props);
  };
}

// ------------------------------------------------------------------ hình học vùng cuộn

/** Mỗi `li` trong vùng cuộn cao `rowHeight`; vùng nhìn thấy cao `clientHeight` (jsdom không có layout). */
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
    restore() {
      Reflect.deleteProperty(proto, 'scrollHeight');
      Reflect.deleteProperty(proto, 'clientHeight');
      Reflect.deleteProperty(proto, 'scrollTop');
    },
  };
}
