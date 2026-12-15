import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { api } from '@/services/api';
import { api as apiUrl, server } from '@/test/msw';
import { navigation, setLocation } from '@/test/navigation';
import { anonymous, authenticated, renderWithStore } from '@/test/render';

import { AuthGate } from './AuthGate';

const testApi = api.injectEndpoints({
  endpoints: (build) => ({
    gateProbe: build.query<{ ok: boolean }, void>({ query: () => '/test/gate-probe' }),
  }),
});

function ProtectedContent() {
  const { data } = testApi.useGateProbeQuery();
  return <p>Nội dung bảo vệ {data?.ok ? 'đã tải' : ''}</p>;
}

describe('AuthGate', () => {
  it('(4) đang dùng thì refresh thất bại → logout, chuyển về /admin/login?next=<trang hiện tại>', async () => {
    let refreshCalls = 0;
    server.use(
      http.get(apiUrl('/test/gate-probe'), () =>
        HttpResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Hết hạn' } }, { status: 401 }),
      ),
      http.post(apiUrl('/auth/refresh'), () => {
        refreshCalls++;
        return HttpResponse.json(
          { error: { code: 'UNAUTHORIZED', message: 'Refresh token không hợp lệ' } },
          { status: 401 },
        );
      }),
    );
    setLocation('/admin/orders', 'page=2&status=pending');
    const { store } = renderWithStore(
      <AuthGate>
        <ProtectedContent />
      </AuthGate>,
      { auth: authenticated('old') },
    );
    expect(screen.getByText(/Nội dung bảo vệ/)).toBeTruthy();

    await waitFor(() => {
      expect(navigation.router.replace).toHaveBeenCalledWith(
        '/admin/login?next=%2Fadmin%2Forders%3Fpage%3D2%26status%3Dpending',
      );
    });
    expect(refreshCalls).toBe(1);
    expect(store.getState().auth.status).toBe('anonymous');
    expect(screen.queryByText(/Nội dung bảo vệ/)).toBeNull();
  });

  it('chưa biết phiên → màn chờ, không chuyển trang, không render nội dung', () => {
    renderWithStore(
      <AuthGate>
        <p>Nội dung bảo vệ</p>
      </AuthGate>,
    );
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.queryByText('Nội dung bảo vệ')).toBeNull();
    expect(navigation.router.replace).not.toHaveBeenCalled();
  });

  it('chưa đăng nhập → chuyển về login kèm next', async () => {
    setLocation('/admin/inventory');
    renderWithStore(
      <AuthGate>
        <p>Nội dung bảo vệ</p>
      </AuthGate>,
      { auth: anonymous },
    );
    await waitFor(() => {
      expect(navigation.router.replace).toHaveBeenCalledWith(
        '/admin/login?next=%2Fadmin%2Finventory',
      );
    });
    expect(screen.queryByText('Nội dung bảo vệ')).toBeNull();
  });

  it('đã đăng nhập → render nội dung, không chuyển trang', () => {
    server.use(http.get(apiUrl('/test/gate-probe'), () => HttpResponse.json({ ok: true })));
    renderWithStore(
      <AuthGate>
        <p>Nội dung bảo vệ</p>
      </AuthGate>,
      { auth: authenticated() },
    );
    expect(screen.getByText('Nội dung bảo vệ')).toBeTruthy();
    expect(navigation.router.replace).not.toHaveBeenCalled();
  });
});
