/**
 * Seed dữ liệu demo cố định (T03).
 * - Hai nguồn ngẫu nhiên có seed cố định: `content` (tên, giá, sản phẩm trong đơn, tin nhắn)
 *   và `time` (thời điểm đặt đơn). Cùng `now` → cùng dữ liệu.
 * - Mọi status/role ghi xuống DB đều đi qua schema Zod của shared-types (D-008).
 * - Chạy: `pnpm db:seed` (xoá dữ liệu cũ trong các bảng rồi tạo lại).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Faker, base, en, vi } from '@faker-js/faker';
import {
  canTransition,
  orderStatusSchema,
  roleSchema,
  type OrderStatus,
  type Role,
} from '@shoppulse/shared-types';

import { databaseUrlSchema } from '../src/config/env.js';
import { serverRootFrom } from '../src/config/paths.js';
import { createPrismaClient, type PrismaClient } from '../src/db/client.js';
import { DEFAULT_DATABASE_URL, resolveSqliteUrl } from '../src/db/sqlite-url.js';
import { normalizeSearch } from '../src/lib/search.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { orderProfit } from '../src/modules/orders/order-profit.js';
import { FIRST_ORDER_NUMBER } from '../src/modules/orders/orders.repo.js';

// ---------- Hằng số ----------

/** Chỉ dùng cho môi trường demo; ghi rõ trong README. */
export const DEMO_ACCOUNTS = {
  admin: { email: 'admin@shoppulse.dev', password: 'Admin@12345' },
  customer: { email: 'khach@shoppulse.dev', password: 'Khach@12345' },
} as const;

export const SEED_COUNTS = {
  customers: 50,
  products: 30,
  orders: 200,
  conversations: 10,
  unreadConversations: 3,
  lowStockProducts: 4,
} as const;

const CONTENT_SEED = 20_261_213;
const TIME_SEED = 7;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Việt Nam không có giờ mùa hè: UTC+7 quanh năm. */
const VN_OFFSET_HOURS = 7;

/** Trọng số theo giờ Việt Nam: đông nhất 19–22h. */
const HOUR_WEIGHTS: readonly number[] = [
  0.2, 0.1, 0.1, 0.1, 0.1, 0.2, 0.4, 0.7, 0.9, 1, 1, 1.2, 1.3, 1.1, 0.9, 0.9, 1, 1.1, 1.4, 2.6, 2.8,
  2.8, 2.4, 1,
];
const MAX_HOUR_WEIGHT = Math.max(...HOUR_WEIGHTS);

type CategorySeed = {
  code: string;
  name: string;
  priceRange: readonly [number, number];
  products: readonly string[];
};

const CATEGORIES: readonly CategorySeed[] = [
  {
    code: 'TT',
    name: 'Thời trang',
    priceRange: [99_000, 899_000],
    products: [
      'Áo thun cotton basic',
      'Quần jean ống suông',
      'Váy hoa nhí',
      'Áo khoác gió hai lớp',
      'Giày sneaker trắng',
      'Túi tote canvas',
    ],
  },
  {
    code: 'MP',
    name: 'Mỹ phẩm',
    priceRange: [79_000, 699_000],
    products: [
      'Sữa rửa mặt dịu nhẹ',
      'Kem chống nắng SPF50',
      'Son kem lì',
      'Serum vitamin C',
      'Nước tẩy trang',
      'Mặt nạ đất sét',
    ],
  },
  {
    code: 'GD',
    name: 'Gia dụng',
    priceRange: [99_000, 2_000_000],
    products: [
      'Nồi chiên không dầu 5L',
      'Bình giữ nhiệt 500ml',
      'Bộ dao inox 5 món',
      'Máy xay sinh tố mini',
      'Chảo chống dính 26cm',
      'Hộp đựng cơm thuỷ tinh',
    ],
  },
  {
    code: 'DT',
    name: 'Phụ kiện điện tử',
    priceRange: [59_000, 1_500_000],
    products: [
      'Tai nghe bluetooth',
      'Sạc dự phòng 10000mAh',
      'Cáp sạc USB-C 1m',
      'Chuột không dây',
      'Loa bluetooth mini',
      'Giá đỡ điện thoại',
    ],
  },
  {
    code: 'MB',
    name: 'Mẹ và bé',
    priceRange: [50_000, 599_000],
    products: [
      'Bình sữa chống sặc',
      'Khăn sữa sợi tre',
      'Bỉm dán size M',
      'Sữa tắm gội cho bé',
      'Yếm ăn silicon',
      'Đồ chơi xếp hình gỗ',
    ],
  },
];

/** Đầu số di động Việt Nam đang dùng (Viettel, Vinaphone, Mobifone, Vietnamobile, Gmobile). */
const VN_MOBILE_PREFIXES = [
  '032',
  '033',
  '034',
  '035',
  '036',
  '037',
  '038',
  '039',
  '056',
  '058',
  '059',
  '070',
  '076',
  '077',
  '078',
  '079',
  '081',
  '082',
  '083',
  '084',
  '085',
  '086',
  '088',
  '089',
  '090',
  '091',
  '093',
  '094',
  '096',
  '097',
  '098',
] as const;

const CUSTOMER_LINES = [
  'Shop ơi, đơn của mình bao giờ giao vậy ạ?',
  'Mình muốn đổi size được không shop?',
  'Sản phẩm này còn màu khác không ạ?',
  'Shop có ship COD không?',
  'Cho mình hỏi phí ship về Đà Nẵng bao nhiêu?',
  'Mình đặt nhầm địa chỉ, sửa giúp mình với.',
  'Hàng nhận được bị móp hộp một chút shop ạ.',
  'Bao giờ shop có hàng lại vậy?',
  'Mình cần xuất hoá đơn VAT được không?',
  'Cảm ơn shop, hàng đẹp lắm!',
  'Shop kiểm tra giúp mình đơn hàng với.',
  'Có mã giảm giá nào cho khách cũ không ạ?',
] as const;

const ADMIN_LINES = [
  'Dạ shop chào bạn, shop kiểm tra ngay ạ.',
  'Đơn của bạn đang được đóng gói, dự kiến giao trong 2–3 ngày.',
  'Dạ được ạ, bạn gửi giúp shop size mong muốn nhé.',
  'Shop đã cập nhật lại địa chỉ cho bạn rồi ạ.',
  'Dạ shop có hỗ trợ COD toàn quốc ạ.',
  'Phí ship nội thành 20.000đ, ngoại thành 30.000đ bạn nhé.',
  'Shop xin lỗi bạn, shop sẽ gửi bù quà cho bạn ạ.',
  'Dự kiến cuối tuần này shop có hàng lại ạ.',
  'Dạ được ạ, bạn gửi thông tin công ty giúp shop.',
  'Cảm ơn bạn đã ủng hộ shop ạ!',
] as const;

// ---------- Hàm thuần ----------

const HAPPY_PATH: readonly OrderStatus[] = [
  'pending',
  'confirmed',
  'packing',
  'shipping',
  'delivered',
];

/**
 * Chuỗi trạng thái từ `pending` đến `final`, kiểm tra từng bước bằng luật chuyển của shared-types.
 * `version` của đơn = số phần tử (mỗi lần đổi trạng thái tăng 1).
 */
export function statusPath(
  final: OrderStatus,
  cancelledFrom: 'pending' | 'confirmed' = 'pending',
): OrderStatus[] {
  const path: OrderStatus[] =
    final === 'cancelled'
      ? [...HAPPY_PATH.slice(0, HAPPY_PATH.indexOf(cancelledFrom) + 1), 'cancelled']
      : HAPPY_PATH.slice(0, HAPPY_PATH.indexOf(final) + 1);
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1];
    const to = path[i];
    if (from === undefined || to === undefined || !canTransition(from, to)) {
      throw new Error(`Chuỗi trạng thái không hợp lệ: ${path.join(' → ')}`);
    }
  }
  return path;
}

export function vnHour(date: Date): number {
  return (date.getUTCHours() + VN_OFFSET_HOURS) % 24;
}

/** Bỏ dấu tiếng Việt để làm phần đầu email. */
function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
}

function pick<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Chỉ số ${index} vượt quá danh sách`);
  return item;
}

// ---------- Sinh dữ liệu trong bộ nhớ ----------

type CustomerDraft = { name: string; nameSearch: string; email: string; phone: string };
type ProductDraft = {
  name: string;
  sku: string;
  category: string;
  price: number;
  cost: number;
  stock: number;
  lowStockThreshold: number;
};
type ItemDraft = { productIndex: number; qty: number };
type OrderDraft = {
  customerIndex: number;
  items: ItemDraft[];
  createdAt: Date;
  path: OrderStatus[];
};
type MessageDraft = { sender: Role; text: string; createdAt: Date; readAt: Date | null };
type ConversationDraft = { customerIndex: number; messages: MessageDraft[] };

function createFaker(seed: number): Faker {
  const faker = new Faker({ locale: [vi, en, base] });
  faker.seed(seed);
  return faker;
}

function draftCustomers(faker: Faker): CustomerDraft[] {
  return Array.from({ length: SEED_COUNTS.customers }, (_, i) => {
    const name = `${faker.person.lastName()} ${faker.person.firstName()}`;
    const phone = `${faker.helpers.arrayElement(VN_MOBILE_PREFIXES)}${faker.string.numeric(7)}`;
    // Khách đầu tiên là khách demo; còn lại dùng example.com (tên miền dành riêng cho ví dụ).
    const email = i === 0 ? DEMO_ACCOUNTS.customer.email : `${slugify(name)}.${i + 1}@example.com`;
    return { name, nameSearch: normalizeSearch(name), email, phone };
  });
}

function draftProducts(faker: Faker): ProductDraft[] {
  const products = CATEGORIES.flatMap((category) =>
    category.products.map((name, i): ProductDraft => {
      const [min, max] = category.priceRange;
      const price = faker.number.int({ min: min / 1000, max: max / 1000 }) * 1000;
      // Giá chia hết cho 1000 nên cost = giá × (55..75)/100 luôn là số nguyên.
      const cost = (price * faker.number.int({ min: 55, max: 75 })) / 100;
      const lowStockThreshold = faker.number.int({ min: 5, max: 15 });
      return {
        name,
        sku: `${category.code}-${String(i + 1).padStart(3, '0')}`,
        category: category.name,
        price,
        cost,
        stock: faker.number.int({ min: lowStockThreshold + 5, max: 200 }),
        lowStockThreshold,
      };
    }),
  );

  const indices = products.map((_, i) => i);
  for (const index of faker.helpers.arrayElements(indices, SEED_COUNTS.lowStockProducts)) {
    const product = pick(products, index);
    product.stock = faker.number.int({ min: 0, max: product.lowStockThreshold - 1 });
  }
  return products;
}

function draftItems(faker: Faker, productCount: number): ItemDraft[] {
  const indices = Array.from({ length: productCount }, (_, i) => i);
  return faker.helpers.arrayElements(indices, { min: 1, max: 4 }).map((productIndex) => ({
    productIndex,
    qty: faker.helpers.weightedArrayElement([
      { weight: 7, value: 1 },
      { weight: 2, value: 2 },
      { weight: 1, value: 3 },
    ]),
  }));
}

/** Thời điểm trong 7 ngày gần nhất, nghiêng về 19–22h giờ Việt Nam (lấy mẫu loại bỏ). */
function sampleOrderTime(time: Faker, now: Date): Date {
  for (;;) {
    const offset = time.number.int({ min: MINUTE, max: 7 * DAY - 1 });
    const candidate = new Date(now.getTime() - offset);
    const weight = pick(HOUR_WEIGHTS, vnHour(candidate));
    if (time.number.float({ min: 0, max: MAX_HOUR_WEIGHT }) < weight) return candidate;
  }
}

/** Trạng thái theo tuổi đơn: càng cũ càng gần `delivered`; khoảng 8% bị huỷ. */
function statusForAge(ageMs: number, statusRoll: number, cancelRoll: number): OrderStatus[] {
  if (ageMs >= HOUR && cancelRoll < 0.08) {
    return statusPath('cancelled', statusRoll < 0.5 ? 'pending' : 'confirmed');
  }
  const hours = ageMs / HOUR;
  let final: OrderStatus;
  if (hours < 1) final = 'pending';
  else if (hours < 3) final = statusRoll < 0.3 ? 'pending' : 'confirmed';
  else if (hours < 8) final = statusRoll < 0.4 ? 'confirmed' : 'packing';
  else if (hours < 24)
    final = statusRoll < 0.2 ? 'packing' : statusRoll < 0.8 ? 'shipping' : 'delivered';
  else if (hours < 48) final = statusRoll < 0.3 ? 'shipping' : 'delivered';
  else final = 'delivered';
  return statusPath(final);
}

/** 6 đơn của khách demo, đủ mọi trạng thái; 4 đơn đang xử lý nằm trong 24h gần nhất. */
const DEMO_ORDERS: ReadonlyArray<{ ageMs: number; path: OrderStatus[] }> = [
  { ageMs: 25 * MINUTE, path: statusPath('pending') },
  { ageMs: 2.5 * HOUR, path: statusPath('confirmed') },
  { ageMs: 7 * HOUR, path: statusPath('packing') },
  { ageMs: 18 * HOUR, path: statusPath('shipping') },
  { ageMs: 3 * DAY + 2 * HOUR, path: statusPath('delivered') },
  { ageMs: 5 * DAY + 4 * HOUR, path: statusPath('cancelled', 'confirmed') },
];

function draftOrders(content: Faker, time: Faker, now: Date, productCount: number): OrderDraft[] {
  const demo = DEMO_ORDERS.map((order): OrderDraft => ({
    customerIndex: 0,
    items: draftItems(content, productCount),
    createdAt: new Date(now.getTime() - order.ageMs),
    path: order.path,
  }));

  const random = Array.from({ length: SEED_COUNTS.orders - demo.length }, (): OrderDraft => {
    // Số lần rút từ `content` không phụ thuộc `now`, để sản phẩm/khách của từng đơn ổn định.
    const customerIndex = content.number.int({ min: 1, max: SEED_COUNTS.customers - 1 });
    const items = draftItems(content, productCount);
    const statusRoll = content.number.float({ min: 0, max: 1 });
    const cancelRoll = content.number.float({ min: 0, max: 1 });
    const createdAt = sampleOrderTime(time, now);
    const path = statusForAge(now.getTime() - createdAt.getTime(), statusRoll, cancelRoll);
    return { customerIndex, items, createdAt, path };
  });

  return [...demo, ...random].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

/** Thời điểm cập nhật cuối: mỗi lần đổi trạng thái cách nhau tối đa 12 giờ, không vượt `now`. */
function updatedAtFor(createdAt: Date, version: number, now: Date): Date {
  if (version <= 1) return createdAt;
  const age = now.getTime() - createdAt.getTime();
  const elapsed = Math.min((age * (version - 1)) / version, (version - 1) * 12 * HOUR);
  return new Date(createdAt.getTime() + Math.floor(elapsed));
}

function draftConversations(content: Faker, now: Date, demoOrderCode: string): ConversationDraft[] {
  const others = Array.from({ length: SEED_COUNTS.customers - 1 }, (_, i) => i + 1);
  const chosen = content.helpers.arrayElements(others, SEED_COUNTS.conversations - 1);

  const place = (texts: Array<{ sender: Role; text: string }>, endAgoMs: number) => {
    const gaps = texts.map(() => content.number.int({ min: 2, max: 40 }) * MINUTE);
    let at = now.getTime() - endAgoMs - gaps.reduce((sum, gap) => sum + gap, 0);
    return texts.map((message, i): MessageDraft => {
      at += pick(gaps, i);
      return { sender: message.sender, text: message.text, createdAt: new Date(at), readAt: null };
    });
  };

  const markRead = (messages: MessageDraft[], unreadTail: number): MessageDraft[] =>
    messages.map((message, i) => {
      if (i >= messages.length - unreadTail) return message;
      const readAt = new Date(
        Math.min(
          message.createdAt.getTime() + content.number.int({ min: 1, max: 5 }) * MINUTE,
          now.getTime(),
        ),
      );
      return { ...message, readAt };
    });

  // Khách demo: hội thoại mạch lạc 10 tin, tin cuối của shop khách chưa đọc.
  const demoTexts: Array<{ sender: Role; text: string }> = [
    { sender: 'customer', text: 'Chào shop, mình vừa đặt đơn sáng nay.' },
    { sender: 'admin', text: 'Dạ shop chào bạn, bạn cần shop hỗ trợ gì ạ?' },
    { sender: 'customer', text: `Đơn ${demoOrderCode} bao giờ giao tới vậy shop?` },
    { sender: 'admin', text: 'Đơn đang trên đường giao, dự kiến chiều mai tới nơi ạ.' },
    { sender: 'customer', text: 'Shipper có gọi trước khi giao không ạ?' },
    { sender: 'admin', text: 'Dạ có, shipper sẽ gọi trước khoảng 15 phút ạ.' },
    { sender: 'customer', text: 'Mình muốn đổi số điện thoại nhận hàng được không?' },
    { sender: 'admin', text: 'Được ạ, bạn nhắn giúp shop số mới nhé.' },
    { sender: 'customer', text: 'Cảm ơn shop nhiều!' },
    { sender: 'admin', text: 'Shop đã cập nhật rồi ạ. Cảm ơn bạn đã ủng hộ!' },
  ];
  const demoMessages = place(demoTexts, 40 * MINUTE).map((message, i, all) =>
    i === all.length - 1
      ? message
      : {
          ...message,
          readAt: new Date(Math.min(message.createdAt.getTime() + MINUTE, now.getTime())),
        },
  );

  const drafts: ConversationDraft[] = [{ customerIndex: 0, messages: demoMessages }];

  chosen.forEach((customerIndex, i) => {
    const unreadByAdmin = i < SEED_COUNTS.unreadConversations;
    const length = content.number.int({ min: 3, max: 8 });
    const texts = Array.from({ length }, (_, j): { sender: Role; text: string } => {
      const sender: Role = j % 2 === 0 ? 'customer' : 'admin';
      const pool = sender === 'customer' ? CUSTOMER_LINES : ADMIN_LINES;
      return { sender, text: content.helpers.arrayElement(pool) };
    });
    let unreadTail = 0;
    if (unreadByAdmin) {
      // Kết thúc bằng 1–2 tin của khách mà shop chưa đọc.
      if (texts.at(-1)?.sender !== 'customer') {
        texts.push({ sender: 'customer', text: content.helpers.arrayElement(CUSTOMER_LINES) });
      }
      unreadTail = 1;
      if (content.datatype.boolean()) {
        texts.push({ sender: 'customer', text: content.helpers.arrayElement(CUSTOMER_LINES) });
        unreadTail = 2;
      }
    }
    const endAgo = content.number.int({ min: 10, max: 72 * 60 }) * MINUTE;
    drafts.push({ customerIndex, messages: markRead(place(texts, endAgo), unreadTail) });
  });

  return drafts;
}

// ---------- Ghi xuống DB ----------

export type SeedOptions = { now?: Date };

export type SeedSummary = {
  customers: number;
  products: number;
  orders: number;
  /** Tổng `total` của các đơn không bị huỷ. */
  revenue: number;
  lowStockProducts: number;
  conversations: number;
};

/** Xoá dữ liệu trong các bảng rồi tạo lại toàn bộ dữ liệu demo. */
export async function seed(
  prisma: PrismaClient,
  { now = new Date() }: SeedOptions = {},
): Promise<SeedSummary> {
  const content = createFaker(CONTENT_SEED);
  const time = createFaker(TIME_SEED);

  const customers = draftCustomers(content);
  const products = draftProducts(content);
  const orders = draftOrders(content, time, now, products.length);

  const demoShipping = orders.findIndex(
    (o) => o.customerIndex === 0 && o.path.at(-1) === 'shipping',
  );
  const conversations = draftConversations(content, now, `SP${FIRST_ORDER_NUMBER + demoShipping}`);

  const [adminHash, customerHash] = await Promise.all([
    hashPassword(DEMO_ACCOUNTS.admin.password),
    hashPassword(DEMO_ACCOUNTS.customer.password),
  ]);

  let revenue = 0;

  await prisma.$transaction(
    async (tx) => {
      // Xoá theo thứ tự con → cha.
      await tx.message.deleteMany();
      await tx.conversation.deleteMany();
      await tx.orderItem.deleteMany();
      await tx.order.deleteMany();
      await tx.refreshToken.deleteMany();
      await tx.user.deleteMany();
      await tx.product.deleteMany();
      await tx.customer.deleteMany();

      const createdCustomers = await tx.customer.createManyAndReturn({
        data: customers,
        select: { id: true, email: true },
      });
      const customerIdByEmail = new Map(createdCustomers.map((c) => [c.email, c.id]));
      const customerId = (index: number): string => {
        const id = customerIdByEmail.get(pick(customers, index).email);
        if (!id) throw new Error(`Không tìm thấy khách #${index}`);
        return id;
      };

      const createdProducts = await tx.product.createManyAndReturn({
        data: products,
        select: { id: true, sku: true },
      });
      const productIdBySku = new Map(createdProducts.map((p) => [p.sku, p.id]));

      await tx.user.create({
        data: {
          email: DEMO_ACCOUNTS.admin.email,
          passwordHash: adminHash,
          role: roleSchema.parse('admin'),
          customerId: null,
        },
      });
      await tx.user.create({
        data: {
          email: DEMO_ACCOUNTS.customer.email,
          passwordHash: customerHash,
          role: roleSchema.parse('customer'),
          customerId: customerId(0),
        },
      });

      for (const [i, order] of orders.entries()) {
        const items = order.items.map((item) => {
          const product = pick(products, item.productIndex);
          const productId = productIdBySku.get(product.sku);
          if (!productId) throw new Error(`Không tìm thấy sản phẩm ${product.sku}`);
          return {
            productId,
            name: product.name,
            qty: item.qty,
            price: product.price,
            cost: product.cost,
          };
        });
        const total = items.reduce((sum, item) => sum + item.price * item.qty, 0);
        const status = orderStatusSchema.parse(order.path.at(-1));
        const version = order.path.length;
        if (status !== 'cancelled') revenue += total;

        const number = FIRST_ORDER_NUMBER + i;
        await tx.order.create({
          data: {
            number,
            code: `SP${number}`,
            customerId: customerId(order.customerIndex),
            total,
            profit: orderProfit(items),
            status,
            version,
            createdAt: order.createdAt,
            updatedAt: updatedAtFor(order.createdAt, version, now),
            items: { create: items },
          },
        });
      }

      for (const conversation of conversations) {
        const messages = conversation.messages.map((m) => ({
          sender: roleSchema.parse(m.sender),
          text: m.text,
          createdAt: m.createdAt,
          readAt: m.readAt,
        }));
        await tx.conversation.create({
          data: {
            customerId: customerId(conversation.customerIndex),
            unreadByAdmin: messages.filter((m) => m.sender === 'customer' && m.readAt === null)
              .length,
            unreadByCustomer: messages.filter((m) => m.sender === 'admin' && m.readAt === null)
              .length,
            lastMessageAt: messages.at(-1)?.createdAt ?? null,
            createdAt: messages[0]?.createdAt ?? now,
            messages: { create: messages },
          },
        });
      }
    },
    { timeout: 30_000 },
  );

  return {
    customers: customers.length,
    products: products.length,
    orders: orders.length,
    revenue,
    lowStockProducts: products.filter((p) => p.stock < p.lowStockThreshold).length,
    conversations: conversations.length,
  };
}

// ---------- Chạy trực tiếp: `tsx prisma/seed.ts` ----------

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Không chạy seed khi NODE_ENV=production (seed xoá dữ liệu hiện có).');
  }
  const url = databaseUrlSchema.parse(process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL);
  const prisma = createPrismaClient(resolveSqliteUrl(url, serverRootFrom(import.meta.dirname)));
  const started = performance.now();
  try {
    const summary = await seed(prisma);
    const ms = Math.round(performance.now() - started);
    console.log(`Seed xong trong ${ms}ms:`, summary);
  } finally {
    await prisma.$disconnect();
  }
}

const entry = process.argv[1];
if (entry !== undefined && path.resolve(entry) === fileURLToPath(import.meta.url)) {
  await main();
}
