/**
 * Tuỳ chọn UI không ảnh hưởng lần paint đầu lưu ở localStorage theo SPEC: Sider (chỉ hiện sau khi
 * khôi phục phiên) và âm báo đơn mới (T16, key riêng bên dưới). Theme thì lưu cookie để server đọc
 * được (D-042).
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

/**
 * Âm báo đơn mới (T16) lưu ở **key riêng**: định dạng `shoppulse.admin.ui` của T07 giữ nguyên, và đổi
 * âm báo không bao giờ ghi đè (làm mất) trạng thái Sider, và ngược lại (D-058).
 */
export const SOUND_PREF_KEY = 'shoppulse.admin.sound';

/** `true`/`false` đã lưu; chưa lưu, dữ liệu hỏng hoặc storage bị chặn → `null` (dùng mặc định). */
export function readSoundPref(storage: Storage): boolean | null {
  try {
    const raw = storage.getItem(SOUND_PREF_KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'boolean' ? parsed : null;
  } catch {
    return null;
  }
}

export function writeSoundPref(storage: Storage, enabled: boolean): void {
  try {
    storage.setItem(SOUND_PREF_KEY, JSON.stringify(enabled));
  } catch {
    // Hết quota hoặc bị chặn: tuỳ chọn chỉ mất khi tải lại.
  }
}
