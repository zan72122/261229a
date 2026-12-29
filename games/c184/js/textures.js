/* global THREE */
/**
 * js/textures.js
 * v2 Visual Overhaul (High-Speed Sub-Pixel Continuous Multi-Rate PBR Engine):
 * - Gamut-mapped OKLCH color engine supporting true deep darks (L down to 0.008)
 * - Calibrated dark-cavern CaveRoomEnvironment (0.35x panel/light luminance so unlit rock stays truly dark while water/brass/crystal catch crisp speculars)
 * - RoundedBoxGeometry for Three.js r128
 * - Continuous (zero nearest-neighbor LUT!) bilinearly interpolated float fields + direct per-pixel high-frequency micro-grain for <250ms total texture generation on iPad & Desktop
 * - Tangent-space normalMap (3x3 Sobel central difference with wrap-around) + roughnessMap + sRGB map triplet builder with trilinear mipmaps & anisotropy=8
 * - Multi-hierarchy stratified & fault-cracked cave rock (1024x1024, zero hexagonal Worley scales!), damp cave earth (1024x1024), chiseled flagstone, fluted wet dripstone, mirror puddle water, woven wool/twill fabrics, oiled leather, hair strands, directional fur, mushroom gills, pumice, wood end-grain & braided hemp rope
 * - Dedicated Genji-firefly yellow-green bioluminescent core, exponential radial halo (128x128), and spindle motion trail (64x128) textures
 */
(function (global) {
  'use strict';

  // ---------------------------------------------------------------------------
  // 1. OKLCH Color Engine with Binary-Search Gamut Mapping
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
    const clampedL = Math.max(0.008, Math.min(0.94, L));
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
      for (let i = 0; i < 12; i++) {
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
  // 2. Calibrated CaveRoomEnvironment (0.35x panel luminance) & RoundedBoxGeometry
  // ---------------------------------------------------------------------------
  class CaveRoomEnvironment extends THREE.Scene {
    constructor() {
      super();
      const geometry = new THREE.BoxGeometry(1, 1, 1);
      geometry.deleteAttribute('uv');

      const roomMaterial = new THREE.MeshStandardMaterial({
        color: oklchToHex(0.085, 0.025, 254),
        roughness: 0.92,
        metalness: 0.02,
        side: THREE.BackSide
      });
      const boxMaterial = new THREE.MeshStandardMaterial({
        color: oklchToHex(0.14, 0.035, 246),
        roughness: 0.76,
        metalness: 0.06
      });

      // Scaled by 0.35x (12 * 0.35 = 4.2) so dark cavern rock/floor never wash out in gray ambient
      const mainLight = new THREE.PointLight(oklchToHex(0.80, 0.13, 76), 4.2, 30, 2);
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

      const warmAmber = oklchToHex(0.80, 0.145, 74);
      const fireflyGreen = oklchToHex(0.78, 0.18, 132);
      const coolCyan = oklchToHex(0.70, 0.115, 212);

      const panels = [
        [[-16.1, 14.3, 8.2], [0.1, 2.5, 2.8], warmAmber, 4.2 * 0.35],
        [[-16.1, 18.0, -8.2], [0.1, 2.5, 2.8], coolCyan, 3.6 * 0.35],
        [[14.9, 12.2, -1.8], [0.15, 4.3, 6.3], warmAmber, 2.5 * 0.35],
        [[-0.46, 8.9, 14.5], [4.4, 5.4, 0.1], coolCyan, 3.2 * 0.35],
        [[3.2, 11.5, -12.5], [2.5, 2.0, 0.1], fireflyGreen, 2.6 * 0.35],
        [[0.0, 20.0, 0.0], [2.2, 0.1, 2.2], warmAmber, 5.5 * 0.35]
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
        normal.x -= Math.sign(normal.x) * halfSeg;
        normal.y -= Math.sign(normal.y) * halfSeg;
        normal.z -= Math.sign(normal.z) * halfSeg;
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
  // 3. Fast Continuous Noise & Sub-Pixel Bilinear Multi-Rate Field Engine
  // ---------------------------------------------------------------------------
  const PERM = new Uint8Array(512);
  const PERM_F = new Float32Array(256);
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
    for (let i = 0; i < 256; i++) PERM_F[i] = p[i] / 255.0;
  })();

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  function smoothstep(e0, e1, x) {
    const t = clamp01((x - e0) / (e1 - e0));
    return t * t * (3 - 2 * t);
  }

  // Ultra-fast bitwise power-of-2 tileable value noise (freqX, freqY must be powers of 2: 2,4,8,16,32,64,128)
  function fastNoisePow2(u, v, freqX, freqY, salt) {
    const maskX = freqX - 1;
    const maskY = freqY - 1;
    const x = (u - Math.floor(u)) * freqX;
    const y = (v - Math.floor(v)) * freqY;
    const ix = x | 0;
    const iy = y | 0;
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);

    const x0 = (ix & maskX) + salt;
    const x1 = ((ix + 1) & maskX) + salt;
    const y0 = iy & maskY;
    const y1 = (iy + 1) & maskY;

    const px0 = PERM[x0 & 255];
    const px1 = PERM[x1 & 255];
    const n00 = PERM_F[(px0 + y0) & 255];
    const n10 = PERM_F[(px1 + y0) & 255];
    const n01 = PERM_F[(px0 + y1) & 255];
    const n11 = PERM_F[(px1 + y1) & 255];

    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    return nx0 + (nx1 - nx0) * sy;
  }

  function hash2Aniso(ix, iy, px, py, salt) {
    let x = ix % px;
    if (x < 0) x += px;
    let y = iy % py;
    if (y < 0) y += py;
    return PERM_F[(PERM[(x + salt) & 255] + y) & 255];
  }

  function tileNoiseAniso(u, v, freqX, freqY, salt = 0) {
    if (((freqX & (freqX - 1)) === 0) && ((freqY & (freqY - 1)) === 0)) {
      return fastNoisePow2(u, v, freqX, freqY, salt);
    }
    const x = u * freqX;
    const y = v * freqY;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const n00 = hash2Aniso(ix, iy, freqX, freqY, salt);
    const n10 = hash2Aniso(ix + 1, iy, freqX, freqY, salt);
    const n01 = hash2Aniso(ix, iy + 1, freqX, freqY, salt);
    const n11 = hash2Aniso(ix + 1, iy + 1, freqX, freqY, salt);
    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    return nx0 + (nx1 - nx0) * sy;
  }

  function tileNoise(u, v, freq) {
    return tileNoiseAniso(u, v, freq, freq, 0);
  }

  function tileFbm(u, v, baseFreq, octaves) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let f = baseFreq;
    for (let o = 0; o < octaves; o++) {
      sum += amp * tileNoiseAniso(u, v, f, f, o * 37);
      norm += amp;
      amp *= 0.5;
      f *= 2;
    }
    return sum / norm;
  }

  function tileFbmAniso(u, v, freqX, freqY, octaves, saltBase = 11) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let fx = freqX;
    let fy = freqY;
    for (let o = 0; o < octaves; o++) {
      sum += amp * tileNoiseAniso(u, v, fx, fy, saltBase + o * 43);
      norm += amp;
      amp *= 0.5;
      fx *= 2;
      fy *= 2;
    }
    return sum / norm;
  }

  function tileRidgedAniso(u, v, freqX, freqY, octaves, sharpness = 3.4, salt = 71) {
    let sum = 0;
    let amp = 0.55;
    let norm = 0;
    let fx = freqX;
    let fy = freqY;
    let weight = 1.0;
    for (let o = 0; o < octaves; o++) {
      const n = tileNoiseAniso(u, v, fx, fy, salt + o * 29);
      let signal = 1.0 - Math.abs(2.0 * n - 1.0);
      signal = Math.pow(Math.max(0, signal), sharpness);
      signal *= weight;
      weight = clamp01(signal * 1.85);
      sum += signal * amp;
      norm += amp;
      amp *= 0.5;
      fx *= 2;
      fy *= 2;
    }
    return sum / norm;
  }

  // Bakes a power-of-2 Float32 scalar field and evaluates it with continuous sub-pixel bilinear interpolation
  // (Zero nearest-neighbor stair-stepping; accelerates smooth domain-warp & cellular fields by 16x-30x!)
  function bakeScalarField(gridN, evalFn) {
    const arr = new Float32Array(gridN * gridN);
    const inv = 1.0 / gridN;
    for (let y = 0; y < gridN; y++) {
      const v = y * inv;
      const off = y * gridN;
      for (let x = 0; x < gridN; x++) {
        arr[off + x] = evalFn(x * inv, v);
      }
    }
    return arr;
  }

  function sampleBilinear(field, gridN, u, v) {
    const mask = gridN - 1;
    const x = (u - Math.floor(u)) * gridN;
    const y = (v - Math.floor(v)) * gridN;
    const ix0 = x | 0;
    const iy0 = y | 0;
    const fx = x - ix0;
    const fy = y - iy0;
    const ix1 = (ix0 + 1) & mask;
    const iy1 = (iy0 + 1) & mask;
    const r0 = (iy0 & mask) * gridN;
    const r1 = iy1 * gridN;
    const c0 = ix0 & mask;
    const v00 = field[r0 + c0];
    const v10 = field[r0 + ix1];
    const v01 = field[r1 + c0];
    const v11 = field[r1 + ix1];
    return (v00 + (v10 - v00) * fx) * (1.0 - fy) + (v01 + (v11 - v01) * fx) * fy;
  }

  // Continuous Worley field baker (evaluated smoothly via bilinear interpolation — NEVER nearest-neighbor!)
  function bakeWorleyField(gridN, cellsX, cellsY, jitter = 0.72) {
    const f1Field = new Float32Array(gridN * gridN);
    const edgeField = new Float32Array(gridN * gridN);
    const idField = new Float32Array(gridN * gridN);
    const inv = 1.0 / gridN;
    const margin = 0.5 * (1.0 - jitter);

    for (let py = 0; py < gridN; py++) {
      const v = py * inv;
      const y = v * cellsY;
      const iy = Math.floor(y);
      const rowOff = py * gridN;
      for (let px = 0; px < gridN; px++) {
        const u = px * inv;
        const x = u * cellsX;
        const ix = Math.floor(x);
        let d1 = 99.0;
        let d2 = 99.0;
        let cellId = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const cy = iy + dy;
          for (let dx = -1; dx <= 1; dx++) {
            const cx = ix + dx;
            const jx = hash2Aniso(cx * 3 + 7, cy * 5 + 11, cellsX * 3, cellsY * 5, 19);
            const jy = hash2Aniso(cx * 7 + 19, cy * 3 + 23, cellsX * 7, cellsY * 3, 53);
            const fx = cx + margin + jitter * jx;
            const fy = cy + margin + jitter * jy;
            const ddx = x - fx;
            const ddy = y - fy;
            const dist = Math.sqrt(ddx * ddx + ddy * ddy);
            if (dist < d1) {
              d2 = d1;
              d1 = dist;
              cellId = jx;
            } else if (dist < d2) {
              d2 = dist;
            }
          }
        }
        const idx = rowOff + px;
        f1Field[idx] = d1;
        edgeField[idx] = Math.min(1.0, d2 - d1);
        idField[idx] = cellId;
      }
    }
    return { gridN, f1Field, edgeField, idField };
  }

  /**
   * Builds PBR { map, normalMap, roughnessMap } triplet with 3x3 wrapped Sobel tangent-space normals.
   */
  function buildTextureTriplet(size, repeatX, repeatY, pixelFn, normalStrength = 2.4) {
    const mapCanvas = document.createElement('canvas');
    const normCanvas = document.createElement('canvas');
    const roughCanvas = document.createElement('canvas');
    mapCanvas.width = normCanvas.width = roughCanvas.width = size;
    mapCanvas.height = normCanvas.height = roughCanvas.height = size;

    const mapCtx = mapCanvas.getContext('2d');
    const normCtx = normCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const mapImg = mapCtx.createImageData(size, size);
    const normImg = normCtx.createImageData(size, size);
    const roughImg = roughCtx.createImageData(size, size);

    const mData = mapImg.data;
    const nData = normImg.data;
    const rData = roughImg.data;
    const heightBuf = new Float32Array(size * size);

    const out = { r: 0, g: 0, b: 0, height: 0.5, rough: 0.5 };
    const inv = 1.0 / size;

    for (let y = 0; y < size; y++) {
      const v = y * inv;
      const rowOff = y * size;
      for (let x = 0; x < size; x++) {
        const u = x * inv;
        pixelFn(u, v, out);
        const pIdx = rowOff + x;
        const idx = pIdx << 2;
        mData[idx] = out.r;
        mData[idx + 1] = out.g;
        mData[idx + 2] = out.b;
        mData[idx + 3] = 255;

        heightBuf[pIdx] = out.height;

        const rByte = Math.max(5, Math.min(255, Math.round(out.rough * 255)));
        rData[idx] = rData[idx + 1] = rData[idx + 2] = rByte;
        rData[idx + 3] = 255;
      }
    }

    const mask = size - 1;
    for (let y = 0; y < size; y++) {
      const rTop = ((y - 1) & mask) * size;
      const rMid = y * size;
      const rBot = ((y + 1) & mask) * size;

      for (let x = 0; x < size; x++) {
        const xm1 = (x - 1) & mask;
        const xp1 = (x + 1) & mask;

        const tl = heightBuf[rTop + xm1];
        const t = heightBuf[rTop + x];
        const tr = heightBuf[rTop + xp1];
        const l = heightBuf[rMid + xm1];
        const r = heightBuf[rMid + xp1];
        const bl = heightBuf[rBot + xm1];
        const b = heightBuf[rBot + x];
        const br = heightBuf[rBot + xp1];

        const dX = ((tr + 2.0 * r + br) - (tl + 2.0 * l + bl)) * normalStrength;
        const dY = ((bl + 2.0 * b + br) - (tl + 2.0 * t + tr)) * normalStrength;

        const nx = -dX;
        const ny = dY;
        const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + 1.0);

        const idx = (rMid + x) << 2;
        nData[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
        nData[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
        nData[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
        nData[idx + 3] = 255;
      }
    }

    mapCtx.putImageData(mapImg, 0, 0);
    normCtx.putImageData(normImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    const configure = (canvas, isSRGB) => {
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = 8;
      if (isSRGB && THREE.sRGBEncoding) {
        tex.encoding = THREE.sRGBEncoding;
      }
      tex.needsUpdate = true;
      return tex;
    };

    const normalMap = configure(normCanvas, false);
    return {
      map: configure(mapCanvas, true),
      normalMap,
      bumpMap: normalMap,
      roughnessMap: configure(roughCanvas, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 4. Multi-Hierarchy Procedural PBR Texture Generators
  // ---------------------------------------------------------------------------

  // (1) Damp Cave Earth, Gravel & Mossy Mud Base Floor — 1024x1024, repeat(3, 11) (Zero Worley hex tiles!)
  function createCaveGroundTextures() {
    const soilDark = oklchToRGB255(0.12, 0.030, 245);
    const soilMid = oklchToRGB255(0.20, 0.042, 72);
    const gravelWarm = oklchToRGB255(0.26, 0.048, 66);
    const dampMoss = oklchToRGB255(0.19, 0.060, 145);

    const N = 256;
    const warpXField = bakeScalarField(128, (u, v) => tileFbm(u, v, 2, 2) - 0.5);
    const warpYField = bakeScalarField(128, (u, v) => tileFbm(u + 0.41, v + 0.17, 2, 2) - 0.5);
    const macroField = bakeScalarField(N, (u, v) => tileFbm(u, v, 4, 3));
    const mossField = bakeScalarField(128, (u, v) => tileFbm(u + 0.2, v - 0.15, 4, 2));
    const gravelField = bakeScalarField(N, (u, v) => tileFbm(u, v, 16, 2));

    return buildTextureTriplet(1024, 3, 11, (u, v, out) => {
      const wx = sampleBilinear(warpXField, 128, u, v);
      const wy = sampleBilinear(warpYField, 128, u, v);
      const wu = u + wx * 0.22;
      const wv = v + wy * 0.22;

      const macroUndul = sampleBilinear(macroField, N, wu, wv);
      const gravel = sampleBilinear(gravelField, N, u, v) * 0.65 + fastNoisePow2(u, v, 32, 32, 13) * 0.35;
      const fineGrit = fastNoisePow2(u, v, 64, 64, 29);
      const pebblePeak = Math.max(0, fineGrit - 0.72) * 3.5;

      const dampHollow = smoothstep(0.52, 0.26, macroUndul);
      const mossMask = smoothstep(0.54, 0.78, sampleBilinear(mossField, 128, wu, wv)) * (1.0 - dampHollow * 0.5);

      let r = soilDark[0] + (soilMid[0] - soilDark[0]) * macroUndul;
      let g = soilDark[1] + (soilMid[1] - soilDark[1]) * macroUndul;
      let b = soilDark[2] + (soilMid[2] - soilDark[2]) * macroUndul;

      const gravAmt = clamp01((gravel - 0.42) * 1.6 + pebblePeak * 0.45);
      r += (gravelWarm[0] - r) * gravAmt * 0.65;
      g += (gravelWarm[1] - g) * gravAmt * 0.65;
      b += (gravelWarm[2] - b) * gravAmt * 0.65;

      r += (dampMoss[0] - r) * mossMask * 0.75;
      g += (dampMoss[1] - g) * mossMask * 0.75;
      b += (dampMoss[2] - b) * mossMask * 0.75;

      const wetDarken = 1.0 - dampHollow * 0.34;
      const microShade = 0.84 + 0.30 * gravel + 0.12 * pebblePeak;
      out.r = Math.max(4, Math.min(235, Math.round(r * wetDarken * microShade)));
      out.g = Math.max(4, Math.min(235, Math.round(g * wetDarken * microShade)));
      out.b = Math.max(5, Math.min(235, Math.round(b * wetDarken * microShade)));

      out.height = clamp01(0.32 + macroUndul * 0.34 + gravel * 0.24 + pebblePeak * 0.18 - dampHollow * 0.16);
      out.rough = clamp01(0.86 - dampHollow * 0.42 + mossMask * 0.08 - pebblePeak * 0.12);
    }, 2.6);
  }

  // (2) Stratified & Fault-Fractured Cave Rock — 1024x1024, repeat(1.5, 1.5) (Zero Worley hex scales!)
  function createCaveRockTextures(size = 1024, repeatX = 1.5, repeatY = 1.5, hueShift = 252, baseL = 0.30) {
    const abyssCrack = oklchToRGB255(0.08, 0.025, 254);
    const shadowFace = oklchToRGB255(Math.max(0.13, baseL - 0.11), 0.032, hueShift + 4);
    const dryLimestone = oklchToRGB255(baseL, 0.038, hueShift - 8);
    const quartzVein = oklchToRGB255(Math.min(0.56, baseL + 0.15), 0.052, 70);

    const sin14 = Math.sin((14 * Math.PI) / 180);
    const cos14 = Math.cos((14 * Math.PI) / 180);

    // Pre-bake smooth continuous 256x256 macro/ridge fields -> bilinearly evaluated + direct 1024px micro grain!
    const warpXField = bakeScalarField(128, (u, v) => (tileFbm(u, v, 2, 3) - 0.5) * 0.38);
    const warpYField = bakeScalarField(128, (u, v) => (tileFbm(u + 0.33, v + 0.61, 2, 3) - 0.5) * 0.38);
    const bedJitField = bakeScalarField(128, (u, v) => tileFbm(u, v, 4, 2));
    const ridgeVertField = bakeScalarField(256, (u, v) => tileRidgedAniso(u, v, 4, 9, 3, 3.4, 71));
    const ridgeDiagField = bakeScalarField(256, (u, v) => tileRidgedAniso(u + v, v - u, 7, 5, 2, 3.4, 131));
    const chiselField = bakeScalarField(256, (u, v) => tileRidgedAniso(u, v, 8, 8, 2, 2.6, 191));
    const seepField = bakeScalarField(128, (u, v) => tileFbmAniso(u, v, 6, 2, 3, 89));

    return buildTextureTriplet(size, repeatX, repeatY, (u, v, out) => {
      // Layer 1 (weight 0.50): Domain-warped 14-deg tilted geological bedding planes & stepped terraces
      const warpX = sampleBilinear(warpXField, 128, u, v);
      const warpY = sampleBilinear(warpYField, 128, u, v);
      const wu = u + warpX;
      const wv = v + warpY;
      const macroNoise = sampleBilinear(bedJitField, 128, wu, wv);

      const bedCoord = (wu * sin14 + wv * cos14) * 3.0 + macroNoise * 0.58;
      const bedFrac = bedCoord - Math.floor(bedCoord);
      const terraceStep = smoothstep(0.04, 0.30, bedFrac) * (1.0 - smoothstep(0.86, 0.99, bedFrac) * 0.45);
      const macroPlane = 0.55 * terraceStep + 0.45 * macroNoise;

      // Layer 2 (weight 0.35): Anisotropic Ridged Multifractal fault fractures (4x9 + 7x5) + 1024px sharp micro-jag
      const microJag = (fastNoisePow2(u, v, 32, 32, 17) - 0.5) * 0.018;
      const ridgeVert = sampleBilinear(ridgeVertField, 256, u + warpX * 0.42 + microJag, v + warpY * 0.25);
      const ridgeDiag = sampleBilinear(ridgeDiagField, 256, u + warpX * 0.28, v + warpY * 0.28 + microJag);

      const fracturePeak = Math.max(ridgeVert, ridgeDiag * 0.88);
      const crackCut = smoothstep(0.50, 0.83, fracturePeak);
      const secondaryChisel = sampleBilinear(chiselField, 256, wu * 0.8, wv * 0.8);

      // Layer 3 (weight 0.15): Full-1024px crisp mineral grain (freq=32 & 64) + vertical groundwater seep streaks
      const mineralGrain = fastNoisePow2(u, v, 32, 32, 17) * 0.62 + fastNoisePow2(u, v, 64, 64, 41) * 0.38;
      const seepNoise = sampleBilinear(seepField, 128, u + warpX * 0.16, v);
      const seepMask = smoothstep(0.52, 0.65, seepNoise);

      const veinBand = Math.exp(-((bedFrac - 0.32) * (bedFrac - 0.32) * 72.0)) * smoothstep(0.38, 0.72, mineralGrain);

      const intactHeight =
        0.50 * macroPlane +
        0.35 * (0.35 + 0.65 * (1.0 - secondaryChisel * 0.55)) +
        0.15 * mineralGrain;
      const crackFloor = 0.02 + 0.07 * mineralGrain;
      const finalHeight = crackFloor + (intactHeight - crackFloor) * (1.0 - crackCut);

      const rockTone = clamp01(macroPlane * 0.68 + mineralGrain * 0.32 - secondaryChisel * 0.18);
      let r = shadowFace[0] + (dryLimestone[0] - shadowFace[0]) * rockTone;
      let g = shadowFace[1] + (dryLimestone[1] - shadowFace[1]) * rockTone;
      let b = shadowFace[2] + (dryLimestone[2] - shadowFace[2]) * rockTone;

      r += (quartzVein[0] - r) * veinBand * 0.82;
      g += (quartzVein[1] - g) * veinBand * 0.82;
      b += (quartzVein[2] - b) * veinBand * 0.82;

      const wetDark = 1.0 - seepMask * 0.38;
      r *= wetDark;
      g *= wetDark;
      b *= wetDark;

      r += (abyssCrack[0] - r) * crackCut;
      g += (abyssCrack[1] - g) * crackCut;
      b += (abyssCrack[2] - b) * crackCut;

      out.r = Math.max(4, Math.min(242, Math.round(r)));
      out.g = Math.max(5, Math.min(242, Math.round(g)));
      out.b = Math.max(7, Math.min(245, Math.round(b)));
      out.height = clamp01(finalHeight);

      // Dry rock: 0.88..0.95 | Mineral veins: 0.52..0.64 | Wet groundwater seeps: 0.14..0.24
      let rough = 0.88 + 0.07 * (1.0 - mineralGrain);
      rough += (0.56 - rough) * clamp01(veinBand * 1.15);
      rough += (0.16 + 0.07 * mineralGrain - rough) * seepMask;
      rough += (0.94 - rough) * crackCut * 0.7;
      out.rough = clamp01(rough);
    }, 3.1);
  }

  // (3) Chiseled 3D Flagstone Slab Texture — 512x512
  function createFlagstoneTextures() {
    const stoneHigh = oklchToRGB255(0.82, 0.015, 75);
    const stoneLow = oklchToRGB255(0.58, 0.020, 250);
    const crackDark = oklchToRGB255(0.32, 0.022, 252);

    const warpF = bakeScalarField(128, (u, v) => tileFbm(u, v, 4, 2) - 0.5);
    const undulF = bakeScalarField(128, (u, v) => tileFbm(u, v, 4, 3));
    const hairF = bakeScalarField(256, (u, v) => tileRidgedAniso(u, v, 3, 5, 2, 3.8, 47));
    const dampF = bakeScalarField(128, (u, v) => tileFbm(u + 0.3, v + 0.1, 4, 2));

    return buildTextureTriplet(512, 1, 1, (u, v, out) => {
      const warp = sampleBilinear(warpF, 128, u, v);
      const chisel = 0.5 + 0.5 * Math.sin((u * 11 + v * 4 + warp * 5.5) * Math.PI * 2);
      const planarUndul = sampleBilinear(undulF, 128, u + warp * 0.18, v - warp * 0.18);
      const hairline = smoothstep(0.78, 0.94, sampleBilinear(hairF, 256, u + warp * 0.2, v));
      const medGrain = fastNoisePow2(u, v, 16, 16, 9);
      const grit = fastNoisePow2(u, v, 64, 64, 21);
      const dampPatch = smoothstep(0.54, 0.76, sampleBilinear(dampF, 128, u, v));

      const mix = clamp01(planarUndul * 0.48 + medGrain * 0.26 + grit * 0.21 + chisel * 0.05);
      let r = stoneLow[0] + (stoneHigh[0] - stoneLow[0]) * mix;
      let g = stoneLow[1] + (stoneHigh[1] - stoneLow[1]) * mix;
      let b = stoneLow[2] + (stoneHigh[2] - stoneLow[2]) * mix;

      r *= 1.0 - dampPatch * 0.24;
      g *= 1.0 - dampPatch * 0.22;
      b *= 1.0 - dampPatch * 0.18;

      r += (crackDark[0] - r) * hairline;
      g += (crackDark[1] - g) * hairline;
      b += (crackDark[2] - b) * hairline;

      out.r = Math.round(r);
      out.g = Math.round(g);
      out.b = Math.round(b);
      out.height = clamp01(0.45 + planarUndul * 0.32 + chisel * 0.10 + grit * 0.13 - hairline * 0.36);
      out.rough = clamp01(0.80 + 0.06 * (1.0 - grit) - dampPatch * 0.48);
    }, 2.4);
  }

  // (4) Carved Cave Masonry & Moss-Weathered Stone Lantern Granite — 512x512
  function createCarvedStoneTextures() {
    const stoneBase = oklchToRGB255(0.45, 0.042, 74);
    const stoneShade = oklchToRGB255(0.28, 0.035, 248);
    const mossTint = oklchToRGB255(0.33, 0.078, 144);
    const macroF = bakeScalarField(128, (u, v) => tileFbm(u, v, 4, 3));
    const mossF = bakeScalarField(128, (u, v) => tileFbm(u + 0.21, v, 4, 2));

    return buildTextureTriplet(512, 1.5, 1.5, (u, v, out) => {
      const macro = sampleBilinear(macroF, 128, u, v);
      const grain = fastNoisePow2(u, v, 32, 32, 7) * 0.65 + fastNoisePow2(u, v, 64, 64, 19) * 0.35;
      const pit = smoothstep(0.68, 0.88, grain);
      const moss = smoothstep(0.58, 0.80, sampleBilinear(mossF, 128, u, v)) * (0.6 + 0.4 * grain);

      const t = clamp01(macro * 0.62 + grain * 0.38 - pit * 0.25);
      let r = stoneShade[0] + (stoneBase[0] - stoneShade[0]) * t;
      let g = stoneShade[1] + (stoneBase[1] - stoneShade[1]) * t;
      let b = stoneShade[2] + (stoneBase[2] - stoneShade[2]) * t;

      r += (mossTint[0] - r) * moss * 0.72;
      g += (mossTint[1] - g) * moss * 0.72;
      b += (mossTint[2] - b) * moss * 0.72;

      out.r = Math.round(r);
      out.g = Math.round(g);
      out.b = Math.round(b);
      out.height = clamp01(0.46 + macro * 0.30 + grain * 0.18 - pit * 0.24 + moss * 0.08);
      out.rough = clamp01(0.68 + 0.20 * (1.0 - macro) + moss * 0.12);
    }, 2.3);
  }

  // (5) Wet Fluted Calcite Dripstone (Stalactites & Stalagmites) — 512x512
  function createDripstoneTextures() {
    const calciteDark = oklchToRGB255(0.26, 0.045, 68);
    const calciteWarm = oklchToRGB255(0.46, 0.062, 74);
    const mineralCream = oklchToRGB255(0.58, 0.055, 80);
    const warpF = bakeScalarField(128, (u, v) => (tileFbm(u, v, 4, 2) - 0.5) * 0.12);

    return buildTextureTriplet(512, 2, 1, (u, v, out) => {
      const warp = sampleBilinear(warpF, 128, u, v);
      const fluteA = 0.5 + 0.5 * Math.sin((u * 10 + warp * 2.5) * Math.PI * 2);
      const fluteB = 0.5 + 0.5 * Math.sin((u * 23 - warp * 3.0) * Math.PI * 2);
      const fluting = Math.pow(fluteA * 0.68 + fluteB * 0.32, 1.35);
      const dripRing = 0.5 + 0.5 * Math.sin((v * 9 + fastNoisePow2(u, v, 8, 8, 3) * 1.4) * Math.PI * 2);
      const micro = fastNoisePow2(u, v, 32, 32, 11);

      let r = calciteDark[0] + (calciteWarm[0] - calciteDark[0]) * fluting;
      let g = calciteDark[1] + (calciteWarm[1] - calciteDark[1]) * fluting;
      let b = calciteDark[2] + (calciteWarm[2] - calciteDark[2]) * fluting;

      const creamBand = Math.max(0, dripRing - 0.55) * 1.4 * fluting;
      r += (mineralCream[0] - r) * creamBand;
      g += (mineralCream[1] - g) * creamBand;
      b += (mineralCream[2] - b) * creamBand;

      out.r = Math.round(r);
      out.g = Math.round(g);
      out.b = Math.round(b);
      out.height = clamp01(0.28 + fluting * 0.54 + dripRing * 0.10 + micro * 0.08);
      out.rough = clamp01(0.14 + 0.16 * (1.0 - fluting) + 0.05 * micro);
    }, 2.6);
  }

  // (6) Weathered Cedar Wood Planks & Logs — 512x512
  function createWoodPlankTextures() {
    const woodDark = oklchToRGB255(0.28, 0.072, 52);
    const woodLight = oklchToRGB255(0.49, 0.098, 64);
    const grooveCol = oklchToRGB255(0.14, 0.040, 48);
    const nField = bakeScalarField(128, (u, v) => tileFbm(u, v, 4, 3));

    return buildTextureTriplet(512, 2, 2, (u, v, out) => {
      const planks = 4;
      const pv = (v * planks) % 1;
      const plankIdx = (v * planks) | 0;
      const seam = Math.min(pv, 1 - pv);
      const seamMask = Math.min(1, seam * 22);

      const n1 = sampleBilinear(nField, 128, u + plankIdx * 0.27, v * 0.5);
      const ring = 0.5 + 0.5 * Math.sin((v * 24 + n1 * 7.2 + plankIdx * 1.3) * Math.PI * 2);
      const fiber = fastNoisePow2(u, v, 64, 16, 23);
      const grain = ring * 0.65 + fiber * 0.35;

      let r = woodDark[0] + (woodLight[0] - woodDark[0]) * grain;
      let g = woodDark[1] + (woodLight[1] - woodDark[1]) * grain;
      let b = woodDark[2] + (woodLight[2] - woodDark[2]) * grain;

      r = grooveCol[0] + (r - grooveCol[0]) * seamMask;
      g = grooveCol[1] + (g - grooveCol[1]) * seamMask;
      b = grooveCol[2] + (b - grooveCol[2]) * seamMask;

      out.r = Math.round(r);
      out.g = Math.round(g);
      out.b = Math.round(b);
      out.height = clamp01(seamMask * (0.48 + 0.38 * grain + 0.14 * fiber));
      out.rough = clamp01(0.56 + 0.30 * (1 - grain) + (1 - seamMask) * 0.10);
    }, 2.2);
  }

  // (7) Log Wood End-Grain Concentric Growth Rings — 256x256
  function createWoodEndGrainTextures() {
    const pith = oklchToRGB255(0.24, 0.065, 50);
    const heartwood = oklchToRGB255(0.46, 0.095, 64);
    const sapwood = oklchToRGB255(0.62, 0.088, 74);
    const barkRim = oklchToRGB255(0.20, 0.050, 48);

    return buildTextureTriplet(256, 1, 1, (u, v, out) => {
      const dx = (u - 0.5) * 2.0;
      const dy = (v - 0.5) * 2.0;
      const rad = Math.sqrt(dx * dx + dy * dy);
      const ang = Math.atan2(dy, dx);
      const wobble = (fastNoisePow2(u, v, 8, 8, 5) - 0.5) * 0.08;
      const rDist = rad + wobble;
      const rings = 0.5 + 0.5 * Math.sin(rDist * 11.5 * Math.PI * 2);
      const radialCrack = Math.pow(Math.max(0, Math.sin(ang * 5.0 + rDist * 2.0)), 14.0) * smoothstep(0.15, 0.7, rad);

      let cAr = pith[0], cAg = pith[1], cAb = pith[2];
      if (rDist > 0.62) {
        const sapT = smoothstep(0.62, 0.88, rDist);
        cAr = heartwood[0] + (sapwood[0] - heartwood[0]) * sapT;
        cAg = heartwood[1] + (sapwood[1] - heartwood[1]) * sapT;
        cAb = heartwood[2] + (sapwood[2] - heartwood[2]) * sapT;
      }
      const mix = 0.35 + 0.65 * rings;
      let r = cAr + (heartwood[0] - cAr) * mix;
      let g = cAg + (heartwood[1] - cAg) * mix;
      let b = cAb + (heartwood[2] - cAb) * mix;

      const barkMask = Math.max(smoothstep(0.86, 0.98, rDist), radialCrack * 0.8);
      r += (barkRim[0] - r) * barkMask;
      g += (barkRim[1] - g) * barkMask;
      b += (barkRim[2] - b) * barkMask;

      out.r = Math.round(r);
      out.g = Math.round(g);
      out.b = Math.round(b);
      out.height = clamp01(0.45 + rings * 0.28 - radialCrack * 0.35 - barkMask * 0.15);
      out.rough = clamp01(0.72 + 0.18 * (1 - rings));
    }, 2.0);
  }

  // (8) Braided Hemp Rope Lashings — 256x256
  function createHempRopeTextures() {
    const hempLight = oklchToRGB255(0.66, 0.095, 78);
    const hempDark = oklchToRGB255(0.36, 0.072, 64);

    return buildTextureTriplet(256, 3, 2, (u, v, out) => {
      const strand = Math.abs(Math.sin((u * 3.0 + v * 6.0) * Math.PI));
      const fiber = 0.5 + 0.5 * Math.sin((u * 18 - v * 9) * Math.PI * 2);
      const fray = fastNoisePow2(u, v, 32, 32, 9);
      const t = clamp01(Math.pow(strand, 0.65) * 0.75 + fiber * 0.15 + fray * 0.10);

      out.r = Math.round(hempDark[0] + (hempLight[0] - hempDark[0]) * t);
      out.g = Math.round(hempDark[1] + (hempLight[1] - hempDark[1]) * t);
      out.b = Math.round(hempDark[2] + (hempLight[2] - hempDark[2]) * t);
      out.height = clamp01(0.22 + Math.pow(strand, 0.8) * 0.62 + fiber * 0.16);
      out.rough = clamp01(0.88 + 0.08 * (1 - fray));
    }, 2.6);
  }

  // (9) Neutral Thick Wool / Linen Woven Cloth — 512x512
  function createWovenFabricTextures(repeat = 3) {
    const threadA = oklchToRGB255(0.84, 0.012, 78);
    const threadB = oklchToRGB255(0.66, 0.015, 72);
    const highlight = oklchToRGB255(0.92, 0.010, 82);
    const foldF = bakeScalarField(128, (u, v) => tileFbm(u, v, 4, 3));

    return buildTextureTriplet(512, repeat, repeat, (u, v, out) => {
      const wx = 0.5 + 0.5 * Math.sin(u * 56 * Math.PI * 2);
      const wy = 0.5 + 0.5 * Math.sin(v * 56 * Math.PI * 2);
      const checker = ((((u * 56) | 0) + ((v * 56) | 0)) & 1) === 0;
      const weave = checker ? wx * 0.78 + 0.22 : wy * 0.78 + 0.22;
      const fold = sampleBilinear(foldF, 128, u, v);
      const fuzz = fastNoisePow2(u, v, 64, 64, 15);

      let r = threadB[0] + (threadA[0] - threadB[0]) * weave;
      let g = threadB[1] + (threadA[1] - threadB[1]) * weave;
      let b = threadB[2] + (threadA[2] - threadB[2]) * weave;

      const sheen = Math.max(0, fold - 0.52) * 0.85;
      r += (highlight[0] - r) * sheen;
      g += (highlight[1] - g) * sheen;
      b += (highlight[2] - b) * sheen;

      out.r = Math.round(r);
      out.g = Math.round(g);
      out.b = Math.round(b);
      out.height = clamp01(0.32 + 0.42 * weave + 0.18 * fold + 0.08 * fuzz);
      out.rough = clamp01(0.84 + 0.12 * (1 - weave));
    }, 1.9);
  }

  // (10) Diagonal Twill Knit Fabric (Scarf) — 512x512
  function createTwillFabricTextures() {
    const yarnHigh = oklchToRGB255(0.86, 0.015, 40);
    const yarnShadow = oklchToRGB255(0.62, 0.020, 28);
    const macroF = bakeScalarField(128, (u, v) => tileFbm(u, v, 4, 2));

    return buildTextureTriplet(512, 3, 3, (u, v, out) => {
      const diag = 0.5 + 0.5 * Math.sin(((u * 40 + v * 40)) * Math.PI * 2);
      const cross = 0.5 + 0.5 * Math.sin(((u * 40 - v * 20)) * Math.PI * 2);
      const knit = diag * 0.72 + cross * 0.28;
      const macro = sampleBilinear(macroF, 128, u, v);

      const t = clamp01(knit * 0.75 + macro * 0.25);
      out.r = Math.round(yarnShadow[0] + (yarnHigh[0] - yarnShadow[0]) * t);
      out.g = Math.round(yarnShadow[1] + (yarnHigh[1] - yarnShadow[1]) * t);
      out.b = Math.round(yarnShadow[2] + (yarnHigh[2] - yarnShadow[2]) * t);
      out.height = clamp01(0.28 + knit * 0.54 + macro * 0.18);
      out.rough = clamp01(0.80 + 0.14 * (1 - knit));
    }, 2.2);
  }

  // (11) Oiled Chestnut Leather — 512x512
  function createLeatherTextures() {
    const leatherBase = oklchToRGB255(0.80, 0.022, 48);
    const leatherCrease = oklchToRGB255(0.54, 0.028, 42);
    const wField = bakeWorleyField(256, 24, 24, 0.75);
    const patinaF = bakeScalarField(128, (u, v) => tileFbm(u, v, 4, 3));

    return buildTextureTriplet(512, 2, 2, (u, v, out) => {
      const edge = sampleBilinear(wField.edgeField, 256, u, v);
      const pebble = clamp01(edge * 2.6);
      const patina = sampleBilinear(patinaF, 128, u, v);
      const t = clamp01(pebble * 0.55 + patina * 0.45);

      out.r = Math.round(leatherCrease[0] + (leatherBase[0] - leatherCrease[0]) * t);
      out.g = Math.round(leatherCrease[1] + (leatherBase[1] - leatherCrease[1]) * t);
      out.b = Math.round(leatherCrease[2] + (leatherBase[2] - leatherCrease[2]) * t);
      out.height = clamp01(0.36 + pebble * 0.42 + patina * 0.22);
      out.rough = clamp01(0.28 + 0.16 * (1 - pebble));
    }, 1.7);
  }

  // (12) Directional Hair Locks & Strands — 512x512
  function createHairStrandTextures() {
    const strandBright = oklchToRGB255(0.84, 0.024, 52);
    const strandDeep = oklchToRGB255(0.52, 0.028, 44);

    return buildTextureTriplet(512, 2, 2, (u, v, out) => {
      const lock = 0.5 + 0.5 * Math.sin((u * 14 + (fastNoisePow2(u, v, 4, 4, 3) - 0.5) * 1.4) * Math.PI * 2);
      const fine = fastNoisePow2(u, v, 64, 8, 31);
      const sheenBand = Math.exp(-((v - 0.45) * (v - 0.45) * 10.2)) * 0.22;
      const t = clamp01(lock * 0.48 + fine * 0.52 + sheenBand);

      out.r = Math.round(strandDeep[0] + (strandBright[0] - strandDeep[0]) * t);
      out.g = Math.round(strandDeep[1] + (strandBright[1] - strandDeep[1]) * t);
      out.b = Math.round(strandDeep[2] + (strandBright[2] - strandDeep[2]) * t);
      out.height = clamp01(0.28 + lock * 0.36 + fine * 0.36);
      out.rough = clamp01(0.46 + 0.18 * (1 - fine));
    }, 2.1);
  }

  // (13) Forged & Brushed Antique Brass — 512x512
  function createAgedBrassTextures() {
    const brassBright = oklchToRGB255(0.76, 0.138, 82);
    const brassPatina = oklchToRGB255(0.48, 0.090, 68);
    const hammerW = bakeWorleyField(128, 10, 10, 0.65);
    const patinaF = bakeScalarField(128, (u, v) => tileFbm(u, v, 4, 3));

    return buildTextureTriplet(512, 2, 2, (u, v, out) => {
      const hammerDimple = 1.0 - clamp01(sampleBilinear(hammerW.f1Field, 128, u, v) * 1.35);
      const brush = fastNoisePow2(u, v, 16, 64, 59);
      const patina = sampleBilinear(patinaF, 128, u, v);
      const t = clamp01(0.32 + 0.38 * patina + 0.18 * brush + 0.12 * hammerDimple);

      out.r = Math.round(brassPatina[0] + (brassBright[0] - brassPatina[0]) * t);
      out.g = Math.round(brassPatina[1] + (brassBright[1] - brassPatina[1]) * t);
      out.b = Math.round(brassPatina[2] + (brassBright[2] - brassPatina[2]) * t);
      out.height = clamp01(0.42 + 0.32 * hammerDimple + 0.22 * brush);
      out.rough = clamp01(0.18 + 0.20 * (1 - t));
    }, 1.5);
  }

  // (14) Subterranean Lake Water Ripples & Continuous Caustics — 512x512
  function createWaterRippleTextures() {
    const deepWater = oklchToRGB255(0.11, 0.048, 236);
    const causticCol = oklchToRGB255(0.38, 0.095, 204);
    const w1F = bakeScalarField(128, (u, v) => tileFbm(u, v, 4, 3) - 0.5);
    const caustW = bakeWorleyField(256, 7, 7, 0.78);

    return buildTextureTriplet(512, 8, 10, (u, v, out) => {
      const w1 = sampleBilinear(w1F, 128, u, v);
      const edge = sampleBilinear(caustW.edgeField, 256, u + 0.08 * w1, v - 0.07 * w1);
      const ripple = 0.5 + 0.5 * Math.sin((u * 5 + v * 6 + w1 * 2.2) * Math.PI * 2);
      const caustic = Math.pow(Math.max(0, 1 - edge * 2.4), 2.3);
      const mix = Math.min(1, caustic * 0.55 + ripple * 0.22);

      out.r = Math.round(deepWater[0] + (causticCol[0] - deepWater[0]) * mix);
      out.g = Math.round(deepWater[1] + (causticCol[1] - deepWater[1]) * mix);
      out.b = Math.round(deepWater[2] + (causticCol[2] - deepWater[2]) * mix);
      out.height = clamp01(0.34 + 0.42 * ripple + 0.24 * caustic);
      out.rough = clamp01(0.04 + 0.10 * (1 - ripple));
    }, 1.6);
  }

  // (15) Mirror Puddle Micro-Ripple Water — 512x512
  function createPuddleWaterTextures() {
    const puddleDark = oklchToRGB255(0.10, 0.040, 235);
    const puddleTint = oklchToRGB255(0.18, 0.055, 220);
    const wF = bakeScalarField(128, (u, v) => tileFbm(u, v, 4, 2) - 0.5);

    return buildTextureTriplet(512, 2, 2, (u, v, out) => {
      const w = sampleBilinear(wF, 128, u, v);
      const waveA = 0.5 + 0.5 * Math.sin((u * 4 + v * 3 + w * 1.5) * Math.PI * 2);
      const waveB = 0.5 + 0.5 * Math.sin((u * 3 - v * 5 - w * 1.2) * Math.PI * 2);
      const ripple = waveA * 0.55 + waveB * 0.45;

      out.r = Math.round(puddleDark[0] + (puddleTint[0] - puddleDark[0]) * ripple * 0.5);
      out.g = Math.round(puddleDark[1] + (puddleTint[1] - puddleDark[1]) * ripple * 0.5);
      out.b = Math.round(puddleDark[2] + (puddleTint[2] - puddleDark[2]) * ripple * 0.5);
      out.height = clamp01(0.42 + ripple * 0.26);
      out.rough = clamp01(0.02 + 0.04 * (1 - ripple));
    }, 0.9);
  }

  // (16) Faceted Quartz Crystal & Internal Refraction Veins — 512x512
  function createCrystalFacetTextures() {
    const core = oklchToRGB255(0.82, 0.025, 210);
    const deep = oklchToRGB255(0.54, 0.035, 222);
    const prism = oklchToRGB255(0.94, 0.015, 195);
    const facetW = bakeWorleyField(256, 5, 5, 0.72);
    const veinF = bakeScalarField(256, (u, v) => tileRidgedAniso(u, v, 3, 6, 2, 3.6, 107));

    return buildTextureTriplet(512, 1, 1, (u, v, out) => {
      const cId = sampleBilinear(facetW.idField, 256, u, v);
      const cEdge = sampleBilinear(facetW.edgeField, 256, u, v);
      const stria = 0.5 + 0.5 * Math.sin((v * 16 + cId * 4.0) * Math.PI * 2);
      const internalVein = smoothstep(0.66, 0.92, sampleBilinear(veinF, 256, u, v));
      const facetEdge = Math.pow(Math.max(0, 1 - cEdge * 3.5), 2.1);
      const t = cId * 0.58 + stria * 0.42;

      let r = deep[0] + (core[0] - deep[0]) * t;
      let g = deep[1] + (core[1] - deep[1]) * t;
      let b = deep[2] + (core[2] - deep[2]) * t;

      const glint = clamp01(facetEdge * 0.70 + internalVein * 0.65);
      r += (prism[0] - r) * glint;
      g += (prism[1] - g) * glint;
      b += (prism[2] - b) * glint;

      out.r = Math.round(r);
      out.g = Math.round(g);
      out.b = Math.round(b);
      out.height = clamp01(0.38 + 0.36 * cId + 0.14 * facetEdge + 0.12 * stria);
      out.rough = clamp01(0.05 + 0.08 * (1 - stria));
    }, 1.8);
  }

  // (17) Directional Brushed Animal Fur — 512x512
  function createFurTextures() {
    const furTip = oklchToRGB255(0.85, 0.018, 72);
    const furRoot = oklchToRGB255(0.56, 0.022, 58);
    const macroF = bakeScalarField(128, (u, v) => tileFbm(u, v, 4, 2));

    return buildTextureTriplet(512, 3, 3, (u, v, out) => {
      const macro = sampleBilinear(macroF, 128, u, v);
      const swirl = (macro - 0.5) * 0.14;
      const tuft = fastNoisePow2(u + swirl, v, 32, 8, 73);
      const fineHair = fastNoisePow2(u - swirl * 0.5, v, 64, 16, 97);
      const t = clamp01(tuft * 0.48 + fineHair * 0.34 + macro * 0.18);

      out.r = Math.round(furRoot[0] + (furTip[0] - furRoot[0]) * t);
      out.g = Math.round(furRoot[1] + (furTip[1] - furRoot[1]) * t);
      out.b = Math.round(furRoot[2] + (furTip[2] - furRoot[2]) * t);
      out.height = clamp01(0.30 + tuft * 0.42 + fineHair * 0.28);
      out.rough = clamp01(0.88 + 0.07 * (1 - tuft));
    }, 2.1);
  }

  // (18) Smooth Skin / Wet Spotted Amphibian Skin — 512x512
  function createOrganicTextures(spotMode = false) {
    const base = oklchToRGB255(0.82, 0.018, 70);
    const shade = oklchToRGB255(0.64, 0.024, 60);
    const spotCol = oklchToRGB255(0.93, 0.014, 82);
    const poreF = bakeScalarField(128, (u, v) => tileFbm(u, v, 16, 2));
    const macroF = bakeScalarField(128, (u, v) => tileFbm(u, v, 4, 2));
    const spotW = spotMode ? bakeWorleyField(128, 5, 5, 0.72) : null;

    return buildTextureTriplet(512, 2, 2, (u, v, out) => {
      const pore = sampleBilinear(poreF, 128, u, v) * 0.7 + fastNoisePow2(u, v, 64, 64, 39) * 0.3;
      const macro = sampleBilinear(macroF, 128, u, v);
      const t = 0.32 + 0.46 * pore + 0.22 * macro;

      let r = shade[0] + (base[0] - shade[0]) * t;
      let g = shade[1] + (base[1] - shade[1]) * t;
      let b = shade[2] + (base[2] - shade[2]) * t;

      let spotMask = 0;
      if (spotW) {
        const f1 = sampleBilinear(spotW.f1Field, 128, u, v);
        spotMask = smoothstep(0.24, 0.13, f1);
        r += (spotCol[0] - r) * spotMask;
        g += (spotCol[1] - g) * spotMask;
        b += (spotCol[2] - b) * spotMask;
      }

      out.r = Math.round(r);
      out.g = Math.round(g);
      out.b = Math.round(b);
      out.height = clamp01(0.42 + 0.34 * pore + 0.16 * spotMask);
      out.rough = spotMode ? clamp01(0.22 + 0.18 * (1 - spotMask)) : clamp01(0.54 + 0.18 * (1 - pore));
    }, 1.4);
  }

  // (19) Radial Mushroom Underside Gills (Lamellae) — 512x512
  function createMushroomGillTextures() {
    const ridgeHigh = oklchToRGB255(0.88, 0.025, 175);
    const gillDeep = oklchToRGB255(0.48, 0.040, 192);

    return buildTextureTriplet(512, 1, 1, (u, v, out) => {
      const gill = Math.pow(0.5 + 0.5 * Math.sin(u * 52 * Math.PI * 2), 0.72);
      const subGill = 0.5 + 0.5 * Math.sin(u * 104 * Math.PI * 2) * smoothstep(0.3, 0.9, v);
      const t = clamp01(gill * 0.78 + subGill * 0.22);

      out.r = Math.round(gillDeep[0] + (ridgeHigh[0] - gillDeep[0]) * t);
      out.g = Math.round(gillDeep[1] + (ridgeHigh[1] - gillDeep[1]) * t);
      out.b = Math.round(gillDeep[2] + (ridgeHigh[2] - gillDeep[2]) * t);
      out.height = clamp01(0.20 + t * 0.72);
      out.rough = clamp01(0.45 + 0.25 * (1 - t));
    }, 2.4);
  }

  // (20) Vesicular Volcanic Pumice Stone (Frog Swim-Ring) — 512x512
  function createPumiceTextures() {
    const pumiceLight = oklchToRGB255(0.64, 0.042, 76);
    const pumicePit = oklchToRGB255(0.26, 0.032, 62);
    const c1W = bakeWorleyField(128, 14, 14, 0.8);
    const c2W = bakeWorleyField(256, 28, 28, 0.8);

    return buildTextureTriplet(512, 3, 2, (u, v, out) => {
      const pit1 = smoothstep(0.26, 0.08, sampleBilinear(c1W.f1Field, 128, u, v));
      const pit2 = smoothstep(0.24, 0.08, sampleBilinear(c2W.f1Field, 256, u + 0.31, v + 0.17)) * 0.7;
      const pit = Math.max(pit1, pit2);
      const grit = fastNoisePow2(u, v, 64, 64, 51);

      const t = clamp01((1.0 - pit) * (0.78 + 0.22 * grit));
      out.r = Math.round(pumicePit[0] + (pumiceLight[0] - pumicePit[0]) * t);
      out.g = Math.round(pumicePit[1] + (pumiceLight[1] - pumicePit[1]) * t);
      out.b = Math.round(pumicePit[2] + (pumiceLight[2] - pumicePit[2]) * t);
      out.height = clamp01(0.68 - pit * 0.56 + grit * 0.14);
      out.rough = clamp01(0.89 + 0.07 * pit);
    }, 2.8);
  }

  // ---------------------------------------------------------------------------
  // 5. Special Bioluminescent Firefly Halo, Motion Trail, Wet Rim & AO Textures
  // ---------------------------------------------------------------------------
  function createFireflyHaloTexture() {
    const size = 128;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(size, size);
    const data = img.data;

    const colCenter = oklchToRGB255(0.92, 0.18, 126);
    const colMid = oklchToRGB255(0.78, 0.23, 132);
    const colEdge = oklchToRGB255(0.58, 0.19, 140);
    const half = (size - 1) * 0.5;

    for (let y = 0; y < size; y++) {
      const dy = (y - half) / half;
      for (let x = 0; x < size; x++) {
        const dx = (x - half) / half;
        const r = Math.sqrt(dx * dx + dy * dy);
        const idx = (y * size + x) << 2;
        if (r >= 1.0) {
          data[idx] = data[idx + 1] = data[idx + 2] = data[idx + 3] = 0;
          continue;
        }
        const edgeFade = Math.pow(1.0 - r * r, 1.35);
        const alpha = 0.95 * Math.exp(-r * r * 3.6) * edgeFade;

        let cr, cg, cb;
        if (r < 0.35) {
          const t = r / 0.35;
          cr = colCenter[0] + (colMid[0] - colCenter[0]) * t;
          cg = colCenter[1] + (colMid[1] - colCenter[1]) * t;
          cb = colCenter[2] + (colMid[2] - colCenter[2]) * t;
        } else {
          const t = (r - 0.35) / 0.65;
          cr = colMid[0] + (colEdge[0] - colMid[0]) * t;
          cg = colMid[1] + (colEdge[1] - colMid[1]) * t;
          cb = colMid[2] + (colEdge[2] - colMid[2]) * t;
        }
        data[idx] = Math.round(cr);
        data[idx + 1] = Math.round(cg);
        data[idx + 2] = Math.round(cb);
        data[idx + 3] = Math.round(clamp01(alpha) * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  function createFireflyTrailTexture() {
    const w = 64;
    const h = 128;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(w, h);
    const data = img.data;

    const colHead = oklchToRGB255(0.86, 0.22, 128);
    const colTail = oklchToRGB255(0.62, 0.20, 138);

    for (let y = 0; y < h; y++) {
      const v = y / (h - 1);
      const longEnv = Math.pow(Math.sin(v * Math.PI), 1.45);
      const taperWidth = 1.0 - v * 0.45;
      for (let x = 0; x < w; x++) {
        const u = ((x / (w - 1)) * 2.0 - 1.0) / Math.max(0.25, taperWidth);
        const idx = (y * w + x) << 2;
        if (Math.abs(u) >= 1.0) {
          data[idx] = data[idx + 1] = data[idx + 2] = data[idx + 3] = 0;
          continue;
        }
        const latEnv = Math.exp(-u * u * 3.8) * (1.0 - u * u);
        const alpha = latEnv * longEnv * 0.92;
        data[idx] = Math.round(colHead[0] + (colTail[0] - colHead[0]) * v);
        data[idx + 1] = Math.round(colHead[1] + (colTail[1] - colHead[1]) * v);
        data[idx + 2] = Math.round(colHead[2] + (colTail[2] - colHead[2]) * v);
        data[idx + 3] = Math.round(clamp01(alpha) * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  function createContactShadowTexture() {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.04, size / 2, size / 2, size * 0.49);
    grad.addColorStop(0.0, 'rgba(2, 4, 10, 0.86)');
    grad.addColorStop(0.42, 'rgba(3, 5, 13, 0.54)');
    grad.addColorStop(0.76, 'rgba(4, 6, 15, 0.16)');
    grad.addColorStop(1.0, 'rgba(4, 6, 15, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function createPuddleRippleRingTexture() {
    const size = 128;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const col = oklchToRGB255(0.76, 0.09, 200);
    const half = (size - 1) * 0.5;

    for (let y = 0; y < size; y++) {
      const dy = (y - half) / half;
      for (let x = 0; x < size; x++) {
        const dx = (x - half) / half;
        const r = Math.sqrt(dx * dx + dy * dy);
        const idx = (y * size + x) << 2;
        const ring1 = Math.exp(-Math.pow((r - 0.78) * 15.0, 2));
        const ring2 = Math.exp(-Math.pow((r - 0.52) * 12.0, 2)) * 0.45;
        const a = r < 0.99 ? clamp01(ring1 + ring2) * 0.85 : 0;
        data[idx] = col[0];
        data[idx + 1] = col[1];
        data[idx + 2] = col[2];
        data[idx + 3] = Math.round(a * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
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
      const L = 0.038 * Math.pow(1 - t, 1.8) + 0.024;
      const C = 0.025 * (1 - t * 0.4);
      const h = 248 + 12 * t;
      ctx.fillStyle = oklchToCSS(L, C, h);
      ctx.fillRect(0, y, 64, 1);
    }
    const tex = new THREE.CanvasTexture(c);
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  // ---------------------------------------------------------------------------
  // 6. Complete Material Library Builder
  // ---------------------------------------------------------------------------
  function createMaterialLibrary() {
    const baseGround = createCaveGroundTextures();                      // 1024x1024 damp cave soil
    const baseRock = createCaveRockTextures(1024, 1.5, 1.5, 252, 0.30); // 1024x1024 stratified faulted rock
    const baseFlagstone = createFlagstoneTextures();                    // 512x512 chiseled flagstone
    const baseCarvedStone = createCarvedStoneTextures();                // 512x512 masonry & stone lantern
    const baseDripstone = createDripstoneTextures();                    // 512x512 fluted wet calcite
    const baseWood = createWoodPlankTextures();                         // 512x512 weathered cedar
    const baseWoodEnd = createWoodEndGrainTextures();                   // 256x256 concentric log rings
    const baseRope = createHempRopeTextures();                          // 256x256 braided hemp rope
    const baseWool = createWovenFabricTextures(3);                      // 512x512 thick wool weave
    const baseTwill = createTwillFabricTextures();                      // 512x512 diagonal twill scarf
    const baseLeather = createLeatherTextures();                        // 512x512 pebble-grain oiled leather
    const baseHair = createHairStrandTextures();                        // 512x512 directional hair strands
    const baseBrass = createAgedBrassTextures();                        // 512x512 forged antique brass
    const baseWater = createWaterRippleTextures();                      // 512x512 lake water ripples
    const basePuddle = createPuddleWaterTextures();                     // 512x512 mirror puddle micro-ripples
    const baseCrystal = createCrystalFacetTextures();                   // 512x512 internal quartz striations
    const baseFur = createFurTextures();                                // 512x512 directional brushed fur
    const baseSkin = createOrganicTextures(false);                      // 512x512 soft organic skin
    const baseSpotted = createOrganicTextures(true);                    // 512x512 spotted amphibian/pellicle
    const baseGills = createMushroomGillTextures();                     // 512x512 radial mushroom gills
    const basePumice = createPumiceTextures();                          // 512x512 porous pumice stone

    const fireflyHaloTex = createFireflyHaloTexture();                  // 128x128 Genji yellow-green halo
    const fireflyTrailTex = createFireflyTrailTexture();                // 64x128 bioluminescent trail
    const contactShadowTex = createContactShadowTexture();              // 256x256 radial contact AO
    const puddleRippleTex = createPuddleRippleRingTexture();            // 128x128 water-drop ring
    const skyVaultTex = createSkyVaultGradientTexture();                // 64x512 deep cave abyss

    const texSets = {
      caveGround: baseGround,
      caveRock: baseRock,
      flagstone: baseFlagstone,
      caveArchStone: baseCarvedStone,
      wetDripstone: baseDripstone,
      woodPlank: baseWood,
      woodEndGrain: baseWoodEnd,
      ropeHemp: baseRope,
      woolCloth: baseWool,
      twillCloth: baseTwill,
      oiledLeather: baseLeather,
      hairStrands: baseHair,
      agedBrass: baseBrass,
      waterRipple: baseWater,
      puddleWater: basePuddle,
      glassCrystal: baseCrystal,
      furGrain: baseFur,
      explorerSkin: baseSkin,
      spottedSkin: baseSpotted,
      mushroomGills: baseGills,
      pumiceStone: basePumice,
      fireflyHalo: fireflyHaloTex,
      fireflyTrail: fireflyTrailTex,
      contactShadow: contactShadowTex,
      puddleRipple: puddleRippleTex,
      skyVault: skyVaultTex
    };

    const makeStd = (set, opts) => {
      const nScale = (opts && opts.normalScaleVec) ? opts.normalScaleVec : 1.0;
      const cleanOpts = Object.assign({}, opts || {});
      delete cleanOpts.normalScaleVec;
      return new THREE.MeshStandardMaterial(Object.assign({
        map: set.map,
        normalMap: set.normalMap,
        normalScale: new THREE.Vector2(nScale, nScale),
        roughnessMap: set.roughnessMap,
        roughness: 1.0,
        metalness: 0.03,
        envMapIntensity: 0.25
      }, cleanOpts));
    };

    const makePhys = (set, opts) => {
      const nScale = (opts && opts.normalScaleVec) ? opts.normalScaleVec : 0.8;
      const cleanOpts = Object.assign({}, opts || {});
      delete cleanOpts.normalScaleVec;
      return new THREE.MeshPhysicalMaterial(Object.assign({
        map: set.map,
        normalMap: set.normalMap,
        normalScale: new THREE.Vector2(nScale, nScale),
        roughnessMap: set.roughnessMap,
        roughness: 0.16,
        metalness: 0.05,
        clearcoat: 0.88,
        clearcoatRoughness: 0.10,
        envMapIntensity: 1.25
      }, cleanOpts));
    };

    const materials = {
      caveGround: makeStd(baseGround, {
        vertexColors: true,
        normalScaleVec: 1.35,
        roughness: 1.0,
        metalness: 0.02,
        envMapIntensity: 0.16
      }),
      caveRock: makeStd(baseRock, {
        normalScaleVec: 1.45,
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: 0.22
      }),
      caveCeiling: makeStd(baseRock, {
        vertexColors: true,
        normalScaleVec: 1.50,
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: 0.15
      }),
      flagstone: makeStd(baseFlagstone, {
        normalScaleVec: 1.15,
        roughness: 1.0,
        metalness: 0.03,
        envMapIntensity: 0.18
      }),
      bridgeStone: makeStd(baseCarvedStone, {
        normalScaleVec: 1.20,
        roughness: 0.92,
        metalness: 0.05,
        envMapIntensity: 0.24
      }),
      wetDripstone: makePhys(baseDripstone, {
        color: oklchToThreeColor(0.36, 0.05, 72),
        normalScaleVec: 1.25,
        roughness: 0.22,
        metalness: 0.04,
        clearcoat: 0.82,
        clearcoatRoughness: 0.14,
        envMapIntensity: 0.75
      }),
      creviceVoid: makeStd(baseRock, {
        color: oklchToThreeColor(0.035, 0.015, 254),
        normalScaleVec: 0.6,
        roughness: 0.98,
        metalness: 0.0,
        envMapIntensity: 0.02
      }),
      raftWood: makeStd(baseWood, {
        normalScaleVec: 1.15,
        roughness: 0.88,
        metalness: 0.02,
        envMapIntensity: 0.22
      }),
      woodEndGrain: makeStd(baseWoodEnd, {
        normalScaleVec: 1.10,
        roughness: 0.90,
        metalness: 0.02,
        envMapIntensity: 0.18
      }),
      ropeHemp: makeStd(baseRope, {
        normalScaleVec: 1.30,
        roughness: 0.95,
        metalness: 0.01,
        envMapIntensity: 0.14
      }),
      lakeWater: makePhys(baseWater, {
        normalScaleVec: 0.65,
        roughness: 0.08,
        metalness: 0.16,
        clearcoat: 0.96,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.55,
        transparent: true,
        opacity: 0.91
      }),
      puddleWater: makePhys(basePuddle, {
        color: oklchToThreeColor(0.10, 0.04, 235),
        normalScaleVec: 0.35,
        roughness: 0.04,
        metalness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        envMapIntensity: 1.75,
        transparent: true,
        opacity: 0.88,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      }),
      lanternBrass: makeStd(baseBrass, {
        normalScaleVec: 0.85,
        roughness: 0.24,
        metalness: 0.92,
        envMapIntensity: 1.50
      }),
      lanternGlass: makePhys(baseCrystal, {
        color: oklchToThreeColor(0.88, 0.03, 195),
        normalScaleVec: 0.25,
        transparent: true,
        opacity: 0.40,
        roughness: 0.07,
        metalness: 0.06,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        envMapIntensity: 1.55,
        depthWrite: false
      }),
      backpackCloth: makeStd(baseWool, {
        color: oklchToThreeColor(0.58, 0.135, 52),
        normalScaleVec: 0.95,
        roughness: 0.88,
        metalness: 0.01,
        emissive: oklchToThreeColor(0.42, 0.12, 65),
        emissiveIntensity: 0.06,
        envMapIntensity: 0.22
      }),
      explorerCloak: makeStd(baseWool, {
        color: oklchToThreeColor(0.44, 0.115, 240),
        normalScaleVec: 1.05,
        roughness: 0.90,
        metalness: 0.01,
        envMapIntensity: 0.20
      }),
      explorerScarf: makeStd(baseTwill, {
        color: oklchToThreeColor(0.56, 0.165, 28),
        normalScaleVec: 1.10,
        roughness: 0.85,
        metalness: 0.01,
        envMapIntensity: 0.22
      }),
      explorerTunic: makeStd(baseWool, {
        color: oklchToThreeColor(0.76, 0.065, 78),
        normalScaleVec: 0.75,
        roughness: 0.86,
        metalness: 0.01,
        envMapIntensity: 0.20
      }),
      explorerPants: makeStd(baseWool, {
        color: oklchToThreeColor(0.46, 0.065, 92),
        normalScaleVec: 0.85,
        roughness: 0.84,
        metalness: 0.01,
        envMapIntensity: 0.20
      }),
      explorerHat: makeStd(baseWool, {
        color: oklchToThreeColor(0.68, 0.145, 75),
        normalScaleVec: 0.80,
        roughness: 0.78,
        metalness: 0.02,
        envMapIntensity: 0.24
      }),
      explorerLeather: makeStd(baseLeather, {
        color: oklchToThreeColor(0.32, 0.075, 46),
        normalScaleVec: 0.90,
        roughness: 0.36,
        metalness: 0.04,
        envMapIntensity: 0.85
      }),
      darkSole: makeStd(baseLeather, {
        color: oklchToThreeColor(0.16, 0.03, 45),
        normalScaleVec: 0.80,
        roughness: 0.62,
        metalness: 0.02,
        envMapIntensity: 0.30
      }),
      explorerHair: makeStd(baseHair, {
        color: oklchToThreeColor(0.28, 0.065, 48),
        normalScaleVec: 1.05,
        roughness: 0.54,
        metalness: 0.03,
        envMapIntensity: 0.45
      }),
      explorerSkin: makeStd(baseSkin, {
        color: oklchToThreeColor(0.80, 0.072, 56),
        normalScaleVec: 0.35,
        roughness: 0.58,
        metalness: 0.01,
        envMapIntensity: 0.28
      }),
      explorerBlush: makeStd(baseSkin, {
        color: oklchToThreeColor(0.70, 0.13, 22),
        normalScaleVec: 0.20,
        roughness: 0.62,
        metalness: 0.01,
        envMapIntensity: 0.22
      }),
      eyeDark: makePhys(baseCrystal, {
        color: oklchToThreeColor(0.13, 0.025, 250),
        normalScaleVec: 0.08,
        roughness: 0.08,
        metalness: 0.05,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.45
      }),
      eyeCatchlight: new THREE.MeshBasicMaterial({
        color: 0xffffff,
        fog: true
      }),
      gemAmber: makePhys(baseCrystal, {
        color: oklchToThreeColor(0.76, 0.165, 78),
        emissive: oklchToThreeColor(0.62, 0.16, 76),
        emissiveIntensity: 0.22,
        normalScaleVec: 0.65,
        roughness: 0.08,
        metalness: 0.06,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        transparent: true,
        opacity: 0.82,
        envMapIntensity: 1.55
      }),
      gemEmerald: makePhys(baseCrystal, {
        color: oklchToThreeColor(0.72, 0.165, 154),
        emissive: oklchToThreeColor(0.58, 0.16, 152),
        emissiveIntensity: 0.22,
        normalScaleVec: 0.65,
        roughness: 0.08,
        metalness: 0.06,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        transparent: true,
        opacity: 0.82,
        envMapIntensity: 1.55
      }),
      gemSapphire: makePhys(baseCrystal, {
        color: oklchToThreeColor(0.68, 0.165, 248),
        emissive: oklchToThreeColor(0.54, 0.16, 246),
        emissiveIntensity: 0.24,
        normalScaleVec: 0.65,
        roughness: 0.08,
        metalness: 0.06,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        transparent: true,
        opacity: 0.82,
        envMapIntensity: 1.55
      }),
      gemRose: makePhys(baseCrystal, {
        color: oklchToThreeColor(0.74, 0.155, 348),
        emissive: oklchToThreeColor(0.60, 0.15, 346),
        emissiveIntensity: 0.22,
        normalScaleVec: 0.65,
        roughness: 0.08,
        metalness: 0.06,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        transparent: true,
        opacity: 0.82,
        envMapIntensity: 1.55
      }),
      gateCrystalBase: makePhys(baseCrystal, {
        color: oklchToThreeColor(0.68, 0.125, 205),
        emissive: oklchToThreeColor(0.38, 0.10, 210),
        emissiveIntensity: 0.16,
        normalScaleVec: 0.70,
        roughness: 0.09,
        metalness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        transparent: true,
        opacity: 0.82,
        envMapIntensity: 1.55
      }),
      crystalInnerCore: makeStd(baseCrystal, {
        color: oklchToThreeColor(0.88, 0.14, 198),
        emissive: oklchToThreeColor(0.82, 0.16, 198),
        emissiveIntensity: 0.95,
        normalScaleVec: 0.4,
        roughness: 0.18,
        metalness: 0.10
      }),
      distantCrystalSpire: makePhys(baseCrystal, {
        color: oklchToThreeColor(0.28, 0.085, 224),
        emissive: oklchToThreeColor(0.24, 0.095, 212),
        emissiveIntensity: 0.34,
        normalScaleVec: 0.60,
        roughness: 0.14,
        clearcoat: 0.95,
        transparent: true,
        opacity: 0.88,
        envMapIntensity: 1.15
      }),
      stoneLanternEmber: makeStd(baseCrystal, {
        color: oklchToThreeColor(0.84, 0.16, 78),
        emissive: oklchToThreeColor(0.82, 0.17, 76),
        emissiveIntensity: 1.15,
        roughness: 0.20
      }),
      stoneLanternJadeEmber: makeStd(baseCrystal, {
        color: oklchToThreeColor(0.78, 0.17, 162),
        emissive: oklchToThreeColor(0.76, 0.18, 160),
        emissiveIntensity: 1.05,
        roughness: 0.20
      }),
      mushroomCapRed: makeStd(baseSpotted, {
        color: oklchToThreeColor(0.58, 0.165, 28),
        normalScaleVec: 0.75,
        roughness: 0.48,
        metalness: 0.02,
        envMapIntensity: 0.35
      }),
      mushroomGillsCream: makeStd(baseGills, {
        color: oklchToThreeColor(0.80, 0.055, 80),
        normalScaleVec: 1.15,
        roughness: 0.78,
        metalness: 0.01,
        envMapIntensity: 0.18
      }),
      nightMushroomCapTop: makePhys(baseSpotted, {
        color: oklchToThreeColor(0.28, 0.085, 216),
        emissive: oklchToThreeColor(0.26, 0.095, 198),
        emissiveIntensity: 0.22,
        normalScaleVec: 0.70,
        roughness: 0.32,
        clearcoat: 0.65,
        clearcoatRoughness: 0.20,
        envMapIntensity: 0.55
      }),
      nightMushroomBiolum: makeStd(baseGills, {
        color: oklchToThreeColor(0.70, 0.155, 186),
        emissive: oklchToThreeColor(0.68, 0.165, 184),
        emissiveIntensity: 0.78,
        normalScaleVec: 1.15,
        roughness: 0.46,
        metalness: 0.02,
        envMapIntensity: 0.30
      }),
      glowMoss: makeStd(baseFur, {
        color: oklchToThreeColor(0.52, 0.135, 146),
        emissive: oklchToThreeColor(0.46, 0.135, 144),
        emissiveIntensity: 0.26,
        normalScaleVec: 1.15,
        roughness: 0.90,
        metalness: 0.01,
        envMapIntensity: 0.15
      }),
      creatureMole: makeStd(baseFur, {
        color: oklchToThreeColor(0.46, 0.075, 52),
        normalScaleVec: 1.10,
        roughness: 0.91,
        metalness: 0.01,
        envMapIntensity: 0.18
      }),
      creatureCreamFur: makeStd(baseFur, {
        color: oklchToThreeColor(0.78, 0.055, 76),
        normalScaleVec: 0.85,
        roughness: 0.90,
        metalness: 0.01,
        envMapIntensity: 0.18
      }),
      creatureRabbitLizard: makeStd(baseSkin, {
        color: oklchToThreeColor(0.70, 0.125, 128),
        normalScaleVec: 0.75,
        roughness: 0.54,
        metalness: 0.02,
        envMapIntensity: 0.36
      }),
      creatureFrog: makePhys(baseSpotted, {
        color: oklchToThreeColor(0.62, 0.15, 142),
        normalScaleVec: 0.70,
        roughness: 0.18,
        metalness: 0.03,
        clearcoat: 0.78,
        clearcoatRoughness: 0.12,
        envMapIntensity: 0.95
      }),
      pumiceRing: makeStd(basePumice, {
        color: oklchToThreeColor(0.56, 0.042, 74),
        normalScaleVec: 1.40,
        roughness: 0.92,
        metalness: 0.02,
        envMapIntensity: 0.16
      }),
      creatureOtter: makeStd(baseFur, {
        color: oklchToThreeColor(0.52, 0.095, 60),
        normalScaleVec: 1.05,
        roughness: 0.88,
        metalness: 0.02,
        envMapIntensity: 0.22
      }),
      creatureRockBear: makeStd(baseFur, {
        color: oklchToThreeColor(0.60, 0.098, 76),
        normalScaleVec: 1.15,
        roughness: 0.92,
        metalness: 0.02,
        envMapIntensity: 0.18
      }),
      creatureOwlSquirrel: makeStd(baseFur, {
        color: oklchToThreeColor(0.60, 0.105, 294),
        normalScaleVec: 1.05,
        roughness: 0.89,
        metalness: 0.01,
        envMapIntensity: 0.20
      }),
      fireflyCore: new THREE.MeshBasicMaterial({
        color: 0xffffff,
        fog: true,
        toneMapped: false
      }),
      fireflyHalo: new THREE.MeshBasicMaterial({
        map: fireflyHaloTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: true,
        toneMapped: false,
        side: THREE.DoubleSide
      }),
      fireflyTrail: new THREE.MeshBasicMaterial({
        map: fireflyTrailTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: true,
        toneMapped: false,
        side: THREE.DoubleSide
      }),
      fireflyGlow: makeStd(baseCrystal, {
        color: oklchToThreeColor(0.84, 0.20, 128),
        emissive: oklchToThreeColor(0.82, 0.21, 128),
        emissiveIntensity: 1.05,
        roughness: 0.25,
        metalness: 0.02
      }),
      fireflyWing: makePhys(baseCrystal, {
        color: oklchToThreeColor(0.88, 0.08, 122),
        transparent: true,
        opacity: 0.56,
        emissive: oklchToThreeColor(0.72, 0.12, 126),
        emissiveIntensity: 0.28,
        roughness: 0.12,
        depthWrite: false
      }),
      crackGlow: makeStd(baseCrystal, {
        color: oklchToThreeColor(0.84, 0.18, 112),
        emissive: oklchToThreeColor(0.80, 0.19, 110),
        emissiveIntensity: 1.05,
        roughness: 0.28
      }),
      shadowSilhouette: makeStd(baseRock, {
        color: oklchToThreeColor(0.032, 0.016, 255),
        normalScaleVec: 0.25,
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.04,
        transparent: true,
        opacity: 0.90
      }),
      lanternBeamCone: new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        color: oklchToHex(0.84, 0.15, 80),
        transparent: true,
        opacity: 0.15,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide
      }),
      puddleReflectGlow: new THREE.MeshBasicMaterial({
        map: fireflyHaloTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.52,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: true,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3
      }),
      puddleRippleRing: new THREE.MeshBasicMaterial({
        map: puddleRippleTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.45,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: true,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4
      }),
      puddleWetRim: new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        color: oklchToHex(0.03, 0.015, 250),
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      }),
      contactShadow: new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.88,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3
      }),
      skyVault: new THREE.MeshBasicMaterial({
        map: skyVaultTex,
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
    createContactShadowTexture,
    createFireflyHaloTexture
  };
})(window);
