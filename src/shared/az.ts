/** Sıra sayı: 1-ci, 3-cü, 6-cı, 9-cu … (şəkilçi son sözün saitinə uyğundur) */
export function nth(n: number): string {
  const u = n % 10, t = Math.floor(n / 10) % 10;
  const s = u ? ['ci', 'ci', 'cü', 'cü', 'ci', 'cı', 'ci', 'ci', 'cu'][u - 1] : t ? ['cu', 'ci', 'cu', 'cı', 'ci', 'cı', 'ci', 'ci', 'cı'][t - 1] : 'cü';
  return `${n}-${s}`;
}
