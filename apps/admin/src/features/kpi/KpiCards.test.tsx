import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { authenticated, renderWithStore } from '@/test/render';

import { kpiToday, mockKpiApi } from './kpi.fixtures';
import styles from './Kpi.module.css';
import { KPI_CARDS, KpiCards } from './KpiCards';
import { mockReducedMotion } from './reducedMotion.fixtures';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Giữ response `/kpi/today` tới khi test gọi `release()`: test thấy đúng trạng thái đang tải. */
function holdKpiToday() {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const calls = mockKpiApi({ today: () => gate.then(() => kpiToday()) });
  return { calls, release };
}

function renderKpiCards() {
  mockReducedMotion(true);
  return renderWithStore(<KpiCards />, { auth: authenticated() });
}

/** Thẻ đang tải: có `aria-busy` và tên là tiêu đề thẻ (như trước D-133). */
const loadingCard = (title: string) => screen.getByLabelText(title, { selector: '[aria-busy]' });

describe('KpiCards: thẻ đang tải (D-133)', () => {
  it('4 thẻ đang tải: aria-busy, aria-label = tiêu đề, tiêu đề thật hiện trong thẻ, chưa có số', async () => {
    const { calls, release } = holdKpiToday();
    renderKpiCards();

    // Chờ phía "server": request đã tới, response đang bị giữ.
    await vi.waitFor(() => {
      expect(calls.today).toBe(1);
    });
    for (const spec of KPI_CARDS) {
      const card = loadingCard(spec.title);
      expect(card.getAttribute('aria-busy')).toBe('true');
      expect(card.getAttribute('data-metric')).toBe(spec.metric);
      expect(within(card).getByText(spec.title)).toBeTruthy();
      expect(card.querySelector('[data-kpi-value]')).toBeNull();
      // Thẻ đang tải không phải "group" có tên: test khác dùng role này để chờ dữ liệu thật.
      expect(screen.queryByRole('group', { name: spec.title })).toBeNull();
    }

    release();
    for (const spec of KPI_CARDS) {
      expect(await screen.findByRole('group', { name: spec.title })).toBeTruthy();
    }
    expect(document.querySelector('[aria-busy]')).toBeNull();
  });

  it('cùng cấu trúc với thẻ thật: tiêu đề Statistic, dòng số, dòng delta cùng class; ô giữ chỗ bị ẩn khỏi cây a11y', async () => {
    const { calls, release } = holdKpiToday();
    renderKpiCards();
    await vi.waitFor(() => {
      expect(calls.today).toBe(1);
    });

    const skeleton = loadingCard('Doanh thu hôm nay');
    const skeletonTitle = skeleton.querySelector('.ant-statistic-title');
    expect(skeletonTitle?.textContent).toBe('Doanh thu hôm nay');
    const skeletonValue = skeleton.querySelector(`.ant-statistic-content-value .${styles.value}`);
    expect(skeletonValue?.getAttribute('aria-hidden')).toBe('true');
    expect(skeletonValue?.querySelector(`.${styles.placeholder}`)).not.toBeNull();
    const skeletonDelta = skeleton.querySelector(`.${styles.delta}`);
    expect(skeletonDelta?.getAttribute('aria-hidden')).toBe('true');
    expect(
      skeletonDelta?.querySelector(`.${styles.deltaValue} .${styles.placeholder}`),
    ).not.toBeNull();
    expect(skeletonDelta?.querySelector(`.ant-typography .${styles.placeholder}`)).not.toBeNull();
    // Chữ mẫu nằm trong CSS `content`, không có trong DOM.
    expect(skeleton.querySelector(`.${styles.placeholder}`)?.textContent).toBe('');

    release();
    const card = await screen.findByRole('group', { name: 'Doanh thu hôm nay' });
    expect(card.querySelector('.ant-statistic-title')).not.toBeNull();
    expect(card.querySelector(`.ant-statistic-content-value .${styles.value}`)).not.toBeNull();
    expect(card.querySelector(`.${styles.delta} .${styles.deltaValue}`)).not.toBeNull();
    expect(card.querySelector(`.${styles.delta} .ant-typography`)).not.toBeNull();
  });

  it('D-136: nhãn delta của thẻ đang tải và của thẻ thật cùng class `deltaLabel`, kể cả khi deltaPct null', async () => {
    const { calls, release } = holdKpiToday();
    renderKpiCards();
    await vi.waitFor(() => {
      expect(calls.today).toBe(1);
    });

    for (const spec of KPI_CARDS) {
      expect(
        loadingCard(spec.title).querySelector(
          `.${styles.delta} .${styles.deltaLabel}.ant-typography .${styles.placeholder}`,
        ),
      ).not.toBeNull();
    }

    release();
    // Fixture: revenue +8,1 (up), orders −12,3 (down), aov 0 (flat), estimatedProfit null (none).
    for (const spec of KPI_CARDS) {
      const card = await screen.findByRole('group', { name: spec.title });
      const delta = card.querySelector(`.${styles.delta}`);
      expect(delta?.querySelector(`.${styles.deltaValue}`)).not.toBeNull();
      expect(delta?.querySelector(`.${styles.deltaLabel}.ant-typography`)).not.toBeNull();
    }
    const none = screen
      .getByRole('group', { name: 'Lợi nhuận ước tính' })
      .querySelector('[data-trend="none"]');
    expect(none?.querySelector(`.${styles.deltaValue}`)?.textContent).toBe('—');
  });
});
