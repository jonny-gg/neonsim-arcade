/**
 * Lightweight Web Audio API synthesizer for live interactive browser play.
 * Supports 'pluck', 'bell', 'bass', and 'hit' instruments matching shared/types.mjs NoteEvent.
 */

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function createWebSynth() {
  let ctx = null;
  let masterGain = null;
  let compressor = null;
  let noiseBuffer = null;
  let muted = false;
  let masterVolume = 0.65;
  let activeVoices = 0;
  const MAX_VOICES = 24;

  function ensureContext() {
    if (ctx) return ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    ctx = new AudioCtx();
    compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-14, ctx.currentTime);
    compressor.knee.setValueAtTime(18, ctx.currentTime);
    compressor.ratio.setValueAtTime(6, ctx.currentTime);
    compressor.attack.setValueAtTime(0.003, ctx.currentTime);
    compressor.release.setValueAtTime(0.14, ctx.currentTime);

    masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(muted ? 0 : masterVolume, ctx.currentTime);

    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    // Pre-generate short white-noise buffer for percussive 'hit' transient
    const sampleCount = Math.floor(ctx.sampleRate * 0.12);
    noiseBuffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let seed = 0x51a7f319;
    for (let i = 0; i < sampleCount; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      data[i] = (seed / 0xffffffff) * 2 - 1;
    }

    return ctx;
  }

  async function unlock() {
    const c = ensureContext();
    if (!c) return false;
    if (c.state === 'suspended') {
      try {
        await c.resume();
      } catch {
        return false;
      }
    }
    return c.state === 'running';
  }

  function isUnlocked() {
    return Boolean(ctx && ctx.state === 'running');
  }

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : masterVolume, ctx.currentTime, 0.015);
    }
  }

  function isMuted() {
    return muted;
  }

  function setMasterVolume(vol) {
    masterVolume = Math.max(0, Math.min(1, Number(vol) || 0));
    if (masterGain && ctx && !muted) {
      masterGain.gain.setTargetAtTime(masterVolume, ctx.currentTime, 0.015);
    }
  }

  function trackVoice(endSec) {
    activeVoices++;
    const ms = Math.max(30, Math.ceil((endSec - ctx.currentTime) * 1000) + 40);
    window.setTimeout(() => {
      activeVoices = Math.max(0, activeVoices - 1);
    }, ms);
  }

  function playPluck(now, freq, dur, vel) {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const amp = ctx.createGain();

    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, now);
    osc2.frequency.setValueAtTime(freq * 1.003, now);

    filter.type = 'lowpass';
    filter.Q.setValueAtTime(3.2, now);
    const peakCutoff = Math.min(9500, freq * 7.5);
    filter.frequency.setValueAtTime(peakCutoff, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(260, freq * 1.35), now + dur);

    const peak = 0.24 * vel;
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(peak, now + 0.006);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + dur + 0.08);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(amp);
    amp.connect(compressor);

    const stopAt = now + dur + 0.1;
    osc1.start(now);
    osc2.start(now);
    osc1.stop(stopAt);
    osc2.stop(stopAt);
    trackVoice(stopAt);
  }

  function playBell(now, freq, dur, vel) {
    const carrier = ctx.createOscillator();
    const harmonic = ctx.createOscillator();
    const shimmer = ctx.createOscillator();
    const amp = ctx.createGain();
    const harmAmp = ctx.createGain();

    carrier.type = 'sine';
    harmonic.type = 'triangle';
    shimmer.type = 'sine';

    carrier.frequency.setValueAtTime(freq, now);
    harmonic.frequency.setValueAtTime(freq * 2.0, now);
    shimmer.frequency.setValueAtTime(freq * 3.01, now);

    const release = Math.max(0.28, dur * 1.45);
    const peak = 0.22 * vel;
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(peak, now + 0.004);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + release);

    harmAmp.gain.setValueAtTime(peak * 0.4, now);
    harmAmp.gain.exponentialRampToValueAtTime(0.0001, now + release * 0.55);

    carrier.connect(amp);
    harmonic.connect(harmAmp);
    shimmer.connect(harmAmp);
    harmAmp.connect(amp);
    amp.connect(compressor);

    const stopAt = now + release + 0.04;
    carrier.start(now);
    harmonic.start(now);
    shimmer.start(now);
    carrier.stop(stopAt);
    harmonic.stop(stopAt);
    shimmer.stop(stopAt);
    trackVoice(stopAt);
  }

  function playBass(now, freq, dur, vel) {
    const sub = ctx.createOscillator();
    const saw = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const amp = ctx.createGain();

    sub.type = 'sine';
    saw.type = 'sawtooth';
    sub.frequency.setValueAtTime(freq * 0.5, now);
    saw.frequency.setValueAtTime(freq, now);

    filter.type = 'lowpass';
    filter.Q.setValueAtTime(1.8, now);
    filter.frequency.setValueAtTime(Math.min(1800, freq * 5), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(110, freq * 1.2), now + dur);

    const peak = 0.28 * vel;
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(peak, now + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + dur + 0.08);

    sub.connect(amp);
    saw.connect(filter);
    filter.connect(amp);
    amp.connect(compressor);

    const stopAt = now + dur + 0.1;
    sub.start(now);
    saw.start(now);
    sub.stop(stopAt);
    saw.stop(stopAt);
    trackVoice(stopAt);
  }

  function playHit(now, freq, dur, vel) {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    const hitDur = Math.min(0.22, Math.max(0.07, dur));

    osc.type = 'triangle';
    const startFreq = Math.max(140, Math.min(520, freq));
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(46, now + hitDur);

    const peak = 0.3 * vel;
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(peak, now + 0.003);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + hitDur);

    osc.connect(amp);
    amp.connect(compressor);

    const stopAt = now + hitDur + 0.02;
    osc.start(now);
    osc.stop(stopAt);
    trackVoice(stopAt);

    if (noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.setValueAtTime(1800, now);
      band.Q.setValueAtTime(1.2, now);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.14 * vel, now);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

      noise.connect(band);
      band.connect(nGain);
      nGain.connect(compressor);
      noise.start(now);
      noise.stop(now + 0.06);
    }
  }

  function playNote(noteEvent, delaySec = 0) {
    if (muted || !ctx || ctx.state !== 'running') return;
    if (activeVoices >= MAX_VOICES) return;

    const now = ctx.currentTime + Math.max(0, delaySec);
    const midi = Number.isFinite(noteEvent.midi) ? noteEvent.midi : 60;
    const freq = midiToFreq(midi);
    const dur = Math.max(0.05, Math.min(2.0, noteEvent.durationSec ?? 0.22));
    const vel = Math.max(0.05, Math.min(1, noteEvent.velocity ?? 0.7));
    const instrument = noteEvent.instrument || 'pluck';

    if (instrument === 'bell') {
      playBell(now, freq, dur, vel);
    } else if (instrument === 'bass') {
      playBass(now, freq, dur, vel);
    } else if (instrument === 'hit') {
      playHit(now, freq, dur, vel);
    } else {
      playPluck(now, freq, dur, vel);
    }
  }

  return {
    unlock,
    isUnlocked,
    setMuted,
    isMuted,
    setMasterVolume,
    playNote,
    midiToFreq,
  };
}
