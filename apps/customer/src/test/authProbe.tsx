import { waitFor } from '@testing-library/react';
import { useEffect } from 'react';

import { useAuth } from '@/contexts/AuthContext';

/**
 * Ghi lại mỗi lần `status`/`restore` của AuthContext đổi (`"unknown:waking"`…). `until(entry)` chờ
 * tới khi app đạt trạng thái đó (điều kiện, không phải thời gian cố định). Dùng `waitFor` chứ không
 * `act(() => promise)`: trong `act`, React giữ effect lại tới khi promise xong nên sẽ không bao giờ
 * ghi được entry đang chờ.
 */
export function createAuthLog() {
  const entries: string[] = [];
  return {
    entries,
    push(entry: string) {
      entries.push(entry);
    },
    async until(entry: string): Promise<void> {
      await waitFor(() => {
        if (!entries.includes(entry)) throw new Error(`Chưa tới ${entry}: ${entries.join(', ')}`);
      });
    },
  };
}

export type AuthLog = ReturnType<typeof createAuthLog>;

export function AuthProbe({ log }: { log: AuthLog }) {
  const { status, restore } = useAuth();
  useEffect(() => {
    log.push(`${status}:${restore}`);
  }, [status, restore, log]);
  return null;
}
