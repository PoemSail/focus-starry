export interface SoundscapeDef {
  id: string;
  name: string;
  enName: string;
  desc: string;
  accent: string;
}

export const SOUNDSCAPES: SoundscapeDef[] = [
  {
    id: 'deep_space',
    name: '深空星语',
    enName: 'Deep Space',
    desc: '低频宇宙脉冲与柔和泛音，像漂浮在无重力的夜幕中',
    accent: '#818cf8',
  },
  {
    id: 'night_rain',
    name: '静夜微雨',
    enName: 'Night Rain',
    desc: '细密绵长的窗外夜雨，天然隔离环境杂音',
    accent: '#38bdf8',
  },
  {
    id: 'warm_hearth',
    name: '暖炉微光',
    enName: 'Warm Hearth',
    desc: '低沉舒缓的篝火暖流与轻柔柴火声',
    accent: '#fb923c',
  },
  {
    id: 'ocean_tide',
    name: '海浪潮汐',
    enName: 'Ocean Tide',
    desc: '以呼吸节奏缓慢起伏的远海浪潮',
    accent: '#2dd4bf',
  },
  {
    id: 'cosmic_pink',
    name: '宇宙粉噪',
    enName: 'Cosmic Pink',
    desc: '柔和均衡的粉红噪声，适合深度读写与编程心流',
    accent: '#c084fc',
  },
  {
    id: 'pine_wind',
    name: '森林夜风',
    enName: 'Night Pines',
    desc: '掠过松林的清风与远处空灵星铃',
    accent: '#34d399',
  },
];

/**
 * 100% offline procedural Web Audio API soundscape & SFX synthesizer.
 * Zero external audio assets needed, clean smooth fades, low CPU.
 */
class CosmicAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeNodes: AudioNode[] = [];
  private activeIntervals: number[] = [];
  private currentId: string | null = null;
  private playing = false;
  private volume = 0.45;
  private listeners = new Set<(playing: boolean) => void>();

  private notifyListeners(): void {
    for (const cb of this.listeners) {
      try {
        cb(this.playing);
      } catch {}
    }
  }

  subscribe(listener: (playing: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext, type: 'white' | 'pink' | 'brown'): AudioBuffer {
    const length = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const out = buffer.getChannelData(ch);
      if (type === 'white') {
        for (let i = 0; i < length; i++) out[i] = Math.random() * 2 - 1;
      } else if (type === 'pink') {
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < length; i++) {
          const w = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + w * 0.0555179;
          b1 = 0.99332 * b1 + w * 0.0750759;
          b2 = 0.96900 * b2 + w * 0.1538520;
          b3 = 0.86650 * b3 + w * 0.3104856;
          b4 = 0.55000 * b4 + w * 0.5329522;
          b5 = -0.7616 * b5 - w * 0.0168980;
          out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.09;
          b6 = w * 0.115926;
        }
      } else {
        let last = 0;
        for (let i = 0; i < length; i++) {
          const w = Math.random() * 2 - 1;
          last = (last + 0.02 * w) / 1.02;
          out[i] = last * 2.8;
        }
      }
    }
    return buffer;
  }

  private clearActiveNodes(): void {
    for (const id of this.activeIntervals) window.clearInterval(id);
    this.activeIntervals = [];
    for (const node of this.activeNodes) {
      try {
        if ('stop' in node && typeof (node as AudioScheduledSourceNode).stop === 'function') {
          (node as AudioScheduledSourceNode).stop();
        }
        node.disconnect();
      } catch {}
    }
    this.activeNodes = [];
  }

  start(soundscapeId: string, volume = this.volume): void {
    const ctx = this.ensureContext();
    this.volume = Math.max(0, Math.min(1, volume));
    this.clearActiveNodes();
    this.currentId = soundscapeId;
    this.playing = true;
    this.notifyListeners();

    const bus = ctx.createGain();
    bus.gain.value = 1;
    bus.connect(this.masterGain!);
    this.activeNodes.push(bus);

    if (soundscapeId === 'deep_space') {
      const freqs = [65.41, 98.0, 130.81, 196.0];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const lfo = ctx.createOscillator();
        const lfoG = ctx.createGain();
        osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.value = f;
        g.gain.value = idx < 2 ? 0.16 : 0.055;
        lfo.frequency.value = 0.07 + idx * 0.03;
        lfoG.gain.value = g.gain.value * 0.45;
        lfo.connect(lfoG).connect(g.gain);
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 340 + idx * 90;
        osc.connect(filter).connect(g).connect(bus);
        osc.start();
        lfo.start();
        this.activeNodes.push(osc, lfo, lfoG, filter, g);
      });
    } else if (soundscapeId === 'night_rain') {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 'pink');
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1150;
      bp.Q.value = 0.55;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2600;
      const g = ctx.createGain();
      g.gain.value = 0.62;
      src.connect(bp).connect(lp).connect(g).connect(bus);
      src.start();
      this.activeNodes.push(src, bp, lp, g);
    } else if (soundscapeId === 'warm_hearth') {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 'brown');
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 260;
      const g = ctx.createGain();
      g.gain.value = 0.72;
      src.connect(lp).connect(g).connect(bus);
      src.start();
      this.activeNodes.push(src, lp, g);

      const crackleTimer = window.setInterval(() => {
        if (!this.playing || !this.ctx) return;
        if (Math.random() > 0.45) return;
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const cg = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(600 + Math.random() * 1400, t);
        cg.gain.setValueAtTime(0.035 * Math.random(), t);
        cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
        osc.connect(cg).connect(bus);
        osc.start(t);
        osc.stop(t + 0.05);
      }, 280);
      this.activeIntervals.push(crackleTimer);
    } else if (soundscapeId === 'ocean_tide') {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 'brown');
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 480;
      const g = ctx.createGain();
      g.gain.value = 0.42;

      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.11; // ~9s gentle ocean wave cycle
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.28;
      lfo.connect(lfoGain).connect(g.gain);

      const lfoFreq = ctx.createGain();
      lfoFreq.gain.value = 260;
      lfo.connect(lfoFreq).connect(lp.frequency);

      src.connect(lp).connect(g).connect(bus);
      src.start();
      lfo.start();
      this.activeNodes.push(src, lp, g, lfo, lfoGain, lfoFreq);
    } else if (soundscapeId === 'pine_wind') {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 'pink');
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 520;
      bp.Q.value = 1.4;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.08;
      const lfoG = ctx.createGain();
      lfoG.gain.value = 240;
      lfo.connect(lfoG).connect(bp.frequency);
      const g = ctx.createGain();
      g.gain.value = 0.45;
      src.connect(bp).connect(g).connect(bus);
      src.start();
      lfo.start();
      this.activeNodes.push(src, bp, lfo, lfoG, g);
    } else {
      // cosmic_pink default
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 'pink');
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1400;
      const g = ctx.createGain();
      g.gain.value = 0.48;
      src.connect(lp).connect(g).connect(bus);
      src.start();
      this.activeNodes.push(src, lp, g);
    }

    const now = ctx.currentTime;
    this.masterGain!.gain.cancelScheduledValues(now);
    this.masterGain!.gain.setValueAtTime(this.masterGain!.gain.value, now);
    this.masterGain!.gain.linearRampToValueAtTime(this.volume * 0.55, now + 0.9);
  }

  stop(): void {
    this.playing = false;
    this.notifyListeners();
    if (!this.ctx || !this.masterGain) {
      this.clearActiveNodes();
      return;
    }
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
    this.masterGain.gain.linearRampToValueAtTime(0, now + 0.45);
    window.setTimeout(() => {
      if (!this.playing) this.clearActiveNodes();
    }, 500);
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.ctx && this.masterGain && this.playing) {
      this.masterGain.gain.setTargetAtTime(this.volume * 0.55, this.ctx.currentTime, 0.12);
    }
  }

  isPlaying(): boolean {
    return this.playing;
  }

  getCurrentId(): string | null {
    return this.currentId;
  }

  /** Crystalline chime played when a star is born */
  playStarBirthChime(isGem = false): void {
    try {
      const ctx = this.ensureContext();
      const notes = isGem ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [523.25, 659.25, 987.77];
      const base = ctx.currentTime;
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, base + i * 0.085);
        g.gain.setValueAtTime(0.0001, base + i * 0.085);
        g.gain.linearRampToValueAtTime(isGem ? 0.12 : 0.09, base + i * 0.085 + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, base + i * 0.085 + (isGem ? 1.8 : 1.2));
        osc.connect(g).connect(ctx.destination);
        osc.start(base + i * 0.085);
        osc.stop(base + i * 0.085 + 2.0);
      });
    } catch {}
  }
}

export const cosmicAudio = new CosmicAudioEngine();
