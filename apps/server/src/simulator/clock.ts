/** Định danh hẹn giờ không trong suốt: hẹn giờ thật là `NodeJS.Timeout`, bản giả của test là object riêng. */
export type TimerId = object;

/**
 * Thời gian, hẹn giờ và số ngẫu nhiên của simulator, inject được để test xác định
 * (đồng hồ thủ công + random có seed) mà không chờ thời gian thật.
 */
export type SimulatorClock = {
  now: () => number;
  setTimeout: (fn: () => void, ms: number) => TimerId;
  clearTimeout: (id: TimerId) => void;
  /** Số thực trong [0, 1). */
  random: () => number;
};

/** Đồng hồ thật. Hẹn giờ `unref` để simulator không giữ process sống khi server đã đóng. */
export const realSimulatorClock: SimulatorClock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms).unref(),
  clearTimeout: (id) => {
    clearTimeout(id as NodeJS.Timeout);
  },
  random: () => Math.random(),
};

/** PRNG mulberry32: cùng seed → cùng dãy số. Dùng cho test và chạy thử lặp lại được. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Số nguyên ngẫu nhiên trong [min, max] (gồm hai đầu). */
export function randomInt(random: () => number, min: number, max: number): number {
  return min + Math.floor(random() * (max - min + 1));
}

/** Một phần tử ngẫu nhiên; mảng rỗng → `undefined`. */
export function pickOne<T>(random: () => number, items: readonly T[]): T | undefined {
  return items[Math.floor(random() * items.length)];
}

/** Chọn ngẫu nhiên `count` phần tử khác nhau (Fisher–Yates một phần); ít hơn thì lấy hết. */
export function pickSome<T>(random: () => number, items: readonly T[], count: number): T[] {
  const pool = [...items];
  const picked: T[] = [];
  while (picked.length < count && pool.length > 0) {
    const [item] = pool.splice(Math.floor(random() * pool.length), 1);
    if (item !== undefined) picked.push(item);
  }
  return picked;
}
