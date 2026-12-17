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
