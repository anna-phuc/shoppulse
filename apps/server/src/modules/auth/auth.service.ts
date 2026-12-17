import { randomUUID } from 'node:crypto';

import { LIMITS, authUserSchema, type Audience, type AuthUser } from '@shoppulse/shared-types';

import type { PrismaClient } from '../../db/client.js';
import { HttpError } from '../../lib/errors.js';
import { systemClock, type Clock } from '../../lib/clock.js';
import { verifyAgainstDummy, verifyPassword } from './password.js';
import { generateRefreshToken, hashRefreshToken, signAccessToken } from './tokens.js';

/** Cùng một thông báo cho sai email và sai mật khẩu. */
export const INVALID_CREDENTIALS_MESSAGE = 'Email hoặc mật khẩu không đúng';
export const INVALID_SESSION_MESSAGE = 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn';
/** Đúng mật khẩu nhưng vai trò không dùng được ở app đang đăng nhập (D-049). */
export const WRONG_AUDIENCE_MESSAGES = {
  admin: 'Tài khoản này không có quyền truy cập trang quản trị',
  customer: 'Tài khoản này không có quyền truy cập cổng khách hàng',
} as const satisfies Record<Audience, string>;

export type AuthSession = {
  accessToken: string;
  /** Token gốc để đặt vào cookie; DB chỉ giữ hash. */
  refreshToken: string;
  user: AuthUser;
};

export type AuthServiceDeps = {
  prisma: PrismaClient;
  jwtSecret: string;
  clock?: Clock;
};

type UserRow = { id: string; email: string; role: string; customerId: string | null };

/** Dữ liệu DB → AuthUser, qua schema Zod để chắc `role` hợp lệ (D-008). */
function toAuthUser(row: UserRow): AuthUser {
  return authUserSchema.parse({
    id: row.id,
    email: row.email,
    role: row.role,
    customerId: row.customerId,
  });
}

export function createAuthService({ prisma, jwtSecret, clock = systemClock }: AuthServiceDeps) {
  const unauthorized = (message: string) => new HttpError(401, 'UNAUTHORIZED', message);

  async function issueSession(user: AuthUser, familyId: string): Promise<AuthSession> {
    const refreshToken = generateRefreshToken();
    await prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: hashRefreshToken(refreshToken),
        familyId,
        expiresAt: new Date(clock().getTime() + LIMITS.REFRESH_TOKEN_TTL_SEC * 1000),
      },
    });
    const accessToken = await signAccessToken(user, { secret: jwtSecret, clock });
    return { accessToken, refreshToken, user };
  }

  async function revokeFamily(familyId: string): Promise<void> {
    await prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: clock() },
    });
  }

  return {
    /**
     * `email` đã được loginSchema trim + lowercase. Thứ tự kiểm tra (D-049):
     * 1. email + mật khẩu → sai thì 401, cùng message, không lộ email có tồn tại hay vai trò gì;
     * 2. vai trò khớp `audience` → không khớp thì 403, ném ra **trước** khi tạo refresh token,
     *    nên route cũng không đặt cookie nào.
     */
    async login(email: string, password: string, audience: Audience): Promise<AuthSession> {
      const row = await prisma.user.findUnique({ where: { email } });
      if (!row) {
        await verifyAgainstDummy(password);
        throw unauthorized(INVALID_CREDENTIALS_MESSAGE);
      }
      if (!(await verifyPassword(password, row.passwordHash))) {
        throw unauthorized(INVALID_CREDENTIALS_MESSAGE);
      }
      const user = toAuthUser(row);
      if (user.role !== audience) {
        throw new HttpError(403, 'FORBIDDEN', WRONG_AUDIENCE_MESSAGES[audience]);
      }
      // Mỗi lần đăng nhập mở một family mới.
      return issueSession(user, randomUUID());
    },

    /**
     * Xoay vòng refresh token:
     * - không có / không tìm thấy / hết hạn → 401;
     * - token đã bị thu hồi mà vẫn được dùng → có thể đã bị đánh cắp → thu hồi cả family → 401;
     * - vai trò của user không khớp `audience` (token bị đặt nhầm cookie, hoặc token admin cũ còn
     *   trong `sp_refresh` từ trước D-049) → thu hồi cả family → 401;
     * - hợp lệ → thu hồi token cũ (có điều kiện `revokedAt = null`, nên hai request song song
     *   chỉ một bên thắng) và cấp token mới cùng family.
     */
    async refresh(token: string | undefined, audience: Audience): Promise<AuthSession> {
      if (!token) throw unauthorized(INVALID_SESSION_MESSAGE);

      const stored = await prisma.refreshToken.findUnique({
        where: { tokenHash: hashRefreshToken(token) },
        include: { user: true },
      });
      if (!stored) throw unauthorized(INVALID_SESSION_MESSAGE);

      if (stored.revokedAt !== null) {
        await revokeFamily(stored.familyId);
        throw unauthorized(INVALID_SESSION_MESSAGE);
      }

      const now = clock();
      if (stored.expiresAt.getTime() <= now.getTime()) {
        await revokeFamily(stored.familyId);
        throw unauthorized(INVALID_SESSION_MESSAGE);
      }

      const user = toAuthUser(stored.user);
      if (user.role !== audience) {
        await revokeFamily(stored.familyId);
        throw unauthorized(INVALID_SESSION_MESSAGE);
      }

      const refreshToken = generateRefreshToken();
      const rotated = await prisma.$transaction(async (tx) => {
        const { count } = await tx.refreshToken.updateMany({
          where: { id: stored.id, revokedAt: null },
          data: { revokedAt: now },
        });
        if (count === 0) return false;
        await tx.refreshToken.create({
          data: {
            userId: user.id,
            tokenHash: hashRefreshToken(refreshToken),
            familyId: stored.familyId,
            expiresAt: new Date(now.getTime() + LIMITS.REFRESH_TOKEN_TTL_SEC * 1000),
          },
        });
        return true;
      });

      if (!rotated) {
        // Một request khác vừa dùng chính token này: coi như dùng lại.
        await revokeFamily(stored.familyId);
        throw unauthorized(INVALID_SESSION_MESSAGE);
      }

      const accessToken = await signAccessToken(user, { secret: jwtSecret, clock });
      return { accessToken, refreshToken, user };
    },

    /** Thu hồi family của token hiện tại. Không có token / token lạ: không làm gì. */
    async logout(token: string | undefined): Promise<void> {
      if (!token) return;
      const stored = await prisma.refreshToken.findUnique({
        where: { tokenHash: hashRefreshToken(token) },
        select: { familyId: true },
      });
      if (stored) await revokeFamily(stored.familyId);
    },

    /** Đọc lại user từ DB (cho /auth/me); user đã bị xoá → 401. */
    async getUser(id: string): Promise<AuthUser> {
      const row = await prisma.user.findUnique({ where: { id } });
      if (!row) throw unauthorized(INVALID_SESSION_MESSAGE);
      return toAuthUser(row);
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
