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
  it('(1) hiệu ứng không thêm commit React nào: một lần số đổi có hiệu ứng = cùng số commit như khi không có hiệu ứng', async () => {
    // Mốc so sánh: cùng lần đổi số khi bật "giảm chuyển động" (không có hiệu ứng). Mốc này là 2 commit, cả trước
    // D-137: commit thứ hai đến từ cây dòng delta, không liên quan hiệu ứng đếm (D-137, ngoài phạm vi).
    const reduced = controlReducedMotion(true);
    let commits = 0;
    const onCommit = () => {
      commits += 1;
    };
    const first = await renderCards(onCommit);
    commits = 0;
    patchToday(first.store, (draft) => {
      draft.revenue = 20_000_000;
    });
    advance(COUNT_UP_MS + 2 * FRAME_MS);
    const withoutAnimation = commits;
    expect(withoutAnimation).toBeGreaterThan(0);
    first.unmount();

    act(() => {
      reduced.set(false);
    });
    const second = await renderCards(onCommit);
    commits = 0;
    patchToday(second.store, (draft) => {
      draft.revenue = 20_000_000;
    });
    advance(COUNT_UP_MS / 2);
    // Đang chạy thật (số giữa), không phải hiện ngay.
    expect(shown()).toBeGreaterThan(START);
    expect(shown()).toBeLessThan(20_000_000);
    advance(COUNT_UP_MS / 2 + 2 * FRAME_MS);
    expect(valueSpan().textContent).toBe(formatVnd(20_000_000));
    expect(commits).toBe(withoutAnimation);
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
