'use client';

import { Alert, Button } from 'antd';

import { useAppSelector } from '@/store/hooks';

import { selectNewOrdersPending } from './newOrdersSlice';

/**
 * "Có N đơn mới · Xem" khi bảng đang xem không hiện được đơn mới (trang khác, đang lọc, sort khác).
 *
 * **Không phải live region** (D-125): đơn mới được báo một lần, có gộp và giới hạn tần suất, ở
 * `OrderLiveRegion` của AdminShell. Banner mà là `status`/`alert` thì mỗi lô đọc lại "Có N đơn mới",
 * trùng câu của live region và không bị giới hạn khi burst. Alert của AntD mặc định `role="alert"`;
 * truyền `role={undefined}` ghi đè giá trị đó (AntD chép cả key `role` có giá trị `undefined`), nên
 * thẻ không có `role`. Banner vẫn hiện, nút "Xem" vẫn bấm được.
 */
export function NewOrdersBanner({ onView }: { onView: () => void }) {
  const pending = useAppSelector(selectNewOrdersPending);
  if (pending === 0) return null;
  return (
    <Alert
      role={undefined}
      type="info"
      showIcon
      style={{ marginBottom: 16 }}
      title={`Có ${String(pending)} đơn mới`}
      action={
        <Button size="small" type="primary" onClick={onView}>
          Xem
        </Button>
      }
    />
  );
}
