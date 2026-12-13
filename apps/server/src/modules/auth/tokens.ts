import { createHash, randomBytes } from 'node:crypto';

import { LIMITS, authUserSchema, type AuthUser } from '@shoppulse/shared-types';
import { SignJWT, jwtVerify } from 'jose';
import { z } from 'zod';

import { systemClock, type Clock } from '../../lib/clock.js';

const ALG = 'HS256';
const ISSUER = 'shoppulse';
const AUDIENCE = 'shoppulse-api';

export type TokenOptions = {
  secret: string;
  /** Mặc định giờ hệ thống; test inject để kiểm tra token hết hạn. */
  clock?: Clock;
};

/** Token sai chữ ký, sai định dạng, hết hạn hoặc claims không hợp lệ. */
export class InvalidTokenError extends Error {
  constructor(message = 'Token không hợp lệ hoặc đã hết hạn', options?: ErrorOptions) {
    super(message, options);
    this.name = 'InvalidTokenError';
  }
}

const keyCache = new Map<string, Uint8Array>();
function keyFor(secret: string): Uint8Array {
  let key = keyCache.get(secret);
  if (!key) {
    key = new TextEncoder().encode(secret);
    keyCache.set(secret, key);
  }
  return key;
}

const toSeconds = (date: Date): number => Math.floor(date.getTime() / 1000);

/**
 * Ký access token HS256. Claims: `sub`, `role`, `customerId` theo yêu cầu,
 * thêm `email` để dựng đủ `AuthUser` mà không phải truy vấn DB ở mỗi request/handshake.
 */
export async function signAccessToken(user: AuthUser, options: TokenOptions): Promise<string> {
  const now = toSeconds((options.clock ?? systemClock)());
  return new SignJWT({ role: user.role, customerId: user.customerId, email: user.email })
    .setProtectedHeader({ alg: ALG, typ: 'JWT' })
    .setSubject(user.id)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(now + LIMITS.ACCESS_TOKEN_TTL_SEC)
    .sign(keyFor(options.secret));
}

const claimsSchema = z.object({
  sub: z.string(),
  email: z.unknown(),
  role: z.unknown(),
  customerId: z.unknown(),
});

/**
 * Kiểm tra access token và trả `AuthUser`. Dùng chung cho REST (requireAuth)
 * và handshake Socket.IO (T05). Mọi lỗi đều thành `InvalidTokenError`.
 */
export async function verifyAccessToken(token: string, options: TokenOptions): Promise<AuthUser> {
  try {
    const { payload } = await jwtVerify(token, keyFor(options.secret), {
      algorithms: [ALG],
      issuer: ISSUER,
      audience: AUDIENCE,
      currentDate: (options.clock ?? systemClock)(),
      requiredClaims: ['sub', 'exp', 'iat'],
    });
    const claims = claimsSchema.parse(payload);
    return authUserSchema.parse({
      id: claims.sub,
      email: claims.email,
      role: claims.role,
      customerId: claims.customerId,
    });
  } catch (error) {
    throw new InvalidTokenError(undefined, { cause: error });
  }
}

/** Refresh token: 32 byte ngẫu nhiên, base64url. Chỉ nằm trong cookie, không lưu DB. */
export function generateRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

/** DB chỉ lưu SHA-256 của refresh token; lộ DB không dùng được token. */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
