/**
 * Ô tìm kiếm của Orders khi `useSearchParams` về trễ (D-129).
 *
 * Next cập nhật `useSearchParams` trong một Transition, sau `history.replaceState`. Trong khoảng đó ô có thể
 * đã gửi thêm giá trị và người dùng có thể đang gõ tiếp. Hai cách dựng, đều tất định (đồng hồ giả, không
 * chờ thời gian thật):
 * - H1: thanh lọc đứng một mình, URL giả trong test làm như `setFilters` (so với URL, `null` = không ghi).
 *   "State về" = `rerender` với `filters.q` do test chọn, nên điều khiển được thứ tự về (lần lượt hay gộp).
 * - H2: hook thật `useOrderFilters` + mock `next/navigation` (`pauseUrlSync` giữ hook ở URL cũ). Khẳng định
 *   trên `window.location.search`.
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { enableRtlFakeTimers } from '@/test/fakeTimers';
import {
  navigation,
  pauseUrlSync,
  resumeUrlSync,
  setLocation,
  startHistory,
} from '@/test/navigation';

import { OrderFiltersBar, SEARCH_DEBOUNCE_MS } from './OrderFiltersBar';
import { DEFAULT_ORDER_FILTERS, type OrderFilters } from './orderFilters';
import { useOrderFilters, type FilterUpdate } from './useOrderFilters';

const searchBox = () => screen.getByRole('searchbox', { name: 'Tìm mã đơn hoặc tên khách' });

/** Giá trị đang hiện trong ô tìm kiếm. */
function boxValue(): string {
  const box = searchBox();
  if (!(box instanceof HTMLInputElement)) throw new Error('Ô tìm kiếm không phải <input>');
  return box.value;
}

function setupUser() {
  // Đồng hồ giả không tự chạy: hẹn giờ debounce chỉ chạy khi test tua.
  enableRtlFakeTimers();
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
}

function tick(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

/** Xoá ô rồi gõ `value`; `enter` thì nhấn Enter sau đó. */
async function typeInto(user: ReturnType<typeof userEvent.setup>, value: string, enter = false) {
  await user.clear(searchBox());
  await user.type(searchBox(), enter ? `${value}{Enter}` : value);
}

/** H1: thanh lọc + URL giả. `arrive(q)` = Next commit `useSearchParams` với `q`. */
function renderBar(initialQ?: string) {
  const url = { q: initialQ, writes: [] as (string | undefined)[] };
  const onChange = (update: FilterUpdate): boolean => {
    const current: OrderFilters = { ...DEFAULT_ORDER_FILTERS, q: url.q };
    const patch = typeof update === 'function' ? update(current) : update;
    if (patch === null) return false;
    if ('q' in patch) url.q = patch.q;
    url.writes.push(url.q);
    return true;
  };
  const bar = (q: string | undefined) => (
    <OrderFiltersBar
      filters={{ ...DEFAULT_ORDER_FILTERS, q }}
      onChange={onChange}
      onClear={() => undefined}
    />
  );
  const { rerender } = render(bar(initialQ));
  return {
    url,
    arrive: (q: string | undefined) => {
      rerender(bar(q));
    },
  };
}

/** H2: hook thật. */
function Harness() {
  const { filters, setFilters, clearFilters } = useOrderFilters();
  return <OrderFiltersBar filters={filters} onChange={setFilters} onClear={clearFilters} />;
}

const urlQ = () => new URLSearchParams(window.location.search).get('q');

describe('OrderFiltersBar: ô tìm kiếm khi useSearchParams về trễ (D-129)', () => {
  it('1. Enter mã 1, gõ mã 2 trước khi state về; mã 1 về → ô vẫn là mã 2; Enter → URL q = mã 2', async () => {
    const user = setupUser();
    const { url, arrive } = renderBar();
    await typeInto(user, 'SP1', true);
    expect(url.q).toBe('SP1');
    await typeInto(user, 'SP2');

    arrive('SP1');
    expect(boxValue()).toBe('SP2');

    await user.type(searchBox(), '{Enter}');
    expect(url.q).toBe('SP2');
    expect(url.writes).toEqual(['SP1', 'SP2']);
  });

  it('2. như 1 nhưng đi bằng debounce: mã 1 về → ô vẫn là mã 2; hết debounce → URL q = mã 2', async () => {
    const user = setupUser();
    const { url, arrive } = renderBar();
    await typeInto(user, 'SP1');
    tick(SEARCH_DEBOUNCE_MS);
    expect(url.q).toBe('SP1');
    await typeInto(user, 'SP2');

    arrive('SP1');
    expect(boxValue()).toBe('SP2');

    tick(SEARCH_DEBOUNCE_MS);
    expect(url.q).toBe('SP2');
    expect(url.writes).toEqual(['SP1', 'SP2']);
  });

  it('3. Enter mã 1, Enter mã 2; về mã 1 rồi mã 2 → ô luôn là mã 2, không gửi lại mã 1', async () => {
    const user = setupUser();
    const { url, arrive } = renderBar();
    await typeInto(user, 'SP1', true);
    await typeInto(user, 'SP2', true);

    arrive('SP1');
    expect(boxValue()).toBe('SP2');
    arrive('SP2');
    expect(boxValue()).toBe('SP2');

    tick(SEARCH_DEBOUNCE_MS);
    expect(url.writes).toEqual(['SP1', 'SP2']);
  });

  it('4. ô đang focus, đổi từ ngoài sang giá trị chưa gửi → ô theo URL; Back về mã đã gửi trước đó → ô theo URL', async () => {
    const user = setupUser();
    const { arrive } = renderBar();
    await typeInto(user, 'SP1', true);
    expect(document.activeElement).toBe(searchBox());

    arrive('ZZ');
    expect(document.activeElement).toBe(searchBox());
    expect(boxValue()).toBe('ZZ');

    // Thay đổi từ ngoài đã xoá hàng đợi: SP1 về lúc này là của URL (Back), không phải của ô.
    arrive('SP1');
    expect(boxValue()).toBe('SP1');
  });

  it('5. Enter mã 1 rồi "Xoá lọc" trước khi state về → ô rỗng, URL không còn q', async () => {
    const user = setupUser();
    setLocation('/admin/orders', '?status=pending');
    render(<Harness />);
    pauseUrlSync();

    await typeInto(user, 'SP1', true);
    expect(urlQ()).toBe('SP1');
    await user.click(screen.getByRole('button', { name: 'Xoá lọc' }));
    act(() => {
      resumeUrlSync();
    });

    expect(boxValue()).toBe('');
    expect(window.location.search).toBe('');
    tick(SEARCH_DEBOUNCE_MS);
    expect(window.location.search).toBe('');
  });

  it('6. URL q=A; Enter B rồi Enter A trước khi state về → URL q=A', async () => {
    const user = setupUser();
    setLocation('/admin/orders', '?q=A');
    render(<Harness />);
    pauseUrlSync();

    await typeInto(user, 'B', true);
    expect(urlQ()).toBe('B');
    await typeInto(user, 'A', true);
    expect(urlQ()).toBe('A');

    act(() => {
      resumeUrlSync();
    });
    expect(boxValue()).toBe('A');
    expect(urlQ()).toBe('A');
  });

  it('7. Next gộp: URL q=X; Enter A, B, A; chỉ A về → ô A, không ghi thêm; đổi từ ngoài sang C → ô C', async () => {
    const user = setupUser();
    const { url, arrive } = renderBar('X');
    await typeInto(user, 'A', true);
    await typeInto(user, 'B', true);
    await typeInto(user, 'A', true);
    expect(url.writes).toEqual(['A', 'B', 'A']);

    arrive('A');
    expect(boxValue()).toBe('A');
    tick(SEARCH_DEBOUNCE_MS);
    expect(url.q).toBe('A');
    expect(url.writes).toEqual(['A', 'B', 'A']);

    arrive('C');
    expect(boxValue()).toBe('C');
  });

  it('8. về lần lượt: URL q=X; Enter A, B, A; về A rồi B rồi A → ô luôn là A, không ghi thêm', async () => {
    const user = setupUser();
    const { url, arrive } = renderBar('X');
    await typeInto(user, 'A', true);
    await typeInto(user, 'B', true);
    await typeInto(user, 'A', true);

    for (const q of ['A', 'B', 'A']) {
      arrive(q);
      expect(boxValue()).toBe('A');
    }
    tick(SEARCH_DEBOUNCE_MS);
    expect(url.writes).toEqual(['A', 'B', 'A']);
  });

  it('9. Next gộp A → B → A (hook thật); rồi gõ B không Enter → q=B; gõ A không Enter → q=A', async () => {
    const user = setupUser();
    setLocation('/admin/orders', '?q=A');
    render(<Harness />);
    pauseUrlSync();
    await typeInto(user, 'B', true);
    await typeInto(user, 'A', true);
    // URL về đúng q=A như lúc đầu: hook không thấy thay đổi nào (như Next gộp ba lần ghi).
    act(() => {
      resumeUrlSync();
    });
    expect(urlQ()).toBe('A');

    await typeInto(user, 'B');
    tick(SEARCH_DEBOUNCE_MS);
    expect(urlQ()).toBe('B');

    await typeInto(user, 'A');
    tick(SEARCH_DEBOUNCE_MS);
    expect(urlQ()).toBe('A');
  });

  it('10. Next gộp A → B → A, rồi Back về q=B (giá trị còn thừa trong hàng đợi); gõ lại A không Enter → q=A', async () => {
    const user = setupUser();
    startHistory(['/admin/orders?q=B', '/admin/orders?q=A']);
    render(<Harness />);
    pauseUrlSync();
    await typeInto(user, 'B', true);
    await typeInto(user, 'A', true);
    act(() => {
      resumeUrlSync();
    });

    act(() => {
      navigation.router.back();
    });
    expect(urlQ()).toBe('B');

    await typeInto(user, 'A');
    tick(SEARCH_DEBOUNCE_MS);
    expect(urlQ()).toBe('A');
  });

  it('11. ô theo URL từ ngoài (q=Z) không đặt hẹn giờ: URL đổi tiếp trước khi state về → không ghi lại q=Z', () => {
    enableRtlFakeTimers();
    const { url, arrive } = renderBar();
    url.q = 'Z';
    arrive('Z');
    expect(boxValue()).toBe('Z');

    // Banner "Xem đơn mới" hoặc "Xoá lọc" ở bảng rỗng bỏ q; state chưa về.
    url.q = undefined;
    tick(SEARCH_DEBOUNCE_MS);
    expect(url.writes).toEqual([]);
    expect(url.q).toBeUndefined();
  });

  it('12. lúc mount với q=Z không đặt hẹn giờ: URL đổi trước khi state về → không ghi gì', () => {
    enableRtlFakeTimers();
    const { url } = renderBar('Z');
    url.q = undefined;
    tick(SEARCH_DEBOUNCE_MS);
    expect(url.writes).toEqual([]);
    expect(url.q).toBeUndefined();
  });

  it('13. vào bằng link ?q=A&page=3: chờ debounce, rồi Enter lại đúng A → không ghi URL, vẫn ở trang 3', async () => {
    const user = setupUser();
    setLocation('/admin/orders', '?q=A&page=3');
    render(<Harness />);

    tick(SEARCH_DEBOUNCE_MS);
    await user.type(searchBox(), '{Enter}');
    tick(SEARCH_DEBOUNCE_MS);

    expect(navigation.history.replaceState).not.toHaveBeenCalled();
    expect(window.location.search).toBe('?q=A&page=3');
  });
});
