'use client';

import Step from '@mui/material/Step';
import StepLabel, { stepLabelClasses } from '@mui/material/StepLabel';
import Stepper from '@mui/material/Stepper';
import { keyframes } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import type { Order, OrderStatus } from '@shoppulse/shared-types';

import { useT } from '@/contexts/LocaleContext';

import { useOrderFormat } from './orderFormat';
import { FLOW_STEPS, STEP_LABEL } from './statusMeta';

/** Thời gian "nhấn" của bước vừa đổi. */
export const PULSE_MS = 1_500;

const pulse = keyframes`
  0% { transform: scale(1); box-shadow: 0 0 0 0 currentColor; }
  30% { transform: scale(1.25); box-shadow: 0 0 0 6px transparent; }
  100% { transform: scale(1); box-shadow: 0 0 0 0 transparent; }
`;

export type StepView = {
  status: OrderStatus;
  completed: boolean;
  active: boolean;
  error: boolean;
  /** Thời điểm hiện dưới nhãn; `null` khi server không lưu (xem D-120). */
  at: string | null;
};

/**
 * Các bước của Stepper cho một đơn. Server không lưu lịch sử thời điểm từng trạng thái, nên chỉ biết:
 * bước "Đặt hàng" = `createdAt`, bước hiện tại = `updatedAt`; các bước đã qua ở giữa không có giờ (D-120).
 * Đơn huỷ: "Đặt hàng" → "Đã huỷ" (lỗi), vì không biết đơn bị huỷ ở `pending` hay `confirmed` (D-120).
 */
export function stepsOf(order: Order): StepView[] {
  if (order.status === 'cancelled') {
    return [
      { status: 'pending', completed: true, active: false, error: false, at: order.createdAt },
      { status: 'cancelled', completed: false, active: true, error: true, at: order.updatedAt },
    ];
  }
  const current = FLOW_STEPS.indexOf(order.status);
  const finished = order.status === 'delivered';
  return FLOW_STEPS.map((status, index) => ({
    status,
    completed: index < current || finished,
    active: index === current,
    error: false,
    at: index === 0 ? order.createdAt : index === current ? order.updatedAt : null,
  }));
}

/**
 * Stepper dọc 5 bước. `pulse` khác `null` (trạng thái vừa đổi qua realtime) → bước hiện tại "nhấn" một lần
 * trong 1,5 giây bằng CSS animation (không hẹn giờ JS); `key` gồm `pulse` để mỗi lần đổi chạy lại hiệu ứng.
 * Tắt khi `prefers-reduced-motion: reduce`.
 */
export function OrderStepper({ order, pulse: pulseKey }: { order: Order; pulse: number | null }) {
  const t = useT();
  const format = useOrderFormat();
  const steps = stepsOf(order);
  const activeIndex = steps.findIndex((step) => step.active);

  return (
    <Stepper orientation="vertical" activeStep={activeIndex}>
      {steps.map((step, index) => {
        const pulsing = step.active && pulseKey !== null;
        return (
          <Step
            key={pulsing ? `${step.status}-${pulseKey}` : step.status}
            index={index}
            completed={step.completed}
            active={step.active}
            data-step={step.status}
            data-pulse={pulsing || undefined}
          >
            <StepLabel
              error={step.error}
              optional={
                step.at ? (
                  <Typography variant="caption" color="text.secondary">
                    {format.dateTime(step.at)}
                  </Typography>
                ) : undefined
              }
              sx={
                pulsing
                  ? {
                      [`& .${stepLabelClasses.iconContainer} svg`]: {
                        borderRadius: '50%',
                        animation: `${pulse} ${PULSE_MS}ms ease-out 1`,
                        '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
                      },
                    }
                  : undefined
              }
            >
              {t(STEP_LABEL[step.status])}
            </StepLabel>
          </Step>
        );
      })}
    </Stepper>
  );
}
