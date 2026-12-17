import type { Product } from '@shoppulse/shared-types';

import { isLowStock } from './productCache';

export type InventoryView = 'all' | 'low';

/** `?view=low` → tab Sắp hết; thiếu hoặc giá trị khác → Tất cả. */
export function parseInventoryView(params: Pick<URLSearchParams, 'get'>): InventoryView {
  return params.get('view') === 'low' ? 'low' : 'all';
}

/** URL mới khi đổi tab: thêm/bỏ `view=low`, giữ nguyên các tham số khác. */
export function urlWithView(location: Pick<Location, 'pathname' | 'search'>, view: InventoryView) {
  const params = new URLSearchParams(location.search);
  if (view === 'low') params.set('view', 'low');
  else params.delete('view');
  const query = params.toString();
  return query ? `${location.pathname}?${query}` : location.pathname;
}

/** Chữ thường, bỏ dấu tiếng Việt (kể cả đ), để "ao thun" tìm được "Áo thun". */
export function normalizeSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

/** Lọc phía client (khoảng 30 sản phẩm): theo tab, rồi theo tên hoặc SKU. Giữ thứ tự của server. */
export function filterProducts(
  products: readonly Product[],
  { view, query }: { view: InventoryView; query: string },
): Product[] {
  const needle = normalizeSearch(query);
  return products.filter(
    (product) =>
      (view === 'all' || isLowStock(product)) &&
      (needle === '' ||
        normalizeSearch(product.name).includes(needle) ||
        normalizeSearch(product.sku).includes(needle)),
  );
}
