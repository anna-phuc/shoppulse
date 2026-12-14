/** Một dòng hàng đủ để tính lợi nhuận (snapshot giá và giá vốn lúc đặt, D-004: số nguyên đồng). */
export type ProfitLine = { price: number; cost: number; qty: number };

/**
 * Lợi nhuận ước tính của một đơn = Σ (price − cost) × qty. Có thể âm (bán lỗ).
 * Mọi chỗ tạo đơn (seed, simulator ở T06) phải ghi kết quả này vào `Order.profit` (D-026).
 */
export function orderProfit(lines: readonly ProfitLine[]): number {
  return lines.reduce((sum, line) => sum + (line.price - line.cost) * line.qty, 0);
}
