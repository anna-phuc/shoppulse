'use client';

import type { Product } from '@shoppulse/shared-types';
import { Progress } from 'antd';

import { isLowStock } from './productCache';

/** Thanh đầy khi tồn kho bằng 3 lần ngưỡng. */
const FULL_AT_THRESHOLD_TIMES = 3;

/**
 * Tồn kho so với 3 × ngưỡng, đỏ khi dưới ngưỡng (kèm Tag "Sắp hết" ở cột khác, không chỉ dựa vào
 * màu). Ngưỡng 0 là không theo dõi: thanh đầy, màu trung tính. Số hiện bên phải là tồn kho thật.
 */
export function StockProgress({ product }: { product: Product }) {
  const { stock, lowStockThreshold } = product;
  const tracked = lowStockThreshold > 0;
  const percent = tracked
    ? Math.min(100, Math.round((stock / (FULL_AT_THRESHOLD_TIMES * lowStockThreshold)) * 100))
    : 100;
  return (
    <Progress
      percent={percent}
      size="small"
      status={isLowStock(product) ? 'exception' : 'normal'}
      format={() => String(stock)}
      aria-label={
        tracked
          ? `Tồn kho ${String(stock)}, ngưỡng ${String(lowStockThreshold)}`
          : `Tồn kho ${String(stock)}, không theo dõi ngưỡng`
      }
    />
  );
}
