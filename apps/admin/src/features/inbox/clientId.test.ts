import { chatSendSchema } from '@shoppulse/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { createClientId } from './clientId';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('createClientId', () => {
  it('có crypto.randomUUID (secure context) → dùng nó', () => {
    const randomUUID = vi.fn(() => '11111111-2222-4333-8444-555555555555');
    const id = createClientId({
      randomUUID,
      getRandomValues: (array) => array,
    });
    expect(id).toBe('11111111-2222-4333-8444-555555555555');
    expect(randomUUID).toHaveBeenCalledOnce();
  });

  it('không có randomUUID (http qua IP LAN) → UUID v4 hợp lệ từ getRandomValues', () => {
    const id = createClientId({
      getRandomValues: (array) => globalThis.crypto.getRandomValues(array),
    });
    expect(id).toMatch(UUID_V4);
  });

  it('mặc định (jsdom có Web Crypto) → UUID v4, mỗi lần một giá trị, hợp lệ với schema chat:send', () => {
    const a = createClientId();
    const b = createClientId();
    expect(a).toMatch(UUID_V4);
    expect(a).not.toBe(b);
    expect(chatSendSchema.shape.clientId.safeParse(a).success).toBe(true);
  });
});
