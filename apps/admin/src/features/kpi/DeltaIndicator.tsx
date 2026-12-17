'use client';

import { ArrowDownOutlined, ArrowUpOutlined } from '@ant-design/icons';
import { Typography, theme } from 'antd';

import { useAppSelector } from '@/store/hooks';
import type { ThemeMode } from '@/theme/tokens';

import styles from './Kpi.module.css';
import { formatDeltaPct } from './kpiFormat';

type Trend = 'up' | 'down' | 'flat';

type TrendToken = Record<
  'green8' | 'red7' | 'colorSuccessTextHover' | 'colorErrorTextHover' | 'colorTextSecondary',
  string
>;

/**
 * Màu tăng/giảm đủ tương phản cho chữ nhỏ (≥ 4,5:1 trên nền thẻ). `colorSuccess`/`colorError` của
 * theme sáng chỉ đạt 2,3:1 và 3,3:1, nên theme sáng dùng bậc đậm của bảng màu, theme tối dùng bậc
 * sáng.
 */
export function trendColor(trend: Trend, mode: ThemeMode, token: TrendToken): string {
  if (trend === 'flat') return token.colorTextSecondary;
  if (mode === 'light') return trend === 'up' ? token.green8 : token.red7;
  return trend === 'up' ? token.colorSuccessTextHover : token.colorErrorTextHover;
}

/**
 * % so với cùng giờ hôm qua: mũi tên + **dấu** (`+`/`−`) + màu, để không chỉ dựa vào màu.
 * `null` = hôm qua bằng 0, không so được.
 */
export function DeltaIndicator({ pct }: { pct: number | null }) {
  const { token } = theme.useToken();
  const mode = useAppSelector((state) => state.ui.theme);

  if (pct === null) {
    return (
      <div className={styles.delta} data-trend="none">
        <Typography.Text type="secondary">— Chưa có số liệu hôm qua để so sánh</Typography.Text>
      </div>
    );
  }

  const trend: Trend = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
  return (
    <div className={styles.delta} data-trend={trend}>
      <span className={styles.deltaValue} style={{ color: trendColor(trend, mode, token) }}>
        {trend === 'up' && <ArrowUpOutlined aria-hidden />}
        {trend === 'down' && <ArrowDownOutlined aria-hidden />} {formatDeltaPct(pct)}
      </span>
      <Typography.Text type="secondary">so với cùng giờ hôm qua</Typography.Text>
    </div>
  );
}
