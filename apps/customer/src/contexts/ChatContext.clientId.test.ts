import { describe, expect, it } from 'vitest';

import { createClientId } from './ChatContext.clientId';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('createClientId', () => {
  it('dùng randomUUID khi có', () => {
    expect(createClientId({ randomUUID: () => 'id-1', getRandomValues: (array) => array })).toBe(
      'id-1',
    );
  });

  it('ngoài secure context: UUID v4 dựng từ getRandomValues', () => {
    const id = createClientId({ getRandomValues: (array) => array.fill(0xff) });
    expect(id).toMatch(UUID_V4);
    expect(createClientId()).toMatch(UUID_V4);
  });
});
