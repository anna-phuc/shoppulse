import { describe, expect, it, vi } from 'vitest';

import { createWebAudioChime, type ChimeAudioContext } from './chime';

type FakeOptions = { state?: string; resume?: () => Promise<void> };

/** `AudioContext` giả: ghi lại oscillator đã start, đổi `state` khi resume thành công. */
function fakeContext(options: FakeOptions = {}) {
  const started: number[] = [];
  const ctx = {
    state: options.state ?? 'running',
    currentTime: 0,
    destination: {},
    resume: vi.fn(
      options.resume ??
        (() => {
          ctx.state = 'running';
          return Promise.resolve();
        }),
    ),
    createGain: () => ({
      connect: () => undefined,
      gain: { setValueAtTime: () => undefined, exponentialRampToValueAtTime: () => undefined },
    }),
    createOscillator: () => {
      const node = {
        type: 'sine',
        connect: () => undefined,
        frequency: {
          setValueAtTime: () => undefined,
          exponentialRampToValueAtTime: () => undefined,
        },
        start: (when: number) => {
          started.push(when);
        },
        stop: () => undefined,
      };
      return node;
    },
  } satisfies ChimeAudioContext & { state: string };
  return { ctx, started };
}

/** Chờ promise của `resume()` (và `.then/.catch`) chạy xong. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('chime (Web Audio)', () => {
  it('running → phát hai nốt', () => {
    const { ctx, started } = fakeContext();
    createWebAudioChime({ createContext: () => ctx }).play();
    expect(started).toHaveLength(2);
    expect(ctx.resume).not.toHaveBeenCalled();
  });

  it('suspended (autoplay bị chặn) → không phát, thử resume, gắn listener thao tác người dùng một lần', async () => {
    const { ctx, started } = fakeContext({
      state: 'suspended',
      resume: () => Promise.reject(new DOMException('not allowed', 'NotAllowedError')),
    });
    const target = new EventTarget();
    const add = vi.spyOn(target, 'addEventListener');
    const chime = createWebAudioChime({ createContext: () => ctx, gestureTarget: () => target });

    chime.play();
    chime.play();
    await flush();
    expect(started).toHaveLength(0);
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    // Hai loại thao tác (pointerdown, keydown), gắn một lần dù play hai lần.
    expect(add).toHaveBeenCalledTimes(2);

    // Thao tác người dùng → resume lần nữa; listener tự gỡ.
    target.dispatchEvent(new Event('pointerdown'));
    target.dispatchEvent(new Event('keydown'));
    await flush();
    expect(ctx.resume).toHaveBeenCalledTimes(3);
  });

  it('(M11) resume() bị từ chối → không có unhandled rejection, play không ném', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      const { ctx } = fakeContext({
        state: 'suspended',
        resume: () => Promise.reject(new Error('blocked')),
      });
      const chime = createWebAudioChime({
        createContext: () => ctx,
        gestureTarget: () => null,
      });
      expect(() => {
        chime.play();
        chime.preview();
      }).not.toThrow();
      await flush();
      await flush();
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('preview khi suspended → resume rồi phát (thao tác người dùng mở khoá)', async () => {
    const { ctx, started } = fakeContext({ state: 'suspended' });
    createWebAudioChime({ createContext: () => ctx }).preview();
    expect(started).toHaveLength(0);
    await flush();
    expect(started).toHaveLength(2);
  });

  it('không có Web Audio / constructor ném → im lặng, chỉ thử tạo một lần', () => {
    const none = vi.fn(() => null);
    const chime = createWebAudioChime({ createContext: none });
    chime.play();
    chime.play();
    expect(none).toHaveBeenCalledTimes(1);

    const throwing = createWebAudioChime({
      createContext: () => {
        throw new Error('AudioContext unavailable');
      },
    });
    expect(() => {
      throwing.play();
      throwing.preview();
    }).not.toThrow();
  });

  it('lỗi khi dựng node (context đã đóng) → không ném', () => {
    const { ctx } = fakeContext();
    const broken = {
      ...ctx,
      createGain: () => {
        throw new DOMException('closed', 'InvalidStateError');
      },
    };
    expect(() => {
      createWebAudioChime({ createContext: () => broken }).play();
    }).not.toThrow();
  });

  it('tạo AudioContext lười: tạo chime không tạo context', () => {
    const create = vi.fn(() => fakeContext().ctx);
    const chime = createWebAudioChime({ createContext: create });
    expect(create).not.toHaveBeenCalled();
    chime.play();
    expect(create).toHaveBeenCalledTimes(1);
  });
});
