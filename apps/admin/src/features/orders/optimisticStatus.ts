import type { Order, OrderStatus } from '@shoppulse/shared-types';

import type { SavingFlag } from './orderRows';

/** Một lần đổi trạng thái optimistic: đơn `id`, từ bản `version` người dùng đang thấy sang `to`. */
export type OptimisticOp = { id: string; to: OrderStatus; version: number };

type CachedOrder = Order & SavingFlag;

/**
 * Áp optimistic lên một bản cache của đơn (draft immer): trạng thái mới, `version + 1` tạm (bằng
 * đúng version server sẽ trả, D-023), cờ `saving`. Chỉ áp khi bản cache đúng là bản người dùng
 * đã thấy (`version` khớp); trả trạng thái trước đó, hoặc `null` nếu không áp.
 */
export function applyToCachedOrder(order: CachedOrder, op: OptimisticOp): OrderStatus | null {
  if (order.id !== op.id || order.version !== op.version) return null;
  const previous = order.status;
  order.status = op.to;
  order.version = op.version + 1;
  order.saving = true;
  return previous;
}

/**
 * Hoàn tác **theo id** trên một bản cache (draft immer), không dùng `inversePatches` (D-054).
 * Bản vẫn là bản optimistic (còn `saving`, `version` = bản tạm) → trả trạng thái và version cũ.
 * Đã có bản mới hơn (realtime của người khác, refetch) → giữ bản đó, chỉ bỏ cờ.
 */
export function revertCachedOrder(order: CachedOrder, op: OptimisticOp, previous: OrderStatus) {
  if (order.id !== op.id) return;
  if (order.saving && order.version === op.version + 1) {
    order.status = previous;
    order.version = op.version;
  }
  delete order.saving;
}
