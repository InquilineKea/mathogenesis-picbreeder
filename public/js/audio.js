// Aurora WebAudio Sonification: strictly user-initiated, mapping Hodge L1 eigenfrequencies
// and aperiodic 1/f^chi exponent into a gentle harmonic chord plus Petri firing chimes.

const PENTATONIC_RATIOS = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 9 / 4, 5 / 2];

export class AuroraAudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.oscs = [];
    this.noiseGain = null;
    this.active = false;
  }

  isRunning() {
    return this.active;
  }

  start(sim) {
    if (typeof window === 'undefined') return false;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.stopNodes();

    const master = this.ctx.createGain();
    master.gain.setValueAtTime(0.001, this.ctx.currentTime);
    master.gain.linearRampToValueAtTime(0.11, this.ctx.currentTime + 0.35);
    master.connect(this.ctx.destination);
    this.master = master;

    // Select top 4 non-zero Hodge L1 eigenfrequencies mapped to musical register 146–587 Hz
    const eigs = Array.from(sim.substrateOps.eigen1.values).filter((v) => v > 1e-5).slice(0, 4);
    const baseHz = 146.83 + (sim.genome.palette.hueA % 12) * 8.0;
    this.oscs = eigs.map((ev, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const ratio = PENTATONIC_RATIOS[(idx * 2 + Math.round(ev * 2)) % PENTATONIC_RATIOS.length];
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(Math.min(620, Math.max(110, baseHz * ratio * 0.5)), this.ctx.currentTime);
      gain.gain.setValueAtTime(0.18 / (idx + 1), this.ctx.currentTime);
      osc.connect(gain);
      gain.connect(master);
      osc.start();
      return { osc, gain, baseFreq: Math.min(620, Math.max(110, baseHz * ratio * 0.5)) };
    });

    // Subtle filtered noise bed shaped by aperiodic 1/f^chi exponent
    const bufLen = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufLen; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.04 * white) / 1.04;
      data[i] = lastOut * 2.2;
    }
    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = buf;
    noiseSrc.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const chi = sim.aperiodicChi || 1.2;
    filter.frequency.setValueAtTime(Math.max(220, 1400 / (0.6 + chi)), this.ctx.currentTime);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.06 * Math.min(1, sim.genome.koskoNoise || 0.3), this.ctx.currentTime);
    noiseSrc.connect(filter);
    filter.connect(ng);
    ng.connect(master);
    noiseSrc.start();
    this.noiseSrc = noiseSrc;
    this.noiseGain = ng;
    this.active = true;
    return true;
  }

  updateFromSim(sim) {
    if (!this.active || !this.ctx || !this.oscs.length) return;
    const t = this.ctx.currentTime;
    const h = sim.hodge?.fractions || { grad: 0.3, curl: 0.3, harm: 0.3 };
    this.oscs.forEach((o, i) => {
      const detune = (h.curl - h.grad) * 28 * (i % 2 === 0 ? 1 : -1);
      o.osc.detune.setTargetAtTime(detune, t, 0.15);
    });
    if (sim.lastFiredIds && sim.lastFiredIds.length > 0) {
      this.playChime(293.66 * (1 + (sim.lastFiredIds.length % 4) * 0.25));
    }
  }

  playChime(freq) {
    if (!this.active || !this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(Math.min(880, Math.max(196, freq)), t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.09, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.28);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.3);
  }

  stopNodes() {
    for (const o of this.oscs) {
      try { o.osc.stop(); o.osc.disconnect(); } catch {}
    }
    this.oscs = [];
    if (this.noiseSrc) {
      try { this.noiseSrc.stop(); this.noiseSrc.disconnect(); } catch {}
      this.noiseSrc = null;
    }
    if (this.master) {
      try { this.master.disconnect(); } catch {}
      this.master = null;
    }
  }

  stop() {
    this.active = false;
    this.stopNodes();
  }
}
