'use client';

import { Col, Flex, Row, Typography } from 'antd';

import { KpiCards } from '@/features/kpi/KpiCards';
import { RevenueChartCard } from '@/features/kpi/RevenueChartCard';

import { LiveOrderFeed } from './LiveOrderFeed';
import { LowStockPanel } from './LowStockPanel';

/**
 * Màn Overview: mỗi khối tự tải và tự báo lỗi (một khối lỗi không làm hỏng trang). Lưới: KPI 4/2/1
 * cột; từ desktop, cột trái là biểu đồ + panel sắp hết hàng, cột phải là live feed; tablet/mobile
 * xếp dọc.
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
          <Flex vertical gap={16}>
            <RevenueChartCard />
            <LowStockPanel />
          </Flex>
        </Col>
        <Col xs={24} xl={8}>
          <LiveOrderFeed />
        </Col>
      </Row>
    </Flex>
  );
}
