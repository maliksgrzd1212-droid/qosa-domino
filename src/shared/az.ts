/** Sıra sayı: 1-ci, 3-cü, 6-cı, 9-cu … (şəkilçi son sözün saitinə uyğundur) */
export function nth(n: number): string {
  const u = n % 10, t = Math.floor(n / 10) % 10;
  const s = u ? ['ci', 'ci', 'cü', 'cü', 'ci', 'cı', 'ci', 'ci', 'cu'][u - 1] : t ? ['cu', 'ci', 'cu', 'cı', 'ci', 'cı', 'ci', 'ci', 'cı'][t - 1] : 'cü';
  return `${n}-${s}`;
}

const FOLD: Record<string, string> = { ə: 'e', ı: 'i', ş: 's', ç: 'c', ğ: 'g', ö: 'o', ü: 'u' };
/** Axtarış açarı: böyük/kiçik hərf və klaviatura fərqi rol oynamır (Rəşad = resad, İlkin = ilkin) */
export const fold = (s: string) => s.toLocaleLowerCase('az').normalize('NFC').replace(/[əışçğöü]/g, (c) => FOLD[c]).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
