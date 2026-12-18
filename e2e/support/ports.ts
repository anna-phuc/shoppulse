/**
 * Cổng và URL của môi trường E2E (T20, D-122). Cố định và khác cổng dev (3000/3001/4000), để chạy E2E
 * không đụng server đang chạy tay. Cookie `localhost` không phân biệt cổng (D-049, D-110), nhưng mỗi
 * test dùng browser context riêng của Chromium do Playwright quản lý, nên không chung cookie với trình
 * duyệt của người dùng.
 */
export const E2E_PORTS = { server: 4300, admin: 3300, customer: 3301 } as const;

export const SERVER_URL = `http://localhost:${String(E2E_PORTS.server)}`;
export const ADMIN_URL = `http://localhost:${String(E2E_PORTS.admin)}`;
export const CUSTOMER_URL = `http://localhost:${String(E2E_PORTS.customer)}`;
