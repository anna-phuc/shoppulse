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
  onChange: (update: FilterUpdate) => void;
  onClear: () => void;
};

export function OrderFiltersBar({ filters, onChange, onClear }: Props) {
  const [text, setText] = useState(filters.q ?? '');
  // URL đổi từ bên ngoài (Xoá lọc, Back) → ô tìm kiếm theo URL.
  const [syncedQ, setSyncedQ] = useState(filters.q);
  if (filters.q !== syncedQ) {
    setSyncedQ(filters.q);
    setText(filters.q ?? '');
  }

  const applySearch = useEffectEvent((value: string) => {
    onChange({ q: value === '' ? undefined : value });
  });

  // Debounce: mỗi lần gõ huỷ hẹn giờ cũ, chỉ lần gõ cuối mới ghi URL (và gửi request).
  useEffect(() => {
    const value = text.trim();
    if (value === (filters.q ?? '')) return;
    const timer = setTimeout(() => {
      applySearch(value);
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [text, filters.q]);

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
        }}
        onSearch={(value) => {
          // Enter / bấm kính lúp: áp dụng ngay, không chờ debounce.
          const next = value.trim();
          if (next !== (filters.q ?? '')) onChange({ q: next === '' ? undefined : next });
        }}
      />
      <Button onClick={onClear} disabled={!hasActiveFilters(filters)}>
        Xoá lọc
      </Button>
    </Flex>
  );
}
