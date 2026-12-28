/* global THREE */
/**
 * js/textures.js
 * - OKLCH gamut-mapped color utilities
 * - RoomEnvironment & RoundedBoxGeometry for Three.js r128
 * - 8 Procedural Canvas 2D texture triplet generators (map / bumpMap / roughnessMap, 512x512 & 1024x1024 ground)
 * - Radial contact shadow (AO) & sky gradient generators
 * - Complete PBR MaterialRegistry where every major material uses map + bumpMap + roughnessMap
 */
(function (global) {
  'use strict';

  // ---------------------------------------------------------------------------
  // 1. OKLCH Color Engine with Binary-Search Gamut Mapping (Zero Channel Clip)
  // ---------------------------------------------------------------------------
  function oklabToLinearSRGB(L, a, b) {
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

  function linearToSRGBChannel(x) {
    const c = Math.max(0, Math.min(1, x));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  }

  function oklchToRGB255(L, C, hDeg) {
    const clampedL = Math.max(0.02, Math.min(0.86, L));
    const rad = (hDeg * Math.PI) / 180;
    const cosH = Math.cos(rad);
    const sinH = Math.sin(rad);

    let lo = 0;
    let hi = Math.max(0, C);
    let rgbLin = oklabToLinearSRGB(clampedL, hi * cosH, hi * sinH);
    if (
      rgbLin[0] < 0 || rgbLin[0] > 1 ||
      rgbLin[1] < 0 || rgbLin[1] > 1 ||
      rgbLin[2] < 0 || rgbLin[2] > 1
    ) {
      for (let i = 0; i < 10; i++) {
        const mid = 0.5 * (lo + hi);
        const test = oklabToLinearSRGB(clampedL, mid * cosH, mid * sinH);
        if (test[0] >= 0 && test[0] <= 1 && test[1] >= 0 && test[1] <= 1 && test[2] >= 0 && test[2] <= 1) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      rgbLin = oklabToLinearSRGB(clampedL, lo * cosH, lo * sinH);
    }

    return [
      Math.round(linearToSRGBChannel(rgbLin[0]) * 255),
      Math.round(linearToSRGBChannel(rgbLin[1]) * 255),
      Math.round(linearToSRGBChannel(rgbLin[2]) * 255)
    ];
  }

  function oklchToHex(L, C, hDeg) {
    const rgb = oklchToRGB255(L, C, hDeg);
    return (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
  }

  function oklchToCSS(L, C, hDeg) {
    const rgb = oklchToRGB255(L, C, hDeg);
    return 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')';
  }

  function oklchToThreeColor(L, C, hDeg) {
    return new THREE.Color(oklchToHex(L, C, hDeg));
  }

  // ---------------------------------------------------------------------------
  // 2. RoomEnvironment & RoundedBoxGeometry (Adapted cleanly for Three.js r128)
  // ---------------------------------------------------------------------------
  class CaveRoomEnvironment extends THREE.Scene {
    constructor() {
      super();
      const geometry = new THREE.BoxGeometry(1, 1, 1);
      geometry.deleteAttribute('uv');

      const roomMaterial = new THREE.MeshStandardMaterial({
        color: oklchToHex(0.22, 0.04, 255),
        roughness: 0.85,
        metalness: 0.05,
        side: THREE.BackSide
      });
      const boxMaterial = new THREE.MeshStandardMaterial({
        color: oklchToHex(0.32, 0.05, 240),
        roughness: 0.65,
        metalness: 0.1
      });

      const mainLight = new THREE.PointLight(oklchToHex(0.82, 0.13, 75), 12, 30, 2);
      mainLight.position.set(0.4, 15.5, 0.3);
      this.add(mainLight);

      const room = new THREE.Mesh(geometry, roomMaterial);
      room.position.set(-0.75, 13.2, 0.71);
      room.scale.set(31.7, 28.3, 28.6);
      this.add(room);

      const boxes = new THREE.InstancedMesh(geometry, boxMaterial, 6);
      const xform = new THREE.Object3D();
      const specs = [
        [[-10.9, 2.0, 1.8], [0, -0.19, 0], [2.3, 7.9, 4.6]],
        [[-5.6, -0.75, -0.75], [0, 0.99, 0], [1.97, 1.53, 3.95]],
        [[6.16, 0.85, 7.8], [0, 0.56, 0], [3.92, 6.28, 3.68]],
        [[-2.01, 0.02, 6.12], [0, 0.33, 0], [2.0, 4.56, 2.06]],
        [[2.29, -0.75, -2.62], [0, -0.28, 0], [1.54, 1.55, 1.49]],
        [[-2.19, -0.36, -5.54], [0, 0.51, 0], [3.87, 3.48, 2.98]]
      ];
      for (let i = 0; i < specs.length; i++) {
        xform.position.fromArray(specs[i][0]);
        xform.rotation.fromArray(specs[i][1]);
        xform.scale.fromArray(specs[i][2]);
        xform.updateMatrix();
        boxes.setMatrixAt(i, xform.matrix);
      }
      this.add(boxes);

      const makeAreaMat = (hex, mult) => {
        const m = new THREE.MeshBasicMaterial({ color: hex });
        m.color.multiplyScalar(mult);
        return m;
      };

      const warmAmber = oklchToHex(0.82, 0.14, 72);
      const coolCyan = oklchToHex(0.74, 0.11, 215);
      const softViolet = oklchToHex(0.68, 0.10, 285);

      const panels = [
        [[-16.1, 14.3, 8.2], [0.1, 2.5, 2.8], warmAmber, 4.2],
        [[-16.1, 18.0, -8.2], [0.1, 2.5, 2.8], coolCyan, 3.6],
        [[14.9, 12.2, -1.8], [0.15, 4.3, 6.3], warmAmber, 2.5],
        [[-0.46, 8.9, 14.5], [4.4, 5.4, 0.1], coolCyan, 3.2],
        [[3.2, 11.5, -12.5], [2.5, 2.0, 0.1], softViolet, 2.6],
        [[0.0, 20.0, 0.0], [2.2, 0.1, 2.2], warmAmber, 5.5]
      ];
      for (let i = 0; i < panels.length; i++) {
        const mesh = new THREE.Mesh(geometry, makeAreaMat(panels[i][2], panels[i][3]));
        mesh.position.fromArray(panels[i][0]);
        mesh.scale.fromArray(panels[i][1]);
        this.add(mesh);
      }
    }
  }

  const _rbTempNormal = new THREE.Vector3();
  function _rbGetUv(faceDirVector, normal, uvAxis, projectionAxis, radius, sideLength) {
    const totArcLength = (2 * Math.PI * radius) / 4;
    const centerLength = Math.max(sideLength - 2 * radius, 0);
    const halfArc = Math.PI / 4;
    _rbTempNormal.copy(normal);
    _rbTempNormal[projectionAxis] = 0;
    _rbTempNormal.normalize();
    const arcUvRatio = (0.5 * totArcLength) / (totArcLength + centerLength);
    const arcAngleRatio = 1.0 - _rbTempNormal.angleTo(faceDirVector) / halfArc;
    if (Math.sign(_rbTempNormal[uvAxis]) === 1) {
      return arcAngleRatio * arcUvRatio;
    }
    const lenUv = centerLength / (totArcLength + centerLength);
    return lenUv + arcUvRatio + arcUvRatio * (1.0 - arcAngleRatio);
  }

  class RoundedBoxGeometry extends THREE.BoxGeometry {
    constructor(width = 1, height = 1, depth = 1, segments = 3, radius = 0.12) {
      const segs = segments * 2 + 1;
      const rad = Math.min(width / 2, height / 2, depth / 2, radius);
      super(width, height, depth, segs, segs, segs);
      if (segs === 1) return;

      const geo2 = this.toNonIndexed();
      this.index = null;
      this.attributes.position = geo2.attributes.position;
      this.attributes.normal = geo2.attributes.normal;
      this.attributes.uv = geo2.attributes.uv;

      const position = new THREE.Vector3();
      const normal = new THREE.Vector3();
      const box = new THREE.Vector3(width, height, depth).divideScalar(2).subScalar(rad);
      const positions = this.attributes.position.array;
      const normals = this.attributes.normal.array;
      const uvs = this.attributes.uv.array;
      const faceTris = positions.length / 6;
      const faceDir = new THREE.Vector3();
      const halfSeg = 0.5 / segs;

      for (let i = 0, j = 0; i < positions.length; i += 3, j += 2) {
        position.fromArray(positions, i);
        normal.copy(position);
        normal.x -= Math.sign(normal.x ) * halfSeg;
        normal.y -= Math.sign(normal.y ) * halfSeg;
        normal.z -= Math.sign(normal.z ) * halfSeg;
        normal.normalize();

        positions[i] = box.x * Math.sign(position.x) + normal.x * rad;
        positions[i + 1] = box.y * Math.sign(position.y) + normal.y * rad;
        positions[i + 2] = box.z * Math.sign(position.z) + normal.z * rad;

        normals[i] = normal.x;
        normals[i + 1] = normal.y;
        normals[i + 2] = normal.z;

        const side = Math.floor(i / faceTris);
        if (side === 0) {
          faceDir.set(1, 0, 0);
          uvs[j] = _rbGetUv(faceDir, normal, 'z', 'y', rad, depth);
          uvs[j + 1] = 1.0 - _rbGetUv(faceDir, normal, 'y', 'z', rad, height);
        } else if (side === 1) {
          faceDir.set(-1, 0, 0);
          uvs[j] = 1.0 - _rbGetUv(faceDir, normal, 'z', 'y', rad, depth);
          uvs[j + 1] = 1.0 - _rbGetUv(faceDir, normal, 'y', 'z', rad, height);
        } else if (side === 2) {
          faceDir.set(0, 1, 0);
          uvs[j] = 1.0 - _rbGetUv(faceDir, normal, 'x', 'z', rad, width);
          uvs[j + 1] = _rbGetUv(faceDir, normal, 'z', 'x', rad, depth);
        } else if (side === 3) {
          faceDir.set(0, -1, 0);
          uvs[j] = 1.0 - _rbGetUv(faceDir, normal, 'x', 'z', rad, width);
          uvs[j + 1] = 1.0 - _rbGetUv(faceDir, normal, 'z', 'x', rad, depth);
        } else if (side === 4) {
          faceDir.set(0, 0, 1);
          uvs[j] = 1.0 - _rbGetUv(faceDir, normal, 'x', 'y', rad, width);
          uvs[j + 1] = 1.0 - _rbGetUv(faceDir, normal, 'y', 'x', rad, height);
        } else {
          faceDir.set(0, 0, -1);
          uvs[j] = _rbGetUv(faceDir, normal, 'x', 'y', rad, width);
          uvs[j + 1] = 1.0 - _rbGetUv(faceDir, normal, 'y', 'x', rad, height);
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Fast Tileable 2D Value Noise & Worley Noise for Procedural Textures
  // ---------------------------------------------------------------------------
  const PERM = new Uint8Array(512);
  (function initPerm() {
    let seed = 133742;
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const j = seed % (i + 1);
      const tmp = p[i];
      p[i] = p[j];
      p[j] = tmp;
    }
    for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
  })();

  function hash2(ix, iy, period) {
    const x = ((ix % period) + period) % period;
    const y = ((iy % period) + period) % period;
    return PERM[(PERM[x & 255] + (y & 255)) & 255] / 255;
  }

  function tileNoise(u, v, freq) {
    const x = u * freq;
    const y = v * freq;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const n00 = hash2(ix, iy, freq);
    const n10 = hash2(ix + 1, iy, freq);
    const n01 = hash2(ix, iy + 1, freq);
    const n11 = hash2(ix + 1, iy + 1, freq);
    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    return nx0 + (nx1 - nx0) * sy;
  }

  function tileFbm(u, v, baseFreq, octaves) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let f = baseFreq;
    for (let o = 0; o < octaves; o++) {
      sum += amp * tileNoise(u, v, f);
      norm += amp;
      amp *= 0.5;
      f *= 2;
    }
    return sum / norm;
  }

  const _worleyCache = {};
  function _buildWorleyLUT(cells) {
    const N = 256;
    const f1Arr = new Float32Array(N * N);
    const edgeArr = new Float32Array(N * N);
    const idArr = new Float32Array(N * N);
    for (let py = 0; py < N; py++) {
      const v = py / N;
      for (let px = 0; px < N; px++) {
        const u = px / N;
        const x = u * cells;
        const y = v * cells;
        const ix = Math.floor(x);
        const iy = Math.floor(y);
        let d1 = 99, d2 = 99, cellId = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const cx = ix + dx;
            const cy = iy + dy;
            const jx = hash2(cx * 3 + 7, cy * 5 + 11, cells * 8);
            const jy = hash2(cx * 7 + 19, cy * 3 + 23, cells * 8);
            const ppx = cx + 0.15 + 0.7 * jx;
            const ppy = cy + 0.15 + 0.7 * jy;
            const dist = Math.hypot(x - ppx, y - ppy);
            if (dist < d1) { d2 = d1; d1 = dist; cellId = jx; }
            else if (dist < d2) { d2 = dist; }
          }
        }
        const idx = py * N + px;
        f1Arr[idx] = d1;
        edgeArr[idx] = Math.min(1, d2 - d1);
        idArr[idx] = cellId;
      }
    }
    return { f1Arr, edgeArr, idArr };
  }

  function tileWorley(u, v, cells) {
    let lut = _worleyCache[cells];
    if (!lut) {
      lut = _worleyCache[cells] = _buildWorleyLUT(cells);
    }
    const px = ((Math.floor(u * 256) % 256) + 256) & 255;
    const py = ((Math.floor(v * 256) % 256) + 256) & 255;
    const idx = (py << 8) + px;
    return { f1: lut.f1Arr[idx], edge: lut.edgeArr[idx], id: lut.idArr[idx] };
  }

  function _unusedOldWorley(u, v, cells) {
    const x = u * cells;
    const y = v * cells;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    let d1 = 99;
    let d2 = 99;
    let cellId = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = ix + dx;
        const cy = iy + dy;
        const jx = hash2(cx * 3 + 7, cy * 5 + 11, cells * 8);
        const jy = hash2(cx * 7 + 19, cy * 3 + 23, cells * 8);
        const px = cx + 0.15 + 0.7 * jx;
        const py = cy + 0.15 + 0.7 * jy;
        const dist = Math.hypot(x - px, y - py);
        if (dist < d1) {
          d2 = d1;
          d1 = dist;
          cellId = jx;
        } else if (dist < d2) {
          d2 = dist;
        }
      }
    }
    return { f1: d1, edge: Math.min(1, d2 - d1), id: cellId };
  }

  function buildTextureTriplet(size, repeatX, repeatY, pixelFn) {
    const mapCanvas = document.createElement('canvas');
    const bumpCanvas = document.createElement('canvas');
    const roughCanvas = document.createElement('canvas');
    mapCanvas.width = bumpCanvas.width = roughCanvas.width = size;
    mapCanvas.height = bumpCanvas.height = roughCanvas.height = size;

    const mapCtx = mapCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const mapImg = mapCtx.createImageData(size, size);
    const bumpImg = bumpCtx.createImageData(size, size);
    const roughImg = roughCtx.createImageData(size, size);

    const mData = mapImg.data;
    const bData = bumpImg.data;
    const rData = roughImg.data;

    const out = { r: 0, g: 0, b: 0, height: 0.5, rough: 0.5 };
    const inv = 1 / size;

    for (let y = 0; y < size; y++) {
      const v = y * inv;
      for (let x = 0; x < size; x++) {
        const u = x * inv;
        pixelFn(u, v, out);
        const idx = (y * size + x) * 4;
        mData[idx] = out.r;
        mData[idx + 1] = out.g;
        mData[idx + 2] = out.b;
        mData[idx + 3] = 255;

        const hByte = Math.max(0, Math.min(255, Math.round(out.height * 255)));
        bData[idx] = bData[idx + 1] = bData[idx + 2] = hByte;
        bData[idx + 3] = 255;

        const rByte = Math.max(12, Math.min(255, Math.round(out.rough * 255)));
        rData[idx] = rData[idx + 1] = rData[idx + 2] = rByte;
        rData[idx + 3] = 255;
      }
    }

    mapCtx.putImageData(mapImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    const configure = (canvas, isSRGB) => {
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
      if (isSRGB && THREE.sRGBEncoding) {
        tex.encoding = THREE.sRGBEncoding;
      }
      tex.needsUpdate = true;
      return tex;
    };

    return {
      map: configure(mapCanvas, true),
      bumpMap: configure(bumpCanvas, false),
      roughnessMap: configure(roughCanvas, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 4. Eight Distinct Procedural Material Texture Generators
  // ---------------------------------------------------------------------------

  // (1) Cave Ground Cobblestone & Damp Moss Sediment — 1024x1024 REQUIRED
  function createCaveGroundTextures() {
    const palStoneA = oklchToRGB255(0.42, 0.045, 250);
    const palStoneB = oklchToRGB255(0.52, 0.060, 75);
    const palMortar = oklchToRGB255(0.17, 0.030, 240);
    const palMoss = oklchToRGB255(0.36, 0.095, 148);

    return buildTextureTriplet(1024, 6, 22, (u, v, out) => {
      const macro = tileFbm(u, v, 3, 3);
      const micro = tileFbm(u, v, 24, 3);
      const cell = tileWorley(u + 0.03 * (macro - 0.5), v + 0.03 * (micro - 0.5), 10);
      const cobbleMask = Math.min(1, cell.edge * 4.2);
      const mossPatch = Math.max(0, Math.min(1, (macro - 0.56) * 3.4 * (1 - cobbleMask * 0.45)));

      const mixT = cell.id * 0.7 + micro * 0.3;
      let cr = palStoneA[0] + (palStoneB[0] - palStoneA[0]) * mixT;
      let cg = palStoneA[1] + (palStoneB[1] - palStoneA[1]) * mixT;
      let cb = palStoneA[2] + (palStoneB[2] - palStoneA[2]) * mixT;

      cr = palMortar[0] + (cr - palMortar[0]) * cobbleMask;
      cg = palMortar[1] + (cg - palMortar[1]) * cobbleMask;
      cb = palMortar[2] + (cb - palMortar[2]) * cobbleMask;

      cr = cr + (palMoss[0] - cr) * mossPatch;
      cg = cg + (palMoss[1] - cg) * mossPatch;
      cb = cb + (palMoss[2] - cb) * mossPatch;

      const shade = 0.84 + 0.32 * micro;
      out.r = Math.min(240, Math.round(cr * shade));
      out.g = Math.min(240, Math.round(cg * shade));
      out.b = Math.min(240, Math.round(cb * shade));
      out.height = Math.max(0.05, Math.min(0.98, cobbleMask * 0.72 + micro * 0.28));
      const puddle = cobbleMask < 0.26 && macro < 0.48 ? 0.16 : 0.62 + 0.28 * mossPatch - 0.15 * (1 - micro);
      out.rough = Math.max(0.14, Math.min(0.95, puddle));
    });
  }

  // (2) Stratified Cave Rock & Pillars — 512x512
  function createCaveRockTextures(repeatX = 2, repeatY = 2, hueShift = 252, baseL = 0.32) {
    const darkRock = oklchToRGB255(baseL - 0.11, 0.035, hueShift);
    const midRock = oklchToRGB255(baseL, 0.045, hueShift - 12);
    const warmVein = oklchToRGB255(baseL + 0.11, 0.055, 72);

    return buildTextureTriplet(512, repeatX, repeatY, (u, v, out) => {
      const warp = tileFbm(u, v, 5, 3);
      const strata = 0.5 + 0.5 * Math.sin((v * 7.0 + warp * 1.9) * Math.PI * 2);
      const grit = tileFbm(u, v, 18, 3);
      const crackCell = tileWorley(u, v, 6);
      const fissure = Math.min(1, crackCell.edge * 5.2);

      const t = strata * 0.55 + grit * 0.45;
      let r = darkRock[0] + (midRock[0] - darkRock[0]) * t;
      let g = darkRock[1] + (midRock[1] - darkRock[1]) * t;
      let b = darkRock[2] + (midRock[2] - darkRock[2]) * t;

      const veinAmt = Math.max(0, (strata - 0.72) * 2.2) * grit;
      r += (warmVein[0] - r) * veinAmt;
      g += (warmVein[1] - g) * veinAmt;
      b += (warmVein[2] - b) * veinAmt;

      const creviceShade = 0.52 + 0.48 * fissure;
      out.r = Math.round(r * creviceShade);
      out.g = Math.round(g * creviceShade);
      out.b = Math.round(b * creviceShade);
      out.height = Math.max(0.04, Math.min(0.98, fissure * (0.55 + 0.3 * strata + 0.15 * grit)));
      out.rough = Math.max(0.35, Math.min(0.96, 0.88 - 0.25 * veinAmt - 0.12 * (1 - fissure)));
    });
  }

  // (3) Cedar Wood Planks (Raft, Oar, Pier, Log Shutter) — 512x512
  function createWoodPlankTextures() {
    const woodDark = oklchToRGB255(0.36, 0.085, 54);
    const woodLight = oklchToRGB255(0.55, 0.105, 66);
    const grooveCol = oklchToRGB255(0.20, 0.05, 48);

    return buildTextureTriplet(512, 2, 2, (u, v, out) => {
      const planks = 4;
      const pv = (v * planks) % 1;
      const plankIdx = Math.floor(v * planks);
      const seam = Math.min(pv, 1 - pv);
      const seamMask = Math.min(1, seam * 24);

      const n1 = tileFbm(u + plankIdx * 0.27, v * 0.35, 6, 3);
      const ring = 0.5 + 0.5 * Math.sin((v * 26 + n1 * 7.5 + plankIdx * 1.3) * Math.PI * 2);
      const fiber = tileNoise(u * 4, v, 32);
      const grain = ring * 0.68 + fiber * 0.32;

      let r = woodDark[0] + (woodLight[0] - woodDark[0]) * grain;
      let g = woodDark[1] + (woodLight[1] - woodDark[1]) * grain;
      let b = woodDark[2] + (woodLight[2] - woodDark[2]) * grain;

      r = grooveCol[0] + (r - grooveCol[0]) * seamMask;
      g = grooveCol[1] + (g - grooveCol[1]) * seamMask;
      b = grooveCol[2] + (b - grooveCol[2]) * seamMask;

      out.r = Math.round(r);
      out.g = Math.round(g);
      out.b = Math.round(b);
      out.height = seamMask * (0.58 + 0.32 * grain);
      out.rough = 0.52 + 0.30 * (1 - grain) + (1 - seamMask) * 0.12;
    });
  }

  // (4) Woven Adventure Fabric (Glowing Backpack, Explorer Cloak & Hat) — 512x512
  function createWovenFabricTextures(L = 0.54, C = 0.12, h = 48) {
    const threadA = oklchToRGB255(L, C, h);
    const threadB = oklchToRGB255(Math.max(0.18, L - 0.11), C * 0.9, h - 8);
    const highlight = oklchToRGB255(Math.min(0.82, L + 0.10), C * 0.75, h + 6);

    return buildTextureTriplet(512, 3, 3, (u, v, out) => {
      const wx = 0.5 + 0.5 * Math.sin(u * 64 * Math.PI * 2);
      const wy = 0.5 + 0.5 * Math.sin(v * 64 * Math.PI * 2);
      const checker = ((Math.floor(u * 64) + Math.floor(v * 64)) & 1) === 0;
      const weave = checker ? wx * 0.8 + 0.2 : wy * 0.8 + 0.2;
      const fold = tileFbm(u, v, 4, 3);

      let r = threadB[0] + (threadA[0] - threadB[0]) * weave;
      let g = threadB[1] + (threadA[1] - threadB[1]) * weave;
      let b = threadB[2] + (threadA[2] - threadB[2]) * weave;

      const sheen = Math.max(0, fold - 0.55) * 1.1;
      r += (highlight[0] - r) * sheen;
      g += (highlight[1] - g) * sheen;
      b += (highlight[2] - b) * sheen;

      out.r = Math.round(r);
      out.g = Math.round(g);
      out.b = Math.round(b);
      out.height = 0.35 + 0.45 * weave + 0.2 * fold;
      out.rough = 0.72 + 0.22 * (1 - weave);
    });
  }

  // (5) Brushed Antique Brass Metal (Lantern Cap, Ring, Clasps) — 512x512
  function createAgedBrassTextures() {
    const brassBright = oklchToRGB255(0.74, 0.135, 82);
    const brassPatina = oklchToRGB255(0.46, 0.085, 68);

    return buildTextureTriplet(512, 2, 2, (u, v, out) => {
      const brush = tileNoise(u * 0.25, v * 4, 48);
      const patina = tileFbm(u, v, 6, 3);
      const scratch = Math.abs(tileNoise(u * 2, v * 2, 24) - 0.5) < 0.03 ? 0.25 : 0;
      const t = Math.max(0, Math.min(1, 0.35 + 0.45 * patina + 0.2 * brush - scratch));

      out.r = Math.round(brassPatina[0] + (brassBright[0] - brassPatina[0]) * t);
      out.g = Math.round(brassPatina[1] + (brassBright[1] - brassPatina[1]) * t);
      out.b = Math.round(brassPatina[2] + (brassBright[2] - brassPatina[2]) * t);
      out.height = 0.45 + 0.35 * brush - scratch;
      out.rough = 0.22 + 0.34 * (1 - t) + scratch * 0.5;
    });
  }

  // (6) Subterranean Lake Water Ripples & Caustics — 512x512
  function createWaterRippleTextures() {
    const deepWater = oklchToRGB255(0.24, 0.075, 232);
    const causticCol = oklchToRGB255(0.56, 0.115, 204);

    return buildTextureTriplet(512, 8, 10, (u, v, out) => {
      const w1 = tileFbm(u, v, 6, 3);
      const cell = tileWorley(u + 0.06 * w1, v - 0.05 * w1, 7);
      const ripple = 0.5 + 0.5 * Math.sin((u * 5 + v * 6 + w1 * 1.8) * Math.PI * 2);
      const caustic = Math.pow(Math.max(0, 1 - cell.edge * 2.3), 2.2);
      const mix = Math.min(1, caustic * 0.65 + ripple * 0.25);

      out.r = Math.round(deepWater[0] + (causticCol[0] - deepWater[0]) * mix);
      out.g = Math.round(deepWater[1] + (causticCol[1] - deepWater[1]) * mix);
      out.b = Math.round(deepWater[2] + (causticCol[2] - deepWater[2]) * mix);
      out.height = 0.3 + 0.45 * ripple + 0.25 * caustic;
      out.rough = 0.06 + 0.14 * (1 - ripple);
    });
  }

  // (7) Faceted Crystal & Glass Striations — 512x512
  function createCrystalFacetTextures(L = 0.72, C = 0.15, h = 195) {
    const core = oklchToRGB255(L, C, h);
    const deep = oklchToRGB255(Math.max(0.28, L - 0.20), Math.min(0.18, C * 1.1), h - 10);
    const prism = oklchToRGB255(Math.min(0.85, L + 0.11), C * 0.7, h + 18);

    return buildTextureTriplet(512, 1, 1, (u, v, out) => {
      const cell = tileWorley(u, v, 5);
      const stria = 0.5 + 0.5 * Math.sin((v * 18 + cell.id * 4) * Math.PI * 2);
      const facetEdge = Math.pow(Math.max(0, 1 - cell.edge * 3.4), 2.0);
      const t = cell.id * 0.65 + stria * 0.35;

      let r = deep[0] + (core[0] - deep[0]) * t;
      let g = deep[1] + (core[1] - deep[1]) * t;
      let b = deep[2] + (core[2] - deep[2]) * t;

      r += (prism[0] - r) * facetEdge * 0.75;
      g += (prism[1] - g) * facetEdge * 0.75;
      b += (prism[2] - b) * facetEdge * 0.75;

      out.r = Math.round(r);
      out.g = Math.round(g);
      out.b = Math.round(b);
      out.height = 0.4 + 0.4 * cell.id + 0.2 * facetEdge;
      out.rough = 0.10 + 0.18 * (1 - stria) + 0.12 * facetEdge;
    });
  }

  // (8) Soft Organic Plush / Skin / Mushroom Cap / Moss — 512x512
  function createOrganicTextures(L = 0.64, C = 0.12, h = 55, spotMode = false) {
    const base = oklchToRGB255(L, C, h);
    const shade = oklchToRGB255(Math.max(0.20, L - 0.12), C * 1.05, h - 8);
    const spotCol = oklchToRGB255(Math.min(0.84, L + 0.16), C * 0.45, h + 15);

    return buildTextureTriplet(512, 2, 2, (u, v, out) => {
      const velvet = tileFbm(u, v, 16, 3);
      const macro = tileFbm(u, v, 4, 2);
      const t = 0.3 + 0.5 * velvet + 0.2 * macro;

      let r = shade[0] + (base[0] - shade[0]) * t;
      let g = shade[1] + (base[1] - shade[1]) * t;
      let b = shade[2] + (base[2] - shade[2]) * t;

      let spotMask = 0;
      if (spotMode) {
        const cell = tileWorley(u, v, 5);
        spotMask = cell.f1 < 0.21 ? Math.min(1, (0.21 - cell.f1) * 12) : 0;
        r += (spotCol[0] - r) * spotMask;
        g += (spotCol[1] - g) * spotMask;
        b += (spotCol[2] - b) * spotMask;
      }

      out.r = Math.round(r);
      out.g = Math.round(g);
      out.b = Math.round(b);
      out.height = 0.42 + 0.38 * velvet + 0.18 * spotMask;
      out.rough = spotMode ? 0.48 + 0.25 * (1 - spotMask) : 0.66 + 0.22 * (1 - velvet);
    });
  }

  function createContactShadowTexture() {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.05, size / 2, size / 2, size * 0.48);
    grad.addColorStop(0.0, 'rgba(4, 6, 14, 0.78)');
    grad.addColorStop(0.45, 'rgba(5, 7, 16, 0.46)');
    grad.addColorStop(0.78, 'rgba(6, 8, 18, 0.14)');
    grad.addColorStop(1.0, 'rgba(6, 8, 18, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function createSkyVaultGradientTexture() {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 512;
    const ctx = c.getContext('2d');
    for (let y = 0; y < 512; y++) {
      const t = y / 511;
      const L = 0.24 * Math.pow(1 - t, 1.7) + 0.07;
      const C = 0.055 * (1 - t * 0.45);
      const h = 235 + 28 * t;
      ctx.fillStyle = oklchToCSS(L, C, h);
      ctx.fillRect(0, y, 64, 1);
    }
    const tex = new THREE.CanvasTexture(c);
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  // ---------------------------------------------------------------------------
  // 5. Complete Material Library Builder
  // ---------------------------------------------------------------------------
  function createMaterialLibrary() {
    // 9 distinct procedural base texture triplets (1024x1024 ground + eight 512x512 material types)
    // Tinted per-material with gamut-mapped OKLCH colors for <450ms instant startup on iPad & Desktop!
    const baseGround = createCaveGroundTextures();                          // 1024x1024
    const baseRock = createCaveRockTextures(2, 2, 254, 0.44);               // 512x512
    const baseWarmStone = createCaveRockTextures(1, 2, 68, 0.50);           // 512x512
    const baseWood = createWoodPlankTextures();                             // 512x512
    const baseFabric = createWovenFabricTextures(0.76, 0.03, 75);           // 512x512 neutral weave
    const baseBrass = createAgedBrassTextures();                            // 512x512
    const baseWater = createWaterRippleTextures();                          // 512x512
    const baseCrystal = createCrystalFacetTextures(0.78, 0.04, 210);        // 512x512 neutral facet
    const baseOrganicVelvet = createOrganicTextures(0.76, 0.03, 70, false); // 512x512 soft organic grain
    const baseOrganicSpotted = createOrganicTextures(0.74, 0.04, 60, true); // 512x512 spotted organic cap

    const texSets = {
      caveGround: baseGround,
      caveRock: baseRock,
      caveArchStone: baseWarmStone,
      woodPlank: baseWood,
      backpackCloth: baseFabric,
      cloakCloth: baseFabric,
      hatCloth: baseFabric,
      agedBrass: baseBrass,
      waterRipple: baseWater,
      glassCrystal: baseCrystal,
      crystalNeutral: baseCrystal,
      gemAmber: baseCrystal,
      gemEmerald: baseCrystal,
      gemSapphire: baseCrystal,
      gemRose: baseCrystal,
      explorerSkin: baseOrganicVelvet,
      mushroomCap: baseOrganicSpotted,
      nightMushroom: baseOrganicSpotted,
      glowMoss: baseOrganicVelvet,
      moleFur: baseOrganicVelvet,
      rabbitLizard: baseOrganicVelvet,
      frogSkin: baseOrganicSpotted,
      otterFur: baseOrganicVelvet,
      rockBear: baseOrganicVelvet,
      owlSquirrel: baseOrganicSpotted
    };

    const makeStd = (set, opts) => new THREE.MeshStandardMaterial(Object.assign({
      map: set.map,
      bumpMap: set.bumpMap,
      bumpScale: 0.04,
      roughnessMap: set.roughnessMap,
      roughness: 0.75,
      metalness: 0.05
    }, opts || {}));

    const makePhys = (set, opts) => new THREE.MeshPhysicalMaterial(Object.assign({
      map: set.map,
      bumpMap: set.bumpMap,
      bumpScale: 0.02,
      roughnessMap: set.roughnessMap,
      roughness: 0.2,
      metalness: 0.05,
      clearcoat: 0.85,
      clearcoatRoughness: 0.15
    }, opts || {}));

    const materials = {
      caveGround: makeStd(texSets.caveGround, { bumpScale: 0.085, roughness: 0.82, metalness: 0.04 }),
      caveRock: makeStd(texSets.caveRock, { bumpScale: 0.09, roughness: 0.86, metalness: 0.06 }),
      bridgeStone: makeStd(texSets.caveArchStone, { bumpScale: 0.065, roughness: 0.74, metalness: 0.08 }),
      raftWood: makeStd(texSets.woodPlank, { bumpScale: 0.055, roughness: 0.70, metalness: 0.04 }),
      lanternBrass: makeStd(texSets.agedBrass, { bumpScale: 0.025, roughness: 0.30, metalness: 0.86, envMapIntensity: 1.35 }),
      lanternGlass: makePhys(texSets.glassCrystal, {
        transparent: true,
        opacity: 0.44,
        roughness: 0.12,
        metalness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.5,
        depthWrite: false
      }),
      lakeWater: makePhys(texSets.waterRipple, {
        bumpScale: 0.045,
        roughness: 0.10,
        metalness: 0.18,
        clearcoat: 0.95,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.45,
        transparent: true,
        opacity: 0.90
      }),
      backpackCloth: makeStd(texSets.backpackCloth, {
        color: oklchToThreeColor(0.62, 0.14, 52),
        bumpScale: 0.035,
        roughness: 0.82,
        metalness: 0.02,
        emissive: oklchToThreeColor(0.45, 0.12, 65),
        emissiveIntensity: 0.08
      }),
      explorerCloak: makeStd(texSets.cloakCloth, { color: oklchToThreeColor(0.54, 0.12, 232), bumpScale: 0.03, roughness: 0.84, metalness: 0.02 }),
      explorerHat: makeStd(texSets.hatCloth, { color: oklchToThreeColor(0.68, 0.145, 74), bumpScale: 0.03, roughness: 0.80, metalness: 0.03 }),
      explorerSkin: makeStd(texSets.explorerSkin, { color: oklchToThreeColor(0.78, 0.075, 58), bumpScale: 0.012, roughness: 0.64, metalness: 0.01 }),
      eyeDark: makeStd(texSets.caveRock, {
        color: oklchToThreeColor(0.18, 0.02, 250),
        bumpScale: 0.005,
        roughness: 0.18,
        metalness: 0.1
      }),
      gemAmber: makePhys(texSets.gemAmber, {
        color: oklchToThreeColor(0.78, 0.16, 78),
        emissive: oklchToThreeColor(0.72, 0.16, 78),
        emissiveIntensity: 0.55,
        roughness: 0.16,
        metalness: 0.12,
        envMapIntensity: 1.4
      }),
      gemEmerald: makePhys(texSets.gemEmerald, {
        color: oklchToThreeColor(0.72, 0.16, 154),
        emissive: oklchToThreeColor(0.68, 0.16, 154),
        emissiveIntensity: 0.55,
        roughness: 0.16,
        metalness: 0.12,
        envMapIntensity: 1.4
      }),
      gemSapphire: makePhys(texSets.gemSapphire, {
        color: oklchToThreeColor(0.68, 0.16, 248),
        emissive: oklchToThreeColor(0.62, 0.16, 248),
        emissiveIntensity: 0.58,
        roughness: 0.16,
        metalness: 0.12,
        envMapIntensity: 1.4
      }),
      gemRose: makePhys(texSets.gemRose, {
        color: oklchToThreeColor(0.74, 0.15, 348),
        emissive: oklchToThreeColor(0.70, 0.15, 348),
        emissiveIntensity: 0.55,
        roughness: 0.16,
        metalness: 0.12,
        envMapIntensity: 1.4
      }),
      gateCrystalBase: makePhys(texSets.crystalNeutral, {
        color: oklchToThreeColor(0.70, 0.12, 205),
        emissive: oklchToThreeColor(0.45, 0.10, 210),
        emissiveIntensity: 0.24,
        roughness: 0.18,
        metalness: 0.14,
        transparent: true,
        opacity: 0.92,
        envMapIntensity: 1.45
      }),
      mushroomCapRed: makeStd(texSets.mushroomCap, { color: oklchToThreeColor(0.62, 0.16, 28), bumpScale: 0.025, roughness: 0.58, metalness: 0.02 }),
      nightMushroomBiolum: makeStd(texSets.nightMushroom, {
        color: oklchToThreeColor(0.68, 0.14, 192),
        bumpScale: 0.025,
        roughness: 0.52,
        metalness: 0.03,
        emissive: oklchToThreeColor(0.62, 0.14, 192),
        emissiveIntensity: 0.42
      }),
      glowMoss: makeStd(texSets.glowMoss, {
        color: oklchToThreeColor(0.60, 0.14, 146),
        bumpScale: 0.04,
        roughness: 0.78,
        metalness: 0.01,
        emissive: oklchToThreeColor(0.54, 0.13, 148),
        emissiveIntensity: 0.28
      }),
      creatureMole: makeStd(texSets.moleFur, { color: oklchToThreeColor(0.50, 0.08, 52), bumpScale: 0.03, roughness: 0.76, metalness: 0.02 }),
      creatureRabbitLizard: makeStd(texSets.rabbitLizard, { color: oklchToThreeColor(0.72, 0.12, 128), bumpScale: 0.025, roughness: 0.68, metalness: 0.02 }),
      creatureFrog: makeStd(texSets.frogSkin, { color: oklchToThreeColor(0.66, 0.145, 142), bumpScale: 0.025, roughness: 0.42, metalness: 0.04 }),
      creatureOtter: makeStd(texSets.otterFur, { color: oklchToThreeColor(0.56, 0.10, 62), bumpScale: 0.03, roughness: 0.72, metalness: 0.02 }),
      creatureRockBear: makeStd(texSets.rockBear, { color: oklchToThreeColor(0.64, 0.10, 78), bumpScale: 0.035, roughness: 0.74, metalness: 0.04 }),
      creatureOwlSquirrel: makeStd(texSets.owlSquirrel, { color: oklchToThreeColor(0.64, 0.11, 295), bumpScale: 0.03, roughness: 0.74, metalness: 0.02 }),
      fireflyGlow: makeStd(texSets.gemAmber, {
        emissive: oklchToThreeColor(0.82, 0.16, 82),
        emissiveIntensity: 1.35,
        roughness: 0.25,
        metalness: 0.05
      }),
      fireflyWing: makePhys(texSets.glassCrystal, {
        transparent: true,
        opacity: 0.62,
        emissive: oklchToThreeColor(0.75, 0.08, 86),
        emissiveIntensity: 0.35,
        roughness: 0.15
      }),
      crackGlow: makeStd(texSets.gemAmber, {
        emissive: oklchToThreeColor(0.78, 0.16, 76),
        emissiveIntensity: 0.95,
        roughness: 0.32
      }),
      shadowSilhouette: makeStd(texSets.caveRock, {
        color: oklchToThreeColor(0.08, 0.02, 255),
        bumpScale: 0.01,
        roughness: 0.95,
        metalness: 0.0,
        transparent: true,
        opacity: 0.88
      }),
      lanternBeamCone: new THREE.MeshBasicMaterial({
        map: createContactShadowTexture(),
        color: oklchToHex(0.84, 0.15, 78),
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide
      }),
      contactShadow: new THREE.MeshBasicMaterial({
        map: createContactShadowTexture(),
        transparent: true,
        depthWrite: false,
        opacity: 0.88
      }),
      skyVault: new THREE.MeshBasicMaterial({
        map: createSkyVaultGradientTexture(),
        side: THREE.BackSide,
        depthWrite: false,
        fog: false
      })
    };

    return { materials, texSets };
  }

  global.CaveTextures = {
    oklchToRGB255,
    oklchToHex,
    oklchToCSS,
    oklchToThreeColor,
    CaveRoomEnvironment,
    RoundedBoxGeometry,
    createMaterialLibrary,
    createContactShadowTexture
  };
})(window);
