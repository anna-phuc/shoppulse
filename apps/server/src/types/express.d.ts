import type { AuthUser } from '@shoppulse/shared-types';

// Gắn `req.user` vào Request của Express (do requireAuth gán).
// @types/express-serve-static-core cho Request kế thừa Express.Request toàn cục
// đúng để phục vụ việc mở rộng này.
declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export {};
