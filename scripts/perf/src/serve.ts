/**
 * Dựng môi trường đo để đo tay (Lighthouse trong DevTools, FPS): server 4400 (simulator `paused`,
 * DB `perf.db` seed lại), Admin 3400, Customer 3401. Ctrl+C để tắt.
 *
 *   node src/serve.ts
 */
import { ADMIN_URL, CUSTOMER_URL, SERVER_URL, startPerfEnv } from './lib/env.ts';
import { readBuildMarker } from './lib/machine.ts';

const marker = readBuildMarker();
const env = await startPerfEnv();
console.log(`[perf] Server   ${SERVER_URL} (simulator paused, DB perf.db vừa seed lại)`);
console.log(`[perf] Admin    ${ADMIN_URL}/admin/login`);
console.log(`[perf] Customer ${CUSTOMER_URL}/login`);
console.log(
  `[perf] Bản build: ${marker ? `${marker.profile ? 'có --profile' : 'giống deploy'}, ${marker.builtAt}, ${marker.gitHead}` : 'không rõ (chưa chạy build của @shoppulse/perf)'}`,
);
console.log('[perf] Ctrl+C để tắt.');
// Giữ tiến trình sống tới khi Ctrl+C (startPerfEnv tự tắt các tiến trình con khi nhận SIGINT).
await new Promise<never>(() => undefined);
await env.stop();
