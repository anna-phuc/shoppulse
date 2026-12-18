import type { OrderStatus } from '@shoppulse/shared-types';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { LOCALE_STORAGE_KEY } from '@/i18n/localeStore';
import { renderApp } from '@/test/renderApp';

import { StatusChip } from './StatusChip';

const chipOf = (label: string) => {
  const chip = screen.getByText(label, { exact: true }).closest('[data-status]');
  if (!(chip instanceof HTMLElement)) throw new Error(`Không thấy Chip "${label}"`);
  return chip;
};

describe('StatusChip (Customer)', () => {
  it.each<[OrderStatus, string]>([
    ['pending', 'Chờ xác nhận'],
    ['confirmed', 'Đã xác nhận'],
    ['packing', 'Đang đóng gói'],
    ['shipping', 'Đang giao'],
    ['delivered', 'Đã giao'],
    ['cancelled', 'Đã huỷ'],
  ])('%s → chữ "%s" kèm icon, không chỉ màu (SPEC Accessibility)', (status, label) => {
    renderApp(<StatusChip status={status} />);
    const chip = chipOf(label);
    expect(chip.dataset.status).toBe(status);
    expect(chip.querySelector('svg')).not.toBeNull();
  });

  it('6 trạng thái có 6 chữ khác nhau: không trạng thái nào trùng nhãn', () => {
    const statuses: OrderStatus[] = [
      'pending',
      'confirmed',
      'packing',
      'shipping',
      'delivered',
      'cancelled',
    ];
    const { container } = renderApp(
      <>
        {statuses.map((status) => (
          <StatusChip key={status} status={status} />
        ))}
      </>,
    );
    const labels = [...container.querySelectorAll('[data-status]')].map((chip) => chip.textContent);
    expect(new Set(labels).size).toBe(6);
  });

  it('tiếng Anh: nhãn theo ngôn ngữ đang chọn', () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'en');
    renderApp(<StatusChip status="shipping" />);
    expect(chipOf('Shipping').dataset.status).toBe('shipping');
  });
});
