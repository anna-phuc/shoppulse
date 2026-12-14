import { EventEmitter } from 'node:events';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { disconnectWhenTokenExpires } from '../../src/realtime/token-expiry.js';

/** Socket giả: disconnect() phát sự kiện 'disconnect' như socket thật. */
class FakeSocket extends EventEmitter {
  disconnect = vi.fn((_close?: boolean) => {
    this.emit('disconnect');
    return this;
  });
}

const NOW = new Date('2026-12-14T08:00:00.000Z');

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('disconnectWhenTokenExpires', () => {
  it('ngắt socket đúng lúc token hết hạn, không sớm hơn', () => {
    const socket = new FakeSocket();
    disconnectWhenTokenExpires(socket, new Date(NOW.getTime() + 15 * 60_000), NOW);

    vi.advanceTimersByTime(15 * 60_000 - 1);
    expect(socket.disconnect).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(socket.disconnect).toHaveBeenCalledExactlyOnceWith(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('socket ngắt trước khi hết hạn → huỷ hẹn giờ, không còn timer treo', () => {
    const socket = new FakeSocket();
    disconnectWhenTokenExpires(socket, new Date(NOW.getTime() + 15 * 60_000), NOW);
    expect(vi.getTimerCount()).toBe(1);

    vi.advanceTimersByTime(60_000);
    socket.emit('disconnect'); // client tự ngắt / mất mạng

    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60 * 60_000);
    expect(socket.disconnect).not.toHaveBeenCalled();
  });

  it('thời điểm hết hạn đã qua (lệch đồng hồ) → ngắt ngay ở vòng timer kế tiếp', () => {
    const socket = new FakeSocket();
    disconnectWhenTokenExpires(socket, new Date(NOW.getTime() - 5_000), NOW);

    vi.advanceTimersByTime(0);
    expect(socket.disconnect).toHaveBeenCalledOnce();
  });
});
