import { formatEnvErrors, parseEnv } from './config/env.js';
import { serverRootFrom } from './config/paths.js';
import { createPrismaClient } from './db/client.js';
import { resolveSqliteUrl } from './db/sqlite-url.js';
import { createApp } from './app.js';

const parsed = parseEnv(process.env);
if (!parsed.ok) {
  console.error(formatEnvErrors(parsed.errors));
  process.exit(1);
}
const { env } = parsed;

// Đường dẫn SQLite tương đối được tính từ apps/server (src/ và dist/ đều nằm ngay dưới).
const serverRoot = serverRootFrom(import.meta.dirname);
const prisma = createPrismaClient(resolveSqliteUrl(env.DATABASE_URL, serverRoot));

const server = createApp({ prisma, env }).listen(env.PORT, () => {
  console.log(`ShopPulse server listening on http://localhost:${env.PORT}`);
});

function shutdown(signal: string): void {
  console.log(`Nhận ${signal}, đang tắt server…`);
  server.close(() => {
    void prisma.$disconnect().finally(() => process.exit(0));
  });
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
