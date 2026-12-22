# @shoppulse/perf

Công cụ đo hiệu năng của ShopPulse (T21, D-124): số commit React khi `burst`, Lighthouse mobile, kích thước
JS tải lần đầu. Chỉ chạy local, không chạy trên CI. Kết quả ghi vào `results/` (không commit).

## Lệnh

```bash
# 1. Số render khi burst (cần bản build có profiling)
pnpm -F @shoppulse/perf build:profile
pnpm -F @shoppulse/perf render-burst                  # mặc định: 5 lượt/điều kiện, CPU 4×, pageSize 20
pnpm -F @shoppulse/perf render-burst --cpu 1 --pages orders --page-size 50
pnpm -F @shoppulse/perf render-burst --no-hud         # vẫn đo nhưng ẩn HUD (so ảnh hưởng của HUD)

# 2. Lighthouse và bundle (cần bản giống deploy)
pnpm -F @shoppulse/perf build:deploy
pnpm -F @shoppulse/perf lighthouse                    # 4 trang × 5 lượt
pnpm -F @shoppulse/perf bundle
pnpm -F @shoppulse/perf bundle --compare results/<lần-trước>-bundle.json

# 3. Đo tay (DevTools Performance, Lighthouse trong DevTools)
pnpm -F @shoppulse/perf serve                         # Ctrl+C để tắt

# 4. Đo xong: build lại bản thường (bản đo đã ghi đè .next)
pnpm build
```

Xem module nằm trong chunk nào: `pnpm -F @shoppulse/admin exec next analyze` (Turbopack, có sẵn trong Next 16).

## Môi trường

| Thành phần | Cổng | Ghi chú                                                                                                                                                 |
| ---------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server     | 4400 | `node dist/index.js`, `NODE_ENV=development`, simulator `paused` lúc khởi động, DB `apps/server/perf.db` seed lại mỗi lần, `JWT_SECRET` sinh ngẫu nhiên |
| Admin      | 3400 | `next start`, `NEXT_PUBLIC_DEMO_TOOLS=true` như bản deploy                                                                                              |
| Customer   | 3401 | `next start`                                                                                                                                            |

- Cổng khác dev (4000/3000/3001) và E2E (4300/3300/3301). Cookie `localhost` không tách theo cổng (D-110), nên
  **không chạy song song với dev, E2E hay một lượt đo khác**. Máy bận thì số đo cũng sai.
- `build:deploy` và `build:profile` ghi đè `.next` của cả hai app (giống `pnpm test:e2e`). Sau khi đo, chạy `pnpm build`.
  Không đặt tên script là `build`: `pnpm build` (turbo) sẽ chạy nó song song với build của các app.
- Script dùng Chromium của Playwright (`pnpm -F @shoppulse/e2e exec playwright install chromium` nếu chưa có),
  headless. Cửa sổ có giao diện trên macOS bị giảm tốc khi bị che, nên chỉ dùng `--headed` để xem.

## Điều kiện cần ghi khi đưa số vào README

Mỗi file kết quả tự ghi: máy (`hw.model`, CPU, RAM, macOS), nguồn điện và Low Power Mode, Node, Chromium,
Lighthouse, git commit của bản build và lúc đo, bản build có `--profile` hay không, CPU throttle, viewport,
`prefers-reduced-motion`, cỡ trang, số lượt. Trước khi đo: cắm sạc, tắt Low Power Mode, đóng app nặng.

Ba script in `[perf] ⚠ …` ngay lúc bắt đầu và ghi mục **"Cảnh báo điều kiện đo"** đầu file kết quả (JSON:
`warnings`) khi: máy chạy pin hoặc Low Power Mode; HEAD lúc đo khác HEAD lúc build (kèm số file trong
`apps/`, `packages/` đã đổi: khác 0 thì build lại); bản build hoặc cây làm việc lúc đo có thay đổi chưa
commit; sai loại build (`render-burst` cần `--profile`, Lighthouse/bundle cần bản giống deploy). Số có
cảnh báo không đưa vào README; nếu buộc phải dùng (số thử), ghi rõ cảnh báo đi kèm.

## `render-burst`

Mỗi lượt: mở `/admin/settings` (F5) → bật **"Bộ đếm render"** → đặt **"Batch sự kiện"** (bật = cửa sổ 250 ms,
tắt = 0 ms, mỗi sự kiện một lần cập nhật) → sang Orders hoặc Overview bằng menu (không F5: F5 đưa batch về
bật) → chờ dữ liệu thật → đặt CPU throttle → đặt lại bộ đếm → `POST /simulator/mode burst` → hết đúng
`--duration-ms` (mặc định 10 giây đầu của burst 30 giây) thì dừng đếm frame WebSocket và gửi `paused`
ngay → chờ trang nhận sự kiện `simulator:mode` paused → đọc số. Mỗi trang: 1 lượt khởi động cho mỗi điều
kiện (bỏ khỏi bảng), lượt nền, rồi thứ tự ABBA (bật, tắt, tắt, bật, …). ABAB để "bật" luôn đi trước nên độ
trôi theo thời gian (máy nóng lên, DB lớn dần) dồn về "tắt"; ABBA cân bằng độ trôi tuyến tính.

**Cửa sổ đo bằng nhau.** Khi main thread bão hoà (batch tắt), lệnh đọc số có thể tới trễ vài giây. Vì vậy
script không tin vào lúc đọc: mỗi commit (`commitTime`), mỗi callback rAF và mỗi LoAF (`startTime`) được
giữ lại chỉ khi nằm trong `[resetAt, resetAt + duration]` theo `performance.now()` của trang
(`src/lib/measureWindow.ts`). LoAF vắt qua mốc cuối bị cắt ở mốc cuối. Số commit bị loại ghi ở
`droppedCommits` trong JSON. Sự kiện Socket.IO cũng đếm trong trang theo cùng mốc (listener gắn vào mọi
`WebSocket`, xem dưới); sự kiện đơn trang xử lý sau mốc cuối là _tồn sau mốc_: hàng đợi chưa kịp xử lý
lúc hết cửa sổ. JSON giữ thêm `framesSeenByNode` (frame Node thấy qua CDP) để đối chiếu.

**Độ trễ từng lượt** (JSON và bảng "Độ trễ", "Từng lượt"):

- _Trễ đọc số_ = `elapsedMs − durationMs`: trang trả lời lệnh đọc số chậm bao lâu sau mốc cuối cửa sổ.
- _paused → trang nhận_: từ mốc cuối cửa sổ (lúc gửi `paused`) tới lúc main thread xử lý frame
  `simulator:mode` paused. Đo trong trang bằng một listener gắn vào mọi `WebSocket` lúc tạo (init script
  của Playwright, không sửa app). Gồm cả thời gian POST tới server, vài ms.
- Lượt có một trong hai độ trễ **> 500 ms**, hoặc không ghi nhận `paused`, bị đánh dấu ⏱. 500 ms là
  khoảng 30 frame: trễ hơn mức đó thì người dùng thấy trang đơ, không còn là nhiễu đo. Số của lượt ⏱ vẫn
  đúng cửa sổ (đã lọc), nên vẫn vào thống kê; độ trễ là một kết quả riêng, không phải lỗi đo.

| Cột                 | Nghĩa                                                                                               |
| ------------------- | --------------------------------------------------------------------------------------------------- |
| Sự kiện đơn         | `order:created` + `order:updated` main thread của trang xử lý trong cửa sổ đo (đồng hồ của trang)   |
| Commit              | Số lần React commit cây con trong `RenderCounter` (mount + update)                                  |
| Tổng actualDuration | Tổng thời gian render cây con theo `React.Profiler` (ms, không gồm layout/paint)                    |
| Commit/sự kiện      | Commit ÷ sự kiện đơn của từng lượt. Batch bật nên thấp hơn hẳn 1                                    |
| LoAF                | Long animation frame ≥ 50 ms: số lượng, tổng thời gian, tổng `blockingDuration`                     |
| rAF/giây            | Số lần `requestAnimationFrame` chạy mỗi giây, xấp xỉ FPS (không thay được bảng Frames của DevTools) |

**Lượt nền và nguyên nhân commit.** Sau lượt khởi động, mỗi trang chạy `--baseline-runs` lượt nền
(mặc định 2): simulator paused suốt cửa sổ, cho thấy commit không do sự kiện. Script cũng đếm mọi action
Redux tới reducer bằng móc `window.__REDUX_DEVTOOLS_EXTENSION_COMPOSE__` (init script của Playwright;
`configureStore` của RTK đọc móc này khi `devTools` bật, mặc định), không sửa app. Mỗi commit được gán
cho action gần nhất trước nó nếu cách ≤ 100 ms (`attributeCommit`): action đổi state thì React render
đồng bộ trong cùng task, các commit dây chuyền (setState trong effect) theo ngay sau. Commit không có
action nào trước đó ≤ 100 ms là do state nội bộ của component. Bảng "Action Redux" tách riêng
`newOrders/highlightsExpired` (hết highlight của `useHighlightedOrders`) và số commit nó gây ra; cột
`nested-update` là commit do setState trong layout effect (phase của `React.Profiler`).

Giới hạn: khi một task có nhiều action (`socket/eventsReceived` rồi listener vá cache), commit được gán
cho action cuối của task. Gộp theo lô thì đúng, tách giữa hai action cùng lô thì không.

Số là `median (min–max)`. Dấu ⚠ khi `(max − min) / median > 20%` **và** `max − min ≥ 5` (cùng đơn vị với
số đo; tỉ lệ commit/sự kiện dùng mức sàn 0,05): đo lại, đừng đưa vào README. Mức sàn tránh ⚠ cho số nhỏ,
ví dụ 2 với 3 LoAF lệch 50% nhưng chỉ một đơn vị. Độ trễ dùng mức sàn 100 ms.

`Profiler` chỉ đo ở bản dev hoặc bản `next build --profile`; bản production thường không gọi `onRender`. HUD
"Bộ đếm render" (Admin → Cài đặt → Hiệu năng, cần bản có công cụ demo) báo "Profiler không đo" trong trường hợp đó.

## `lighthouse`

Chromium mở bằng `launchPersistentContext` có cổng remote debugging; Lighthouse 13 mở tab mới trong chính
profile đó nên dùng được cookie đăng nhập. Trình tự: đo `/admin/login` khi chưa đăng nhập, đăng nhập Admin
và Customer bằng UI, đóng mọi tab app (tránh hai tab cùng xoay vòng refresh token, D-018), rồi đo `/admin`,
`/orders`, `/orders/[id]`. Lighthouse 13 mặc định không xoá cookie hay localStorage trước mỗi lượt, chỉ xoá
cache, nên mỗi lượt vẫn là lần tải lạnh nhưng còn phiên.

Lượt kết thúc ở trang đăng nhập (mất phiên) hoặc có `runtimeError` bị loại và liệt kê trong `summary.md`.
Lượt median chọn bằng `computeMedianRun` của Lighthouse. Bảng ghi median và min–max của cả ba điểm (Performance,
Accessibility, Best Practices), và `benchmarkIndex` (điểm CPU Lighthouse đo đầu mỗi lượt) để thấy máy có bận
giữa chừng không. Báo cáo HTML từng lượt nằm cạnh `summary.md`.

## `bundle`

Đọc `.next/diagnostics/route-bundle-stats.json` (Next 16 không còn in cột "First Load JS" sau `next build`),
cộng mọi chunk JS route cần lúc tải đầu. Thô là byte trên đĩa và được đối chiếu với
`firstLoadUncompressedJsBytes` của Next (lệch thì báo ⚠). Gzip (mức 9) và brotli (mức 11) là **ước lượng**
tự nén từng chunk, không phải số server gửi. "Dùng chung" là phần mọi route cùng tải. `--compare` so với một
file `.json` trước đó.

So với `main`: build `main` ở một worktree khác cùng env với `build:deploy`, rồi đọc bằng `--root`:

```bash
git worktree add ../main-bundle origin/main && (cd ../main-bundle && pnpm install --frozen-lockfile)
(cd ../main-bundle && NEXT_PUBLIC_API_URL=http://localhost:4400 NEXT_PUBLIC_WS_URL=http://localhost:4400 \
  NEXT_PUBLIC_DEMO_TOOLS=true pnpm -F @shoppulse/admin exec next build)
(cd ../main-bundle && NEXT_PUBLIC_API_URL=http://localhost:4400 NEXT_PUBLIC_WS_URL=http://localhost:4400 \
  pnpm -F @shoppulse/customer exec next build)
pnpm -F @shoppulse/perf bundle --root ../main-bundle     # ghi results/<…>-bundle.json của main
pnpm -F @shoppulse/perf build:deploy && pnpm -F @shoppulse/perf bundle --compare results/<…main…>-bundle.json
git worktree remove ../main-bundle
```
