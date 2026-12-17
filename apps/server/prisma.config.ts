import { existsSync } from 'node:fs';
import path from 'node:path';

import { defineConfig } from 'prisma/config';

import { DEFAULT_DATABASE_URL, resolveSqliteUrl } from './src/db/sqlite-url';

const serverRoot = import.meta.dirname;

// Prisma 7 không tự đọc .env. Biến đã có trong môi trường được giữ nguyên.
const envFile = path.join(serverRoot, '.env');
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx scripts/seed.ts',
  },
  datasource: {
    url: resolveSqliteUrl(process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL, serverRoot),
  },
});
