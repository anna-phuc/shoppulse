'use client';

import type { SimulatorMode } from '@shoppulse/shared-types';
import { App, Card, Segmented, Skeleton, Space, Typography } from 'antd';

import { BlockError } from '@/features/overview/BlockError';
import { useAppSelector } from '@/store/hooks';

import { toClientDeadline } from './serverTime';
import { selectServerOffsetMs } from './settingsSlice';
import { useGetSimulatorModeQuery, useSetSimulatorModeMutation } from './simulatorApi';
import { useCountdown } from './useCountdown';

const MODE_OPTIONS: { value: SimulatorMode; label: string }[] = [
  { value: 'normal', label: 'Bình thường' },
  { value: 'burst', label: 'Burst' },
  { value: 'paused', label: 'Tạm dừng' },
];

const MODE_HINT: Record<SimulatorMode, string> = {
  normal: 'Một đơn mới mỗi 3–8 giây, thỉnh thoảng đơn cũ đổi trạng thái và khách nhắn tin.',
  burst: '50 sự kiện/giây trong 30 giây, xong tự về Bình thường.',
  paused: 'Simulator dừng: không có đơn hay tin nhắn mới.',
};

function isSimulatorMode(value: unknown): value is SimulatorMode {
  return MODE_OPTIONS.some((option) => option.value === value);
}

/**
 * Card "Simulator" (T16, D-058). Chế độ đọc từ cache `getSimulatorMode` (GET khi mở trang); sự kiện
 * `simulator:mode` vá cache (tab Admin khác cập nhật theo). Đang burst: đếm ngược tới
 * `burstEndsAt` đổi sang đồng hồ client bằng độ lệch lấy từ `kpi:tick` (đồng hồ client lệch không
 * làm sai số giây). Về 0 mà server chưa báo `normal` thì hiện "Đang kết thúc…": client không tự
 * đổi chế độ.
 */
export function SimulatorCard() {
  const { message } = App.useApp();
  const query = useGetSimulatorModeQuery();
  const [setMode, mutation] = useSetSimulatorModeMutation();
  const offset = useAppSelector(selectServerOffsetMs);

  const state = query.data;
  const deadline = state?.mode === 'burst' ? toClientDeadline(state.burstEndsAt, offset) : null;
  const secondsLeft = useCountdown(deadline);
  const shownMode = mutation.isLoading ? mutation.originalArgs : state?.mode;

  const onChange = (value: unknown) => {
    if (!isSimulatorMode(value)) return;
    setMode(value)
      .unwrap()
      .catch(() => {
        void message.error('Không đổi được chế độ simulator. Vui lòng thử lại.');
      });
  };

  let body;
  if (state === undefined && query.isError) {
    body = (
      <BlockError
        message="Không tải được chế độ simulator"
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  } else if (state === undefined) {
    body = <Skeleton active paragraph={false} />;
  } else {
    body = (
      <Space orientation="vertical" size={8} style={{ width: '100%' }}>
        <Segmented<SimulatorMode>
          block
          aria-label="Chế độ simulator"
          options={MODE_OPTIONS}
          value={shownMode ?? state.mode}
          disabled={mutation.isLoading}
          onChange={onChange}
        />
        <Typography.Text type="secondary">{MODE_HINT[shownMode ?? state.mode]}</Typography.Text>
        {state.mode === 'burst' && deadline !== null ? (
          // Không đọc từng giây cho trình đọc màn hình (aria-live="off").
          <Typography.Text strong aria-live="off" data-testid="burst-countdown">
            {secondsLeft > 0 ? `Burst còn ${String(secondsLeft)} giây` : 'Đang kết thúc…'}
          </Typography.Text>
        ) : null}
      </Space>
    );
  }

  return <Card title="Simulator">{body}</Card>;
}
