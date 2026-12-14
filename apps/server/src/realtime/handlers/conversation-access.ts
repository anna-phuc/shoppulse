import { HttpError } from '../../lib/errors.js';
import type { TypedSocket } from '../io.js';

/**
 * Khách chỉ thao tác hội thoại của chính mình (id lấy lúc kết nối, không tin payload);
 * admin thao tác mọi hội thoại. Id khác → FORBIDDEN dù hội thoại có tồn tại hay không,
 * nên không lộ id hợp lệ (REST giữ 404, D-028).
 */
export function assertConversationAccess(socket: TypedSocket, conversationId: string): void {
  const { user, conversationId: own } = socket.data;
  if (user.role === 'customer' && conversationId !== own) {
    throw new HttpError(403, 'FORBIDDEN', 'Không có quyền với hội thoại này');
  }
}
