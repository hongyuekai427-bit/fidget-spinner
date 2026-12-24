import { AudioSettings, EffectiveStats, PhysicsState } from './types';

/**
 * Procedural Web Audio API ASMR synthesis engine.
 * Synthesizes layered rolling bearing acoustics, material resonance,
 * high-frequency micro-texture, body hum, and dynamic spin start/stop transients.
 * Zero external audio files.
 */
export class AsmrAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bearingGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;

  // Continuous layered sources
  private noiseSource: AudioBufferSourceNode | null = null;
  private noiseFilter: BiquadFilterNode | null = null;
  private textureFilter: BiquadFilterNode | null = null;
  private frictionGain: GainNode | null = null;
  private textureGain: GainNode | null = null;

  private humOsc: OscillatorNode | null = null;
  private humOsc2: OscillatorNode | null = null;
  private humGain: GainNode | null = null;
  private bodyResFilter: BiquadFilterNode | null = null;

  private ballPassLfo: OscillatorNode | null = null;
  private ballPassGain: GainNode | null = null;

  // Dedicated compressed-air jet layer
  private airJetSource: AudioBufferSourceNode | null = null;
  private airJetBandFilter: BiquadFilterNode | null = null;
  private airJetHighFilter: BiquadFilterNode | null = null;
  private airJetGain: GainNode | null = null;
  private airJetWhistleOsc: OscillatorNode | null = null;
  private airJetWhistleGain: GainNode | null = null;

  private unlocked = false;
  private settings: AudioSettings = {
    muted: false,
    masterVolume: 0.72,
    bearingVolume: 0.78,
    ambienceVolume: 0.35,
    quality: 'high',
  };

  public setSettings(s: AudioSettings): void {
    this.settings = { ...s };
    if (!this.ctx || !this.masterGain || !this.bearingGain || !this.ambienceGain) return;
    const now = this.ctx.currentTime;
    const targetMaster = s.muted ? 0 : s.masterVolume;
    this.masterGain.gain.setTargetAtTime(targetMaster, now, 0.04);
    this.bearingGain.gain.setTargetAtTime(s.bearingVolume, now, 0.04);
    this.ambienceGain.gain.setTargetAtTime(s.ambienceVolume, now, 0.04);
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
        this.buildGraph();
      } catch {
        return;
      }
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;
    this.setSettings(this.settings);
  }

  private createPinkNoiseBuffer(seconds = 3): AudioBuffer {
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.085;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  private buildGraph(): void {
    const ctx = this.ctx!;
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0;
    this.masterGain.connect(ctx.destination);

    this.bearingGain = ctx.createGain();
    this.bearingGain.gain.value = this.settings.bearingVolume;
    this.bearingGain.connect(this.masterGain);

    this.ambienceGain = ctx.createGain();
    this.ambienceGain.gain.value = this.settings.ambienceVolume;
    this.ambienceGain.connect(this.masterGain);

    // Pink noise rolling/air texture
    const noiseBuf = this.createPinkNoiseBuffer(3);
    this.noiseSource = ctx.createBufferSource();
    this.noiseSource.buffer = noiseBuf;
    this.noiseSource.loop = true;

    // Layer 1: Bearing rolling friction bandpass
    this.noiseFilter = ctx.createBiquadFilter();
    this.noiseFilter.type = 'bandpass';
    this.noiseFilter.frequency.value = 420;
    this.noiseFilter.Q.value = 2.8;

    this.frictionGain = ctx.createGain();
    this.frictionGain.gain.value = 0;

    // Subtle amplitude modulation from ball pass frequency
    this.ballPassLfo = ctx.createOscillator();
    this.ballPassLfo.type = 'sine';
    this.ballPassLfo.frequency.value = 12;
    this.ballPassGain = ctx.createGain();
    this.ballPassGain.gain.value = 0;
    this.ballPassLfo.connect(this.ballPassGain);
    this.ballPassGain.connect(this.frictionGain.gain);

    this.noiseSource.connect(this.noiseFilter);
    this.noiseFilter.connect(this.frictionGain);
    this.frictionGain.connect(this.bearingGain);

    // Layer 2: High-frequency micro-texture / aerodynamic whisper
    this.textureFilter = ctx.createBiquadFilter();
    this.textureFilter.type = 'highpass';
    this.textureFilter.frequency.value = 1800;
    this.textureGain = ctx.createGain();
    this.textureGain.gain.value = 0;
    this.noiseSource.connect(this.textureFilter);
    this.textureFilter.connect(this.textureGain);
    this.textureGain.connect(this.ambienceGain);

    // Layer 3 & 4: Low-frequency body resonance + harmonic bearing shimmer
    this.humOsc = ctx.createOscillator();
    this.humOsc.type = 'triangle';
    this.humOsc.frequency.value = 80;

    this.humOsc2 = ctx.createOscillator();
    this.humOsc2.type = 'sine';
    this.humOsc2.frequency.value = 160;

    this.bodyResFilter = ctx.createBiquadFilter();
    this.bodyResFilter.type = 'lowpass';
    this.bodyResFilter.frequency.value = 320;
    this.bodyResFilter.Q.value = 4.2;

    this.humGain = ctx.createGain();
    this.humGain.gain.value = 0;

    this.humOsc.connect(this.bodyResFilter);
    this.humOsc2.connect(this.bodyResFilter);
    this.bodyResFilter.connect(this.humGain);
    this.humGain.connect(this.ambienceGain);

    this.noiseSource.start();
    this.humOsc.start();
    this.humOsc2.start();
    this.ballPassLfo.start();

    // Dedicated white-noise compressed-air blower layer
    const whiteLen = Math.floor(ctx.sampleRate * 2);
    const whiteBuf = ctx.createBuffer(1, whiteLen, ctx.sampleRate);
    const wData = whiteBuf.getChannelData(0);
    for (let i = 0; i < whiteLen; i++) {
      wData[i] = (Math.random() * 2 - 1) * 0.25;
    }
    this.airJetSource = ctx.createBufferSource();
    this.airJetSource.buffer = whiteBuf;
    this.airJetSource.loop = true;

    this.airJetHighFilter = ctx.createBiquadFilter();
    this.airJetHighFilter.type = 'highpass';
    this.airJetHighFilter.frequency.value = 1100;

    this.airJetBandFilter = ctx.createBiquadFilter();
    this.airJetBandFilter.type = 'bandpass';
    this.airJetBandFilter.frequency.value = 3400;
    this.airJetBandFilter.Q.value = 1.4;

    this.airJetGain = ctx.createGain();
    this.airJetGain.gain.value = 0;

    this.airJetSource.connect(this.airJetHighFilter);
    this.airJetHighFilter.connect(this.airJetBandFilter);
    this.airJetBandFilter.connect(this.airJetGain);
    this.airJetGain.connect(this.masterGain);

    this.airJetWhistleOsc = ctx.createOscillator();
    this.airJetWhistleOsc.type = 'sine';
    this.airJetWhistleOsc.frequency.value = 1650;
    this.airJetWhistleGain = ctx.createGain();
    this.airJetWhistleGain.gain.value = 0;
    this.airJetWhistleOsc.connect(this.airJetWhistleGain);
    this.airJetWhistleGain.connect(this.masterGain);

    this.airJetSource.start();
    this.airJetWhistleOsc.start();
  }

  public setAirJetActive(active: boolean, rpmNorm = 0): void {
    if (active) this.unlock();
    if (!this.ctx || !this.airJetGain || !this.airJetBandFilter || !this.airJetWhistleOsc || !this.airJetWhistleGain) return;
    const now = this.ctx.currentTime;
    const clampedRpm = Math.max(0, Math.min(1.6, rpmNorm));
    if (!active || this.settings.muted) {
      this.airJetGain.gain.setTargetAtTime(0, now, 0.045);
      this.airJetWhistleGain.gain.setTargetAtTime(0, now, 0.045);
      return;
    }
    this.airJetBandFilter.frequency.setTargetAtTime(2800 + clampedRpm * 2100, now, 0.05);
    this.airJetGain.gain.setTargetAtTime(0.26, now, 0.035);
    this.airJetWhistleOsc.frequency.setTargetAtTime(1400 + clampedRpm * 1450, now, 0.06);
    this.airJetWhistleGain.gain.setTargetAtTime(0.014 + clampedRpm * 0.014, now, 0.05);
  }

  public update(physics: PhysicsState, stats: EffectiveStats): void {
    if (!this.unlocked || !this.ctx || this.ctx.state !== 'running') return;
    if (!this.noiseFilter || !this.frictionGain || !this.textureGain || !this.textureFilter) return;
    if (!this.humOsc || !this.humOsc2 || !this.humGain || !this.bodyResFilter || !this.ballPassLfo || !this.ballPassGain) return;

    const now = this.ctx.currentTime;
    if (!physics.isSpinning || this.settings.muted || physics.rpm < 2) {
      this.frictionGain.gain.setTargetAtTime(0, now, 0.08);
      this.textureGain.gain.setTargetAtTime(0, now, 0.08);
      this.humGain.gain.setTargetAtTime(0, now, 0.1);
      this.ballPassGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const rpmNorm = Math.min(1, physics.rpm / 6500);
    const revPerSec = physics.rpm / 60;

    // Bearing class defines acoustic signature
    let baseFreq = 260;
    let q = 2.0;
    let grit = 1.0;
    let harmonicRatio = 2.0;
    if (stats.bearingClass === 'crude') {
      baseFreq = 240; q = 1.3; grit = 1.35; harmonicRatio = 1.5;
    } else if (stats.bearingClass === 'steel') {
      baseFreq = 520; q = 3.2; grit = 0.72; harmonicRatio = 2.0;
    } else if (stats.bearingClass === 'ceramic') {
      baseFreq = 1120; q = 6.2; grit = 0.42; harmonicRatio = 3.0;
    } else if (stats.bearingClass === 'precision') {
      baseFreq = 1480; q = 8.4; grit = 0.28; harmonicRatio = 2.5;
    } else {
      // experimental harmonic shimmer
      baseFreq = 980; q = 9.5; grit = 0.18; harmonicRatio = 3.5;
    }

    const clarityBoost = Math.min(1.6, 0.65 + stats.acousticClarity * 0.25);
    const conditionRoughness = 1 + (100 - physics.bearingCondition) * 0.012;
    const matPitch = stats.bodyMaterial.acousticPitch;

    // Layer 1: rolling bearing friction + subtle ball-pass ripple
    this.noiseFilter.frequency.setTargetAtTime(baseFreq + rpmNorm * 1450 * matPitch, now, 0.06);
    this.noiseFilter.Q.setTargetAtTime(Math.max(1.1, q / conditionRoughness), now, 0.06);
    const fricVol = Math.min(0.45, (0.04 + rpmNorm * 0.24) * grit * conditionRoughness);
    this.frictionGain.gain.setTargetAtTime(fricVol, now, 0.06);

    const ballPassHz = Math.min(95, Math.max(4, revPerSec * 2.8));
    this.ballPassLfo.frequency.setTargetAtTime(ballPassHz, now, 0.08);
    const rippleDepth = this.settings.quality === 'low' ? 0 : Math.min(0.08, (physics.vibration * 0.0012 + grit * 0.018) * rpmNorm);
    this.ballPassGain.gain.setTargetAtTime(rippleDepth, now, 0.08);

    // Layer 2: air-shear micro texture
    const airVol = this.settings.quality === 'low' ? 0 : Math.min(0.28, rpmNorm * rpmNorm * 0.16 * (0.4 + stats.aeroDrag * 600));
    this.textureFilter.frequency.setTargetAtTime(1600 + rpmNorm * 2800, now, 0.08);
    this.textureGain.gain.setTargetAtTime(airVol, now, 0.08);

    // Layer 3 & 4: material body resonance + harmonic bearing overtone
    const humHz = Math.max(48, 52 + revPerSec * 1.9 * matPitch);
    this.humOsc.frequency.setTargetAtTime(humHz, now, 0.07);
    this.humOsc2.frequency.setTargetAtTime(humHz * harmonicRatio, now, 0.07);
    this.bodyResFilter.frequency.setTargetAtTime(220 + rpmNorm * 880 * clarityBoost, now, 0.08);
    const humVol = Math.min(0.22, (0.018 + rpmNorm * 0.09) * clarityBoost * (1.15 - stats.bodyMaterial.acousticDamping * 0.55));
    this.humGain.gain.setTargetAtTime(humVol, now, 0.09);
  }

  public playSpinStart(strength: number, stats: EffectiveStats): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const gain = this.ctx.createGain();
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    const base = 110 * stats.bodyMaterial.acousticPitch;
    osc.frequency.setValueAtTime(base * 0.8, now);
    osc.frequency.exponentialRampToValueAtTime(base * (1.8 + strength * 0.8), now + 0.11);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(Math.min(0.22, 0.09 * strength), now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public playSpinStop(): void {
    if (!this.ctx || !this.masterGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.12);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public playUpgradeChime(tier = 1): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const freq = 420 + Math.min(10, tier) * 48;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.25, now + 0.09);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public playEvolutionChord(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    [330, 495, 660, 825].forEach((freq, idx) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.045);
      gain.gain.setValueAtTime(0.001, now + idx * 0.045);
      gain.gain.linearRampToValueAtTime(0.075, now + idx * 0.045 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now + idx * 0.045);
      osc.stop(now + 1.0);
    });
  }

  public playPrestigeAscension(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const climaxAt = now + 3.92;

    // 1. Deep rising sub-bass charge swell into the Singularity
    const subOsc = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(46, now);
    subOsc.frequency.exponentialRampToValueAtTime(98, climaxAt);
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.18, now + 2.8);
    subGain.gain.linearRampToValueAtTime(0.24, climaxAt - 0.04);
    subGain.gain.exponentialRampToValueAtTime(0.001, climaxAt + 1.4);
    subOsc.connect(subGain);
    subGain.connect(this.masterGain);
    subOsc.start(now);
    subOsc.stop(climaxAt + 1.5);

    // 2. Ascending celestial shimmer arpeggio (D minor -> D major lift)
    const arp = [293.66, 349.23, 440, 523.25, 587.33, 659.25, 739.99, 880, 1174.66];
    arp.forEach((freq, i) => {
      const t = now + 0.55 + i * 0.34;
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = i % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.042 + i * 0.004, t + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 1.05);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 1.1);
    });

    // 3. Climax Singularity impact boom
    const boom = this.ctx.createOscillator();
    const boomGain = this.ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(142, climaxAt);
    boom.frequency.exponentialRampToValueAtTime(34, climaxAt + 1.25);
    boomGain.gain.setValueAtTime(0.001, climaxAt);
    boomGain.gain.linearRampToValueAtTime(0.28, climaxAt + 0.025);
    boomGain.gain.exponentialRampToValueAtTime(0.001, climaxAt + 1.65);
    boom.connect(boomGain);
    boomGain.connect(this.masterGain);
    boom.start(climaxAt);
    boom.stop(climaxAt + 1.7);

    // 4. Resonant golden rebirth chord
    const chord = [293.66, 440, 587.33, 739.99, 880, 1174.66];
    chord.forEach((freq, idx) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = idx < 2 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, climaxAt + 0.02);
      gain.gain.setValueAtTime(0.001, climaxAt + 0.02);
      gain.gain.linearRampToValueAtTime(idx < 2 ? 0.075 : 0.048, climaxAt + 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, climaxAt + 2.35);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(climaxAt + 0.02);
      osc.stop(climaxAt + 2.45);
    });
  }

  public playCleanSplash(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.08);
    osc.frequency.exponentialRampToValueAtTime(180, now + 0.16);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.06, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playScrubTick(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * 0.045);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1750 + Math.random() * 750;
    bp.Q.value = 2.6;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.075;
    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
  }

  public playCleanComplete(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'sine';
      const t = now + idx * 0.05;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.065, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  }

  public dispose(): void {
    try {
      this.noiseSource?.stop();
      this.humOsc?.stop();
      this.humOsc2?.stop();
      this.ballPassLfo?.stop();
      this.airJetSource?.stop();
      this.airJetWhistleOsc?.stop();
      this.ctx?.close();
    } catch {
      // ignore cleanup errors
    }
    this.ctx = null;
  }
}
