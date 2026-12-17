'use client';

import { Col, Row } from 'antd';

import { PageTitle } from '@/shared/PageTitle';
import { demoToolsAvailable } from '@/socket/config';

import { AppearanceCard } from './AppearanceCard';
import { DemoToolsCard } from './DemoToolsCard';
import { PerformanceCard } from './PerformanceCard';
import { SimulatorCard } from './SimulatorCard';

/**
 * Màn Settings (`/admin/settings`, T16): Simulator, Giao diện, Công cụ demo, và Hiệu năng (chỉ khi
 * công cụ demo dùng được). Dưới `xl` các card xếp một cột.
 */
export function SettingsPage() {
  const showPerformance = demoToolsAvailable();
  return (
    <>
      <PageTitle>Cài đặt</PageTitle>
      <Row gutter={[16, 16]}>
        <Col xs={24} xl={12}>
          <SimulatorCard />
        </Col>
        <Col xs={24} xl={12}>
          <AppearanceCard />
        </Col>
        <Col xs={24} xl={12}>
          <DemoToolsCard />
        </Col>
        {showPerformance ? (
          <Col xs={24} xl={12}>
            <PerformanceCard />
          </Col>
        ) : null}
      </Row>
    </>
  );
}
