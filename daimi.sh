#!/bin/sh
# Mac-da daimi server: Terminal bağlı olsa da işləyir, Mac açılanda özü başlayır, çöksə özü qalxır.
#   sh daimi.sh            serveri qur və başlat
#   sh daimi.sh link       dəyişməyən linki aç və göstər (Tailscale lazımdır)
#   sh daimi.sh yenile     yeni versiyanı endir və serveri yenidən başlat
#   sh daimi.sh yoxla      nə işləyir, nə yox
#   sh daimi.sh dayandir   serveri və linki söndür (hesablar silinmir)
AD=az.qosha.domino.server
PORT=3737
QEYD="$HOME/Library/Logs/qosa-domino.log"
PLIST="$HOME/Library/LaunchAgents/$AD.plist"
KOD=https://github.com/maliksgrzd1212-droid/qosa-domino/archive/refs/heads/main.tar.gz

xeta() { echo "✗ $*" >&2; exit 1; }
xml() { printf '%s' "$1" | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g'; }
saglam() { curl -fsS -m 3 "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; }
yuklu() { launchctl print "gui/$(id -u)/$AD" >/dev/null 2>&1; }
tailscale_tap() {
  for t in "$(command -v tailscale 2>/dev/null)" /usr/local/bin/tailscale /Applications/Tailscale.app/Contents/MacOS/Tailscale; do
    [ -n "$t" ] && [ -x "$t" ] && { TS="$t"; return 0; }
  done
  return 1
}
unvan() { "$TS" funnel status 2>/dev/null | grep -Eo 'https://[A-Za-z0-9.-]+\.ts\.net' | head -n 1; }

cixar() {
  yuklu || return 0
  launchctl bootout "gui/$(id -u)/$AD" 2>/dev/null
  i=0; while yuklu && [ $i -lt 15 ]; do sleep 1; i=$((i + 1)); done
  ! yuklu
}

qur() {
  NODE=$(command -v node) || xeta "Node.js 22 və ya yeni lazımdır: https://nodejs.org"
  [ "$("$NODE" -p 'process.versions.node.split(".")[0]')" -ge 22 ] || xeta "Node.js köhnədir ($("$NODE" -v)). 22 və ya yeni lazımdır: https://nodejs.org"
  [ -f dist/server.mjs ] || xeta "Əvvəl bunu yazın: npm ci && npm run build"
  cixar || xeta "Köhnə server dayanmadı. Mac-ı yenidən başladıb təkrar edin."
  if lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
    xeta "$PORT portu məşğuldur: oyun başqa Terminal pəncərəsində açıqdır. Orada Ctrl+C basın, sonra bu əmri təkrar edin."
  fi
  mkdir -p data "$HOME/Library/LaunchAgents" "$HOME/Library/Logs" || xeta "Qovluq yaradılmadı"
  cat > "$PLIST" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$AD</string>
  <key>ProgramArguments</key><array>
    <string>/usr/bin/caffeinate</string><string>-is</string>
    <string>$(xml "$NODE")</string><string>--disable-warning=ExperimentalWarning</string><string>dist/server.mjs</string>
  </array>
  <key>WorkingDirectory</key><string>$(xml "$PWD")</string>
  <key>EnvironmentVariables</key><dict><key>PORT</key><string>$PORT</string><key>DEMO_PURCHASES</key><string>1</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$(xml "$QEYD")</string>
  <key>StandardErrorPath</key><string>$(xml "$QEYD")</string>
</dict></plist>
XML
  launchctl bootstrap "gui/$(id -u)" "$PLIST" || xeta "Mac serveri qeydiyyata almadı. Ekrandakı yazını mənə göndərin."
  i=0; until saglam; do i=$((i + 1)); [ $i -lt 20 ] || xeta "Server cavab vermir. Səbəbi görmək üçün: tail -20 \"$QEYD\""; sleep 1; done
  echo "✓ Server işləyir: http://localhost:$PORT"
  echo "  Terminalı bağlaya bilərsiniz. Mac açılıb hesaba girəndə server özü başlayacaq."
}

link() {
  saglam || xeta "Server işləmir. Əvvəl yazın: sh daimi.sh"
  tailscale_tap || xeta "Tailscale tapılmadı. Quraşdırın: https://tailscale.com/download/mac"
  "$TS" status >/dev/null 2>&1 || xeta "Tailscale-ə girilməyib. Yuxarı paneldə Tailscale ikonundan daxil olun, sonra təkrar edin."
  # Linkdə kompüterin (və sahibinin) adı görünməsin
  "$TS" set --hostname=qosa || xeta "Ad dəyişmədi"
  echo "Brauzerdə icazə ünvanı çıxsa, açıb təsdiqləyin."
  "$TS" funnel --bg --https=443 "http://127.0.0.1:$PORT" || xeta "Link açılmadı. Ekrandakı yazını mənə göndərin."
  U=$(unvan); [ -n "$U" ] || xeta "Link hələ görünmür. 1 dəqiqə sonra yazın: sh daimi.sh yoxla"
  echo; echo "✓ Daimi linkiniz: $U"
  echo "  İlk dəfə açılması 10 dəqiqəyə qədər çəkə bilər."
}

yenile() {
  Y=$(mktemp -d) || xeta "Müvəqqəti qovluq yaradılmadı"
  curl -fL "$KOD" -o "$Y/k.tar.gz" || xeta "Endirilmədi, internetə baxın"
  tar xzf "$Y/k.tar.gz" --strip-components 1 -C "$PWD" || xeta "Arxiv açılmadı"
  rm -rf "$Y"
  npm ci && npm run build || xeta "Yığılmadı. Ekrandakı yazını mənə göndərin."
  exec sh ./daimi.sh
}

yoxla() {
  if saglam; then echo "✓ Server işləyir: http://localhost:$PORT"; else echo "✗ Server işləmir. Başlatmaq üçün: sh daimi.sh"; fi
  if yuklu; then echo "✓ Mac açılanda özü başlayacaq"; else echo "✗ Avtomatik başlama qurulmayıb"; fi
  if tailscale_tap; then U=$(unvan); if [ -n "$U" ]; then echo "✓ Link: $U"; else echo "✗ Link açılmayıb: sh daimi.sh link"; fi
  else echo "✗ Tailscale quraşdırılmayıb: https://tailscale.com/download/mac"; fi
}

dayandir() {
  if tailscale_tap; then "$TS" funnel --https=443 off >/dev/null 2>&1; fi
  cixar || xeta "Server dayanmadı"
  rm -f "$PLIST"; echo "✓ Dayandı. Hesablar data qovluğunda qalır."
}

cd "$(dirname "$0")" || exit 1
[ "$(uname)" = Darwin ] || xeta "Bu skript yalnız Mac üçündür"
case "${1:-qur}" in qur|link|yenile|yoxla|dayandir) "${1:-qur}"; exit $? ;; *) xeta "Belə əmr yoxdur: $1. Yaza bilərsiniz: qur, link, yenile, yoxla, dayandir" ;; esac
