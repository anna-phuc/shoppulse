import path from 'node:path';

export const SERVER_ROOT = path.resolve(import.meta.dirname, '..');
/** Mọi DB test nằm ở đây (gitignore), bên trong apps/server. */
export const TEST_TMP_DIR = path.join(SERVER_ROOT, 'test', '.tmp');
/** DB mẫu: đã migrate + seed một lần trong global setup; mỗi file test chép ra bản riêng. */
export const TEMPLATE_DB = path.join(TEST_TMP_DIR, 'template.db');
/** `now` cố định cho seed của DB mẫu. */
export const TEMPLATE_SEED_NOW = new Date('2026-12-01T05:00:00.000Z');
