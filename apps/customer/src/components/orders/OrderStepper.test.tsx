import type { Order } from '@shoppulse/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { LocaleProvider } from '@/contexts/LocaleContext';
import { makeOrder } from '@/test/orders';

import { createOrderFormat } from './orderFormat';
import { OrderStepper } from './OrderStepper';

const CREATED = '2026-12-01T03:00:00.000Z';
const UPDATED = '2026-12-02T09:30:00.000Z';
const format = createOrderFormat('vi');

function renderStepper(order: Order, pulse: number | null = null) {
  return render(
    <LocaleProvider>
      <OrderStepper order={order} pulse={pulse} />
    </LocaleProvider>,
  );
}

const step = (status: string) => {
  const element = document.querySelector(`[data-step="${status}"]`);
  if (!(element instanceof HTMLElement)) throw new Error(`Không có bước ${status}`);
  return element;
};
/** Chữ của nhãn + dòng phụ (giờ), không gồm số trong icon. */
const labelText = (status: string) =>
  step(status).querySelector('.MuiStepLabel-labelContainer')?.textContent;
const stepStatuses = () =>
  [...document.querySelectorAll('[data-step]')].map((element) => element.getAttribute('data-step'));

describe('OrderStepper', () => {
  it('đơn cancelled → 2 bước: Đặt hàng hoàn thành, "Đã huỷ" là bước lỗi có updatedAt', () => {
    renderStepper(makeOrder(1, { status: 'cancelled', createdAt: CREATED, updatedAt: UPDATED }));
    expect(stepStatuses()).toEqual(['pending', 'cancelled']);
    const cancelled = step('cancelled');
    expect(cancelled.textContent).toContain('Đã huỷ');
    expect(cancelled.querySelector('.Mui-error')).not.toBeNull();
    expect(cancelled.textContent).toContain(format.dateTime(UPDATED));
    expect(step('pending').querySelector('.Mui-completed')).not.toBeNull();
    expect(step('pending').textContent).toContain(format.dateTime(CREATED));
    expect(screen.queryByText('Đã giao')).toBeNull();
  });

  it('đơn thường không có bước lỗi', () => {
    renderStepper(makeOrder(1, { status: 'confirmed' }));
    expect(document.querySelector('.Mui-error')).toBeNull();
  });

  it('shipping: bước 1 có createdAt, bước hiện tại có updatedAt, bước giữa không có giờ', () => {
    renderStepper(makeOrder(1, { status: 'shipping', createdAt: CREATED, updatedAt: UPDATED }));
    expect(stepStatuses()).toEqual(['pending', 'confirmed', 'packing', 'shipping', 'delivered']);
    expect(labelText('pending')).toBe(`Đặt hàng${format.dateTime(CREATED)}`);
    expect(labelText('confirmed')).toBe('Xác nhận');
    expect(labelText('packing')).toBe('Đóng gói');
    expect(labelText('shipping')).toBe(`Đang giao${format.dateTime(UPDATED)}`);
    expect(labelText('delivered')).toBe('Đã giao');
    expect(step('packing').querySelector('.Mui-completed')).not.toBeNull();
    expect(step('shipping').querySelector('.Mui-active')).not.toBeNull();
    expect(step('delivered').querySelector('.Mui-completed')).toBeNull();
  });

  it('delivered: mọi bước hoàn thành, bước cuối có updatedAt', () => {
    renderStepper(makeOrder(1, { status: 'delivered', createdAt: CREATED, updatedAt: UPDATED }));
    for (const status of ['pending', 'confirmed', 'packing', 'shipping', 'delivered']) {
      expect(step(status).querySelector('.Mui-completed')).not.toBeNull();
    }
    expect(step('delivered').textContent).toContain(format.dateTime(UPDATED));
  });

  it('pulse chỉ đặt trên bước hiện tại khi có', () => {
    const { unmount } = renderStepper(makeOrder(1, { status: 'packing' }));
    expect(document.querySelector('[data-pulse]')).toBeNull();
    unmount();
    renderStepper(makeOrder(1, { status: 'packing', version: 3 }), 3);
    expect(
      [...document.querySelectorAll('[data-pulse]')].map((el) => el.getAttribute('data-step')),
    ).toEqual(['packing']);
  });
});
