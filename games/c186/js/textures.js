/* ============================================================================
   js/textures.js — OKLCH色空間・屋外IBL・18種専用PBRテクスチャ・カスタムシェーダー（v3）
   ----------------------------------------------------------------------------
   【v3 3Dビジュアル全面刷新ハイライト】
   1. 海と海岸線の刷新：
      - generateCoastalSandTexture から周期水平サイン縞を完全削除し、3階層有機砂粒＆mat_wet_sandを追加。
      - generateWaterRippleTexture から楕円リング線を廃止し、4方向干渉ウェーブレット＋低粗度(0.05〜0.22)化。
      - mat_sea_water を不透明化し、onBeforeCompile で非軸対称4波合成＋解析法線・水深3帯域吸光カラー・
        2層斜め逆スクロール細波バンプ・シュリックフレネル空反射・太陽きらめき・波頭白波を注入。
   2. 背景丘陵・山岳の脱段々模様：
      - 水平線を1本も含まない generateHillsideTerrainTexture (hillside_terrain_1024) を新設し、
        頂点カラー (vertexColors: true) と組み合わせて3層独立山塊の尾根・谷・大気遠近を表現。
      - generateCliffRockTexture の横断黒線18本を廃止し、不規則傾斜割れ目と角礫ファセットへ刷新。
   3. 樹木・植生の脱プラスチック：
      - generateLeafVenationTexture を430枚の重なり葉クラスター＋高粗度(0.86〜0.99)へ全面刷新。
      - mat_foliage_canopy / cypress を艶消し化 (roughness 0.94〜0.95, envMapIntensity 0.12〜0.14) し、
        onBeforeCompile で太陽逆光サブサーフェス透過 (SSS) と微風揺れを付与。
   4. カモメ専用羽毛・黒風切マテリアル新設 (mat_seagull_white, mat_gull_wingtip)。
   5. 主役積雲の3Dボリューム方向別カラー（暖色陽光×涼色空影）＆パフ間くぼみAO＆海／町下部バウンス連動シェーダー。
   6. OutdoorSkyEarthEnvironment の地面フロア引き上げ (y = -0.04) と下部大地バウンス遮光帯による暗部深化。
   ============================================================================ */

(function (global) {
  'use strict';

  const Amefuri = (global.Amefuri = global.Amefuri || {});

  // ---------------------------------------------------------------------------
  // 1. OKLCH → sRGB / リニアsRGB / ACES逆算リニア色空間エンジン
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

  function srgbByteToLinear(b) {
    const s = Math.max(0, Math.min(255, b)) / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }

  function oklchToRGBBytes(L, C, hDeg) {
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
    const floorLin = safeL > 0.12 ? 0.0055 : 0.0012;
    return [
      linearToSRGBByte(Math.max(floorLin, rgb[0])),
      linearToSRGBByte(Math.max(floorLin, rgb[1])),
      linearToSRGBByte(Math.max(floorLin, rgb[2]))
    ];
  }

  function oklchToLinearRGB(L, C, hDeg) {
    const bytes = oklchToRGBBytes(L, C, hDeg);
    return [
      srgbByteToLinear(bytes[0]),
      srgbByteToLinear(bytes[1]),
      srgbByteToLinear(bytes[2])
    ];
  }

  // Three.js r128 ACESFilmicToneMapping (color *= exposure / 0.6) 通過後に
  // 画面上で正確に指定 OKLCH 色となるシェーダー出力リニアRGB値を二分探索で逆算
  function invertACESChannel(targetLin, exposure) {
    const t = Math.max(0.0001, Math.min(0.992, targetLin));
    let lo = 0.0;
    let hi = 12.0;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) * 0.5;
      const aces = (mid * (2.51 * mid + 0.03)) / (mid * (2.43 * mid + 0.59) + 0.14);
      if (aces < t) lo = mid;
      else hi = mid;
    }
    const v = (lo + hi) * 0.5;
    const gain = (exposure || 0.90) / 0.6;
    return v / gain;
  }

  function oklchToPreACESLinear(L, C, hDeg, exposure) {
    const lin = oklchToLinearRGB(L, C, hDeg);
    const exp = exposure || 0.90;
    return [
      invertACESChannel(lin[0], exp),
      invertACESChannel(lin[1], exp),
      invertACESChannel(lin[2], exp)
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
      const aWeight = srcData[p + 3] / 255;
      lum[i] = ((srcData[p] * 0.299 + srcData[p + 1] * 0.587 + srcData[p + 2] * 0.114) / 255) * aWeight;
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
  // 3. 素材別プロシージャルテクスチャ生成関数（全18種）
  // ---------------------------------------------------------------------------

  // ① 草地・野原地面 (1024×1024)
  function generateGrassMeadowTexture(size, aniso) {
    const rng = makeTexRNG(101);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.44, 0.145, 139);
    ctx.fillRect(0, 0, size, size);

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
      minRough: 0.76,
      maxRough: 0.98,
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

    const furrows = 16;
    for (let y = 0; y < size; y += 2) {
      const wave = Math.sin((y / size) * Math.PI * 2 * furrows);
      const L = 0.56 + wave * 0.12;
      ctx.fillStyle = oklchToCSS(L, 0.072, 57, 0.65);
      ctx.fillRect(0, y, size, 2);
    }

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

  // ③ 水面多方向干渉ウェーブレット (1024×1024) — 楕円リング線を全廃し滑らかな4方向干渉法線摂動へ刷新
  function generateWaterRippleTexture(size, aniso) {
    const rng = makeTexRNG(303);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.58, 0.105, 228);
    ctx.fillRect(0, 0, size, size);

    const waveDirs = [
      (22 * Math.PI) / 180,
      (-37 * Math.PI) / 180,
      (61 * Math.PI) / 180,
      (-14 * Math.PI) / 180
    ];

    for (let i = 0; i < 520; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const rx = 20 + rng() * 68;
      const aspect = 0.28 + rng() * 0.34;
      const dir = waveDirs[i % 4] + (rng() - 0.5) * 0.18;
      const L = 0.48 + rng() * 0.28;
      const C = 0.085 + rng() * 0.040;
      const H = 216 + rng() * 24;
      const alpha = 0.18 + rng() * 0.16;
      const colCore = oklchToCSS(L, C, H, alpha);
      const colMid = oklchToCSS(L, C, H, alpha * 0.45);

      drawWrapped(size, x, y, rx + 8, (wx, wy) => {
        ctx.save();
        ctx.translate(wx, wy);
        ctx.rotate(dir);
        ctx.scale(1.0, aspect);
        const g = ctx.createRadialGradient(0, 0, rx * 0.06, 0, 0, rx);
        g.addColorStop(0.0, colCore);
        g.addColorStop(0.55, colMid);
        g.addColorStop(1.0, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateWaterRippleTexture',
      minRough: 0.05,
      maxRough: 0.22,
      invertRough: true,
      bumpContrast: 1.45,
      repeatX: 6,
      repeatY: 6,
      anisotropy: aniso
    });
  }

  // ③-B 砕け波フォーム専用・気泡レース透過テクスチャ (512×512, 新規)
  function generateSeaFoamTexture(size, aniso) {
    const rng = makeTexRNG(3535);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, size, size);

    // 柔らかい泡膜ベース
    for (let i = 0; i < 220; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 16 + rng() * 44;
      drawWrapped(size, x, y, r + 4, (wx, wy) => {
        const g = ctx.createRadialGradient(wx, wy, 2, wx, wy, r);
        g.addColorStop(0.0, 'rgba(246, 252, 255, 0.52)');
        g.addColorStop(0.65, 'rgba(225, 244, 255, 0.24)');
        g.addColorStop(1.0, 'rgba(225, 244, 255, 0.0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(wx, wy, r, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // 気泡レースの網目（白い泡の縁と抜けた気泡穴）
    for (let i = 0; i < 360; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 5 + rng() * 18;
      drawWrapped(size, x, y, r + 4, (wx, wy) => {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
        ctx.lineWidth = 1.6 + rng() * 1.8;
        ctx.beginPath();
        ctx.ellipse(wx, wy, r, r * (0.65 + rng() * 0.35), rng() * Math.PI, 0, Math.PI * 2);
        ctx.stroke();
      });
    }

    // 気泡の抜け穴（消し込みで繊細なレース感を形成）
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 240; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 4 + rng() * 13;
      drawWrapped(size, x, y, r + 2, (wx, wy) => {
        const g = ctx.createRadialGradient(wx, wy, 1, wx, wy, r);
        g.addColorStop(0.0, 'rgba(0,0,0,0.68)');
        g.addColorStop(1.0, 'rgba(0,0,0,0.0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(wx, wy, r, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    ctx.globalCompositeOperation = 'source-over';

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateSeaFoamTexture',
      minRough: 0.45,
      maxRough: 0.85,
      invertRough: false,
      bumpContrast: 1.25,
      repeatX: 3,
      repeatY: 3,
      anisotropy: aniso
    });
  }

  // ④ 海岸砂浜・浅瀬砂礫 (1024×1024) — 水平サイン縞を完全削除し非周期3階層砂粒表現へ刷新
  function generateCoastalSandTexture(size, aniso) {
    const rng = makeTexRNG(404);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.68, 0.058, 78);
    ctx.fillRect(0, 0, size, size);

    // 1. 大スケールの湿り気・乾きムラパッチ 180個
    for (let i = 0; i < 180; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 28 + rng() * 60;
      const L = 0.60 + rng() * 0.14;
      const C = 0.052 + rng() * 0.016;
      const H = 73 + rng() * 10;
      const col = oklchToCSS(L, C, H, 0.22);
      drawWrapped(size, x, y, r + 4, (wx, wy) => {
        const g = ctx.createRadialGradient(wx, wy, 2, wx, wy, r);
        g.addColorStop(0.0, col);
        g.addColorStop(1.0, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(wx, wy, r, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // 2. 中スケールの砂だまり・非周期楕円パッチ 360個（全方向ランダム回転）
    for (let i = 0; i < 360; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const rx = 8 + rng() * 16;
      const ry = rx * (0.45 + rng() * 0.45);
      const rot = rng() * Math.PI;
      const L = 0.58 + rng() * 0.18;
      const C = 0.048 + rng() * 0.020;
      const H = 72 + rng() * 12;
      const col = oklchToCSS(L, C, H, 0.16);
      drawWrapped(size, x, y, rx + 4, (wx, wy) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.ellipse(wx, wy, rx, ry, rot, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // 3. 微細な貝殻片・石英粒・砂礫スペックル 3600粒
    for (let i = 0; i < 3600; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 0.8 + rng() * 2.0;
      const L = 0.44 + rng() * 0.40;
      const C = 0.036 + rng() * 0.028;
      const H = 68 + rng() * 22;
      ctx.fillStyle = oklchToCSS(L, C, H, 0.65);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateCoastalSandTexture',
      minRough: 0.72,
      maxRough: 0.96,
      invertRough: false,
      bumpContrast: 1.35,
      repeatX: 3,
      repeatY: 3,
      anisotropy: aniso
    });
  }

  // ④-B 丘陵・外周山岳専用テクスチャ (1024×1024, 新規) — 水平層理線ゼロ、樹林パッチ＆斜め尾根ストローク
  //      ※第1層(緑)〜第3層(空色霞)の vertexColors を色濁りなく活かす高透過アルベド変調設計
  function generateHillsideTerrainTexture(size, aniso) {
    const rng = makeTexRNG(4848);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    // ベース塗り（頂点カラー乗算時に第3層の空色 H=220 も濁らせない明度・微彩度基準）
    ctx.fillStyle = oklchToCSS(0.76, 0.032, 144);
    ctx.fillRect(0, 0, size, size);

    // 1. 樹林帯の濃淡パッチ 280個（半径 26〜92px）
    for (let i = 0; i < 280; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 26 + rng() * 66;
      const L = 0.56 + rng() * 0.30;
      const C = 0.028 + rng() * 0.042;
      const H = 136 + rng() * 28;
      const col = oklchToCSS(L, C, H, 0.24);
      drawWrapped(size, x, y, r + 6, (wx, wy) => {
        const g = ctx.createRadialGradient(wx, wy, 3, wx, wy, r);
        g.addColorStop(0.0, col);
        g.addColorStop(1.0, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(wx, wy, r, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // 2. 斜め尾根方向の柔らかいブラシストローク 420本（角度 25°〜65° および 115°〜155°）
    ctx.lineCap = 'round';
    for (let i = 0; i < 420; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const deg = i % 2 === 0 ? 25 + rng() * 40 : 115 + rng() * 40;
      const ang = (deg * Math.PI) / 180;
      const len = 34 + rng() * 64;
      const w = 8 + rng() * 14;
      const L = 0.58 + rng() * 0.28;
      const H = 138 + rng() * 24;
      ctx.strokeStyle = oklchToCSS(L, 0.032, H, 0.14);
      ctx.lineWidth = w;
      drawWrapped(size, x, y, len + w, (wx, wy) => {
        ctx.beginPath();
        ctx.moveTo(wx - Math.cos(ang) * len * 0.5, wy - Math.sin(ang) * len * 0.5);
        ctx.lineTo(wx + Math.cos(ang) * len * 0.5, wy + Math.sin(ang) * len * 0.5);
        ctx.stroke();
      });
    }

    // 3. 微細な植生粒 2600個
    for (let i = 0; i < 2600; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 1.4 + rng() * 3.2;
      const L = 0.54 + rng() * 0.34;
      const H = 134 + rng() * 28;
      ctx.fillStyle = oklchToCSS(L, 0.038, H, 0.38);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateHillsideTerrainTexture',
      minRough: 0.86,
      maxRough: 0.98,
      invertRough: false,
      bumpContrast: 1.20,
      repeatX: 2,
      repeatY: 2,
      anisotropy: aniso
    });
  }

  // ⑤ 島の断崖側面・自然岩テクスチャ (1024×1024) — 等間隔18本横線を廃止し多角形岩塊ファセット＆短傾斜割れ目へ刷新
  function generateCliffRockTexture(size, aniso) {
    const rng = makeTexRNG(1515);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.52, 0.032, 68);
    ctx.fillRect(0, 0, size, size);

    // 1. 多角形の岩塊ファセット陰影 360個 (L = 0.22〜0.68)
    for (let i = 0; i < 360; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const rx = 18 + rng() * 54;
      const ry = 14 + rng() * 42;
      const isMoss = i % 11 === 0;
      const L = isMoss ? 0.36 : 0.22 + rng() * 0.46;
      const C = isMoss ? 0.075 : 0.022 + rng() * 0.018;
      const H = isMoss ? 138 : 60 + rng() * 16;
      const alpha = isMoss ? 0.28 : 0.30;
      const sides = 4 + Math.floor(rng() * 3);
      const baseRot = rng() * Math.PI * 2;
      const verts = [];
      for (let v = 0; v < sides; v++) {
        const va = baseRot + (v / sides) * Math.PI * 2 + (rng() - 0.5) * 0.45;
        const vr = 0.72 + rng() * 0.42;
        verts.push([Math.cos(va) * rx * vr, Math.sin(va) * ry * vr]);
      }

      drawWrapped(size, x, y, Math.max(rx, ry) + 8, (wx, wy) => {
        ctx.fillStyle = oklchToCSS(L, C, H, alpha);
        ctx.beginPath();
        ctx.moveTo(wx + verts[0][0], wy + verts[0][1]);
        for (let v = 1; v < verts.length; v++) {
          ctx.lineTo(wx + verts[v][0], wy + verts[v][1]);
        }
        ctx.closePath();
        ctx.fill();
      });
    }

    // 2. 40〜180px で途切れる不規則な傾斜割れ目（傾き ±14°〜28°）110本
    ctx.lineCap = 'round';
    for (let i = 0; i < 110; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const totalLen = 40 + rng() * 140;
      const sign = i % 2 === 0 ? 1 : -1;
      const tiltRad = sign * ((14 + rng() * 14) * Math.PI) / 180;
      const segs = 4 + Math.floor(rng() * 4);
      const pts = [[0, 0]];
      let px = 0;
      let py = 0;
      for (let s = 1; s <= segs; s++) {
        const step = totalLen / segs;
        const a = tiltRad + (rng() - 0.5) * 0.36;
        px += Math.cos(a) * step;
        py += Math.sin(a) * step;
        pts.push([px, py]);
      }
      const crackL = 0.14 + rng() * 0.05;
      const lw = 1.6 + rng() * 2.4;
      drawWrapped(size, x, y, totalLen + 12, (wx, wy) => {
        ctx.strokeStyle = oklchToCSS(crackL, 0.020, 58, 0.72);
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(wx + pts[0][0], wy + pts[0][1]);
        for (let s = 1; s < pts.length; s++) {
          ctx.lineTo(wx + pts[s][0], wy + pts[s][1]);
        }
        ctx.stroke();
      });
    }

    // 3. 縦〜斜め節理クラック 65本（岩の割れ目AO L=0.14）
    for (let cIdx = 0; cIdx < 65; cIdx++) {
      const x = rng() * size;
      const y = rng() * size;
      const segs = 4 + Math.floor(rng() * 5);
      const pts = [[0, 0]];
      let cx = 0;
      let cy = 0;
      for (let k = 0; k < segs; k++) {
        cx += (rng() - 0.5) * 24;
        cy += 14 + rng() * 24;
        pts.push([cx, cy]);
      }
      const lw = 1.5 + rng() * 2.2;
      drawWrapped(size, x, y, 150, (wx, wy) => {
        ctx.strokeStyle = oklchToCSS(0.14, 0.018, 55, 0.76);
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        for (let k = 1; k < pts.length; k++) {
          ctx.lineTo(wx + pts[k][0], wy + pts[k][1]);
        }
        ctx.stroke();
      });
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateCliffRockTexture',
      minRough: 0.72,
      maxRough: 0.97,
      invertRough: true,
      bumpContrast: 1.95,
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

      ctx.fillStyle = oklchToCSS(0.20, 0.045, 48, 0.88);
      ctx.fillRect(0, y0, size, 3.0);
      const seamX = Math.floor(((p * 0.37 + 0.2) % 1) * size);
      ctx.fillRect(seamX, y0, 2.8, plankH);
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateWoodTimberTexture',
      minRough: 0.68,
      maxRough: 0.95,
      invertRough: true,
      bumpContrast: 1.75,
      repeatX: 2,
      repeatY: 2,
      anisotropy: aniso
    });
  }

  // ⑦ 石積み・丸石・石畳テクスチャ (512×512)
  function generateStoneMasonryTexture(size, aniso) {
    const rng = makeTexRNG(606);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.20, 0.022, 72);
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
      minRough: 0.64,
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
      minRough: 0.80,
      maxRough: 0.98,
      invertRough: true,
      bumpContrast: 1.5,
      repeatX: 2,
      repeatY: 2,
      anisotropy: aniso
    });
  }

  // ⑨ 釉薬陶器屋根瓦テクスチャ (512×512)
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

        const vg = ctx.createLinearGradient(x0, y0 + h - 13, x0, y0 + h);
        vg.addColorStop(0, 'rgba(0,0,0,0)');
        vg.addColorStop(1, 'rgba(10,8,8,0.66)');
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
      minRough: 0.78,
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

  // ⑫ 住民肌・ほっぺ・羽毛・虹用の柔らか有機ベルベットテクスチャ (512×512)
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

  // ⑬ 主役積雲専用の多層カリフラワーパフテクスチャ (512×512) — 暖色アイボリー中心×涼色ブルーグレー谷間
  function generateCumulusCloudTexture(size, aniso) {
    const rng = makeTexRNG(1212);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.87, 0.012, 86);
    ctx.fillRect(0, 0, size, size);

    const layers = [
      { count: 64, rMin: 36, rMax: 74, coreAlpha: 0.44, rimAlpha: 0.17 },
      { count: 140, rMin: 18, rMax: 42, coreAlpha: 0.36, rimAlpha: 0.13 },
      { count: 260, rMin: 8, rMax: 20, coreAlpha: 0.28, rimAlpha: 0.09 }
    ];
    for (let l = 0; l < layers.length; l++) {
      const cfg = layers[l];
      for (let i = 0; i < cfg.count; i++) {
        const x = rng() * size;
        const y = rng() * size;
        const r = cfg.rMin + rng() * (cfg.rMax - cfg.rMin);
        const valleyAlpha = Math.min(0.42, cfg.rimAlpha * 1.45);
        drawWrapped(size, x, y, r + 4, (wx, wy) => {
          const g = ctx.createRadialGradient(wx - r * 0.22, wy - r * 0.24, r * 0.06, wx, wy, r);
          g.addColorStop(0.0, 'rgba(255, 251, 242, ' + cfg.coreAlpha + ')');
          g.addColorStop(0.64, 'rgba(252, 248, 238, ' + (cfg.coreAlpha * 0.46) + ')');
          g.addColorStop(0.88, 'rgba(146, 168, 198, ' + valleyAlpha + ')');
          g.addColorStop(1.0, 'rgba(146, 168, 198, 0.0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(wx, wy, r, 0, Math.PI * 2);
          ctx.fill();
        });
      }
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateCumulusCloudTexture',
      minRough: 0.84,
      maxRough: 0.99,
      invertRough: true,
      bumpContrast: 1.25,
      repeatX: 2,
      repeatY: 2,
      anisotropy: aniso
    });
  }

  // ⑭ 樹木・植物専用の「430枚重なり葉クラスター」マットテクスチャ (512×512) — 直線ヘリンボーン完全削除
  function generateLeafVenationTexture(size, aniso) {
    const rng = makeTexRNG(1313);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    // 樹冠奥の深い葉影ベース
    ctx.fillStyle = oklchToCSS(0.30, 0.075, 148);
    ctx.fillRect(0, 0, size, size);

    function drawLeafSilhouette(wx, wy, len, wid, rot, fillCol, withShadow, withMidrib) {
      if (withShadow) {
        ctx.save();
        ctx.translate(wx + 2.0, wy + 3.0);
        ctx.rotate(rot);
        ctx.fillStyle = 'rgba(10, 22, 14, 0.34)';
        ctx.beginPath();
        ctx.moveTo(-len * 0.5, 0);
        ctx.quadraticCurveTo(-len * 0.08, -wid * 0.88, len * 0.5, 0);
        ctx.quadraticCurveTo(-len * 0.08, wid * 0.88, -len * 0.5, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(rot);
      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.moveTo(-len * 0.5, 0);
      ctx.quadraticCurveTo(-len * 0.08, -wid * 0.88, len * 0.5, 0);
      ctx.quadraticCurveTo(-len * 0.08, wid * 0.88, -len * 0.5, 0);
      ctx.closePath();
      ctx.fill();

      if (withMidrib) {
        ctx.strokeStyle = 'rgba(232, 248, 215, 0.28)';
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        ctx.moveTo(-len * 0.44, 0);
        ctx.lineTo(len * 0.38, 0);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 奥層 140枚: OKLCH(0.38〜0.48, 0.085, 146〜158)
    for (let i = 0; i < 140; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const len = 20 + rng() * 18;
      const wid = 10 + rng() * 10;
      const rot = rng() * Math.PI * 2;
      const col = oklchToCSS(0.38 + rng() * 0.10, 0.082, 146 + rng() * 12);
      drawWrapped(size, x, y, len + 6, (wx, wy) => {
        drawLeafSilhouette(wx, wy, len, wid, rot, col, false, false);
      });
    }

    // 中層 160枚: 落ち影 (+2px, +3px) 付き OKLCH(0.56〜0.68, 0.095, 134〜148) ＋ 中央主脈1本
    for (let i = 0; i < 160; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const len = 18 + rng() * 18;
      const wid = 9 + rng() * 10;
      const rot = rng() * Math.PI * 2;
      const col = oklchToCSS(0.56 + rng() * 0.12, 0.092, 134 + rng() * 14);
      drawWrapped(size, x, y, len + 8, (wx, wy) => {
        drawLeafSilhouette(wx, wy, len, wid, rot, col, true, true);
      });
    }

    // 表層 130枚: 落ち影付き陽当たり若葉 OKLCH(0.70〜0.82, 0.102, 124〜138)
    for (let i = 0; i < 130; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const len = 16 + rng() * 16;
      const wid = 9 + rng() * 9;
      const rot = rng() * Math.PI * 2;
      const col = oklchToCSS(0.70 + rng() * 0.12, 0.102, 124 + rng() * 14);
      drawWrapped(size, x, y, len + 8, (wx, wy) => {
        drawLeafSilhouette(wx, wy, len, wid, rot, col, true, true);
      });
    }

    return deriveMapsFromAlbedoCanvas(c, {
      generatorName: 'generateLeafVenationTexture',
      minRough: 0.86,
      maxRough: 0.99,
      invertRough: false,
      bumpContrast: 1.80,
      repeatX: 2,
      repeatY: 2,
      anisotropy: aniso
    });
  }

  // ⑮ カエルの湿潤表皮・熟れたトマト／果実専用の微細毛穴＆鋭い艶テクスチャ (512×512)
  function generateGlossySkinTexture(size, aniso) {
    const rng = makeTexRNG(1414);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.86, 0.008, 95);
    ctx.fillRect(0, 0, size, size);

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
      maxRough: 0.26,
      invertRough: true,
      bumpContrast: 1.10,
      repeatX: 2,
      repeatY: 2,
      anisotropy: aniso
    });
  }

  // ⑯ 和紙の繊維ムラと黒竹の横ひごリブ8本の提灯専用テクスチャ (512×512)
  function generateWashiLanternTexture(size, aniso) {
    const rng = makeTexRNG(1616);
    const c = createCanvas(size);
    const ctx = c.getContext('2d');

    ctx.fillStyle = oklchToCSS(0.90, 0.025, 78);
    ctx.fillRect(0, 0, size, size);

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

    const ribCount = 8;
    const ribSpacing = size / ribCount;
    for (let r = 0; r < ribCount; r++) {
      const ry = r * ribSpacing + ribSpacing * 0.5;
      const foldG = ctx.createLinearGradient(0, ry - 14, 0, ry + 14);
      foldG.addColorStop(0.0, 'rgba(0,0,0,0)');
      foldG.addColorStop(0.42, 'rgba(35,18,12,0.28)');
      foldG.addColorStop(0.58, 'rgba(35,18,12,0.28)');
      foldG.addColorStop(1.0, 'rgba(0,0,0,0)');
      ctx.fillStyle = foldG;
      ctx.fillRect(0, ry - 14, size, 28);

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

  // 接地部の放射グラデーション接触影
  function generateContactAOTexture() {
    const size = 256;
    const c = createCanvas(size);
    const ctx = c.getContext('2d');
    const half = size * 0.5;
    const g = ctx.createRadialGradient(half, half, 4, half, half, half);
    g.addColorStop(0.0, 'rgba(8, 15, 24, 0.76)');
    g.addColorStop(0.44, 'rgba(8, 15, 24, 0.45)');
    g.addColorStop(0.76, 'rgba(8, 15, 24, 0.15)');
    g.addColorStop(1.0, 'rgba(8, 15, 24, 0.0)');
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
    g.addColorStop(0.0, 'rgba(120, 215, 255, 0.16)');
    g.addColorStop(0.72, 'rgba(120, 215, 255, 0.07)');
    g.addColorStop(0.88, 'rgba(255, 255, 255, 0.74)');
    g.addColorStop(0.95, 'rgba(105, 208, 255, 0.44)');
    g.addColorStop(1.0, 'rgba(105, 208, 255, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  // ---------------------------------------------------------------------------
  // 4. 屋外スカイ＆アース環境ドーム (OutdoorSkyEarthEnvironment) & RoundedBoxGeometry
  //    groundFloor を y = -0.04 に引き上げ、y = -0.04〜+0.45 の下部大地バウンス遮光帯を追加
  // ---------------------------------------------------------------------------
  function ensureThreeExtensions() {
    if (typeof THREE === 'undefined') return;

    class OutdoorSkyEarthEnvironment extends THREE.Scene {
      constructor() {
        super();
        const unitBox = new THREE.BoxGeometry(1, 1, 1);

        const zenithMat = new THREE.MeshBasicMaterial({
          color: oklchToHex(0.50, 0.115, 245),
          side: THREE.BackSide
        });
        const horizonMat = new THREE.MeshBasicMaterial({
          color: oklchToHex(0.63, 0.065, 232),
          side: THREE.BackSide
        });
        const earthBounceMat = new THREE.MeshBasicMaterial({
          color: oklchToHex(0.18, 0.042, 140),
          side: THREE.BackSide
        });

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

        // 下向き面（軒裏・樹冠裏・雲底）への水平線白反射の回り込みを完全遮断する y = -0.04 地面フロア
        const groundFloorGeo = new THREE.PlaneGeometry(31.8, 31.8);
        groundFloorGeo.rotateX(-Math.PI * 0.5);
        const darkEarthDoubleMat = new THREE.MeshBasicMaterial({
          color: oklchToHex(0.18, 0.042, 140),
          side: THREE.DoubleSide
        });
        const groundFloor = new THREE.Mesh(groundFloorGeo, darkEarthDoubleMat);
        groundFloor.position.set(0, -0.04, 0);
        this.add(groundFloor);

        // y = -0.04 〜 +0.45 の下半球・水平線直下内壁を覆う暗い大地バウンス帯
        const lowerCurtainGeo = new THREE.CylinderGeometry(15.6, 15.6, 0.52, 32, 1, true);
        const lowerCurtain = new THREE.Mesh(lowerCurtainGeo, darkEarthDoubleMat);
        lowerCurtain.position.set(0, 0.21, 0);
        this.add(lowerCurtain);

        // 太陽方向ハイライトパネル（水面・金属・釉薬瓦・濡れ砂・カエル・トマトに鋭い艶キャッチライトを作る）
        const sunPanel = new THREE.Mesh(
          unitBox,
          new THREE.MeshBasicMaterial({ color: 0xfff3d1 })
        );
        sunPanel.position.set(-11.0, 15.5, 8.5);
        sunPanel.scale.set(5.2, 5.2, 0.3);
        sunPanel.lookAt(0, 0, 0);
        this.add(sunPanel);

        // 補助スカイパネル
        const skyFillPanel = new THREE.Mesh(
          unitBox,
          new THREE.MeshBasicMaterial({ color: oklchToHex(0.68, 0.06, 228) })
        );
        skyFillPanel.position.set(12.0, 10.0, -8.0);
        skyFillPanel.scale.set(0.3, 6.2, 7.8);
        this.add(skyFillPanel);

        const gentleSunPoint = new THREE.PointLight(0xfff6e0, 0.95, 36, 1);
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
  // 5. カスタムシェーダー（海・樹木葉透け・3D積雲ボリューム）注入ヘルパー
  // ---------------------------------------------------------------------------
  function attachSeaOceanShader(seaMat) {
    const shallowLin = oklchToLinearRGB(0.60, 0.115, 200);
    const midSeaLin = oklchToLinearRGB(0.43, 0.138, 232);
    const deepSeaLin = oklchToLinearRGB(0.25, 0.108, 249);
    const skyRefLin = oklchToLinearRGB(0.70, 0.085, 230);

    const uniforms = {
      uSeaTime: { value: 0.0 },
      uShallowColor: { value: new THREE.Vector3(shallowLin[0], shallowLin[1], shallowLin[2]) },
      uMidSeaColor: { value: new THREE.Vector3(midSeaLin[0], midSeaLin[1], midSeaLin[2]) },
      uDeepSeaColor: { value: new THREE.Vector3(deepSeaLin[0], deepSeaLin[1], deepSeaLin[2]) },
      uSkyReflectColor: { value: new THREE.Vector3(skyRefLin[0], skyRefLin[1], skyRefLin[2]) }
    };
    seaMat.userData.shaderUniforms = uniforms;
    seaMat.customProgramCacheKey = function () {
      return 'amefuri_v3_sea_ocean_shader';
    };

    seaMat.onBeforeCompile = function (shader) {
      shader.uniforms.uSeaTime = uniforms.uSeaTime;
      shader.uniforms.uShallowColor = uniforms.uShallowColor;
      shader.uniforms.uMidSeaColor = uniforms.uMidSeaColor;
      shader.uniforms.uDeepSeaColor = uniforms.uDeepSeaColor;
      shader.uniforms.uSkyReflectColor = uniforms.uSkyReflectColor;

      // 頂点シェーダー：X・Z軸に平行な波を排除した4方向斜め進行波＋解析偏微分法線＋浅瀬減衰
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          [
            '#include <common>',
            'uniform float uSeaTime;',
            'varying vec3 vSeaWorldPos;',
            'varying float vWaveCrest;',
            'void evalOceanWaves(vec2 wpXZ, out float hOut, out float dHdx, out float dHdz) {',
            '  vec2 D0 = normalize(vec2(0.86, 0.51));',
            '  vec2 D1 = normalize(vec2(0.61, -0.79));',
            '  vec2 D2 = normalize(vec2(0.94, -0.34));',
            '  vec2 D3 = normalize(vec2(-0.42, 0.91));',
            '  float k0 = 6.2831853 / 9.6; float a0 = 0.068; float p0 = dot(D0, wpXZ) * k0 + uSeaTime * 1.35;',
            '  float k1 = 6.2831853 / 6.1; float a1 = 0.044; float p1 = dot(D1, wpXZ) * k1 + uSeaTime * 1.78;',
            '  float k2 = 6.2831853 / 3.7; float a2 = 0.024; float p2 = dot(D2, wpXZ) * k2 + uSeaTime * 2.25;',
            '  float k3 = 6.2831853 / 2.0; float a3 = 0.013; float p3 = dot(D3, wpXZ) * k3 + uSeaTime * 2.85;',
            '  float rawH = a0 * sin(p0) + a1 * sin(p1) + a2 * sin(p2) + a3 * sin(p3);',
            '  float gx = a0 * k0 * D0.x * cos(p0) + a1 * k1 * D1.x * cos(p1) + a2 * k2 * D2.x * cos(p2) + a3 * k3 * D3.x * cos(p3);',
            '  float gz = a0 * k0 * D0.y * cos(p0) + a1 * k1 * D1.y * cos(p1) + a2 * k2 * D2.y * cos(p2) + a3 * k3 * D3.y * cos(p3);',
            '  float coveMask = (1.0 - smoothstep(9.2, 11.4, abs(wpXZ.y))) * smoothstep(-6.6, -4.4, wpXZ.x);',
            '  float atten = 1.0 - coveMask;',
            '  hOut = rawH * atten;',
            '  dHdx = gx * atten;',
            '  dHdz = gz * atten;',
            '}'
          ].join('\n')
        )
        .replace(
          '#include <beginnormal_vertex>',
          [
            '#include <beginnormal_vertex>',
            'vec3 seaWorldBase = (modelMatrix * vec4(position, 1.0)).xyz;',
            'float seaH_n, seaDx_n, seaDz_n;',
            'evalOceanWaves(seaWorldBase.xz, seaH_n, seaDx_n, seaDz_n);',
            'objectNormal = normalize(vec3(-seaDx_n, 1.0, -seaDz_n));'
          ].join('\n')
        )
        .replace(
          '#include <begin_vertex>',
          [
            '#include <begin_vertex>',
            'transformed.y += seaH_n;',
            'vSeaWorldPos = vec3(seaWorldBase.x, seaWorldBase.y + seaH_n, seaWorldBase.z);',
            'vWaveCrest = seaH_n;'
          ].join('\n')
        );

      // フラグメントシェーダー：水深3帯域カラー・2層斜め逆スクロール細波バンプ・フレネル空反射・太陽きらめき
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          [
            '#include <common>',
            'uniform float uSeaTime;',
            'uniform vec3 uShallowColor;',
            'uniform vec3 uMidSeaColor;',
            'uniform vec3 uDeepSeaColor;',
            'uniform vec3 uSkyReflectColor;',
            'varying vec3 vSeaWorldPos;',
            'varying float vWaveCrest;'
          ].join('\n')
        )
        .replace(
          '#include <map_fragment>',
          [
            'vec2 seaUvA = vSeaWorldPos.xz * 0.19 + vec2(uSeaTime * 0.024, uSeaTime * 0.016);',
            'vec2 seaUvB = vSeaWorldPos.xz * 0.37 + vec2(-uSeaTime * 0.019, uSeaTime * 0.028);',
            'vec4 texA = mapTexelToLinear(texture2D(map, seaUvA));',
            'vec4 texB = mapTexelToLinear(texture2D(map, seaUvB));',
            'float waveTexMod = mix(0.88, 1.14, dot(mix(texA.rgb, texB.rgb, 0.46), vec3(0.3333)));',
            'float zRatio = clamp(vSeaWorldPos.z / 9.8, -1.0, 1.0);',
            'float shoreX = -4.85 - 1.35 * (1.0 - zRatio * zRatio);',
            'float dCove = max(0.0, shoreX - vSeaWorldPos.x);',
            'vec2 pIsl = vec2((vSeaWorldPos.x - 3.8) / 9.6, vSeaWorldPos.z / 11.8);',
            'float dEllip = max(0.0, (length(pIsl) - 1.0) * 10.5);',
            'float westMask = (1.0 - smoothstep(8.8, 11.6, abs(vSeaWorldPos.z))) * (1.0 - smoothstep(-3.5, 1.0, vSeaWorldPos.x));',
            'float dShore = mix(dEllip, dCove, westMask);',
            'float dReef0 = max(0.0, length(vSeaWorldPos.xz - vec2(-9.4, 10.4)) - 1.35) * 0.65;',
            'float dReef1 = max(0.0, length(vSeaWorldPos.xz - vec2(-14.2, -6.8)) - 1.15) * 0.75;',
            'float dReef2 = max(0.0, length(vSeaWorldPos.xz - vec2(-15.6, 6.4)) - 1.15) * 0.75;',
            'dShore = min(dShore, min(dReef0, min(dReef1, dReef2)) + 0.45);',
            'float depthFactor = clamp(dShore / 11.5, 0.0, 1.0);',
            'vec3 seaCol = mix(uShallowColor, uMidSeaColor, smoothstep(0.0, 1.15, dShore));',
            'seaCol = mix(seaCol, uDeepSeaColor, smoothstep(0.10, 0.62, depthFactor));',
            'diffuseColor.rgb = seaCol * waveTexMod;'
          ].join('\n')
        )
        .replace(
          '#include <roughnessmap_fragment>',
          [
            'float roughnessFactor = roughness;',
            '#ifdef USE_ROUGHNESSMAP',
            '  float rSampleA = texture2D(roughnessMap, seaUvA).g;',
            '  float rSampleB = texture2D(roughnessMap, seaUvB).g;',
            '  roughnessFactor *= mix(rSampleA, rSampleB, 0.5);',
            '#endif'
          ].join('\n')
        )
        .replace(
          '#include <normal_fragment_maps>',
          [
            '#ifdef USE_BUMPMAP',
            '  vec2 dAdx = dFdx(seaUvA);',
            '  vec2 dAdy = dFdy(seaUvA);',
            '  float hA0 = texture2D(bumpMap, seaUvA).x;',
            '  float dAx = texture2D(bumpMap, seaUvA + dAdx).x - hA0;',
            '  float dAy = texture2D(bumpMap, seaUvA + dAdy).x - hA0;',
            '  vec2 dBdx = dFdx(seaUvB);',
            '  vec2 dBdy = dFdy(seaUvB);',
            '  float hB0 = texture2D(bumpMap, seaUvB).x;',
            '  float dBx2 = texture2D(bumpMap, seaUvB + dBdx).x - hB0;',
            '  float dBy2 = texture2D(bumpMap, seaUvB + dBdy).x - hB0;',
            '  vec2 dHdxySea = bumpScale * (vec2(dAx, dAy) * 0.68 + vec2(dBx2, dBy2) * 0.56);',
            '  normal = perturbNormalArb(-vViewPosition, normal, dHdxySea, faceDirection);',
            '#endif'
          ].join('\n')
        )
        .replace(
          '#include <tonemapping_fragment>',
          [
            'vec3 V_sea = normalize(vViewPosition);',
            'vec3 N_sea = normalize(normal);',
            'float fresnelSea = 0.04 + 0.96 * pow(1.0 - clamp(dot(N_sea, V_sea), 0.0, 1.0), 4.2);',
            'gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 0.36 + uSkyReflectColor * 0.95, clamp(fresnelSea * 0.80, 0.0, 0.84));',
            'vec3 glintLightView = normalize((viewMatrix * vec4(normalize(vec3(-0.66, 0.44, -0.61)), 0.0)).xyz);',
            'vec3 H_glint = normalize(glintLightView + V_sea);',
            'float ndhGlint = max(dot(N_sea, H_glint), 0.0);',
            'float glintSharp = pow(ndhGlint, 110.0) * 0.95;',
            'float glintSoft = pow(ndhGlint, 28.0) * 0.14;',
            'gl_FragColor.rgb += (glintSharp + glintSoft) * vec3(1.0, 0.96, 0.86);',
            'float crestMask = smoothstep(0.082, 0.125, vWaveCrest);',
            'gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.84, 0.90, 0.95), crestMask * 0.46);',
            '#include <tonemapping_fragment>'
          ].join('\n')
        );
    };
  }

  function attachFoliageSSSShader(foliageMat, cacheId, sharedFoliageUniforms) {
    foliageMat.userData.shaderUniforms = sharedFoliageUniforms;
    foliageMat.customProgramCacheKey = function () {
      return 'amefuri_v3_foliage_sss_' + cacheId;
    };

    foliageMat.onBeforeCompile = function (shader) {
      shader.uniforms.uWindTime = sharedFoliageUniforms.uWindTime;
      shader.uniforms.uSunDir = sharedFoliageUniforms.uSunDir;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          [
            '#include <common>',
            'uniform float uWindTime;'
          ].join('\n')
        )
        .replace(
          '#include <begin_vertex>',
          [
            '#include <begin_vertex>',
            'float instPhase = 0.0;',
            '#ifdef USE_INSTANCING',
            '  instPhase = instanceMatrix[3].x * 0.73 + instanceMatrix[3].z * 0.61;',
            '#endif',
            'float swayMask = clamp((position.y + 0.35) * 0.9, 0.0, 1.0);',
            'transformed.x += sin(uWindTime * 1.85 + instPhase + position.y * 2.3) * 0.025 * swayMask;',
            'transformed.z += cos(uWindTime * 1.55 + instPhase * 1.3 + position.x * 2.1) * 0.018 * swayMask;'
          ].join('\n')
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          [
            '#include <common>',
            'uniform vec3 uSunDir;'
          ].join('\n')
        )
        .replace(
          '#include <tonemapping_fragment>',
          [
            'vec3 fViewDir = normalize(vViewPosition);',
            'vec3 fNorm = normalize(normal);',
            'vec3 fSunView = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);',
            'float backLit = pow(clamp(dot(fViewDir, -fSunView) * 0.5 + 0.5, 0.0, 1.0), 2.2);',
            'float rimGrazing = pow(1.0 - abs(dot(fNorm, fViewDir)), 1.6);',
            'vec3 sssTerm = backLit * rimGrazing * 0.14 * vec3(0.55, 0.82, 0.22);',
            'gl_FragColor.rgb += sssTerm * clamp(diffuseColor.rgb * 2.2, 0.15, 1.15);',
            '#include <tonemapping_fragment>'
          ].join('\n')
        );
    };
  }

  function attachCloudVolumeShader(cloudMat, cacheId, tierBias, sharedCloudUniforms) {
    cloudMat.userData.shaderUniforms = sharedCloudUniforms;
    cloudMat.customProgramCacheKey = function () {
      return 'amefuri_v3_cloud_vol_' + cacheId;
    };

    cloudMat.onBeforeCompile = function (shader) {
      shader.uniforms.uSunDir = sharedCloudUniforms.uSunDir;
      shader.uniforms.uLitColor = sharedCloudUniforms.uLitColor;
      shader.uniforms.uShadowColor = sharedCloudUniforms.uShadowColor;
      shader.uniforms.uDeepBaseColor = sharedCloudUniforms.uDeepBaseColor;
      shader.uniforms.uBellyBounceColor = sharedCloudUniforms.uBellyBounceColor;
      shader.uniforms.uStormT = sharedCloudUniforms.uStormT;
      shader.uniforms.uTierBias = { value: tierBias };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          [
            '#include <common>',
            'attribute vec3 aCloudVolPos;',
            'attribute float aCreviceAO;',
            'varying vec3 vCloudVolPos;',
            'varying vec3 vCloudWorldNormal;',
            'varying float vCreviceAO;'
          ].join('\n')
        )
        .replace(
          '#include <begin_vertex>',
          [
            '#include <begin_vertex>',
            'vCloudVolPos = aCloudVolPos;',
            'vCreviceAO = aCreviceAO > 0.01 ? aCreviceAO : 1.0;',
            'vCloudWorldNormal = normalize(mat3(modelMatrix) * objectNormal);'
          ].join('\n')
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          [
            '#include <common>',
            'uniform vec3 uSunDir;',
            'uniform vec3 uLitColor;',
            'uniform vec3 uShadowColor;',
            'uniform vec3 uDeepBaseColor;',
            'uniform vec3 uBellyBounceColor;',
            'uniform float uStormT;',
            'uniform float uTierBias;',
            'varying vec3 vCloudVolPos;',
            'varying vec3 vCloudWorldNormal;',
            'varying float vCreviceAO;'
          ].join('\n')
        )
        .replace(
          '#include <tonemapping_fragment>',
          [
            'vec3 volVec = vCloudVolPos * vec3(0.75, 1.15, 0.85) + normalize(vCloudWorldNormal) * 0.60;',
            'vec3 volDir = length(volVec) > 0.001 ? normalize(volVec) : normalize(vCloudWorldNormal);',
            'float sunFacing = clamp(dot(volDir, uSunDir) * 0.5 + 0.5 + uTierBias, 0.0, 1.0);',
            'float directIrr = clamp(dot(reflectedLight.directDiffuse, vec3(0.3333)) / max(0.04, dot(diffuseColor.rgb, vec3(0.3333)) * 1.65), 0.0, 1.0);',
            'float litMix = clamp(mix(sunFacing, sunFacing * (0.52 + 0.48 * directIrr), 0.46), 0.0, 1.0);',
            'float bellyDepth = clamp((-vCloudVolPos.y + 0.06) / 0.46, 0.0, 1.0);',
            'vec3 shadowTone = mix(uShadowColor, uDeepBaseColor, bellyDepth * 0.78);',
            'vec3 cloudCol = mix(shadowTone, uLitColor, smoothstep(0.06, 0.94, litMix));',
            'float texCellLum = dot(diffuseColor.rgb, vec3(0.3333));',
            'float texDetail = clamp(0.88 + (texCellLum - 0.66) * 0.42, 0.84, 1.06);',
            'cloudCol *= texDetail * clamp(vCreviceAO, 0.68, 1.0);',
            'float bellyBounceMask = clamp(-normalize(vCloudWorldNormal).y, 0.0, 1.0) * 0.24;',
            'cloudCol = mix(cloudCol, uBellyBounceColor, bellyBounceMask);',
            'vec3 cView = normalize(vViewPosition);',
            'vec3 cNorm = normalize(normal);',
            'float silverRim = pow(1.0 - abs(dot(cNorm, cView)), 2.6) * smoothstep(0.55, 0.95, sunFacing) * (0.14 * (1.0 - uStormT * 0.45));',
            'cloudCol += silverRim * vec3(1.0, 0.94, 0.80) + totalEmissiveRadiance;',
            'gl_FragColor = vec4(cloudCol, diffuseColor.a);',
            '#include <tonemapping_fragment>'
          ].join('\n')
        );
    };
  }

  // ---------------------------------------------------------------------------
  // 6. 18種テクスチャライブラリ & 全マテリアル台帳ビルダー
  // ---------------------------------------------------------------------------
  function buildTextureAndMaterialLibrary(renderer) {
    ensureThreeExtensions();
    const maxAniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;

    const sets = {
      grass_meadow_1024: generateGrassMeadowTexture(1024, maxAniso),
      furrowed_soil_1024: generateFurrowedSoilTexture(1024, maxAniso),
      water_caustics_1024: generateWaterRippleTexture(1024, maxAniso),
      sea_foam_512: generateSeaFoamTexture(512, maxAniso),
      coastal_sand_1024: generateCoastalSandTexture(1024, maxAniso),
      hillside_terrain_1024: generateHillsideTerrainTexture(1024, maxAniso),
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
        opacity: o.opacity !== undefined ? o.opacity : 1.0,
        vertexColors: !!o.vertexColors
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
    // 全PBRマテリアル一括生成（素材ごとの光の返り方対比＆カスタムシェーダー接続）
    // -------------------------------------------------------------------------

    // 1. 主役の積雲3階層（暖色陽光 × 涼色空影 × くぼみAO × 海／町バウンス連動）
    const initLitPre = oklchToPreACESLinear(0.92, 0.030, 82, 0.90);
    const initShadPre = oklchToPreACESLinear(0.65, 0.054, 244, 0.90);
    const initBasePre = oklchToPreACESLinear(0.54, 0.058, 248, 0.90);
    const initBouncePre = oklchToPreACESLinear(0.52, 0.082, 222, 0.90);

    const sharedCloudUniforms = {
      uSunDir: { value: new THREE.Vector3(-17.2, 17.5, 12.5).normalize() },
      uLitColor: { value: new THREE.Vector3(initLitPre[0], initLitPre[1], initLitPre[2]) },
      uShadowColor: { value: new THREE.Vector3(initShadPre[0], initShadPre[1], initShadPre[2]) },
      uDeepBaseColor: { value: new THREE.Vector3(initBasePre[0], initBasePre[1], initBasePre[2]) },
      uBellyBounceColor: { value: new THREE.Vector3(initBouncePre[0], initBouncePre[1], initBouncePre[2]) },
      uStormT: { value: 0.0 }
    };

    const matCloudCrown = createPBRMaterial('mat_cloud_crown', 'cumulus_puff_512', {
      oklch: [0.92, 0.025, 82], roughness: 0.90, metalness: 0.0, bumpScale: 0.026, envMapIntensity: 0.24,
      emissive: 0xffdf72, emissiveIntensity: 0.0
    });
    const matCloudMid = createPBRMaterial('mat_cloud_mid', 'cumulus_puff_512', {
      oklch: [0.84, 0.028, 232], roughness: 0.92, metalness: 0.0, bumpScale: 0.030, envMapIntensity: 0.22,
      emissive: 0xffcf58, emissiveIntensity: 0.0
    });
    const matCloudBase = createPBRMaterial('mat_cloud_base', 'cumulus_puff_512', {
      oklch: [0.64, 0.046, 246], roughness: 0.95, metalness: 0.0, bumpScale: 0.032, envMapIntensity: 0.18,
      emissive: 0xffbe42, emissiveIntensity: 0.0
    });
    attachCloudVolumeShader(matCloudCrown, 'crown', 0.10, sharedCloudUniforms);
    attachCloudVolumeShader(matCloudMid, 'mid', 0.00, sharedCloudUniforms);
    attachCloudVolumeShader(matCloudBase, 'base', -0.14, sharedCloudUniforms);

    materials.mat_cloud_puff = materials.mat_cloud_crown;

    // 遠景水平線積雲の3段トーン（単一ベタ白を排し暖色頂・中間・水平線影色を分離）
    createPBRMaterial('mat_distant_cloud_top', 'cumulus_puff_512', {
      oklch: [0.76, 0.028, 80], roughness: 0.94, metalness: 0.0, bumpScale: 0.018, envMapIntensity: 0.20,
      transparent: true, opacity: 0.90
    });
    createPBRMaterial('mat_distant_cloud_mid', 'cumulus_puff_512', {
      oklch: [0.66, 0.038, 234], roughness: 0.94, metalness: 0.0, bumpScale: 0.018, envMapIntensity: 0.18,
      transparent: true, opacity: 0.88
    });
    createPBRMaterial('mat_distant_cloud_base', 'cumulus_puff_512', {
      oklch: [0.52, 0.052, 242], roughness: 0.95, metalness: 0.0, bumpScale: 0.018, envMapIntensity: 0.16,
      transparent: true, opacity: 0.86
    });
    createPBRMaterial('mat_distant_cloud', 'cumulus_puff_512', {
      oklch: [0.68, 0.034, 232], roughness: 0.94, metalness: 0.0, bumpScale: 0.018, envMapIntensity: 0.20,
      transparent: true, opacity: 0.88
    });

    // 2. 地形・断崖・3層独立山塊・海岸・海面系 (1024×1024)
    createPBRMaterial('mat_meadow_ground', 'grass_meadow_1024', {
      oklch: [0.74, 0.052, 138], roughness: 0.94, metalness: 0.0, bumpScale: 0.055, envMapIntensity: 0.24
    });
    createPBRMaterial('mat_cliff_rock', 'cliff_rock_1024', {
      oklch: [0.60, 0.035, 68], roughness: 0.90, metalness: 0.02, bumpScale: 0.082, envMapIntensity: 0.30
    });

    // 3層独立山塊・遠景丘陵：すべて hillside_terrain_1024 ＋ vertexColors: true, color: 0xffffff
    createPBRMaterial('mat_distant_hill', 'hillside_terrain_1024', {
      color: 0xffffff, vertexColors: true, roughness: 0.95, metalness: 0.0, bumpScale: 0.030, envMapIntensity: 0.24
    });
    createPBRMaterial('mat_distant_mountain_near', 'hillside_terrain_1024', {
      color: 0xffffff, vertexColors: true, roughness: 0.95, metalness: 0.0, bumpScale: 0.030, envMapIntensity: 0.21
    });
    createPBRMaterial('mat_distant_mountain_far', 'hillside_terrain_1024', {
      color: 0xffffff, vertexColors: true, roughness: 0.95, metalness: 0.0, bumpScale: 0.030, envMapIntensity: 0.18
    });

    createPBRMaterial('mat_coastal_sand', 'coastal_sand_1024', {
      oklch: [0.74, 0.056, 77], roughness: 0.88, metalness: 0.0, bumpScale: 0.038, envMapIntensity: 0.28
    });
    createPBRMaterial('mat_wet_sand', 'coastal_sand_1024', {
      oklch: [0.46, 0.058, 72], roughness: 0.20, metalness: 0.02, bumpScale: 0.025, envMapIntensity: 1.05
    });

    createPBRMaterial('mat_farm_soil', 'furrowed_soil_1024', {
      oklch: [0.62, 0.065, 55], roughness: 0.94, metalness: 0.0, bumpScale: 0.085, envMapIntensity: 0.24
    });
    createPBRMaterial('mat_pond_dry_bed', 'furrowed_soil_1024', {
      oklch: [0.58, 0.058, 66], roughness: 0.93, metalness: 0.0, bumpScale: 0.065, envMapIntensity: 0.24
    });
    createPBRMaterial('mat_sports_track', 'furrowed_soil_1024', {
      oklch: [0.68, 0.072, 64], roughness: 0.91, metalness: 0.0, bumpScale: 0.040, envMapIntensity: 0.26
    });

    // 不透明＋カスタム海洋シェーダー海面
    const matSeaWater = createPBRMaterial('mat_sea_water', 'water_caustics_1024', {
      oklch: [0.58, 0.115, 232], roughness: 0.12, metalness: 0.04, bumpScale: 0.036,
      envMapIntensity: 1.50, transparent: false, opacity: 1.0
    });
    attachSeaOceanShader(matSeaWater);

    createPBRMaterial('mat_sea_foam', 'sea_foam_512', {
      oklch: [0.92, 0.015, 224], roughness: 0.52, metalness: 0.01, bumpScale: 0.018,
      envMapIntensity: 0.40, transparent: true, opacity: 0.84, depthWrite: false
    });
    createPBRMaterial('mat_pond_water', 'water_caustics_1024', {
      oklch: [0.62, 0.105, 212], roughness: 0.07, metalness: 0.08, bumpScale: 0.025,
      envMapIntensity: 1.42, transparent: true, opacity: 0.92
    });
    createPBRMaterial('mat_puddle_water', 'water_caustics_1024', {
      oklch: [0.58, 0.085, 226], roughness: 0.07, metalness: 0.08, bumpScale: 0.022,
      envMapIntensity: 1.42, transparent: true, opacity: 0.90
    });
    createPBRMaterial('mat_raindrop_3d', 'water_caustics_1024', {
      oklch: [0.76, 0.095, 224], roughness: 0.10, metalness: 0.06, bumpScale: 0.015,
      envMapIntensity: 1.35, transparent: true, opacity: 0.84
    });

    // 3. 木材・石材・漆喰外壁・釉薬陶器瓦 (512×512)
    createPBRMaterial('mat_timber_dark', 'wood_timber_512', {
      oklch: [0.32, 0.068, 50], roughness: 0.82, metalness: 0.0, bumpScale: 0.055, envMapIntensity: 0.30
    });
    createPBRMaterial('mat_timber_warm', 'wood_timber_512', {
      oklch: [0.56, 0.092, 60], roughness: 0.82, metalness: 0.0, bumpScale: 0.055, envMapIntensity: 0.30
    });
    createPBRMaterial('mat_stone_path', 'stone_masonry_512', {
      oklch: [0.63, 0.028, 75], roughness: 0.84, metalness: 0.02, bumpScale: 0.072, envMapIntensity: 0.36
    });
    createPBRMaterial('mat_stone_rim', 'stone_masonry_512', {
      oklch: [0.50, 0.032, 238], roughness: 0.84, metalness: 0.02, bumpScale: 0.072, envMapIntensity: 0.36
    });
    createPBRMaterial('mat_plaster_cream', 'plaster_wall_512', {
      oklch: [0.75, 0.038, 84], roughness: 0.94, metalness: 0.0, bumpScale: 0.044, envMapIntensity: 0.24
    });
    createPBRMaterial('mat_plaster_ochre', 'plaster_wall_512', {
      oklch: [0.69, 0.072, 74], roughness: 0.94, metalness: 0.0, bumpScale: 0.044, envMapIntensity: 0.24
    });
    createPBRMaterial('mat_roof_terracotta', 'ceramic_tile_512', {
      oklch: [0.48, 0.175, 32], roughness: 0.26, metalness: 0.06, bumpScale: 0.080, envMapIntensity: 0.98
    });
    createPBRMaterial('mat_roof_cobalt', 'ceramic_tile_512', {
      oklch: [0.38, 0.135, 254], roughness: 0.26, metalness: 0.06, bumpScale: 0.080, envMapIntensity: 0.98
    });
    createPBRMaterial('mat_roof_moss', 'ceramic_tile_512', {
      oklch: [0.40, 0.125, 154], roughness: 0.26, metalness: 0.06, bumpScale: 0.080, envMapIntensity: 0.98
    });
    createPBRMaterial('mat_roof_ochre', 'ceramic_tile_512', {
      oklch: [0.52, 0.150, 60], roughness: 0.26, metalness: 0.06, bumpScale: 0.080, envMapIntensity: 0.98
    });

    // 4. 織り布・衣服・洗濯物・万国旗・帆布 (woven_fabric_512)
    createPBRMaterial('mat_cloth_white', 'woven_fabric_512', {
      oklch: [0.83, 0.018, 90], roughness: 0.93, metalness: 0.0, bumpScale: 0.032, envMapIntensity: 0.26, side: THREE.DoubleSide
    });
    createPBRMaterial('mat_cloth_sky', 'woven_fabric_512', {
      oklch: [0.67, 0.135, 226], roughness: 0.93, metalness: 0.0, bumpScale: 0.032, envMapIntensity: 0.26, side: THREE.DoubleSide
    });
    createPBRMaterial('mat_cloth_coral', 'woven_fabric_512', {
      oklch: [0.59, 0.195, 24], roughness: 0.93, metalness: 0.0, bumpScale: 0.032, envMapIntensity: 0.26, side: THREE.DoubleSide
    });
    createPBRMaterial('mat_cloth_gold', 'woven_fabric_512', {
      oklch: [0.75, 0.165, 82], roughness: 0.93, metalness: 0.0, bumpScale: 0.032, envMapIntensity: 0.26, side: THREE.DoubleSide
    });
    createPBRMaterial('mat_cloth_sail', 'woven_fabric_512', {
      oklch: [0.82, 0.028, 84], roughness: 0.90, metalness: 0.0, bumpScale: 0.035, envMapIntensity: 0.28, side: THREE.DoubleSide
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

    // 6. マット樹木・植物系 (foliage_leaf_512 + 逆光透けSSS & 微風揺れシェーダー)
    //    ※蓮の葉 mat_lily_pad は水に濡れた艶 (roughness: 0.54, envMapIntensity: 0.42) を保持
    const sharedFoliageUniforms = {
      uWindTime: { value: 0.0 },
      uSunDir: { value: new THREE.Vector3(-17.2, 17.5, 12.5).normalize() }
    };

    const matFoliageCanopy = createPBRMaterial('mat_foliage_canopy', 'foliage_leaf_512', {
      oklch: [0.82, 0.045, 138], roughness: 0.94, metalness: 0.0, bumpScale: 0.062,
      envMapIntensity: 0.14, vertexColors: true, side: THREE.DoubleSide
    });
    const matFoliageCypress = createPBRMaterial('mat_foliage_cypress', 'foliage_leaf_512', {
      oklch: [0.70, 0.055, 154], roughness: 0.95, metalness: 0.0, bumpScale: 0.055,
      envMapIntensity: 0.12, vertexColors: true
    });
    attachFoliageSSSShader(matFoliageCanopy, 'canopy', sharedFoliageUniforms);
    attachFoliageSSSShader(matFoliageCypress, 'cypress', sharedFoliageUniforms);

    createPBRMaterial('mat_lily_pad', 'foliage_leaf_512', {
      oklch: [0.68, 0.105, 136], roughness: 0.54, metalness: 0.0, bumpScale: 0.046, envMapIntensity: 0.42
    });
    createPBRMaterial('mat_veg_cabbage', 'foliage_leaf_512', {
      oklch: [0.78, 0.095, 134], roughness: 0.78, metalness: 0.0, bumpScale: 0.044, envMapIntensity: 0.22, side: THREE.DoubleSide
    });
    createPBRMaterial('mat_flower_petal', 'organic_velvet_512', {
      oklch: [0.88, 0.02, 90], roughness: 0.74, metalness: 0.0, bumpScale: 0.018, envMapIntensity: 0.28, side: THREE.DoubleSide
    });

    // 7. みずみずしい湿潤表皮・熟れた果実・黒目 (glossy_organic_512：マット葉との対比で鋭い艶を維持)
    createPBRMaterial('mat_frog_green', 'glossy_organic_512', {
      oklch: [0.56, 0.185, 136], roughness: 0.14, metalness: 0.02, bumpScale: 0.022, envMapIntensity: 1.18
    });
    createPBRMaterial('mat_frog_belly', 'glossy_organic_512', {
      oklch: [0.82, 0.09, 102], roughness: 0.26, metalness: 0.0, bumpScale: 0.018, envMapIntensity: 0.78
    });
    createPBRMaterial('mat_veg_tomato', 'glossy_organic_512', {
      oklch: [0.52, 0.220, 27], roughness: 0.15, metalness: 0.02, bumpScale: 0.022, envMapIntensity: 1.18
    });
    createPBRMaterial('mat_veg_carrot', 'glossy_organic_512', {
      oklch: [0.60, 0.195, 48], roughness: 0.24, metalness: 0.02, bumpScale: 0.024, envMapIntensity: 0.90
    });
    createPBRMaterial('mat_veg_pumpkin', 'glossy_organic_512', {
      oklch: [0.62, 0.185, 62], roughness: 0.26, metalness: 0.02, bumpScale: 0.028, envMapIntensity: 0.88
    });
    createPBRMaterial('mat_eye_dark', 'glossy_organic_512', {
      oklch: [0.15, 0.02, 250], roughness: 0.14, metalness: 0.05, bumpScale: 0.008, envMapIntensity: 1.25
    });

    // 8. 和紙黒竹リブ提灯 (washi_lantern_512)
    createPBRMaterial('mat_festival_lantern', 'washi_lantern_512', {
      oklch: [0.64, 0.195, 28], roughness: 0.72, metalness: 0.0, bumpScale: 0.040, envMapIntensity: 0.32,
      emissiveOKLCH: [0.74, 0.18, 66], emissiveIntensity: 0.58
    });

    // 9. カモメ羽毛・黒風切羽・住民肌・ほっぺ・7色立体虹アーチ (organic_velvet_512)
    createPBRMaterial('mat_seagull_white', 'organic_velvet_512', {
      oklch: [0.91, 0.014, 86], roughness: 0.78, metalness: 0.0, bumpScale: 0.012, envMapIntensity: 0.42,
      emissiveOKLCH: [0.56, 0.045, 232], emissiveIntensity: 0.14
    });
    createPBRMaterial('mat_gull_wingtip', 'organic_velvet_512', {
      oklch: [0.30, 0.035, 250], roughness: 0.80, metalness: 0.0, bumpScale: 0.012, envMapIntensity: 0.30
    });
    createPBRMaterial('mat_resident_skin', 'organic_velvet_512', {
      oklch: [0.76, 0.082, 56], roughness: 0.76, metalness: 0.0, bumpScale: 0.015, envMapIntensity: 0.30
    });
    createPBRMaterial('mat_cloud_cheek', 'organic_velvet_512', {
      oklch: [0.68, 0.175, 14], roughness: 0.70, metalness: 0.0, bumpScale: 0.015, envMapIntensity: 0.32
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
      sharedCloudUniforms: sharedCloudUniforms,
      sharedFoliageUniforms: sharedFoliageUniforms,
      createPBRMaterial: createPBRMaterial
    };
  }

  Amefuri.OKLCH = {
    toRGBBytes: oklchToRGBBytes,
    toLinearRGB: oklchToLinearRGB,
    toPreACESLinear: oklchToPreACESLinear,
    toCSS: oklchToCSS,
    toHex: oklchToHex
  };
  Amefuri.ensureThreeExtensions = ensureThreeExtensions;
  Amefuri.buildTextureAndMaterialLibrary = buildTextureAndMaterialLibrary;
})(typeof window !== 'undefined' ? window : globalThis);
