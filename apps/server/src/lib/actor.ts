import type { AuthUser, Role } from '@shoppulse/shared-types';

/**
 * Ai đang gọi service. `system` là tác vụ nội bộ (simulator ở T06), không có user;
 * `sender` cho biết tác vụ đó đóng vai ai khi gửi tin nhắn.
 */
export type Actor = { kind: 'user'; user: AuthUser } | { kind: 'system'; sender: Role };

export const userActor = (user: AuthUser): Actor => ({ kind: 'user', user });

export const systemActor = (sender: Role = 'customer'): Actor => ({ kind: 'system', sender });

/** Vai trò của actor khi đọc/gửi tin nhắn. */
export function actorRole(actor: Actor): Role {
  return actor.kind === 'user' ? actor.user.role : actor.sender;
}

/** customerId của actor nếu là khách đăng nhập; admin và system → `null`. */
export function actorCustomerId(actor: Actor): string | null {
  return actor.kind === 'user' && actor.user.role === 'customer' ? actor.user.customerId : null;
}
