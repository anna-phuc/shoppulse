import { describe, expect, it } from 'vitest';

import { renderWithStore } from '@/test/render';

import { DeltaIndicator } from './DeltaIndicator';
import styles from './Kpi.module.css';

function renderDelta(pct: number | null) {
  const { container } = renderWithStore(<DeltaIndicator pct={pct} />);
  const delta = container.querySelector<HTMLElement>(`.${styles.delta}`);
  if (!delta) throw new Error('Không có dòng delta');
  return delta;
}

/**
 * D-136: cả 4 trạng thái cùng cấu trúc với dòng giữ chỗ của thẻ đang tải (`.deltaValue` rồi
 * `Typography.Text.deltaLabel`), để số dòng chỉ phụ thuộc bề rộng thẻ (container query), không phụ thuộc
 * trạng thái. jsdom không có layout: chiều cao đo ở E2E `overview-layout`.
 */
describe('DeltaIndicator: cùng cấu trúc ở mọi trạng thái (D-136)', () => {
  it.each([
    { pct: 12.5, trend: 'up', value: '+12,5%', label: 'so với cùng giờ hôm qua' },
    { pct: -12.5, trend: 'down', value: '−12,5%', label: 'so với cùng giờ hôm qua' },
    { pct: 0, trend: 'flat', value: '0%', label: 'so với cùng giờ hôm qua' },
    { pct: null, trend: 'none', value: '—', label: 'Chưa có số liệu hôm qua' },
  ])('$trend: .deltaValue "$value" rồi nhãn "$label"', ({ pct, trend, value, label }) => {
    const delta = renderDelta(pct);

    expect(delta.getAttribute('data-trend')).toBe(trend);
    const children = Array.from(delta.children);
    expect(children).toHaveLength(2);
    const [valueEl, labelEl] = children;
    expect(valueEl?.matches(`.${styles.deltaValue}`)).toBe(true);
    expect(valueEl?.textContent.trim()).toBe(value);
    expect(labelEl?.matches(`.${styles.deltaLabel}`)).toBe(true);
    expect(labelEl?.classList.contains('ant-typography')).toBe(true);
    expect(labelEl?.textContent).toBe(label);
  });
});
