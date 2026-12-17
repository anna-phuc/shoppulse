'use client';

import { updateProductSchema, type Product } from '@shoppulse/shared-types';
import { App, Button, InputNumber, Typography } from 'antd';
import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';

import { readApiError } from '@/features/orders/apiError';

import { useUpdateProductThresholdMutation } from './productsApi';

const thresholdSchema = updateProductSchema.shape.lowStockThreshold;
export const THRESHOLD_HINT = 'Nhập số nguyên từ 0 đến 1000';

/** Đọc chữ đang gõ trong ô; `null` nếu không phải ngưỡng hợp lệ (cùng luật với server). */
function parseThreshold(target: EventTarget): number | null {
  // `onPressEnter` được gọi từ handler của khung bọc (currentTarget là div), nên đọc từ `target`.
  const text = target instanceof HTMLInputElement ? target.value : '';
  if (text.trim() === '') return null;
  const parsed = thresholdSchema.safeParse(Number(text));
  return parsed.success ? parsed.data : null;
}

/**
 * Ô ngưỡng sửa tại chỗ, dùng được hoàn toàn bằng bàn phím.
 * - Xem: nút (Tab tới, Enter/Space hoặc click để sửa).
 * - Sửa: Enter lưu, Esc huỷ (hai cách này trả focus về nút), mất focus (Tab, click ra ngoài) lưu.
 * - Giá trị ngoài 0–1000 hoặc không nguyên: Enter không lưu, ô báo lỗi; mất focus thì huỷ.
 *
 * Không truyền `min`/`max`/`precision` cho `InputNumber`: rc-input-number tự kẹp/làm tròn giá trị
 * khi Enter hoặc blur (1500 → 1000, 2.5 → 3) rồi mới gọi `onPressEnter`, tức là lưu một số người
 * dùng không gõ. Ô để không kiểm soát và đọc chữ thật trong ô lúc Enter/blur.
 */
export function ThresholdCell({ product }: { product: Product }) {
  const [editing, setEditing] = useState(false);
  const [invalid, setInvalid] = useState(false);
  /** Đã lưu/huỷ: blur đến sau Enter/Esc (ô bị gỡ) không xử lý lần nữa. */
  const finishedRef = useRef(false);
  const restoreFocusRef = useRef(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const hintId = useId();
  const [updateThreshold] = useUpdateProductThresholdMutation();
  const { message } = App.useApp();

  useEffect(() => {
    if (!editing && restoreFocusRef.current) {
      restoreFocusRef.current = false;
      buttonRef.current?.focus();
    }
  }, [editing]);

  const startEditing = () => {
    finishedRef.current = false;
    setInvalid(false);
    setEditing(true);
  };

  const finish = (restoreFocus: boolean) => {
    finishedRef.current = true;
    restoreFocusRef.current = restoreFocus;
    setInvalid(false);
    setEditing(false);
  };

  const save = (value: number) => {
    if (value === product.lowStockThreshold) return;
    updateThreshold({ id: product.id, lowStockThreshold: value })
      .unwrap()
      .catch((error: unknown) => {
        const { message: serverMessage } = readApiError(error);
        void message.error(
          `Không lưu được ngưỡng của ${product.name}${serverMessage ? `: ${serverMessage}` : ''}. Đã khôi phục giá trị cũ.`,
        );
      });
  };

  const onPressEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (finishedRef.current) return;
    const value = parseThreshold(event.target);
    if (value === null) {
      setInvalid(true);
      return;
    }
    finish(true);
    save(value);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      // Focus về nút ngay trong lần render này; chặn hành động mặc định để phím Enter đó không
      // "bấm" luôn nút vừa nhận focus (mở lại ô sửa). `onPressEnter` vẫn chạy.
      event.preventDefault();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      finish(true);
    }
  };

  const onBlur = (event: FocusEvent<HTMLInputElement>) => {
    if (finishedRef.current) return;
    const value = parseThreshold(event.target);
    finish(false);
    if (value !== null) save(value);
  };

  if (!editing) {
    return (
      <Button
        ref={buttonRef}
        type="text"
        size="small"
        aria-label={`Sửa ngưỡng của ${product.name}, hiện ${String(product.lowStockThreshold)}`}
        onClick={startEditing}
      >
        {product.lowStockThreshold}
      </Button>
    );
  }

  return (
    <div>
      <InputNumber
        autoFocus
        size="small"
        style={{ width: 96 }}
        defaultValue={product.lowStockThreshold}
        changeOnBlur={false}
        status={invalid ? 'error' : undefined}
        aria-label={`Ngưỡng mới của ${product.name}`}
        aria-invalid={invalid}
        aria-describedby={invalid ? hintId : undefined}
        aria-valuemin={0}
        aria-valuemax={1000}
        onInput={() => {
          setInvalid(false);
        }}
        onPressEnter={onPressEnter}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      />
      {invalid && (
        <Typography.Text id={hintId} type="danger" style={{ display: 'block', fontSize: 12 }}>
          {THRESHOLD_HINT}
        </Typography.Text>
      )}
    </div>
  );
}
