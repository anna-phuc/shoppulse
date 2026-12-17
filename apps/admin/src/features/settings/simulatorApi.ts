import type {
  SetSimulatorModeBody,
  SimulatorMode,
  SimulatorModeState,
} from '@shoppulse/shared-types';

import { api } from '@/services/api';

/** Ghi đè `data`, giữ nguyên trạng thái request và hẹn giờ dọn cache của entry đang có. */
export const UPSERT_OPTIONS = { keepRequestState: true, keepUnusedDataTimer: true } as const;

/**
 * Chế độ simulator là dữ liệu server, nằm trong cache RTK Query (D-058). Server chỉ cho admin
 * (`requireRole('admin')`); mọi người dùng Admin đều là admin (D-049) nên UI không kiểm thêm.
 */
export const simulatorApi = api.injectEndpoints({
  endpoints: (build) => ({
    getSimulatorMode: build.query<SimulatorModeState, void>({
      // Không gắn tag: chỉ một entry, resync tải lại trực tiếp (simulatorListeners). Thêm tag bằng
      // `enhanceEndpoints` làm kiểu state của entry lệch với `RootState` (tagTypes của services/api.ts).
      query: () => '/simulator/mode',
    }),

    /**
     * POST body đúng `{ mode }` (server dùng `strictObject`, key lạ → 400). Thành công: ghi response
     * vào cache của GET (đã là trạng thái mới, không cần tải lại). `simulator:mode` của chính lần
     * đổi tới sau qua listener, ghi lại cùng dữ liệu.
     */
    setSimulatorMode: build.mutation<SimulatorModeState, SimulatorMode>({
      query: (mode) => {
        const body: SetSimulatorModeBody = { mode };
        return { url: '/simulator/mode', method: 'POST', body };
      },
      async onQueryStarted(_mode, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(
            simulatorApi.util.upsertQueryEntries(
              [{ endpointName: 'getSimulatorMode', arg: undefined, value: data }],
              UPSERT_OPTIONS,
            ),
          );
        } catch {
          // Lỗi được component báo (message.error); cache giữ chế độ cũ.
        }
      },
    }),
  }),
});

export const { useGetSimulatorModeQuery, useSetSimulatorModeMutation } = simulatorApi;
