'use client';

import type { Order } from '@shoppulse/shared-types';
import { useMemo } from 'react';

import { useLocale } from '@/contexts/LocaleContext';
import type { Locale } from '@/i18n/messages';

/** Giờ hiển thị theo Việt Nam như mọi số liệu của shop (D-102), không theo múi giờ máy. */
const TIME_ZONE = 'Asia/Ho_Chi_Minh';
const INTL_LOCALE: Readonly<Record<Locale, string>> = { vi: 'vi-VN', en: 'en-US' };

export type OrderFormat = {
  money: (amount: number) => string;
  dateTime: (iso: string) => string;
};

export function createOrderFormat(locale: Locale): OrderFormat {
  const money = new Intl.NumberFormat(INTL_LOCALE[locale], {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  });
  const dateTime = new Intl.DateTimeFormat(INTL_LOCALE[locale], {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: TIME_ZONE,
  });
  return {
    money: (amount) => money.format(amount),
    dateTime: (iso) => dateTime.format(new Date(iso)),
  };
}

/** Bộ định dạng theo ngôn ngữ đang chọn; tạo lại chỉ khi đổi ngôn ngữ. */
export function useOrderFormat(): OrderFormat {
  const { locale } = useLocale();
  return useMemo(() => createOrderFormat(locale), [locale]);
}

/** "Số sản phẩm" của đơn: tổng số lượng (2 áo + 1 mũ = 3). */
export function itemCount(order: Order): number {
  return order.items.reduce((sum, item) => sum + item.qty, 0);
}
