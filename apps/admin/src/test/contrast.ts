/**
 * Tỉ lệ tương phản WCAG 2 giữa màu chữ (có thể trong suốt một phần) và màu nền đặc, cho test token (T21).
 * Chỉ nhận `#rrggbb`, `#rrggbbaa`, `#rgb` và `rgb()/rgba()` như token AntD trả về.
 */
type Rgba = [number, number, number, number];

function parse(color: string): Rgba {
  const value = color.trim();
  if (value.startsWith('#')) {
    const hex =
      value.length === 4 ? [...value.slice(1)].map((ch) => ch + ch).join('') : value.slice(1);
    const channel = (i: number) => Number.parseInt(hex.slice(i, i + 2), 16);
    return [channel(0), channel(2), channel(4), hex.length === 8 ? channel(6) / 255 : 1];
  }
  const match = /^rgba?\(([^)]+)\)$/.exec(value);
  if (!match?.[1]) throw new Error(`Màu không hỗ trợ: ${color}`);
  const [r = 0, g = 0, b = 0, a = 1] = match[1].split(',').map((part) => Number(part.trim()));
  return [r, g, b, a];
}

function luminance([r, g, b]: Rgba): number {
  const linear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

export function contrastRatio(foreground: string, background: string): number {
  const bg = parse(background);
  const fg = parse(foreground);
  const alpha = fg[3];
  const blended: Rgba = [
    fg[0] * alpha + bg[0] * (1 - alpha),
    fg[1] * alpha + bg[1] * (1 - alpha),
    fg[2] * alpha + bg[2] * (1 - alpha),
    1,
  ];
  const [hi, lo] = [luminance(blended), luminance(bg)].sort((a, b) => b - a) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
