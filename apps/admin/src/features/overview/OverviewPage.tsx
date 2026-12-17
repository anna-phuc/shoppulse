'use client';

import { Col, Flex, Row, Typography } from 'antd';

import { KpiCards } from '@/features/kpi/KpiCards';
import { RevenueChartCard } from '@/features/kpi/RevenueChartCard';

import { LiveOrderFeed } from './LiveOrderFeed';

/**
 * Màn Overview: mỗi khối tự tải và tự báo lỗi (một khối lỗi không làm hỏng trang). Lưới: KPI 4/2/1
 * cột; biểu đồ và live feed cạnh nhau từ desktop, xếp dọc ở tablet/mobile.
 */
export function OverviewPage() {
  return (
    <Flex vertical gap={16}>
      <Typography.Title level={3} style={{ margin: 0 }}>
        Tổng quan
      </Typography.Title>
      <KpiCards />
      <Row gutter={[16, 16]}>
        <Col xs={24} xl={16}>
          <RevenueChartCard />
        </Col>
        <Col xs={24} xl={8}>
          <LiveOrderFeed />
        </Col>
      </Row>
    </Flex>
  );
}
