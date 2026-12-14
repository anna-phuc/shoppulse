/** Cắt chuỗi còn tối đa `max` ký tự (tính theo code point, không cắt đôi emoji), kể cả dấu "…". */
export function truncate(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return `${chars.slice(0, max - 1).join('')}…`;
}
