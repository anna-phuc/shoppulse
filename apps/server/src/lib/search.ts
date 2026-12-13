/**
 * Chuẩn hoá chuỗi để tìm kiếm: chữ thường, bỏ dấu tiếng Việt, gộp khoảng trắng.
 * SQLite LIKE chỉ không phân biệt hoa thường với ký tự ASCII, nên tên khách được lưu
 * thêm bản đã chuẩn hoá (`Customer.nameSearch`) và từ khoá cũng chuẩn hoá giống vậy.
 */
export function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Prisma `contains` trên SQLite dịch thành LIKE mà không thoát `%` và `_`
 * (đã thử: `contains: '%'` khớp mọi dòng). Tên đã chuẩn hoá và mã đơn không bao giờ
 * chứa các ký tự này, nên từ khoá có chúng chắc chắn không khớp: trả rỗng thay vì gửi LIKE.
 */
export function hasLikeWildcard(value: string): boolean {
  return /[%_]/.test(value);
}
