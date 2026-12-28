/**
 * js/audio.js
 * Procedural Web Audio API Soundscapes & Musical Feedback (Zero external sound files, zero text)
 * - Unlocks cleanly on first user tap/drag gesture
 * - SVG mute toggle support
 * - Gentle marimba/celesta chimes for firefly collection (rising across 6 lantern tiers)
 * - Crystalline arpeggio for 4-color gem collection
 * - 6 distinct comical musical creature voices
 * - Soft wood-thud warning/shutter sound when a shy creature curls up
 * - Multi-voiced Grand Crystal finale resonance chords
 */
(function (global) {
  'use strict';

  class CaveAudio {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.unlocked = false;
      this.masterGain = null;
      this._ambientTimer = 0;
    }

    unlock() {
      if (this.unlocked && this.ctx) {
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        return;
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.34;
        this.masterGain.connect(this.ctx.destination);
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        this.unlocked = true;
      } catch (_e) {
        this.unlocked = false;
      }
    }

    toggleMute() {
      this.muted = !this.muted;
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.34, this.ctx.currentTime, 0.04);
      }
      return this.muted;
    }

    _playTone(freq, duration, type, gainPeak, delaySec, slideFreq) {
      if (!this.unlocked || !this.ctx || this.muted) return;
      const now = this.ctx.currentTime + (delaySec || 0);
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, now);
      if (slideFreq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideFreq), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak || 0.2, now + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + duration + 0.03);
    }

    playFireflyCollect(tierIndex, emptyBonus) {
      const pentatonic = [392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0];
      const base = pentatonic[Math.min(pentatonic.length - 1, Math.max(0, tierIndex))];
      if (emptyBonus) {
        this._playTone(base * 1.5, 0.22, 'sine', 0.10, 0);
        return;
      }
      this._playTone(base, 0.32, 'triangle', 0.22, 0);
      this._playTone(base * 1.25, 0.38, 'sine', 0.18, 0.07);
      this._playTone(base * 1.5, 0.45, 'sine', 0.14, 0.14);
    }

    playGemCollect(colorIdx) {
      const roots = [523.25, 587.33, 659.25, 698.46];
      const r = roots[colorIdx % 4];
      this._playTone(r, 0.35, 'sine', 0.20, 0);
      this._playTone(r * 1.25, 0.40, 'triangle', 0.16, 0.06);
      this._playTone(r * 1.5, 0.50, 'sine', 0.16, 0.12);
      this._playTone(r * 2.0, 0.60, 'sine', 0.11, 0.19);
    }

    playCreatureVoice(speciesIdx, happy) {
      if (!happy) {
        // Gentle shy squint squeak warning
        this._playTone(460, 0.16, 'sine', 0.12, 0, 340);
        return;
      }
      switch (speciesIdx) {
        case 0: // Mushroom Mole: warm bassoon-marimba bounce
          this._playTone(220, 0.22, 'triangle', 0.24, 0, 277);
          this._playTone(329.6, 0.28, 'triangle', 0.22, 0.11, 392);
          break;
        case 1: // Rabbit-Lizard: soft kalimba trill
          this._playTone(587.3, 0.22, 'sine', 0.18, 0);
          this._playTone(659.3, 0.22, 'sine', 0.18, 0.08);
          this._playTone(784.0, 0.34, 'sine', 0.18, 0.16);
          break;
        case 2: // Pumice Frog: comical bubbly ribbit-boing
          this._playTone(196, 0.18, 'triangle', 0.24, 0, 310);
          this._playTone(246.9, 0.25, 'triangle', 0.24, 0.13, 392);
          break;
        case 3: // Seaweed Otter: playful wooden flute chirp
          this._playTone(523.3, 0.16, 'sine', 0.20, 0, 659.3);
          this._playTone(659.3, 0.26, 'sine', 0.20, 0.10, 784.0);
          break;
        case 4: // Stacked Rock-Bear Trio: 3-step stacked chord!
          this._playTone(261.6, 0.32, 'triangle', 0.22, 0);
          this._playTone(329.6, 0.32, 'triangle', 0.20, 0.10);
          this._playTone(392.0, 0.42, 'triangle', 0.22, 0.20);
          break;
        default: // Fern Owl-Squirrel: gentle ocarina hoo-hoo
          this._playTone(440.0, 0.28, 'sine', 0.18, 0, 493.9);
          this._playTone(587.3, 0.38, 'sine', 0.18, 0.16, 523.3);
          break;
      }
    }

    playShutterSealed() {
      // Non-scary muted stone/wood thud when a shy creature closes its door
      this._playTone(165, 0.28, 'triangle', 0.24, 0, 110);
      this._playTone(130, 0.36, 'sine', 0.22, 0.12, 82);
    }

    playBridgeOpen() {
      const notes = [293.66, 369.99, 440.0, 587.33];
      for (let i = 0; i < notes.length; i++) {
        this._playTone(notes[i], 0.55, 'triangle', 0.18, i * 0.09);
      }
    }

    playFinaleChord(mode) {
      let chord;
      if (mode === 'STATE_SOLAR_GOLD_CROWN') {
        chord = [261.63, 329.63, 392.0, 523.25, 659.25];
      } else if (mode === 'STATE_MOON_SILENT_AURORA') {
        chord = [293.66, 349.23, 440.0, 523.25, 659.25];
      } else if (mode === 'STATE_RAINBOW_PARADE_FINALE') {
        chord = [261.63, 329.63, 392.0, 493.88, 587.33, 783.99];
      } else {
        chord = [220.0, 261.63, 329.63];
      }
      for (let i = 0; i < chord.length; i++) {
        this._playTone(chord[i], 1.15, i % 2 === 0 ? 'sine' : 'triangle', 0.16, i * 0.11);
      }
    }

    updateAmbient(dt, onRaft) {
      if (!this.unlocked || this.muted) return;
      this._ambientTimer -= dt;
      if (this._ambientTimer <= 0) {
        this._ambientTimer = onRaft ? 1.8 + Math.random() * 1.4 : 2.6 + Math.random() * 2.2;
        const dropFreq = onRaft ? 330 + Math.random() * 180 : 620 + Math.random() * 380;
        this._playTone(dropFreq, 0.24, 'sine', 0.045, 0, dropFreq * 1.28);
      }
    }
  }

  global.CaveAudio = CaveAudio;
})(window);
