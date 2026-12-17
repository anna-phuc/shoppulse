/** Khoảng trắng không ngắt dòng, để `₫` không bị tách sang dòng khác. */
const NBSP = String.fromCharCode(0xa0);
const groupFormatter = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });

/**
 * Tiền VND dạng `1.250.000 ₫` (khoảng trắng không ngắt dòng trước `₫`). Tự ghép ký hiệu thay vì
 * `style: 'currency'` để kết quả không đổi theo phiên bản dữ liệu ICU của trình duyệt.
 */
export function formatVnd(amount: number): string {
  return `${groupFormatter.format(amount)}${NBSP}₫`;
}
