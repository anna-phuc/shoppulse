import { defineProject } from 'vitest/config';

// Chỉ test logic thuần của công cụ đo (thống kê, bundle, tóm tắt Lighthouse, tham số). Bản thân phép
// đo không phải điều kiện pass/fail ổn định nên không có test tự động (TEST-PLAN, D-124).
export default defineProject({
  test: {
    name: 'perf',
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
