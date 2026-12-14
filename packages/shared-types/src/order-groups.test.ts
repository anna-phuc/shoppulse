import { describe, expect, it } from 'vitest';

import { ORDER_GROUP_STATUSES, ORDER_GROUPS, orderGroupOf, orderGroupSchema } from './order-groups';
import { ORDER_STATUSES } from './order-status';

describe('nhóm trạng thái đơn', () => {
  it('mỗi trạng thái thuộc đúng một nhóm và orderGroupOf khớp bảng', () => {
    for (const status of ORDER_STATUSES) {
      const groups = ORDER_GROUPS.filter((group) => ORDER_GROUP_STATUSES[group].includes(status));
      expect(groups).toEqual([orderGroupOf(status)]);
    }
  });

  it('processing = pending → shipping', () => {
    expect(ORDER_GROUP_STATUSES.processing).toEqual([
      'pending',
      'confirmed',
      'packing',
      'shipping',
    ]);
  });

  it('schema từ chối nhóm lạ', () => {
    expect(orderGroupSchema.safeParse('shipping').success).toBe(false);
  });

  it('bảng nhóm không sửa được lúc chạy', () => {
    expect(Object.isFrozen(ORDER_GROUP_STATUSES)).toBe(true);
    expect(Object.isFrozen(ORDER_GROUP_STATUSES.processing)).toBe(true);
  });
});
