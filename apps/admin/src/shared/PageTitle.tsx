'use client';

import { Typography } from 'antd';

/** Tiêu đề trang tạm cho các màn hình chưa làm (T08, T13–T16). */
export function PageTitle({ children }: { children: string }) {
  return <Typography.Title level={3}>{children}</Typography.Title>;
}
