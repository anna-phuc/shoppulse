import type { ConversationListItem, Message, SyncedEvent } from '@shoppulse/shared-types';
import { addListener } from '@reduxjs/toolkit';
import { describe, expect, it } from 'vitest';

import { eventsReceived, resyncRequired } from '@/socket/socketActions';
import { makeStore } from '@/store';
import { deferred } from '@/test/msw';
import { authenticated } from '@/test/render';

import { activeConversationChanged, pageVisibilityChanged } from './chatSlice';
import {
  chatMessage,
  chatRead,
  makeConversation,
  makeMessage,
  makeMessages,
  mockInboxApi,
  pagedHistory,
} from './inbox.fixtures';
import { inboxApi } from './inboxApi';
import { flattenMessages } from './messageCache';

const CV = 'cv_1';

async function setup(
  options: { history?: Message[]; conversations?: ConversationListItem[] } = {},
) {
  const history = options.history ?? makeMessages(CV, 3);
  let conversations = options.conversations ?? [
    makeConversation({ id: CV, lastMessageAt: history.at(-1)?.createdAt ?? null }),
    makeConversation({ id: 'cv_2' }),
  ];
  const calls = mockInboxApi({
    conversations: () => conversations,
    messages: (_id, url) => pagedHistory(history)(url),
  });
  const store = makeStore({ auth: authenticated() });
  await store.dispatch(inboxApi.endpoints.getConversations.initiate());
  await store.dispatch(inboxApi.endpoints.getMessages.initiate(CV));
  const settle = () => Promise.all(store.dispatch(inboxApi.util.getRunningQueriesThunk()));
  const receive = (...events: SyncedEvent[]) => store.dispatch(eventsReceived(events));
  const list = () => inboxApi.endpoints.getConversations.select()(store.getState()).data ?? [];
  const conversation = (id: string) => list().find((item) => item.id === id);
  const messages = () => {
    const data = inboxApi.endpoints.getMessages.select(CV)(store.getState()).data;
    return data ? flattenMessages(data) : [];
  };
  const countWrites = () => {
    const counter = { upserts: 0 };
    store.dispatch(
      addListener({
        matcher: inboxApi.util.upsertQueryEntries.match,
        effect: () => {
          counter.upserts += 1;
        },
      }),
    );
    return counter;
  };
  return {
    store,
    calls,
    history,
    settle,
    receive,
    list,
    conversation,
    messages,
    countWrites,
    setConversations: (next: ConversationListItem[]) => {
      conversations = next;
    },
  };
}

describe('listener Inbox: vá cache theo lô', () => {
  it('(E3) một lô nhiều sự kiện, hai endpoint → đúng MỘT upsertQueryEntries; lô không có chat → 0', async () => {
    const { receive, countWrites, settle, messages, conversation } = await setup();
    const writes = countWrites();
    const a = makeMessage({ conversationId: CV, text: 'Một' });
    const b = makeMessage({ conversationId: CV, text: 'Hai' });
    const other = makeMessage({ conversationId: 'cv_2', text: 'Ba' });

    receive(chatMessage(a), chatMessage(b), chatMessage(other), chatRead(CV, 'customer'));
    await settle();

    expect(writes.upserts).toBe(1);
    expect(
      messages()
        .slice(-2)
        .map((item) => item.text),
    ).toEqual(['Một', 'Hai']);
    expect(conversation(CV)?.unreadByAdmin).toBe(2);
    expect(conversation('cv_2')?.lastMessage?.text).toBe('Ba');

    receive({
      event: 'kpi:tick',
      envelope: {
        seq: 1,
        ts: new Date().toISOString(),
        payload: {
          revenue: 0,
          orders: 0,
          aov: 0,
          estimatedProfit: 0,
          at: new Date().toISOString(),
        },
      },
    });
    expect(writes.upserts).toBe(1);
  });

  it('(E3, M12) hội thoại đang mở + trang hiện → không tăng unread; trang ẩn → tăng', async () => {
    const { store, receive, conversation } = await setup();
    store.dispatch(activeConversationChanged(CV));

    receive(chatMessage(makeMessage({ conversationId: CV })));
    expect(conversation(CV)?.unreadByAdmin).toBe(0);

    store.dispatch(pageVisibilityChanged(false));
    receive(chatMessage(makeMessage({ conversationId: CV })));
    expect(conversation(CV)?.unreadByAdmin).toBe(1);
  });

  it('chat:message của hội thoại chưa có trong danh sách → tải lại danh sách', async () => {
    const { calls, receive, settle, setConversations, list } = await setup();
    setConversations([...list(), makeConversation({ id: 'cv_new', customerName: 'Khách mới' })]);

    receive(chatMessage(makeMessage({ conversationId: 'cv_new' })));
    await settle();

    expect(calls.conversations).toBe(2);
    expect(list().some((item) => item.customerName === 'Khách mới')).toBe(true);
  });

  it('chat:read của khách → readAt cho tin của admin (hiện "Đã xem")', async () => {
    const admin = makeMessage({ conversationId: CV, sender: 'admin' });
    const { receive, messages } = await setup({ history: [admin] });
    receive(chatRead(CV, 'customer'));
    expect(messages()[0]?.readAt).not.toBeNull();
  });
});

describe('listener Inbox: request đang bay', () => {
  it('(E10, M2) chat:message tới trong lúc fetchNextPage đang bay → sau khi xong, tin vẫn có', async () => {
    const history = makeMessages(CV, 45);
    const gate = deferred();
    let holdOlder = true;
    const calls = mockInboxApi({
      conversations: () => [makeConversation({ id: CV })],
      messages: async (_id, url) => {
        if (url.searchParams.has('before') && holdOlder) {
          holdOlder = false;
          await gate.promise;
        }
        return pagedHistory(history)(url);
      },
    });
    const store = makeStore({ auth: authenticated() });
    await store.dispatch(inboxApi.endpoints.getMessages.initiate(CV));
    const older = store.dispatch(
      inboxApi.endpoints.getMessages.initiate(CV, { direction: 'forward' }),
    );

    const live = makeMessage({ conversationId: CV, text: 'Tin tới giữa chừng' });
    history.push(live);
    store.dispatch(eventsReceived([chatMessage(live)]));
    gate.resolve();
    await older;
    await Promise.all(store.dispatch(inboxApi.util.getRunningQueriesThunk()));

    const data = inboxApi.endpoints.getMessages.select(CV)(store.getState()).data;
    const texts = data ? flattenMessages(data).map((item) => item.text) : [];
    expect(texts).toContain('Tin tới giữa chừng');
    expect(texts).toHaveLength(46);
    expect(new Set(texts).size).toBe(46);
    // Phát lại sự kiện đã giữ, không tải lại cả lịch sử: đúng 2 request (trang đầu + trang cũ).
    expect(calls.messages).toHaveLength(2);
  });

  it('entry đang tải lần đầu (chưa có data) → chat:message được phát lại khi request hạ cánh', async () => {
    const history = makeMessages(CV, 2);
    const gate = deferred();
    let first = true;
    mockInboxApi({
      conversations: () => [],
      messages: async (_id, url) => {
        const snapshot = pagedHistory([...history])(url);
        if (first) {
          first = false;
          await gate.promise;
        }
        return snapshot;
      },
    });
    const store = makeStore({ auth: authenticated() });
    const loading = store.dispatch(inboxApi.endpoints.getMessages.initiate(CV));
    const live = makeMessage({ conversationId: CV, text: 'Sau ảnh chụp' });
    history.push(live);
    store.dispatch(eventsReceived([chatMessage(live)]));
    gate.resolve();
    await loading;
    await Promise.all(store.dispatch(inboxApi.util.getRunningQueriesThunk()));

    const data = inboxApi.endpoints.getMessages.select(CV)(store.getState()).data;
    expect(data ? flattenMessages(data).map((item) => item.text) : []).toContain('Sau ảnh chụp');
  });
});

describe('getMessages: infinite query "next = cũ hơn" (D-057)', () => {
  it('(E9, M1) resync khi đã tải 2 trang → tải lại từ trang mới nhất, đủ 2 trang, tin mới nhất ở cuối', async () => {
    const { store, calls, history, settle, messages } = await setup({
      history: makeMessages(CV, 50),
    });
    await store.dispatch(inboxApi.endpoints.getMessages.initiate(CV, { direction: 'forward' }));
    expect(messages()).toHaveLength(50);
    expect(calls.messages[1]?.searchParams.get('before')).toBe(history[20]?.id);

    // Trong lúc mất kết nối có thêm tin; sync không bù được → resync.
    const missed = makeMessage({ conversationId: CV, text: 'Tin lúc mất mạng' });
    history.push(missed);
    calls.messages.length = 0;
    store.dispatch(resyncRequired());
    await settle();

    expect(calls.messages.map((url) => url.searchParams.get('before'))).toEqual([
      null,
      history[21]?.id,
    ]);
    expect(messages()).toHaveLength(51);
    expect(messages().at(-1)?.text).toBe('Tin lúc mất mạng');
    expect(messages()[0]?.id).toBe(history[0]?.id);
  });
});
