import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'shared-types',
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Type test (*.test-d.ts) chạy bằng tsc trong Vitest; `pnpm typecheck` cũng kiểm lại.
    typecheck: {
      enabled: true,
      include: ['src/**/*.test-d.ts'],
      tsconfig: './tsconfig.json',
    },
  },
});
