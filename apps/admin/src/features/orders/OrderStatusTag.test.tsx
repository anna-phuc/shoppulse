import type { OrderStatus } from '@shoppulse/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { OrderStatusTag } from './OrderStatusTag';

describe('OrderStatusTag', () => {
  it.each<[OrderStatus, string]>([
    ['pending', 'Chờ xác nhận'],
    ['confirmed', 'Đã xác nhận'],
    ['packing', 'Đang đóng gói'],
    ['shipping', 'Đang giao'],
    ['delivered', 'Đã giao'],
    ['cancelled', 'Đã huỷ'],
  ])('%s → chữ "%s" (không chỉ màu), không có spinner khi không lưu', (status, label) => {
    render(<OrderStatusTag status={status} />);
    expect(screen.getByText(label, { exact: true })).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'Đang cập nhật' })).toBeNull();
  });

  it('đang chờ server (saving) → vẫn có chữ trạng thái và thêm spinner "Đang cập nhật"', () => {
    render(<OrderStatusTag status="confirmed" saving />);
    expect(screen.getByText('Đã xác nhận', { exact: true })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Đang cập nhật' })).toBeTruthy();
  });

  it('saving={false} giống không truyền: không spinner', () => {
    render(<OrderStatusTag status="packing" saving={false} />);
    expect(screen.getByText('Đang đóng gói', { exact: true })).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'Đang cập nhật' })).toBeNull();
  });
});
