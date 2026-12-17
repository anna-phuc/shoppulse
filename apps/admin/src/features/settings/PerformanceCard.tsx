'use client';

import { LIMITS } from '@shoppulse/shared-types';
import { Card, Flex, Switch, Typography } from 'antd';
import { useId } from 'react';

import { socketSetBatchWindow } from '@/socket/socketActions';
import { useAppDispatch, useAppSelector } from '@/store/hooks';

import { selectBatchWindowMs } from './settingsSlice';

/**
 * Card "Hiệu năng" (T16, dùng ở T21): switch "Batch sự kiện" đặt cửa sổ batch của client
 * 250 ms ↔ 0 qua `socket/setBatchWindow`. Chỉ render khi `demoToolsAvailable()` (SettingsPage).
 * Không lưu qua F5 (về 250).
 */
export function PerformanceCard() {
  const dispatch = useAppDispatch();
  const windowMs = useAppSelector(selectBatchWindowMs);
  const labelId = useId();
  return (
    <Card title="Hiệu năng">
      <Flex justify="space-between" align="center" gap={16}>
        <div>
          <Typography.Text id={labelId} strong>
            Batch sự kiện
          </Typography.Text>
          <br />
          <Typography.Text type="secondary">
            {`Gom sự kiện realtime theo cửa sổ ${String(LIMITS.BATCH_WINDOW_MS)} ms. Tắt để so số lần render. Tin chat luôn xả ngay.`}
          </Typography.Text>
        </div>
        <Switch
          aria-labelledby={labelId}
          checked={windowMs > 0}
          onChange={(checked) =>
            dispatch(socketSetBatchWindow(checked ? LIMITS.BATCH_WINDOW_MS : 0))
          }
        />
      </Flex>
    </Card>
  );
}
