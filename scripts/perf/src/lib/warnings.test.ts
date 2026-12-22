import { describe, expect, it } from 'vitest';

import { measurementWarnings, warningsSection, type WarningInput } from './warnings.ts';

const ok: WarningInput = {
  machine: { power: "Now drawing from 'AC Power'", lowPowerMode: false },
  marker: {
    profile: true,
    builtAt: '2026-12-22T00:00:00.000Z',
    gitHead: 'abc1234',
    gitDirty: false,
    demoTools: true,
  },
  git: { head: 'abc1234', dirty: false },
  appChangesSinceBuild: [],
  expect: 'profile',
};

describe('measurementWarnings', () => {
  it('cắm sạc, build sạch, cùng HEAD → không cảnh báo', () => {
    expect(measurementWarnings(ok)).toEqual([]);
    expect(warningsSection([])).toContain('Không có.');
  });

  it('chạy pin và Low Power Mode', () => {
    const warnings = measurementWarnings({
      ...ok,
      machine: { power: "Now drawing from 'Battery Power'", lowPowerMode: true },
    });
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toMatch(/PIN/);
    expect(warnings[1]).toMatch(/Low Power Mode/);
  });

  it('HEAD lúc đo khác lúc build: nói rõ code app có đổi không', () => {
    const moved = { ...ok, git: { head: 'def5678', dirty: false } };
    expect(measurementWarnings(moved)).toEqual([
      'HEAD lúc đo def5678 khác HEAD lúc build abc1234 (không đổi file nào trong apps/, packages/).',
    ]);
    expect(
      measurementWarnings({ ...moved, appChangesSinceBuild: ['apps/admin/src/x.ts'] })[0],
    ).toMatch(/đổi 1 file trong apps\/, packages\/: build lại/);
    expect(measurementWarnings({ ...moved, appChangesSinceBuild: null })[0]).toMatch(/không rõ/);
  });

  it('cây làm việc bẩn lúc build hoặc lúc đo', () => {
    const warnings = measurementWarnings({
      ...ok,
      marker: ok.marker && { ...ok.marker, gitDirty: true },
      git: { head: 'abc1234', dirty: true },
    });
    expect(warnings).toHaveLength(2);
    expect(warnings.join('\n')).toMatch(/build dựng từ cây làm việc có thay đổi/);
    expect(warnings.join('\n')).toMatch(/lúc đo có thay đổi chưa commit/);
  });

  it('sai loại build, hoặc không rõ build', () => {
    expect(measurementWarnings({ ...ok, expect: 'deploy' })).toEqual([
      'Bản build có --profile, không giống bản deploy.',
    ]);
    expect(
      measurementWarnings({ ...ok, marker: ok.marker && { ...ok.marker, profile: false } }),
    ).toEqual(['Bản build không có --profile: Profiler sẽ không đo.']);
    expect(measurementWarnings({ ...ok, marker: null })[0]).toMatch(/Không rõ bản build/);
  });

  it('khối markdown liệt kê từng cảnh báo', () => {
    expect(warningsSection(['a', 'b'])).toBe('## ⚠ Cảnh báo điều kiện đo\n\n- a\n- b');
  });
});
