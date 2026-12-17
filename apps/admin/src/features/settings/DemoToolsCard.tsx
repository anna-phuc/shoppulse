'use client';

import { addListener } from '@reduxjs/toolkit';
import { App, Button, Card, Flex, Typography } from 'antd';
import { useEffect } from 'react';

import { selectConnection } from '@/features/connection/connectionSlice';
import { demoToolsAvailable } from '@/socket/config';
import { simulateOfflineRejected, socketSimulateOffline } from '@/socket/socketActions';
import type { AppDispatch, RootState } from '@/store';
import { useAppDispatch, useAppSelector } from '@/store/hooks';

import { selectOfflineSimulationEndsAt } from './settingsSlice';
import { useCountdown } from './useCountdown';

/** Thời gian giả lập mất mạng của nút demo. */
export const SIMULATE_OFFLINE_MS = 10_000;

const addAppListener = addListener.withTypes<RootState, AppDispatch>();

/**
 * Card "Công cụ demo" (T16): "Giả lập mất mạng 10 giây" → `socket/simulateOffline(10000)`.
 * - Nút disabled khi client không `connected` (đang giả lập thì status là `reconnecting`), hoặc mốc
 *   kết thúc còn ở tương lai. Vì vậy nút chờ **trạng thái thật** của client: hết 10 giây mà chưa nối
 *   lại thì hiện "Đang kết nối lại…", chỉ bật lại khi `connected`.
 * - Client từ chối (`simulateOfflineRejected`) → cảnh báo, không đếm ngược.
 * - `demoToolsAvailable()` false (production không có cờ) → nút disabled kèm ghi chú env (D-058).
 */
export function DemoToolsCard() {
  const dispatch = useAppDispatch();
  const { message } = App.useApp();
  const { status } = useAppSelector(selectConnection);
  const endsAt = useAppSelector(selectOfflineSimulationEndsAt);
  const secondsLeft = useCountdown(endsAt);
  const available = demoToolsAvailable();

  useEffect(
    () =>
      dispatch(
        addAppListener({
          actionCreator: simulateOfflineRejected,
          effect: (_action, listenerApi) => {
            const connected = listenerApi.getState().connection.status === 'connected';
            void message.warning(
              connected
                ? 'Công cụ demo đang tắt ở bản này.'
                : 'Chỉ giả lập được khi đang kết nối (Live).',
            );
          },
        }),
      ),
    [dispatch, message],
  );

  const simulating = secondsLeft > 0;
  const waitingReconnect = endsAt !== null && !simulating && status !== 'connected';
  const disabled = !available || status !== 'connected' || simulating;

  let label = 'Giả lập mất mạng 10 giây';
  if (simulating) label = `Đang mất mạng… còn ${String(secondsLeft)} giây`;
  else if (waitingReconnect) label = 'Đang kết nối lại…';

  let note: string | null = null;
  if (!available) note = 'Công cụ demo chưa bật ở bản này (NEXT_PUBLIC_DEMO_TOOLS).';
  else if (status !== 'connected' && endsAt === null)
    note = 'Chỉ dùng được khi đang kết nối (Live).';

  return (
    <Card title="Công cụ demo">
      <Flex vertical gap={8} align="flex-start">
        <Button
          disabled={disabled}
          onClick={() => dispatch(socketSimulateOffline(SIMULATE_OFFLINE_MS))}
        >
          {label}
        </Button>
        <Typography.Text type="secondary">
          Đơn phát sinh trong lúc mất mạng sẽ được bù khi kết nối lại
        </Typography.Text>
        {note === null ? null : <Typography.Text type="warning">{note}</Typography.Text>}
      </Flex>
    </Card>
  );
}
