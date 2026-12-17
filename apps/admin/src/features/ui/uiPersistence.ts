/**
 * Tuỳ chọn UI không ảnh hưởng lần paint đầu lưu ở localStorage theo SPEC: Sider (chỉ hiện sau khi
 * khôi phục phiên) và âm báo đơn mới (T16). Theme thì lưu cookie để server đọc được (D-042).
 */
export const UI_PREFS_KEY = 'shoppulse.admin.ui';

export type StoredUiPrefs = { siderCollapsed: boolean; soundEnabled: boolean };

const FIELDS = ['siderCollapsed', 'soundEnabled'] as const satisfies readonly (keyof StoredUiPrefs)[];

/**
 * Đọc **từng field**: field hỏng hoặc thiếu chỉ field đó về mặc định (bản lưu cũ của T07 chưa có
 * `soundEnabled`). Không field nào hợp lệ → `null`.
 */
export function readUiPrefs(storage: Storage): Partial<StoredUiPrefs> | null {
  try {
    const raw = storage.getItem(UI_PREFS_KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const prefs: Partial<StoredUiPrefs> = {};
    for (const field of FIELDS) {
      const value: unknown = (parsed as Record<string, unknown>)[field];
      if (typeof value === 'boolean') prefs[field] = value;
    }
    return Object.keys(prefs).length > 0 ? prefs : null;
  } catch {
    // JSON hỏng hoặc storage bị chặn (chế độ riêng tư): dùng mặc định.
    return null;
  }
}

/** Ghi **đủ** mọi field (lấy từ state), để ghi một tuỳ chọn không xoá tuỳ chọn kia. */
export function writeUiPrefs(storage: Storage, prefs: StoredUiPrefs): void {
  try {
    storage.setItem(UI_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Hết quota hoặc bị chặn: tuỳ chọn chỉ mất khi tải lại, không ảnh hưởng chức năng.
  }
}
