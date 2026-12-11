# ShopPulse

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
pnpm dev
```

| App                       | Cổng | URL                          |
| ------------------------- | ---- | ---------------------------- |
| Admin Dashboard           | 3000 | http://localhost:3000/admin  |
| Customer Portal           | 3001 | http://localhost:3001        |
| Server (REST + WebSocket) | 4000 | http://localhost:4000/health |

Các lệnh khác: `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm format`.
Chạy riêng một app/package: `pnpm -F @shoppulse/<tên> <script>`.

## Demo

## Kiến trúc

## Why RTK here and Context there?

## Why middleware over onCacheEntryAdded?

## Hiệu năng

## Testing

## Deploy
