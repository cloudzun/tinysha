import type { WeatherCondition } from '../data/metar';

const MASTER_ACTIVE_GAIN = 0.28;

export class AirfieldSoundscape {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private whiteNoiseBuffer: AudioBuffer | null = null;
  private enabled = false;
  private paused = false;
  private weather: WeatherCondition = 'CLEAR';
  private thunderTimer: number | null = null;
  private suspendTimer: number | null = null;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public toggle(): boolean {
    this.enabled = !this.enabled;
    if (this.enabled) {
      this.ensureContext();
      this.clearSuspendTimer();
      if (!this.paused) {
        if (this.ctx?.state === 'suspended') {
          void this.ctx.resume();
        }
        if (this.masterGain && this.ctx) {
          this.masterGain.gain.setTargetAtTime(MASTER_ACTIVE_GAIN, this.ctx.currentTime, 0.25);
        }
        this.applyWeatherChannels();
        this.syncThunderScheduler();
      }
    } else {
      this.stopThunderTimer();
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15);
      }
    }
    return this.enabled;
  }

  /**
   * Mute/suspend audio smoothly when the browser tab goes into the background,
   * and restore according to `enabled` state when returning to foreground.
   */
  public setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;

    if (paused) {
      this.stopThunderTimer();
      this.clearSuspendTimer();
      if (this.ctx && this.masterGain) {
        this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.06);
        this.suspendTimer = window.setTimeout(() => {
          this.suspendTimer = null;
          if (this.paused && this.ctx && this.ctx.state === 'running') {
            void this.ctx.suspend();
          }
        }, 180);
      }
      return;
    }

    this.clearSuspendTimer();
    if (!this.enabled) return;

    this.ensureContext();
    if (this.ctx?.state === 'suspended') {
      void this.ctx.resume();
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(MASTER_ACTIVE_GAIN, this.ctx.currentTime, 0.2);
    }
    this.applyWeatherChannels();
    this.syncThunderScheduler();
  }

  /**
   * Update weather-driven ambient soundscape:
   * - RAIN / STORM: smoothly fade in procedural filtered rain noise
   * - STORM: enable periodic distant rolling thunder synthesizer
   */
  public setWeather(condition: WeatherCondition): void {
    this.weather = condition;
    this.applyWeatherChannels();
    this.syncThunderScheduler();
  }

  /**
   * Compute smooth spatial attenuation gain in [0, 1] from entity world position
   * relative to the current camera center and zoom level. Returns 0 when too far.
   */
  public computeSpatialGain(
    worldX: number,
    worldY: number,
    camX: number,
    camY: number,
    zoom: number,
  ): number {
    if (
      !Number.isFinite(worldX) ||
      !Number.isFinite(worldY) ||
      !Number.isFinite(camX) ||
      !Number.isFinite(camY)
    ) {
      return 0;
    }

    const clampedZoom = Math.max(0.16, Math.min(2.4, Number.isFinite(zoom) ? zoom : 0.5));
    const maxDist = Math.max(550, Math.min(2600, 950 / clampedZoom));
    const dist = Math.hypot(worldX - camX, worldY - camY);
    if (dist >= maxDist) return 0;

    const falloff = 1 - dist / maxDist;
    const distAtten = falloff * falloff;
    const zoomPresence = Math.max(0.42, Math.min(1, 0.32 + clampedZoom * 0.85));
    const gain = distAtten * zoomPresence;
    return gain < 0.015 ? 0 : Math.min(1, gain);
  }

  private clearSuspendTimer(): void {
    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
  }

  private stopThunderTimer(): void {
    if (this.thunderTimer !== null) {
      window.clearTimeout(this.thunderTimer);
      this.thunderTimer = null;
    }
  }

  private applyWeatherChannels(): void {
    if (!this.ctx || !this.rainGain) return;
    const now = this.ctx.currentTime;
    const targetRain =
      this.weather === 'STORM' ? 0.34 : this.weather === 'RAIN' ? 0.22 : 0;
    this.rainGain.gain.setTargetAtTime(targetRain, now, 0.55);
  }

  private syncThunderScheduler(): void {
    if (this.weather !== 'STORM' || !this.enabled || this.paused) {
      this.stopThunderTimer();
      return;
    }
    if (this.thunderTimer !== null) return;

    const scheduleNext = (minMs: number, maxMs: number): void => {
      const delayMs = minMs + Math.random() * (maxMs - minMs);
      this.thunderTimer = window.setTimeout(() => {
        this.thunderTimer = null;
        if (this.weather !== 'STORM' || !this.enabled || this.paused) return;
        this.playDistantThunder();
        scheduleNext(10000, 22000);
      }, delayMs);
    };

    scheduleNext(3500, 9000);
  }

  private playDistantThunder(): void {
    if (!this.enabled || this.paused || !this.ctx || !this.masterGain || !this.whiteNoiseBuffer) {
      return;
    }

    const now = this.ctx.currentTime;
    const duration = 2.8 + Math.random() * 1.4;

    // Low-passed rolling noise burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    src.loop = true;

    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(145 + Math.random() * 40, now);
    lowpass.frequency.exponentialRampToValueAtTime(52, now + duration);
    lowpass.Q.value = 0.85;

    const gain = this.ctx.createGain();
    const peak = 0.14 + Math.random() * 0.08;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.35);
    gain.gain.exponentialRampToValueAtTime(peak * 0.45, now + 1.05);
    gain.gain.linearRampToValueAtTime(peak * 0.72, now + 1.45);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(lowpass);
    lowpass.connect(gain);
    gain.connect(this.masterGain);
    src.start(now, Math.random() * 1.5);
    src.stop(now + duration + 0.1);

    // Subtle sub-bass rumble underpinning
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(48 + Math.random() * 8, now);
    sub.frequency.exponentialRampToValueAtTime(30, now + duration * 0.85);
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.linearRampToValueAtTime(0.045, now + 0.4);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.9);
    sub.connect(subGain);
    subGain.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + duration);
  }

  private normalizeGainScale(gainScale?: number): number {
    if (gainScale === undefined) return 1;
    if (!Number.isFinite(gainScale) || gainScale <= 0.01) return 0;
    return Math.min(1.5, gainScale);
  }

  private ensureContext(): void {
    if (this.ctx) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0;
    this.masterGain.connect(this.ctx.destination);

    // Shared white noise buffer for rain, thunder, and aerodynamic event SFX
    const noiseLen = this.ctx.sampleRate * 3;
    const whiteBuffer = this.ctx.createBuffer(1, noiseLen, this.ctx.sampleRate);
    const whiteData = whiteBuffer.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) {
      whiteData[i] = Math.random() * 2 - 1;
    }
    this.whiteNoiseBuffer = whiteBuffer;

    // Filtered pink noise for subtle airfield wind & tarmac hum
    const pinkBuffer = this.ctx.createBuffer(1, noiseLen, this.ctx.sampleRate);
    const pinkData = pinkBuffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < noiseLen; i++) {
      const white = whiteData[i];
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      pinkData[i] = (b0 + b1 + b2 + white * 0.1848) * 0.04;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = pinkBuffer;
    noise.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;

    this.ambientGain = this.ctx.createGain();
    this.ambientGain.gain.value = 0.35;

    noise.connect(filter);
    filter.connect(this.ambientGain);
    this.ambientGain.connect(this.masterGain);
    noise.start();

    // Procedural rain channel (highpass + bandpass filtered white noise)
    const rainSrc = this.ctx.createBufferSource();
    rainSrc.buffer = whiteBuffer;
    rainSrc.loop = true;

    const rainHp = this.ctx.createBiquadFilter();
    rainHp.type = 'highpass';
    rainHp.frequency.value = 680;

    const rainBp = this.ctx.createBiquadFilter();
    rainBp.type = 'bandpass';
    rainBp.frequency.value = 1850;
    rainBp.Q.value = 0.65;

    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0;

    rainSrc.connect(rainHp);
    rainHp.connect(rainBp);
    rainBp.connect(this.rainGain);
    this.rainGain.connect(this.masterGain);
    rainSrc.start();

    this.applyWeatherChannels();
  }

  /** Play gentle Hongqiao terminal chime (e.g. Easter egg or C919 found). */
  public playChime(gainScale = 1): void {
    const scale = this.normalizeGainScale(gainScale);
    if (!this.enabled || this.paused || scale === 0) return;
    this.ensureContext();
    if (!this.ctx || !this.masterGain) return;

    const now = this.ctx.currentTime;
    const freqs = [523.25, 659.25, 783.99];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = f;
      gain.gain.setValueAtTime(0.0001, now + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.08 * scale, now + idx * 0.09 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.09 + 0.55);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.6);
    });
  }

  /** Play soft jet spool-up whoosh on takeoff when sound is enabled. */
  public playTakeoffWhoosh(gainScale = 1): void {
    const scale = this.normalizeGainScale(gainScale);
    if (!this.enabled || this.paused || scale === 0) return;
    this.ensureContext();
    if (!this.ctx || !this.masterGain) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(210, now + 1.4);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.06 * scale, now + 0.35);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.7);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 1.8);

    if (this.whiteNoiseBuffer) {
      const jetNoise = this.ctx.createBufferSource();
      jetNoise.buffer = this.whiteNoiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(280, now);
      bp.frequency.exponentialRampToValueAtTime(680, now + 1.3);
      bp.Q.value = 1.1;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.exponentialRampToValueAtTime(0.038 * scale, now + 0.4);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.65);
      jetNoise.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.masterGain);
      jetNoise.start(now);
      jetNoise.stop(now + 1.75);
    }
  }

  /** Play brief high-frequency filtered tire chirp & gear thump on runway touchdown. */
  public playTouchdown(gainScale = 1): void {
    const scale = this.normalizeGainScale(gainScale);
    if (!this.enabled || this.paused || scale === 0) return;
    this.ensureContext();
    if (!this.ctx || !this.masterGain || !this.whiteNoiseBuffer) return;

    const now = this.ctx.currentTime;

    // Tire smoke / rubber chirp
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1150;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2450, now);
    bp.frequency.exponentialRampToValueAtTime(1600, now + 0.22);
    bp.Q.value = 2.6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.075 * scale, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

    src.connect(hp);
    hp.connect(bp);
    bp.connect(gain);
    gain.connect(this.masterGain);
    src.start(now, Math.random() * 1.2);
    src.stop(now + 0.28);

    // Subtle main-gear strut thump
    const thump = this.ctx.createOscillator();
    const thumpGain = this.ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(92, now);
    thump.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    thumpGain.gain.setValueAtTime(0.0001, now);
    thumpGain.gain.linearRampToValueAtTime(0.042 * scale, now + 0.015);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    thump.connect(thumpGain);
    thumpGain.connect(this.masterGain);
    thump.start(now);
    thump.stop(now + 0.18);
  }

  /** Play gentle Fuxing HSR EMU IGBT traction-inverter ascending 3-tone departure sweep. */
  public playHsrDepart(gainScale = 1): void {
    const scale = this.normalizeGainScale(gainScale);
    if (!this.enabled || this.paused || scale === 0) return;
    this.ensureContext();
    if (!this.ctx || !this.masterGain) return;

    const now = this.ctx.currentTime;
    const steps: { start: number; dur: number; fromHz: number; toHz: number }[] = [
      { start: 0.0, dur: 0.42, fromHz: 246.94, toHz: 261.63 },
      { start: 0.34, dur: 0.46, fromHz: 329.63, toHz: 349.23 },
      { start: 0.72, dur: 0.75, fromHz: 392.0, toHz: 493.88 },
    ];

    const toneFilter = this.ctx.createBiquadFilter();
    toneFilter.type = 'lowpass';
    toneFilter.frequency.value = 1350;
    toneFilter.connect(this.masterGain);

    for (const step of steps) {
      const t0 = now + step.start;
      const t1 = t0 + step.dur;

      const osc = this.ctx.createOscillator();
      const overtone = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const og = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(step.fromHz, t0);
      osc.frequency.exponentialRampToValueAtTime(step.toHz, t1);

      overtone.type = 'triangle';
      overtone.frequency.setValueAtTime(step.fromHz * 2, t0);
      overtone.frequency.exponentialRampToValueAtTime(step.toHz * 2, t1);

      const peak = 0.045 * scale;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(peak, t0 + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, t1);

      og.gain.value = 0.22;

      osc.connect(g);
      overtone.connect(og);
      og.connect(g);
      g.connect(toneFilter);

      osc.start(t0);
      overtone.start(t0);
      osc.stop(t1 + 0.03);
      overtone.stop(t1 + 0.03);
    }
  }

  /** Play high-thrust TO/GA go-around climb roar. */
  public playGoAround(gainScale = 1): void {
    const scale = this.normalizeGainScale(gainScale);
    if (!this.enabled || this.paused || scale === 0) return;
    this.ensureContext();
    if (!this.ctx || !this.masterGain) return;

    const now = this.ctx.currentTime;

    // High-power turbine core surge
    const core = this.ctx.createOscillator();
    const coreFilter = this.ctx.createBiquadFilter();
    const coreGain = this.ctx.createGain();

    core.type = 'sawtooth';
    core.frequency.setValueAtTime(112, now);
    core.frequency.exponentialRampToValueAtTime(305, now + 1.55);

    coreFilter.type = 'lowpass';
    coreFilter.frequency.setValueAtTime(420, now);
    coreFilter.frequency.exponentialRampToValueAtTime(1250, now + 1.3);
    coreFilter.Q.value = 1.4;

    coreGain.gain.setValueAtTime(0.0001, now);
    coreGain.gain.linearRampToValueAtTime(0.068 * scale, now + 0.35);
    coreGain.gain.exponentialRampToValueAtTime(0.045 * scale, now + 1.35);
    coreGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.25);

    core.connect(coreFilter);
    coreFilter.connect(coreGain);
    coreGain.connect(this.masterGain);
    core.start(now);
    core.stop(now + 2.35);

    // Exhaust jet roar layer
    if (this.whiteNoiseBuffer) {
      const blast = this.ctx.createBufferSource();
      blast.buffer = this.whiteNoiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(360, now);
      bp.frequency.exponentialRampToValueAtTime(1180, now + 1.45);
      bp.Q.value = 0.9;

      const blastGain = this.ctx.createGain();
      blastGain.gain.setValueAtTime(0.0001, now);
      blastGain.gain.linearRampToValueAtTime(0.065 * scale, now + 0.42);
      blastGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);

      blast.connect(bp);
      bp.connect(blastGain);
      blastGain.connect(this.masterGain);
      blast.start(now);
      blast.stop(now + 2.3);
    }
  }
}
