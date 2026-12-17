import type { Audience } from '@shoppulse/shared-types';

/**
 * Customer luôn gửi audience `customer` ở login, refresh và logout (D-049): server chỉ cho tài khoản
 * khách đăng nhập và chỉ đụng tới cookie `sp_refresh`, không ảnh hưởng phiên Admin
 * (`sp_refresh_admin`).
 */
export const CUSTOMER_AUDIENCE = 'customer' satisfies Audience;
