'use client';

import type { KpiSeriesPoint } from '@shoppulse/shared-types';
import { theme } from 'antd';
import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Rectangle,
  Tooltip,
  XAxis,
  YAxis,
  type BarShapeProps,
  type TooltipContentProps,
} from 'recharts';

import { formatVnd } from '@/shared/formatVnd';

import { formatCompactVnd, formatCount } from './kpiFormat';
import { HOUR_MS, vnHourOfDay } from './kpiTime';

type Datum = KpiSeriesPoint & { label: string; range: string };

const pad = (value: number) => String(value).padStart(2, '0');

function toDatum(point: KpiSeriesPoint): Datum {
  const start = Date.parse(point.hour);
  const from = vnHourOfDay(start);
  const to = vnHourOfDay(start + HOUR_MS);
  return { ...point, label: `${pad(from)}h`, range: `${pad(from)}:00–${pad(to)}:00` };
}

/**
 * Biểu đồ cột doanh thu 24 giờ (recharts, D-055). Màu lấy từ token của theme đang dùng nên đổi
 * sáng/tối không cần cấu hình riêng. Tắt animation: điểm giờ hiện tại đổi theo từng `kpi:tick`,
 * animation mỗi giây sẽ làm cột giật.
 *
 * Export default để `next/dynamic` tách recharts ra chunk riêng, không nằm trong First Load.
 */
export default function RevenueChart({
  points,
  height,
}: {
  points: readonly KpiSeriesPoint[];
  height: number;
}) {
  const { token } = theme.useToken();
  const data = useMemo(() => points.map(toDatum), [points]);
  const byLabel = useMemo(() => new Map(data.map((datum) => [datum.label, datum])), [data]);
  const lastIndex = data.length - 1;

  const renderTooltip = ({ active, label }: TooltipContentProps) => {
    const datum = active && typeof label === 'string' ? byLabel.get(label) : undefined;
    if (!datum) return null;
    return (
      <div
        style={{
          background: token.colorBgElevated,
          color: token.colorText,
          border: `1px solid ${token.colorBorderSecondary}`,
          borderRadius: token.borderRadius,
          boxShadow: token.boxShadowSecondary,
          padding: '8px 12px',
          fontSize: token.fontSizeSM,
        }}
      >
        <div style={{ color: token.colorTextSecondary }}>{datum.range}</div>
        <div style={{ fontWeight: 600 }}>{formatVnd(datum.revenue)}</div>
        <div style={{ color: token.colorTextSecondary }}>{formatCount(datum.orders)} đơn</div>
      </div>
    );
  };

  // Cột của giờ hiện tại (đang tăng theo tick) đậm hơn các giờ đã xong.
  const renderBar = (props: BarShapeProps) => (
    <Rectangle {...props} fillOpacity={props.index === lastIndex ? 1 : 0.55} />
  );

  return (
    <BarChart
      responsive
      data={data}
      style={{ width: '100%', height }}
      margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
    >
      <CartesianGrid vertical={false} stroke={token.colorBorderSecondary} />
      <XAxis
        dataKey="label"
        tick={{ fill: token.colorTextSecondary, fontSize: 12 }}
        tickLine={false}
        axisLine={{ stroke: token.colorBorder }}
        interval="preserveStartEnd"
        minTickGap={12}
      />
      <YAxis
        tickFormatter={(value: number) => formatCompactVnd(value)}
        tick={{ fill: token.colorTextSecondary, fontSize: 12 }}
        tickLine={false}
        axisLine={false}
        width={56}
      />
      <Tooltip cursor={{ fill: token.colorFillSecondary }} content={renderTooltip} />
      <Bar
        dataKey="revenue"
        name="Doanh thu"
        fill={token.colorPrimary}
        radius={[4, 4, 0, 0]}
        maxBarSize={28}
        isAnimationActive={false}
        shape={renderBar}
      />
    </BarChart>
  );
}
