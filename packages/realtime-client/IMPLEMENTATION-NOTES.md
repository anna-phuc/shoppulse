# T09 – Ghi chú cho phiên viết code

Phiên viết test đã để lại bộ test đỏ và một file khai báo. File này giúp phiên viết code làm cho
test xanh mà **không sửa file test**. Nếu thấy một test có vẻ sai, dừng lại và báo người dùng
(docs/tasks/T09.md, "Chế độ làm việc").

Đọc trước: `docs/tasks/T09.md`, `docs/DECISIONS.md` mục D-030, D-050 (cả phần bổ sung sau
review), D-051, D-104, D-105.

## Hiện trạng

| Đường dẫn                | Nội dung                                                                                                                                                                                                   |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/types.ts`           | `ConnectionStatus`, `RealtimeClientOptions` (vòng 2 thêm `stableConnectionMs`, `onListenerError`), `AckEvents`, `NoAckEvents`, `EmitPayload`, `AckData`, `ServerEventHandler`. Giữ nguyên, có thể bổ sung. |
| `src/realtime-client.ts` | `export declare class RealtimeClient` – chỉ có chữ ký. Thay bằng class thật, **giữ nguyên chữ ký** (type test kiểm tra).                                                                                   |
| `test/*.test.ts`         | 42 test runtime (24 vòng 1 + 18 vòng 2, đánh số R1–R14), chạy với server Socket.IO thật.                                                                                                                   |
| `test/types.test-d.ts`   | 9 type test, đã xanh vì chỉ phụ thuộc chữ ký.                                                                                                                                                              |
| `test/helpers/`          | Server test, client test, các hàm chờ, fixture, spy `ioFactory`. Không sửa.                                                                                                                                |

Vì là `declare class` nên lúc chạy chưa có `RealtimeClient`: mọi test runtime đang đỏ với cùng
một lỗi `RealtimeClient is not a constructor`.

Lệnh:

```bash
pnpm -F @shoppulse/realtime-client test
pnpm -F @shoppulse/realtime-client exec vitest run test/connection.test.ts -t "1\."
pnpm turbo run typecheck lint test --filter=@shoppulse/realtime-client
```

## Vòng 2 (sau review)

Đã có code vòng 1, nên chỉ các test sau đang đỏ (lý do đỏ hiện tại):

| Test                        | Đỏ vì                                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| R1 bão refresh              | `refreshUsed` được xoá ở mỗi `connect` → refresh lặp lại mỗi lần bị ngắt (D-051 mục 2, 3). |
| R3 refresh chồng nhau (X7)  | Mỗi yêu cầu gọi `refreshToken()` riêng; cần dùng chung promise đang chờ (D-051 mục 1).     |
| R5 `emit()` (3 trường hợp)  | Socket.IO buffer tin lúc không kết nối rồi gửi bù.                                         |
| R6 listener ném lỗi         | Lỗi lan ra `disconnect()` trước khi `socket.disconnect()` chạy.                            |
| R7 listener gọi `connect()` | `connect()` chạy giữa `disconnect()`, rồi `socket.disconnect()` ngắt luôn kết nối mới.     |

Các test R còn lại đã xanh với code vòng 1; chúng giữ hành vi đúng khi sửa các chỗ trên. Sửa R1
không được làm hỏng các trường hợp D-051 mục 3 đặt bộ đếm lỗi auth về 0:

- R2: kết nối giữ ổn định ít nhất `stableConnectionMs` (mặc định 5 000 ms; test đặt 50 ms).
  Mất kết nối thì huỷ hẹn giờ này (mục 4).
- R4 (X10): có `connect_error` không phải `UNAUTHORIZED` chen giữa (lỗi mạng). Test đặt
  `stableConnectionMs` rất lớn, nên R4 chỉ xanh nhờ ý này, không nhờ kết nối ổn định.
- R3a, R3b, R13: `connect()` khi đang `idle`/`offline`.

R3 (từ vòng 2b tách thành R3a/R3b) còn yêu cầu: khi promise refresh dùng chung resolve `true`,
client kết nối bằng token mới và sang `connected`, dù trước đó đã có `disconnect()` rồi
`connect()`. Kết quả refresh không bị bỏ vì "thế hệ" đã đổi (khác 10d, nơi `disconnect()` không
có `connect()` theo sau).

Server test có thêm: `typings`/`waitForTypings` (`chat:typing`), `setHandshakeError(msg)` (từ
chối mọi handshake bằng lỗi không phải auth), `setKickOnConnect(true)` (ngắt ngay sau mỗi kết
nối).

## Vòng 2b

### R3 tách thành R3a và R3b

Cả hai dựng cùng một tình huống (hàm `startOverlappingRefresh` trong `auth.test.ts`): kết nối
bằng token-1, server ngắt vì token hết hạn, refresh bắt đầu và đang chờ, người dùng
`disconnect()` rồi `connect()`. Handshake mới đọc token-1 nên bị từ chối. Mỗi test ép một thứ tự
giữa lời từ chối đó (phía client) và lúc refresh resolve:

| Test | Thứ tự                                                  | Cách ép                                                                                                                                                       |
| ---- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R3a  | Client xử lý `connect_error` TRƯỚC, refresh resolve SAU | Chờ `connect_error` trên chính socket của client (`createIoSpy().sockets`, `nextConnectError`) rồi mới resolve refresh.                                       |
| R3b  | Refresh resolve TRƯỚC, client nhận `connect_error` SAU  | `server.holdHandshakes()` giữ câu trả lời của handshake; resolve refresh, `drainMicrotasks()` để mọi `.then` trong client chạy xong, rồi mới thả lời từ chối. |

Cả hai kiểm cùng một kết quả (`expectConnectedWithNewTokenAndCounterUntouched`): `refreshToken`
đúng 1 lần, handshake thứ 3 mang token-2 và được nhận, `connected`, không handshake thừa. Rồi
kiểm bộ đếm lỗi auth: kết nối không bao giờ "ổn định" (`NEVER_STABLE_MS`), server thu hồi token-2
và ngắt; nếu lời từ chối cũ không cộng bộ đếm thì lần này vẫn được refresh (token-3, `connected`,
`refreshToken` lần 2), không `onAuthFailed`.

Helper test mới: `createIoSpy().sockets`, `server.holdHandshakes()`, `nextConnectError(socket)`,
`drainMicrotasks()`.

### D-051 mục 2 và 5: bộ đếm tính theo lượt refresh

Người dùng đã chốt (sau khi R3a đỏ): bộ đếm lỗi auth đếm **lượt refresh**, không đếm từng lời từ
chối.

> **Mục 2.** Bộ đếm lỗi auth liên tiếp: cộng 1 mỗi lần bắt đầu một lượt refresh mới. Chạm 2 →
> `onAuthFailed()`, `offline`, không refresh nữa.
>
> **Mục 5.** Lời từ chối không thuộc lượt mới thì không được cộng bộ đếm: (a) đến trong lúc đang
> có lượt refresh chờ → dùng chung promise đó; (b) của handshake đã đọc token trước lần refresh
> thành công gần nhất → không refresh thêm, chỉ kết nối lại bằng token hiện tại.

Mục 5b đã có trong code: `refreshEpoch` tăng mỗi lần refresh trả `true`; `handshakeEpoch` ghi giá
trị `refreshEpoch` lúc hàm `auth` chạy (tức lúc handshake đọc token). `connect_error`
`UNAUTHORIZED` với `handshakeEpoch < refreshEpoch` → chỉ `socket.connect()`, không gọi
`requestRefresh()`. R3b đi qua nhánh này.

Mục 5a chưa có: `requestRefresh()` cộng bộ đếm (và so với giới hạn) **trước** khi xem có lượt
refresh nào đang chờ hay không, nên một yêu cầu chỉ dùng lại promise đang chờ vẫn bị tính như lượt
mới. Theo mục 2 và 5a, chỉ yêu cầu thật sự khởi động `refreshToken()` mới được cộng; yêu cầu dùng
lại promise đang chờ không cộng, không chạm giới hạn, nhưng vẫn kết nối lại khi promise đó trả
`true` (hoặc `onAuthFailed` khi trả `false`) như hiện nay.

### Trạng thái test vòng 2b

| Test | Trạng thái | Lý do                                                                                                                                                                                                                                                                                                                                                                         |
| ---- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R3b  | Xanh       | Lời từ chối tới sau khi refresh đã xong → nhánh mục 5b.                                                                                                                                                                                                                                                                                                                       |
| R3a  | **Đỏ**     | Lời từ chối tới khi refresh còn đang chờ (mục 5a). Code hiện tại dùng chung promise (đúng) nhưng cộng bộ đếm 0 → 1 (`connect()` trước đó vừa đặt về 0). Kết nối bằng token-2 xong, lần lỗi auth kế tiếp chạm 2 → `onAuthFailed`, `offline`; test hết giờ khi chờ handshake thứ 4 (token-3). Theo mục 5a bộ đếm phải vẫn là 0, lần lỗi đó là lượt mới (0 → 1) và được refresh. |

Phiên viết code làm R3a xanh mà không sửa test; mọi test khác phải giữ xanh, nhất là 4b và R1
(lần cần refresh thứ hai liên tiếp vẫn là lượt mới nên vẫn chạm 2) và R12.

### Hàng đợi `onStatusChange`

`setStatus()` cập nhật `status`/`attempt` ngay, rồi đưa lần đổi vào hàng đợi
`pendingStatusChanges`. Nếu đang trong một vòng báo (listener đổi status ngay lúc được gọi, ví dụ
gọi `connect()` khi thấy `idle`, R7), lần đổi mới chỉ vào hàng đợi; vòng báo bên ngoài báo tiếp
sau khi mọi listener đã nhận lần đổi trước. Hệ quả:

- Mọi listener nhận các lần đổi đúng thứ tự xảy ra; không listener nào nhận `idle` sau
  `connecting`.
- Tham số `(status, attempt)` là lần đổi đang được báo; getter `status` luôn là trạng thái mới
  nhất. Listener đứng sau listener đã gọi `connect()` sẽ nhận `idle` trong khi `client.status`
  đã là `connecting`.
- Listener ném lỗi: lỗi chuyển cho `onListenerError`, listener khác vẫn được gọi, lời gọi đang
  chạy (ví dụ `disconnect()`) không bị ngắt giữa chừng (R6). Nếu chính `onListenerError` ném lỗi,
  lỗi đó lan ra ngoài và hàng đợi bị xoá trong `finally`, để lần báo sau không báo lại status cũ.
- Duyệt trên bản sao của tập listener: listener tự huỷ đăng ký trong lúc được gọi không làm hỏng
  vòng lặp.

## Vòng 3 (sau review vòng 2)

Bộ test có 52 test runtime. Ba nhóm sau từng đỏ trước khi sửa `src/` ở vòng 3; nay **đã xanh**
(R15: `b33dbc3`, R16: `504539a`, R17: `19db9f9` với `stop()` dùng chung). Cột bên phải ghi lý do
chúng từng đỏ:

| Test                              | Từng đỏ vì (đã sửa)                                                                                                                                                                                                                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| R15 (`connection.test.ts`)        | `connect()` báo `connecting` **trước** `socket.connect()`. Listener gọi `disconnect()` lúc đó thì `socket.disconnect()` chạy trên socket chưa mở, rồi `connect()` chạy tiếp `socket.connect()` → server nhận handshake, client kết thúc `connected`.                                             |
| R16 true / false (`auth.test.ts`) | Sau `io server disconnect`, `handleDisconnect()` báo `reconnecting` rồi mới `requestRefresh()`. Listener gọi `disconnect()` lúc đó; `requestRefresh()` chạy sau nên ghi lại thế hệ **mới**, kết quả refresh không bị coi là lỗi thời: `true` → kết nối lại, `false` → `onAuthFailed`, `offline`. |
| R17 (`emit.test.ts`)              | `failAuth()` không xoá `sendBuffer`. Tin nằm trong buffer lúc ping quá hạn được Socket.IO gửi bù ngay khi `connect()` bằng token-B thành công (D-050, bổ sung vòng 3).                                                                                                                           |

Test mới đã xanh, giữ hành vi mà các mutant còn sống ở vòng 2 làm hỏng mà không test nào bắt:
test 1 (lần đổi đầu tiên sau khi rớt là `['reconnecting', 0]`), N24 (listener B nhận
`idle → connecting → connected` khi listener A gọi `connect()` lúc thấy `idle`), M23 (`disconnect()`
trong `onAuthFailed` → kết thúc `idle`), N05/N06/N27 (refresh chờ lâu hơn `stableConnectionMs` mà
vẫn chỉ 1 lần refresh, D-051 mục 4), N20 (như R17 nhưng dừng bằng `disconnect()`), M01
(`connect()` lúc đang chờ refresh sau `io server disconnect` không mở handshake thừa).

Helper mới: `expirePing(socket)` trong `test/helpers/io-spy.ts` giả lập máy vừa thức dậy (ping quá
hạn, `socket.connected` vẫn `true`); ném lỗi nếu engine.io-client đổi trường nội bộ.

### Nguyên tắc: làm việc với socket trước, báo listener sau

Báo status (listener của `onStatusChange`), gọi `onAuthFailed()` hay `refreshToken()` là **gọi
code của app**, và code đó có thể gọi lại `connect()`/`disconnect()` ngay lúc được gọi. R6, R7,
R15, R16, R17 đều là cùng một lỗi: client làm việc với socket **sau** khi đã gọi code app, dựa
trên trạng thái đã đổi mất.

- Trong mỗi hàm công khai và mỗi handler sự kiện Socket.IO: làm hết việc với socket và trạng thái
  nội bộ trước (`socket.connect()`/`socket.disconnect()`, xoá `sendBuffer`, `stopGeneration`, hẹn
  giờ, yêu cầu refresh), rồi mới báo status và gọi callback của app, làm việc đó **sau cùng**.
- Đã gọi code app rồi thì không làm tiếp gì với socket dựa trên điều đã biết trước lời gọi đó.
- Khi không đổi được thứ tự (test 10 yêu cầu `refreshToken()` chạy lúc status đã là
  `reconnecting`): ghi lại `stopGeneration` **trước** lời gọi code app và so lại **sau** lời gọi;
  đã khác thì client đã bị dừng, không làm gì thêm.
- `disconnect()` đã theo nguyên tắc này từ vòng 2 (R6, R7). Vòng 3 cần áp dụng cho `connect()`
  (R15), nhánh `io server disconnect` (R16) và `failAuth()` (R17: xoá `sendBuffer` trước khi báo
  `offline` và gọi `onAuthFailed()`).

## Thứ tự nên làm

Mỗi bước dựa trên bước trước; làm xanh từng nhóm rồi mới sang nhóm sau.

1. **Khung + vòng đời cơ bản** – `connection.test.ts`: test 1 (chỉ phần
   `idle → connecting → connected`), E1, E2, test 2. Cần: tạo socket với đúng option, `auth` là
   hàm, `status`/`attempt`, `onStatusChange` (8d nằm ở `subscriptions.test.ts` nhưng làm cùng lúc
   được).
2. **Rớt mạng và reconnect** – phần còn lại của test 1, test 3. Cần nghe sự kiện của Manager để
   có `attempt`.
3. **Đăng ký handler** – `subscriptions.test.ts`: 8, 8b. Handler đăng ký trước `connect()`.
4. **Ack** – `ack.test.ts`: test 6 (cả hai nhóm), test 7. Dùng timeout có sẵn của Socket.IO hoặc tự
   hẹn giờ đều được (xem "Fake timers" bên dưới).
5. **Xác thực khi handshake** – `auth.test.ts`: 4, 4b, 5, 5b.
6. **Server ngắt do token hết hạn** – 10, 10b, 10c, 10d, rồi 8c (handler vẫn nhận đúng 1 lần sau
   khi kết nối lại; đây là chỗ dễ gắn handler 2 lần nếu tạo socket mới).

## Sự kiện Socket.IO client cần nghe (socket.io-client 4.8.4)

| Nguồn                 | Sự kiện                       | Dùng để                                                                                                                                                              |
| --------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Socket                | `connect`                     | Sang `connected`, `attempt` về 0, xoá bộ đếm lỗi auth liên tiếp.                                                                                                     |
| Socket                | `connect_error`               | `err.message === 'UNAUTHORIZED'` → nhánh refresh. Sau lỗi do middleware server, `socket.active` là `false`: Socket.IO **không** tự thử lại, phải tự gọi kết nối lại. |
| Socket                | `disconnect` (reason)         | Phân loại theo bảng ở mục sau.                                                                                                                                       |
| Manager (`socket.io`) | `reconnect_attempt` (attempt) | Sang `reconnecting` với `attempt` đó. Đây là sự kiện của **Manager**, không phải của Socket.                                                                         |
| Manager (`socket.io`) | `reconnect`                   | Có thể dùng, nhưng `connect` của Socket đã đủ để biết kết nối lại xong.                                                                                              |

Option khi tạo socket mà test E1 kiểm tra: `autoConnect: false`, `transports: ['websocket']`,
`reconnectionDelay`, `reconnectionDelayMax`, `randomizationFactor` (map từ
`reconnection.delayMs / maxDelayMs / randomization`, mặc định 1000 / 30000 / 0.5), `auth` là
**hàm** nhận callback và gọi callback với `{ token: getToken() }` (server đọc `auth.token`).
E1 cũng kiểm tra `io` được gọi với `url` làm tham số thứ nhất.

## Phân biệt các lý do `disconnect`

| Lý do                  | Khi nào                                                                               | Socket.IO tự reconnect? | Client cần làm                                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `io client disconnect` | Chính client gọi `socket.disconnect()`                                                | Không                   | Nếu do `disconnect()` thủ công: `idle`, không làm gì thêm (test 2, 10b).                                                                                                              |
| `io server disconnect` | Server gọi `socket.disconnect(true)`; ở ShopPulse là lúc access token hết hạn (D-030) | **Không**               | Nếu không phải do `disconnect()` thủ công: `reconnecting` → `refreshToken()` → `true` thì kết nối lại với token mới, `false`/ném lỗi thì `onAuthFailed()` + `offline` (test 10, 10c). |
| `transport close`      | Server tắt, mạng đứt                                                                  | Có                      | Để Socket.IO tự reconnect; status theo `reconnect_attempt` (test 1, 3).                                                                                                               |
| `transport error`      | Lỗi transport                                                                         | Có                      | Như trên.                                                                                                                                                                             |
| `ping timeout`         | Không nhận ping đúng hạn (kết nối chết ngầm, D-029)                                   | Có                      | Như trên.                                                                                                                                                                             |
| `parse error`          | Gói tin hỏng                                                                          | Có (hiếm gặp)           | Như trên.                                                                                                                                                                             |

Danh sách lý do lấy từ type đã cài: `Socket.DisconnectReason` trong
`node_modules/socket.io-client/build/esm/socket.d.ts`. Cách thực tế để biết Socket.IO có tự
reconnect hay không là đọc `socket.active` ngay trong handler `disconnect`.

Cần tự nhớ "đây là ngắt thủ công", vì cả `io client disconnect` lẫn trường hợp 10d đều phải dừng
hẳn: test 10d gọi `disconnect()` **trong lúc** `refreshToken()` đang chờ, rồi cho refresh trả
`true`. Client không được kết nối lại và phải giữ `idle`.

## Hành vi test mong đợi (dễ lệch)

- **`onStatusChange`** chỉ gọi khi status **hoặc** attempt đổi; không gọi lúc đăng ký (D-050).
  Nơi dùng đọc trạng thái ban đầu qua getter `status`. `reconnecting` với attempt 1 rồi 2 là hai
  lần gọi. Test 1 yêu cầu đúng `[['connecting', 0], ['connected', 0]]` cho lần kết nối đầu; trong
  lúc server tắt chỉ có `reconnecting` với attempt không giảm và đạt tới ≥ 2; kết thúc bằng
  `['connected', 0]`.
- **`disconnect()`** đặt status `idle` **ngay** (test kiểm tra đồng bộ ngay sau lời gọi).
- **`connect()` gọi 2 lần** chỉ được tạo 1 handshake (E2).
- **Lỗi auth "lần 2 liên tiếp"** (4b): refresh trả `true` nhưng handshake sau vẫn `UNAUTHORIZED`
  → `onAuthFailed()` đúng 1 lần, `refreshToken` vẫn chỉ 1 lần, không có handshake thứ ba.
- **Sau `io server disconnect`**, handshake kế tiếp phải mang **token mới**: refresh trước rồi mới
  kết nối lại, không thử lại bằng token cũ (test 10 kiểm tra handshake thứ 2). Trong lúc
  `refreshToken()` chạy, status phải là `reconnecting`.
- **`emitWithAck` khi không `connected`** → resolve
  `{ ok: false, error: { code: 'UNAVAILABLE', message: 'NOT_CONNECTED' } }` trước macrotask kế
  tiếp, tức là không chờ timer hay I/O. Socket.IO mặc định **buffer** emit lúc đang ngắt rồi gửi bù
  khi nối lại. Test 7 bắt đúng điều này bằng một emit "mốc", nên không được để Socket.IO buffer.
- **Hết giờ ack** → resolve `{ ok: false, error: { code: 'UNAVAILABLE', message: 'ACK_TIMEOUT' } }`
  đúng tại `ackTimeoutMs` (chưa xong ở `ackTimeoutMs − 1`). Không reject. Ack lỗi của server được
  trả nguyên.
- **Handler `on`** phải sống qua mọi lần kết nối lại và không bị gắn 2 lần (8c). Hàm huỷ gọi
  nhiều lần không được gỡ handler khác (8b).
- **Không chạm `window`** ở cấp module (SSR). Test chạy trong `environment: 'node'`.

## Fake timers trong test ack

`ack.test.ts` bật `vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })` **trước** khi
tạo `RealtimeClient`. Socket.IO client giữ tham chiếu `setTimeout` lúc tạo Manager, nên cả hai
cách dưới đây đều dùng timer giả và đều qua test:

- dùng timeout có sẵn của Socket.IO (`timeout(ms)` trước khi emit), hoặc
- tự hẹn giờ trong `emitWithAck`.

Tạo socket trong constructor hay trong `connect()` cũng đều được, vì test bật fake timers trước
cả hai. Phiên viết test đã chạy thử cơ chế này với `socket.io-client` thô trên server test, và nó
hoạt động. `setImmediate`/`nextTick` không bị fake nên I/O với server thật vẫn chạy.

## Cách test chờ (để hiểu khi test đỏ)

- Mọi bước chờ là chờ sự kiện: handshake, kết nối, `chat:send` phía server, ack, hoặc lần đổi
  status. Timeout 3 giây trong helper chỉ để fail nhanh thay vì treo. Thông báo lỗi có dạng
  "quá 3000ms mà chưa thấy: …" và cho biết điều đang chờ.
- "Khoảng lặng" 500 ms (`QUIET_WINDOW_MS` = 5 × `maxDelayMs` của test) chỉ dùng để chứng minh một
  việc **không** xảy ra: test 2, E2, 4b, 5, 10b, 10d.
- Client trong test dùng reconnect `20 ms → 100 ms`, không jitter (`TEST_RECONNECTION`), trừ E1
  kiểm tra giá trị mặc định.
- Server test: `stop()` cho `transport close`; `kickAll()` cho `io server disconnect`; auth giả
  từ chối bằng `new Error('UNAUTHORIZED')` như server thật.

## Docs đúng phiên bản đang cài

Đang cài: socket.io-client 4.8.4, socket.io 4.8.4 (dev), Vitest 5.1.2, TypeScript 6.0.3. Docs
Socket.IO "v4" là của dòng 4.x; changelog liệt kê 4.8.4 là bản mới nhất.

- Lý do `disconnect`, lý do nào tự reconnect:
  https://socket.io/docs/v4/client-socket-instance/#disconnect
- `socket.active`: https://socket.io/docs/v4/client-api/#socketactive
- `socket.connect()`: https://socket.io/docs/v4/client-api/#socketconnect
- `reconnect_attempt` (sự kiện của Manager):
  https://socket.io/docs/v4/client-api/#event-reconnect_attempt
- Option `auth` (dạng hàm): https://socket.io/docs/v4/client-options/#auth
- `autoConnect`, `transports`, `reconnectionDelay`, `reconnectionDelayMax`, `randomizationFactor`:
  https://socket.io/docs/v4/client-options/#autoconnect ·
  https://socket.io/docs/v4/client-options/#transports ·
  https://socket.io/docs/v4/client-options/#reconnectiondelay ·
  https://socket.io/docs/v4/client-options/#reconnectiondelaymax ·
  https://socket.io/docs/v4/client-options/#randomizationfactor
- Lỗi middleware → `connect_error` với `err.message`:
  https://socket.io/docs/v4/middlewares/#handling-middleware-error
- Ack và timeout: https://socket.io/docs/v4/emitting-events/#acknowledgements ·
  https://socket.io/docs/v4/emitting-events/#with-timeout ·
  https://socket.io/docs/v4/client-api/#socketemitwithackeventname-args
- Emit bị buffer khi mất kết nối: https://socket.io/docs/v4/client-offline-behavior/#buffered-events
- Changelog: https://socket.io/docs/v4/changelog/
- Vitest fake timers (`toFake`): https://vitest.dev/api/vi.html#vi-usefaketimers
- Vitest type test (`*.test-d.ts`): https://vitest.dev/guide/testing-types

Khi docs và type đã cài khác nhau, tin type trong `node_modules/socket.io-client/build/esm/*.d.ts`.

---

# T10 – Ghi chú cho phiên viết code

Phiên viết test đã để lại 34 test runtime đỏ, 3 type test mới (đã xanh) và các khai báo trong
`src/`. Làm cho test xanh mà **không sửa file test**; test có vẻ sai thì dừng lại và báo người dùng
(docs/tasks/T10.md, "Chế độ làm việc").

Đọc trước: `docs/tasks/T10.md` (cả phần "API công khai" và mục 6 thêm khi duyệt plan),
`docs/DECISIONS.md` D-051 (mục 6 mới), D-052, D-027, D-032, D-103; phần T09 ở trên, nhất là
"Nguyên tắc: làm việc với socket trước, báo listener sau" và "Hàng đợi `onStatusChange`".

## Hiện trạng

| Đường dẫn                | Nội dung                                                                                                                                                                                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/batcher.ts`         | `BatcherOptions<T>`, `Batcher<T>` (`push`, `setWindowMs`), `export declare function createBatcher`. Thay bằng hàm thật, giữ chữ ký; được thêm thành viên (ví dụ bỏ buffer khi client dừng).                                                                  |
| `src/realtime-client.ts` | Các thành viên `declare` (không sinh code): `lastSeq`, `onBatch`, `onResyncRequired`, `setBatchWindow`, `simulateOffline`. Thay bằng getter/method thật, giữ chữ ký. Promise refresh đã đổi kiểu sang `RefreshResult`, **hành vi chưa đổi**.                 |
| `src/types.ts`           | `RefreshResult = boolean \| 'unavailable'`; option `batchWindowMs`, `enableDemoTools`.                                                                                                                                                                       |
| `test/batcher.test.ts`   | 1–4, B5 (batcher thuần), B6, B7, B7a (batcher trong client).                                                                                                                                                                                                 |
| `test/sync.test.ts`      | 5–9, Y1, Y1b, 7b, 7c, Y2, Y4, Y4b, B7b, D1, D2.                                                                                                                                                                                                              |
| `test/network.test.ts`   | 10, 10b, 11, O1–O3, S2, S3, Y3, Y3b, U-a, U-b, U-c.                                                                                                                                                                                                          |
| `test/helpers/`          | Server test thêm `sync:since` (`syncSinces`, `waitForSyncSinces`, `setSyncReply`, `holdSyncReplies`; mặc định ack `{ events: [] }`), `browser.ts` (`installFakeBrowser`), fixtures `envelope(payload, seq?)`, `synced`, `makeKpi`, `makeMessage`. Không sửa. |

Tổng: 100 test (88 runtime + 12 type). Hiện 64 xanh (61 của T09 + 3 type test T10), 36 đỏ.

Lệnh (Node 26: `.nvmrc`; nếu `node -v` ra bản khác, `nvm use` trước; `--force` để bỏ cache turbo):

```bash
pnpm turbo run typecheck lint test --filter=@shoppulse/realtime-client --force
pnpm -F @shoppulse/realtime-client exec vitest run test/sync.test.ts -t "^.*7b\."
```

## Thứ tự nên làm

Mỗi bước dựa trên bước trước. Sau mỗi bước, 61 test của T09 phải vẫn xanh.

1. **Batcher thuần** – `createBatcher`: 1–4, B5. Throttle-window: hẹn giờ bắt đầu khi item vào
   buffer rỗng, xả sau đúng `windowMs`; không xả lô rỗng; `immediate` → **một** lần xả
   `[...buffer, item]` và huỷ hẹn giờ đang chờ; `windowMs = 0` xả đồng bộ trong `push`.
2. **Một đường nhận tin** (D-052): 5, B6, B7, B7a. `on()` không gắn thẳng handler vào socket nữa: giữ
   registry handler của client, socket chỉ có một listener cho mỗi tên sự kiện (hoặc `onAny`), đưa
   tin vào: bỏ trùng (`seq <= lastSeq`) → cập nhật `lastSeq` → batcher → xả: gọi handler `on()` từng
   tin, rồi `onBatch()` cả lô. `immediate` = `event.startsWith('chat:')`. Lỗi của handler `on()`/
   `onBatch()` → `onListenerError`, handler khác vẫn được gọi (B7). Giữ hành vi 8, 8b, 8c.
3. **Sync khi kết nối lại**: 9, 6, 8, Y1, Y1b. Gửi `sync:since { lastSeq }` trong handler `connect`
   của socket, chỉ khi phiên này đã từng `connected` (cờ, xoá trong `stop()`). Kết quả `events` sắp
   theo `seq`; `resync: true` → gọi mọi callback `onResyncRequired`.
4. **Giữ tin khi sync chờ**: 7, 7b, 7c, Y2, Y4, Y4b, B7b. Từ lúc gửi sync tới lúc có kết quả, tin mới
   không vào batcher và **không tăng `lastSeq`**. Có kết quả: gộp `events` với tin đang giữ, sắp theo
   `seq`, bỏ trùng, rồi mới đưa vào batcher. Ack lỗi (`ok: false`) hoặc `ACK_TIMEOUT` khi **vẫn**
   kết nối → `onResyncRequired` **trước**, rồi xả tin đang giữ (Y4 kiểm thứ tự này). Mất kết nối giữa
   chừng (`emitWithAck` trả `ACK_TIMEOUT` ngay lúc ngắt, D-050) → không gọi gì, giữ tin tới lần sync
   sau (Y2). Phân biệt hai trường hợp bằng thế hệ kết nối, không bằng `status`.
5. **Mọi đường dừng** (`stop()`): D1, D2. `lastSeq = 0`, bỏ buffer của batcher và tin đang giữ, xoá
   cờ "đã từng connected", huỷ hẹn giờ `simulateOffline`. Kết quả sync tới sau khi dừng phải bị bỏ.
6. **Refresh `'unavailable'`** (D-051 mục 6): U-a, U-b, U-c. Xem "Điểm giao" bên dưới.
7. **Online/offline của trình duyệt**: 10, 10b, O1, O2, O3.
8. **`simulateOffline`**: 11, S2, S3.
9. **Visibility**: Y3, Y3b. Ẩn **hơn** 30 000 ms (`> 30_000`), đang `connected`, không có sync chờ
   → gửi sync.

## Điểm giao với code T09

| Chỗ trong code T09                                                                                      | T10 cần lưu ý                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `on()` gắn thẳng vào socket                                                                             | Đổi sang registry + một listener socket mỗi sự kiện (bước 2). 8b: hàm huỷ chỉ gỡ đúng lần đăng ký đó, gọi 2 lần vô hại. 8c: không gắn lại khi kết nối lại.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Handler `connect` của socket                                                                            | Chỗ **duy nhất** gửi `sync:since`. Mọi đường nối lại đều qua đây: Manager tự reconnect, refresh rồi `socket.connect()` (cả `io server disconnect` lẫn `UNAUTHORIZED`), `online`, `simulateOffline`. Vì `connect` chỉ bắn khi server đã nhận handshake nên sync luôn đi trên kết nối dùng token mới (Y1, Y1b). Không gửi sync từ `handleDisconnect`/`requestRefresh`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `handleDisconnect`: return sớm với `io client disconnect`                                               | `offline` của trình duyệt và `simulateOffline` gọi `socket.disconnect()` trên **cùng socket**, **không** gọi `disconnect()`/`stop()`: giữ `lastSeq`, handler, bộ đếm lỗi auth, `stopGeneration` (O1). Nhánh return sớm sẵn có xử lý sự kiện `disconnect` sinh ra; status tự đặt: `offline` hoặc `reconnecting`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `connect()` công khai: chặn khi `connecting/connected/reconnecting`, đặt bộ đếm về 0 khi `idle/offline` | `online` và hẹn giờ `simulateOffline` kết nối lại bằng `socket.connect()` trực tiếp, không qua `connect()`, để không đặt bộ đếm về 0. `connect()` lúc đang `simulateOffline` (`reconnecting`) là no-op.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `requestRefresh()` / `sharedRefresh()`                                                                  | `'unavailable'`: **không** tăng `refreshEpoch`, **hoàn lại** bộ đếm vừa cộng lúc bắt đầu lượt (hoặc chỉ cộng khi biết kết quả), status `offline`, không `onAuthFailed`, không `stop()`. Hiện tại `'unavailable'` là chuỗi truthy nên đi nhánh `true` → `socket.connect()` bằng token cũ → `UNAUTHORIZED` → lượt thứ 2 → `failAuth` (lý do đỏ của U-a/U-b/U-c). Refresh trả `true` lúc trình duyệt đang offline → **không** `socket.connect()`; `online` sẽ kết nối (O2: `refreshToken` chỉ 1 lần, handshake mang token-2). **Cả `refreshEpoch`**: `sharedRefresh()` đang có `if (refreshed) this.refreshEpoch += 1`, coi mọi chuỗi khác rỗng là `true`, nên `'unavailable'` cũng tăng epoch. Phải so đúng `refreshed === true`; nếu không, handshake kế tiếp bằng token cũ bị coi là "đã có refresh mới hơn" (mục 5b) và chỉ `socket.connect()` lại, không refresh. Việc này tách riêng với việc hoàn lại bộ đếm ở trên. |
| `failAuth()` → `stop()`                                                                                 | `stop()` thêm phần reset của bước 5 (D2). Vẫn "dừng trước, báo sau": reset xong mới báo `offline` và gọi `onAuthFailed()`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `isStoppedByUser()` (= `idle`)                                                                          | `online` chỉ kết nối lại khi `offline` do trình duyệt hoặc do refresh `'unavailable'`. **Không** kết nối lại khi `idle` (sau `disconnect()`) hay `offline` do `onAuthFailed`/lỗi handshake khác (O3). `offline` lúc `idle` không đổi status, không gọi `onStatusChange`, không kết nối (O3, gồm O4 cũ). Cần một cờ lý do `offline`, đừng suy từ `status`. **Quy tắc `online`** (O2, U-b, U-c): kết nối bằng token hiện có (`socket.connect()`, `auth` đọc `getToken()`), không refresh trước; chỉ refresh khi server từ chối. U-b/U-c kiểm cả dãy handshake: token-1 bị từ chối rồi mới refresh.                                                                                                                                                                                                                                                                                                                         |
| `setStatus()` + nguyên tắc "socket trước, báo sau"                                                      | Xả batcher là **gọi code app** (handler `on`/`onBatch`), `onResyncRequired` cũng vậy. Cập nhật trạng thái nội bộ (cờ sync, `lastSeq`, tin giữ) **trước** khi xả; handler có thể gọi `disconnect()` ngay trong lúc được gọi.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `emitWithAck` (D-050)                                                                                   | Dùng cho `sync:since` được. `ACK_TIMEOUT` có hai nghĩa (hết giờ khi vẫn nối / mất kết nối): xem bước 4.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| "Không chạm `window` ở cấp module"                                                                      | tsconfig chỉ có lib ES2023 (không DOM): đọc `globalThis.window`/`document` qua kiểu tự khai báo tối thiểu, kiểm `typeof window !== 'undefined'` **lúc chạy**. Test stub `window`/`document`/`navigator` **trước** khi tạo client, nên đăng ký listener ở constructor hay ở `connect()` đều qua.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `process.env.NODE_ENV`                                                                                  | Đọc ở constructor hoặc lúc gọi `simulateOffline`, không đọc ở cấp module: S3 dùng `vi.stubEnv` trước khi tạo client, sau khi module đã nạp.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

## Lý do đỏ hiện tại (34 test)

| Test                                            | Đỏ vì                                                                                                                                                              |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1, 2, 3, 4, B5                                  | `createBatcher is not a function` (chỉ có `declare`).                                                                                                              |
| B6, B7, B7a, D2                                 | `client.onBatch is not a function`.                                                                                                                                |
| 6, 8, Y4b                                       | `client.onResyncRequired is not a function`.                                                                                                                       |
| 11, S2, S3                                      | `simulateOffline is not a function`.                                                                                                                               |
| 5                                               | `client.lastSeq` là `undefined` (mong 0 trước khi nhận tin).                                                                                                       |
| 9, Y1, Y1b, 7, 7b, 7c, Y2, Y4, B7b, D1, Y3, Y3b | "quá 3000ms mà chưa thấy: server nhận sync:since thứ 1" – client chưa gửi `sync:since`. Y3 đỏ ở nửa sau (ẩn 30 001 ms); nửa đầu (30 000 ms → không sync) xanh sẵn. |
| 10, O1, O3                                      | `expected 'connected' to be 'offline'` – chưa nghe `offline` của `window`.                                                                                         |
| 10b, O2                                         | `expected 'reconnecting' to be 'offline'` – như trên, lúc đang thử lại / đang chờ refresh.                                                                         |
| U-a, U-b, U-c                                   | `onAuthFailed` bị gọi 1 lần – `'unavailable'` truthy, đi nhánh `true` rồi lượt refresh thứ 2 → `failAuth`.                                                         |

## Cách test chờ và đo thời gian (để hiểu khi test đỏ)

- **"Mốc"** (`marker()` trong sync/network test): gửi `chat:send` và chờ ack. Server xử lý gói tin của
  một socket theo thứ tự, nên có ack của mốc nghĩa là mọi gói gửi trước nó (kể cả `sync:since`) đã tới.
  Kiểm "không có sync" bằng mốc, không bằng thời gian. Mốc chạy sau `drainMicrotasks()`, nên client
  phải gửi sync **đồng bộ** trong handler `connect` hoặc trong vòng microtask đó, không hẹn giờ.
- **Socket thô** (`createIoSpy().sockets[0].onAny`): đếm tin đã tới client trước khi kiểm "chưa giao
  cho handler". Listener `onAny` của Socket.IO chạy trước listener thường, nhưng promise của probe chỉ
  resolve sau khi lần phát đó xong, nên lúc test chạy tiếp client đã xử lý tin.
- **Fake timers**: batcher thuần fake toàn bộ; test có server thật chỉ fake `setTimeout`/`clearTimeout`
  (bật trước khi tạo client, như `ack.test.ts`); Y3/Y3b fake thêm `Date` và `performance`, nên đo thời
  gian ẩn bằng `Date.now()` hay `performance.now()` đều được. Kết nối lại trong test fake timers đi qua
  refresh (`kickAll`), không qua backoff của Manager (timer của nó cũng bị fake).
- Y3b đặt `ackTimeoutMs: 120_000`: tua 30 s hai lần mà ack sync vẫn đang bị giữ; với 5 s mặc định, sync
  sẽ kết thúc vì `ACK_TIMEOUT` và lần hiện lại gửi sync mới là **đúng**.
- **Không dùng `vi.waitUntil`/`vi.waitFor`** trong test fake timers: chúng tự tua đồng hồ giả. Probe
  (`createProbe`) chờ theo **số lần gọi** (`calls.length >= n`), nên probe kiểu `undefined` (callback không
  tham số như `onResyncRequired`, `onAuthFailed`) dùng được.
- Y4b (Q3) đặt `ackTimeoutMs: 200`, tua 199 ms (chưa có gì) rồi 1 ms: `onResyncRequired` trước, sau đó
  hai tin đang giữ theo `seq`.
- Lỗi trên đường xả (B7, B7a, B7b): handler `on()`, callback `onBatch` hay `onResyncRequired` ném lỗi →
  `onListenerError`; các tin còn lại của lô, callback khác, lô sau và tin đang giữ vẫn đi tiếp. Gọi từng
  callback trong `try/catch` riêng, như hàng đợi `onStatusChange`.
- `SLOW_RECONNECTION` (backoff 10 s) trong 10/10b: thấy handshake trong `WAIT_MS` (3 s) nghĩa là kết
  nối lại **ngay**, không qua backoff.
- `sleepReal(QUIET_WINDOW_MS)` chỉ trong kịch bản "không được xảy ra": O2, O3, 11 (trước mốc 10 s), S2,
  U-a.

## Việc còn lại ngoài test

- `README.md` của package đã có (phiên viết test viết theo hành vi đã chốt trong test). Phiên viết code
  đối chiếu lại khi xong; chỗ nào hành vi khác README thì sửa README hoặc báo người dùng.
- T11: `refreshToken` của Admin trả `'unavailable'` khi refresher trả `unavailable`; `enableDemoTools`
  đọc từ cờ env demo tools (đã ghi vào `docs/tasks/T11.md`).

## Kết quả phiên viết code (T10)

Không sửa file nào trong `test/`. 100/100 test xanh (88 runtime + 12 type), chạy lại nhiều lần không
flaky. README đã đối chiếu và chỉnh những chỗ lệch (commit `docs(realtime-client): align README ...`).

Cấu trúc trong `src/realtime-client.ts`:

| Phần                                           | Ghi chú                                                                                                                                                                                                                    |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createHandlerRegistry()`                      | Registry `on()` đủ mọi `ServerEventName` (kiểu bắt buộc đủ khoá, không thừa). Đồng thời là danh sách tên sự kiện client gắn **một** listener socket cho mỗi tên, gắn ở constructor. Không dùng `onAny`: không nhận tên lạ. |
| `receive()` → `ingestInOrder()` → batcher      | Bỏ trùng `seq <= lastSeq`; sync chờ → `held` (không tăng `lastSeq`); còn lại `lastSeq = seq` rồi `push`. Kết quả sync gộp với `held`, `sort` ổn định theo `seq`, bỏ trùng khi đẩy.                                         |
| `deliver()` / `dispatch()`                     | Handler `on()` từng tin rồi `onBatch()`; mỗi callback trong `try/catch` riêng → `onListenerError`. Callback gọi `disconnect()` giữa lô → dừng giao phần còn lại (so `stopGeneration`).                                     |
| `startSync()`                                  | Gọi từ handler `connect` (khi `hasConnected`) và từ `visibilitychange`. `syncId` bỏ kết quả lỗi thời (sync mới hơn, hoặc `stop()`); `connectionGeneration` (tăng ở mọi `disconnect` của socket) phân biệt Y2 với Y4b.      |
| `handleBrowserOffline/Online/VisibilityChange` | Arrow property (giữ tham chiếu để gỡ). Gắn trong `connect()` qua `listenToBrowser()`, gỡ trong `stop()`.                                                                                                                   |
| `resumeOnOnline`                               | Cờ lý do `offline`: đặt khi trình duyệt offline lúc đang `connecting/connected/reconnecting`, hoặc refresh `'unavailable'`, hoặc refresh `true` lúc trình duyệt còn offline. Xoá ở `connect()`, `online`, `stop()`.        |

Quyết định nhỏ (không thêm vào DECISIONS, chỉ là chi tiết của D-052):

- `online` báo status `connecting` (cùng đường với `connect()` từ `offline`), không phải `reconnecting`.
- `simulateOffline`: đọc `process.env.NODE_ENV` lúc gọi, trong `try/catch`. Không có `process` mà bundler
  cũng không thay chuỗi → coi như production (tắt). Bản demo dùng `enableDemoTools`.
- `'unavailable'` hoàn lại bộ đếm bằng `Math.max(0, n - 1)`: `connect()` lúc `offline` (ví dụ O2 rồi người
  dùng bấm kết nối) có thể đã đặt bộ đếm về 0 trong lúc lượt refresh còn chờ.
- `browserOffline` về `false` mỗi lần gắn listener (không đọc `navigator.onLine`, vốn hay báo sai).
- Tab đang ẩn ngay lúc `connect()` (mở ở nền) → tính thời gian ẩn từ lúc đó.
- Trình duyệt `offline` trong lúc `simulateOffline` chờ → huỷ hẹn giờ, `online` kết nối lại.

Nhánh phòng thủ chưa có test riêng (phiên review có thể thấy mutant sống ở đây): dừng giao giữa lô khi
callback gọi `disconnect()` (`deliver`, `dispatch`, `ingestInOrder`, vòng `onResyncRequired`); `hiddenAt`
lúc gắn listener khi tab đang ẩn; `Math.max` khi hoàn lại bộ đếm; `catch` của `demoToolsAllowedByEnv`.

## Vòng 2 (sau review T10)

Phiên review chạy mutation trên commit `188c183`: một lỗi thật (#1) và nhiều mutant sống vì thiếu
test. Cố vấn thêm hai việc còn lại của review T09 (PR #17): F2 và M27. Phiên viết test vòng 2 chỉ
sửa `test/**` và mục này; `src/` không đổi.

Tổng: 127 test (115 runtime + 12 type; trước đây ghi nhầm 139). Lúc đó 120 xanh, **7 đỏ**: O2b, O2b-u, O2b-f, O2b-f2 (lỗi
#1) và F2a, F2b, F2c. Phiên viết code làm 7 test này xanh mà **không sửa file test**.

### Helper mới

- `helpers/browser.ts`: `listenerCount()` trả `{ window, document }`: số listener client đang gắn
  (`EventTarget` của Node không đếm được, nên window/document giả đếm theo cặp loại sự kiện,
  listener).
- `helpers/process-errors.ts`: `captureProcessErrors(onError?)` thay tạm listener
  `unhandledRejection`/`uncaughtException` của Vitest bằng listener ghi lại lỗi, trả lại listener
  cũ ở `cleanup()`. Test F2 tự kiểm "không có lỗi lọt ra" và đỏ đúng chỗ, không làm hỏng cả lượt
  chạy.

### Test mới

Mutant ghi theo số dòng ở `188c183`. Cột "Bắt mutant": đã áp tạm mutant vào `src/`, chạy test,
thấy đỏ, rồi `git checkout -- src`.

| Test                                                | File          | Nhắm tới                                          | Hiện tại | Bắt mutant                                                                  |
| --------------------------------------------------- | ------------- | ------------------------------------------------- | -------- | --------------------------------------------------------------------------- |
| O2b                                                 | network       | Lỗi #1, refresh `true`                            | **đỏ**   | –                                                                           |
| O2b-u                                               | network       | Lỗi #1, refresh `'unavailable'`                   | **đỏ**   | –                                                                           |
| O2b-f                                               | network       | Lỗi #1, refresh `false`, token cũ bị thu hồi      | **đỏ**   | –                                                                           |
| O2b-f2                                              | network       | Lỗi #1, refresh `false`, server vẫn nhận token cũ | **đỏ**   | –                                                                           |
| F2a, F2b, F2c                                       | auth          | F2: lỗi của `onAuthFailed`/`refreshToken`         | **đỏ**   | –                                                                           |
| D1b                                                 | sync          | M19 (R:629, `stop()` không bỏ `held`)             | xanh     | có                                                                          |
| M39a, M39b                                          | network       | M39 (R:813, bỏ kiểm `resumeOnOnline`)             | xanh     | có (cả hai)                                                                 |
| M25                                                 | sync          | M25 (`startSync` sau `setStatus('connected')`)    | xanh     | có                                                                          |
| M36                                                 | network       | M36 (R:802, `offline` không huỷ hẹn giờ simulate) | xanh     | có                                                                          |
| M37                                                 | network       | M37 (R:634, `stop()` không gỡ listener)           | xanh     | có                                                                          |
| M30                                                 | network       | M30 (R:590, bỏ `Math.max`)                        | xanh     | có                                                                          |
| M28                                                 | network       | M28 (R:777, `hiddenAt` khi gắn listener)          | xanh     | có                                                                          |
| M43, M44, M45, M46, M47                             | sync          | M43–M47 (dừng giữa lô)                            | xanh     | có (mỗi test bắt đúng mutant của nó)                                        |
| M07                                                 | batcher       | M07 (B:44, `flush` trước khi thay buffer)         | xanh     | có                                                                          |
| M09, B5b                                            | batcher       | M09 (B:68, `clear()` không huỷ timer)             | xanh     | có (cả hai)                                                                 |
| M50                                                 | batcher       | M50 (R:235, `immediate` chỉ cho `chat:message`)   | xanh     | có                                                                          |
| 10 (thêm `expect`)                                  | network       | M52 (R:817, `online` báo `reconnecting`)          | xanh     | có                                                                          |
| M27 `onStatusChange`, `onBatch`, `onResyncRequired` | subscriptions | M27: đăng ký cùng callback 2 lần                  | xanh     | có: mutant "add/delete theo callback" và mutant "huỷ lần 2 gỡ đăng ký khác" |

### Lý do đỏ hiện tại (7 test)

| Test   | Đỏ vì                                                                                                                                                                                                                                                                                                                                     |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O2b    | `onAuthFailed` bị gọi 1 lần. `online` lúc refresh còn chờ gọi `socket.connect()` (token-1); refresh `true` → `socket.connect()` lần nữa gửi CONNECT thứ hai (token-2) và `auth` ghi đè `handshakeEpoch`; lời từ chối token-1 tới sau bị coi là lượt mới → lượt thứ 2 → `failAuth`. Handshake thực tế `[token-1 ✓, token-1 ✗, token-2 ✓]`. |
| O2b-u  | Handshake `[token-1 ✓, token-1 ✗]` thay vì `[token-1 ✓]`: `online` đã mở handshake token-1, lời từ chối tới sau `'unavailable'` mở thêm một lượt refresh (`refreshToken` 2 lần).                                                                                                                                                          |
| O2b-f  | `onAuthFailed` 2 lần: `failAuth` không ngắt handshake `online` đã mở; lời từ chối tới sau làm bộ đếm chạm 2 → `failAuth` lần nữa.                                                                                                                                                                                                         |
| O2b-f2 | `expected 'connected' to be 'offline'`: handshake `online` đã mở được server nhận SAU `onAuthFailed` → client `connected` dưới phiên đã hết, handler nhận tin.                                                                                                                                                                            |
| F2a    | `processErrors.errors` có `unhandledRejection` (lỗi của `onAuthFailed` ném trong `.then` bị `void` ở `requestRefresh`).                                                                                                                                                                                                                   |
| F2b    | `onListenerError` không được gọi: `.catch(() => false)` trong `sharedRefresh` nuốt lỗi.                                                                                                                                                                                                                                                   |
| F2c    | `processErrors.errors` có `uncaughtException`: `refreshToken()` ném đồng bộ trong `sharedRefresh`, lỗi đi ngược qua handler `connect_error` của socket; client không tới `onAuthFailed`.                                                                                                                                                  |

### Phiên viết code cần sửa

1. **Lỗi #1** (O2b*): `online` tới khi `refreshInFlight !== null` thì **không** `socket.connect()`;
   để nhánh kết quả của `requestRefresh` quyết định (`true` → kết nối bằng token mới; `'unavailable'`
   → `offline` + chờ `online`; `false` → `failAuth`). Sau `online` chỉ được có **một** handshake mới.
   Status lúc chờ test không kiểm, nhưng không được kẹt `connecting` khi refresh trả
   `'unavailable'`. Phiên test đã thử tạm một cách sửa (kiểm `refreshInFlight` trong
   `handleBrowserOnline`, báo `connecting` rồi return): 23/23 test network xanh; đã hoàn tác. Cân nhắc
   thêm: `failAuth()` nên ngắt hẳn socket (`socket.disconnect()`) phòng trường hợp còn handshake
   đang mở; `connect()` công khai lúc refresh chờ hiện đã bị chặn bởi status, nhưng `online` đi đường
   riêng nên không được chặn.
2. **F2**: lỗi do code app ném ra đi tới `onListenerError`, không lọt ra ngoài:
   - `failAuth()` gọi `onAuthFailed()` qua `callListener` (hoặc tương đương); client vẫn dừng
     (`offline`) trước khi gọi.
   - `sharedRefresh()`: `refreshToken()` reject → `onListenerError(err)` rồi coi như `false`;
     `refreshToken()` ném đồng bộ → cũng vậy (bọc lời gọi trong `try`, hoặc gọi trong
     `Promise.resolve().then(...)` / `new Promise`), không để lỗi đi ngược vào handler của socket.
   - Hành vi D-051 giữ nguyên: lỗi của `refreshToken` = `false` → `onAuthFailed` 1 lần (5b vẫn xanh).

### Ghi chú về kỳ vọng đã điều chỉnh so với đề xuất của review

- **M25**: review đề xuất kiểm "không `sync:since`". Code hiện tại gửi `sync:since` **đồng bộ trước**
  khi báo `connected` (cố ý, D-052: tin server đẩy ngay sau handshake đã bị giữ), nên gói tin đó có
  rời client. Server test không ghi nhận nó (DISCONNECT tới trước lúc server phát sự kiện) nhưng đó là
  chi tiết thời gian của Socket.IO server, không nên khẳng định. Test M25 kiểm điều phân biệt được
  mutant: không `onResyncRequired`, `idle`, `lastSeq` 0, và `connect()` sau đó không `sync:since`.
- **M39b**: `offline` vì `onAuthFailed` đã có ở O3, nhưng ở đó `stop()` gỡ listener nên `online` không
  tới client và mutant M39 không lộ ra (chỉ lộ nếu đồng thời có M37). M39b dùng `offline` vì server
  từ chối handshake với lỗi không phải auth (`SERVER_BUSY`): listener còn gắn, chỉ cờ
  `resumeOnOnline` chặn được.
- **M37**: test kiểm `listenerCount() > 0` lúc đang chạy (không khoá số cụ thể) và `= 0` sau
  `disconnect()`/`onAuthFailed`.

### Kết quả phiên viết code vòng 2

Không sửa file nào trong `test/`. 7 test đỏ đã xanh. Vitest báo `Tests 127 passed (127)`: đó là 115
runtime + 12 type test (đếm theo file: ack 7, auth 24, batcher 12, connection 13, emit 6, network 23,
subscriptions 8, sync 22). Con số "127 runtime + 12 type = 139" ở đầu mục này đếm nhầm; không test
nào bị skip.

- **Lỗi #1**: `handleBrowserOnline` thấy `refreshInFlight !== null` thì chỉ báo `connecting` rồi
  return, không `socket.connect()`. Nhánh kết quả của `requestRefresh` đi tiếp như cũ (`true` →
  `socket.connect()` một lần; `'unavailable'` → `resumeOnOnline = true`, `offline`; `false` →
  `failAuth()`). Chọn `connecting` thay vì giữ `offline`: mạng đã có, client đang tự đi tiếp, UI
  không nên hiện nút "Thử lại"; không kẹt vì mọi kết quả refresh đều đổi status (O2b-u kiểm).
  `failAuth()` gọi `socket.disconnect()` trước `stop()` (phòng thủ cho O2b-f2; với sửa ở trên không
  còn handshake nào mở trong các test hiện có).
- **F2**: `callRefreshToken()` bọc `refreshToken()` trong `try` + `.catch`: lỗi → `onListenerError`
  → `false`. `failAuth()` gọi `onAuthFailed()` qua `callListener`, sau `stop()` và `setStatus('offline')`.
- Giới hạn còn lại: nếu chính `onListenerError` ném lỗi trên đường refresh thì lỗi đó vẫn lọt ra
  (unhandled rejection), giống mọi chỗ khác dùng `onListenerError` từ T09.
- Góp ý nhỏ: `browserTargets()` trả `null` khi `typeof EventTarget === 'undefined'`; comment `syncId`
  ghi rõ là lớp phòng thủ; README thêm `createBatcher`/`clear()`, F2, `online` lúc refresh chờ.
- Việc còn mở (không làm theo chỉ đạo): `online` khi đang `reconnecting` mà không có refresh chờ chưa
  kick lại để đặt lại backoff. Đã ghi ở D-052.
- F2a chưa kiểm "`connect()` sau `onAuthFailed` ném lỗi vẫn chạy"; code hiện tại đáp ứng (lỗi bị bắt
  trong `callListener`, client đã `offline` nên `connect()` đi nhánh bình thường). Phiên test sẽ thêm.

### Vòng 2b (phiên viết test, sau khi phiên code sửa lỗi #1 và F2)

Chỉ sửa `test/**` và mục này; `src/` không đổi. Tổng: **130 test (118 runtime + 12 type), xanh hết**.

Test mới / đổi:

| Test                | Nội dung                                                                                                                                                                                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F2d                 | Sau F2a (`onAuthFailed` ném lỗi): `setToken` sang token hợp lệ rồi `connect()` → `connected`; đúng một handshake mới; không lỗi nào lọt ra, `onListenerError` vẫn 1 lần.                                                                                |
| F2e                 | Như F2d, sau F2b (`refreshToken` reject); `refreshToken` vẫn 1 lần.                                                                                                                                                                                     |
| O2b-f3              | `connect()` công khai lúc refresh chờ (status `offline` vì trình duyệt offline) mở handshake token-1 (server giữ câu trả lời); refresh `false` → `onAuthFailed` 1 lần; câu trả lời "nhận" tới sau không làm client `connected`, handler không nhận tin. |
| O2b* (helper chung) | Thêm `expect(status).toBe('connecting')` ngay sau `online` lúc refresh chờ (D-052 vòng 2).                                                                                                                                                              |

Mutation trên code mới (áp tạm, chạy cả suite, `git checkout -- src`):

| Mutant                                                              | Kết quả                                                                           |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| (a) bỏ guard `refreshInFlight !== null` trong `handleBrowserOnline` | bị bắt: O2b, O2b-u, O2b-f, O2b-f2                                                 |
| (b) bỏ `socket.disconnect()` trong `failAuth()`                     | bị bắt: O2b-f3 (test mới). Trước O2b-f3 mutant này sống, đúng như phiên code nói. |
| (c) `callRefreshToken` lỗi → `'unavailable'`                        | bị bắt: 5b, F2b, F2c, F2e                                                         |
| (d) `onAuthFailed` trước `stop()`/`setStatus('offline')`            | bị bắt: M23                                                                       |
| (e) `online` lúc refresh chờ báo `reconnecting`                     | bị bắt: O2b, O2b-u, O2b-f, O2b-f2 (nhờ `expect` mới trong helper chung)           |
| (f) `callRefreshToken` không gọi `onListenerError`                  | bị bắt: F2b, F2c, F2e                                                             |

Ghi chú (b): với guard của `online`, đường duy nhất còn handshake mở lúc `failAuth()` mà test tái hiện
được là `connect()` công khai khi status `offline` trong lúc refresh chờ (`connect()` chỉ chặn theo
status, không xét `refreshInFlight`). Vì vậy `socket.disconnect()` trong `failAuth()` không chỉ là
phòng thủ: O2b-f3 cần nó.
