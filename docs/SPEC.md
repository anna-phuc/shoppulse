# ShopPulse – Spec chi tiết

## Tổng quan

ShopPulse là hệ thống vận hành shop online theo thời gian thực, gồm 2 app dùng chung một backend WebSocket. Mục tiêu là một project portfolio chứng minh được Redux Toolkit, Context API, WebSocket, Ant Design và Material UI trong bối cảnh nghiệp vụ thật, làm xong trong khoảng 3 tuần.

| App | Người dùng | Việc chính | UI | State |
| --- | --- | --- | --- | --- |
| Admin Dashboard | Chủ shop, nhân viên vận hành | Theo dõi đơn, KPI, tồn kho, trả lời chat khách | Ant Design | Redux Toolkit + RTK Query |
| Customer Portal | Khách mua hàng | Tra cứu đơn, nhận cập nhật trạng thái, chat với shop | Material UI | Context API |

**Mục tiêu đo được khi hoàn thành**

- Đơn mới từ simulator hiện trên Admin trong vòng 1 giây, không cần reload.
- Admin đổi trạng thái đơn → Customer Portal của đúng khách đó cập nhật ngay.
- Rớt mạng rồi có mạng lại: app tự kết nối lại và bù dữ liệu bị lỡ, người dùng không phải thao tác.
- Dashboard vẫn mượt khi simulator đẩy dồn dập (chế độ "burst").
- Có link demo công khai, tài khoản demo sẵn, README giải thích quyết định kỹ thuật.

**Ngoài phạm vi** (để giữ tiến độ 3 tuần)

- Thanh toán thật, vận chuyển thật, tích hợp Shopify/sàn TMĐT.
- Đăng ký tài khoản, quên mật khẩu, phân quyền chi tiết theo từng chức năng (chỉ có 2 vai trò: `admin`, `customer`).
- Database production: dùng SQLite hoặc lưu trong bộ nhớ là đủ.
- App mobile native.

## Kiến trúc và tech stack

ShopPulse là một monorepo gồm 3 app và 2 package dùng chung. Hai app frontend nói chuyện với server qua REST (tải dữ liệu, lọc) và WebSocket (đẩy thay đổi).

Sơ đồ kiến trúc (dạng chữ):

```
Admin Dashboard (Next.js · Ant Design · Redux Toolkit + RTK Query · socketMiddleware + batch)
        │  REST (tải lần đầu, lọc)  +  WebSocket (đẩy thay đổi, 2 chiều)
        ▼
Server (Node.js: Express REST API · Socket.IO, rooms, seq · Order simulator · SQLite + Prisma)
        ▲
        │  REST  +  WebSocket
Customer Portal (Next.js · Material UI · Context API + useReducer · useSocketEvent hook)

packages/ (import bởi cả hai app và server)
  - shared-types: type sự kiện, Zod schema, canTransition
  - realtime-client: reconnect, heartbeat, batch, sync:since
```

Đường đứt nét là quan hệ import: cả hai app đều dùng chung lõi `realtime-client`, chỉ khác cách bọc (Redux middleware hoặc Context).

### Cấu trúc monorepo

```
shoppulse/
  apps/
    admin/              # Next.js + Ant Design + Redux Toolkit
    customer/           # Next.js + Material UI + Context API
    server/             # Express + Socket.IO + simulator
  packages/
    shared-types/       # entity, event map, Zod schema, canTransition
    realtime-client/    # RealtimeClient, batcher, reconnect, sync
    config/             # tsconfig, eslint, prettier dùng chung
  turbo.json
  pnpm-workspace.yaml
```

### Tech stack

| Lớp | Lựa chọn | Lý do |
| --- | --- | --- |
| Framework | Next.js (App Router) + TypeScript strict | Đúng stack đang dùng ở công ty, nhà tuyển dụng React hay yêu cầu |
| Monorepo | pnpm workspace + Turborepo | Chia sẻ type và logic, build/cache song song |
| UI Admin | Ant Design | Table, Form, DatePicker mạnh cho dashboard |
| UI Customer | Material UI | Giao diện hướng người dùng cuối, theme linh hoạt |
| State Admin | Redux Toolkit + RTK Query + listener middleware | State dùng chung lớn, cache server, chỗ để socket vá dữ liệu |
| State Customer | Context API + useReducer | App nhỏ, ít state toàn cục |
| Realtime | Socket.IO (client + server) | Có sẵn room, ack, reconnect; typed event |
| Validate | Zod | Một schema cho cả client và server |
| Server | Express + Prisma + SQLite | Đủ cho demo, dễ deploy |
| Test | Vitest, React Testing Library, MSW, Playwright | Phủ unit, component, E2E |
| CI/CD | GitHub Actions, Vercel, Render/Railway | Tự động lint, test, deploy |

## Mô hình dữ liệu và hợp đồng sự kiện

Mọi type nằm trong package `@shoppulse/shared-types`, được cả server và 2 app import. Đổi một field ở đây thì TypeScript báo lỗi ở mọi nơi dùng sai.

### Thực thể chính

| Thực thể | Field chính | Ghi chú |
| --- | --- | --- |
| `Order` | `id`, `code`, `customerId`, `items[]`, `total`, `status`, `createdAt`, `updatedAt`, `version` | `version` tăng mỗi lần sửa, dùng để chống ghi đè dữ liệu cũ |
| `OrderItem` | `productId`, `name`, `qty`, `price`, `cost` | `cost` để tính lợi nhuận ước tính |
| `Product` | `id`, `name`, `sku`, `price`, `cost`, `stock`, `lowStockThreshold` | Tồn kho giảm khi có đơn mới |
| `Customer` | `id`, `name`, `email`, `phone` | Seed sẵn khoảng 50 khách |
| `Conversation` | `id`, `customerId`, `unreadByAdmin`, `unreadByCustomer`, `lastMessageAt` | Mỗi khách 1 cuộc hội thoại |
| `Message` | `id`, `conversationId`, `sender`, `text`, `clientId`, `createdAt`, `readAt` | `clientId` do client sinh để khớp tin nhắn optimistic |
| `KpiSnapshot` | `revenue`, `orders`, `aov`, `estimatedProfit`, `at` | Server tính, đẩy định kỳ |

### Trạng thái đơn hàng

1. `pending` → `confirmed` hoặc `cancelled`
2. `confirmed` → `packing` hoặc `cancelled`
3. `packing` → `shipping`
4. `shipping` → `delivered`

Server từ chối mọi chuyển trạng thái ngoài danh sách trên. Hàm `canTransition(from, to)` đặt trong shared package để UI ẩn nút không hợp lệ.

### Envelope chung

Mọi sự kiện server gửi đi có dạng `{ type, payload, seq, ts }`. `seq` là số thứ tự tăng dần toàn hệ thống; client lưu `lastSeq` để khi kết nối lại thì xin bù các sự kiện bị lỡ.

### Sự kiện server → client

| Sự kiện | Gửi tới room | Payload | Ai dùng |
| --- | --- | --- | --- |
| `order:created` | `admins`, `customer:{id}` (D-035) | `OrderListItem` (`Order` + `customerName`, D-108) | Admin, Customer |
| `order:updated` | `admins`, `customer:{id}` | `Order` | Admin, Customer |
| `kpi:tick` | `admins` | `KpiSnapshot` | Admin |
| `inventory:low` | `admins` | `{ productId, stock, threshold }` | Admin |
| `chat:message` | `conversation:{id}` | `Message` | Cả hai |
| `chat:typing` | `conversation:{id}` | `{ conversationId, sender, isTyping }` | Cả hai |
| `chat:read` | `conversation:{id}` | `{ conversationId, reader, readAt }` | Cả hai |
| `presence:admins` | `customer:{id}` | `{ online: boolean }` | Customer (hiện "Shop đang online") |

### Sự kiện client → server (có ack)

| Sự kiện | Payload | Ack trả về |
| --- | --- | --- |
| `order:updateStatus` | `{ orderId, to, version }` | `{ ok, order }` hoặc `{ ok:false, code:'CONFLICT' \| 'INVALID_TRANSITION' }` |
| `chat:send` | `{ conversationId, text, clientId }` | `{ ok, message }` |
| `chat:typing` | `{ conversationId, isTyping }` | không |
| `chat:read` | `{ conversationId }` | không |
| `sync:since` | `{ lastSeq }` | `{ events[] }` hoặc `{ resync:true }` nếu lỡ quá xa |

Type sự kiện khai báo dạng map `ServerToClientEvents` / `ClientToServerEvents` để Socket.IO typed tự gợi ý payload ở cả hai đầu.

## Backend

Backend là một server Node.js (Express + Socket.IO) phục vụ cả REST lẫn WebSocket. Nó chỉ cần đủ để 2 app frontend có dữ liệu thật để làm việc, không phải trọng tâm của project.

### REST API

REST dùng cho lần tải đầu và các truy vấn có lọc/phân trang. WebSocket chỉ đẩy thay đổi.

| Method | Endpoint | Vai trò | Mô tả |
| --- | --- | --- | --- |
| POST | `/auth/login` | Tất cả | Trả về JWT (access token 15 phút) + refresh token |
| POST | `/auth/refresh` | Tất cả | Cấp access token mới |
| GET | `/orders` | admin | Query: `page`, `pageSize`, `status`, `q`, `customerId`, `from`, `to`, `sort` (các bộ lọc kết hợp bằng AND; `customerId` không tồn tại → danh sách rỗng, D-111) |
| GET | `/orders/:id` | admin, customer (chỉ đơn của mình) | Chi tiết đơn |
| PATCH | `/orders/:id/status` | admin | Đổi trạng thái (bản REST của `order:updateStatus`) |
| GET | `/kpi/today` | admin | KPI hiện tại |
| GET | `/kpi/series?range=24h` | admin | Doanh thu theo giờ cho biểu đồ |
| GET | `/products?lowStock=true` | admin | Danh sách sản phẩm, lọc tồn kho thấp |
| GET | `/conversations` | admin | Danh sách hội thoại, sort theo `lastMessageAt` |
| GET | `/conversations/:id/messages?before=` | admin, customer | Lịch sử chat, phân trang ngược theo thời gian |
| GET | `/me/orders` | customer | Đơn của khách đang đăng nhập |

### Socket.IO server

- Xác thực ở handshake: client gửi `auth: { token }`; token sai hoặc hết hạn → server từ chối với lỗi `UNAUTHORIZED`.
- Khi kết nối: admin vào room `admins`; customer vào `customer:{id}` và `conversation:{id}` của mình.
- Mọi sự kiện phát đi được ghi vào một ring buffer 1.000 sự kiện gần nhất, đánh `seq`. `sync:since` trả phần còn thiếu; nếu `lastSeq` đã bị đẩy khỏi buffer thì trả `{ resync: true }` để client tải lại qua REST.
- Kiểm tra quyền ở từng sự kiện: customer không được gửi `order:updateStatus`, không được nhắn vào hội thoại của người khác.
- Giới hạn tần suất: tối đa 10 `chat:send` mỗi 10 giây mỗi socket.

### Order simulator

Một module chạy trong cùng server, tạo dữ liệu để demo lúc nào cũng "sống".

| Chế độ | Hành vi | Dùng để |
| --- | --- | --- |
| `normal` (mặc định) | 1 đơn mới mỗi 3–8 giây, thỉnh thoảng tự chuyển trạng thái đơn cũ | Demo thường ngày |
| `burst` | 50 sự kiện/giây trong 30 giây | Chứng minh batch update giữ UI mượt |
| `paused` | Dừng | Chụp ảnh màn hình, quay GIF |

- Đổi chế độ qua endpoint `POST /simulator/mode` (chỉ admin), có nút điều khiển trong trang Settings của Admin.
- Simulator cũng thỉnh thoảng gửi tin nhắn từ một khách giả để hộp chat Admin có hoạt động.
- Seed: 50 khách, 30 sản phẩm, 200 đơn lịch sử trong 7 ngày gần nhất.

### Lưu trữ

SQLite qua Prisma (hoặc Drizzle). Đủ cho demo, chạy được trên Render/Railway, và có migration để README trông chuyên nghiệp. Nếu muốn nhanh hơn ở tuần 1, có thể bắt đầu bằng dữ liệu trong bộ nhớ rồi chuyển sau.

## App 1 – Admin Dashboard

App Admin là nơi thể hiện sâu nhất: Ant Design cho bảng và form phức tạp, Redux Toolkit + RTK Query cho state dùng chung thay đổi liên tục, WebSocket đổ dữ liệu thẳng vào cache. Chạy trên Next.js App Router, route nằm dưới `/admin`.

### Khung giao diện chung

- AntD `Layout`: `Sider` thu gọn được (Overview, Orders, Inventory, Inbox, Settings), `Header` chứa: huy hiệu kết nối, chuông thông báo, menu tài khoản.
- Huy hiệu kết nối 3 trạng thái: xanh "Live", vàng "Đang kết nối lại (lần 3)…", đỏ "Mất kết nối" kèm nút "Thử lại".
- Chuông thông báo gom `inventory:low` và tin nhắn mới khi người dùng không ở trang Inbox; badge đếm chưa đọc.
- Theme sáng/tối bằng `ConfigProvider` + `theme.darkAlgorithm`, màu thương hiệu đặt qua design token (`colorPrimary`, `borderRadius`).
- SSR không nhấp nháy style: bọc app bằng `AntdRegistry` từ `@ant-design/nextjs-registry`.

### Màn hình

**1. Đăng nhập** (`/admin/login`)

- AntD `Form` email + mật khẩu, validate bắt buộc và định dạng email.
- Nút "Dùng tài khoản demo" điền sẵn thông tin, để nhà tuyển dụng vào được trong 1 click.
- Đăng nhập xong mới mở kết nối socket.

**2. Overview** (`/admin`)

- 4 thẻ KPI (`Statistic`): Doanh thu hôm nay, Số đơn, AOV, Lợi nhuận ước tính. Mỗi thẻ có % so với cùng giờ hôm qua, số đổi có hiệu ứng đếm nhẹ.
- Biểu đồ doanh thu theo giờ 24h gần nhất (`@ant-design/charts` hoặc Recharts), điểm của giờ hiện tại cập nhật theo `kpi:tick`.
- Live feed 10 đơn mới nhất (`List`), đơn mới trượt vào đầu danh sách, highlight 2 giây.
- Panel "Sắp hết hàng": sản phẩm dưới ngưỡng, link sang Inventory.

**3. Orders** (`/admin/orders`)

- AntD `Table` phân trang, lọc, sắp xếp **phía server**; toàn bộ bộ lọc đồng bộ lên URL query (F5 hoặc gửi link vẫn giữ nguyên bộ lọc).
- Thanh lọc: trạng thái (chọn nhiều), khoảng ngày (`RangePicker`), ô tìm mã đơn/tên khách (debounce 300 ms).
- Đơn mới khi đang ở trang 1, không lọc, sort mới nhất → chèn vào đầu bảng, highlight. Đang ở trang khác hoặc đang lọc → **không** làm nhảy bảng, chỉ hiện banner "Có 5 đơn mới – Xem".
- Click dòng → `Drawer` chi tiết: thông tin khách, danh sách sản phẩm, `Steps` hiển thị tiến trình trạng thái, nút chuyển trạng thái (chỉ hiện nút hợp lệ theo `canTransition`), nút "Chat với khách".
- Đổi trạng thái theo kiểu **optimistic**: UI đổi ngay, server trả `CONFLICT` (người khác vừa sửa) thì hoàn tác và báo `message.warning`.
- Hàng loạt: chọn nhiều dòng → "Xác nhận các đơn đã chọn".

**4. Inventory** (`/admin/inventory`)

- Bảng sản phẩm: SKU, tên, giá, tồn kho dạng `Progress` so với ngưỡng, `Tag` "Sắp hết" màu cam.
- Tồn kho giảm theo thời gian thực khi có đơn mới.
- Sửa ngưỡng cảnh báo ngay trên ô (editable cell).

**5. Inbox** (`/admin/inbox`)

- Bố cục 2 cột: danh sách hội thoại (badge chưa đọc, sort theo tin mới nhất) | khung chat.
- Khung chat: cuộn lên để tải tin cũ (giữ nguyên vị trí cuộn), "Khách đang gõ…", đã xem, nhóm tin theo ngày.
- Gửi tin optimistic với `clientId`; gửi lỗi hiện biểu tượng đỏ + "Gửi lại".
- Bên phải khung chat: tóm tắt đơn gần nhất của khách.
- Nháp tin nhắn được giữ riêng theo từng hội thoại khi chuyển qua lại.

**6. Settings** (`/admin/settings`)

- Chế độ simulator: `normal` / `burst` / `paused`.
- Theme sáng/tối, bật/tắt âm báo đơn mới.
- Nút "Giả lập mất mạng 10 giây" để demo reconnect ngay trước mắt người xem.

### Kiến trúc state

| Phần state | Nằm ở đâu | Lý do |
| --- | --- | --- |
| Danh sách đơn, chi tiết đơn, KPI, sản phẩm, hội thoại, tin nhắn | RTK Query cache | Dữ liệu từ server: cần cache, refetch, invalidate, và chỗ để socket vá vào |
| `connection`: `status`, `attempt`, `lastSeq` | Slice | Nhiều component đọc (huy hiệu, banner, nút thử lại) |
| `notifications` | Slice + `createEntityAdapter` | Danh sách có id, đánh dấu đã đọc từng cái |
| `chat`: `activeConversationId`, `typing`, `drafts` | Slice | State UI dùng chung giữa danh sách và khung chat |
| `ui`: theme, sider, âm thanh | Slice, lưu localStorage | Tùy chọn cá nhân |
| `newOrdersPending` (số đơn mới chưa hiện) | Slice | Banner "Có N đơn mới" |
| Giá trị ô nhập, trạng thái mở Drawer | `useState` cục bộ | Không ai khác cần biết |

**Luồng dữ liệu realtime**

1. `socketMiddleware` (custom Redux middleware) giữ instance socket, nhận action `socket/connect`, `socket/disconnect`, `socket/emit`.
2. Sự kiện từ server được gom vào buffer, cứ 250 ms xả một lần thành một action `socket/eventsReceived(events[])`.
3. Một listener (`createListenerMiddleware`) nhận action đó và vá cache bằng `api.util.updateQueryData`: `order:created` → đầu trang 1 hoặc tăng `newOrdersPending`; `order:updated` → vá mọi trang đang cache có đơn đó và cache chi tiết; `kpi:tick` → ghi đè KPI.
4. Chỉ nhận sự kiện `order:updated` có `version` lớn hơn bản đang có, tránh dữ liệu cũ đến muộn ghi đè dữ liệu mới.
5. Tin nhắn chat có độ trễ thấp nên không đợi batch: xả ngay.

Phương án thay thế cần biết để trả lời phỏng vấn: dùng `onCacheEntryAdded` của RTK Query, socket đăng ký/hủy theo vòng đời của từng cache entry. Gọn cho 1–2 endpoint, nhưng khó quản lý một kết nối chung và batch toàn cục, nên project chọn middleware và ghi lý do vào README.

### Cấu trúc thư mục (feature-based)

```
apps/admin/src/
  app/admin/(auth)/login/page.tsx
  app/admin/(dashboard)/{page,orders,inventory,inbox,settings}/
  store/            # configureStore, hooks có type, listener
  services/api.ts   # createApi, tagTypes
  socket/           # socketMiddleware, batcher, reconnect
  features/
    orders/         # ordersApi.ts, OrdersTable, OrderDrawer, useOrderFilters
    kpi/
    inventory/
    inbox/          # chatSlice.ts, ConversationList, ChatPane
    notifications/
    connection/     # connectionSlice.ts, ConnectionBadge
  theme/            # antd tokens sáng/tối
```

### Tiêu chí nghiệm thu

- [ ] Đơn mới xuất hiện trên Overview và Orders trong ≤ 1 giây, không reload.
- [ ] Đang ở trang 3 của Orders, đơn mới không làm bảng nhảy; banner đếm đúng.
- [ ] Bộ lọc Orders giữ nguyên sau khi F5 và khi copy link sang tab khác.
- [ ] Hai tab Admin cùng đổi 1 đơn: tab thứ hai nhận `CONFLICT`, hoàn tác và hiện cảnh báo.
- [ ] Chế độ `burst`: thanh cuộn và thao tác vẫn mượt, React Profiler cho thấy số lần render bảng giảm rõ so với khi tắt batch (ghi số đo thật vào README).
- [ ] "Giả lập mất mạng 10 giây": huy hiệu chuyển vàng → xanh, các đơn phát sinh trong lúc mất mạng đều xuất hiện sau khi nối lại.
- [ ] Chat: tin gửi hiện ngay, "đang gõ" tự tắt sau 3 giây không gõ, cuộn lên tải tin cũ không bị giật vị trí.
- [ ] Dark mode đổi toàn bộ component AntD, không nhấp nháy khi tải trang.

## App 2 – Customer Portal

Customer Portal là app nhỏ, ưu tiên điện thoại, dùng Material UI và chỉ Context API. Mục đích là cho thấy bạn biết khi nào **không cần** Redux, và biết dùng Context đúng cách để không bị re-render thừa. Chạy Next.js App Router, deploy ở domain riêng.

### Khung giao diện chung

- Mobile-first: `AppBar` trên cùng, `BottomNavigation` (Đơn hàng, Chat, Tài khoản) trên màn hình nhỏ; màn hình lớn chuyển thành thanh điều hướng ngang.
- Theme bằng `createTheme`: palette riêng (khác màu Admin để 2 app có cá tính riêng), typography, bo góc, override component (`MuiButton`, `MuiCard`) trong `components.styleOverrides`.
- Dark mode dùng `colorSchemes` + CSS variables của MUI để không nhấp nháy khi tải trang; tích hợp App Router qua `AppRouterCacheProvider` (`@mui/material-nextjs`).
- Song ngữ vi/en, mặc định vi.

### Màn hình

**1. Đăng nhập** (`/login`)

- `TextField` email + mật khẩu, nút "Dùng tài khoản demo" (đăng nhập thành 1 khách đã có sẵn đơn).

**2. Đơn hàng của tôi** (`/orders`)

- Danh sách `Card`: mã đơn, ngày, tổng tiền, `Chip` trạng thái theo màu.
- `Tabs` lọc: Đang xử lý / Đã giao / Đã huỷ.
- `Skeleton` khi tải, trạng thái rỗng có hình minh hoạ và lời nhắn.
- Khi nhận `order:updated`: Chip đổi màu ngay + `Snackbar` "Đơn #SP1024 đã chuyển sang Đang giao".

**3. Chi tiết đơn** (`/orders/[id]`)

- `Stepper` dọc: Đặt hàng → Xác nhận → Đóng gói → Đang giao → Đã giao, mỗi bước có thời điểm.
- Bước hiện tại có hiệu ứng nhẹ khi vừa đổi (cho người xem thấy realtime).
- Danh sách sản phẩm, tổng tiền, nút "Hỏi shop về đơn này" mở chat với mã đơn điền sẵn.

**4. Chat widget** (có mặt ở mọi trang)

- `Fab` góc phải dưới, có `Badge` số tin chưa đọc → mở `Drawer` (mobile: toàn màn hình; desktop: khung 380 px).
- Đầu khung: "Shop đang online" / "Shop sẽ trả lời sớm" theo `presence:admins`.
- "Shop đang gõ…", đã xem, gửi optimistic, gửi lỗi thì "Gửi lại".
- Widget giữ nguyên tin nhắn khi chuyển trang.

**5. Tài khoản** (`/account`)

- Thông tin khách, `Switch` dark mode, `Select` ngôn ngữ, đăng xuất.

### Kiến trúc state với Context API

| Context | Giá trị | Ghi chú tối ưu |
| --- | --- | --- |
| `AuthContext` | `user`, `token`, `login()`, `logout()` | Đổi rất ít; value bọc `useMemo` |
| `ThemeModeContext` | `mode`, `toggleMode()` | Theme MUI tạo trong `useMemo` theo `mode` |
| `LocaleContext` | `locale`, `setLocale()`, `t()` | Từ điển tải theo ngôn ngữ |
| `SocketContext` | `emit()`, `subscribe(event, handler)` | Giá trị **không đổi** suốt vòng đời: component chỉ cần gửi/nghe không re-render |
| `ConnectionStatusContext` | `status`, `attempt` | Tách riêng khỏi `SocketContext`: chỉ huy hiệu kết nối re-render khi mạng chập chờn |
| `ChatStateContext` + `ChatDispatchContext` | `useReducer`: tin nhắn, đang gõ, chưa đọc / `dispatch` | Tách state và dispatch: nút gửi chỉ cần dispatch, không re-render mỗi tin mới |

Dữ liệu đơn hàng **không** đặt vào Context. Mỗi trang dùng hook riêng (`useMyOrders`, `useOrder(id)`): tải qua REST, rồi dùng `useSocketEvent('order:updated', …)` để vá state cục bộ. Đây là chỗ để giải thích khi phỏng vấn: nếu app lớn lên và nhiều trang cùng cần cache đơn, bước tiếp theo sẽ là TanStack Query hoặc RTK Query, không phải nhồi thêm vào Context.

**Hook dùng chung**

- `useSocketEvent(event, handler)`: đăng ký trong `useEffect`, tự huỷ khi unmount, giữ handler mới nhất qua ref để không đăng ký lại mỗi lần render.
- `useTyping(conversationId)`: debounce gửi `chat:typing`, tự gửi `isTyping:false` sau 3 giây không gõ.
- `useT()`: lấy hàm dịch từ `LocaleContext`.

### Cấu trúc thư mục

```
apps/customer/src/
  app/(auth)/login/page.tsx
  app/(main)/{orders,orders/[id],account}/page.tsx
  app/providers.tsx     # thứ tự: Theme > Locale > Auth > Socket > Chat
  contexts/             # AuthContext, ThemeModeContext, LocaleContext,
                        # SocketContext, ChatContext (reducer + 2 context)
  hooks/                # useSocketEvent, useMyOrders, useOrder, useTyping
  components/           # OrderCard, StatusChip, OrderStepper, ChatWidget
  theme/                # createTheme, colorSchemes, component overrides
  i18n/                 # vi.json, en.json
```

### Tiêu chí nghiệm thu

- [ ] Admin đổi trạng thái đơn → Portal của đúng khách đó đổi Chip/Stepper và hiện Snackbar trong ≤ 1 giây; khách khác không nhận được gì.
- [ ] React DevTools (Highlight updates): khi có tin chat mới, `AppBar` và danh sách đơn **không** re-render.
- [ ] Mạng chập chờn: chỉ huy hiệu kết nối re-render, các phần khác đứng yên.
- [ ] Dark mode và ngôn ngữ giữ nguyên sau F5, không nhấp nháy màu khi tải.
- [ ] Chuyển trang khi đang mở chat: tin nhắn và bản nháp còn nguyên.
- [ ] Lighthouse mobile: Accessibility ≥ 90, giao diện dùng tốt ở màn hình rộng 360 px.

## Lớp WebSocket client

Logic kết nối nằm trong package `@shoppulse/realtime-client`, viết bằng TypeScript thuần, không phụ thuộc React hay Redux. Admin bọc nó bằng Redux middleware, Customer bọc bằng Context. Một lõi, hai cách tích hợp: đây là điểm cộng lớn khi trình bày kiến trúc.

### API của `RealtimeClient`

| Thành phần | Mô tả |
| --- | --- |
| `connect(getToken)` / `disconnect()` | `getToken` là hàm, để mỗi lần kết nối lại luôn lấy token mới nhất |
| `on(event, handler)` | Trả về hàm huỷ đăng ký; type payload suy ra từ `ServerToClientEvents` |
| `emitWithAck(event, payload, timeoutMs)` | Trả Promise; hết giờ (mặc định 5 giây) thì reject để UI báo gửi lỗi |
| `onStatusChange(cb)` | `idle` → `connecting` → `connected` → `reconnecting` → `offline` |
| `lastSeq` | Số thứ tự sự kiện cuối cùng đã nhận |

### Các tình huống phải xử lý

| Tình huống | Cách xử lý |
| --- | --- |
| Rớt mạng | Reconnect exponential backoff: 1 giây, nhân đôi mỗi lần, tối đa 30 giây, cộng jitter ngẫu nhiên để hàng nghìn client không cùng dội vào server một lúc. Cấu hình qua `reconnectionDelay`, `reconnectionDelayMax`, `randomizationFactor` của Socket.IO |
| Kết nối "chết ngầm" (mạng treo, không báo lỗi) | Heartbeat ping/pong có sẵn của Socket.IO (`pingInterval`, `pingTimeout` phía server); README giải thích cơ chế và cách tự làm nếu dùng WebSocket thuần |
| Bỏ lỡ sự kiện khi mất kết nối | Sau khi nối lại, gửi `sync:since { lastSeq }`; nhận `resync:true` thì phát sự kiện nội bộ để app tải lại dữ liệu qua REST (Admin: `api.util.invalidateTags`) |
| Token hết hạn | `connect_error` với `UNAUTHORIZED` → gọi `/auth/refresh` một lần → kết nối lại; refresh cũng lỗi → đăng xuất |
| Trình duyệt báo offline | Nghe `window` `offline`/`online` để chuyển trạng thái ngay, không đợi timeout |
| Tab ẩn lâu rồi quay lại | `visibilitychange` → gọi `sync:since` để chắc chắn dữ liệu mới nhất |
| React StrictMode mount 2 lần | Client tạo 1 lần ngoài vòng render (module hoặc ref), `autoConnect: false`, effect cleanup gọi `disconnect` đúng cách: không bao giờ có 2 kết nối |
| Sự kiện dồn dập | Batcher gom sự kiện theo cửa sổ 250 ms (cấu hình được), loại trừ danh sách sự kiện cần xả ngay (`chat:*`) |
| Hai bản cập nhật cùng một đơn đến sai thứ tự | So `version`, bỏ bản cũ hơn |

### Gợi ý để được đánh giá cao hơn

- Viết unit test cho batcher và logic `sync:since` bằng fake timers (Vitest `vi.useFakeTimers`): không cần server thật.
- Tuỳ chọn nâng cao: một adapter `NativeWsTransport` dùng WebSocket thuần, tự cài reconnect và heartbeat, cùng interface với bản Socket.IO. Chỉ làm nếu còn thời gian sau tuần 3.

## Yêu cầu phi chức năng

Các yêu cầu dưới đây là thứ phân biệt project Senior với project học tập. Mỗi mục nên có bằng chứng trong README (số đo, ảnh chụp, link test).

### Hiệu năng

- Bảng Orders dùng `virtual` của AntD Table khi pageSize lớn (100 dòng).
- `React.memo` cho dòng bảng và tin nhắn; selector Redux trả về giá trị ổn định (`createSelector`).
- Code splitting theo route; biểu đồ và Inbox tải bằng `next/dynamic`.
- Ghi vào README: số lần render bảng trong 10 giây `burst` khi bật và tắt batch, điểm Lighthouse của cả 2 app, kích thước bundle (`@next/bundle-analyzer`).

### Bảo mật

- Access token giữ trong bộ nhớ, refresh token ở cookie `httpOnly`; không lưu token vào localStorage.
- Server kiểm tra quyền ở cả REST và từng sự kiện socket; không tin vào dữ liệu client gửi (ví dụ `customerId` lấy từ token, không lấy từ payload).
- Validate payload bằng Zod; schema đặt trong shared package để client và server dùng chung.
- Tin nhắn chat render dạng text thuần (không `dangerouslySetInnerHTML`), giới hạn 1.000 ký tự.
- CORS và origin của Socket.IO chỉ cho phép 2 domain của app.

### Accessibility

- Live region (`aria-live="polite"`) thông báo đơn mới và đổi trạng thái cho trình đọc màn hình.
- Trạng thái không chỉ báo bằng màu: Chip/Tag luôn có chữ.
- Điều hướng toàn bộ bằng bàn phím, focus quay về đúng chỗ khi đóng Drawer.
- Tôn trọng `prefers-reduced-motion` cho các hiệu ứng highlight.

### Testing

Đây là chỗ tận dụng nền QC của bạn: một test plan rõ ràng là điểm khác biệt mà ít portfolio frontend có.

| Lớp test | Công cụ | Kiểm tra gì |
| --- | --- | --- |
| Unit | Vitest | Reducer/slice, `canTransition`, batcher, logic `version`, `sync:since` |
| Component | React Testing Library | OrdersTable lọc/phân trang, ChatPane gửi optimistic và gửi lỗi, OrderStepper |
| Mock API | MSW | Trả dữ liệu REST trong test component, không cần server |
| E2E | Playwright | 3 luồng chính: (1) Admin đổi trạng thái → Customer thấy ngay (2 browser context); (2) chat 2 chiều; (3) ngắt mạng bằng `context.setOffline` → nối lại → không mất đơn |
| CI | GitHub Actions | Lint, typecheck, unit, build trên mỗi PR; E2E trên nhánh `main` |

Mục tiêu coverage: khoảng 70% cho `realtime-client` và các slice; không đuổi coverage cho component thuần giao diện.

## Deploy và môi trường

Hai app frontend deploy lên Vercel. Server WebSocket phải deploy riêng lên nền tảng giữ được kết nối lâu dài, vì serverless function của Vercel không giữ kết nối WebSocket.

| Thành phần | Nơi deploy | Ghi chú |
| --- | --- | --- |
| `apps/admin` | Vercel | Ví dụ `shoppulse-admin.vercel.app` |
| `apps/customer` | Vercel | Ví dụ `shoppulse.vercel.app` |
| `apps/server` | Render, Railway hoặc Fly.io | Gói miễn phí có thể "ngủ" khi không ai dùng: lần mở đầu chậm vài chục giây. Ghi chú điều này trong README hoặc dùng cron ping để giữ server thức |

**Biến môi trường**

- Frontend: `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL`.
- Server: `JWT_SECRET`, `JWT_REFRESH_SECRET`, `ALLOWED_ORIGINS`, `DATABASE_URL`, `SIMULATOR_MODE`.
- Có file `.env.example` cho từng app; không commit `.env`.

**Chạy local**

- `pnpm install` → `pnpm dev` chạy cả 3 app song song qua Turborepo.
- `pnpm db:seed` tạo dữ liệu mẫu.
- Tuỳ chọn: `docker-compose.yml` để người xem chạy cả hệ thống bằng một lệnh.

**README cần có**

- GIF demo 20–30 giây: đơn mới đổ về, admin đổi trạng thái, bên khách cập nhật ngay.
- Link demo + tài khoản demo cho cả 2 app.
- Sơ đồ kiến trúc.
- Mục **"Why RTK here and Context there?"** và **"Why middleware over onCacheEntryAdded?"**.
- Số đo hiệu năng thật, kết quả Lighthouse, link CI.

## Lộ trình 3 tuần

Mỗi tuần kết thúc bằng một thứ demo được, nên dù dừng ở tuần nào bạn cũng có sản phẩm để đưa vào CV. Tuần 2 là phần khó nhất và cũng là phần giá trị nhất.

Lộ trình (dạng chữ):

| Giai đoạn | Nội dung | Mốc kiểm tra cuối giai đoạn |
| --- | --- | --- |
| Tuần 1 · Nền móng | Monorepo, shared-types, CI; Server REST + Socket.IO; Order simulator + seed; Admin: login, layout, Orders | Mốc 1: Orders chạy với dữ liệu thật |
| Tuần 2 · Realtime Admin | realtime-client: reconnect, sync:since, batch 250 ms; Overview KPI live, Inventory; Inbox chat, optimistic UI | Mốc 2: Mất mạng 10 giây không mất đơn |
| Tuần 3 · Customer & demo | Customer Portal (MUI), Context + chat widget; Vitest, RTL, Playwright; Deploy, README, GIF demo | Mốc 3: Link demo công khai + CV |

Chưa đạt mốc của tuần thì chưa sang tuần sau: một Admin realtime làm chắc có giá trị hơn hai app làm dở.

### Nếu chậm tiến độ, cắt theo thứ tự này

1. Adapter `NativeWsTransport` (tùy chọn nâng cao).
2. Song ngữ vi/en của Customer Portal.
3. Thao tác hàng loạt và sửa ngưỡng tồn kho trên ô.
4. Docker Compose.

Không cắt: reconnect + `sync:since`, batch update, optimistic update, E2E realtime, README có số đo. Đây là những thứ làm nên giá trị Senior của project.

### Checklist hoàn thành

- [ ] Cả 2 app đạt toàn bộ tiêu chí nghiệm thu ở trên.
- [ ] CI xanh: lint, typecheck, unit, E2E.
- [ ] 3 link demo hoạt động, tài khoản demo đăng nhập được trong 1 click.
- [ ] README có GIF, sơ đồ kiến trúc, 2 mục giải thích quyết định kỹ thuật, số đo hiệu năng thật.
- [ ] Commit history sạch, mỗi tính năng một PR có mô tả.
- [ ] CV và portfolio cập nhật link project, bullet có số đo thật.
- [ ] Luyện nói 2 phút về project: vấn đề, kiến trúc, một điểm khó đã giải và cách đo kết quả.
