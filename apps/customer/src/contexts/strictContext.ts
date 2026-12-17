import { createContext, useContext, type Context } from 'react';

/**
 * Context không có giá trị mặc định dùng được: đọc ngoài provider là lỗi lập trình, nên hook ném
 * lỗi nói rõ thiếu provider nào thay vì trả `null` rồi hỏng ở chỗ khác.
 */
export function createStrictContext<T>(displayName: string): Context<T | null> {
  const context = createContext<T | null>(null);
  context.displayName = displayName;
  return context;
}

export function useStrictContext<T>(
  context: Context<T | null>,
  hookName: string,
  providerName: string,
): T {
  const value = useContext(context);
  if (value === null) {
    throw new Error(`${hookName}() phải được dùng bên trong <${providerName}>.`);
  }
  return value;
}
