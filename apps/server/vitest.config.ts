import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'server',
    environment: 'node',
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    globalSetup: ['./test/global-setup.ts'],
    // bcrypt cost 10 + seed 200 đơn: rộng hơn mặc định 5s cho máy CI chậm.
    testTimeout: 15_000,
    hookTimeout: 30_000,
  },
});
