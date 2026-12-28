/**
 * js/audio.js
 * Wordless WebAudio Synthesizer: Cheerful Marimba/Pizzicato Ambience & Comical Reaction SFX
 * Unlocked automatically on first pointer gesture; zero external audio files.
 */
(function (root) {
  'use strict';

  function createAudioEngine() {
    let ctx = null;
    let masterGain = null;
    let muted = false;
    let bgmTimer = null;
    let bgmStep = 0;

    function ensureContext() {
      if (!ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        ctx = new AudioCtx();
        masterGain = ctx.createGain();
        masterGain.gain.value = muted ? 0.0 : 0.42;
        masterGain.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') {
        ctx.resume().catch(function () {});
      }
      if (!bgmTimer) {
        startGentleBgm();
      }
      return ctx;
    }

    function playTone(freq, duration, type, vol, slideToFreq, delaySec) {
      if (!ctx || muted) return;
      const now = ctx.currentTime + (delaySec || 0);
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(Math.max(40, freq), now);
      if (slideToFreq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideToFreq), now + duration);
      }
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(vol || 0.18, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(g);
      g.connect(masterGain);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    function startGentleBgm() {
      const notes = [261.63, 329.63, 392.00, 523.25, 392.00, 329.63, 293.66, 392.00];
      bgmTimer = setInterval(function () {
        if (!ctx || muted || ctx.state !== 'running') return;
        const f = notes[bgmStep % notes.length];
        bgmStep++;
        playTone(f, 0.24, 'triangle', 0.055, null, 0);
        if (bgmStep % 4 === 1) {
          playTone(f * 0.5, 0.30, 'sine', 0.045, null, 0);
        }
      }, 420);
    }

    function playSfx(name) {
      if (!ensureContext() || muted) return;

      switch (name) {
        case 'pickup':
          playTone(440, 0.11, 'sine', 0.18, 660, 0);
          break;
        case 'dropVessel':
          playTone(320, 0.14, 'triangle', 0.22, 520, 0);
          playTone(640, 0.10, 'sine', 0.12, 780, 0.05);
          break;
        case 'cookPop':
          playTone(392, 0.12, 'triangle', 0.20, 587, 0);
          playTone(587, 0.16, 'sine', 0.20, 784, 0.08);
          break;
        case 'CHORD_WARM_MARIMBA':
          [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
            playTone(f, 0.28, 'triangle', 0.18, null, i * 0.06);
          });
          break;
        case 'BOING_TIMPANI':
          playTone(150, 0.32, 'sine', 0.28, 420, 0);
          playTone(420, 0.22, 'triangle', 0.18, 220, 0.14);
          break;
        case 'WHOOSH_BRASS_POP':
          playTone(180, 0.28, 'sawtooth', 0.14, 620, 0);
          playTone(587, 0.22, 'triangle', 0.20, 880, 0.14);
          break;
        case 'BALLOON_SQUEAK_CHIME':
          playTone(340, 0.34, 'sine', 0.20, 920, 0);
          playTone(1046, 0.22, 'triangle', 0.14, 1318, 0.18);
          break;
        case 'SPARKLE_GLOCKEN_FANFARE':
          [587.3, 740.0, 880.0, 1174.7, 1480.0].forEach(function (f, i) {
            playTone(f, 0.24, 'sine', 0.15, null, i * 0.055);
          });
          break;
        case 'TRUMPET_TOOT_FUNNY':
          playTone(349.2, 0.16, 'sawtooth', 0.12, 370, 0);
          playTone(440.0, 0.16, 'sawtooth', 0.12, 466, 0.15);
          playTone(587.3, 0.30, 'sawtooth', 0.14, 523, 0.30);
          break;
        case 'BUBBLE_HICCUP_POP':
          [380, 560, 760, 980].forEach(function (f, i) {
            playTone(f, 0.10, 'sine', 0.18, f * 1.45, i * 0.09);
          });
          break;
        case 'SKATE_TWINKLE_SWISH':
          [659, 784, 987, 1318, 1568].forEach(function (f, i) {
            playTone(f, 0.18, 'triangle', 0.14, f * 1.08, i * 0.05);
          });
          break;
        case 'ROYAL_TRUMPET_CHORD':
          [392.0, 493.9, 587.3, 784.0].forEach(function (f, i) {
            playTone(f, 0.38, 'triangle', 0.18, null, i * 0.08);
          });
          break;
        case 'AFRO_FUNK_FANFARE':
          [261.6, 329.6, 392.0, 466.2, 523.3, 659.3, 784.0].forEach(function (f, i) {
            playTone(f, 0.24, 'sawtooth', 0.11, f * 1.06, i * 0.055);
          });
          break;
        case 'cameraShutter':
          playTone(1200, 0.06, 'square', 0.10, 600, 0);
          playTone(880, 0.12, 'triangle', 0.15, 1320, 0.06);
          break;
        case 'foamOverflow':
          playTone(260, 0.26, 'sine', 0.22, 130, 0);
          playTone(420, 0.18, 'sine', 0.18, 680, 0.12);
          break;
        case 'spillSplat':
          playTone(240, 0.22, 'triangle', 0.22, 110, 0);
          break;
        case 'spongeWipe':
          playTone(720, 0.11, 'sine', 0.16, 1080, 0);
          playTone(1080, 0.11, 'sine', 0.14, 760, 0.10);
          break;
        case 'stageFanfare':
          [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach(function (f, i) {
            playTone(f, 0.36, 'triangle', 0.18, null, i * 0.09);
          });
          break;
        default:
          playTone(520, 0.12, 'sine', 0.14, null, 0);
      }
    }

    function toggleMute() {
      ensureContext();
      muted = !muted;
      if (masterGain && ctx) {
        masterGain.gain.setValueAtTime(muted ? 0.0 : 0.42, ctx.currentTime);
      }
      return muted;
    }

    return {
      unlock: ensureContext,
      play: playSfx,
      toggleMute: toggleMute,
      isMuted: function () { return muted; }
    };
  }

  const AudioModule = Object.freeze({ createAudioEngine: createAudioEngine });
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = AudioModule;
  }
  root.HentekoAudio = AudioModule;
})(typeof window !== 'undefined' ? window : globalThis);
