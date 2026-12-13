import { base } from '@shoppulse/config/eslint';
import { defineConfig } from 'eslint/config';

// Config chung chỉ bật rule type-aware cho src/. Ở server, test, seed và script cũng
// chạy rule type-aware: mở rộng `files` của đúng các khối đó, không thêm dependency.
const SRC_TS = 'src/**/*.{ts,tsx,mts,cts}';
const TYPED_TS = ['{src,test,prisma,scripts}/**/*.{ts,tsx,mts,cts}'];

export default defineConfig(
  { ignores: ['generated/**', 'test/.tmp/**'] },
  base.map((config) =>
    config.files?.length === 1 && config.files[0] === SRC_TS
      ? { ...config, files: TYPED_TS }
      : config,
  ),
);
