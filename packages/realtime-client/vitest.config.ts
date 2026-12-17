import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'realtime-client',
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // Type test (*.test-d.ts) chạy bằng tsc trong Vitest; `pnpm typecheck` cũng kiểm lại.
    typecheck: {
      enabled: true,
      include: ['test/**/*.test-d.ts'],
      tsconfig: './tsconfig.json',
    },
  },
});
