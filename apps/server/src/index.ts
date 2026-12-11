import { APP_NAME } from '@shoppulse/shared-types';

import { createApp } from './app.js';

const DEFAULT_PORT = 4000;

function readPort(value: string | undefined): number {
  const port = Number(value);
  return Number.isInteger(port) && port > 0 ? port : DEFAULT_PORT;
}

const port = readPort(process.env.PORT);

createApp().listen(port, () => {
  console.log(`${APP_NAME} server listening on http://localhost:${port}`);
});
