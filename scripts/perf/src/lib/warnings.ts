/**
 * Cảnh báo điều kiện đo (T21, D-124): in ra lúc bắt đầu và ghi vào file kết quả, để số đo trong
 * điều kiện xấu không lẫn im lặng vào README/PR. Thuần, để test.
 */
import type { BuildMarker, Machine } from './machine.ts';

export type WarningInput = {
  machine: Pick<Machine, 'power' | 'lowPowerMode'>;
  marker: BuildMarker | null;
  git: { head: string; dirty: boolean };
  /** File trong `apps/`, `packages/` khác giữa HEAD lúc build và cây làm việc lúc đo; `null`: không rõ. */
  appChangesSinceBuild: readonly string[] | null;
  /** Bản build script cần: `profile` (render-burst) hay `deploy` (Lighthouse, bundle). */
  expect: 'profile' | 'deploy';
};

export function measurementWarnings(input: WarningInput): string[] {
  const { machine, marker, git } = input;
  const out: string[] = [];
  if (machine.power?.includes('Battery Power')) {
    out.push(
      'Máy đang chạy PIN (pmset: Battery Power): CPU có thể bị hạ xung, số đo chậm và dao động hơn.',
    );
  }
  if (machine.lowPowerMode === true) out.push('Low Power Mode đang bật.');
  if (!marker) {
    out.push(
      'Không rõ bản build (thiếu results/.last-build.json): chưa chạy build:profile/build:deploy?',
    );
  } else {
    if (input.expect === 'profile' && !marker.profile) {
      out.push('Bản build không có --profile: Profiler sẽ không đo.');
    }
    if (input.expect === 'deploy' && marker.profile) {
      out.push('Bản build có --profile, không giống bản deploy.');
    }
    if (marker.gitDirty)
      out.push(`Bản build dựng từ cây làm việc có thay đổi chưa commit (git ${marker.gitHead}).`);
    if (marker.gitHead !== git.head) {
      const changes = input.appChangesSinceBuild;
      const detail =
        changes === null
          ? 'không rõ code app có đổi không'
          : changes.length === 0
            ? 'không đổi file nào trong apps/, packages/'
            : `đổi ${String(changes.length)} file trong apps/, packages/: build lại trước khi đo`;
      out.push(`HEAD lúc đo ${git.head} khác HEAD lúc build ${marker.gitHead} (${detail}).`);
    }
  }
  if (git.dirty) out.push(`Cây làm việc lúc đo có thay đổi chưa commit (git ${git.head}).`);
  return out;
}

/** Khối markdown cho file kết quả. */
export function warningsSection(warnings: readonly string[]): string {
  if (warnings.length === 0) return '## Cảnh báo điều kiện đo\n\nKhông có.';
  return `## ⚠ Cảnh báo điều kiện đo\n\n${warnings.map((w) => `- ${w}`).join('\n')}`;
}
