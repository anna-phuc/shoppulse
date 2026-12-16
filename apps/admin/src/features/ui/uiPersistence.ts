/**
 * Tuỳ chọn UI không ảnh hưởng lần paint đầu (Sider chỉ hiện sau khi khôi phục phiên) lưu ở
 * localStorage theo SPEC. Theme thì lưu cookie để server đọc được (D-042).
 */
export const UI_PREFS_KEY = 'shoppulse.admin.ui';

export type StoredUiPrefs = { siderCollapsed: boolean };

export function readUiPrefs(storage: Storage): StoredUiPrefs | null {
  try {
    const raw = storage.getItem(UI_PREFS_KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'siderCollapsed' in parsed &&
      typeof parsed.siderCollapsed === 'boolean'
    ) {
      return { siderCollapsed: parsed.siderCollapsed };
    }
    return null;
  } catch {
    // JSON hỏng hoặc storage bị chặn (chế độ riêng tư): dùng mặc định.
    return null;
  }
}

export function writeUiPrefs(storage: Storage, prefs: StoredUiPrefs): void {
  try {
    storage.setItem(UI_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Hết quota hoặc bị chặn: tuỳ chọn chỉ mất khi tải lại, không ảnh hưởng chức năng.
  }
}
