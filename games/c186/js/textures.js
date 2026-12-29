/* ============================================================================
   js/textures.js — OKLCH色空間エンジン・屋外スカイ＆アースIBL・16種専用PBRテクスチャ生成
   ----------------------------------------------------------------------------
   【3Dビジュアル全面改善仕様】
   - RoomEnvironment を屋外の青空・太陽キャッチライト・暗い草土バウンスの環境ドームへ刷新し、
     r128 非物理減衰での PointLight(900) 白飛びバグと下方からの白反射を根治。
   - 「雲だけが白い（L >= 0.90）」を成立させる明度・彩度階層設計。
   - 全16種の専用 Canvas 2D 生成関数（既存11種コントラスト強化＋新規5種：積雲パフ・葉脈ワックス・
     湿潤光沢表皮・黒竹リブ和紙提灯・層状断崖岩盤）から map / bumpMap / roughnessMap の3枚を一括導出。
   ============================================================================ */

(function (global) {
  'use strict';

  const Amefuri = (global.Amefuri = global.Amefuri || {});

  // ---------------------------------------------------------------------------
  // 1. OKLCH → sRGB 12段二分探索ガマットマッピング変換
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
    // 主役雲クラウンの純白 (L = 0.96〜0.98) まで正確に表現可能にする
    const safeL = Math.max(0.04, Math.min(0.985, L));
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
    const floorLin = safeL > 0.12 ? 0.0065 : 0.0015;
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
  // 2. シード付き決定論ノイズ ＆ PBR 3マップ導出器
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
  // 3. 素材別プロシージャルテクスチャ生成関数（全16種：1024×5種 ＋ 512×11種）
  // ---------------------------------------------------------------------------

  // ① 草地・野原地面 (1024×1024) — 基準明度 L=0.44, クローバー暗斑 L=0.28
  function generateGrassMeadowTexture(size, aniso) {
    const rng = makeTexRNG(101);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.44, 0.145, 139);
    ctx.fillRect(0, 0, size, size);

    // 引き締まったクローバー暗斑 (L=0.28) と日向芝パッチ
    for (let i = 0; i < 300; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 22 + rng() * 72;
      const dark = i % 2 === 0;
      const col = dark
        ? oklchToCSS(0.28, 0.115, 146, 0.36)
        : oklchToCSS(0.53, 0.155, 135, 0.28);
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

    // 細密な草ブレード 3200本
    ctx.lineCap = 'round';
    for (let i = 0; i < 3200; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const h = 7 + rng() * 16;
      const lean = (rng() - 0.5) * 10;
      const L = 0.31 + rng() * 0.27;
      const hue = 131 + rng() * 20;
      ctx.strokeStyle = oklchToCSS(L, 0.145, hue, 0.82);
      ctx.lineWidth = 1.2 + rng() * 1.7;
      drawWrapped(size, x, y, 22, (wx, wy) => {
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.quadraticCurveTo(wx + lean * 0.5, wy - h * 0.6, wx + lean, wy - h);
        ctx.stroke();
      });
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateGrassMeadowTexture',
      minRough: 0.68,
      maxRough: 0.96,
      invertRough: true,
      bumpContrast: 1.65,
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

    ctx.fillStyle = oklchToCSS(0.56, 0.068, 58);
    ctx.fillRect(0, 0, size, size);

    // 耕された畝の深い溝AOと山の陰影バンド
    const furrows = 16;
    for (let y = 0; y < size; y += 2) {
      const wave = Math.sin((y / size) * Math.PI * 2 * furrows);
      const L = 0.56 + wave * 0.12;
      ctx.fillStyle = oklchToCSS(L, 0.072, 57, 0.65);
      ctx.fillRect(0, y, size, 2);
    }

    // 土塊・腐葉土暗粒・小石
    for (let i = 0; i < 2400; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 1.4 + rng() * 5.2;
      const L = 0.32 + rng() * 0.36;
      ctx.fillStyle = oklchToCSS(L, 0.058 + rng() * 0.03, 50 + rng() * 16, 0.76);
      drawWrapped(size, x, y, 8, (wx, wy) => {
        ctx.beginPath();
        ctx.ellipse(wx, wy, r, r * (0.62 + rng() * 0.5), rng() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateFurrowedSoilTexture',
      minRough: 0.64,
      maxRough: 0.98,
      invertRough: false,
      bumpContrast: 1.9,
      repeatX: 4,
      repeatY: 4,
      anisotropy: aniso
    });
  }

  // ③ 海面・池の水面・水たまり波紋 (1024×1024) — 基準明度 L=0.40, C=0.135, H=236
  function generateWaterRippleTexture(size, aniso) {
    const rng = makeTexRNG(303);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.40, 0.135, 236);
    ctx.fillRect(0, 0, size, size);

    // 深い海溝とエメラルド水深パッチ
    for (let i = 0; i < 210; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 34 + rng() * 88;
      const col = i % 2 === 0
        ? oklchToCSS(0.51, 0.125, 218, 0.26)
        : oklchToCSS(0.28, 0.135, 246, 0.30);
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
    ctx.lineWidth = 2.0;
    for (let i = 0; i < 460; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const rx = 14 + rng() * 40;
      const ry = rx * (0.42 + rng() * 0.34);
      ctx.strokeStyle = oklchToCSS(0.68, 0.09, 216, 0.26);
      drawWrapped(size, x, y, rx + 4, (wx, wy) => {
        ctx.beginPath();
        ctx.ellipse(wx, wy, rx, ry, (rng() - 0.5) * 0.5, 0, Math.PI * 2);
        ctx.stroke();
      });
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateWaterRippleTexture',
      minRough: 0.65,
      maxRough: 1.0,
      invertRough: true,
      bumpContrast: 1.65,
      repeatX: 5,
      repeatY: 5,
      anisotropy: aniso
    });
  }

  // ④ 海岸砂浜・浅瀬砂礫 (1024×1024) — 基準明度 L=0.66
  function generateCoastalSandTexture(size, aniso) {
    const rng = makeTexRNG(404);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.66, 0.068, 78);
    ctx.fillRect(0, 0, size, size);

    // 波打ち際の砂紋リップル
    for (let y = 0; y < size; y += 3) {
      const ripple = Math.sin((y / size) * Math.PI * 2 * 22);
      ctx.fillStyle = oklchToCSS(0.66 + ripple * 0.055, 0.068, 78, 0.50);
      ctx.fillRect(0, y, size, 3);
    }

    // 貝殻粒と砂礫
    for (let i = 0; i < 2400; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 1.0 + rng() * 3.2;
      const L = 0.46 + rng() * 0.32;
      ctx.fillStyle = oklchToCSS(L, 0.055, 70 + rng() * 20, 0.70);
      ctx.fillRect(x, y, r, r);
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateCoastalSandTexture',
      minRough: 0.62,
      maxRough: 0.94,
      invertRough: false,
      bumpContrast: 1.45,
      repeatX: 4,
      repeatY: 4,
      anisotropy: aniso
    });
  }

  // ⑤ 島の断崖側面・自然岩・遠景岩礁用の層状節理テクスチャ (1024×1024, 新規)
  function generateCliffRockTexture(size, aniso) {
    const rng = makeTexRNG(1515);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    // ベース岩肌（中明度グレーブラウン、マテリアル乗算後に L=0.32〜0.46・亀裂 L=0.14 域を作る）
    ctx.fillStyle = oklchToCSS(0.54, 0.032, 68);
    ctx.fillRect(0, 0, size, size);

    // 水平〜斜行する堆積岩のストラタ層理バンド
    const strataCount = 18;
    for (let s = 0; s < strataCount; s++) {
      const yBase = (s / strataCount) * size;
      const bandH = (size / strataCount) * (0.65 + rng() * 0.7);
      const bandL = 0.44 + (s % 3) * 0.08 + (rng() - 0.5) * 0.06;
      ctx.fillStyle = oklchToCSS(bandL, 0.034, 64 + (s % 3) * 5, 0.68);
      ctx.beginPath();
      ctx.moveTo(0, yBase);
      for (let x = 0; x <= size; x += 32) {
        const wy = yBase + Math.sin((x / size) * Math.PI * 2 * 2 + s) * 9;
        ctx.lineTo(x, wy);
      }
      ctx.lineTo(size, yBase + bandH);
      ctx.lineTo(0, yBase + bandH);
      ctx.closePath();
      ctx.fill();

      // 層理境界の鋭い亀裂暗線 (亀裂暗部 L=0.14)
      ctx.strokeStyle = oklchToCSS(0.14, 0.02, 60, 0.86);
      ctx.lineWidth = 2.2 + (s % 2) * 1.6;
      ctx.beginPath();
      for (let x = 0; x <= size; x += 24) {
        const wy = yBase + Math.sin((x / size) * Math.PI * 2 * 2 + s) * 9 + (rng() - 0.5) * 3;
        if (x === 0) ctx.moveTo(x, wy);
        else ctx.lineTo(x, wy);
      }
      ctx.stroke();
    }

    // 縦節理クラック（岩の割れ目AO）
    for (let cIdx = 0; cIdx < 75; cIdx++) {
      let cx = rng() * size;
      let cy = rng() * size;
      const segs = 5 + Math.floor(rng() * 6);
      ctx.strokeStyle = oklchToCSS(0.14, 0.018, 55, 0.78);
      ctx.lineWidth = 1.6 + rng() * 2.6;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let k = 0; k < segs; k++) {
        cx += (rng() - 0.5) * 26;
        cy += 14 + rng() * 26;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }

    // ゴツゴツした角礫ファセット明暗と海岸苔斑
    for (let i = 0; i < 320; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 12 + rng() * 34;
      const isMoss = i % 7 === 0;
      const col = isMoss
        ? oklchToCSS(0.38, 0.085, 136, 0.32)
        : i % 2 === 0
        ? oklchToCSS(0.68, 0.025, 74, 0.24)
        : oklchToCSS(0.24, 0.025, 62, 0.28);
      drawWrapped(size, x, y, r, (wx, wy) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.ellipse(wx, wy, r, r * 0.58, (rng() - 0.5) * 1.1, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateCliffRockTexture',
      minRough: 0.64,
      maxRough: 0.96,
      invertRough: true,
      bumpContrast: 2.10,
      repeatX: 3,
      repeatY: 2,
      anisotropy: aniso
    });
  }

  // ⑥ 木目・板材テクスチャ (512×512)
  function generateWoodTimberTexture(size, aniso) {
    const rng = makeTexRNG(505);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.68, 0.065, 58);
    ctx.fillRect(0, 0, size, size);

    const planks = 6;
    const plankH = size / planks;
    for (let p = 0; p < planks; p++) {
      const y0 = p * plankH;
      const baseL = 0.62 + (p % 3) * 0.055;
      ctx.fillStyle = oklchToCSS(baseL, 0.065, 56 + (p % 2) * 4);
      ctx.fillRect(0, y0, size, plankH);

      for (let f = 0; f < 72; f++) {
        const fy = y0 + (f / 72) * plankH;
        const amp = 1.6 + rng() * 3.4;
        const freq = 2 + Math.floor(rng() * 3);
        const phase = rng() * Math.PI * 2;
        ctx.strokeStyle = oklchToCSS(baseL + (f % 2 === 0 ? -0.12 : 0.07), 0.065, 54, 0.48);
        ctx.lineWidth = 1.1 + rng() * 1.3;
        ctx.beginPath();
        for (let x = 0; x <= size; x += 16) {
          const wy = fy + Math.sin((x / size) * Math.PI * 2 * freq + phase) * amp;
          if (x === 0) ctx.moveTo(x, wy);
          else ctx.lineTo(x, wy);
        }
        ctx.stroke();
      }

      // 深い板間目地溝
      ctx.fillStyle = oklchToCSS(0.20, 0.045, 48, 0.88);
      ctx.fillRect(0, y0, size, 3.0);
      const seamX = Math.floor(((p * 0.37 + 0.2) % 1) * size);
      ctx.fillRect(seamX, y0, 2.8, plankH);
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateWoodTimberTexture',
      minRough: 0.62,
      maxRough: 0.94,
      invertRough: true,
      bumpContrast: 1.75,
      repeatX: 2,
      repeatY: 2,
      anisotropy: aniso
    });
  }

  // ⑦ 石積み・丸石・石畳テクスチャ (512×512) — 目地溝 L=0.22 の高立体コントラスト
  function generateStoneMasonryTexture(size, aniso) {
    const rng = makeTexRNG(606);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    // 深いモルタル目地溝 (L=0.22)
    ctx.fillStyle = oklchToCSS(0.22, 0.022, 72);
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
        const rx = cellW * (0.41 + (rng() - 0.5) * 0.06);
        const ry = cellH * (0.39 + (rng() - 0.5) * 0.06);
        const stoneL = 0.72 + (rng() - 0.5) * 0.16;
        const stoneH = 68 + (rng() - 0.5) * 30;

        const g = ctx.createRadialGradient(cx - rx * 0.24, cy - ry * 0.24, 2, cx, cy, Math.max(rx, ry));
        g.addColorStop(0, oklchToCSS(Math.min(0.92, stoneL + 0.10), 0.022, stoneH));
        g.addColorStop(0.72, oklchToCSS(stoneL, 0.025, stoneH));
        g.addColorStop(1, oklchToCSS(stoneL - 0.18, 0.022, stoneH));

        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.roundRect
          ? ctx.roundRect(cx - rx, cy - ry, rx * 2, ry * 2, 9)
          : ctx.rect(cx - rx, cy - ry, rx * 2, ry * 2);
        ctx.fill();
      }
    }

    for (let i = 0; i < 2800; i++) {
      const x = rng() * size;
      const y = rng() * size;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(16,14,12,0.22)';
      ctx.fillRect(x, y, 2, 2);
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateStoneMasonryTexture',
      minRough: 0.62,
      maxRough: 0.96,
      invertRough: true,
      bumpContrast: 1.95,
      repeatX: 2,
      repeatY: 2,
      anisotropy: aniso
    });
  }

  // ⑧ 家屋のコテ塗り砂漆喰外壁テクスチャ (512×512)
  function generatePlasterWallTexture(size, aniso) {
    const rng = makeTexRNG(707);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.84, 0.025, 84);
    ctx.fillRect(0, 0, size, size);

    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    for (let i = 0; i < 580; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 15 + rng() * 28;
      const a0 = rng() * Math.PI;
      const L = 0.74 + rng() * 0.15;
      ctx.strokeStyle = oklchToCSS(L, 0.028, 82 + (rng() - 0.5) * 8, 0.36);
      drawWrapped(size, x, y, r + 8, (wx, wy) => {
        ctx.beginPath();
        ctx.arc(wx, wy, r, a0, a0 + 1.35);
        ctx.stroke();
      });
    }

    for (let i = 0; i < 3200; i++) {
      ctx.fillStyle = oklchToCSS(0.66 + rng() * 0.22, 0.028, 80, 0.38);
      ctx.fillRect(rng() * size, rng() * size, 1.8, 1.8);
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generatePlasterWallTexture',
      minRough: 0.78,
      maxRough: 0.98,
      invertRough: true,
      bumpContrast: 1.5,
      repeatX: 2,
      repeatY: 2,
      anisotropy: aniso
    });
  }

  // ⑨ 釉薬陶器屋根瓦テクスチャ (512×512) — ツヤ山と深い重なり目地影
  function generateCeramicRoofTexture(size, aniso) {
    const rng = makeTexRNG(808);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.76, 0.012, 70);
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
        g.addColorStop(0.0, oklchToCSS(0.46 + shade, 0.01, 70));
        g.addColorStop(0.34, oklchToCSS(0.92 + shade, 0.01, 70));
        g.addColorStop(0.74, oklchToCSS(0.74 + shade, 0.01, 70));
        g.addColorStop(1.0, oklchToCSS(0.36 + shade, 0.01, 70));
        ctx.fillStyle = g;
        ctx.fillRect(x0, y0, w, h);

        // 瓦の重なり段差の濃い落ち影
        const vg = ctx.createLinearGradient(x0, y0 + h - 13, x0, y0 + h);
        vg.addColorStop(0, 'rgba(0,0,0,0)');
        vg.addColorStop(1, 'rgba(10,8,8,0.62)');
        ctx.fillStyle = vg;
        ctx.fillRect(x0, y0 + h - 13, w, 13);
      }
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateCeramicRoofTexture',
      minRough: 0.58,
      maxRough: 1.0,
      invertRough: true,
      bumpContrast: 2.0,
      repeatX: 3,
      repeatY: 3,
      anisotropy: aniso
    });
  }

  // ⑩ 織り布・洗濯物・万国旗・暖簾テクスチャ (512×512)
  function generateWovenFabricTexture(size, aniso) {
    const rng = makeTexRNG(909);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.86, 0.010, 90);
    ctx.fillRect(0, 0, size, size);

    const pitch = 8;
    for (let y = 0; y < size; y += pitch) {
      ctx.fillStyle = (y / pitch) % 2 === 0 ? 'rgba(255,255,255,0.24)' : 'rgba(32,38,52,0.13)';
      ctx.fillRect(0, y, size, pitch * 0.5);
    }
    for (let x = 0; x < size; x += pitch) {
      ctx.fillStyle = (x / pitch) % 2 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(32,38,52,0.14)';
      ctx.fillRect(x, 0, pitch * 0.5, size);
    }

    for (let i = 0; i < 20; i++) {
      const x = rng() * size;
      const g = ctx.createLinearGradient(x - 26, 0, x + 26, size);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.5, 'rgba(24,30,46,0.11)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateWovenFabricTexture',
      minRough: 0.76,
      maxRough: 0.98,
      invertRough: true,
      bumpContrast: 1.45,
      repeatX: 2,
      repeatY: 2,
      anisotropy: aniso
    });
  }

  // ⑪ ヘアライン研磨金属・リベットテクスチャ (512×512)
  function generateBrushedMetalTexture(size, aniso) {
    const rng = makeTexRNG(1010);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.80, 0.012, 240);
    ctx.fillRect(0, 0, size, size);

    for (let y = 0; y < size; y++) {
      const L = 0.73 + (rng() - 0.5) * 0.16;
      ctx.fillStyle = oklchToCSS(L, 0.012, 240, 0.58);
      ctx.fillRect(0, y, size, 1);
    }

    ctx.strokeStyle = 'rgba(22,28,38,0.48)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(6, 6, size - 12, size - 12);

    const rivets = [22, size * 0.5, size - 22];
    for (let ix = 0; ix < rivets.length; ix++) {
      for (let iy = 0; iy < rivets.length; iy++) {
        if (ix === 1 && iy === 1) continue;
        const rx = rivets[ix];
        const ry = rivets[iy];
        const g = ctx.createRadialGradient(rx - 2, ry - 2, 1, rx, ry, 7);
        g.addColorStop(0, 'rgba(255,255,255,0.90)');
        g.addColorStop(1, 'rgba(30,35,45,0.80)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(rx, ry, 6.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateBrushedMetalTexture',
      minRough: 0.55,
      maxRough: 1.0,
      invertRough: true,
      bumpContrast: 1.55,
      repeatX: 1,
      repeatY: 1,
      anisotropy: aniso
    });
  }

  // ⑫ 住民肌・ほっぺ・虹用の柔らか有機ベルベットテクスチャ (512×512)
  function generateOrganicVelvetTexture(size, aniso) {
    const rng = makeTexRNG(1111);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.88, 0.008, 75);
    ctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 360; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 12 + rng() * 30;
      const bright = i % 2 === 0;
      drawWrapped(size, x, y, r, (wx, wy) => {
        const g = ctx.createRadialGradient(wx - r * 0.2, wy - r * 0.2, 1, wx, wy, r);
        g.addColorStop(0, bright ? 'rgba(255,255,255,0.20)' : 'rgba(65,60,72,0.14)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(wx, wy, r, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateOrganicVelvetTexture',
      minRough: 0.62,
      maxRough: 0.92,
      invertRough: true,
      bumpContrast: 1.15,
      repeatX: 2,
      repeatY: 2,
      anisotropy: aniso
    });
  }

  // ⑬ 主役積雲専用の多層カリフラワー状セルラーパフテクスチャ (512×512, 新規)
  function generateCumulusCloudTexture(size, aniso) {
    const rng = makeTexRNG(1212);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    // 蒸気フィラメントのくぼみベースと純白カリフラワー中心
    ctx.fillStyle = oklchToCSS(0.955, 0.005, 92);
    ctx.fillRect(0, 0, size, size);

    // 大・中・小3階層のモコモコ蒸気セルドーム
    const layers = [
      { count: 64, rMin: 36, rMax: 74, coreAlpha: 0.44, rimAlpha: 0.16 },
      { count: 140, rMin: 18, rMax: 42, coreAlpha: 0.36, rimAlpha: 0.12 },
      { count: 260, rMin: 8, rMax: 20, coreAlpha: 0.28, rimAlpha: 0.08 }
    ];
    for (let l = 0; l < layers.length; l++) {
      const cfg = layers[l];
      for (let i = 0; i < cfg.count; i++) {
        const x = rng() * size;
        const y = rng() * size;
        const r = cfg.rMin + rng() * (cfg.rMax - cfg.rMin);
        drawWrapped(size, x, y, r + 4, (wx, wy) => {
          const g = ctx.createRadialGradient(wx - r * 0.22, wy - r * 0.24, r * 0.06, wx, wy, r);
          g.addColorStop(0.0, 'rgba(255, 255, 255, ' + cfg.coreAlpha + ')');
          g.addColorStop(0.68, 'rgba(248, 251, 255, ' + (cfg.coreAlpha * 0.45) + ')');
          g.addColorStop(0.90, 'rgba(138, 158, 186, ' + cfg.rimAlpha + ')');
          g.addColorStop(1.0, 'rgba(138, 158, 186, 0.0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(wx, wy, r, 0, Math.PI * 2);
          ctx.fill();
        });
      }
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateCumulusCloudTexture',
      minRough: 0.78,
      maxRough: 0.98,
      invertRough: true,
      bumpContrast: 1.15,
      repeatX: 2,
      repeatY: 2,
      anisotropy: aniso
    });
  }

  // ⑭ 植物専用の葉脈ネットワーク＆クチクラワックス光沢テクスチャ (512×512, 新規)
  function generateLeafVenationTexture(size, aniso) {
    const rng = makeTexRNG(1313);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    // 色相乗算を濁らせないニュートラル高精細リーフ明暗ベース
    ctx.fillStyle = oklchToCSS(0.80, 0.018, 138);
    ctx.fillRect(0, 0, size, size);

    // 葉面のクチクラ光沢ムラと葉肉セル
    for (let i = 0; i < 320; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 14 + rng() * 34;
      const bright = i % 2 === 0;
      drawWrapped(size, x, y, r, (wx, wy) => {
        const g = ctx.createRadialGradient(wx, wy, 2, wx, wy, r);
        g.addColorStop(0, bright ? 'rgba(255,255,255,0.24)' : 'rgba(24,42,26,0.20)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(wx, wy, r, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // 4列の主脈（midrib）と左右へ分岐する側脈（lateral veins）ネットワーク
    const cols = 4;
    const colW = size / cols;
    ctx.lineCap = 'round';
    for (let col = 0; col < cols; col++) {
      const cx = col * colW + colW * 0.5;
      // 主脈脇のくぼみ陰影と明るい主脈リッジ
      ctx.strokeStyle = 'rgba(22, 38, 24, 0.34)';
      ctx.lineWidth = 5.0;
      ctx.beginPath();
      ctx.moveTo(cx + 1.5, 0);
      ctx.lineTo(cx + 1.5, size);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(245, 255, 242, 0.46)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, size);
      ctx.stroke();

      const ribs = 14;
      const ribStep = size / ribs;
      for (let r = 0; r < ribs; r++) {
        const y0 = r * ribStep + (col % 2) * (ribStep * 0.5);
        [-1, 1].forEach((dir) => {
          drawWrapped(size, cx, y0, colW * 0.6, (wx, wy) => {
            ctx.strokeStyle = 'rgba(24, 44, 26, 0.28)';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(wx, wy + 1);
            ctx.quadraticCurveTo(wx + dir * colW * 0.24, wy - ribStep * 0.18, wx + dir * colW * 0.46, wy - ribStep * 0.44);
            ctx.stroke();

            ctx.strokeStyle = 'rgba(245, 255, 240, 0.38)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(wx, wy);
            ctx.quadraticCurveTo(wx + dir * colW * 0.24, wy - ribStep * 0.20, wx + dir * colW * 0.46, wy - ribStep * 0.46);
            ctx.stroke();
          });
        });
      }
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateLeafVenationTexture',
      minRough: 0.38,
      maxRough: 0.74,
      invertRough: true,
      bumpContrast: 1.60,
      repeatX: 2,
      repeatY: 2,
      anisotropy: aniso
    });
  }

  // ⑮ カエルの湿潤表皮・熟れたトマト／果実専用の微細毛穴＆鋭い艶テクスチャ (512×512, 新規)
  function generateGlossySkinTexture(size, aniso) {
    const rng = makeTexRNG(1414);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    // 赤トマトにも緑カエルにも色濁りなく乗算できる高透明感ニュートラル明度ベース
    ctx.fillStyle = oklchToCSS(0.86, 0.008, 95);
    ctx.fillRect(0, 0, size, size);

    // みずみずしい表皮の滑らかな張りと微細ディンプル（毛穴・果点スペックル）
    for (let i = 0; i < 420; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 8 + rng() * 22;
      drawWrapped(size, x, y, r, (wx, wy) => {
        const g = ctx.createRadialGradient(wx - r * 0.25, wy - r * 0.25, 1, wx, wy, r);
        g.addColorStop(0, 'rgba(255, 255, 255, 0.26)');
        g.addColorStop(0.75, 'rgba(235, 240, 238, 0.06)');
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(wx, wy, r, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // 果点・表皮マイクロポア
    for (let i = 0; i < 1400; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 1.0 + rng() * 2.2;
      const isHighlightSpeck = i % 3 === 0;
      ctx.fillStyle = isHighlightSpeck ? 'rgba(255,255,255,0.34)' : 'rgba(30,28,32,0.16)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateGlossySkinTexture',
      minRough: 0.08,
      maxRough: 0.28,
      invertRough: true,
      bumpContrast: 1.10,
      repeatX: 2,
      repeatY: 2,
      anisotropy: aniso
    });
  }

  // ⑯ 和紙の繊維ムラと黒竹の横ひごリブ8本の提灯専用テクスチャ (512×512, 新規)
  function generateWashiLanternTexture(size, aniso) {
    const rng = makeTexRNG(1616);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    // 内側の灯りが温かく透ける手漉き和紙ベース
    ctx.fillStyle = oklchToCSS(0.90, 0.025, 78);
    ctx.fillRect(0, 0, size, size);

    // 楮（こうぞ）和紙の絡み合う繊維ストローク
    ctx.lineCap = 'round';
    for (let i = 0; i < 1600; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const len = 10 + rng() * 26;
      const ang = rng() * Math.PI * 2;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(255, 252, 240, 0.34)' : 'rgba(120, 88, 60, 0.14)';
      ctx.lineWidth = 0.8 + rng() * 1.4;
      drawWrapped(size, x, y, 28, (wx, wy) => {
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.quadraticCurveTo(
          wx + Math.cos(ang + 0.3) * len * 0.5,
          wy + Math.sin(ang + 0.3) * len * 0.5,
          wx + Math.cos(ang) * len,
          wy + Math.sin(ang) * len
        );
        ctx.stroke();
      });
    }

    // 黒竹の横ひごリブ8本（竹ひご部分は暗く引き締まり、上下に和紙の蛇腹陰影が入る）
    const ribCount = 8;
    const ribSpacing = size / ribCount;
    for (let r = 0; r < ribCount; r++) {
      const ry = r * ribSpacing + ribSpacing * 0.5;

      // 蛇腹の谷折りソフト陰影
      const foldG = ctx.createLinearGradient(0, ry - 14, 0, ry + 14);
      foldG.addColorStop(0.0, 'rgba(0,0,0,0)');
      foldG.addColorStop(0.42, 'rgba(35,18,12,0.28)');
      foldG.addColorStop(0.58, 'rgba(35,18,12,0.28)');
      foldG.addColorStop(1.0, 'rgba(0,0,0,0)');
      ctx.fillStyle = foldG;
      ctx.fillRect(0, ry - 14, size, 28);

      // 黒竹ひご本体
      ctx.fillStyle = oklchToCSS(0.18, 0.025, 45, 0.94);
      ctx.fillRect(0, ry - 2.6, size, 5.2);
      ctx.fillStyle = 'rgba(255, 240, 220, 0.22)';
      ctx.fillRect(0, ry - 1.8, size, 1.3);
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateWashiLanternTexture',
      minRough: 0.55,
      maxRough: 0.85,
      invertRough: false,
      bumpContrast: 1.75,
      repeatX: 1,
      repeatY: 1,
      anisotropy: aniso
    });
  }

  // 接地部の放射グラデーション接触影（中心アルファ 0.72 に強化）
  function generateContactAOTexture() {
    const size = 256;
    const c = createCanvas(size);
    const ctx = c.getContext('2d');
    const half = size * 0.5;
    const g = ctx.createRadialGradient(half, half, 4, half, half, half);
    g.addColorStop(0.0, 'rgba(10, 18, 28, 0.72)');
    g.addColorStop(0.44, 'rgba(10, 18, 28, 0.42)');
    g.addColorStop(0.76, 'rgba(10, 18, 28, 0.14)');
    g.addColorStop(1.0, 'rgba(10, 18, 28, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  // 雲の真下に映る非言語水滴ガイドリングテクスチャ (256×256)
  function generateRainTargetRingTexture() {
    const size = 256;
    const c = createCanvas(size);
    const ctx = c.getContext('2d');
    const half = size * 0.5;

    const g = ctx.createRadialGradient(half, half, 12, half, half, half - 6);
    g.addColorStop(0.0, 'rgba(120, 215, 255, 0.18)');
    g.addColorStop(0.72, 'rgba(120, 215, 255, 0.08)');
    g.addColorStop(0.88, 'rgba(255, 255, 255, 0.78)');
    g.addColorStop(0.95, 'rgba(105, 208, 255, 0.48)');
    g.addColorStop(1.0, 'rgba(105, 208, 255, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  // ---------------------------------------------------------------------------
  // 4. 屋外スカイ＆アース環境ドーム (Outdoor RoomEnvironment) & RoundedBoxGeometry
  //    r128 非物理ライト減衰での PointLight(900) 白飛びバグと下方白反射を完全解消
  // ---------------------------------------------------------------------------
  function ensureThreeExtensions() {
    if (typeof THREE === 'undefined') return;

    class OutdoorSkyEarthEnvironment extends THREE.Scene {
      constructor() {
        super();
        const unitBox = new THREE.BoxGeometry(1, 1, 1);

        // BoxGeometry の6面マテリアル順序: [+X, -X, +Y(天頂), -Y(地面), +Z, -Z]
        const zenithMat = new THREE.MeshBasicMaterial({
          color: oklchToHex(0.52, 0.11, 244),
          side: THREE.BackSide
        });
        const horizonMat = new THREE.MeshBasicMaterial({
          color: oklchToHex(0.64, 0.065, 232),
          side: THREE.BackSide
        });
        const earthBounceMat = new THREE.MeshBasicMaterial({
          color: oklchToHex(0.20, 0.045, 140),
          side: THREE.BackSide
        });

        // 外殻ドームボックス (32 × 28 × 32, y = -10 〜 +18 で太陽パネルを内部に包含)
        const skyShell = new THREE.Mesh(unitBox, [
          horizonMat,
          horizonMat,
          zenithMat,
          earthBounceMat,
          horizonMat,
          horizonMat
        ]);
        skyShell.position.set(0, 4.0, 0);
        skyShell.scale.set(32.0, 28.0, 32.0);
        this.add(skyShell);

        // 下半球 (y < 0) への空色回り込みを遮断する暗い地面バウンススカート＆フロア
        // これにより雲底・軒裏・樹冠下に必ず自然な暗部が形成される
        const groundFloorGeo = new THREE.PlaneGeometry(31.8, 31.8);
        groundFloorGeo.rotateX(-Math.PI * 0.5);
        const groundFloor = new THREE.Mesh(
          groundFloorGeo,
          new THREE.MeshBasicMaterial({ color: oklchToHex(0.20, 0.045, 140), side: THREE.DoubleSide })
        );
        groundFloor.position.set(0, -1.2, 0);
        this.add(groundFloor);

        // 太陽方向ハイライトパネル（水面・金属・釉薬瓦・カエル・トマトに鋭い鏡面キャッチライトを作る）
        const sunPanel = new THREE.Mesh(
          unitBox,
          new THREE.MeshBasicMaterial({ color: 0xfff3d1 })
        );
        sunPanel.position.set(-11.0, 15.5, 8.5);
        sunPanel.scale.set(5.5, 5.5, 0.3);
        sunPanel.lookAt(0, 0, 0);
        this.add(sunPanel);

        // 補助スカイパネル
        const skyFillPanel = new THREE.Mesh(
          unitBox,
          new THREE.MeshBasicMaterial({ color: oklchToHex(0.72, 0.06, 228) })
        );
        skyFillPanel.position.set(12.0, 10.0, -8.0);
        skyFillPanel.scale.set(0.3, 6.5, 8.0);
        this.add(skyFillPanel);

        // 補助ライト強度は厳格に 1.05 以下（旧900バグを根治）
        const gentleSunPoint = new THREE.PointLight(0xfff6e0, 1.05, 36, 1);
        gentleSunPoint.position.set(-8.5, 12.5, 6.5);
        this.add(gentleSunPoint);
      }
    }
    THREE.RoomEnvironment = OutdoorSkyEarthEnvironment;

    if (typeof THREE.RoundedBoxGeometry !== 'function') {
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
  // 5. 16種テクスチャライブラリ & 全マテリアル台帳ビルダー
  // ---------------------------------------------------------------------------
  function buildTextureAndMaterialLibrary(renderer) {
    ensureThreeExtensions();
    const maxAniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;

    const sets = {
      grass_meadow_1024: generateGrassMeadowTexture(1024, maxAniso),
      furrowed_soil_1024: generateFurrowedSoilTexture(1024, maxAniso),
      water_caustics_1024: generateWaterRippleTexture(1024, maxAniso),
      coastal_sand_1024: generateCoastalSandTexture(1024, maxAniso),
      cliff_rock_1024: generateCliffRockTexture(1024, maxAniso),
      wood_timber_512: generateWoodTimberTexture(512, maxAniso),
      stone_masonry_512: generateStoneMasonryTexture(512, maxAniso),
      plaster_wall_512: generatePlasterWallTexture(512, maxAniso),
      ceramic_tile_512: generateCeramicRoofTexture(512, maxAniso),
      woven_fabric_512: generateWovenFabricTexture(512, maxAniso),
      brushed_metal_512: generateBrushedMetalTexture(512, maxAniso),
      organic_velvet_512: generateOrganicVelvetTexture(512, maxAniso),
      cumulus_puff_512: generateCumulusCloudTexture(512, maxAniso),
      foliage_leaf_512: generateLeafVenationTexture(512, maxAniso),
      glossy_organic_512: generateGlossySkinTexture(512, maxAniso),
      washi_lantern_512: generateWashiLanternTexture(512, maxAniso)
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
        roughness: o.roughness !== undefined ? o.roughness : 0.88,
        metalness: o.metalness !== undefined ? o.metalness : 0.0,
        envMapIntensity: o.envMapIntensity !== undefined ? o.envMapIntensity : 0.35,
        side: o.side !== undefined ? o.side : THREE.FrontSide,
        transparent: !!o.transparent,
        opacity: o.opacity !== undefined ? o.opacity : 1.0
      };

      if (o.depthWrite !== undefined) {
        matConfig.depthWrite = o.depthWrite;
      }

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
        metalness: matConfig.metalness,
        envMapIntensity: matConfig.envMapIntensity
      };
      return mat;
    }

    // -------------------------------------------------------------------------
    // 全PBRマテリアル一括生成（「雲だけが白い」明度設計＆素材別反射コントラスト）
    // -------------------------------------------------------------------------

    // 1. 主役の積雲3階層 ＋ 遠景雲 (cumulus_puff_512)
    createPBRMaterial('mat_cloud_crown', 'cumulus_puff_512', {
      oklch: [0.96, 0.012, 88], roughness: 0.86, metalness: 0.0, bumpScale: 0.024, envMapIntensity: 0.42,
      emissive: 0xffdf72, emissiveIntensity: 0.0
    });
    createPBRMaterial('mat_cloud_mid', 'cumulus_puff_512', {
      oklch: [0.85, 0.024, 232], roughness: 0.90, metalness: 0.0, bumpScale: 0.028, envMapIntensity: 0.38,
      emissive: 0xffcf58, emissiveIntensity: 0.0
    });
    createPBRMaterial('mat_cloud_base', 'cumulus_puff_512', {
      oklch: [0.63, 0.042, 244], roughness: 0.94, metalness: 0.0, bumpScale: 0.032, envMapIntensity: 0.30,
      emissive: 0xffbe42, emissiveIntensity: 0.0
    });
    // 後方互換参照エイリアス（同一3マップ登録）
    materials.mat_cloud_puff = materials.mat_cloud_crown;
    createPBRMaterial('mat_distant_cloud', 'cumulus_puff_512', {
      oklch: [0.84, 0.025, 232], roughness: 0.94, metalness: 0.0, bumpScale: 0.018, envMapIntensity: 0.28,
      transparent: true, opacity: 0.88
    });

    // 2. 地形・断崖・遠景連山・水面系 (1024×1024)
    createPBRMaterial('mat_meadow_ground', 'grass_meadow_1024', {
      oklch: [0.76, 0.05, 138], roughness: 0.92, metalness: 0.0, bumpScale: 0.055, envMapIntensity: 0.32
    });
    createPBRMaterial('mat_cliff_rock', 'cliff_rock_1024', {
      oklch: [0.62, 0.035, 68], roughness: 0.88, metalness: 0.02, bumpScale: 0.085, envMapIntensity: 0.35
    });
    createPBRMaterial('mat_distant_hill', 'grass_meadow_1024', {
      oklch: [0.62, 0.085, 148], roughness: 0.94, metalness: 0.0, bumpScale: 0.035, envMapIntensity: 0.28
    });
    createPBRMaterial('mat_distant_mountain_near', 'cliff_rock_1024', {
      oklch: [0.50, 0.075, 178], roughness: 0.94, metalness: 0.0, bumpScale: 0.045, envMapIntensity: 0.24
    });
    createPBRMaterial('mat_distant_mountain_far', 'cliff_rock_1024', {
      oklch: [0.60, 0.065, 224], roughness: 0.96, metalness: 0.0, bumpScale: 0.028, envMapIntensity: 0.20
    });
    createPBRMaterial('mat_coastal_sand', 'coastal_sand_1024', {
      oklch: [0.74, 0.055, 76], roughness: 0.86, metalness: 0.0, bumpScale: 0.042, envMapIntensity: 0.35
    });
    createPBRMaterial('mat_farm_soil', 'furrowed_soil_1024', {
      oklch: [0.64, 0.065, 55], roughness: 0.94, metalness: 0.0, bumpScale: 0.085, envMapIntensity: 0.28
    });
    createPBRMaterial('mat_pond_dry_bed', 'furrowed_soil_1024', {
      oklch: [0.60, 0.058, 66], roughness: 0.92, metalness: 0.0, bumpScale: 0.065, envMapIntensity: 0.28
    });
    createPBRMaterial('mat_sports_track', 'furrowed_soil_1024', {
      oklch: [0.70, 0.072, 64], roughness: 0.90, metalness: 0.0, bumpScale: 0.040, envMapIntensity: 0.30
    });
    createPBRMaterial('mat_sea_water', 'water_caustics_1024', {
      oklch: [0.72, 0.085, 232], roughness: 0.08, metalness: 0.08, bumpScale: 0.045,
      envMapIntensity: 1.25, transparent: true, opacity: 0.88
    });
    createPBRMaterial('mat_sea_foam', 'water_caustics_1024', {
      oklch: [0.88, 0.020, 224], roughness: 0.42, metalness: 0.02, bumpScale: 0.020,
      envMapIntensity: 0.48, transparent: true, opacity: 0.78, depthWrite: false
    });
    createPBRMaterial('mat_pond_water', 'water_caustics_1024', {
      oklch: [0.68, 0.095, 212], roughness: 0.06, metalness: 0.10, bumpScale: 0.025,
      envMapIntensity: 1.35, transparent: true, opacity: 0.90
    });
    createPBRMaterial('mat_puddle_water', 'water_caustics_1024', {
      oklch: [0.64, 0.075, 226], roughness: 0.06, metalness: 0.10, bumpScale: 0.025,
      envMapIntensity: 1.35, transparent: true, opacity: 0.88
    });
    createPBRMaterial('mat_raindrop_3d', 'water_caustics_1024', {
      oklch: [0.78, 0.095, 224], roughness: 0.10, metalness: 0.08, bumpScale: 0.015,
      envMapIntensity: 1.35, transparent: true, opacity: 0.84
    });

    // 3. 木材・石材・漆喰外壁・釉薬陶器瓦 (512×512)
    createPBRMaterial('mat_timber_dark', 'wood_timber_512', {
      oklch: [0.34, 0.068, 50], roughness: 0.80, metalness: 0.0, bumpScale: 0.055, envMapIntensity: 0.34
    });
    createPBRMaterial('mat_timber_warm', 'wood_timber_512', {
      oklch: [0.58, 0.092, 60], roughness: 0.80, metalness: 0.0, bumpScale: 0.055, envMapIntensity: 0.34
    });
    createPBRMaterial('mat_stone_path', 'stone_masonry_512', {
      oklch: [0.64, 0.028, 75], roughness: 0.82, metalness: 0.02, bumpScale: 0.072, envMapIntensity: 0.40
    });
    createPBRMaterial('mat_stone_rim', 'stone_masonry_512', {
      oklch: [0.52, 0.032, 238], roughness: 0.82, metalness: 0.02, bumpScale: 0.072, envMapIntensity: 0.40
    });
    createPBRMaterial('mat_plaster_cream', 'plaster_wall_512', {
      oklch: [0.76, 0.038, 84], roughness: 0.93, metalness: 0.0, bumpScale: 0.042, envMapIntensity: 0.28
    });
    createPBRMaterial('mat_plaster_ochre', 'plaster_wall_512', {
      oklch: [0.70, 0.072, 74], roughness: 0.93, metalness: 0.0, bumpScale: 0.042, envMapIntensity: 0.28
    });
    createPBRMaterial('mat_roof_terracotta', 'ceramic_tile_512', {
      oklch: [0.48, 0.175, 32], roughness: 0.26, metalness: 0.06, bumpScale: 0.080, envMapIntensity: 0.95
    });
    createPBRMaterial('mat_roof_cobalt', 'ceramic_tile_512', {
      oklch: [0.38, 0.135, 254], roughness: 0.26, metalness: 0.06, bumpScale: 0.080, envMapIntensity: 0.95
    });
    createPBRMaterial('mat_roof_moss', 'ceramic_tile_512', {
      oklch: [0.40, 0.125, 154], roughness: 0.26, metalness: 0.06, bumpScale: 0.080, envMapIntensity: 0.95
    });
    createPBRMaterial('mat_roof_ochre', 'ceramic_tile_512', {
      oklch: [0.52, 0.150, 60], roughness: 0.26, metalness: 0.06, bumpScale: 0.080, envMapIntensity: 0.95
    });

    // 4. 織り布・衣服・洗濯物・万国旗・帆布 (woven_fabric_512)
    createPBRMaterial('mat_cloth_white', 'woven_fabric_512', {
      oklch: [0.84, 0.018, 90], roughness: 0.92, metalness: 0.0, bumpScale: 0.032, envMapIntensity: 0.30, side: THREE.DoubleSide
    });
    createPBRMaterial('mat_cloth_sky', 'woven_fabric_512', {
      oklch: [0.68, 0.135, 226], roughness: 0.92, metalness: 0.0, bumpScale: 0.032, envMapIntensity: 0.30, side: THREE.DoubleSide
    });
    createPBRMaterial('mat_cloth_coral', 'woven_fabric_512', {
      oklch: [0.60, 0.195, 24], roughness: 0.92, metalness: 0.0, bumpScale: 0.032, envMapIntensity: 0.30, side: THREE.DoubleSide
    });
    createPBRMaterial('mat_cloth_gold', 'woven_fabric_512', {
      oklch: [0.76, 0.165, 82], roughness: 0.92, metalness: 0.0, bumpScale: 0.032, envMapIntensity: 0.30, side: THREE.DoubleSide
    });
    createPBRMaterial('mat_cloth_sail', 'woven_fabric_512', {
      oklch: [0.82, 0.028, 84], roughness: 0.90, metalness: 0.0, bumpScale: 0.035, envMapIntensity: 0.30, side: THREE.DoubleSide
    });

    // 5. 研磨金属・鍛鉄・銅・クローム・ガラス灯火 (brushed_metal_512)
    createPBRMaterial('mat_metal_iron', 'brushed_metal_512', {
      oklch: [0.22, 0.025, 250], roughness: 0.38, metalness: 0.88, bumpScale: 0.028, envMapIntensity: 1.35
    });
    createPBRMaterial('mat_metal_copper', 'brushed_metal_512', {
      oklch: [0.58, 0.145, 50], roughness: 0.24, metalness: 0.88, bumpScale: 0.028, envMapIntensity: 1.35
    });
    createPBRMaterial('mat_metal_chrome', 'brushed_metal_512', {
      oklch: [0.78, 0.015, 240], roughness: 0.14, metalness: 0.88, bumpScale: 0.024, envMapIntensity: 1.35
    });
    createPBRMaterial('mat_metal_fan_body', 'brushed_metal_512', {
      oklch: [0.54, 0.135, 222], roughness: 0.26, metalness: 0.84, bumpScale: 0.026, envMapIntensity: 1.35
    });
    createPBRMaterial('mat_lantern_glass', 'brushed_metal_512', {
      oklch: [0.84, 0.09, 84], roughness: 0.16, metalness: 0.14, bumpScale: 0.010,
      envMapIntensity: 1.35, emissiveOKLCH: [0.76, 0.15, 80], emissiveIntensity: 0.26
    });

    // 6. 葉脈ワックス植物系 (foliage_leaf_512)
    createPBRMaterial('mat_foliage_canopy', 'foliage_leaf_512', {
      oklch: [0.48, 0.155, 140], roughness: 0.64, metalness: 0.0, bumpScale: 0.058, envMapIntensity: 0.42, side: THREE.DoubleSide
    });
    createPBRMaterial('mat_foliage_cypress', 'foliage_leaf_512', {
      oklch: [0.40, 0.125, 152], roughness: 0.52, metalness: 0.0, bumpScale: 0.050, envMapIntensity: 0.48
    });
    createPBRMaterial('mat_lily_pad', 'foliage_leaf_512', {
      oklch: [0.50, 0.160, 136], roughness: 0.48, metalness: 0.0, bumpScale: 0.048, envMapIntensity: 0.52
    });
    createPBRMaterial('mat_veg_cabbage', 'foliage_leaf_512', {
      oklch: [0.58, 0.170, 135], roughness: 0.46, metalness: 0.0, bumpScale: 0.044, envMapIntensity: 0.55
    });
    createPBRMaterial('mat_flower_petal', 'foliage_leaf_512', {
      oklch: [0.88, 0.02, 90], roughness: 0.50, metalness: 0.0, bumpScale: 0.022, envMapIntensity: 0.45, side: THREE.DoubleSide
    });

    // 7. みずみずしい湿潤表皮・熟れた果実・黒目 (glossy_organic_512)
    createPBRMaterial('mat_frog_green', 'glossy_organic_512', {
      oklch: [0.56, 0.185, 136], roughness: 0.16, metalness: 0.02, bumpScale: 0.022, envMapIntensity: 1.15
    });
    createPBRMaterial('mat_frog_belly', 'glossy_organic_512', {
      oklch: [0.82, 0.09, 102], roughness: 0.28, metalness: 0.0, bumpScale: 0.018, envMapIntensity: 0.75
    });
    createPBRMaterial('mat_veg_tomato', 'glossy_organic_512', {
      oklch: [0.52, 0.220, 27], roughness: 0.16, metalness: 0.02, bumpScale: 0.022, envMapIntensity: 1.15
    });
    createPBRMaterial('mat_veg_carrot', 'glossy_organic_512', {
      oklch: [0.60, 0.195, 48], roughness: 0.24, metalness: 0.02, bumpScale: 0.024, envMapIntensity: 0.90
    });
    createPBRMaterial('mat_veg_pumpkin', 'glossy_organic_512', {
      oklch: [0.62, 0.185, 62], roughness: 0.26, metalness: 0.02, bumpScale: 0.028, envMapIntensity: 0.88
    });
    createPBRMaterial('mat_eye_dark', 'glossy_organic_512', {
      oklch: [0.16, 0.02, 250], roughness: 0.14, metalness: 0.05, bumpScale: 0.008, envMapIntensity: 1.25
    });

    // 8. 和紙黒竹リブ提灯 (washi_lantern_512)
    createPBRMaterial('mat_festival_lantern', 'washi_lantern_512', {
      oklch: [0.64, 0.195, 28], roughness: 0.72, metalness: 0.0, bumpScale: 0.040, envMapIntensity: 0.35,
      emissiveOKLCH: [0.74, 0.18, 66], emissiveIntensity: 0.58
    });

    // 9. 住民肌・ほっぺ・7色立体虹アーチ (organic_velvet_512)
    createPBRMaterial('mat_resident_skin', 'organic_velvet_512', {
      oklch: [0.76, 0.082, 56], roughness: 0.74, metalness: 0.0, bumpScale: 0.015, envMapIntensity: 0.34
    });
    createPBRMaterial('mat_cloud_cheek', 'organic_velvet_512', {
      oklch: [0.68, 0.175, 14], roughness: 0.68, metalness: 0.0, bumpScale: 0.015, envMapIntensity: 0.36
    });

    const rainbowOKLCH = [
      ['mat_rainbow_0_red', [0.62, 0.22, 25]],
      ['mat_rainbow_1_orange', [0.70, 0.19, 55]],
      ['mat_rainbow_2_yellow', [0.82, 0.18, 92]],
      ['mat_rainbow_3_green', [0.68, 0.19, 145]],
      ['mat_rainbow_4_cyan', [0.72, 0.14, 210]],
      ['mat_rainbow_5_blue', [0.56, 0.18, 255]],
      ['mat_rainbow_6_violet', [0.58, 0.19, 305]]
    ];
    for (let i = 0; i < rainbowOKLCH.length; i++) {
      const [id, lch] = rainbowOKLCH[i];
      createPBRMaterial(id, 'organic_velvet_512', {
        oklch: lch,
        bumpScale: 0.012,
        roughness: 0.32,
        metalness: 0.04,
        envMapIntensity: 0.65,
        transparent: true,
        opacity: 0.0,
        emissiveOKLCH: lch,
        emissiveIntensity: 0.45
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
