/**
 * Procedural Web Audio synthesizer modeling the multi-layered acoustics of a
 * magnetic speedcube: lubricated ABS glide friction, hollow plastic clack,
 * and neodymium magnetic detent snap.
 */

export class CubeAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    if (!this.noiseBuffer && this.ctx) {
      const sampleRate = this.ctx.sampleRate;
      const length = Math.floor(sampleRate * 0.35);
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      // Lightly pink-tilted white noise for warm plastic friction
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.52) * 0.75));
      }
      this.noiseBuffer = buffer;
    }

    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
  }

  /**
   * Plays the initial plastic slide swoosh when a layer begins rotating.
   */
  public playSlide(intensity = 1, fast = false): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const pitchVar = 0.93 + Math.random() * 0.14;
    const dur = fast ? 0.055 : 0.095;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.Q.setValueAtTime(2.6, now);
    bandpass.frequency.setValueAtTime(1050 * pitchVar, now);
    bandpass.frequency.exponentialRampToValueAtTime(2250 * pitchVar, now + dur * 0.45);
    bandpass.frequency.exponentialRampToValueAtTime(920 * pitchVar, now + dur);

    const gain = ctx.createGain();
    const peak = Math.min(0.24, 0.14 * intensity);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(bandpass);
    bandpass.connect(gain);
    gain.connect(ctx.destination);

    src.start(now, Math.random() * 0.12, dur + 0.02);
  }

  /**
   * Plays the crisp hollow-ABS shell clack + magnetic detent lock when a layer snaps into 90 degrees.
   */
  public playMagneticSnap(intensity = 1, fast = false): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const pitchVar = 0.92 + Math.random() * 0.16;
    const vol = Math.min(1.2, Math.max(0.35, intensity));

    // 1. Hollow ABS body resonance (woody-plastic knock)
    const bodyOsc = ctx.createOscillator();
    bodyOsc.type = 'triangle';
    bodyOsc.frequency.setValueAtTime(360 * pitchVar, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(155 * pitchVar, now + 0.028);

    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.24 * vol, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);

    bodyOsc.connect(bodyGain);
    bodyGain.connect(ctx.destination);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.036);

    // 2. ABS corner-shell high click
    const shellOsc = ctx.createOscillator();
    shellOsc.type = 'sine';
    shellOsc.frequency.setValueAtTime(1340 * pitchVar, now);
    shellOsc.frequency.exponentialRampToValueAtTime(680 * pitchVar, now + 0.015);

    const shellGain = ctx.createGain();
    shellGain.gain.setValueAtTime(0.16 * vol, now);
    shellGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);

    shellOsc.connect(shellGain);
    shellGain.connect(ctx.destination);
    shellOsc.start(now);
    shellOsc.stop(now + 0.022);

    // 3. Magnetic detent crisp snap transient (high-passed micro-burst)
    const snapSrc = ctx.createBufferSource();
    snapSrc.buffer = this.noiseBuffer;

    const highpass = ctx.createBiquadFilter();
    highpass.type = 'bandpass';
    highpass.frequency.setValueAtTime((fast ? 3400 : 2950) * pitchVar, now);
    highpass.Q.setValueAtTime(1.8, now);

    const snapGain = ctx.createGain();
    snapGain.gain.setValueAtTime(0.28 * vol, now);
    snapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.014);

    snapSrc.connect(highpass);
    highpass.connect(snapGain);
    snapGain.connect(ctx.destination);
    snapSrc.start(now, Math.random() * 0.1, 0.02);

    // 4. Subtle magnetic pole click overtone
    const magOsc = ctx.createOscillator();
    magOsc.type = 'sine';
    magOsc.frequency.setValueAtTime(3250 * pitchVar, now + 0.002);
    magOsc.frequency.exponentialRampToValueAtTime(1850 * pitchVar, now + 0.011);

    const magGain = ctx.createGain();
    magGain.gain.setValueAtTime(0.065 * vol, now + 0.002);
    magGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.013);

    magOsc.connect(magGain);
    magGain.connect(ctx.destination);
    magOsc.start(now + 0.002);
    magOsc.stop(now + 0.016);
  }

  /**
   * Subtle tactile detent tick during interactive manual drag before release.
   */
  public playDragTick(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1650 + Math.random() * 200, now);
    osc.frequency.exponentialRampToValueAtTime(820, now + 0.01);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.012);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.015);
  }

  /**
   * Bright ascending harmonic crystal triad when the player completes a single face (1..5).
   * Subtly pitches upward with each newly solved face for rewarding progression.
   */
  public playFaceSolvedChime(solvedFacesCount = 1): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const semitoneLift = Math.min(4, Math.max(0, solvedFacesCount - 1));
    const transpose = Math.pow(2, semitoneLift / 12);
    const notes = [587.33, 739.99, 880.0]; // D5, F#5, A5 bright major triad

    notes.forEach((baseFreq, idx) => {
      const freq = baseFreq * transpose;
      const start = now + idx * 0.055;

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      const shimmer = ctx.createOscillator();
      shimmer.type = 'triangle';
      shimmer.frequency.setValueAtTime(freq * 2, start);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.095, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.36);

      const shimmerGain = ctx.createGain();
      shimmerGain.gain.setValueAtTime(0.0001, start);
      shimmerGain.gain.linearRampToValueAtTime(0.024, start + 0.01);
      shimmerGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);

      osc.connect(gain);
      shimmer.connect(shimmerGain);
      gain.connect(ctx.destination);
      shimmerGain.connect(ctx.destination);

      osc.start(start);
      shimmer.start(start);
      osc.stop(start + 0.4);
      shimmer.stop(start + 0.22);
    });
  }

  /**
   * Grand celebratory fanfare with shimmering harmonics & firework sparkle when all 6 faces are solved.
   */
  public playGrandVictoryFanfare(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Triumphant major-9th ascending fanfare + shimmering sustained apex chord
    const melody = [
      { freq: 523.25, offset: 0.0, dur: 0.55, vol: 0.11 }, // C5
      { freq: 659.25, offset: 0.075, dur: 0.55, vol: 0.11 }, // E5
      { freq: 783.99, offset: 0.15, dur: 0.6, vol: 0.12 }, // G5
      { freq: 987.77, offset: 0.23, dur: 0.65, vol: 0.11 }, // B5
      { freq: 1046.5, offset: 0.32, dur: 1.05, vol: 0.14 }, // C6
      { freq: 1318.51, offset: 0.36, dur: 1.0, vol: 0.09 }, // E6
      { freq: 1567.98, offset: 0.42, dur: 1.1, vol: 0.085 }, // G6
    ];

    for (const n of melody) {
      const start = now + n.offset;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, start);

      const bell = ctx.createOscillator();
      bell.type = 'triangle';
      bell.frequency.setValueAtTime(n.freq * 2, start);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(n.vol, start + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + n.dur);

      const bellGain = ctx.createGain();
      bellGain.gain.setValueAtTime(0.0001, start);
      bellGain.gain.linearRampToValueAtTime(n.vol * 0.28, start + 0.012);
      bellGain.gain.exponentialRampToValueAtTime(0.0001, start + n.dur * 0.55);

      osc.connect(gain);
      bell.connect(bellGain);
      gain.connect(ctx.destination);
      bellGain.connect(ctx.destination);

      osc.start(start);
      bell.start(start);
      osc.stop(start + n.dur + 0.05);
      bell.stop(start + n.dur * 0.6 + 0.05);
    }

    // Warm sub-bass root glow (C4) under the victory chord
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(261.63, now + 0.3);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.0001, now + 0.3);
    subGain.gain.linearRampToValueAtTime(0.09, now + 0.36);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.35);
    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.start(now + 0.3);
    sub.stop(now + 1.4);

    // Crisp firework sparkle pops at waves 2 & 3
    if (this.noiseBuffer) {
      for (const popDelay of [0.34, 0.72]) {
        const start = now + popDelay;
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(2800, start);
        bp.Q.setValueAtTime(1.4, start);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, start);
        g.gain.linearRampToValueAtTime(0.08, start + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, start + 0.14);

        src.connect(bp);
        bp.connect(g);
        g.connect(ctx.destination);
        src.start(start, 0, 0.16);
      }
    }
  }

  /**
   * Warm acoustic harmonic arpeggio (kept for compatibility, delegates to grand victory fanfare).
   */
  public playSolvedChime(): void {
    this.playGrandVictoryFanfare();
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.noiseBuffer = null;
  }
}
