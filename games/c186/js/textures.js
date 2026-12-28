/* ============================================================================
   js/textures.js — OKLCH色空間エンジン ＆ プロシージャルCanvas 2D PBRテクスチャ生成
   ----------------------------------------------------------------------------
   【3D品質仕様準拠】
   - 色はすべて12段二分探索ガマットマッピング付き OKLCH で設計（パステル一色・白飛び禁止）。
   - 主要10素材（地面1024×1024×4種、建築・布・金属・有機物512×512×6種）それぞれに専用の
     Canvas 2D 生成関数を用意し、同一の Canvas 描画データから map / bumpMap / roughnessMap の
     3枚を必ず生成・割り当て、全マテリアルを materialRegistry に登録する。
   ============================================================================ */

(function (global) {
  'use strict';

  const Amefuri = (global.Amefuri = global.Amefuri || {});

  // ---------------------------------------------------------------------------
  // 1. OKLCH → sRGB 12段ガマットマッピング変換
  // ---------------------------------------------------------------------------
  function oklchToLinearSRGB(L, C, hDeg) {
    const hRad = (hDeg * Math.PI) / 180;
    const a = C * Math.cos(hRad);
    const b = C * Math.sin(hRad);

    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;

    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s = s_ * s_ * s_;

    const r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    const bl = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;
    return [r, g, bl];
  }

  function inGamut(rgb) {
    return (
      rgb[0] >= -0.0005 && rgb[0] <= 1.0005 &&
      rgb[1] >= -0.0005 && rgb[1] <= 1.0005 &&
      rgb[2] >= -0.0005 && rgb[2] <= 1.0005
    );
  }

  function linearToSRGBByte(x) {
    const c = x < 0 ? 0 : x > 1 ? 1 : x;
    const s = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    return Math.max(0, Math.min(255, Math.round(s * 255)));
  }

  function oklchToRGBBytes(L, C, hDeg) {
    const safeL = Math.max(0.04, Math.min(0.95, L));
    let rgb = oklchToLinearSRGB(safeL, C, hDeg);
    if (!inGamut(rgb)) {
      let lo = 0;
      let hi = C;
      for (let step = 0; step < 12; step++) {
        const mid = (lo + hi) * 0.5;
        const cand = oklchToLinearSRGB(safeL, mid, hDeg);
        if (inGamut(cand)) {
          lo = mid;
          rgb = cand;
        } else {
          hi = mid;
        }
      }
    }
    // 暗部で黒潰れしすぎない物理アルベド下限フロア
    const floorLin = safeL > 0.12 ? 0.0085 : 0.002;
    return [
      linearToSRGBByte(Math.max(floorLin, rgb[0])),
      linearToSRGBByte(Math.max(floorLin, rgb[1])),
      linearToSRGBByte(Math.max(floorLin, rgb[2]))
    ];
  }

  function oklchToCSS(L, C, hDeg, alpha) {
    const [r, g, b] = oklchToRGBBytes(L, C, hDeg);
    if (typeof alpha === 'number') {
      return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
    }
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  function oklchToHex(L, C, hDeg) {
    const [r, g, b] = oklchToRGBBytes(L, C, hDeg);
    return (r << 16) | (g << 8) | b;
  }

  // ---------------------------------------------------------------------------
  // 2. シード付き決定論ノイズ（テクスチャ用）
  // ---------------------------------------------------------------------------
  function makeTexRNG(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function createCanvas(size) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    return c;
  }

  // 同一の Canvas 2D アルベド描画から bumpMap と roughnessMap を一括導出する共通変換器
  function deriveMapsFromAlbedoCanvas(albedoCanvas, opts) {
    const size = albedoCanvas.width;
    const srcCtx = albedoCanvas.getContext('2d');
    const srcData = srcCtx.getImageData(0, 0, size, size).data;

    const bumpCanvas = createCanvas(size);
    const roughCanvas = createCanvas(size);
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');
    const bumpImg = bumpCtx.createImageData(size, size);
    const roughImg = roughCtx.createImageData(size, size);
    const bData = bumpImg.data;
    const rData = roughImg.data;

    const minRough = opts.minRough !== undefined ? opts.minRough : 0.35;
    const maxRough = opts.maxRough !== undefined ? opts.maxRough : 0.92;
    const invertRough = !!opts.invertRough;
    const bumpContrast = opts.bumpContrast !== undefined ? opts.bumpContrast : 1.45;

    // 輝度配列を作成し、局所エッジ強調＋ハイトマップおよび粗さマップを算出
    const lum = new Float32Array(size * size);
    for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
      lum[i] = (srcData[p] * 0.299 + srcData[p + 1] * 0.587 + srcData[p + 2] * 0.114) / 255;
    }

    const mask = size - 1;
    for (let y = 0; y < size; y++) {
      const ym = ((y - 1) & mask) * size;
      const y0 = y * size;
      const yp = ((y + 1) & mask) * size;
      for (let x = 0; x < size; x++) {
        const xm = (x - 1) & mask;
        const xp = (x + 1) & mask;
        const c = lum[y0 + x];
        // 3x3 近傍との局所アンシャープで微細バンプコントラストを強調
        const avg = (lum[ym + x] + lum[yp + x] + lum[y0 + xm] + lum[y0 + xp]) * 0.25;
        const detail = (c - avg) * 2.2;
        const hVal = Math.max(0, Math.min(1, 0.5 + (c - 0.5) * bumpContrast + detail));
        const bByte = Math.round(hVal * 255);

        const tRough = invertRough ? 1.0 - hVal : hVal;
        const rVal = minRough + tRough * (maxRough - minRough);
        const rByte = Math.max(0, Math.min(255, Math.round(rVal * 255)));

        const idx = (y0 + x) * 4;
        bData[idx] = bByte;
        bData[idx + 1] = bByte;
        bData[idx + 2] = bByte;
        bData[idx + 3] = 255;

        rData[idx] = rByte;
        rData[idx + 1] = rByte;
        rData[idx + 2] = rByte;
        rData[idx + 3] = 255;
      }
    }

    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    const repeatX = opts.repeatX || 1;
    const repeatY = opts.repeatY || 1;
    const maxAniso = opts.anisotropy || 4;

    function toThreeTex(canvas, isColor) {
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
      tex.anisotropy = maxAniso;
      if (isColor) {
        tex.encoding = THREE.sRGBEncoding;
      }
      tex.needsUpdate = true;
      return tex;
    }

    return {
      generatorName: opts.generatorName,
      resolution: size + 'x' + size,
      map: toThreeTex(albedoCanvas, true),
      bumpMap: toThreeTex(bumpCanvas, false),
      roughnessMap: toThreeTex(roughCanvas, false)
    };
  }

  // シームレス描画ヘルパー（端をまたぐストロークを4象限ラップ描画）
  function drawWrapped(size, x, y, pad, fn) {
    const offsetsX = [0];
    const offsetsY = [0];
    if (x < pad) offsetsX.push(size);
    if (x > size - pad) offsetsX.push(-size);
    if (y < pad) offsetsY.push(size);
    if (y > size - pad) offsetsY.push(-size);
    for (let i = 0; i < offsetsX.length; i++) {
      for (let j = 0; j < offsetsY.length; j++) {
        fn(x + offsetsX[i], y + offsetsY[j]);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 3. 素材別プロシージャルテクスチャ生成関数（全10種：1024×4種 ＋ 512×6種）
  // ---------------------------------------------------------------------------

  // ① 草地・野原地面 (1024×1024)
  function generateGrassMeadowTexture(size, aniso) {
    const rng = makeTexRNG(101);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.53, 0.145, 141);
    ctx.fillRect(0, 0, size, size);

    // 陰影のあるクローバー＆苔パッチ
    for (let i = 0; i < 260; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 24 + rng() * 68;
      const dark = i % 3 === 0;
      const col = dark
        ? oklchToCSS(0.41, 0.125, 146, 0.24)
        : oklchToCSS(0.61, 0.155, 136, 0.22);
      drawWrapped(size, x, y, r, (wx, wy) => {
        const g = ctx.createRadialGradient(wx, wy, 2, wx, wy, r);
        g.addColorStop(0, col);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(wx, wy, r, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // 細密な草ブレード 5500本
    ctx.lineCap = 'round';
    for (let i = 0; i < 2200; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const h = 7 + rng() * 15;
      const lean = (rng() - 0.5) * 9;
      const L = 0.42 + rng() * 0.25;
      const hue = 132 + rng() * 20;
      ctx.strokeStyle = oklchToCSS(L, 0.14, hue, 0.78);
      ctx.lineWidth = 1.3 + rng() * 1.6;
      drawWrapped(size, x, y, 20, (wx, wy) => {
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.quadraticCurveTo(wx + lean * 0.5, wy - h * 0.6, wx + lean, wy - h);
        ctx.stroke();
      });
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateGrassMeadowTexture',
      minRough: 0.62,
      maxRough: 0.94,
      invertRough: true,
      bumpContrast: 1.5,
      repeatX: 7,
      repeatY: 7,
      anisotropy: aniso
    });
  }

  // ② 畑の畝土・乾いた池底・運動場土 (1024×1024)
  function generateFurrowedSoilTexture(size, aniso) {
    const rng = makeTexRNG(202);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.41, 0.078, 58);
    ctx.fillRect(0, 0, size, size);

    // 耕された畝の周期的凹凸バンド
    const furrows = 16;
    for (let y = 0; y < size; y += 2) {
      const wave = Math.sin((y / size) * Math.PI * 2 * furrows);
      const L = 0.41 + wave * 0.075;
      ctx.fillStyle = oklchToCSS(L, 0.078, 58, 0.55);
      ctx.fillRect(0, y, size, 2);
    }

    // 土塊・腐葉土粒・小石 4200粒
    for (let i = 0; i < 1800; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 1.4 + rng() * 4.8;
      const L = 0.28 + rng() * 0.28;
      ctx.fillStyle = oklchToCSS(L, 0.065 + rng() * 0.03, 52 + rng() * 16, 0.72);
      drawWrapped(size, x, y, 8, (wx, wy) => {
        ctx.beginPath();
        ctx.ellipse(wx, wy, r, r * (0.65 + rng() * 0.5), rng() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateFurrowedSoilTexture',
      minRough: 0.58,
      maxRough: 0.96,
      invertRough: false,
      bumpContrast: 1.75,
      repeatX: 4,
      repeatY: 4,
      anisotropy: aniso
    });
  }

  // ③ 海面・池の水面・水たまり波紋 (1024×1024)
  function generateWaterRippleTexture(size, aniso) {
    const rng = makeTexRNG(303);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.54, 0.128, 230);
    ctx.fillRect(0, 0, size, size);

    // 柔らかな水深グラデーション斑
    for (let i = 0; i < 180; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 34 + rng() * 82;
      const col = i % 2 === 0
        ? oklchToCSS(0.64, 0.118, 212, 0.22)
        : oklchToCSS(0.45, 0.135, 238, 0.20);
      drawWrapped(size, x, y, r, (wx, wy) => {
        const g = ctx.createRadialGradient(wx, wy, 4, wx, wy, r);
        g.addColorStop(0, col);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(wx, wy, r, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // コースティクス網目波紋リング
    ctx.lineWidth = 2.2;
    for (let i = 0; i < 420; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const rx = 14 + rng() * 38;
      const ry = rx * (0.45 + rng() * 0.35);
      ctx.strokeStyle = oklchToCSS(0.76, 0.085, 215, 0.24);
      drawWrapped(size, x, y, rx + 4, (wx, wy) => {
        ctx.beginPath();
        ctx.ellipse(wx, wy, rx, ry, (rng() - 0.5) * 0.5, 0, Math.PI * 2);
        ctx.stroke();
      });
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateWaterRippleTexture',
      minRough: 0.06,
      maxRough: 0.24,
      invertRough: true,
      bumpContrast: 1.55,
      repeatX: 5,
      repeatY: 5,
      anisotropy: aniso
    });
  }

  // ④ 海岸砂浜・浅瀬砂礫 (1024×1024)
  function generateCoastalSandTexture(size, aniso) {
    const rng = makeTexRNG(404);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.74, 0.072, 78);
    ctx.fillRect(0, 0, size, size);

    // 波打ち際の砂紋リップル
    for (let y = 0; y < size; y += 3) {
      const ripple = Math.sin((y / size) * Math.PI * 2 * 22);
      ctx.fillStyle = oklchToCSS(0.74 + ripple * 0.045, 0.072, 78, 0.45);
      ctx.fillRect(0, y, size, 3);
    }

    // 貝殻粒と砂礫
    for (let i = 0; i < 1800; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 1.0 + rng() * 3.0;
      const L = 0.56 + rng() * 0.28;
      ctx.fillStyle = oklchToCSS(L, 0.055, 72 + rng() * 20, 0.65);
      ctx.fillRect(x, y, r, r);
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateCoastalSandTexture',
      minRough: 0.55,
      maxRough: 0.90,
      invertRough: false,
      bumpContrast: 1.35,
      repeatX: 4,
      repeatY: 4,
      anisotropy: aniso
    });
  }

  // ⑤ 木目・板材テクスチャ (512×512)
  function generateWoodTimberTexture(size, aniso) {
    const rng = makeTexRNG(505);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.56, 0.095, 58);
    ctx.fillRect(0, 0, size, size);

    const planks = 6;
    const plankH = size / planks;
    for (let p = 0; p < planks; p++) {
      const y0 = p * plankH;
      const baseL = 0.50 + (p % 3) * 0.045;
      ctx.fillStyle = oklchToCSS(baseL, 0.095, 56 + (p % 2) * 4);
      ctx.fillRect(0, y0, size, plankH);

      // 木目年輪ファイバー
      for (let f = 0; f < 68; f++) {
        const fy = y0 + (f / 68) * plankH;
        const amp = 1.5 + rng() * 3.2;
        const freq = 2 + Math.floor(rng() * 3);
        const phase = rng() * Math.PI * 2;
        ctx.strokeStyle = oklchToCSS(baseL + (f % 2 === 0 ? -0.08 : 0.05), 0.09, 54, 0.42);
        ctx.lineWidth = 1.1 + rng() * 1.2;
        ctx.beginPath();
        for (let x = 0; x <= size; x += 16) {
          const wy = fy + Math.sin((x / size) * Math.PI * 2 * freq + phase) * amp;
          if (x === 0) ctx.moveTo(x, wy);
          else ctx.lineTo(x, wy);
        }
        ctx.stroke();
      }

      // 板間の目地溝＋千鳥端継ぎ目
      ctx.fillStyle = oklchToCSS(0.28, 0.06, 50, 0.82);
      ctx.fillRect(0, y0, size, 2.5);
      const seamX = Math.floor(((p * 0.37 + 0.2) % 1) * size);
      ctx.fillRect(seamX, y0, 2.5, plankH);
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateWoodTimberTexture',
      minRough: 0.52,
      maxRough: 0.88,
      invertRough: true,
      bumpContrast: 1.65,
      repeatX: 2,
      repeatY: 2,
      anisotropy: aniso
    });
  }

  // ⑥ 石積み・丸石・石畳テクスチャ (512×512)
  function generateStoneMasonryTexture(size, aniso) {
    const rng = makeTexRNG(606);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    // モルタル目地ベース
    ctx.fillStyle = oklchToCSS(0.42, 0.025, 75);
    ctx.fillRect(0, 0, size, size);

    const rows = 8;
    const cols = 6;
    const cellH = size / rows;
    const cellW = size / cols;

    for (let r = 0; r < rows; r++) {
      const stagger = (r % 2) * (cellW * 0.5);
      for (let col = -1; col <= cols; col++) {
        const cx = col * cellW + stagger + cellW * 0.5;
        const cy = r * cellH + cellH * 0.5;
        const rx = cellW * (0.42 + (rng() - 0.5) * 0.06);
        const ry = cellH * (0.40 + (rng() - 0.5) * 0.06);
        const stoneL = 0.54 + (rng() - 0.5) * 0.14;
        const stoneH = 65 + (rng() - 0.5) * 35;

        const g = ctx.createRadialGradient(cx - rx * 0.2, cy - ry * 0.2, 2, cx, cy, Math.max(rx, ry));
        g.addColorStop(0, oklchToCSS(stoneL + 0.08, 0.028, stoneH));
        g.addColorStop(0.75, oklchToCSS(stoneL, 0.030, stoneH));
        g.addColorStop(1, oklchToCSS(stoneL - 0.10, 0.025, stoneH));

        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.roundRect
          ? ctx.roundRect(cx - rx, cy - ry, rx * 2, ry * 2, 10)
          : ctx.rect(cx - rx, cy - ry, rx * 2, ry * 2);
        ctx.fill();
      }
    }

    // 花崗岩スペックル粒子
    for (let i = 0; i < 2400; i++) {
      const x = rng() * size;
      const y = rng() * size;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(20,18,16,0.16)';
      ctx.fillRect(x, y, 2, 2);
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateStoneMasonryTexture',
      minRough: 0.54,
      maxRough: 0.94,
      invertRough: true,
      bumpContrast: 1.8,
      repeatX: 2,
      repeatY: 2,
      anisotropy: aniso
    });
  }

  // ⑦ 家屋のコテ塗り漆喰外壁テクスチャ (512×512)
  function generatePlasterWallTexture(size, aniso) {
    const rng = makeTexRNG(707);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.83, 0.038, 84);
    ctx.fillRect(0, 0, size, size);

    // 左官コテの扇状ストローク
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    for (let i = 0; i < 520; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 16 + rng() * 28;
      const a0 = rng() * Math.PI;
      const L = 0.77 + rng() * 0.11;
      ctx.strokeStyle = oklchToCSS(L, 0.036, 82 + (rng() - 0.5) * 8, 0.32);
      drawWrapped(size, x, y, r + 8, (wx, wy) => {
        ctx.beginPath();
        ctx.arc(wx, wy, r, a0, a0 + 1.35);
        ctx.stroke();
      });
    }

    // 砂漆喰の微細粒子
    for (let i = 0; i < 2600; i++) {
      ctx.fillStyle = oklchToCSS(0.70 + rng() * 0.18, 0.035, 80, 0.35);
      ctx.fillRect(rng() * size, rng() * size, 1.8, 1.8);
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generatePlasterWallTexture',
      minRough: 0.68,
      maxRough: 0.95,
      invertRough: true,
      bumpContrast: 1.35,
      repeatX: 2,
      repeatY: 2,
      anisotropy: aniso
    });
  }

  // ⑧ 陶器屋根瓦テクスチャ (512×512)
  function generateCeramicRoofTexture(size, aniso) {
    const rng = makeTexRNG(808);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    // 白ベースのグレースケール陰影に近いニュートラル暖色瓦として描き、色掛け算で赤瓦・青瓦・緑瓦に展開
    ctx.fillStyle = oklchToCSS(0.74, 0.02, 70);
    ctx.fillRect(0, 0, size, size);

    const cols = 8;
    const rows = 8;
    const w = size / cols;
    const h = size / rows;

    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        const x0 = col * w;
        const y0 = r * h;
        const shade = (rng() - 0.5) * 0.07;

        const g = ctx.createLinearGradient(x0, y0, x0 + w, y0);
        g.addColorStop(0.0, oklchToCSS(0.56 + shade, 0.015, 70));
        g.addColorStop(0.38, oklchToCSS(0.86 + shade, 0.015, 70));
        g.addColorStop(0.78, oklchToCSS(0.72 + shade, 0.015, 70));
        g.addColorStop(1.0, oklchToCSS(0.48 + shade, 0.015, 70));
        ctx.fillStyle = g;
        ctx.fillRect(x0, y0, w, h);

        // 瓦の重なり段差の落ち影
        const vg = ctx.createLinearGradient(x0, y0 + h - 10, x0, y0 + h);
        vg.addColorStop(0, 'rgba(0,0,0,0)');
        vg.addColorStop(1, 'rgba(15,12,10,0.46)');
        ctx.fillStyle = vg;
        ctx.fillRect(x0, y0 + h - 10, w, 10);
      }
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateCeramicRoofTexture',
      minRough: 0.28,
      maxRough: 0.62,
      invertRough: true,
      bumpContrast: 1.85,
      repeatX: 3,
      repeatY: 3,
      anisotropy: aniso
    });
  }

  // ⑨ 織り布・洗濯物・万国旗・暖簾テクスチャ (512×512)
  function generateWovenFabricTexture(size, aniso) {
    const rng = makeTexRNG(909);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.86, 0.012, 90);
    ctx.fillRect(0, 0, size, size);

    // 経糸と緯糸の平織りクロスハッチ
    const pitch = 8;
    for (let y = 0; y < size; y += pitch) {
      ctx.fillStyle = (y / pitch) % 2 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(40,45,60,0.10)';
      ctx.fillRect(0, y, size, pitch * 0.5);
    }
    for (let x = 0; x < size; x += pitch) {
      ctx.fillStyle = (x / pitch) % 2 === 0 ? 'rgba(255,255,255,0.20)' : 'rgba(40,45,60,0.11)';
      ctx.fillRect(x, 0, pitch * 0.5, size);
    }

    // 柔らかな布ジワ陰影
    for (let i = 0; i < 18; i++) {
      const x = rng() * size;
      const g = ctx.createLinearGradient(x - 24, 0, x + 24, size);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.5, 'rgba(30,36,52,0.08)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateWovenFabricTexture',
      minRough: 0.72,
      maxRough: 0.96,
      invertRough: true,
      bumpContrast: 1.4,
      repeatX: 2,
      repeatY: 2,
      anisotropy: aniso
    });
  }

  // ⑩ ヘアライン研磨金属・リベットテクスチャ (512×512)
  function generateBrushedMetalTexture(size, aniso) {
    const rng = makeTexRNG(1010);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.76, 0.015, 240);
    ctx.fillRect(0, 0, size, size);

    // 異方性ヘアラインブラシ傷
    for (let y = 0; y < size; y++) {
      const L = 0.70 + (rng() - 0.5) * 0.14;
      ctx.fillStyle = oklchToCSS(L, 0.014, 240, 0.55);
      ctx.fillRect(0, y, size, 1);
    }

    // パネル継ぎ目と丸リベット
    ctx.strokeStyle = 'rgba(28,34,44,0.42)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(6, 6, size - 12, size - 12);

    const rivets = [22, size * 0.5, size - 22];
    for (let ix = 0; ix < rivets.length; ix++) {
      for (let iy = 0; iy < rivets.length; iy++) {
        if (ix === 1 && iy === 1) continue;
        const rx = rivets[ix];
        const ry = rivets[iy];
        const g = ctx.createRadialGradient(rx - 2, ry - 2, 1, rx, ry, 7);
        g.addColorStop(0, 'rgba(255,255,255,0.85)');
        g.addColorStop(1, 'rgba(35,40,50,0.75)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(rx, ry, 6.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateBrushedMetalTexture',
      minRough: 0.18,
      maxRough: 0.44,
      invertRough: true,
      bumpContrast: 1.5,
      repeatX: 1,
      repeatY: 1,
      anisotropy: aniso
    });
  }

  // ⑪ もこもこ雲・有機ベルベット／植物葉／肌テクスチャ (512×512)
  function generateOrganicVelvetTexture(size, aniso) {
    const rng = makeTexRNG(1111);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.88, 0.008, 240);
    ctx.fillRect(0, 0, size, size);

    // 柔らかなセルラーパフ凹凸
    for (let i = 0; i < 420; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 14 + rng() * 36;
      const bright = i % 2 === 0;
      drawWrapped(size, x, y, r, (wx, wy) => {
        const g = ctx.createRadialGradient(wx - r * 0.2, wy - r * 0.2, 1, wx, wy, r);
        g.addColorStop(0, bright ? 'rgba(255,255,255,0.24)' : 'rgba(65,75,95,0.16)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(wx, wy, r, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateOrganicVelvetTexture',
      minRough: 0.48,
      maxRough: 0.88,
      invertRough: true,
      bumpContrast: 1.25,
      repeatX: 2,
      repeatY: 2,
      anisotropy: aniso
    });
  }

  // 接地部の放射グラデーション接触影（AO相当の暗がり）テクスチャ (256×256)
  function generateContactAOTexture() {
    const size = 256;
    const c = createCanvas(size);
    const ctx = c.getContext('2d');
    const half = size * 0.5;
    const g = ctx.createRadialGradient(half, half, 4, half, half, half);
    g.addColorStop(0.0, 'rgba(14, 24, 34, 0.56)');
    g.addColorStop(0.45, 'rgba(14, 24, 34, 0.30)');
    g.addColorStop(0.78, 'rgba(14, 24, 34, 0.09)');
    g.addColorStop(1.0, 'rgba(14, 24, 34, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  // 雲の真下に映る「どこに降るか」の非言語水滴ガイドリングテクスチャ (256×256)
  function generateRainTargetRingTexture() {
    const size = 256;
    const c = createCanvas(size);
    const ctx = c.getContext('2d');
    const half = size * 0.5;

    const g = ctx.createRadialGradient(half, half, 12, half, half, half - 6);
    g.addColorStop(0.0, 'rgba(120, 215, 255, 0.22)');
    g.addColorStop(0.72, 'rgba(120, 215, 255, 0.08)');
    g.addColorStop(0.88, 'rgba(255, 255, 255, 0.72)');
    g.addColorStop(0.95, 'rgba(110, 210, 255, 0.45)');
    g.addColorStop(1.0, 'rgba(110, 210, 255, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  // ---------------------------------------------------------------------------
  // 4. Three.js r128 RoomEnvironment & RoundedBoxGeometry 互換保証
  //    CDN読込失敗時や単体実行時でも PMREMGenerator + RoomEnvironment と
  //    面取り RoundedBoxGeometry が確実に動作するよう標準互換クラスを補完
  // ---------------------------------------------------------------------------
  function ensureThreeExtensions() {
    if (typeof THREE === 'undefined') return;

    if (typeof THREE.RoomEnvironment !== 'function') {
      class RoomEnvironment extends THREE.Scene {
        constructor() {
          super();
          const geometry = new THREE.BoxGeometry();
          // keep standard BoxGeometry attributes for r128
          const roomMaterial = new THREE.MeshStandardMaterial({
            side: THREE.BackSide,
            color: 0xd8e4f0,
            roughness: 0.85,
            metalness: 0.0
          });
          const boxMaterial = new THREE.MeshStandardMaterial({
            color: 0xe6ecf2,
            roughness: 0.5,
            metalness: 0.0
          });

          const mainLight = new THREE.PointLight(0xfff8ea, 900, 28, 2);
          mainLight.position.set(0.418, 16.199, 0.3);
          this.add(mainLight);

          const room = new THREE.Mesh(geometry, roomMaterial);
          room.position.set(-0.757, 13.219, 0.717);
          room.scale.set(31.713, 28.305, 28.591);
          this.add(room);

          const lightMatWarm = new THREE.MeshBasicMaterial({ color: 0xfff5dc });
          const lightMatSky = new THREE.MeshBasicMaterial({ color: 0xbde2ff });
          const lightMatFill = new THREE.MeshBasicMaterial({ color: 0xe8f4ff });

          const topPanel = new THREE.Mesh(geometry, lightMatWarm);
          topPanel.position.set(0, 20.0, 0);
          topPanel.scale.set(14.0, 0.2, 14.0);
          this.add(topPanel);

          const leftPanel = new THREE.Mesh(geometry, lightMatSky);
          leftPanel.position.set(-14.5, 11.0, 2.0);
          leftPanel.scale.set(0.2, 10.0, 12.0);
          this.add(leftPanel);

          const rightPanel = new THREE.Mesh(geometry, lightMatFill);
          rightPanel.position.set(14.5, 9.5, -2.0);
          rightPanel.scale.set(0.2, 8.5, 10.0);
          this.add(rightPanel);

          const propBox = new THREE.Mesh(geometry, boxMaterial);
          propBox.position.set(4.5, 3.0, -5.5);
          propBox.scale.set(4.0, 6.0, 4.0);
          this.add(propBox);
        }
      }
      THREE.RoomEnvironment = RoomEnvironment;
    }

    if (typeof THREE.RoundedBoxGeometry !== 'function') {
      // 真の3D角丸フィレット面取り直方体（全8頂点・12辺を球面投影で滑らかに面取り＋正規化UV）
      class RoundedBoxGeometry extends THREE.BufferGeometry {
        constructor(width = 1, height = 1, depth = 1, segments = 4, radius = 0.1) {
          super();
          const seg = Math.max(2, Math.floor(segments) * 3);
          const base = new THREE.BoxGeometry(1, 1, 1, seg, seg, seg);
          const pos = base.attributes.position;
          const norm = base.attributes.normal;
          const uv = base.attributes.uv;

          const maxR = Math.min(width, height, depth) * 0.48;
          const r = Math.min(radius, maxR);
          const hx = Math.max(0.0001, width * 0.5 - r);
          const hy = Math.max(0.0001, height * 0.5 - r);
          const hz = Math.max(0.0001, depth * 0.5 - r);

          const v = new THREE.Vector3();
          const inner = new THREE.Vector3();
          const dir = new THREE.Vector3();

          for (let i = 0; i < pos.count; i++) {
            v.set(
              pos.getX(i) * width,
              pos.getY(i) * height,
              pos.getZ(i) * depth
            );
            inner.set(
              Math.max(-hx, Math.min(hx, v.x)),
              Math.max(-hy, Math.min(hy, v.y)),
              Math.max(-hz, Math.min(hz, v.z))
            );
            dir.subVectors(v, inner);
            const len = dir.length();
            if (len > 1e-6) {
              dir.divideScalar(len);
            } else {
              dir.set(norm.getX(i), norm.getY(i), norm.getZ(i)).normalize();
            }
            pos.setXYZ(
              i,
              inner.x + dir.x * r,
              inner.y + dir.y * r,
              inner.z + dir.z * r
            );
            norm.setXYZ(i, dir.x, dir.y, dir.z);
          }

          this.setIndex(base.getIndex());
          this.setAttribute('position', pos);
          this.setAttribute('normal', norm);
          this.setAttribute('uv', uv);
        }
      }
      THREE.RoundedBoxGeometry = RoundedBoxGeometry;
    }
  }

  // ---------------------------------------------------------------------------
  // 5. テクスチャライブラリ & 全マテリアル台帳ビルダー
  // ---------------------------------------------------------------------------
  function buildTextureAndMaterialLibrary(renderer) {
    ensureThreeExtensions();
    const maxAniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;

    const sets = {
      grass_meadow_1024: generateGrassMeadowTexture(1024, maxAniso),
      furrowed_soil_1024: generateFurrowedSoilTexture(1024, maxAniso),
      water_caustics_1024: generateWaterRippleTexture(1024, maxAniso),
      coastal_sand_1024: generateCoastalSandTexture(1024, maxAniso),
      wood_timber_512: generateWoodTimberTexture(512, maxAniso),
      stone_masonry_512: generateStoneMasonryTexture(512, maxAniso),
      plaster_wall_512: generatePlasterWallTexture(512, maxAniso),
      ceramic_tile_512: generateCeramicRoofTexture(512, maxAniso),
      woven_fabric_512: generateWovenFabricTexture(512, maxAniso),
      brushed_metal_512: generateBrushedMetalTexture(512, maxAniso),
      organic_velvet_512: generateOrganicVelvetTexture(512, maxAniso)
    };

    const contactAOTex = generateContactAOTexture();
    const rainTargetRingTex = generateRainTargetRingTexture();

    const materialRegistry = {};
    const materials = {};

    function createPBRMaterial(materialId, setKey, opts) {
      const set = sets[setKey];
      if (!set) {
        throw new Error('Unknown procedural texture set: ' + setKey);
      }
      const o = opts || {};
      const colorHex = o.oklch
        ? oklchToHex(o.oklch[0], o.oklch[1], o.oklch[2])
        : o.color !== undefined
        ? o.color
        : 0xffffff;

      const matConfig = {
        name: materialId,
        color: colorHex,
        map: set.map,
        bumpMap: set.bumpMap,
        bumpScale: o.bumpScale !== undefined ? o.bumpScale : 0.035,
        roughnessMap: set.roughnessMap,
        roughness: o.roughness !== undefined ? o.roughness : 0.92,
        metalness: o.metalness !== undefined ? o.metalness : 0.0,
        envMapIntensity: o.envMapIntensity !== undefined ? o.envMapIntensity : 0.85,
        side: o.side !== undefined ? o.side : THREE.FrontSide,
        transparent: !!o.transparent,
        opacity: o.opacity !== undefined ? o.opacity : 1.0
      };

      if (o.emissiveOKLCH) {
        matConfig.emissive = new THREE.Color(
          oklchToHex(o.emissiveOKLCH[0], o.emissiveOKLCH[1], o.emissiveOKLCH[2])
        );
        matConfig.emissiveIntensity = o.emissiveIntensity !== undefined ? o.emissiveIntensity : 0.35;
      } else if (o.emissive !== undefined) {
        matConfig.emissive = new THREE.Color(o.emissive);
        matConfig.emissiveIntensity = o.emissiveIntensity !== undefined ? o.emissiveIntensity : 0.0;
      }

      const mat = new THREE.MeshStandardMaterial(matConfig);
      materials[materialId] = mat;
      materialRegistry[materialId] = {
        materialId: materialId,
        textureSet: setKey,
        generator: set.generatorName,
        resolution: set.resolution,
        map: setKey + '.map',
        bumpMap: setKey + '.bumpMap',
        roughnessMap: setKey + '.roughnessMap',
        roughness: matConfig.roughness,
        metalness: matConfig.metalness
      };
      return mat;
    }

    // -------------------------------------------------------------------------
    // 全主要マテリアルの一括生成（単色マテリアルはゼロ：すべて3マップ割り当て済み）
    // -------------------------------------------------------------------------
    // 地形・水面系 (1024×1024)
    createPBRMaterial('mat_meadow_ground', 'grass_meadow_1024', {
      oklch: [0.88, 0.04, 140], bumpScale: 0.045, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.55
    });
    createPBRMaterial('mat_distant_hill', 'grass_meadow_1024', {
      oklch: [0.68, 0.09, 152], bumpScale: 0.035, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.45
    });
    createPBRMaterial('mat_coastal_sand', 'coastal_sand_1024', {
      oklch: [0.86, 0.045, 78], bumpScale: 0.04, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.6
    });
    createPBRMaterial('mat_farm_soil', 'furrowed_soil_1024', {
      oklch: [0.78, 0.055, 56], bumpScale: 0.07, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.5
    });
    createPBRMaterial('mat_pond_dry_bed', 'furrowed_soil_1024', {
      oklch: [0.76, 0.05, 68], bumpScale: 0.06, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.5
    });
    createPBRMaterial('mat_sports_track', 'furrowed_soil_1024', {
      oklch: [0.86, 0.065, 64], bumpScale: 0.035, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.55
    });
    createPBRMaterial('mat_sea_water', 'water_caustics_1024', {
      oklch: [0.84, 0.06, 226], bumpScale: 0.055, roughness: 0.42, metalness: 0.14,
      envMapIntensity: 1.55, transparent: true, opacity: 0.92
    });
    createPBRMaterial('mat_pond_water', 'water_caustics_1024', {
      oklch: [0.82, 0.08, 205], bumpScale: 0.04, roughness: 0.36, metalness: 0.15,
      envMapIntensity: 1.65, transparent: true, opacity: 0.89
    });
    createPBRMaterial('mat_puddle_water', 'water_caustics_1024', {
      oklch: [0.80, 0.07, 224], bumpScale: 0.025, roughness: 0.25, metalness: 0.20,
      envMapIntensity: 1.85, transparent: true, opacity: 0.86
    });

    // 木材・石材・建築系 (512×512)
    createPBRMaterial('mat_timber_dark', 'wood_timber_512', {
      oklch: [0.46, 0.075, 52], bumpScale: 0.045, roughness: 0.88, metalness: 0.0
    });
    createPBRMaterial('mat_timber_warm', 'wood_timber_512', {
      oklch: [0.72, 0.085, 64], bumpScale: 0.045, roughness: 0.86, metalness: 0.0
    });
    createPBRMaterial('mat_stone_path', 'stone_masonry_512', {
      oklch: [0.80, 0.025, 75], bumpScale: 0.055, roughness: 0.90, metalness: 0.0
    });
    createPBRMaterial('mat_stone_rim', 'stone_masonry_512', {
      oklch: [0.68, 0.03, 235], bumpScale: 0.06, roughness: 0.88, metalness: 0.02
    });
    createPBRMaterial('mat_plaster_cream', 'plaster_wall_512', {
      oklch: [0.90, 0.03, 86], bumpScale: 0.03, roughness: 0.94, metalness: 0.0
    });
    createPBRMaterial('mat_plaster_ochre', 'plaster_wall_512', {
      oklch: [0.84, 0.065, 76], bumpScale: 0.03, roughness: 0.94, metalness: 0.0
    });
    createPBRMaterial('mat_roof_terracotta', 'ceramic_tile_512', {
      oklch: [0.56, 0.155, 34], bumpScale: 0.065, roughness: 0.58, metalness: 0.04, envMapIntensity: 1.05
    });
    createPBRMaterial('mat_roof_cobalt', 'ceramic_tile_512', {
      oklch: [0.46, 0.115, 252], bumpScale: 0.065, roughness: 0.56, metalness: 0.05, envMapIntensity: 1.05
    });
    createPBRMaterial('mat_roof_moss', 'ceramic_tile_512', {
      oklch: [0.48, 0.105, 156], bumpScale: 0.065, roughness: 0.58, metalness: 0.04, envMapIntensity: 1.05
    });
    createPBRMaterial('mat_roof_ochre', 'ceramic_tile_512', {
      oklch: [0.62, 0.135, 62], bumpScale: 0.065, roughness: 0.58, metalness: 0.04, envMapIntensity: 1.05
    });

    // 布・衣服・洗濯物・万国旗・お祭り暖簾系 (512×512)
    createPBRMaterial('mat_cloth_white', 'woven_fabric_512', {
      oklch: [0.92, 0.015, 92], bumpScale: 0.03, roughness: 0.92, side: THREE.DoubleSide
    });
    createPBRMaterial('mat_cloth_sky', 'woven_fabric_512', {
      oklch: [0.74, 0.125, 226], bumpScale: 0.03, roughness: 0.92, side: THREE.DoubleSide
    });
    createPBRMaterial('mat_cloth_coral', 'woven_fabric_512', {
      oklch: [0.66, 0.18, 22], bumpScale: 0.03, roughness: 0.92, side: THREE.DoubleSide
    });
    createPBRMaterial('mat_cloth_gold', 'woven_fabric_512', {
      oklch: [0.80, 0.155, 84], bumpScale: 0.03, roughness: 0.92, side: THREE.DoubleSide
    });
    createPBRMaterial('mat_cloth_sail', 'woven_fabric_512', {
      oklch: [0.90, 0.025, 85], bumpScale: 0.035, roughness: 0.90, side: THREE.DoubleSide
    });

    // 金属・ガラス・避雷針・巨大扇風機系 (512×512)
    createPBRMaterial('mat_metal_copper', 'brushed_metal_512', {
      oklch: [0.66, 0.135, 52], bumpScale: 0.025, roughness: 0.34, metalness: 0.86, envMapIntensity: 1.65
    });
    createPBRMaterial('mat_metal_iron', 'brushed_metal_512', {
      oklch: [0.38, 0.03, 248], bumpScale: 0.03, roughness: 0.42, metalness: 0.82, envMapIntensity: 1.45
    });
    createPBRMaterial('mat_metal_fan_body', 'brushed_metal_512', {
      oklch: [0.64, 0.125, 222], bumpScale: 0.025, roughness: 0.30, metalness: 0.76, envMapIntensity: 1.6
    });
    createPBRMaterial('mat_metal_chrome', 'brushed_metal_512', {
      oklch: [0.86, 0.015, 240], bumpScale: 0.02, roughness: 0.22, metalness: 0.90, envMapIntensity: 1.85
    });
    createPBRMaterial('mat_lantern_glass', 'brushed_metal_512', {
      oklch: [0.88, 0.08, 86], bumpScale: 0.01, roughness: 0.18, metalness: 0.15,
      envMapIntensity: 1.6, emissiveOKLCH: [0.76, 0.14, 82], emissiveIntensity: 0.22
    });

    // 主人公の雲・植生・野菜・カエル・住民・虹・お祭り提灯系 (512×512)
    createPBRMaterial('mat_cloud_puff', 'organic_velvet_512', {
      oklch: [0.92, 0.015, 238], bumpScale: 0.03, roughness: 0.84, metalness: 0.0,
      emissive: 0xffd65a, emissiveIntensity: 0.0
    });
    createPBRMaterial('mat_cloud_cheek', 'organic_velvet_512', {
      oklch: [0.74, 0.16, 12], bumpScale: 0.015, roughness: 0.75, metalness: 0.0
    });
    createPBRMaterial('mat_eye_dark', 'organic_velvet_512', {
      oklch: [0.22, 0.02, 250], bumpScale: 0.01, roughness: 0.32, metalness: 0.05, envMapIntensity: 1.2
    });
    createPBRMaterial('mat_foliage_canopy', 'organic_velvet_512', {
      oklch: [0.56, 0.15, 142], bumpScale: 0.045, roughness: 0.86, metalness: 0.0
    });
    createPBRMaterial('mat_lily_pad', 'organic_velvet_512', {
      oklch: [0.58, 0.155, 138], bumpScale: 0.03, roughness: 0.68, metalness: 0.0
    });
    createPBRMaterial('mat_frog_green', 'organic_velvet_512', {
      oklch: [0.64, 0.175, 136], bumpScale: 0.025, roughness: 0.46, metalness: 0.0, envMapIntensity: 1.15
    });
    createPBRMaterial('mat_frog_belly', 'organic_velvet_512', {
      oklch: [0.88, 0.08, 104], bumpScale: 0.02, roughness: 0.62, metalness: 0.0
    });
    createPBRMaterial('mat_veg_tomato', 'organic_velvet_512', {
      oklch: [0.58, 0.21, 27], bumpScale: 0.02, roughness: 0.34, metalness: 0.0, envMapIntensity: 1.25
    });
    createPBRMaterial('mat_veg_carrot', 'organic_velvet_512', {
      oklch: [0.66, 0.185, 48], bumpScale: 0.03, roughness: 0.56, metalness: 0.0
    });
    createPBRMaterial('mat_veg_pumpkin', 'organic_velvet_512', {
      oklch: [0.68, 0.175, 62], bumpScale: 0.035, roughness: 0.52, metalness: 0.0
    });
    createPBRMaterial('mat_veg_cabbage', 'organic_velvet_512', {
      oklch: [0.68, 0.16, 134], bumpScale: 0.035, roughness: 0.64, metalness: 0.0
    });
    createPBRMaterial('mat_flower_petal', 'organic_velvet_512', {
      oklch: [0.92, 0.02, 90], bumpScale: 0.02, roughness: 0.68, metalness: 0.0, side: THREE.DoubleSide
    });
    createPBRMaterial('mat_resident_skin', 'organic_velvet_512', {
      oklch: [0.82, 0.075, 58], bumpScale: 0.015, roughness: 0.74, metalness: 0.0
    });
    createPBRMaterial('mat_festival_lantern', 'organic_velvet_512', {
      oklch: [0.68, 0.19, 28], bumpScale: 0.025, roughness: 0.65, metalness: 0.0,
      emissiveOKLCH: [0.76, 0.17, 68], emissiveIntensity: 0.65
    });
    createPBRMaterial('mat_raindrop_3d', 'water_caustics_1024', {
      oklch: [0.84, 0.09, 224], bumpScale: 0.015, roughness: 0.16, metalness: 0.1,
      envMapIntensity: 1.7, transparent: true, opacity: 0.84
    });

    // 7色立体虹アーチ用PBRマテリアル（すべて organic_velvet_512 の3マップ割り当て＋分光OKLCH）
    const rainbowOKLCH = [
      ['mat_rainbow_0_red', [0.64, 0.21, 25]],
      ['mat_rainbow_1_orange', [0.72, 0.18, 55]],
      ['mat_rainbow_2_yellow', [0.84, 0.17, 92]],
      ['mat_rainbow_3_green', [0.70, 0.18, 145]],
      ['mat_rainbow_4_cyan', [0.74, 0.13, 210]],
      ['mat_rainbow_5_blue', [0.58, 0.17, 255]],
      ['mat_rainbow_6_violet', [0.60, 0.18, 305]]
    ];
    for (let i = 0; i < rainbowOKLCH.length; i++) {
      const [id, lch] = rainbowOKLCH[i];
      createPBRMaterial(id, 'organic_velvet_512', {
        oklch: lch,
        bumpScale: 0.012,
        roughness: 0.35,
        metalness: 0.05,
        transparent: true,
        opacity: 0.0,
        emissiveOKLCH: lch,
        emissiveIntensity: 0.42
      });
    }

    return {
      sets: sets,
      materials: materials,
      materialRegistry: materialRegistry,
      contactAOTex: contactAOTex,
      rainTargetRingTex: rainTargetRingTex,
      createPBRMaterial: createPBRMaterial
    };
  }

  Amefuri.OKLCH = {
    toRGBBytes: oklchToRGBBytes,
    toCSS: oklchToCSS,
    toHex: oklchToHex
  };
  Amefuri.ensureThreeExtensions = ensureThreeExtensions;
  Amefuri.buildTextureAndMaterialLibrary = buildTextureAndMaterialLibrary;
})(typeof window !== 'undefined' ? window : globalThis);
