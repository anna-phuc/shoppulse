import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeMessages } from './chat.fixtures';
import {
  chatDialog,
  chatInput,
  controlChatAcks,
  emitChat,
  mockChatGeometry,
  openByFab,
  renderChat,
  shopMessage,
} from './chat.test-utils';

let geometry: ReturnType<typeof mockChatGeometry>;

beforeEach(() => {
  geometry = mockChatGeometry({ rowHeight: 40, clientHeight: 400 });
});

afterEach(() => {
  geometry.restore();
});

const scroller = () => screen.getByTestId('message-scroll');
const rows = () => scroller().querySelectorAll('li').length;
const maxScroll = () => rows() * geometry.rowHeight - geometry.clientHeight;

function scrollTo(top: number) {
  scroller().scrollTop = top;
  fireEvent.scroll(scroller());
}

describe('MessageList: cuộn (như T15)', () => {
  it('(M17) mở → xuống đáy; cuộn gần đầu → tải trang `before` = tin cũ nhất, tin đang nhìn giữ nguyên chỗ', async () => {
    const history = makeMessages(1, 45);
    const { hist, user } = await renderChat({ history });
    await openByFab(user);
    await within(chatDialog()).findByText('Tin 45');
    expect(rows()).toBe(30);
    expect(scroller().scrollTop).toBe(maxScroll());

    scrollTo(80);
    await within(chatDialog()).findByText('Tin 1');
    expect(hist.urls.at(-1)?.searchParams.get('before')).toBe('m_0016');
    expect(rows()).toBe(45);
    // 15 tin cũ chèn lên đầu → tin đang nhìn vẫn cách mép trên 80 px.
    expect(scroller().scrollTop).toBe(80 + 15 * geometry.rowHeight);
  });

  it('đang ở đáy + tin mới → bám đáy; đang đọc tin cũ + tin mới → không giật, hiện "Có tin mới ↓"', async () => {
    const { client, user } = await renderChat({ history: makeMessages(1, 20) });
    await openByFab(user);
    await within(chatDialog()).findByText('Tin 20');

    emitChat(client, { event: 'chat:message', payload: shopMessage(21) });
    expect(scroller().scrollTop).toBe(maxScroll());

    scrollTo(200);
    emitChat(client, { event: 'chat:message', payload: shopMessage(22) });
    expect(scroller().scrollTop).toBe(200);
    const jump = screen.getByRole('button', { name: 'Có tin mới ↓' });
    fireEvent.click(jump);
    expect(scroller().scrollTop).toBe(maxScroll());
    expect(screen.queryByRole('button', { name: 'Có tin mới ↓' })).toBeNull();
  });

  it('tin của chính khách luôn kéo xuống đáy, kể cả khi đang đọc tin cũ', async () => {
    const { client, user } = await renderChat({ history: makeMessages(1, 20) });
    await openByFab(user);
    await within(chatDialog()).findByText('Tin 20');
    controlChatAcks(client);
    scrollTo(100);
    fireEvent.change(chatInput(), { target: { value: 'tin của tôi' } });
    fireEvent.keyDown(chatInput(), { key: 'Enter' });
    await within(chatDialog()).findByText('tin của tôi');
    expect(scroller().scrollTop).toBe(maxScroll());
  });
});
