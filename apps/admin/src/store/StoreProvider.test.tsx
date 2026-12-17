import { waitFor } from '@testing-library/react';
import {
  act,
  lazy,
  Suspense,
  useEffect,
  useState,
  type ComponentType,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { prerender } from 'react-dom/static';
import { afterEach, describe, expect, it } from 'vitest';

import { selectAuthStatus, sessionEnded } from '@/features/auth/authSlice';

import { useAppSelector, useAppStore } from './hooks';
import type { AppStore } from './index';
import { StoreProvider } from './StoreProvider';

/** Hiện `auth.status`: server render lúc `unknown`, client đổi sang `anonymous` trước khi hydrate. */
function AuthStatus() {
  const status = useAppSelector(selectAuthStatus);
  return <p data-testid="status">{status}</p>;
}

type LazyModule = { default: ComponentType };

let store: AppStore | null = null;
/** Nằm ngoài Suspense: hydrate cùng phần gốc, giữ store để test dispatch. */
function Probe() {
  const current = useAppStore();
  useEffect(() => {
    store = current;
  }, [current]);
  return null;
}

let rerenderShell: Dispatch<SetStateAction<number>> | null = null;
/**
 * Cha của StoreProvider render lại được (như root layout của Next khi router cập nhật) mà không đổi
 * `children`: StoreProvider render lại, cây bên trong giữ nguyên tham chiếu.
 */
function Shell({ children }: { children: ReactNode }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    rerenderShell = setTick;
  }, []);
  return <StoreProvider initialTheme="light">{children}</StoreProvider>;
}

function tree(Status: ComponentType) {
  return (
    <Shell>
      <Probe />
      <Suspense fallback={<p>Đang tải…</p>}>
        <Status />
      </Suspense>
    </Shell>
  );
}

let root: Root | null = null;
let container: HTMLElement | null = null;
afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
  store = null;
  rerenderShell = null;
});

/**
 * D-112. Tái hiện tất định lỗi hydration của /admin/login: boundary Suspense hydrate SAU phần gốc,
 * và trong khoảng đó `auth` đã đổi (ở app thật là `SessionBootstrap` nhận 401 từ /auth/refresh).
 * Thứ tự do test điều khiển bằng promise của `lazy`, không dựa vào thời gian.
 */
describe('StoreProvider hydrate bằng state ban đầu của store', () => {
  it('auth đổi trước khi boundary Suspense hydrate: không lỗi hydration, DOM cuối theo state mới', async () => {
    // Server: `lazy` resolve ngay, prerender chờ đủ cây nên HTML có trạng thái `unknown`.
    const ServerStatus = lazy(() => Promise.resolve<LazyModule>({ default: AuthStatus }));
    const { prelude } = await prerender(tree(ServerStatus));
    const html = await new Response(prelude).text();
    expect(html).toContain('unknown');

    // Client: boundary bị giữ tới khi test resolve promise.
    let release: (module: LazyModule) => void = () => undefined;
    const pending = new Promise<LazyModule>((resolve) => {
      release = resolve;
    });
    const ClientStatus = lazy(() => pending);

    const host = document.createElement('div');
    host.innerHTML = html;
    document.body.append(host);
    container = host;
    const recoverable: unknown[] = [];
    act(() => {
      root = hydrateRoot(host, tree(ClientStatus), {
        onRecoverableError: (error) => {
          recoverable.push(error);
        },
      });
    });
    // Phần gốc đã hydrate (Probe có store); boundary vẫn còn HTML của server.
    expect(store).not.toBeNull();
    expect(host.querySelector('[data-testid="status"]')?.textContent).toBe('unknown');

    // Trước khi boundary hydrate: phiên kết thúc, rồi cha của StoreProvider render lại.
    act(() => {
      store?.dispatch(sessionEnded());
    });
    act(() => {
      rerenderShell?.((tick) => tick + 1);
    });

    await act(async () => {
      release({ default: AuthStatus });
      await pending;
    });

    await waitFor(() => {
      expect(host.querySelector('[data-testid="status"]')?.textContent).toBe('anonymous');
    });
    // Thông điệp lỗi hiện thẳng trong diff khi fail.
    expect(recoverable.map(String)).toEqual([]);
  });
});
