import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { conversationEndpoint } from '@/components/chat/chat.test-utils';
import { useChatState } from '@/contexts/ChatContext';
import { LOCALE_STORAGE_KEY } from '@/i18n/localeStore';
import { onlyFakeClient } from '@/test/FakeRealtimeClient';
import { api, server } from '@/test/msw';
import { makeConversation } from '@/test/msw/factories';
import { setLocation } from '@/test/navigation';
import {
  emitResync,
  emitServerEvent,
  makeOrder,
  makeOrderDetail,
  nextVersion,
  renderSignedIn,
} from '@/test/orders';
import { createRequestCounter } from '@/test/requestWaiter';

import { OrderDetailScreen } from './OrderDetailScreen';

function ChatProbe() {
  const { open, draft } = useChatState();
  return <output data-testid="chat">{`${String(open)}|${draft}`}</output>;
}

const detail = makeOrderDetail(1024, { status: 'pending', version: 1 });

function serveDetail(order = detail) {
  return http.get(api(`/orders/${order.id}`), () => HttpResponse.json(order));
}

const pulsingSteps = () =>
  [...document.querySelectorAll('[data-pulse]')].map((el) => el.getAttribute('data-step'));

async function showDetail(order = detail) {
  setLocation(`/orders/${order.id}`);
  server.use(serveDetail(order));
  await renderSignedIn(
    <>
      <OrderDetailScreen id={order.id} />
      <ChatProbe />
    </>,
  );
  await screen.findByRole('heading', { name: `Đơn #${order.code}` });
}

describe('OrderDetailScreen', () => {
  it('order:updated của đơn → Stepper sang bước mới, bước đó có hiệu ứng; tải đầu không có', async () => {
    await showDetail();
    expect(pulsingSteps()).toEqual([]);
    expect(document.querySelector('[data-step="pending"] .Mui-active')).not.toBeNull();

    emitServerEvent('order:updated', nextVersion(detail, 'confirmed'));
    expect(pulsingSteps()).toEqual(['confirmed']);
    expect(screen.getAllByText('Đã xác nhận').length).toBeGreaterThan(0);

    emitServerEvent('order:updated', nextVersion(makeOrder(55, { version: 1 }), 'cancelled'));
    expect(document.querySelector('[data-step="cancelled"]')).toBeNull();
  });

  it('đơn bị huỷ qua realtime → bước lỗi "Đã huỷ"', async () => {
    await showDetail();
    emitServerEvent('order:updated', nextVersion(detail, 'cancelled'));
    expect(document.querySelector('[data-step="cancelled"] .Mui-error')).not.toBeNull();
    expect(pulsingSteps()).toEqual(['cancelled']);
  });

  it('resync → tải lại, cập nhật nhưng không chạy hiệu ứng', async () => {
    const requests = createRequestCounter();
    setLocation(`/orders/${detail.id}`);
    server.use(
      http.get(api(`/orders/${detail.id}`), () => {
        requests.hit();
        return HttpResponse.json(requests.count === 1 ? detail : nextVersion(detail, 'packing'));
      }),
    );
    await renderSignedIn(<OrderDetailScreen id={detail.id} />);
    await screen.findByRole('heading', { name: 'Đơn #SP1024' });

    emitResync();
    await requests.until(2);
    expect(await screen.findByText('Đang đóng gói')).toBeTruthy();
    expect(pulsingSteps()).toEqual([]);
  });

  it('sản phẩm, tổng tiền; "Hỏi shop về đơn này" mở chat với nháp mã đơn', async () => {
    await showDetail();
    expect(screen.getByText('Áo thun')).toBeTruthy();
    expect(screen.getByText(/2 × 150\.000/)).toBeTruthy();
    expect(screen.getByText(/420\.000/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Hỏi shop về đơn này' }));
    expect(screen.getByTestId('chat').textContent).toBe('true|Đơn SP1024: ');
  });

  it('tiếng Anh: nút và nháp chat theo ngôn ngữ', async () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'en');
    setLocation(`/orders/${detail.id}`);
    server.use(serveDetail());
    await renderSignedIn(
      <>
        <OrderDetailScreen id={detail.id} />
        <ChatProbe />
      </>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Ask the shop about this order' }));
    expect(screen.getByTestId('chat').textContent).toBe('true|Order SP1024: ');
  });

  it('404 → "Không tìm thấy đơn hàng này" + về danh sách', async () => {
    setLocation('/orders/o_x');
    server.use(
      http.get(api('/orders/o_x'), () =>
        HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'x' } }, { status: 404 }),
      ),
    );
    await renderSignedIn(<OrderDetailScreen id="o_x" />);
    expect(await screen.findByText('Không tìm thấy đơn hàng này.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Về danh sách đơn' }).getAttribute('href')).toBe(
      '/orders',
    );
  });

  it('lỗi máy chủ → lỗi chung + Thử lại', async () => {
    const requests = createRequestCounter();
    setLocation(`/orders/${detail.id}`);
    server.use(
      http.get(api(`/orders/${detail.id}`), () => {
        requests.hit();
        return requests.count === 1
          ? HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 })
          : HttpResponse.json(detail);
      }),
    );
    await renderSignedIn(<OrderDetailScreen id={detail.id} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByRole('heading', { name: 'Đơn #SP1024' })).toBeTruthy();
  });
});

describe('OrderDetailScreen: tải lại khi socket nối lại (D-123)', () => {
  const reconnect = () => {
    act(() => {
      onlyFakeClient().emitStatus('reconnecting', 1);
      onlyFakeClient().emitStatus('connected');
    });
  };

  function ConversationProbe() {
    return <output data-testid="conversation">{useChatState().conversationStatus}</output>;
  }

  it('lần tải đầu 503 → socket connected → request thứ 2, đơn hiện, không bấm Thử lại', async () => {
    const requests = createRequestCounter();
    setLocation(`/orders/${detail.id}`);
    server.use(
      http.get(api(`/orders/${detail.id}`), () => {
        requests.hit();
        return requests.count === 1
          ? HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 503 })
          : HttpResponse.json(detail);
      }),
    );
    await renderSignedIn(<OrderDetailScreen id={detail.id} />);
    expect(await screen.findByRole('button', { name: 'Thử lại' })).toBeTruthy();

    reconnect();
    await requests.until(2);
    expect(await screen.findByRole('heading', { name: 'Đơn #SP1024' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();
  });

  it('404 → nối lại không tải lại (không có đơn này là kết quả, không phải lỗi); sentinel: hội thoại lỗi lần đầu', async () => {
    const requests = createRequestCounter();
    const conv = conversationEndpoint();
    conv.set(() =>
      conv.counter.count === 1
        ? HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 503 })
        : HttpResponse.json(makeConversation()),
    );
    setLocation('/orders/o_x');
    server.use(
      conv.handler,
      http.get(api('/orders/o_x'), () => {
        requests.hit();
        return HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'x' } }, { status: 404 });
      }),
    );
    await renderSignedIn(
      <>
        <OrderDetailScreen id="o_x" />
        <ConversationProbe />
      </>,
    );
    expect(await screen.findByText('Không tìm thấy đơn hàng này.')).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByTestId('conversation').textContent).toBe('error');
    });

    reconnect();
    await conv.counter.until(2);
    await waitFor(() => {
      expect(screen.getByTestId('conversation').textContent).toBe('ready');
    });
    expect(requests.count).toBe(1);
    expect(screen.getByText('Không tìm thấy đơn hàng này.')).toBeTruthy();
  });
});
