import type { Config } from '../shared/proto.ts';

/** Parollu masada səsli danışıq: telefonlar arasında birbaşa WebRTC, server yalnız siqnalı ötürür. */
export class Voice {
  private pcs = new Map<number, RTCPeerConnection>();
  private audio = new Map<number, HTMLAudioElement>();
  private ice = new Map<number, RTCIceCandidateInit[]>();
  private mic: MediaStream | null = null;
  on = false;
  constructor(private me: number, private cfg: Config['iceServers'], private signal: (to: number, data: unknown) => void) {}

  async start() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Bu brauzerdə mikrofon yalnız https ünvanında işləyir');
    try { this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch { throw new Error('Mikrofona icazə verilmədi. Telefonun ayarlarından icazəni açın'); }
    this.on = true;
  }
  stop() {
    this.on = false;
    this.mic?.getTracks().forEach((t) => t.stop()); this.mic = null;
    for (const s of [...this.pcs.keys()]) this.drop(s);
  }
  private drop(s: number) { this.pcs.get(s)?.close(); this.pcs.delete(s); this.ice.delete(s); const a = this.audio.get(s); if (a) { a.srcObject = null; a.remove(); } this.audio.delete(s); }

  /** Kimlərin səsi açıqdır. Kiçik nömrəli yer təklif göndərir ki, iki təklif toqquşmasın. */
  async peers(on: boolean[]) {
    if (!this.on) return;
    on.forEach((x, s) => { if (!x) this.drop(s); });
    for (let s = 0; s < on.length; s++) if (on[s] && s !== this.me && this.me < s && !this.pcs.has(s)) {
      const pc = this.pc(s);
      await pc.setLocalDescription(await pc.createOffer());
      this.signal(s, { d: pc.localDescription });
    }
  }
  private pc(s: number) {
    this.drop(s);
    const pc = new RTCPeerConnection({ iceServers: this.cfg });
    this.pcs.set(s, pc); this.ice.set(s, []);
    this.mic?.getTracks().forEach((t) => pc.addTrack(t, this.mic!));
    pc.onicecandidate = (e) => { if (e.candidate) this.signal(s, { c: e.candidate }); };
    pc.ontrack = (e) => {
      const a = this.audio.get(s) ?? document.createElement('audio');
      a.autoplay = true; a.setAttribute('playsinline', ''); a.srcObject = e.streams[0];
      document.body.append(a); this.audio.set(s, a); void a.play().catch(() => {});
    };
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' && this.me < s) pc.restartIce(); };
    pc.onnegotiationneeded = async () => {
      if (this.me > s || !pc.remoteDescription) return;
      await pc.setLocalDescription(await pc.createOffer()); this.signal(s, { d: pc.localDescription });
    };
    return pc;
  }
  async receive(s: number, data: unknown) {
    if (!this.on) return;
    const m = data as { d?: RTCSessionDescriptionInit; c?: RTCIceCandidateInit };
    try {
      if (m.d?.type === 'offer') {
        const old = this.pcs.get(s);
        const pc = old && old.connectionState !== 'closed' ? old : this.pc(s);
        await pc.setRemoteDescription(m.d); await this.flush(s, pc);
        await pc.setLocalDescription(await pc.createAnswer());
        this.signal(s, { d: pc.localDescription });
      } else if (m.d?.type === 'answer') { const pc = this.pcs.get(s); if (pc) { await pc.setRemoteDescription(m.d); await this.flush(s, pc); } }
      else if (m.c) { const pc = this.pcs.get(s); if (pc?.remoteDescription) await pc.addIceCandidate(m.c); else (this.ice.get(s) ?? this.ice.set(s, []).get(s)!).push(m.c); }
    } catch (e) { console.warn('Səs bağlantısı', e); }
  }
  private async flush(s: number, pc: RTCPeerConnection) { for (const c of this.ice.get(s) ?? []) await pc.addIceCandidate(c); this.ice.set(s, []); }
}
