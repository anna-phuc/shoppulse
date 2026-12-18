/** Phần của Web Crypto cần để tạo `clientId`. `randomUUID` chỉ có trong secure context. */
export type ClientIdCrypto = {
  getRandomValues(array: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer>;
  randomUUID?: () => string;
};

const hex = (byte: number) => byte.toString(16).padStart(2, '0');

/**
 * `clientId` của tin nhắn: khớp tin optimistic với tin thật và chống gửi trùng (server unique theo
 * `(conversationId, clientId)`, D-020). Viết lại theo Admin (`features/inbox/clientId.ts`, D-057), không import
 * chéo app: `crypto.randomUUID()` chỉ có trong secure context (https, localhost); mở Portal qua `http://<IP LAN>`
 * trên điện thoại thì tự dựng UUID v4 từ `getRandomValues`. Không thêm thư viện uuid.
 */
export function createClientId(source: ClientIdCrypto = globalThis.crypto): string {
  if (typeof source.randomUUID === 'function') return source.randomUUID();
  const bytes = source.getRandomValues(new Uint8Array(16));
  // RFC 9562: 4 bit version = 0100, 2 bit variant = 10.
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const h = Array.from(bytes, hex).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
