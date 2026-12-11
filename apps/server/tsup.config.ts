import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node26',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  // Package nội bộ export source TS (D-002) nên phải bundle vào dist,
  // để `node dist/index.js` chạy được mà không cần build package riêng.
  noExternal: [/^@shoppulse\//],
});
