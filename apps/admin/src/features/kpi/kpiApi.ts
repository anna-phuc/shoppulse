import type { KpiRange, KpiSeriesResponse, KpiToday } from '@shoppulse/shared-types';

import { api } from '@/services/api';

/** Tag riêng từng endpoint: sang giờ mới chỉ tải lại KPI hôm nay, khoảng trống chỉ tải lại series. */
export const KPI_TODAY_TAG = { type: 'Kpi', id: 'TODAY' } as const;
export const KPI_SERIES_TAG = { type: 'Kpi', id: 'SERIES' } as const;

export const KPI_SERIES_RANGE: KpiRange = '24h';

/** KPI của màn Overview. `kpi:tick` ghi đè cache qua listener (`kpiListeners.ts`, D-055). */
export const kpiApi = api.injectEndpoints({
  endpoints: (build) => ({
    getKpiToday: build.query<KpiToday, void>({
      query: () => '/kpi/today',
      providesTags: [KPI_TODAY_TAG],
    }),

    getKpiSeries: build.query<KpiSeriesResponse, KpiRange>({
      query: (range) => ({ url: '/kpi/series', params: { range } }),
      providesTags: [KPI_SERIES_TAG],
    }),
  }),
});

export const { useGetKpiTodayQuery, useGetKpiSeriesQuery } = kpiApi;
