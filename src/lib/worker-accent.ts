// Keep 4.5:1 for action labels and inline links even on elevated surfaces.
export function workerAccent(color: string | undefined, dark: boolean) {
  if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return undefined;
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
    .map((x) => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  const luminance = r * 0.2126 + g * 0.7152 + b * 0.0722;
  return (dark ? luminance >= 0.30 : luminance <= 0.15) ? color : undefined;
}
