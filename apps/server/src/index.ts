import { createServer } from 'node:http';

import { formatEnvErrors, parseEnv } from './config/env.js';
import { serverRootFrom } from './config/paths.js';
import { createPrismaClient } from './db/client.js';
import { resolveSqliteUrl } from './db/sqlite-url.js';
import { createApp } from './app.js';
import { loginRateLimitFor } from './e2e/login-rate-limit.js';

const parsed = parseEnv(process.env);
if (!parsed.ok) {
  console.error(formatEnvErrors(parsed.errors));
  process.exit(1);
}
const { env } = parsed;

// Đường dẫn SQLite tương đối được tính từ apps/server (src/ và dist/ đều nằm ngay dưới).
const serverRoot = serverRootFrom(import.meta.dirname);
const prisma = createPrismaClient(resolveSqliteUrl(env.DATABASE_URL, serverRoot));

if (env.E2E === true) {
  console.warn('E2E endpoints enabled: POST /__e2e/orders (chỉ dùng cho test E2E, D-122)');
}
const { app, attachRealtime, simulator } = createApp({
  prisma,
  env,
  loginRateLimit: loginRateLimitFor(env),
});
const server = createServer(app);
const realtime = attachRealtime(server);

server.listen(env.PORT, () => {
  console.log(`ShopPulse server listening on http://localhost:${env.PORT} (REST + Socket.IO)`);
  simulator.start();
});

function shutdown(signal: string): void {
  console.log(`Nhận ${signal}, đang tắt server…`);
  // Dừng simulator trước (huỷ hẹn giờ, chờ lượt đang ghi DB xong), rồi io.close() ngắt mọi
  // socket, dừng timer realtime và đóng HTTP server.
  simulator
    .stop()
    .then(() => realtime.close())
    .catch((error: unknown) => {
      console.error('Lỗi khi đóng server', error);
    })
    .finally(() => {
      void prisma.$disconnect().finally(() => process.exit(0));
    });
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
