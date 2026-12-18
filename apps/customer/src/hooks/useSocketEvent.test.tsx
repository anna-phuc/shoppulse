import type { ServerEnvelope, ServerEventName, ServerEventPayloads } from '@shoppulse/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { onlyFakeClient } from '@/test/FakeRealtimeClient';
import { emitResync, emitServerEvent, makeOrder, renderSignedIn } from '@/test/orders';

import { useResyncRequired, useSocketEvent } from './useSocketEvent';

type OrderHandler = (envelope: ServerEnvelope<ServerEventPayloads['order:updated']>) => void;

function Listener({
  event = 'order:updated',
  handler,
}: {
  event?: Extract<ServerEventName, 'order:updated' | 'order:created'>;
  handler: OrderHandler;
}) {
  useSocketEvent(event, handler);
  return null;
}

function ResyncListener({ handler }: { handler: () => void }) {
  useResyncRequired(handler);
  return null;
}

describe('useSocketEvent', () => {
  it('đổi handler không đăng ký lại; sự kiện tới handler mới nhất', async () => {
    const first = vi.fn<OrderHandler>();
    const second = vi.fn<OrderHandler>();
    const view = await renderSignedIn(<Listener handler={first} />);
    const client = onlyFakeClient();
    expect(client.listenerCount('order:updated')).toBe(1);
    const on = vi.spyOn(client, 'on');

    view.rerender(<Listener handler={second} />);
    const order = makeOrder(1, { status: 'confirmed', version: 2 });
    emitServerEvent('order:updated', order);

    expect(on).not.toHaveBeenCalled();
    expect(client.listenerCount('order:updated')).toBe(1);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(second.mock.calls[0]?.[0].payload).toEqual(order);
  });

  it('unmount → huỷ đăng ký, không nhận sự kiện nữa', async () => {
    const handler = vi.fn<OrderHandler>();
    const view = await renderSignedIn(<Listener handler={handler} />);
    const client = onlyFakeClient();
    expect(client.listenerCount('order:updated')).toBe(1);

    view.rerender(<></>);
    expect(client.listenerCount('order:updated')).toBe(0);
    emitServerEvent('order:updated', makeOrder(1, { version: 2 }));
    expect(handler).not.toHaveBeenCalled();
  });

  it('đổi tên sự kiện → huỷ đăng ký cũ, đăng ký mới', async () => {
    const handler = vi.fn<OrderHandler>();
    const view = await renderSignedIn(<Listener event="order:updated" handler={handler} />);
    const client = onlyFakeClient();

    view.rerender(<Listener event="order:created" handler={handler} />);
    expect(client.listenerCount('order:updated')).toBe(0);
    expect(client.listenerCount('order:created')).toBe(1);
  });
});

describe('useResyncRequired', () => {
  it('gọi handler mới nhất khi resync; unmount thì thôi nhận', async () => {
    const first = vi.fn<() => void>();
    const second = vi.fn<() => void>();
    const view = await renderSignedIn(<ResyncListener handler={first} />);

    view.rerender(<ResyncListener handler={second} />);
    emitResync();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);

    view.rerender(<></>);
    emitResync();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
