import { act, screen } from '@testing-library/react';
import { Profiler } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AppStore } from '@/store';
import { formatVnd } from '@/shared/formatVnd';
import { authenticated, renderWithStore } from '@/test/render';

import { mockKpiApi } from './kpi.fixtures';
import { kpiApi } from './kpiApi';
import styles from './Kpi.module.css';
import { KpiCards } from './KpiCards';
import { controlReducedMotion, mockReducedMotion } from './reducedMotion.fixtures';
import { COUNT_UP_MS } from './useCountUpText';

/**
 * Hiệu ứng đếm số của thẻ KPI (T13, D-137), kiểm trên **text DOM** của thẻ. Thời gian ở đây là chính kịch bản
 * (độ dài hiệu ứng 400 ms), nên dùng đồng hồ và rAF giả: mỗi khung hình của rAF giả là 16 ms, khung đầu chỉ đặt
 * mốc bắt đầu. Chỉ giả rAF và `performance`: request MSW và scheduler của React vẫn chạy thật.
 *
 * Mốc thời gian: store (RTK, `autoBatchEnhancer` mặc định `raf`) báo cho component ở khung hình kế tiếp sau
 * dispatch, nên `patchToday` tự chạy một khung (16 ms). Đổi số ở t = 0 → commit ở 16 → khung đặt mốc ở 32 →
 * tới đích ở 432 = 400 + 2 khung.
 */
const FRAME_MS = 16;
const REVENUE = 'Doanh thu hôm nay';
/** `kpiToday()` mặc định: doanh thu 12.500.000 ₫. */
const START = 12_500_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const card = (title = REVENUE) => screen.getByRole('group', { name: title });
const valueSpan = (title = REVENUE) => {
  const span = card(title).querySelector<HTMLElement>('[data-kpi-value]');
  if (!span) throw new Error(`Thẻ "${title}" không có [data-kpi-value]`);
  return span;
};
/** Chữ số đang hiện (bỏ dấu chấm và "₫"). */
const shown = (title = REVENUE) => Number((valueSpan(title).textContent ?? '').replace(/\D/g, ''));
const srText = (title = REVENUE) => card(title).querySelector(`.${styles.srOnly}`)?.textContent;

const advance = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

/**
 * Như `advance`, nhưng mỗi khung hình trong một `act` riêng: `act` gộp mọi `setState` bên trong nó thành một lần
 * render, nên đếm commit theo khung hình phải tách từng khung như trình duyệt thật.
 */
const advanceFrameByFrame = (ms: number) => {
  for (let elapsed = 0; elapsed < ms; elapsed += FRAME_MS) {
    act(() => {
      vi.advanceTimersByTime(Math.min(FRAME_MS, ms - elapsed));
    });
  }
};

async function renderCards(onCommit: () => void = () => undefined) {
  mockKpiApi({});
  const view = renderWithStore(
    <Profiler id="kpi" onRender={onCommit}>
      <KpiCards />
    </Profiler>,
    { auth: authenticated() },
  );
  await screen.findByRole('group', { name: REVENUE });
  return view;
}

/**
 * Ghi đè KPI trong cache như listener `kpi:tick` (D-055), rồi chạy một khung hình để store báo cho component
 * (xem mốc thời gian ở đầu file).
 */
function patchToday(store: AppStore, patch: (draft: { revenue: number; orders: number }) => void) {
  act(() => {
    store.dispatch(kpiApi.util.updateQueryData('getKpiToday', undefined, patch));
    vi.advanceTimersByTime(FRAME_MS);
  });
}

describe('KpiCards: hiệu ứng đếm số (chuyển từ useCountUp.test, kiểm text DOM)', () => {
  it('lần đầu hiện ngay giá trị; số đổi → chạy dần và tới đích trong ≤ 400 ms', async () => {
    mockReducedMotion(false);
    const { store } = await renderCards();
    expect(valueSpan().textContent).toBe(formatVnd(START));

    patchToday(store, (draft) => {
      draft.revenue = 13_500_000;
    });
    advance(COUNT_UP_MS / 2);
    expect(shown()).toBeGreaterThan(START);
    expect(shown()).toBeLessThan(13_500_000);

    // Khung đầu chỉ đặt mốc bắt đầu, nên cho thêm đúng một khung.
    advance(COUNT_UP_MS / 2 + FRAME_MS);
    expect(valueSpan().textContent).toBe(formatVnd(13_500_000));
  });

  it('đổi tiếp khi đang chạy → chạy tiếp từ số đang hiện, không nhảy về giá trị cũ', async () => {
    mockReducedMotion(false);
    const { store } = await renderCards();
    patchToday(store, (draft) => {
      draft.revenue = 14_500_000;
    });
    advance(COUNT_UP_MS / 2);
    const midway = shown();

    patchToday(store, (draft) => {
      draft.revenue = 16_500_000;
    });
    // Ngay sau commit: vẫn là số đang hiện, không chớp số cuối hay quay về số cũ.
    expect(shown()).toBeGreaterThanOrEqual(midway);
    expect(shown()).toBeLessThan(14_500_000);
    advance(FRAME_MS);
    expect(shown()).toBeGreaterThanOrEqual(midway);
    advance(COUNT_UP_MS + FRAME_MS);
    expect(valueSpan().textContent).toBe(formatVnd(16_500_000));
  });

  it('prefers-reduced-motion → hiện ngay giá trị mới, không có khung hình nào', async () => {
    mockReducedMotion(true);
    const { store } = await renderCards();

    patchToday(store, (draft) => {
      draft.revenue = 13_500_000;
    });
    expect(valueSpan().textContent).toBe(formatVnd(13_500_000));
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('KpiCards: đếm số qua text node, không re-render (D-137)', () => {
  it('(1) hiệu ứng không thêm commit React nào: 3 lần đổi số có hiệu ứng = đúng tổng commit khi giảm chuyển động', async () => {
    // So sánh bằng nhau (Q47): tổng commit khi có hiệu ứng phải BẰNG tổng commit của cùng các lần đổi khi giảm chuyển
    // động (không có hiệu ứng). Không so với một số tuyệt đối: ngoài 1 commit mỗi lần đổi, cây `DeltaIndicator` thêm
    // 1 commit (đo được ở lần đổi đầu sau khi mount: 2, 1, 1, 1), có cả ở bản giảm chuyển động, ở cả bản cũ lẫn bản
    // mới, ngoài phạm vi D-137 (follow-up ghi trong D-137). Số tuyệt đối đó phụ thuộc chi tiết bên trong AntD.
    const TARGETS = [20_000_000, 15_000_000, 18_000_000];
    let commits = 0;
    const onCommit = () => {
      commits += 1;
    };

    /** Đổi đích lần lượt; mỗi lần tiến đồng hồ giả qua hết hiệu ứng (432 ms, xem đầu file): thời gian là kịch bản. */
    async function commitsFor3Changes(animated: boolean) {
      const { store, unmount } = await renderCards(onCommit);
      commits = 0;
      for (const target of TARGETS) {
        patchToday(store, (draft) => {
          draft.revenue = target;
        });
        advanceFrameByFrame(COUNT_UP_MS / 2);
        // Giữa chừng: có hiệu ứng thì còn là số giữa, giảm chuyển động thì đã là số cuối.
        if (animated) expect(valueSpan().textContent).not.toBe(formatVnd(target));
        else expect(valueSpan().textContent).toBe(formatVnd(target));
        advanceFrameByFrame(COUNT_UP_MS / 2 + FRAME_MS);
        expect(valueSpan().textContent).toBe(formatVnd(target));
      }
      const total = commits;
      unmount();
      return total;
    }

    const motion = controlReducedMotion(true);
    const withoutAnimation = await commitsFor3Changes(false);
    expect(withoutAnimation).toBeGreaterThan(0);

    act(() => {
      motion.set(false);
    });
    const withAnimation = await commitsFor3Changes(true);
    expect(withAnimation).toBe(withoutAnimation);
  });

  it('(2) srOnly luôn là số cuối trong lúc chạy; hết hiệu ứng thì số hiện = format(target)', async () => {
    mockReducedMotion(false);
    const { store } = await renderCards();
    patchToday(store, (draft) => {
      draft.revenue = 20_000_000;
    });

    for (let t = 0; t < COUNT_UP_MS; t += 50) {
      expect(srText()).toBe(formatVnd(20_000_000));
      advance(50);
    }
    advance(2 * FRAME_MS);
    expect(srText()).toBe(formatVnd(20_000_000));
    expect(valueSpan().textContent).toBe(formatVnd(20_000_000));
  });

  it('(3) bật "giảm chuyển động" giữa lúc đang chạy → số cuối hiện ngay, không còn khung hình', async () => {
    const motion = controlReducedMotion(false);
    const { store } = await renderCards();
    patchToday(store, (draft) => {
      draft.revenue = 20_000_000;
    });
    advance(COUNT_UP_MS / 2);
    expect(shown()).toBeLessThan(20_000_000);

    act(() => {
      motion.set(true);
    });
    expect(valueSpan().textContent).toBe(formatVnd(20_000_000));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('(4) unmount giữa lúc đang chạy → vòng rAF bị huỷ', async () => {
    mockReducedMotion(false);
    const { store, unmount } = await renderCards();
    patchToday(store, (draft) => {
      draft.revenue = 20_000_000;
    });
    advance(COUNT_UP_MS / 4);
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('(5) A → B → A trong 400 ms: cuối cùng DOM = A; span vẫn đúng một text node, là node React đã render', async () => {
    mockReducedMotion(false);
    const { store } = await renderCards();
    const textNode = valueSpan().firstChild;
    expect(textNode).toBeInstanceOf(Text);

    patchToday(store, (draft) => {
      draft.revenue = 20_000_000;
    });
    advance(COUNT_UP_MS / 2);
    expect(shown()).toBeGreaterThan(START);

    patchToday(store, (draft) => {
      draft.revenue = START;
    });
    advance(COUNT_UP_MS + 2 * FRAME_MS);
    expect(valueSpan().textContent).toBe(formatVnd(START));
    expect(valueSpan().childNodes).toHaveLength(1);
    expect(valueSpan().firstChild).toBe(textNode);
  });

  it('(6) re-render giữa lúc đang chạy (thẻ khác đổi) → số không nhảy, không chạy lại, tới đích ở mốc 400 ms', async () => {
    mockReducedMotion(false);
    const { store } = await renderCards();
    patchToday(store, (draft) => {
      draft.revenue = 20_000_000;
    });
    advance(COUNT_UP_MS / 2);
    const midway = shown();
    expect(midway).toBeGreaterThan(START);
    expect(midway).toBeLessThan(20_000_000);

    // Thẻ "Số đơn" đổi: cả 4 thẻ render lại, đích của doanh thu không đổi.
    patchToday(store, (draft) => {
      draft.orders = 26;
    });
    expect(srText('Số đơn')).toBe('26');
    // Không nhảy tới số cuối, không chạy lại từ số đầu.
    const afterRerender = shown();
    expect(afterRerender).toBeGreaterThanOrEqual(midway);
    expect(afterRerender).toBeLessThan(20_000_000);
    advance(FRAME_MS);
    expect(shown()).toBeGreaterThanOrEqual(afterRerender);
    expect(shown()).toBeLessThan(20_000_000);

    // Tới đích đúng mốc 432 ms tính từ lần đổi doanh thu (đầu file), không lùi theo lần re-render.
    // Đã qua: 16 (patch) + 200 + 16 (patch) + 16 = 248 ms.
    advance(432 - 248 - 1);
    expect(shown()).toBeLessThan(20_000_000);
    advance(1);
    expect(valueSpan().textContent).toBe(formatVnd(20_000_000));
  });
});
