/* ============================================================================
   js/audio.js — 完全プロシージャル WebAudio 効果音・環境音シンセサイザ
   ----------------------------------------------------------------------------
   外部音声ファイル一切不使用。初回タッチ／クリックで自動アンロックし、
   吸水・霧雨・大雨・植物開花・カエル合唱・虹ハープ・コミカル太鼓雷・
   住民のニコニコ／プンプン声・お祭り囃子・巨大扇風機風切り音をリアルタイム合成する。
   ============================================================================ */

(function (global) {
  'use strict';

  const Amefuri = (global.Amefuri = global.Amefuri || {});

  class ProceduralSoundEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.muted = false;
      this.noiseBuf = null;
      this.rainNode = null;
      this.rainFilter = null;
      this.rainGain = null;
      this.fanGain = null;
      this.fanOsc = null;
      this.lastAbsorbAt = 0;
      this.lastBlessAt = 0;
      this.lastMischiefAt = 0;
      this.lastCroakAt = 0;
      this.lastFestivalBeatAt = 0;
      this.festivalStep = 0;
    }

    unlock() {
      if (!this.ctx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0.0 : 0.72;
        this.masterGain.connect(this.ctx.destination);
        this._buildPinkNoise();
        this._startContinuousLoops();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    setMuted(flag) {
      this.muted = !!flag;
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(this.muted ? 0.0 : 0.72, this.ctx.currentTime, 0.04);
      }
      return this.muted;
    }

    toggleMute() {
      this.unlock();
      return this.setMuted(!this.muted);
    }

    _buildPinkNoise() {
      const sr = this.ctx.sampleRate;
      const len = sr * 3;
      const buf = this.ctx.createBuffer(1, len, sr);
      const data = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + w * 0.099;
        b1 = 0.963 * b1 + w * 0.296;
        b2 = 0.570 * b2 + w * 1.052;
        b3 = 0.180 * b3 + w * 0.340;
        data[i] = (b0 + b1 + b2 + b3) * 0.16;
      }
      this.noiseBuf = buf;
    }

    _startContinuousLoops() {
      if (!this.ctx || !this.noiseBuf) return;

      // 雨音ループ（霧雨〜大雨でフィルタ周波数と音量が滑らかに変化）
      const rainSrc = this.ctx.createBufferSource();
      rainSrc.buffer = this.noiseBuf;
      rainSrc.loop = true;
      const rainFilter = this.ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 1400;
      rainFilter.Q.value = 0.85;
      const rainGain = this.ctx.createGain();
      rainGain.gain.value = 0.0;
      rainSrc.connect(rainFilter).connect(rainGain).connect(this.masterGain);
      rainSrc.start(0);
      this.rainNode = rainSrc;
      this.rainFilter = rainFilter;
      this.rainGain = rainGain;

      // 巨大扇風機のモーター＆風切りループ
      const fanNoise = this.ctx.createBufferSource();
      fanNoise.buffer = this.noiseBuf;
      fanNoise.loop = true;
      const fanLP = this.ctx.createBiquadFilter();
      fanLP.type = 'lowpass';
      fanLP.frequency.value = 420;
      const fanOsc = this.ctx.createOscillator();
      fanOsc.type = 'sawtooth';
      fanOsc.frequency.value = 92;
      const fanOscLP = this.ctx.createBiquadFilter();
      fanOscLP.type = 'lowpass';
      fanOscLP.frequency.value = 210;
      const fanGain = this.ctx.createGain();
      fanGain.gain.value = 0.0;

      fanNoise.connect(fanLP).connect(fanGain);
      fanOsc.connect(fanOscLP).connect(fanGain);
      fanGain.connect(this.masterGain);
      fanNoise.start(0);
      fanOsc.start(0);
      this.fanOsc = fanOsc;
      this.fanGain = fanGain;
    }

    updateContinuousAudio(rainStrength, isHeavyRain, fanActive, isFestival, elapsedSec) {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;

      if (this.rainGain && this.rainFilter) {
        const targetVol = rainStrength > 0.02 ? (isHeavyRain ? 0.24 : 0.11) * rainStrength : 0.0;
        const targetFreq = isHeavyRain ? 1850 : 2600;
        this.rainGain.gain.setTargetAtTime(targetVol, now, 0.08);
        this.rainFilter.frequency.setTargetAtTime(targetFreq, now, 0.12);
      }

      if (this.fanGain && this.fanOsc) {
        this.fanGain.gain.setTargetAtTime(fanActive ? 0.14 : 0.0, now, 0.15);
        if (fanActive) {
          this.fanOsc.frequency.setTargetAtTime(92 + Math.sin(elapsedSec * 5.0) * 8, now, 0.08);
        }
      }

      // お祭り状態では軽やかな太鼓と笛のリズムが心地よく刻まれる
      if (isFestival && now - this.lastFestivalBeatAt > 0.42) {
        this.lastFestivalBeatAt = now;
        this._playFestivalStep(this.festivalStep++);
      }
    }

    // 海からの水滴吸収音（水量が増えるほど音程がぷるんと上がる）
    playAbsorbDroplet(waterLevel) {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      if (now - this.lastAbsorbAt < 0.13) return;
      this.lastAbsorbAt = now;

      const baseFreq = 330 + waterLevel * 440;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq * 0.78, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.42, now + 0.095);

      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.16, now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.13);

      osc.connect(g).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.14);
    }

    // 空っぽの雲をタップしたときの「ぷすっ」という可愛い合図音
    playEmptyCloudPuff() {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(280, now);
      osc.frequency.exponentialRampToValueAtTime(165, now + 0.14);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.15, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(g).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.17);
    }

    // 畑の野菜や花が育つときのキラキラ木琴チャイム
    playBlessingSprout(progress) {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      if (now - this.lastBlessAt < 0.22) return;
      this.lastBlessAt = now;

      const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
      const idx = Math.min(scale.length - 1, Math.floor(progress * scale.length));
      const f = scale[idx];

      [f, f * 1.5].forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        const t0 = now + i * 0.045;
        osc.frequency.setValueAtTime(freq, t0);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.13, t0 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.24);
        osc.connect(g).connect(this.masterGain);
        osc.start(t0);
        osc.stop(t0 + 0.26);
      });
    }

    // 池にカエルが戻ったときのコミカルな「ケロッ・ケロッ！」合成鳴き声
    playFrogCroak(pitchHz) {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      if (now - this.lastCroakAt < 0.28) return;
      this.lastCroakAt = now;

      const base = pitchHz || 350;
      for (let k = 0; k < 2; k++) {
        const t0 = now + k * 0.14;
        const osc = this.ctx.createOscillator();
        const bp = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(base * 0.76, t0);
        osc.frequency.exponentialRampToValueAtTime(base * 1.25, t0 + 0.075);
        osc.frequency.exponentialRampToValueAtTime(base * 0.92, t0 + 0.11);

        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(base * 2.4, t0);
        bp.Q.value = 4.2;

        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.22, t0 + 0.018);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);

        osc.connect(bp).connect(g).connect(this.masterGain);
        osc.start(t0);
        osc.stop(t0 + 0.13);
      }
    }

    // 虹が空にかかったときの7音ハープアルペジオ
    playRainbowFanfare() {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const notes = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1318.5];
      notes.forEach((f, idx) => {
        const t0 = now + idx * 0.065;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t0);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.16, t0 + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.55);
        osc.connect(g).connect(this.masterGain);
        osc.start(t0);
        osc.stop(t0 + 0.58);
      });
    }

    // 洗濯物や運動会に降らせたときのコミカルな「プンプン！」ファゴット風パフ音
    playMischiefPunPun() {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      if (now - this.lastMischiefAt < 0.34) return;
      this.lastMischiefAt = now;

      [215, 192].forEach((f, i) => {
        const t0 = now + i * 0.13;
        const osc = this.ctx.createOscillator();
        const lp = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f, t0);
        osc.frequency.linearRampToValueAtTime(f * 0.88, t0 + 0.1);
        lp.type = 'lowpass';
        lp.frequency.value = 620;

        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.17, t0 + 0.016);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.11);
        osc.connect(lp).connect(g).connect(this.masterGain);
        osc.start(t0);
        osc.stop(t0 + 0.12);
      });
    }

    // かみなり雲の稲妻音（怖くない、太鼓のドン！＋キラキラ電気チャイム）
    playComicalLightning(hitRod) {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;

      // 1. 愉快な和太鼓ボヨン音
      const drum = this.ctx.createOscillator();
      const dg = this.ctx.createGain();
      drum.type = 'sine';
      drum.frequency.setValueAtTime(175, now);
      drum.frequency.exponentialRampToValueAtTime(68, now + 0.24);
      dg.gain.setValueAtTime(0.28, now);
      dg.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      drum.connect(dg).connect(this.masterGain);
      drum.start(now);
      drum.stop(now + 0.30);

      // 2. ピカッ！キラキラ上昇チャイム
      const notes = hitRod ? [659.25, 880.0, 1174.66, 1567.98] : [587.33, 783.99, 1046.5];
      notes.forEach((f, i) => {
        const t0 = now + i * 0.04;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, t0);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.15, t0 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
        osc.connect(g).connect(this.masterGain);
        osc.start(t0);
        osc.stop(t0 + 0.24);
      });
    }

    _playFestivalStep(step) {
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const pattern = [659.25, 783.99, 880.0, 783.99, 1046.5, 880.0, 783.99, 587.33];
      const f = pattern[step % pattern.length];

      // 篠笛風の優しいサイン音
      const flute = this.ctx.createOscillator();
      const fg = this.ctx.createGain();
      flute.type = 'sine';
      flute.frequency.setValueAtTime(f, now);
      fg.gain.setValueAtTime(0.001, now);
      fg.gain.linearRampToValueAtTime(0.055, now + 0.03);
      fg.gain.exponentialRampToValueAtTime(0.0008, now + 0.30);
      flute.connect(fg).connect(this.masterGain);
      flute.start(now);
      flute.stop(now + 0.32);

      // 2拍ごとの軽快な締太鼓
      if (step % 2 === 0) {
        const taiko = this.ctx.createOscillator();
        const tg = this.ctx.createGain();
        taiko.type = 'triangle';
        taiko.frequency.setValueAtTime(step % 4 === 0 ? 138 : 196, now);
        taiko.frequency.exponentialRampToValueAtTime(64, now + 0.12);
        tg.gain.setValueAtTime(0.09, now);
        tg.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        taiko.connect(tg).connect(this.masterGain);
        taiko.start(now);
        taiko.stop(now + 0.15);
      }
    }
  }

  Amefuri.ProceduralSoundEngine = ProceduralSoundEngine;
})(typeof window !== 'undefined' ? window : globalThis);
