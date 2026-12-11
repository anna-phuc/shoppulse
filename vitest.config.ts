import { defineConfig } from 'vitest/config';

// `pnpm vitest` ở root chạy test của mọi app/package cùng lúc.
// `pnpm test` (turbo) chạy riêng từng package để tận dụng cache.
export default defineConfig({
  test: {
    projects: ['apps/*', 'packages/*'],
  },
});
