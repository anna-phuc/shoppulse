import { createSelector, createSlice, type PayloadAction } from '@reduxjs/toolkit';

import { sessionEnded } from '@/features/auth/authSlice';
import { eventsReceived } from '@/socket/socketActions';

import { acceptsNewOrder, isNewestView } from './newOrderMatch';
import type { OrderFilters } from './orderFilters';

/** Dòng đơn mới được highlight chừng này ms. */
export const HIGHLIGHT_MS = 2000;

export type NewOrdersState = {
  /** Bộ lọc của bảng Orders đang hiện; `null` khi không ở màn Orders. */
  view: OrderFilters | null;
  /** Số đơn mới mà bảng đang xem không hiện được (banner "Có N đơn mới"). */
  newOrdersPending: number;
  /** id đơn → thời điểm (ms) hết highlight. */
  highlightUntil: Record<string, number>;
};

export const initialNewOrdersState: NewOrdersState = {
  view: null,
  newOrdersPending: 0,
  highlightUntil: {},
};

function pruneHighlights(state: NewOrdersState, now: number): void {
  for (const [id, until] of Object.entries(state.highlightUntil)) {
    if (until <= now) delete state.highlightUntil[id];
  }
}

/**
 * Banner đơn mới + highlight. Tính trong reducer của chính `socket/eventsReceived` (không phải
 * listener) để mỗi lô chỉ có hai lần commit: lô này và một lần vá cache của listener (D-053).
 *
 * Đếm theo **bảng đang xem** chứ không theo từng cache: cache trang khác còn giữ 60 giây
 * (`keepUnusedDataFor`) không được làm hiện banner trên trang 1, và nhiều cache không đếm trùng.
 */
const newOrdersSlice = createSlice({
  name: 'newOrders',
  initialState: initialNewOrdersState,
  reducers: {
    /** Màn Orders báo bộ lọc đang hiện; về trang 1 không lọc → đã thấy hết đơn mới. */
    ordersViewChanged(state, action: PayloadAction<OrderFilters | null>) {
      state.view = action.payload;
      if (action.payload && isNewestView(action.payload)) state.newOrdersPending = 0;
    },
    /** Hết hạn highlight; mốc thời gian đặt lúc tạo action để reducer thuần. */
    highlightsExpired: {
      reducer(state, action: PayloadAction<{ now: number }>) {
        pruneHighlights(state, action.payload.now);
      },
      prepare: () => ({ payload: { now: Date.now() } }),
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(eventsReceived, (state, action) => {
        const { events, receivedAt } = action.payload;
        pruneHighlights(state, receivedAt);
        for (const item of events) {
          if (item.event !== 'order:created') continue;
          const order = item.envelope.payload;
          state.highlightUntil[order.id] = receivedAt + HIGHLIGHT_MS;
          if (state.view && !acceptsNewOrder(state.view, order)) state.newOrdersPending += 1;
        }
      })
      .addCase(sessionEnded, () => initialNewOrdersState);
  },
});

export const { ordersViewChanged, highlightsExpired } = newOrdersSlice.actions;
export const newOrdersReducer = newOrdersSlice.reducer;

type WithNewOrders = { newOrders: NewOrdersState };

export const selectNewOrdersPending = (state: WithNewOrders) => state.newOrders.newOrdersPending;

const selectHighlightUntil = (state: WithNewOrders) => state.newOrders.highlightUntil;

export const selectHighlightedOrderIds = createSelector(
  [selectHighlightUntil],
  (highlights): ReadonlySet<string> => new Set(Object.keys(highlights)),
);

/** Mốc hết hạn highlight sớm nhất, `null` nếu không có dòng nào đang highlight. */
export const selectNextHighlightExpiry = createSelector([selectHighlightUntil], (highlights) => {
  const values = Object.values(highlights);
  return values.length > 0 ? Math.min(...values) : null;
});
