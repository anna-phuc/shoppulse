import {
  orderGroupOf,
  type MeOrdersResponse,
  type Order,
  type OrderGroup,
} from '@shoppulse/shared-types';

import { compareNewestFirst, isNewer, mergeOrder } from './orderEvents';

/** Sự kiện realtime đã chuẩn hoá về `Order`. */
export type OrderEvent = { kind: 'updated'; order: Order } | { kind: 'created'; order: Order };

/** Một dòng của danh sách; `leaving` = đơn vừa rời nhóm của tab, đang chạy hiệu ứng rời. */
export type MyOrderItem = { order: Order; leaving: boolean };

export type MyOrdersStatus = 'loading' | 'ready' | 'error';

export type MyOrdersState = {
  /** Nhóm (tab) mà `items` và request đang chạy thuộc về. */
  group: OrderGroup;
  /** Tăng mỗi lần "Thử lại" hoặc resync; cùng `group` tạo khoá của một lần tải. */
  reload: number;
  status: MyOrdersStatus;
  items: readonly MyOrderItem[];
  truncated: boolean;
  /** Tải lại nền (đã có danh sách) bị lỗi: giữ danh sách cũ, báo nhẹ. */
  backgroundError: boolean;
  /** Có request đang chạy cho khoá hiện tại. */
  inFlight: boolean;
  /** Sự kiện tới trong lúc request đang chạy; phát lại lên ảnh chụp khi request hạ cánh. */
  held: readonly OrderEvent[];
  /** Đơn mới vừa chèn bằng `order:created` (live region đọc lên). */
  lastCreated: Order | null;
};

export type MyOrdersAction =
  | { type: 'requestStarted'; group: OrderGroup; reload: number }
  | { type: 'loaded'; group: OrderGroup; reload: number; data: MeOrdersResponse }
  | { type: 'failed'; group: OrderGroup; reload: number }
  | { type: 'reloadRequested' }
  | { type: 'event'; event: OrderEvent }
  | { type: 'exitDone'; id: string };

export function initialMyOrdersState(group: OrderGroup): MyOrdersState {
  return {
    group,
    reload: 0,
    status: 'loading',
    items: [],
    truncated: false,
    backgroundError: false,
    inFlight: false,
    held: [],
    lastCreated: null,
  };
}

type ApplyContext = {
  group: OrderGroup;
  truncated: boolean;
  /** `true`: đơn rời nhóm được giữ lại với `leaving` để UI chạy hiệu ứng; `false`: xoá ngay. */
  animate: boolean;
};

/** Chèn đơn vào đúng chỗ theo thứ tự của server. Đơn cũ hơn mọi dòng khi danh sách bị cắt → không chèn. */
function insertSorted(
  items: readonly MyOrderItem[],
  order: Order,
  truncated: boolean,
): readonly MyOrderItem[] {
  const index = items.findIndex((item) => compareNewestFirst(order, item.order) < 0);
  const entry: MyOrderItem = { order, leaving: false };
  if (index === -1) {
    // Danh sách chỉ có 100 đơn mới nhất (D-025): đơn cũ hơn phần tử cuối có thể nằm sau những đơn chưa tải.
    return truncated ? items : [...items, entry];
  }
  return [...items.slice(0, index), entry, ...items.slice(index)];
}

/** Áp một sự kiện lên danh sách của một tab. Lặp lại an toàn: bản không mới hơn bị bỏ, chèn có kiểm trùng id. */
export function applyOrderEvent(
  items: readonly MyOrderItem[],
  event: OrderEvent,
  { group, truncated, animate }: ApplyContext,
): readonly MyOrderItem[] {
  const index = items.findIndex((item) => item.order.id === event.order.id);

  if (event.kind === 'created') {
    // D-035: đơn mới vào đầu tab Đang xử lý (nếu chưa có). Tab khác không nhận đơn mới.
    if (index !== -1) return items;
    if (group !== 'processing' || orderGroupOf(event.order.status) !== 'processing') return items;
    return [{ order: event.order, leaving: false }, ...items];
  }

  const current = items[index];
  if (!current) {
    // Đơn chưa có mà nay thuộc nhóm của tab (ví dụ vừa giao khi đang xem "Đã giao") → chèn theo thứ tự.
    if (orderGroupOf(event.order.status) !== group) return items;
    return insertSorted(items, event.order, truncated);
  }
  if (!isNewer(event.order, current.order)) return items;

  const merged = mergeOrder(current.order, event.order);
  if (orderGroupOf(merged.status) === group) {
    return items.map((item, i) => (i === index ? { order: merged, leaving: false } : item));
  }
  if (!animate) return items.filter((_, i) => i !== index);
  return items.map((item, i) => (i === index ? { order: merged, leaving: true } : item));
}

const isCurrentRequest = (state: MyOrdersState, group: OrderGroup, reload: number) =>
  state.group === group && state.reload === reload;

export function myOrdersReducer(state: MyOrdersState, action: MyOrdersAction): MyOrdersState {
  switch (action.type) {
    case 'requestStarted': {
      if (action.group !== state.group) {
        // Đổi tab: dữ liệu tab cũ không còn ý nghĩa.
        return { ...initialMyOrdersState(action.group), reload: action.reload, inFlight: true };
      }
      // Sự kiện tới trước lúc này đã có trong ảnh chụp server sắp đọc, nên bắt đầu giữ từ đây.
      return { ...state, reload: action.reload, inFlight: true, held: [] };
    }
    case 'loaded': {
      if (!isCurrentRequest(state, action.group, action.reload)) return state;
      const truncated = action.data.truncated;
      const context: ApplyContext = { group: state.group, truncated, animate: false };
      const snapshot: readonly MyOrderItem[] = action.data.items.map((order) => ({
        order,
        leaving: false,
      }));
      // Hold-and-replay: ảnh chụp có thể được đọc trước khi các sự kiện này commit.
      const items = state.held.reduce(
        (acc, event) => applyOrderEvent(acc, event, context),
        snapshot,
      );
      return {
        ...state,
        status: 'ready',
        items,
        truncated,
        backgroundError: false,
        inFlight: false,
        held: [],
      };
    }
    case 'failed': {
      if (!isCurrentRequest(state, action.group, action.reload)) return state;
      const base = { ...state, inFlight: false, held: [] };
      return state.status === 'ready'
        ? { ...base, backgroundError: true }
        : { ...base, status: 'error', items: [] };
    }
    case 'reloadRequested':
      return {
        ...state,
        reload: state.reload + 1,
        status: state.status === 'ready' ? 'ready' : 'loading',
        backgroundError: false,
      };
    case 'event': {
      const { event } = action;
      const items = applyOrderEvent(state.items, event, {
        group: state.group,
        truncated: state.truncated,
        animate: true,
      });
      const held = state.inFlight ? [...state.held, event] : state.held;
      const inserted = event.kind === 'created' && items !== state.items;
      if (items === state.items && held === state.held) return state;
      return { ...state, items, held, lastCreated: inserted ? event.order : state.lastCreated };
    }
    case 'exitDone': {
      const items = state.items.filter((item) => !(item.leaving && item.order.id === action.id));
      return items.length === state.items.length ? state : { ...state, items };
    }
  }
}
