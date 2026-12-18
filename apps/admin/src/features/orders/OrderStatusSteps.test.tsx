import type { OrderStatus } from '@shoppulse/shared-types';
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OrderStatusSteps } from './OrderStatusSteps';

const CREATED = '2026-12-15T01:00:00.000Z'; // 08:00:00 15/12/2026 giờ VN
const UPDATED = '2026-12-15T03:30:00.000Z'; // 10:30:00 15/12/2026 giờ VN

/** Ghi lại mọi cảnh báo console trong test (thay vì in ra), để assert trên nội dung. */
let logged: string[] = [];
beforeEach(() => {
  logged = [];
  const record = (...args: unknown[]) => {
    logged.push(args.map(String).join(' '));
  };
  vi.spyOn(console, 'error').mockImplementation(record);
  vi.spyOn(console, 'warn').mockImplementation(record);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const stepContents = (container: HTMLElement) =>
  [...container.querySelectorAll('.ant-steps-item')].map(
    (item) => item.querySelector('.ant-steps-item-content')?.textContent ?? '',
  );

describe('OrderStatusSteps', () => {
  it.each<OrderStatus>(['pending', 'confirmed', 'packing', 'shipping', 'delivered', 'cancelled'])(
    '%s: không phát cảnh báo [antd: Steps]',
    (status) => {
      render(<OrderStatusSteps order={{ status, createdAt: CREATED, updatedAt: UPDATED }} />);
      expect(logged.filter((line) => line.includes('[antd: Steps]'))).toEqual([]);
      expect(logged.filter((line) => line.includes('[antd'))).toEqual([]);
    },
  );

  it('thời điểm vẫn nằm ở vùng nội dung của bước: tạo ở bước đầu, cập nhật ở bước hiện tại', () => {
    const { container } = render(
      <OrderStatusSteps order={{ status: 'packing', createdAt: CREATED, updatedAt: UPDATED }} />,
    );
    const titles = [...container.querySelectorAll('.ant-steps-item-title')].map(
      (title) => title.textContent,
    );
    expect(titles).toEqual([
      'Chờ xác nhận',
      'Đã xác nhận',
      'Đang đóng gói',
      'Đang giao',
      'Đã giao',
    ]);
    expect(stepContents(container)).toEqual([
      '08:00:00 15/12/2026',
      '',
      '10:30:00 15/12/2026',
      '',
      '',
    ]);
  });

  /** Tiêu đề bước đang ở (AntD đánh dấu bằng class `-active`; Steps không có role/aria-current). */
  const activeTitle = (container: HTMLElement) =>
    container.querySelector('.ant-steps-item-active .ant-steps-item-title')?.textContent;
  const titlesOf = (container: HTMLElement) =>
    [...container.querySelectorAll('.ant-steps-item-title')].map((title) => title.textContent);

  it.each<[OrderStatus, string]>([
    ['pending', 'Chờ xác nhận'],
    ['confirmed', 'Đã xác nhận'],
    ['packing', 'Đang đóng gói'],
    ['shipping', 'Đang giao'],
    ['delivered', 'Đã giao'],
  ])('%s: 5 bước, bước hiện tại là "%s", các bước trước đã xong', (status, label) => {
    const { container } = render(
      <OrderStatusSteps order={{ status, createdAt: CREATED, updatedAt: UPDATED }} />,
    );
    expect(titlesOf(container)).toHaveLength(5);
    expect(activeTitle(container)).toBe(label);
    const items = [...container.querySelectorAll('.ant-steps-item')];
    const current = items.findIndex((item) => item.classList.contains('ant-steps-item-active'));
    for (const item of items.slice(0, current)) {
      expect(item.classList.contains('ant-steps-item-finish')).toBe(true);
    }
    expect(container.querySelector('.ant-steps-item-error')).toBeNull();
  });

  it('cancelled: chỉ 2 bước "Chờ xác nhận" → "Đã huỷ", bước huỷ là lỗi và mang thời điểm cập nhật', () => {
    const { container } = render(
      <OrderStatusSteps order={{ status: 'cancelled', createdAt: CREATED, updatedAt: UPDATED }} />,
    );
    expect(titlesOf(container)).toEqual(['Chờ xác nhận', 'Đã huỷ']);
    expect(activeTitle(container)).toBe('Đã huỷ');
    const error = container.querySelector('.ant-steps-item-error');
    expect(error?.querySelector('.ant-steps-item-title')?.textContent).toBe('Đã huỷ');
    expect(stepContents(container)).toEqual(['08:00:00 15/12/2026', '10:30:00 15/12/2026']);
  });
});
