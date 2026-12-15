import { nextStatuses, orderStatusSchema, type OrderStatus } from '@shoppulse/shared-types';

import type { PrismaClient } from '../db/client.js';
import { systemActor } from '../lib/actor.js';
import { HttpError } from '../lib/errors.js';
import type { Logger } from '../lib/logger.js';
import type { Services } from '../services.js';
import { pickOne, pickSome, randomInt } from './clock.js';

/** Đơn chưa kết thúc mà simulator có thể chuyển tiếp. */
const OPEN_STATUSES: readonly OrderStatus[] = ['pending', 'confirmed', 'packing', 'shipping'];
/** Chọn ngẫu nhiên trong số đơn chưa kết thúc cũ nhất này ("ưu tiên đơn cũ"). */
export const STATUS_CANDIDATES = 30;
/** Mỗi 50 đơn mở thêm 1 đơn được chuyển mỗi lượt (normal), tối đa 10 (D-041). */
const OPEN_ORDERS_PER_STEP = 50;
const MAX_STATUS_BATCH = 10;
/** Tỉ lệ đơn pending/confirmed bị huỷ thay vì đi tiếp. */
const CANCEL_RATE = 0.05;
/** Burst: sản phẩm còn dưới mức này thì nạp lại lên RESTOCK_TO trước khi đặt. */
export const RESTOCK_BELOW = 5;
export const RESTOCK_TO = 200;

/** ~15 câu khách hay hỏi; `{code}` được thay bằng mã đơn gần nhất của khách (nếu có). */
export const CUSTOMER_MESSAGES: readonly string[] = [
  'Shop ơi, đơn {code} của em tới đâu rồi ạ?',
  'Cho em hỏi đơn {code} bao giờ giao vậy shop?',
  'Em muốn đổi địa chỉ nhận hàng cho đơn {code} được không ạ?',
  'Đơn {code} em đặt nhầm màu, shop đổi giúp em với.',
  'Shop kiểm tra giúp em đơn {code} với, em chưa thấy cập nhật.',
  'Em nhận được hàng rồi, cảm ơn shop nhiều nha!',
  'Sản phẩm này còn hàng không shop?',
  'Shop có ship hoả tốc trong ngày không ạ?',
  'Em có mã giảm giá mà nhập không được, shop xem giúp em.',
  'Cho em xin hướng dẫn đổi trả với ạ.',
  'Bao lâu thì shop xác nhận đơn vậy ạ?',
  'Shop có xuất hoá đơn VAT không ạ?',
  'Em muốn huỷ đơn {code} được không shop?',
  'Hàng giao tới bị móp hộp, shop hỗ trợ em với.',
  'Shop có cửa hàng ở Hà Nội không ạ?',
];

/** Kết quả một lượt: `true` nếu đã tạo ra sự kiện (đơn mới, đổi trạng thái, tin nhắn). */
export type Scenarios = {
  createOrder: (options: { restock: boolean }) => Promise<boolean>;
  /**
   * `batch` (normal): chuyển `statusBatchSize(số đơn mở)` đơn; không batch (burst): 1 đơn.
   * `true` nếu có ít nhất một đơn được chuyển.
   */
  advanceStatus: (options: { batch: boolean }) => Promise<boolean>;
  sendCustomerMessage: () => Promise<boolean>;
};

export type ScenarioDeps = {
  prisma: PrismaClient;
  services: Pick<Services, 'orders' | 'products' | 'chat'>;
  random: () => number;
  logger: Logger;
};

/** Lỗi nghiệp vụ "bình thường" khi chạy đua với admin: bỏ lượt, không phải lỗi hệ thống. */
const isRaceError = (error: unknown): boolean =>
  error instanceof HttpError && (error.code === 'CONFLICT' || error.code === 'INVALID_TRANSITION');

/** Số lượng mỗi dòng: thường 1, đôi khi 2–3. */
function randomQty(random: () => number): number {
  const roll = random();
  return roll < 0.7 ? 1 : roll < 0.9 ? 2 : 3;
}

/**
 * Số đơn chuyển trong một lượt normal: k = min(10, max(1, ceil(sốĐơnMở / 50))). Đơn mở càng nhiều
 * thì chuyển càng nhanh, nên tồn đọng tự cân bằng quanh ~100 đơn và tự giảm sau burst (D-041).
 */
export function statusBatchSize(openCount: number): number {
  return Math.min(MAX_STATUS_BATCH, Math.max(1, Math.ceil(openCount / OPEN_ORDERS_PER_STEP)));
}

/** Trạng thái kế tiếp của đơn; pending/confirmed có CANCEL_RATE bị huỷ. */
export function nextSimulatedStatus(status: OrderStatus, random: () => number): OrderStatus | null {
  const options = nextStatuses(status);
  const forward = options.find((s) => s !== 'cancelled');
  if (options.includes('cancelled') && random() < CANCEL_RATE) return 'cancelled';
  return forward ?? null;
}

export function createScenarios({ prisma, services, random, logger }: ScenarioDeps): Scenarios {
  let warnedOutOfStock = false;

  async function pickCustomerId(): Promise<string | null> {
    const count = await prisma.customer.count();
    if (count === 0) return null;
    const customer = await prisma.customer.findFirst({
      orderBy: { id: 'asc' },
      skip: randomInt(random, 0, count - 1),
      select: { id: true },
    });
    return customer?.id ?? null;
  }

  /** 1–3 sản phẩm khác nhau; `restock` (burst) nạp lại sản phẩm sắp hết thay vì bỏ qua. */
  async function pickLines(restock: boolean) {
    const products = await prisma.product.findMany({
      where: restock ? {} : { stock: { gt: 0 } },
      select: { id: true, name: true, stock: true },
      orderBy: { id: 'asc' },
    });
    const lines: Array<{ productId: string; qty: number }> = [];
    const wanted = randomInt(random, 1, 3);
    const pool = [...products];
    while (lines.length < wanted && pool.length > 0) {
      const [product] = pool.splice(Math.floor(random() * pool.length), 1);
      if (!product) break;
      const qty = randomQty(random);
      if (restock && product.stock < Math.max(qty, RESTOCK_BELOW)) {
        if (await services.products.restock(product.id, RESTOCK_TO)) {
          logger.info(
            `simulator: nạp lại kho "${product.name}" ${String(product.stock)} → ${String(RESTOCK_TO)}`,
          );
        }
      }
      lines.push({ productId: product.id, qty });
    }
    return lines;
  }

  return {
    async createOrder({ restock }) {
      const customerId = await pickCustomerId();
      if (!customerId) return false;
      // Thiếu hàng toàn bộ (409) thì chọn lại một lần với sản phẩm khác.
      for (let attempt = 0; attempt < 2; attempt++) {
        const lines = await pickLines(restock);
        if (lines.length === 0) {
          if (!warnedOutOfStock) {
            logger.info('simulator: mọi sản phẩm đã hết hàng, tạm không tạo đơn mới');
            warnedOutOfStock = true;
          }
          return false;
        }
        warnedOutOfStock = false;
        try {
          await services.orders.createOrder({ customerId, items: lines });
          return true;
        } catch (error) {
          if (!isRaceError(error)) throw error;
        }
      }
      return false;
    },

    async advanceStatus({ batch }) {
      const open = { status: { in: [...OPEN_STATUSES] } };
      const size = batch ? statusBatchSize(await prisma.order.count({ where: open })) : 1;
      const candidates = await prisma.order.findMany({
        where: open,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: STATUS_CANDIDATES,
        select: { id: true, status: true, version: true },
      });
      let moved = 0;
      // Mỗi đơn vẫn đi qua updateStatus (sự kiện, optimistic lock như admin đổi).
      for (const order of pickSome(random, candidates, size)) {
        const to = nextSimulatedStatus(orderStatusSchema.parse(order.status), random);
        if (!to) continue;
        try {
          await services.orders.updateStatus({
            orderId: order.id,
            to,
            version: order.version,
            actor: systemActor('admin'),
          });
          moved++;
        } catch (error) {
          // Admin vừa đổi đơn này cùng lúc: bỏ đơn này, các đơn khác trong lượt vẫn chạy.
          if (!isRaceError(error)) throw error;
        }
      }
      return moved > 0;
    },

    async sendCustomerMessage() {
      const customerId = await pickCustomerId();
      if (!customerId) return false;
      const latest = await prisma.order.findFirst({
        where: { customerId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { code: true },
      });
      const templates = latest
        ? CUSTOMER_MESSAGES
        : CUSTOMER_MESSAGES.filter((text) => !text.includes('{code}'));
      const template = pickOne(random, templates);
      if (!template) return false;
      const conversation = await services.chat.getOrCreateForCustomer(customerId);
      await services.chat.createMessage({
        conversationId: conversation.id,
        text: template.replace('{code}', latest?.code ?? ''),
        clientId: null,
        actor: systemActor('customer'),
      });
      return true;
    },
  };
}
