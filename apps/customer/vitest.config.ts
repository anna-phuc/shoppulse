import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'customer',
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
