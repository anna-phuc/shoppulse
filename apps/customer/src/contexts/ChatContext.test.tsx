import { act, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { makeMessages } from '@/components/chat/chat.fixtures';
import {
  controlChatAcks,
  conversationEndpoint,
  historyEndpoint,
  savedMessage,
} from '@/components/chat/chat.test-utils';
import { AuthProbe, createAuthLog } from '@/test/authProbe';
import { onlyFakeClient } from '@/test/FakeRealtimeClient';
import { api, refreshOk, server } from '@/test/msw';
import { makeConversation } from '@/test/msw/factories';
import { renderApp } from '@/test/renderApp';

import { useAuth } from './AuthContext';
import { useChatDispatch, useChatState, type ChatDispatchValue } from './ChatContext';

const captured: { actions: ChatDispatchValue | null; logout: (() => Promise<void>) | null } = {
  actions: null,
  logout: null,
};
const capture = (actions: ChatDispatchValue, logout: () => Promise<void>) => {
  captured.actions = actions;
  captured.logout = logout;
};

function Probe({ onRender }: { onRender: typeof capture }) {
  const state = useChatState();
  const dispatchValue = useChatDispatch();
  const auth = useAuth();
  onRender(dispatchValue, auth.logout);
  return (
    <output data-testid="chat">
      {[
        state.open ? 'open' : 'closed',
        `messages=${String(state.messages.length)}`,
        `outbox=${state.outbox.map((entry) => entry.status).join(',')}`,
        `draft=${state.draft}`,
        `conversation=${state.conversationId ?? '-'}`,
      ].join('|')}
    </output>
  );
}

const view = () => screen.getByTestId('chat').textContent;
const chat = () => {
  if (!captured.actions) throw new Error('chưa có ChatDispatch');
  return captured.actions;
};

async function signIn({ strict = false } = {}) {
  const conv = conversationEndpoint();
  const hist = historyEndpoint(makeMessages(1, 3));
  server.use(
    refreshOk('tok-1'),
    conv.handler,
    hist.handler,
    http.post(api('/auth/logout'), () => new HttpResponse(null, { status: 204 })),
  );
  const log = createAuthLog();
  const result = renderApp(
    <>
      <AuthProbe log={log} />
      <Probe onRender={capture} />
    </>,
    { strict },
  );
  await log.until('authenticated:pending');
  return { ...result, conv, hist, log, client: onlyFakeClient() };
}

describe('ChatProvider', () => {
  it('(16) đăng xuất: tin, nháp, outbox xoá; ack tới muộn của phiên trước không hiện', async () => {
    const { client, log } = await signIn();
    await waitFor(() => {
      expect(view()).toContain('conversation=cv_1');
    });
    act(() => {
      chat().openChat();
    });
    await waitFor(() => {
      expect(view()).toContain('messages=3');
    });
    const acks = controlChatAcks(client);
    act(() => {
      chat().setDraft('gửi trước khi đăng xuất');
    });
    act(() => {
      chat().send();
    });
    await acks.until(1);
    act(() => {
      chat().setDraft('nháp dở');
    });
    expect(view()).toBe('open|messages=3|outbox=sending|draft=nháp dở|conversation=cv_1');

    await act(async () => {
      await captured.logout?.();
    });
    await log.until('anonymous:pending');
    expect(view()).toBe('closed|messages=0|outbox=|draft=|conversation=-');

    const call = acks.calls[0];
    if (!call) throw new Error('chưa gửi');
    await act(async () => {
      acks.ok(0, savedMessage(call, 9));
      await Promise.resolve();
    });
    expect(view()).toBe('closed|messages=0|outbox=|draft=|conversation=-');
  });

  it('StrictMode: mỗi sự kiện chat một listener; unmount → không còn listener nào', async () => {
    const { client, unmount } = await signIn({ strict: true });
    for (const event of ['chat:message', 'chat:typing', 'chat:read', 'presence:admins']) {
      expect(client.listenerCount(event)).toBe(1);
    }
    unmount();
    for (const event of ['chat:message', 'chat:typing', 'chat:read', 'presence:admins']) {
      expect(client.listenerCount(event)).toBe(0);
    }
  });

  it('value của ChatDispatchContext giữ nguyên identity qua tin mới và mở/đóng', async () => {
    await signIn();
    const first = chat();
    act(() => {
      first.openChat('Đơn SP1: ');
    });
    await waitFor(() => {
      expect(view()).toContain('messages=3');
    });
    act(() => {
      first.closeChat();
    });
    expect(chat()).toBe(first);
  });
});

/** Trạng thái tải của hội thoại và trang tin mới nhất (D-123); probe riêng để không đổi chuỗi `view()` cũ. */
function LoadProbe() {
  const state = useChatState();
  return (
    <output data-testid="load">{`conversation=${state.conversationStatus}|history=${state.loading}`}</output>
  );
}

const load = () => screen.getByTestId('load').textContent;
const unavailable = () =>
  HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 503 });

describe('ChatProvider: tải lại khi socket nối lại (D-123)', () => {
  async function signInWithLoadProbe(
    prepare: (
      conv: ReturnType<typeof conversationEndpoint>,
      hist: ReturnType<typeof historyEndpoint>,
    ) => void,
  ) {
    const conv = conversationEndpoint();
    const hist = historyEndpoint(makeMessages(1, 3));
    prepare(conv, hist);
    server.use(refreshOk('tok-1'), conv.handler, hist.handler);
    const log = createAuthLog();
    renderApp(
      <>
        <AuthProbe log={log} />
        <Probe onRender={capture} />
        <LoadProbe />
      </>,
    );
    await log.until('authenticated:pending');
    return { conv, hist, client: onlyFakeClient() };
  }

  it('hội thoại lỗi lần đầu → socket connected → tải lại, có hội thoại; không bấm Thử lại', async () => {
    const { conv, client } = await signInWithLoadProbe((endpoint) => {
      endpoint.set(() =>
        endpoint.counter.count === 1 ? unavailable() : HttpResponse.json(makeConversation()),
      );
    });
    await waitFor(() => {
      expect(load()).toBe('conversation=error|history=idle');
    });

    act(() => {
      client.emitStatus('connecting');
      client.emitStatus('connected');
    });
    await conv.counter.until(2);
    await waitFor(() => {
      expect(view()).toContain('conversation=cv_1');
    });
    expect(load()).toBe('conversation=ready|history=idle');
  });

  it('chỉ phần lỗi được tải lại: trang tin mới nhất lỗi, hội thoại đã có → chỉ GET tin nhắn', async () => {
    const { conv, hist, client } = await signInWithLoadProbe((_conv, endpoint) => {
      endpoint.setFailure(() => (endpoint.counter.count === 1 ? unavailable() : null));
    });
    await waitFor(() => {
      expect(view()).toContain('conversation=cv_1');
    });
    act(() => {
      chat().openChat();
    });
    await waitFor(() => {
      expect(load()).toBe('conversation=ready|history=error');
    });

    act(() => {
      client.emitStatus('reconnecting', 1);
      client.emitStatus('connected');
    });
    await hist.counter.until(2);
    await waitFor(() => {
      expect(view()).toContain('messages=3');
    });
    expect(load()).toBe('conversation=ready|history=ready');
    expect(conv.counter.count).toBe(1);
  });
});
