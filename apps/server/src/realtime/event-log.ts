import type { SyncSinceResult, SyncedEvent } from '@shoppulse/shared-types';

/** Một sự kiện đã phát, kèm danh sách room nhận, để `sync:since` lọc đúng người. */
export type EventRecord = { seq: number; rooms: readonly string[]; synced: SyncedEvent };

export type EventLogOptions = {
  /** Số bản ghi giữ lại (LIMITS.SEQ_BUFFER_SIZE; test dùng số nhỏ). */
  capacity: number;
  /**
   * Seq khởi đầu của lần chạy này = `Date.now()` lúc khởi động (D-103). Sự kiện đầu tiên
   * nhận `startSeq + 1`, nên mọi seq mới lớn hơn mọi seq client đã thấy ở lần chạy trước.
   */
  startSeq: number;
};

/**
 * Ring buffer các sự kiện đã phát, đánh seq tăng dần toàn server.
 * Sự kiện tức thời (kpi:tick, presence, typing) cũng lấy seq qua `nextSeq()` nhưng không
 * `append` (D-027), nên seq trong buffer có thể không liền nhau: việc phát hiện "đã lỡ sự
 * kiện" dựa vào seq lớn nhất đã bị đẩy khỏi buffer, không dựa vào "seq cũ nhất − 1".
 */
export function createEventLog({ capacity, startSeq }: EventLogOptions) {
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new Error(`capacity phải là số nguyên ≥ 1, nhận ${String(capacity)}`);
  }
  const slots: Array<EventRecord | undefined> = new Array<EventRecord | undefined>(capacity);
  let head = 0; // vị trí ghi tiếp theo
  let size = 0;
  let currentSeq = startSeq;
  /** Seq lớn nhất đã bị ghi đè; client có lastSeq nhỏ hơn số này đã lỡ ít nhất một sự kiện. */
  let lastEvictedSeq = Number.NEGATIVE_INFINITY;

  function* oldestFirst(): Generator<EventRecord> {
    for (let i = 0; i < size; i++) {
      const record = slots[(head - size + i + capacity) % capacity];
      if (record) yield record;
    }
  }

  return {
    startSeq,

    get currentSeq(): number {
      return currentSeq;
    },

    nextSeq(): number {
      currentSeq += 1;
      return currentSeq;
    },

    append(record: EventRecord): void {
      const evicted = slots[head];
      if (evicted && size === capacity) lastEvictedSeq = evicted.seq;
      slots[head] = record;
      head = (head + 1) % capacity;
      size = Math.min(size + 1, capacity);
    },

    /**
     * Sự kiện có seq > lastSeq **và** gửi tới ít nhất một room socket đang ở, theo thứ tự seq.
     * `resync: true` khi không thể bù đủ: client từ lần chạy trước (lastSeq < startSeq),
     * đã có sự kiện bị đẩy khỏi buffer mà client chưa thấy, hoặc lastSeq lớn hơn seq hiện tại.
     */
    since(lastSeq: number, socketRooms: ReadonlySet<string>): SyncSinceResult {
      if (lastSeq < startSeq || lastSeq > currentSeq || lastSeq < lastEvictedSeq) {
        return { resync: true };
      }
      const events: SyncedEvent[] = [];
      for (const record of oldestFirst()) {
        if (record.seq > lastSeq && record.rooms.some((room) => socketRooms.has(room))) {
          events.push(record.synced);
        }
      }
      return { events };
    },
  };
}

export type EventLog = ReturnType<typeof createEventLog>;
