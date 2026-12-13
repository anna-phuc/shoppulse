import type { z } from 'zod';

import type { ApiError } from './errors';
import type {
  KPI_RANGES,
  ORDER_SORTS,
  bulkUpdateOrderStatusSchema,
  meOrdersQuerySchema,
  messagesQuerySchema,
  ordersQuerySchema,
  productsQuerySchema,
  updateProductSchema,
} from './schemas/requests';
import type {
  AuthUser,
  Conversation,
  Customer,
  KpiSnapshot,
  Message,
  Order,
  Product,
} from './types';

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

// ---------- REST nghiệp vụ (T04) ----------

/** Một dòng của `GET /orders`: đơn kèm tên khách. */
export type OrderListItem = Order & { customerName: string };

/** `GET /orders/:id`: đơn kèm thông tin khách. */
export type OrderDetail = Order & { customer: Customer };

export type BulkUpdateOrderStatusBody = z.input<typeof bulkUpdateOrderStatusSchema>;

/** Kết quả từng đơn của `POST /orders/bulk-status`; một đơn lỗi không ảnh hưởng đơn khác. */
export type BulkStatusResult =
  { id: string; ok: true; order: Order } | { id: string; ok: false; error: ApiError };

export type BulkStatusResponse = { results: BulkStatusResult[] };

export type KpiMetric = 'revenue' | 'orders' | 'aov' | 'estimatedProfit';

/** % thay đổi so với cùng giờ hôm qua; `null` khi hôm qua bằng 0 (không chia được). */
export type KpiDeltaPct = Record<KpiMetric, number | null>;

/** `GET /kpi/today`. */
export type KpiToday = KpiSnapshot & { deltaPct: KpiDeltaPct };

export type KpiRange = (typeof KPI_RANGES)[number];

/** Một giờ của biểu đồ; `hour` là đầu giờ theo Asia/Ho_Chi_Minh, ví dụ `2026-12-13T14:00:00+07:00`. */
export type KpiSeriesPoint = { hour: string; revenue: number; orders: number };

/** `GET /kpi/series`: các giờ theo thứ tự cũ → mới. */
export type KpiSeriesResponse = { range: KpiRange; points: KpiSeriesPoint[] };

export type ProductsQueryInput = z.input<typeof productsQuerySchema>;
export type UpdateProductBody = z.input<typeof updateProductSchema>;

/** `GET /products`. */
export type ProductsResponse = { items: Product[] };

/** Tin cuối của hội thoại trong danh sách; `text` đã cắt còn tối đa 80 ký tự. */
export type MessagePreview = Pick<Message, 'sender' | 'text' | 'createdAt'>;

export type ConversationListItem = Conversation & {
  customerName: string;
  lastMessage: MessagePreview | null;
};

/** `GET /conversations`: sắp theo `lastMessageAt` giảm dần. */
export type ConversationsResponse = { items: ConversationListItem[] };

export type MessagesQueryInput = z.input<typeof messagesQuerySchema>;

/** `GET /conversations/:id/messages`: `items` theo thứ tự cũ → mới. */
export type MessagesPage = { items: Message[]; hasMore: boolean };

export type MeOrdersQueryInput = z.input<typeof meOrdersQuerySchema>;

/** `GET /me/orders`: tối đa 100 đơn mới nhất; `truncated` = còn đơn cũ hơn không được trả. */
export type MeOrdersResponse = { items: Order[]; truncated: boolean };
