import { defineConfig } from 'tsup';

export default defineConfig({
  // `seed-if-empty`: bước khởi động production (D-115), chạy trước `index`.
  entry: { index: 'src/index.ts', 'seed-if-empty': 'scripts/seed-if-empty.ts' },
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
