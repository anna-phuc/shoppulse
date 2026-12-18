# ShopPulse

A real-time sales dashboard: orders, KPIs, inventory and chat stream live over Socket.IO, with automatic reconnect and replay of missed events.

<!-- Demo GIF (docs/demo.gif) will be added here after deployment. -->

**Live demo (Admin): <https://shoppulseanna.vercel.app/admin>**
Demo account: `admin@shoppulse.dev` / `Admin@12345`, or click **"Dùng tài khoản demo"** (Use demo account) on the sign-in page.

## Try it in 1 minute

The Admin UI is in Vietnamese; button labels are quoted as they appear.

1. **"Đơn hàng"** (Orders): change an order's status. The list and the **"Tổng quan"** (Overview) KPIs update instantly. Open a second tab and watch it follow.
2. **"Cài đặt"** (Settings) → **Simulator**: switch to **Burst** (50 events/s for 30 s) and watch orders pour in.
3. **"Cài đặt"** → **"Giả lập mất mạng 10 giây"** (simulate offline for 10 s). Orders created while offline are replayed when the connection comes back (`sync:since`).

## Tech stack

- **Admin:** Next.js 16 (App Router), Ant Design 6, Redux Toolkit + RTK Query
- **Server:** Express 5, Socket.IO 4, Prisma 7 + SQLite (better-sqlite3), Zod
- **Shared:** TypeScript (strict), pnpm + Turborepo monorepo, Vitest, GitHub Actions
- **Hosting:** Admin on Vercel, server on Railway (Docker)
- **Customer portal: coming soon**

## Demo notes

- The free server sleeps when idle. The first visit then shows **"Máy chủ đang khởi động, tự thử lại…"** (server is waking up) and opens the app automatically within ~30–60 s, without signing you out.
- Data lives in SQLite on a small volume and is seeded automatically on first boot. It may be reset at any time.
- Safari < 26.2: refreshing the page signs you out (the refresh cookie is a partitioned cross-site cookie).

## Accessibility

- Every CI run scans the app with [axe-core](https://github.com/dequelabs/axe-core) inside the Playwright E2E suite ([`e2e/tests/a11y.spec.ts`](e2e/tests/a11y.spec.ts)). Any `serious` or `critical` violation of WCAG 2.0/2.1/2.2 A and AA fails the build.
- Scope, each in light and dark theme: Admin sign-in, Overview, and Orders with the order drawer open; Customer order list, order detail, and the chat widget open.
- Automated checks cover names, roles, ARIA and contrast; screen-reader behaviour is still checked by hand.
- Performance and Lighthouse tooling (local only): [scripts/perf/README.md](scripts/perf/README.md).

## Built with

Built with Claude Code. I wrote the product spec and broke it into tasks; Claude Code agents implemented each task on its own branch and pull request; every plan and PR went through a review step (an AI reviewer plus my own checks), with manual mutation-testing results recorded in each PR.

Spec: [docs/SPEC.md](docs/SPEC.md) · Decisions: [docs/DECISIONS.md](docs/DECISIONS.md) · Run locally: [docs/LOCAL-DEV.md](docs/LOCAL-DEV.md)
