import { useEffect, useRef, useState } from 'react';
import { AD_BELOW, AD_SECONDS, AD_SILVER, AVATARS, GOLD_PACKS, LEAGUES, SILVER_PACKS, type Me, type Msg, type PublicUser, type TourView } from '../../shared/proto.ts';
import type { Game } from '../../shared/engine.ts';
import { api, go, loadUnread, run, set, setGame, signedOut, startLesson, toast, useStore } from '../store.ts';
import { nth } from '../../shared/az.ts';
import { Art } from '../art.tsx';
import { gfx, setGfx } from '../quality.ts';
import { prefs, setPref } from '../sound.ts';
import { Avatar, Btn, Confirm, Empty, GAME, Gold, Icon, Loading, MODE, num, Page, Seg, share, Sheet, signed, Silver, Toggle, useLoad, useSprites } from '../ui.tsx';
import { Purse, ServerSheet } from './home.tsx';

const GameSeg = () => { const g = useStore((s) => s.game); return <Seg v={g} set={setGame} o={[['telefon', 'Telefon 365'], ['d101', '101']]} label="Oyun" />; };
const when = (t: number) => { const d = new Date(t), p = (n: number) => String(n).padStart(2, '0'), h = `${p(d.getHours())}:${p(d.getMinutes())}`; return d.toDateString() === new Date().toDateString() ? h : `${p(d.getDate())}.${p(d.getMonth() + 1)} ${h}`; };

type FTab = 'mine' | 'asks' | 'find';
export function Friends() {
  const rev = useStore((s) => s.friendsRev), dm = useStore((s) => s.dm), [t, setT] = useState<FTab>('mine');
  const [d, err, again] = useLoad(() => api('friends', {}), [rev, dm?.msg.id]), n = d?.incoming.length ?? 0;
  const answer = async (id: string, ok: boolean) => { await run(api('friendAnswer', { id, ok })); again(); void loadUnread(); };
  return <Page title="Dostlar" right={<Purse />}>
    <Seg v={t} set={setT} o={[['mine', d?.friends.length ? `Dostlar (${d.friends.length})` : 'Dostlar'], ['asks', n ? `Sorğular (${n})` : 'Sorğular'], ['find', 'Axtar']]} label="Bölmə" />
    {t !== 'find' && err && <Empty>{err}</Empty>}{t !== 'find' && !d && !err && <Loading />}
    {t === 'mine' && d && (d.friends.length ? <div className="cards">{d.friends.map((f) => <button type="button" className="tcard" key={f.id} onClick={() => go({ n: 'chat', id: f.id })}><span className={'dot' + (f.online ? ' on' : '')}><Avatar i={f.avatar} s={44} /></span><span className="grow"><b>{f.name}</b><small>{f.last ?? (f.online ? 'oyundadır' : 'oyunda deyil')}</small></span>{f.unread > 0 && <em className="badge">{f.unread}</em>}<Icon n="chat" s={20} /></button>)}</div>
      : <div className="empty"><Art n="dostlar" s={120} /><p>Hələ dostunuz yoxdur. Adla və ya kodla tapın, birlikdə oynayın.</p><Btn kind="tile" onClick={() => setT('find')}>Dost axtar</Btn></div>)}
    {t === 'asks' && d && <>{!n && !d.sent.length && <Empty>Gözləyən sorğu yoxdur.</Empty>}
      {n > 0 && <><h3>Sizə göndərilənlər</h3><div className="cards">{d.incoming.map((f) => <div className="tcard" key={f.id}><Avatar i={f.avatar} s={42} /><span className="grow"><b>{f.name}</b><small>{f.ratings.telefon.rating} reytinq</small></span><button type="button" className="round" aria-label={`${f.name}: rədd et`} onClick={() => void answer(f.id, false)}><Icon n="close" s={18} /></button><Btn kind="teal" onClick={() => void answer(f.id, true)}>Qəbul et</Btn></div>)}</div></>}
      {!!d.sent.length && <><h3>Cavab gözləyənlər</h3><div className="cards">{d.sent.map((f) => <div className="tcard" key={f.id}><Avatar i={f.avatar} s={42} /><b className="grow">{f.name}</b><Btn kind="quiet" onClick={async () => { await run(api('friendRemove', { id: f.id })); again(); }}>Geri götür</Btn></div>)}</div></>}</>}
    {t === 'find' && <Find rev={rev} />}
  </Page>;
}
/** Ada və ya dost koduna görə axtarış. Yazmağı dayandırandan sonra gedir ki, hər hərfdə sorğu olmasın. */
function Find({ rev }: { rev: number }) {
  const me = useStore((s) => s.me)!, [q, setQ] = useState(''), [r, setR] = useState<PublicUser[] | null>(null), [busy, setBusy] = useState(false), [n, again] = useState(0), v = q.trim();
  useEffect(() => {
    if (v.length < 2) { setR(null); setBusy(false); return; }
    let on = true; setBusy(true);
    const h = setTimeout(() => { api('friendSearch', { q: v }).then((x) => { if (on) setR(x); }, (e: Error) => { if (on) toast(e.message, true); }).finally(() => { if (on) setBusy(false); }); }, 320);
    return () => { on = false; clearTimeout(h); };
  }, [v, rev, n]);
  const copy = async () => { try { await navigator.clipboard.writeText(me.code); toast('Kod kopyalandı'); } catch { toast(`Kodunuz: ${me.code}`); } };
  const add = async (u: PublicUser) => { const x = await run(u.friend === 'incoming' ? api('friendAnswer', { id: u.id, ok: true }).then(() => 'friends' as const) : api('friendAdd', { id: u.id })); if (x) { toast(x === 'friends' ? `${u.name} artıq dostunuzdur` : 'Dostluq sorğusu göndərildi'); again((k) => k + 1); void loadUnread(); } };
  return <>
    <label className="find"><Icon n="search" s={21} /><input value={q} maxLength={16} placeholder="Ad və ya dost kodu" aria-label="Ad və ya dost kodu" type="search" enterKeyHint="search" autoCorrect="off" autoComplete="off" onChange={(e) => setQ(e.target.value)} /></label>
    {v.length >= 2 && (r?.length ? <div className="cards">{r.map((u) => <div className="tcard" key={u.id}><button type="button" className="who2" aria-label={`${u.name}: profil`} onClick={() => go({ n: 'user', id: u.id })}><span className={'dot' + (u.online ? ' on' : '')}><Avatar i={u.avatar} s={44} /></span><span className="grow"><b>{u.name}</b><small>{u.ratings.telefon.rating} reytinq, {LEAGUES[u.league]}</small></span></button>{u.friend === 'friends' ? <small>Dostunuz</small> : u.friend === 'sent' ? <small>Göndərilib</small> : <Btn kind="teal" onClick={() => void add(u)}>{u.friend === 'incoming' ? 'Qəbul et' : 'Əlavə et'}</Btn>}</div>)}</div> : busy || !r ? <Loading /> : <Empty>«{v}» tapılmadı. Adın əvvəlini və ya 6 işarəli kodu yazın.</Empty>)}
    <div className="cut codecard"><p>Eyni adda bir neçə oyunçu ola bilər. Dost kodu isə yalnız bir nəfərindir: kodunuzu dostunuza göndərin, sizi dərhal tapsın.</p><div className="mycode"><span><small>Sizin kodunuz</small><b>{me.code}</b></span><button type="button" className="round" aria-label="Kodu göndər" onClick={async () => { const x = await share('Qoşa', `Qoşa dominoda məni dostlara əlavə et. Kodum: ${me.code}`); if (x === 'copied') toast('Kod kopyalandı'); }}><Icon n="share" s={20} /></button><Btn kind="teal" onClick={() => void copy()}><Icon n="copy" s={18} />Kopyala</Btn></div></div></>;
}
export function Chat({ id }: { id: string }) {
  const dm = useStore((s) => s.dm), me = useStore((s) => s.me)!, [u] = useLoad<PublicUser>(() => api('user', { id }), [id]);
  const [l, setL] = useState<Msg[] | null>(null), [t, setT] = useState(''), end = useRef<HTMLDivElement>(null);
  useEffect(() => { api('dms', { id }).then((x) => { setL(x); void loadUnread(); }, (e: Error) => { setL([]); toast(e.message, true); }); }, [id, dm?.msg.id]);
  useEffect(() => { end.current?.scrollIntoView(); }, [l]);
  const send = async () => { const x = t.trim(); if (!x) return; setT(''); const m = await run(api('dm', { id, text: x })); if (m) setL((a) => [...(a ?? []), m]); else setT(x); };
  return <Page title={u?.name ?? 'Mesaj'} right={u && <button type="button" className="round" aria-label="Profil" onClick={() => go({ n: 'user', id })}><Avatar i={u.avatar} s={36} /></button>} foot={<form className="inline" onSubmit={(e) => { e.preventDefault(); void send(); }}><input value={t} maxLength={500} placeholder="Mesaj yazın" aria-label="Mesaj" onChange={(e) => setT(e.target.value)} /><Btn kind="teal" label="Göndər" disabled={!t.trim()} onClick={() => void send()}><Icon n="send" s={20} /></Btn></form>}>
    <div className="chat">{!l ? <Loading /> : !l.length ? <Empty>Hələ mesaj yoxdur. İlk salamı siz verin.</Empty> : l.map((m) => <p key={m.id} className={m.from === me.id ? 'my' : ''}>{m.text}<small>{when(m.at)}</small></p>)}<div ref={end} /></div></Page>;
}
export function User({ id }: { id: string }) {
  const rev = useStore((s) => s.friendsRev), [u, err, again] = useLoad<PublicUser>(() => api('user', { id }), [id, rev]), [ask, setAsk] = useState<'block' | 'report' | null>(null), [why, setWhy] = useState('');
  if (!u) return <Page title="Oyunçu">{err ? <Empty>{err}</Empty> : <Loading />}</Page>;
  return <Page title={u.name}><Card u={u} />
    <div className="stack">
      {u.friend === 'none' && <Btn kind="tile" cls="wide" onClick={async () => { if (await run(api('friendAdd', { id }))) { toast('Sorğu göndərildi'); again(); } }}>Dostluq göndər</Btn>}
      {u.friend === 'incoming' && <Btn kind="tile" cls="wide" onClick={async () => { await run(api('friendAnswer', { id, ok: true })); again(); }}>Dostluğu qəbul et</Btn>}
      {u.friend === 'sent' && <p className="hint">Dostluq sorğunuz cavab gözləyir.</p>}
      {u.friend === 'friends' && <Btn cls="wide" onClick={async () => { await run(api('friendRemove', { id })); again(); }}>Dostlardan çıxar</Btn>}
      <div className="row2"><Btn kind="quiet" onClick={() => setAsk('report')}><Icon n="flag" s={18} />Şikayət et</Btn><Btn kind="quiet" onClick={() => setAsk('block')}><Icon n="close" s={18} />Blokla</Btn></div></div>
    {ask === 'block' && <Confirm title={`${u.name} bloklansın?`} text="Bir-birinizə yaza və eyni masada otura bilməyəcəksiniz." yes="Blokla" no="Ləğv et" close={() => setAsk(null)} onYes={async () => { if (await run(api('block', { id }))) { toast('Oyunçu bloklandı'); set({ stack: [{ n: 'friends' }] }); } }} />}
    {ask === 'report' && <Sheet close={() => setAsk(null)} title="Şikayət"><textarea value={why} maxLength={300} rows={4} aria-label="Nə baş verdi" placeholder="Nə baş verdi?" onChange={(e) => setWhy(e.target.value)} /><Btn kind="tile" cls="wide" disabled={!why.trim()} onClick={async () => { if (await run(api('report', { id, reason: why }))) { toast('Şikayət göndərildi'); setAsk(null); setWhy(''); } }}>Göndər</Btn></Sheet>}
  </Page>;
}
function Card({ u }: { u: PublicUser | Me }) {
  const lvl = Math.floor(u.xp / 200) + 1;
  return <div className="pcard"><Avatar i={u.avatar} s={84} /><h2>{u.name}</h2><p>{LEAGUES[u.league]} liqası, {nth(lvl)} səviyyə{u.cups > 0 && `, ${u.cups} kubok`}</p><i className="xp"><i style={{ width: `${(u.xp % 200) / 2}%` }} /></i>
    <table><thead><tr><th /><th>Reytinq</th><th>Oyun</th><th>Qələbə</th><th>Dominant</th></tr></thead><tbody>{(['telefon', 'd101'] as Game[]).map((g) => <tr key={g}><th>{g === 'telefon' ? '365' : '101'}</th><td><b>{u.ratings[g].rating}</b></td><td>{u.ratings[g].games}</td><td>{u.ratings[g].wins}</td><td>{u.ratings[g].dominants}</td></tr>)}</tbody></table></div>;
}
export function Profile() {
  const me = useStore((s) => s.me)!, [edit, setEdit] = useState(false), [name, setName] = useState(me.name), [av, setAv] = useState(me.avatar);
  const L = ([['history', 'clock', 'Oyun tarixçəsi'], ['achievements', 'star', 'Nailiyyətlər'], ['leaders', 'bars', 'Liderlər'], ['rules', 'book', 'Qaydalar'], ['settings', 'gear', 'Ayarlar']] as const);
  return <Page title="Profil" right={<Purse />}><Card u={me} /><Btn cls="wide" onClick={() => setEdit(true)}>Adı və nişanı dəyiş</Btn>
    <nav className="list">{L.map(([n, i, t]) => <button type="button" className="item" key={n} onClick={() => go({ n })}><Icon n={i} /><span>{t}</span></button>)}</nav>
    {me.guest && <p className="hint">Qonaq hesabı bu telefona bağlıdır. Google və Apple girişi mağaza versiyasında hesabı yeni telefona köçürəcək.</p>}
    {edit && <Sheet close={() => setEdit(false)} title="Profil"><input value={name} maxLength={16} aria-label="Ad" onChange={(e) => setName(e.target.value)} /><div className="avs">{Array.from({ length: AVATARS }, (_, i) => <button type="button" key={i} aria-pressed={av === i} aria-label={`Nişan ${i + 1}`} onClick={() => setAv(i)}><Avatar i={i} s={52} /></button>)}</div><Btn kind="tile" cls="wide" onClick={async () => { const m = await run(api('profile', { name, avatar: av })); if (m) { set({ me: m }); setEdit(false); } }}>Yadda saxla</Btn></Sheet>}</Page>;
}
export function Settings() {
  const me = useStore((s) => s.me), [, re] = useState(0), [ask, setAsk] = useState<'del' | 'out' | 'srv' | null>(null);
  const t = (k: keyof typeof prefs, a: string, b?: string) => <Toggle v={prefs[k]} set={(v) => { setPref(k, v); re((x) => x + 1); }} title={a} text={b} />;
  return <Page title="Ayarlar"><div className="list">{t('sound', 'Səs', 'Daş şaqqıltısı və simlər')}{t('haptic', 'Titrəyiş')}{t('autoDraw', 'Avtomatik çəkim', 'Uyğun daş olmayanda bazardan özü çəkir')}</div>
    <div className="gfx"><h2>Qrafika</h2><Seg v={gfx.mode} set={(m) => { setGfx(m); re((x) => x + 1); }} o={[['auto', 'Avtomatik'], ['high', 'Tam'], ['light', 'Yüngül']]} label="Qrafika" /><p className="hint">{gfx.mode === 'auto' ? `Telefonun sürəti oyun zamanı ölçülür. İndi: ${['yüngül', 'orta', 'tam'][gfx.auto]}.` : gfx.mode === 'high' ? 'Ən yüksək keyfiyyət. Köhnə telefonu qızdıra bilər.' : 'Kölgəsiz və daha az pikselli. Batareyaya qənaət edir.'}</p><Btn kind="teal" cls="wide" onClick={() => go({ n: 'show' })}><Icon n="star" s={20} />Effektlərə bax</Btn></div>
    <div className="list"><button type="button" className="item" onClick={() => setAsk('srv')}><Icon n="gear" /><span>Server ünvanı</span></button>{me && <button type="button" className="item" onClick={() => setAsk('out')}><Icon n="exit" /><span>Hesabdan çıx</span></button>}{me && <button type="button" className="item danger" onClick={() => setAsk('del')}><Icon n="close" /><span>Hesabı sil</span></button>}</div>
    {ask === 'srv' && <ServerSheet close={() => setAsk(null)} />}
    {ask === 'out' && <Confirm title="Hesabdan çıxırsınız?" text={me?.guest ? 'Bu qonaq hesabıdır. Çıxandan sonra ona qayıtmaq olmayacaq.' : 'Yenidən girəndə hər şey yerində olacaq.'} yes="Çıx" onYes={async () => { await run(api('logout', {})); signedOut(); }} close={() => setAsk(null)} />}
    {ask === 'del' && <Confirm title="Hesab silinsin?" text="Reytinq, dostlar, mesajlar, gümüş və qızıl birdəfəlik silinir. Geri qaytarmaq olmur." yes="Birdəfəlik sil" no="Saxla" onYes={async () => { if (await run(api('deleteAccount', {}))) { signedOut(); toast('Hesab silindi'); } }} close={() => setAsk(null)} />}</Page>;
}
function Rows({ rows, up = 0, down = 0, plus }: { rows: { rank: number; id: string; name: string; avatar: number; value: number; me: boolean }[]; up?: number; down?: number; plus?: boolean }) {
  return <ol className="rows">{rows.map((r, i) => <li key={r.id} className={(r.me ? 'me ' : '') + (r.value > 0 && i < up ? 'up' : down && i >= rows.length - down ? 'down' : '')}><button type="button" disabled={r.me} onClick={() => go({ n: 'user', id: r.id })}><em>{r.rank}</em><Avatar i={r.avatar} s={36} /><b className="grow">{r.name}</b><strong>{plus ? signed(r.value) : num(r.value)}</strong></button></li>)}</ol>;
}
export function Leaders() {
  const g = useStore((s) => s.game), [per, setPer] = useState<'week' | 'month' | 'all'>('week'), [kind, setKind] = useState<'rating' | 'active'>('rating');
  const [r, err] = useLoad(() => api('leaders', { game: g, period: per, kind }), [g, per, kind]);
  return <Page title="Liderlər"><GameSeg /><Seg v={per} set={setPer} o={[['week', 'Bu həftə'], ['month', 'Bu ay'], ['all', 'Bütün vaxt']]} label="Müddət" /><Seg v={kind} set={setKind} o={[['rating', 'Reytinq'], ['active', 'Fəallıq']]} label="Cədvəl" />
    {err ? <Empty>{err}</Empty> : !r ? <Loading /> : r.length ? <Rows rows={r} plus={kind === 'rating' && per !== 'all'} /> : <Empty>Bu müddətdə hələ oyun oynanılmayıb. İlk yer boşdur.</Empty>}</Page>;
}
export function League() {
  const [d, err] = useLoad(() => api('league', {}), []);
  const left = d ? Math.max(0, d.endsAt - Date.now()) : 0;
  return <Page title="Həftəlik liqa">{err ? <Empty>{err}</Empty> : !d ? <Loading /> : <><ol className="tiers">{LEAGUES.map((l, i) => <li key={l} className={i === d.tier ? 'on' : i < d.tier ? 'done' : ''}>{l}</li>)}</ol><p className="hint">Canlı rəqiblə qələbə 3, məğlubiyyət 1 xaldır. {d.up > 0 && `Həftə sonunda ilk ${d.up} yer yuxarı liqaya qalxır. `}{d.down > 0 && `Son ${d.down} yer aşağı düşür. `}Qalıb: {Math.floor(left / 864e5)} gün {Math.floor((left % 864e5) / 36e5)} saat.</p><Rows rows={d.rows} up={d.up} down={d.down} /></>}</Page>;
}
export function History() {
  const [r, err] = useLoad(() => api('history', {}), []);
  return <Page title="Oyun tarixçəsi">{err ? <Empty>{err}</Empty> : !r ? <Loading /> : !r.length ? <Empty>Hələ oyun yoxdur. Bitirdiyiniz onlayn oyunlar burada görünəcək.</Empty> : <div className="cards">{r.map((h) => <article key={h.id} className={'hist' + (h.won ? ' won' : '')}><div><b>{h.won ? (h.dominant ? 'Dominant qələbə' : 'Qələbə') : 'Məğlubiyyət'}</b><small>{GAME[h.game]}, {MODE[h.mode]}, {when(h.at)}</small><small>{h.players.map((p) => p.name).join(', ')}</small></div><div><strong>{[h.scores[h.team], ...h.scores.filter((_, i) => i !== h.team)].join(' : ')}</strong><small>{h.delta ? signed(h.delta) : ''}</small></div></article>)}</div>}</Page>;
}
export function Achievements() {
  const [r, err] = useLoad(() => api('achievements', {}), []);
  return <Page title="Nailiyyətlər">{err ? <Empty>{err}</Empty> : !r ? <Loading /> : <div className="cards">{r.map((a, i) => <article key={a.key} className={'ach' + (a.have >= a.goal ? ' done' : '')}><Avatar i={i} s={46} /><div className="grow"><b>{a.title}</b><small>{a.text}</small><i className="xp"><i style={{ width: `${(a.have / a.goal) * 100}%` }} /></i></div><small>{a.have >= a.goal ? <Icon n="check" /> : `${num(a.have)}/${num(a.goal)}`}</small></article>)}</div>}</Page>;
}
export function Shop() {
  const me = useStore((s) => s.me)!, cfg = useStore((s) => s.config), [ad, setAd] = useState<{ nonce: string; left: number } | null>(null);
  useEffect(() => { if (!ad || ad.left <= 0) return; const h = setTimeout(() => setAd({ ...ad, left: ad.left - 1 }), 1000); return () => clearTimeout(h); }, [ad]);
  const got = (m: Me | undefined, t: string) => { if (m) { set({ me: m }); toast(t); } };
  return <Page title="Mağaza" right={<Purse />}>
    <button type="button" className="adcard" disabled={me.silver >= AD_BELOW} onClick={async () => { const nonce = await run(api('adStart', {})); if (nonce) setAd({ nonce, left: AD_SECONDS }); }}><Icon n="film" s={30} /><span className="grow"><b>Reklam izlə</b><small>{me.silver >= AD_BELOW ? `Balans ${num(AD_BELOW)} gümüşdən az olanda açılır` : 'Gündə 10 dəfəyə qədər'}</small></span><strong><Silver />+{AD_SILVER}</strong></button>
    <h3>Gümüş</h3><div className="packs">{SILVER_PACKS.map((p) => <button type="button" key={p.id} onClick={async () => got(await run(api('buySilver', { id: p.id })), `${num(p.silver)} gümüş əlavə olundu`)}><Silver s={34} /><b>{num(p.silver)}</b><span><Gold s={15} />{p.gold}</span></button>)}</div>
    <h3>Qızıl</h3><div className="packs">{GOLD_PACKS.map((p) => <button type="button" key={p.id} onClick={async () => got(await run(api('buyGold', { id: p.id })), `${p.gold} qızıl əlavə olundu`)}><Gold s={34} /><b>{p.gold}</b><span>{cfg?.demoPurchases ? 'Demo: pulsuz' : p.price}</span></button>)}</div>
    <p className="hint">Gümüş və qızıl yalnız oyun içindədir, real pula çevrilmir. Oyunun nəticəsinə görə heç kimə gümüş və ya qızıl verilmir.</p>
    {ad && <div className="ad" role="dialog" aria-label="Reklam"><p>Burada reklam göstəriləcək</p><small>Demo versiya: AdMob mağaza hesabı açılandan sonra qoşulur</small>{ad.left > 0 ? <strong>{ad.left}</strong> : <Btn kind="tile" onClick={async () => { const n = ad.nonce; setAd(null); got(await run(api('adClaim', { nonce: n })), `${AD_SILVER} gümüş qazandınız`); }}>+{AD_SILVER} gümüşü götür</Btn>}</div>}</Page>;
}
export function Tours() {
  const g = useStore((s) => s.game), live = useStore((s) => s.tours), [r, err, again] = useLoad(() => api('tours', { game: g }), [g, live]);
  useEffect(() => { const h = setInterval(again, 5000); return () => clearInterval(h); }, []);
  return <Page title="Turnirlər" right={<Purse />}><GameSeg /><p className="hint">8 oyunçu, təkbətək, uduzan çıxır. Çempiona kubok yazılır.</p>{err ? <Empty>{err}</Empty> : !r ? <Loading /> : <div className="cards">{r.map((t) => <TourCard t={live[t.id]?.status === t.status ? { ...t, ...live[t.id] } : t} key={t.id} />)}</div>}</Page>;
}
function TourCard({ t }: { t: TourView }) {
  return <article className={'tour ' + t.status}><div className="grow"><b>{t.status === 'open' ? 'Qeydiyyat açıqdır' : t.status === 'live' ? 'Oyunlar gedir' : `Çempion: ${t.champion}`}</b><small>{t.status === 'open' ? `${t.players.length}/${t.size} oyunçu, giriş ${t.fee} gümüş` : GAME[t.game]}</small></div>
    {t.status === 'open' && !t.joined ? <Btn kind="tile" onClick={async () => { if (await run(api('tourJoin', { id: t.id }))) go({ n: 'tour', id: t.id }); }}>Qoşul</Btn> : <Btn onClick={() => go({ n: 'tour', id: t.id })}>{t.joined ? 'Mənim turnirim' : 'Cədvəl'}</Btn>}</article>;
}
export function Tour({ id }: { id: string }) {
  const g = useStore((s) => s.game), live = useStore((s) => s.tours[id]), [r, , again] = useLoad(() => api('tours', { game: g }), [g]), [, tick] = useState(0), at = useRef(Date.now());
  useEffect(() => { at.current = Date.now(); }, [live]);
  useEffect(() => { const h = setInterval(() => tick((x) => x + 1), 1000), k = setInterval(again, 6000); return () => { clearInterval(h); clearInterval(k); }; }, []);
  const t = live ?? r?.find((x) => x.id === id);
  if (!t) return <Page title="Turnir"><Loading /></Page>;
  const s = t.startsIn === null ? null : Math.max(0, Math.ceil((t.startsIn - (Date.now() - at.current)) / 1000));
  const names = ['Dörddəbir final', 'Yarımfinal', 'Final'];
  return <Page title={`Turnir, ${GAME[t.game]}`} foot={t.status === 'open' && t.joined ? <Btn cls="wide" onClick={async () => { if (await run(api('tourLeave', { id }))) again(); }}>Qeydiyyatdan çıx</Btn> : undefined}>
    {t.status === 'open' ? <><div className="count"><strong>{s ?? '–'}</strong><p>saniyəyə başlayır. Boş yerlərə bot oturur.</p></div><div className="cards">{Array.from({ length: t.size }, (_, i) => { const p = t.players[i]; return <div className={'tcard' + (p ? '' : ' free')} key={i}>{p ? <><Avatar i={p.avatar} s={36} /><b>{p.name}</b></> : <span>Boş yer</span>}</div>; })}</div></>
      : <>{t.status === 'done' ? <div className="champ"><Icon n="cup" s={56} /><h2>{t.champion}</h2><p>Turnirin çempionu</p></div> : <p className="hint">{t.out ? 'Turnirdən çıxdınız. Oyunların davamını izləyin.' : t.joined ? 'Növbəti oyun hazır olanda masa özü açılacaq.' : 'Oyunlar gedir.'}</p>}
        <div className="bracket">{t.rounds.map((rd, i) => <div key={i}><h3>{names[i]}</h3>{rd.map((m, k) => <div className={'match' + (m.live ? ' live' : '')} key={k}><span className={m.winner === 0 ? 'w' : m.winner === 1 ? 'l' : ''}>{m.a ?? 'gözlənilir'}</span><span className={m.winner === 1 ? 'w' : m.winner === 0 ? 'l' : ''}>{m.b ?? 'gözlənilir'}</span></div>)}</div>)}</div></>}</Page>;
}
export function Rules() {
  const g = useStore((s) => s.game), sp = useSprites();
  const T = ({ t, r = 0 }: { t: number; r?: number }) => (sp ? <img src={sp[t]} alt="" style={r ? { transform: `rotate(${r}deg)`, margin: '0 17px' } : undefined} /> : null);
  const A: [string, string[]][] = g === 'telefon' ? [
    ['Başlama', ['Hərəyə 7 daş paylanır, qalanı bazardır. 4 nəfərdə bazar olmur.', 'İlk əli 3-2 açır. O yoxdursa 1-1, 2-2 … 6-6, sonra 0-0, sonra ən kiçik daş.', 'Sonrakı əlləri əvvəlki əli bitirən (bağlı əldə bağlayan) istədiyi daşla açır.', 'Açılış daşı xal yazmır. İkinci əldən başlayaraq yalnız 5-5 açılışı 10 xaldır.', 'Parada açılışa rəqiblərin heç birində cavab yoxdursa, əl yenidən paylanır.']],
    ['Xal', ['Hər gedişdən sonra açıq ucların cəmi 5-ə bölünürsə, o qədər xal yazılır. Ucdakı qoşa iki üzü ilə sayılır.', 'Sağı-solu ilk tutulan qoşa telefondur: yuxarı və aşağı iki yeni uc açılır. Boş qollar cəmə girmir.', 'Bir neçə qoşanı eyni anda atmaq olar, amma yalnız birlikdə xal yazırsa.', 'Bir gedişdə düz 35 xal nokautdur, oyun dərhal bitir.']],
    ['Bazar', ['Uyğun daş yoxdursa, tapılana qədər bazardan çəkilir. Son daşa toxunulmur.', 'Uyğun daş varkən bazardan çəkmək olmaz. Bazar bitibsə, növbə keçir.']],
    ['Əlin və oyunun sonu', ['Əli bitirən rəqiblərin əlində qalan xalı yuxarı 5-ə yuvarlayıb alır.', 'Heç kimin gedişi qalmasa, masa bağlanır (balıq): ən az xalı olan tərəf qazanır.', '300-ə çatan tərəf əl bonusu almır, qalanını gedişlə yığır.', '365 keçiləndə əl sona qədər oynanılır, xalı çox olan qalibdir.', 'Uduzan Dominant həddinə çatmayıbsa, qələbə reytinqdə ikiqat sayılır.']],
  ] : [
    ['Başlama', ['Hərəyə 7 daş paylanır, qalanı bazardır.', 'İlk əli ən kiçik qoşa açır: 1-1 … 6-6, sonra 0-0. Heç kimdə qoşa yoxdursa, bazardan açılış çəkimi olur.', 'Sonrakı əlləri əvvəlki əli bitirən istədiyi daşla açır.']],
    ['Gediş', ['Lövhənin yalnız sol və sağ ucu var, telefon qoşası yoxdur.', 'Uyğun daş yoxdursa, bazardan çəkilir. Son daşa toxunulmur.', '«Əlində ola-ola bazar» açıqdırsa, uyğun daş varkən də çəkmək olar.']],
    ['Xal', ['Uclardan xal yazılmır. Əli bitirən rəqiblərin əlində qalan xalı olduğu kimi alır.', 'Əldə tək 0-0 qalıbsa, 10 xal sayılır.', '13 qaydası: hesab 13 xalda açılır. Kiçik qazanclar yığılır, rəqib xal alanda yanır.', 'Bağlı əldə xallar bərabərdirsə, xal banka düşür və hesabı açıq olan növbəti qalibə yazılır.']],
    ['Oyunun sonu', ['101-ə birinci çatan qalibdir.', 'Uduzan 0-da qalıbsa, bu Dominant qələbədir.']],
  ];
  return <Page title="Qaydalar"><Btn kind="teal" cls="wide" onClick={() => startLesson()}><Icon n="play" s={20} />Masada öyrən</Btn><GameSeg />{g === 'telefon' && <div className="example"><div><T t={27} /><T t={21} r={90} /></div><p>12 + 3 = <b>15 xal</b></p></div>}{A.map(([h, l]) => <section className="rule" key={h}><h2>{h}</h2><ul>{l.map((x) => <li key={x}>{x}</li>)}</ul></section>)}</Page>;
}
