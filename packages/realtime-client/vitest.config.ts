import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'realtime-client',
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
