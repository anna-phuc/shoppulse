import type { LogoutRequest } from '@shoppulse/shared-types';

import { CUSTOMER_AUDIENCE } from './audience';

/**
 * `POST /auth/logout` với `{ audience: 'customer' }`: thu hồi refresh token và xoá `sp_refresh`, không
 * đụng phiên Admin. Lỗi mạng bị bỏ qua: phía client vẫn kết thúc phiên, cookie sẽ hết hạn.
 */
export async function logoutRequest(apiUrl: string): Promise<void> {
  try {
    await fetch(`${apiUrl}/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audience: CUSTOMER_AUDIENCE } satisfies LogoutRequest),
    });
  } catch {
    // Không gọi được server: xem JSDoc.
  }
}
