import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { authenticated, renderWithStore } from '@/test/render';

import { DEFAULT_ORDER_FILTERS } from './orderFilters';
import { makeOrder, page } from './orders.fixtures';
import { OrdersTable } from './OrdersTable';

const noop = () => undefined;

function renderTable() {
  const order = makeOrder();
  const view = renderWithStore(
    <OrdersTable
      data={page([order])}
      isFetching={false}
      filters={DEFAULT_ORDER_FILTERS}
      selectedIds={[]}
      onSelect={noop}
      onPageChange={noop}
      onSortChange={noop}
      onOpen={noop}
      onClear={noop}
      onFirstPage={noop}
    />,
    { auth: authenticated() },
  );
  return { ...view, order };
}

/**
 * jsdom không tính layout nên không đo được "trang không tràn ngang ở 375 px" (kiểm trong trình
 * duyệt, PR). Ở đây kiểm thứ AntD dựng ra khi có `scroll.x`: khung `.ant-table-content` cuộn ngang
 * và `<table>` rộng theo nội dung, nên phần tràn nằm trong khung chứ không đẩy rộng trang.
 */
describe('OrdersTable trên màn hẹp', () => {
  it('khung bảng cuộn ngang (scroll.x = max-content), dòng vẫn hiển thị', () => {
    const { container, order } = renderTable();

    const content = container.querySelector<HTMLElement>('.ant-table-content');
    expect(content).not.toBeNull();
    expect(content?.style.overflowX).toBe('auto');

    const table = content?.querySelector('table');
    expect(table?.style.width).toBe('max-content');
    expect(container.querySelector('.ant-table-scroll-horizontal')).not.toBeNull();

    expect(screen.getByText(order.code)).toBeTruthy();
  });
});
