import type { Order, OrderDetail } from '@shoppulse/shared-types';

import { isNewer, mergeOrder } from './orderEvents';

export type OrderStatusView = 'loading' | 'ready' | 'notFound' | 'error';

export type OrderState = {
  /** Id mà `order` và request đang chạy thuộc về. */
  id: string;
  reload: number;
  status: OrderStatusView;
  order: OrderDetail | null;
  /**
   * `version` của lần đổi trạng thái vừa tới qua realtime (bước vừa đổi chạy hiệu ứng); `null` khi dữ liệu
   * đến từ REST (tải đầu, resync): hiệu ứng nghĩa là "vừa đổi trước mắt bạn".
   */
  pulse: number | null;
  backgroundError: boolean;
  inFlight: boolean;
  /** `order:updated` của đơn này tới trong lúc request chạy; phát lại khi request hạ cánh. */
  held: readonly Order[];
};

export type OrderAction =
  | { type: 'requestStarted'; id: string; reload: number }
  | { type: 'loaded'; id: string; reload: number; order: OrderDetail }
  | { type: 'failed'; id: string; reload: number; notFound: boolean }
  | { type: 'reloadRequested' }
  | { type: 'updated'; order: Order };

export function initialOrderState(id: string): OrderState {
  return {
    id,
    reload: 0,
    status: 'loading',
    order: null,
    pulse: null,
    backgroundError: false,
    inFlight: false,
    held: [],
  };
}

const isCurrentRequest = (state: OrderState, id: string, reload: number) =>
  state.id === id && state.reload === reload;

export function orderReducer(state: OrderState, action: OrderAction): OrderState {
  switch (action.type) {
    case 'requestStarted':
      if (action.id !== state.id) {
        return { ...initialOrderState(action.id), reload: action.reload, inFlight: true };
      }
      return { ...state, reload: action.reload, inFlight: true, held: [] };
    case 'loaded': {
      if (!isCurrentRequest(state, action.id, action.reload)) return state;
      // Hold-and-replay như danh sách: bản mới hơn ảnh chụp thì áp, không thì bỏ.
      const order = state.held.reduce<OrderDetail>(
        (acc, held) => (isNewer(held, acc) ? mergeOrder(acc, held) : acc),
        action.order,
      );
      return {
        ...state,
        status: 'ready',
        order,
        pulse: null,
        backgroundError: false,
        inFlight: false,
        held: [],
      };
    }
    case 'failed': {
      if (!isCurrentRequest(state, action.id, action.reload)) return state;
      const base = { ...state, inFlight: false, held: [] };
      if (state.status === 'ready' && !action.notFound) return { ...base, backgroundError: true };
      return {
        ...base,
        status: action.notFound ? 'notFound' : 'error',
        order: null,
        pulse: null,
      };
    }
    case 'reloadRequested':
      return {
        ...state,
        reload: state.reload + 1,
        status: state.status === 'ready' ? 'ready' : 'loading',
        backgroundError: false,
      };
    case 'updated': {
      const incoming = action.order;
      if (incoming.id !== state.id) return state;
      const held = state.inFlight ? [...state.held, incoming] : state.held;
      const current = state.order;
      if (state.status !== 'ready' || !current || !isNewer(incoming, current)) {
        return held === state.held ? state : { ...state, held };
      }
      return { ...state, held, order: mergeOrder(current, incoming), pulse: incoming.version };
    }
  }
}
