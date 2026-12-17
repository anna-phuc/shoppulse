import { fileURLToPath } from 'node:url';

import { defineProject } from 'vitest/config';

export default defineProject({
  // tsconfig của Next để `jsx: preserve` (Next tự biên dịch); test cần runtime JSX tự động.
  oxc: { jsx: { runtime: 'automatic' } },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    name: 'customer',
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
    // Form MUI gõ phím qua user-event trong jsdom chậm khi nhiều file chạy song song. Timeout chỉ chặn
    // treo, không đo hiệu năng.
    testTimeout: 15_000,
  },
});
