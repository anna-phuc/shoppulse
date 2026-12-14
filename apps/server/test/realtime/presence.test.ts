import { ROOMS } from '@shoppulse/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createPresence, type PresenceSocket } from '../../src/realtime/presence.js';

type Emitted = { rooms: readonly string[]; online: boolean };

const admin = (id: string): PresenceSocket => ({ id, data: { user: { role: 'admin' } } });
const customer = (id: string): PresenceSocket => ({ id, data: { user: { role: 'customer' } } });

/** Presence với room `admins` giả: connect/disconnect cập nhật số admin như adapter thật. */
function setup() {
  const admins = new Set<string>();
  const emitted: Emitted[] = [];
  const presence = createPresence({
    adminCount: () => admins.size,
    publisher: {
      emitEphemeral: (event, target, payload) => {
        if (event === 'presence:admins' && 'online' in payload) {
          emitted.push({ rooms: target.rooms, online: payload.online });
        }
      },
    },
  });
  const toCustomers = () =>
    emitted.filter((e) => e.rooms.includes(ROOMS.customers)).map((e) => e.online);
  return {
    presence,
    emitted,
    toCustomers,
    connect(socket: PresenceSocket) {
      if (socket.data.user.role === 'admin') admins.add(socket.id);
      presence.onConnect(socket);
    },
    disconnect(socket: PresenceSocket) {
      admins.delete(socket.id);
      presence.onDisconnect(socket);
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('presence:admins chờ 3 giây trước khi báo offline', () => {
  it('admin F5 (ra rồi vào lại trong 1 giây) → khách không nhận sự kiện nào', () => {
    const p = setup();
    p.connect(admin('a1'));
    expect(p.toCustomers()).toEqual([true]);

    p.disconnect(admin('a1'));
    vi.advanceTimersByTime(1_000);
    p.connect(admin('a1-new'));
    vi.advanceTimersByTime(10_000);

    expect(p.toCustomers()).toEqual([true]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('admin ngắt hẳn → online: false đúng sau 3 giây, không sớm hơn', () => {
    const p = setup();
    p.connect(admin('a1'));
    p.disconnect(admin('a1'));

    vi.advanceTimersByTime(2_999);
    expect(p.toCustomers()).toEqual([true]);
    vi.advanceTimersByTime(1);
    expect(p.toCustomers()).toEqual([true, false]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('F5 rồi ngắt hẳn → offline tính đủ 3 giây từ lần ngắt cuối, không theo hẹn giờ cũ', () => {
    const p = setup();
    p.connect(admin('a1'));
    p.disconnect(admin('a1'));
    vi.advanceTimersByTime(1_000);
    p.connect(admin('a1')); // F5
    vi.advanceTimersByTime(1_000);
    p.disconnect(admin('a1')); // ngắt hẳn ở giây thứ 2

    vi.advanceTimersByTime(2_999);
    expect(p.toCustomers()).toEqual([true]);
    vi.advanceTimersByTime(1);
    expect(p.toCustomers()).toEqual([true, false]);
  });

  it('online: true phát ngay khi từ 0 lên 1 admin; admin thứ hai không phát lại', () => {
    const p = setup();
    p.connect(admin('a1'));
    p.connect(admin('a2'));
    p.disconnect(admin('a2'));
    vi.advanceTimersByTime(10_000);

    expect(p.toCustomers()).toEqual([true]);
  });

  it('sau khi đã báo offline, admin vào lại → online: true ngay', () => {
    const p = setup();
    p.connect(admin('a1'));
    p.disconnect(admin('a1'));
    vi.advanceTimersByTime(3_000);
    p.connect(admin('a1'));

    expect(p.toCustomers()).toEqual([true, false, true]);
  });

  it('khách kết nối trong lúc chờ → vẫn nhận online: true (trạng thái đã công bố)', () => {
    const p = setup();
    p.connect(admin('a1'));
    p.disconnect(admin('a1'));
    vi.advanceTimersByTime(1_000);
    p.connect(customer('c1'));

    expect(p.emitted.at(-1)).toEqual({ rooms: ['c1'], online: true });
  });

  it('close() huỷ hẹn giờ đang chờ, không phát gì thêm', () => {
    const p = setup();
    p.connect(admin('a1'));
    p.disconnect(admin('a1'));
    expect(vi.getTimerCount()).toBe(1);

    p.presence.close();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(10_000);
    expect(p.toCustomers()).toEqual([true]);
  });
});
