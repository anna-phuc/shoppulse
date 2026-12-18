import { defineConfig } from 'vitest/config';

// `defineConfig` (không phải `defineProject`): `coverage` là tuỳ chọn cấp root. `pnpm test` của package
// chạy file này làm root nên coverage và ngưỡng có hiệu lực; khi chạy qua `projects` ở root repo
// (`pnpm test:projects`) thì Vitest bỏ qua phần coverage của project.
export default defineConfig({
  test: {
    name: 'shared-types',
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Coverage (T20, D-122): `pnpm test` luôn đo; dưới ngưỡng thì lệnh test thất bại.
    coverage: {
      enabled: true,
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/*.test-d.ts'],
      reporter: ['text', 'text-summary', 'json-summary'],
      thresholds: { lines: 70 },
    },
    // Type test (*.test-d.ts) chạy bằng tsc trong Vitest; `pnpm typecheck` cũng kiểm lại.
    typecheck: {
      enabled: true,
      include: ['src/**/*.test-d.ts'],
      tsconfig: './tsconfig.json',
    },
  },
});
