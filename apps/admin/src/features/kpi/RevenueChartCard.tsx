'use client';

import { Card, Skeleton } from 'antd';
import dynamic from 'next/dynamic';

import { BlockError } from '@/features/overview/BlockError';
import { formatVnd } from '@/shared/formatVnd';

import styles from './Kpi.module.css';
import { KPI_SERIES_RANGE, useGetKpiSeriesQuery } from './kpiApi';

const CHART_HEIGHT = 280;

function ChartSkeleton() {
  return (
    <Skeleton.Node active style={{ width: '100%', height: CHART_HEIGHT }}>
      <span />
    </Skeleton.Node>
  );
}

/** recharts chỉ tải ở client, trong chunk riêng (SPEC: biểu đồ tải bằng `next/dynamic`). */
const RevenueChart = dynamic(() => import('./RevenueChart'), {
  ssr: false,
  loading: ChartSkeleton,
});

const TITLE = 'Doanh thu theo giờ (24 giờ gần nhất)';

/** Khối biểu đồ: tải, lỗi + thử lại của riêng khối này. */
export function RevenueChartCard() {
  const { data, isError, isFetching, refetch } = useGetKpiSeriesQuery(KPI_SERIES_RANGE);

  let body;
  if (data) {
    const total = data.points.reduce((sum, point) => sum + point.revenue, 0);
    const current = data.points.at(-1);
    body = (
      <figure aria-label={TITLE} style={{ margin: 0, minHeight: CHART_HEIGHT }}>
        <RevenueChart points={data.points} height={CHART_HEIGHT} />
        <figcaption className={styles.srOnly}>
          Tổng 24 giờ {formatVnd(total)}; giờ hiện tại {formatVnd(current?.revenue ?? 0)}.
        </figcaption>
      </figure>
    );
  } else if (isError) {
    body = (
      <BlockError
        message="Không tải được biểu đồ doanh thu."
        onRetry={() => void refetch()}
        retrying={isFetching}
      />
    );
  } else {
    body = <ChartSkeleton />;
  }

  return (
    <Card title={TITLE} data-block="revenue-chart">
      {body}
    </Card>
  );
}
