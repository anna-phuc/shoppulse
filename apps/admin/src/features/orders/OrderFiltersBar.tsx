'use client';

import { ORDER_STATUSES, type OrderStatus } from '@shoppulse/shared-types';
import { Button, DatePicker, Flex, Input, Select, Tag } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useEffect, useEffectEvent, useState } from 'react';

import { ORDER_STATUS_COLOR, ORDER_STATUS_LABEL } from '@/shared/orderStatus';

import { hasActiveFilters, type OrderFilters } from './orderFilters';
import type { FilterUpdate } from './useOrderFilters';

export const SEARCH_DEBOUNCE_MS = 300;
const DATE_FORMAT = 'YYYY-MM-DD';

const statusOptions = ORDER_STATUSES.map((status) => ({
  value: status,
  label: ORDER_STATUS_LABEL[status],
}));

type Props = {
  filters: OrderFilters;
  /** Ghi bộ lọc lên URL; `false` khi không ghi gì (xem `FilterUpdate`). */
  onChange: (update: FilterUpdate) => boolean;
  onClear: () => void;
};

export function OrderFiltersBar({ filters, onChange, onClear }: Props) {
  const [text, setText] = useState(filters.q ?? '');
  // D-129. Giá trị `q` (đã trim, '' = bỏ `q`) mà chính ô đã ghi lên URL, theo thứ tự, chưa thấy về qua
  // `useSearchParams` (Next cập nhật hook trong một Transition, sau `replaceState`). Là state, không phải
  // ref, vì render đọc nó (rule `react-hooks/refs`).
  const [pending, setPending] = useState<readonly string[]>([]);
  // Số lần người dùng gõ vào ô (onChange). Debounce chỉ chạy theo bộ đếm này: ô đổi theo URL từ ngoài, nút
  // "Xoá lọc" và lúc mount không đặt hẹn giờ, nên không gửi lại URL (D-129). Về 0 = huỷ hẹn giờ đang chờ.
  const [edits, setEdits] = useState(0);
  // `filters.q` vừa đổi: giá trị do chính ô gửi thì giữ chữ đang gõ (người dùng có thể đã gõ tiếp);
  // thay đổi từ ngoài (Back/Forward, banner đơn mới, link) thì ô theo URL.
  const [syncedQ, setSyncedQ] = useState(filters.q);
  if (filters.q !== syncedQ) {
    setSyncedQ(filters.q);
    const arrived = filters.q ?? '';
    // Ô ghi URL theo thứ tự: khi một giá trị về thì các giá trị gửi trước nó không về nữa (Next có thể gộp
    // nhiều lần ghi). Lấy phần tử khớp ĐẦU TIÊN: các giá trị về lần lượt A, B, A vẫn khớp từng cái.
    const index = pending.indexOf(arrived);
    if (index >= 0) {
      setPending(pending.slice(index + 1));
    } else {
      setPending([]);
      setText(arrived);
      setEdits(0);
    }
  }

  /** Ghi `q` nếu khác URL thật (không so với `filters.q`, có thể còn cũ); nhớ giá trị đã ghi. */
  const submit = (value: string) => {
    const wrote = onChange((current) =>
      (current.q ?? '') === value ? null : { q: value === '' ? undefined : value },
    );
    if (wrote) {
      setPending((queue) => [...queue, value]);
    }
  };

  const applySearch = useEffectEvent(() => {
    submit(text.trim());
  });

  // Debounce: mỗi lần gõ huỷ hẹn giờ cũ, chỉ lần gõ cuối mới tới `submit`. Không so trước với `filters.q`
  // hay hàng đợi (có thể còn cũ hoặc thừa): ghi hay không do `submit` quyết định theo URL thật.
  useEffect(() => {
    if (edits === 0) return;
    const timer = setTimeout(() => {
      applySearch();
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [edits]);

  const range: [Dayjs, Dayjs] | null =
    filters.from && filters.to ? [dayjs(filters.from), dayjs(filters.to)] : null;

  return (
    <Flex gap={8} wrap align="center" style={{ marginBottom: 16 }}>
      <Select<OrderStatus[]>
        mode="multiple"
        allowClear
        placeholder="Trạng thái"
        aria-label="Lọc theo trạng thái"
        style={{ minWidth: 240 }}
        maxTagCount={2}
        options={statusOptions}
        value={filters.status ?? []}
        // Thêm/bớt **một** trạng thái so với URL hiện tại, không dùng mảng `onChange` của Select:
        // mảng đó tính từ prop `value`, có thể còn cũ một nhịp khi Next chưa cập nhật
        // `useSearchParams` (chọn nhanh 2 trạng thái sẽ mất trạng thái đầu).
        onSelect={(value) => {
          onChange((current) => ({
            status: current.status?.includes(value)
              ? current.status
              : [...(current.status ?? []), value],
          }));
        }}
        onDeselect={(value) => {
          onChange((current) => {
            const rest = (current.status ?? []).filter((status) => status !== value);
            return { status: rest.length > 0 ? rest : undefined };
          });
        }}
        onClear={() => {
          onChange({ status: undefined });
        }}
        tagRender={({ value, label, closable, onClose }) => (
          <Tag
            color={ORDER_STATUS_COLOR[value as OrderStatus]}
            closable={closable}
            onClose={onClose}
            style={{ marginInlineEnd: 4 }}
          >
            {label}
          </Tag>
        )}
      />
      <DatePicker.RangePicker
        aria-label="Khoảng ngày"
        value={range}
        format="DD/MM/YYYY"
        onChange={(dates) => {
          const [from, to] = dates ?? [];
          onChange({
            from: from ? from.format(DATE_FORMAT) : undefined,
            to: to ? to.format(DATE_FORMAT) : undefined,
          });
        }}
      />
      <Input.Search
        allowClear
        placeholder="Mã đơn hoặc tên khách"
        aria-label="Tìm mã đơn hoặc tên khách"
        maxLength={100}
        style={{ width: 280 }}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setEdits((count) => count + 1);
        }}
        onSearch={(value) => {
          // Enter / bấm kính lúp: áp dụng ngay, không chờ debounce.
          submit(value.trim());
        }}
      />
      <Button
        onClick={() => {
          // Bấm trước khi lần tìm vừa gửi về thì `filters.q` có thể không đổi (khối đồng bộ không chạy):
          // nút nằm trong thanh lọc nên tự đưa ô về rỗng.
          setPending([]);
          setText('');
          setEdits(0);
          onClear();
        }}
        disabled={!hasActiveFilters(filters)}
      >
        Xoá lọc
      </Button>
    </Flex>
  );
}
