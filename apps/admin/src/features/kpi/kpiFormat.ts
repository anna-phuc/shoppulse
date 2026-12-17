/** Dấu trừ thật (U+2212), không phải gạch nối ASCII: đọc rõ hơn và trình đọc màn hình đọc là "trừ". */
export const MINUS_SIGN = '−';

const percentFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const countFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const compactFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

/** `+8,1%`, `−12,3%`, `0%`: luôn có dấu để ý nghĩa không chỉ nằm ở màu. */
export function formatDeltaPct(pct: number): string {
  if (pct === 0) return '0%';
  const sign = pct > 0 ? '+' : MINUS_SIGN;
  return `${sign}${percentFormat.format(Math.abs(pct))}%`;
}

/** Số đơn: `1.234`. */
export function formatCount(value: number): string {
  return countFormat.format(value);
}

/** Nhãn trục tiền gọn: `950k`, `1,3 tr`, `2 tỷ`. Tự ghép đơn vị để không đổi theo dữ liệu ICU. */
export function formatCompactVnd(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? MINUS_SIGN : '';
  if (abs >= 1e9) return `${sign}${compactFormat.format(abs / 1e9)} tỷ`;
  if (abs >= 1e6) return `${sign}${compactFormat.format(abs / 1e6)} tr`;
  if (abs >= 1e3) return `${sign}${compactFormat.format(abs / 1e3)}k`;
  return `${sign}${countFormat.format(abs)}`;
}
