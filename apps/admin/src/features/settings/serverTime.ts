import type { SyncedEvent } from '@shoppulse/shared-types';

/** Mẫu mới lệch ít hơn ngưỡng này thì giữ giá trị cũ: state không đổi qua từng lô, không render thừa. */
export const SERVER_OFFSET_THRESHOLD_MS = 1_000;

/**
 * Mẫu độ lệch `giờServer − giờClient` (ms) từ một lô, hoặc `null` nếu lô không có `kpi:tick`.
 *
 * Chỉ dùng `kpi:tick`: sự kiện tức thời, không vào event log nên **không bao giờ** được phát lại
 * qua `sync:since` (D-027), nên `ts` luôn là "giờ server vừa rồi". Sự kiện phát lại (như
 * `simulator:mode`, `order:*`) mang `ts` cũ và sẽ làm mẫu lệch hàng chục giây. Server gửi một tick
 * ngay khi socket kết nối, nên sau khi kết nối gần như luôn có mẫu. Sai số là độ trễ mạng cộng cửa
 * sổ batch (mẫu luôn nhỏ hơn độ lệch thật khoảng đó), dưới bước đếm 1 giây.
 */
export function sampleServerOffset(
  events: readonly SyncedEvent[],
  receivedAt: number,
): number | null {
  let sample: number | null = null;
  for (const item of events) {
    if (item.event !== 'kpi:tick') continue;
    const ts = Date.parse(item.envelope.ts);
    if (!Number.isNaN(ts)) sample = ts - receivedAt;
  }
  return sample;
}

/** Độ lệch mới: lấy mẫu khi chưa có, hoặc khi mẫu lệch quá ngưỡng so với giá trị đang giữ. */
export function nextServerOffset(current: number | null, sample: number | null): number | null {
  if (sample === null) return current;
  if (current === null || Math.abs(sample - current) > SERVER_OFFSET_THRESHOLD_MS) return sample;
  return current;
}

/**
 * Mốc `burstEndsAt` (giờ server, ISO) đổi sang đồng hồ client: `burstEndsAt − độ lệch`. Một công
 * thức cho mọi nguồn (GET, POST, sự kiện, kể cả sự kiện phát lại). Chưa có mẫu → độ lệch 0.
 */
export function toClientDeadline(
  serverIso: string | undefined,
  offsetMs: number | null,
): number | null {
  if (serverIso === undefined) return null;
  const serverMs = Date.parse(serverIso);
  if (Number.isNaN(serverMs)) return null;
  return serverMs - (offsetMs ?? 0);
}
