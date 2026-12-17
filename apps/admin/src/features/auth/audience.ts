import type { Audience } from '@shoppulse/shared-types';

/**
 * Admin luôn gửi audience `admin` ở login, refresh và logout (D-049): server chỉ cho tài khoản
 * admin đăng nhập và chỉ đụng tới cookie `sp_refresh_admin`, không ảnh hưởng phiên Customer.
 */
export const ADMIN_AUDIENCE = 'admin' satisfies Audience;
