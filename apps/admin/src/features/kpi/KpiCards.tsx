'use client';

import type { KpiMetric, KpiToday } from '@shoppulse/shared-types';
import { Card, Col, Row, Statistic, Typography } from 'antd';
import { useId, useRef } from 'react';

import { BlockError } from '@/features/overview/BlockError';
import { formatVnd } from '@/shared/formatVnd';

import { DeltaIndicator } from './DeltaIndicator';
import styles from './Kpi.module.css';
import { useGetKpiTodayQuery } from './kpiApi';
import { formatCount } from './kpiFormat';
import { useCountUpText } from './useCountUpText';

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
  const valueRef = useRef<HTMLSpanElement>(null);
  // React render số cuối; hiệu ứng đếm ghi thẳng vào text node của span, không re-render (D-137).
  useCountUpText(valueRef, target, spec.format);
  return (
    <Card role="group" aria-labelledby={titleId} data-metric={spec.metric}>
      <Statistic
        title={<span id={titleId}>{spec.title}</span>}
        value={target}
        formatter={() => (
          // Số đang đếm chỉ để nhìn; trình đọc màn hình đọc số cuối ở dưới. Đúng một text node (hook ghi
          // `nodeValue` của nó): không thêm phần tử con vào span này.
          <span ref={valueRef} className={styles.value} aria-hidden data-kpi-value>
            {spec.format(target)}
          </span>
        )}
      />
      <span className={styles.srOnly}>{spec.format(target)}</span>
      <DeltaIndicator pct={today.deltaPct[spec.metric]} />
    </Card>
  );
}

/** Chữ mẫu của phần giữ chỗ: gần bề rộng chữ thật để dòng delta xuống hàng giống thẻ thật ở cột hẹp. */
const SAMPLE_VALUE = '00.000.000 ₫';
const SAMPLE_DELTA = '↑ +00%';
const SAMPLE_DELTA_LABEL = 'so với cùng giờ hôm qua';

/**
 * Một ô giữ chỗ: chữ mẫu nằm trong CSS `content` (không có trong DOM, không bị đọc hay tìm thấy), ẩn đi
 * nhưng vẫn chiếm đúng hộp dòng của chữ thật cùng cỡ; thanh xám vẽ đè lên.
 */
function Placeholder({ sample }: { sample: string }) {
  return <span className={styles.placeholder} data-sample={sample} />;
}

/**
 * Thẻ KPI lúc đang tải (D-133): **cùng cấu trúc** với `KpiCard` (Card → Statistic có tiêu đề thật → dòng
 * số → dòng delta cùng class), chỉ thay chữ số bằng ô giữ chỗ. Chiều cao bằng thẻ thật ở mọi breakpoint
 * vì dùng cùng cỡ chữ và line-height, không đặt chiều cao cứng: có dữ liệu thì không đẩy khối bên dưới
 * (CLS, Lighthouse mobile T21: 0,145 do skeleton mặc định của `Card loading` thấp hơn thẻ thật).
 * Dòng delta xuống hàng theo bề rộng thẻ (container query `kpi-delta`, D-136), không theo chữ, nên khớp
 * với thẻ thật ở cả 4 trạng thái delta.
 */
function KpiCardSkeleton({ spec }: { spec: KpiCardSpec }) {
  return (
    <Card aria-busy="true" aria-label={spec.title} data-metric={spec.metric}>
      <Statistic
        title={spec.title}
        formatter={() => (
          <span className={styles.value} aria-hidden>
            <Placeholder sample={SAMPLE_VALUE} />
          </span>
        )}
      />
      <div className={styles.delta} aria-hidden>
        <span className={styles.deltaValue}>
          <Placeholder sample={SAMPLE_DELTA} />
        </span>
        <Typography.Text type="secondary" className={styles.deltaLabel}>
          <Placeholder sample={SAMPLE_DELTA_LABEL} />
        </Typography.Text>
      </div>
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
          {data ? <KpiCard spec={spec} today={data} /> : <KpiCardSkeleton spec={spec} />}
        </Col>
      ))}
    </Row>
  );
}
