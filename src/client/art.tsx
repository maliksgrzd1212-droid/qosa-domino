import arena from './media/ikon/arena.webp';
import banner from './media/ikon/banner.webp';
import bot from './media/ikon/bot.webp';
import budaq from './media/ikon/budaq.webp';
import dominolar from './media/ikon/dominolar.webp';
import dostlar from './media/ikon/dostlar.webp';
import gumus from './media/ikon/gumus.webp';
import hediyye from './media/ikon/hediyye.webp';
import kitab from './media/ikon/kitab.webp';
import kubok from './media/ikon/kubok.webp';
import liqa from './media/ikon/liqa.webp';
import oyun from './media/ikon/oyun.webp';
import profil from './media/ikon/profil.webp';
import qapi from './media/ikon/qapi.webp';
import qizil from './media/ikon/qizil.webp';
import tac from './media/ikon/tac.webp';
import telefon from './media/ikon/telefon.webp';
import vitrin from './media/ikon/vitrin.webp';
import yarat from './media/ikon/yarat.webp';
import yolka from './media/ikon/yolka.webp';
import yuzbir from './media/ikon/yuzbir.webp';

/** Bizim 3D render ikonlarımız (mənbəyi: tools/ikonlar.py) */
export const ART = { arena, banner, bot, budaq, dominolar, dostlar, gumus, hediyye, kitab, kubok, liqa, oyun, profil, qapi, qizil, tac, telefon, vitrin, yarat, yolka, yuzbir };
export type ArtName = keyof typeof ART;
export const Art = ({ n, s = 56, cls = '' }: { n: ArtName; s?: number; cls?: string }) => <img className={'art ' + cls} src={ART[n]} width={s} height={s} alt="" draggable={false} decoding="async" />;

/** Yeni il bəzəyi: 15 dekabrdan 10 yanvara qədər özü görünür, sonra özü yığışdırılır */
export const festive = (d = new Date()) => (d.getMonth() === 11 && d.getDate() >= 15) || (d.getMonth() === 0 && d.getDate() <= 10);
const LAMPS = ['#ff4d4d', '#ffc53d', '#3ddc84', '#4da3ff', '#ff6ad5'];
export function Festive() {
  if (!festive()) return null;
  return <div className="festive" aria-hidden="true"><svg viewBox="0 0 390 40" preserveAspectRatio="none"><path d="M0 8Q32 26 65 9T130 10T195 9T260 10T325 9T390 8" /></svg>
    {Array.from({ length: 14 }, (_, i) => <i key={i} style={{ left: `${(i + 0.5) * 7.14}%`, top: 11 + Math.abs(Math.sin(((i + 0.5) / 14) * Math.PI * 6)) * 6, color: LAMPS[i % 5], animationDelay: `${(i % 4) * -0.6}s` }} />)}<Art n="budaq" s={128} /></div>;
}
