/**
 * Tham số dòng lệnh của các script đo. Giá trị sai thì dừng ngay với thông báo rõ, không đo với cấu
 * hình ngoài ý muốn.
 */
import { parseArgs } from 'node:util';

export type BurstPage = 'orders' | 'overview';

export type RenderBurstOptions = {
  /** Số lượt đo cho mỗi điều kiện (batch bật/tắt), không tính lượt khởi động. */
  runs: number;
  /** Hệ số CPU throttle (CDP `Emulation.setCPUThrottlingRate`); 1 = không throttle. */
  cpu: number;
  pageSize: number;
  pages: BurstPage[];
  /** Thời lượng cửa sổ đo, ms (kịch bản: 10 giây đầu của burst). */
  durationMs: number;
  headed: boolean;
  reducedMotion: boolean;
  /** Số lượt nền mỗi trang (simulator paused suốt cửa sổ); 0 = bỏ. */
  baselineRuns: number;
};

export type LighthouseOptions = { runs: number };

const PAGE_SIZES = [10, 20, 50, 100];

function nonNegativeInt(name: string, raw: string): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`--${name} phải là số nguyên ≥ 0 (nhận "${raw}")`);
  }
  return value;
}

function positiveInt(name: string, raw: string): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`--${name} phải là số nguyên ≥ 1 (nhận "${raw}")`);
  }
  return value;
}

export function parseRenderBurstArgs(argv: readonly string[]): RenderBurstOptions {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      runs: { type: 'string', default: '5' },
      cpu: { type: 'string', default: '4' },
      'page-size': { type: 'string', default: '20' },
      pages: { type: 'string', default: 'orders,overview' },
      'duration-ms': { type: 'string', default: '10000' },
      headed: { type: 'boolean', default: false },
      'reduced-motion': { type: 'boolean', default: false },
      'baseline-runs': { type: 'string', default: '2' },
    },
    strict: true,
  });
  const pageSize = positiveInt('page-size', values['page-size']);
  if (!PAGE_SIZES.includes(pageSize)) {
    throw new Error(
      `--page-size phải là một trong ${PAGE_SIZES.join(', ')} (nhận ${String(pageSize)})`,
    );
  }
  const pages = values.pages.split(',').map((p) => p.trim());
  for (const page of pages) {
    if (page !== 'orders' && page !== 'overview') {
      throw new Error(`--pages chỉ nhận orders, overview (nhận "${page}")`);
    }
  }
  return {
    runs: positiveInt('runs', values.runs),
    cpu: positiveInt('cpu', values.cpu),
    pageSize,
    pages: [...new Set(pages)] as BurstPage[],
    durationMs: positiveInt('duration-ms', values['duration-ms']),
    headed: values.headed,
    reducedMotion: values['reduced-motion'],
    baselineRuns: nonNegativeInt('baseline-runs', values['baseline-runs']),
  };
}

export function parseLighthouseArgs(argv: readonly string[]): LighthouseOptions {
  const { values } = parseArgs({
    args: [...argv],
    options: { runs: { type: 'string', default: '5' } },
    strict: true,
  });
  return { runs: positiveInt('runs', values.runs) };
}

/**
 * Thứ tự lượt đo: xen kẽ batch bật/tắt (ABAB…) để độ trôi theo thời gian (máy nóng lên, DB lớn dần)
 * chia đều cho hai điều kiện. Lượt khởi động (bỏ khỏi thống kê) đứng đầu.
 */
export function runOrder(runs: number): Array<{ batch: 'on' | 'off'; warmup: boolean }> {
  const order: Array<{ batch: 'on' | 'off'; warmup: boolean }> = [{ batch: 'on', warmup: true }];
  for (let i = 0; i < runs; i++) {
    order.push({ batch: 'on', warmup: false }, { batch: 'off', warmup: false });
  }
  return order;
}
