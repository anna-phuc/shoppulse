# ShopPulse

[![CI](https://github.com/anna-phuc/shoppulse/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/anna-phuc/shoppulse/actions/workflows/ci.yml)
[![E2E](https://github.com/anna-phuc/shoppulse/actions/workflows/e2e.yml/badge.svg?branch=main)](https://github.com/anna-phuc/shoppulse/actions/workflows/e2e.yml)
[![Docker Compose](https://github.com/anna-phuc/shoppulse/actions/workflows/compose.yml/badge.svg?branch=main)](https://github.com/anna-phuc/shoppulse/actions/workflows/compose.yml)

A real-time sales dashboard and customer portal: orders, KPIs, inventory and chat stream live over Socket.IO, with automatic reconnect and replay of missed events.

<!-- CHỜ: GIF docs/demo.gif (chị quay, ≤ 5 MB). Khi có file, thay comment này bằng:
![ShopPulse demo: changing an order status, a burst of new orders, and a simulated 10-second outage](docs/demo.gif)
-->

<!-- CHỜ: URL production và trạng thái deploy. Admin và Customer phải chạy main mới (Q25/Q50, Vercel 1A/1B),
Customer có URL thật. Khi xong, bỏ comment quanh bảng dưới và thay CUSTOMER_URL bằng URL thật.

|                                                                        | Link                                                          |
| ---------------------------------------------------------------------- | ------------------------------------------------------------- |
| Admin dashboard                                                        | <https://shoppulseanna.vercel.app/admin>                      |
| Customer portal                                                        | CUSTOMER_URL                                              |
| API health (opening this wakes the server, first hit may take 30–60 s) | <https://shoppulse-production-1d4c293a.up.railway.app/health> |
-->

| Role     | Email                 | Password      |
| -------- | --------------------- | ------------- |
| Admin    | `admin@shoppulse.dev` | `Admin@12345` |
| Customer | `khach@shoppulse.dev` | `Khach@12345` |

Or click **"Dùng tài khoản demo"** (Use demo account) on either sign-in page. These are public demo accounts.

## Try it in 1 minute

<!-- CHỜ: thử từng bước dưới đây trên production và ghi lại kết quả trước khi merge (Q25). -->

The Admin UI is in Vietnamese; button labels are quoted as they appear. The customer portal can switch to English under **"Tài khoản"** (Account) → **"Ngôn ngữ"** (Language).

1. Open the Admin and the customer portal in two windows side by side and sign in to both with the demo button.
2. Portal: open an order under **"Đang xử lý"** (Processing) and note its code (`SP…`).
3. Admin → **"Đơn hàng"** (Orders): search for that code and move the order to its next status. The portal updates within a second, without a reload.
4. Admin → **"Cài đặt"** (Settings) → **Simulator**: switch to **Burst** (50 events/s for 30 s) and watch orders pour in.
5. Admin → **"Cài đặt"** → **"Giả lập mất mạng 10 giây"** (simulate offline for 10 s). Orders created while offline are replayed when the connection comes back (`sync:since`).
6. Optional: send a message from the portal's chat button; it appears in Admin → **"Hộp thư"** (Inbox).

## Key features

- Live orders, KPIs, inventory and chat over one Socket.IO connection per app.
- Reconnect with backoff, then `sync:since` replays missed events by sequence number: no lost orders after an outage.
- Events are batched in 250 ms windows, so a burst causes one store update per batch, not one per event.
- Optimistic status changes with per-order `version` checks and rollback.
- Sessions survive reloads although the API is on another site (partitioned refresh cookie), and across tabs (Web Locks).
- A sleeping server shows a "waking up" screen and retries instead of signing you out.
- Accessibility: live regions, axe-core checks in CI, light and dark themes.

## Architecture

```mermaid
flowchart LR
  subgraph Vercel
    A["Admin dashboard<br/>Next.js · Ant Design · Redux Toolkit"]
    C["Customer portal<br/>Next.js · MUI · Context API"]
  end
  RC["packages/realtime-client<br/>reconnect · sync:since · batching"]
  ST["packages/shared-types<br/>Zod schemas · event contracts"]
  subgraph Railway
    S["Server<br/>Express · Socket.IO · order simulator"]
    DB[("SQLite<br/>Prisma")]
  end
  A --> RC
  C --> RC
  A -- REST --> S
  C -- REST --> S
  RC -- WebSocket --> S
  S --> DB
  ST -.-> A
  ST -.-> C
  ST -.-> S
```

| Part            | Stack                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------ |
| Admin           | Next.js 16 (App Router), Ant Design 6, Redux Toolkit + RTK Query, Recharts                 |
| Customer portal | Next.js 16 (App Router), MUI 9 (CSS variables, dark mode), Context API, Vietnamese/English |
| Server          | Express 5, Socket.IO 4, Prisma 7 + SQLite (better-sqlite3), Zod                            |
| Shared          | TypeScript (strict), pnpm + Turborepo monorepo                                             |
| Testing         | Vitest, React Testing Library, MSW, Playwright, axe-core                                   |
| Hosting         | Both frontends on Vercel, server on Railway (Docker, persistent volume)                    |

## Design decisions

### Why RTK here and Context there?

The Admin shows the same order in many places at once: several cached list pages, the detail drawer, KPIs, the notification bell. One socket event has to update all of them, consistently, in one pass. RTK Query already owns those caches, so a single listener patches every affected entry per batch and checks `version` in one place ([D-106](docs/DECISIONS.md)).

The customer portal holds far less shared state: the session, the connection, and one chat. Context is enough there, split by how often each value changes, so a reconnect does not re-render pages that only need the session. The access token is not in any Context value, and order data stays in page-level hooks ([D-107, D-117](docs/DECISIONS.md)). A bigger portal would move server data to a query cache instead of adding more Context.

### Why middleware over onCacheEntryAdded?

`onCacheEntryAdded` lets each endpoint open its own subscription. That is neat for one or two endpoints, but here one `order:updated` event must reach every cached page of `getOrders`, the open `getOrder`, and the KPIs.

A single Redux middleware owns the one `RealtimeClient` connection. Incoming events are batched by the client, dispatched once per batch, and a listener patches all affected cache entries in one write. This gives one connection, one batching point, one place for the `version` check, and one place that handles reconnect and resync ([D-053, D-106](docs/DECISIONS.md)).

## Realtime handling

Both apps use the framework-free [`RealtimeClient`](packages/realtime-client/src/realtime-client.ts).

- **Reconnect:** Socket.IO backoff (1 s up to 30 s, with jitter). An expired token triggers one shared refresh. A second consecutive auth failure ends the session; network errors never do ([D-051](docs/DECISIONS.md)).
- **Missed events:** the server stamps every event with an increasing `seq` and keeps a ring buffer. After reconnecting, the client sends `sync:since { lastSeq }`. Live events that arrive meanwhile are held, merged in `seq` order and de-duplicated. If the gap is too large, the server answers `resync` and the app reloads over REST ([D-103, D-052](docs/DECISIONS.md)).
- **Batching:** [`createBatcher`](packages/realtime-client/src/batcher.ts) flushes every 250 ms; chat messages flush immediately. The Admin [`socketMiddleware`](apps/admin/src/socket/socketMiddleware.ts) dispatches one action per batch and [`realtimeListeners`](apps/admin/src/store/realtime/realtimeListeners.ts) patch the caches.
- **Optimistic updates:** status changes apply instantly with a temporary `version + 1`. The ack or a newer server event wins, and a failure rolls back that order only ([D-054](docs/DECISIONS.md)).

<!-- CHỜ: ## Performance (chị viết) -->

## Accessibility

- Every CI run scans the app with [axe-core](https://github.com/dequelabs/axe-core) inside the Playwright E2E suite ([`e2e/tests/a11y.spec.ts`](e2e/tests/a11y.spec.ts)). Any `serious` or `critical` violation of WCAG 2.0/2.1/2.2 A and AA fails the build.
- Scope, each in light and dark theme: Admin sign-in (also with form errors and with buttons hovered), Overview, and Orders (with and without the order drawer); Customer order list, order detail, and the chat widget open.
- The Admin announces new orders and realtime status changes through a polite live region.
- Theme colour pairs, including hover and active states, are checked for 4.5:1 contrast in unit tests for light and dark themes ([D-127, D-134](docs/DECISIONS.md)).
- Automated checks cover names, roles, ARIA and contrast; screen-reader behaviour is still checked by hand.

## Testing

```bash
pnpm test                                  # Vitest in every package (Turborepo)
pnpm test:e2e                              # production builds + Playwright (Chromium)
pnpm turbo run typecheck lint test build   # what CI runs on every pull request
```

- More than 1,700 Vitest tests: unit, component (React Testing Library + MSW) and server integration with a real Socket.IO client.
- Playwright covers the three main flows (status sync across two browsers, two-way chat, offline and recovery), the QA cases and the axe scans.
- Coverage gate: 70% of lines for `realtime-client` and `shared-types`; CI fails below it.
- Each feature or fix pull request records a manual mutation-testing table: code is broken on purpose and the related tests must fail.
- Test plan, acceptance-criteria coverage and mutation results: [docs/TEST-PLAN.md](docs/TEST-PLAN.md).
- Performance and Lighthouse tooling (local only): [scripts/perf/README.md](scripts/perf/README.md).

## Run locally

With Docker only (Compose v2; no Node.js or pnpm needed). The first build of the three images takes a few minutes.

```bash
docker compose up --build
```

Admin: <http://localhost:3000/admin> · Customer portal: <http://localhost:3001> · API: <http://localhost:4000/health>. Sign in with the demo accounts above.

- `JWT_SECRET` is generated on first start and kept in the `shoppulse-data` volume with the database, so no `.env` is needed and sessions survive a restart. `docker compose down -v` removes the data.
- It uses the same ports as `pnpm dev`: stop one before starting the other. `NEXT_PUBLIC_*` values are baked in at build time, so changing a port or URL needs `docker compose build`.
- Tested in CI on amd64 and arm64 ([`compose.yml`](.github/workflows/compose.yml)): build, start, and a smoke test ([`docker/smoke.sh`](docker/smoke.sh)) for the URLs, CORS, cookies, token refresh and the secret ([D-130](docs/DECISIONS.md)).

With Node.js 26 and pnpm 12, see [docs/LOCAL-DEV.md](docs/LOCAL-DEV.md) (in Vietnamese): `pnpm install`, copy the `.env.example` files, `pnpm db:reset`, `pnpm dev`.

```text
apps/
  admin/             Admin dashboard (Next.js, Ant Design, Redux Toolkit)
  customer/          Customer portal (Next.js, MUI, Context API)
  server/            REST + Socket.IO server, Prisma, order simulator
packages/
  realtime-client/   Framework-free Socket.IO client: reconnect, sync, batching
  shared-types/      Zod schemas and event contracts shared by all apps
  config/            Shared TypeScript, ESLint and Prettier config
e2e/                 Playwright tests
scripts/perf/        Local performance tooling
docs/                Spec, decisions, test plan, task briefs
```

Technical decisions are recorded in [docs/DECISIONS.md](docs/DECISIONS.md) (in Vietnamese). Good starting points: D-009 (auth and refresh cookie), D-051 and D-052 (realtime client), D-106 (Redux middleware), D-110 (multi-tab refresh), D-114 (partitioned cookie).

Demo notes:

- The free server sleeps when idle. The first visit then shows **"Máy chủ đang khởi động, tự thử lại…"** (server is waking up) and opens the app automatically within ~30–60 s, without signing you out.
- Data lives in SQLite on a small volume and is seeded automatically on first boot. It may be reset at any time.

## Known limitations

- **Orders table during bursts:** re-renders more than necessary when many events arrive; diagnosed but not yet optimised, with no visible effect on frame rate ([D-138](docs/DECISIONS.md)).
- **Single server instance:** missed-event replay keeps the last 1,000 events in memory. Several instances would need a shared store such as Redis ([D-103](docs/DECISIONS.md)).
- **Safari < 26.2** signs you out on reload: it blocks the cross-site refresh cookie and supports partitioned cookies only from 26.2 ([D-114](docs/DECISIONS.md)).
- **Browsers without Web Locks** can still race when several tabs refresh at the same moment, which ends the session ([D-110](docs/DECISIONS.md)).
- **Contrast** is checked for hover and active states in the Admin only, not yet in the customer portal ([D-134](docs/DECISIONS.md)).

## Built with

<!-- CHỜ: chị chốt câu "Built with" (checklist A). Câu dưới là bản nháp của cố vấn. -->

Built with Claude Code. I wrote the product spec and broke it into tasks; Claude Code agents implemented each task on its own branch and pull request; every plan and PR went through a review step (an AI reviewer plus my own checks), with manual mutation-testing results recorded in each PR.

Spec: [docs/SPEC.md](docs/SPEC.md) · Decisions: [docs/DECISIONS.md](docs/DECISIONS.md) · Test plan: [docs/TEST-PLAN.md](docs/TEST-PLAN.md)
