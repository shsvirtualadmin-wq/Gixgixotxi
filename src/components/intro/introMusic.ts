/**
 * Soft synthesized ambient music engine for the Boardly /intro video.
 * Zero external audio files — uses lightweight Web Audio oscillators with a
 * low-pass filter so mobile Chrome plays smoothly without buffering or network lag.
 */

const CHORD_PROGRESSION_HZ: number[][] = [
  // D minor 9 (warm reflective start)
  [146.83, 220.0, 261.63, 329.63],
  // Bb major 7
  [116.54, 233.08, 293.66, 349.23],
  // F major 9
  [174.61, 220.0, 261.63, 329.63],
  // C add9
  [130.81, 196.0, 293.66, 329.63],
];

const ARPEGGIO_NOTES_HZ: number[] = [
  293.66, 349.23, 440.0, 523.25,
  293.66, 349.23, 440.0, 392.0,
  261.63, 329.63, 392.0, 523.25,
  261.63, 293.66, 349.23, 440.0,
];

export class IntroMusicEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private stepTimer: number | null = null;
  private stepIndex = 0;
  private isPlaying = false;
  private isMuted = true;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) return this.ctx;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    try {
      const ctx = new AudioCtx();
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1050;
      filter.Q.value = 0.7;

      const masterGain = ctx.createGain();
      masterGain.gain.value = 0.0001;

      filter.connect(masterGain);
      masterGain.connect(ctx.destination);

      this.ctx = ctx;
      this.filter = filter;
      this.masterGain = masterGain;
      return ctx;
    } catch {
      return null;
    }
  }

  private playStep() {
    if (!this.ctx || !this.filter || !this.isPlaying || this.isMuted) return;
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const chordIdx = Math.floor(this.stepIndex / 4) % CHORD_PROGRESSION_HZ.length;
    const beatInBar = this.stepIndex % 4;

    // Trigger warm pad chord on beat 0 of every bar (4 beats = 3.2s)
    if (beatInBar === 0) {
      const chord = CHORD_PROGRESSION_HZ[chordIdx];
      for (const freq of chord) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.028, now + 0.55);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.4);

        osc.connect(gain);
        gain.connect(this.filter);
        osc.start(now);
        osc.stop(now + 3.5);
      }
    }

    // Gentle muted bell pluck every beat (0.8s)
    const noteHz = ARPEGGIO_NOTES_HZ[this.stepIndex % ARPEGGIO_NOTES_HZ.length];
    const pluckOsc = this.ctx.createOscillator();
    const pluckGain = this.ctx.createGain();
    pluckOsc.type = 'triangle';
    pluckOsc.frequency.setValueAtTime(noteHz, now);

    pluckGain.gain.setValueAtTime(0.0001, now);
    pluckGain.gain.linearRampToValueAtTime(0.018, now + 0.04);
    pluckGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);

    pluckOsc.connect(pluckGain);
    pluckGain.connect(this.filter);
    pluckOsc.start(now);
    pluckOsc.stop(now + 0.76);

    this.stepIndex = (this.stepIndex + 1) % 64;
  }

  public setState(playing: boolean, muted: boolean): void {
    this.isPlaying = playing;
    this.isMuted = muted;

    if (!playing || muted) {
      this.stopLoop();
      if (this.ctx && this.masterGain) {
        try {
          const now = this.ctx.currentTime;
          this.masterGain.gain.cancelScheduledValues(now);
          this.masterGain.gain.setTargetAtTime(0.0001, now, 0.08);
        } catch {
          // ignore
        }
      }
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const resumePromise = ctx.state === 'suspended' ? ctx.resume() : Promise.resolve();
    void resumePromise
      .then(() => {
        if (!this.isPlaying || this.isMuted || !this.ctx || !this.masterGain) return;
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setTargetAtTime(0.85, now, 0.18);
        this.startLoop();
      })
      .catch(() => {
        // Autoplay audio blocked until user interaction
      });
  }

  public reset(): void {
    this.stepIndex = 0;
  }

  private startLoop(): void {
    if (this.stepTimer !== null) return;
    this.playStep();
    this.stepTimer = window.setInterval(() => {
      this.playStep();
    }, 800);
  }

  private stopLoop(): void {
    if (this.stepTimer !== null) {
      window.clearInterval(this.stepTimer);
      this.stepTimer = null;
    }
  }

  public dispose(): void {
    this.stopLoop();
    this.isPlaying = false;
    this.isMuted = true;
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
      this.filter = null;
    }
  }
}
