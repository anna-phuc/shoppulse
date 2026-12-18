import type { OrderGroup } from '@shoppulse/shared-types';
import { waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { server } from '@/test/msw';
import { makeOrder, renderSignedIn, serveMyOrders } from '@/test/orders';

import { useMyOrders } from './useMyOrders';

type Frame = { group: OrderGroup; status: string; ids: string[] };

/** Ghi lại kết quả của hook ở **mọi** lần render, kể cả lần render trước khi effect kịp chạy. */
function Probe({ group, frames }: { group: OrderGroup; frames: Frame[] }) {
  const view = useMyOrders(group);
  frames.push({ group, status: view.status, ids: view.items.map((item) => item.order.id) });
  return null;
}

describe('useMyOrders', () => {
  it('đổi nhóm: không render nào trả đơn của nhóm cũ dưới nhóm mới', async () => {
    server.use(
      serveMyOrders({
        processing: [makeOrder(2), makeOrder(1)],
        delivered: [makeOrder(9, { status: 'delivered' })],
      }),
    );
    const frames: Frame[] = [];
    const view = await renderSignedIn(<Probe group="processing" frames={frames} />);
    await waitFor(() => {
      expect(frames.at(-1)).toEqual({ group: 'processing', status: 'ready', ids: ['o_2', 'o_1'] });
    });

    view.rerender(<Probe group="delivered" frames={frames} />);
    await waitFor(() => {
      expect(frames.at(-1)).toEqual({ group: 'delivered', status: 'ready', ids: ['o_9'] });
    });
    const deliveredFrames = frames.filter((frame) => frame.group === 'delivered');
    expect(deliveredFrames[0]).toEqual({ group: 'delivered', status: 'loading', ids: [] });
    expect(deliveredFrames.flatMap((frame) => frame.ids)).not.toContain('o_1');
  });
});
