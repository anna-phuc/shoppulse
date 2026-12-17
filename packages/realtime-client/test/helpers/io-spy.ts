import { io, type ManagerOptions, type Socket, type SocketOptions } from 'socket.io-client';

export type IoOptions = Partial<ManagerOptions & SocketOptions>;
export type IoCall = { uri: string | undefined; opts: IoOptions | undefined };

/**
 * `ioFactory` bọc `io` thật, ghi lại tham số của mỗi lần gọi và socket được tạo ra. Test dùng
 * `sockets` để nghe sự kiện phía client (ví dụ `connect_error`); client đã gắn handler của nó
 * trong constructor, nên handler của test luôn chạy SAU handler của client.
 */
export function createIoSpy(): { factory: typeof io; calls: IoCall[]; sockets: Socket[] } {
  const calls: IoCall[] = [];
  const sockets: Socket[] = [];
  function factory(uriOrOpts?: string | IoOptions, opts?: IoOptions): Socket {
    let socket: Socket;
    if (typeof uriOrOpts === 'string') {
      calls.push({ uri: uriOrOpts, opts });
      socket = io(uriOrOpts, opts);
    } else {
      calls.push({ uri: undefined, opts: uriOrOpts });
      socket = io(uriOrOpts);
    }
    sockets.push(socket);
    return socket;
  }
  return { factory, calls, sockets };
}

/**
 * Giả lập máy vừa thức dậy: ping của engine đã quá hạn nhưng timer ping timeout chưa kịp chạy, nên
 * `socket.connected` vẫn `true`. Lần `emit` kế tiếp, Socket.IO 4.8.4 (`_hasPingExpired()` của
 * engine.io-client 6.6.9) thấy quá hạn → đưa tin vào `socket.sendBuffer` thay vì gửi, rồi đóng
 * engine với lý do `ping timeout` ở tick sau (D-050, giới hạn đã biết).
 *
 * `_pingTimeoutTime` là trường nội bộ: nếu bản sau đổi tên, hàm ném lỗi thay vì để test xanh oan.
 */
export function expirePing(socket: Socket): void {
  const engine: unknown = socket.io.engine;
  if (
    typeof engine !== 'object' ||
    engine === null ||
    !('_pingTimeoutTime' in engine) ||
    typeof engine._pingTimeoutTime !== 'number'
  ) {
    throw new Error('engine.io-client không còn trường _pingTimeoutTime: xem lại expirePing()');
  }
  engine._pingTimeoutTime = 1;
}
