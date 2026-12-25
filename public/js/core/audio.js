class SoundManager {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    try { localStorage.removeItem('meong_soccer_muted'); } catch {}
    this.muted = false;

    const autoUnlock = () => this.unlock();
    window.addEventListener('pointerdown', autoUnlock, { passive: true });
    window.addEventListener('keydown', autoUnlock, { passive: true });
    window.addEventListener('click', autoUnlock, { passive: true });
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(this.ctx.destination);
      this.noiseBuffer = this.createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  createNoiseBuffer() {
    const sampleRate = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, sampleRate * 1.2, sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    // 최초 접속 시 항상 소리 ON으로 시작하도록 음소거 상태를 영구 저장하지 않음
    if (this.master && this.ctx) {
      this.master.gain.setValueAtTime(this.muted ? 0 : 0.55, this.ctx.currentTime);
    }
    return this.muted;
  }

  toggleMute() {
    this.unlock();
    return this.setMuted(!this.muted);
  }

  ready() {
    if (this.muted) return false;
    if (!this.ctx) {
      this.unlock();
    } else if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  tone(freq, endFreq, dur, type = 'sine', gainVal = 0.25, delay = 0) {
    if (!this.ready()) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainVal, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  noise(dur, filterType, freq, q, gainVal = 0.25, delay = 0, endFreq = null) {
    if (!this.ready() || !this.noiseBuffer) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, t);
    if (endFreq) filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t + dur);
    filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainVal, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  // 심판 호루라기 (트릴 진동음)
  whistle(dur = 0.32, delay = 0, pitch = 2850) {
    if (!this.ready()) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const g = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitch, t);
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(32, t);
    lfoGain.gain.setValueAtTime(110, t);

    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.24, t + 0.02);
    g.gain.setValueAtTime(0.22, t + Math.max(0.03, dur - 0.05));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    lfo.start(t);
    osc.stop(t + dur + 0.03);
    lfo.stop(t + dur + 0.03);
  }

  playClick() {
    this.tone(680, 920, 0.06, 'triangle', 0.16);
  }

  playCountdown(isGo = false) {
    if (isGo) this.whistle(0.38, 0, 2900);
    else this.tone(540, 540, 0.09, 'square', 0.14);
  }

  playGoldenGoalWhistle() {
    this.whistle(0.22, 0, 2950);
    this.whistle(0.45, 0.28, 3050);
  }

  playFulltime(won = true) {
    this.whistle(0.2, 0, 2850);
    this.whistle(0.2, 0.26, 2850);
    this.whistle(0.62, 0.54, 2950);
    if (won) {
      [523, 659, 784, 1046].forEach((f, i) => this.tone(f, f, 0.24, 'triangle', 0.2, 0.85 + i * 0.11));
    }
  }

  playPass(isThrough = false) {
    this.tone(isThrough ? 240 : 195, 72, 0.11, 'triangle', 0.34);
    this.noise(0.07, 'bandpass', isThrough ? 1900 : 1200, 1.8, 0.16);
    if (isThrough) this.tone(520, 880, 0.12, 'sine', 0.12, 0.02);
  }

  playCross() {
    this.tone(220, 68, 0.14, 'triangle', 0.35);
    this.noise(0.24, 'bandpass', 700, 1.5, 0.2, 0.02, 2200);
  }

  playShot(isPower = false) {
    this.tone(isPower ? 180 : 155, 42, isPower ? 0.22 : 0.15, 'sine', isPower ? 0.5 : 0.38);
    this.noise(isPower ? 0.18 : 0.1, 'lowpass', isPower ? 2600 : 1600, 1, isPower ? 0.35 : 0.22);
    if (isPower) this.tone(420, 120, 0.18, 'sawtooth', 0.16);
  }

  playAerial(isOverhead = false) {
    this.tone(isOverhead ? 260 : 210, 55, 0.19, 'triangle', 0.44);
    this.noise(0.16, 'bandpass', isOverhead ? 2400 : 1500, 1.2, 0.28);
    if (isOverhead) this.tone(620, 980, 0.14, 'sine', 0.18, 0.03);
  }

  playDash() {
    this.noise(0.16, 'bandpass', 900, 1.6, 0.18, 0, 2600);
  }

  playSlide() {
    this.noise(0.28, 'bandpass', 1400, 0.9, 0.22, 0, 480);
  }

  playTackle() {
    this.tone(160, 48, 0.14, 'triangle', 0.36);
    this.noise(0.11, 'lowpass', 1100, 1, 0.26);
    this.tone(720, 440, 0.12, 'sine', 0.12, 0.04);
  }

  playSave(isSuper = false) {
    this.tone(185, 85, 0.12, 'triangle', 0.34);
    this.noise(0.09, 'lowpass', 900, 1, 0.25);
    if (isSuper) {
      this.tone(784, 1175, 0.18, 'triangle', 0.2, 0.03);
    }
  }

  playPost() {
    this.tone(920, 880, 0.34, 'triangle', 0.26);
    this.tone(1390, 1340, 0.24, 'sine', 0.16);
  }

  playWall() {
    this.tone(140, 62, 0.09, 'sine', 0.22);
  }

  playIceShatter() {
    [1850, 2400, 3100, 1520].forEach((f, i) => {
      this.tone(f, f * 0.72, 0.11, 'triangle', 0.13, i * 0.025);
    });
    this.noise(0.16, 'highpass', 3200, 1.2, 0.2);
  }

  playSpecial(type) {
    // 공통 필살기 컷인 차징음
    this.tone(320, 1280, 0.26, 'sawtooth', 0.14);
    this.tone(640, 1560, 0.24, 'triangle', 0.14, 0.04);

    if (type === 'fire') {
      this.tone(130, 36, 0.42, 'sawtooth', 0.34, 0.06);
      this.noise(0.45, 'lowpass', 1200, 1.2, 0.38, 0.06, 260);
    } else if (type === 'blizzard') {
      this.noise(0.55, 'bandpass', 2400, 2.2, 0.3, 0.05, 900);
      [1480, 1980, 2640].forEach((f, i) => this.tone(f, f * 1.15, 0.18, 'sine', 0.12, 0.06 + i * 0.05));
    } else if (type === 'lightning') {
      [1600, 920, 2100, 1180, 2500].forEach((f, i) => {
        this.tone(f, f * 0.55, 0.07, 'sawtooth', 0.16, 0.05 + i * 0.045);
      });
      this.noise(0.26, 'highpass', 2800, 1, 0.22, 0.06);
    } else if (type === 'eagle') {
      // 독수리 비상 하이피치 울음 + 상승 바람
      this.tone(1750, 2480, 0.18, 'sawtooth', 0.13, 0.08);
      this.tone(2480, 1420, 0.26, 'triangle', 0.15, 0.24);
      this.noise(0.38, 'bandpass', 1100, 1.5, 0.22, 0.06, 2800);
    }
  }

  playEagleDive() {
    this.tone(2200, 620, 0.28, 'sawtooth', 0.16);
    this.noise(0.28, 'bandpass', 2600, 1.4, 0.26, 0, 520);
  }

  playGoal() {
    // 관중 함성 스웰
    this.noise(1.15, 'bandpass', 950, 0.7, 0.26, 0, 1450);
    // 아케이드 득점 팡파레
    const notes = [523, 659, 784, 1046];
    notes.forEach((f, i) => this.tone(f, f, 0.22, 'triangle', 0.22, i * 0.09));
    // 귀여운 강아지 환호 ("멍! 멍!")
    this.tone(420, 260, 0.09, 'sawtooth', 0.14, 0.42);
    this.tone(490, 290, 0.11, 'sawtooth', 0.15, 0.56);
  }
}

export const sfx = new SoundManager();
