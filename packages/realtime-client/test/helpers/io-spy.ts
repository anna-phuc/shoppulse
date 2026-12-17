import { io, type ManagerOptions, type Socket, type SocketOptions } from 'socket.io-client';

export type IoOptions = Partial<ManagerOptions & SocketOptions>;
export type IoCall = { uri: string | undefined; opts: IoOptions | undefined };

/** `ioFactory` bọc `io` thật, ghi lại tham số của mỗi lần gọi. */
export function createIoSpy(): { factory: typeof io; calls: IoCall[] } {
  const calls: IoCall[] = [];
  function factory(uriOrOpts?: string | IoOptions, opts?: IoOptions): Socket {
    if (typeof uriOrOpts === 'string') {
      calls.push({ uri: uriOrOpts, opts });
      return io(uriOrOpts, opts);
    }
    calls.push({ uri: undefined, opts: uriOrOpts });
    return io(uriOrOpts);
  }
  return { factory, calls };
}
