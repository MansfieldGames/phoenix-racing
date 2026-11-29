export class MotorsportAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOscA: OscillatorNode | null = null;
  private engineOscB: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private screechGain: GainNode | null = null;
  private boostGain: GainNode | null = null;
  private muted = false;
  private running = false;

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.24, this.ctx.currentTime, 0.04);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public start(): void {
    if (this.running) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.24;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Dual-oscillator motorsport engine synth routed through a warm lowpass filter
      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 620;
      engineFilter.Q.value = 2.4;

      const engineGain = ctx.createGain();
      engineGain.gain.value = 0.0001;
      engineFilter.connect(engineGain);
      engineGain.connect(master);

      const oscA = ctx.createOscillator();
      oscA.type = 'sawtooth';
      oscA.frequency.value = 65;

      const oscB = ctx.createOscillator();
      oscB.type = 'triangle';
      oscB.frequency.value = 130;

      oscA.connect(engineFilter);
      oscB.connect(engineFilter);
      oscA.start();
      oscB.start();

      this.engineOscA = oscA;
      this.engineOscB = oscB;
      this.engineGain = engineGain;

      // White-noise buffer for tire screech & boost whoosh
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      const screechSrc = ctx.createBufferSource();
      screechSrc.buffer = noiseBuf;
      screechSrc.loop = true;
      const screechFilter = ctx.createBiquadFilter();
      screechFilter.type = 'bandpass';
      screechFilter.frequency.value = 1850;
      screechFilter.Q.value = 6.5;
      const screechGain = ctx.createGain();
      screechGain.gain.value = 0.0001;
      screechSrc.connect(screechFilter);
      screechFilter.connect(screechGain);
      screechGain.connect(master);
      screechSrc.start();
      this.screechGain = screechGain;

      const boostSrc = ctx.createBufferSource();
      boostSrc.buffer = noiseBuf;
      boostSrc.loop = true;
      const boostFilter = ctx.createBiquadFilter();
      boostFilter.type = 'bandpass';
      boostFilter.frequency.value = 540;
      boostFilter.Q.value = 1.4;
      const boostGain = ctx.createGain();
      boostGain.gain.value = 0.0001;
      boostSrc.connect(boostFilter);
      boostFilter.connect(boostGain);
      boostGain.connect(master);
      boostSrc.start();
      this.boostGain = boostGain;

      this.running = true;
    } catch {
      // Ignore autoplay/audio device restrictions gracefully
    }
  }

  public updateTelemetry(params: {
    active: boolean;
    rpm: number;
    throttle: number;
    isDrifting: boolean;
    slipRatio: number;
    isBoosting: boolean;
  }): void {
    if (!this.running || !this.ctx || !this.engineOscA || !this.engineOscB || !this.engineGain) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!params.active) {
      this.engineGain.gain.setTargetAtTime(0.0001, now, 0.08);
      this.screechGain?.gain.setTargetAtTime(0.0001, now, 0.06);
      this.boostGain?.gain.setTargetAtTime(0.0001, now, 0.06);
      return;
    }

    const baseFreq = 42 + (params.rpm / 9500) * 165;
    this.engineOscA.frequency.setTargetAtTime(baseFreq, now, 0.04);
    this.engineOscB.frequency.setTargetAtTime(baseFreq * 1.99, now, 0.04);
    const engineVol = 0.08 + params.throttle * 0.14 + (params.isBoosting ? 0.06 : 0);
    this.engineGain.gain.setTargetAtTime(engineVol, now, 0.05);

    const screechVol = params.isDrifting ? Math.min(0.16, 0.04 + params.slipRatio * 0.25) : 0.0001;
    this.screechGain?.gain.setTargetAtTime(screechVol, now, 0.05);

    const boostVol = params.isBoosting ? 0.18 : 0.0001;
    this.boostGain?.gain.setTargetAtTime(boostVol, now, 0.06);
  }

  public playTone(freq: number, durationSec = 0.14, gainPeak = 0.2): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(gainPeak, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    } catch {
      // Ignore
    }
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.running = false;
    }
  }
}
