import type { z } from 'zod';

import type { ORDER_SORTS, ordersQuerySchema } from './schemas/requests';
import type { AuthUser } from './types';

/** Kết quả phân trang của REST. */
export type Paginated<T> = {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
};

export type OrderSort = (typeof ORDER_SORTS)[number];

/** Query `GET /orders` sau khi parse: đã ép kiểu, có giá trị mặc định. */
export type OrdersQuery = z.output<typeof ordersQuerySchema>;

/** Query `GET /orders` mà client được phép gửi (chưa ép kiểu). */
export type OrdersQueryInput = z.input<typeof ordersQuerySchema>;

/** Refresh token nằm trong cookie httpOnly (D-009), không có trong body. */
export type LoginResponse = {
  accessToken: string;
  user: AuthUser;
};

/** Body của `GET /auth/me` (T03). */
export type MeResponse = {
  user: AuthUser;
};
