import { describe, expect, it } from 'vitest';

import { kpiTick } from '@/features/notifications/notifications.fixtures';
import { orderWithItems } from '@/features/inventory/inventory.fixtures';

import { simulatorModeEvent } from './settings.fixtures';
import { nextServerOffset, sampleServerOffset, toClientDeadline } from './serverTime';

const SERVER_NOW = Date.parse('2026-12-18T03:00:00.000Z');

describe('độ lệch đồng hồ server/client', () => {
  it('mẫu lấy từ kpi:tick: ts − receivedAt (tick cuối của lô)', () => {
    const receivedAt = SERVER_NOW + 60_000; // client chạy nhanh 60 giây
    const events = [
      kpiTick(new Date(SERVER_NOW - 1_000).toISOString()),
      kpiTick(new Date(SERVER_NOW).toISOString()),
    ];
    expect(sampleServerOffset(events, receivedAt)).toBe(-60_000);
  });

  it('(Q11, M13) simulator:mode phát lại có ts cũ 60 giây, order:* → KHÔNG phải mẫu', () => {
    const old = new Date(SERVER_NOW - 60_000).toISOString();
    const replayed = [simulatorModeEvent({ mode: 'normal' }, old), orderWithItems([['p_ao', 1]])];
    expect(sampleServerOffset(replayed, SERVER_NOW)).toBeNull();
    expect(nextServerOffset(1_500, sampleServerOffset(replayed, SERVER_NOW))).toBe(1_500);
  });

  it('chỉ cập nhật khi chưa có hoặc lệch quá 1 giây', () => {
    expect(nextServerOffset(null, 200)).toBe(200);
    expect(nextServerOffset(200, 1_100)).toBe(200);
    expect(nextServerOffset(200, 1_201)).toBe(1_201);
    expect(nextServerOffset(200, -801)).toBe(-801);
    expect(nextServerOffset(200, null)).toBe(200);
  });

  it('burstEndsAt (giờ server) → mốc theo đồng hồ client; chưa có mẫu thì độ lệch 0', () => {
    const endsAt = new Date(SERVER_NOW + 30_000).toISOString();
    expect(toClientDeadline(endsAt, -60_000)).toBe(SERVER_NOW + 90_000);
    expect(toClientDeadline(endsAt, null)).toBe(SERVER_NOW + 30_000);
    expect(toClientDeadline(undefined, 0)).toBeNull();
    expect(toClientDeadline('không phải ngày', 0)).toBeNull();
  });
});
