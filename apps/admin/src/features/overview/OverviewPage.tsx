'use client';

import { Col, Flex, Row, Typography } from 'antd';

import { KpiCards } from '@/features/kpi/KpiCards';
import { RevenueChartCard } from '@/features/kpi/RevenueChartCard';
import { RenderCounter } from '@/features/perf/RenderCounter';

import { LiveOrderFeed } from './LiveOrderFeed';
import { LowStockPanel } from './LowStockPanel';

/**
 * Màn Overview: mỗi khối tự tải và tự báo lỗi (một khối lỗi không làm hỏng trang). Lưới: KPI 4/2/1
 * cột; từ desktop, cột trái là biểu đồ + panel sắp hết hàng, cột phải là live feed; tablet/mobile
 * xếp dọc.
 *
 * Bộ đếm render (T21, D-124): `overview` cho cả trang, lồng thêm một Profiler cho mỗi khối để tách
 * commit của animation đếm số ở thẻ KPI (mỗi frame một commit, không phụ thuộc batch) khỏi commit do
 * realtime ở feed và biểu đồ.
 */
export function OverviewPage() {
  return (
    <RenderCounter id="overview">
      <Flex vertical gap={16}>
        <Typography.Title level={3} style={{ margin: 0 }}>
          Tổng quan
        </Typography.Title>
        <RenderCounter id="overview.kpi">
          <KpiCards />
        </RenderCounter>
        <Row gutter={[16, 16]}>
          <Col xs={24} xl={16}>
            <Flex vertical gap={16}>
              <RenderCounter id="overview.chart">
                <RevenueChartCard />
              </RenderCounter>
              <RenderCounter id="overview.lowstock">
                <LowStockPanel />
              </RenderCounter>
            </Flex>
          </Col>
          <Col xs={24} xl={8}>
            <RenderCounter id="overview.feed">
              <LiveOrderFeed />
            </RenderCounter>
          </Col>
        </Row>
      </Flex>
    </RenderCounter>
  );
}
