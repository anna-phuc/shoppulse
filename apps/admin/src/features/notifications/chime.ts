/**
 * Âm báo đơn mới (T16), **tự tổng hợp bằng Web Audio API** lúc chạy: hai nốt sin ngắn (880 Hz rồi
 * 1 320 Hz, mỗi nốt ~120 ms) với âm lượng lên/xuống theo hàm mũ để không có tiếng "click". Không có
 * file âm thanh, không có bản quyền bên thứ ba, không thêm thư viện (D-058).
 *
 * Trình duyệt chặn phát âm khi người dùng chưa thao tác với trang: `AudioContext` ở trạng thái
 * `suspended`. Khi đó tiếng này bị **bỏ** (im lặng), client thử `resume()` và gắn một lần listener
 * `pointerdown`/`keydown` để resume ở thao tác kế tiếp. Mọi lời gọi nằm trong `try/catch`, mọi
 * promise có `.catch`: không bao giờ ném lỗi hay để lại unhandled rejection.
 */

/** Phần của `AudioParam` dùng tới. */
type ParamLike = {
  setValueAtTime(value: number, time: number): unknown;
  exponentialRampToValueAtTime(value: number, time: number): unknown;
};
type NodeLike = { connect(destination: never): unknown };
type OscillatorLike = NodeLike & {
  type: string;
  frequency: ParamLike;
  start(when: number): void;
  stop(when: number): void;
};
type GainLike = NodeLike & { gain: ParamLike };

/** Phần của `AudioContext` dùng tới (test thay bằng bản giả). */
export type ChimeAudioContext = {
  readonly state: string;
  readonly currentTime: number;
  readonly destination: unknown;
  resume(): Promise<void>;
  createOscillator(): OscillatorLike;
  createGain(): GainLike;
};

export type ChimePlayer = {
  /** Phát một tiếng nếu được phép; bị chặn thì im lặng. */
  play(): void;
  /** Gọi trong handler của một thao tác người dùng (bật switch): mở khoá âm thanh rồi phát thử. */
  preview(): void;
};

export type ChimeOptions = {
  /** Mặc định `new AudioContext()`; không có Web Audio (SSR, trình duyệt cũ) → `null`. */
  createContext?: () => ChimeAudioContext | null;
  /** Nơi nghe thao tác người dùng để mở khoá; mặc định `window`. */
  gestureTarget?: () => EventTarget | null;
};

const NOTES: readonly (readonly [frequency: number, offset: number])[] = [
  [880, 0],
  [1320, 0.14],
];
const NOTE_S = 0.12;
const PEAK = 0.15;
const SILENT = 0.0001;

function defaultContext(): ChimeAudioContext | null {
  if (typeof window === 'undefined' || typeof window.AudioContext !== 'function') return null;
  return new window.AudioContext();
}

function defaultGestureTarget(): EventTarget | null {
  return typeof window === 'undefined' ? null : window;
}

function beep(ctx: ChimeAudioContext): void {
  const now = ctx.currentTime;
  for (const [frequency, offset] of NOTES) {
    const start = now + offset;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(SILENT, start);
    gain.gain.exponentialRampToValueAtTime(PEAK, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(SILENT, start + NOTE_S);
    gain.connect(ctx.destination as never);
    const oscillator = ctx.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency, start);
    oscillator.connect(gain as never);
    oscillator.start(start);
    oscillator.stop(start + NOTE_S);
  }
}

const GESTURES = ['pointerdown', 'keydown'] as const;

export function createWebAudioChime(options: ChimeOptions = {}): ChimePlayer {
  const createContext = options.createContext ?? defaultContext;
  const gestureTarget = options.gestureTarget ?? defaultGestureTarget;
  let ctx: ChimeAudioContext | null = null;
  let failed = false;
  let armed = false;

  // Tạo lười ở lần dùng đầu (không lúc import): an toàn khi SSR, và chỉ tạo khi đã bật âm báo.
  const context = (): ChimeAudioContext | null => {
    if (ctx !== null || failed) return ctx;
    try {
      ctx = createContext();
    } catch {
      ctx = null;
    }
    if (ctx === null) failed = true;
    return ctx;
  };

  const resume = (target: ChimeAudioContext, then?: () => void): void => {
    try {
      target
        .resume()
        .then(() => {
          if (then && target.state === 'running') then();
        })
        .catch(() => undefined);
    } catch {
      // resume() ném đồng bộ (context đã đóng): bỏ qua.
    }
  };

  const armGestureUnlock = (target: ChimeAudioContext): void => {
    const node = gestureTarget();
    if (armed || node === null) return;
    armed = true;
    const unlock = () => {
      armed = false;
      for (const type of GESTURES) node.removeEventListener(type, unlock, true);
      resume(target);
    };
    for (const type of GESTURES) node.addEventListener(type, unlock, true);
  };

  const safeBeep = (target: ChimeAudioContext): void => {
    try {
      beep(target);
    } catch {
      // Lỗi Web Audio không được làm hỏng luồng realtime.
    }
  };

  return {
    play() {
      const target = context();
      if (target === null) return;
      if (target.state !== 'running') {
        resume(target);
        armGestureUnlock(target);
        return;
      }
      safeBeep(target);
    },
    preview() {
      const target = context();
      if (target === null) return;
      if (target.state === 'running') {
        safeBeep(target);
        return;
      }
      resume(target, () => {
        safeBeep(target);
      });
    },
  };
}
