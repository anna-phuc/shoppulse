import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import type { ConnectionStatus } from '@shoppulse/realtime-client';
import { act, render, screen } from '@testing-library/react';
import { HttpResponse } from 'msw';
import type { ReactElement } from 'react';
import { Provider } from 'react-redux';
import { describe, expect, it } from 'vitest';

import {
  errorBody,
  detailOf,
  makeOrder,
  mockOrdersApi,
  page,
} from '@/features/orders/orders.fixtures';
import { ordersApi, useGetOrderQuery } from '@/features/orders/ordersApi';
import { OrdersPage } from '@/features/orders/OrdersPage';
import { api } from '@/services/api';
import { statusChanged } from '@/socket/socketActions';
import { makeStore, type AppStore } from '@/store';
import { deferred } from '@/test/msw';
import { startHistory } from '@/test/navigation';
import { authenticated } from '@/test/render';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { RELOADERS } from './reloadOnReconnect';

const existing = makeOrder({ id: 'o_old', code: 'SP1001' });
const sentinelOrder = makeOrder({ id: 'o_sentinel', code: 'SP7777' });

const unavailable = () => errorBody('INTERNAL', 'Máy chủ đang khởi động', 503);
const listError = () => screen.queryByText('Không tải được danh sách đơn.');

/** Query thứ hai trong cùng store: lỗi lần đầu, dùng làm sentinel "listener đã chạy lượt này". */
function SentinelOrder() {
  const { data, isError } = useGetOrderQuery(sentinelOrder.id);
  if (data) return <p>sentinel: {data.code}</p>;
  return <p>{isError ? 'sentinel: lỗi' : 'sentinel: đang tải'}</p>;
}

function tree(store: AppStore, ui: ReactElement) {
  return (
    <Provider store={store}>
      <ThemeProvider>{ui}</ThemeProvider>
    </Provider>
  );
}

function setup() {
  startHistory(['/admin', '/admin/orders']);
  const store = makeStore({ auth: authenticated() });
  const status = (...steps: ConnectionStatus[]) => {
    act(() => {
      for (const step of steps) store.dispatch(statusChanged({ status: step, attempt: 0 }));
    });
  };
  /** Request đang bay của endpoint danh sách đơn (pending đặt đồng bộ lúc `initiate`). */
  const runningLists = () =>
    store
      .dispatch(ordersApi.util.getRunningQueriesThunk())
      .filter((query) => query.arg !== sentinelOrder.id);
  const runningSentinels = () =>
    store
      .dispatch(ordersApi.util.getRunningQueriesThunk())
      .filter((query) => query.arg === sentinelOrder.id);
  return { store, status, runningLists, runningSentinels };
}

describe('D-123: lần tải đầu lỗi → socket connected → tự tải lại', () => {
  it('503 ở lần tải đầu, lần nối đầu của phiên (connecting → connected) → request thứ 2, bảng hiện, không bấm Thử lại', async () => {
    const second = deferred();
    let n = 0;
    const calls = mockOrdersApi({
      list: () => {
        n += 1;
        if (n === 1) return unavailable();
        second.resolve();
        return page([existing]);
      },
    });
    const { store, status } = setup();
    render(tree(store, <OrdersPage />));
    expect(await screen.findByText('Không tải được danh sách đơn.')).toBeTruthy();

    status('connecting', 'connected');
    await second.promise;
    expect(await screen.findByText('SP1001')).toBeTruthy();
    expect(listError()).toBeNull();
    expect(calls.list).toHaveLength(2);
  });

  it('lỗi mạng khi offline → reconnecting → connected → request thứ 2, bảng hiện', async () => {
    const second = deferred();
    let n = 0;
    const calls = mockOrdersApi({
      list: () => {
        n += 1;
        if (n === 1) return HttpResponse.error();
        second.resolve();
        return page([existing]);
      },
    });
    const { store, status } = setup();
    status('connecting', 'connected');
    render(tree(store, <OrdersPage />));
    status('offline');
    expect(await screen.findByText('Không tải được danh sách đơn.')).toBeTruthy();

    status('reconnecting', 'connected');
    await second.promise;
    expect(await screen.findByText('SP1001')).toBeTruthy();
    expect(calls.list).toHaveLength(2);
  });

  it('danh sách đã có dữ liệu → nối lại không gửi request thừa (sentinel: query khác lỗi lần đầu được tải lại)', async () => {
    const sentinelRetried = deferred();
    let detailCalls = 0;
    const calls = mockOrdersApi({
      list: () => page([existing]),
      detail: () => {
        detailCalls += 1;
        if (detailCalls === 1) return unavailable();
        sentinelRetried.resolve();
        return detailOf(sentinelOrder);
      },
    });
    const { store, status, runningLists, runningSentinels } = setup();
    status('connecting', 'connected');
    render(
      tree(
        store,
        <>
          <OrdersPage />
          <SentinelOrder />
        </>,
      ),
    );
    expect(await screen.findByText('SP1001')).toBeTruthy();
    expect(await screen.findByText('sentinel: lỗi')).toBeTruthy();

    status('reconnecting', 'connected');
    // Listener chạy đồng bộ trong dispatch: sentinel đã có request đang bay, danh sách thì không.
    expect(runningSentinels()).toHaveLength(1);
    expect(runningLists()).toHaveLength(0);
    await sentinelRetried.promise;
    expect(await screen.findByText('sentinel: SP7777')).toBeTruthy();
    expect(calls.list).toHaveLength(1);
    expect(screen.getByText('SP1001')).toBeTruthy();
  });

  it('entry lỗi nhưng không còn ai xem (đã rời trang) → không tải lại', async () => {
    const sentinelRetried = deferred();
    let detailCalls = 0;
    const calls = mockOrdersApi({
      list: () => unavailable(),
      detail: () => {
        detailCalls += 1;
        if (detailCalls === 1) return unavailable();
        sentinelRetried.resolve();
        return detailOf(sentinelOrder);
      },
    });
    const { store, status, runningLists, runningSentinels } = setup();
    const view = render(
      tree(
        store,
        <>
          <OrdersPage />
          <SentinelOrder />
        </>,
      ),
    );
    expect(await screen.findByText('Không tải được danh sách đơn.')).toBeTruthy();
    expect(await screen.findByText('sentinel: lỗi')).toBeTruthy();
    // Giữ vị trí của sentinel trong cây: nó không mount lại (mount lại sẽ tự tải lại entry lỗi, che mất
    // listener). Chỉ trang Orders rời đi.
    view.rerender(
      tree(
        store,
        <>
          {null}
          <SentinelOrder />
        </>,
      ),
    );
    expect(listError()).toBeNull();
    expect(screen.getByText('sentinel: lỗi')).toBeTruthy();
    expect(runningSentinels()).toHaveLength(0);
    expect(detailCalls).toBe(1);

    status('connecting', 'connected');
    expect(runningSentinels()).toHaveLength(1);
    expect(runningLists()).toHaveLength(0);
    await sentinelRetried.promise;
    expect(await screen.findByText('sentinel: SP7777')).toBeTruthy();
    expect(calls.list).toHaveLength(1);
  });

  it('chỉ một lần mỗi lần chuyển sang connected: tải lại lỗi tiếp thì không tự bắn lại khi vẫn connected', async () => {
    const reloaded = deferred();
    const reloadedAgain = deferred();
    const calls = mockOrdersApi({
      list: () => {
        if (calls.list.length === 2) reloaded.resolve();
        if (calls.list.length === 3) reloadedAgain.resolve();
        return unavailable();
      },
    });
    const { store, status, runningLists } = setup();
    render(tree(store, <OrdersPage />));
    expect(await screen.findByText('Không tải được danh sách đơn.')).toBeTruthy();

    status('connecting', 'connected');
    expect(runningLists()).toHaveLength(1);
    await reloaded.promise;
    expect(await screen.findByText('Không tải được danh sách đơn.')).toBeTruthy();

    // Vẫn `connected` (client báo lại, ví dụ chỉ `attempt` đổi): không phải lần nối mới.
    status('connected');
    expect(runningLists()).toHaveLength(0);
    expect(calls.list).toHaveLength(2);

    // Lần nối sau thì tải lại một lần nữa.
    status('reconnecting', 'connected');
    expect(runningLists()).toHaveLength(1);
    await reloadedAgain.promise;
    expect(await screen.findByText('Không tải được danh sách đơn.')).toBeTruthy();
    expect(calls.list).toHaveLength(3);
  });

  it('bảng tải lại có đủ mọi endpoint query của Admin', async () => {
    // Nạp mọi file có `injectEndpoints` trong `src` (không chỉ những file store đang import), để endpoint
    // mới ở file mới cũng có mặt trong `api.endpoints` lúc chạy.
    const testPath = expect.getState().testPath;
    if (!testPath) throw new Error('Không biết đường dẫn file test');
    const src = path.resolve(path.dirname(testPath), '../..');
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(
      (file) =>
        /\.tsx?$/.test(file) &&
        !/\.test\.tsx?$/.test(file) &&
        readFileSync(path.join(src, file), 'utf8').includes('.injectEndpoints('),
    );
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) await import(/* @vite-ignore */ path.join(src, file));
    const queries = Object.entries(api.endpoints)
      .filter(
        ([, endpoint]) =>
          typeof endpoint === 'object' &&
          endpoint !== null &&
          ('useQuery' in endpoint || 'useInfiniteQuery' in endpoint),
      )
      .map(([name]) => name)
      .sort();
    expect(queries.length).toBeGreaterThan(0);
    expect(Object.keys(RELOADERS).sort()).toEqual(queries);
  });
});
