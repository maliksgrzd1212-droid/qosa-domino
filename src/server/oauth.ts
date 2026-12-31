import { createPublicKey, verify, type webcrypto } from 'node:crypto';

const P = {
  google: { jwks: 'https://www.googleapis.com/oauth2/v3/certs', iss: ['https://accounts.google.com', 'accounts.google.com'] },
  apple: { jwks: 'https://appleid.apple.com/auth/keys', iss: ['https://appleid.apple.com'] },
} as const;
type Jwk = webcrypto.JsonWebKey & { kid: string };
const cache = new Map<string, { at: number; keys: Jwk[] }>();

async function keys(url: string, fresh = false): Promise<Jwk[]> {
  const c = cache.get(url);
  if (c && Date.now() - c.at < (fresh ? 60e3 : 3600e3)) return c.keys;
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('JWKS alınmadı');
  const k = ((await r.json()) as { keys: Jwk[] }).keys;
  cache.set(url, { at: Date.now(), keys: k });
  return k;
}

/** Google/Apple ID tokenini yoxlayır: imza, alqoritm, iss, aud, exp və nonce. */
export async function verifyIdToken(provider: 'google' | 'apple', token: string, audiences: string[], nonce: string) {
  const [h, b, s, extra] = token.split('.');
  if (!h || !b || !s || extra !== undefined) throw new Error('Token formatı səhvdir');
  const json = (x: string) => JSON.parse(Buffer.from(x, 'base64url').toString()) as Record<string, unknown>;
  const head = json(h);
  if (head.alg !== 'RS256') throw new Error('Alqoritm qəbul olunmur');
  const find = (ks: Jwk[]) => ks.find((k) => k.kid === head.kid);
  const jwk = find(await keys(P[provider].jwks)) ?? find(await keys(P[provider].jwks, true));
  if (!jwk) throw new Error('Açar tapılmadı');
  if (!verify('RSA-SHA256', Buffer.from(`${h}.${b}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(s, 'base64url'))) throw new Error('İmza səhvdir');
  const c = json(b);
  const now = Date.now() / 1000;
  if (!(P[provider].iss as readonly string[]).includes(String(c.iss))) throw new Error('iss səhvdir');
  if (!audiences.includes(String(c.aud))) throw new Error('aud səhvdir');
  if (typeof c.exp !== 'number' || c.exp < now - 30) throw new Error('Tokenin vaxtı bitib');
  if (c.nonce !== nonce) throw new Error('nonce səhvdir');
  if (typeof c.sub !== 'string' || !c.sub) throw new Error('sub yoxdur');
  return { sub: c.sub, name: typeof c.name === 'string' ? c.name : undefined };
}
