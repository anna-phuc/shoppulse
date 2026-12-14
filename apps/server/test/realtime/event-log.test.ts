import type { Order, SyncedEvent } from '@shoppulse/shared-types';
import { describe, expect, it } from 'vitest';

import { createEventLog, type EventLog } from '../../src/realtime/event-log.js';

const START = 1_000;

/** Ghi một sự kiện order:updated giả tới `rooms`, trả seq. */
function record(log: EventLog, rooms: string[], label = 'x'): number {
  const seq = log.nextSeq();
  const synced = {
    event: 'order:updated',
    envelope: { seq, ts: '2026-12-14T00:00:00.000Z', payload: { id: label } as unknown as Order },
  } satisfies SyncedEvent;
  log.append({ seq, rooms, synced });
  return seq;
}

const seqs = (result: ReturnType<EventLog['since']>) =>
  'events' in result ? result.events.map((e) => e.envelope.seq) : 'resync';

describe('event log', () => {
  it('seq bắt đầu sau startSeq và tăng 1 mỗi sự kiện', () => {
    const log = createEventLog({ capacity: 10, startSeq: START });

    expect([record(log, ['a']), record(log, ['a']), log.nextSeq()]).toEqual([1001, 1002, 1003]);
    expect(log.currentSeq).toBe(1003);
  });

  it('since: chỉ sự kiện seq > lastSeq, đúng thứ tự', () => {
    const log = createEventLog({ capacity: 10, startSeq: START });
    for (let i = 0; i < 5; i++) record(log, ['admins']);

    expect(seqs(log.since(1002, new Set(['admins'])))).toEqual([1003, 1004, 1005]);
    expect(seqs(log.since(1005, new Set(['admins'])))).toEqual([]);
  });

  it('since: chỉ trả sự kiện thuộc room socket đang ở, không bao giờ của người khác', () => {
    const log = createEventLog({ capacity: 10, startSeq: START });
    record(log, ['admins', 'customer:A']);
    record(log, ['admins', 'customer:B']);
    record(log, ['conversation:A']);
    record(log, ['admins']);

    expect(seqs(log.since(START, new Set(['sock-1', 'customer:A', 'conversation:A'])))).toEqual([
      1001, 1003,
    ]);
    expect(seqs(log.since(START, new Set(['sock-2', 'customer:B'])))).toEqual([1002]);
    expect(seqs(log.since(START, new Set(['admins'])))).toEqual([1001, 1002, 1004]);
  });

  it('buffer xoay vòng: lastSeq trước sự kiện đã bị đẩy ra → resync; vừa đủ → trả phần còn lại', () => {
    const log = createEventLog({ capacity: 3, startSeq: START });
    for (let i = 0; i < 5; i++) record(log, ['admins']); // giữ 1003–1005, đã đẩy 1001–1002
    const rooms = new Set(['admins']);

    expect(log.since(1001, rooms)).toEqual({ resync: true }); // lỡ 1002
    expect(seqs(log.since(1002, rooms))).toEqual([1003, 1004, 1005]); // = seq cũ nhất − 1
  });

  it('seq không vào log (sự kiện tức thời) không gây resync nhầm', () => {
    const log = createEventLog({ capacity: 2, startSeq: START });
    record(log, ['admins']); // 1001
    log.nextSeq(); // 1002: kpi:tick, không lưu
    record(log, ['admins']); // 1003
    record(log, ['admins']); // 1004 → đẩy 1001 ra
    const rooms = new Set(['admins']);

    // Client đã thấy 1002 (tick) → chỉ lỡ 1003, 1004 (còn trong buffer): không cần resync.
    expect(seqs(log.since(1002, rooms))).toEqual([1003, 1004]);
    expect(seqs(log.since(1001, rooms))).toEqual([1003, 1004]);
    expect(log.since(1000, rooms)).toEqual({ resync: true });
  });

  it('lastSeq của lần chạy trước (< startSeq) → resync, kể cả buffer chưa đầy', () => {
    const log = createEventLog({ capacity: 10, startSeq: START });
    record(log, ['admins']);

    expect(log.since(START - 1, new Set(['admins']))).toEqual({ resync: true });
    expect(log.since(0, new Set(['admins']))).toEqual({ resync: true });
  });

  it('lastSeq lớn hơn seq hiện tại (không thể có) → resync', () => {
    const log = createEventLog({ capacity: 10, startSeq: START });
    record(log, ['admins']);

    expect(log.since(9_999, new Set(['admins']))).toEqual({ resync: true });
  });

  it('capacity không hợp lệ → lỗi', () => {
    expect(() => createEventLog({ capacity: 0, startSeq: START })).toThrow();
  });
});
