'use client';

import { Flex, Spin } from 'antd';

/** Màn chờ khi chưa biết phiên (status `unknown`): không chớp trang login hay dashboard. */
export function FullScreenSpinner({ label = 'Đang tải…' }: { label?: string }) {
  return (
    <Flex align="center" justify="center" style={{ minHeight: '100vh' }} role="status">
      <Spin size="large" description={label} />
    </Flex>
  );
}
