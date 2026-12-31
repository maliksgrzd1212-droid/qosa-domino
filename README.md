# Qoşa Domino

Telefon 365 və 101: onlayn, dostla, botla. Bir server, bir veb-tətbiq, Android və iOS qabıqları.

## Dostla bu gün oynamaq

Lazım olan: kompüterdə [Node.js 22 və ya yeni](https://nodejs.org).

0. Kodu GitHub-dan götürmüsünüzsə, bir dəfə `npm ci && npm run build` edin. Göndərilən zip-də yığılmış server artıq var.
1. `basla.bat` (Windows) və ya `./basla.sh` (Mac, Linux) açın. Pəncərə açıq qalsın.
2. Dost başqa yerdədirsə, [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) quraşdırın və ikinci pəncərədə yazın:

   ```bash
   cloudflared tunnel --url http://localhost:3000
   ```

   Verdiyi `https://….trycloudflare.com` ünvanını hər iki telefonda açın. Eyni Wi-Fi-dasınızsa, tunel lazım deyil: serverin yazdığı `http://192.168…:3000` ünvanı kifayətdir (mikrofon yalnız https-də və APK-da açılır).
3. Biriniz **Oyun → Oyun yarat → Masanı qur**, **Dosta göndər** ilə linki atın. Dost linkə toxunub birbaşa masaya oturur (və ya **Mənə parol göndərilib** ilə parolu yazır).

Android demo APK-sı repoda yoxdur, `./scripts/apk.sh` ilə yığılır: quraşdırın, girişdə **Server** düyməsinə həmin ünvanı yazın. iPhone-da Safari ilə açın, Paylaş → Ana ekrana əlavə et.

Tunelin ünvanı hər dəfə dəyişir və kompüter sönəndə oyun dayanır.

### Mac-da daimi link

`sh daimi.sh` serveri arxa planda qurur: Terminal bağlı olsa da işləyir, Mac açılanda özü başlayır. `sh daimi.sh link` [Tailscale](https://tailscale.com/download/mac) ilə dəyişməyən `https://qosa.….ts.net` ünvanı verir, girənlərə Tailscale lazım deyil. `sh daimi.sh yenile` yeni versiyanı endirib qurur, `yoxla` vəziyyəti göstərir, `dayandir` hamısını söndürür. Mac yatanda oyun da dayanır; 24 saat işləyən ünvan üçün aşağıdakı «Server».

## Oyunda nə var

- İlk dəfə girənə 9 gedişlik dərs, dəvət linki, oyundan sonra eyni rəqiblərlə revanş.
- Balıq, 35 xal nokaut və qələbə üçün ayrı animasiya və səs.
- Hər əldən əvvəl əl masaya girib daşları qarışdırır. Bütün effektlər: Ayarlar → Effektlərə bax və ya `/?effektler`.
- Qrafika telefonun sürətinə özü uyğunlaşır (Ayarlar → Qrafika).
- Eyni iki hesab arasında gündə 6-dan artıq oyun reytinqə sayılmır. Server qəfil dayansa, yarımçıq oyunun girişi geri qayıdır.

## Kod

| Qovluq | Nə var |
|---|---|
| `src/shared` | Qaydalar, bot, masa: server və telefon eyni kodu işlədir |
| `src/server` | Hesab, masalar, dostlar, turnir, liqa, balans, admin API |
| `src/client` | Ekranlar, 3D masa, səs. `admin.html`, `sayt.html`, `mexfilik.html` |
| `tests` | Vahid və simulyasiya testləri, `e2e` iki telefon testi |

```bash
npm ci && npm test && npm run build && npm start
```

`npm run pentest` müvəqqəti serverə 102 hücum sınağı göndərir (əvvəl `npm run build`).

Şəkil və modellərin mənbəyi: [src/client/media/MENBE.md](src/client/media/MENBE.md).

`npm run e2e` iki brauzer telefonunu real masada oynadır (Playwright lazımdır).

## Server

`.env.example`-ı `.env` kimi kopyalayın. `ADMIN_PASSWORD` verilməsə və ya 10 simvoldan qısadırsa, `/admin` söndürülüdür. Paneldə 30 günlük qeydiyyat, aktivlik, oyun və geri qayıdış qrafikləri, bir də hamıya elan göndərmək var. Docker: `docker build -t qosa . && docker run -p 3000:3000 -v qosa:/data --env-file .env qosa`. Render üçün `render.yaml` hazırdır; pulsuz planda disk olmadığından hesablar yenidən başlayanda silinir.

Mağazadan əvvəl mütləq: `DEMO_PURCHASES=0`, https, proxy arxasında `TRUST_PROXY=1`, TURN serveri (mobil internetdə səs üçün), gündəlik baza nüsxəsi.

## Mobil

Android: Node 24, JDK 21, Android SDK 37 ilə `./scripts/apk.sh`. Demo APK http serverə icazə verir; mağaza yığımında `DEMO` qoymayın.
iOS: Mac-da `npx cap sync ios && npx cap open ios`.
