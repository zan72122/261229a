/**
 * js/textures.js
 * OKLCH Color Engine (Full Dark-to-Highlight Dynamic Range),
 * 10+ Procedural Canvas 2D PBR Texture Triads (map / bumpMap / roughnessMap),
 * MeshPhysicalMaterial & Separated envMapIntensity IBL System,
 * Wordless Speech Bubble & Picture Card Canvas Generators (512x512),
 * RoomEnvironment PMREM IBL Builder, Deep Contact AO Gradient, and Material Registry.
 */
(function (root) {
  'use strict';

  // -------------------------------------------------------------------------
  // 1. OKLCH -> sRGB Gamut-Mapped Color Engine (Full Dark Dynamic Range)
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
    // Unlocks deep crevices, bark fissures, wrought iron & pupils down to L=0.04
    const safeL = Math.max(0.04, Math.min(0.92, L));
    let low = 0;
    let high = Math.max(0, C);
    let rgbLin = oklchToLinearSrgb(safeL, low, hDeg);

    const minGamut = safeL > 0.18 ? 0.006 : 0.0008;
    const full = oklchToLinearSrgb(safeL, high, hDeg);
    if (
      full[0] >= minGamut && full[0] <= 1 &&
      full[1] >= minGamut && full[1] <= 1 &&
      full[2] >= minGamut && full[2] <= 1
    ) {
      rgbLin = full;
    } else {
      for (let i = 0; i < 12; i++) {
        const mid = 0.5 * (low + high);
        const cand = oklchToLinearSrgb(safeL, mid, hDeg);
        if (
          cand[0] >= minGamut && cand[0] <= 1 &&
          cand[1] >= minGamut && cand[1] <= 1 &&
          cand[2] >= minGamut && cand[2] <= 1
        ) {
          low = mid;
          rgbLin = cand;
        } else {
          high = mid;
        }
      }
    }

    const minFloor = safeL > 0.18 ? 0.006 : 0.0012;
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

  // Derive map, bumpMap and roughnessMap canvases (roughnessMap encodes effective roughness 0..255)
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
  // 2. Procedural Material Texture Generators (All 3-Map PBR Triads)
  // -------------------------------------------------------------------------

  // (1) Irregular Voronoi Flagstone Courtyard + Deep Packed Earth Mortar (1024 x 1024)
  //     Completely eliminates the v1 8x8 green/beige checkerboard!
  function generateGroundCourtyardMaps(opts) {
    const size = 1024;
    const rng = makeRng(opts.seed || 101);
    const isRoyal = Boolean(opts.isRoyal);
    return buildTextureTriad(size, opts.repX || 1, opts.repY || 1, function (mCtx, bCtx, rCtx, S) {
      const mImg = mCtx.createImageData(S, S);
      const bImg = bCtx.createImageData(S, S);
      const rImg = rCtx.createImageData(S, S);
      const mData = mImg.data;
      const bData = bImg.data;
      const rData = rImg.data;

      // 32 jittered Voronoi seed sites in [0, 1)^2 with seamless toroidal wrapping
      const siteCount = 32;
      const sites = [];
      const gridX = 6;
      const gridY = 6;
      let idxCounter = 0;
      for (let gy = 0; gy < gridY && idxCounter < siteCount; gy++) {
        for (let gx = 0; gx < gridX && idxCounter < siteCount; gx++) {
          if ((gx === 5 && gy >= 2)) continue;
          const sx = (gx + 0.16 + rng() * 0.68) / gridX;
          const sy = (gy + 0.16 + rng() * 0.68) / gridY;
          const stoneL = isRoyal
            ? (0.54 + rng() * 0.15)
            : (0.44 + rng() * 0.13);
          const stoneC = isRoyal
            ? (0.03 + rng() * 0.03)
            : (0.04 + rng() * 0.032);
          const stoneH = isRoyal
            ? (64 + rng() * 22)
            : (56 + rng() * 24);
          const baseRgb = oklchRgb(stoneL, stoneC, stoneH);
          const bevelRgb = oklchRgb(stoneL - 0.11, stoneC * 0.95, stoneH - 4);
          const hiRgb = oklchRgb(stoneL + 0.06, stoneC * 0.88, stoneH + 3);
          sites.push({
            x: sx,
            y: sy,
            rgb: baseRgb,
            bevelRgb: bevelRgb,
            hiRgb: hiRgb,
            roughBase: isRoyal ? (98 + rng() * 44) : (136 + rng() * 56),
            bumpBase: 185 + rng() * 45,
            phaseA: rng() * 6.28,
            phaseB: rng() * 6.28
          });
          idxCounter++;
        }
      }

      const mortarRgb = isRoyal
        ? oklchRgb(0.30, 0.05, 58)
        : oklchRgb(0.23, 0.05, 56);
      const mossRgb = oklchRgb(0.34, 0.09, 134);

      const step = 2; // Paint at 512x512 blocks into 1024x1024 + fine micro-grain pass for crisp speed & detail
      for (let py = 0; py < S; py += step) {
        const ny = py / S;
        for (let px = 0; px < S; px += step) {
          const nx = px / S;
          // Organic domain warp so stone edges look hand-chiseled rather than straight polygons
          const wx = nx + 0.014 * Math.sin(ny * Math.PI * 10 + 0.7) + 0.007 * Math.cos(nx * Math.PI * 18);
          const wy = ny + 0.014 * Math.cos(nx * Math.PI * 10 + 1.4) + 0.007 * Math.sin(ny * Math.PI * 18);

          let d1 = 999;
          let d2 = 999;
          let d3 = 999;
          let bestSite = sites[0];

          for (let s = 0; s < sites.length; s++) {
            const st = sites[s];
            let dx = wx - st.x;
            let dy = wy - st.y;
            dx -= Math.round(dx);
            dy -= Math.round(dy);
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < d1) {
              d3 = d2;
              d2 = d1;
              d1 = dist;
              bestSite = st;
            } else if (dist < d2) {
              d3 = d2;
              d2 = dist;
            } else if (dist < d3) {
              d3 = dist;
            }
          }

          const edgeDist = d2 - d1;
          const cornerDist = d3 - d1;
          const gapWidth = isRoyal ? 0.012 : 0.0175;
          const bevelWidth = isRoyal ? 0.025 : 0.034;

          const grain = Math.sin(nx * 138 + bestSite.phaseA) * Math.cos(ny * 144 + bestSite.phaseB);
          let rr, gg, bb, bumpV, roughV;

          if (edgeDist < gapWidth) {
            // Deep packed soil joint; subtle dark moss strictly <15% at triple-junction pockets
            const mossNoise = Math.sin(nx * Math.PI * 6 + 1.1) * Math.cos(ny * Math.PI * 6 - 0.8);
            const isMossPocket = !isRoyal && cornerDist < 0.042 && mossNoise > 0.36;
            const mMix = isMossPocket ? Math.min(0.82, (0.042 - cornerDist) * 24) : 0;
            rr = mortarRgb[0] * (1 - mMix) + mossRgb[0] * mMix + grain * 6;
            gg = mortarRgb[1] * (1 - mMix) + mossRgb[1] * mMix + grain * 6;
            bb = mortarRgb[2] * (1 - mMix) + mossRgb[2] * mMix + grain * 5;
            bumpV = 26 + (edgeDist / gapWidth) * 22;
            roughV = 238;
          } else if (edgeDist < bevelWidth) {
            // Chiseled stone chamfer edge
            const t = (edgeDist - gapWidth) / (bevelWidth - gapWidth);
            rr = bestSite.bevelRgb[0] * (1 - t) + bestSite.rgb[0] * t + grain * 7;
            gg = bestSite.bevelRgb[1] * (1 - t) + bestSite.rgb[1] * t + grain * 7;
            bb = bestSite.bevelRgb[2] * (1 - t) + bestSite.rgb[2] * t + grain * 6;
            bumpV = 65 + t * (bestSite.bumpBase - 65);
            roughV = bestSite.roughBase + (1 - t) * 34;
          } else {
            // Worn sandstone / slate surface interior
            const wear = 0.5 + 0.5 * Math.sin(nx * Math.PI * 14 + bestSite.phaseA) * Math.cos(ny * Math.PI * 12 + bestSite.phaseB);
            const hiMix = wear * 0.36;
            rr = bestSite.rgb[0] * (1 - hiMix) + bestSite.hiRgb[0] * hiMix + grain * 8;
            gg = bestSite.rgb[1] * (1 - hiMix) + bestSite.hiRgb[1] * hiMix + grain * 8;
            bb = bestSite.rgb[2] * (1 - hiMix) + bestSite.hiRgb[2] * hiMix + grain * 7;
            bumpV = bestSite.bumpBase + grain * 14 + wear * 10;
            roughV = bestSite.roughBase - wear * 14 + grain * 10;
          }

          const cr = Math.max(0, Math.min(255, Math.round(rr)));
          const cg = Math.max(0, Math.min(255, Math.round(gg)));
          const cb = Math.max(0, Math.min(255, Math.round(bb)));
          const cBump = Math.max(0, Math.min(255, Math.round(bumpV)));
          const cRough = Math.max(0, Math.min(255, Math.round(roughV)));

          for (let oy = 0; oy < step; oy++) {
            for (let ox = 0; ox < step; ox++) {
              const pIdx = ((py + oy) * S + (px + ox)) * 4;
              const micro = ((ox + oy) % 2 === 0) ? 2 : -2;
              mData[pIdx] = Math.max(0, Math.min(255, cr + micro));
              mData[pIdx + 1] = Math.max(0, Math.min(255, cg + micro));
              mData[pIdx + 2] = Math.max(0, Math.min(255, cb + micro));
              mData[pIdx + 3] = 255;

              bData[pIdx] = bData[pIdx + 1] = bData[pIdx + 2] = Math.max(0, Math.min(255, cBump + micro * 2));
              bData[pIdx + 3] = 255;

              rData[pIdx] = rData[pIdx + 1] = rData[pIdx + 2] = cRough;
              rData[pIdx + 3] = 255;
            }
          }
        }
      }

      mCtx.putImageData(mImg, 0, 0);
      bCtx.putImageData(bImg, 0, 0);
      rCtx.putImageData(rImg, 0, 0);

      // Fine mineral sand pores & natural scratches
      for (let i = 0; i < 1600; i++) {
        const px = rng() * S;
        const py = rng() * S;
        const pr = 0.8 + rng() * 2.1;
        const darkPore = rng() > 0.38;
        mCtx.fillStyle = darkPore
          ? oklchCss(0.20, 0.04, 55, 0.28)
          : oklchCss(0.68, 0.04, 72, 0.22);
        mCtx.beginPath();
        mCtx.arc(px, py, pr, 0, Math.PI * 2);
        mCtx.fill();

        bCtx.fillStyle = darkPore ? 'rgba(25,25,25,0.34)' : 'rgba(235,235,235,0.24)';
        bCtx.beginPath();
        bCtx.arc(px, py, pr, 0, Math.PI * 2);
        bCtx.fill();
      }
    });
  }

  // (2) Outer Meadow & Forest Humus Soil Floor (1024 x 1024)
  function generateMeadowSoilMaps(opts) {
    const size = 1024;
    const rng = makeRng(opts.seed || 141);
    return buildTextureTriad(size, opts.repX || 8, opts.repY || 8, function (mCtx, bCtx, rCtx, S) {
      // Rich dark forest humus soil base
      mCtx.fillStyle = oklchCss(0.32, 0.06, 60);
      mCtx.fillRect(0, 0, S, S);
      bCtx.fillStyle = 'rgb(78,78,78)';
      bCtx.fillRect(0, 0, S, S);
      rCtx.fillStyle = 'rgb(242,242,242)';
      rCtx.fillRect(0, 0, S, S);

      // Multi-scale turf & moss patches (seamlessly wrapped across edges)
      for (let i = 0; i < 160; i++) {
        const cx = rng() * S;
        const cy = rng() * S;
        const rad = 44 + rng() * 115;
        const grassL = 0.36 + rng() * 0.10;
        const grassC = 0.09 + rng() * 0.035;
        const grassH = 130 + rng() * 14;
        const isSoilPatch = i % 4 === 0;

        [[-S, 0], [S, 0], [0, -S], [0, S], [0, 0]].forEach(function (wrap) {
          const wx = cx + wrap[0];
          const wy = cy + wrap[1];
          if (wx < -rad || wx > S + rad || wy < -rad || wy > S + rad) return;

          const g = mCtx.createRadialGradient(wx, wy, rad * 0.12, wx, wy, rad);
          if (isSoilPatch) {
            g.addColorStop(0, oklchCss(0.26, 0.055, 54, 0.72));
            g.addColorStop(1, oklchCss(0.30, 0.055, 58, 0.0));
          } else {
            g.addColorStop(0, oklchCss(grassL, grassC, grassH, 0.80));
            g.addColorStop(0.65, oklchCss(grassL - 0.04, grassC * 0.9, grassH + 3, 0.42));
            g.addColorStop(1, oklchCss(grassL - 0.06, grassC * 0.8, grassH, 0.0));
          }
          mCtx.fillStyle = g;
          mCtx.beginPath();
          mCtx.arc(wx, wy, rad, 0, Math.PI * 2);
          mCtx.fill();

          const bg = bCtx.createRadialGradient(wx, wy, rad * 0.1, wx, wy, rad);
          bg.addColorStop(0, isSoilPatch ? 'rgba(42,42,42,0.45)' : 'rgba(175,175,175,0.45)');
          bg.addColorStop(1, 'rgba(110,110,110,0)');
          bCtx.fillStyle = bg;
          bCtx.beginPath();
          bCtx.arc(wx, wy, rad, 0, Math.PI * 2);
          bCtx.fill();
        });
      }

      // Fine grass blades, pine needles, leaf litter & soil granules
      for (let i = 0; i < 2600; i++) {
        const x = rng() * S;
        const y = rng() * S;
        const ang = rng() * Math.PI * 2;
        const len = 5 + rng() * 14;
        const type = rng();
        if (type < 0.62) {
          mCtx.strokeStyle = oklchCss(0.35 + rng() * 0.13, 0.11, 128 + rng() * 18, 0.55);
          bCtx.strokeStyle = 'rgba(205,205,205,0.42)';
        } else if (type < 0.84) {
          // Fallen leaf fragment
          mCtx.strokeStyle = oklchCss(0.38 + rng() * 0.10, 0.09, 52 + rng() * 22, 0.52);
          bCtx.strokeStyle = 'rgba(185,185,185,0.38)';
        } else {
          // Dark twig / humus speck
          mCtx.strokeStyle = oklchCss(0.18 + rng() * 0.06, 0.04, 48, 0.60);
          bCtx.strokeStyle = 'rgba(32,32,32,0.48)';
        }
        mCtx.lineWidth = 1.6 + rng() * 1.8;
        bCtx.lineWidth = mCtx.lineWidth;
        [mCtx, bCtx].forEach(function (ctx) {
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
          ctx.stroke();
        });
      }
    });
  }

  // (3) Deep Vertical Fissured Forest Tree Bark + Lichen/Moss (512 x 512)
  function generateTreeBarkMaps(opts) {
    const size = 512;
    const rng = makeRng(opts.seed || 285);
    return buildTextureTriad(size, opts.repX || 2, opts.repY || 1, function (mCtx, bCtx, rCtx, S) {
      // Deep bark fissure shadow base
      mCtx.fillStyle = oklchCss(0.17, 0.05, 46);
      mCtx.fillRect(0, 0, S, S);
      bCtx.fillStyle = 'rgb(20,20,20)';
      bCtx.fillRect(0, 0, S, S);
      rCtx.fillStyle = 'rgb(245,245,245)';
      rCtx.fillRect(0, 0, S, S);

      // Vertical bark ridges running along Y (v-axis)
      const ridgeCount = 22;
      for (let i = 0; i < ridgeCount; i++) {
        const baseX = (i / ridgeCount) * S;
        const width = (S / ridgeCount) * (0.54 + rng() * 0.34);
        const phase1 = rng() * Math.PI * 2;
        const phase2 = rng() * Math.PI * 2;
        const ridgeL = 0.35 + rng() * 0.10;
        const ridgeH = 50 + rng() * 10;

        for (let pass = 0; pass < 2; pass++) {
          const isCrown = pass === 1;
          const w = isCrown ? width * 0.52 : width;
          mCtx.strokeStyle = isCrown
            ? oklchCss(ridgeL + 0.06, 0.08, ridgeH + 3, 0.92)
            : oklchCss(ridgeL - 0.04, 0.07, ridgeH - 2, 0.95);
          bCtx.strokeStyle = isCrown ? 'rgb(235,235,235)' : 'rgb(142,142,142)';
          rCtx.strokeStyle = isCrown ? 'rgb(228,228,228)' : 'rgb(242,242,242)';

          [mCtx, bCtx, rCtx].forEach(function (ctx) {
            ctx.lineWidth = w;
            ctx.lineCap = 'round';
            ctx.beginPath();
            for (let y = -16; y <= S + 16; y += 16) {
              const t = (y / S) * Math.PI * 2;
              const wx = baseX + Math.sin(t * 2 + phase1) * 7.5 + Math.cos(t * 5 + phase2) * 3.2;
              if (y === -16) ctx.moveTo(wx, y);
              else ctx.lineTo(wx, y);
            }
            ctx.stroke();
          });
        }
      }

      // Sharp dark vertical crevices & bark plate cracks
      for (let c = 0; c < 65; c++) {
        const cx = rng() * S;
        const cy = rng() * S;
        const clen = 40 + rng() * 130;
        const ph = rng() * 6.28;
        mCtx.strokeStyle = oklchCss(0.13, 0.04, 44, 0.85);
        bCtx.strokeStyle = 'rgba(14,14,14,0.92)';
        [mCtx, bCtx].forEach(function (ctx) {
          ctx.lineWidth = 2.0 + rng() * 3.2;
          ctx.beginPath();
          for (let s = 0; s <= 8; s++) {
            const yy = cy + (s / 8) * clen;
            const xx = cx + Math.sin(s * 0.9 + ph) * 5;
            if (s === 0) ctx.moveTo(xx, yy);
            else ctx.lineTo(xx, yy);
          }
          ctx.stroke();
        });
      }

      // Bark knots & subtle mossy lichen patches
      for (let k = 0; k < 5; k++) {
        const kx = 40 + rng() * (S - 80);
        const ky = 40 + rng() * (S - 80);
        for (let r = 20; r >= 4; r -= 4) {
          mCtx.strokeStyle = oklchCss(0.20 + (r / 20) * 0.14, 0.06, 48, 0.72);
          mCtx.lineWidth = 2.4;
          mCtx.beginPath();
          mCtx.ellipse(kx, ky, r * 0.75, r * 1.35, 0, 0, Math.PI * 2);
          mCtx.stroke();

          bCtx.strokeStyle = r < 10 ? 'rgb(28,28,28)' : 'rgb(195,195,195)';
          bCtx.lineWidth = 2.4;
          bCtx.beginPath();
          bCtx.ellipse(kx, ky, r * 0.75, r * 1.35, 0, 0, Math.PI * 2);
          bCtx.stroke();
        }
      }

      for (let m = 0; m < 14; m++) {
        const mx = rng() * S;
        const my = rng() * S;
        const mr = 10 + rng() * 24;
        const mg = mCtx.createRadialGradient(mx, my, 2, mx, my, mr);
        mg.addColorStop(0, oklchCss(0.42, 0.085, 128, 0.62));
        mg.addColorStop(1, oklchCss(0.36, 0.07, 128, 0.0));
        mCtx.fillStyle = mg;
        mCtx.beginPath();
        mCtx.arc(mx, my, mr, 0, Math.PI * 2);
        mCtx.fill();
      }
    });
  }

  // (4) Full-Resolution Single/Multi-Plank Wood Grain with Pores, Rays & Knots (512 x 512)
  function generateWoodGrainMaps(opts) {
    const size = 512;
    const rng = makeRng(opts.seed || 202);
    return buildTextureTriad(size, opts.repX || 1, opts.repY || 1, function (mCtx, bCtx, rCtx, S) {
      const planks = opts.planks !== undefined ? opts.planks : 1;
      const plankH = S / planks;
      const baseRough = opts.baseRough !== undefined ? opts.baseRough : 0.54;
      const waveFreq = opts.waveFreq || 2; // integer cycles for seamless U wrap
      const waveAmp = opts.waveAmp !== undefined ? opts.waveAmp : 7.5;
      const fiberCount = planks === 1 ? 110 : 46;

      for (let p = 0; p < planks; p++) {
        const y0 = p * plankH;
        const pL = (opts.L || 0.54) + (planks > 1 ? (rng() - 0.5) * 0.06 : 0);
        const pC = opts.C || 0.11;
        const pH = (opts.H || 58) + (planks > 1 ? (rng() - 0.5) * 6 : 0);

        // Subtle cross-plank cathedral heartwood gradient
        const bgGrad = mCtx.createLinearGradient(0, y0, 0, y0 + plankH);
        bgGrad.addColorStop(0.0, oklchCss(pL - 0.035, pC * 0.96, pH - 2));
        bgGrad.addColorStop(0.38, oklchCss(pL + 0.025, pC, pH + 1));
        bgGrad.addColorStop(0.72, oklchCss(pL - 0.015, pC * 1.04, pH));
        bgGrad.addColorStop(1.0, oklchCss(pL - 0.04, pC * 0.95, pH - 2));
        mCtx.fillStyle = bgGrad;
        mCtx.fillRect(0, y0, S, plankH);

        bCtx.fillStyle = 'rgb(166,166,166)';
        bCtx.fillRect(0, y0, S, plankH);

        const rVal = Math.max(25, Math.min(248, Math.round(baseRough * 255)));
        rCtx.fillStyle = 'rgb(' + rVal + ',' + rVal + ',' + rVal + ')';
        rCtx.fillRect(0, y0, S, plankH);

        const knotCount = opts.knotCount !== undefined ? opts.knotCount : 1;
        const knots = [];
        for (let k = 0; k < knotCount; k++) {
          knots.push({
            x: 70 + rng() * (S - 140),
            y: y0 + plankH * (0.22 + rng() * 0.56),
            rx: 18 + rng() * 18,
            ry: 8 + rng() * 9
          });
        }

        // Continuous wood earlywood/latewood fibers flowing smoothly around knots
        for (let f = 0; f < fiberCount; f++) {
          const fy = y0 + ((f + 0.5) / fiberCount) * plankH;
          const dark = f % 2 === 0;
          const deltaL = dark ? -(0.045 + rng() * 0.05) : (0.03 + rng() * 0.035);
          mCtx.strokeStyle = oklchCss(pL + deltaL, pC * (dark ? 1.08 : 0.92), pH + (dark ? -2 : 2), 0.48);
          const lw = 1.1 + rng() * 2.1;
          mCtx.lineWidth = lw;
          bCtx.strokeStyle = dark ? 'rgba(88,88,88,0.44)' : 'rgba(222,222,222,0.36)';
          bCtx.lineWidth = lw;
          const rHigh = Math.min(252, rVal + 24);
          const rLow = Math.max(20, rVal - 20);
          rCtx.strokeStyle = dark
            ? 'rgba(' + rHigh + ',' + rHigh + ',' + rHigh + ',0.38)'
            : 'rgba(' + rLow + ',' + rLow + ',' + rLow + ',0.38)';
          rCtx.lineWidth = lw;

          const phase = rng() * Math.PI * 2;
          const amp = waveAmp * (0.55 + rng() * 0.75);

          [mCtx, bCtx, rCtx].forEach(function (ctx) {
            ctx.beginPath();
            for (let x = 0; x <= S; x += 16) {
              const u = (x / S) * Math.PI * 2;
              let wy = fy + Math.sin(u * waveFreq + phase) * amp + Math.cos(u * (waveFreq * 2) + phase * 0.6) * (amp * 0.28);
              for (let ki = 0; ki < knots.length; ki++) {
                const kn = knots[ki];
                const dx = x - kn.x;
                const dy = wy - kn.y;
                const dist2 = (dx * dx) / (kn.rx * kn.rx * 3.2) + (dy * dy) / (kn.ry * kn.ry * 4.5);
                if (dist2 < 1.8) {
                  const push = Math.exp(-dist2 * 1.4) * kn.ry * 1.25 * (dy >= 0 ? 1 : -1);
                  wy += push;
                }
              }
              if (x === 0) ctx.moveTo(x, wy);
              else ctx.lineTo(x, wy);
            }
            ctx.stroke();
          });
        }

        // Fine oak/pine vessel pores
        const poreCount = opts.pores || 260;
        for (let vp = 0; vp < poreCount; vp++) {
          const px = rng() * S;
          const py = y0 + rng() * plankH;
          const plen = 4 + rng() * 14;
          mCtx.fillStyle = oklchCss(Math.max(0.08, pL - 0.14), pC * 0.85, pH - 4, 0.32);
          mCtx.fillRect(px, py, plen, 1.3);
          bCtx.fillStyle = 'rgba(42,42,42,0.36)';
          bCtx.fillRect(px, py, plen, 1.3);
        }

        // Knot cores
        knots.forEach(function (kn) {
          for (let kr = 1.0; kr >= 0.2; kr -= 0.22) {
            mCtx.strokeStyle = oklchCss(Math.max(0.10, pL - 0.18 + kr * 0.05), pC, pH - 6, 0.68);
            mCtx.lineWidth = 2.2;
            mCtx.beginPath();
            mCtx.ellipse(kn.x, kn.y, kn.rx * kr, kn.ry * kr, 0, 0, Math.PI * 2);
            mCtx.stroke();

            bCtx.strokeStyle = kr < 0.45 ? 'rgba(38,38,38,0.65)' : 'rgba(115,115,115,0.45)';
            bCtx.lineWidth = 2.0;
            bCtx.beginPath();
            bCtx.ellipse(kn.x, kn.y, kn.rx * kr, kn.ry * kr, 0, 0, Math.PI * 2);
            bCtx.stroke();
          }
        });

        if (planks > 1) {
          mCtx.fillStyle = oklchCss(Math.max(0.08, pL - 0.24), pC * 0.8, pH);
          mCtx.fillRect(0, y0, S, 3);
          bCtx.fillStyle = 'rgb(28,28,28)';
          bCtx.fillRect(0, y0, S, 4);
          rCtx.fillStyle = 'rgb(240,240,240)';
          rCtx.fillRect(0, y0, S, 4);
        }
      }
    });
  }

  // (5) Brick & Castle Masonry (512 x 512)
  function generateBrickMasonryMaps(opts) {
    const size = 512;
    const rng = makeRng(opts.seed || 303);
    return buildTextureTriad(size, opts.repX || 2, opts.repY || 2, function (mCtx, bCtx, rCtx, S) {
      mCtx.fillStyle = oklchCss(opts.mortarL || 0.64, 0.03, 75);
      mCtx.fillRect(0, 0, S, S);
      bCtx.fillStyle = 'rgb(44,44,44)';
      bCtx.fillRect(0, 0, S, S);
      rCtx.fillStyle = 'rgb(236,236,236)';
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

          const lJit = (rng() - 0.5) * 0.11;
          const hJit = (rng() - 0.5) * 10;
          const bL = (opts.L || 0.50) + lJit;
          mCtx.fillStyle = oklchCss(bL, opts.C || 0.14, (opts.H || 38) + hJit);
          mCtx.fillRect(bx, by, w, h);

          // Top highlight & bottom shadow bevel on each brick
          mCtx.fillStyle = oklchCss(bL + 0.06, (opts.C || 0.14) * 0.9, (opts.H || 38) + hJit, 0.5);
          mCtx.fillRect(bx, by, w, 3);
          mCtx.fillStyle = oklchCss(Math.max(0.10, bL - 0.10), opts.C || 0.14, (opts.H || 38) + hJit, 0.55);
          mCtx.fillRect(bx, by + h - 3, w, 3);

          const bv = Math.round(178 + rng() * 52);
          bCtx.fillStyle = 'rgb(' + bv + ',' + bv + ',' + bv + ')';
          bCtx.fillRect(bx, by, w, h);

          const rv = Math.max(40, Math.min(248, Math.round((opts.baseRough || 0.78) * 255 + (rng() - 0.5) * 32)));
          rCtx.fillStyle = 'rgb(' + rv + ',' + rv + ',' + rv + ')';
          rCtx.fillRect(bx, by, w, h);
        }
      }

      for (let i = 0; i < 950; i++) {
        const x = rng() * S;
        const y = rng() * S;
        const rad = 1 + rng() * 2.4;
        mCtx.fillStyle = oklchCss(Math.max(0.10, (opts.L || 0.50) - 0.14), opts.C || 0.10, opts.H || 38, 0.28);
        mCtx.fillRect(x, y, rad, rad);
        bCtx.fillStyle = 'rgba(28,28,28,0.36)';
        bCtx.fillRect(x, y, rad, rad);
      }
    });
  }

  // (6) Woven Linen / Striped Awning / Coarse Burlap / Sponge Cellular Cloth (512 x 512)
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
            : oklchCss(opts.L || 0.57, opts.C || 0.20, opts.H || 28);
          mCtx.fillRect(i * sw, 0, sw + 1, S);
        }
      } else {
        mCtx.fillStyle = oklchCss(opts.L || 0.50, opts.C || 0.19, opts.H || 22);
        mCtx.fillRect(0, 0, S, S);
      }

      bCtx.fillStyle = 'rgb(138,138,138)';
      bCtx.fillRect(0, 0, S, S);
      const baseR = Math.max(40, Math.min(250, Math.round((opts.baseRough || 0.86) * 255)));
      rCtx.fillStyle = 'rgb(' + baseR + ',' + baseR + ',' + baseR + ')';
      rCtx.fillRect(0, 0, S, S);

      // Cross-weave threads (coarse jute weave when opts.burlap is true)
      const step = opts.burlap ? 12 : 8;
      const threadW = opts.burlap ? 5 : 3;
      const alphaW = opts.burlap ? 0.14 : 0.075;
      for (let i = 0; i < S; i += step) {
        mCtx.fillStyle = 'rgba(255,246,225,' + alphaW + ')';
        mCtx.fillRect(i, 0, threadW, S);
        mCtx.fillStyle = 'rgba(18,10,4,' + (alphaW * 1.25) + ')';
        mCtx.fillRect(0, i, S, threadW);

        bCtx.fillStyle = 'rgba(232,232,232,0.36)';
        bCtx.fillRect(i, 0, threadW, S);
        bCtx.fillStyle = 'rgba(52,52,52,0.38)';
        bCtx.fillRect(0, i, S, threadW);
      }

      if (opts.burlap) {
        for (let f = 0; f < 420; f++) {
          const fx = rng() * S;
          const fy = rng() * S;
          mCtx.fillStyle = oklchCss((opts.L || 0.32) + (rng() - 0.5) * 0.14, opts.C || 0.07, opts.H || 66, 0.38);
          mCtx.fillRect(fx, fy, 3 + rng() * 10, 2);
        }
      }

      if (opts.spongePores) {
        for (let p = 0; p < 240; p++) {
          const px = rng() * S;
          const py = rng() * S;
          const pr = 3 + rng() * 8;
          mCtx.fillStyle = oklchCss((opts.L || 0.80) - 0.18, opts.C || 0.16, opts.H || 88, 0.48);
          mCtx.beginPath();
          mCtx.arc(px, py, pr, 0, Math.PI * 2);
          mCtx.fill();
          bCtx.fillStyle = 'rgb(44,44,44)';
          bCtx.beginPath();
          bCtx.arc(px, py, pr, 0, Math.PI * 2);
          bCtx.fill();
        }
      }
    });
  }

  // (7) Hammered Copper (with fire-darkened base soot) / Royal Gold / Wrought Iron (512 x 512)
  function generateBrushedMetalMaps(opts) {
    const size = 512;
    const rng = makeRng(opts.seed || 505);
    return buildTextureTriad(size, 1, 1, function (mCtx, bCtx, rCtx, S) {
      // Note: LatheGeometry maps V=0 at bottom of pot and V=1 at top rim (canvas y=S is bottom V=0)
      const grad = mCtx.createLinearGradient(0, 0, 0, S);
      const baseL = opts.L || 0.64;
      const baseC = opts.C || 0.15;
      const baseH = opts.H || 46;
      grad.addColorStop(0.0, oklchCss(baseL + 0.06, baseC * 0.95, baseH + 3));
      grad.addColorStop(0.58, oklchCss(baseL, baseC, baseH));
      if (opts.sootBottom) {
        grad.addColorStop(0.84, oklchCss(baseL - 0.16, baseC * 0.85, baseH - 8));
        grad.addColorStop(1.0, oklchCss(0.20, 0.05, 36));
      } else {
        grad.addColorStop(1.0, oklchCss(baseL - 0.07, baseC * 0.92, baseH - 4));
      }
      mCtx.fillStyle = grad;
      mCtx.fillRect(0, 0, S, S);

      bCtx.fillStyle = 'rgb(148,148,148)';
      bCtx.fillRect(0, 0, S, S);

      // Roughness map directly encodes effective roughness (0.18..0.55 on hammered copper)
      const rGrad = rCtx.createLinearGradient(0, 0, 0, S);
      const rTop = Math.round((opts.roughMin !== undefined ? opts.roughMin : 0.20) * 255);
      const rMid = Math.round((opts.baseRough !== undefined ? opts.baseRough : 0.26) * 255);
      const rBot = Math.round((opts.sootBottom ? 0.54 : (opts.baseRough || 0.28) + 0.05) * 255);
      rGrad.addColorStop(0.0, 'rgb(' + rTop + ',' + rTop + ',' + rTop + ')');
      rGrad.addColorStop(0.65, 'rgb(' + rMid + ',' + rMid + ',' + rMid + ')');
      rGrad.addColorStop(1.0, 'rgb(' + rBot + ',' + rBot + ',' + rBot + ')');
      rCtx.fillStyle = rGrad;
      rCtx.fillRect(0, 0, S, S);

      // Anisotropic spun-metal lathe lines
      for (let y = 0; y < S; y += 3) {
        const alpha = 0.035 + rng() * 0.075;
        const light = rng() > 0.5;
        mCtx.fillStyle = light ? 'rgba(255,246,232,' + alpha + ')' : 'rgba(24,14,8,' + alpha + ')';
        mCtx.fillRect(0, y, S, 1.4);
        bCtx.fillStyle = light ? 'rgba(205,205,205,0.24)' : 'rgba(92,92,92,0.24)';
        bCtx.fillRect(0, y, S, 1.4);
      }

      // Artisanal hand-hammered dimples (peened copper facets)
      const dimpleCount = opts.hammered ? 240 : 95;
      for (let d = 0; d < dimpleCount; d++) {
        const dx = rng() * S;
        const dy = rng() * S;
        const dr = opts.hammered ? (10 + rng() * 16) : (7 + rng() * 12);
        const bg = bCtx.createRadialGradient(dx - 3, dy - 3, 1, dx, dy, dr);
        bg.addColorStop(0, 'rgba(235,235,235,0.38)');
        bg.addColorStop(0.75, 'rgba(92,92,92,0.25)');
        bg.addColorStop(1, 'rgba(148,148,148,0)');
        bCtx.fillStyle = bg;
        bCtx.beginPath();
        bCtx.arc(dx, dy, dr, 0, Math.PI * 2);
        bCtx.fill();

        if (opts.hammered) {
          mCtx.strokeStyle = 'rgba(255,238,215,0.09)';
          mCtx.lineWidth = 1.4;
          mCtx.beginPath();
          mCtx.arc(dx, dy, dr * 0.78, -0.8, 1.4);
          mCtx.stroke();
        }
      }
    });
  }

  // (8) Glazed Ceramic Porcelain (with Cobalt Rim Line), Terracotta & Clear Glass (512 x 512)
  function generateGlazedCeramicMaps(opts) {
    const size = 512;
    const rng = makeRng(opts.seed || 606);
    return buildTextureTriad(size, 1, 1, function (mCtx, bCtx, rCtx, S) {
      const cx = S * 0.5;
      const cy = S * 0.5;
      const baseL = opts.L || 0.84;
      const baseC = opts.C !== undefined ? opts.C : 0.03;
      const baseH = opts.H || 86;

      const g = mCtx.createRadialGradient(cx, cy, 16, cx, cy, S * 0.55);
      g.addColorStop(0, oklchCss(Math.min(0.91, baseL + 0.03), baseC, baseH));
      g.addColorStop(0.80, oklchCss(baseL, baseC + 0.01, baseH));
      g.addColorStop(1, oklchCss(baseL - 0.07, baseC + 0.03, baseH - 8));
      mCtx.fillStyle = g;
      mCtx.fillRect(0, 0, S, S);

      bCtx.fillStyle = 'rgb(158,158,158)';
      bCtx.fillRect(0, 0, S, S);
      const rv = Math.max(12, Math.min(245, Math.round((opts.baseRough !== undefined ? opts.baseRough : 0.14) * 255)));
      rCtx.fillStyle = 'rgb(' + rv + ',' + rv + ',' + rv + ')';
      rCtx.fillRect(0, 0, S, S);

      // Subtle hand-painted indigo/cobalt rim bands on porcelain plate (Lathe V near rim)
      if (opts.blueRimBand) {
        mCtx.fillStyle = oklchCss(0.42, 0.13, 252, 0.78);
        mCtx.fillRect(0, S * 0.24, S, 9);
        mCtx.fillStyle = oklchCss(0.50, 0.11, 250, 0.55);
        mCtx.fillRect(0, S * 0.29, S, 4);
      }

      // Potter's wheel throwing rings
      if (!opts.isGlass) {
        for (let rad = 26; rad < S * 0.5; rad += 16) {
          mCtx.strokeStyle = oklchCss(baseL - 0.05, baseC + 0.02, baseH - 4, 0.20);
          mCtx.lineWidth = 1.8;
          mCtx.beginPath();
          mCtx.arc(cx, cy, rad, 0, Math.PI * 2);
          mCtx.stroke();

          bCtx.strokeStyle = 'rgba(198,198,198,0.25)';
          bCtx.lineWidth = 1.8;
          bCtx.beginPath();
          bCtx.arc(cx, cy, rad, 0, Math.PI * 2);
          bCtx.stroke();
        }

        const specks = opts.terracotta ? 420 : 180;
        for (let i = 0; i < specks; i++) {
          const sx = rng() * S;
          const sy = rng() * S;
          mCtx.fillStyle = oklchCss(baseL - 0.18, 0.05, 62, 0.18);
          mCtx.fillRect(sx, sy, 2, 2);
        }
      }
    });
  }

  // (9) Swirling Simmering Soup / Glossy Liquid / Thin-Film Soap Bubble (512 x 512)
  function generateLiquidWaterMaps(opts) {
    const size = 512;
    const rng = makeRng(opts.seed || 707);
    return buildTextureTriad(size, 1, 1, function (mCtx, bCtx, rCtx, S) {
      mCtx.fillStyle = oklchCss(opts.L || 0.60, opts.C || 0.19, opts.H || 35);
      mCtx.fillRect(0, 0, S, S);
      bCtx.fillStyle = 'rgb(128,128,128)';
      bCtx.fillRect(0, 0, S, S);
      const rv = Math.max(10, Math.min(240, Math.round((opts.baseRough !== undefined ? opts.baseRough : 0.12) * 255)));
      rCtx.fillStyle = 'rgb(' + rv + ',' + rv + ',' + rv + ')';
      rCtx.fillRect(0, 0, S, S);

      for (let i = 0; i < 68; i++) {
        const rx = rng() * S;
        const ry = rng() * S;
        const rr = 14 + rng() * 52;
        const hueShift = opts.rainbow ? rng() * 360 : (opts.H || 35) + (rng() - 0.5) * 26;
        const wg = mCtx.createRadialGradient(rx, ry, 2, rx, ry, rr);
        wg.addColorStop(0, oklchCss(Math.min(0.89, (opts.L || 0.60) + 0.17), opts.C || 0.16, hueShift, 0.50));
        wg.addColorStop(0.7, oklchCss((opts.L || 0.60) + 0.05, opts.C || 0.18, hueShift, 0.22));
        wg.addColorStop(1, oklchCss(opts.L || 0.60, opts.C || 0.18, hueShift, 0));
        mCtx.fillStyle = wg;
        mCtx.beginPath();
        mCtx.arc(rx, ry, rr, 0, Math.PI * 2);
        mCtx.fill();

        bCtx.strokeStyle = 'rgba(232,232,232,0.40)';
        bCtx.lineWidth = 2.6;
        bCtx.beginPath();
        bCtx.arc(rx, ry, rr * 0.72, 0, Math.PI * 2);
        bCtx.stroke();
      }
    });
  }

  // (10) Material-Specific Organic Surfaces: Fur, Glossy Fruit Peel, Seeded Berry,
  //      Waxy Cheese, Powdery Marshmallow, Amphibian Skin, Foliage (512 x 512)
  function generateOrganicFeltFoodMaps(opts) {
    const size = 512;
    const rng = makeRng(opts.seed || 808);
    return buildTextureTriad(size, opts.repX || 1, opts.repY || 1, function (mCtx, bCtx, rCtx, S) {
      const baseL = opts.L !== undefined ? opts.L : 0.64;
      const baseC = opts.C !== undefined ? opts.C : 0.16;
      const baseH = opts.H !== undefined ? opts.H : 52;
      const baseRough = opts.baseRough !== undefined ? opts.baseRough : 0.72;

      mCtx.fillStyle = oklchCss(baseL, baseC, baseH);
      mCtx.fillRect(0, 0, S, S);
      bCtx.fillStyle = 'rgb(140,140,140)';
      bCtx.fillRect(0, 0, S, S);
      const rv = Math.max(10, Math.min(252, Math.round(baseRough * 255)));
      rCtx.fillStyle = 'rgb(' + rv + ',' + rv + ',' + rv + ')';
      rCtx.fillRect(0, 0, S, S);

      if (opts.rainbowBands) {
        const hues = [22, 68, 136, 205, 278, 334];
        const bandH = S / hues.length;
        for (let b = 0; b < hues.length; b++) {
          mCtx.fillStyle = oklchCss(0.68, 0.21, hues[b]);
          mCtx.fillRect(0, b * bandH, S, bandH + 2);
        }
      }

      if (opts.strawberrySeeds) {
        // Sunken golden achene seeds in staggered rows + glossy berry flesh between them
        const rows = 11;
        const cols = 12;
        for (let ry = 0; ry < rows; ry++) {
          for (let cx = 0; cx < cols; cx++) {
            const sx = ((cx + (ry % 2) * 0.5 + (rng() - 0.5) * 0.18) / cols) * S;
            const sy = ((ry + 0.5 + (rng() - 0.5) * 0.18) / rows) * S;
            // Dimple pit shadow
            const pg = mCtx.createRadialGradient(sx, sy, 2, sx, sy, 14);
            pg.addColorStop(0, oklchCss(baseL - 0.14, baseC, baseH - 4, 0.72));
            pg.addColorStop(1, oklchCss(baseL, baseC, baseH, 0.0));
            mCtx.fillStyle = pg;
            mCtx.beginPath();
            mCtx.arc(sx, sy, 14, 0, Math.PI * 2);
            mCtx.fill();

            const bg = bCtx.createRadialGradient(sx, sy, 2, sx, sy, 14);
            bg.addColorStop(0, 'rgb(38,38,38)');
            bg.addColorStop(0.75, 'rgb(95,95,95)');
            bg.addColorStop(1, 'rgba(140,140,140,0)');
            bCtx.fillStyle = bg;
            bCtx.beginPath();
            bCtx.arc(sx, sy, 14, 0, Math.PI * 2);
            bCtx.fill();

            // Golden seed pip inside dimple
            mCtx.fillStyle = oklchCss(0.83, 0.15, 88);
            mCtx.beginPath();
            mCtx.ellipse(sx, sy, 3.6, 5.6, (rng() - 0.5) * 0.35, 0, Math.PI * 2);
            mCtx.fill();

            bCtx.fillStyle = 'rgb(225,225,225)';
            bCtx.beginPath();
            bCtx.ellipse(sx, sy, 3.0, 4.8, 0, 0, Math.PI * 2);
            bCtx.fill();
          }
        }
        return;
      }

      if (opts.frogSkin) {
        // Moist dappled amphibian skin with darker olive spots
        for (let i = 0; i < 42; i++) {
          const fx = rng() * S;
          const fy = rng() * S;
          const fr = 10 + rng() * 26;
          const fg = mCtx.createRadialGradient(fx, fy, 2, fx, fy, fr);
          fg.addColorStop(0, oklchCss(baseL - 0.16, baseC * 0.92, baseH + 6, 0.72));
          fg.addColorStop(1, oklchCss(baseL, baseC, baseH, 0));
          mCtx.fillStyle = fg;
          mCtx.beginPath();
          mCtx.arc(fx, fy, fr, 0, Math.PI * 2);
          mCtx.fill();

          bCtx.fillStyle = 'rgba(182,182,182,0.28)';
          bCtx.beginPath();
          bCtx.arc(fx, fy, fr * 0.65, 0, Math.PI * 2);
          bCtx.fill();
        }
        return;
      }

      if (opts.marshmallowSwirl) {
        // Pastel pink/vanilla spiral ribbons + powdery cornstarch matte dust
        for (let s = 0; s < 4; s++) {
          const x0 = (s / 4) * S;
          mCtx.fillStyle = s % 2 === 0
            ? oklchCss(0.86, 0.08, 355, 0.42)
            : oklchCss(0.89, 0.05, 92, 0.36);
          mCtx.beginPath();
          mCtx.moveTo(x0, 0);
          mCtx.lineTo(x0 + S * 0.13, 0);
          mCtx.lineTo(x0 + S * 0.25, S);
          mCtx.lineTo(x0 + S * 0.12, S);
          mCtx.closePath();
          mCtx.fill();
        }
        for (let p = 0; p < 750; p++) {
          const px = rng() * S;
          const py = rng() * S;
          const pr = 1.2 + rng() * 2.6;
          mCtx.fillStyle = 'rgba(255,253,250,0.34)';
          mCtx.fillRect(px, py, pr, pr);
          bCtx.fillStyle = (p % 2 === 0) ? 'rgba(195,195,195,0.35)' : 'rgba(105,105,105,0.35)';
          bCtx.fillRect(px, py, pr, pr);
        }
        return;
      }

      if (opts.glossyPeel) {
        // Subtle natural fruit-skin mottling & smooth tension for tomato/chili
        for (let i = 0; i < 90; i++) {
          const gx = rng() * S;
          const gy = rng() * S;
          const gr = 14 + rng() * 36;
          const gg = mCtx.createRadialGradient(gx, gy, 2, gx, gy, gr);
          const hi = i % 2 === 0;
          gg.addColorStop(0, oklchCss(baseL + (hi ? 0.045 : -0.045), baseC, baseH + (hi ? 3 : -3), 0.26));
          gg.addColorStop(1, oklchCss(baseL, baseC, baseH, 0));
          mCtx.fillStyle = gg;
          mCtx.beginPath();
          mCtx.arc(gx, gy, gr, 0, Math.PI * 2);
          mCtx.fill();
        }
        return;
      }

      if (opts.cheeseRind) {
        // Aged cheese subtle wax pores & tiny eyes
        for (let i = 0; i < 55; i++) {
          const cx = rng() * S;
          const cy = rng() * S;
          const cr = 4 + rng() * 14;
          mCtx.fillStyle = oklchCss(baseL - 0.10, baseC * 1.05, baseH - 5, 0.42);
          mCtx.beginPath();
          mCtx.arc(cx, cy, cr, 0, Math.PI * 2);
          mCtx.fill();
          bCtx.fillStyle = 'rgba(68,68,68,0.45)';
          bCtx.beginPath();
          bCtx.arc(cx, cy, cr, 0, Math.PI * 2);
          bCtx.fill();
        }
        return;
      }

      if (opts.eyeIris) {
        // Deep glossy pupil & subtle warm iris sheen
        const g = mCtx.createRadialGradient(S * 0.5, S * 0.5, 16, S * 0.5, S * 0.5, S * 0.5);
        g.addColorStop(0, oklchCss(0.045, 0.01, 250));
        g.addColorStop(0.7, oklchCss(0.075, 0.025, 48));
        g.addColorStop(1, oklchCss(0.055, 0.015, 250));
        mCtx.fillStyle = g;
        mCtx.fillRect(0, 0, S, S);
        return;
      }

      // Directional plush animal fur strands / leaf veins / organic tufts
      const strokeCount = opts.fur ? 1600 : 340;
      for (let i = 0; i < strokeCount; i++) {
        const x = rng() * S;
        const y = rng() * S;
        const ang = (rng() - 0.5) * 0.42 + Math.PI * 0.5;
        const len = opts.fur ? (7 + rng() * 12) : (4 + rng() * 8);
        const bright = rng() > 0.48;
        const hue = opts.rainbowBands ? rng() * 360 : baseH + (rng() - 0.5) * 8;

        mCtx.strokeStyle = oklchCss(
          Math.max(0.06, Math.min(0.90, baseL + (bright ? 0.048 : -0.052))),
          baseC,
          hue,
          opts.fur ? 0.34 : 0.40
        );
        mCtx.lineWidth = opts.fur ? (1.0 + rng() * 1.1) : 3.0;
        mCtx.lineCap = 'round';
        mCtx.beginPath();
        mCtx.moveTo(x, y);
        mCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
        mCtx.stroke();

        bCtx.strokeStyle = bright ? 'rgba(186,186,186,0.28)' : 'rgba(104,104,104,0.28)';
        bCtx.lineWidth = mCtx.lineWidth;
        bCtx.lineCap = 'round';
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
      ctx.fillStyle = oklchCss(0.54, 0.22, 28);
      ctx.beginPath();
      ctx.arc(0, 4, r * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = oklchCss(0.76, 0.12, 35, 0.55);
      ctx.beginPath();
      ctx.arc(-r * 0.26, -r * 0.16, r * 0.20, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = oklchCss(0.55, 0.17, 142);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 - Math.PI * 0.5;
        ctx.beginPath();
        ctx.ellipse(Math.cos(a) * r * 0.26, -r * 0.58 + Math.sin(a) * r * 0.14, r * 0.26, r * 0.11, a, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (id === 'cheese') {
      ctx.fillStyle = oklchCss(0.79, 0.17, 85);
      ctx.beginPath();
      ctx.moveTo(-r * 0.78, r * 0.52);
      ctx.lineTo(r * 0.78, r * 0.52);
      ctx.lineTo(r * 0.55, -r * 0.52);
      ctx.lineTo(-r * 0.68, -r * 0.15);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = oklchCss(0.62, 0.16, 76);
      [[-0.22, 0.18, 0.16], [0.26, 0.20, 0.14], [0.12, -0.14, 0.12]].forEach(function (h) {
        ctx.beginPath();
        ctx.arc(h[0] * r, h[1] * r, h[2] * r, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (id === 'strawberry') {
      ctx.fillStyle = oklchCss(0.54, 0.23, 14);
      ctx.beginPath();
      ctx.moveTo(0, r * 0.80);
      ctx.bezierCurveTo(r * 0.85, r * 0.25, r * 0.75, -r * 0.55, 0, -r * 0.45);
      ctx.bezierCurveTo(-r * 0.75, -r * 0.55, -r * 0.85, r * 0.25, 0, r * 0.80);
      ctx.fill();
      ctx.fillStyle = oklchCss(0.85, 0.14, 92);
      [[-0.25, -0.05], [0.24, -0.05], [0, 0.22], [-0.18, 0.36], [0.18, 0.36]].forEach(function (pt) {
        ctx.beginPath();
        ctx.arc(pt[0] * r, pt[1] * r, r * 0.065, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.fillStyle = oklchCss(0.55, 0.17, 142);
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.54, r * 0.46, r * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (id === 'chili') {
      ctx.strokeStyle = oklchCss(0.50, 0.24, 30);
      ctx.lineWidth = r * 0.36;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-r * 0.48, -r * 0.35);
      ctx.quadraticCurveTo(0, r * 0.55, r * 0.62, r * 0.22);
      ctx.stroke();
    } else if (id === 'marshmallow') {
      ctx.fillStyle = oklchCss(0.88, 0.05, 245);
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
      ctx.fillStyle = oklchCss(0.60, 0.15, 48);
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(-r * 0.68, -r * 0.24, r * 1.36, r * 0.88, 18) : ctx.fillRect(-r * 0.68, -r * 0.24, r * 1.36, r * 0.88);
      ctx.fill();
      ctx.strokeStyle = oklchCss(0.42, 0.12, 45);
      ctx.lineWidth = r * 0.13;
      ctx.beginPath();
      ctx.arc(-r * 0.72, r * 0.10, r * 0.18, Math.PI * 0.5, Math.PI * 1.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(r * 0.72, r * 0.10, r * 0.18, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.stroke();
      ctx.strokeStyle = oklchCss(0.72, 0.08, 230);
      ctx.lineWidth = r * 0.10;
      ctx.lineCap = 'round';
      [-0.30, 0.0, 0.30].forEach(function (ox) {
        ctx.beginPath();
        ctx.moveTo(ox * r, -r * 0.36);
        ctx.quadraticCurveTo((ox - 0.14) * r, -r * 0.56, (ox + 0.08) * r, -r * 0.76);
        ctx.stroke();
      });
    } else {
      ctx.fillStyle = oklchCss(0.84, 0.06, 225);
      ctx.beginPath();
      ctx.ellipse(0, r * 0.10, r * 0.84, r * 0.54, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = oklchCss(0.56, 0.14, 248);
      ctx.lineWidth = r * 0.10;
      ctx.stroke();
      ctx.fillStyle = oklchCss(0.89, 0.02, 90);
      ctx.beginPath();
      ctx.ellipse(0, r * 0.10, r * 0.56, r * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function createOrderBubbleMaterial(registry, order, hasFloralBonus, keySuffix) {
    const matName = 'mat_order_bubble_' + keySuffix;
    const triad = buildTextureTriad(512, 1, 1, function (mCtx, bCtx, rCtx, S) {
      mCtx.fillStyle = oklchCss(0.89, 0.03, 88);
      mCtx.fillRect(0, 0, S, S);
      bCtx.fillStyle = 'rgb(156,156,156)';
      bCtx.fillRect(0, 0, S, S);
      rCtx.fillStyle = 'rgb(122,122,122)';
      rCtx.fillRect(0, 0, S, S);

      mCtx.strokeStyle = hasFloralBonus ? oklchCss(0.74, 0.18, 84) : oklchCss(0.52, 0.13, 55);
      mCtx.lineWidth = 22;
      mCtx.strokeRect(20, 20, S - 40, S - 40);

      bCtx.strokeStyle = 'rgb(228,228,228)';
      bCtx.lineWidth = 22;
      bCtx.strokeRect(20, 20, S - 40, S - 40);

      drawPictorialUtensil(mCtx, order.utensil, 132, 260, 88);
      drawPictorialUtensil(bCtx, order.utensil, 132, 260, 88);

      mCtx.fillStyle = oklchCss(0.62, 0.12, 65);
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

      if (hasFloralBonus) {
        [[56, 56], [S - 56, 56], [56, S - 56], [S - 56, S - 56]].forEach(function (c) {
          for (let p = 0; p < 5; p++) {
            const a = (p / 5) * Math.PI * 2;
            mCtx.fillStyle = oklchCss(0.66, 0.21, 12);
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
      { roughness: 0.48, metalness: 0.03, bumpScale: 0.015, envMapIntensity: 0.45 }
    );
  }

  function createReactionCardMaterial(registry, species, unlocked) {
    const matName = 'mat_card_' + species + (unlocked ? '_unlocked' : '_slot');
    if (registry.has(matName)) return registry.get(matName);

    const paletteBySpecies = {
      bear: { bgH: 45, faceL: 0.44, faceC: 0.12, faceH: 52 },
      rabbit: { bgH: 215, faceL: 0.74, faceC: 0.08, faceH: 75 },
      frog: { bgH: 145, faceL: 0.58, faceC: 0.19, faceH: 140 },
      pig: { bgH: 345, faceL: 0.74, faceC: 0.15, faceH: 16 },
      penguin: { bgH: 235, faceL: 0.28, faceC: 0.09, faceH: 255 },
      lion_king: { bgH: 310, faceL: 0.72, faceC: 0.17, faceH: 74 }
    };
    const pal = paletteBySpecies[species] || paletteBySpecies.bear;

    const triad = buildTextureTriad(512, 1, 1, function (mCtx, bCtx, rCtx, S) {
      if (!unlocked) {
        mCtx.fillStyle = oklchCss(0.38, 0.07, 62);
        mCtx.fillRect(0, 0, S, S);
        mCtx.strokeStyle = oklchCss(0.56, 0.08, 68);
        mCtx.setLineDash([18, 14]);
        mCtx.lineWidth = 10;
        mCtx.strokeRect(36, 36, S - 72, S - 72);
        mCtx.setLineDash([]);
        mCtx.fillStyle = oklchCss(0.28, 0.06, 58);
        mCtx.beginPath();
        mCtx.arc(S * 0.5, S * 0.52, 110, 0, Math.PI * 2);
        mCtx.fill();
      } else {
        mCtx.fillStyle = oklchCss(0.74, 0.14, pal.bgH);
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

        mCtx.strokeStyle = oklchCss(0.90, 0.02, 90);
        mCtx.lineWidth = 28;
        mCtx.strokeRect(14, 14, S - 28, S - 28);

        const cx = S * 0.5;
        const cy = S * 0.55;

        if (species === 'lion_king') {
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
          mCtx.fillStyle = oklchCss(pal.faceL, pal.faceC, pal.faceH);
          mCtx.beginPath();
          mCtx.ellipse(cx - 85, cy - 135, 72, 26, -0.25, 0, Math.PI * 2);
          mCtx.ellipse(cx + 85, cy - 135, 72, 26, 0.25, 0, Math.PI * 2);
          mCtx.fill();
          mCtx.fillStyle = oklchCss(0.64, 0.16, 12);
          mCtx.beginPath();
          mCtx.ellipse(cx - 85, cy - 135, 48, 14, -0.25, 0, Math.PI * 2);
          mCtx.ellipse(cx + 85, cy - 135, 48, 14, 0.25, 0, Math.PI * 2);
          mCtx.fill();
        }

        const radius = species === 'rabbit' ? 132 : 104;
        mCtx.fillStyle = species === 'frog'
          ? oklchCss(0.70, 0.21, 310)
          : oklchCss(pal.faceL, pal.faceC, pal.faceH);
        mCtx.beginPath();
        mCtx.arc(cx, cy, radius, 0, Math.PI * 2);
        mCtx.fill();

        if (species === 'penguin') {
          mCtx.fillStyle = oklchCss(0.88, 0.03, 86);
          mCtx.beginPath();
          mCtx.arc(cx - 34, cy - 10, 42, 0, Math.PI * 2);
          mCtx.arc(cx + 34, cy - 10, 42, 0, Math.PI * 2);
          mCtx.arc(cx, cy + 28, 52, 0, Math.PI * 2);
          mCtx.fill();
        }

        mCtx.strokeStyle = oklchCss(0.14, 0.03, 50);
        mCtx.lineWidth = 10;
        mCtx.lineCap = 'round';
        [-42, 42].forEach(function (ex) {
          mCtx.beginPath();
          mCtx.arc(cx + ex, cy - 18, 20, Math.PI * 1.1, Math.PI * 1.9);
          mCtx.stroke();
        });

        if (species === 'bear') {
          mCtx.fillStyle = oklchCss(0.66, 0.23, 42);
          mCtx.beginPath();
          mCtx.moveTo(cx, cy + 28);
          mCtx.lineTo(cx - 95, cy + 165);
          mCtx.lineTo(cx + 95, cy + 165);
          mCtx.closePath();
          mCtx.fill();
        } else if (species === 'pig') {
          [[cx - 110, cy - 95, 44], [cx + 118, cy - 75, 54], [cx + 75, cy + 85, 36]].forEach(function (bb) {
            mCtx.strokeStyle = oklchCss(0.86, 0.12, 210);
            mCtx.lineWidth = 7;
            mCtx.beginPath();
            mCtx.arc(bb[0], bb[1], bb[2], 0, Math.PI * 2);
            mCtx.stroke();
          });
        } else if (species === 'penguin') {
          mCtx.strokeStyle = oklchCss(0.74, 0.21, 35);
          mCtx.lineWidth = 14;
          mCtx.beginPath();
          mCtx.arc(cx, cy - 95, 84, Math.PI, 0);
          mCtx.stroke();
        } else if (species === 'lion_king') {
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

      rCtx.fillStyle = unlocked ? 'rgb(96,96,96)' : 'rgb(218,218,218)';
      rCtx.fillRect(0, 0, S, S);
    });

    return registry.registerCustom(
      matName,
      'generateReactionCardCanvas(512x512)',
      triad,
      {
        roughness: unlocked ? 0.38 : 0.88,
        metalness: 0.04,
        bumpScale: 0.018,
        envMapIntensity: unlocked ? 0.72 : 0.25
      }
    );
  }

  // -------------------------------------------------------------------------
  // 4. RoomEnvironment Scene for PMREMGenerator & Deep Contact AO
  // -------------------------------------------------------------------------
  function createRoomEnvironmentScene() {
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(oklchHex(0.20, 0.04, 62));

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const panels = [
      { pos: [-4.5, 7.2, 2.0], scale: [8, 0.25, 8], color: oklchHex(0.90, 0.05, 82), intensity: 2.8 },
      { pos: [-6, 3.2, 2.2], scale: [0.2, 4.8, 5.5], color: oklchHex(0.82, 0.12, 62), intensity: 2.1 },
      { pos: [6, 3.4, -3], scale: [0.2, 5, 6], color: oklchHex(0.74, 0.10, 228), intensity: 1.5 },
      { pos: [0, 2.4, 6], scale: [6.5, 3.5, 0.2], color: oklchHex(0.84, 0.08, 76), intensity: 1.6 },
      { pos: [0, -3, 0], scale: [12, 0.2, 12], color: oklchHex(0.24, 0.05, 56), intensity: 0.55 }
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

  // Deepened Radial Contact Shadow (AO) Texture & Material (center alpha 0.78)
  function createContactAOMaterial() {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(size * 0.5, size * 0.5, 3, size * 0.5, size * 0.5, size * 0.49);
    g.addColorStop(0.0, 'rgba(14, 8, 4, 0.78)');
    g.addColorStop(0.38, 'rgba(16, 9, 5, 0.48)');
    g.addColorStop(0.72, 'rgba(18, 10, 6, 0.16)');
    g.addColorStop(1.0, 'rgba(18, 10, 6, 0.0)');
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
      g.addColorStop(0.0, oklchCss(0.58, 0.14, 240));
      g.addColorStop(0.42, oklchCss(0.75, 0.11, 222));
      g.addColorStop(0.76, oklchCss(0.85, 0.08, 92));
      g.addColorStop(1.0, oklchCss(0.44, 0.10, 140));
    } else if (stageIndex === 1) {
      // Cozy Golden Town Afternoon
      g.addColorStop(0.0, oklchCss(0.50, 0.14, 255));
      g.addColorStop(0.44, oklchCss(0.70, 0.14, 58));
      g.addColorStop(0.78, oklchCss(0.81, 0.13, 76));
      g.addColorStop(1.0, oklchCss(0.40, 0.10, 52));
    } else {
      // Royal Twilight Banquet Glow
      g.addColorStop(0.0, oklchCss(0.24, 0.13, 280));
      g.addColorStop(0.46, oklchCss(0.46, 0.16, 330));
      g.addColorStop(0.80, oklchCss(0.72, 0.16, 66));
      g.addColorStop(1.0, oklchCss(0.28, 0.09, 45));
    }

    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 512);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  // -------------------------------------------------------------------------
  // 5. Central Material Registry (Supports MeshPhysicalMaterial & Standard,
  //    separated envMapIntensity, and map + bumpMap + roughnessMap on ALL!)
  // -------------------------------------------------------------------------
  function createMaterialLibrary() {
    const materials = {};
    const auditRows = [];

    function registerCustom(name, generatorLabel, triad, params) {
      const p = params || {};
      // Because roughnessMap encodes effective roughness (0..255), scalar roughness defaults to 1.0
      // when p.useRoughnessMapDirect is true; otherwise scalar roughness scales uniform/high maps cleanly.
      const baseOpts = {
        name: name,
        color: p.tintHex !== undefined ? p.tintHex : 0xffffff,
        map: triad.map,
        bumpMap: triad.bumpMap,
        bumpScale: p.bumpScale !== undefined ? p.bumpScale : 0.025,
        roughnessMap: triad.roughnessMap,
        roughness: p.roughness !== undefined ? p.roughness : 1.0,
        metalness: p.metalness !== undefined ? p.metalness : 0.02,
        envMapIntensity: p.envMapIntensity !== undefined ? p.envMapIntensity : 0.35,
        transparent: Boolean(p.transparent),
        opacity: p.opacity !== undefined ? p.opacity : 1.0,
        emissive: p.emissiveHex !== undefined ? p.emissiveHex : 0x000000,
        emissiveIntensity: p.emissiveIntensity !== undefined ? p.emissiveIntensity : 0.0,
        vertexColors: Boolean(p.vertexColors),
        side: p.side || THREE.FrontSide
      };

      let mat;
      if (p.physical === true) {
        const physOpts = Object.assign({}, baseOpts);
        if (p.clearcoat !== undefined) physOpts.clearcoat = p.clearcoat;
        if (p.clearcoatRoughness !== undefined) physOpts.clearcoatRoughness = p.clearcoatRoughness;
        if (p.transmission !== undefined) physOpts.transmission = p.transmission;
        if (p.ior !== undefined) physOpts.ior = p.ior;
        if (p.reflectivity !== undefined) physOpts.reflectivity = p.reflectivity;
        mat = new THREE.MeshPhysicalMaterial(physOpts);
      } else {
        mat = new THREE.MeshStandardMaterial(baseOpts);
      }

      materials[name] = mat;
      auditRows.push({
        name: name,
        shader: p.physical ? 'MeshPhysicalMaterial' : 'MeshStandardMaterial',
        generator: generatorLabel,
        hasMap: Boolean(mat.map),
        hasBumpMap: Boolean(mat.bumpMap),
        hasRoughnessMap: Boolean(mat.roughnessMap),
        roughness: mat.roughness,
        metalness: mat.metalness,
        envMapIntensity: mat.envMapIntensity
      });
      return mat;
    }

    // 1. Grounds: Irregular Voronoi Flagstone Courtyard, Royal Hall & Outer Meadow Humus (1024x1024)
    const groundCourtyardTriad = generateGroundCourtyardMaps({ seed: 101, repX: 1, repY: 1, isRoyal: false });
    const groundRoyalTriad = generateGroundCourtyardMaps({ seed: 109, repX: 1, repY: 1, isRoyal: true });
    const meadowSoilTriad = generateMeadowSoilMaps({ seed: 141, repX: 8, repY: 8 });

    registerCustom('mat_ground_courtyard', 'generateGroundCourtyardMaps(1024x1024)', groundCourtyardTriad, {
      roughness: 0.94, metalness: 0.02, bumpScale: 0.048, envMapIntensity: 0.28, vertexColors: true
    });
    registerCustom('mat_ground_royal_hall', 'generateGroundCourtyardMaps(1024x1024)', groundRoyalTriad, {
      roughness: 0.62, metalness: 0.06, bumpScale: 0.028, envMapIntensity: 0.55, vertexColors: true
    });
    registerCustom('mat_ground_meadow_soil', 'generateMeadowSoilMaps(1024x1024)', meadowSoilTriad, {
      roughness: 0.95, metalness: 0.01, bumpScale: 0.055, envMapIntensity: 0.25, vertexColors: true
    });

    // 2. Woods & Forest Bark (512x512 — 6 Distinct Plank/Slat/Timber species + Vertical Bark + Cork)
    const plankATriad = generateWoodGrainMaps({ seed: 201, L: 0.53, C: 0.12, H: 58, planks: 1, baseRough: 0.92, waveFreq: 2, waveAmp: 8.5, knotCount: 1, pores: 300 });
    const plankBTriad = generateWoodGrainMaps({ seed: 223, L: 0.47, C: 0.11, H: 51, planks: 1, baseRough: 0.94, waveFreq: 3, waveAmp: 6.5, knotCount: 2, pores: 340 });
    const plankCTriad = generateWoodGrainMaps({ seed: 247, L: 0.58, C: 0.12, H: 64, planks: 1, baseRough: 0.90, waveFreq: 1, waveAmp: 5.0, knotCount: 1, pores: 240 });
    const crateSlatATriad = generateWoodGrainMaps({ seed: 261, L: 0.66, C: 0.10, H: 73, planks: 1, baseRough: 0.96, waveFreq: 2, waveAmp: 9.0, knotCount: 1, pores: 190 });
    const crateSlatBTriad = generateWoodGrainMaps({ seed: 279, L: 0.60, C: 0.11, H: 67, planks: 1, baseRough: 0.96, waveFreq: 3, waveAmp: 10.5, knotCount: 2, pores: 220 });
    const darkTimberTriad = generateWoodGrainMaps({ seed: 209, L: 0.30, C: 0.08, H: 46, planks: 1, baseRough: 0.95, waveFreq: 2, waveAmp: 7.0, knotCount: 2, pores: 320 });
    const treeBarkTriad = generateTreeBarkMaps({ seed: 285, repX: 2, repY: 1 });
    const corkTriad = generateOrganicFeltFoodMaps({ seed: 214, L: 0.56, C: 0.12, H: 64, fur: false, baseRough: 0.95 });

    registerCustom('mat_wood_counter_plank_a', 'generateWoodGrainMaps(512x512)', plankATriad, {
      roughness: 0.52, metalness: 0.03, bumpScale: 0.030, envMapIntensity: 0.38
    });
    registerCustom('mat_wood_counter_plank_b', 'generateWoodGrainMaps(512x512)', plankBTriad, {
      roughness: 0.56, metalness: 0.03, bumpScale: 0.032, envMapIntensity: 0.35
    });
    registerCustom('mat_wood_counter_plank_c', 'generateWoodGrainMaps(512x512)', plankCTriad, {
      roughness: 0.50, metalness: 0.03, bumpScale: 0.028, envMapIntensity: 0.38
    });
    registerCustom('mat_wood_crate_slat_a', 'generateWoodGrainMaps(512x512)', crateSlatATriad, {
      roughness: 0.84, metalness: 0.01, bumpScale: 0.036, envMapIntensity: 0.26
    });
    registerCustom('mat_wood_crate_slat_b', 'generateWoodGrainMaps(512x512)', crateSlatBTriad, {
      roughness: 0.86, metalness: 0.01, bumpScale: 0.038, envMapIntensity: 0.26
    });
    registerCustom('mat_wood_dark_timber', 'generateWoodGrainMaps(512x512)', darkTimberTriad, {
      roughness: 0.82, metalness: 0.02, bumpScale: 0.038, envMapIntensity: 0.28
    });
    registerCustom('mat_wood_tree_bark', 'generateTreeBarkMaps(512x512)', treeBarkTriad, {
      roughness: 0.94, metalness: 0.01, bumpScale: 0.068, envMapIntensity: 0.24
    });
    // Backwards-compatible registered wood materials
    registerCustom('mat_wood_oak_counter', 'generateWoodGrainMaps(512x512)', plankATriad, {
      roughness: 0.54, metalness: 0.03, bumpScale: 0.030, envMapIntensity: 0.36
    });
    registerCustom('mat_wood_pine_crate', 'generateWoodGrainMaps(512x512)', crateSlatATriad, {
      roughness: 0.84, metalness: 0.01, bumpScale: 0.034, envMapIntensity: 0.26
    });
    registerCustom('mat_cork_board', 'generateOrganicFeltFoodMaps(512x512)', corkTriad, {
      roughness: 0.94, metalness: 0.01, bumpScale: 0.038, envMapIntensity: 0.25
    });

    // 3. Brick, Fieldstone & Castle Masonry (512x512)
    const brickTriad = generateBrickMasonryMaps({ seed: 301, L: 0.49, C: 0.15, H: 36, rows: 8, cols: 4, mortarL: 0.62, baseRough: 0.88 });
    const castleStoneTriad = generateBrickMasonryMaps({ seed: 307, L: 0.64, C: 0.04, H: 74, rows: 6, cols: 3, mortarL: 0.44, baseRough: 0.72 });
    const steppingStoneTriad = generateBrickMasonryMaps({ seed: 319, L: 0.42, C: 0.04, H: 66, rows: 4, cols: 2, mortarL: 0.28, baseRough: 0.92 });

    registerCustom('mat_brick_terracotta', 'generateBrickMasonryMaps(512x512)', brickTriad, {
      roughness: 0.90, metalness: 0.02, bumpScale: 0.045, envMapIntensity: 0.28
    });
    registerCustom('mat_stone_castle_pillar', 'generateBrickMasonryMaps(512x512)', castleStoneTriad, {
      roughness: 0.76, metalness: 0.04, bumpScale: 0.034, envMapIntensity: 0.35
    });
    registerCustom('mat_stone_stepping_slab', 'generateBrickMasonryMaps(512x512)', steppingStoneTriad, {
      roughness: 0.90, metalness: 0.02, bumpScale: 0.046, envMapIntensity: 0.26
    });

    // 4. Woven Fabrics, Burlap Crate Liner, Scarf & Sponge (512x512)
    const awningTriad = generateWovenFabricMaps({ seed: 401, stripes: true, L: 0.55, C: 0.21, H: 27, L2: 0.86, C2: 0.04, H2: 86, baseRough: 0.92 });
    const velvetTriad = generateWovenFabricMaps({ seed: 409, stripes: false, L: 0.42, C: 0.20, H: 18, baseRough: 0.86 });
    const chefWhiteTriad = generateWovenFabricMaps({ seed: 413, stripes: false, L: 0.86, C: 0.02, H: 88, baseRough: 0.84 });
    const burlapTriad = generateWovenFabricMaps({ seed: 423, stripes: false, burlap: true, L: 0.32, C: 0.07, H: 66, repX: 2, repY: 2, baseRough: 0.96 });
    const scarfBlueTriad = generateWovenFabricMaps({ seed: 431, stripes: false, L: 0.62, C: 0.14, H: 232, baseRough: 0.86 });
    const spongeTriad = generateWovenFabricMaps({ seed: 419, stripes: false, spongePores: true, L: 0.80, C: 0.17, H: 90, baseRough: 0.94 });

    registerCustom('mat_fabric_awning_stripe', 'generateWovenFabricMaps(512x512)', awningTriad, {
      roughness: 0.90, metalness: 0.01, bumpScale: 0.026, envMapIntensity: 0.28, side: THREE.DoubleSide
    });
    registerCustom('mat_fabric_royal_carpet', 'generateWovenFabricMaps(512x512)', velvetTriad, {
      roughness: 0.86, metalness: 0.02, bumpScale: 0.030, envMapIntensity: 0.30, side: THREE.DoubleSide
    });
    registerCustom('mat_fabric_chef_linen', 'generateWovenFabricMaps(512x512)', chefWhiteTriad, {
      roughness: 0.86, metalness: 0.01, bumpScale: 0.020, envMapIntensity: 0.30
    });
    registerCustom('mat_fabric_burlap_liner', 'generateWovenFabricMaps(512x512)', burlapTriad, {
      roughness: 0.94, metalness: 0.01, bumpScale: 0.042, envMapIntensity: 0.22
    });
    registerCustom('mat_fabric_scarf_blue', 'generateWovenFabricMaps(512x512)', scarfBlueTriad, {
      roughness: 0.84, metalness: 0.01, bumpScale: 0.024, envMapIntensity: 0.30
    });
    registerCustom('mat_sponge_foam', 'generateWovenFabricMaps(512x512)', spongeTriad, {
      roughness: 0.95, metalness: 0.01, bumpScale: 0.048, envMapIntensity: 0.25
    });

    // 5. Metals (512x512 — Hammered Copper with soot base, Royal Gold, Deep Wrought Iron)
    const copperTriad = generateBrushedMetalMaps({ seed: 501, L: 0.62, C: 0.15, H: 45, roughMin: 0.18, baseRough: 0.25, hammered: true, sootBottom: true });
    const goldTriad = generateBrushedMetalMaps({ seed: 507, L: 0.78, C: 0.16, H: 84, roughMin: 0.16, baseRough: 0.22, hammered: false });
    const ironTriad = generateBrushedMetalMaps({ seed: 513, L: 0.20, C: 0.02, H: 250, roughMin: 0.36, baseRough: 0.46, hammered: true });

    registerCustom('mat_metal_copper_pot', 'generateBrushedMetalMaps(512x512)', copperTriad, {
      roughness: 1.0, metalness: 0.88, bumpScale: 0.024, envMapIntensity: 1.35
    });
    registerCustom('mat_metal_royal_gold', 'generateBrushedMetalMaps(512x512)', goldTriad, {
      roughness: 1.0, metalness: 0.90, bumpScale: 0.018, envMapIntensity: 1.38
    });
    registerCustom('mat_metal_wrought_iron', 'generateBrushedMetalMaps(512x512)', ironTriad, {
      roughness: 1.0, metalness: 0.82, bumpScale: 0.026, envMapIntensity: 1.20
    });

    // 6. Glazed Porcelain Ceramics & Physical Refractive Glass Jar (512x512)
    const plateTriad = generateGlazedCeramicMaps({ seed: 601, L: 0.84, C: 0.03, H: 86, baseRough: 0.95, blueRimBand: true });
    const vaseTriad = generateGlazedCeramicMaps({ seed: 607, L: 0.54, C: 0.15, H: 42, baseRough: 0.92, terracotta: true });
    const glassJarTriad = generateGlazedCeramicMaps({ seed: 613, L: 0.82, C: 0.06, H: 205, baseRough: 0.95, isGlass: true });

    registerCustom('mat_ceramic_plate', 'generateGlazedCeramicMaps(512x512)', plateTriad, {
      physical: true, roughness: 0.14, metalness: 0.04, clearcoat: 0.92, clearcoatRoughness: 0.07,
      bumpScale: 0.010, envMapIntensity: 1.00
    });
    registerCustom('mat_ceramic_terracotta_vase', 'generateGlazedCeramicMaps(512x512)', vaseTriad, {
      roughness: 0.76, metalness: 0.03, bumpScale: 0.026, envMapIntensity: 0.35
    });
    registerCustom('mat_glass_jar', 'generateGlazedCeramicMaps(512x512)', glassJarTriad, {
      physical: true, roughness: 0.08, metalness: 0.05, transmission: 0.72, ior: 1.50,
      clearcoat: 1.0, clearcoatRoughness: 0.05, bumpScale: 0.006,
      transparent: true, opacity: 0.86, envMapIntensity: 1.35
    });

    // 7. Translucent Glossy Soups & Thin-Film Refractive Soap Bubbles (512x512)
    const soupRedTriad = generateLiquidWaterMaps({ seed: 701, L: 0.54, C: 0.21, H: 28, baseRough: 0.95 });
    const soupGoldTriad = generateLiquidWaterMaps({ seed: 705, L: 0.78, C: 0.17, H: 84, baseRough: 0.95 });
    const soupPrismTriad = generateLiquidWaterMaps({ seed: 709, L: 0.68, C: 0.22, H: 315, rainbow: true, baseRough: 0.95 });
    const bubbleTriad = generateLiquidWaterMaps({ seed: 715, L: 0.84, C: 0.13, H: 215, rainbow: true, baseRough: 0.95 });

    registerCustom('mat_liquid_soup_red', 'generateLiquidWaterMaps(512x512)', soupRedTriad, {
      physical: true, roughness: 0.12, metalness: 0.06, transmission: 0.24, ior: 1.34,
      clearcoat: 0.95, clearcoatRoughness: 0.06, transparent: true, opacity: 0.92,
      bumpScale: 0.020, envMapIntensity: 1.25
    });
    registerCustom('mat_liquid_soup_gold', 'generateLiquidWaterMaps(512x512)', soupGoldTriad, {
      physical: true, roughness: 0.12, metalness: 0.06, transmission: 0.24, ior: 1.34,
      clearcoat: 0.95, clearcoatRoughness: 0.06, transparent: true, opacity: 0.92,
      bumpScale: 0.020, envMapIntensity: 1.25
    });
    registerCustom('mat_liquid_soup_prism', 'generateLiquidWaterMaps(512x512)', soupPrismTriad, {
      physical: true, roughness: 0.12, metalness: 0.08, transmission: 0.24, ior: 1.34,
      clearcoat: 0.96, clearcoatRoughness: 0.05, transparent: true, opacity: 0.92,
      bumpScale: 0.022, envMapIntensity: 1.30,
      emissiveHex: oklchHex(0.28, 0.14, 315), emissiveIntensity: 0.30
    });
    registerCustom('mat_liquid_soap_bubble', 'generateLiquidWaterMaps(512x512)', bubbleTriad, {
      physical: true, roughness: 0.06, metalness: 0.10, transmission: 0.68, ior: 1.33,
      clearcoat: 1.0, clearcoatRoughness: 0.03, transparent: true, opacity: 0.70,
      bumpScale: 0.014, envMapIntensity: 1.40
    });

    // 8. Animals, Glossy/Matte Ingredients, Foliage & distant Hills (512x512 — NO hardcoded 0.92 override!)
    const detailedOrganicSpecs = [
      // Animal furs, feathers & skins
      { name: 'mat_fur_bear', opts: { seed: 801, L: 0.40, C: 0.12, H: 50, fur: true, baseRough: 0.96 }, mat: { roughness: 0.86, bumpScale: 0.016, envMapIntensity: 0.28 } },
      { name: 'mat_fur_bear_muzzle', opts: { seed: 802, L: 0.72, C: 0.09, H: 74, fur: true, baseRough: 0.96 }, mat: { roughness: 0.84, bumpScale: 0.013, envMapIntensity: 0.30 } },
      { name: 'mat_fur_rabbit', opts: { seed: 803, L: 0.73, C: 0.08, H: 75, fur: true, baseRough: 0.96 }, mat: { roughness: 0.86, bumpScale: 0.015, envMapIntensity: 0.30 } },
      { name: 'mat_fur_cream_white', opts: { seed: 815, L: 0.86, C: 0.03, H: 86, fur: true, baseRough: 0.96 }, mat: { roughness: 0.85, bumpScale: 0.013, envMapIntensity: 0.30 } },
      { name: 'mat_fur_rabbit_ear', opts: { seed: 804, L: 0.64, C: 0.16, H: 12, fur: true, baseRough: 0.96 }, mat: { roughness: 0.82, bumpScale: 0.026, envMapIntensity: 0.30 } },
      { name: 'mat_skin_frog', opts: { seed: 805, L: 0.55, C: 0.19, H: 140, frogSkin: true, baseRough: 0.95 }, mat: { physical: true, roughness: 0.26, clearcoat: 0.78, clearcoatRoughness: 0.14, bumpScale: 0.022, envMapIntensity: 0.95 } },
      { name: 'mat_skin_frog_belly', opts: { seed: 806, L: 0.82, C: 0.13, H: 102, glossyPeel: true, baseRough: 0.95 }, mat: { physical: true, roughness: 0.34, clearcoat: 0.52, clearcoatRoughness: 0.20, bumpScale: 0.018, envMapIntensity: 0.82 } },
      { name: 'mat_skin_pig', opts: { seed: 807, L: 0.73, C: 0.14, H: 18, fur: false, baseRough: 0.95 }, mat: { physical: true, roughness: 0.54, clearcoat: 0.24, clearcoatRoughness: 0.32, bumpScale: 0.022, envMapIntensity: 0.52 } },
      { name: 'mat_skin_pig_snout', opts: { seed: 816, L: 0.62, C: 0.18, H: 14, glossyPeel: true, baseRough: 0.95 }, mat: { physical: true, roughness: 0.38, clearcoat: 0.45, clearcoatRoughness: 0.22, bumpScale: 0.020, envMapIntensity: 0.65 } },
      { name: 'mat_feather_penguin', opts: { seed: 808, L: 0.24, C: 0.08, H: 255, fur: true, baseRough: 0.95 }, mat: { physical: true, roughness: 0.56, clearcoat: 0.30, clearcoatRoughness: 0.28, bumpScale: 0.026, envMapIntensity: 0.48 } },
      { name: 'mat_beak_orange', opts: { seed: 809, L: 0.67, C: 0.20, H: 54, glossyPeel: true, baseRough: 0.95 }, mat: { physical: true, roughness: 0.32, clearcoat: 0.55, clearcoatRoughness: 0.18, bumpScale: 0.018, envMapIntensity: 0.80 } },
      { name: 'mat_fur_lion_gold', opts: { seed: 810, L: 0.70, C: 0.17, H: 74, fur: true, baseRough: 0.96 }, mat: { roughness: 0.84, bumpScale: 0.015, envMapIntensity: 0.32 } },
      { name: 'mat_mane_lion_rich', opts: { seed: 811, L: 0.44, C: 0.16, H: 44, fur: true, baseRough: 0.96 }, mat: { roughness: 0.86, bumpScale: 0.038, envMapIntensity: 0.28 } },
      { name: 'mat_mane_lion_inner', opts: { seed: 817, L: 0.30, C: 0.12, H: 38, fur: true, baseRough: 0.96 }, mat: { roughness: 0.88, bumpScale: 0.040, envMapIntensity: 0.26 } },
      { name: 'mat_mouth_interior', opts: { seed: 818, L: 0.18, C: 0.09, H: 14, glossyPeel: true, baseRough: 0.95 }, mat: { roughness: 0.48, bumpScale: 0.015, envMapIntensity: 0.35, side: THREE.DoubleSide } },

      // Wet Corneal Animal Pupil
      { name: 'mat_eye_dark', opts: { seed: 812, L: 0.07, C: 0.02, H: 250, eyeIris: true, baseRough: 0.95 }, mat: { physical: true, roughness: 0.06, metalness: 0.02, clearcoat: 1.0, clearcoatRoughness: 0.04, bumpScale: 0.004, envMapIntensity: 1.45 } },

      // Distinct Ingredient & Food Materials (Glossy peel vs Waxy vs Powdery matte)
      { name: 'mat_food_tomato', opts: { seed: 820, L: 0.54, C: 0.22, H: 28, glossyPeel: true, baseRough: 0.95 }, mat: { physical: true, roughness: 0.20, metalness: 0.0, clearcoat: 0.88, clearcoatRoughness: 0.10, bumpScale: 0.016, envMapIntensity: 1.05 } },
      { name: 'mat_food_cheese', opts: { seed: 821, L: 0.79, C: 0.17, H: 85, cheeseRind: true, baseRough: 0.95 }, mat: { physical: true, roughness: 0.44, metalness: 0.0, clearcoat: 0.22, clearcoatRoughness: 0.35, bumpScale: 0.024, envMapIntensity: 0.80 } },
      { name: 'mat_food_cheese_hole', opts: { seed: 826, L: 0.62, C: 0.16, H: 76, cheeseRind: true, baseRough: 0.95 }, mat: { roughness: 0.58, bumpScale: 0.020, envMapIntensity: 0.40 } },
      { name: 'mat_food_strawberry', opts: { seed: 822, L: 0.53, C: 0.23, H: 14, strawberrySeeds: true, baseRough: 0.95 }, mat: { physical: true, roughness: 0.30, metalness: 0.0, clearcoat: 0.68, clearcoatRoughness: 0.18, bumpScale: 0.038, envMapIntensity: 0.95 } },
      { name: 'mat_food_chili', opts: { seed: 823, L: 0.49, C: 0.24, H: 30, glossyPeel: true, baseRough: 0.95 }, mat: { physical: true, roughness: 0.18, metalness: 0.0, clearcoat: 0.92, clearcoatRoughness: 0.08, bumpScale: 0.016, envMapIntensity: 1.05 } },
      { name: 'mat_food_marshmallow', opts: { seed: 824, L: 0.88, C: 0.05, H: 245, marshmallowSwirl: true, baseRough: 0.97 }, mat: { roughness: 0.93, metalness: 0.0, bumpScale: 0.026, envMapIntensity: 0.25 } },
      { name: 'mat_food_pastry_crust', opts: { seed: 825, L: 0.64, C: 0.14, H: 66, fur: false, baseRough: 0.95 }, mat: { roughness: 0.78, bumpScale: 0.015, envMapIntensity: 0.30 } },

      // Foliage, Flowers, Clouds, Distant Hills & Flour Mess
      { name: 'mat_foliage_green', opts: { seed: 830, L: 0.50, C: 0.16, H: 138, fur: false, baseRough: 0.95 }, mat: { roughness: 0.76, bumpScale: 0.015, envMapIntensity: 0.30, side: THREE.DoubleSide } },
      { name: 'mat_distant_hills', opts: { seed: 836, L: 0.48, C: 0.09, H: 158, fur: false, baseRough: 0.96 }, mat: { roughness: 0.94, bumpScale: 0.024, envMapIntensity: 0.20, vertexColors: true } },
      { name: 'mat_sky_cloud_puff', opts: { seed: 837, L: 0.90, C: 0.02, H: 88, marshmallowSwirl: false, fur: false, baseRough: 0.97 }, mat: { roughness: 0.95, bumpScale: 0.015, envMapIntensity: 0.22, emissiveHex: oklchHex(0.32, 0.02, 85), emissiveIntensity: 0.22 } },
      { name: 'mat_flower_red', opts: { seed: 831, L: 0.57, C: 0.22, H: 18, fur: false, baseRough: 0.95 }, mat: { roughness: 0.62, bumpScale: 0.022, envMapIntensity: 0.38, side: THREE.DoubleSide } },
      { name: 'mat_flower_yellow', opts: { seed: 832, L: 0.81, C: 0.18, H: 88, fur: false, baseRough: 0.95 }, mat: { roughness: 0.62, bumpScale: 0.022, envMapIntensity: 0.38, side: THREE.DoubleSide } },
      { name: 'mat_flower_pink', opts: { seed: 833, L: 0.69, C: 0.20, H: 350, fur: false, baseRough: 0.95 }, mat: { roughness: 0.62, bumpScale: 0.022, envMapIntensity: 0.38, side: THREE.DoubleSide } },
      { name: 'mat_flower_blue', opts: { seed: 834, L: 0.62, C: 0.17, H: 245, fur: false, baseRough: 0.95 }, mat: { roughness: 0.62, bumpScale: 0.022, envMapIntensity: 0.38, side: THREE.DoubleSide } },
      { name: 'mat_mess_flour_white', opts: { seed: 840, L: 0.88, C: 0.02, H: 88, marshmallowSwirl: true, baseRough: 0.98 }, mat: { roughness: 0.95, bumpScale: 0.030, envMapIntensity: 0.22 } }
    ];

    detailedOrganicSpecs.forEach(function (spec) {
      const triad = generateOrganicFeltFoodMaps(spec.opts);
      registerCustom(
        spec.name,
        'generateOrganicFeltFoodMaps(512x512)',
        triad,
        Object.assign({ metalness: 0.01 }, spec.mat)
      );
    });

    // 9. Rainbow Afro, Rainbow Mushroom Cap, Glowing Stove Embers & Warm Window/Flame VFX
    const rainbowAfroTriad = generateOrganicFeltFoodMaps({ seed: 850, L: 0.70, C: 0.21, H: 320, fur: true, rainbowBands: true, baseRough: 0.95 });
    registerCustom('mat_hair_rainbow_afro', 'generateOrganicFeltFoodMaps(512x512)', rainbowAfroTriad, {
      roughness: 0.78,
      metalness: 0.03,
      bumpScale: 0.035,
      envMapIntensity: 0.38,
      emissiveHex: oklchHex(0.24, 0.11, 320),
      emissiveIntensity: 0.18
    });

    const flameTriad = generateLiquidWaterMaps({ seed: 860, L: 0.72, C: 0.22, H: 52, baseRough: 0.95 });
    registerCustom('mat_vfx_star_flame', 'generateLiquidWaterMaps(512x512)', flameTriad, {
      roughness: 0.32,
      metalness: 0.06,
      bumpScale: 0.020,
      envMapIntensity: 0.90,
      emissiveHex: oklchHex(0.68, 0.21, 46),
      emissiveIntensity: 0.85
    });

    const emberTriad = generateLiquidWaterMaps({ seed: 865, L: 0.48, C: 0.21, H: 36, baseRough: 0.96 });
    registerCustom('mat_vfx_glowing_embers', 'generateLiquidWaterMaps(512x512)', emberTriad, {
      roughness: 0.82,
      metalness: 0.04,
      bumpScale: 0.035,
      envMapIntensity: 0.30,
      emissiveHex: oklchHex(0.64, 0.22, 38),
      emissiveIntensity: 0.78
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
