import { syncSinceSchema } from '@shoppulse/shared-types';

import type { Logger } from '../../lib/logger.js';
import type { EventLog } from '../event-log.js';
import type { TypedSocket } from '../io.js';
import { withAck } from './ack.js';

/** `sync:since`: chỉ sự kiện thuộc room socket đang ở (D-032). */
export function registerSyncHandlers(
  socket: TypedSocket,
  deps: { eventLog: EventLog; logger: Logger },
) {
  socket.on(
    'sync:since',
    withAck('sync:since', syncSinceSchema, deps.logger, (input) =>
      Promise.resolve(deps.eventLog.since(input.lastSeq, socket.rooms)),
    ),
  );
}
