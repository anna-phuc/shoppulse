import { describe, expect, it } from 'vitest';

import { productCatalog } from './inventory.fixtures';
import { filterProducts, parseInventoryView, urlWithView } from './productFilter';

const ids = (list: { id: string }[]) => list.map((product) => product.id);

describe('filterProducts', () => {
  it('"Sắp hết" chỉ còn sản phẩm stock < ngưỡng (không gồm stock = ngưỡng, ngưỡng 0)', () => {
    expect(ids(filterProducts(productCatalog(), { view: 'low', query: '' }))).toEqual(['p_low']);
  });

  it('"Tất cả" giữ mọi sản phẩm theo thứ tự server', () => {
    expect(ids(filterProducts(productCatalog(), { view: 'all', query: '' }))).toEqual([
      'p_low',
      'p_edge',
      'p_ao',
      'p_mu',
      'p_free',
    ]);
  });

  it('tìm theo tên không dấu, không phân biệt hoa thường (kể cả đ)', () => {
    expect(ids(filterProducts(productCatalog(), { view: 'all', query: 'AO THUN' }))).toEqual([
      'p_ao',
    ]);
    expect(ids(filterProducts(productCatalog(), { view: 'all', query: 'do tang' }))).toEqual([
      'p_free',
    ]);
  });

  it('tìm theo SKU; kết hợp với tab', () => {
    expect(ids(filterProducts(productCatalog(), { view: 'all', query: 'mu-01' }))).toEqual([
      'p_mu',
    ]);
    expect(ids(filterProducts(productCatalog(), { view: 'low', query: 'mu-01' }))).toEqual([]);
  });
});

describe('view trên URL', () => {
  it('chỉ "low" là tab Sắp hết; thiếu hay giá trị khác → Tất cả', () => {
    expect(parseInventoryView(new URLSearchParams('view=low'))).toBe('low');
    expect(parseInventoryView(new URLSearchParams(''))).toBe('all');
    expect(parseInventoryView(new URLSearchParams('view=LOW'))).toBe('all');
  });

  it('thêm/bỏ view=low, giữ tham số khác', () => {
    const at = { pathname: '/admin/inventory', search: '?ref=overview' };
    expect(urlWithView(at, 'low')).toBe('/admin/inventory?ref=overview&view=low');
    expect(urlWithView({ ...at, search: '?view=low&ref=overview' }, 'all')).toBe(
      '/admin/inventory?ref=overview',
    );
    expect(urlWithView({ ...at, search: '?view=low' }, 'all')).toBe('/admin/inventory');
  });
});
