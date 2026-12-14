import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChatService } from '../../src/modules/chat/chat.service.js';
import {
  createCustomerConversationLoader,
  createSocketAuth,
} from '../../src/realtime/auth.middleware.js';
import type { TypedSocket } from '../../src/realtime/io.js';
import { silentLogger, TEST_JWT_SECRET, tokenForCustomer } from '../setup.js';

/** Socket tối thiểu cho middleware: handshake.auth + data. */
function fakeSocket(token: string): TypedSocket {
  return { handshake: { auth: { token } }, data: {} } as unknown as TypedSocket;
}

/** Chạy middleware như Socket.IO: trả lỗi truyền vào `next` (hoặc undefined). */
function run(
  middleware: (socket: TypedSocket, next: (error?: Error) => void) => Promise<void>,
  socket: TypedSocket,
): Promise<Error | undefined> {
  return new Promise((resolve) => {
    void middleware(socket, resolve);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('middleware handshake không đặt hẹn giờ hết hạn token', () => {
  it('nạp hội thoại lỗi sau khi xác thực thành công → INTERNAL, không còn timer nào', async () => {
    const socket = fakeSocket(await tokenForCustomer('cus-1'));
    const auth = createSocketAuth({ secret: TEST_JWT_SECRET, clock: () => new Date() });
    const chat = {
      getOrCreateForCustomer: () => Promise.reject(new Error('db down')),
    } as unknown as ChatService;
    const loader = createCustomerConversationLoader(chat, silentLogger());

    expect(await run(auth, socket)).toBeUndefined();
    expect(socket.data.tokenExpiresAt).toBeInstanceOf(Date);
    expect((await run(loader, socket))?.message).toBe('INTERNAL');

    expect(vi.getTimerCount()).toBe(0);
  });
});
