// icon.svg-dən bütün ikon və açılış şəkillərini yaradır: node scripts/icons.cjs (Playwright lazımdır)
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), svg = fs.readFileSync(path.join(root, 'src/client/public/icon.svg'), 'utf8');
const tile = svg.replace(/<rect width="64" height="64"[^>]*>/, '');
const full = svg.replace('rx="15"', 'rx="0"'), round = svg.replace('rx="15"', 'rx="32"');
const res = 'android/app/src/main/res/', jobs = [[full, 192, 192, 'src/client/public/icon-192.png', 1], [full, 512, 512, 'src/client/public/icon-512.png', 1], [full, 1024, 1024, 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', 1]];
for (const [d, k] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) {
  jobs.push([svg, 48 * k, 48 * k, `${res}mipmap-${d}/ic_launcher.png`, 1], [round, 48 * k, 48 * k, `${res}mipmap-${d}/ic_launcher_round.png`, 1], [tile, 108 * k, 108 * k, `${res}mipmap-${d}/ic_launcher_foreground.png`, 0.66]);
}
const png = (f) => { const b = fs.readFileSync(f); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
for (const d of fs.readdirSync(path.join(root, res)).filter((x) => /^drawable/.test(x))) { const f = `${res}${d}/splash.png`; if (fs.existsSync(path.join(root, f))) { const [w, h] = png(path.join(root, f)); jobs.push([tile, w, h, f, 0, true]); } }
for (const s of ['', '-1', '-2']) jobs.push([tile, 2732, 2732, `ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732${s}.png`, 0, true]);
(async () => {
  const b = await chromium.launch(), p = await b.newPage();
  for (const [s, w, h, f, k, splash] of jobs) {
    await p.setViewportSize({ width: w, height: h });
    const px = splash ? Math.min(w, h) * 0.3 : w * k;
    await p.setContent(`<style>body{margin:0;height:100vh;display:grid;place-items:center;background:${splash ? '#340b18' : 'transparent'}}svg{display:block;width:${px}px}</style>${s}`);
    await p.screenshot({ path: path.join(root, f), omitBackground: !splash });
  }
  await b.close(); console.log(jobs.length + ' şəkil');
})();
