# Quyết định kỹ thuật

Mỗi mục: bối cảnh → lựa chọn → lý do. Agent thêm mục mới ở cuối, đánh số tiếp.
Muốn đổi một quyết định đã có thì thêm mục mới ghi "thay thế D-xxx", không sửa mục cũ.

## D-001 – Monorepo bằng pnpm workspace + Turborepo
- Bối cảnh: 3 app và 2 package cần dùng chung type và logic.
- Lựa chọn: pnpm workspace, Turborepo chạy task song song và cache.
- Lý do: phổ biến trong team frontend, cấu hình nhẹ, CI nhanh nhờ cache.

## D-002 – Package nội bộ dạng just-in-time (export source TS)
- Bối cảnh: shared-types và realtime-client được 3 app import.
- Lựa chọn: `exports` trỏ thẳng tới `src/index.ts`; Next.js dùng `transpilePackages`;
  server bundle bằng tsup.
- Lý do: không cần bước build riêng cho package, sửa package thấy ngay ở app,
  lint/typecheck/test không phải chờ build.

## D-003 – TypeScript strict + noUncheckedIndexedAccess, cấm any
- Lý do: project dùng để chứng minh chất lượng code; bắt lỗi truy cập mảng/map sớm.

## D-004 – Tiền lưu số nguyên đồng VND
- Bối cảnh: tính doanh thu, AOV, lợi nhuận.
- Lựa chọn: `Int`, đơn vị đồng; định dạng hiển thị ở frontend bằng `Intl.NumberFormat('vi-VN')`.
- Lý do: tránh sai số dấu phẩy động; VND không có phần lẻ.

## D-005 – Schema Zod là nguồn gốc của type
- Lựa chọn: viết schema Zod, type lấy bằng `z.infer`; không viết tay type trùng lặp.
- Lý do: một nguồn duy nhất cho cả kiểm tra runtime (server) và type (client).

## D-006 – Envelope sự kiện không lặp tên sự kiện
- Lựa chọn: `{ seq, ts, payload }`; tên sự kiện là tên kênh Socket.IO.
  Riêng `sync:since` trả `{ event, envelope }` để client phát lại đúng handler.
- Lý do: tránh dữ liệu thừa và khả năng hai thông tin lệch nhau.

## D-007 – Hash mật khẩu bằng bcryptjs
- Lựa chọn: bcryptjs (thuần JS), cost 10.
- Lý do: không cần build native khi deploy lên Render/Railway; đủ an toàn cho demo.
  Production thật nên cân nhắc argon2.

## D-008 – Enum lưu dạng String trong SQLite, kiểm tra bằng Zod
- Lý do: tránh phụ thuộc vào mức hỗ trợ enum của SQLite trong Prisma;
  Zod ở shared-types đảm bảo giá trị hợp lệ ở mọi điểm đọc/ghi.

## D-009 – Refresh token ở cookie httpOnly, SameSite=None khi production
- Bối cảnh: frontend trên Vercel, server trên domain khác → request cross-site.
- Lựa chọn: cookie `sp_refresh` httpOnly, `path=/auth`, `secure` + `sameSite=none`
  ở production; access token chỉ giữ trong bộ nhớ ở frontend.
- Lý do: JavaScript không đọc được refresh token (giảm rủi ro XSS);
  xoay vòng + thu hồi theo family để phát hiện token bị đánh cắp.

## D-010 – Phiên bản chính đã cài ở T01 (12/2026)
- Bối cảnh: khởi tạo monorepo, cần chốt phiên bản để các task sau không đoán theo bản cũ.
- Lựa chọn:

  | Công cụ | Phiên bản | Ghi ở đâu |
  | --- | --- | --- |
  | Node.js | 26.15.0 (LTS "Lithium") | `.nvmrc` = `26` |
  | pnpm | 12.29.0 | `packageManager` trong `package.json` |
  | Turborepo | 2.11.14 | root `devDependencies` |
  | TypeScript | 6.0.3 (`~6.0.3`) | mọi package |
  | Next.js | 16.5.1 | apps/admin, apps/customer |
  | React / React DOM | 19.3.1 | apps/admin, apps/customer |
  | Express | 5.3.0 | apps/server |
  | Vitest | 5.1.2 | mọi package |
  | ESLint | 10.16.0 (+ typescript-eslint 8.75.0) | packages/config |
  | Prettier | 3.10.2 | root, packages/config |
  | tsx / tsup | 4.23.15 / 9.0.0 | apps/server |

- Lý do: dùng bản ổn định mới nhất tại thời điểm khởi tạo; Node theo dòng LTS đang active.

## D-011 – Chưa lên TypeScript 7; bộ ESLint không dùng eslint-config-next
- Bối cảnh: TypeScript 7.0 (bản viết lại bằng Go) đã ra, nhưng `typescript-eslint` 8.75 và
  `eslint-config-next` 16.5 chỉ nhận `typescript >=4.8.4 <6.1.0`. `eslint-config-next` còn kéo
  `eslint-plugin-react`, `eslint-plugin-import`, `eslint-plugin-jsx-a11y`, mà các plugin này chưa
  hỗ trợ ESLint 10, nên cài sẽ có cảnh báo peer dependency.
- Lựa chọn: cố định `typescript ~6.0.3`. ESLint 10 + flat config tự ghép trong `packages/config`:
  `@eslint/js`, `typescript-eslint` (type-aware cho `src/`), `eslint-plugin-react-hooks`,
  `@next/eslint-plugin-next` (core-web-vitals). Ghép bằng `defineConfig` của ESLint
  (`tseslint.config` đã deprecated).
- Lý do: không có cảnh báo peer, lint/typecheck ổn định. Đánh đổi: chưa có rule a11y của
  `jsx-a11y`. Xem lại khi typescript-eslint hỗ trợ TS 7 hoặc khi các plugin trên hỗ trợ ESLint 10
  (có thể thêm `eslint-plugin-jsx-a11y` ở task làm UI/accessibility).

## D-012 – Công cụ quanh pnpm 12 và Node 26
- Bối cảnh: Node 25+ không còn đi kèm corepack; pnpm 12 mặc định chặn build script của dependency.
- Lựa chọn: cài pnpm qua `npm i -g pnpm@<packageManager>` (local) và `pnpm/action-setup` (CI);
  chỉ cho phép build script của `esbuild` trong `allowBuilds` ở `pnpm-workspace.yaml`.
- Lý do: giữ phiên bản pnpm khớp `packageManager`; mỗi package được chạy script khi cài phải được
  duyệt rõ ràng (giảm rủi ro chuỗi cung ứng).

## D-013 – `pnpm test` chạy qua Turborepo; Vitest `projects` ở root để chạy gộp
- Bối cảnh: T01 yêu cầu cả hai: script root chạy qua Turborepo và root dùng Vitest `projects`.
- Lựa chọn: `pnpm test` = `turbo run test` (cache theo package, CI dùng lệnh này);
  `pnpm test:projects` = `vitest run` với `test.projects: ['apps/*', 'packages/*']`, chạy mọi
  project trong một tiến trình (tiện cho IDE, watch, coverage gộp sau này).
- Lý do: giữ cache của Turborepo mà vẫn có một điểm chạy Vitest duy nhất.

## D-014 – Ép kiểu query string của `GET /orders`
- Bối cảnh: query string luôn là chuỗi. Express 5 trả `string` cho key xuất hiện một lần và
  `string[]` cho key lặp lại (`?status=a&status=b`).
- Lựa chọn (`ordersQuerySchema` trong shared-types):
  - `status`: dạng chuẩn là danh sách phân tách bằng dấu phẩy (`status=pending,shipping`);
    vẫn nhận mảng (key lặp lại), tách theo dấu phẩy, trim, bỏ phần tử rỗng, bỏ trùng
    (giữ thứ tự xuất hiện). Danh sách rỗng → `undefined` (không lọc). Frontend luôn gửi dạng phẩy.
  - `page`, `pageSize`: nhận `string | number`, tự ép sang số nguyên; không dùng `z.coerce`
    vì `Number('')` = 0 và input type của coerce là `unknown`.
  - Chuỗi rỗng (`?page=`, `?sort=`) coi như không truyền → dùng giá trị mặc định.
    `page`/`pageSize` sai (không phải số nguyên, ngoài khoảng, key lặp thành mảng) → schema báo
    lỗi VALIDATION, không âm thầm về mặc định. Việc fallback (ví dụ URL bị sửa tay) là trách
    nhiệm của frontend, làm ở T08.
  - `q`: trim, tối đa 100 ký tự, rỗng → `undefined`. `from`/`to`: `YYYY-MM-DD`
    (`z.iso.date()`), yêu cầu `from <= to`. Key lạ bị bỏ qua (strip), không báo lỗi.
- Lý do: URL dạng phẩy ngắn, dễ đọc, dễ chia sẻ; vẫn chịu được cách Express parse key lặp lại.
  Server báo lỗi rõ ràng thay vì đoán ý client, nên lỗi ở client lộ ra sớm.
  `z.input` của schema có kiểu rõ ràng (`string | number`…) thay vì `unknown`.
- Trạng thái: đã chốt với chủ project khi review PR T02 (giữ cả hai dạng `status`, chuẩn hoá
  về mảng; `page`/`pageSize` sai thì báo lỗi).

## D-015 – Cách hiểu các chỗ SPEC mơ hồ khi chuyển thành type (T02)
- Envelope: theo D-006 `{ seq, ts, payload }`, không theo câu `{ type, payload, seq, ts }` trong SPEC.
- Ack: dùng `AckResult<T>` = `{ ok: true, data } | { ok: false, error: ApiError }` cho mọi
  sự kiện có ack, thay cho `{ ok, order }` / `{ ok:false, code }` trong bảng SPEC.
- `AuthUser`: union phân biệt theo `role` — admin có `customerId: null`, customer có
  `customerId: string`. Admin **vẫn có field** `customerId` (giá trị `null`), không bỏ field,
  để JSON luôn phẳng đúng 4 field như spec (`id`, `email`, `role`, `customerId`). TypeScript
  vẫn chặn tổ hợp sai và tự thu hẹp `customerId` khi kiểm tra `role`. Đã chốt khi review PR T02.
- Field nullable: `Message.readAt`, `Message.clientId` (tin do server/simulator tạo),
  `Conversation.lastMessageAt` (hội thoại chưa có tin).
- Số: `KpiSnapshot.estimatedProfit` là số nguyên có thể âm; `aov` là số nguyên đồng
  (server làm tròn). `Order.items` ít nhất 1 dòng; `qty` ≥ 1.
- `Order.total` không bị schema ép bằng Σ qty × price, để chừa chỗ cho phí/giảm giá; server tính.
- Thời gian: `z.iso.datetime({ offset: true })` — nhận cả `Z` và `+07:00`, từ chối chuỗi thiếu múi giờ.
- Payload server → client không phải entity (`inventory:low`, `chat:typing`, `chat:read`,
  `presence:admins`) chỉ là type, không có schema: client không cần validate lúc chạy.
- Type payload client gửi lên dùng `z.input` (kiểu client tạo ra); server vẫn phải parse
  bằng schema trước khi dùng.
- `InterServerEvents` là `Record<never, never>` (tương đương `{}` nhưng không vi phạm rule
  `no-empty-object-type`).
