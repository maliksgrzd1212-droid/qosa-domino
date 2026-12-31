/** İlmə-ilmə toxunan xalça: hər naxış nöqtəsi bir ilmədir. */
export const NAR = { deep: '#2c0a14', dark: '#430d1d', field: '#5f1024', fieldHi: '#711a30', fieldLo: '#520d1e', indigo: '#161b38', bone: '#b9a585', firuze: '#237a75', zefer: '#ab6c20' };
const C = [NAR.field, NAR.fieldHi, NAR.fieldLo, NAR.indigo, NAR.bone, NAR.firuze, NAR.zefer, NAR.dark];

/** "Qoçbuynuzu" haşiyə naxışı, 18 ilmə təkrar */
const HORN = [
  '000000440000000000', '000004554000000000', '000045665400000000', '044004554004400000', '455400440045540000', '454540440454540000',
  '454444444444540000', '045544554455400000', '004444554444000066', '045544554455400066', '454444444444540000', '454540440454540000', '455400440045540000', '044004554004400000',
];
const STAR = ['0001000', '0011100', '0110110', '1101011', '0110110', '0011100', '0001000'];

export function carpetCanvas(cols: number, rows: number, px = 8): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = cols * px; c.height = rows * px;
  const g = c.getContext('2d')!;
  const B = 24; // haşiyənin ümumi eni
  const color = (x: number, y: number): number => {
    const dx = Math.min(x, cols - 1 - x), dy = Math.min(y, rows - 1 - y), d = Math.min(dx, dy);
    if (d < 2) return 3;
    if (d === 2) return 4;
    if (d < 5) return ((dx < dy ? y : x) + d) % 4 < 2 ? 6 : 3;
    if (d === 5) return 4;
    if (d < 20) {
      const side = dx < dy;
      const len = side ? rows : cols, along = side ? y : x;
      const k = d - 6;
      // Künclərdə ayrıca ulduz
      if (dx < 21 && dy < 21) {
        const u = Math.abs(dx - 12.5), v = Math.abs(dy - 12.5), m = u + v, q = Math.max(u, v);
        return m < 2 ? 6 : m < 4 ? 5 : m < 6 || (q < 6 && Math.abs(u - v) < 1.1) ? 4 : 3;
      }
      const n = Math.max(1, Math.round((len - 42) / 18)), rep = (len - 42) / n;
      const p = Math.floor((((along - 21) % rep) + rep) % rep / rep * 18);
      const v = +HORN[k][p];
      return v ? (v === 4 ? 4 : v) : 3;
    }
    if (d === 20) return 4;
    if (d < 23) return ((dx < dy ? y : x) >> 1) % 3 === 0 ? 5 : 7;
    if (d === 23) return 6;
    // Sahə: daşlar oxunsun deyə yalnız ton fərqi
    const cx = Math.abs(x - (cols - 1) / 2), cy = Math.abs(y - (rows - 1) / 2);
    const st = Math.floor(cx / 3) * 3 + Math.floor(cy / 3) * 3 * 0.72, R = (cols / 2 - B) * 0.98;
    if (st > R - 3 && st < R) return 1;
    if (st > R - 9 && st < R - 6) return 2;
    if (st < R - 9) {
      const s = STAR[((Math.floor(cy) + 3) % 14)]?.[(Math.floor(cx) + 3 + (Math.floor((cy + 3) / 14) % 2) * 7) % 14];
      if (s === '1') return 1;
    } else if ((Math.floor(cx) + Math.floor(cy)) % 12 < 2 || (Math.floor(cx) - Math.floor(cy) + 1200) % 12 < 2) return 2;
    return 0;
  };
  const rgb = C.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
  const img = g.createImageData(c.width, c.height), a = img.data;
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < rows; y++) {
    const abrash = 1 + Math.sin(y * 0.11) * 0.018 + Math.sin(y * 0.37) * 0.012; // boya partiyası fərqi
    for (let x = 0; x < cols; x++) {
      const [r, gg, b] = rgb[color(x, y)], n = (0.9 + rnd() * 0.17) * abrash;
      for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) {
        // İlmə iki yunlu ilgəkdir: ortada və altda kölgə
        const u = (i + 0.5) / px, v = (j + 0.5) / px, w = u < 0.5 ? u * 2 : u * 2 - 1;
        const s = n * (0.62 + 0.5 * Math.sin(Math.PI * w) ** 0.6 * (1 - 0.45 * v ** 3)) * (0.94 + rnd() * 0.1);
        const o = ((y * px + j) * c.width + x * px + i) * 4;
        a[o] = r * s; a[o + 1] = gg * s; a[o + 2] = b * s; a[o + 3] = 255;
      }
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}
