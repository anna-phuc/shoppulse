# @shoppulse/e2e

Test E2E bằng Playwright 1.66.0 (Chromium) cho ShopPulse (T20, D-122).

## Chạy

```bash
pnpm -F @shoppulse/e2e exec playwright install chromium   # lần đầu
pnpm test:e2e                                             # build bản E2E + chạy toàn bộ
pnpm -F @shoppulse/e2e test:e2e:run                       # chỉ chạy (đã build)
pnpm -F @shoppulse/e2e test:e2e:run --project serial --no-deps -g C5
# săn flaky: --repeat-each không lặp project là dependency, nên lặp riêng từng project
pnpm -F @shoppulse/e2e test:e2e:run --project parallel --repeat-each=3 --workers=3
pnpm -F @shoppulse/e2e test:e2e:run --project serial --no-deps --repeat-each=3
```

- `build:apps` build server và 2 app Next với `NEXT_PUBLIC_API_URL`/`NEXT_PUBLIC_WS_URL` trỏ về server
  E2E. Bản này **ghi đè `.next`**: chạy xong muốn `next start` bản thường thì `pnpm build` lại.
- Config tự bật 3 tiến trình ở cổng riêng: server 4300, Admin 3300, Customer 3301. Server chạy
  `db:reset` vào `apps/server/e2e.db` (không commit, `*.db` đã trong `.gitignore`), `NODE_ENV=test`
  (simulator `paused`), `E2E=true` (endpoint `POST /__e2e/orders`, giới hạn đăng nhập 1000/phút) và
  `JWT_SECRET` sinh ngẫu nhiên mỗi lượt, không in ra log.
- Kết quả: `playwright-report/` (HTML), `test-results/` (trace, video, screenshot khi fail).

## Cấu trúc

| Thư mục         | Nội dung                                                                                                                                |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `support/`      | cổng/URL, fixture (context riêng cho Admin và Customer, quay video khi fail), đăng nhập, tạo đơn qua endpoint E2E, quan sát WebSocket   |
| `tests/`        | project `parallel`: Luồng 1, Luồng 3, C1–C4, C6, C10, C10b                                                                              |
| `tests/serial/` | project `serial` (`workers: 1`, chạy sau `parallel`): Luồng 2 và C7–C9 (chung hội thoại của khách demo), C5 (đếm banner), C11 (mở chat) |

## Quy ước

- Không `waitForTimeout`. Mọi chỗ chờ là auto-wait của `expect`/`waitForEvent`. Thời gian cố định chỉ
  có khi là phần của kịch bản (ngưỡng 2 s của Luồng 1, 1 s của C1, ack 5 s của C7, nút 10 s của C6),
  có comment ghi rõ.
- Mỗi test tự tạo dữ liệu (đơn qua endpoint, tin có UUID) và chỉ khẳng định trên dữ liệu đó. Khẳng
  định phủ định luôn đi sau một sentinel (sự kiện tới sau).
- Selector theo role/label; chỉ dùng class MUI/AntD khi không có role (ghi lý do tại chỗ).
