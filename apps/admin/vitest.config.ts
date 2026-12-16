import { fileURLToPath } from 'node:url';

import { defineProject } from 'vitest/config';

export default defineProject({
  // tsconfig của Next để `jsx: preserve` (Next tự biên dịch); test cần runtime JSX tự động.
  oxc: { jsx: { runtime: 'automatic' } },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    name: 'admin',
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
    // Test UI gõ phím qua user-event vào form AntD trong jsdom: ~1–1,5 s/test, nhưng khi nhiều file
    // chạy song song có lần chạm 5 s mặc định. Timeout chỉ chặn treo, không đo hiệu năng.
    testTimeout: 15_000,
  },
});
