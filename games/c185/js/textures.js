/**
 * js/textures.js
 * OKLCH Color Engine, 8+ Procedural Canvas 2D PBR Texture Triads (map / bumpMap / roughnessMap),
 * Wordless Speech Bubble & Picture Card Canvas Generators (512x512),
 * RoomEnvironment PMREM IBL Builder, Contact AO Gradient, and Material Registry.
 */
(function (root) {
  'use strict';

  // -------------------------------------------------------------------------
  // 1. OKLCH -> sRGB Gamut-Mapped Color Engine (12-step binary chroma search)
  // -------------------------------------------------------------------------
  function oklchToLinearSrgb(L, C, hDeg) {
    const hRad = (hDeg * Math.PI) / 180;
    const a = C * Math.cos(hRad);
    const b = C * Math.sin(hRad);

    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;

    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s = s_ * s_ * s_;

    return [
      +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    ];
  }

  function linearToSrgbChannel(x) {
    const c = Math.max(0, Math.min(1, x));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  }

  function oklchRgb(L, C, hDeg) {
    // Prevent blown-out white and dead black channels
    const safeL = Math.max(0.10, Math.min(0.88, L));
    let low = 0;
    let high = Math.max(0, C);
    let rgbLin = oklchToLinearSrgb(safeL, low, hDeg);

    const full = oklchToLinearSrgb(safeL, high, hDeg);
    if (
      full[0] >= 0.006 && full[0] <= 1 &&
      full[1] >= 0.006 && full[1] <= 1 &&
      full[2] >= 0.006 && full[2] <= 1
    ) {
      rgbLin = full;
    } else {
      for (let i = 0; i < 12; i++) {
        const mid = 0.5 * (low + high);
        const cand = oklchToLinearSrgb(safeL, mid, hDeg);
        if (
          cand[0] >= 0.006 && cand[0] <= 1 &&
          cand[1] >= 0.006 && cand[1] <= 1 &&
          cand[2] >= 0.006 && cand[2] <= 1
        ) {
          low = mid;
          rgbLin = cand;
        } else {
          high = mid;
        }
      }
    }

    const minFloor = safeL > 0.14 ? 0.0085 : 0.002;
    const r = Math.round(linearToSrgbChannel(Math.max(minFloor, rgbLin[0])) * 255);
    const g = Math.round(linearToSrgbChannel(Math.max(minFloor, rgbLin[1])) * 255);
    const b = Math.round(linearToSrgbChannel(Math.max(minFloor, rgbLin[2])) * 255);
    return [r, g, b];
  }

  function oklchCss(L, C, hDeg, alpha) {
    const rgb = oklchRgb(L, C, hDeg);
    if (typeof alpha === 'number') {
      return 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + alpha + ')';
    }
    return 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')';
  }

  function oklchHex(L, C, hDeg) {
    const rgb = oklchRgb(L, C, hDeg);
    return (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
  }

  // Deterministic PRNG for procedural textures
  function makeRng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  // Derive bumpMap and roughnessMap canvases from albedo + height/roughness painting
  function buildTextureTriad(size, repeatX, repeatY, paintFn) {
    const mapCanvas = document.createElement('canvas');
    const bumpCanvas = document.createElement('canvas');
    const roughCanvas = document.createElement('canvas');
    mapCanvas.width = bumpCanvas.width = roughCanvas.width = size;
    mapCanvas.height = bumpCanvas.height = roughCanvas.height = size;

    const mapCtx = mapCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    paintFn(mapCtx, bumpCtx, roughCtx, size);

    const mapTex = new THREE.CanvasTexture(mapCanvas);
    const bumpTex = new THREE.CanvasTexture(bumpCanvas);
    const roughTex = new THREE.CanvasTexture(roughCanvas);

    mapTex.encoding = THREE.sRGBEncoding;
    [mapTex, bumpTex, roughTex].forEach(function (t) {
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(repeatX || 1, repeatY || 1);
      t.anisotropy = 4;
      t.needsUpdate = true;
    });

    return {
      map: mapTex,
      bumpMap: bumpTex,
      roughnessMap: roughTex
    };
  }

  // -------------------------------------------------------------------------
  // 2. Eight Distinct Procedural Material Texture Generators
  // -------------------------------------------------------------------------

  // (1) Ground Cobblestone & Moss Courtyard (1024 x 1024)
  function generateGroundCourtyardMaps(opts) {
    const size = 1024;
    const rng = makeRng(opts.seed || 101);
    return buildTextureTriad(size, opts.repX || 4, opts.repY || 4, function (mCtx, bCtx, rCtx, S) {
      // Mortar & mossy soil base
      mCtx.fillStyle = oklchCss(opts.mortarL || 0.40, opts.mortarC || 0.08, opts.mortarH || 132);
      mCtx.fillRect(0, 0, S, S);
      bCtx.fillStyle = 'rgb(64,64,64)';
      bCtx.fillRect(0, 0, S, S);
      rCtx.fillStyle = 'rgb(225,225,225)';
      rCtx.fillRect(0, 0, S, S);

      // Rounded flagstones & cobbles
      const rows = 8;
      const cols = 8;
      const cellW = S / cols;
      const cellH = S / rows;

      for (let ry = 0; ry < rows; ry++) {
        const shift = (ry % 2) * (cellW * 0.48);
        for (let cx = -1; cx <= cols; cx++) {
          const x = cx * cellW + shift + (rng() - 0.5) * 12;
          const y = ry * cellH + (rng() - 0.5) * 12;
          const w = cellW * (0.80 + rng() * 0.12);
          const h = cellH * (0.78 + rng() * 0.12);
          const rad = 22;

          const lShift = (rng() - 0.5) * 0.10;
          const hShift = (rng() - 0.5) * 18;
          const stoneColor = oklchCss((opts.baseL || 0.58) + lShift, opts.baseC || 0.06, (opts.baseH || 68) + hShift);
          const stoneHi = oklchCss((opts.baseL || 0.58) + lShift + 0.07, opts.baseC || 0.05, (opts.baseH || 68) + hShift);

          const grad = mCtx.createRadialGradient(x + w * 0.38, y + h * 0.36, 6, x + w * 0.5, y + h * 0.5, w * 0.72);
          grad.addColorStop(0, stoneHi);
          grad.addColorStop(1, stoneColor);

          [
            [mCtx, grad],
            [bCtx, 'rgb(198,198,198)'],
            [rCtx, 'rgb(' + Math.round(115 + rng() * 45) + ',' + Math.round(115 + rng() * 45) + ',' + Math.round(115 + rng() * 45) + ')']
          ].forEach(function (pair) {
            const ctx = pair[0];
            ctx.fillStyle = pair[1];
            ctx.beginPath();
            ctx.moveTo(x + rad, y);
            ctx.lineTo(x + w - rad, y);
            ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
            ctx.lineTo(x + w, y + h - rad);
            ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
            ctx.lineTo(x + rad, y + h);
            ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
            ctx.lineTo(x, y + rad);
            ctx.quadraticCurveTo(x, y, x + rad, y);
            ctx.closePath();
            ctx.fill();
          });
        }
      }

      // Micro pebbles & mineral flecks
      for (let i = 0; i < 1100; i++) {
        const px = rng() * S;
        const py = rng() * S;
        const pr = 1.2 + rng() * 3.2;
        const bright = rng() > 0.5;
        mCtx.fillStyle = bright
          ? oklchCss((opts.baseL || 0.58) + 0.12, 0.04, opts.baseH || 70, 0.32)
          : oklchCss((opts.baseL || 0.58) - 0.14, 0.06, opts.mortarH || 132, 0.36);
        mCtx.beginPath();
        mCtx.arc(px, py, pr, 0, Math.PI * 2);
        mCtx.fill();

        bCtx.fillStyle = bright ? 'rgba(245,245,245,0.35)' : 'rgba(40,40,40,0.35)';
        bCtx.beginPath();
        bCtx.arc(px, py, pr, 0, Math.PI * 2);
        bCtx.fill();
      }
    });
  }

  // (2) Warm Wood Grain & Staggered Planks (512 x 512)
  function generateWoodGrainMaps(opts) {
    const size = 512;
    const rng = makeRng(opts.seed || 202);
    return buildTextureTriad(size, opts.repX || 1, opts.repY || 1, function (mCtx, bCtx, rCtx, S) {
      const planks = opts.planks || 4;
      const plankH = S / planks;

      for (let p = 0; p < planks; p++) {
        const y0 = p * plankH;
        const pL = (opts.L || 0.56) + (rng() - 0.5) * 0.07;
        const pH = (opts.H || 58) + (rng() - 0.5) * 8;
        mCtx.fillStyle = oklchCss(pL, opts.C || 0.11, pH);
        mCtx.fillRect(0, y0, S, plankH);

        bCtx.fillStyle = 'rgb(168,168,168)';
        bCtx.fillRect(0, y0, S, plankH);

        const rVal = Math.round((opts.baseRough || 0.52) * 255 + (rng() - 0.5) * 24);
        rCtx.fillStyle = 'rgb(' + rVal + ',' + rVal + ',' + rVal + ')';
        rCtx.fillRect(0, y0, S, plankH);

        // Wood fiber waves
        for (let f = 0; f < 46; f++) {
          const fy = y0 + (f / 46) * plankH;
          const dark = f % 2 === 0;
          mCtx.strokeStyle = oklchCss(pL + (dark ? -0.07 : 0.05), (opts.C || 0.11) * 1.05, pH, 0.42);
          mCtx.lineWidth = 1.2 + rng() * 1.8;
          bCtx.strokeStyle = dark ? 'rgba(95,95,95,0.45)' : 'rgba(220,220,220,0.38)';
          bCtx.lineWidth = mCtx.lineWidth;
          rCtx.strokeStyle = dark ? 'rgba(205,205,205,0.35)' : 'rgba(110,110,110,0.35)';
          rCtx.lineWidth = mCtx.lineWidth;

          const phase = rng() * Math.PI * 2;
          const amp = 2.0 + rng() * 3.5;
          [mCtx, bCtx, rCtx].forEach(function (ctx) {
            ctx.beginPath();
            for (let x = 0; x <= S; x += 16) {
              const wy = fy + Math.sin((x / S) * Math.PI * 4 + phase) * amp;
              if (x === 0) ctx.moveTo(x, wy);
              else ctx.lineTo(x, wy);
            }
            ctx.stroke();
          });
        }

        // Wood knot
        if (rng() > 0.25) {
          const kx = 60 + rng() * (S - 120);
          const ky = y0 + plankH * (0.3 + rng() * 0.4);
          for (let kr = 16; kr >= 3; kr -= 4) {
            mCtx.strokeStyle = oklchCss(pL - 0.12, opts.C || 0.11, pH - 4, 0.55);
            mCtx.lineWidth = 2;
            mCtx.beginPath();
            mCtx.ellipse(kx, ky, kr * 1.5, kr * 0.75, 0, 0, Math.PI * 2);
            mCtx.stroke();
          }
        }

        // Plank seam groove
        mCtx.fillStyle = oklchCss(Math.max(0.14, pL - 0.22), (opts.C || 0.11) * 0.8, pH);
        mCtx.fillRect(0, y0, S, 3);
        bCtx.fillStyle = 'rgb(36,36,36)';
        bCtx.fillRect(0, y0, S, 4);
        rCtx.fillStyle = 'rgb(235,235,235)';
        rCtx.fillRect(0, y0, S, 4);
      }
    });
  }

  // (3) Brick & Castle Masonry (512 x 512)
  function generateBrickMasonryMaps(opts) {
    const size = 512;
    const rng = makeRng(opts.seed || 303);
    return buildTextureTriad(size, opts.repX || 2, opts.repY || 2, function (mCtx, bCtx, rCtx, S) {
      mCtx.fillStyle = oklchCss(opts.mortarL || 0.74, 0.03, 78);
      mCtx.fillRect(0, 0, S, S);
      bCtx.fillStyle = 'rgb(58,58,58)';
      bCtx.fillRect(0, 0, S, S);
      rCtx.fillStyle = 'rgb(232,232,232)';
      rCtx.fillRect(0, 0, S, S);

      const rows = opts.rows || 8;
      const cols = opts.cols || 4;
      const bh = S / rows;
      const bw = S / cols;
      const gap = 6;

      for (let r = 0; r < rows; r++) {
        const off = (r % 2) * (bw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const bx = c * bw + off + gap * 0.5;
          const by = r * bh + gap * 0.5;
          const w = bw - gap;
          const h = bh - gap;

          const lJit = (rng() - 0.5) * 0.09;
          const hJit = (rng() - 0.5) * 10;
          mCtx.fillStyle = oklchCss((opts.L || 0.53) + lJit, opts.C || 0.14, (opts.H || 38) + hJit);
          mCtx.fillRect(bx, by, w, h);

          bCtx.fillStyle = 'rgb(' + Math.round(180 + rng() * 45) + ',195,195)';
          bCtx.fillRect(bx, by, w, h);

          const rv = Math.round((opts.baseRough || 0.72) * 255 + (rng() - 0.5) * 30);
          rCtx.fillStyle = 'rgb(' + rv + ',' + rv + ',' + rv + ')';
          rCtx.fillRect(bx, by, w, h);
        }
      }

      // Surface pores
      for (let i = 0; i < 950; i++) {
        const x = rng() * S;
        const y = rng() * S;
        const rad = 1 + rng() * 2.2;
        mCtx.fillStyle = oklchCss((opts.L || 0.53) - 0.12, opts.C || 0.10, opts.H || 38, 0.25);
        mCtx.fillRect(x, y, rad, rad);
        bCtx.fillStyle = 'rgba(40,40,40,0.32)';
        bCtx.fillRect(x, y, rad, rad);
      }
    });
  }

  // (4) Woven Linen / Striped Awning / Sponge Cellular Cloth (512 x 512)
  function generateWovenFabricMaps(opts) {
    const size = 512;
    const rng = makeRng(opts.seed || 404);
    return buildTextureTriad(size, opts.repX || 2, opts.repY || 2, function (mCtx, bCtx, rCtx, S) {
      if (opts.stripes) {
        const count = 8;
        const sw = S / count;
        for (let i = 0; i < count; i++) {
          const isAlt = i % 2 === 1;
          mCtx.fillStyle = isAlt
            ? oklchCss(opts.L2 || 0.85, opts.C2 || 0.04, opts.H2 || 85)
            : oklchCss(opts.L || 0.58, opts.C || 0.20, opts.H || 28);
          mCtx.fillRect(i * sw, 0, sw + 1, S);
        }
      } else {
        mCtx.fillStyle = oklchCss(opts.L || 0.52, opts.C || 0.19, opts.H || 22);
        mCtx.fillRect(0, 0, S, S);
      }

      bCtx.fillStyle = 'rgb(145,145,145)';
      bCtx.fillRect(0, 0, S, S);
      const baseR = Math.round((opts.baseRough || 0.82) * 255);
      rCtx.fillStyle = 'rgb(' + baseR + ',' + baseR + ',' + baseR + ')';
      rCtx.fillRect(0, 0, S, S);

      // Cross-weave threads
      const step = 8;
      for (let i = 0; i < S; i += step) {
        mCtx.fillStyle = 'rgba(255,255,255,0.07)';
        mCtx.fillRect(i, 0, 3, S);
        mCtx.fillStyle = 'rgba(0,0,0,0.07)';
        mCtx.fillRect(0, i, S, 3);

        bCtx.fillStyle = 'rgba(225,225,225,0.28)';
        bCtx.fillRect(i, 0, 3, S);
        bCtx.fillStyle = 'rgba(85,85,85,0.28)';
        bCtx.fillRect(0, i, S, 3);
      }

      if (opts.spongePores) {
        for (let p = 0; p < 240; p++) {
          const px = rng() * S;
          const py = rng() * S;
          const pr = 3 + rng() * 8;
          mCtx.fillStyle = oklchCss((opts.L || 0.80) - 0.16, opts.C || 0.16, opts.H || 88, 0.45);
          mCtx.beginPath();
          mCtx.arc(px, py, pr, 0, Math.PI * 2);
          mCtx.fill();
          bCtx.fillStyle = 'rgb(52,52,52)';
          bCtx.beginPath();
          bCtx.arc(px, py, pr, 0, Math.PI * 2);
          bCtx.fill();
        }
      }
    });
  }

  // (5) Brushed Copper / Royal Gold / Wrought Iron Metal (512 x 512)
  function generateBrushedMetalMaps(opts) {
    const size = 512;
    const rng = makeRng(opts.seed || 505);
    return buildTextureTriad(size, 1, 1, function (mCtx, bCtx, rCtx, S) {
      const grad = mCtx.createLinearGradient(0, 0, S, S);
      grad.addColorStop(0, oklchCss((opts.L || 0.68) + 0.06, opts.C || 0.14, opts.H || 54));
      grad.addColorStop(0.5, oklchCss(opts.L || 0.68, opts.C || 0.15, opts.H || 54));
      grad.addColorStop(1, oklchCss((opts.L || 0.68) - 0.06, opts.C || 0.13, opts.H || 50));
      mCtx.fillStyle = grad;
      mCtx.fillRect(0, 0, S, S);

      bCtx.fillStyle = 'rgb(150,150,150)';
      bCtx.fillRect(0, 0, S, S);

      const rv = Math.round((opts.baseRough || 0.28) * 255);
      rCtx.fillStyle = 'rgb(' + rv + ',' + rv + ',' + rv + ')';
      rCtx.fillRect(0, 0, S, S);

      // Anisotropic brushed lathe lines & hammered dimples
      for (let y = 0; y < S; y += 3) {
        const alpha = 0.04 + rng() * 0.09;
        const light = rng() > 0.5;
        mCtx.fillStyle = light ? 'rgba(255,248,235,' + alpha + ')' : 'rgba(30,18,10,' + alpha + ')';
        mCtx.fillRect(0, y, S, 1.5);
        bCtx.fillStyle = light ? 'rgba(210,210,210,0.28)' : 'rgba(95,95,95,0.28)';
        bCtx.fillRect(0, y, S, 1.5);
        rCtx.fillStyle = light ? 'rgba(48,48,48,0.25)' : 'rgba(135,135,135,0.25)';
        rCtx.fillRect(0, y, S, 1.5);
      }

      for (let d = 0; d < 110; d++) {
        const dx = rng() * S;
        const dy = rng() * S;
        const dr = 8 + rng() * 14;
        const bg = bCtx.createRadialGradient(dx - 2, dy - 2, 1, dx, dy, dr);
        bg.addColorStop(0, 'rgba(220,220,220,0.22)');
        bg.addColorStop(1, 'rgba(128,128,128,0)');
        bCtx.fillStyle = bg;
        bCtx.beginPath();
        bCtx.arc(dx, dy, dr, 0, Math.PI * 2);
        bCtx.fill();
      }
    });
  }

  // (6) Glazed Ceramic Porcelain & Terracotta Pottery (512 x 512)
  function generateGlazedCeramicMaps(opts) {
    const size = 512;
    const rng = makeRng(opts.seed || 606);
    return buildTextureTriad(size, 1, 1, function (mCtx, bCtx, rCtx, S) {
      const cx = S * 0.5;
      const cy = S * 0.5;
      const g = mCtx.createRadialGradient(cx, cy, 16, cx, cy, S * 0.55);
      g.addColorStop(0, oklchCss((opts.L || 0.85) + 0.03, opts.C || 0.04, opts.H || 85));
      g.addColorStop(0.82, oklchCss(opts.L || 0.85, opts.C || 0.05, opts.H || 85));
      g.addColorStop(1, oklchCss((opts.L || 0.85) - 0.08, (opts.C || 0.05) + 0.04, opts.H || 75));
      mCtx.fillStyle = g;
      mCtx.fillRect(0, 0, S, S);

      bCtx.fillStyle = 'rgb(160,160,160)';
      bCtx.fillRect(0, 0, S, S);
      const rv = Math.round((opts.baseRough || 0.18) * 255);
      rCtx.fillStyle = 'rgb(' + rv + ',' + rv + ',' + rv + ')';
      rCtx.fillRect(0, 0, S, S);

      // Potter's wheel concentric throwing rings
      for (let rad = 24; rad < S * 0.5; rad += 14) {
        mCtx.strokeStyle = oklchCss((opts.L || 0.85) - 0.06, (opts.C || 0.05) + 0.03, opts.H || 80, 0.25);
        mCtx.lineWidth = 2;
        mCtx.beginPath();
        mCtx.arc(cx, cy, rad, 0, Math.PI * 2);
        mCtx.stroke();

        bCtx.strokeStyle = 'rgba(210,210,210,0.32)';
        bCtx.lineWidth = 2;
        bCtx.beginPath();
        bCtx.arc(cx, cy, rad, 0, Math.PI * 2);
        bCtx.stroke();
      }

      // Ceramic mineral speckles
      for (let i = 0; i < 320; i++) {
        const sx = rng() * S;
        const sy = rng() * S;
        mCtx.fillStyle = oklchCss((opts.L || 0.85) - 0.20, 0.06, 65, 0.22);
        mCtx.fillRect(sx, sy, 2, 2);
        rCtx.fillStyle = 'rgba(130,130,130,0.35)';
        rCtx.fillRect(sx, sy, 2, 2);
      }
    });
  }

  // (7) Swirling Soup / Water / Iridescent Soap Liquid (512 x 512)
  function generateLiquidWaterMaps(opts) {
    const size = 512;
    const rng = makeRng(opts.seed || 707);
    return buildTextureTriad(size, 1, 1, function (mCtx, bCtx, rCtx, S) {
      mCtx.fillStyle = oklchCss(opts.L || 0.62, opts.C || 0.18, opts.H || 35);
      mCtx.fillRect(0, 0, S, S);
      bCtx.fillStyle = 'rgb(128,128,128)';
      bCtx.fillRect(0, 0, S, S);
      const rv = Math.round((opts.baseRough || 0.12) * 255);
      rCtx.fillStyle = 'rgb(' + rv + ',' + rv + ',' + rv + ')';
      rCtx.fillRect(0, 0, S, S);

      //Ripples & simmering cream/bubble swirls
      for (let i = 0; i < 65; i++) {
        const rx = rng() * S;
        const ry = rng() * S;
        const rr = 14 + rng() * 48;
        const hueShift = opts.rainbow ? rng() * 360 : (opts.H || 35) + (rng() - 0.5) * 26;
        const wg = mCtx.createRadialGradient(rx, ry, 2, rx, ry, rr);
        wg.addColorStop(0, oklchCss(Math.min(0.86, (opts.L || 0.62) + 0.16), opts.C || 0.16, hueShift, 0.48));
        wg.addColorStop(0.7, oklchCss((opts.L || 0.62) + 0.05, opts.C || 0.18, hueShift, 0.20));
        wg.addColorStop(1, oklchCss(opts.L || 0.62, opts.C || 0.18, hueShift, 0));
        mCtx.fillStyle = wg;
        mCtx.beginPath();
        mCtx.arc(rx, ry, rr, 0, Math.PI * 2);
        mCtx.fill();

        bCtx.strokeStyle = 'rgba(235,235,235,0.42)';
        bCtx.lineWidth = 3;
        bCtx.beginPath();
        bCtx.arc(rx, ry, rr * 0.72, 0, Math.PI * 2);
        bCtx.stroke();
      }
    });
  }

  // (8) Stylized Fur / Felt / Organic Food Crust & Foliage (512 x 512)
  function generateOrganicFeltFoodMaps(opts) {
    const size = 512;
    const rng = makeRng(opts.seed || 808);
    return buildTextureTriad(size, opts.repX || 1, opts.repY || 1, function (mCtx, bCtx, rCtx, S) {
      mCtx.fillStyle = oklchCss(opts.L || 0.64, opts.C || 0.16, opts.H || 52);
      mCtx.fillRect(0, 0, S, S);
      bCtx.fillStyle = 'rgb(140,140,140)';
      bCtx.fillRect(0, 0, S, S);
      const rv = Math.round((opts.baseRough || 0.64) * 255);
      rCtx.fillStyle = 'rgb(' + rv + ',' + rv + ',' + rv + ')';
      rCtx.fillRect(0, 0, S, S);

      if (opts.rainbowBands) {
        const hues = [24, 72, 138, 205, 275, 332];
        const bandH = S / hues.length;
        for (let b = 0; b < hues.length; b++) {
          mCtx.fillStyle = oklchCss(0.72, 0.21, hues[b]);
          mCtx.fillRect(0, b * bandH, S, bandH + 2);
        }
      }

      // Soft tufts / seeds / skin dimples
      const strokeCount = opts.fur ? 520 : 300;
      for (let i = 0; i < strokeCount; i++) {
        const x = rng() * S;
        const y = rng() * S;
        const ang = (rng() - 0.5) * 0.7 + Math.PI * 0.5;
        const len = opts.fur ? (8 + rng() * 14) : (3 + rng() * 6);
        const bright = rng() > 0.45;
        const hue = opts.rainbowBands ? rng() * 360 : (opts.H || 52) + (rng() - 0.5) * 12;

        mCtx.strokeStyle = oklchCss(
          Math.max(0.14, Math.min(0.87, (opts.L || 0.64) + (bright ? 0.08 : -0.08))),
          opts.C || 0.16,
          hue,
          0.42
        );
        mCtx.lineWidth = opts.fur ? 2.2 : 3.2;
        mCtx.beginPath();
        mCtx.moveTo(x, y);
        mCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
        mCtx.stroke();

        bCtx.strokeStyle = bright ? 'rgba(225,225,225,0.36)' : 'rgba(72,72,72,0.36)';
        bCtx.lineWidth = mCtx.lineWidth;
        bCtx.beginPath();
        bCtx.moveTo(x, y);
        bCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
        bCtx.stroke();
      }
    });
  }

  // -------------------------------------------------------------------------
  // 3. Wordless Pictorial Canvas Generators (512x512 map + bump + roughness)
  //    Zero letters, zero digits — pure vector-style Canvas illustrations!
  // -------------------------------------------------------------------------
  function drawPictorialIngredient(ctx, id, cx, cy, r) {
    ctx.save();
    ctx.translate(cx, cy);
    if (id === 'tomato') {
      ctx.fillStyle = oklchCss(0.56, 0.22, 28);
      ctx.beginPath();
      ctx.arc(0, 4, r * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = oklchCss(0.76, 0.12, 35, 0.55);
      ctx.beginPath();
      ctx.arc(-r * 0.26, -r * 0.16, r * 0.20, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = oklchCss(0.58, 0.17, 142);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 - Math.PI * 0.5;
        ctx.beginPath();
        ctx.ellipse(Math.cos(a) * r * 0.26, -r * 0.58 + Math.sin(a) * r * 0.14, r * 0.26, r * 0.11, a, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (id === 'cheese') {
      ctx.fillStyle = oklchCss(0.81, 0.17, 86);
      ctx.beginPath();
      ctx.moveTo(-r * 0.78, r * 0.52);
      ctx.lineTo(r * 0.78, r * 0.52);
      ctx.lineTo(r * 0.55, -r * 0.52);
      ctx.lineTo(-r * 0.68, -r * 0.15);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = oklchCss(0.66, 0.16, 76);
      [[-0.22, 0.18, 0.16], [0.26, 0.20, 0.14], [0.12, -0.14, 0.12]].forEach(function (h) {
        ctx.beginPath();
        ctx.arc(h[0] * r, h[1] * r, h[2] * r, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (id === 'strawberry') {
      ctx.fillStyle = oklchCss(0.57, 0.23, 14);
      ctx.beginPath();
      ctx.moveTo(0, r * 0.80);
      ctx.bezierCurveTo(r * 0.85, r * 0.25, r * 0.75, -r * 0.55, 0, -r * 0.45);
      ctx.bezierCurveTo(-r * 0.75, -r * 0.55, -r * 0.85, r * 0.25, 0, r * 0.80);
      ctx.fill();
      ctx.fillStyle = oklchCss(0.86, 0.14, 92);
      [[-0.25, -0.05], [0.24, -0.05], [0, 0.22], [-0.18, 0.36], [0.18, 0.36]].forEach(function (pt) {
        ctx.beginPath();
        ctx.arc(pt[0] * r, pt[1] * r, r * 0.065, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.fillStyle = oklchCss(0.58, 0.17, 142);
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.54, r * 0.46, r * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (id === 'chili') {
      ctx.strokeStyle = oklchCss(0.52, 0.24, 30);
      ctx.lineWidth = r * 0.36;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-r * 0.48, -r * 0.35);
      ctx.quadraticCurveTo(0, r * 0.55, r * 0.62, r * 0.22);
      ctx.stroke();
    } else if (id === 'marshmallow') {
      ctx.fillStyle = oklchCss(0.87, 0.06, 240);
      ctx.beginPath();
      ctx.arc(-r * 0.25, 0, r * 0.44, 0, Math.PI * 2);
      ctx.arc(r * 0.25, 0, r * 0.44, 0, Math.PI * 2);
      ctx.arc(0, -r * 0.22, r * 0.46, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = oklchCss(0.68, 0.22, 320);
      ctx.beginPath();
      ctx.arc(0, -r * 0.08, r * 0.68, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = oklchCss(0.86, 0.04, 85);
      ctx.fillRect(-r * 0.22, -r * 0.08, r * 0.44, r * 0.66);
    }
    ctx.restore();
  }

  function drawPictorialUtensil(ctx, utensil, cx, cy, r) {
    ctx.save();
    ctx.translate(cx, cy);
    if (utensil === 'pot') {
      // Copper boiling pot icon + curly steam waves
      ctx.fillStyle = oklchCss(0.60, 0.15, 48);
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(-r * 0.68, -r * 0.24, r * 1.36, r * 0.88, 18) : ctx.fillRect(-r * 0.68, -r * 0.24, r * 1.36, r * 0.88);
      ctx.fill();
      ctx.strokeStyle = oklchCss(0.45, 0.12, 45);
      ctx.lineWidth = r * 0.13;
      ctx.beginPath();
      ctx.arc(-r * 0.72, r * 0.10, r * 0.18, Math.PI * 0.5, Math.PI * 1.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(r * 0.72, r * 0.10, r * 0.18, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.stroke();
      // Steam curls
      ctx.strokeStyle = oklchCss(0.75, 0.08, 230);
      ctx.lineWidth = r * 0.10;
      ctx.lineCap = 'round';
      [-0.30, 0.0, 0.30].forEach(function (ox) {
        ctx.beginPath();
        ctx.moveTo(ox * r, -r * 0.36);
        ctx.quadraticCurveTo((ox - 0.14) * r, -r * 0.56, (ox + 0.08) * r, -r * 0.76);
        ctx.stroke();
      });
    } else {
      // Ceramic rimmed serving plate icon
      ctx.fillStyle = oklchCss(0.84, 0.06, 225);
      ctx.beginPath();
      ctx.ellipse(0, r * 0.10, r * 0.84, r * 0.54, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = oklchCss(0.62, 0.13, 245);
      ctx.lineWidth = r * 0.10;
      ctx.stroke();
      ctx.fillStyle = oklchCss(0.88, 0.02, 90);
      ctx.beginPath();
      ctx.ellipse(0, r * 0.10, r * 0.56, r * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Create registered PBR material for an order speech bubble (512x512)
  function createOrderBubbleMaterial(registry, order, hasFloralBonus, keySuffix) {
    const matName = 'mat_order_bubble_' + keySuffix;
    const triad = buildTextureTriad(512, 1, 1, function (mCtx, bCtx, rCtx, S) {
      mCtx.fillStyle = oklchCss(0.88, 0.03, 88);
      mCtx.fillRect(0, 0, S, S);
      bCtx.fillStyle = 'rgb(156,156,156)';
      bCtx.fillRect(0, 0, S, S);
      rCtx.fillStyle = 'rgb(95,95,95)';
      rCtx.fillRect(0, 0, S, S);

      // Rounded decorative border
      mCtx.strokeStyle = hasFloralBonus ? oklchCss(0.76, 0.18, 84) : oklchCss(0.58, 0.13, 55);
      mCtx.lineWidth = 22;
      mCtx.strokeRect(20, 20, S - 40, S - 40);

      bCtx.strokeStyle = 'rgb(228,228,228)';
      bCtx.lineWidth = 22;
      bCtx.strokeRect(20, 20, S - 40, S - 40);

      // Utensil icon on left + subtle arrow dot + 1..2 ingredient icons on right
      drawPictorialUtensil(mCtx, order.utensil, 132, 260, 88);
      drawPictorialUtensil(bCtx, order.utensil, 132, 260, 88);

      // Warm divider dots
      mCtx.fillStyle = oklchCss(0.66, 0.12, 65);
      [226, 250].forEach(function (dx) {
        mCtx.beginPath();
        mCtx.arc(dx, 260, 8, 0, Math.PI * 2);
        mCtx.fill();
      });

      const items = order.ingredients;
      if (items.length === 1) {
        drawPictorialIngredient(mCtx, items[0], 362, 260, 96);
        drawPictorialIngredient(bCtx, items[0], 362, 260, 96);
      } else {
        drawPictorialIngredient(mCtx, items[0], 314, 240, 74);
        drawPictorialIngredient(mCtx, items[1], 418, 282, 74);
        drawPictorialIngredient(bCtx, items[0], 314, 240, 74);
        drawPictorialIngredient(bCtx, items[1], 418, 282, 74);
      }

      // Floral bonus corner blossoms (wordless visual chain indicator!)
      if (hasFloralBonus) {
        [[56, 56], [S - 56, 56], [56, S - 56], [S - 56, S - 56]].forEach(function (c) {
          for (let p = 0; p < 5; p++) {
            const a = (p / 5) * Math.PI * 2;
            mCtx.fillStyle = oklchCss(0.68, 0.21, 12);
            mCtx.beginPath();
            mCtx.arc(c[0] + Math.cos(a) * 16, c[1] + Math.sin(a) * 16, 11, 0, Math.PI * 2);
            mCtx.fill();
          }
          mCtx.fillStyle = oklchCss(0.84, 0.17, 88);
          mCtx.beginPath();
          mCtx.arc(c[0], c[1], 9, 0, Math.PI * 2);
          mCtx.fill();
        });
      }
    });

    return registry.registerCustom(
      matName,
      'generateOrderBubbleCanvas(512x512)',
      triad,
      { roughness: 0.55, metalness: 0.04, bumpScale: 0.015 }
    );
  }

  // Create registered PBR material for each of the 6 Wacky Reaction Picture Cards (512x512)
  function createReactionCardMaterial(registry, species, unlocked) {
    const matName = 'mat_card_' + species + (unlocked ? '_unlocked' : '_slot');
    if (registry.has(matName)) return registry.get(matName);

    const paletteBySpecies = {
      bear: { bgH: 45, faceL: 0.52, faceC: 0.12, faceH: 54 },
      rabbit: { bgH: 215, faceL: 0.85, faceC: 0.04, faceH: 75 },
      frog: { bgH: 145, faceL: 0.64, faceC: 0.19, faceH: 142 },
      pig: { bgH: 345, faceL: 0.74, faceC: 0.15, faceH: 16 },
      penguin: { bgH: 235, faceL: 0.34, faceC: 0.09, faceH: 255 },
      lion_king: { bgH: 310, faceL: 0.72, faceC: 0.17, faceH: 74 }
    };
    const pal = paletteBySpecies[species] || paletteBySpecies.bear;

    const triad = buildTextureTriad(512, 1, 1, function (mCtx, bCtx, rCtx, S) {
      if (!unlocked) {
        mCtx.fillStyle = oklchCss(0.46, 0.07, 65);
        mCtx.fillRect(0, 0, S, S);
        mCtx.strokeStyle = oklchCss(0.62, 0.08, 70);
        mCtx.setLineDash([18, 14]);
        mCtx.lineWidth = 10;
        mCtx.strokeRect(36, 36, S - 72, S - 72);
        mCtx.setLineDash([]);
        mCtx.fillStyle = oklchCss(0.36, 0.06, 62);
        mCtx.beginPath();
        mCtx.arc(S * 0.5, S * 0.52, 110, 0, Math.PI * 2);
        mCtx.fill();
      } else {
        // Vivid sunburst illustration background
        mCtx.fillStyle = oklchCss(0.76, 0.14, pal.bgH);
        mCtx.fillRect(0, 0, S, S);
        for (let r = 0; r < 12; r++) {
          const a0 = (r / 12) * Math.PI * 2;
          const a1 = a0 + Math.PI / 12;
          mCtx.fillStyle = oklchCss(0.82, 0.15, (pal.bgH + r * 18) % 360, 0.45);
          mCtx.beginPath();
          mCtx.moveTo(S * 0.5, S * 0.5);
          mCtx.arc(S * 0.5, S * 0.5, S * 0.75, a0, a1);
          mCtx.closePath();
          mCtx.fill();
        }

        // White photo border
        mCtx.strokeStyle = oklchCss(0.88, 0.02, 90);
        mCtx.lineWidth = 28;
        mCtx.strokeRect(14, 14, S - 28, S - 28);

        // Animal comical reaction portrait!
        const cx = S * 0.5;
        const cy = S * 0.55;

        if (species === 'lion_king') {
          // Giant rainbow afro rings!
          const hues = [20, 70, 135, 200, 280, 335];
          for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2;
            mCtx.fillStyle = oklchCss(0.72, 0.22, hues[i % hues.length]);
            mCtx.beginPath();
            mCtx.arc(cx + Math.cos(a) * 115, cy - 25 + Math.sin(a) * 105, 62, 0, Math.PI * 2);
            mCtx.fill();
          }
        }

        if (species === 'rabbit') {
          // Helicopter ears
          mCtx.fillStyle = oklchCss(pal.faceL, pal.faceC, pal.faceH);
          mCtx.beginPath();
          mCtx.ellipse(cx - 85, cy - 135, 72, 26, -0.25, 0, Math.PI * 2);
          mCtx.ellipse(cx + 85, cy - 135, 72, 26, 0.25, 0, Math.PI * 2);
          mCtx.fill();
        }

        // Round comical face/body
        const radius = species === 'rabbit' ? 132 : 104;
        mCtx.fillStyle = species === 'frog'
          ? oklchCss(0.70, 0.21, 310) // rainbow frog!
          : oklchCss(pal.faceL, pal.faceC, pal.faceH);
        mCtx.beginPath();
        mCtx.arc(cx, cy, radius, 0, Math.PI * 2);
        mCtx.fill();

        // Cheerful laughing eyes (^ ^)
        mCtx.strokeStyle = oklchCss(0.20, 0.03, 50);
        mCtx.lineWidth = 10;
        mCtx.lineCap = 'round';
        [-42, 42].forEach(function (ex) {
          mCtx.beginPath();
          mCtx.arc(cx + ex, cy - 18, 20, Math.PI * 1.1, Math.PI * 1.9);
          mCtx.stroke();
        });

        // Species reaction effect icon
        if (species === 'bear') {
          // Star flame cone from mouth!
          mCtx.fillStyle = oklchCss(0.66, 0.23, 42);
          mCtx.beginPath();
          mCtx.moveTo(cx, cy + 28);
          mCtx.lineTo(cx - 95, cy + 165);
          mCtx.lineTo(cx + 95, cy + 165);
          mCtx.closePath();
          mCtx.fill();
        } else if (species === 'pig') {
          // Giant soap bubbles
          [[cx - 110, cy - 95, 44], [cx + 118, cy - 75, 54], [cx + 75, cy + 85, 36]].forEach(function (bb) {
            mCtx.strokeStyle = oklchCss(0.86, 0.12, 210);
            mCtx.lineWidth = 7;
            mCtx.beginPath();
            mCtx.arc(bb[0], bb[1], bb[2], 0, Math.PI * 2);
            mCtx.stroke();
          });
        } else if (species === 'penguin') {
          // Cloud & rainbow arc above head
          mCtx.strokeStyle = oklchCss(0.74, 0.21, 35);
          mCtx.lineWidth = 14;
          mCtx.beginPath();
          mCtx.arc(cx, cy - 95, 84, Math.PI, 0);
          mCtx.stroke();
        } else if (species === 'lion_king') {
          // Tiny golden crown perched atop afro
          mCtx.fillStyle = oklchCss(0.82, 0.17, 85);
          mCtx.beginPath();
          mCtx.moveTo(cx - 42, cy - 150);
          mCtx.lineTo(cx - 50, cy - 196);
          mCtx.lineTo(cx - 18, cy - 172);
          mCtx.lineTo(cx, cy - 206);
          mCtx.lineTo(cx + 18, cy - 172);
          mCtx.lineTo(cx + 50, cy - 196);
          mCtx.lineTo(cx + 42, cy - 150);
          mCtx.closePath();
          mCtx.fill();
        }
      }

      bCtx.fillStyle = 'rgb(155,155,155)';
      bCtx.fillRect(0, 0, S, S);
      bCtx.strokeStyle = 'rgb(225,225,225)';
      bCtx.lineWidth = 24;
      bCtx.strokeRect(16, 16, S - 32, S - 32);

      rCtx.fillStyle = unlocked ? 'rgb(88,88,88)' : 'rgb(198,198,198)';
      rCtx.fillRect(0, 0, S, S);
    });

    return registry.registerCustom(
      matName,
      'generateReactionCardCanvas(512x512)',
      triad,
      { roughness: unlocked ? 0.42 : 0.85, metalness: 0.05, bumpScale: 0.018 }
    );
  }

  // -------------------------------------------------------------------------
  // 4. RoomEnvironment Scene for PMREMGenerator (Metal / Water / Glass IBL)
  // -------------------------------------------------------------------------
  function createRoomEnvironmentScene() {
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(oklchHex(0.26, 0.04, 65));

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const panels = [
      { pos: [0, 7, 0], scale: [10, 0.2, 10], color: oklchHex(0.88, 0.05, 82), intensity: 2.6 },
      { pos: [-6, 3, 2], scale: [0.2, 5, 6], color: oklchHex(0.80, 0.11, 58), intensity: 2.0 },
      { pos: [6, 3, -2], scale: [0.2, 5, 6], color: oklchHex(0.76, 0.10, 225), intensity: 1.7 },
      { pos: [0, 2.5, 6], scale: [7, 4, 0.2], color: oklchHex(0.85, 0.08, 75), intensity: 1.9 },
      { pos: [0, -3, 0], scale: [12, 0.2, 12], color: oklchHex(0.38, 0.07, 62), intensity: 0.8 }
    ];

    panels.forEach(function (p) {
      const mat = new THREE.MeshBasicMaterial({ color: p.color });
      mat.color.multiplyScalar(p.intensity);
      const mesh = new THREE.Mesh(boxGeo, mat);
      mesh.position.set(p.pos[0], p.pos[1], p.pos[2]);
      mesh.scale.set(p.scale[0], p.scale[1], p.scale[2]);
      envScene.add(mesh);
    });

    return envScene;
  }

  // Radial Contact Shadow (AO) Texture & Material
  function createContactAOMaterial() {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(size * 0.5, size * 0.5, 4, size * 0.5, size * 0.5, size * 0.48);
    g.addColorStop(0.0, 'rgba(20, 12, 6, 0.56)');
    g.addColorStop(0.55, 'rgba(24, 14, 8, 0.26)');
    g.addColorStop(1.0, 'rgba(24, 14, 8, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.MeshBasicMaterial({
      name: 'mat_fx_contact_ao',
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    });
    return mat;
  }

  // Sky Dome Gradient Canvas Texture (OKLCH atmospheric gradient)
  function createSkyDomeTexture(stageIndex) {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 512;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 512);

    if (stageIndex === 0) {
      // Sunny Forest Morning
      g.addColorStop(0.0, oklchCss(0.62, 0.13, 238));
      g.addColorStop(0.45, oklchCss(0.77, 0.10, 215));
      g.addColorStop(0.78, oklchCss(0.84, 0.09, 95));
      g.addColorStop(1.0, oklchCss(0.52, 0.11, 138));
    } else if (stageIndex === 1) {
      // Cozy Golden Town Afternoon
      g.addColorStop(0.0, oklchCss(0.54, 0.14, 255));
      g.addColorStop(0.45, oklchCss(0.72, 0.14, 58));
      g.addColorStop(0.80, oklchCss(0.81, 0.13, 76));
      g.addColorStop(1.0, oklchCss(0.46, 0.10, 52));
    } else {
      // Royal Twilight Banquet Glow
      g.addColorStop(0.0, oklchCss(0.32, 0.13, 282));
      g.addColorStop(0.48, oklchCss(0.52, 0.16, 335));
      g.addColorStop(0.82, oklchCss(0.76, 0.16, 68));
      g.addColorStop(1.0, oklchCss(0.35, 0.09, 45));
    }

    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 512);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  // -------------------------------------------------------------------------
  // 5. Central Material Registry (Guarantees map + bumpMap + roughnessMap on
  //    EVERY PBR material and exports an auditable inventory!)
  // -------------------------------------------------------------------------
  function createMaterialLibrary() {
    const materials = {};
    const auditRows = [];

    function registerCustom(name, generatorLabel, triad, params) {
      const p = params || {};
      const mat = new THREE.MeshStandardMaterial({
        name: name,
        color: p.tintHex !== undefined ? p.tintHex : 0xffffff,
        map: triad.map,
        bumpMap: triad.bumpMap,
        bumpScale: p.bumpScale !== undefined ? p.bumpScale : 0.025,
        roughnessMap: triad.roughnessMap,
        roughness: p.roughness !== undefined ? p.roughness : 1.0,
        metalness: p.metalness !== undefined ? p.metalness : 0.04,
        transparent: Boolean(p.transparent),
        opacity: p.opacity !== undefined ? p.opacity : 1.0,
        emissive: p.emissiveHex !== undefined ? p.emissiveHex : 0x000000,
        emissiveIntensity: p.emissiveIntensity !== undefined ? p.emissiveIntensity : 0.0,
        side: p.side || THREE.FrontSide
      });

      materials[name] = mat;
      auditRows.push({
        name: name,
        generator: generatorLabel,
        hasMap: Boolean(mat.map),
        hasBumpMap: Boolean(mat.bumpMap),
        hasRoughnessMap: Boolean(mat.roughnessMap),
        roughness: mat.roughness,
        metalness: mat.metalness
      });
      return mat;
    }

    // Build shared high-res texture triads and instantiate every material in the game
    // 1. Ground (1024x1024)
    const groundForestTriad = generateGroundCourtyardMaps({ seed: 101, baseL: 0.56, baseC: 0.07, baseH: 72, mortarL: 0.44, mortarC: 0.12, mortarH: 136, repX: 5, repY: 5 });
    const groundRoyalTriad = generateGroundCourtyardMaps({ seed: 109, baseL: 0.66, baseC: 0.05, baseH: 78, mortarL: 0.48, mortarC: 0.08, mortarH: 58, repX: 5, repY: 5 });
    registerCustom('mat_ground_courtyard', 'generateGroundCourtyardMaps(1024x1024)', groundForestTriad, { roughness: 0.95, metalness: 0.02, bumpScale: 0.04 });
    registerCustom('mat_ground_royal_hall', 'generateGroundCourtyardMaps(1024x1024)', groundRoyalTriad, { roughness: 0.65, metalness: 0.08, bumpScale: 0.025 });

    // 2. Woods (512x512)
    const oakTriad = generateWoodGrainMaps({ seed: 201, L: 0.58, C: 0.12, H: 60, planks: 4, baseRough: 0.48 });
    const pineTriad = generateWoodGrainMaps({ seed: 205, L: 0.70, C: 0.11, H: 74, planks: 3, baseRough: 0.58 });
    const darkWoodTriad = generateWoodGrainMaps({ seed: 209, L: 0.36, C: 0.09, H: 50, planks: 4, baseRough: 0.55 });
    const corkTriad = generateOrganicFeltFoodMaps({ seed: 214, L: 0.62, C: 0.12, H: 66, fur: false, baseRough: 0.86 });
    registerCustom('mat_wood_oak_counter', 'generateWoodGrainMaps(512x512)', oakTriad, { roughness: 0.88, metalness: 0.04, bumpScale: 0.03 });
    registerCustom('mat_wood_pine_crate', 'generateWoodGrainMaps(512x512)', pineTriad, { roughness: 0.92, metalness: 0.02, bumpScale: 0.03 });
    registerCustom('mat_wood_dark_timber', 'generateWoodGrainMaps(512x512)', darkWoodTriad, { roughness: 0.90, metalness: 0.04, bumpScale: 0.032 });
    registerCustom('mat_cork_board', 'generateOrganicFeltFoodMaps(512x512)', corkTriad, { roughness: 0.95, metalness: 0.01, bumpScale: 0.035 });

    // 3. Brick & Stone Masonry (512x512)
    const brickTriad = generateBrickMasonryMaps({ seed: 301, L: 0.52, C: 0.15, H: 36, rows: 8, cols: 4, baseRough: 0.78 });
    const castleStoneTriad = generateBrickMasonryMaps({ seed: 307, L: 0.72, C: 0.04, H: 75, rows: 6, cols: 3, mortarL: 0.56, baseRough: 0.55 });
    registerCustom('mat_brick_terracotta', 'generateBrickMasonryMaps(512x512)', brickTriad, { roughness: 0.95, metalness: 0.02, bumpScale: 0.04 });
    registerCustom('mat_stone_castle_pillar', 'generateBrickMasonryMaps(512x512)', castleStoneTriad, { roughness: 0.82, metalness: 0.06, bumpScale: 0.03 });

    // 4. Woven Fabrics & Sponge (512x512)
    const awningTriad = generateWovenFabricMaps({ seed: 401, stripes: true, L: 0.57, C: 0.20, H: 28, L2: 0.86, C2: 0.04, H2: 86, baseRough: 0.84 });
    const velvetTriad = generateWovenFabricMaps({ seed: 409, stripes: false, L: 0.46, C: 0.20, H: 18, baseRough: 0.76 });
    const chefWhiteTriad = generateWovenFabricMaps({ seed: 413, stripes: false, L: 0.86, C: 0.02, H: 88, baseRough: 0.72 });
    const spongeTriad = generateWovenFabricMaps({ seed: 419, stripes: false, spongePores: true, L: 0.81, C: 0.17, H: 92, baseRough: 0.88 });
    registerCustom('mat_fabric_awning_stripe', 'generateWovenFabricMaps(512x512)', awningTriad, { roughness: 0.95, metalness: 0.01, bumpScale: 0.024, side: THREE.DoubleSide });
    registerCustom('mat_fabric_royal_carpet', 'generateWovenFabricMaps(512x512)', velvetTriad, { roughness: 0.92, metalness: 0.03, bumpScale: 0.028 });
    registerCustom('mat_fabric_chef_linen', 'generateWovenFabricMaps(512x512)', chefWhiteTriad, { roughness: 0.90, metalness: 0.01, bumpScale: 0.018 });
    registerCustom('mat_sponge_foam', 'generateWovenFabricMaps(512x512)', spongeTriad, { roughness: 0.96, metalness: 0.01, bumpScale: 0.045 });

    // 5. Metals (512x512 — Copper, Gold, Iron with PMREM reflections)
    const copperTriad = generateBrushedMetalMaps({ seed: 501, L: 0.64, C: 0.15, H: 46, baseRough: 0.26 });
    const goldTriad = generateBrushedMetalMaps({ seed: 507, L: 0.78, C: 0.16, H: 84, baseRough: 0.22 });
    const ironTriad = generateBrushedMetalMaps({ seed: 513, L: 0.32, C: 0.03, H: 250, baseRough: 0.42 });
    registerCustom('mat_metal_copper_pot', 'generateBrushedMetalMaps(512x512)', copperTriad, { roughness: 0.85, metalness: 0.82, bumpScale: 0.018 });
    registerCustom('mat_metal_royal_gold', 'generateBrushedMetalMaps(512x512)', goldTriad, { roughness: 0.78, metalness: 0.88, bumpScale: 0.018 });
    registerCustom('mat_metal_wrought_iron', 'generateBrushedMetalMaps(512x512)', ironTriad, { roughness: 0.88, metalness: 0.74, bumpScale: 0.022 });

    // 6. Glazed Ceramics & Glass Jars (512x512)
    const plateTriad = generateGlazedCeramicMaps({ seed: 601, L: 0.86, C: 0.03, H: 88, baseRough: 0.16 });
    const vaseTriad = generateGlazedCeramicMaps({ seed: 607, L: 0.58, C: 0.15, H: 42, baseRough: 0.34 });
    const glassJarTriad = generateGlazedCeramicMaps({ seed: 613, L: 0.78, C: 0.09, H: 205, baseRough: 0.08 });
    registerCustom('mat_ceramic_plate', 'generateGlazedCeramicMaps(512x512)', plateTriad, { roughness: 0.72, metalness: 0.08, bumpScale: 0.012 });
    registerCustom('mat_ceramic_terracotta_vase', 'generateGlazedCeramicMaps(512x512)', vaseTriad, { roughness: 0.86, metalness: 0.05, bumpScale: 0.02 });
    registerCustom('mat_glass_jar', 'generateGlazedCeramicMaps(512x512)', glassJarTriad, { roughness: 0.35, metalness: 0.18, bumpScale: 0.008, transparent: true, opacity: 0.76 });

    // 7. Liquids, Soap Bubbles & Glossy Sauce Mess (512x512)
    const soupRedTriad = generateLiquidWaterMaps({ seed: 701, L: 0.56, C: 0.21, H: 29, baseRough: 0.12 });
    const soupGoldTriad = generateLiquidWaterMaps({ seed: 705, L: 0.79, C: 0.17, H: 84, baseRough: 0.14 });
    const soupPrismTriad = generateLiquidWaterMaps({ seed: 709, L: 0.70, C: 0.21, H: 315, rainbow: true, baseRough: 0.10 });
    const bubbleTriad = generateLiquidWaterMaps({ seed: 715, L: 0.82, C: 0.12, H: 215, rainbow: true, baseRough: 0.06 });
    registerCustom('mat_liquid_soup_red', 'generateLiquidWaterMaps(512x512)', soupRedTriad, { roughness: 0.45, metalness: 0.15, bumpScale: 0.02 });
    registerCustom('mat_liquid_soup_gold', 'generateLiquidWaterMaps(512x512)', soupGoldTriad, { roughness: 0.48, metalness: 0.14, bumpScale: 0.02 });
    registerCustom('mat_liquid_soup_prism', 'generateLiquidWaterMaps(512x512)', soupPrismTriad, { roughness: 0.38, metalness: 0.22, bumpScale: 0.024, emissiveHex: oklchHex(0.32, 0.14, 315), emissiveIntensity: 0.35 });
    registerCustom('mat_liquid_soap_bubble', 'generateLiquidWaterMaps(512x512)', bubbleTriad, { roughness: 0.25, metalness: 0.30, bumpScale: 0.015, transparent: true, opacity: 0.78 });

    // 8. Animals, Ingredients, Dishes, Flowers & Foliage (512x512 Organic Felt/Food)
    const organicSpecs = [
      ['mat_fur_bear', 801, 0.50, 0.12, 54, true, 0.72],
      ['mat_fur_bear_muzzle', 802, 0.78, 0.08, 74, true, 0.70],
      ['mat_fur_rabbit', 803, 0.86, 0.03, 82, true, 0.68],
      ['mat_fur_rabbit_ear', 804, 0.76, 0.14, 10, true, 0.68],
      ['mat_skin_frog', 805, 0.63, 0.19, 142, false, 0.42],
      ['mat_skin_frog_belly', 806, 0.83, 0.12, 106, false, 0.48],
      ['mat_skin_pig', 807, 0.74, 0.15, 16, false, 0.56],
      ['mat_feather_penguin', 808, 0.30, 0.09, 255, true, 0.54],
      ['mat_beak_orange', 809, 0.68, 0.20, 56, false, 0.38],
      ['mat_fur_lion_gold', 810, 0.72, 0.17, 74, true, 0.66],
      ['mat_mane_lion_rich', 811, 0.45, 0.16, 44, true, 0.74],
      ['mat_eye_dark', 812, 0.18, 0.02, 250, false, 0.18],
      ['mat_food_tomato', 820, 0.56, 0.22, 28, false, 0.28],
      ['mat_food_cheese', 821, 0.80, 0.17, 86, false, 0.46],
      ['mat_food_strawberry', 822, 0.57, 0.23, 14, false, 0.36],
      ['mat_food_chili', 823, 0.51, 0.24, 30, false, 0.24],
      ['mat_food_marshmallow', 824, 0.87, 0.05, 240, false, 0.74],
      ['mat_food_pastry_crust', 825, 0.68, 0.14, 68, false, 0.68],
      ['mat_foliage_green', 830, 0.56, 0.17, 140, false, 0.66],
      ['mat_flower_red', 831, 0.59, 0.22, 18, false, 0.52],
      ['mat_flower_yellow', 832, 0.82, 0.18, 88, false, 0.52],
      ['mat_flower_pink', 833, 0.70, 0.20, 350, false, 0.52],
      ['mat_flower_blue', 834, 0.64, 0.17, 245, false, 0.52],
      ['mat_mess_flour_white', 840, 0.87, 0.02, 88, false, 0.88]
    ];

    organicSpecs.forEach(function (sp) {
      const triad = generateOrganicFeltFoodMaps({
        seed: sp[1],
        L: sp[2],
        C: sp[3],
        H: sp[4],
        fur: sp[5],
        baseRough: sp[6]
      });
      registerCustom(sp[0], 'generateOrganicFeltFoodMaps(512x512)', triad, {
        roughness: 0.92,
        metalness: 0.02,
        bumpScale: sp[5] ? 0.028 : 0.02
      });
    });

    // Rainbow Afro & Rainbow Mushroom & Star Flame special PBR materials
    const rainbowAfroTriad = generateOrganicFeltFoodMaps({ seed: 850, L: 0.72, C: 0.21, H: 320, fur: true, rainbowBands: true, baseRough: 0.68 });
    registerCustom('mat_hair_rainbow_afro', 'generateOrganicFeltFoodMaps(512x512)', rainbowAfroTriad, {
      roughness: 0.88,
      metalness: 0.05,
      bumpScale: 0.035,
      emissiveHex: oklchHex(0.28, 0.12, 320),
      emissiveIntensity: 0.22
    });

    const flameTriad = generateLiquidWaterMaps({ seed: 860, L: 0.72, C: 0.22, H: 52, baseRough: 0.20 });
    registerCustom('mat_vfx_star_flame', 'generateLiquidWaterMaps(512x512)', flameTriad, {
      roughness: 0.40,
      metalness: 0.10,
      bumpScale: 0.02,
      emissiveHex: oklchHex(0.68, 0.21, 46),
      emissiveIntensity: 0.85
    });

    // Pre-register the 6 Picture Card slot & unlocked materials (12 materials)
    ['bear', 'rabbit', 'frog', 'pig', 'penguin', 'lion_king'].forEach(function (sp) {
      createReactionCardMaterial({ registerCustom: registerCustom, has: function (n) { return Boolean(materials[n]); }, get: function (n) { return materials[n]; } }, sp, false);
      createReactionCardMaterial({ registerCustom: registerCustom, has: function (n) { return Boolean(materials[n]); }, get: function (n) { return materials[n]; } }, sp, true);
    });

    return {
      get: function (name) { return materials[name]; },
      has: function (name) { return Boolean(materials[name]); },
      registerCustom: registerCustom,
      getAllMaterials: function () { return materials; },
      getAuditTable: function () { return auditRows.slice(); }
    };
  }

  const TextureModule = Object.freeze({
    oklchRgb: oklchRgb,
    oklchCss: oklchCss,
    oklchHex: oklchHex,
    createMaterialLibrary: createMaterialLibrary,
    createOrderBubbleMaterial: createOrderBubbleMaterial,
    createReactionCardMaterial: createReactionCardMaterial,
    createRoomEnvironmentScene: createRoomEnvironmentScene,
    createContactAOMaterial: createContactAOMaterial,
    createSkyDomeTexture: createSkyDomeTexture
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = TextureModule;
  }
  root.HentekoTextures = TextureModule;
})(typeof window !== 'undefined' ? window : globalThis);
