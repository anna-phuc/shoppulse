# ShopPulse – Test plan

Tài liệu này trả lời ba câu hỏi: mỗi tiêu chí nghiệm thu trong SPEC được test nào kiểm, test có thật sự bắt
được lỗi không (mutation), và còn gì chưa phủ, vì sao. Viết ở T20; quyết định liên quan ở D-122.

## 1. Chiến lược

| Lớp | Công cụ | Kiểm gì | Không kiểm gì |
| --- | --- | --- | --- |
| Unit | Vitest | Reducer/slice, `canTransition`, batcher, `version`, `sync:since`, schema Zod, logic thuần của client realtime | Giao diện, mạng thật |
| Component | Vitest + React Testing Library + MSW | Màn hình và component với REST giả (MSW) và client realtime giả (`FakeRealtimeClient`): lọc, phân trang, optimistic, chat, render count | Trình duyệt thật (CSS, layout, Web Locks, cookie thật, `onerror` của ảnh) |
| Integration server | Vitest + supertest + socket.io-client thật (D-022) | REST, quyền, room, `sync:since`, simulator, rate limit trên DB SQLite tạm | Giao diện |
| E2E | Playwright 1.66 (Chromium) | 3 luồng chính của SPEC + 13 case QC trên bản production build, 2 app + server thật; quét axe-core (T21) | Hiệu năng, Lighthouse, visual regression |
| Đo hiệu năng (T21) | `@shoppulse/perf`: Playwright + `React.Profiler` (bản `next build --profile`), Lighthouse 13, `route-bundle-stats.json` | Số commit khi `burst` (batch bật/tắt), Lighthouse mobile, JS tải lần đầu; chỉ chạy local, số ghi vào README | Không phải điều kiện pass/fail trên CI |
| Mutation | Thủ công theo PR | Cố ý làm hỏng code, chạy test liên quan, test phải đỏ | – |
| Coverage | `@vitest/coverage-v8` | `realtime-client`, `shared-types`: ngưỡng 70% lines, CI đỏ nếu dưới | Không đuổi coverage cho component thuần giao diện (SPEC Testing) |

### Số test

| Package | Trước T20 | Sau T20 |
| --- | --- | --- |
| shared-types | 210 | 210 |
| realtime-client | 130 | 130 |
| server | 422 | 438 |
| admin | 547 | 581 |
| customer | 218 | 246 |
| **Tổng Vitest** | **1 527** | **1 605** |
| E2E (Playwright) | 0 | 16 (3 luồng + 13 case QC) |

Coverage đo ở T20: `realtime-client` 99,41% lines (337/339), `shared-types` 100% (79/79).

### Chạy

```bash
pnpm test                      # Vitest mọi package (turbo)
pnpm -F @shoppulse/realtime-client test   # kèm bảng coverage + ngưỡng 70%
pnpm test:e2e                  # build bản E2E + Playwright (xem e2e/README.md)
```

## 2. Bảng phủ tiêu chí nghiệm thu

Trạng thái: **Phủ** = có test tự động kiểm đúng tiêu chí; **Một phần** = phủ phần kiểm được, phần còn lại có lý
do; **Chưa phủ** = không có test tự động, có lý do và nơi xử lý.

### App 1 – Admin

| Tiêu chí (SPEC) | Test | Lớp | Trạng thái |
| --- | --- | --- | --- |
| A1 Đơn mới trên Overview và Orders ≤ 1 s, không reload | `OverviewPage.realtime`, `OrdersPage.realtime` (chèn đầu, highlight), `realtimeListeners`; server `socket-simulator`; **E2E C1** (đo ≤ 1 000 ms trên cả Overview và Orders), Luồng 3 | Component + E2E | Phủ |
| A2 Đang ở trang 3, đơn mới không làm bảng nhảy; banner đếm đúng | `OrdersPage.realtime` › trang 2 → bảng không đổi + banner, `newOrdersSlice`; **E2E C5** (trang 2 + mất mạng: dòng đầu giữ nguyên, "Có 3 đơn mới", "Xem" về trang 1) | Component + E2E | Phủ |
| A3 Bộ lọc giữ sau F5 và khi copy link sang tab khác | `OrdersPage.test` (1), (7), `orderFilters.test`; **E2E C4** (F5 thật qua cookie refresh, link mở ở phiên khác) | Component + E2E | Phủ |
| A4 Hai tab cùng đổi 1 đơn → `CONFLICT`, hoàn tác, cảnh báo | `OrdersPage.optimistic` (2), `OrdersPage.test` (5); server `socket-orders` "hai admin cùng version"; **E2E C3** (2 tab thật, tab B giữ version cũ) | Component + Integration + E2E | Phủ |
| A5 `burst`: cuộn mượt, Profiler cho thấy số render giảm (số đo vào README) | `renderStats.test`, `RenderCounter.test`, `PerfHud.test` (công cụ đo); **`@shoppulse/perf render-burst`** (batch bật/tắt, CPU 4×, 5 lượt) | Component + đo local | Đo, không phải pass/fail: công cụ có test, số đo ghi vào README (D-124). "Cuộn mượt" đọc từ LoAF và rAF/giây của `render-burst`, hoặc DevTools Performance |
| A6 "Giả lập mất mạng 10 giây": vàng → xanh, đơn lúc mất mạng xuất hiện | `SettingsPage.demoTools`, realtime-client `network`/`sync`, `ConnectionBadge`; **E2E C6** (đúng nút 10 s, `sync:since` bù 2 đơn), Luồng 3 (offline của trình duyệt) | Unit + Component + E2E | Phủ |
| A7 Chat: tin hiện ngay, "đang gõ" tắt sau 3 s, cuộn lên không giật | `ChatPane.send`, `useTypingEmitter`, `ChatPane.scroll`, `messageCache`; **E2E C8** ("Khách đang gõ…" qua socket thật, tắt trong 5 s) | Component + E2E | Phủ. Phần "không giật" đo bằng `scrollTop` trong jsdom (`ChatPane.scroll`); cảm nhận mượt thật thuộc T21 |
| A8 Dark mode đổi toàn bộ AntD, không nhấp nháy khi tải | `ThemeProvider.test`, `SettingsPage.appearance`, `uiState` | Component | Một phần: "không nhấp nháy" cần đo khung hình đầu tiên trong trình duyệt thật; case QC **C12 kiểm tay** (mục 4) |

### App 2 – Customer

| Tiêu chí (SPEC) | Test | Lớp | Trạng thái |
| --- | --- | --- | --- |
| C1 Admin đổi trạng thái → đúng khách đổi Chip/Stepper + Snackbar ≤ 1 s; khách khác không nhận | `OrdersScreen.test`, `OrderDetailScreen.test`, `OrderUpdatesSnackbar.test`; server `socket-orders` "khách khác không nhận"; **E2E Luồng 1** (Chip + Snackbar ≤ 2 s), **C2** (khách demo không nhận đơn của khách khác, cả UI lẫn frame WebSocket), **C2b** (Stepper) | Component + Integration + E2E | Phủ. Ngưỡng E2E là 2 s (T20 nới cho máy CI); số đo thật ghi trong annotation của report |
| C2 Tin chat mới: `AppBar` và danh sách đơn không re-render | `ChatWidget.renderCount`, `contexts/renderCount` | Component | Phủ |
| C3 Mạng chập chờn: chỉ huy hiệu re-render | `contexts/renderCount` › useSocket, `OrdersScreen.test` › "mạng chập chờn…", `ChatWidget.renderCount`, **`ConnectionBadge.test`** (mới) | Component | Phủ |
| C4 Dark mode và ngôn ngữ giữ sau F5, không nhấp nháy | `ThemeModeContext.test`, `locale.test` (F5 giữ English, hydrate), **`ConnectionBadge.test`/`StatusChip.test`** (nhãn tiếng Anh) | Component | Một phần: "không nhấp nháy" cần trình duyệt thật → C12 kiểm tay; Lighthouse T21 |
| C5 Chuyển trang khi mở chat: tin và nháp còn | `ChatWidget.navigation.test` | Component | Phủ |
| C6 Lighthouse mobile a11y ≥ 90, dùng tốt ở 360 px | **E2E C11** (360 px: không cuộn ngang ở danh sách và chat, BottomNavigation, Fab không che Snackbar); **E2E `a11y.spec.ts`** (axe, sáng/tối, đỏ khi `serious`/`critical`); **`@shoppulse/perf lighthouse`** | E2E + đo local | Phủ phần axe trên CI; điểm Lighthouse đo local (D-124), không chạy CI |

### Yêu cầu phi chức năng

| Yêu cầu | Test | Trạng thái |
| --- | --- | --- |
| Testing: E2E 3 luồng (2 context, chat 2 chiều, `setOffline`) | E2E Luồng 1, 2, 3 | Phủ |
| Testing: coverage ~70% `realtime-client` | Ngưỡng `lines: 70` trong `vitest.config.ts`, CI đỏ nếu dưới | Phủ |
| Bảo mật: token trong bộ nhớ, refresh cookie `httpOnly` | `sessionRefresher`, `authApi`, server `auth`; **E2E C10, C10b** (cookie thật, 2 app cùng trình duyệt, Web Locks thật) | Phủ |
| Bảo mật: quyền ở REST và từng sự kiện socket; `customerId` từ token | Server `orders`, `socket-*`, `chat.test`; E2E C2 | Phủ |
| Bảo mật: chat text thuần, ≤ 1 000 ký tự | Composer (2 app), server `chat.test`, factory test; **E2E C9** (HTML của khách hiện dạng chữ, `onerror` không chạy) | Phủ |
| Bảo mật: endpoint E2E không tồn tại ngoài E2E | `e2e-routes.test` (404 khi không đặt / `false` / `1` / `TRUE`; production + E2E bị từ chối) | Phủ |
| A11y: Chip/Tag luôn có chữ | **`StatusChip.test`, `OrderStatusTag.test`** (6 trạng thái), `OrderStatusSteps.test` | Phủ |
| A11y: live region, bàn phím, focus khi đóng Drawer, `prefers-reduced-motion` | Test component của T13–T19 (`LiveRegion`, Drawer, `reducedMotion`); Admin `OrderLiveRegion.test` (D-125: gộp theo lô, giới hạn 5 s, tab ẩn, bỏ thay đổi của chính mình) | Phủ ở jsdom. Giọng đọc thật vẫn thử tay |
| A11y: quét tự động (tên, role, ARIA, tương phản) | **E2E `a11y.spec.ts`**: Admin login (form sạch, khi lỗi validate đang hiện (D-127), khi chuột nằm trên nút primary/default (D-134)), Overview, Orders (không Drawer, có kiểm màu số trang đang chọn), Drawer; Customer `/orders`, `/orders/[id]`, chat đang mở; sáng + tối; WCAG 2.0/2.1/2.2 A + AA | Phủ phần máy kiểm được; trình đọc màn hình vẫn thử tay |
| Tình huống realtime (backoff, heartbeat, `sync:since`, token hết hạn, offline, tab ẩn, StrictMode, batch, `version`) | realtime-client (130 test), server `socket-sync`, `token-expiry`; E2E Luồng 3, C5, C6 | Phủ |
| Hiệu năng (Profiler, bundle, Lighthouse) | `@shoppulse/perf` (`render-burst`, `lighthouse`, `bundle`), test của thư viện tóm tắt số đo | Đo local, không pass/fail (D-124) |

## 3. Test bổ sung trong T20

- **Component**:
  - Customer `ConnectionBadge.test` (5 trạng thái → tên truy cập, chữ hiện ra `aria-hidden`, tiếng Anh);
  - Customer `StatusChip.test` (6 trạng thái có chữ + icon, 6 nhãn khác nhau, tiếng Anh);
  - Admin `OrderStatusTag.test` (6 trạng thái, spinner "Đang cập nhật" khi `saving`);
  - Admin `OrderStatusSteps.test` thêm bước hiện tại theo từng trạng thái và bước lỗi của đơn huỷ.
- **MSW**: `src/test/msw/` (`index.ts` giữ export cũ, `factories.ts` dựng dữ liệu rồi `schema.parse`,
  `handlers.ts`). `fixtures.schema.test.ts` chạy mọi fixture cũ qua schema shared-types.
- **Server**: `e2e-routes.test` cho endpoint và cờ `E2E`.
- **E2E** (`e2e/`):

| Test | File | Kiểm gì |
| --- | --- | --- |
| Luồng 1 | `order-status-sync.spec.ts` | Admin xác nhận đơn `pending` → Chip + Snackbar của khách ≤ 2 s |
| Luồng 2 | `serial/chat.spec.ts` | Khách gửi → Admin có badge + tin; Admin trả lời → Fab khách "1 tin chưa đọc" khi widget đóng; khách mở → "Đã xem" |
| Luồng 3 | `offline-recovery.spec.ts` | `setOffline` → 3 đơn → online: socket cũ đóng, socket mới gửi `sync:since`, 3 đơn hiện đúng 1 lần (sentinel) |
| C1 | `orders-qc.spec.ts` | Đơn mới ≤ 1 s trên Overview và Orders |
| C2 | `orders-qc.spec.ts` | Khách demo không nhận cập nhật đơn của khách khác (UI và frame WebSocket), sentinel là đơn của mình |
| C2b | `orders-qc.spec.ts` | Stepper trang chi tiết đổi bước hiện tại theo `order:updated` |
| C3 | `orders-qc.spec.ts` | 2 tab Admin, tab B giữ version cũ → `CONFLICT`, cảnh báo, hoàn tác, trạng thái server |
| C4 | `orders-qc.spec.ts` | Bộ lọc giữ sau F5 và qua link ở phiên khác |
| C5 | `serial/new-orders-banner.spec.ts` | Mất mạng ở trang 2 → không nhảy, "Có 3 đơn mới", "Xem" về trang 1 |
| C6 | `offline-recovery.spec.ts` | Nút "Giả lập mất mạng 10 giây" → vàng → Live, `sync:since` bù đơn |
| C7 | `serial/chat.spec.ts` | Mất ack của `chat:send` → "Gửi lỗi" → "Gửi lại" cùng `clientId` → Admin đúng 1 tin |
| C8 | `serial/chat.spec.ts` | "Khách đang gõ…" hiện và tắt |
| C9 | `serial/chat.spec.ts` | `<img onerror>` của khách hiện dạng chữ ở Admin, không chạy |
| C10 | `session.spec.ts` | Admin + Customer cùng một trình duyệt: F5 cả hai vẫn đăng nhập; đăng xuất Customer không đụng Admin |
| C10b | `session.spec.ts` | 2 tab Admin F5 cùng lúc: mỗi tab đúng 1 refresh 200, không tab nào bị đăng xuất |
| C11 | `serial/mobile.spec.ts` | Customer 360 px |

Độc lập và song song: project `parallel` chạy song song (mỗi test tự tạo đơn qua `POST /__e2e/orders`, chỉ
khẳng định theo mã đơn của mình, phủ định luôn sau sentinel). Project `serial` (`workers: 1`, chạy sau
`parallel`) chứa các test dùng chung hội thoại chat của tài khoản khách duy nhất và C5 (banner đếm mọi đơn mới).
Lý do chi tiết ở D-122.

## 4. Không phủ tự động và lý do

| Mục | Lý do | Ở đâu thay thế |
| --- | --- | --- |
| A5 hiệu năng `burst`, Profiler, bundle, Lighthouse (C6) | Là phép đo để ghi vào README, không phải điều kiện pass/fail ổn định trên CI (runner CI dùng chung, số dao động) | `scripts/perf` (T21, D-124), chạy tay trước khi cập nhật README |
| C12 – Dark mode Admin không nhấp nháy khi tải (**kiểm tay**) | Phải đọc màu nền ở khung hình đầu tiên, trước hydrate; thời điểm đọc trong Playwright phụ thuộc tốc độ máy nên dễ flaky, cho kết quả xanh/đỏ không đáng tin. Cách kiểm tay: đặt dark mode, F5 với DevTools Performance (CPU 4× chậm), xem các khung hình đầu không có nền trắng. Logic chọn theme trước hydrate (cookie đọc ở server, D-042, D-118) đã có test component | Kiểm tay trước mỗi bản demo |
| C13 – Customer đổi English, F5 giữ English | Trùng `locale.test` (F5 giữ English, `<html lang="en">`), giá trị thêm thấp | `locale.test` |
| Resync khi mất mạng > 1 000 sự kiện (D-039) ở E2E | Cần burst dài trên server thật; logic đã phủ ở realtime-client `sync` và server `socket-sync` | Unit + Integration |
| Access token hết hạn giữa phiên ở E2E | Server dùng giờ thật, 15 phút | Server `token-expiry`, realtime-client `auth` |
| Hai khách thật nhận/không nhận cùng lúc | Seed chỉ có 1 tài khoản khách đăng nhập được; C2 kiểm chiều "khách demo không nhận đơn người khác" | Server `socket-orders` |
| Visual regression, test tải | Ngoài phạm vi T20 | – |

## 5. Mutation

Cách làm (từ T05, PR #8): sửa tạm một chỗ trong code, chạy test liên quan, test phải đỏ; khôi phục bằng
`git checkout -- <file>` và kiểm `git status` sạch giữa các lần. Mutant **tương đương** là mutant không đổi hành vi
quan sát được, nên không test nào bắt được; mỗi mutant tương đương có lời giải thích.

### 5.1 Tổng hợp PR #8 – #36

| PR | Phạm vi | Mutant | Bị bắt | Tương đương / chấp nhận | Ghi chú |
| --- | --- | --- | --- | --- | --- |
| #8 | T05 server realtime | 23 | 20 | 3 | M6 sống lần đầu, không tương đương → thêm test; test F5 tích hợp bị race (lọt M1 1/6) → chờ `disconnect` phía server |
| #10 | T06 simulator | 44 (24 + 20) | 44 | 0 | 3 sống vòng 1 (M9, M12, M18), B5 sống vòng 2 → đều thêm test |
| #11 | T07 login Admin | 9 + nhóm `safeNext` (PR không ghi số) | tất cả | 0 | **Bug thật** ở `safeNext` |
| #12 | presence | 3 | 3 | 0 | |
| #14 | T08 Orders | 36 (23 + 13) | 36 | 0 | M15 lộ **bug thật**; 6 sống vòng 2 → 4 test mới |
| #15 | T23 audience | 22 | 22 | 0 | |
| #17 | T09 realtime-client | 3 vòng: 40 / 52 / 21 | vòng 3: 14/21 | 7 ở vòng 3 (3 tương đương, 4 gần tương đương) + code phòng thủ ở vòng 2 | Mutant sống dẫn tới **bug thật** T1–T3 |
| #19 | D-108 | 1 | 1 | 0 | |
| #20 | T10 realtime-client | 52 + 6 (vòng 2b) | 46/52 sau vòng 2; 6/6 vòng 2b | 6 | 17 sống vì thiếu test → viết test; vòng 2b kiểm cách sửa **O2b** |
| #21 | T11 | 11 | 11 | 0 | |
| #22 | T14 | 9 | 9 | 0 | |
| #23 | T12 optimistic | 7 | 7 | 0 | (d) sống lần đầu → **bug thật** |
| #24 | shell 375 px | 5 | 5 | 0 | |
| #25 | T13 | 8 | 8 | 0 | Mutant (b) lộ refetch rò giữa các test → sửa test |
| #26 | UI fixes, D-112 | 6 | 6 | 0 | M2 chỉ bắt được khi render lại cha trước hydrate |
| #27 | D-111 | 4 | 4 | 0 | |
| #28 | T15 | 16 | 16 | 0 (M3 tương đương ở UI, unit bắt) | M3b sống lần đầu → thêm test |
| #29 | T16 | 21 | 21 | 0 | |
| #30 | D-116 | 4 | 4 | 0 | |
| #31 | T22A Docker | 10 | 10 | 0 | 1 mutant kiểm tay (`set -e` trong entrypoint) |
| #32 | T17 | 17 | 17 | 0 | M9 sống lần đầu (StrictMode không chạy đôi trong cây app) → thêm ca |
| #33 | D-110 | 6 (3 × 2 app) | 6 | 0 | |
| #34 | T18 | 23 | 23 | 0 | M9 sống lần đầu (bước `act` quá thô) → sửa test |
| #36 | T19 | 24 | 24 | 0 | |

PR #9, #13, #16, #18, #35 chỉ có tài liệu nên không có mutation. PR #1–#7 trước khi có quy trình này.

**Tổng** (các PR có số một vòng, không tính #11, #17, #20): **300 mutant, 297 bị bắt, 3 tương đương** (đều ở
#8). Cộng thêm: #11 (≥ 10, bắt hết), #17 (113 lượt qua 3 vòng, còn 7 được chấp nhận), #20 (58 lượt, 6 tương
đương).

### 5.2 Mutant tương đương và chấp nhận

- **#8 (T05)**:
  - token rỗng: `verifyAccessToken('')` vốn đã từ chối, bỏ kiểm tra riêng không đổi hành vi;
  - M4 bỏ `return` sau khi huỷ hẹn giờ: nhánh sau đó không làm gì thêm;
  - M5 bỏ bước kiểm lại số admin: bước này chỉ để phòng thủ, kịch bản đã bị hẹn giờ che.
- **#17 (T09)**, vòng 3:
  - N06 bỏ huỷ timer trong `startStableTimer`: trước `connect` luôn có `handleDisconnect`, hàm này đã huỷ timer;
  - S2 bỏ `clearStableTimer` trong `stop()`: `handleDisconnect` đã huỷ đồng bộ, `failAuth` không chạy khi đang kết
    nối;
  - C2b dời bước đặt lại bộ đếm ra sau `setStatus`: không có quan sát nào ở giữa;
  - gần tương đương D1 (`stop()` trước `socket.disconnect()`: ack trong buffer báo `ACK_TIMEOUT` ngay thay vì đợi,
    cùng kết quả, ghi ở D-050), D2/F1/F2 (báo status hoặc gọi `onAuthFailed` trước `stop()`: handshake bất đồng
    bộ nên `connect()` trong callback không kịp gửi bù);
  - vòng 2 chấp nhận là code phòng thủ có comment: M07, M12, M14, M15 (Socket.IO/Manager tự chặn hoặc nhánh
    không tới được), M35 (`forceNew`, giữ cho rõ ý), M40, N12, N19, N28 (chỉ có tác dụng khi chính
    `onListenerError` ném lỗi), N31 (chính là cách sửa T1).
- **#20 (T10)**: M02 (đúng theo spec), M16, M20, M21, M32 (không quan sát được trong Node), M38. Chi tiết:
  `packages/realtime-client/IMPLEMENTATION-NOTES.md`, phần T10.
- **#28 (T15)**: M3 tương đương ở mức giao diện, lớp unit bắt.

### 5.3 Năm lần mutation lộ bug thật

1. **#11 `safeNext` (T07)**: mutant đầu tiên sống sót. Hàm kiểm tra chuỗi thô nhưng trả đường dẫn đã chuẩn hoá,
   nên `/admin/../../x` và `/admin/%2e%2e/customer` thoát khỏi `/admin`. Viết test đỏ trước, sửa ở `111c785`.
2. **#14 chọn hàng loạt (T08)**: M15 (đổi trang không bỏ chọn) sống; sửa test cho quay lại trang 1 thì lộ lựa
   chọn cũ quay lại → sửa code.
3. **#17 T1–T3 (T09)**: mutant sống dẫn tới 3 lỗi: `connect()` báo `connecting` trước khi mở socket; listener gọi
   `disconnect()` khi thấy `reconnecting` lúc client vẫn refresh; `failAuth` không xoá `sendBuffer`. Sửa ở vòng code 3.
4. **#20 O2b (T10)**: vòng 2 viết test cho 17 mutant sống và lỗi review; vòng 2b kiểm 6 mutant trên code đã sửa
   (guard `refreshInFlight`, `socket.disconnect()` trong `failAuth`, …), 6/6 bị bắt.
5. **#23 khoá nút (T12)**: mutant (d) bỏ khoá nút khi `saving` sống. `isLoading` chỉ thuộc instance
   `OrderActions` hiện tại; đóng rồi mở lại Drawer khi đơn còn chờ server thì nút mở khoá. Thêm test `fd3e717`.

### 5.4 Mutation của T20

Kết quả lần chạy cuối, mỗi mutant chạy riêng rồi khôi phục, `git status` sạch giữa các lần.

**Server (Vitest, `e2e-routes.test` + `env.test`)**

| # | Mutant | Kết quả |
| --- | --- | --- |
| S-M1 | Gắn `/__e2e` vô điều kiện | Bắt (4 test: không đặt / `false` / `1` / `TRUE` → 404) |
| S-M2 | Cờ bật khi `E2E` truthy bất kỳ | Bắt (5 test) |
| S-M3 | Bỏ chặn `production + E2E` | Bắt |
| S-M4 | Ghi đơn thẳng bằng Prisma (bỏ `OrdersService`) | Bắt ("trừ kho, phát `order:created`…") |
| S-M5 | Bỏ giới hạn `count` | Bắt ("count 11 → 400") |
| S-M6 | Bỏ qua `customerEmail`, lấy khách đầu tiên | Bắt (2 test) |
| S-M7 | Nới giới hạn đăng nhập cả khi không E2E | Bắt (2 test: hàm và lần đăng nhập thứ 6 → 429) |

**E2E (sửa code app, build lại app liên quan, chạy spec)**

| # | Mutant | Test | Kết quả |
| --- | --- | --- | --- |
| E-M1 | Customer `useMyOrders` bỏ qua `order:updated` | Luồng 1 | Bắt: Chip không đổi |
| E-M2 | realtime-client bỏ `socket.disconnect()` khi trình duyệt báo `offline` | Luồng 3 | Bắt: không có socket mới sau khi online (chứng minh test không xanh nhờ Chromium giữ rồi giao bù message) |
| E-M3 | realtime-client không gửi `sync:since` khi nối lại | Luồng 3 | Bắt: "socket phải gửi sync:since" |
| E-M4 | Admin bỏ kiểm "đơn đã có trong trang" khi nhận `order:created` | Luồng 3 | **Sống**. Trong kịch bản này không có bản trùng nào được gửi tới: `sync:since` chỉ trả sự kiện có `seq` lớn hơn `lastSeq`, và không có lần tải REST nào chồng lên các sự kiện đó, nên kiểm trùng không có việc để làm. Lớp unit bắt mutant này: `realtimeListeners` (1b) và `OverviewPage.realtime` "15 order:created … kèm một lô gửi lại trùng" (2 test đỏ). Sentinel của Luồng 3 vẫn giữ: nếu server hay client gửi trùng thật, test đếm được |
| E-M5 | Customer mở widget không gửi `chat:read` | Luồng 2 | Bắt: không có "Đã xem" |
| E-M6 | Admin không tăng `unreadByAdmin` khi có `chat:message` | Luồng 2 | Bắt: không có "tin chưa đọc" |
| E-M7 | Admin bỏ hoàn tác optimistic khi lỗi (`revertOptimisticStatus`) | C3 | **Sống, chấp nhận là tương đương ở mức E2E** (cố vấn duyệt): E-M7 tương đương qua UI vì server luôn trả `details.current` khi CONFLICT (`apps/server/src/modules/orders/orders.service.ts`), `orderSaved(current)` ghi đè trạng thái lạc quan trong cùng tick (D-054); lớp component bắt (8 test); E-M7b bắt ở C3. |
| E-M7b | Admin bỏ toàn bộ xử lý `CONFLICT` (không hoàn tác, không ghi bản server) | C3 | Bắt: tab B vẫn "Đã huỷ" |
| E-M8 | Customer "Gửi lại" dùng `clientId` mới | C7 | Bắt: 2 tin ở cả Admin và widget khách |
| E-M9 | Admin render tin bằng `dangerouslySetInnerHTML` | C9 | Bắt: không còn chuỗi HTML dạng chữ |
| E-M10 | Admin bỏ Web Locks quanh refresh (D-110) | C10b (`--repeat-each 3`) | Bắt 3/3: tab bị đăng xuất, không về "Live" |
| E-M11 | Customer trang chi tiết bỏ qua `order:updated` (Stepper không đổi) | C2b | Bắt: bước "Đóng gói" không thành bước hiện tại |

**Component và factory mới**

| # | Mutant | Kết quả |
| --- | --- | --- |
| CB-M1 | `ConnectionBadge` bỏ `aria-label` | **Sống, tương đương**: `Tooltip` của MUI tự gắn `aria-label={title}` cho phần tử con khi `title` là chuỗi, nên tên truy cập vẫn đúng |
| CB-M2 | Chữ trạng thái không `aria-hidden` | Bắt (5 test) |
| CB-M3 | Bỏ số lần thử trong nhãn | Bắt (3 test) |
| SC-M1 | `cancelled` dùng nhãn của `pending` | Bắt (2 test) |
| SC-M2 | `StatusChip` bỏ icon | Bắt (6 test) |
| SC-M3 | Hiện khoá i18n thay vì chữ | Bắt (7 test) |
| OT-M1 | Spinner hiện cả khi `saving={false}` | Bắt |
| OT-M2 | Spinner không có `aria-label` | Bắt |
| OT-M3 | Đang lưu thì mất chữ trạng thái | Bắt |
| OS-M1 | Bước hiện tại lệch 1 | Bắt (5 test) |
| OS-M2 | Đơn huỷ không có bước lỗi | Bắt |
| OS-M3 | Bước huỷ mang thời điểm tạo | Bắt |
| F-M1 | Admin `makeOrder` bỏ `parse` | Bắt (4 test) |
| F-M2 | Customer `makeMessage` bỏ `parse` | Bắt (2 test) |
| F-M3 | `makeOrderListItem` bỏ kiểm `customerName` | Bắt |

**Coverage**

| # | Mutant | Kết quả |
| --- | --- | --- |
| CV-M1 | Ngưỡng lines 70 → 100 | Bắt: `realtime-client` thoát mã 1 ("Coverage for lines (99.41%) does not meet global threshold (100%)"); `shared-types` vẫn xanh vì đã 100%. Khôi phục 70 |

### 5.5 Mutation của D-123 (tải lại khi nối lại)

Mỗi mutant sửa tạm, chạy test liên quan, `git checkout -- <file>`, `git status` sạch giữa các lần.

| # | Mutant | Test bắt | Kết quả |
| --- | --- | --- | --- |
| AM1 | Admin: listener không tải lại gì | `reloadOnReconnect.test`: 503 → nối đầu; lỗi mạng → nối lại; sentinel của "đã có dữ liệu", "không còn ai xem", "một lần mỗi lần nối" | Bắt (5 test) |
| AM2 | Admin: tải lại mọi entry còn subscription không đang chạy (bỏ điều kiện `rejected` + chưa có `data`) | "đã có dữ liệu → không request thừa" (request `getOrders` đang bay ngay sau dispatch) | Bắt. Test "không còn ai xem" đỏ theo do request thừa của test trước rơi vào handler của nó; chạy riêng thì xanh |
| AM3 | Admin: bỏ kiểm subscription | "entry lỗi nhưng không còn ai xem → không tải lại" | Bắt. Test "một lần mỗi lần nối" đỏ theo (request thừa của test trước); chạy riêng thì xanh |
| CM1a | Customer `useMyOrders` không tải lại khi nối lại | `OrdersScreen.test`: 503 → nối đầu; lỗi mạng → nối lại | Bắt (2 test) |
| CM1b | Customer `useOrder` không tải lại khi nối lại | `OrderDetailScreen.test`: 503 → nối lại | Bắt |
| CM1c | Customer chat không `retryLoad` khi nối lại | `ChatContext.test` (2 test) + 3 test dùng hội thoại làm sentinel | Bắt (5 test) |
| CM2 | Customer `useMyOrders` tải lại cả khi đã có dữ liệu (bỏ điều kiện `error`) | "đã có danh sách → không request thừa", "tải lại nền lỗi → không tải lại", 2 test đếm render, "lỗi mạng → nối lại" (nối lúc đang tải huỷ request đầu) | Bắt (5 test) |
| CM3 | Customer `useReconnected` đọc `useConnectionStatus()` thay vì `subscribeReconnect` | `renderCount.test` (useMyOrders + useOrder đã có dữ liệu, mạng chập chờn → 0 render) và test đếm render có sẵn của `OrdersScreen` | Bắt (2 test) |
| CM4 | Customer `useOrder` tải lại cả `notFound` | `OrderDetailScreen.test`: 404 → nối lại không tải lại | Bắt |
| E-M12 | Admin như AM1, build lại Admin, chạy E2E D-123 | `offline-recovery.spec.ts` "D-123" | Bắt: dòng đơn không hiện, bảng giữ trạng thái lỗi |

### 5.6 Mutation của T21 (công cụ đo, axe, sửa tương phản)

Cùng cách làm: sửa tạm, chạy test liên quan, `git checkout -- <file>`, `git status` sạch giữa các lần.

| # | Mutant | Test bắt | Kết quả |
| --- | --- | --- | --- |
| M1 | `renderStats.record` không lưu sample | `renderStats.test` (3), `RenderCounter.test` (3) | Bắt (6 test) |
| M2 | Đảo cờ đo: lưu sample khi **tắt** | `RenderCounter.test`: đếm khi bật, không lưu khi tắt, bridge | Bắt (3 test) |
| M3 | `RenderCounter` bỏ `<Profiler>` khi đang tắt đo | "bật lại giữa chừng không remount cây con" | Bắt |
| M4 | HUD đọc số theo từng commit (store báo subscriber mỗi sample) | `PerfHud.test` "nhịp 1 000 ms", `renderStats.test` "không báo theo từng sample" | Bắt (2 test) |
| M5 | `median` lệch một phần tử | `stats.test` (5) | Bắt |
| M6 | Ngưỡng không ổn định `>` → `>=` | `stats.test` "đúng bằng ngưỡng 0,2 → vẫn ổn định", định dạng ⚠ | Bắt (2 test) |
| M7 | Gắn `window.__SHOPPULSE_PERF__` cả khi `demoToolsAvailable()` false | `RenderCounter.test` "production không có cờ demo" | Bắt |
| M8 | `checkRun` không loại lượt kết thúc ở trang đăng nhập | `lighthouseSummary.test` (3) | Bắt |
| M9 | `role="status"` trên HUD | `PerfHud.test` "không là live region" (và 3 test tìm HUD theo role `complementary`) | Bắt |
| M10 | `a11y.spec.ts` chỉ chặn `critical` | Tạo tạm vi phạm `serious` (chữ phụ Customer `#b0b8b7`, `color-contrast`), build lại Customer: spec đúng **đỏ**, spec đột biến **xanh** (bỏ sót) | Bắt: lọc `serious` là cần thiết |
| T1–T6 | Bỏ từng token tương phản (chữ mô tả, placeholder tối, link sáng, mục menu chọn tối, Tag `gold7`, chữ nút danger tối) | `tokens.test` "tương phản chữ ≥ 4,5:1" đúng theme và đúng nhóm | Bắt (6/6) |
| A1 | `AccountMenu` về `aria-label="Tài khoản"` | `AdminShell.test` "tên đọc được chứa email" | Bắt |
| A2 | Customer bỏ `contrastThreshold: 4.5` | `theme.test` Chip sáng và tối | Bắt (2 test) |
| A3 | Fab chat luôn render `Badge` | `ChatWidget.test` "badge về 0 → chữ trong Fab không còn số cũ" | Bắt |
| A4 | Bỏ CSS nới vùng bấm nút hiện/ẩn mật khẩu (`LoginScreen.module.css`), build lại Admin | E2E `a11y.spec.ts` Admin `/admin/login` sáng và tối (`target-size`) | Bắt (2 test) |
| T7 | Theme tối đổi `borderRadius` (token ngoài `ALLOWED_THEME_DIFF`) | `tokens.test` "cùng token ngoài ALLOWED_THEME_DIFF" | Bắt |

Sau review phương pháp đo (PR #40), chạy bằng script sửa tạm từng chỗ rồi khôi phục, `git status` sạch sau cùng:

| # | Mutant | Test bắt | Kết quả |
| --- | --- | --- | --- |
| M11 | `clipToWindow` bỏ lọc theo cửa sổ (mọi commit/rAF/LoAF/action/sự kiện đều tính) | `measureWindow.test` | Bắt (5 test) |
| M12 | `isLagging` bỏ qua trễ nhận `paused` và lượt không ghi nhận `paused` | `burstSummary.test` "đánh dấu lượt trễ" | Bắt |
| M13 | Bỏ mức sàn tuyệt đối của ⚠ (chỉ còn > 20%) | `stats.test` "số nhỏ", "mức sàn riêng cho tỉ lệ" | Bắt (2 test) |
| M14 | Thứ tự lượt về ABAB | `args.test` thứ tự ABBA, "thứ tự trung bình bằng nhau" | Bắt (2 test) |
| M15 | `PerfHud` bỏ qua khoá ẩn HUD | `PerfHud.test` "khoá ẩn HUD → vẫn đo, không hiện" | Bắt |
| M16 | Không nhận ra máy chạy pin | `warnings.test` "chạy pin và Low Power Mode" | Bắt |
| M17 | Không cảnh báo HEAD lúc đo khác HEAD lúc build | `warnings.test` "HEAD lúc đo khác lúc build" | Bắt |
| M18 | `crossCheckRaw` không bao giờ báo lệch | `bundle.test` "lệch → liệt kê route" | Bắt |
| M19 | `attributeCommit` bỏ giới hạn 100 ms | `measureWindow.test` "gán commit cho action gần nhất" | Bắt |
| M20 | `benchmarkIndex` tính cả lượt Lighthouse hỏng | `lighthouseSummary.test` "min–max … benchmarkIndex" | Bắt |
| M21 | rAF/giây chia cho `elapsedMs` thay vì cửa sổ | `burstSummary.test` (2) | Bắt (2 test) |
| M22 | Không đếm sự kiện tồn sau mốc | `measureWindow.test` "tồn đọng" | Bắt |

### 5.7 Mutation của D-125 (live region đơn hàng của Admin)

Script sửa tạm từng chỗ, chạy `src/features/announcements` + `OrdersPage.realtime.test`, khôi phục; `git status` sạch sau cùng.

| # | Mutant | Test bắt | Kết quả |
| --- | --- | --- | --- |
| M1 | Không gộp: từng sự kiện của lô đi qua bộ giới hạn riêng | `OrderLiveRegion.test` "một lô 3 đơn mới + 1 đơn đổi trạng thái → đúng một câu", "đếm theo đơn", "cạnh đầu" | Bắt (3 test) |
| M2 | Không giới hạn tần suất (mỗi lô đọc ngay) | "burst 10 giây … 3 câu", "lô cộng dồn chỉ gồm một đơn", "tab ẩn trước khi tới hẹn", "rời Orders" | Bắt (4 test) |
| M3 | Vẫn báo khi tab ẩn (`isVisible` luôn `true`) | Hai test "tab ẩn" | Bắt (2 test) |
| M4 | Bỏ điều kiện version (đọc cả thay đổi của chính mình) | "đổi do chính admin này làm không đọc lần hai", `orderAnnouncements.test` "version lớn hơn hẳn" | Bắt (2 test) |
| M5 | `getState()` thay `getOriginalState()` | "… admin khác đổi đơn đang hiện thì đọc" | Bắt |
| M6 | Đếm theo sự kiện thay vì theo đơn | "đếm theo đơn", "lô cộng dồn chỉ gồm một đơn", 2 test `collectOrderChanges` | Bắt (4 test) |
| M7 | Bỏ `key` của câu (câu giống câu trước không chèn node mới) | "cùng một câu hai lần", "burst", "cạnh đầu", M12, M13 | Bắt (5 test) |
| M8 | Bật ở mọi trang | "ở Inbox: … không đọc đơn", "rời Orders" | Bắt (2 test) |
| M9a | Rời trang không huỷ hẹn giờ, không xoá text | "rời Orders → huỷ câu đang chờ, xoá text" | Bắt |
| M9b | Không gỡ listener khi dọn effect | "rời Orders …" | Bắt |
| M10 | Bỏ cạnh cuối (lô trong lúc chờ bị mất) | "burst", "lô cộng dồn chỉ gồm một đơn", M12 | Bắt (3 test) |
| M11 | `NewOrdersBanner` vẫn `role="status"` | `OrdersPage.realtime.test` "ở trang 2 … banner" (không thuộc tính live) | Bắt |
| M12 | Đặt region trong trang Orders (trong `RenderCounter`) thay vì AdminShell | "trang Orders (trong Profiler) không có thêm commit nào" (9 → 11 commit) và 15 test khác | Bắt (16 test) |
| M13 | Luôn dùng câu đếm số | Hai test "đúng 1 đơn đổi trạng thái", "đổi do chính admin…", M12, `formatOrderAnnouncement` | Bắt (5 test) |

### 5.8 Mutation của D-127 (đỏ theme tối của Admin)

Script sửa tạm từng chỗ, chạy `src/theme` + `OverviewPage.test` (unit), hoặc build lại Admin rồi chạy E2E
`a11y.spec.ts -g "có lỗi form"` ở máy; `git checkout -- <file>`, `git status` sạch sau mỗi lần.

| # | Mutant | Test bắt | Không được đỏ | Kết quả |
| --- | --- | --- | --- | --- |
| M1a | Bỏ seed `colorError` tối (về `#dc4446`) | `tokens.test` tối: chữ đỏ 3 nền, seed red-4, "đỏ (nút danger, Tag)". E2E: run CI của commit test trước fix, chỉ login lỗi form (dark) đỏ, 4,34:1 | bản sáng | Bắt |
| M1b | Seed tối `'#dc4446'` | Như M1a, thêm test chung `ALLOWED_THEME_DIFF` tối | bản sáng | Bắt |
| M2 | Chuyển `'#ff7875'` sang theme sáng, tối không đặt | Unit: chữ đỏ sáng và tối, `ALLOWED_THEME_DIFF` sáng, "đỏ (…)" sáng và tối. E2E ở máy: login lỗi form sáng (2,56:1) và tối (4,34:1) | | Bắt |
| M2' | Tối không đặt `colorError`, sáng giữ `#cf1322` | Unit tối: chữ đỏ, seed red-4, "đỏ (…)" | mọi test sáng | Bắt, sáng xanh |
| M3 | Khôi phục ghi đè Button/Tag như `main`, bỏ seed toàn cục | Unit tối: chữ đỏ 3 nền, seed red-4 | "đỏ (nút danger, Tag)" (ghi đè vẫn đạt) | Bắt, test "đỏ" xanh đúng chủ đích |
| M4 | Bỏ `Button.dangerColor` tối | "đỏ (nút danger, Tag)" tối | | Bắt |
| M5 | `DeltaIndicator` tối dùng `colorErrorText` | `OverviewPage.test` tối (không còn hex ghim) | | Bắt |
| M6 | Tag tối ghi đè lại `colorError: '#dc4446'` | "đỏ (nút danger, Tag)" tối | | Bắt |
| M7 | Xoá `'colorError'` khỏi `ALLOWED_THEME_DIFF` | "cùng token ngoài ALLOWED_THEME_DIFF" | | Bắt |
| M8 | E2E bỏ bước submit (quét form sạch) | E2E ở máy: login lỗi form sáng và tối đỏ ở `toBeVisible` | | Bắt (2 test) |
| M9 | Bỏ `Badge.colorTextLightSolid` / `Dropdown.colorTextLightSolid` tối (từng cái) | "chữ số đếm Badge và mục danger Dropdown" tối | bản sáng | Bắt (mỗi cái 1 test) |

### 5.9 Mutation của D-133 (thẻ KPI đang tải cao bằng thẻ thật, CLS Overview)

Sửa tạm `KpiCards.tsx`/`Kpi.module.css`, chạy `KpiCards.test` (unit) và `e2e/tests/overview-layout.spec.ts` (2 viewport), khôi phục; `git status` sạch sau cùng.

| # | Mutant | Test bắt | Kết quả |
| --- | --- | --- | --- |
| S1 | Trả lại `<Card loading aria-busy aria-label>` | Unit (2 test); E2E 412 và 1280 | Bắt (unit 2; E2E 2: thẻ đang tải 190 px, thẻ thật 143,7 / 164,1 px) |
| S2 | Bỏ dòng giữ chỗ delta | Unit "cùng cấu trúc"; E2E | Bắt (unit 1; E2E 2: lệch 30 / 50,4 px) |
| S3 | Bỏ `title` của Statistic trong thẻ đang tải | Unit (2 test); E2E | Bắt (unit 2; E2E 2: lệch 26 px) |
| S4 | Bỏ `aria-busy` | Unit (2 test) | Bắt |
| S5 | Dòng giữ chỗ delta dùng `font-size: 16px` (thẻ thật 13 px) | E2E (lệch > 1 px) | Bắt (E2E 2: lệch 3,1 px ở 412, 4,7 px ở 1280) |

### 5.10 Mutation của D-136 (thẻ KPI đang tải cao bằng thẻ thật ở mọi trạng thái delta)

`e2e/tests/overview-layout.spec.ts` có 12 test: 4 trạng thái delta (`up` +12,5, `down` −12,5, `flat` 0, `none` null,
ghi đè `deltaPct` của mọi response `/kpi/today`) × 3 bề rộng (412 × 823, 768 × 1024, 1280 × 800). Mỗi mutant: sửa
tạm, build lại Admin (trừ R3), chạy `KpiCards.test` + `DeltaIndicator.test` (unit) và spec E2E với `--project=parallel`
ở máy (mac), khôi phục bằng `git checkout`; `git status` sạch sau cùng. Đỏ ghi theo test E2E đỏ / 12.

| # | Mutant | Test bắt | Kết quả |
| --- | --- | --- | --- |
| R1 | `none` về markup cũ (một `Typography.Text` "— Chưa có số liệu hôm qua để so sánh") | Unit (2); E2E `none` 768, 1280 | Bắt (unit 2; E2E 2/12: thẻ cao 165,7 px, thẻ đang tải 164,1 px) |
| R2 | Bỏ rule `@container kpi-delta` | E2E `flat`, `none` 768, 1280 | Bắt (E2E 4/12: thẻ 143,7 px, đang tải 164,1 px) |
| R3 | Bỏ ghi đè `deltaPct` trong E2E (dùng số thật) | Khẳng định `data-trend` trước khi đo | Bắt (E2E 9/12, đều ở `toHaveCount` của `[data-trend="up\|down\|flat"]`). 3 test `none` xanh vì lúc chạy (00:3x giờ VN) dữ liệu thật đúng là `none`: đúng thiết kế, trạng thái nào khác dữ liệu thật thì đỏ |
| R4 / S1 | Trả lại `<Card loading aria-busy aria-label data-metric />` | Unit (3); E2E | Bắt (unit 3; E2E 12/12: đang tải 190 px) |
| R4 / S2 | Bỏ dòng giữ chỗ delta | Unit (2); E2E | Bắt (unit 2; E2E 12/12: lệch 30 / 50,4 px) |
| R4 / S3 | Bỏ `title` của Statistic trong thẻ đang tải | Unit (2); E2E | Bắt (unit 2; E2E 12/12: lệch 26 px) |
| R4 / S4 | Bỏ `aria-busy` | Unit (3); E2E (chờ 4 thẻ `aria-busy`) | Bắt (unit 3; E2E 12/12) |
| R4 / S5 | Dòng giữ chỗ delta `font-size: 16px` | E2E | Bắt (E2E 12/12: lệch 3,1 px ở 412, 4,7 px ở 768/1280) |
| R5 | Giữ cấu trúc mới, trả chữ `none` về bản dài "Chưa có số liệu hôm qua để so sánh" | Unit (1); E2E `none` 768, 1280 | Bắt (unit 1; E2E 2/12: nhãn 3 dòng, thẻ 186,1 px) |
| R6 | Ngưỡng container `179.98px` (thẻ hẹp không còn bị ép 2 dòng) | E2E `flat`, `none` 768, 1280 | Bắt (E2E 4/12: thẻ 143,7 px, đang tải 164,1 px) |

Trước bản sửa (commit test `eba87d3`): CI run 51121773846 đỏ 5 test, chỉ ở khẳng định chiều cao / đỉnh biểu đồ,
không có khẳng định `data-trend` nào đỏ: `flat` 768 và 1280 (thẻ thấp hơn 20 px), `none` 768 và 1280 (cao hơn
1,58 px), `none` 412 (đỉnh biểu đồ lên 1,69 px). Ở máy (mac) đỏ 4 test (`none` 412 xanh: font mac cho dòng
`.deltaValue` + nhãn cao bằng dòng chỉ có nhãn).

### 5.11 Mutation của D-135 (panel chat Customer tải lười)

Sửa tạm `chatPanelLoader.ts`, `ChatWidget.tsx` hoặc `OrderDetailScreen.tsx`, chạy 5 file `ChatWidget.lazy*.test.tsx`
(test 1–8), khôi phục; `git status` sạch sau cùng. Mỗi file test đếm số lần module `./ChatPanel` được tải bằng factory
của `vi.mock` và giữ hoặc làm lỗi lần tải bằng promise do test điều khiển (`chatPanel.test-utils.ts`). Các test cần
"panel chưa tải" nằm ở file riêng vì Vitest chỉ tải module một lần trong một file.

| # | Mutant | Test bắt | Kết quả |
| --- | --- | --- | --- |
| C1 | Loader import tĩnh `./ChatPanel` (panel về lại first-load) | (1) và mọi test có "đang tải" | Bắt (5 test: 1, 4, 6, 7, 8) |
| C2 | Badge chỉ render khi panel đã tải (Fab/Badge dời vào phần tải lười) | (1) | Bắt |
| C3 | Bỏ tải trước theo ý định ở Fab | (4) | Bắt |
| C4 | `aria-controls` có cả khi panel chưa có trong DOM | (6) | Bắt |
| C5 | Bỏ trả focus về Fab khi đóng panel desktop | (3) | Bắt |
| C6 | Bỏ trạng thái "đang tải" (`role="status"`) | (6), (7), (8) | Bắt (3 test) |
| C7 | "Hỏi shop" chỉ điền sẵn mã đơn khi panel đã tải lúc bấm | (7) | Bắt |
| C8 | Tải lỗi không bỏ promise: "Thử lại" dùng lại promise đã lỗi | (8) | Bắt |

Sửa test có sẵn (duyệt ở Q40): test (4) của `ChatWidget.test.tsx` chờ dialog bằng `findByRole` thay vì đọc ngay sau
click, vì panel tới sau một lần tải. Giá trị "Đơn SP1024: " và focus vẫn kiểm nguyên văn.

### 5.12 Mutation của D-134 (hover/active của nút, số trang, link)

Script sửa tạm từng chỗ, chạy `src/theme` (unit), hoặc build lại Admin rồi chạy E2E `a11y.spec.ts -g "khi hover"` ở
máy. Sau mỗi lần `git checkout -- <file>`, `git status` sạch.

| # | Mutant | Test bắt | Không được đỏ | Kết quả |
| --- | --- | --- | --- | --- |
| P1 | Bỏ `colorPrimaryHover` sáng | Unit sáng: primary, default, Pagination khi hover; "cùng token ngoài ALLOWED_THEME_DIFF". E2E ở máy: hover primary sáng (3,77) và default sáng (3,77) | mọi test tối | Bắt |
| P2 | Bỏ `Button.colorPrimaryHover` tối | Unit tối primary hover. E2E ở máy: hover primary tối (4,39) | sáng; nút default tối | Bắt |
| P3 | Bỏ `Button.defaultHoverColor` tối | Unit tối default. E2E ở máy: hover default tối (axe 3,55: chữ nhận ghi đè `#665cd5` của Button) | nút primary | Bắt |
| P4 | Bỏ `Button.defaultActiveColor` tối | Unit tối default (1,90) | | Bắt |
| P5 | `colorPrimaryHover: '#665cd5'` toàn cục ở theme tối thay vì trong Button, bỏ `defaultHover*`/`defaultActive*` | Unit tối default; test chung `ALLOWED_THEME_DIFF` tối (3,56) | | Bắt |
| P6 | Bỏ `Pagination.itemActiveColorHover` tối | Unit tối Pagination khi hover | | Bắt |
| P7 | E2E bỏ `hover()` | E2E: 4 test hover đỏ ở `toHaveCSS`, axe không được chạy ở trạng thái thường | | Bắt (4) |
| P8 | Xoá `'colorPrimaryHover'` khỏi `ALLOWED_THEME_DIFF` | "cùng token ngoài ALLOWED_THEME_DIFF" | | Bắt |
| P9 | Bỏ `colorLinkHover` sáng | Unit sáng link (2,26) | tối | Bắt |
| P10 | Bỏ `Pagination.itemActiveColor` tối | Unit tối số trang (2,44). E2E `/admin/orders (dark)` `toHaveCSS` (đo trên build trước fix: `rgb(70, 63, 198)`) | sáng | Bắt |

### 5.13 Mutation của D-137 (đếm số KPI qua text node)

§5.12 dành cho D-134. Sửa tạm `useCountUpText.ts` (K1: trả `KpiCards.tsx` và `useCountUp.ts` về bản `origin/main`),
chạy `KpiCards.countUp.test.tsx` (3 test chuyển từ `useCountUp.test.tsx` + test 1–6), khôi phục; `git status` sạch
sau cùng.

| # | Mutant | Test bắt | Kết quả |
| --- | --- | --- | --- |
| K1 | Quay lại `setState` mỗi khung (`useCountUp` cũ) | (1) | Bắt: 79 commit so với 4 (3 lần đổi) |
| K2 | Khung cuối không ghi `format(target)` | (2) và các test chờ tới đích | Bắt (6 test) |
| K3 | Bỏ nhánh giảm chuyển động | "giảm chuyển động", (1), (3) | Bắt (3 test) |
| K4 | Bật giảm chuyển động giữa chừng không ghi số cuối | (3) | Bắt |
| K5 | `from` lấy đích cũ thay vì số đang hiện | "đổi tiếp khi đang chạy" | Bắt |
| K6 | Bỏ `cancelAnimationFrame` | (4), (3) | Bắt (2 test) |
| K7 | Ghi `textContent` thay vì `nodeValue` | (5) và mọi test có hiệu ứng | Bắt (8 test: text node gốc bị thay, lần ghi sau lỗi) |
| K8 | Effect chạy mỗi lần render (bỏ deps), đặt lại mốc thời gian | (6) | Bắt |
| K9 | Khung cuối gọi thêm 1 `setState` (Q47) | (1) | Bắt: 7 commit so với 4 |

Sửa test có sẵn (duyệt ở Q39 mục 3): `useCountUp.test.tsx` kiểm số hook trả về; hook bị thay nên 3 test chuyển sang
kiểm text DOM của thẻ (`KpiCards.countUp.test.tsx`), giữ nguyên kỳ vọng. Bảng "assertion cũ → assertion mới" ở D-137.

## 6. Bug tìm được trong T20

Không tìm thấy lỗi trong code ứng dụng. Mọi test E2E và case QC xanh trên code hiện tại; các mutant sống đều có
giải thích ở mục 5.4.

Quan sát (đã ghi vào D-122, không phải lỗi so với SPEC):

- Khi context đang `setOffline(true)`, Chromium không báo sự kiện `close` của WebSocket mà trang đã tự đóng; sự
  kiện tới sau khi online lại.
- Luồng 3 từng đỏ 1 lần trong khoảng 20 lượt chạy. Nguyên nhân ở test: test đi offline khi `GET /orders` của
  trang 1 còn đang chạy (AntD render một dòng giữ chỗ lúc tải, nên "dòng 1 hiện ra" chưa có nghĩa là đã tải
  xong). Request lỗi, bảng hiện "Không tải được danh sách đơn." + "Thử lại", và sự kiện bù sau khi nối lại
  không có cache để vá. Đã tái hiện có chủ đích (giữ `GET /orders` 1,5 giây rồi offline) và sửa test: chờ dòng
  có mã đơn. Về phía app: lần tải đầu lỗi khi offline thì sau khi nối lại bảng không tự tải lại (vẫn ở trạng thái
  lỗi, có nút "Thử lại"). Cố vấn đã quyết đây là **cải tiến sẽ làm ở PR `feat/reload-on-reconnect` (D-123)**;
  PR T20 không sửa code app. **Đã sửa ở D-123:** socket về `connected` thì app tự tải lại các request lỗi lần
  đầu (Admin mọi query RTK, Customer đơn hàng và chat); E2E "D-123" trong `offline-recovery.spec.ts` tái hiện đúng
  kịch bản này (giữ `GET /orders` đầu, offline, request lỗi mạng, online → bảng tự hiện, không bấm nút). Mutation
  ở §5.5.
- C6 từng đỏ khi chạy `--repeat-each=6 --workers=3`: trong 10 giây chờ, các test song song tạo hơn 18 đơn và đẩy
  2 đơn của C6 ra khỏi 20 dòng đầu. Sửa test: tìm theo mã đơn.
- C6 lại đỏ trên CI (run 51074270726, `SP1214`, `toHaveCount(1)` nhận 0 suốt 5 giây). Nguyên nhân ở test, lộ ra
  một lỗi app:
  - Sau Enter, app đổi URL bằng `history.replaceState`. URL đổi ngay, còn `useSearchParams` của Next về sau một
    Transition.
  - Với mã thứ nhất, `toHaveCount(1)` qua ngay trên trang chưa lọc, vì 2 đơn còn trong 20 dòng đầu.
  - Test gõ mã thứ hai trước khi state của lần tìm thứ nhất về. Khi state về, khối đồng bộ URL → ô của
    `OrderFiltersBar` ghi đè ô bằng mã thứ nhất, Enter thành no-op, hẹn giờ debounce của mã thứ hai bị huỷ.
  - Tái hiện ở local khi hãm CPU 4× qua CDP. Artifact trace của run CI đã hết (404), nên việc `SP1214` là mã
    thứ hai là suy luận từ cơ chế và từ các lần đỏ ở local.

  Sửa test: sau mỗi Enter, áp dụng xong lần tìm rồi mới gõ mã tiếp, theo thứ tự sau.
  1. URL có `q=<mã>`. Một mình bước này không đủ: URL đổi trước khi state về.
  2. Bảng trong `main` chỉ còn đúng một dòng là mã đó. Trang chưa lọc luôn có 20 dòng, nên bước này chỉ qua khi
     state lọc đã về.
  3. Ô tìm kiếm có đúng mã, kiểm sau lần đồng bộ URL → ô.
  4. Đọc cả ba (URL, ô, mã các dòng) trong một lần đọc của trang. Ba bước trên thử lại riêng từng bước, nên một
     trang dao động giữa hai trạng thái có thể cho mỗi bước qua ở một thời điểm khác (mutant M4 dưới đây).
     Plan ban đầu chỉ có bước 1–3. Bước 4 thêm sau khi chạy mutation: ba bước lẻ bỏ lọt M4 3/3, vì mỗi bước qua
     ở một thời điểm khác nhau. `expect.poll` dùng timeout mặc định của `expect`, không chờ cố định, không retry.

  Lỗi app (gõ tiếp ngay sau Enter hoặc sau debounce thì mất chữ) sửa ở PR `fix/admin-search-sync` (D-129).

  Mutation của C6. Mỗi mutant app sửa tạm, build lại Admin, chạy C6 3 lần với `--workers=1`, rồi
  `git checkout -- apps/admin/src`.

  | # | Mutant | C6 cũ | C6 mới | Bước bắt |
  | --- | --- | --- | --- | --- |
  | M1 | Enter không lọc: `onSearch` no-op, bỏ hẹn giờ debounce | 3/3 xanh (lọt) | 3/3 đỏ | 1 (URL) |
  | M2 | URL dùng `search=` thay `q=` (app tự đọc `search`): bảng và ô đúng, link không có `q` | 3/3 xanh (lọt) | 3/3 đỏ | 1 (URL) |
  | M3 | Request `GET /orders` bỏ `q`: URL và ô đúng, bảng chưa lọc | 3/3 xanh (lọt) | 3/3 đỏ | 2 (một dòng) |
  | M4 | Khối đồng bộ dùng `setText(syncedQ ?? '')` (giá trị cũ). Trang dao động mỗi khoảng 300 ms giữa (`q=<mã>`, ô trống, 1 dòng) và (không `q`, ô `=<mã>`, 20 dòng) | 3/3 xanh (lọt) | 3/3 đỏ | 4 (một lần đọc). Bản chỉ có bước 1–3 để lọt 3/3 |
  | M5 | Giữ nguyên app, hãm CPU 4× (bản sao C6 trong scratchpad, `--repeat-each=30`, 3 worker) | 1/30 đỏ, đúng dạng lỗi CI | 30/30 xanh | Không còn đua |

  Mutant ở test: bỏ một kiểm tra (cả bước lẻ lẫn trường tương ứng trong lần đọc ở bước 4), rồi chạy với mutant app.

  | # | Mutant test | Kết quả |
  | --- | --- | --- |
  | T1 | Bỏ kiểm URL `q=` | M2 lọt 3/3. M1 vẫn bị bước 2 bắt |
  | T2 | Bỏ kiểm giá trị ô | M4 lọt 3/3 |
  | T3 | Bỏ "đúng một dòng" (còn `toHaveCount(1)` theo mã như cũ) | Chỉ M3 lọt 3/3. M1 vẫn bị bước URL bắt |
  | T4 | Chỉ giữ bước 1 và 3 (bỏ bước 2 và 4), CPU 4×, `--repeat-each=30` | Đỏ 0/30 (tần suất quan sát được, không phải ngưỡng) |
  | T5 | Bỏ bước 4 (giữ bước 1–3) | M4 lọt 3/3. Test đầy đủ cùng bản build M4: đỏ 3/3 ở bước 4 |

  M5 (30/30 xanh so với 1/30 đỏ của test cũ) và T4 (0/30) không có ý nghĩa thống kê: lỗi gốc hiếm, 30 lượt
  không đủ để phân biệt. Bằng chứng chính là M1–M4, T1–T5 và cơ chế lỗi đã tái hiện.
