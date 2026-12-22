import { describe, expect, it } from 'vitest';

import { CAUSE_WINDOW_MS, NO_ACTION, attributeCommit, clipToWindow } from './measureWindow.ts';

const base = {
  resetAt: 1_000,
  durationMs: 10_000,
  rafTimes: [],
  loaf: [],
  actions: [],
  events: [],
};

describe('clipToWindow', () => {
  it('chỉ tính commit có commitTime trong [resetAt, resetAt + durationMs]', () => {
    const result = clipToWindow({
      ...base,
      samples: [
        { id: 'orders-table', phase: 'update', commitTime: 999, actualDuration: 100 }, // trước khi đặt lại
        { id: 'orders-table', phase: 'update', commitTime: 1_000, actualDuration: 2 }, // đúng mốc đầu
        { id: 'orders-table', phase: 'update', commitTime: 6_000, actualDuration: 20 },
        { id: 'orders-table', phase: 'update', commitTime: 11_000, actualDuration: 3 }, // đúng mốc cuối
        { id: 'orders-table', phase: 'update', commitTime: 11_001, actualDuration: 500 }, // trễ: sau cửa sổ
        { id: 'overview', phase: 'update', commitTime: 17_000, actualDuration: 9 },
      ],
    });
    expect(result.byId['orders-table']).toEqual({
      commits: 3,
      totalActualMs: 25,
      maxActualMs: 20,
      over16ms: 1,
    });
    expect(result.byId.overview).toBeUndefined();
    expect(result.droppedCommits).toBe(3);
  });

  it('rAF và LoAF theo cùng mốc; LoAF vắt qua mốc cuối bị cắt', () => {
    const result = clipToWindow({
      ...base,
      samples: [],
      rafTimes: [500, 1_016, 5_000, 11_000, 12_000],
      loaf: [
        { startTime: 900, duration: 200, blocking: 50 }, // bắt đầu trước cửa sổ: bỏ
        { startTime: 3_000, duration: 80, blocking: 30 },
        { startTime: 10_950, duration: 300, blocking: 200 }, // cắt còn 50 ms
        { startTime: 11_500, duration: 70, blocking: 20 }, // sau cửa sổ: bỏ
      ],
    });
    expect(result.rafFrames).toBe(3);
    expect(result.loafCount).toBe(2);
    expect(result.loafDurationMs).toBe(130);
    expect(result.loafBlockingMs).toBe(230);
  });

  it('đếm action Redux theo type, cùng mốc cửa sổ', () => {
    const result = clipToWindow({
      ...base,
      samples: [],
      actions: [
        { type: 'newOrders/highlightsExpired', time: 900 },
        { type: 'newOrders/highlightsExpired', time: 3_000 },
        { type: 'socket/eventsReceived', time: 3_100 },
        { type: 'newOrders/highlightsExpired', time: 11_000 },
        { type: 'newOrders/highlightsExpired', time: 11_200 },
      ],
    });
    expect(result.actions).toEqual({
      'newOrders/highlightsExpired': 2,
      'socket/eventsReceived': 1,
    });
  });

  it('gán commit cho action gần nhất trước nó trong cửa sổ nguyên nhân', () => {
    const actions = [
      { type: 'socket/eventsReceived', time: 2_000 },
      { type: 'newOrders/highlightsExpired', time: 4_000 },
    ];
    expect(attributeCommit(2_030, actions)).toBe('socket/eventsReceived');
    expect(attributeCommit(4_000, actions)).toBe('newOrders/highlightsExpired');
    expect(attributeCommit(4_000 + CAUSE_WINDOW_MS, actions)).toBe('newOrders/highlightsExpired');
    expect(attributeCommit(4_001 + CAUSE_WINDOW_MS, actions)).toBe(NO_ACTION);
    expect(attributeCommit(1_500, actions)).toBe(NO_ACTION);

    const result = clipToWindow({
      ...base,
      samples: [
        { id: 'orders-table', phase: 'update', commitTime: 2_010, actualDuration: 1 },
        { id: 'orders-table', phase: 'nested-update', commitTime: 2_040, actualDuration: 1 },
        { id: 'orders-table', phase: 'update', commitTime: 4_005, actualDuration: 1 },
        { id: 'orders-table', phase: 'update', commitTime: 7_000, actualDuration: 1 },
        { id: 'orders-table', phase: 'update', commitTime: 12_000, actualDuration: 1 }, // ngoài cửa sổ
      ],
      actions,
    });
    expect(result.nestedUpdates).toEqual({ 'orders-table': 1 });
    expect(result.causes).toEqual({
      'orders-table': {
        'socket/eventsReceived': 2,
        'newOrders/highlightsExpired': 1,
        [NO_ACTION]: 1,
      },
    });
  });

  it('sự kiện: trong cửa sổ theo tên; xử lý sau mốc cuối là tồn đọng', () => {
    const result = clipToWindow({
      ...base,
      samples: [],
      events: [
        { name: 'order:created', time: 500 }, // trước khi đặt lại
        { name: 'order:created', time: 2_000 },
        { name: 'kpi:tick', time: 2_000 },
        { name: 'order:updated', time: 11_000 },
        { name: 'order:created', time: 13_000 },
        { name: 'simulator:mode', time: 13_500 },
      ],
    });
    expect(result.eventsByName).toEqual({
      'order:created': 1,
      'kpi:tick': 1,
      'order:updated': 1,
    });
    expect(result.backlogByName).toEqual({ 'order:created': 1, 'simulator:mode': 1 });
  });
});
