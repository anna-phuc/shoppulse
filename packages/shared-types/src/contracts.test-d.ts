import { describe, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';

import type { LoginResponse, OrderListItem, OrdersQuery, OrdersQueryInput } from './api';
import { ROOMS } from './constants';
import type { AckCallback, AckResult, ApiErrorBody } from './errors';
import type {
  ClientToServerEvents,
  ServerEnvelope,
  ServerToClientEvents,
  SyncSinceResult,
  SyncedEvent,
} from './events';
import type { OrderStatus } from './order-status';
import type { apiErrorBodySchema, loginResponseSchema } from './schemas/responses';
import type { AuthUser, KpiSnapshot, Message, Order, Product, SimulatorModeState } from './types';

type EnvelopeOf<K extends keyof ServerToClientEvents> = Parameters<ServerToClientEvents[K]>[0];
type AckOf<K extends keyof ClientToServerEvents> = Parameters<ClientToServerEvents[K]>[1];

describe('ServerToClientEvents', () => {
  it('payload của order:created là OrderListItem: Order kèm customerName (D-108)', () => {
    expectTypeOf<EnvelopeOf<'order:created'>>().toEqualTypeOf<ServerEnvelope<OrderListItem>>();
    expectTypeOf<EnvelopeOf<'order:created'>['payload']>().toEqualTypeOf<OrderListItem>();
    expectTypeOf<EnvelopeOf<'order:created'>['payload']['customerName']>().toEqualTypeOf<string>();
    // Vẫn dùng được ở chỗ nhận Order (Admin/Customer không phải đổi).
    expectTypeOf<EnvelopeOf<'order:created'>['payload']>().toExtend<Order>();
  });

  it('payload của order:updated là Order', () => {
    expectTypeOf<EnvelopeOf<'order:updated'>>().toEqualTypeOf<ServerEnvelope<Order>>();
    expectTypeOf<EnvelopeOf<'order:updated'>['payload']>().toEqualTypeOf<Order>();
  });

  it('payload của kpi:tick là KpiSnapshot', () => {
    expectTypeOf<EnvelopeOf<'kpi:tick'>['payload']>().toEqualTypeOf<KpiSnapshot>();
  });

  it('payload của simulator:mode là SimulatorModeState', () => {
    expectTypeOf<EnvelopeOf<'simulator:mode'>['payload']>().toEqualTypeOf<SimulatorModeState>();
  });

  it('payload của product:updated là Product', () => {
    expectTypeOf<EnvelopeOf<'product:updated'>['payload']>().toEqualTypeOf<Product>();
  });

  it('envelope không lặp tên sự kiện (D-006)', () => {
    expectTypeOf<EnvelopeOf<'order:created'>>().not.toHaveProperty('type');
  });
});

describe('ClientToServerEvents', () => {
  it('ack của chat:send là AckResult<Message>', () => {
    expectTypeOf<AckOf<'chat:send'>>().toEqualTypeOf<AckCallback<Message>>();
    expectTypeOf<AckOf<'chat:send'>>().parameter(0).toEqualTypeOf<AckResult<Message>>();
  });

  it('ack của order:updateStatus là AckResult<Order>', () => {
    expectTypeOf<AckOf<'order:updateStatus'>>().parameter(0).toEqualTypeOf<AckResult<Order>>();
  });

  it('ack của sync:since là AckResult<SyncSinceResult>', () => {
    expectTypeOf<AckOf<'sync:since'>>().parameter(0).toEqualTypeOf<AckResult<SyncSinceResult>>();
  });

  it('chat:typing và chat:read không có ack', () => {
    expectTypeOf<Parameters<ClientToServerEvents['chat:typing']>>().toHaveProperty('length');
    expectTypeOf<Parameters<ClientToServerEvents['chat:typing']>['length']>().toEqualTypeOf<1>();
    expectTypeOf<Parameters<ClientToServerEvents['chat:read']>['length']>().toEqualTypeOf<1>();
  });

  it('payload sai bị TypeScript từ chối', () => {
    const emit = (..._args: Parameters<ClientToServerEvents['order:updateStatus']>) => undefined;
    // @ts-expect-error: trạng thái 'refunded' không nằm trong ORDER_STATUSES
    emit({ orderId: 'o1', to: 'refunded', version: 1 }, () => undefined);
  });
});

describe('SyncedEvent', () => {
  it('thu hẹp được envelope theo event', () => {
    const handle = (synced: SyncedEvent) => {
      if (synced.event === 'chat:message') {
        expectTypeOf(synced.envelope.payload).toEqualTypeOf<Message>();
      }
      if (synced.event === 'order:created') {
        expectTypeOf(synced.envelope.payload).toEqualTypeOf<OrderListItem>();
      }
    };
    expectTypeOf(handle).parameter(0).toHaveProperty('event');
  });
});

describe('AuthUser', () => {
  it('customerId thu hẹp theo role', () => {
    const check = (user: AuthUser) => {
      if (user.role === 'customer') expectTypeOf(user.customerId).toEqualTypeOf<string>();
      else expectTypeOf(user.customerId).toEqualTypeOf<null>();
    };
    expectTypeOf(check).returns.toBeVoid();
  });
});

describe('ROOMS', () => {
  it('ROOMS.customer("x") là string', () => {
    expectTypeOf(ROOMS.customer('x')).toEqualTypeOf<string>();
    expectTypeOf(ROOMS.conversation('x')).toEqualTypeOf<string>();
  });
});

describe('OrdersQuery', () => {
  it('kết quả parse đã ép kiểu và có mặc định', () => {
    expectTypeOf<OrdersQuery['page']>().toEqualTypeOf<number>();
    expectTypeOf<OrdersQuery['pageSize']>().toEqualTypeOf<number>();
    expectTypeOf<OrdersQuery['status']>().toEqualTypeOf<OrderStatus[] | undefined>();
    expectTypeOf<OrdersQuery['sort']>().toEqualTypeOf<
      'createdAt:desc' | 'createdAt:asc' | 'total:desc' | 'total:asc'
    >();
  });

  it('customerId tuỳ chọn, là string (D-111)', () => {
    expectTypeOf<OrdersQuery['customerId']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<OrdersQueryInput['customerId']>().toEqualTypeOf<string | undefined>();
    // Key tuỳ chọn: code cũ dựng OrdersQuery không có customerId vẫn hợp lệ.
    expectTypeOf<Pick<OrdersQuery, 'customerId'>>().toEqualTypeOf<{
      customerId?: string | undefined;
    }>();
  });
});

describe('schema response khớp kiểu có sẵn (T07)', () => {
  it('z.infer<apiErrorBodySchema> = ApiErrorBody', () => {
    expectTypeOf<z.infer<typeof apiErrorBodySchema>>().toEqualTypeOf<ApiErrorBody>();
  });

  it('z.infer<loginResponseSchema> = LoginResponse', () => {
    expectTypeOf<z.infer<typeof loginResponseSchema>>().toEqualTypeOf<LoginResponse>();
  });
});
