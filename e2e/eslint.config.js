import { base } from '@shoppulse/config/eslint';
import { defineConfig } from 'eslint/config';

// Config chung chỉ bật rule type-aware cho src/. Package E2E không có src/: mở rộng khối đó sang
// support/ và tests/ (như server mở rộng sang test/), không thêm dependency.
const SRC_TS = 'src/**/*.{ts,tsx,mts,cts}';
const TYPED_TS = ['{support,tests}/**/*.{ts,tsx,mts,cts}'];

export default defineConfig(
  { ignores: ['test-results/**', 'playwright-report/**'] },
  base.map((config) =>
    config.files?.length === 1 && config.files[0] === SRC_TS
      ? { ...config, files: TYPED_TS }
      : config,
  ),
);
