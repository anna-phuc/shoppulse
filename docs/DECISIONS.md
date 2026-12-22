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
- Cập nhật T23: tách theo app, Admin dùng `sp_refresh_admin`, Customer giữ `sp_refresh`; các tuỳ
  chọn cookie không đổi (D-049).
- Cập nhật T22A: production thêm `Partitioned` (CHIPS) để Chrome Ẩn danh và Safari ≥ 26.2 giữ được
  phiên qua F5 (D-114).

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

## D-016 – Prisma 7 + SQLite qua better-sqlite3; Prisma Client sinh ra không commit
- Bối cảnh: T03 cần ORM có migration. Lúc làm, nhãn `latest` của Prisma trên npm là 8.0 RC.
- Lựa chọn: `prisma`, `@prisma/client`, `@prisma/adapter-better-sqlite3` ghim đúng 7.10.1.
  Generator `prisma-client` sinh vào `apps/server/generated/prisma` (gitignore), chạy ở
  `postinstall`. Không dùng `prisma init` (bản 7.10 tự tạo `.env` và thư mục skill cho agent).
  `prisma.config.ts` tự nạp `apps/server/.env` nếu có. Đường dẫn SQLite tương đối luôn tính
  từ `apps/server` (`resolveSqliteUrl`), vì CLI và adapter hiểu đường dẫn tương đối khác nhau.
- Lý do: Prisma 7 bắt buộc driver adapter; better-sqlite3 là adapter SQLite chính thức.
- Hệ quả: better-sqlite3 là module native nên cần `allowBuilds` cho better-sqlite3, prisma,
  @prisma/engines, và có thể phải biên dịch khi cài. Ý "không cần build native" ở D-007 vẫn
  đúng với bcryptjs nhưng không còn đúng cho cả server. `prisma migrate dev` không tự
  generate: sửa schema xong chạy `db:generate`.

## D-017 – Rate limit bằng express-rate-limit, đọc cookie bằng cookie-parser
- Rate limit đăng nhập: 5 lần/phút/IP, đếm mọi lần gọi `/auth/login` (đúng chữ "5 lần/phút"),
  header chuẩn `RateLimit` (draft-8), 429 trả qua error handler chung. Store bộ nhớ riêng cho
  mỗi `createApp`; test truyền `loginRateLimit` để không ảnh hưởng nhau.
- Đọc cookie: cookie-parser (đã hỏi và được duyệt; Express 5 không tự đọc cookie).
- Giới hạn: store bộ nhớ chỉ đúng với 1 instance. Sau proxy của Render cần `trust proxy`
  để lấy đúng IP (T22).

## D-018 – Refresh token xoay vòng, thu hồi theo family, kiểm tra Origin
- Mỗi lần đăng nhập tạo `familyId` mới. Refresh: tìm token theo SHA-256.
  - Token đã thu hồi mà vẫn được dùng → thu hồi cả family → 401.
  - Hết hạn → thu hồi family → 401.
  - Hợp lệ → trong transaction: `updateMany where revokedAt = null` rồi tạo token mới cùng
    family. Nếu `count = 0` (request khác vừa xoay chính token đó) → coi là dùng lại.
  - Refresh trả 401 thì xoá luôn cookie. Hạn 7 ngày tính lại sau mỗi lần xoay.
- Logout thu hồi cả family của token hiện tại; không có cookie vẫn 204.
- Access token có thêm claim `email` (ngoài `sub`, `role`, `customerId`) và `iss`/`aud`, để
  `verifyAccessToken` dựng đủ `AuthUser` mà không truy vấn DB (dùng lại ở handshake T05).
  `/auth/me` vẫn đọc user từ DB.
- `/auth/refresh` và `/auth/logout` trả 403 khi có header `Origin` không thuộc
  `ALLOWED_ORIGINS`: cookie SameSite=None nên CORS không đủ chống CSRF. Không có Origin
  (curl, server-to-server) vẫn cho qua.
- Login: email không tồn tại vẫn so bcrypt với một hash giả để thời gian phản hồi gần bằng
  trường hợp sai mật khẩu.
- Đánh đổi: hai tab refresh cùng lúc sẽ bị coi là dùng lại và mất phiên; frontend phải gộp
  các lần refresh thành một request (T08).
- `JWT_REFRESH_SECRET` trong SPEC không dùng: refresh token là chuỗi ngẫu nhiên, không phải JWT.

## D-019 – `db:reset` bằng script riêng thay cho `prisma migrate reset`
- Bối cảnh: Prisma CLI chặn AI agent chạy `migrate reset` khi người dùng chưa đồng ý;
  không vượt guard này bằng biến môi trường.
- Lựa chọn: `scripts/db-reset.ts` xoá file DB, sau đó `prisma migrate deploy` và seed.
  Chỉ xoá khi đủ các điều kiện sau, nếu không thì dừng với mã 1 kèm lý do:
  - `NODE_ENV` khác production;
  - URL dạng `file:`, đuôi `.db`;
  - file (sau khi resolve symlink) nằm trong `apps/server/`, gồm cả `test/.tmp`.
  In đường dẫn trước khi xoá; xoá kèm `-journal`, `-wal`, `-shm`. Seed cũng từ chối chạy
  khi production vì seed xoá dữ liệu hiện có.
- Lý do: kiểm soát chặt file nào bị xoá, mỗi điều kiện chặn có unit test; người và agent
  chạy như nhau; `migrate deploy` không phá dữ liệu nên không bị chặn.

## D-020 – Cột chỉ có ở DB: Order.number, Product.category, unique tin nhắn theo clientId
- `Order.number` (Int, unique, từ 1001) và `code = 'SP' + number`: số tiếp theo lấy bằng
  max(number), tránh so sánh chuỗi bị sai khi vượt SP9999. Seed đánh số theo thời gian tạo.
- `Product.category`: dùng để seed 5 nhóm hàng; không thêm vào `productSchema`.
- `Message @@unique([conversationId, clientId])`: chống lưu trùng khi client gửi lại (T06);
  SQLite cho phép nhiều NULL nên tin do server tạo không bị ảnh hưởng.
- `Conversation.customerId` unique: mỗi khách tối đa một hội thoại với shop.

## D-021 – Biến môi trường của server
- `parseEnv(source)` là hàm thuần, kiểm tra bằng Zod; `index.ts` in danh sách lỗi
  rồi `process.exit(1)`.
- Giá trị mặc định (`PORT`, `DATABASE_URL`, `ALLOWED_ORIGINS`) chỉ áp dụng khi
  `NODE_ENV` khác production; production phải đặt đủ để không lỡ chạy với origin localhost.
- Chuỗi rỗng coi như chưa đặt. `DATABASE_URL` phải là `file:` (chỉ hỗ trợ SQLite).
  Origin được chuẩn hoá (bỏ `/` cuối); origin có đường dẫn thì báo lỗi.

## D-022 – DB cho test: một DB mẫu, mỗi file test một bản sao
- Global setup chạy `prisma migrate deploy` (migration thật) và seed với `now` cố định vào
  `test/.tmp/template.db`. Mỗi file test chép DB mẫu ra file riêng, nên chạy song song được
  và không cần reset giữa các file.
- Lint type-aware ở server mở rộng sang `test/`, `prisma/`, `scripts/`. Test đọc body response
  qua schema Zod (`test/http.ts`) thay vì `res.body` kiểu `any`.

## D-023 – Đổi trạng thái đơn bằng một lệnh update có điều kiện; actor có `system`
- Bối cảnh: REST (T04), Socket.IO (T05) và simulator (T06) cùng đổi trạng thái đơn;
  hai admin có thể bấm cùng lúc.
- Lựa chọn: `orders.service.updateStatus` chạy **một** `updateMany where { id, version,
  status ∈ các trạng thái được phép chuyển sang "to" }`. Ghi được 1 dòng → thành công
  (version + 1, phát `order:updated`). Ghi 0 dòng → đọc lại đơn để trả đúng lỗi:
  không có → 404; version khác → 409 `CONFLICT` kèm đơn hiện tại; còn lại → 422
  `INVALID_TRANSITION`. Bulk gọi lại đúng hàm này cho từng đơn, tuần tự; đơn lỗi không
  ảnh hưởng đơn khác. Actor = `user` (AuthUser) hoặc `system` (simulator, không có
  token); service tự chặn khách đổi trạng thái (403) để socket không cần nhớ chặn lại.
  `createServices()` tạo service một lần, REST và socket dùng chung (D-101).
- Lý do: kiểu "đọc → kiểm tra → ghi" có khe hở giữa đọc và ghi: hai request cùng đọc
  version 3, cùng thấy hợp lệ, cùng ghi → một thay đổi bị mất. Đưa điều kiện vào câu
  `UPDATE ... WHERE` thì database tự đảm bảo chỉ một bên ghi được, không cần khoá.
  Bước đọc lại chỉ chạy khi đã thất bại, nên không ảnh hưởng tính đúng.

## D-024 – Tìm tên khách bằng cột `Customer.nameSearch`; chặn ký tự đại diện của LIKE
- Bối cảnh: SPEC yêu cầu tìm tên "không phân biệt hoa thường, dấu". `LOWER()` của
  SQLite chỉ xử lý ASCII; Prisma không hỗ trợ `mode: 'insensitive'` trên SQLite.
- Lựa chọn: thêm cột `nameSearch` (tên đã bỏ dấu, `đ`→`d`, chữ thường, gộp khoảng
  trắng, hàm `normalizeSearch`), migration `customer_name_search`, seed ghi kèm. `q`
  được chuẩn hoá cùng cách rồi so `contains` trên `nameSearch` hoặc `code`.
- Phát hiện khi kiểm thử: `contains` của Prisma trên SQLite **không** escape `%` và `_`
  (`q=%` trả cả 50 khách). Vì mã đơn và tên đã chuẩn hoá không bao giờ chứa hai ký tự
  này, `q` có `%`/`_` trả rỗng luôn (`hasLikeWildcard`), không đưa vào câu LIKE.
  Kết quả rỗng là kết quả đúng, không phải giải pháp tạm; `$queryRaw … ESCAPE` chỉ thêm
  SQL viết tay mà không đổi kết quả. Nếu sau này tìm cả trường có thể chứa `%`/`_`
  (ví dụ email) thì mới chuyển sang `ESCAPE`.
- Đánh đổi: mọi chỗ tạo/sửa tên khách phải ghi `nameSearch` (T06 simulator khi tạo
  khách). Không có index cho `contains '%x%'`; với vài nghìn khách vẫn đủ nhanh.

## D-025 – Hình dạng response REST của T04
- `GET /orders`: `Paginated<OrderListItem>` (đơn + `customerName`), sort luôn kèm `id`
  để phân trang ổn định. `GET /orders/:id`: đơn + `customer`; khách xem đơn người khác
  nhận 404 giống hệt đơn không tồn tại (không lộ id hợp lệ).
- KPI: chỉ tính đơn tạo trong khoảng, **bỏ đơn `cancelled`**; lợi nhuận = Σ (price − cost)
  × qty theo snapshot. "Hôm nay" = 00:00 giờ VN → hiện tại; `deltaPct` so với 00:00 hôm
  qua → cùng giờ hôm qua, làm tròn 1 chữ số, hôm qua bằng 0 → `null`. Series 24h = 24
  điểm theo giờ VN, điểm cuối là giờ hiện tại, `hour` dạng `YYYY-MM-DDTHH:00:00+07:00`.
- Tin nhắn: phân trang ngược theo cặp `(createdAt, id)` với `before` = id tin cũ nhất đã
  có; `before` không thuộc hội thoại → 400. Dùng cả id để tin cùng thời điểm không bị
  trùng hay sót giữa hai trang.
- `GET /me/orders`: `{ items, truncated }`, mới nhất trước, tối đa **100** đơn mỗi nhóm.
  Không phân trang vì: khách demo có vài chục đơn, Portal hiển thị theo tab nhóm trên
  một màn hình, và realtime chèn/chuyển đơn giữa các tab đơn giản hơn nhiều khi client
  giữ trọn danh sách (không phải vá nhiều trang). Giới hạn 100 chặn response phình vô
  hạn; `truncated: true` để UI ghi "chỉ hiển thị 100 đơn gần nhất". Khi cần xem hết →
  thêm cursor `before` giống tin nhắn, không đổi hình dạng hiện tại.
- Gửi tin trùng `(conversationId, clientId)` mà nội dung khác vẫn trả lại tin cũ: đó là
  idempotency theo khoá, server không so nội dung. Quy ước: client sinh `clientId` mới
  cho mỗi tin và không bao giờ dùng lại `clientId` cho nội dung khác (chỉ dùng lại khi
  gửi lại chính tin đó).
- Không có REST gửi/đọc tin: gửi và đánh dấu đã đọc chỉ qua Socket.IO (T05), đúng bảng
  endpoint của SPEC. Logic nằm trong `chat.service` và đã có unit test ở T04.

## D-026 – Lưu `Order.profit` trên đơn; `markRead` không ghi/phát khi không có thay đổi
- Bối cảnh: từ T05, `kpi:tick` gọi `kpi.service` tới 1 lần/giây; simulator `normal`
  tạo khoảng 15.000 đơn/ngày. Cộng lợi nhuận bằng JS buộc mỗi tick tải mọi đơn trong
  ngày kèm items (hàng chục nghìn dòng vào buổi tối).
- Lựa chọn: thêm cột `Order.profit Int` (không default) = Σ (price − cost) × qty, tính
  bằng `orderProfit()` lúc tạo đơn (seed, `createOrder` ở T06). KPI dùng một câu
  `order.aggregate({ _sum: { total, profit }, _count })`, không `$queryRaw`. Migration
  `order_profit` backfill đơn cũ từ `OrderItem`. `getSeries` giữ nguyên (chỉ chọn
  `createdAt`, `total`, chỉ gọi khi tải trang).
- Lý do denormalize: items là snapshot, không bao giờ đổi sau khi tạo đơn, nên giá trị
  lưu sẵn không thể lệch khỏi items. Cột không có default để mọi chỗ tạo đơn quên truyền
  `profit` sẽ lỗi biên dịch thay vì âm thầm ghi 0. Test seed kiểm tra `profit` khớp items.
  Nếu sau này cho sửa items của đơn, chỗ sửa phải tính lại `profit` trong cùng transaction.
- Fixture test tạo đơn trực tiếp bằng Prisma cũng gọi `orderProfit()`; `expect` không đổi.
- `markRead`: T15 gửi `chat:read` mỗi lần mở hội thoại và mỗi tin mới khi đang mở, nên
  phần lớn lời gọi không đổi gì. Bộ đếm unread chỉ được ghi khi còn > 0 (điều kiện nằm
  trong `updateMany`); không có tin nào được đánh dấu và bộ đếm đã bằng 0 → không ghi,
  **không phát** `chat:read`, vẫn trả `{ readAt, updated: 0 }`.
- Lý do: từ T05 mỗi lần `publish` chiếm một chỗ trong ring buffer 1.000 sự kiện (D-103).
  Sự kiện thừa đẩy `order:*` ra khỏi buffer sớm hơn, khiến client mất kết nối phải
  `resync` (tải lại qua REST) thường hơn. Không có thay đổi thì cũng không có gì để báo.

## D-027 – Sự kiện tức thời có seq nhưng không vào event log
- Bối cảnh: `kpi:tick` (tới 1 lần/giây), `presence:admins` và `chat:typing` là trạng thái tức
  thời: chỉ bản mới nhất có ý nghĩa. Lưu chúng vào ring buffer 1.000 sự kiện (D-103) thì riêng
  `kpi:tick` đã đẩy `order:*` ra khỏi buffer sau khoảng 16 phút, khiến client mất mạng phải
  resync thường hơn.
- Lựa chọn: `emitEphemeral()` cấp `seq` mới (để client không bỏ nhầm là trùng) nhưng không
  `append` vào log; `sync:since` không trả lại chúng. Kiểu `EphemeralEventName` chỉ gồm 3 sự kiện
  này, nên `order:*`/`chat:message`/`chat:read` không thể vô tình đi đường tắt.
- Hệ quả: seq trong buffer không còn liền nhau, nên điều kiện "đã lỡ sự kiện" là
  `lastSeq < seq lớn nhất đã bị đẩy khỏi buffer`. Khi mọi seq đều được lưu, điều kiện này trùng
  với "seq cũ nhất − 1" của T05.
- Bổ sung: admin vừa kết nối nhận ngay một `kpi:tick` riêng cho socket đó (snapshot hiện tại),
  không phải chờ tick kế tiếp; khách vừa kết nối nhận ngay `presence:admins` hiện tại.
- KPI ticker kiểm tra room `admins` có socket **trước khi** tính KPI (cả tick sau thay đổi đơn,
  tick gộp và tick định kỳ 30 giây). Không có admin thì không tốn truy vấn nào; không mất dữ liệu
  vì admin vừa kết nối nhận snapshot riêng ở trên.

## D-028 – Hội thoại của khách nạp ở middleware; socket trả FORBIDDEN, REST giữ 404
- Bước xác thực dựng `socket.data.user` từ claims, không truy vấn DB. Middleware thứ hai (chỉ với
  khách) gọi `chat.getOrCreateForCustomer` và lưu `socket.data.conversationId`, để khi
  `connection` chạy thì room `conversation:{id}` và handler đã sẵn sàng, không có khoảng hở bị lỡ
  sự kiện. Khách chưa có hội thoại thì được tạo luôn (idempotent).
- Khách gửi `chat:send`/`chat:typing`/`chat:read` với `conversationId` khác của mình → `FORBIDDEN`
  ngay ở handler, dù id có tồn tại hay không, nên không lộ id hợp lệ. REST
  `GET /conversations/:id/messages` vẫn trả 404 (D-025) vì ở REST khách không có sẵn id của mình.
- Kiểu `ServerSocketData` (có `conversationId`) khai báo ở server; `SocketData` của shared-types
  không đổi vì client không thấy `socket.data`.

## D-029 – pingInterval 10 giây, pingTimeout 10 giây
- Server phát hiện kết nối chết sau tối đa 20 giây (mặc định Socket.IO là 25 + 20 = 45 giây).
  Nhờ đó presence "Shop đang online" tắt kịp khi admin mất mạng, và socket chết không giữ chỗ
  trong room lâu. Timeout 10 giây (không ngắn hơn) để mạng di động chập chờn hoặc tab bị trình
  duyệt hãm timer không bị ngắt oan; client tự reconnect + `sync:since` nên ngắt oan cũng không
  mất dữ liệu.
- Với presence, khách thấy admin offline chậm nhất khoảng 20 + 3 = 23 giây sau khi admin mất mạng
  (cộng thời gian chờ chống nháy của D-034). Admin đóng tab hoặc F5 thì Socket.IO ngắt ngay, nên
  chỉ còn 3 giây chờ.

## D-030 – Ngắt socket đúng lúc access token hết hạn
- Bối cảnh: token chỉ được kiểm tra ở handshake; không có cơ chế này thì một socket mở từ lúc
  token còn hạn sẽ nhận sự kiện mãi, kể cả sau khi tài khoản bị khoá hoặc đăng xuất.
- Lựa chọn: middleware xác thực chỉ ghi `exp` của token vào `socket.data.tokenExpiresAt`. Hẹn giờ
  `socket.disconnect(true)` tại thời điểm đó được đặt trong `io.on('connection')` (tính bằng clock
  inject được) và huỷ khi socket ngắt trước đó. `verifyAccessToken` giữ nguyên chữ ký, gọi lại
  `verifyAccessTokenWithExpiry` (trả thêm `expiresAt`).
- Vì sao không đặt hẹn giờ ngay ở middleware xác thực: nếu middleware sau (nạp hội thoại, D-028)
  lỗi, socket không bao giờ kết nối nên `disconnect` không bao giờ bắn; timer sẽ treo tới 15 phút
  và giữ tham chiếu tới socket. Có test cho đúng trường hợp này.
- Phía client (T09): lý do ngắt là `io server disconnect`, và Socket.IO client không tự kết nối
  lại với lý do này (khác với rớt mạng). Hành vi realtime-client cần có và test số 10 đã ghi vào
  `docs/tasks/T09.md` (mục "Yêu cầu (API công khai)" và "Test bắt buộc").

## D-031 – `chat:typing` và `chat:read` tới cả room `admins`
- Bối cảnh: SPEC chỉ ghi room `conversation:{id}` cho hai sự kiện này, nhưng admin không ở room
  hội thoại nào (chỉ ở `admins`). Theo đúng câu chữ, admin không bao giờ thấy "Khách đang gõ…"
  hay "Đã xem", trong khi T15 cần cả hai. SPEC thiếu room cho phía admin.
- Lựa chọn: định tuyến theo người gửi, luôn trừ socket gửi:
  `chat:typing` của khách → `conversation:{id}` + `admins`; của admin → chỉ `conversation:{id}`
  (admin khác không cần biết đồng nghiệp đang gõ). `chat:read` → `conversation:{id}` + `admins`
  (giống `chat:message`). Payload có `sender`/`reader` để client tự lọc.
- Đổi so với T04: `chat.service.markRead` phát `chat:read` tới thêm `admins`; `expect` rooms
  trong `chat.test.ts` đổi theo, đã duyệt khi review plan T05 (đổi hành vi có chủ đích, không sửa
  test cho pass).

## D-032 – `sync:since` chỉ trả sự kiện thuộc room socket đang ở
- Mỗi bản ghi trong event log lưu danh sách room nhận. `sync:since` trả bản ghi có seq > lastSeq
  **và** có ít nhất một room trùng với `socket.rooms` (room của socket ở thời điểm gọi).
- Lý do: event log là chung cho cả server. Không lọc thì một khách gọi `sync:since { lastSeq: 0 }`
  sẽ nhận đơn hàng, tên, tổng tiền của mọi khách khác và tin nhắn của mọi hội thoại: rò rỉ dữ
  liệu nghiêm trọng, và "phát lại" vượt qua mọi kiểm tra quyền lúc phát. Lọc theo room bảo đảm
  phát lại đúng bằng những gì socket đó đã được phép nhận lúc phát trực tiếp.

## D-033 – Giới hạn của seq và một instance
- `seq` khởi đầu = `Date.now()` lúc khởi động (D-103) chỉ chắc chắn lớn hơn mọi seq cũ nếu lần
  chạy trước phát ít sự kiện hơn số mili-giây nó đã chạy. Với tải dự kiến (khoảng 15.000 đơn/ngày,
  vài sự kiện mỗi đơn) luôn đúng; nếu sau này tải vượt 1 sự kiện/ms thì chuyển sang lưu seq cuối
  vào DB khi tắt, hoặc ghép `(epoch khởi động, bộ đếm)`.
- Nhiều instance (ngoài phạm vi): cần `@socket.io/redis-adapter` để emit tới room trên mọi
  instance; event log chuyển sang Redis Stream (XADD có MAXLEN, seq lấy từ INCR chung) để
  `sync:since` trả được sự kiện do instance khác phát; presence đếm admin qua
  `io.fetchSockets()`/Redis thay vì adapter cục bộ; rate limit chat chuyển sang Redis. Sticky
  session vẫn cần nếu cho phép long-polling.

## D-034 – Presence chờ 3 giây trước khi báo admin offline
- Bối cảnh: admin F5 hoặc chuyển trang làm socket ngắt rồi nối lại trong khoảng 1 giây; phát ngay
  `online: false` rồi `online: true` khiến khách thấy "Shop đang online" nháy tắt.
- Lựa chọn (ở server, không đẩy sang UI T19): admin cuối cùng ngắt → hẹn giờ 3 giây. Có admin kết
  nối lại trong lúc chờ → huỷ hẹn giờ và **không phát gì** (khách chưa từng thấy offline). Hết giờ
  mà vẫn không có admin → phát `online: false`. `online: true` phát ngay khi từ 0 lên 1 admin mà
  không có hẹn giờ offline đang chờ. `close()` dọn hẹn giờ.
- Khách kết nối trong lúc chờ nhận trạng thái đã công bố (vẫn online), để mọi khách cùng thấy
  một trạng thái. Thời gian phát hiện admin offline tối đa xem D-029.

## D-035 – `order:created` tới `admins` và khách sở hữu đơn
- SPEC ghi `order:created` chỉ tới `admins`. Simulator tạo đơn thay khách, nên nếu khách không
  nhận `order:created` mà sau đó nhận `order:updated`, Portal sẽ báo thay đổi cho một đơn không
  có trong danh sách.
- Lựa chọn: `createOrder` phát `order:created` tới `[admins, customer:{customerId}]`, giống
  `order:updated`. Khách khác không nhận; `sync:since` của khách đó trả lại sự kiện này (D-032).
- Phía Portal (T18): `order:created` → chèn đơn vào đầu tab Đang xử lý (nếu chưa có), không hiện
  Snackbar; đã ghi vào `docs/tasks/T18.md`.

## D-036 – `simulator:mode` lưu vào event log (khác D-027)
- D-027 không lưu `kpi:tick`, `presence:admins`, `chat:typing` vì chúng dồn dập và chỉ bản mới
  nhất có ý nghĩa. `simulator:mode` thì hiếm (chỉ khi admin đổi chế độ hoặc burst tự kết thúc)
  nhưng là **trạng thái** mà Admin hiển thị: tab mất mạng đúng lúc đổi chế độ sẽ hiện sai cho
  tới khi tải lại.
- Lựa chọn: phát qua `publish()` (có seq, vào ring buffer) tới `admins`, nên `sync:since` bù
  được. Payload giống response `GET /simulator/mode`: `{ mode, burstEndsAt? }`.
- POST cùng chế độ đang chạy (trừ `burst`, vì đặt lại 30 giây) không phát gì.

## D-037 – `createOrder`: trừ kho có điều kiện, phát sự kiện sau commit
- Một transaction. Mỗi sản phẩm trừ kho bằng **một** lệnh update có điều kiện `stock >= qty`
  (cùng cách D-023 làm với trạng thái): kho không thể âm kể cả khi có lệnh ghi khác chen vào.
  Không trừ được thì bỏ sản phẩm đó (trả về `skippedProductIds` để simulator chọn lại); không
  còn sản phẩm nào → 409 `CONFLICT`, rollback.
- `number = max + 1` đọc trong transaction; trùng unique (hai lần tạo cùng lúc) thì thử lại tối
  đa 3 lần. Simulator chạy tuần tự (D-038) nên thực tế không trùng.
- `inventory:low` chỉ khi **vượt qua** ngưỡng trong chính đơn này (trước ≥ ngưỡng, sau <
  ngưỡng); đã dưới ngưỡng từ trước thì không phát lại. Ngưỡng 0 nghĩa là không theo dõi.
- Mọi sự kiện phát **sau** khi commit: đơn rollback thì không có sự kiện nào (có test).

## D-038 – Simulator: một hàng đợi tuần tự, đồng hồ inject được
- Mọi lượt (tạo đơn, đổi trạng thái, tin nhắn) đi qua một hàng đợi promise, nên không bao giờ có
  hai lượt cùng ghi DB. Burst hẹn mỗi 20 ms; lượt trước chưa xong thì **bỏ** nhịp đó (đếm và ghi
  vào log mỗi giây) thay vì dồn hàng đợi, để máy chậm không bị tồn đọng sau khi burst kết thúc.
- Đổi trạng thái đi qua `orders.service.updateStatus` với actor `system`, tin nhắn qua
  `chat.service`: sự kiện giống hệt khi admin/khách thao tác. Đụng độ với admin (409/422) thì
  bỏ lượt.
- Burst nạp lại sản phẩm còn dưới 5 lên 200 trước khi đặt (ghi log); normal không nạp lại, hết
  hàng thì tạm ngừng tạo đơn (log một lần).
- `SimulatorClock` gồm `now`, `setTimeout`, `clearTimeout`, `random`. Test dùng đồng hồ thủ công
  + PRNG có seed: tua 60 giây hay 30 giây burst không chờ thời gian thật và kết quả lặp lại được.
- Chế độ không lưu qua lần khởi động lại: server luôn bắt đầu từ `SIMULATOR_MODE` (mặc định
  `normal`; `NODE_ENV=test` luôn `paused`). `createApp` tạo simulator nhưng chỉ `index.ts` mới
  `start()`; khi tắt server, simulator dừng trước Socket.IO và Prisma.

## D-039 – Burst vượt kích thước buffer `sync:since`
- Burst tạo khoảng 1.500 sự kiện lưu log trong 30 giây (`order:created`/`order:updated`, cộng
  `inventory:low`), trong khi ring buffer giữ `LIMITS.SEQ_BUFFER_SIZE` = 1.000. Client mất kết
  nối quá khoảng 20 giây trong lúc burst sẽ nhận `resync: true` và tải lại qua REST. Đây là hành
  vi đúng của D-103, chỉ là xảy ra sớm hơn bình thường.
- Nếu cần: tăng `SEQ_BUFFER_SIZE` lên khoảng 5.000 (đủ cho cả một lần burst kèm sự kiện thường).
  Mỗi bản ghi chỉ vài trăm byte, nên 5.000 bản ghi tốn khoảng 1–2 MB bộ nhớ. Hằng số nằm ở
  shared-types nên đổi một chỗ là đủ; chưa đổi trong T06.

## D-040 – `product:updated` khi tồn kho/ngưỡng đổi ngoài luồng đặt đơn
- Bối cảnh: T14 trừ `stock` trong cache theo `order:created` (không refetch). Burst nạp lại kho
  (D-038) và admin sửa ngưỡng làm sản phẩm đổi mà client không biết, nên trang Tồn kho sẽ hiển
  thị sai sau burst.
- Lựa chọn: sự kiện `product:updated` (payload `Product`) tới `admins`, **lưu** event log (là dữ
  liệu, `sync:since` bù được). `products.service` phát sau khi ghi, đọc lại sản phẩm làm payload:
  khi `restock` thật sự nạp (trả `true`) và khi `PATCH /products/:id` thành công. Ghi thất bại
  (400/404/403) hoặc kho đã đủ thì không phát.
- Đơn mới vẫn chỉ báo bằng `order:created` (client tự trừ), không phát thêm `product:updated`
  cho từng sản phẩm, để burst không nhân đôi số sự kiện. Thứ tự trong burst: `product:updated`
  (kho = 200) rồi mới `order:created` trừ tiếp, nên cache luôn đúng.
- Phía Admin (T14): `product:updated` → thay sản phẩm trong cache bằng payload (ghi đè stock và
  ngưỡng); đã ghi vào `docs/tasks/T14.md`.

## D-041 – Normal: số đơn chuyển mỗi lượt tăng theo tồn đọng
- Bối cảnh: nhịp ban đầu tạo ~0,18 đơn/giây (3–8 giây một đơn) nhưng chỉ ~0,13 lần chuyển/giây
  (5–10 giây một lượt, mỗi lượt 1 đơn), trong khi mỗi đơn cần ~4 lần chuyển (5% bị huỷ sớm, nên
  trung bình ~3,9). Đơn mở tăng không giới hạn, và vì ưu tiên đơn cũ nên đơn mới gần như không bao
  giờ được chuyển.
- Lựa chọn: lượt đổi trạng thái mỗi **2–4 giây**, mỗi lượt chuyển
  **k = min(10, max(1, ceil(sốĐơnMở / 50)))** đơn khác nhau, chọn ngẫu nhiên trong **30 đơn mở cũ
  nhất**. Mỗi đơn vẫn đi qua `orders.service.updateStatus`; đơn gặp race (409/422) thì bỏ đơn đó,
  các đơn còn lại trong lượt chạy tiếp. Burst giữ mỗi nhịp 1 đơn để vẫn 50 sự kiện/giây.
- Vì sao cân bằng: cần ~0,18 × 3,9 ≈ 0,71 lần chuyển/giây. Với lượt trung bình 3 giây, k = 2
  (51–100 đơn mở) cho ~0,67/giây, hơi thiếu; k = 3 (101–150) cho ~1/giây, dư. Nên tồn đọng tự
  dừng quanh 100 đơn. Sau burst (~1.000 đơn mở), k = 10 cho ~3,3 lần chuyển/giây và tồn đọng
  giảm dần. Chọn trong 30 đơn cũ nhất (thay vì 10) để đơn mới vào vùng được chọn sớm hơn.
- Kiểm chứng bằng đồng hồ giả trên DB thật (`simulator-backlog.test.ts`): 2 giờ normal luôn dưới
  200 và giờ thứ hai dưới 150; đơn tạo trong 10 phút cuối có đơn đã được chuyển; sau burst giảm
  về dưới 200 trong 60 phút. Chạy thử 4 giờ với 5 seed: cân bằng quanh 75–100 đơn mở; sau burst
  ~1.000 đơn mở, mất 24–25 phút giả lập để xuống dưới 200.
- Muốn đổi tốc độ: chỉnh 50 (số đơn mở cho mỗi bậc k) hoặc mức trần 10 trong `scenarios.ts`.

## D-042 – Theme Admin lưu ở cookie, server đọc trước lần paint đầu (khác SPEC)
- Bối cảnh: SPEC ghi "ui slice lưu localStorage". Nhưng localStorage chỉ đọc được sau khi
  JavaScript chạy, nên bật dark mode rồi F5 sẽ thấy trang sáng chớp qua, hoặc phải chèn script
  chặn render vào `<head>`.
- Lựa chọn: cookie `sp_admin_theme` (`light` | `dark`, `Path=/`, 1 năm, `SameSite=Lax`, `Secure`
  khi https), **chỉ** dùng cookie, không lưu bản sao ở localStorage. Root layout `await cookies()`
  → `<html data-theme style="color-scheme; background">` và store khởi tạo đúng theme, nên
  `AntdRegistry` trích CSS của đúng theme ngay khi SSR. Đổi theme: dispatch `themeChanged` →
  `ConfigProvider` render lại (không reload), listener ghi cookie, effect cập nhật `<html>`.
- Không giữ localStorage cho theme vì không có lý do kỹ thuật: cookie đã là nguồn duy nhất server
  đọc được; hai nơi lưu thì phải đồng bộ và có thể lệch nhau.
- Trạng thái thu gọn Sider vẫn lưu localStorage (`shoppulse.admin.ui`) như SPEC: Sider chỉ hiện
  sau khi khôi phục phiên ở client, nên không ảnh hưởng lần paint đầu; đọc sau khi mount để không
  lệch hydration.
- Hệ quả: root layout đọc cookie nên mọi route Admin render động (ƒ), không prerender tĩnh. Chấp
  nhận được vì mọi trang Admin đều cần đăng nhập và dữ liệu realtime.
- `PAGE_BACKGROUND` (nền `<html>`) là hằng số; test so với `theme.getDesignToken(...).colorBgLayout`
  để đổi token mà quên cập nhật thì test báo.

## D-043 – Cookie `sp_refresh` dùng chung giữa Admin và Customer (đã giải quyết ở T23)
- **Trạng thái: đã giải quyết ở T23 (D-049).** Mỗi app một cookie; đăng nhập sai vai trò bị từ
  chối trước khi đặt cookie. Cách xử lý tạm của Admin bên dưới đã bỏ (không còn gọi `/auth/logout`
  sau khi tài khoản khách đăng nhập). Phần dưới giữ lại làm lịch sử.
- Bối cảnh: cookie refresh đặt trên domain API, `path=/auth` (D-009), nên cả hai app gửi cùng một
  cookie. Đăng nhập Customer rồi mở Admin thì `/auth/refresh` trả phiên khách; đăng nhập Admin rồi
  mở Customer thì ngược lại. Mỗi trình duyệt chỉ có một phiên cho cả hai app.
- Cách Admin xử lý (T07):
  - Khởi động, refresh trả phiên `customer` → coi là chưa đăng nhập, **không** gọi `/auth/logout`
    (để không đăng xuất người dùng khỏi Customer chỉ vì mở trang Admin).
  - Đăng nhập bằng tài khoản khách ở trang Admin → server đã đặt cookie, nên Admin gọi ngay
    `/auth/logout` để thu hồi phiên vừa tạo rồi báo "không có quyền".
  - Giữa phiên, refresh trả phiên khách (người dùng vừa đăng nhập Customer ở tab khác) → kết thúc
    phiên Admin như refresh thất bại.
- Hạn chế còn lại: đăng nhập tài khoản khách ở Admin sẽ đăng xuất phiên Customer đang mở (cookie bị
  ghi đè rồi thu hồi). Sửa tận gốc ở task server T23: login gửi kèm audience, server từ chối sai
  vai trò **trước khi** đặt cookie, rồi tách cookie thành `sp_refresh_admin` / `sp_refresh`.

## D-044 – Route guard của Admin chạy ở client
- Bối cảnh: Next (Vercel) và API khác domain; cookie refresh httpOnly thuộc domain API nên server
  Next (proxy/layout) không đọc được để biết người dùng đã đăng nhập chưa.
- Lựa chọn: `SessionBootstrap` gọi `/auth/refresh` một lần khi app khởi động; trong lúc
  `status = 'unknown'` cả trang dashboard lẫn trang login chỉ hiện màn chờ (không chớp form đăng
  nhập). `AuthGate` (layout `(dashboard)`) chuyển người chưa đăng nhập tới
  `/admin/login?next=<đường dẫn + query>`; trang login chuyển người đã đăng nhập tới `next`.
- `next` chỉ nhận đường dẫn nội bộ `/admin...` (`safeNext`): chặn `//evil.com`, `\`, URL tuyệt
  đối, `javascript:` và chính trang login, để không thành open redirect.
- Đây là bảo vệ trải nghiệm, không phải bảo mật: dữ liệu vẫn chỉ trả khi API kiểm tra token.

## D-045 – Refresh thất bại tách thành `rejected` và `unavailable`
- Bối cảnh: bản đầu của T07 coi mọi lần refresh không thành công là hết phiên. Mạng chập chờn
  hoặc server khởi động lại (5xx) sẽ đăng xuất admin đang làm việc và xoá cache, dù refresh token
  vẫn hợp lệ.
- Lựa chọn: `RefreshOutcome` có 3 loại.
  - `admin`: có phiên admin mới.
  - `rejected`: server nói rõ phiên không dùng được cho Admin: **401** (cookie không có, hết hạn,
    bị thu hồi; server đã xoá cookie; từ T23 cả trường hợp token không thuộc tài khoản admin,
    D-049). Kiểm tra `role === 'admin'` phía client giữ lại làm lớp phòng thủ. → kết thúc phiên.
  - `unavailable`: không có câu trả lời dùng được: lỗi mạng/CORS, 5xx, status khác (403 origin,
    429…), body sai hợp đồng hoặc không phải JSON. → chưa biết phiên còn hay không, **không**
    đăng xuất.
- Giữa phiên (`baseQueryWithReauth`): `unavailable` → giữ token và cache, request đó trả 401 của
  nó; refresher không giữ kết quả lỗi, nên request kế tiếp refresh lại và tự hồi phục khi server
  lên.
- Lúc khởi động (`restoreSession`): `unavailable` → `status` vẫn `unknown`, bật
  `auth.restoreUnavailable`; trang dashboard và trang login hiện "Không kết nối được máy chủ" +
  nút "Thử lại" thay vì đưa về trang đăng nhập (phiên có thể vẫn còn). Không tự thử lại theo hẹn
  giờ, để không bắn request liên tục khi server sập; StrictMode vẫn chỉ một request.
  Câu "không tự thử lại" được D-116 bổ sung: lúc khởi động có tự thử lại **có giới hạn**.
- Khác T07.md: `AuthState` thêm trường `restoreUnavailable` ngoài `{ user, accessToken, status }`;
  giữ `status` đúng 3 giá trị để các task sau không phải xử lý thêm trạng thái.

## D-046 – Orders: URL đổi bằng History API (`replaceState` cho bộ lọc, `pushState` cho Drawer)
- Bộ lọc, trang, sắp xếp nằm trên URL và đổi bằng `window.history.replaceState`: gõ tìm kiếm
  (debounce 300 ms) hay chuyển trang không thêm mục lịch sử; Back rời màn Orders chứ không lùi qua
  từng ký tự. Đổi bộ lọc/sắp xếp → về trang 1.
- Mở Drawer `?order=<id>` bằng `window.history.pushState`, để Back của trình duyệt đóng Drawer.
  Đang mở đơn này mà chọn đơn khác → `replaceState` (không chồng thêm mục).
- Nút X: Drawer được mở trong app bằng `pushState` và URL nền vẫn như lúc mở → `router.back()` (sau
  đó bấm Back không quay lại URL có `?order=`). Vào thẳng bằng link/F5, hoặc đã đổi bộ lọc trong lúc
  mở → `replaceState` bỏ `?order=` (`back()` lúc đó sẽ rời trang hoặc về URL lọc cũ).
- Vì sao không dùng `router.replace`/`router.push`: trang là dynamic, mỗi lệnh là một điều hướng của
  Next, gọi server lấy RSC rồi `useSearchParams` mới đổi. Màn này lấy dữ liệu ở client nên RSC
  không đổi; request đó chỉ tốn công và tạo khoảng trễ. Thử tay bản đầu thấy chọn nhanh 2 trạng thái
  chỉ còn trạng thái sau, vì lần bấm thứ hai tính từ URL cũ.
- Next 16 tích hợp History API vào router (docs đi kèm bản cài, "Linking and Navigating" › Native
  History API): `usePathname`/`useSearchParams` cập nhật theo, không gọi RSC. Docs cũng ghi
  `window.location` đổi ngay, còn hai hook cập nhật trong một Transition. Vì vậy:
  - handler (`useOrderFilters`) tính URL mới từ `window.location`, không từ giá trị lúc render;
  - ô trạng thái dùng `onSelect`/`onDeselect` (thêm/bớt một trạng thái so với URL) thay vì mảng
    `onChange` của Select, vì mảng đó tính từ prop `value` có thể còn cũ một nhịp;
  - không cần nhớ "URL vừa yêu cầu" như bản dùng `router.replace`.
- URL sai (sửa tay, link cũ) không bao giờ làm hỏng trang: parse **từng field** bằng
  `ordersQuerySchema.shape[field]`, field nào sai chỉ field đó về mặc định; `from > to` bỏ cả hai.
  Server vẫn trả VALIDATION cho query sai (D-014); fallback là việc của frontend.

## D-047 – Orders: giữ dữ liệu cũ khi tải bằng `data` của RTK Query
- Bảng dùng `data` (kết quả thành công gần nhất, giữ nguyên khi args đổi) với
  `loading={isFetching}`, không dùng `currentData` (về `undefined` khi args đổi). Chuyển trang/đổi
  bộ lọc: các dòng cũ + spinner cho tới khi có kết quả mới; bảng không nháy trống, không nhảy
  chiều cao.
- Trạng thái rỗng ("Không có đơn nào khớp bộ lọc" + "Xoá lọc") chỉ hiện khi **không** `isFetching`
  và kết quả rỗng. Drawer thì ngược lại, dùng `currentData`, để đổi đơn không hiện tạm đơn trước.

## D-048 – Orders: cập nhật một đơn không tải lại cả bảng
- Đổi trạng thái thành công: ghi đơn server trả về vào cache chi tiết (`updateQueryData`, giữ
  `customer` vì PATCH chỉ trả `Order`) và vá dòng đó trong **mọi** trang `getOrders` đang cache
  (`selectCachedArgsForQuery`), rồi invalidate `{ type: 'Order', id: 'LIST' }` vì đơn có thể
  không còn khớp bộ lọc. Bulk làm tương tự cho các kết quả `ok`.
- 409: `message.warning`, gọi lại riêng `GET /orders/:id` (`forceRefetch`) rồi vá dòng của đơn
  đó trong các trang danh sách. **Không** invalidate tag: invalidate `Order` sẽ tải lại mọi bảng
  đang mở; dữ liệu chỉ sai ở đúng một đơn.
- Mọi lần vá bỏ qua bản có `version` nhỏ hơn bản trong cache, để phản hồi đến muộn không ghi đè
  dữ liệu mới hơn (cùng quy tắc với listener realtime ở T11, D-106).
- Chờ server trả về rồi mới cập nhật; optimistic update để T12.
- Phần invalidate LIST được thay bởi D-054 (T12).

## D-049 – Đăng nhập theo audience, cookie refresh tách theo app (T23)
- Bối cảnh: D-043. Hai app gọi cùng domain API và cùng cookie `sp_refresh`, nên mỗi trình duyệt
  chỉ có một phiên cho cả hai; đăng nhập tài khoản khách ở Admin còn ghi đè rồi thu hồi phiên
  Customer.
- Lựa chọn:
  - `loginSchema` có `audience: 'admin' | 'customer'` (bắt buộc; `audienceSchema` = `roleSchema`).
    `POST /auth/refresh` và `/auth/logout` nhận body `{ audience }` (`refreshSchema`,
    `logoutSchema`); thiếu hoặc sai → 400 `VALIDATION`.
  - Audience `admin` dùng cookie `sp_refresh_admin`, `customer` dùng `sp_refresh`; cùng tuỳ chọn
    D-009. Server chỉ đọc, xoay vòng hoặc xoá cookie của audience trong body.
  - Thứ tự ở `/auth/login`: rate limit (đếm mọi lần gọi, kể cả 403) → validate → email + mật khẩu
    (401, message chung) → vai trò khớp audience (403 `FORBIDDEN`, message theo app). 403 được ném
    trước khi tạo refresh token, nên không có `Set-Cookie` và không đụng cookie đang có.
  - Refresh: vai trò của user trong token phải khớp audience; không khớp → thu hồi cả family, xoá
    cookie của audience đó, 401. Logout không cần kiểm tra vai trò (chỉ thu hồi).
  - `/auth/refresh` và `/auth/logout`: kiểm tra Origin (D-018) **trước** validate body.
- Vì sao từ chối trước khi đặt cookie: cookie đã đặt thì phải gọi thêm logout để gỡ (cách tạm của
  T07), mà cookie mới đã kịp ghi đè phiên đang có. Từ chối trước thì không có trạng thái nào phải
  dọn, và không có khoảng thời gian trình duyệt giữ một refresh token sai vai trò.
- Vì sao kiểm tra mật khẩu trước vai trò: nếu so vai trò trước, ai không có mật khẩu cũng phân biệt
  được "email này là admin" (403) với "sai thông tin" (401), tức dò được tài khoản và vai trò. Kiểm
  tra mật khẩu trước thì sai mật khẩu luôn là cùng một 401, dù audience nào. Đánh đổi chấp nhận:
  403 cho biết mật khẩu đúng, nhưng chỉ người đã có mật khẩu mới thấy điều đó.
- CORS: body JSON làm trình duyệt gửi preflight. `cors({ credentials: true })` không khai
  `allowedHeaders` nên lặp lại `Access-Control-Request-Headers`, cho phép `Content-Type`; không
  sửa `app.ts`. Có test preflight cho hai route. Thêm một lớp chống CSRF: form của trang lạ chỉ
  gửi được `text/plain`/form-urlencoded mà không qua preflight, `express.json` không parse nên
  body thiếu audience → 400 trước khi cookie bị đụng tới.
- Không tách route `/auth/admin/*`: tách route cho phép giới hạn cookie theo `path`, nhưng phải nhân
  đôi 3 route, sửa bảng REST của SPEC và hợp đồng T17, trong khi cả hai cookie đều httpOnly và cùng
  server nên lợi ích thêm nhỏ.
- Access token không đổi (claim `aud` giữ nguyên); `role` trong token đã đủ để phân quyền.
- Chuyển tiếp khi deploy: Admin chỉ đọc `sp_refresh_admin`, nên admin đang đăng nhập (token nằm
  trong `sp_refresh` cũ) phải đăng nhập lại một lần. Token admin còn trong `sp_refresh` sẽ bị thu
  hồi khi Customer refresh với audience `customer`. Chấp nhận cho bản demo.
- Admin: gửi `audience: 'admin'` ở cả ba route (`features/auth/audience.ts`); 403 hiện message của
  server trong `Alert`; bỏ lời gọi `/auth/logout` sau login sai vai trò. Phân loại `RefreshOutcome`
  (D-045) và mutex (D-104) không đổi.

## D-050 – Lỗi đường truyền của `emitWithAck` dùng mã `UNAVAILABLE` (T09)
- Bối cảnh: T09 ban đầu ghi hết giờ ack là `INTERNAL`/`ACK_TIMEOUT` và chưa nói lỗi khi gọi lúc
  chưa kết nối có dạng gì. `INTERNAL` là mã server dùng cho lỗi của chính nó; dùng chung thì UI
  không phân biệt được "server hỏng" với "mạng chưa thông, thử lại được".
- Lựa chọn: thêm `'UNAVAILABLE'` vào cuối `ERROR_CODES` (chỉ thêm, không đổi mã cũ). Server không
  trả mã này; chỉ realtime-client tạo ra:
  - gọi khi không ở trạng thái `connected` → `{ ok: false, error: { code: 'UNAVAILABLE', message: 'NOT_CONNECTED' } }`,
    trả ngay, không xếp hàng trong buffer của Socket.IO;
  - hết `ackTimeoutMs` → `{ ok: false, error: { code: 'UNAVAILABLE', message: 'ACK_TIMEOUT' } }`.
  Cả hai đều resolve, không reject, để caller xử lý mọi kết quả qua một nhánh `ok`.
- `onStatusChange` chỉ gọi khi status hoặc attempt đổi, không gọi ngay lúc đăng ký; nơi dùng đọc
  trạng thái ban đầu qua getter `status`.
- Hệ quả: `apiErrorBodySchema` nhận thêm `UNAVAILABLE`; không có `switch` vét cạn nào trên
  `ErrorCode` ở app nên không phải sửa chỗ khác. Hết giờ ack không có nghĩa server chưa xử lý
  (ack có thể chỉ bị chậm): caller gửi lại phải idempotent (chat dùng `clientId`).
- Bổ sung sau review T09 (vòng 2):
  - `emit()` (sự kiện không ack) khi không ở trạng thái `connected` thì **bỏ tin**, không xếp
    hàng trong buffer của Socket.IO: sau khi kết nối lại server không nhận tin cũ, kể cả khi
    kết nối lại bằng token khác (người dùng khác).
  - `ACK_TIMEOUT` nghĩa là **không nhận được ack**: hết `ackTimeoutMs`, hoặc mất kết nối giữa
    chừng (resolve ngay khi socket ngắt, không chờ hết giờ). Kết quả phía server chưa biết.
  - Giới hạn đã biết, áp dụng cho cả `emit()` lẫn `emitWithAck`: khi ping quá hạn mà socket
    chưa kịp báo ngắt (ví dụ máy vừa thức dậy), `socket.connected` vẫn `true` nên client không
    bỏ tin, nhưng Socket.IO 4.8.4 thấy ping đã quá hạn và đưa tin vào `sendBuffer` thay vì gửi.
    `emit()` không biết tin có tới server hay không; `emitWithAck` có thể nằm chờ tới hết
    `ackTimeoutMs` mới trả `ACK_TIMEOUT`.
  - `disconnect()` xoá `sendBuffer`: tin đang chờ trong buffer (trường hợp trên) không bị gửi bù
    dưới phiên sau, kể cả khi `connect()` sau đó dùng token của người dùng khác (X5). Lời gọi
    `emitWithAck` có tin bị xoá vẫn resolve `ACK_TIMEOUT` khi hết giờ.
  - Lỗi handshake không phải `UNAUTHORIZED` (server từ chối vì lý do khác) → status `offline`,
    client không tự thử lại; app gọi `connect()` để thử lại.
- Bổ sung sau review T09 (vòng 3):
  - **Mọi đường dừng đều xoá `sendBuffer`**: cả `disconnect()` lẫn lúc refresh thất bại
    (`onAuthFailed()`, `offline`). Sau `onAuthFailed` app thường đăng xuất rồi đăng nhập người
    dùng khác và gọi `connect()`; tin nằm trong buffer lúc ping quá hạn (giới hạn ở trên) không
    được gửi bù dưới token mới (R17, N20). Xoá **trước** khi báo status và gọi `onAuthFailed()`,
    vì app có thể gọi `connect()` ngay trong các callback đó.
  - `disconnect()` ngắt socket trước rồi mới xoá `sendBuffer`; `emitWithAck` có tin còn nằm trong
    buffer lúc ngắt sẽ trả `ACK_TIMEOUT` khi hết giờ chờ, không trả ngay.

## D-051 – Chính sách refresh của realtime-client

1. Một promise refresh dùng chung: mọi yêu cầu refresh trong lúc đang chờ đều dùng lại promise đó.
2. Bộ đếm lỗi auth liên tiếp: cộng 1 mỗi lần bắt đầu một lượt refresh mới. Chạm 2 → `onAuthFailed()`, `offline`, không refresh nữa.
3. Đặt bộ đếm về 0 khi:
   * kết nối giữ ổn định ít nhất `stableConnectionMs` (mặc định 5.000 ms, cấu hình được để test);
   * gặp `connect_error` không phải `UNAUTHORIZED` (lỗi mạng chứng tỏ lần trước không phải lỗi auth);
   * người dùng gọi `connect()` khi đang `idle` hoặc `offline`.
4. Huỷ hẹn giờ "ổn định" khi mất kết nối.
5. Lời từ chối không thuộc lượt mới thì không được cộng bộ đếm:
   * (a) đến trong lúc đang có lượt refresh chờ → dùng chung promise đó;
   * (b) của handshake đã đọc token trước lần refresh thành công gần nhất → không refresh thêm, chỉ kết nối lại bằng token hiện tại.

Hệ quả: token hết hạn mỗi 15 phút vẫn refresh bình thường; server ngắt ngay sau khi nhận kết nối thì lần thứ hai dừng lại (không còn bão refresh); rớt mạng xen giữa không làm logout oan.

Bổ sung (T10), không đổi mục 1–5:

6. `refreshToken` trả `Promise<boolean | 'unavailable'>`. `'unavailable'` nghĩa là refresh không có câu trả lời dùng được (lỗi mạng, 5xx; cùng nghĩa với `unavailable` của D-045):
   * status `offline`, **không** gọi `onAuthFailed()`;
   * lượt refresh đó **không** tính vào bộ đếm lỗi auth (không cộng; lượt kế tiếp được tính như chưa có lượt này);
   * không phải đường dừng: không gọi `stop()`, giữ `lastSeq` (lần kết nối sau vẫn chạy `sync:since`);
   * thử lại khi trình duyệt báo `online` hoặc app gọi `connect()`. Lặp lại bao nhiêu lần cũng không dẫn tới `onAuthFailed()`;
   * `false` hoặc `refreshToken()` ném lỗi giữ nghĩa cũ: phiên hết → `onAuthFailed()`.
   Hệ quả: lỗi mạng ngay trong lần refresh cũng không làm logout oan.

## D-052 – realtime-client T10: một đường nhận tin, sync, mất mạng
- Một đường cho mọi tin server → client: nhận → bỏ trùng theo `seq` → giữ lại nếu `sync:since`
  đang chờ → batcher → xả: gọi handler `on()` từng tin rồi `onBatch()` cả lô. `on` và `onBatch`
  luôn thấy cùng thứ tự; `on` cũng bị trễ tối đa một cửa sổ batch (`chat:*` xả ngay).
- `lastSeq` chỉ tăng khi tin đi vào batcher, **không** tăng khi tin đang bị giữ: sync bị ngắt giữa
  chừng thì lần sync sau vẫn xin từ mốc cũ, không bỏ sót.
- Kết quả sync gộp với tin đang giữ, sắp theo `seq`, bỏ trùng. Tin tức thời (D-027) tới trong lúc
  sync không bị bỏ nhầm vì `seq` nhỏ hơn sự kiện cuối của sync.
- Ack sync lỗi (`ok: false`, hoặc `ACK_TIMEOUT` khi vẫn kết nối) → `onResyncRequired` rồi xả tin
  đang giữ. Mất kết nối giữa chừng → không gọi gì, giữ tin tới lần sync sau.
- Mọi đường dừng (`stop()`: `disconnect()` và refresh thất bại) đặt `lastSeq` về 0, bỏ tin trong
  batch và tin đang giữ; lần kết nối sau coi là lần đầu (không `sync:since`). Phiên sau, có thể của
  người dùng khác, không nhận tin còn sót của phiên trước (cùng tinh thần D-050 vòng 3).
- `offline` của trình duyệt và `simulateOffline()` đóng socket nhưng **không** gọi `stop()`: giữ
  `lastSeq`, handler `on()`, bộ đếm lỗi auth. `online` chỉ kết nối lại khi `offline` do trình
  duyệt hoặc do refresh `'unavailable'` (D-051 mục 6), không kết nối lại sau `disconnect()` hay
  `onAuthFailed()`.
- Khi `online` tới (hoặc app gọi `connect()`), client kết nối bằng token **hiện có** (`getToken()`),
  không refresh trước; chỉ refresh khi server từ chối (`UNAUTHORIZED` ở handshake hoặc
  `io server disconnect`). Refresh đã thành công lúc còn offline → handshake mang token mới, không
  refresh thêm; refresh trước đó `'unavailable'` → handshake token cũ bị từ chối → refresh.
- Tab hiện lại sau khi ẩn **hơn** 30 000 ms (`VISIBILITY_SYNC_AFTER_MS`, hằng của package) và đang
  `connected` → `sync:since`; đang có sync chờ thì không gửi thêm.
- `simulateOffline(ms)` trả `boolean`: `true` nếu đã bắt đầu, `false` nếu không làm gì (tắt vì
  `NODE_ENV === 'production'` mà không có `enableDemoTools`, hoặc chưa `connected`).
- Bổ sung sau review T10 (vòng 2):
  - `online` tới khi lượt refresh còn chờ → **không** mở handshake, chỉ báo `connecting`; kết quả
    refresh quyết định (`true` → một handshake bằng token mới; `'unavailable'` → `offline`, chờ
    `online`; `false` → `onAuthFailed()`). Lý do: token hiện có lúc đó là token cũ; handshake bằng
    nó tạo CONNECT thứ hai và lời từ chối tới muộn bị tính là lượt refresh mới → `onAuthFailed` oan
    (lỗi #1). Báo `connecting` (không giữ `offline`) vì mạng đã có và client đang tự đi tiếp; không
    kẹt ở đó vì mọi kết quả refresh đều đổi status.
  - `failAuth()` ngắt hẳn socket (`socket.disconnect()`, trước `stop()`) rồi mới báo `offline` và
    gọi `onAuthFailed()`: handshake còn mở không được làm client sống lại dưới phiên đã hết.
  - Lỗi của code app trên đường refresh tới `onListenerError`, không thành unhandled rejection hay
    lỗi đi ngược vào handler của socket: `refreshToken()` reject hoặc ném đồng bộ → báo lỗi rồi coi
    như `false` (D-051, như T09; không đổi thành `'unavailable'`, phân loại lỗi mạng là việc lớp
    bọc ở app); `onAuthFailed()` ném lỗi → báo lỗi, client vẫn đã dừng (`offline`), `connect()` sau
    đó vẫn chạy.
  - Còn mở, chưa làm: `online` khi đang `reconnecting` (Manager chờ backoff, không có refresh chờ)
    chưa đặt lại backoff; trình duyệt thường đã báo `offline` trước nên hiếm gặp.

## D-053 – Admin T11: realtime vào Redux, một lần ghi cache cho mỗi lô
- Luồng: `RealtimeClient.onBatch` → `socket/eventsReceived(events)` → listener vá cache RTK Query.
  Client tạo **lười** ở `socket/connect` đầu tiên, trong closure của `createSocketMiddleware()` (mỗi
  store một client; SSR và store thừa do StrictMode tạo không mở socket). Callback của client đăng
  ký một lần lúc tạo. `socket/connect` / `socket/disconnect` tự dispatch khi `auth.status` vào / rời
  `authenticated`.
- `refreshToken` dùng refresher có mutex của T07: `admin` → `tokenRefreshed`, `true`; `rejected` →
  `false`; `unavailable` → `'unavailable'` (D-045, D-051 mục 6). `onAuthFailed` → thunk `logout()`
  (thu hồi refresh token, đúng cả ca D-051 mục 2). Hai callback này bọc `try/catch`, lỗi tới
  `onListenerError`; `refreshToken` lỗi trả `false` (nghĩa D-051). Cờ `NEXT_PUBLIC_DEMO_TOOLS=true`
  → `enableDemoTools`.
- **Một lần ghi cache cho mỗi lô:** listener tính data mới của mọi entry `getOrders`/`getOrder` bị
  ảnh hưởng (`createNextState`, áp cả lô theo thứ tự) rồi ghi bằng **một**
  `upsertQueryEntries(entries, { keepRequestState: true, keepUnusedDataTimer: true })`.
  `keepRequestState` chỉ đổi `data`, fetch đang chạy vẫn hạ cánh. Không dùng `updateQueryData`
  (một action mỗi entry) và `batch` của react-redux 9 (no-op, không giảm số lần store báo
  subscriber). Số đếm banner và highlight tính trong reducer của chính `eventsReceived`, nên mỗi lô
  có tối đa 2 lần commit.
- **Banner đếm theo bảng đang xem** (khác cách đọc sát chữ "mỗi cache" của T11.md): màn Orders báo
  bộ lọc đang hiện (`ordersViewChanged`, `null` khi rời màn); đơn mới mà bảng đó không hiện được
  (`acceptsNewOrder`) → `newOrdersPending + 1`. Đếm theo từng cache thì cache trang khác còn giữ 60
  giây sẽ làm hiện banner trên trang 1, và nhiều cache đếm trùng. Về trang 1 không lọc (cỡ trang
  bất kỳ) → về 0. "Xem": trang 1, bỏ lọc, sort `createdAt:desc`, giữ `pageSize` và Drawer, tải lại
  đúng bảng đó (`forceRefetch`).
- Chèn đơn mới khi bảng là trang 1, sort mới nhất, bộ lọc trạng thái/ngày (ngày VN, D-102) khớp.
  **Có `q` → coi là không khớp:** server tìm `q` theo `nameSearch` đã chuẩn hoá (D-024) và theo
  mã; chép lại cách so đó ở client dễ lệch, nên báo bằng banner thay vì chèn có thể sai. Đơn đã có
  trong trang không chèn lại. `order:updated` chỉ nhận `version` lớn hơn (chặt); đơn không còn khớp
  bộ lọc trạng thái giữ nguyên chỗ, làm mờ.
- **Tên khách:** dòng mới lấy `customerName` từ chính payload `order:created` (D-108 đổi payload
  thành `OrderListItem`), qua một hàm duy nhất `orderRowFromCreated`. Không tra tên trong cache.
  `order:updated` và response/ack cập nhật trạng thái vẫn là `Order`: luôn **gộp** trường của
  `Order` vào bản cache (`mergeOrderFields`), giữ `customerName` của dòng và `customer` của chi tiết.
- **Resync invalidate cả type `Order`** (khác T11.md ghi `{ type: 'Order', id: 'LIST' }`), cùng
  `Kpi`, `Product`, `Conversation`, `Message`: Drawer đang mở (`getOrder`) cũng có thể đã lỡ
  `order:updated`.
- Lệch nhỏ khác: slice `connection` có `lastConnectedAt` (theo T11.md), không có `lastSeq` (SPEC);
  badge thêm `connecting` (vàng "Đang kết nối…"), `idle` thì ẩn; banner dùng `role="status"` thay
  `alert` để burst không đọc to liên tục (D-125 bỏ hẳn: banner không còn là live region); highlight 2 giây bằng một hẹn giờ tới mốc hết hạn sớm
  nhất, CSS transition tắt khi `prefers-reduced-motion`. Chưa có `socket/emit` (không ack); T15
  thêm khi cần.
- Rủi ro đã biết: fetch danh sách bắt đầu **trước** khi đơn được tạo mà hạ cánh **sau** lần chèn
  sẽ ghi đè, đơn đó chỉ hiện ở lần tải sau (ví dụ ngay sau khi bấm "Xem").

## D-054 – Admin T12: đổi trạng thái optimistic, hoàn tác theo id
- **Đường truyền:** `updateOrderStatus` gửi `order:updateStatus` qua socket (thunk `emitAck`,
  `RealtimePort.emitWithAck` generic theo sự kiện nên ack có kiểu `AckResult<Order>`). Client trả
  `UNAVAILABLE`/`NOT_CONNECTED` (tin **chưa** gửi, D-050) → rơi về `PATCH /orders/:id/status` của
  T08. Dựa vào câu trả lời của chính client chứ không đọc `connection.status` của slice, vì slice
  có thể trễ một nhịp so với socket. `UNAVAILABLE`/`ACK_TIMEOUT` **không** gửi lại: server có thể
  đã xử lý. Bulk vẫn là `POST /orders/bulk-status` (một request, server chạy tuần tự, có kết quả
  từng đơn; socket không có sự kiện bulk), optimistic từng đơn.
- **Vá ngay:** `onQueryStarted` vá chi tiết `getOrder` và mọi trang `getOrders` đang cache có đơn
  **đúng version người dùng đã thấy**: trạng thái mới, `version + 1` tạm, cờ `saving: true`
  (spinner `aria-label="Đang cập nhật"` cạnh Tag, mọi nút đổi trạng thái của đơn disable). Task gọi
  cờ này là `pending`; đổi tên thành `saving` để không nhầm với trạng thái đơn `'pending'`. Kiểu
  cache là `OrderRow`/`OrderDetailView` (`& { saving?: true }`), khai báo ở `features/orders`.
- **Ack và `order:updated` chỉ áp một lần:** server luôn tăng version đúng 1 (D-023), nên version
  tạm bằng version thật. Listener T11 chỉ nhận `version >` bản cache: sự kiện của chính lần đổi tới
  trước ack bị bỏ (cache không đổi, Tag không render lại); ack sau đó gộp đơn thật
  (`mergeOrderFields`, guard `>=`, giữ `customerName`/`customer`) và bỏ `saving`; sự kiện tới sau
  ack cũng bị bỏ. Ack có version cũ hơn cache (đã có bản mới hơn qua realtime) → không gộp, vẫn bỏ
  `saving`.
- **Hoàn tác theo id, có guard version, không dùng `patchResult.undo()`** (lệch chữ của T12.md):
  `inversePatches` của RTK trỏ theo **chỉ số mảng** (`['items', 3, 'status']`); listener chèn
  `order:created` vào đầu trang trong lúc chờ thì `undo()` hoàn tác nhầm dòng, và `undo()` ghi đè
  cả bản mới hơn tới qua realtime. `undo({ ifUnchanged: true })` (RTK 2.16) lại bỏ qua **cả entry**
  khi entry có bất kỳ thay đổi nào (một đơn khác cùng trang vừa đổi) và để lại trạng thái sai. Cách
  làm: trong các entry đã vá (handle giữ `patchResults` chỉ để biết entry nào), tìm đơn theo id;
  còn `saving` và `version === v + 1` → trả trạng thái và version cũ; ngược lại (bản mới hơn,
  refetch) → giữ nguyên, chỉ bỏ `saving`.
- **Lỗi:** mọi lỗi hoàn tác trước.
  - `CONFLICT` (một quy tắc cho đơn lẻ, bulk, socket, REST): có `details.current` hợp lệ
    (`orderSchema`) → ghi ngay, cùng tick đồng bộ, sau hoàn tác; thiếu/sai → `reloadOrder(id)`.
    Cảnh báo "Đơn SPxxxx vừa được cập nhật bởi người khác. Đã tải trạng thái mới nhất."
  - `INVALID_TRANSITION` và lỗi khác → `message.error` (thông điệp của server nếu có).
  - Hết giờ ack → `reloadOrder(id)` và "Không có phản hồi, vui lòng thử lại". Lý do tải lại: nếu
    server đã đổi và `order:updated` cùng version đã tới trước (bị bỏ vì trùng version tạm), hoàn
    tác sẽ để lại trạng thái cũ; sự kiện tới **sau** hoàn tác thì listener tự sửa (v+1 > v).
    `reloadOrder` lỗi thì nuốt lỗi (không có thông báo thứ hai).
  - Lỗi của ack đổi thành lỗi RTK Query `{ status: 'CUSTOM_ERROR', error: code, data: { error } }`,
    cùng body với REST, nên UI phân nhánh theo `code` mà không cần biết lỗi đến từ đâu.
- **Không invalidate `Order/LIST` sau khi đổi thành công** (thay phần đó của D-048), cả đơn lẻ lẫn
  bulk: dòng giữ nguyên chỗ (làm mờ nếu không còn khớp bộ lọc), giống khi đổi qua realtime (D-053);
  không refetch cả bảng mỗi lần bấm; và refetch do đơn A xong không ghi đè bản optimistic của đơn
  B đang chờ (B sẽ nhảy về trạng thái cũ rồi đổi lại).
- Rủi ro còn lại: refetch (resync, đổi trang) hạ cánh trong lúc chờ thay data và mất bản optimistic
  của đơn đó tới khi ack về; người khác đổi lên đúng v+1 trong lúc chờ thì sự kiện của họ bị bỏ,
  nhưng ack của mình chắc chắn là `CONFLICT` kèm bản hiện tại nên không mất dữ liệu.
- Rủi ro đã biết: Drawer mở khi bulk đang chờ thì không có cờ `saving` (entry `getOrder` tải sau
  khi bulk bắt đầu); server chặn bằng CONFLICT, cảnh báo hiện là "người khác cập nhật".

## D-055 – Admin T13: Overview (recharts, KPI theo tick, feed từ cache `getOrders`, panel sắp hết)
- **Biểu đồ: recharts 3.11.3** (pin chính xác), không dùng `@ant-design/charts` 2.6.7. So sánh lúc
  chọn (12/2026): bundlephobia min+gz 177,5 KB so với 546 KB; recharts phụ thuộc RTK 2 /
  react-redux 9 / immer 11 trùng bản app đang cài (pnpm dùng lại, không thêm bản thứ hai); peer
  `react-is` tự cài đúng 19.3.1 nên không thêm dependency trực tiếp. recharts vẽ SVG: màu lấy từ
  `theme.useToken()` nên tự đổi sáng/tối, test chạy được trong jsdom; `@ant-design/charts` vẽ canvas
  (G2 5) và kéo theo cả G6 của `@ant-design/graphs`. Biểu đồ tải bằng `next/dynamic` (`ssr: false`,
  Skeleton cao cố định): recharts nằm trong chunk riêng (~378 KB chưa nén), First Load của `/admin`
  chỉ thêm phần loader (~1 KB chưa nén / ~1,6 KB gzip, đo bằng `route-bundle-stats.json` của
  `next build` khi bỏ và khi có import động). Tắt animation của cột: điểm giờ hiện tại đổi mỗi tick.
- **`kpi:tick` không có `deltaPct`** (payload `KpiSnapshot`). Listener ghi đè 4 số và `at` của
  `getKpiToday`, giữ `deltaPct` của REST; khi `at` của tick sang **giờ VN mới** so với `at` đang
  cache thì invalidate `{ Kpi, 'TODAY' }` để lấy lại `deltaPct`. Mốc là thời gian server (`at`),
  không phải đồng hồ client. Hệ quả: `%` so với hôm qua cũ tối đa khoảng 1 giờ. Tick có `at` cũ hơn
  cache (REST hạ cánh sau tick) bị bỏ. Chưa có cache thì bỏ qua (REST sắp tới đã có số mới).
- **Series từ tick:** tick là tổng **cả ngày**. Điểm giờ của tick = tổng ngày − tổng các điểm trước
  đó cùng ngày VN (cửa sổ 24 điểm luôn chứa mọi giờ của hôm nay). Không cộng dồn chênh lệch giữa hai
  tick nên lỡ tick không làm lệch số, qua 0 giờ tự đúng. Tick ở giờ kế tiếp → bỏ điểm cũ nhất, thêm
  điểm mới (vẫn 24); cách hơn 1 giờ (tab ngủ, offline lâu) → không bịa giờ thiếu, invalidate
  `{ Kpi, 'SERIES' }`; tick của giờ trước → bỏ. Giờ VN tính bằng số học (+07:00, không có DST, D-102).
- **Đơn bị huỷ:** `order:updated` có `status === 'cancelled'` → trừ `total` và 1 đơn khỏi điểm của
  giờ **tạo đơn** nếu giờ đó còn trong cửa sổ; áp theo thứ tự seq trong lô, chung với tick, chặn ≥ 0.
  Nhờ vậy tick sau không dồn phần trừ vào giờ hiện tại. `cancelled` là trạng thái cuối và
  realtime-client bỏ sự kiện trùng theo seq. Rủi ro còn lại: response `/kpi/series` được tính
  **sau** khi đơn đã huỷ mà lô chứa sự kiện huỷ đó tới **sau** response → trừ hai lần (điểm thấp
  hơn thật, chặn ở 0; đúng lại khi tải lại series). Đơn tạo sát cuối giờ mà tick kế tiếp đã sang
  giờ mới thì bị tính vào giờ mới (lệch một cột, tổng ngày vẫn đúng).
- Mỗi lô: một `upsertQueryEntries` cho mọi entry KPI (như D-053), cộng một `invalidateTags` khi cần
  tải lại. Listener riêng trong `features/kpi`, `store/index.ts` chỉ thêm dòng đăng ký.
- **`recentOrders` không phải slice** (khác chữ "slice nhỏ" của T13.md): live feed đọc entry
  `getOrders({ ...DEFAULT_ORDER_FILTERS, pageSize: 10 })`. Listener orders của T11 đã chèn đơn mới
  vào đầu entry này, cắt còn `pageSize`, bỏ trùng và gộp `order:updated` theo `version`, nên không
  cần state hay listener thứ hai cho cùng dữ liệu. Highlight 2 giây dùng lại `newOrders.highlightUntil`
  (D-053). Rủi ro kế thừa D-053: fetch đầu đang bay mà có đơn mới thì đơn đó hiện ở lần tải sau.
- **Feed là `<ol>` có ngữ nghĩa** (Typography + CSS module với biến token AntD), không dùng `List`:
  antd 6.7 đánh dấu `List` deprecated (dev warning, gợi ý `Listy`), còn `Listy` nhắm danh sách
  ảo hoá dài và không có `ul/li`. Mỗi dòng là `next/link` tới `/admin/orders?order=<id>` (mở Drawer,
  D-046). Test kiểm `href`: trong jsdom `next/link` không có router của App Router nên rơi về điều
  hướng tài liệu (jsdom không hỗ trợ).
- **Thẻ KPI:** `useCountUp` chạy ≤ 400 ms theo rAF (ease-out), bật "giảm chuyển động" thì hiện ngay;
  số đang chạy `aria-hidden`, số cuối nằm trong text ẩn cho trình đọc màn hình. `%` so với hôm qua
  luôn có dấu (`+`, `−` U+2212) và mũi tên; màu dùng `green8`/`red7` ở theme sáng và
  `colorSuccessTextHover`/`colorErrorTextHover` ở theme tối vì `colorSuccess`/`colorError` của theme
  sáng chỉ đạt 2,3:1 và 3,3:1 trên nền trắng (cần 4,5:1 cho chữ nhỏ). `null` → "Chưa có số liệu hôm
  qua để so sánh".
- Lưới: `xs=24 md=12 xl=6` cho KPI (4/2/1 cột); dùng `xl` thay `lg` vì Sider 200 px làm 4 thẻ quá
  chật ở 992 px. Mỗi khối tự tải, tự hiện Skeleton và lỗi + "Thử lại" của riêng nó.
- **Panel "Sắp hết hàng" không có endpoint hay listener riêng** (khác `getLowStockProducts` và các
  dòng invalidate `Product` của T13.md): dùng `useGetProductsQuery({ lowStock: true })` của T14
  (D-056) với args là hằng số cấp module (cache key ổn định). Listener inventory của T14 đã trừ
  `stock` theo `order:created` ngay trong entry này và chỉ invalidate `{ Product, 'LOW_STOCK' }` khi
  tập sắp hết có thể đổi (`inventory:low` của sản phẩm chưa có, `product:updated`, sửa ngưỡng), nên
  Overview không bao giờ tải danh sách đầy đủ và không invalidate `LIST` của màn Inventory. Panel lọc
  lại bằng `isLowStock` để sản phẩm vừa nạp kho biến mất ngay, không chờ tải lại; thứ tự là của
  server. Mỗi dòng: tên, `stock/ngưỡng` (tabular-nums), `Progress` đỏ theo `stock / ngưỡng` (không
  dùng thang 3 × ngưỡng của `StockProgress`: mọi dòng ở đây đều dưới ngưỡng nên thang đó dồn hết vào
  một phần ba đầu thanh); `aria-label` "Tồn kho X, ngưỡng Y" như Inventory. "Xem tất cả" →
  `/admin/inventory?view=low` (tab "Sắp hết"). Bố cục từ `xl`: biểu đồ và panel xếp dọc ở cột trái
  (16/24), feed ở cột phải.

## D-056 – Admin T14: Inventory, tồn kho chỉ đổi theo luồng socket
- **Một nguồn dữ liệu sản phẩm:** `getProducts(args)` trong `features/inventory/productsApi.ts`.
  `{}` (màn Inventory) provide `{ Product, 'LIST' }`; `{ lowStock: true }` (panel Overview của T13)
  provide `{ Product, 'LOW_STOCK' }`; không gắn tag theo id. Không invalidate `LIST` khi có sự kiện
  hay mutation; chỉ invalidate `LOW_STOCK` khi tập sản phẩm sắp hết có thể đổi và khi sửa ngưỡng
  thành công. Resync vẫn invalidate cả type `Product` (D-053). T13 dùng `useGetProductsQuery` và
  `isLowStock` (`stock < lowStockThreshold`, cùng điều kiện với server; ngưỡng 0 không bao giờ sắp
  hết), không có endpoint hay listener sản phẩm riêng.
- **Listener riêng của feature** (`features/inventory/inventoryListeners.ts`, `store/` chỉ thêm
  dòng đăng ký): áp cả lô theo thứ tự seq lên mọi entry `getProducts` (kể cả entry `lowStock`) rồi
  ghi **một** `upsertQueryEntries`. Quy tắc chung thay cho "tối đa 2 lần commit" của D-053: **mỗi
  listener của feature ghi cache tối đa một lần mỗi lô.**
  - `order:created`: trừ `qty` từng dòng hàng, kẹp ở 0.
  - `product:updated`: thay cả sản phẩm (giá trị tuyệt đối, D-040).
  - `inventory:low`: ghi đè `stock` và ngưỡng bằng giá trị server vừa tính (tự sửa lệch nếu có).
  - Entry `lowStock` không tự chèn/bỏ dòng; khi tập có thể đổi (`inventory:low` của sản phẩm chưa
    có, `product:updated` đổi trạng thái sắp hết, entry còn đang tải lần đầu) thì invalidate
    `LOW_STOCK` để server trả đúng tập và thứ tự. Vượt ngưỡng do đơn hàng luôn kèm `inventory:low`
    (D-037), nên không cần tự phát hiện.
- **Chống trừ hai lần:** `stock` chỉ đổi qua GET đầy đủ, `order:created` (trừ) và
  `product:updated`/`inventory:low` (ghi đè). Response của `PATCH /products/:id` **không** ghi
  `stock` (REST không có thứ tự so với luồng socket); tồn kho mới đến qua `product:updated` của chính
  lần sửa đó. Server không phát `product:updated` khi tạo đơn, và nạp kho chạy tuần tự với tạo đơn
  (D-038), nên ghi đè rồi trừ tiếp luôn đúng thứ tự.
- **Rủi ro chấp nhận** (`Product` không có `version`, `ProductsResponse` không có seq):
  1. PATCH ngưỡng chen với tạo đơn: server đọc lại sản phẩm trước khi đơn commit nhưng phát sau
     `order:created` → cache cao hơn đúng `qty`; đọc sau commit nhưng phát trước → trừ hai lần.
     Cửa sổ bằng một lệnh đọc DB.
  2. GET (mount, resync) chen với lô 250 ms: đơn commit trước khi GET đọc nhưng lô tới sau khi GET
     hạ cánh → trừ hai lần; lô tới khi entry chưa có data → bị bỏ, thiếu một lần trừ (cùng loại với
     rủi ro cuối của D-053).

  Giảm thiểu: refetch tối thiểu (tab lọc ở client, không invalidate `LIST`), kẹp 0, `inventory:low`
  /`product:updated`/resync sửa lại. Mỗi lần lệch ±qty của một đơn (1–3). **Hướng sửa triệt để**
  (đổi hợp đồng, chưa làm): trả `seq` hiện tại (watermark) trong `ProductsResponse` để client bỏ
  `order:created` có seq ≤ watermark và áp lại sự kiện đến trong lúc tải; hoặc thêm `version` cho
  `Product` và chỉ nhận bản mới hơn như `Order`.
- **Sửa ngưỡng lạc quan:** đặt ngưỡng mới trong mọi entry ngay; lỗi → hoàn tác **có điều kiện**
  từng entry (chỉ khi còn giữ giá trị lạc quan), không dùng `patchResult.undo()` vì một
  `product:updated` đến trong lúc chờ sẽ bị ghi đè; báo bằng `message.error`.
- **Ô ngưỡng:** nút (Tab, Enter/Space, click) → `InputNumber`; Enter lưu, Esc huỷ (trả focus về nút),
  mất focus lưu. Kiểm bằng chính `updateProductSchema` của shared-types. Không truyền
  `min`/`max`/`precision` vì rc-input-number tự kẹp/làm tròn khi Enter/blur (1500 → 1000, 2.5 → 3)
  trước khi gọi `onPressEnter`; ô đọc chữ thật, sai thì báo lỗi (`aria-invalid` + dòng hướng dẫn),
  blur khi sai thì huỷ. Enter bị `preventDefault` để không "bấm" luôn nút vừa nhận lại focus.
- **Giao diện:** `Progress` = stock / (3 × ngưỡng), đỏ khi sắp hết, số hiện là tồn kho thật,
  `aria-label` "Tồn kho X, ngưỡng Y"; ngưỡng 0 → thanh đầy màu trung tính. Giữ thứ tự server, không
  tự sắp lại khi realtime (dòng không nhảy dưới con trỏ hay ô đang sửa). Tab "Tất cả / Sắp hết" và ô
  tìm (tên/SKU, bỏ dấu) lọc ở client trên một cache; tab nằm trên URL `?view=low`, đổi bằng
  `replaceState`, giữ tham số khác (như D-046); ô tìm là state cục bộ.
- **`inventory:low` → thông báo** chỉ khi đang ở trang (listener gắn theo vòng đời trang bằng
  `addListener`), tối đa một thông báo mỗi lô, cùng `key` nên lô sau thay lô trước (burst không
  chồng thông báo); nhiều sản phẩm trong một lô → "N sản phẩm vừa xuống dưới ngưỡng".

## D-057 – Admin T15: Inbox chat (infinite query, outbox ngoài cache, đã đọc theo trang hiện)
- **Lịch sử tin = `build.infiniteQuery` với "trang sau" là tin CŨ hơn:** `getMessages(conversationId)`,
  `initialPageParam: null`, `getNextPageParam = hasMore ? items[0].id : undefined`, `pages[0]` là
  trang mới nhất, không `maxPages`. Lý do: khi refetch (invalidate, resync D-053) RTK 2.16 tải lại
  từ `pageParams[0]` rồi đi tiếp bằng `getNextPageParam` trên dữ liệu mới, nên trang đầu phải là
  trang mới nhất; nếu tin cũ là "previous page" thì sau refetch chỉ còn trang cũ nhất. Tin realtime
  chèn có thứ tự vào `pages[0]`, khớp `id` rồi `clientId` (không bao giờ tạo bản trùng).
- **Request đang bay ghi đè cả `data`:** `fetchNextPage`/refetch ghi `InfiniteData` chụp lúc bắt đầu,
  nên tin chèn trong lúc chờ sẽ mất. Listener toàn cục giữ lại sự kiện chat của entry đang `pending`
  và áp lại khi request đó hạ cánh (fulfilled/rejected); `insertMessage`/`markRead` lặp lại an toàn.
  Không dùng invalidate như bản kế hoạch: invalidate gây thêm một lần tải, tin chớp mất rồi hiện lại
  và làm lệch phần bù cuộn. `getConversations` thì ngược lại: hội thoại lạ hoặc danh sách đang tải
  lần đầu → invalidate `Conversation/LIST` (`unreadByAdmin += 1` không lặp lại an toàn được).
- **Outbox nằm trong `chatSlice`, không trong cache** (khác chữ của task: "tin optimistic trong
  cache"): tin đang gửi/lỗi là state của client, không phải dữ liệu server; refetch hay resync ghi
  đè cache không làm mất tin chưa gửi; `buildThread` ghép tin thật + outbox lúc render. `clientId`
  là UUID v4 (`crypto.randomUUID`, ngoài secure context thì dựng từ `getRandomValues`). Ack `ok` →
  `chat/messageAcked` (listener ghi tin vào cache như `chat:message`) rồi bỏ mục outbox;
  `chat:message` cùng `clientId` cũng xoá mục outbox (extraReducer), nên thứ tự ack/sự kiện nào cũng
  ra đúng một tin. Lỗi (server từ chối, `NOT_CONNECTED`, `ACK_TIMEOUT`) → `failed` chỉ khi mục còn
  (sự kiện tới trước rồi ack hết giờ thì giữ tin đã gửi). Không tự gửi lại; "Gửi lại" dùng **cùng**
  `clientId` (server trả tin đã có, D-020); "Xoá" bỏ mục lỗi.
- **`socket/emit`** (thêm vào `socket/`, không đổi `RealtimePort` hay realtime-client): action cho sự
  kiện không ack (`chat:typing`, `chat:read`); chưa có client hoặc chưa kết nối thì bỏ, không ném
  (D-050).
- **Hai lớp listener:** listener store toàn cục (`inboxListeners`) chỉ vá cache (`getConversations`,
  `getMessages`), tối đa một `upsertQueryEntries` mỗi lô (D-056) cộng tối đa một `invalidateTags`.
  Việc chỉ có nghĩa khi Inbox đang mở nằm trong `useInboxRealtime` (`addListener` theo vòng đời trang
  như `useInventoryLowNotice`): gửi `chat:read`, hẹn giờ "Khách đang gõ…" (`TYPING_TIMEOUT_MS`, mỗi
  `true` khởi động lại, tin của khách tắt ngay), `activeConversationId`. `activeConversationId`
  khác `null` **chỉ khi trang Inbox đang mở** (T16 dùng để không báo tin của hội thoại đang xem).
- **Đã đọc theo trang hiện:** `chatSlice.pageVisible` do `useInboxRealtime` đặt theo
  `visibilitychange` (listener không đọc `document`). Tin của khách tăng `unreadByAdmin` khi hội
  thoại không đang mở **hoặc** trang đang ẩn. Hội thoại đang mở + trang hiện + `unreadByAdmin > 0` →
  một `chat:read` và đặt 0 ngay trong cache; tab ẩn thì chờ tới lúc hiện lại.
- **Typing đi:** `true` tối đa mỗi 2 giây khi đang gõ (throttle cạnh đầu), `false` sau 3 giây không
  gõ, khi gửi, khi xoá hết, khi đổi hội thoại hoặc rời trang.
- **Nháp** theo hội thoại trong `chatSlice.drafts` (ghi mỗi lần gõ, rỗng thì xoá key); kiểm bằng
  chính `chatSendSchema` (trim rồi 1–1000), bộ đếm hiện từ 900 ký tự và tính sau trim; không dùng
  `maxLength` (cắt ngầm khi dán). Enter gửi, Shift+Enter xuống dòng, Enter khi `isComposing` (Telex/VNI
  đang ghép chữ) không gửi.
- **Cuộn:** vùng tin có `overflow-anchor: none`, tự bù `scrollTop += scrollHeight mới − cũ` khi tin
  cũ chèn lên đầu (trong `useLayoutEffect`, trước khi vẽ), tải trang cũ khi cách đỉnh < 120 px; bám
  đáy khi đang ở đáy (sai số 48 px) hoặc tin của chính admin; không ở đáy → nút "Có tin mới". Chỉ báo
  "Đang tải tin cũ hơn…" là lớp phủ ngoài vùng cuộn để hiện/ẩn không đẩy tin.
- **URL:** `?customer=<customerId>` (link "Chat với khách" của Drawer đơn, mỗi khách một hội thoại
  D-020). Theo D-046: chọn khi chưa mở → `pushState`; đổi hội thoại → `replaceState`; nút quay lại
  (dưới 992 px) → `router.back()` nếu đã `pushState` từ đúng URL nền, ngược lại `replaceState` bỏ
  tham số. Khách chưa có hội thoại → Empty "Khách này chưa có hội thoại nào" (không tạo hội thoại).
- **Breakpoint riêng của Inbox:** dưới 992 px một vùng (danh sách ↔ chat theo `data-pane`, có nút
  quay lại); từ 992 px danh sách 320 px + chat; từ 1280 px thêm cột tóm tắt 280 px. Media query
  `max-width: 991.98px` / `1279.98px`, khác 768 px của khung (D-109) vì ba cột cần chỗ hơn khung.
- **Cột tóm tắt:** `useGetOrdersQuery({ ...DEFAULT_ORDER_FILTERS, customerId, pageSize: 10 })`
  (bộ lọc thật D-111), lấy đơn đầu tiên, không lọc phía client; listener đơn của T11 tự chèn
  `order:created` của đúng khách (`acceptsNewOrder` so `customerId`) và cập nhật `order:updated`.
- **Khác:** chữ cái avatar là chữ đầu của **từ cuối** trong tên (tên riêng tiếng Việt); không
  `next/dynamic` (trang nhẹ, antd đã có trong bundle chung).
- **Đã biết, chấp nhận:**
  - `upsertQueryEntries` được RTK gộp thông báo (autoBatch), UI đổi ở frame sau; test chờ bằng
    `waitFor`.
  - Ack `ok` tới khi lịch sử đang tải lại: mục outbox bỏ ngay, tin thật hiện khi request hạ cánh
    (được phát lại), có thể chớp một nhịp.
  - Không phân trang danh sách hội thoại (server trả hết), không ảo hoá danh sách tin.
  - Mục outbox `failed` có thể còn khi tin thật tới qua REST (resync sau `ACK_TIMEOUT`);
    `buildThread` ẩn mục đó, có test.
  - Query tóm tắt đơn vẫn chạy khi cột bị ẩn dưới 1280 px (một request nhỏ mỗi lần mở hội thoại);
    không đọc breakpoint bằng JS (D-109).

## D-058 – Admin T16: Settings và chuông thông báo
- **Chế độ simulator nằm trong cache RTK Query**, không có slice riêng: `getSimulatorMode` (GET
  `/simulator/mode`) và `setSimulatorMode` (POST body đúng `{ mode }`). Mutation thành công thì
  upsert response vào entry GET. Sự kiện `simulator:mode` (cũng là đường nhận thay đổi từ tab Admin
  khác) chỉ upsert khi entry đã tồn tại: lấy sự kiện **cuối** của lô, một lần ghi. `resyncRequired`
  → refetch nếu đã có entry. Không thêm tag `Simulator` bằng `enhanceEndpoints` như kế hoạch: thêm
  tag làm kiểu `RootState` của selector lệch với store (lỗi TS); refetch thẳng bằng
  `initiate(undefined, { subscribe: false, forceRefetch: true })` cho kết quả tương đương.
- **Đếm ngược burst theo giờ server:** `burstEndsAt` là giờ server, đồng hồ máy demo có thể lệch.
  Độ lệch = `Date.parse(ts) − receivedAt`, **chỉ lấy từ `kpi:tick`** (sự kiện tạm thời, không phát
  lại, server gửi mỗi lần kết nối). Không lấy từ sự kiện có seq: `simulator:mode` được ghi event log
  (D-036) nên có thể phát lại với `ts` cũ hàng phút. Chỉ đổi khi mẫu mới lệch quá 1 giây (tránh
  render thừa). Chưa có mẫu → độ lệch 0. Mốc đã qua mà server chưa báo `normal` → "Đang kết thúc…".
- **Giả lập mất mạng:** action `socket/simulateOffline(ms)` gọi `client.simulateOffline(ms)` của
  realtime-client (API giữ nguyên); kết quả là action `simulateOfflineStarted { ms, endsAt }` hoặc
  `simulateOfflineRejected`. Nút disable khi đang giả lập và **chỉ bật lại khi client báo
  `connected` sau mốc kết thúc**, không theo hẹn giờ 10 giây. Client trả `false` → cảnh báo. Badge
  kết nối: `reconnecting` với `attempt = 0` (do giả lập) hiện "Đang kết nối lại…" thay vì "(lần 0)".
- **`demoToolsAvailable()`** = cờ `NEXT_PUBLIC_DEMO_TOOLS` **hoặc** `NODE_ENV !== 'production'`.
  Card "Công cụ demo" luôn hiện; khi `false` thì nút disable kèm ghi chú tên biến env. Card "Hiệu
  năng" (switch "Batch sự kiện", `socket/setBatchWindow` 250 ↔ 0) chỉ hiện khi `true`. Khác chữ của
  task ("chỉ khi có cờ demo"): ở dev/test không cần đặt cờ; bản production vẫn cần cờ. **T22A phải
  build với `NEXT_PUBLIC_DEMO_TOOLS=true`** (biến `NEXT_PUBLIC_*` được nhúng lúc build), nếu không bản
  demo trên mạng không giả lập mất mạng được.
- **Âm báo đơn mới:** tự tổng hợp bằng Web Audio (hai nốt sine 880/1320 Hz). Không có file âm thanh,
  không thêm `public/sounds`, không lo bản quyền bên thứ ba. **Mặc định tắt.** `AudioContext` tạo
  lười. Bị chặn autoplay (`suspended`) → thử `resume()` (luôn có `.catch`) và gắn listener
  `pointerdown`/`keydown` một lần để mở khoá; mọi lỗi bị nuốt, không unhandled rejection. Bật switch
  → phát thử ngay trong thao tác người dùng (mở khoá). Throttle **cạnh đầu 3 giây** theo
  `receivedAt`: đơn đầu kêu ngay, các đơn trong 3 giây sau im (burst 20 đơn/giây kêu một lần).
- **Lưu tuỳ chọn âm báo** ở key riêng `shoppulse.admin.sound` (JSON boolean), không gộp vào key UI
  của T07: test của `AdminShell` khẳng định đúng chuỗi `{"siderCollapsed":true}`, nên gộp sẽ phải
  sửa test ngoài phạm vi. Đọc sau mount (D-112), state ban đầu luôn tắt.
- **Thông báo (`notificationsSlice`)**: entity adapter, mới nhất trước, tối đa **50** (bỏ cái cũ
  nhất; cái cũ hơn tất cả thì không vào). Id: `inventory_low:<seq>`, `chat:<messageId>`; trùng id
  (phát lại sau resync) → bỏ. **Gộp theo chủ thể** (thêm trường `subject`, `count` so với kế hoạch):
  còn thông báo **chưa đọc** cùng sản phẩm/hội thoại → thay bằng bản mới (chat cộng `count`, hiện
  "(N tin)"), nên 10 `inventory:low` của một sản phẩm chỉ +1 trên chuông. Đã đọc thì tạo mục mới.
  `sessionEnded` xoá hết. **Không lưu qua F5**: thông báo là tín hiệu "trong lúc đang xem"; dữ liệu
  gốc (tồn kho, hội thoại chưa đọc) đã có ở màn tương ứng.
- **Nguồn:** `inventory:low` luôn tạo thông báo → `/admin/inventory?view=low`. `chat:message` của
  khách tạo thông báo **trừ khi** đúng hội thoại đang mở trong Inbox **và** trang đang hiện
  (`activeConversationId` + `pageVisible` của D-057) → `/admin/inbox?customer=<id>`. Mở hội thoại
  hoặc tab hiện lại → thông báo chat của hội thoại đó thành đã đọc. Tin admin gửi không báo.
- **Listener bất đồng bộ, kiểm phiên sau mỗi `await`:** tên sản phẩm/khách lấy từ cache; nếu có
  request đang bay thì chờ nó (tránh gọi trùng `/products` với listener Inventory), rồi mới gọi
  REST một lần (`subscribe: false`). Lỗi → chữ mặc định ("Sắp hết hàng", "Tin nhắn mới từ khách").
  Ghi nhận `auth.status` + `user.id` lúc bắt đầu; sau **mỗi** `await` chỉ dispatch khi vẫn
  `authenticated` với cùng `user.id` (đăng xuất, hoặc người khác đăng nhập trong lúc chờ → bỏ kết
  quả). Một `notificationsReceived` cho mỗi lô.
- **Chuông** (đã có chỗ trong `AdminShell` từ T07, không sửa `layout.tsx`): Popover click,
  `placement="bottom"` (AntD chỉ dịch ngang với top/bottom; `bottomRight` tràn mép trái ở 375 px),
  panel `min(360px, 100vw − 24px)` `border-box`, danh sách cuộn; mục là `<button>`, text thuần; Escape đóng và trả focus
  (antd 6.7 Popover không tự xử lý); click mục → đánh dấu đã đọc rồi `router.push` (đổi route, D-046).
  Nhãn nút đọc số chưa đọc ("Thông báo, 3 chưa đọc").
- **Mốc 2 kiểm ở chế độ `normal`:** mất mạng 10 giây trong burst dễ vượt buffer `sync:since` và đi
  đường resync (D-039), vẫn đúng nhưng không cho thấy đường bù sự kiện; số liệu ghi ở PR T16.

## D-101 – Service dùng chung cho REST và Socket.IO, publisher được inject
- Bối cảnh: đổi trạng thái đơn và gửi chat có thể đến từ REST, Socket.IO hoặc simulator.
- Lựa chọn: logic nghiệp vụ nằm trong service (`orders.service`, `chat.service`) nhận `prisma`
  và `publisher` qua tham số khởi tạo. T04 dùng `NoopPublisher`, T05 thay bằng publisher thật.
- Lý do: một nơi duy nhất thay đổi dữ liệu và phát sự kiện; test service không cần socket.

## D-102 – Thống kê theo múi giờ Asia/Ho_Chi_Minh
- Lựa chọn: "hôm nay", "theo giờ" tính theo giờ Việt Nam ở server; DB lưu UTC.
- Lý do: shop và người dùng ở Việt Nam; tránh lệch ngày khi server chạy ở múi giờ UTC.

## D-103 – Event log có seq + sync:since, seq khởi đầu bằng Date.now()
- Bối cảnh: client mất kết nối sẽ lỡ sự kiện.
- Lựa chọn: mọi sự kiện đi qua `publish()`, được gán `seq` tăng dần và lưu ring buffer
  1.000 bản ghi kèm danh sách room. Client gửi `sync:since { lastSeq }` khi kết nối lại;
  server chỉ trả sự kiện thuộc room của socket; lỡ quá xa hoặc server vừa khởi động lại
  → `resync: true` để client tải lại qua REST. `seq` khởi đầu = `Date.now()` để sau khi
  server khởi động lại vẫn lớn hơn mọi seq cũ.
- Lý do: đơn giản hơn lưu event vào DB, đủ cho 1 instance. Nhiều instance → cần
  Redis (adapter + stream) – ghi nhận, không làm.

## D-104 – Refresh token có mutex ở frontend
- Lựa chọn: nhiều request cùng nhận 401 chỉ kích hoạt **một** lần gọi `/auth/refresh`;
  các request khác chờ cùng promise rồi thử lại.
- Lý do: refresh token xoay vòng (D-009) – hai lần refresh song song sẽ khiến lần sau
  dùng token đã bị thu hồi và bị đăng xuất nhầm.
- Triển khai ở Admin (T07):
  - `createSessionRefresher()` giữ một promise `inFlight`: lời gọi đầu tạo request, các lời gọi
    tới trong lúc chờ nhận **cùng** promise; xong thì xoá để lần hết hạn sau refresh lại được.
    Mỗi store có một refresher (truyền qua `thunk.extraArgument`), không có biến toàn cục, nên
    SSR không chia sẻ trạng thái giữa các request và mỗi test có store riêng.
  - Bootstrap lúc khởi động và `baseQueryWithReauth` dùng chung refresher đó: StrictMode chạy
    effect hai lần, hoặc request đầu tiên 401 đúng lúc bootstrap đang refresh, vẫn chỉ có một
    lần `/auth/refresh`.
  - Mỗi request ghi lại token lúc gửi. Nhận 401: token trong store vẫn là token đã gửi → chờ
    refresher; token đã khác (request khác vừa refresh xong) → thử lại ngay, không refresh nữa;
    token đã bị xoá (phiên vừa kết thúc) → trả 401. Mỗi request thử lại tối đa một lần, nên
    refresh xong mà vẫn 401 thì trả lỗi, không lặp.
  - Server từ chối refresh (401, hoặc phiên không phải admin) → `sessionEnded` → listener
    `resetApiState` xoá cache dữ liệu server → `AuthGate` chuyển về trang đăng nhập. Không làm
    mới được (lỗi mạng, 5xx…) thì **không** đăng xuất (D-045). 401 của chính
    `/auth/login|refresh|logout` không kích hoạt refresh.

## D-105 – realtime-client thuần TypeScript, không phụ thuộc framework
- Lựa chọn: package `@shoppulse/realtime-client` lo kết nối, reconnect, ack, batch, sync;
  Admin bọc bằng Redux middleware, Customer bọc bằng Context.
- Lý do: một lõi test được độc lập; chứng minh tách lớp hạ tầng khỏi lớp UI state.

## D-106 – Admin: Redux middleware + listener thay vì onCacheEntryAdded
- Bối cảnh: RTK Query cho phép mỗi endpoint tự mở socket trong `onCacheEntryAdded`.
- Lựa chọn: một `socketMiddleware` giữ một kết nối chung, sự kiện được batch rồi
  `createListenerMiddleware` vá cache bằng `api.util.updateQueryData`.
- Lý do: cần một kết nối duy nhất, một nơi batch toàn cục, một nơi kiểm tra `version`;
  `onCacheEntryAdded` gọn cho 1–2 endpoint nhưng khó điều phối khi nhiều cache cùng
  nhận một sự kiện (một đơn nằm ở nhiều trang + chi tiết).

## D-107 – Customer: Context tách theo tần suất thay đổi
- Lựa chọn: Socket (không đổi) tách khỏi ConnectionStatus (đổi khi mạng chập chờn);
  ChatState tách khỏi ChatDispatch; access token giữ trong ref, không nằm trong value;
  dữ liệu đơn hàng nằm trong hook từng trang, không đưa vào Context.
- Lý do: mọi consumer của một Context re-render khi value đổi; tách theo tần suất thay
  đổi để mỗi component chỉ re-render vì dữ liệu nó thật sự dùng. App lớn hơn → chuyển
  dữ liệu server sang TanStack Query/RTK Query thay vì nhồi thêm vào Context.

## D-108 – `order:created` gửi `OrderListItem` (kèm `customerName`), `order:updated` giữ `Order`
- Bối cảnh: bảng Orders của Admin hiện tên khách (`GET /orders` trả `OrderListItem`). Đơn mới
  chưa có trong cache nên client không có tên khách để dựng dòng mới; tra tên trong cache thì
  thường hụt (khách chưa có đơn nào ở trang đang mở) và phải thêm một request REST.
- Lựa chọn: payload `order:created` là `OrderListItem` (`Order` + `customerName`). Server lấy
  tên từ bản ghi khách **đã đọc trong transaction** của `createOrderOnce` (không thêm query),
  vẫn phát sau khi commit (D-037), tới `admins` và `customer:{id}` (D-035); `sync:since` trả
  lại đúng payload đó.
- `order:updated` và ack của `order:updateStatus` giữ `Order`: đơn đã có trong cache, client
  **gộp** các trường của `Order` vào item cũ (không thay cả object) để giữ `customerName` của
  dòng và `customer` của cache chi tiết.
- Lý do: một trường thêm, không đổi kiểu cũ (`OrderListItem` mở rộng `Order`), nên Customer
  không phải sửa gì; Admin chèn dòng mới bằng đúng payload, không cần request thêm.

## D-109 – Admin shell trên mobile: lớp phủ bằng CSS, không ghi đè tuỳ chọn đã lưu
- Bối cảnh: ở 375 px, Sider của `AdminShell` (T07) mở sẵn 200 px, không tự thu gọn, nội dung còn
  127 px; Header chồng chữ.
- Lựa chọn: bố cục theo breakpoint nằm trong `AdminShell.module.css` (`@media (max-width:
  767.98px)`, `md` của AntD), không dùng `Grid.useBreakpoint` hay `breakpoint`/`onBreakpoint` của
  Sider. Dưới `md`: Sider `position: fixed` (z-index trên Content, có lớp nền bấm để đóng), đóng
  thì `display: none`; nút mở ở Header chỉ hiện dưới `md`; chọn mục menu hoặc bấm nền thì đóng.
  Header/Content dùng biến `--shell-gutter` (12 px mobile, 24 px desktop). Huy hiệu kết nối còn
  chấm màu (chữ chỉ ẩn thị giác, vẫn được trình đọc màn hình đọc), nút tài khoản còn icon (giữ
  `aria-label`), làm bằng CSS phía layout nên không sửa `ConnectionBadge`/`AccountMenu`.
- Mở/đóng ở mobile là state cục bộ `mobileOpen`, không dispatch `siderCollapsedChanged`, nên
  không ghi vào `ui.siderCollapsed`/localStorage. Khi mở, Sider luôn hiện đủ chữ (`collapsed`
  = false); khi đóng, `collapsed` vẫn là tuỳ chọn đã lưu, nên từ `md` trở lên hành vi như T07.
  Đang mở mà màn hình rộng ra ≥ `md` thì một listener `matchMedia` đóng lớp phủ.
- Lý do: HTML và lần paint đầu đã đúng bố cục, không nháy (JS không quyết định bố cục ban đầu).
  `collapsedWidth={0}` của chỉ thị được thực hiện bằng CSS (đóng = không chiếm chỗ, link không
  nhận focus): một prop không đổi theo media query được nếu không đọc breakpoint bằng JS.
- Giới hạn: jsdom không tính layout/media query nên test kiểm hợp đồng CSS qua CSSOM (fixed,
  z-index, ẩn/hiện, gutter) cộng hành vi state; bố cục thật được thử trong trình duyệt ở 375 và
  1440 px. Bảng Orders có `scroll={{ x: 'max-content' }}` (PR `fix/admin-ui-before-demo`): ở 375 px
  chỉ khung bảng cuộn ngang, trang không tràn.
- Lớp phủ mobile đóng bằng Escape (trả focus về nút mở menu), khoá cuộn `body` khi mở (đóng thì trả
  lại `overflow` cũ); không bẫy focus đầy đủ (Tab vẫn ra được nội dung phía sau). Từ `md` không có
  tác dụng. Màu nền mờ/bóng của lớp phủ và chấm trạng thái lấy từ token (`colorBgMask`,
  `boxShadowSecondary`, `colorSuccess`/`Warning`/`Error`) qua biến `--shell-*` đặt inline trên
  khung; chữ trạng thái kết nối ẩn bằng mẫu visually-hidden chuẩn thay cho `font-size: 0`.

## D-110 – Refresh đồng thời giữa nhiều tab
- Bối cảnh: `refresh()` của server (D-009) coi request thứ hai dùng **cùng** refresh token là dùng
  lại token đã thu hồi và thu hồi cả family. Mutex D-104 chỉ có tác dụng trong một tab (mỗi store
  một refresher), nên 2 tab cùng refresh một lúc (cùng mở trang, cùng hết hạn access token) thì một
  tab thắng, tab kia gửi token cũ → cả family bị thu hồi → cả hai tab bị đăng xuất.
- Hướng sửa (T22): dùng Web Locks API (`navigator.locks.request`) để refresh lần lượt giữa các tab
  cùng origin; tab vào sau đọc lại cookie mới (lock nhả sau khi cookie đã được đặt) thay vì gửi
  token cũ. **Không** nới lỏng kiểm tra dùng lại trên server (đó là cơ chế phát hiện token bị đánh
  cắp). Áp cho cả Admin và Customer, kèm test.
- Quan sát khi thử thật: cookie không tách theo cổng, nên nhiều server local khác cổng
  (`localhost:3000`, `localhost:3016`, `localhost:4016`…) dùng chung cookie theo host `localhost`
  (`sp_admin_theme`, `sp_refresh_admin` cùng tên ở mọi instance). Hai agent/instance thử thật cùng
  lúc sẽ ghi đè cookie của nhau, gây đăng xuất hoặc đổi theme không rõ lý do; khi thử thật chỉ chạy
  một instance tại một thời điểm.
- **Đã làm** (PR `fix/multi-tab-refresh-lock`, sau T17, cho cả Admin và Customer; T22 không làm lại):
  - `withRefreshLock(call)` trong `apps/admin/src/features/auth/sessionRefresher.ts` và
    `apps/customer/src/lib/auth/sessionRefresher.ts` (mỗi app một bản, không đặt vào `packages/**`):
    `navigator.locks.request(REFRESH_LOCK_NAME, () => call())`. Tên lock riêng mỗi app:
    `shoppulse.refresh.admin`, `shoppulse.refresh.customer` (cookie refresh khác nhau, D-049, nên hai
    app không cần chờ nhau; origin khác nhau thì lock vốn đã tách, tên riêng để không phụ thuộc vào
    điều đó).
  - Trong lock là **cả** `call()`: `fetch` + đọc body + phân loại. Lock nhả khi callback resolve, tức
    sau khi response đã về; trình duyệt xử lý `Set-Cookie` lúc nhận header, trước khi `fetch` resolve,
    nên lúc nhả lock cookie mới đã nằm trong jar.
  - Mutex trong tab (D-104) giữ nguyên và nằm **ngoài** lock: `inFlight ??= withRefreshLock(call)`.
    Trong một tab nhiều lời gọi đồng thời vẫn chỉ xin lock một lần, gửi một request.
  - Không có `navigator.locks` (jsdom, trình duyệt cũ, trang không phải secure context: thuộc tính
    `[SecureContext]` không có trên `navigator`) → gọi `call()` không lock, như trước.
  - `call()` không bao giờ reject (tự phân loại D-045), nên phân loại `rejected`/`unavailable` không
    đổi. `locks.request` chỉ reject khi không lấy được lock (vd. `SecurityError`); khi đó, nếu
    callback chưa chạy thì gọi `call()` không lock (không kẹt ở `unavailable` mãi), nếu đã chạy thì
    trả `unavailable` (không gửi request lần hai). Không có unhandled rejection.
- **Vì sao tab vào sau nhận 200** (đã đọc `apps/server/src/modules/auth`, không sửa):
  `authService.refresh` tìm token theo hash; token đã `revokedAt` → `revokeFamily` + 401 (reuse
  detection); token hợp lệ → trong transaction `updateMany({ id, revokedAt: null })` thu hồi token cũ
  (count 0 nghĩa là request khác vừa dùng nó → cũng `revokeFamily` + 401) rồi tạo token mới cùng
  family; route đặt `Set-Cookie` mới (401 thì xoá cookie). Có lock: tab A xoay vòng T0 → T1, cookie
  T1 được ghi trước khi lock nhả; tab B vào lock, trình duyệt gắn cookie **lúc gửi** nên B gửi T1 (chưa
  bị thu hồi) → xoay vòng T1 → T2, 200. Không request nào mang token đã thu hồi, nên nhánh reuse
  detection không bao giờ chạy với hai tab hợp lệ; kiểm tra trên server giữ nguyên. Access token của
  A vẫn dùng được (JWT không trạng thái, `requireAuth` chỉ verify chữ ký và hạn), nên B xoay vòng tiếp
  không ảnh hưởng A. Không lock: A và B cùng gửi T0, một bên thắng, bên kia vào nhánh count 0 → thu
  hồi cả family (gồm T1 vừa cấp cho bên thắng) và xoá cookie → cả hai tab mất phiên ở lần refresh sau.
- Giới hạn còn lại (chấp nhận):
  - Tab đang giữ lock mà `fetch` treo thì tab khác chờ theo; không thêm timeout vì nhả lock khi request
    còn bay là đúng điều D-110 tránh. Trình duyệt tự nhả lock khi tab đóng/crash.
  - Server đã xoay vòng nhưng response mất trên đường về (mất mạng đúng lúc) → cookie không được cập
    nhật, lần sau gửi token đã thu hồi → family bị thu hồi. Đã có từ trước, lock không giải quyết.
  - Trình duyệt không có Web Locks vẫn có thể gặp race giữa tab như trước.
  - Production (D-114): cookie `Partitioned` theo site của app, Web Locks theo storage key; app là
    trang cấp cao nhất nên các tab cùng app chung cả ngăn cookie lẫn phạm vi lock.
- Test (`sessionRefresher.test.ts` mỗi app, `navigator.locks` giả là một hàng đợi trong file test):
  hai refresher (hai tab) gọi cùng lúc, MSW giữ response đầu bằng `deferred` → khi server đã nhận
  request 1, log chỉ có `grant, request:1`; thả ra thì log đúng thứ tự
  `grant, request:1, response, release, grant, request:2, response, release` (`response` ghi khi
  `fetch` resolve) và tên lock là tên của app; trong một tab 2 lời gọi → 1 lần xin lock, 1 request;
  401/lỗi mạng trong lock vẫn `rejected`/`unavailable`; không có `navigator.locks` → vẫn refresh;
  `request` reject trước callback → refresh không lock.
- Mutation (mỗi app): (a) nhả lock trước khi response về (callback chỉ khởi động `call()` rồi trả
  ngay) → test hai tab đỏ (`request:2` tới trước khi response 1 về); (b) dùng chung tên
  `shoppulse.refresh` cho hai app → test hai tab và test mutex đỏ (kiểm tên); (c) bỏ nhánh không có
  `navigator.locks` → TypeError, Admin 16/20 và Customer 11/15 test đỏ.
- Thử thật (Browser pane, bản `next build` + `next start` cổng 3110, server cổng 4110, DB riêng):
  2 tab Admin cùng đăng nhập, hẹn `location.reload()` cùng một mốc thời gian ở cả hai tab (2 lần) →
  cả hai tab vẫn đăng nhập, mỗi tab một `/auth/refresh` 200, request tab sau bắt đầu 3–13 ms sau
  khi response tab trước xong. Giữ lock `shoppulse.refresh.admin` 3 giây ở tab A rồi F5 tab B → refresh
  của B bắt đầu 2 ms sau khi lock nhả (chờ ~3 giây), vẫn 200. Gọi thẳng `/auth/refresh` hai lần song
  song trong trang: trong lock → 200, 200; không lock → 200, 401 và lần sau 401 (family bị thu hồi),
  đúng hành vi server mô tả ở trên.

## D-111 – `GET /orders` lọc theo `customerId` (server + Admin), `acceptsNewOrder` so cả khách
- Bối cảnh: Inbox cần hiện đơn gần nhất của khách đang chat. Tìm bằng `q` theo tên không chắc
  đúng người (trùng tên, tên đổi; `q` còn khớp cả mã đơn, D-024), nên cần một bộ lọc thật theo id.
- Hợp đồng: `ordersQuerySchema` thêm `customerId` tuỳ chọn (`idSchema`); rỗng hoặc toàn khoảng
  trắng → `undefined` như `q` (D-014), lặp key → VALIDATION. Server thêm `where.customerId` vào
  cùng mảng AND với các bộ lọc khác, nên kết hợp được với `status`, `q`, ngày, sort, phân trang.
  `customerId` không tồn tại → `200` danh sách rỗng (lọc, không phải tra một tài nguyên). Route
  vẫn chỉ cho admin: khách gọi `/orders?customerId=<id của mình>` vẫn 403, đơn của khách đi qua
  `/me/orders`.
- Admin: `OrderFilters = OrdersQuery`, nên `customerId` tự có trong kiểu bộ lọc. Sửa ở
  `orderFilters.ts`: `parseOrderFilters` đọc từ URL (sai thì chỉ field đó bỏ, D-046),
  `orderFiltersToParams` gửi lên request và URL, `hasActiveFilters` tính cả `customerId`. Màn
  Orders không có ô nhập mới: có `?customerId=` thì bảng lọc theo khách, nút "Xoá lọc" bật và bỏ
  nó (cùng trạng thái, tìm kiếm, ngày); bảng lọc theo khách không còn là bảng "mới nhất" nên đơn
  mới không chèn được thì banner đếm (D-053).
- Vì sao phải sửa `acceptsNewOrder`: listener T11 duyệt **mọi** entry `getOrders` đang cache và
  chèn đơn mới khi `acceptsNewOrder(args, order)` (D-053). Vì `args` là `OrdersQuery`, entry
  `getOrders({ customerId: 'c_1', ... })` (ví dụ của Inbox) cũng được duyệt; nếu hàm không so
  `customerId`, đơn của khách khác sẽ bị chèn vào bảng của `c_1`. Nay `args.customerId` có giá
  trị mà khác `order.customerId` → `false`. `order:updated` không đổi: chỉ vá dòng đã có trong
  trang (theo id), không làm dòng mới xuất hiện.

## D-112 – Admin hydrate bằng state ban đầu của store
- Bối cảnh: `/admin/login` lúc có lúc không báo "Hydration failed…": HTML SSR là màn chờ
  (`auth.status = 'unknown'`), còn lần hydrate ở client lại render form đăng nhập (`anonymous`).
- Nguyên nhân: `LoginScreen` (và `AuthGate`) nằm trong `<Suspense>` nên hydrate **sau** phần gốc.
  Trong khoảng đó effect của `SessionBootstrap` gọi `restoreSession()`; local `/auth/refresh` trả 401
  chỉ sau vài ms, nên `auth` đã đổi trước khi boundary hydrate. react-redux dùng `serverState` của
  `<Provider>` làm server snapshot khi hydrate; không có thì dùng `store.getState`, tức state **hiện
  tại** của client, nên kết quả lệch với HTML SSR.
- Cách sửa: `StoreProvider` tạo store và lấy `serverState = store.getState()` **cùng lúc** trong khởi
  tạo lười của `useState`, rồi render `<Provider store={store} serverState={serverState}>`. Lấy
  `serverState` trong thân render thì sai: cha render lại trước khi boundary hydrate sẽ đưa state mới
  vào. Hydrate xong, `useSyncExternalStore` thấy snapshot khác và render lại theo state thật. Không
  dùng `suppressHydrationWarning`; không đổi `makeStore`, `SessionBootstrap`, `AuthGate`.
- Test tất định (`StoreProvider.test.tsx`): `prerender` ở server, `hydrateRoot` ở client với `lazy`
  bị giữ bằng promise; dispatch `sessionEnded` và render lại cha của `StoreProvider` trước khi
  boundary hydrate; không có `onRecoverableError`, DOM cuối là `anonymous`.
- Điều kiện để cách này đúng:
  - State ban đầu của `makeStore` phải giống nhau giữa server và client khi cùng tham số (hiện chỉ
    có `ui.theme` đọc từ cookie, D-042).
  - Không component nào render khác đi lúc hydrate dựa trên giá trị chỉ có ở trình duyệt nằm trong
    state ban đầu. Ví dụ `api.config.online` của RTK Query khởi tạo bằng `navigator.onLine` (server
    luôn `true`): nếu sau này có component render theo giá trị đó thì phải đọc sau khi mount.

## D-113 – Server demo chạy trên Railway (Dockerfile, volume `/data`) (T22A)
- Bối cảnh: T22A cần một nền tảng giữ được WebSocket, chạy được better-sqlite3 (module native) trên
  Node 26, và không làm người dùng bị đăng xuất khi server ngủ. Giá và gói đọc từ docs ngày
  2026-12-18; có thể đổi.
- Lựa chọn: **Railway** (Free: không cần thẻ, $5 usage mỗi tháng, volume 0,5 GB). Build bằng
  `apps/server/Dockerfile` (`railway.json` ở gốc, healthcheck `/health`). SQLite ở volume `/data`
  (`DATABASE_URL=file:/data/shoppulse.db`). `ALLOWED_ORIGINS` chỉ có domain Admin; Customer thêm ở T22.
- Lý do loại các phương án khác:
  - **Render Free**: file hệ thống mất khi "redeploys, restarts, or spins down" và gói Free không có
    persistent disk. Mỗi lần ngủ dậy DB được seed lại, refresh token cũ không còn → `/auth/refresh`
    trả 401 → đăng xuất. Tiêu chí "không đăng xuất oan khi server ngủ" và "F5 không bị đăng xuất" vì
    vậy không đạt được, dù client phân loại lỗi đúng (D-045).
  - **Fly.io**: về kỹ thuật hợp nhất (volume bền, proxy giữ request khi máy khởi động), nhưng gói
    Free không thẻ chỉ có $1 credit; muốn có $5/tháng phải thêm thẻ. Không có auto-deploy từ GitHub
    sẵn. Là phương án B nếu sau này chấp nhận thêm thẻ.
- Hệ quả:
  - Railway Free ngủ sau 5–10 phút không có traffic ra; request đầu khi thức dậy có thể 502. Admin tự
    thử lại lúc khôi phục phiên (D-116). Còn tab mở thì ping Socket.IO giữ server thức.
  - DB bền nên dữ liệu seed "7 ngày gần nhất" cũ dần và simulator `normal` thêm khoảng 15 nghìn
    đơn/ngày khi server thức. Không bật cron ping. Dọn dữ liệu cũ để T22 hoặc task riêng.
  - Số hop proxy của Railway không có tài liệu chính thức → `TRUST_PROXY_HOPS` (D-114).

## D-114 – Cookie refresh có `Partitioned` (CHIPS) và `trust proxy` theo số hop ở production (T22A)
- **Cookie (bổ sung D-009, D-049):**
  - Bối cảnh: Admin ở `*.vercel.app`, API ở `*.up.railway.app`, hai site khác nhau, nên
    `sp_refresh_admin` là cookie bên thứ ba. Chrome Ẩn danh chặn cookie bên thứ ba theo mặc định
    (Chrome Help), Safari (ITP) và Brave cũng chặn → đăng nhập được nhưng **F5 bị đăng xuất**.
  - Lựa chọn: production thêm `Partitioned` (`partitioned: isProduction` trong `cookies.ts`) cho cả lúc
    đặt **và lúc xoá**: cookie phân vùng chỉ bị ghi đè/xoá bởi Set-Cookie cũng có `Partitioned`.
    Dev/test giữ nguyên (`Lax`, không `Secure`, không `Partitioned`).
  - Lý do: CHIPS vẫn chạy khi cookie bên thứ ba bị chặn (web.dev); Google giữ CHIPS khi khai tử phần
    lớn Privacy Sandbox (17/10/2025); MDN ghi Baseline từ 12/2025; Safari hỗ trợ từ 26.2. Không phải
    sửa Admin.
  - Loại: proxy `/api` qua Next rewrites (cookie thành first-party nhưng server chỉ thấy IP của
    Vercel, rate limit dồn mọi người vào một bucket; WebSocket vẫn phải đi thẳng) – giữ làm dự phòng
    nếu CHIPS hỏng trên production. Domain riêng: ngoài phạm vi.
  - Hạn chế: Safari < 26.2 vẫn bị đăng xuất khi F5 (ghi trong README).
- **trust proxy:**
  - Bối cảnh: rate limit login (5 lần/phút) lấy key là `req.ip`; sau proxy của nền tảng, `req.ip` là IP
    của proxy, nên mọi người chung một bucket.
  - Lựa chọn: biến `TRUST_PROXY_HOPS` (số nguyên 0–3, mặc định 1), **chỉ** áp dụng khi
    `NODE_ENV=production` (`app.set('trust proxy', n)`). Ngoài production không tin `X-Forwarded-For`.
  - Vì sao không dùng `true`: Express khi đó lấy IP trái nhất của `X-Forwarded-For`, mà phần đó client
    tự ghi được, nên ai cũng lách được giới hạn. Với số hop, key là IP do proxy cuối cùng ghi vào.
  - Vì sao là biến môi trường: diễn đàn Railway trả lời trái nhau về việc edge ghi đè hay nối thêm
    `X-Forwarded-For` (có người đo được thêm một tầng CDN). Kiểm thật sau deploy (header `RateLimit`
    từ hai mạng khác nhau, thử `X-Forwarded-For` giả); sai thì đổi số trên dashboard, không sửa code.
  - Test (`test/production.test.ts`): cùng IP → lần 6 bị 429; IP khác → 401; IP giả chèn bên trái →
    vẫn 429; 2 hop → đếm theo IP client; ngoài production đổi header không lách được.

## D-115 – Image server: build nhiều stage, chạy bằng user `node`, seed chỉ khi DB trống (T22A)
- Dockerfile (`apps/server/Dockerfile`, context là gốc repo):
  - Stage build có `python3 make g++` cho better-sqlite3 (D-016). Cài pnpm 12.29.0 bằng npm vì
    Node ≥ 25 không còn kèm corepack. `pnpm install --frozen-lockfile --filter @shoppulse/server...`
    → `tsup` → `pnpm deploy --prod --ignore-scripts /out` → `pnpm rebuild better-sqlite3
    @prisma/engines` trong `/out`.
  - Vì sao `--ignore-scripts` rồi `rebuild`: không có cờ này thì postinstall `prisma generate` của
    server chạy trong `/out` và lỗi (tsconfig kế thừa `@shoppulse/config`, là devDependency). Client
    Prisma đã được bundle vào `dist`, nên bước generate là thừa. Nhưng `--ignore-scripts` bỏ luôn
    script của dependency, nên phải `rebuild` hai gói cần binary.
  - Stage build kiểm ngay: nạp được better-sqlite3 và có `schema-engine-*`.
  - Runtime chỉ chép theo allowlist: `node_modules` production, `dist`, `prisma/schema.prisma`,
    `prisma/migrations`, `prisma.config.ts`, `src/db/sqlite-url.ts` (prisma.config import file này).
  - `.dockerignore` là danh sách cho phép: `*` rồi mở manifest, lockfile, `apps/server/**`,
    `packages/**`; cuối cùng loại lại `**/.env*`, `**/*.db*`, `node_modules`, `dist`, `generated`.
- `prisma` (CLI) chuyển sang `dependencies` để `migrate deploy` có trong image. Không thêm gói mới.
- Entry (`docker-entrypoint.sh`, `set -eu`):
  - Container bắt đầu bằng root chỉ để `chown node:node /data` (volume thường thuộc root), rồi
    `setpriv` chạy lại script dưới user `node`.
  - Sau đó: `prisma migrate deploy` → `node dist/seed-if-empty.js` → `exec node dist/index.js`.
    `exec` để node là PID 1, nhận SIGTERM và tắt êm.
  - Bước nào lỗi thì container thoát với mã khác 0. Không dùng `RAILWAY_RUN_UID=0`, vì cách đó chạy
    cả app bằng root.
- Seed:
  - `seedIfEmpty` (`src/db/seed-if-empty.ts`) chỉ seed khi cả bốn bảng `user`, `customer`, `product`,
    `order` đều trống; còn bản ghi nào là bỏ qua. Lý do: seed xoá sạch các bảng, kể cả refresh token,
    nên seed đè sẽ đăng xuất mọi người. `seed()` chạy trong một transaction nên không có trạng thái
    nửa chừng.
  - Phần CLI (`main()` + điều kiện "chạy trực tiếp") chuyển từ `prisma/seed.ts` sang `scripts/seed.ts`.
    `prisma/seed.ts` chỉ còn export. Nếu không tách, khi tsup inline module này vào
    `dist/seed-if-empty.js`, `argv[1]` trùng với `import.meta.url` và `main()` (xoá rồi seed lại) sẽ
    chạy. `pnpm db:seed` và `migrations.seed` trỏ sang file mới, vẫn từ chối `NODE_ENV=production`.
- Thử local (T22A): lần đầu `seeded`; restart cùng volume → `skipped` và refresh token tạo trước
  restart vẫn dùng được (200); thiếu `JWT_SECRET` → thoát mã 1; `/health` 200, PID 1 chạy uid 1000
  (`node`); image không có `.env` hay `.db`.

## D-116 – Admin tự thử lại có giới hạn khi khôi phục phiên lúc khởi động (bổ sung D-045)
- Bối cảnh: server demo chạy trên Railway Free, ngủ khi rảnh; request đầu tiên lúc nó thức dậy trả
  502. Theo D-045, mở Admin lúc đó hiện ngay "Không kết nối được máy chủ" + "Thử lại", dù vài giây
  sau server đã lên.
- Lựa chọn: `restoreSession` gặp `unavailable` thì tự thử lại sau **3, 6, 10, 15, 20 giây**
  (`RESTORE_RETRY_DELAYS_MS`). Cách đếm: 1 lần đầu + tối đa 5 lần **thử lại**, tức tối đa 6 request
  `/auth/refresh` cho một chuỗi (khoảng 54 giây). "Không có request thứ 6" trong chỉ thị được hiểu là
  không có lần thử lại thứ 6 (request thứ 7); test ghi rõ cách đếm này.
  - Trong lúc chờ: `auth.restoreWaking = true`, màn chờ có spinner và chữ "Máy chủ đang khởi động,
    tự thử lại…" (`role="status"`). Không có đếm ngược.
  - `admin` → vào app; `rejected` (401) → `sessionEnded`, về trang đăng nhập như cũ, không thử lại.
  - Hết lượt → `restoreUnavailable = true`, màn "Không kết nối được máy chủ" + "Thử lại" như D-045.
    "Thử lại" dispatch `sessionRestoreStarted` (tắt cờ) và `SessionBootstrap` chạy một chuỗi mới
    (lại 1 + 5).
  - Mọi lần thử đi qua refresher có mutex (D-104); phân loại lỗi của `sessionRefresher` không đổi.
- Ai giữ chuỗi: `SessionBootstrap`. Effect chạy khi `status === 'unknown'` và chưa
  `restoreUnavailable`, tạo `AbortController` và truyền `signal` vào thunk; cleanup abort, hẹn giờ bị
  xoá ngay. Vì vậy unmount, `sessionEnded`/`sessionStarted` (status rời `unknown`) đều huỷ hẹn giờ;
  thunk còn kiểm `status` sau mỗi lần chờ. StrictMode: chuỗi của lần mount đầu bị abort trong cleanup,
  lần thử của nó dùng chung request với chuỗi thứ hai qua mutex, nên chỉ còn một chuỗi, một request
  mỗi lần thử.
- Phạm vi: chỉ lần khôi phục lúc khởi động. Giữa phiên (`baseQueryWithReauth`, refresh của socket)
  giữ nguyên D-045/D-051.
- Hydrate (D-112): màn "đang khởi động" chỉ đọc `auth.restoreWaking` của store, giá trị ban đầu
  `false` ở cả server và client và chỉ bật sau lần thử đầu (sau hydrate), nên HTML SSR và lần render
  đầu ở client vẫn là cùng màn chờ "Đang tải…".
- Vì sao có giới hạn: D-045 tránh bắn request liên tục khi server sập thật; 5 lần thưa dần (~54 giây)
  đủ cho server thức dậy mà vẫn dừng nếu server sập.
- Test (`session.test.tsx`): đồng hồ giả, vì mốc thời gian là một phần kịch bản; chờ kết quả từng lần
  thử bằng action trong store, không bằng `waitFor`. Có ca 2 lỗi mạng rồi 200 (đúng 3 request, mốc
  2 999/3 000 ms và 5 999/6 000 ms), 503 cả chuỗi (6 request, tua thêm 60 giây không có request thứ 7,
  "Thử lại" bắt đầu chuỗi mới), lỗi rồi 401, StrictMode, unmount, `sessionEnded`. Hai test cũ của
  D-045 (báo lỗi ngay sau lần lỗi đầu, "không tự lặp lại") được viết lại theo hành vi mới.

## D-117 – Customer: Context tách theo tần suất đổi, access token không nằm trong value (T17)
- Bối cảnh: Customer chỉ dùng Context (D-107). Mọi consumer của một Context render lại khi value đổi,
  nên gom nhiều thứ đổi với tần suất khác nhau vào một value sẽ làm cả cây render theo thứ đổi nhiều
  nhất.
- Lựa chọn (thứ tự `app/providers.tsx`: Theme > Locale > Auth > Socket (+ ConnectionStatus) > Chat):

  | Context | Value | Đổi khi |
  | --- | --- | --- |
  | `ThemeModeContext` | `{ mode, setMode }` (bọc `useColorScheme` của MUI, `setMode` ổn định) | người dùng đổi dark mode |
  | `LocaleContext` | `{ locale, setLocale, t }` (`t` = `useCallback` theo từ điển) | đổi ngôn ngữ |
  | `AuthContext` | `{ user, status, restore, login, logout, getAccessToken, retryRestore }` | đăng nhập/xuất, khôi phục phiên |
  | `AuthSessionContext` | `{ apiFetch, refreshSession, getAccessToken }` | **không bao giờ** |
  | `SocketContext` | `{ emit, emitWithAck, subscribe, subscribeResync }` | **không bao giờ** |
  | `ConnectionStatusContext` | `{ status, attempt }` | mạng chập chờn (chỉ huy hiệu kết nối dùng) |
  | `ChatStateContext` / `ChatDispatchContext` | state / `{ dispatch, openChat, closeChat }` | tin mới / **không bao giờ** |

- **Vì sao access token không nằm trong value:** token đổi mỗi lần refresh (15 phút, và mỗi lần
  socket/REST gặp 401). Nếu nằm trong value, mỗi lần đổi token mọi component dùng `useAuth()` (AppBar,
  trang, guard) render lại dù không ai hiển thị token. Token chỉ cần **lúc gửi** request/handshake, nên
  người cần lấy qua `getAccessToken()` (identity cố định). `user` chỉ thay khi dữ liệu khác: refresh trả
  object mới cùng nội dung thì giữ state cũ. Test: refresh giữa phiên (401 → refresh → gửi lại) không
  làm `React.Profiler` quanh AppBar ghi thêm lần render nào.
- **Token giữ ở đâu:** T17 ghi "giữ trong `useRef`". Luật `react-hooks/refs` (bộ recommended của
  eslint-plugin-react-hooks mà repo bật) báo lỗi khi đưa hàm đọc ref vào `useState`/`useMemo` lúc
  render. Vì vậy token, bộ đếm phiên và refresher nằm trong `SessionCore` (class thường, tạo **một lần**
  bằng `useState` lười trong `AuthProvider`); tác dụng như ref: ghi không gây render, đọc lúc cần. Không
  dùng biến module (SSR không chia sẻ giữa request, mỗi test một instance).
- **`AuthSessionContext` (thêm ngoài bảng T17):** `apiFetch` cho hook dữ liệu (T18 không được sửa
  `contexts/**`) và `refreshSession`/`getAccessToken` cho SocketProvider. Đặt riêng thay vì nhồi vào
  `AuthContext` để value hạ tầng không bao giờ đổi và AuthContext giữ đúng phần mô tả người dùng.
- **Socket:** một `RealtimeClient` cho cả đời provider (`SocketController`, tạo lười trong effect /
  callback). Kết nối khi `authenticated`; cleanup chỉ **hẹn** `disconnect()` bằng microtask, lần chạy
  lại ngay sau đó của StrictMode huỷ hẹn và không gọi `connect()` lần nữa → đúng một `connect()`, không
  mở rồi đóng một handshake thừa. Đăng xuất/unmount không có lần chạy lại nên microtask ngắt thật.
  Trong cây hiện tại SocketProvider mount lúc `unknown`, effect kết nối chạy ở lần cập nhật nên
  StrictMode không chạy đôi; test riêng mount SocketProvider khi đã đăng nhập để kiểm ca chạy đôi (với
  client giả và với `RealtimeClient` thật + io giả đếm handshake). `subscribeResync` bọc
  `onResyncRequired` để T18 tải lại khi `sync:since` không lấp được khoảng trống.
- **Khác SPEC:** SPEC ghi `AuthContext` có `token` và `ThemeModeContext` có `toggleMode()`; T17 (mới
  hơn) chốt token ngoài value và `setMode`. Dữ liệu đơn hàng vẫn không vào Context (T18).
- Mất phiên chỉ điều hướng ở một nơi (`AuthGate`): `SessionCore` báo lý do kết thúc, AuthContext có
  `signedOut`; bấm đăng xuất → `/login`, phiên hết hạn → `/login?next=<trang hiện tại>`. Lần thử tay
  đầu tiên trang Tài khoản tự `router.replace('/login')` sau `logout()` và tranh với guard (navigation
  của Next không đồng bộ, guard thắng nên URL còn `next=/account`); mock navigation đồng bộ trong test
  che mất lỗi này.
- `apiFetch` (D-104 viết lại cho Customer): refresh `unavailable` → trả lại 401 gốc nhưng **không** kết
  thúc phiên (T18 hiện lỗi chung, request sau refresh lại); `rejected` → kết thúc phiên.
- Kiểm bằng mutation (T17): token trong value, thay `user` mỗi refresh, value Socket tạo mới, gộp Chat
  state vào dispatch, connect/disconnect đối xứng, không giữ client, `t` inline, refresher không mutex,
  hook trả `null` đều làm test đỏ.

## D-118 – Customer: MUI 9.6 với CSS variables, chọn mode bằng class, `InitColorSchemeScript` (T17)
- Phiên bản (pin chính xác, 18/12/2026): `@mui/material`, `@mui/icons-material`, `@mui/material-nextjs`
  9.6.0; `@emotion/react` 11.14.0, `@emotion/styled` 11.14.1, `@emotion/cache` 11.14.0 (docs Next.js của
  MUI 9.6 cài cùng `material-nextjs`; peer optional nên pnpm không tự thêm). `AppRouterCacheProvider`
  từ `@mui/material-nextjs/v16-appRouter`.
- Theme: `createTheme({ cssVariables: { colorSchemeSelector: 'class' }, colorSchemes: { light, dark } })`,
  palette xanh ngọc `#0f766e` / cam đào (dark: `#2dd4bf` / `#fdba74`), khác Admin (indigo `#4f46e5`);
  bo góc 12, override `MuiButton`, `MuiCard`, `MuiChip` dùng `theme.vars`. Theme là hằng số; đổi mode chỉ
  đổi class trên `<html>`, không tạo lại theme (SPEC ghi `useMemo` theo mode, cách của theme không có
  CSS variables).
- Không nháy khi tải: `InitColorSchemeScript` (`attribute="class"`, `defaultMode="system"` trùng
  `ThemeProvider`) chạy trước lần paint đầu, đọc localStorage (`mui-mode`) hoặc hệ điều hành và đặt class;
  CSS variables của cả hai scheme đã có trong HTML SSR. `<html suppressHydrationWarning>` vì script đổi
  class trước khi React hydrate. Mặc định theo hệ điều hành.
- Khác Admin (D-042 dùng cookie đọc ở server): với CSS variables server không cần biết mode, nên không
  cần cookie, và các route Customer vẫn prerender tĩnh (`○` trong `next build`). Admin dùng AntD (CSS-in-JS
  theo theme) nên mới phải biết mode ở server.
- Ngôn ngữ: localStorage `shoppulse.customer.locale`, đọc bằng `useSyncExternalStore` với server snapshot
  `vi`: HTML SSR và lần hydrate đều là `vi`, xong hydrate React render lại theo lựa chọn đã lưu (tinh thần
  D-112, có test `renderToString` + `hydrateRoot` không lỗi hydrate). Trang nào cũng qua màn chờ khôi phục
  phiên trước khi hiện chữ, nên thực tế không thấy chữ tiếng Việt chớp qua. Từ điển JSON import tĩnh (nhỏ;
  tải động thêm trạng thái chờ và lệch hydrate); thiếu key ở `en` thì typecheck báo.
- Điều hướng: `BottomNavigation` dưới `md`, tab ngang trên AppBar từ `md`, ẩn/hiện bằng breakpoint CSS
  (không `useMediaQuery`) để SSR và client giống nhau. Mục "Chat" gọi `openChat()` (widget ở T19).

## D-119 – Customer tự thử lại có giới hạn khi khôi phục phiên lúc khởi động (áp D-116) (T17)
- Bối cảnh: Customer gọi cùng server demo (Railway Free, ngủ khi rảnh, request đầu lúc thức dậy 502).
  T22 không có `apps/customer` trong phạm vi, nên làm ngay ở T17.
- Lựa chọn: giống D-116, viết lại trong Customer (không import Admin). `restoreSession` (`lib/auth`) gặp
  `unavailable` thì thử lại sau 3, 6, 10, 15, 20 giây (1 lần đầu + 5 lần thử lại = tối đa 6 request);
  `AuthContext.restore` = `waking` → màn chờ "Máy chủ đang khởi động, tự thử lại…"; hết lượt →
  `unavailable` → "Không kết nối được máy chủ" + "Thử lại" (`retryRestore()`, chuỗi mới). `customer` →
  vào app; `rejected` (401) → về đăng nhập, không thử lại.
- Effect trong `AuthProvider` giữ chuỗi bằng `AbortController`: unmount hoặc `status` rời `unknown` thì
  huỷ hẹn giờ. StrictMode: chuỗi đầu bị abort, lần thử của nó dùng chung request qua mutex (D-104).
- Phạm vi: chỉ lúc khởi động; giữa phiên (`apiFetch`, refresh của socket) giữ D-045/D-051.
- Test: `restoreSession.test.ts` (đồng hồ giả: mốc 2 999/3 000 ms, 6 lần rồi dừng, abort) và
  `restore.test.tsx` (MSW + màn hình; chờ sự kiện: server nhận request, app hẹn `setTimeout` đúng thời
  gian trong lịch, AuthContext đổi trạng thái).
- Không làm ở T17: refresh đồng thời giữa nhiều tab (D-110, Web Locks) để PR riêng sau T17;
  `sessionRefresher` chỉ có một hàm `call()` gửi request nên chỉ cần bọc lock quanh hàm đó.

## D-120 – Customer T18: đơn hàng realtime trong hook trang, hold-and-replay, Stepper không có lịch sử
- **Dữ liệu đơn nằm trong hook của trang** (D-107): `useMyOrders(group)` và `useOrder(id)` mỗi hook một
  `useReducer` thuần (`hooks/myOrdersReducer.ts`, `hooks/orderReducer.ts`), tải qua `apiFetch` của
  `AuthSessionContext`, vá bằng `useSocketEvent`. Không cache giữa các trang: quay lại danh sách là tải lại
  (app lớn hơn → TanStack Query, như D-107).
- **`useSocketEvent`**: handler mới nhất giữ trong ref, ghi ở `useLayoutEffect` (luật `react-hooks/refs`
  cấm ghi ref lúc render); effect chỉ phụ thuộc `[socket, event]`, nên component truyền hàm inline không
  đăng ký lại. Hướng thay thế: `useEffectEvent` (ổn định từ React 19.2); T18.md yêu cầu ref nên chưa dùng.
  Một ép kiểu `as ServerEventHandler<E>`: với `E` generic, TypeScript không rút gọn `ServerToClientEvents[E]`.
- **Huỷ và khoá request**: đổi tab/đơn → cleanup `abort()`; reducer còn bỏ `loaded/failed` có khoá
  `{group|id, reload}` khác state. Lần render ngay sau khi đổi khoá **suy ra** `loading` (`state.group !==
  group`), vì action `requestStarted` chạy trong effect, tức sau lần paint với tab mới; nhờ vậy không có khung
  hình nào hiện đơn của tab cũ dưới tab mới.
- **Hold-and-replay** (cùng lỗi D-057 gặp với RTK Query): `loaded` thay danh sách bằng ảnh chụp server; sự kiện
  commit sau lúc server đọc DB mà tới client trước khi response hạ cánh sẽ bị ghi đè. `requestStarted` xoá
  `held`; sự kiện tới trong lúc request chạy vừa áp ngay vừa ghi vào `held`; `loaded` phát lại `held` lên ảnh
  chụp (đơn rời nhóm khi phát lại thì xoá ngay, không hiệu ứng). Sự kiện tới trước `requestStarted` đã có
  trong ảnh chụp. Phát lại an toàn lặp lại nhờ `version` (chỉ nhận bản lớn hơn hẳn, như D-053) và kiểm trùng
  id, nên không cần watermark `seq` (khác `Product` ở D-056). Rẻ hơn Admin: hook giữ cả request lẫn state
  trong một reducer, không cần listener toàn cục theo dõi entry `pending`. Rủi ro chấp nhận: đơn tạo rồi đổi
  nhóm trong cùng khoảng latency của request, mà sự kiện thứ hai tới sau khi response hạ cánh → đơn hiện
  thoáng rồi rời tab; khe giữa lần REST đầu và lần kết nối socket đầu tiên của phiên (lần đầu không
  `sync:since`, D-052) không xử lý vì nghe `ConnectionStatusContext` sẽ làm danh sách render lại khi mạng
  chập chờn (trái D-117).
- **Luật danh sách**: `order:updated` của đơn có trong tab, bản mới hơn → gộp; nhóm mới khác tab → `leaving`
  (hiện trạng thái mới trong lúc `Collapse` thu gọn 300 ms, `prefers-reduced-motion` → `timeout` 0, vẫn gọi
  `onExited`) rồi xoá. Đơn **chưa có** mà nhóm mới khớp tab (ví dụ vừa giao khi đang xem "Đã giao") → chèn
  theo `createdAt desc, id desc` như server; danh sách `truncated` (D-025) mà đơn cũ hơn phần tử cuối → không
  chèn. `order:created` (D-035) chỉ chèn đầu tab "Đang xử lý", không Snackbar, có live region polite.
  Resync (`useResyncRequired`) → tải lại nền, danh sách cũ còn hiện tới khi có kết quả.
- **Lỗi**: 404 và 400 (id sai dạng) của `/orders/:id` → "Không tìm thấy đơn hàng này". Mọi lỗi khác, **kể cả
  401**, là lỗi chung + "Thử lại": `apiFetch` chỉ trả 401 khi refresh `unavailable` (phiên giữ nguyên) hoặc
  phiên đã kết thúc, mà khi đó AuthGate là nơi duy nhất điều hướng (D-117). Không có chuỗi "phiên hết hạn".
  Tải lại nền lỗi → giữ dữ liệu cũ + cảnh báo nhẹ.
- **Stepper không có lịch sử thời điểm**: server không lưu thời điểm từng trạng thái, nên bước "Đặt hàng" hiện
  `createdAt`, bước hiện tại hiện `updatedAt`, các bước đã qua ở giữa chỉ có dấu hoàn thành. Muốn đủ giờ thì
  thêm bảng lịch sử trạng thái ở server (đổi hợp đồng `Order`), chưa làm.
- **Stepper đơn huỷ: 2 bước** "Đặt hàng" (✓, `createdAt`) → "Đã huỷ" (`error`, `updatedAt`). Huỷ được từ
  `pending` hoặc `confirmed` mà server không lưu đơn bị huỷ ở bước nào, nên không vẽ 5 bước với lỗi ở một
  bước đoán.
- **Hiệu ứng bước vừa đổi**: `pulse` = `version` của `order:updated` vừa áp (không đặt khi tải hay resync);
  bước hiện tại có `key` chứa `pulse` và CSS animation 1,5 giây chạy **một lần** (không hẹn giờ JS), tắt bằng
  `@media (prefers-reduced-motion: reduce)`.
- **Snackbar** (`OrderUpdatesSnackbar` trong AppShell, mọi trang đã đăng nhập): một cái một lúc, 4 giây,
  mở cái kế ở `onExited` (mẫu "consecutive snackbars" của MUI). Thông báo **chưa hiện** của cùng đơn được thay
  bằng bản mới nhất tại chỗ (burst: khách demo nhận ~1 `order:updated`/giây trong 30 giây; không gộp thì hàng
  đợi dài ~2 phút); không đụng cái đang hiện/đang đóng. Bỏ bản có `version` không mới hơn bản đã báo của cùng
  đơn. Nội dung `role="status"` (polite), không `alert`. "Xem" → `/orders/<id>`.
- **Khác**: số sản phẩm trên card = tổng `qty`; giờ theo `Asia/Ho_Chi_Minh` (D-102) và định dạng theo ngôn ngữ;
  tab nằm trên `?tab=`, đổi bằng `router.replace` (như D-046), giá trị lạ → "Đang xử lý".
- **Test**: test T17 render trang `/orders` sau đăng nhập nên có thêm `GET /me/orders`: thêm handler mặc định
  (rỗng) trong `src/test/msw.ts`, và 2 assertion `credentials` của `auth.test.tsx` chỉ xét request `/auth/*`
  (cố vấn duyệt). `FakeRealtimeClient.emitEvent` phát sự kiện tới handler đã đăng ký, không lọc version.
- Kiểm bằng mutation (T18): handler trong deps, bỏ cleanup, bỏ so version, `>=`, rời nhóm tại chỗ, bỏ abort,
  bỏ khoá request, bỏ suy ra loading, không hàng đợi, autoHide 2 giây, huỷ không lỗi, bỏ phát lại, chèn cuối,
  không kiểm trùng, không nghe resync, lỗi về `/login`, bỏ chèn khi vào tab, không gộp Snackbar, đường giảm
  chuyển động, bỏ `credentials` ở refresh/login, pulse khi tải, mất `customer` khi gộp: đều làm test đỏ.

## D-121 – Customer T19: chat widget, outbox ngoài `messages`, gộp trang mới nhất thay hold-and-replay
- **Tên action giữ `openChat`/`closeChat`** (T17, AppHeader và OrderDetailScreen đang dùng), không đổi thành
  `open`/`close` như phác thảo trong T19.md: đổi tên chỉ tạo diff ngoài phạm vi mà không thêm gì. ChatDispatch
  còn `send`, `retry`, `discard`, `loadOlder`, `retryLoad`, `setDraft`, `notifyTyping`; value là
  `controller.api` của class `ChatController` tạo một lần bằng `useState` (như `SessionCore`, D-117), nên
  identity không đổi theo state hay trạng thái kết nối.
- **Không có hook `useTyping`**: logic báo gõ (throttle 2 giây cạnh đầu, 3 giây ngừng gõ → `false`, gửi tin
  hoặc đóng widget → `false` ngay) nằm trong class `TypingEmitter` (`ChatContext.typing.ts`) do controller giữ.
  Class test được bằng đồng hồ giả mà không cần render; hook sẽ phải giữ timer trong ref và vướng luật
  `react-hooks/refs`.
- **Outbox tách khỏi `messages`**: tin đang gửi/lỗi là `OutboxEntry {clientId, text, createdAt, status}`;
  `messages` chỉ chứa tin server đã lưu. `chat:message` (server phát cho cả người gửi) hoặc ack ok có cùng
  `clientId` → bỏ mục outbox, thêm tin thật một lần; ack tới sau khi tin thật đã tới thì bị bỏ, ack lỗi tới
  sau đó cũng không biến tin đã lưu thành lỗi. "Gửi lại" dùng **cùng** `clientId` (server trả tin cũ nếu trùng,
  không tạo bản thứ hai). "Xoá" chỉ xoá ở client.
- **Không cần hold-and-replay** (khác D-120): ở D-120 ảnh chụp REST **thay** danh sách nên sự kiện tới giữa
  chừng bị đè. Ở đây `historyLoaded` **gộp** trang mới nhất với tin đang có (`mergeLatestPage`: hợp theo `id`,
  sắp `createdAt, id`), nên tin tới trong lúc request chạy vẫn còn; tin không đổi sau khi lưu (chỉ `readAt`,
  và bản có `readAt` thắng). Hệ quả có chủ ý: khi resync, tin **cũ hơn** tin cũ nhất của trang mới nhất bị bỏ
  (danh sách thu lại một trang, `hasMore` theo server), để không giữ khoảng trống không biết giữa phần cũ và
  trang mới; người dùng cuộn lên để tải lại.
- **Đếm chưa đọc**: `conversationLoaded` lấy `unreadByCustomer` của server rồi cộng các tin shop **đã nhận qua
  socket** mà chưa đọc: nếu `lastMessageAt === null` thì cộng tất cả, ngược lại chỉ tin có
  `createdAt > lastMessageAt` (tin đúng mốc đã nằm trong số của server). Giới hạn chấp nhận: hai tin cùng một
  mili giây với `lastMessageAt` mà chỉ một tin nằm trong ảnh chụp → đếm thiếu một. Sau đó: tin shop khi widget
  đóng hoặc tab ẩn → +1; đang mở và tab hiện → không tăng mà đánh dấu `readPending`. `chat:read` chỉ gửi khi
  `readPending`, đã kết nối và tab hiện; server không có gì thay đổi thì đã là no-op.
- **Prefill "Hỏi shop về đơn này"**: nháp rỗng (sau trim) → prefill; nháp đã bắt đầu bằng prefill → giữ nguyên
  (mở lại từ cùng đơn); nháp khác → `prefill + nháp`. Không cắt khi vượt 1.000 ký tự: bộ đếm và lỗi của
  Composer báo, người dùng tự sửa.
- **Lịch sử tải lười**: đăng nhập chỉ gọi `GET /me/conversation` (badge); trang tin mới nhất tải khi mở widget
  lần đầu hoặc khi có `chat:message` đầu tiên. Trạng thái `loading` khi mở lần đầu được **suy ra**
  (`historyStatus`), không đặt trong `opened`, nên action `opened` của T17 giữ nguyên hợp đồng.
- **Panel desktop không modal** (`role="dialog"`, `aria-modal="false"`): trang phía sau vẫn dùng được; Esc gắn ở
  `onKeyDown` của panel, không gắn `document`, nên Esc khi focus ở ngoài panel không đóng. Mobile là `Drawer`
  (modal) toàn màn hình; focus trả về phần tử đã mở (hoặc Fab) ở `onExited` vì Modal còn làm trơ phần còn lại
  của trang trong lúc chạy hiệu ứng đóng.
- **Vị trí với Snackbar đơn hàng (T18)**: Fab ở `bottom: 56px + 16px + safe-area` trên xs/sm (trên
  BottomNavigation), 24 px trên md. Snackbar đơn hàng trên xs/sm nâng lên
  `calc(64px + 56px + 16px + env(safe-area-inset-bottom))` để nằm trên Fab; md giữ nguyên (Snackbar ở giữa,
  Fab ở góc phải, không chồng).

## D-122 – T20: E2E bằng Playwright, endpoint tạo đơn chỉ cho E2E, coverage, project `serial`
- **Playwright 1.66.0, chỉ Chromium**, package riêng `@shoppulse/e2e` (`e2e/`, có trong
  `pnpm-workspace.yaml`). Package không có script `test` nên `turbo run test` không chạy E2E; chạy bằng
  `pnpm test:e2e` (build bản E2E rồi `playwright test`). `typecheck` và `lint` của package vẫn chạy trong CI
  thường.
- **Môi trường E2E chạy bản production build**, 3 tiến trình ở cổng riêng (server 4300, Admin 3300, Customer
  3301) để không đụng server dev. `NEXT_PUBLIC_API_URL/WS_URL` nhúng lúc build nên `build:apps` build riêng
  (ghi đè `.next`; chạy E2E xong muốn `next start` bản thường thì `pnpm build` lại). Admin build với
  `NEXT_PUBLIC_DEMO_TOOLS=true` như bản deploy (D-058) để có nút giả lập mất mạng.
- **Server E2E**: gọi thẳng `node dist/index.js` (không `pnpm start`, vì lệnh đó nạp `.env`), `NODE_ENV=test`
  (simulator luôn `paused`, dữ liệu chỉ đổi khi test đổi), DB riêng `apps/server/e2e.db` (`db:reset` mỗi lượt,
  `*.db` đã bị `.gitignore` chặn), `JWT_SECRET` sinh ngẫu nhiên mỗi lượt và không in ra log.
- **`E2E=true` bật 2 thứ, chỉ 2 thứ**:
  - `POST /__e2e/orders { customerEmail, count 1–10 }` → `201 { orders }`. Tạo đơn qua đúng
    `OrdersService.createOrder` (trừ kho, có `seq`, phát `order:created` như đơn thật), mỗi đơn 1 sản phẩm
    tồn kho cao nhất, qty 1. Router chỉ được gắn trong `createApp` khi cờ bật; tắt thì route không tồn tại
    (404 như mọi route lạ). Không cần đăng nhập, nên `parseEnv` **từ chối** `E2E=true` cùng
    `NODE_ENV=production`. Chỉ đúng chuỗi `true` mới bật (`1`, `TRUE`, `false` đều tắt).
  - Giới hạn đăng nhập `1000/phút` thay vì 5: mỗi test đăng nhập qua UI từ cùng một IP, refresh token xoay
    vòng nên không dùng chung `storageState` được; retry và `--repeat-each` sẽ gặp 429. Không có biến môi
    trường để chỉnh số này.
  - Lý do có endpoint thay vì để simulator tạo đơn: test cần đơn **của mình** (mã biết trước, đúng khách, đúng
    lúc) để chỉ khẳng định trên dữ liệu của chính nó; simulator ngẫu nhiên và đánh thức theo thời gian.
- **Hai project** thay vì một:
  - `parallel` (`fullyParallel`): mọi test tự tạo đơn, chỉ khẳng định theo mã đơn của mình, không đếm tổng;
    phủ định luôn đi sau một sentinel (sự kiện tới sau, theo thứ tự `seq`).
  - `serial` (`workers: 1`, `dependencies: ['parallel']`): Luồng 2, C7, C8, C9, C11 (seed chỉ có **một** tài
    khoản khách nên mọi test chat dùng chung một hội thoại; `chat:read` của test này làm hiện "Đã xem"/xoá
    "chưa đọc" mà test khác đang chờ) và C5 (banner "Có N đơn mới" đếm **mọi** đơn mới, test khác tạo đơn song
    song làm lệch số 3). `test.describe.configure({ mode: 'serial' })` một mình không đủ: nó chỉ xếp thứ tự
    trong một nhóm, còn với `--repeat-each` hay khi file khác chạy cùng lúc thì vẫn song song. Đánh đổi:
    project `parallel` có test đỏ thì project `serial` bị bỏ qua; và `--repeat-each` không lặp project là
    dependency (chạy `--repeat-each=3` thì `parallel` chạy 1 lần, `serial` 3 lần), nên săn flaky cho
    `parallel` thì chạy riêng `--project parallel --repeat-each=N`.
  - Test phải chờ bảng Orders có **dòng dữ liệu thật** trước khi đi offline: lúc tải, AntD render một dòng giữ
    chỗ, và nếu `GET /orders` còn đang chạy khi offline thì request lỗi, bảng ở trạng thái lỗi ("Không tải được
    danh sách đơn" + "Thử lại"), sự kiện bù không có cache để vá. Đây là cách Luồng 3 từng flaky 1 lần.
- **CI**: workflow riêng `e2e.yml`, chạy khi push `main` và ở PR có nhãn `e2e`. `workers: 1`, `retries: 1`,
  `failOnFlakyTests: true` (một test chỉ xanh ở lần retry vẫn làm job đỏ). Cache `~/.cache/ms-playwright`
  theo phiên bản Playwright; trúng cache chỉ cài thư viện hệ thống. Lỗi thì upload `playwright-report` và
  `test-results` (trace, video, screenshot).
- **`context.setOffline` không đóng WebSocket đang mở** (docs Playwright 1.66; Chromium có thể giữ message rồi
  giao bù). App không dựa vào điều đó: realtime-client nghe `offline` của `window` và tự đóng socket (D-052).
  Test mất mạng vì vậy khẳng định cả đường đi (socket cũ đóng, có socket mới, socket mới gửi `sync:since`),
  không chỉ "đơn hiện ra". Quan sát thêm: khi context còn offline, Chromium không báo `close` của socket trang
  đã tự đóng; sự kiện tới sau khi online lại, nên bước "socket cũ đã đóng" kiểm sau `setOffline(false)`.
- **Ngưỡng thời gian là phép đo của kịch bản**, không phải thời gian chờ cho ổn định: Luồng 1 ≤ 2 000 ms
  (T20; SPEC ghi 1 s, nới cho máy CI), C1 ≤ 1 000 ms (SPEC A1). Số đo ghi vào `testInfo.annotations`. Thời gian
  cố định khác chỉ có khi là phần của kịch bản: ack 5 s (C7), nút giả lập 10 s (C6), "đang gõ" tắt sau 3 s (C8,
  timeout 5 s). Không có `waitForTimeout`.
- **C7 dùng "mất ack" thay vì `setOffline`**: offline thì client không gửi gì (`NOT_CONNECTED`), gửi lại kiểu
  nào cũng chỉ ra một tin, nên không phân biệt được "Gửi lại dùng cùng `clientId`" (D-121). Test chặn frame
  server → trang chứa tin đó (ack và `chat:message` phát lại cho người gửi) bằng `routeWebSocket`.
- **Coverage**: `@vitest/coverage-v8@5.1.2` (pin trùng Vitest) cho `realtime-client` và `shared-types`, ngưỡng
  `lines: 70` trong `vitest.config.ts` của từng package; config đổi sang `defineConfig` vì `coverage` là tuỳ
  chọn cấp root (khi chạy qua `projects` ở root, Vitest bỏ qua coverage của project). CI in bảng coverage lên
  trang tóm tắt của run.
- **MSW**: `src/test/msw.ts` của 2 app thành thư mục `src/test/msw/` (`index.ts` giữ đúng các export cũ nên
  không import nào phải sửa; `factories.ts` dựng dữ liệu rồi `schema.parse`; `handlers.ts`). Fixture cũ không
  sửa, được canh bằng `fixtures.schema.test.ts` (chạy chúng qua schema shared-types).
- **Selector E2E** theo role/label; chỉ đọc class MUI/AntD (`Mui-active`, `.ant-select`) ở chỗ component thư
  viện không có role cho trạng thái đó, ghi lý do tại chỗ. Không thêm `data-testid` nào vào code app.

## D-123 – Lần tải đầu lỗi thì tự tải lại khi socket về `connected` (PR `feat/reload-on-reconnect`)
- **Bối cảnh:** TEST-PLAN §6 (T20). Mở trang khi đang offline hoặc server Railway đang ngủ, lần tải đầu của danh
  sách lỗi; sau khi nối lại, trang vẫn ở "Không tải được…" + "Thử lại" dù socket đã "Live".
- **Quy tắc chung (Admin và Customer):**
  - Kích hoạt khi trạng thái realtime chuyển từ khác `connected` sang `connected`: lần nối đầu của phiên
    (`connecting → connected`, ca server đang ngủ), sau `offline` hoặc `reconnecting`. Không theo `online` của
    trình duyệt: server ngủ không phát `offline`; socket `connected` nghĩa là server đã trả lời và token dùng được.
  - Chỉ tải lại phần **lỗi lần đầu**: lần tải gần nhất lỗi và **chưa từng có dữ liệu**. Đã có dữ liệu (kể cả khi
    lần tải lại nền lỗi: Admin "đang hiện dữ liệu cũ", Customer cảnh báo nhẹ) → không đụng. Đang tải → không đụng.
  - Một lần mỗi lần chuyển sang `connected`. Tải lại lỗi tiếp thì chờ lần nối sau hoặc "Thử lại"; không tự thử lại
    khi vẫn `connected` (tránh vòng lặp khi server lỗi kéo dài).
- **Admin** (`store/realtime/reloadOnReconnect.ts`, đăng ký trong `registerRealtimeListeners`): listener với
  `predicate` so `previous.connection.status`. Entry `rejected`, `data === undefined`, còn subscription
  (`api.util.getMiddlewareState().getSubscriptionCount`, API công khai của RTK 2.16) →
  `initiate(arg, { subscribe: false, forceRefetch: true })`. Không dùng `refetchOnReconnect` của RTK: nó tải lại
  **mọi** query còn subscription (kể cả đã có dữ liệu, việc của `sync:since`) và theo `online` của trình duyệt.
  - **Bảng endpoint tường minh** (`RELOADERS`, 8 endpoint query/infiniteQuery), mỗi dòng có kiểu riêng: `api` gốc
    khai báo `endpoints: () => ({})` nên tra theo tên sẽ phải ép kiểu. Test nạp mọi file có `injectEndpoints`
    trong `src` rồi so với `api.endpoints` lúc chạy: thêm endpoint mà quên khai thì đỏ.
  - `getMessages` (infinite) tải lại từ `initialPageParam` như lần đầu; sự kiện chat tới lúc đang tải vẫn do
    listener D-057 giữ và áp lại.
- **Customer:** `SocketApi.subscribeReconnect(cb)` (trong `SocketController`, tự nhớ trạng thái trước vì
  `onStatusChange` báo cả khi chỉ `attempt` đổi) và hook `useReconnected` (cùng khuôn `useResyncRequired`).
  `useMyOrders`/`useOrder`: `status === 'error'` → `reloadRequested` (về `loading` như "Thử lại"; `notFound` của
  404/400 là kết quả, không tải lại). `ChatProvider`: hội thoại hoặc trang tin mới nhất `error` → `retryLoad`
  (chỉ phần lỗi; trang tin cũ hơn lỗi thì đã có tin, không đụng). Reducer không đổi.
  - **Không render lại khi mạng chập chờn (D-117):** hook không đọc `ConnectionStatusContext`; callback đi qua
    `SocketContext` (value không đổi) và chỉ dispatch khi có phần lỗi (điều kiện đọc từ state đã commit qua ref
    của `useLatest`), nên danh sách đã có dữ liệu không render lần nào khi nối lại. Không dựa vào bail-out của
    `useReducer` (React vẫn gọi lại hàm component). Khe "REST đầu ↔ kết nối đầu" của D-120 với danh sách đã có
    dữ liệu vẫn không xử lý (ngoài phạm vi: đã có dữ liệu thì không đụng).
- **Tương tác:** nối lại có `lastSeq > 0` thì `sync:since` chạy song song với request tải lại; sự kiện bù tới lúc
  request đang chạy: Customer hold-and-replay (D-120) / gộp trang (D-121); Admin entry lỗi lần đầu không có `data`
  nên listener vá cache bỏ qua, ảnh chụp REST là bản đầy đủ. `sync:since` lỗi → `resyncRequired`: Admin
  `invalidateTags` gặp request đang chạy thì RTK không gửi thêm; Customer `reloadRequested` huỷ request của ta và
  gửi request mới (tối đa 1 request thừa, đã huỷ). D-116/D-119 không đổi: socket chỉ kết nối sau `authenticated`.
  Request tải lại đi qua `baseQueryWithReauth`/`apiFetch` (mutex refresh D-104, D-045).
- **Giới hạn chấp nhận (cố vấn duyệt):** request lần đầu còn **đang chạy** lúc socket về `connected` rồi mới lỗi
  thì không có lần `connected` nào sau đó → người dùng vẫn bấm "Thử lại" như trước. Không thêm cơ chế tự thử lại,
  vì dễ thành vòng lặp khi server lỗi kéo dài.
- **Test:** Admin `reloadOnReconnect.test.tsx`; Customer thêm vào `OrdersScreen.test`, `OrderDetailScreen.test`,
  `ChatContext.test`, `socket.test`, `renderCount.test`. Ca "không request thừa" dùng sentinel: một query khác lỗi
  lần đầu trong cùng cây (Admin `getOrder`, Customer hội thoại chat) được tải lại thì lượt nối đó đã chạy xong;
  Admin còn kiểm đồng bộ `getRunningQueriesThunk` ngay sau dispatch. E2E `offline-recovery.spec.ts` (project
  `parallel`): giữ `GET /orders` đầu, offline, cho request lỗi mạng, online → bảng tự hiện, đúng 1 request tải lại.
  Mutation: TEST-PLAN §5.5.

## D-124 – T21: đo hiệu năng (Profiler bản `--profile`, `render-burst`, Lighthouse, bundle) và quét axe trong E2E
- **Bối cảnh:** SPEC A5 (burst: Profiler cho thấy số render giảm), C6 (Lighthouse mobile a11y ≥ 90), yêu cầu phi
  chức năng về hiệu năng. Cần số đo lặp lại được, ghi rõ điều kiện, không dựa vào cảm nhận.
- **Đo render bằng `React.Profiler` (Admin, `features/perf`):**
  - `RenderCounter id=…` bọc `OrdersTable` (`orders-table`) và trang Overview (`overview`, `overview.kpi`,
    `overview.chart`, `overview.lowstock`, `overview.feed`). Store mức module (`renderStats`), không qua Redux
    (không làm phát sinh render để đo render) và không qua Context.
  - Chỉ bật khi `demoToolsAvailable()` **và** switch "Bộ đếm render" (Cài đặt → Hiệu năng). Switch lưu
    `sessionStorage`, mặc định tắt sau mount (server snapshot `false`, không lệch hydration). Ngoài điều kiện đó
    `RenderCounter` trả thẳng `children` và không gắn `window.__SHOPPULSE_PERF__`.
  - HUD góc phải dưới: bảng commit/tổng/max theo vùng, làm mới mỗi 1 giây (không theo từng commit, để HUD không tự
    thêm render vào phép đo), không phải live region (không `aria-live`/`role="status"`: đọc lên mỗi giây gây
    nhiễu trình đọc màn hình).
  - **Bản production thường không gọi `onRender`** (react-dom production không có code profiling). Đo bằng bản
    `next build --profile` (Next alias `react-dom/client` sang bản profiling, chạy được với Turbopack). HUD báo
    "Profiler không đo" khi `RenderCounter` đã mount mà không nhận commit nào. Bản deploy không đổi.
- **`scripts/perf` = package `@shoppulse/perf`** (trong `pnpm-workspace.yaml`, có lint/typecheck/test như package
  khác). `lighthouse@13.8.0` và `@playwright/test@1.66.0` ghim phiên bản (cùng bản với E2E). Chỉ chạy local.
  - Môi trường riêng: server 4400, Admin 3400, Customer 3401; DB `perf.db` seed lại mỗi lần; simulator `paused` lúc
    khởi động; `JWT_SECRET` sinh ngẫu nhiên. Không chạy song song với dev/E2E (cookie `localhost` chung, D-110;
    và máy bận thì số sai).
  - **`render-burst`:** mỗi lượt F5 ở Settings → bật bộ đếm, đặt "Batch sự kiện" (bật 250 ms / tắt 0 ms, D-053) →
    sang trang đo bằng menu (F5 đưa batch về 250) → chờ dữ liệu → CPU throttle (mặc định 4×) → `burst` → đo
    **10 giây đầu của burst 30 giây** (thời lượng là kịch bản, có comment) → `paused`, chờ trang nhận
    `simulator:mode`. mỗi điều kiện 1 lượt khởi động + 5 lượt, thứ tự ABBA (cân bằng độ trôi
    tuyến tính, ABAB dồn về điều kiện đi sau); bảng `median (min–max)`, ⚠ khi
    biên độ > 20% và lệch ≥ 5 đơn vị (tỉ lệ commit/sự kiện: ≥ 0,05), để số nhỏ không bị ⚠ oan. Kèm số sự kiện đơn trang thật sự nhận (đếm frame WebSocket), LoAF và rAF/giây.
  - **Headless mặc định** (lệch plan ban đầu là headed): cửa sổ Chromium có giao diện trên macOS bị giảm tốc khi
    bị che hoặc không focus, làm số rAF/LoAF sai. `--headed` chỉ để xem.
  - **Lighthouse qua Playwright:** `launchPersistentContext` + `--remote-debugging-port`, Lighthouse mở tab trong
    chính profile nên có cookie đăng nhập (context tạo bằng `newContext()` thì không). Lighthouse 13 mặc định chỉ xoá
    cache/service worker trước mỗi lượt, không xoá cookie/localStorage, nên không cần `disableStorageReset`. Đăng
    nhập xong đóng mọi tab app trước khi đo (tránh hai tab xoay vòng refresh token, D-018). Lượt kết thúc ở trang
    đăng nhập bị loại; lượt median bằng `computeMedianRun`.
  - **Bundle:** Next 16 không in "First Load JS" sau `next build`; số lấy từ
    `.next/diagnostics/route-bundle-stats.json`, gzip/brotli tự tính. Xem module dùng `next analyze` (Turbopack);
    không dùng `@next/bundle-analyzer` (chỉ chạy với Webpack).
- **Quét axe trong E2E (`e2e/tests/a11y.spec.ts`, project `parallel`, `@axe-core/playwright@4.14.1`):** Admin
  `/admin/login`, `/admin`, `/admin/orders` (không mở Drawer), Drawer chi tiết đơn đang mở; Customer `/orders`,
  `/orders/[id]`, widget chat đang mở; mỗi màn theme sáng và tối. Luật WCAG 2.0/2.1/2.2 A + AA. Đỏ khi có vi phạm
  `serious`/`critical`; `moderate`/`minor` ghi annotation. Số kết quả `incomplete` (axe không tự kết luận, chủ yếu
  `color-contrast` trên nền chồng lớp và `target-size`) cũng ghi annotation và attachment: đó là danh sách phải kiểm tay. Chạy cùng E2E trên CI. axe không thay được thử tay bằng trình đọc màn hình.
  - Quét với `prefers-reduced-motion: reduce` và chờ các Web Animation có điểm dừng chạy xong (Drawer, mask,
    widget chat): đơn của test song song trượt vào feed, hoặc Drawer đang mở dần, làm axe đọc màu pha với nền.
- **Sửa a11y trong PR (chỉ token màu, nhãn, markup):**
  - Admin `theme/tokens.ts`, mỗi theme một bộ: chữ mô tả/cấp 3 (0,45 → 0,58 sáng, 0,55 tối), placeholder, link
    (sáng: màu thương hiệu; tối: tint sáng, vì algorithm tối giữ màu thương hiệu tối, đủ cho nền nút chữ trắng
    nhưng không đủ cho chữ), `colorPrimaryText` tối (logo dùng token này thay `colorPrimary`), mục menu đang chọn
    tối, đỏ (`#cf1322` sáng; ở tối chỉ đổi trong `Button` và `Tag`: đỏ sáng hơn, nút danger chính dùng chữ tối), màu chữ `Tag` (preset và
    trạng thái, chỉ trong `Tag`). Test `tokens.test` tính tỉ lệ tương phản từ `theme.getDesignToken`.
  - Admin `AccountMenu`: `aria-label` chứa email đang hiện (WCAG 2.5.3).
  - Admin đăng nhập: nút hiện/ẩn mật khẩu (icon 14 px) nới vùng bấm lên 24 × 24 bằng padding + margin âm, icon
    nằm trên `<input>` (WCAG 2.2 2.5.8); vị trí icon, ô nhập và viền focus không đổi (cố vấn chọn, thay vì tắt nút).
  - `tokens.test`: hai theme phải giống nhau trừ `ALLOWED_THEME_DIFF` (đúng các token màu chữ cố ý đổi), mỗi token
    trong danh sách thật sự khác nhau và đạt 4,5:1 ở theme đặt nó.
  - Customer: `contrastThreshold: 4.5` (MUI chọn chữ tối khi chữ trắng < 4,5:1: Chip info/warning); Fab chat chỉ
    render `Badge` khi có tin chưa đọc (Badge ẩn vẫn giữ số cũ trong DOM).
  - HUD vẽ khung bằng token thay `Card`: `Card` kéo `Tabs` vào chunk shell, làm Orders, Inventory, Inbox (trang
    vốn không dùng `Card`) tăng 43,4 KB thô (~13 KB gzip ước lượng), đo bằng `bundle --compare` giữa 6824a63^ và
    6824a63 (build cùng env).
- **Cách đo sau review phương pháp (PR #40):** cửa sổ đo bằng nhau theo đồng hồ của trang (gửi `paused` đúng mốc,
  chờ trang nhận, rồi chỉ giữ commit/rAF/LoAF/sự kiện trong `[resetAt, resetAt + 10 s]`); mỗi lượt ghi trễ đọc số và
  `paused → trang nhận`, lượt > 500 ms đánh dấu ⏱; lượt nền (simulator paused); đếm action Redux qua móc devtools
  của RTK (init script, không sửa app) và gán mỗi commit cho action ngay trước nó (≤ 100 ms); cảnh báo pin, HEAD
  khác build, cây bẩn; `--no-hud`.
- **Vì sao Orders batch bật là ~225 commit/10 s, không phải ~80 như plan ước:** (lần đo 2026-12-22, máy chạy pin,
  số thử)
  - Nền (simulator paused 10 s): 0 commit ở mọi vùng. Không có commit do đồng hồ hay hẹn giờ khi yên.
  - Plan tính 40 lô × 2 commit (D-053). Thực tế 33 lô/10 s (`socket/eventsReceived`), vì cửa sổ 250 ms bắt đầu ở sự
    kiện đầu tiên của lô nên các lô cách nhau hơn 250 ms.
  - Hết highlight (`newOrders/highlightsExpired` của `useHighlightedOrders`, 2 giây sau mỗi lô có `order:created`):
    26 action, **78 commit** (3 commit mỗi lần).
  - Lô sự kiện (`socket/eventsReceived` rồi listener vá cache, `cacheEntriesUpserted`): **139 commit**, khoảng 4 mỗi
    lô thay vì 2.
  - 142/225 commit là `nested-update`: setState trong layout effect của cây con ngay sau commit do Redux (cây con
    là AntD `Table`). Bỏ phần dây chuyền này thì còn ~83, gần mức plan ước cộng thêm phần hết highlight.
  - Batch tắt: không có action hết highlight nào vì reducer của `eventsReceived` đã xoá highlight hết hạn trước khi
    hẹn giờ kịp chạy. Trang chỉ xử lý được ~300/500 sự kiện đơn trong 10 s, tồn ~200 sự kiện và trễ ~6,5 s lúc hết
    cửa sổ: đây là kết quả đo, không phải lỗi đo.
  - Overview batch bật: 65 commit của vùng `overview` không có action Redux nào ngay trước, khớp với animation đếm số
    của KPI (state nội bộ). Đề xuất tối ưu (nested-update của bảng, highlight, KPI) để PR riêng.
- **Ghi nhận, không sửa ở đây:** Admin không có live region cho đơn mới (feed Overview, bảng Orders trang 1) và
  cho đổi trạng thái tới từ realtime (tab/admin khác); chỉ thao tác của chính mình có `message` (role `alert`).
  Làm ở PR live region riêng (D-125, đã làm).
- **Không tối ưu trong PR này:** số đo đầu là mốc "trước"; mỗi tối ưu là PR riêng có số trước/sau cùng điều kiện.

## D-125 – Admin: live region cho đơn mới và đổi trạng thái tới qua realtime (PR `fix/admin-live-region`)
- **Bối cảnh:** SPEC Accessibility ("Live region `aria-live="polite"` thông báo đơn mới và đổi trạng thái"); T21
  ghi nhận Admin chưa có (D-124). Yêu cầu của cố vấn: polite, một câu cho mỗi lô, giới hạn tần suất (burst 50 sự
  kiện/giây không đọc liên tục), không đọc khi tab ẩn.
- **Một node trong AdminShell** (`features/announcements/OrderLiveRegion`), cạnh `PerfHud`, ngoài mọi
  `RenderCounter`. `div aria-live="polite" aria-atomic="true"`, ẩn bằng mẫu visually-hidden chuẩn, luôn có trong
  DOM. Không `role="status"` (đã có `getByRole('status')` ở nơi khác). Mỗi câu là một `<span key>` mới, nên câu
  giống câu trước ("1 đơn mới" hai lần) vẫn được đọc.
- **Phạm vi:** chỉ bật ở `/admin` (feed Overview) và `/admin/orders` (bảng, kể cả khi Drawer đang mở, `?order=`).
  Lý do: ngang với người dùng mắt thường; Inbox/Inventory/Settings không hiện đơn. Rời hai trang này: gỡ listener,
  huỷ câu đang chờ, xoá text (quay lại không đọc câu cũ).
- **Nguồn dữ liệu:** `dispatch(addListener({ actionCreator: eventsReceived }))` trong effect của component (cùng
  khuôn `useInboxRealtime`, D-057). Text là state cục bộ: không slice, không action Redux mới, không Context, không
  sửa `store/realtime/**`.
- **Câu chữ** (theo đơn, không theo sự kiện): "3 đơn mới, 1 đơn đổi trạng thái" / "3 đơn mới" / "2 đơn đổi trạng
  thái". Đúng 1 đơn đổi trạng thái và 0 đơn mới (sau khi cộng dồn) → "Đơn SP1024 chuyển sang Đang giao": mã như
  bảng hiển thị (không thêm `#`), nhãn từ `ORDER_STATUS_LABEL` (cùng nhãn với Tag); Admin không có i18n. Đơn vừa
  tạo rồi đổi trong cùng câu chỉ tính là mới; một đơn đổi nhiều lần tính một, giữ trạng thái của version cao nhất.
  `order:created` của đơn đã có trong cache không tính.
- **Không đọc thay đổi của chính mình** (đã có `message.success`): chỉ tính `order:updated` có `version` lớn hơn
  hẳn version lớn nhất của đơn đó trong cache `getOrders`/`getOrder` của state **trước** lô
  (`getOriginalState()`; listener vá cache D-053 đã ghi version mới khi effect này chạy). Cùng quy tắc với D-054:
  sự kiện của lần đổi mình làm có version bằng version tạm (`saving`) hoặc bằng bản ack đã gộp. Đơn không có trong
  cache vẫn đọc (tab/admin khác, simulator).
  - **Ca hiếm (D-054):** refetch hạ cánh trong lúc chờ ack với bản cũ hơn sự kiện thì thay đổi của chính mình có
    thể bị đọc **một lần**, trùng với `message.success`. Chấp nhận: không có trường người đổi trong payload.
- **Giới hạn tần suất 5 giây, cạnh đầu + cạnh cuối** (`ANNOUNCE_MIN_INTERVAL_MS`): lô tới khi đã yên ≥ 5 s → đọc
  ngay; lô tới trong lúc chờ → cộng dồn, đọc một câu khi hết 5 s. Câu dài nhất đọc ~2–3 s ở tốc độ mặc định; 5 s
  chừa khoảng nghỉ để hàng đợi polite (NVDA xếp hàng) không dồn. Burst 30 s → tối đa 7 câu (thay vì >120 lô ở batch
  250 ms hay ~1 500 sự kiện khi tắt batch).
- **Tab ẩn** (`document.visibilityState`): lô tới lúc ẩn bị bỏ, không cộng dồn; tới hẹn mà tab ẩn → bỏ phần đang
  chờ. Hiện lại **không tóm tắt**: lúc chuyển tab trình đọc màn hình đang đọc tiêu đề trang, và số đếm sau thời gian
  vắng không dùng được; banner, feed, chuông vẫn giữ trạng thái.
- **`NewOrdersBanner` không còn là live region** (phương án A, thay một dòng của D-053): trước đây `role="status"`
  đọc lại "Có N đơn mới" mỗi lô, trùng câu của live region và không bị giới hạn khi burst. Alert của AntD 6.7.4 mặc
  định `role="alert"` và chép cả key `role` có giá trị `undefined` (`pickAttrs`), nên truyền `role={undefined}` để
  thẻ không có `role`. Banner vẫn hiện, nút "Xem" vẫn bấm được. `OrdersPage.realtime.test` đổi cách tìm banner
  (theo chữ) và thêm assertion không có thuộc tính live: đổi theo hành vi mới, cố vấn đã duyệt.
- **Số đo T21 (D-124):** thêm 0 commit vào `orders-table`/`overview`: region ở ngoài các Profiler đó, `setState`
  chỉ render lại chính nó; lần đọc ở cạnh đầu cùng task với lô; cạnh cuối ≤ 1 commit/5 s chỉ ở region. Không thêm
  action Redux trong cửa sổ đo (`addListener` chỉ dispatch lúc mount). Test M12 kiểm bằng `Profiler` bọc trang
  Orders. Không chạy lại `render-burst` (cố vấn: M12 là đủ).
- **Test:** `OrderLiveRegion.test` (17, ghi câu bằng `MutationObserver`: mỗi node chèn vào vùng là một lần đọc;
  đồng hồ giả cho giới hạn tần suất, có comment), `orderAnnouncements.test` (10). Không thêm E2E: logic đã phủ ở
  jsdom với store/listener thật; E2E không kiểm được giọng đọc hay tab ẩn; `a11y.spec` (axe) quét markup của region.
  Mutation M1–M13: TEST-PLAN §5.7.

## D-126 – `lint` và `build` chờ `typecheck` của cùng package (PR `ci/turbo-task-order`)
- **Bối cảnh:** `typecheck` của Admin/Customer chạy `next typegen`, ghi `.next/types` và `next-env.d.ts`. Trước đây
  `lint` có thể chạy trước nên thiếu `PageProps` (CI đầu của PR #38 đỏ), còn `next build` và `next typegen` cùng ghi
  `.next/types` gây TS6053 (đã gặp ở T22A).
- **Quyết định:** `lint` và `build` có `dependsOn: ["typecheck"]` (build giữ `^build`). `typecheck` khai báo
  `outputs: [".next/types/**", "next-env.d.ts"]` để khi trúng cache turbo vẫn khôi phục file type cho `lint`.
- **Đừng gỡ:** race không tái hiện ổn định; xoá `dependsOn` thì CI sẽ đỏ ngẫu nhiên trở lại. Cái giá là lint và
  build chờ typecheck của cùng package vài giây.

## D-128 – Test Admin/Customer chờ tối đa 5 s (`asyncUtilTimeout`), khẳng định phủ định dùng mốc (PR `test/flaky-batch`)
- **Bối cảnh:** CI đỏ ngẫu nhiên, mỗi lần một test khác (E4 Inbox, Stepper `OrderDetailScreen`, `OrdersPage.optimistic` (6)),
  và local cũng đỏ khi turbo chạy test cùng typecheck/lint/build (`ChatPane.send`, `Composer`). Các test này cùng một kiểu:
  `findBy*`/`waitFor` với 1 s mặc định chờ kết quả của một vòng REST qua MSW rồi render. Đo bằng đầu dò tạm trong
  `pnpm turbo run typecheck lint test build --force`: lần chờ tải đầu tới 1489 ms ở local (10 lõi), trên CI test đỏ sau
  1821 ms. Log CI cho thấy test đã chạy chồng lên typecheck/lint/build từ trước D-126, và các file có `Profiler` (T21)
  không chậm đi; thứ làm hết khoảng dư là tải chung tăng dần (ví dụ `InboxPage.test` 10 s → 14–16 s trên CI).
- **Quyết định:** `configure({ asyncUtilTimeout: 5_000 })` trong `apps/admin/src/test/setup.ts` và
  `apps/customer/src/test/setup.ts`, chỉ ở hai chỗ đó. Đây là trần chờ: điều kiện đạt sớm thì xong sớm, nên test xanh
  không chậm đi. `testTimeout` giữ 15 s (lỗi vẫn là lời báo của `waitFor`, không phải hết giờ của test); không retry.
- **Khẳng định phủ định:** không viết "chờ cho tới khi hết giờ rồi coi là không có" (`rejects` của `findBy*`/`waitFor`).
  Chờ một mốc kết quả (sentinel: request đã về, phần tử khác đã hiện) rồi `queryBy*` một lần. `waitFor` chờ phần tử
  **biến mất** vẫn dùng được: nó qua khi đạt điều kiện, không dựa vào hết giờ.
- **Không phải lý do timeout:** đếm render mà lệch theo thời điểm thì tìm nguồn commit, không nới. Ví dụ `next/link`
  trong jsdom (không có `IntersectionObserver`) tự commit qua `setTimeout(1)`; test đếm commit của AppBar cho jsdom
  một `IntersectionObserver` không bao giờ báo giao nhau.

## D-131 – Quét secret trong CI bằng gitleaks trên toàn lịch sử (T22, PR `ci/secret-scan`)
- **Bối cảnh:** CI chưa có bước quét secret nào. Tiêu chí cũ của T22 ("`git log -p | grep -i secret` sạch") không
  dùng được: `JWT_SECRET`, `TEST_JWT_SECRET` và chữ "secret" trong comment có khắp lịch sử, nên lệnh luôn khớp.
  Repo public, server chỉ có một secret (`JWT_SECRET`, đặt trên dashboard Railway).
- **Quyết định:** workflow `.github/workflows/secret-scan.yml` (PR, push `main`, `workflow_dispatch`):
  - **gitleaks CLI** bản phát hành chính thức, ghim phiên bản và SHA-256 (`sha256sum -c`), không dùng action của
    bên thứ ba (không chạy code ngoài với `GITHUB_TOKEN`). `actions/checkout` với `fetch-depth: 0`; gitleaks quét
    lịch sử mọi nhánh đã fetch, `--redact` để log không in giá trị.
  - `.gitleaks.toml`: toàn bộ luật mặc định + luật `shoppulse-jwt-secret-literal` (gán literal ≥ 32 ký tự cho
    `JWT_SECRET`, đúng độ dài tối thiểu `env.ts` đòi hỏi), vì luật chung dựa vào entropy có thể bỏ sót.
  - Allowlist chỉ theo **đúng giá trị** của fixture công khai `TEST_JWT_SECRET` (`apps/server/test/setup.ts`), không
    theo thư mục: một secret thật đặt cạnh fixture vẫn bị bắt. Mật khẩu demo công khai không cần allowlist.
  - `scripts/ci/check-tracked-files.sh`: đỏ khi `.env*` (trừ `.env.example`), file SQLite (`.db`, `-wal`…), `.pem`,
    `.key`, `.p12`, `.pfx` bị track. gitleaks đọc nội dung, không kiểm tên file.
  - `scripts/ci/secret-scan-selftest.sh` chạy mutant S1–S6 trên mỗi lần CI: repo git tạm trên runner, secret giả
    sinh lúc chạy (`openssl`), không nằm trong repo, không được push. S1 token dạng GitHub PAT đã bị xoá ở commit
    sau (vẫn đỏ: quét lịch sử, không chỉ cây hiện tại), S2 khoá RSA PEM trong file `.txt`, S3 `JWT_SECRET` base64
    trong `.env.example`, S4 `.env` bị track, S5 `.db` bị track, S6 repo này với cấu hình bỏ allowlist (đỏ ở
    fixture: allowlist là cần thiết và hẹp). Có repo đối chứng K không có secret phải xanh. gitleaks chạy với
    `--exit-code 3` trong self-test để tách "có phát hiện" khỏi lỗi chạy (exit 1), và kiểm đúng `RuleID`.
    S7 (lịch sử thật, cấu hình thật, phải xanh) là bước scan chính.
- **Bổ sung sau QC (Q27):** luật `shoppulse-jwt-secret-literal` bắt cả giá trị dự phòng `JWT_SECRET ?? "…"`,
  `JWT_SECRET || '…'` và `${JWT_SECRET:-…}`. Self-test thêm S8a–S8c (ba dạng đó), S9 (fixture thật cạnh một secret
  trong `apps/server/test/leak.ts` → đúng 1 phát hiện, ở `leak.ts`), K2 (chỉ fixture → xanh) và S10 (mọi lệnh
  `gitleaks git` trong workflow có `--redact`). S9 và K2 chứng minh allowlist hẹp theo giá trị, không theo thư mục.
- **Nếu scan ra secret thật trong lịch sử:** repo đã public nên đổi secret trên dashboard; không viết lại lịch sử.
- **Loại:** script `grep` riêng (phủ hẹp, tự giữ regex); `gitleaks-action` (chạy code bên thứ ba với token, mặc định
  chỉ quét commit của PR/push).
- **Đổi phiên bản gitleaks:** đổi `GITLEAKS_VERSION` và `GITLEAKS_SHA256` (lấy từ `gitleaks_<v>_checksums.txt` của
  release), chạy lại workflow; self-test phải vẫn xanh.

## D-129 – Ô tìm kiếm Orders không ghi đè chữ đang gõ khi `useSearchParams` về trễ (PR `fix/admin-search-sync`)
- **Bối cảnh:** `OrderFiltersBar` ghi URL bằng `replaceState` (URL đổi ngay), còn `useSearchParams` của Next về sau
  một Transition. Khối đồng bộ cũ `if (filters.q !== syncedQ) setText(filters.q ?? '')` coi mọi lần `filters.q` đổi
  là thay đổi từ ngoài. Gõ tiếp ngay sau Enter (hoặc sau debounce) mà state của lần trước chưa về thì chữ bị ghi đè
  và debounce của chữ mới bị huỷ. Đây là nguyên nhân E2E C6 đỏ trên CI (PR #45). Thêm nữa, Enter và debounce so với
  `filters.q` có thể đã cũ: URL `q=A`, Enter B rồi Enter A trước khi state về thì lần A không được ghi.
- **Quyết định:**
  - **(a) Hàng đợi.** `pending` (state) giữ các giá trị `q` mà chính ô đã ghi lên URL, theo thứ tự. Khi `filters.q`
    về (khối "điều chỉnh state khi prop đổi" trong render): nếu giá trị có trong hàng đợi thì là của ô, bỏ phần tử
    khớp **đầu tiên** và mọi phần tử trước nó, giữ chữ đang gõ. Nếu không có thì là thay đổi từ ngoài (Back/Forward,
    banner đơn mới, link): xoá hàng đợi, ô theo URL. Ô ghi theo thứ tự, nên giá trị gửi trước một giá trị đã về sẽ
    không về nữa (Next có thể gộp nhiều lần ghi). Lấy khớp đầu tiên để thứ tự về lần lượt A, B, A vẫn khớp từng cái.
    Hàng đợi là state, không phải ref, vì render đọc nó (`react-hooks/refs`). Ghi vào hàng đợi chỉ trong handler và
    callback timer, và chỉ khi URL thật sự đổi. Không dùng quy tắc theo focus. Không chỉ nhớ giá trị gửi gần nhất.
    Nút "Xoá lọc" của thanh lọc tự xoá hàng đợi và ô, vì bấm trước khi state về thì `filters.q` có thể không đổi.
  - **(b) Không có race giữa `setPending` và Transition của Next.** `setPending` và `replaceState` chạy trong cùng
    một handler hoặc callback timer, nên React gom chung (automatic batching). Cập nhật router của Next là
    Transition, ưu tiên thấp hơn, nên hàng đợi luôn có giá trị trước khi `filters.q` mới tới render. Test H2 (hook
    thật, `pauseUrlSync`) kiểm gián tiếp điều này.
  - **(c) URL thật quyết định có ghi hay không.** `submit` gọi `setFilters` với hàm cập nhật so với URL hiện tại
    (`locationNow`). Hàm trả `null` thì không ghi URL, không về trang 1. `setFilters` trả `boolean` (đã ghi hay
    chưa). Debounce không đọc hàng đợi hay `filters.q`.
  - **Debounce chỉ bắt đầu từ lần gõ của người dùng** (bộ đếm `edits` tăng ở `onChange` của ô). Ô đổi theo URL
    từ ngoài, nút "Xoá lọc" và lúc mount không đặt hẹn giờ, và đặt `edits` về 0 (huỷ hẹn giờ đang chờ). Nhờ vậy
    thay đổi từ ngoài không bị gửi lại URL (ví dụ Back sang `q=Z` rồi bấm "Xem đơn mới" trong 300 ms).
- **Rủi ro còn lại (d):**
  - Hàng đợi có thể còn phần tử thừa sau khi Next gộp (URL `q=A`, Enter B, Enter A, chỉ một lần commit nên
    `filters.q` không đổi). Chỉ ảnh hưởng khi một thay đổi từ ngoài trùng đúng giá trị thừa (ví dụ Back về `q=B`):
    ô giữ chữ đang gõ thay vì theo URL. URL vẫn đúng, và gõ tiếp vẫn được ghi (test 10). Phần thừa bị xoá ở lần
    về kế tiếp của ô, hoặc ở thay đổi từ ngoài không có trong hàng đợi.
  - Khe khoảng 150 ms khi bấm "Xoá lọc" ở bảng rỗng hoặc Back ngay lúc một lần tìm đang chờ, mà `filters.q` không đổi:
    ô có thể giữ chữ cũ. URL vẫn đúng. Bịt hẳn thì phải đưa sự kiện từ `OrdersPage`/`OrdersTable` vào, vượt phạm vi.
- **Test và mutation:** `OrderFiltersBar.test.tsx` (10 test, đồng hồ giả). Mutant S1–S10 trong mô tả PR.

## D-127 – Admin theme tối: `colorError` toàn cục đạt 4,5:1, chữ tối trên nền đỏ (PR `fix/admin-dark-error-contrast`, thay phần đỏ tối của D-124)
- **Bối cảnh:** D-124 chỉ đổi đỏ của theme tối trong `Button` và `Tag`. Những chỗ khác dùng đỏ mặc định của
  `darkAlgorithm` (seed `#ff4d4f` → `#dc4446`): chữ lỗi form (`.ant-form-item-explain-error`), `Typography
  type="danger"`, Steps của đơn huỷ. Màu này chỉ đạt 4,35:1 trên nền container `#141414` và 3,89:1 trên nền nổi
  `#1f1f1f`. Axe không bắt được vì không trang nào được quét khi đang có lỗi form.
- **Quyết định:**
  - **Seed `colorError` của theme tối là `#ff7875`** (red-4 của bảng màu đỏ AntD, test so với
    `getDesignToken().red4`). Áp toàn cục. Algorithm tối pha 15 % nền nên map token ra `#dc6966`.
    Số đo (WCAG 2):

    | Màu chữ | `#141414` container | `#1f1f1f` nền nổi | `colorErrorBg` (Tag) | `#000` trang |
    | --- | --- | --- | --- | --- |
    | `#dc4446` (mặc định cũ) | 4,35 | 3,89 | 4,01 | 4,96 |
    | `#dc6966` (seed red-4) | 5,49 | 4,91 | 4,88 | 6,26 |

    Token dẫn xuất mới: hover `#e89590`, active `#ad5553`, `colorErrorBg` `#2c1b1c`, `colorErrorBorder` `#5b3231`.
    KPI giảm (`colorErrorTextHover`) đổi `#e86e6b` → `#e89590`. Cố vấn chấp nhận màu hồng hơn này (Q32).
  - **Bỏ ghi đè đã thừa:**
    - bỏ `Button.colorError/colorErrorHover/colorErrorActive`: đúng bằng giá trị dẫn xuất, nút danger không đổi
      pixel nào;
    - bỏ `Tag.colorError` (`#f37370`): Tag "Mất kết nối" giờ là 4,88:1.

    **Giữ `Button.dangerColor`** (chữ tối, 5,65:1): chữ trắng trên `#dc6966` chỉ 3,36:1.
  - **Chữ tối trên nền đỏ cho Badge và Dropdown** (`colorTextLightSolid: 'rgba(0, 0, 0, 0.88)'`, theme tối): số đếm
    Badge (chuông, Inbox) và mục danger của Dropdown khi hover vẽ chữ trắng trên `colorError`. Với đỏ mới, chữ
    trắng tụt từ 4,24 xuống 3,36:1; chữ tối đạt 5,65:1. Cùng luật với nút danger chính: nền đỏ sáng thì chữ tối.
    Chỗ dùng `colorTextLightSolid` trong antd 6.7.4:
    - `badge/style/index.js:285` (`badgeTextColor`, dùng ở 108/119/122: số đếm và link trong số đếm);
    - `badge/style/ribbon.js:45`: chữ `Badge.Ribbon`. Ribbon nhận chung ghi đè của `Badge`, vì cssinjs-utils lấy
      tên đầu `'Badge'` của `['Badge', 'Ribbon']` (`genStyleUtils.js:108-110`). Ở theme tối chữ Ribbon sẽ tối trên
      nền tím, 2,63:1. App không dùng Ribbon. Có comment tại chỗ ghi đè: không dùng `Badge.Ribbon`, hoặc đổi cách
      ghi đè trước khi dùng. Không thêm test chặn (Q34);
    - `dropdown/style/status.js:21`: chỉ mục danger khi hover. Menu bên trong có style riêng, không bị ảnh hưởng.
- **Chấp nhận, không sửa ở đây:**
  - Hover/active dưới 4,5:1 là trạng thái tạm thời, axe không quét, và không tệ hơn trước:
    - `colorErrorActive` `#ad5553` 3,30:1 trên nền nổi;
    - chữ đỏ trên nền hover `controlItemBgHover` 4,45:1.
  - Nút primary khi hover: chữ trắng 3,77:1 (sáng, `#7d72f2`) / 4,39:1 (tối, `#7369dc`). Lỗi có từ trước, lộ ra khi
    E2E click nút "Đăng nhập". Sửa ở PR riêng `fix/admin-primary-hover-contrast`. Vì vậy E2E mới submit bằng Enter.
- **Test:**
  - `tokens.test`:
    - chữ đỏ (`colorError`, `colorErrorText`) ≥ 4,5:1 trên nền container, nền nổi và nền trang, cả hai theme;
    - seed tối là red-4;
    - chữ Badge/Dropdown trên nền đỏ;
    - test chung của `ALLOWED_THEME_DIFF` giờ phủ cả `colorError` của theme tối.
  - E2E `a11y.spec.ts`: `/admin/login` khi lỗi validate đang hiện (submit rỗng bằng Enter, không gửi request
    đăng nhập), sáng và tối.
  - Mutant M1a–M9: xem TEST-PLAN 5.8.

## D-133 – Thẻ KPI đang tải cùng cấu trúc với thẻ thật: Overview không dịch layout (PR `perf/admin-overview-cls`)
- **Bối cảnh:** Lighthouse mobile T21 (D-124, 412 × 823) đo CLS **0,145** ở `/admin`, cả 5 lượt như nhau. Audit
  `layout-shifts` chỉ có một nguồn: cột thẻ KPI. Skeleton mặc định của `<Card loading>` (đoạn văn giả) thấp hơn thẻ thật
  (tiêu đề + số 24 px + dòng delta), nên lúc `/kpi/today` về, mọi khối bên dưới bị đẩy xuống. Cố vấn duyệt (Q35):
  ngưỡng CLS < 0,1.
- **Cách sửa:** `KpiCardSkeleton` dựng **cùng cấu trúc** với `KpiCard`: `Card` → `Statistic` có tiêu đề thật → dòng số
  (`.value` trong `ant-statistic-content-value`) → dòng `.delta` có `.deltaValue` và `Typography.Text` như
  `DeltaIndicator`. Chỉ chữ số được thay bằng ô giữ chỗ.
  - **Không đặt chiều cao cứng:** ô giữ chỗ là chữ mẫu trong CSS `content: attr(data-sample)`, `visibility: hidden`,
    nên chiếm đúng hộp dòng của chữ thật cùng cỡ chữ và line-height; thanh xám là `::after` (`visibility: visible`).
    Chữ mẫu gần bề rộng chữ thật để dòng delta xuống hàng giống thẻ thật khi cột hẹp (xl, 4 cột).
  - Không dùng `Statistic loading`: Skeleton của nó cao 16 px + padding 16 px, khác dòng số 24 px × 1,5715.
  - Chữ mẫu không có trong DOM (không bị `getByText` hay trình đọc màn hình bắt); khối giữ chỗ có `aria-hidden`. Thẻ
    đang tải giữ `aria-busy="true"` và `aria-label` = tiêu đề như trước, thêm `data-metric` để E2E đo cùng một thẻ.
    Thẻ đang tải vẫn không có `role="group"`: test khác dùng role đó để chờ dữ liệu thật.
- **Không sửa:** skeleton biểu đồ (đã cố định 280 px), feed và panel sắp hết hàng (dưới màn đầu ở mobile, Lighthouse
  không thấy dịch). Desktop kiểm bằng E2E 1280 × 800, không đo Lighthouse desktop (Q35).
- **Test:** `KpiCards.test` (unit: tên, `aria-busy`, tiêu đề thật, cấu trúc giống thẻ thật);
  `e2e/tests/overview-layout.spec.ts` (giữ `/kpi/today` bằng promise, đo ở 412 × 823 và 1280 × 800: chiều cao mỗi thẻ
  lệch ≤ 1 px, đỉnh khối biểu đồ không đổi). Mutant S1–S5: TEST-PLAN §5.9.
- **Số đo (Lighthouse mobile, `admin-overview`, ABBA cấp phiên, 3 lượt mỗi phiên, 6 lượt mỗi bản; máy chạy pin, ổ
  khoảng 6 GB):** CLS 0,145 (0,145–0,145) ở `8efe7a5` → 0,000 (0,000–0,000) ở nhánh; audit `layout-shifts` của bản
  mới rỗng. Perf 66 (65–66) → 72 (71–73), chỉ để tham khảo (đo khi ổ < 10 GB và chạy pin, Q35).

## D-135 – Customer: panel chat tải lười, tải trước theo ý định (PR `perf/customer-lazy-chat`)
- **Bối cảnh:** bước 0 (`_ban-giao/advisor/buoc0-muc1-2.md`): phần chỉ panel chat dùng chiếm khoảng 90 KB thô, khoảng
  32 KB gzip trong first-load của `/orders` và `/orders/[id]`. Phần lớn là chuỗi TextField của MUI (InputBase, Select,
  Popover, Menu…), Modal, Drawer, Slide, FocusTrap và khoảng 8,5 KB code chat. Panel chỉ cần khi người dùng mở chat.
  Cố vấn duyệt ở Q35, Q38, Q40.
- **Cách làm:**
  - `ChatPanel.tsx` tách từ `ChatWidget`: khung Paper (desktop) / Drawer (mobile), Esc, và nội dung (header, thông báo
    kết nối, danh sách tin, đang gõ, ô nhập). `ChatWidget` giữ Fab, Badge, live region và luật trả focus: số tin chưa
    đọc và thông báo cho trình đọc màn hình có ngay khi vào trang.
  - `chatPanelLoader.ts` giữ **một promise dùng chung** cho mọi lần gọi (`import('./ChatPanel')` là chỗ import duy
    nhất). Tải lỗi thì bỏ promise đó: lần gọi sau ("Thử lại", mở lại) tạo `import()` mới. Promise không reject, lỗi
    nằm ở trạng thái `failed`. Widget đọc trạng thái bằng `useSyncExternalStore`; snapshot ở server là "chưa tải", và
    loader chỉ chạy trong effect hoặc sự kiện, không chạy khi render.
  - **Không dùng `next/dynamic`** (lệch plan, duyệt ở Q40): cần tải trước dùng chung promise, cần "Thử lại" sau khi tải
    lỗi (`React.lazy` giữ lỗi vĩnh viễn), và phải qua 2 rule lint `react-hooks/static-components` và
    `react-hooks/set-state-in-effect`.
  - **Tải trước theo ý định** (Q35): `pointerenter`, `focus`, `touchstart` ở Fab, tab Chat của `AppHeader`, mục Chat
    của `BottomNav` (lệch plan, duyệt ở Q40: lối vào chat chính trên mobile) và nút "Hỏi shop về đơn này". Không tải khi
    idle: gần như ai vào trang cũng sẽ tải, lợi ích first-load mất.
  - **Mở trước khi panel về** (Q38): khung nhỏ cùng chỗ panel, `role="status"` tên "Chat với shop", chữ "Đang tải tin
    nhắn…". Lỗi: "Không tải được tin nhắn…" + "Thử lại". Panel tới thì Composer focus ô nhập như cũ. Nháp điền sẵn của
    "Hỏi shop" nằm ở ChatState nên còn nguyên qua lần tải. Fab chỉ có `aria-controls` khi panel đã ở trong DOM.
  - Tải trước lỗi thì im lặng: lần mở sau tạo `import()` mới.
- **Sửa test có sẵn (Q40):** test (4) T19 của `ChatWidget.test.tsx` đổi `expect(chatDialog()).toBeTruthy()` thành
  `expect(await screen.findByRole('dialog', { name: 'Chat với shop' })).toBeTruthy()`. Hành vi T19 không đổi, chỉ đổi
  thời điểm (sau một lần tải). Hai assertion giá trị ô nhập và focus giữ nguyên văn.
- **Test:** 5 file `ChatWidget.lazy*.test.tsx`, test 1–8 (panel chưa tải khi vào trang; mở bằng Fab tải một lần; Esc,
  trả focus, mở lại không tải lại; tải trước khi trỏ chuột; Drawer mobile giữ `aria-modal` và focus trap; mở khi đang
  tải bằng Fab và bằng "Hỏi shop"; lỗi rồi "Thử lại"). Mutant C1–C8: TEST-PLAN §5.11.
- **Không làm:** socket.io-client của Customer ở `/login` (Q38 mục e, chỉ ghi nhận).
- **Số đo bundle** (`bundle --compare`, cùng env `build:deploy`; BASE `3af1350` → nhánh `617873f`; S1 BASE, S2 nhánh, S4
  BASE lại = S1 từng byte; ổ khoảng 5 GB). First-load JS, thô / gzip ước lượng (KB):
  - `/orders`: 1018,6 → 929,1 (−89,5) / 317,3 → 289,1 (**−28,2**);
  - `/orders/[id]`: 1022,4 → 933,2 (−89,3) / 317,9 → 289,8 (**−28,1**);
  - `/account`: 1006,2 → 978,2 (−28,0) / 313,6 → 304,3 (−9,3);
  - `/login`: 880,9 → 881,0 (+0,1) / 271,3 → 271,5 (+0,1 theo bảng so sánh); Admin không đổi.
  - Verdict Q38 (≥ 20 KB gzip ở `/orders` và `/orders/[id]`): **đạt**.
- **Lighthouse mobile (tham khảo):** một phiên mỗi bản, 3 lượt; máy chạy pin, ổ < 10 GB (Q35). `customer-orders`:
  Performance 91 → 93, LCP 3,51 → 3,21 s. `customer-order-detail`: 90 → 91, LCP 3,70 → 3,55 s. Accessibility 98 / 96
  và CLS 0 không đổi.

## D-136 – Thẻ KPI đang tải cao bằng thẻ thật ở MỌI trạng thái delta (PR `fix/admin-kpi-skeleton-delta-states`, sửa D-133)
- **Bối cảnh:** D-133 dựng skeleton theo trạng thái có số (`.deltaValue` "↑ +00%" + nhãn "so với cùng giờ hôm qua").
  CI của #48 chạy lúc 00:01 giờ VN thì đỏ ở `overview-layout` (run 51114008382 attempt 2): `kpi.service` `getToday`
  tính "hôm qua" từ 00:00 hôm qua tới now − 24 h, lúc đó dài 1 phút nên cả 4 `deltaPct` là `null`, và
  `DeltaIndicator` vẽ một cấu trúc khác (chỉ một `Typography.Text`). Đo lại 4 trạng thái × 3 bề rộng (Q43, Q45):
  - Ở thẻ hẹp (768: 2 cột, 1280: 4 cột, chữ trong thẻ ~192–202 px), dòng delta có xuống hàng hay không phụ thuộc
    **bề rộng chữ**. Skeleton và `up`/`down` 2 dòng; `flat` ("0%") vừa 1 dòng nên **thấp hơn 20 px**; `none` một
    `Typography.Text` dài, 2 dòng 14 px (44 px) thay vì dòng `.deltaValue` 13 px + dòng nhãn 14 px (42,4 px): **cao
    hơn 1,58 px**.
  - Ở 412 px (CI, font Linux): dòng `.deltaValue` + nhãn căn baseline cao 22,42 px, dòng chỉ có nhãn 22 px: `none`
    thấp hơn 0,42 px mỗi thẻ, cộng 4 thẻ làm khối biểu đồ lên 1,69 px.
  - Skeleton không biết trạng thái sắp tới, nên **số dòng phải chỉ phụ thuộc bề rộng thẻ**, không phụ thuộc chữ.
- **Cách sửa:**
  - `DeltaIndicator`: cả 4 trạng thái cùng cấu trúc với skeleton, `.deltaValue` rồi `Typography.Text.deltaLabel`.
    `none` = `.deltaValue` "—" (màu `colorTextSecondary`, như `flat`) + nhãn.
  - **Đổi chữ `none`:** "— Chưa có số liệu hôm qua để so sánh" → "— Chưa có số liệu hôm qua". Lý do: ở thẻ hẹp nhãn
    nằm một dòng riêng; nhãn là `Typography.Text` 14 px, chữ cũ rộng ~235 px, không vừa ~192 px nên thành 3 dòng
    (mutant R5). Giữ dấu "—" và ý chính. Không phải sửa test có sẵn (`OverviewPage.test` kiểm `toContain('Chưa có số liệu
    hôm qua')`).
  - `Kpi.module.css`: `.delta { container: kpi-delta / inline-size }` và `@container kpi-delta (max-width: 279.98px)
    { .deltaLabel { flex-basis: 100% } }`. Thẻ hẹp: nhãn luôn xuống dòng riêng, mọi trạng thái và skeleton 2 dòng.
    Thẻ rộng: 1 dòng như cũ. Container có tên để một container khác bọc ngoài không bị query nhầm; container query
    đo bề rộng thật của thẻ (đúng cả khi Sider thu gọn), media query theo viewport thì không. CSS Modules của Next
    giữ nguyên tên `kpi-delta` (đã kiểm CSS build).
  - **Ngưỡng 280 px:** dòng `up` dài nhất ở 412 px (`+12,5%` + icon + nhãn) đo bằng E2E là 230,4 px ở máy (mac, dư
    17,7 %) và 221,6 px trên CI (Linux, dư 20,9 %). Thẻ ở 412 px rộng ~323–338 px, ở 768/1280 ~192–202 px, cách xa
    ngưỡng cả hai phía. E2E in `deltaLine.contentWidth` mỗi lần chạy để theo dõi.
  - **Không đặt `min-height` hay chiều cao cứng**, không đổi `line-height`, không đụng màu (D-134).
- **Phạm vi của "CLS 0,000" ở D-133:** số đó chỉ đúng cho trạng thái có delta (`up`/`down`, như dữ liệu lúc đo). Với
  `flat` ở cột hẹp thẻ lệch 20 px; `none` lệch 0,4–1,6 px (CLS cỡ 0,002). Sau D-136, 4 trạng thái × 3 bề rộng đều lệch
  0 px (máy và CI), nên kết luận "Overview không dịch layout" nay phủ đủ 4 trạng thái.
- **Test:** `overview-layout.spec.ts` lấy response thật bằng `route.fetch()` và ghi đè `deltaPct` của **mọi** response
  `/kpi/today` theo trạng thái (`up` 12,5, `down` −12,5, `flat` 0, `none` null) ở 412 × 823, 768 × 1024, 1280 × 800;
  test không còn phụ thuộc giờ chạy. `kpi:tick` không ghi `deltaPct` (`applyTickToToday` giữ bản của REST), nhưng tick
  sang giờ VN mới (`tickStartsNewHour`) và socket nối lại (D-123) làm tải lại `/kpi/today`; ghi đè mọi response giữ
  trạng thái đã chọn, và khẳng định `data-trend` trước/sau khi đo bắt mọi lần lọt số thật (mutant R3). Dung sai 1 px
  và các kỳ vọng của D-133 giữ nguyên. Unit `DeltaIndicator.test` (cấu trúc 4 trạng thái), `KpiCards.test` (nhãn
  `deltaLabel` ở skeleton và thẻ thật). Mutant R1–R6: TEST-PLAN §5.10.
- **Giới hạn còn lại:** ở thẻ rộng, một số % cực dài (cần > ~100 px cho riêng phần số) vẫn có thể làm dòng xuống hàng;
  ngoài dữ liệu thực tế.

## D-134 – Admin: chữ đạt 4,5:1 ở trạng thái hover/active (nút, số trang, link) (PR `fix/admin-primary-hover-contrast`)
- **Bối cảnh:** axe chỉ chấm màu đang hiển thị, nên trạng thái hover chưa từng được quét. Lộ ra khi E2E của D-127
  click nút "Đăng nhập": chuột nằm trên nút và axe báo màu hover. Cùng một gốc (màu khi hover dẫn xuất từ
  `colorPrimaryHover`/`colorLinkHover`), có 4 nhóm lỗi:
  1. Nút primary khi hover, chữ trắng trên `#7d72f2` (sáng) 3,78:1 / `#7369dc` (tối) 4,39:1.
  2. Chữ nút default khi hover: sáng 3,78:1; tối 4,20:1 trên `#141414`, 3,75:1 trên `#1f1f1f`. Khi bấm giữ ở theme
     tối, chữ `#3a359c` chỉ 1,90:1.
  3. Số trang đang chọn của Pagination khi hover: sáng 3,78:1, tối 4,20:1.
  4. Link khi hover ở theme sáng: `#aca1ff` 2,26:1. `colorLinkActive` sáng `#3432bf` đạt 8,92:1, không sửa.
- **Quyết định (phương án A, Q37):**
  - **Theme sáng, token toàn cục:** `colorPrimaryHover` và `colorLinkHover` đều là `#645ce8`. Màu này là màu
    thương hiệu `#4f46e5` trộn với 12 % trắng, đặt thẳng vào map token. Không bậc nào trong bảng màu AntD vừa đạt
    4,5:1 vừa sáng hơn màu gốc, mà sáng hơn màu gốc là quy ước hover của AntD. Màu này đủ cho cả nền chữ trắng lẫn
    chữ trên nền trắng, nên sửa tận gốc. Viền hover của Input/Select/Pagination và nền Switch khi hover đậm hơn một
    chút, viền vẫn ≥ 3:1.
  - **Theme tối, ghi đè trong component** (cùng luật D-127: một màu không làm được hai việc). Làm nền cho chữ
    trắng thì luminance phải ≤ 0,183; làm chữ trên `#1f1f1f` thì phải ≥ 0,237. Token toàn cục giữ nguyên.
    - `Button.colorPrimaryHover` `#665cd5`: màu gốc tối `#463fc6` trộn 70 % với `#7369dc`.
    - `Button.defaultHoverColor`/`defaultHoverBorderColor` `#c4c1ff` (= link hover tối).
    - `Button.defaultActiveColor`/`defaultActiveBorderColor` `#9590ff` (`DARK_BRAND_TEXT`).
    - **Phải đặt tường minh:** trong chế độ CSS var, `defaultHoverColor` trỏ tới biến `colorPrimaryHover`, nên
      nhận luôn ghi đè `#665cd5` của Button. Màu đó chỉ 3,55:1 trên `#141414`; axe đo được khi bỏ dòng này
      (mutant P3). Plan đã đoán ngược lại (không lan xuống); số đo thực tế mới đúng.
    - `Pagination.itemActiveColorHover` `#c4c1ff`.
  - **Số trang đang chọn ở theme tối, trạng thái thường (Q-3):** đo bằng `getComputedStyle` trên `/admin/orders`
    được `rgb(70, 63, 198)` = `#463fc6` (`colorPrimary` tối), 2,44:1 trên `#141414`. axe không báo vì để ở
    `incomplete` ("content is too short", chữ chỉ 1 ký tự). Sửa: `Pagination.itemActiveColor` = `#9590ff`, 6,76:1.
    Viền ô đang chọn vẫn là `#463fc6` (2,44:1 trên nền, dưới 3:1 cho thành phần không phải chữ), nhưng trạng thái
    đã có màu chữ và `aria-current="page"` để nhận biết. Ghi nhận, không sửa trong PR này.
  - Số đo:

    | Màu | Dùng cho | Contrast |
    | --- | --- | --- |
    | Trắng trên `#645ce8` | nút primary sáng khi hover | 4,96 |
    | `#645ce8` trên `#ffffff` / `#f5f5f5` | chữ nút default, số trang, link sáng khi hover | 4,96 / 4,55 |
    | Trắng trên `#665cd5` | nút primary tối khi hover | 5,18 |
    | `#c4c1ff` trên `#141414` / `#1f1f1f` | chữ nút default và số trang tối khi hover | 10,89 / 9,75 |
    | `#9590ff` trên `#141414` / `#1f1f1f` | chữ nút default tối khi active, số trang tối | 6,76 / 6,05 |
    | Active giữ mặc định: trắng trên `#3432bf` / `#3a359c` | nút primary khi active | 8,92 / 9,68 |
- **Test:**
  - `tokens.test`: nút primary hover/active, nút default hover/active (nền container và nền nổi), số trang (hover
    và trạng thái thường), link hover/active; mỗi test chạy cả hai theme.
  - E2E `a11y.spec.ts`: `/admin/login` với chuột nằm trên nút primary và nút default. Trước `scan()`, `toHaveCSS`
    khẳng định màu hover đã được áp; màu mong đợi đọc từ biến CSS hover của chính nút. `/admin/orders` kiểm màu số
    trang đang chọn. Trạng thái active chỉ kiểm bằng unit, vì giữ `:active` bằng `mouse.down` dễ chập chờn.
  - Mutant P1–P10: xem TEST-PLAN 5.12.
- **Chưa kiểm:** trạng thái hover/active của Customer (MUI).

## D-137 – KPI đếm số qua text node, không commit React mỗi khung hình (PR `perf/admin-kpi-countup-ref`)
- **Bối cảnh:** T21 (PR #40, render-burst Overview) đo `overview.kpi` khoảng 237 commit trong 10 s burst, chủ yếu do
  `useCountUp`: mỗi khung hình của hiệu ứng đếm là một `setState`, tức một commit (khoảng 25 commit cho mỗi lần số
  đổi). rAF 59,5/s và blocking 0, nên người dùng gần như không thấy khác. Lợi ích là bớt CPU. Cố vấn duyệt ở Q39.
- **Cách làm:** `useCountUpText(ref, target, format)` thay `useCountUp`. `KpiCard` render số cuối
  `format(target)` vào `<span ref aria-hidden data-kpi-value>` (qua `formatter` của `Statistic`, `value={target}`).
  - `useLayoutEffect` khi `target` đổi: lấy `from` = số đang hiện, ghi `format(from)` vào text node trước khi vẽ
    (không chớp số cuối), rồi vòng rAF ease-out 400 ms chỉ ghi `nodeValue` của text node duy nhất. Khung cuối ghi
    `format(target)`, trùng chữ React đã render. Cleanup huỷ rAF.
  - Re-render vì lý do khác (thẻ khác, dòng delta): deps không đổi nên effect không chạy lại, và React không đụng
    text node vì chuỗi không đổi. Số đang chạy giữ nguyên.
  - Giảm chuyển động: không chạy rAF; bật giữa chừng thì huỷ vòng đang chạy và ghi ngay số cuối.
  - Lần render đầu hiện ngay. Span `srOnly` (số cuối cho trình đọc màn hình) giữ nguyên.
  - Ghi `nodeValue`, không ghi `textContent` (thay text node, React mất node nó quản lý). Span không còn đúng một
    text node thì hook không ghi gì, React hiện số cuối. `Statistic` của AntD không bọc thêm phần tử: test (5) kiểm span
    có đúng một text node và đó là node React đã render.
  - Xoá `useCountUp.ts`. Không chạm `store/realtime/**`, không thêm thư viện.
- **Sửa test có sẵn (Q39 mục 3):** `useCountUp.test.tsx` (hook trả số) chuyển sang `KpiCards.countUp.test.tsx`, kiểm
  text DOM của thẻ "Doanh thu hôm nay"; số đổi bằng `updateQueryData` như `kpi:tick`. Store (RTK, `autoBatchEnhancer`
  mặc định `raf`) báo component ở khung hình kế tiếp, nên mỗi lần đổi số có thêm đúng một khung 16 ms trước commit;
  mốc thời gian ghi ở đầu file test. Kỳ vọng giữ nguyên:

  | Test cũ | Assertion cũ (`result.current` của hook) | Assertion mới (text `[data-kpi-value]` của thẻ) |
  | --- | --- | --- |
  | lần đầu / tới đích | `toBe(1_000)` ngay khi render | `textContent` = `formatVnd(12_500_000)` ngay khi có dữ liệu |
  | lần đầu / tới đích | sau 200 ms `toBeGreaterThan(1_000)` | sau 200 ms số đang hiện `> 12_500_000` |
  | lần đầu / tới đích | sau 200 ms `toBeLessThan(2_000)` | sau 200 ms số đang hiện `< 13_500_000` |
  | lần đầu / tới đích | sau 200 + 16 ms `toBe(2_000)` | sau 200 + 16 ms `textContent` = `formatVnd(13_500_000)` |
  | đổi tiếp khi đang chạy | sau 1 khung `toBeGreaterThanOrEqual(midway)` | sau 1 khung số đang hiện `>= midway`; thêm: ngay sau commit `>= midway` và `< 14_500_000` |
  | đổi tiếp khi đang chạy | sau 400 + 16 ms `toBe(3_000)` | sau 400 + 16 ms `textContent` = `formatVnd(16_500_000)` |
  | giảm chuyển động | `toBe(2_000)` ngay sau rerender | `textContent` = `formatVnd(13_500_000)` ngay sau commit |
  | giảm chuyển động | `vi.getTimerCount()` = 0 | giữ nguyên |

- **Test mới 1–6** (`KpiCards.countUp.test.tsx`): (1) hiệu ứng không thêm commit; (2) srOnly luôn là số cuối, hết
  hiệu ứng thì số hiện = `format(target)`; (3) bật giảm chuyển động giữa chừng; (4) unmount huỷ rAF; (5) A → B → A,
  text node giữ nguyên; (6) re-render giữa chừng (thẻ "Số đơn" đổi): không nhảy, không chạy lại, tới đích đúng mốc
  400 ms tính từ lần đổi gốc. Mutant K1–K9: TEST-PLAN §5.13.
- **Lệch plan, test (1) (duyệt ở Q47):** plan ghi "đúng 1 commit cho mỗi lần đổi". Đo trong jsdom: lần đổi đầu tiên
  sau khi mount là **2 commit** cả khi không có hiệu ứng (các lần sau 1), ở cả `origin/main` lẫn nhánh. Test (1) vì
  vậy dùng khẳng định tương đối: đổi doanh thu 3 lần, mỗi lần qua hết 400 ms (từng khung một `act`, vì `act` gộp các
  `setState` bên trong nó), rồi so **tổng** commit có hiệu ứng với tổng commit khi giảm chuyển động bằng `toBe`
  (4 = 4). Không thêm điều kiện tuyệt đối `≤ 2`. K1 (bản cũ): 79 so với 4; K9 (thêm 1 `setState` ở khung cuối): 7 so
  với 4; cả hai đỏ.
- **Follow-up (mức thấp, ngoài phạm vi):** commit thứ hai ở lần đổi đầu đến từ cây `DeltaIndicator` (bỏ nó khỏi thẻ
  thì còn 1; nghi `Typography`/`theme.useToken` của AntD, chưa chẩn đoán). Có ở cả A lẫn B nên không làm sai verdict.
- **Số đo render-burst** (Overview, CPU 4×, pageSize 20, cửa sổ 10 s; ABBA cấp phiên: S1 A `d28a562`, S2 B `f60077b`,
  S3 B không build lại, S4 A build lại; `--runs 3` mỗi phiên, S1/S2 `--baseline-runs 2`; 6 lượt mỗi điều kiện, median
  (min–max); máy chạy pin, ổ khoảng 5,2 GB nên actualDuration và LoAF chỉ để tham khảo):

  | Batch | Số đo | A (`origin/main`) | B (nhánh) |
  | --- | --- | --- | --- |
  | bật | commit `overview.kpi` | 248 (235–261) | **10 (10–10)** |
  | bật | commit `overview` | 364,5 (346–376) | 138 (130–143) |
  | bật | commit/sự kiện (`overview`) | 0,73 (0,69–0,75) | 0,28 (0,26–0,29) |
  | bật | commit `overview` không có action trước | 65,5 (60–71) | 0 (0–0) |
  | bật | rAF/giây | 59,4 (59,3–59,6) | 59,6 (59,4–59,7) |
  | bật | actualDuration `overview.kpi` (tham khảo) | 235,3 ms (218,1–253,1) | 15,3 ms (13,3–18,6) |
  | bật | LoAF (tham khảo) | 1,5 (1–3), 88,7 ms (53,4–161,6), blocking 0 | 2,5 (1–5), 140,6 ms (52,5–263,2), blocking 0 |
  | tắt | commit `overview.kpi` | 258 (256–262) | **10 (10–10)** |
  | tắt | commit `overview` | 1154 (1116–1180) | 957 (920–980) |
  | tắt | rAF/giây | 59,6 (59,2–59,7) | 59,7 (59,5–59,9) |

  Median từng phiên, `overview.kpi` batch bật: S1 236, S2 10, S3 10, S4 259. 10 commit của B là 10 `kpi:tick` trong
  cửa sổ (1 commit mỗi lần đổi đích). Phiên `--reduced-motion` (3 lượt): A 10 (10–10), B 10 (10–10), batch bật.
  **Verdict (Q39 mục 6): đạt.** `overview.kpi` giảm 96% (≥ 25%), min–max không chồng nhau, rAF ≥ 59,2/giây ở mọi lượt
  của cả A và B. LoAF median B (2,5; 140,6 ms) ≤ max A (3; 161,6 ms), blocking 0 ở mọi lượt; chỉ là số tham khảo.

## D-138 – Tối ưu hoãn lại: mục 1 (socket lười Admin) không làm, mục 3 (Orders bớt commit) để sau launch (PR `docs/perf-deferred`)
- **Bối cảnh:** chuỗi 5 đề xuất tối ưu sau T21. Đã làm: mục 5 (D-133), mục 2 (D-135), mục 4 (D-137). Mục này ghi hai
  đề xuất không làm trước launch, kèm số của bước 0, để người làm sau không phải đo lại từ đầu. Cố vấn chốt ở Q38
  (mục 1) và Q49 (mục 3).
- **Mục 1, Admin tải lười `socket.io-client` sau khi đăng nhập: không làm.** Bước 0 (`next analyze`, route
  `/admin/login`): `socket.io-client`, `engine.io-client`, các parser, `@socket.io/component-emitter` và
  `packages/realtime-client` chỉ rời first-load khoảng 15 KB gzip (49,7 KB thô), tức khoảng 3,5% của 423,5 KB gzip.
  Dưới cả hai ngưỡng (20 KB gzip và 5%). Số "71 KB" ở plan T21 là ước lượng cũ ở mức chunk, đã thay bằng số này.
- **Mục 3, Orders bớt commit `orders-table` khi batch bật: để sau launch.** Số trước (D-124, PR #40): 225 commit
  trong 10 s burst, gồm 33 lô × khoảng 4,2 commit, 26 lần hết highlight × 3 commit, và 8 commit khác; 142 là
  nested-update.
  - **Cách đo bước 0 (jsdom, Vitest; làm lại được):** probe tạm, không commit, đo trên `abce230`.
    - Render `OrdersPage` như `OrdersPage.realtime.test`: `renderWithStore` (store thật), `mockOrdersApi` với 20
      dòng (pageSize 20, total 45), URL `/admin/orders`.
    - Có 2 Profiler: một bọc `<OrdersPage />`, một ở đúng chỗ `RenderCounter id="orders-table"` (`vi.mock`
      `RenderCounter` thành `<Profiler>` cùng id, cùng vị trí). Mỗi commit ghi lại `phase`.
    - Sự kiện đi qua đường thật: `act(() => store.dispatch(eventsReceived([...])))`, tức reducer `newOrders` cộng
      listener vá cache bằng `upsertQueryEntries`. Không `setState` tay.
    - Sau lần tải đầu: bật đồng hồ giả (`enableRtlFakeTimers`), xả microtask, rồi xoá sample.
    - **K-lô:** một lô gồm `order:created` (đơn mới) và `order:updated` (một dòng sang `confirmed`, version 2). Tiến
      từng hẹn giờ kế tiếp cho tới khi dòng mới có `data-highlighted` và dòng sửa hiện "Đã xác nhận". Thực tế cần 0
      bước: kết quả đã có ngay sau `act`.
    - **K-hết:** tua đồng hồ giả tới mốc `HIGHLIGHT_MS` (2 s là chính kịch bản), chờ dòng mới hết
      `data-highlighted`.
    - **Đối chứng:** tua thêm 2 s không có sự kiện, ra 0 commit ở mọi bước.
    - Mỗi bước chạy 2 lần, số giống hệt nhau. Có thêm biến thể đã chọn 1 dòng.
  - **Ablation cộng dồn** (`git restore` giữa các lần):
    - A1: `EMPTY_IDS` hằng mức module thay `[]` ở `OrdersPage`, cộng `useMemo` cho `selectedRowKeys`;
    - A2: thêm `useMemo` cho `columns`;
    - A3: thêm `useMemo`/`useCallback` cho `pagination`, `onRow`, `locale`, `handleChange`, cùng các callback của
      `OrdersPage`;
    - A4: thêm `Typography.Link` ở cột "Mã đơn" thay bằng `<a><strong>`, chỉ để đo.

    | Bước (vùng `orders-table`, chưa chọn dòng) | K-lô: commit / nested | K-hết: commit / nested |
    | --- | --- | --- |
    | A0 (`main`) | 3 / 1 | 3 / 0 |
    | A1 | 2 / 1 | 2 / 0 |
    | A2 | 2 / 1 | 2 / 0 |
    | A3 | 2 / 1 | 2 / 0 |
    | A4 (chỉ đo) | 2 / 1 | 1 / 0 |

    Khi đã chọn 1 dòng, số giống hệt, trừ A4 K-hết vẫn là 2.
  - **X1/X2** (A4 cộng `scroll` là hằng; A4 bỏ hẳn `scroll`): K-lô vẫn 2 / 1. Vậy nested-update **không** đến từ
    việc đo cột với `scroll.x`.
  - **Nhận xét:**
    - Toàn bộ phần giảm đến từ A1. Commit A1 bỏ được là một commit `update` thường ở cuối, không phải nested-update,
      nên giả thuyết H1 của plan chỉ đúng một nửa.
    - A2 và A3 (`columns`, `pagination`, `onRow`, `locale`, `handleChange`) **không bớt được commit nào**. Vì vậy
      không memo tràn lan các prop này.
    - Nguồn nested-update ở K-lô (1 mỗi lô) chưa rõ.
    - `Typography.Link` gây 1 commit `update` mỗi lần hết highlight (khi chưa chọn dòng).
  - **Ước tính:** áp tỉ lệ r = commit sau / commit trước trong jsdom vào phân rã của trình duyệt:
    `B_ước = 33 × 4,2 × r_lô + 26 × 3 × r_hết + 8`. A0 tính ra 224,6, khớp số đo 225.
    - "Chỉ O2" (A3, r_lô = r_hết = 2/3): **152,4 (−32,3%)**.
    - "O1 + O2" (r_lô = 2/3 đo ở A3; r_hết = 1/3 **theo mô hình 3 → 1** của O1, không đo được bằng probe):
      **126,4 (−43,8%)**.
  - **Cổng (Q41):**
    - G1 đạt: ở A0, K-lô có 1 nested-update mỗi lô.
    - G2 (≤ 146, tức giảm ≥ 35%): chỉ O2 không đạt; O1 + O2 đạt, nhưng **chỉ nhờ phần mô hình** của O1.
    - G3: riêng O2 không đạt, nên phạm vi code sẽ phải là O1 + O2.
  - **Giới hạn của jsdom:** K-lô ra 3 commit mỗi lô, còn trình duyệt khoảng 4,2. Trong `act`, thông báo của
    `upsertQueryEntries` (autoBatch) được xả ngay; trên trình duyệt có thể tách thành thêm commit. Tỉ lệ r_lô giả
    định commit A1 bỏ được cũng xảy ra đúng 1 lần mỗi lô trên trình duyệt.
  - **Lý do để sau launch:**
    - G2 chỉ đạt nhờ phần O1, mà phần đó chưa đo.
    - O1 rủi ro nhất: thay `<tr>` của rc-table (`HighlightRow`), chạm selection, bulk action (D-054) và Drawer.
    - Nguồn nested-update chưa rõ.
    - Người dùng không thấy khác: rAF khoảng 55,7/giây, lô và hết highlight đều theo hẹn giờ.
  - **Follow-up, theo thứ tự ưu tiên:**
    1. A1: `EMPTY_IDS` cộng `useMemo` cho `selectedRowKeys`. Test 2 chạy cả khi chưa chọn và đã chọn dòng; mutant
       O-M2 (`selectedRowKeys` mới mỗi render) và O-M2b (`[]` mới mỗi render). Đo render-burst ABBA, đạt khi
       giảm ≥ 25% (ước 32,3%, sát ngưỡng, nên phải đo mới biết).
    2. Tìm nguồn nested-update ở K-lô. Cần kiểm: object `rowSelection` cùng `onChange`, bên trong rc-table, và RTK
       Query `upsertQueryEntries`. Nên chẩn đoán bằng render-burst bản `--profile` trên trình duyệt (jsdom ra 3 commit
       mỗi lô, không phải 4,2).
    3. O1 (`HighlightRow` đọc highlight theo từng dòng), chỉ làm sau khi có 2. Kèm mutant O-M1, O-M3 đến O-M8.
    4. `Typography.Link` gây 1 commit mỗi lần hết highlight. Xem cùng follow-up "commit thêm từ `DeltaIndicator`"
       của D-137, vì có thể chung nguồn trong AntD Typography.
  - **Số ở đây là jsdom, không dùng cho README.**

## D-130 – `docker compose up` chạy cả 3 app, bằng chứng qua CI amd64 + arm64 (T22, PR `feat/docker-compose`)
- **Bối cảnh:** T22 yêu cầu `docker-compose.yml` để người xem chạy cả hệ thống bằng một lệnh. Image server
  (D-115) đặt sẵn `NODE_ENV=production`; hai app Next chưa có image.
- **Quyết định:**
  - **Image web dùng chung** `docker/web.Dockerfile` (`ARG APP=admin|customer`), không sửa `apps/*` (không
    `output: 'standalone'`). Build: `pnpm install --filter @shoppulse/<app>...` → `next build` → `pnpm deploy --prod`
    + `.next` (bỏ `.next/cache`); runtime chạy `next start` bằng user `node`. Ignore file riêng
    `docker/web.Dockerfile.dockerignore` (danh sách cho phép, loại `.env*`, `*.db`, `node_modules`, `.next`), nên
    `.dockerignore` gốc và image server không đổi. Dockerfile còn tự kiểm: thấy `.env*` trong context thì dừng build,
    vì `next build` tự đọc `.env*` và sẽ nhúng URL của máy dev.
  - **`NEXT_PUBLIC_*` là build args**, giá trị `http://localhost:4000` (trình duyệt gọi qua cổng của máy host, không
    qua tên service). Admin build với `NEXT_PUBLIC_DEMO_TOOLS=true` như bản Vercel. Đổi URL/cổng thì phải build lại.
  - **Server chạy `NODE_ENV=development`** trong compose: `isProduction` chỉ đổi tuỳ chọn cookie (`Secure`,
    `SameSite=None`, `Partitioned`) và `trust proxy`; trên http://localhost cần hành vi dev (cookie Lax, D-009) và không
    có proxy để tin `X-Forwarded-For`. Không thêm biến mới, không sửa code server.
  - **`JWT_SECRET`**: `entrypoint` của service sinh 48 byte ngẫu nhiên (base64) vào `/data/.jwt-secret` (quyền 600,
    trong volume) ở lần đầu, các lần sau đọc lại, rồi `exec` entrypoint gốc. Không nằm trong repo hay file compose,
    không `set -x`. Phiên sống qua tạo lại container; `docker compose down -v` xoá cả DB lẫn secret.
  - **Bằng chứng qua CI, không build ở máy** (Q50, ổ máy không đủ): workflow `compose.yml` build 3 image, `up --wait`
    (server có healthcheck `/health`), chạy `docker/smoke.sh`, in kích thước image, `down -v`. Matrix
    `ubuntu-latest` + `ubuntu-24.04-arm`: arm64 thay cho kiểm trên Mac Apple Silicon. Trên PR chỉ chạy khi file ảnh
    hưởng tới image đổi; push `main` lọc rộng hơn; `workflow_dispatch` (input `arch`) cho mutant.
  - **Smoke** (`docker/smoke.sh`, không in secret hay token): 3 URL 200 (chờ có điều kiện tối đa 60 s); CORS cho đúng
    2 origin, chặn origin lạ; cookie `sp_refresh` Lax, không `Secure`/`Partitioned`; refresh 200; **tạo lại** container
    server (`up --force-recreate`, không chỉ `restart`: `restart` giữ lớp ghi của container nên secret lỡ ghi ngoài
    volume vẫn còn), rồi access token cấp trước đó vẫn được `/auth/me` nhận (cùng JWT secret) và refresh vẫn 200
    (cùng DB); log server không chứa giá trị secret, kiểm hai lần (xem QM1 dưới); file secret quyền `600`. Chỉ refresh
    thì không chứng minh được secret: refresh token lưu dạng hash trong DB, không ký bằng `JWT_SECRET` (CM3 lần đầu
    sống vì vậy).
- **QM1 (QC tìm ra, Q52):** bản đầu grep log **sau** `--force-recreate`, mà `docker compose logs` chỉ giữ log của
  container hiện tại, nên log của container đầu (nơi sinh secret) đã mất: dòng kiểm bỏ sót đúng phần code mới. Sửa:
  đọc secret và grep log **trước** khi tạo lại ("log server (container đầu, lúc sinh secret)"), giữ lần grep sau
  ("log server (sau khi tạo lại)"). Chỉ in OK/FAIL và độ dài secret.
- **Quyền 600 (QM2, Q52):** sau khi tạo lại container, `stat -c '%a' /data/.jwt-secret` phải là `600` (chỉ in mode).
- **Mutant trên CI (amd64):** CM1 `ALLOWED_ORIGINS` thêm `https://evil.example`, CM2 `NODE_ENV: production`, CM3
  secret ghi vào `/tmp`, CM4 Admin map `3002:3000`, CM5 entrypoint ghi chuỗi giả cố định
  `NOT-A-SECRET-cm5-dummy-value-0123456789abcdef` vào file secret rồi `echo` ra stdout, CM6 bỏ `umask 077` (file
  `644`); mỗi mutant phải đỏ đúng dòng kiểm tương ứng (run id trong PR). CM5 dùng chuỗi giả vì log CI công khai: chuỗi
  đó đã nằm sẵn trong commit mutant nên in ra không lộ gì, và nó phải là chính nội dung file secret thì smoke mới so
  được. Không mutant nào in secret ngẫu nhiên thật.
- **Trigger trên PR lọc hẹp là chủ ý (Q25):** PR chỉ sửa `apps/*/src` hay `packages/**` không chạy Compose; Compose
  chạy sau khi merge (push lên `main`, lọc rộng). Compose trên `main` đỏ thì xử lý như CI `main` đỏ: dừng merge tiếp,
  sửa ngay.
- **Rủi ro còn lại (chấp nhận):** smoke chỉ đọc log của container server: secret in ra ở chỗ khác (log build, container
  khác, log của Docker daemon) thì không thấy. Kiểm này chỉ so đúng chuỗi secret: secret bị in dưới dạng khác (cắt, mã
  hoá lại) sẽ lọt. Smoke không mở trình duyệt: đăng nhập bằng UI, realtime và nút demo trong image chưa được kiểm tự
  động.
