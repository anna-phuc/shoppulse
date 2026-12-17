import type { SimulatorModeState } from '@shoppulse/shared-types';
import type { TypedStartListening } from '@reduxjs/toolkit';

import { eventsReceived, resyncRequired } from '@/socket/socketActions';
import type { RootState } from '@/store';

import { simulatorApi, UPSERT_OPTIONS } from './simulatorApi';

/**
 * `simulator:mode` (tới `admins`, có seq, D-036) → ghi vào cache `getSimulatorMode`. Đây là cách
 * tab Admin khác thấy chế độ vừa đổi. Lô đã sắp theo seq nên giữ sự kiện **cuối**; một lần ghi mỗi
 * lô (D-056). Chưa có entry (chưa mở Settings) → bỏ qua: lần mở sau sẽ GET.
 */
export function registerSimulatorListeners(startListening: TypedStartListening<RootState>) {
  startListening({
    actionCreator: eventsReceived,
    effect: (action, listenerApi) => {
      let latest: SimulatorModeState | null = null;
      for (const item of action.payload.events) {
        if (item.event === 'simulator:mode') latest = item.envelope.payload;
      }
      if (latest === null) return;
      const entry = simulatorApi.endpoints.getSimulatorMode.select()(listenerApi.getState());
      if (entry.isUninitialized) return;
      listenerApi.dispatch(
        simulatorApi.util.upsertQueryEntries(
          [{ endpointName: 'getSimulatorMode', arg: undefined, value: latest }],
          UPSERT_OPTIONS,
        ),
      );
    },
  });

  // `sync:since` không bù được: chế độ có thể đã đổi trong lúc mất kết nối. Chỉ tải lại khi đã có
  // entry (đã mở Settings); chưa có thì lần mở sau tự GET.
  startListening({
    actionCreator: resyncRequired,
    effect: async (_action, listenerApi) => {
      const entry = simulatorApi.endpoints.getSimulatorMode.select()(listenerApi.getState());
      if (entry.isUninitialized) return;
      try {
        await listenerApi.dispatch(
          simulatorApi.endpoints.getSimulatorMode.initiate(undefined, {
            subscribe: false,
            forceRefetch: true,
          }),
        );
      } catch {
        // Lỗi hiện ở card (isError của query), không làm hỏng listener.
      }
    },
  });
}
