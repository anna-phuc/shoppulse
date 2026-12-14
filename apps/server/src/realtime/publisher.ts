import type { ServerEventName, ServerEventPayloads } from '@shoppulse/shared-types';

/**
 * Nơi duy nhất service phát sự kiện realtime (D-101). T04 dùng `noopPublisher`;
 * T05 thay bằng publisher thật (gán seq, ghi event log, emit Socket.IO).
 */
export type Publisher = {
  publish<K extends ServerEventName>(
    event: K,
    rooms: readonly string[],
    payload: ServerEventPayloads[K],
  ): void;
};

export const noopPublisher: Publisher = {
  publish: () => undefined,
};
