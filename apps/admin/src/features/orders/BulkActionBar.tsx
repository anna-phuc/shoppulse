'use client';

import { Alert, App, Button, Flex } from 'antd';

import { readApiError } from './apiError';
import type { OrderRow } from './orderRows';
import { useBulkUpdateStatusMutation } from './ordersApi';

type Props = { selected: readonly OrderRow[]; onDone: () => void };

/**
 * "Xác nhận N đơn": chỉ gửi các đơn `pending` trong số đã chọn, bỏ đơn đang chờ server (`saving`).
 * Optimistic từng đơn (T12): bảng đổi ngay, đơn lỗi được hoàn tác riêng trong `ordersApi`.
 */
export function BulkActionBar({ selected, onDone }: Props) {
  const { notification } = App.useApp();
  const [bulkUpdate, { isLoading }] = useBulkUpdateStatusMutation();
  if (selected.length === 0) return null;

  const pending = selected.filter((order) => order.status === 'pending' && !order.saving);
  const skipped = selected.length - pending.length;

  async function confirmSelected() {
    try {
      const { results } = await bulkUpdate({
        to: 'confirmed',
        items: pending.map((order) => ({ id: order.id, version: order.version })),
      }).unwrap();
      const failed = results.filter((result) => !result.ok);
      const okCount = results.length - failed.length;
      const codeOf = (id: string) => pending.find((order) => order.id === id)?.code ?? id;
      const description = failed.length > 0 && (
        <ul style={{ margin: 0, paddingInlineStart: 18 }}>
          {failed.map((result) => (
            <li key={result.id}>
              {codeOf(result.id)}: {result.ok ? '' : result.error.message}
            </li>
          ))}
        </ul>
      );
      const title = `Đã xác nhận ${String(okCount)} đơn, ${String(failed.length)} đơn lỗi`;
      if (failed.length === 0)
        notification.success({ title: `Đã xác nhận ${String(okCount)} đơn` });
      else if (okCount === 0) notification.error({ title, description });
      else notification.warning({ title, description });
      onDone();
    } catch (error) {
      notification.error({
        title: 'Không xác nhận được các đơn đã chọn',
        description: readApiError(error).message ?? 'Vui lòng thử lại.',
      });
    }
  }

  return (
    <Alert
      type="info"
      style={{ marginBottom: 16 }}
      title={
        <Flex align="center" gap={12} wrap>
          <span>
            Đã chọn {selected.length} đơn
            {skipped > 0
              ? ` (${String(skipped)} đơn không ở trạng thái chờ xác nhận sẽ được bỏ qua)`
              : ''}
          </span>
          <Button
            type="primary"
            loading={isLoading}
            disabled={pending.length === 0}
            onClick={() => void confirmSelected()}
          >
            Xác nhận {pending.length} đơn
          </Button>
          <Button type="text" onClick={onDone}>
            Bỏ chọn
          </Button>
        </Flex>
      }
    />
  );
}
