# ShopPulse – chạy local

Dashboard bán hàng realtime: Admin theo dõi và xử lý đơn, khách hàng thấy trạng thái đơn cập nhật tức thì.
Monorepo gồm 2 app Next.js, 1 server Express + Socket.IO và các package TypeScript dùng chung.

## Yêu cầu môi trường

- Node.js 26 (LTS), xem `.nvmrc` — `nvm use`
- pnpm 12.29.0, xem trường `packageManager` trong `package.json`

## Chạy local

```bash
pnpm install
cp apps/admin/.env.example apps/admin/.env.local
cp apps/customer/.env.example apps/customer/.env.local
cp apps/server/.env.example apps/server/.env
```

Mở `apps/server/.env` và điền `JWT_SECRET` (bắt buộc, tối thiểu 32 ký tự; thiếu thì server dừng ngay
khi khởi động). Tạo giá trị ngẫu nhiên bằng:

```bash
openssl rand -base64 48
```

Tạo database SQLite và dữ liệu mẫu, rồi chạy cả 3 app:

```bash
pnpm db:reset
pnpm dev
```

`pnpm db:reset` xoá file SQLite tại `DATABASE_URL` (mặc định `apps/server/dev.db`), chạy migration rồi seed
lại dữ liệu cố định: 50 khách, 30 sản phẩm, 200 đơn trong 7 ngày gần nhất, 10 hội thoại. Script từ chối chạy
khi `NODE_ENV=production`, khi URL không phải `file:…db` hoặc file nằm ngoài `apps/server/`.

| Lệnh (chạy trong `apps/server` hoặc `pnpm -F @shoppulse/server <lệnh>`) | Việc làm                                            |
| ----------------------------------------------------------------------- | --------------------------------------------------- |
| `db:reset`                                                              | Xoá DB → `migrate deploy` → seed                    |
| `db:migrate`                                                            | Tạo migration mới sau khi sửa `schema.prisma`       |
| `db:deploy`                                                             | Áp dụng các migration chưa chạy                     |
| `db:seed`                                                               | Xoá dữ liệu trong các bảng rồi seed lại             |
| `db:generate`                                                           | Sinh lại Prisma Client (tự chạy sau `pnpm install`) |

**Tài khoản demo** (chỉ dùng cho môi trường demo, không phải mật khẩu thật):

| Vai trò | Email                 | Mật khẩu      | Ghi chú                                            |
| ------- | --------------------- | ------------- | -------------------------------------------------- |
| Admin   | `admin@shoppulse.dev` | `Admin@12345` |                                                    |
| Khách   | `khach@shoppulse.dev` | `Khach@12345` | 6 đơn ở đủ các trạng thái, 1 hội thoại 10 tin nhắn |

| App                       | Cổng | URL                          |
| ------------------------- | ---- | ---------------------------- |
| Admin Dashboard           | 3000 | http://localhost:3000/admin  |
| Customer Portal           | 3001 | http://localhost:3001        |
| Server (REST + WebSocket) | 4000 | http://localhost:4000/health |

Các lệnh khác: `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm format`.
Chạy riêng một app/package: `pnpm -F @shoppulse/<tên> <script>`.

## Chạy bằng Docker Compose (một lệnh)

Không cần Node hay pnpm trên máy, chỉ cần Docker (Compose v2). Lần đầu build 3 image mất vài phút.

```bash
docker compose up --build
```

| App             | URL                          |
| --------------- | ---------------------------- |
| Admin Dashboard | http://localhost:3000/admin  |
| Customer Portal | http://localhost:3001        |
| Server          | http://localhost:4000/health |

- Đăng nhập bằng nút "Dùng tài khoản demo" hoặc tài khoản demo ở bảng trên.
- Dùng cùng cổng với `pnpm dev`: tắt cái này trước khi chạy cái kia.
- `JWT_SECRET` được sinh ngẫu nhiên ở lần chạy đầu và lưu trong volume `shoppulse-data` cùng DB. Không cần tạo
  `.env`. Dữ liệu và phiên đăng nhập giữ qua `docker compose restart`/`down`/`up`.
- Xoá sạch dữ liệu (DB + secret): `docker compose down -v`.
- `NEXT_PUBLIC_*` được nhúng lúc build image (`docker/web.Dockerfile`): đổi cổng hay URL server thì sửa
  `docker-compose.yml` rồi `docker compose build`.
- Server trong compose chạy `NODE_ENV=development` để cookie refresh dùng `SameSite=Lax`, không `Secure`, trên
  http://localhost (D-130). Bản production dùng `Secure; SameSite=None; Partitioned` (D-114).
- Kiểm nhanh sau khi chạy: `docker/smoke.sh` (3 URL, CORS, cookie, refresh, secret không nằm trong log).

## Production (T22A)

Server chạy trên Railway bằng `apps/server/Dockerfile` (D-113, D-115), Admin trên Vercel. Container khởi
động theo thứ tự `prisma migrate deploy` → `seed-if-empty` (chỉ seed khi DB trống) → server. Thử image ở máy:

```bash
docker build -f apps/server/Dockerfile -t shoppulse-server .
docker run --rm -p 4000:4000 -v shoppulse-data:/data \
  -e JWT_SECRET="$(openssl rand -base64 48)" -e ALLOWED_ORIGINS=http://localhost:3000 shoppulse-server
```

Biến môi trường production: xem `apps/server/.env.example` (`TRUST_PROXY_HOPS`, `DATABASE_URL=file:/data/shoppulse.db`).

