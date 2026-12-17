'use client';

import type { KpiMetric, KpiToday } from '@shoppulse/shared-types';
import { Card, Col, Row, Statistic } from 'antd';
import { useId } from 'react';

import { BlockError } from '@/features/overview/BlockError';
import { formatVnd } from '@/shared/formatVnd';

import { DeltaIndicator } from './DeltaIndicator';
import styles from './Kpi.module.css';
import { useGetKpiTodayQuery } from './kpiApi';
import { formatCount } from './kpiFormat';
import { useCountUp } from './useCountUp';

type KpiCardSpec = { metric: KpiMetric; title: string; format: (value: number) => string };

export const KPI_CARDS: readonly KpiCardSpec[] = [
  { metric: 'revenue', title: 'Doanh thu hôm nay', format: formatVnd },
  { metric: 'orders', title: 'Số đơn', format: formatCount },
  { metric: 'aov', title: 'Giá trị đơn trung bình (AOV)', format: formatVnd },
  { metric: 'estimatedProfit', title: 'Lợi nhuận ước tính', format: formatVnd },
];

/** Lưới 4 cột desktop, 2 cột tablet, 1 cột mobile. */
const COL = { xs: 24, md: 12, xl: 6 } as const;

function KpiCard({ spec, today }: { spec: KpiCardSpec; today: KpiToday }) {
  const titleId = useId();
  const target = today[spec.metric];
  const shown = useCountUp(target);
  return (
    <Card role="group" aria-labelledby={titleId} data-metric={spec.metric}>
      <Statistic
        title={<span id={titleId}>{spec.title}</span>}
        value={shown}
        formatter={(value) => (
          // Số đang đếm chỉ để nhìn; trình đọc màn hình đọc số cuối ở dưới.
          <span className={styles.value} aria-hidden data-kpi-value>
            {spec.format(Number(value))}
          </span>
        )}
      />
      <span className={styles.srOnly}>{spec.format(target)}</span>
      <DeltaIndicator pct={today.deltaPct[spec.metric]} />
    </Card>
  );
}

/** 4 thẻ KPI của hôm nay; số được `kpi:tick` ghi đè trong cache (D-055). */
export function KpiCards() {
  const { data, isError, isFetching, refetch } = useGetKpiTodayQuery();

  if (!data && isError) {
    return (
      <BlockError
        message="Không tải được KPI hôm nay."
        onRetry={() => void refetch()}
        retrying={isFetching}
      />
    );
  }

  return (
    <Row gutter={[16, 16]}>
      {KPI_CARDS.map((spec) => (
        <Col key={spec.metric} {...COL}>
          {data ? (
            <KpiCard spec={spec} today={data} />
          ) : (
            <Card loading aria-busy="true" aria-label={spec.title} />
          )}
        </Col>
      ))}
    </Row>
  );
}
