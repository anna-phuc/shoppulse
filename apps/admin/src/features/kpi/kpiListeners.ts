import type { TypedStartListening } from '@reduxjs/toolkit';

import { eventsReceived } from '@/socket/socketActions';
import type { RootState } from '@/store';

import { KPI_SERIES_TAG, KPI_TODAY_TAG, kpiApi } from './kpiApi';
import {
  affectsKpi,
  applyTickToToday,
  latestTick,
  patchKpiSeries,
  tickStartsNewHour,
} from './kpiCachePatch';

/** Ghi đè `data`, giữ nguyên trạng thái request và hẹn giờ dọn cache (như listener orders, D-053). */
const UPSERT_OPTIONS = { keepRequestState: true, keepUnusedDataTimer: true } as const;

/**
 * Listener KPI của Overview (D-055): `kpi:tick` ghi đè `getKpiToday` và điểm giờ hiện tại của
 * `getKpiSeries`; đơn bị huỷ trừ khỏi giờ tạo đơn. Mỗi lô ghi cache bằng **một**
 * `upsertQueryEntries`. Chưa có dữ liệu REST thì bỏ qua: response sắp tới đã có số mới.
 */
export function registerKpiListeners(startListening: TypedStartListening<RootState>) {
  startListening({
    actionCreator: eventsReceived,
    effect: (action, listenerApi) => {
      const { events } = action.payload;
      if (!affectsKpi(events)) return;

      const state = listenerApi.getState();
      const tick = latestTick(events);
      const refetch: (typeof KPI_TODAY_TAG | typeof KPI_SERIES_TAG)[] = [];

      const today = [];
      if (tick) {
        for (const entry of kpiApi.util.selectEntriesForEndpoint(state, 'getKpiToday')) {
          if (!entry.data) continue;
          const next = applyTickToToday(entry.data, tick);
          if (next === entry.data) continue;
          today.push({
            endpointName: 'getKpiToday' as const,
            arg: entry.originalArgs,
            value: next,
          });
          // Tick không có `deltaPct`: sang giờ mới thì lấy lại bản so sánh từ server.
          if (tickStartsNewHour(entry.data, tick)) refetch.push(KPI_TODAY_TAG);
        }
      }

      const series = [];
      for (const entry of kpiApi.util.selectEntriesForEndpoint(state, 'getKpiSeries')) {
        if (!entry.data) continue;
        const patch = patchKpiSeries(entry.data, events);
        if (patch.refetch) refetch.push(KPI_SERIES_TAG);
        else if (patch.series !== entry.data) {
          series.push({
            endpointName: 'getKpiSeries' as const,
            arg: entry.originalArgs,
            value: patch.series,
          });
        }
      }

      if (today.length > 0 || series.length > 0) {
        listenerApi.dispatch(kpiApi.util.upsertQueryEntries([...today, ...series], UPSERT_OPTIONS));
      }
      if (refetch.length > 0) listenerApi.dispatch(kpiApi.util.invalidateTags(refetch));
    },
  });
}
