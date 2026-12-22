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

/** Chữ của trạng thái `none`: ngắn để vừa một dòng riêng ở thẻ hẹp (~192 px), như nhãn so sánh (D-136). */
export const NO_YESTERDAY_LABEL = 'Chưa có số liệu hôm qua';

/**
 * % so với cùng giờ hôm qua: mũi tên + **dấu** (`+`/`−`) + màu, để không chỉ dựa vào màu.
 * `null` = hôm qua bằng 0, không so được: "—" + "Chưa có số liệu hôm qua".
 *
 * Cả 4 trạng thái (`up`/`down`/`flat`/`none`) cùng một cấu trúc với dòng giữ chỗ của `KpiCardSkeleton`:
 * `.deltaValue` + `Typography.Text.deltaLabel`. Số dòng do container query `kpi-delta` quyết định theo bề
 * rộng thẻ, không theo chữ, nên thẻ thật cao bằng thẻ đang tải ở mọi trạng thái (D-136).
 */
export function DeltaIndicator({ pct }: { pct: number | null }) {
  const { token } = theme.useToken();
  const mode = useAppSelector((state) => state.ui.theme);

  if (pct === null) {
    return (
      <div className={styles.delta} data-trend="none">
        <span className={styles.deltaValue} style={{ color: token.colorTextSecondary }}>
          —
        </span>
        <Typography.Text type="secondary" className={styles.deltaLabel}>
          {NO_YESTERDAY_LABEL}
        </Typography.Text>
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
      <Typography.Text type="secondary" className={styles.deltaLabel}>
        so với cùng giờ hôm qua
      </Typography.Text>
    </div>
  );
}
