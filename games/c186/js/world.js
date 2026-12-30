/* ============================================================================
   js/world.js — 実在風景基準の3Dワールド構築モジュール（v3全面刷新版）
   ----------------------------------------------------------------------------
   【v3 3Dビジュアル改善ハイライト】
   1. 海と海岸線の抜本刷新：
      - ベージュ横縞の原因だった海底 seaBed を廃止し、高密度不透明シェーダー海面 seaMesh で遠山裾野まで充填。
      - 水没していた海岸砂浜 beachMesh を崖下 Y=+0.06m → 波打ち際 Y=-0.09m → 浅瀬 Y=-0.24m の自然入江スロープへ修正し、
        波打ち際に濡れた艶を持つ mat_wet_sand リボンと2層レース泡フォームを配置。
      - 沖合左半分に海食岩礁（スケーリー）2群・赤白航路標識ブイ2基・遠景小型ヨット1隻を追加して空間密度を充実。
   2. 背景の3層独立立体山塊（計16基）：
      - 一枚壁リボン createMountainRangeGeometry を廃止し、支尾根と谷筋・標高別＆谷間AO＆大気遠近の頂点カラーを持つ
        独立山塊 createSculptedHillMassif 計16基を前後3層（37〜46m / 51〜62m / 68〜82m）に互い違い配置。
   3. 樹木36本と植生の脱プラスチック造形：
      - 3球風船シルエットを廃し、8小房複合＋頂点カラーAO焼き込み createTuftedFoliageClumpGeometry による
        広葉樹6房構成・縦ひだ凹凸 createFlutedCypressTierGeometry 5段糸杉・個体色差付き花果樹5房構成へ刷新。
   4. 旋回カモメ3羽の反転黒化根治と立体海鳥造形：
      - scale.x = -1 を禁止し、正方向2関節M字ベントウイング（黒風切羽先端）・流線胴体・頭・黄嘴・扇尾羽を造形。
   5. 主役積雲19パフのボリューム位置＆パフ間くぼみAO属性焼き込み、遠景雲3段トーン化。
   6. 素の図形とクローン並びの排除：8条縦溝カボチャ・波打ち外葉キャベツ・尖り反り双葉・5枚花弁立体花冠・
      たわみ曲面洗濯物12枚・体格＆帽子3種バリエーション付き住民キャラクター。
   ============================================================================ */

(function (global) {
  'use strict';

  const Amefuri = (global.Amefuri = global.Amefuri || {});

  // ワールドボックスUV正規化
  function normalizeBoxUVs(geometry, uvScale) {
    const scale = uvScale || 0.5;
    geometry.computeVertexNormals();
    const pos = geometry.attributes.position;
    const norm = geometry.attributes.normal;
    if (!pos || !norm) return geometry;
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const nx = Math.abs(norm.getX(i));
      const ny = Math.abs(norm.getY(i));
      const nz = Math.abs(norm.getZ(i));
      if (ny >= nx && ny >= nz) {
        uvs[i * 2] = x * scale;
        uvs[i * 2 + 1] = z * scale;
      } else if (nx >= ny && nx >= nz) {
        uvs[i * 2] = z * scale;
        uvs[i * 2 + 1] = y * scale;
      } else {
        uvs[i * 2] = x * scale;
        uvs[i * 2 + 1] = y * scale;
      }
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    return geometry;
  }

  // vertexColors: true マテリアルを使用する全ジオメトリに確実に頂点カラーAO属性を付与
  function ensureVerticalVertexAO(geometry, bottomMul, topMul) {
    geometry.computeBoundingBox();
    const bb = geometry.boundingBox;
    const pos = geometry.attributes.position;
    const minY = bb ? bb.min.y : 0;
    const spanY = bb ? Math.max(0.001, bb.max.y - bb.min.y) : 1;
    const bM = bottomMul !== undefined ? bottomMul : 0.68;
    const tM = topMul !== undefined ? topMul : 1.02;
    const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const t = Math.max(0, Math.min(1, (pos.getY(i) - minY) / spanY));
      const ao = bM + (tM - bM) * Math.pow(t, 0.78);
      cols[i * 3] = ao * 0.97;
      cols[i * 3 + 1] = ao;
      cols[i * 3 + 2] = ao * 0.98;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return geometry;
  }

  // 複数 BufferGeometry 統合ヘルパー（r128 標準のみ、外部依存ゼロ）
  function mergeBufferGeometriesList(geos) {
    let totalVerts = 0;
    let hasColor = false;
    for (let i = 0; i < geos.length; i++) {
      totalVerts += geos[i].attributes.position.count;
      if (geos[i].attributes.color) hasColor = true;
    }
    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const uvs = new Float32Array(totalVerts * 2);
    const colors = hasColor ? new Float32Array(totalVerts * 3) : null;
    const indices = [];

    let vOffset = 0;
    for (let gIdx = 0; gIdx < geos.length; gIdx++) {
      const g = geos[gIdx];
      if (!g.attributes.normal) g.computeVertexNormals();
      const pos = g.attributes.position;
      const norm = g.attributes.normal;
      const uv = g.attributes.uv;
      const col = g.attributes.color;
      const count = pos.count;

      for (let i = 0; i < count; i++) {
        const dst3 = (vOffset + i) * 3;
        const dst2 = (vOffset + i) * 2;
        positions[dst3] = pos.getX(i);
        positions[dst3 + 1] = pos.getY(i);
        positions[dst3 + 2] = pos.getZ(i);
        normals[dst3] = norm ? norm.getX(i) : 0;
        normals[dst3 + 1] = norm ? norm.getY(i) : 1;
        normals[dst3 + 2] = norm ? norm.getZ(i) : 0;
        uvs[dst2] = uv ? uv.getX(i) : 0;
        uvs[dst2 + 1] = uv ? uv.getY(i) : 0;
        if (colors) {
          colors[dst3] = col ? col.getX(i) : 1;
          colors[dst3 + 1] = col ? col.getY(i) : 1;
          colors[dst3 + 2] = col ? col.getZ(i) : 1;
        }
      }

      const idxAttr = g.getIndex();
      if (idxAttr) {
        for (let k = 0; k < idxAttr.count; k++) {
          indices.push(idxAttr.getX(k) + vOffset);
        }
      } else {
        for (let k = 0; k < count; k++) {
          indices.push(vOffset + k);
        }
      }
      vOffset += count;
    }

    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    if (colors) {
      merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    merged.setIndex(indices);
    return merged;
  }

  // LatheGeometry ヘルパー
  function createSafeLathe(points2D, segments) {
    const pts = points2D.map((p) => new THREE.Vector2(Math.max(0.004, p[0]), p[1]));
    const geo = new THREE.LatheGeometry(pts, segments || 30);
    geo.computeVertexNormals();
    return geo;
  }

  // 真球の硬さを消す3軸サイン複合変位ジオメトリ
  function createOrganicLumpGeometry(radius, wSeg, hSeg, amp, phase) {
    const geo = new THREE.SphereGeometry(radius, wSeg || 32, hSeg || 24);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const len = Math.hypot(x, y, z) || 1;
      const nx = x / len;
      const ny = y / len;
      const nz = z / len;
      const disp =
        1.0 +
        amp *
          (0.46 * Math.sin(nx * 3.1 + phase) * Math.cos(ny * 2.8 - phase * 0.6) +
           0.34 * Math.cos(nz * 3.3 + phase * 1.2) * Math.sin(nx * 2.3 + ny * 2.1) +
           0.20 * Math.sin(nx * 6.2 + nz * 5.8 + phase) * Math.cos(ny * 5.4));
      pos.setXYZ(i, x * disp, y * disp, z * disp);
    }
    geo.computeVertexNormals();
    return geo;
  }

  // 8個の大小扁平小房を非対称結合し、内部・下部の濃い葉影AOを頂点カラー焼き込みした複合葉房ジオメトリ
  function createTuftedFoliageClumpGeometry(variant) {
    const lobeLayouts = [
      [
        { x: 0.00, y: 0.06, z: 0.00, rx: 0.45, ry: 0.34, rz: 0.43, ph: 0.4 },
        { x: -0.34, y: -0.05, z: 0.16, rx: 0.36, ry: 0.28, rz: 0.34, ph: 1.5 },
        { x: 0.35, y: -0.04, z: 0.14, rx: 0.35, ry: 0.27, rz: 0.33, ph: 2.7 },
        { x: -0.22, y: -0.08, z: -0.30, rx: 0.37, ry: 0.28, rz: 0.35, ph: 3.8 },
        { x: 0.26, y: -0.06, z: -0.28, rx: 0.34, ry: 0.26, rz: 0.33, ph: 4.9 },
        { x: -0.18, y: 0.22, z: 0.08, rx: 0.33, ry: 0.27, rz: 0.31, ph: 1.1 },
        { x: 0.20, y: 0.20, z: -0.06, rx: 0.31, ry: 0.26, rz: 0.30, ph: 2.3 },
        { x: 0.02, y: 0.14, z: 0.30, rx: 0.29, ry: 0.24, rz: 0.28, ph: 5.5 }
      ],
      [
        { x: 0.02, y: 0.04, z: -0.02, rx: 0.43, ry: 0.33, rz: 0.42, ph: 1.2 },
        { x: -0.36, y: -0.03, z: -0.08, rx: 0.35, ry: 0.27, rz: 0.34, ph: 2.4 },
        { x: 0.32, y: -0.06, z: 0.20, rx: 0.36, ry: 0.27, rz: 0.34, ph: 3.6 },
        { x: -0.14, y: -0.07, z: 0.32, rx: 0.33, ry: 0.26, rz: 0.32, ph: 4.4 },
        { x: 0.18, y: -0.05, z: -0.32, rx: 0.34, ry: 0.26, rz: 0.32, ph: 0.7 },
        { x: 0.16, y: 0.22, z: 0.06, rx: 0.32, ry: 0.26, rz: 0.31, ph: 2.9 },
        { x: -0.20, y: 0.19, z: -0.10, rx: 0.30, ry: 0.25, rz: 0.29, ph: 5.1 },
        { x: -0.02, y: 0.26, z: 0.10, rx: 0.27, ry: 0.23, rz: 0.27, ph: 1.8 }
      ],
      [
        { x: -0.02, y: 0.05, z: 0.02, rx: 0.42, ry: 0.32, rz: 0.41, ph: 2.1 },
        { x: -0.31, y: -0.05, z: 0.22, rx: 0.33, ry: 0.26, rz: 0.32, ph: 3.3 },
        { x: 0.33, y: -0.04, z: -0.14, rx: 0.34, ry: 0.26, rz: 0.33, ph: 4.7 },
        { x: -0.24, y: -0.07, z: -0.24, rx: 0.32, ry: 0.25, rz: 0.31, ph: 0.9 },
        { x: 0.14, y: -0.06, z: 0.30, rx: 0.31, ry: 0.25, rz: 0.30, ph: 5.8 },
        { x: -0.12, y: 0.21, z: 0.04, rx: 0.31, ry: 0.25, rz: 0.30, ph: 1.6 },
        { x: 0.18, y: 0.18, z: 0.10, rx: 0.28, ry: 0.24, rz: 0.28, ph: 3.9 }
      ]
    ];
    const spec = lobeLayouts[variant % lobeLayouts.length];
    const parts = [];
    for (let i = 0; i < spec.length; i++) {
      const lb = spec[i];
      const g = createOrganicLumpGeometry(1.0, 14, 10, 0.16, lb.ph);
      g.scale(lb.rx, lb.ry, lb.rz);
      g.translate(lb.x, lb.y, lb.z);
      g.computeVertexNormals();
      parts.push(g);
    }
    const merged = mergeBufferGeometriesList(parts);
    const pos = merged.attributes.position;
    const cols = new Float32Array(pos.count * 3);

    // 房中心からの外側距離とローカルY高さに加え、隣接小房間の食い込み谷間AOを計算
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const rad = Math.hypot(vx, vy * 1.15, vz);
      const radialT = Math.max(0, Math.min(1, (rad - 0.24) / 0.48));
      const heightT = Math.max(0, Math.min(1, (vy + 0.34) / 0.84));

      // 複数の小房内部に近い頂点（房間のくぼみ）をさらに引き締める
      let insideScore = 0;
      for (let k = 0; k < spec.length; k++) {
        const lb = spec[k];
        const nd = Math.hypot((vx - lb.x) / lb.rx, (vy - lb.y) / lb.ry, (vz - lb.z) / lb.rz);
        if (nd < 1.12) insideScore += (1.12 - nd);
      }
      const pocketOcc = Math.max(0, Math.min(0.28, (insideScore - 0.22) * 0.42));
      const aoT = Math.max(0, Math.min(1, radialT * 0.46 + heightT * 0.62 - pocketOcc));

      // 下部・奥のくぼみ rgb(0.46, 0.52, 0.48) → 上部外側 rgb(1.04, 1.04, 0.98)
      cols[i * 3] = 0.46 + aoT * (1.04 - 0.46);
      cols[i * 3 + 1] = 0.52 + aoT * (1.04 - 0.52);
      cols[i * 3 + 2] = 0.48 + aoT * (0.98 - 0.48);
    }
    merged.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return merged;
  }

  // 海岸糸杉用の7〜9条縦ひだ凹凸＋下部頂点AO付き段ジオメトリ
  function createFlutedCypressTierGeometry() {
    const radialSegs = 28;
    const heightSegs = 14;
    const profile = [
      [0.10, 0.00],
      [0.50, 0.12],
      [0.47, 0.38],
      [0.36, 0.74],
      [0.21, 1.08],
      [0.08, 1.34],
      [0.015, 1.46]
    ];

    function sampleRadius(yNorm) {
      const scaled = yNorm * (profile.length - 1);
      const i0 = Math.min(profile.length - 2, Math.floor(scaled));
      const f = scaled - i0;
      const r = profile[i0][0] + (profile[i0 + 1][0] - profile[i0][0]) * f;
      const y = profile[i0][1] + (profile[i0 + 1][1] - profile[i0][1]) * f;
      return { r: r, y: y };
    }

    const positions = [];
    const uvs = [];
    const colors = [];
    const indices = [];

    for (let iy = 0; iy <= heightSegs; iy++) {
      const v = iy / heightSegs;
      const py = sampleRadius(v);
      const fluteFade = Math.sin(Math.min(1, v * 1.15) * Math.PI);
      for (let ix = 0; ix <= radialSegs; ix++) {
        const u = ix / radialSegs;
        const theta = u * Math.PI * 2;
        const flute =
          1.0 +
          fluteFade *
            (0.15 * Math.sin(theta * 7.0 + py.y * 3.2) +
             0.07 * Math.cos(theta * 9.0 - py.y * 2.4));
        const rad = py.r * flute;
        positions.push(Math.cos(theta) * rad, py.y, Math.sin(theta) * rad);
        uvs.push(u * 2.0, v * 1.6);

        const ridgeBright = 0.90 + 0.12 * Math.sin(theta * 7.0 + py.y * 3.2);
        const hAO = 0.48 + 0.56 * Math.pow(v, 0.72);
        const ao = hAO * ridgeBright;
        colors.push(ao * 0.94, ao, ao * 0.96);
      }
    }

    const stride = radialSegs + 1;
    for (let iy = 0; iy < heightSegs; iy++) {
      for (let ix = 0; ix < radialSegs; ix++) {
        const a = iy * stride + ix;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  // 独立した立体山塊（マッシーフ）：支尾根と谷筋・標高＆谷間AO＆大気遠近の頂点カラー焼き込み
  function createSculptedHillMassif(opts) {
    const OKLCH = Amefuri.OKLCH;
    const rx = opts.rx || 12.0;
    const rz = opts.rz || 8.5;
    const peakH = opts.peakH || 5.0;
    const tier = opts.tier || 1;
    const phase = opts.phase || 0.0;
    const rings = opts.rings || 20;
    const sectors = opts.sectors || 28;
    // hillside_terrain_1024 の平均リニア反射率 (~0.56) を補正し画面上の実効アルベドを指定 OKLCH に一致させる
    const texLinComp = 1.62;

    function evalMassifHeight(nx, nz) {
      // ピーク位置の自然な非対称オフセット
      const px = nx - 0.12 * Math.cos(phase);
      const pz = nz + 0.10 * Math.sin(phase * 1.3);
      const r = Math.hypot(px, pz);
      if (r >= 1.0) return -0.65;

      const ang = Math.atan2(pz, px);
      const dome = Math.pow(1.0 - r * r, 1.32);
      // 主尾根から張り出す3本の支尾根（スパー）と谷筋の窪み
      const spurEnv = Math.pow(r, 0.85) * Math.pow(1.0 - r, 0.72) * 2.45;
      const spurs =
        0.24 * Math.cos(ang * 3.0 + phase) +
        0.13 * Math.cos(ang * 5.0 - phase * 1.4) +
        0.07 * Math.sin(ang * 2.0 + phase * 0.7);
      const raw = peakH * Math.max(0.0, dome + spurEnv * spurs);
      const skirtDrop = r > 0.88 ? ((r - 0.88) / 0.12) * 0.65 : 0.0;
      return raw - skirtDrop;
    }

    const gridCols = sectors + 1;
    const positions = [];
    const uvs = [];
    const rawHeights = new Float32Array((rings + 1) * gridCols);
    const normCoords = [];

    for (let ir = 0; ir <= rings; ir++) {
      const rFrac = ir / rings;
      for (let is = 0; is <= sectors; is++) {
        const sFrac = is / sectors;
        const theta = sFrac * Math.PI * 2;
        // 外周輪郭にも有機的な入り組みを与える
        const rimWarp = 1.0 + 0.11 * Math.sin(theta * 3.0 + phase) + 0.06 * Math.cos(theta * 4.0 - phase);
        const nx = Math.cos(theta) * rFrac * rimWarp;
        const nz = Math.sin(theta) * rFrac * rimWarp;
        const clampedR = Math.hypot(nx, nz);
        const scaleBack = clampedR > 1.0 ? 1.0 / clampedR : 1.0;
        const enx = nx * scaleBack;
        const enz = nz * scaleBack;

        const vy = ir === 0 ? evalMassifHeight(0, 0) : evalMassifHeight(enx, enz);
        const vx = (ir === 0 ? 0 : enx) * rx;
        const vz = (ir === 0 ? 0 : enz) * rz;

        positions.push(vx, vy, vz);
        uvs.push(0.5 + enx * 1.4, 0.5 + enz * 1.4);
        rawHeights[ir * gridCols + is] = vy;
        normCoords.push(ir === 0 ? 0 : enx, ir === 0 ? 0 : enz);
      }
    }

    // 各頂点の谷間凹み度 (concavity) と標高比率 (hNorm) から OKLCH 頂点カラーを算出
    const colors = new Float32Array((rings + 1) * gridCols * 3);
    for (let ir = 0; ir <= rings; ir++) {
      for (let is = 0; is <= sectors; is++) {
        const idx = ir * gridCols + is;
        const vy = rawHeights[idx];
        const enx = normCoords[idx * 2];
        const enz = normCoords[idx * 2 + 1];

        // 接線方向の近傍4点で尾根・谷の曲率（谷の凹み度）を評価
        const eps = 0.11;
        const hAvg =
          (evalMassifHeight(Math.max(-0.99, Math.min(0.99, enx + eps)), enz) +
           evalMassifHeight(Math.max(-0.99, Math.min(0.99, enx - eps)), enz) +
           evalMassifHeight(enx, Math.max(-0.99, Math.min(0.99, enz + eps))) +
           evalMassifHeight(enx, Math.max(-0.99, Math.min(0.99, enz - eps)))) * 0.25;
        const concavity = Math.max(0.0, Math.min(1.0, (hAvg - vy) / Math.max(0.25, peakH * 0.11)));
        const hNorm = Math.max(0.0, Math.min(1.0, vy / Math.max(0.5, peakH)));

        let L, C, H;
        if (tier === 1) {
          // 第1層：裾野 OKLCH(0.33, 0.085, 152) → 中腹 (0.50, 0.105, 142) → 山頂 (0.64, 0.095, 130)
          if (hNorm < 0.5) {
            const t = hNorm * 2.0;
            L = 0.33 + t * (0.50 - 0.33);
            C = 0.085 + t * (0.105 - 0.085);
            H = 152 + t * (142 - 152);
          } else {
            const t = (hNorm - 0.5) * 2.0;
            L = 0.50 + t * (0.64 - 0.50);
            C = 0.105 + t * (0.095 - 0.105);
            H = 142 + t * (130 - 142);
          }
          L *= 1.0 - 0.36 * concavity;
          H += 18.0 * concavity;
        } else if (tier === 2) {
          // 第2層：裾野 OKLCH(0.36, 0.070, 182) → 中腹 (0.49, 0.078, 174) → 稜線 (0.60, 0.072, 164)
          if (hNorm < 0.5) {
            const t = hNorm * 2.0;
            L = 0.36 + t * (0.49 - 0.36);
            C = 0.070 + t * (0.078 - 0.070);
            H = 182 + t * (174 - 182);
          } else {
            const t = (hNorm - 0.5) * 2.0;
            L = 0.49 + t * (0.60 - 0.49);
            C = 0.078 + t * (0.072 - 0.078);
            H = 174 + t * (164 - 174);
          }
          L *= 1.0 - 0.32 * concavity;
          H += 14.0 * concavity;
        } else {
          // 第3層：大気遠近で空色に溶け込む裾野 OKLCH(0.52, 0.062, 224) → 稜線 (0.65, 0.068, 220)
          L = 0.52 + hNorm * (0.65 - 0.52);
          C = 0.062 + hNorm * (0.068 - 0.062);
          H = 224 + hNorm * (220 - 224);
          L *= 1.0 - 0.24 * concavity;
        }

        const lin = OKLCH.toLinearRGB(L, C, H);
        colors[idx * 3] = Math.min(1.25, lin[0] * texLinComp);
        colors[idx * 3 + 1] = Math.min(1.25, lin[1] * texLinComp);
        colors[idx * 3 + 2] = Math.min(1.25, lin[2] * texLinComp);
      }
    }

    const indices = [];
    for (let ir = 0; ir < rings; ir++) {
      for (let is = 0; is < sectors; is++) {
        const a = ir * gridCols + is;
        const b = a + 1;
        const c = a + gridCols;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  // 平面カット＆節理リッジ変位を入れたゴツゴツした自然割石ジオメトリ
  function createCraggyRockGeometry(seedOffset) {
    const geo = new THREE.IcosahedronGeometry(1.0, 2);
    const pos = geo.attributes.position;
    const planes = [
      { nx: 0.72, ny: 0.56, nz: 0.41, d: 0.80 },
      { nx: -0.68, ny: 0.52, nz: 0.51, d: 0.82 },
      { nx: 0.25, ny: 0.84, nz: -0.48, d: 0.78 },
      { nx: -0.42, ny: 0.65, nz: -0.63, d: 0.81 },
      { nx: 0.86, ny: -0.18, nz: -0.47, d: 0.85 },
      { nx: -0.81, ny: -0.22, nz: 0.54, d: 0.84 },
      { nx: 0.12, ny: -0.96, nz: 0.25, d: 0.62 }
    ];

    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);

      const n =
        1.0 +
        0.13 * Math.sin(x * 3.7 + seedOffset) * Math.cos(z * 3.3 - seedOffset) +
        0.08 * Math.cos(y * 4.5 + seedOffset * 1.7);
      x *= n;
      y *= n;
      z *= n;

      for (let p = 0; p < planes.length; p++) {
        const pl = planes[p];
        const rotAng = seedOffset * 0.7 + p * 0.45;
        const pnx = pl.nx * Math.cos(rotAng) - pl.nz * Math.sin(rotAng);
        const pnz = pl.nx * Math.sin(rotAng) + pl.nz * Math.cos(rotAng);
        const dot = x * pnx + y * pl.ny + z * pnz;
        if (dot > pl.d) {
          const excess = (dot - pl.d) * 0.78;
          x -= pnx * excess;
          y -= pl.ny * excess;
          z -= pnz * excess;
        }
      }
      if (y < -0.56) y = -0.56 + (y + 0.56) * 0.25;
      pos.setXYZ(i, x, y, z);
    }
    return normalizeBoxUVs(geo, 0.85);
  }

  // 外側にゆるく反り返る5枚の細長い草葉ブレード統合ジオメトリ（頂点カラーAO付き）
  function createGrassTuftGeometry() {
    const bladeCount = 5;
    const segsY = 4;
    const positions = [];
    const uvs = [];
    const colors = [];
    const indices = [];
    let vertOffset = 0;

    for (let b = 0; b < bladeCount; b++) {
      const azim = (b / bladeCount) * Math.PI * 2 + (b % 2) * 0.28;
      const cosA = Math.cos(azim);
      const sinA = Math.sin(azim);
      const perpX = -sinA;
      const perpZ = cosA;

      const bladeH = 0.27 + (b % 3) * 0.065;
      const bend = 0.095 + ((b + 1) % 3) * 0.038;
      const baseW = 0.034;
      const baseOffset = 0.025;

      for (let s = 0; s <= segsY; s++) {
        const t = s / segsY;
        const halfW = baseW * (1.0 - t * 0.90);
        const rOut = baseOffset + t * t * bend;
        const py = t * bladeH * (1.0 - t * t * 0.10);
        const cx = cosA * rOut;
        const cz = sinA * rOut;

        const cup = halfW * 0.22;
        positions.push(
          cx - perpX * halfW - cosA * cup, py, cz - perpZ * halfW - sinA * cup,
          cx + perpX * halfW - cosA * cup, py, cz + perpZ * halfW - sinA * cup
        );
        uvs.push(0, t, 1, t);
        const ao = 0.56 + 0.50 * Math.pow(t, 0.75);
        colors.push(ao * 0.96, ao, ao * 0.94, ao * 0.96, ao, ao * 0.94);
      }

      for (let s = 0; s < segsY; s++) {
        const r0 = vertOffset + s * 2;
        const r1 = r0 + 2;
        indices.push(r0, r0 + 1, r1, r0 + 1, r1 + 1, r1);
      }
      vertOffset += (segsY + 1) * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  // 先端が尖って外へ反り返る双葉・若葉ブレードジオメトリ（素のSphereGeometry廃止）
  function createPointedLeafBladeGeometry(length, width) {
    const len = length || 0.19;
    const wid = width || 0.11;
    const segU = 6;
    const segV = 4;
    const positions = [];
    const uvs = [];
    const colors = [];
    const indices = [];

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU; // 0: 茎元 → 1: 尖った葉先
      const profileW = Math.sin(Math.pow(u, 0.72) * Math.PI) * wid * 0.5;
      const archY = Math.sin(u * Math.PI * 0.78) * len * 0.24 - u * u * len * 0.14;
      const px = u * len;
      for (let iv = 0; iv <= segV; iv++) {
        const v = iv / segV; // 0..1 横幅
        const lat = (v - 0.5) * 2.0;
        const pz = lat * profileW;
        // 中央葉脈がわずかに窪み両翼がふっくら持ち上がる立体葉断面
        const foldY = Math.abs(lat) * 0.014 * (1.0 - u * 0.5);
        positions.push(px, archY + foldY, pz);
        uvs.push(u, v);
        const ao = 0.62 + 0.44 * u;
        colors.push(ao * 0.96, ao, ao * 0.94);
      }
    }

    const stride = segV + 1;
    for (let iu = 0; iu < segU; iu++) {
      for (let iv = 0; iv < segV; iv++) {
        const a = iu * stride + iv;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  // 5枚花弁の立体花冠ジオメトリ（素のSphereGeometry丸玉花を全廃）
  function createFivePetalFlowerGeometry(radius) {
    const r = radius || 0.10;
    const petals = [];
    for (let p = 0; p < 5; p++) {
      const blade = createPointedLeafBladeGeometry(r * 1.12, r * 0.86);
      blade.rotateZ(0.28);
      blade.translate(r * 0.10, 0, 0);
      blade.rotateY((p / 5) * Math.PI * 2);
      petals.push(blade);
    }
    const merged = mergeBufferGeometriesList(petals);
    merged.computeVertexNormals();
    return merged;
  }

  // 円周8条の縦溝凹凸を持つ立体カボチャジオメトリ
  function createRibbedPumpkinGeometry() {
    const geo = new THREE.SphereGeometry(0.32, 32, 20);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const theta = Math.atan2(z, x);
      const rXZ = Math.hypot(x, z);
      const ribMask = Math.min(1.0, rXZ / 0.14);
      const rib = 1.0 + 0.12 * ribMask * Math.cos(theta * 8.0);
      // 上下頂部のへこみ（臍・ヘタ座）
      const polarDent = 1.0 - 0.18 * Math.pow(Math.abs(y) / 0.32, 3.0);
      pos.setXYZ(i, x * rib, (y * 0.76 * polarDent) + 0.22, z * rib);
    }
    geo.computeVertexNormals();
    return geo;
  }

  // 外葉3枚の波打つ重なりを持つ立体キャベツジオメトリ
  function createLayeredCabbageGeometry() {
    const core = createOrganicLumpGeometry(0.24, 20, 16, 0.08, 1.4);
    core.scale(1.05, 0.88, 1.05);
    core.translate(0, 0.22, 0);
    ensureVerticalVertexAO(core, 0.65, 1.04);
    const parts = [core];

    for (let k = 0; k < 3; k++) {
      const shell = new THREE.SphereGeometry(0.28, 16, 12, 0, Math.PI * 1.15, 0.22, Math.PI * 0.68);
      const sp = shell.attributes.position;
      for (let i = 0; i < sp.count; i++) {
        const vx = sp.getX(i);
        const vy = sp.getY(i);
        const vz = sp.getZ(i);
        const ang = Math.atan2(vz, vx);
        const wave = 1.0 + 0.11 * Math.sin(ang * 5.0 + k * 2.1) * Math.max(0, (vy + 0.1) / 0.35);
        const flare = vy > 0.06 ? 1.0 + (vy - 0.06) * 0.45 : 1.0;
        sp.setXYZ(i, vx * wave * flare, vy * 0.86 + 0.23, vz * wave * flare);
      }
      shell.rotateY((k / 3) * Math.PI * 2 + 0.4);
      shell.computeVertexNormals();
      ensureVerticalVertexAO(shell, 0.58, 1.05);
      parts.push(shell);
    }
    return mergeBufferGeometriesList(parts);
  }

  // 有機的な8制御点スプライン水たまりジオメトリ
  function createOrganicPuddleGeometry(variant) {
    const radiiSets = [
      [1.02, 0.78, 1.12, 0.86, 0.98, 0.72, 1.08, 0.84],
      [0.84, 1.10, 0.76, 1.04, 0.88, 1.14, 0.74, 0.96],
      [1.08, 0.88, 0.74, 1.12, 0.82, 0.96, 1.06, 0.78]
    ];
    const rList = radiiSets[variant % radiiSets.length];
    const pts = [];
    for (let i = 0; i < rList.length; i++) {
      const a = (i / rList.length) * Math.PI * 2;
      pts.push(new THREE.Vector2(Math.cos(a) * rList[i], Math.sin(a) * rList[i]));
    }
    const curve = new THREE.SplineCurve(pts);
    const sampled = curve.getPoints(40);
    const shape = new THREE.Shape(sampled);
    shape.closePath();

    const geo = normalizeBoxUVs(
      new THREE.ExtrudeGeometry(shape, {
        depth: 0.012,
        bevelEnabled: true,
        bevelThickness: 0.005,
        bevelSize: 0.035,
        bevelSegments: 2,
        curveSegments: 24
      }),
      0.85
    );
    geo.rotateX(Math.PI * 0.5);
    return geo;
  }

  function enableShadows(root, cast, receive) {
    const doCast = cast !== undefined ? cast : true;
    const doRecv = receive !== undefined ? receive : true;
    root.traverse((node) => {
      if (node.isMesh && !node.userData.noShadow) {
        node.castShadow = doCast;
        node.receiveShadow = doRecv;
      }
    });
  }

  // 入江海岸線の基準カーブ（海シェーダーの shoreX と完全一致）
  function evalCoveShorelineX(z) {
    const zr = Math.max(-1.0, Math.min(1.0, z / 9.8));
    return -4.85 - 1.35 * (1.0 - zr * zr);
  }

  function buildWorldScene(renderer, texLib) {
    const BAKE = Amefuri.TOWN_BAKE;
    const M = texLib.materials;
    const OKLCH = Amefuri.OKLCH;

    const scene = new THREE.Scene();
    const horizonHex = OKLCH.toHex(0.72, 0.075, 230);
    scene.background = new THREE.Color(horizonHex);
    scene.fog = new THREE.FogExp2(horizonHex, 0.0068);

    // 屋外スカイ＆アース環境ドームから PMREM 環境反射マップを生成
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    pmremGenerator.compileEquirectangularShader();
    const roomEnv = new THREE.RoomEnvironment();
    const envRT = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;

    // -------------------------------------------------------------------------
    // 1. 空のグラデーションドーム & 明暗レンジを深めた3点照明（2048×2048 PCFSoftShadowMap）
    // -------------------------------------------------------------------------
    const skyUniforms = {
      uTopColor: { value: new THREE.Color(OKLCH.toHex(0.45, 0.145, 248)) },
      uMidColor: { value: new THREE.Color(OKLCH.toHex(0.62, 0.105, 236)) },
      uHorizonColor: { value: new THREE.Color(horizonHex) }
    };
    const skyGeo = new THREE.SphereGeometry(96, 32, 24);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader: [
        'varying vec3 vWorldPos;',
        'void main() {',
        '  vec4 wp = modelMatrix * vec4(position, 1.0);',
        '  vWorldPos = wp.xyz;',
        '  gl_Position = projectionMatrix * viewMatrix * wp;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uTopColor;',
        'uniform vec3 uMidColor;',
        'uniform vec3 uHorizonColor;',
        'varying vec3 vWorldPos;',
        'void main() {',
        '  float h = clamp(normalize(vWorldPos).y, 0.0, 1.0);',
        '  vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.26, h));',
        '  col = mix(col, uTopColor, smoothstep(0.22, 0.78, h));',
        '  gl_FragColor = vec4(col, 1.0);',
        '}'
      ].join('\n')
    });
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    scene.add(skyDome);

    // 地面バウンスを L=0.17 に引き締めた半球光 (強度 0.27：軒裏・木陰・岩陰に L=0.10〜0.18 の暗部を形成)
    const hemiLight = new THREE.HemisphereLight(
      OKLCH.toHex(0.75, 0.065, 234),
      OKLCH.toHex(0.17, 0.045, 140),
      0.27
    );
    scene.add(hemiLight);

    // 太陽主光源（晴天基準強度 1.78）
    const sunLight = new THREE.DirectionalLight(OKLCH.toHex(0.97, 0.042, 84), 1.78);
    sunLight.position.set(-16.0, 17.5, 12.5);
    sunLight.target.position.set(1.2, 0.0, 0.0);
    scene.add(sunLight.target);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 2.0;
    sunLight.shadow.camera.far = 52.0;
    sunLight.shadow.camera.left = -16.5;
    sunLight.shadow.camera.right = 16.5;
    sunLight.shadow.camera.top = 15.5;
    sunLight.shadow.camera.bottom = -15.5;
    sunLight.shadow.bias = -0.00025;
    sunLight.shadow.normalBias = 0.012;
    scene.add(sunLight);

    // 影面の暗さを潰さない最小限の補助スカイフィル光 (強度 0.08)
    const fillLight = new THREE.DirectionalLight(OKLCH.toHex(0.68, 0.075, 232), 0.08);
    fillLight.position.set(14.0, 9.0, -10.0);
    scene.add(fillLight);

    // -------------------------------------------------------------------------
    // 2. 実地表高さ関数 getSurfaceHeightAt(x, z, pondWaterLevel) ＆ 接地AOシステム
    // -------------------------------------------------------------------------
    const TCFG = BAKE.TERRACE_CONFIG;
    const farmDef = BAKE.SPOT_REACTION_DEFS.farm;
    const pondDef = BAKE.SPOT_REACTION_DEFS.pond;
    const sportsDef = BAKE.SPOT_REACTION_DEFS.sports;

    const pathDefs = [
      { x: 1.7, z: 0.05, w: 4.2, d: 3.4 },
      { x: -1.8, z: 0.05, w: 4.6, d: 1.45 },
      { x: 5.2, z: 0.05, w: 4.2, d: 1.45 },
      { x: 1.7, z: -3.35, w: 1.55, d: 4.55 },
      { x: 1.7, z: 3.4, w: 1.55, d: 4.6 }
    ];

    function getSurfaceHeightAt(x, z, pondWaterLevel) {
      if (x >= TCFG.minX && x <= TCFG.maxX && z >= TCFG.minZ && z <= TCFG.maxZ) {
        return TCFG.elevationY;
      }
      if (
        Math.abs(x - TCFG.stairCenterX) <= TCFG.stairHalfWidth &&
        z > TCFG.maxZ &&
        z <= TCFG.stairSouthZ
      ) {
        const t = (TCFG.stairSouthZ - z) / (TCFG.stairSouthZ - TCFG.maxZ);
        return 0.045 + Math.max(0, Math.min(1, t)) * (TCFG.elevationY - 0.045);
      }

      if (
        Math.abs(x - farmDef.centerX) <= 2.45 &&
        Math.abs(z - farmDef.centerZ) <= 1.95
      ) {
        return 0.14;
      }

      const rPond = Math.hypot(x - pondDef.centerX, z - pondDef.centerZ);
      if (rPond <= 2.08) {
        const wLv = pondWaterLevel !== undefined ? pondWaterLevel : 0.0;
        if (wLv > 0.03) {
          return 0.08 + wLv * 0.27;
        }
        return 0.05;
      }
      if (rPond <= 2.70) {
        if (rPond <= 2.52) return 0.35;
        return Math.max(0.0, 0.35 * (1.0 - (rPond - 2.52) / 0.18));
      }

      for (let i = 0; i < pathDefs.length; i++) {
        const p = pathDefs[i];
        if (Math.abs(x - p.x) <= p.w * 0.5 && Math.abs(z - p.z) <= p.d * 0.5) {
          return 0.045;
        }
      }

      const sdx = (x - sportsDef.centerX) / (3.32 * 1.05);
      const sdz = (z - sportsDef.centerZ) / (3.32 * 0.80);
      if (sdx * sdx + sdz * sdz <= 1.0) {
        return 0.045;
      }

      // 海岸入江砂浜スロープ（崖下 +0.06m → 波打ち際 -0.09m）
      if (x < -4.65) {
        const shoreX = evalCoveShorelineX(z);
        if (Math.abs(z) <= 9.9 && x >= shoreX) {
          const span = Math.max(0.35, -4.65 - shoreX);
          const u = Math.max(0, Math.min(1, (-4.65 - x) / span));
          return 0.055 - u * 0.145;
        }
        return -0.09;
      }

      if (x > 13.6 || Math.abs(z) > 12.2) {
        return -0.09;
      }

      return 0.0;
    }

    const contactAOMat = new THREE.MeshBasicMaterial({
      map: texLib.contactAOTex,
      transparent: true,
      opacity: 0.80,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    });
    const aoPlaneGeo = new THREE.PlaneGeometry(1, 1);
    aoPlaneGeo.rotateX(-Math.PI * 0.5);

    const aoGroup = new THREE.Group();
    scene.add(aoGroup);

    function addContactAO(x, y, z, diamX, diamZ, opacityScale, targetParent) {
      const mat =
        opacityScale !== undefined && opacityScale !== 1.0
          ? contactAOMat.clone()
          : contactAOMat;
      if (opacityScale !== undefined && opacityScale !== 1.0) {
        mat.opacity = 0.80 * opacityScale;
      }
      const m = new THREE.Mesh(aoPlaneGeo, mat);
      m.userData.noShadow = true;
      m.position.set(x, y + 0.008, z);
      m.scale.set(diamX, 1, diamZ);
      m.renderOrder = 1;
      (targetParent || aoGroup).add(m);
      return m;
    }

    // -------------------------------------------------------------------------
    // 3. 中景地形：草地プレート＋断崖岩盤＋北側段丘＋入江砂浜＆濡れ砂帯＋不透明カスタム海洋＆沖合シーケープ
    // -------------------------------------------------------------------------
    const islandShape = new THREE.Shape();
    islandShape.moveTo(-4.7, -11.6);
    islandShape.quadraticCurveTo(3.5, -13.2, 12.2, -10.6);
    islandShape.quadraticCurveTo(15.2, 0.0, 12.0, 10.6);
    islandShape.quadraticCurveTo(3.5, 13.0, -4.6, 11.4);
    islandShape.quadraticCurveTo(-5.3, 0.0, -4.7, -11.6);

    const islandGeo = normalizeBoxUVs(
      new THREE.ExtrudeGeometry(islandShape, {
        depth: 0.12,
        bevelEnabled: true,
        bevelThickness: 0.10,
        bevelSize: 0.26,
        bevelSegments: 4,
        curveSegments: 28
      }),
      0.16
    );
    islandGeo.rotateX(Math.PI * 0.5);
    const islandMesh = new THREE.Mesh(islandGeo, M.mat_meadow_ground);
    islandMesh.position.y = -0.10;
    islandMesh.castShadow = true;
    islandMesh.receiveShadow = true;
    scene.add(islandMesh);

    const cliffShape = new THREE.Shape();
    cliffShape.moveTo(-4.52, -11.35);
    cliffShape.quadraticCurveTo(3.5, -12.92, 11.95, -10.35);
    cliffShape.quadraticCurveTo(14.88, 0.0, 11.75, 10.35);
    cliffShape.quadraticCurveTo(3.5, 12.72, -4.45, 11.15);
    cliffShape.quadraticCurveTo(-5.05, 0.0, -4.52, -11.35);

    const cliffGeo = new THREE.ExtrudeGeometry(cliffShape, {
      depth: 1.45,
      bevelEnabled: true,
      bevelThickness: 0.12,
      bevelSize: 0.14,
      bevelSegments: 3,
      curveSegments: 32
    });
    cliffGeo.rotateX(Math.PI * 0.5);
    const cliffPos = cliffGeo.attributes.position;
    for (let i = 0; i < cliffPos.count; i++) {
      const vx = cliffPos.getX(i);
      const vy = cliffPos.getY(i);
      const vz = cliffPos.getZ(i);
      if (vy < -0.05) {
        const crag =
          Math.sin(vx * 1.9 + vz * 1.7) * 0.16 +
          Math.cos(vy * 4.5 + vz * 2.6) * 0.10;
        const flare = Math.max(0, (-vy) * 0.14);
        const ang = Math.atan2(vz, vx - 3.0);
        cliffPos.setXYZ(
          i,
          vx + Math.cos(ang) * (crag + flare),
          vy,
          vz + Math.sin(ang) * (crag + flare)
        );
      }
    }
    normalizeBoxUVs(cliffGeo, 0.24);
    const cliffBodyMesh = new THREE.Mesh(cliffGeo, M.mat_cliff_rock);
    cliffBodyMesh.position.y = -0.20;
    cliffBodyMesh.castShadow = true;
    cliffBodyMesh.receiveShadow = true;
    scene.add(cliffBodyMesh);

    // 北側丘陵段丘テラス (+0.32m)
    const terraceGroup = new THREE.Group();
    const terraceWidth = TCFG.maxX - TCFG.minX;
    const terraceDepth = TCFG.maxZ - TCFG.minZ;
    const terraceCX = (TCFG.minX + TCFG.maxX) * 0.5;
    const terraceCZ = (TCFG.minZ + TCFG.maxZ) * 0.5;

    const terraceCliffBase = new THREE.Mesh(
      new THREE.RoundedBoxGeometry(terraceWidth + 0.26, 0.44, terraceDepth + 0.26, 3, 0.12),
      M.mat_stone_rim
    );
    terraceCliffBase.position.set(terraceCX, 0.08, terraceCZ);
    terraceGroup.add(terraceCliffBase);

    const terraceTopGrass = new THREE.Mesh(
      new THREE.RoundedBoxGeometry(terraceWidth, 0.14, terraceDepth, 3, 0.06),
      M.mat_meadow_ground
    );
    terraceTopGrass.position.set(terraceCX, TCFG.elevationY - 0.07, terraceCZ);
    terraceGroup.add(terraceTopGrass);

    const retainLeftW = (TCFG.stairCenterX - TCFG.stairHalfWidth) - TCFG.minX;
    const retainRightW = TCFG.maxX - (TCFG.stairCenterX + TCFG.stairHalfWidth);
    const retainLeft = new THREE.Mesh(
      new THREE.RoundedBoxGeometry(retainLeftW, 0.36, 0.28, 2, 0.06),
      M.mat_stone_rim
    );
    retainLeft.position.set(TCFG.minX + retainLeftW * 0.5, 0.17, TCFG.maxZ + 0.04);
    const retainRight = new THREE.Mesh(
      new THREE.RoundedBoxGeometry(retainRightW, 0.36, 0.28, 2, 0.06),
      M.mat_stone_rim
    );
    retainRight.position.set(TCFG.maxX - retainRightW * 0.5, 0.17, TCFG.maxZ + 0.04);
    terraceGroup.add(retainLeft, retainRight);

    for (let st = 0; st < 3; st++) {
      const stepH = 0.095 + st * 0.085;
      const stepZ = TCFG.stairSouthZ - 0.14 - st * 0.28;
      const stepMesh = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(TCFG.stairHalfWidth * 1.9, stepH, 0.34, 2, 0.03),
        M.mat_stone_path
      );
      stepMesh.position.set(TCFG.stairCenterX, stepH * 0.5, stepZ);
      terraceGroup.add(stepMesh);
    }
    [-TCFG.stairHalfWidth - 0.08, TCFG.stairHalfWidth + 0.08].forEach((sx) => {
      const cheekWall = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(0.22, 0.36, 0.96, 2, 0.04),
        M.mat_stone_rim
      );
      cheekWall.position.set(TCFG.stairCenterX + sx, 0.18, (TCFG.maxZ + TCFG.stairSouthZ) * 0.5);
      terraceGroup.add(cheekWall);
    });
    const upperWalk = new THREE.Mesh(
      new THREE.RoundedBoxGeometry(6.4, 0.05, 1.05, 2, 0.02),
      M.mat_stone_path
    );
    upperWalk.position.set(0.85, TCFG.elevationY + 0.005, -6.92);
    terraceGroup.add(upperWalk);

    enableShadows(terraceGroup, true, true);
    scene.add(terraceGroup);
    addContactAO(TCFG.minX + retainLeftW * 0.5, 0.0, TCFG.maxZ + 0.22, retainLeftW + 0.4, 0.9, 0.75);
    addContactAO(TCFG.maxX - retainRightW * 0.5, 0.0, TCFG.maxZ + 0.22, retainRightW + 0.4, 0.9, 0.75);

    // 標高修正済み・海岸入江の乾いた砂浜スロープ（崖下 x=-3.6 で Y=+0.06m → 汀線 Y=-0.09m → 浅瀬 Y=-0.26m）
    function createCoveBeachSlopeGeometry() {
      const segZ = 56;
      const segX = 14;
      const positions = [];
      const uvs = [];
      const indices = [];

      for (let iz = 0; iz <= segZ; iz++) {
        const vz = -10.0 + (iz / segZ) * 20.2;
        const zEndTaper = Math.max(0.0, 1.0 - Math.pow(Math.abs(vz / 10.2), 4.0));
        const shoreX = evalCoveShorelineX(vz);
        const xInland = -3.6;
        const xSubmerged = shoreX - 1.35 * zEndTaper - 0.25;

        for (let ix = 0; ix <= segX; ix++) {
          const u = ix / segX; // 0: 崖下内陸 → 0.65: 波打ち際 → 1.0: 浅瀬海面下
          let vx, vy;
          if (u <= 0.65) {
            const t = u / 0.65;
            vx = xInland + (shoreX - xInland) * t;
            // 緩やかな凸砂浜断面 (+0.06m → -0.09m)
            const dune = Math.sin(t * Math.PI) * 0.018 * zEndTaper;
            vy = 0.06 - t * 0.15 + dune;
          } else {
            const t = (u - 0.65) / 0.35;
            vx = shoreX + (xSubmerged - shoreX) * t;
            vy = -0.09 - t * 0.17;
          }
          // 両端ヘッドランド岩岬の下へ自然に潜らせる
          vy -= (1.0 - zEndTaper) * 0.10;
          positions.push(vx, vy, vz);
          uvs.push(vx * 0.28, vz * 0.28);
        }
      }

      const stride = segX + 1;
      for (let iz = 0; iz < segZ; iz++) {
        for (let ix = 0; ix < segX; ix++) {
          const a = iz * stride + ix;
          const b = a + 1;
          const c = a + stride;
          const d = c + 1;
          indices.push(a, c, b, b, c, d);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    }

    const beachMesh = new THREE.Mesh(createCoveBeachSlopeGeometry(), M.mat_coastal_sand);
    beachMesh.receiveShadow = true;
    scene.add(beachMesh);

    // 波打ち際に沿って湾曲する「濡れた砂地リボン」(mat_wet_sand, roughness=0.20, Y = -0.088〜-0.018m)
    function createWetSandSwashGeometry() {
      const segZ = 56;
      const segX = 6;
      const positions = [];
      const uvs = [];
      const indices = [];

      for (let iz = 0; iz <= segZ; iz++) {
        const vz = -9.6 + (iz / segZ) * 19.4;
        const taper = Math.max(0.12, 1.0 - Math.pow(Math.abs(vz / 9.8), 2.8));
        const shoreX = evalCoveShorelineX(vz);
        const swashInX = shoreX + 0.62 * taper;
        const swashOutX = shoreX - 0.24 * taper;

        for (let ix = 0; ix <= segX; ix++) {
          const u = ix / segX;
          const scallop = Math.sin(vz * 1.45) * 0.08 * (1.0 - u);
          const vx = swashInX + (swashOutX - swashInX) * u + scallop;
          const vy = -0.018 - u * 0.076;
          positions.push(vx, vy, vz);
          uvs.push(u, vz * 0.32);
        }
      }

      const stride = segX + 1;
      for (let iz = 0; iz < segZ; iz++) {
        for (let ix = 0; ix < segX; ix++) {
          const a = iz * stride + ix;
          const b = a + 1;
          const c = a + stride;
          const d = c + 1;
          indices.push(a, c, b, b, c, d);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    }

    const wetSandMesh = new THREE.Mesh(createWetSandSwashGeometry(), M.mat_wet_sand);
    wetSandMesh.receiveShadow = true;
    scene.add(wetSandMesh);

    // 砂浜南北端を抱く海食岩岬ヘッドランド
    const rockGeoA = createCraggyRockGeometry(1.1);
    const rockGeoB = createCraggyRockGeometry(3.7);
    [
      { x: -5.25, y: -0.22, z: -9.85, sx: 1.55, sy: 0.72, sz: 1.40, r: 0.5 },
      { x: -5.10, y: -0.24, z: 9.65, sx: 1.45, sy: 0.66, sz: 1.32, r: -0.7 }
    ].forEach((hl, hi) => {
      const hm = new THREE.Mesh(hi === 0 ? rockGeoA : rockGeoB, M.mat_cliff_rock);
      hm.position.set(hl.x, hl.y, hl.z);
      hm.scale.set(hl.sx, hl.sy, hl.sz);
      hm.rotation.y = hl.r;
      hm.castShadow = true;
      hm.receiveShadow = true;
      scene.add(hm);
    });

    // 不透明カスタム海洋シェーダー海面（seaBedは完全廃止、第3層遠山裾野まで隙間なく充填）
    const seaGeo = new THREE.PlaneGeometry(156, 148, 136, 128);
    seaGeo.rotateX(-Math.PI * 0.5);
    const seaMesh = new THREE.Mesh(seaGeo, M.mat_sea_water);
    seaMesh.position.set(-16.0, -0.09, -8.0);
    seaMesh.receiveShadow = true;
    scene.add(seaMesh);

    // 波打ち際の2層気泡レース砕け波フォーム（濡れ砂と浅瀬エメラルドの境界を滑らかに往復）
    function createShoreFoamRibbonGeo(widthX, lengthZ, segZ, ampX, freq, offsetFromShore) {
      const g = new THREE.PlaneGeometry(widthX, lengthZ, 4, segZ);
      g.rotateX(-Math.PI * 0.5);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const localX = p.getX(i);
        const vz = p.getZ(i);
        const zNorm = Math.max(-1, Math.min(1, vz / 9.6));
        const shoreX = evalCoveShorelineX(vz);
        const scalloping = Math.sin(vz * freq) * ampX + Math.cos(vz * (freq * 1.7)) * (ampX * 0.5);
        const taper = Math.max(0.10, 1.0 - Math.pow(Math.abs(zNorm), 2.5));
        p.setX(i, shoreX + offsetFromShore + localX * taper + scalloping);
      }
      g.computeVertexNormals();
      return g;
    }

    const shoreFoamPrimary = new THREE.Mesh(
      createShoreFoamRibbonGeo(0.62, 19.2, 72, 0.14, 1.55, 0.12),
      M.mat_sea_foam.clone()
    );
    shoreFoamPrimary.position.set(0.0, -0.064, 0.1);
    shoreFoamPrimary.renderOrder = 2;
    shoreFoamPrimary.userData.noShadow = true;

    const shoreFoamSecondary = new THREE.Mesh(
      createShoreFoamRibbonGeo(0.44, 18.6, 64, 0.18, 2.15, -0.38),
      M.mat_sea_foam.clone()
    );
    shoreFoamSecondary.position.set(0.0, -0.074, 0.1);
    shoreFoamSecondary.renderOrder = 2;
    shoreFoamSecondary.userData.noShadow = true;
    scene.add(shoreFoamPrimary, shoreFoamSecondary);
    const shoreFoamBands = [shoreFoamPrimary, shoreFoamSecondary];

    // 海上の非言語吸水誘導リング3連
    const seaHintRings = [];
    const seaRingGeo = new THREE.TorusGeometry(0.95, 0.052, 16, 36);
    seaRingGeo.rotateX(Math.PI * 0.5);
    for (let i = 0; i < 3; i++) {
      const rm = new THREE.Mesh(seaRingGeo, M.mat_raindrop_3d);
      rm.position.set(-8.2 - i * 1.1, -0.03, -1.6 + i * 1.7);
      scene.add(rm);
      seaHintRings.push(rm);
    }

    // 画面左半分の空間充実：沖合の海食岩礁（スケーリー）2群 ＋ 航路標識ブイ2基 ＋ 遠景小型ヨット1隻
    const skerryFoamRings = [];
    [
      { x: -14.2, z: -6.8, rot: 0.4, s: 1.0 },
      { x: -15.6, z: 6.4, rot: -0.85, s: 1.08 }
    ].forEach((sk, si) => {
      const skGroup = new THREE.Group();
      skGroup.position.set(sk.x, -0.09, sk.z);
      skGroup.rotation.y = sk.rot;

      const rMain = new THREE.Mesh(si === 0 ? rockGeoA : rockGeoB, M.mat_cliff_rock);
      rMain.position.set(0, 0.22, 0);
      rMain.scale.set(0.88 * sk.s, 0.58 * sk.s, 0.76 * sk.s);
      const rSub1 = new THREE.Mesh(si === 0 ? rockGeoB : rockGeoA, M.mat_cliff_rock);
      rSub1.position.set(0.76 * sk.s, 0.09, -0.42 * sk.s);
      rSub1.scale.set(0.56 * sk.s, 0.38 * sk.s, 0.52 * sk.s);
      const rSub2 = new THREE.Mesh(rockGeoA, M.mat_stone_rim);
      rSub2.position.set(-0.64 * sk.s, 0.06, 0.44 * sk.s);
      rSub2.scale.set(0.48 * sk.s, 0.32 * sk.s, 0.44 * sk.s);

      const foamMat = M.mat_sea_foam.clone();
      const foamRing = new THREE.Mesh(new THREE.TorusGeometry(1.18 * sk.s, 0.16, 8, 28), foamMat);
      foamRing.rotation.x = Math.PI * 0.5;
      foamRing.scale.set(1.12, 0.92, 0.18);
      foamRing.position.y = 0.025;
      foamRing.userData.noShadow = true;

      skGroup.add(rMain, rSub1, rSub2, foamRing);
      enableShadows(skGroup, true, true);
      scene.add(skGroup);
      skerryFoamRings.push({ mesh: foamRing, mat: foamMat, phase: si * 1.9 });
    });

    const navigationBuoys = [
      { x: -8.1, z: -5.1, phase: 0.3 },
      { x: -12.2, z: 2.6, phase: 2.4 }
    ].map((bd) => {
      const bg = new THREE.Group();
      bg.position.set(bd.x, -0.09, bd.z);
      const floatRed = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.22, 18), M.mat_roof_terracotta);
      floatRed.position.y = 0.08;
      const floatWhite = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.21, 0.14, 18), M.mat_cloth_white);
      floatWhite.position.y = 0.24;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.05, 0.46, 12), M.mat_roof_terracotta);
      mast.position.y = 0.52;
      const cageRing = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.015, 8, 16), M.mat_metal_iron);
      cageRing.rotation.x = Math.PI * 0.5;
      cageRing.position.y = 0.72;
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 12), M.mat_lantern_glass);
      beacon.position.y = 0.78;
      bg.add(floatRed, floatWhite, mast, cageRing, beacon);
      enableShadows(bg, true, true);
      scene.add(bg);
      return { group: bg, baseX: bd.x, baseZ: bd.z, phase: bd.phase };
    });

    // 岩礁台座付きの海岸灯台・木製桟橋・小舟（＋沖合遠景の第2小型ヨット）
    const lighthouseGroup = new THREE.Group();
    lighthouseGroup.position.set(BAKE.SEA_CONFIG.lighthousePos.x, 0.0, BAKE.SEA_CONFIG.lighthousePos.z);
    const lhRockPlinth = new THREE.Mesh(rockGeoA, M.mat_cliff_rock);
    lhRockPlinth.position.set(0, -0.22, 0);
    lhRockPlinth.scale.set(1.15, 0.55, 1.15);
    const lhTower = new THREE.Mesh(
      createSafeLathe([[0.01, 0], [0.60, 0], [0.53, 0.4], [0.38, 2.2], [0.45, 2.35], [0.01, 2.38]], 28),
      M.mat_plaster_cream
    );
    const lhGalleryRail = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.025, 10, 28), M.mat_metal_iron);
    lhGalleryRail.rotation.x = Math.PI * 0.5;
    lhGalleryRail.position.y = 2.42;
    const lhBand = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.49, 0.52, 28), M.mat_roof_terracotta);
    lhBand.position.y = 1.25;
    const lhLantern = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.42, 24), M.mat_lantern_glass);
    lhLantern.position.y = 2.55;
    const lhCap = new THREE.Mesh(
      createSafeLathe([[0.01, 0.48], [0.44, 0.06], [0.47, 0.0], [0.01, 0.0]], 28),
      M.mat_roof_terracotta
    );
    lhCap.position.y = 2.74;
    lighthouseGroup.add(lhRockPlinth, lhTower, lhGalleryRail, lhBand, lhLantern, lhCap);
    enableShadows(lighthouseGroup, true, true);
    scene.add(lighthouseGroup);
    addContactAO(lighthouseGroup.position.x, 0.02, lighthouseGroup.position.z, 1.7, 1.7, 1.0);

    const pierGroup = new THREE.Group();
    pierGroup.position.set(BAKE.SEA_CONFIG.pierPos.x, 0.0, BAKE.SEA_CONFIG.pierPos.z);
    for (let p = 0; p < 6; p++) {
      const plank = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.42, 0.10, 1.48, 2, 0.03), M.mat_timber_warm);
      plank.position.set(-p * 0.48, 0.24, 0);
      pierGroup.add(plank);
    }
    [-0.56, 0.56].forEach((bz) => {
      const stringer = new THREE.Mesh(new THREE.RoundedBoxGeometry(2.85, 0.09, 0.10, 2, 0.02), M.mat_timber_dark);
      stringer.position.set(-1.2, 0.16, bz);
      pierGroup.add(stringer);
    });
    for (let p = 0; p < 4; p++) {
      const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.095, 0.96, 20), M.mat_timber_dark);
      postL.position.set(-p * 0.82, -0.06, -0.58);
      const postR = postL.clone();
      postR.position.z = 0.58;
      pierGroup.add(postL, postR);
    }
    enableShadows(pierGroup, true, true);
    scene.add(pierGroup);

    function createSailboatActor(hullMat) {
      const bg = new THREE.Group();
      const hullShape = new THREE.Shape();
      hullShape.moveTo(-0.98, 0);
      hullShape.quadraticCurveTo(0, 0.54, 1.08, 0);
      hullShape.quadraticCurveTo(0, -0.54, -0.98, 0);
      const hullGeo = normalizeBoxUVs(
        new THREE.ExtrudeGeometry(hullShape, {
          depth: 0.34,
          bevelEnabled: true,
          bevelThickness: 0.10,
          bevelSize: 0.10,
          bevelSegments: 4
        }),
        0.8
      );
      hullGeo.rotateX(Math.PI * 0.5);
      const boatHull = new THREE.Mesh(hullGeo, hullMat || M.mat_timber_warm);
      boatHull.position.y = 0.24;
      const boatTrim = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.45, 0.08, 0.82, 2, 0.02), M.mat_timber_dark);
      boatTrim.position.set(-0.15, 0.34, 0);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 1.56, 20), M.mat_timber_dark);
      mast.position.set(0.05, 0.92, 0);
      const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.80, 14), M.mat_timber_dark);
      boom.rotation.z = Math.PI * 0.5;
      boom.position.set(0.40, 0.38, 0);
      const sailShape = new THREE.Shape();
      sailShape.moveTo(0, 0);
      sailShape.quadraticCurveTo(0.74, 0.38, 0.04, 1.18);
      sailShape.lineTo(0, 0);
      const sailGeo = normalizeBoxUVs(
        new THREE.ExtrudeGeometry(sailShape, {
          depth: 0.03,
          bevelEnabled: true,
          bevelThickness: 0.01,
          bevelSize: 0.01,
          bevelSegments: 2
        }),
        1.0
      );
      const boatSail = new THREE.Mesh(sailGeo, M.mat_cloth_sail);
      boatSail.position.set(0.07, 0.38, -0.015);
      bg.add(boatHull, boatTrim, mast, boom, boatSail);
      enableShadows(bg, true, true);
      return bg;
    }

    const boatGroup = createSailboatActor(M.mat_timber_warm);
    boatGroup.position.set(BAKE.SEA_CONFIG.boatAnchor.x, -0.04, BAKE.SEA_CONFIG.boatAnchor.z);
    scene.add(boatGroup);

    // 沖合遠景をゆったり帆走する第2の小型ヨット（初期位置 (-20.5, -0.09, -9.2), scale 0.68）
    const distantBoatGroup = createSailboatActor(M.mat_roof_cobalt);
    distantBoatGroup.position.set(-20.5, -0.09, -9.2);
    distantBoatGroup.scale.setScalar(0.68);
    distantBoatGroup.rotation.y = 0.52;
    scene.add(distantBoatGroup);

    // 町の十字石畳プロムナード
    pathDefs.forEach((p) => {
      const pm = new THREE.Mesh(new THREE.RoundedBoxGeometry(p.w, 0.08, p.d, 3, 0.035), M.mat_stone_path);
      pm.position.set(p.x, 0.005, p.z);
      pm.receiveShadow = true;
      scene.add(pm);
    });

    // -------------------------------------------------------------------------
    // 4. 背景レイヤー：遠景島嶼6基（突出円盤廃止）＋3層16基の独立立体山塊＋3段トーン遠景積雲7群
    // -------------------------------------------------------------------------
    const distantCrownGeo = ensureVerticalVertexAO(createOrganicLumpGeometry(0.65, 14, 10, 0.14, 2.2), 0.58, 1.05);
    const distantCypressGeo = ensureVerticalVertexAO(
      createSafeLathe([[0.02, 0.0], [0.34, 0.18], [0.28, 0.58], [0.16, 1.02], [0.02, 1.32]], 14),
      0.55,
      1.04
    );

    BAKE.DISTANT_ISLANDS.forEach((isl, idx) => {
      const ig = new THREE.Group();
      ig.position.set(isl.x, -0.10, isl.z);
      ig.rotation.y = isl.rotY;

      // ① 不規則な汀線砂浜スカート（ワールド Y = -0.22m 〜 +0.02m に収め、突出ベージュ円盤を根絶）
      const skirtGeo = createOrganicLumpGeometry(1.0, 22, 14, 0.13, idx * 1.9 + 0.4);
      const beachSkirt = new THREE.Mesh(skirtGeo, M.mat_coastal_sand);
      beachSkirt.position.y = 0.0; // world Y = -0.10, scaleY = 0.12 -> [-0.22, +0.02]
      beachSkirt.scale.set(isl.rx * 1.04, 0.12, isl.rz * 1.04);

      // 波打ち際フォームリング（world Y = -0.072m）
      const islFoam = new THREE.Mesh(
        new THREE.TorusGeometry(1.02, 0.06, 6, 32),
        M.mat_sea_foam
      );
      islFoam.rotation.x = Math.PI * 0.5;
      islFoam.position.y = 0.028;
      islFoam.scale.set(isl.rx * 1.05, isl.rz * 1.05, 0.18);
      islFoam.userData.noShadow = true;

      // ② 単一引き伸ばし岩を廃止し、3個の非対称岩塊で構成した断崖段丘
      const rock1 = new THREE.Mesh(idx % 2 === 0 ? rockGeoA : rockGeoB, M.mat_cliff_rock);
      rock1.position.set(-isl.rx * 0.18, isl.ry * 0.24, isl.rz * 0.08);
      rock1.scale.set(isl.rx * 0.62, isl.ry * 0.58, isl.rz * 0.64);
      const rock2 = new THREE.Mesh(idx % 2 === 0 ? rockGeoB : rockGeoA, M.mat_cliff_rock);
      rock2.position.set(isl.rx * 0.24, isl.ry * 0.20, -isl.rz * 0.10);
      rock2.scale.set(isl.rx * 0.56, isl.ry * 0.52, isl.rz * 0.56);
      const rock3 = new THREE.Mesh(rockGeoA, M.mat_stone_rim);
      rock3.position.set(isl.rx * 0.04, isl.ry * 0.16, isl.rz * 0.26);
      rock3.scale.set(isl.rx * 0.50, isl.ry * 0.44, isl.rz * 0.46);

      // ③ 頂点カラー焼き込み立体丘陵キャップ
      const hillCapGeo = createSculptedHillMassif({
        rx: isl.rx * 0.82,
        rz: isl.rz * 0.78,
        peakH: isl.ry * 0.92,
        tier: 1,
        phase: idx * 1.7 + 0.6,
        rings: 12,
        sectors: 20
      });
      const greenCap = new THREE.Mesh(hillCapGeo, M.mat_distant_hill);
      greenCap.position.set(0, isl.ry * 0.20, 0);

      ig.add(beachSkirt, islFoam, rock1, rock2, rock3, greenCap);

      for (let t = 0; t < isl.treeCount; t++) {
        const ta = (t / isl.treeCount) * Math.PI * 2 + idx;
        const tr = 0.20 + (t % 2) * 0.18;
        const tx = Math.cos(ta) * isl.rx * tr;
        const tz = Math.sin(ta) * isl.rz * tr;
        const ty = isl.ry * (0.98 - tr * 0.45);
        const miniTree = new THREE.Mesh(
          t % 2 === 0 ? distantCypressGeo : distantCrownGeo,
          t % 2 === 0 ? M.mat_foliage_cypress : M.mat_distant_hill
        );
        miniTree.position.set(tx, ty, tz);
        miniTree.scale.setScalar(0.82 + (t % 3) * 0.20);
        ig.add(miniTree);
      }

      if (isl.hasBeacon) {
        const miniLH = new THREE.Group();
        miniLH.position.set(isl.rx * 0.40, isl.ry * 0.64, isl.rz * 0.16);
        const mBody = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.26, 1.32, 14), M.mat_plaster_cream);
        mBody.position.y = 0.64;
        const mTop = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.36, 14), M.mat_roof_terracotta);
        mTop.position.y = 1.46;
        miniLH.add(mBody, mTop);
        ig.add(miniLH);
      }

      enableShadows(ig, false, true);
      scene.add(ig);
    });

    // 3層・計16基の独立立体山塊（マッシーフ）：谷間の抜けと前後の重なり・太陽光陰影・大気遠近
    const hillMassifSpecs = [
      // 第1層（中遠景の緑豊かな海岸丘陵：距離 37〜46m、5基、山頂高 3.4〜5.6m）
      { tier: 1, azDeg: -142, dist: 41.5, rx: 10.5, rz: 7.4, peakH: 3.9, phase: 0.4 },
      { tier: 1, azDeg: -108, dist: 44.0, rx: 11.8, rz: 8.2, peakH: 5.1, phase: 1.7 },
      { tier: 1, azDeg: -76,  dist: 43.0, rx: 11.2, rz: 7.8, peakH: 4.7, phase: 2.9 },
      { tier: 1, azDeg: -44,  dist: 40.5, rx: 10.8, rz: 7.6, peakH: 5.5, phase: 4.1 },
      { tier: 1, azDeg: -12,  dist: 38.0, rx: 9.8,  rz: 7.0, peakH: 3.6, phase: 5.3 },

      // 第2層（近遠景の青緑連山：距離 51〜62m、6基、山頂高 5.8〜8.8m、第1層の谷間奥に互い違い配置）
      { tier: 2, azDeg: -158, dist: 54.0, rx: 13.0, rz: 8.8, peakH: 6.2, phase: 1.1 },
      { tier: 2, azDeg: -126, dist: 57.5, rx: 14.5, rz: 9.6, peakH: 7.8, phase: 2.3 },
      { tier: 2, azDeg: -92,  dist: 59.5, rx: 15.2, rz: 10.2, peakH: 8.6, phase: 3.5 },
      { tier: 2, azDeg: -60,  dist: 58.0, rx: 14.2, rz: 9.5, peakH: 7.5, phase: 4.8 },
      { tier: 2, azDeg: -28,  dist: 55.0, rx: 13.4, rz: 9.0, peakH: 6.9, phase: 0.7 },
      { tier: 2, azDeg: 8,    dist: 52.0, rx: 12.2, rz: 8.4, peakH: 5.9, phase: 2.0 },

      // 第3層（遠景の霞む高山シルエット：距離 68〜82m、5基、山頂高 8.2〜12.4m）
      { tier: 3, azDeg: -146, dist: 72.0, rx: 16.5, rz: 10.8, peakH: 9.6, phase: 2.6 },
      { tier: 3, azDeg: -110, dist: 77.0, rx: 18.0, rz: 11.4, peakH: 11.8, phase: 0.9 },
      { tier: 3, azDeg: -74,  dist: 79.0, rx: 18.5, rz: 11.8, peakH: 12.2, phase: 4.2 },
      { tier: 3, azDeg: -38,  dist: 74.5, rx: 16.8, rz: 10.8, peakH: 10.4, phase: 1.5 },
      { tier: 3, azDeg: -2,   dist: 69.5, rx: 15.4, rz: 10.0, peakH: 8.5, phase: 3.1 }
    ];

    hillMassifSpecs.forEach((ms) => {
      const azRad = (ms.azDeg * Math.PI) / 180;
      const mx = 1.5 + Math.cos(azRad) * ms.dist;
      const mz = Math.sin(azRad) * ms.dist;
      const geo = createSculptedHillMassif({
        rx: ms.rx,
        rz: ms.rz,
        peakH: ms.peakH,
        tier: ms.tier,
        phase: ms.phase,
        rings: 20,
        sectors: 28
      });
      const mat =
        ms.tier === 1
          ? M.mat_distant_hill
          : ms.tier === 2
          ? M.mat_distant_mountain_near
          : M.mat_distant_mountain_far;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(mx, -0.09, mz);
      // 楕円長軸を接線方向（横幅）、短軸を島中心向き（支尾根張り出し方向）へ整列
      mesh.rotation.y = -azRad + Math.PI * 0.5;
      mesh.receiveShadow = ms.tier === 1;
      scene.add(mesh);
    });

    // 水平線に浮かぶ遠景積雲バンド7群（上パフ暖色・中パフ涼白・下パフ水平線影色の3段トーン）
    const distantCloudPuffGeo = createOrganicLumpGeometry(1.0, 18, 14, 0.08, 1.3);
    const distantCloudActors = BAKE.DISTANT_CLOUDS.map((dc) => {
      const dg = new THREE.Group();
      const puffs = [
        { x: 0.0, y: 0.05, z: 0.0, sx: 1.20, sy: 0.62, sz: 0.72, mat: M.mat_distant_cloud_base },
        { x: -0.88, y: 0.08, z: 0.05, sx: 0.85, sy: 0.56, sz: 0.60, mat: M.mat_distant_cloud_mid },
        { x: 0.92, y: 0.10, z: -0.04, sx: 0.88, sy: 0.58, sz: 0.62, mat: M.mat_distant_cloud_mid },
        { x: -0.34, y: 0.48, z: -0.04, sx: 0.74, sy: 0.62, sz: 0.58, mat: M.mat_distant_cloud_top },
        { x: 0.40, y: 0.42, z: 0.04, sx: 0.68, sy: 0.55, sz: 0.55, mat: M.mat_distant_cloud_top }
      ];
      puffs.forEach((pf) => {
        const pm = new THREE.Mesh(distantCloudPuffGeo, pf.mat);
        pm.position.set(pf.x, pf.y, pf.z);
        pm.scale.set(pf.sx, pf.sy, pf.sz);
        pm.userData.noShadow = true;
        dg.add(pm);
      });
      dg.scale.setScalar(dc.scale);
      dg.position.set(Math.cos(dc.angle) * dc.dist, dc.y, Math.sin(dc.angle) * dc.dist);
      dg.lookAt(0, dc.y * 0.7, 0);
      scene.add(dg);
      return { def: dc, group: dg, angle: dc.angle };
    });

    // -------------------------------------------------------------------------
    // 5. 前景フレーミング要素（左手前岩礁・右手前複合葉房＆5枚花弁低木）＆ 立体カモメ3羽
    // -------------------------------------------------------------------------
    const foregroundGroup = new THREE.Group();
    scene.add(foregroundGroup);

    const fivePetalFlowerGeo = createFivePetalFlowerGeometry(0.095);
    const flowerCenterBudGeo = new THREE.SphereGeometry(0.026, 10, 8);

    function createBlossomCluster(petalMat, centerMat, scaleVal) {
      const fg = new THREE.Group();
      const pet = new THREE.Mesh(fivePetalFlowerGeo, petalMat);
      const bud = new THREE.Mesh(flowerCenterBudGeo, centerMat || M.mat_cloth_gold);
      bud.position.y = 0.015;
      fg.add(pet, bud);
      if (scaleVal) fg.scale.setScalar(scaleVal);
      return fg;
    }

    // (a) 左手前浅瀬の海食岩礁・泡リング・海草・佇む海鳥
    const fgReefGroup = new THREE.Group();
    fgReefGroup.position.set(-9.4, -0.09, 10.4);
    const reefMain = new THREE.Mesh(rockGeoA, M.mat_cliff_rock);
    reefMain.position.set(0, 0.24, 0);
    reefMain.scale.set(1.08, 0.68, 0.92);
    const reefSub1 = new THREE.Mesh(rockGeoB, M.mat_cliff_rock);
    reefSub1.position.set(1.05, 0.12, -0.55);
    reefSub1.scale.set(0.78, 0.52, 0.72);
    const reefSub2 = new THREE.Mesh(rockGeoA, M.mat_stone_rim);
    reefSub2.position.set(-0.88, 0.08, 0.62);
    reefSub2.scale.set(0.68, 0.44, 0.64);

    const reefFoam = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.15, 8, 28), M.mat_sea_foam);
    reefFoam.rotation.x = Math.PI * 0.5;
    reefFoam.scale.set(1.15, 0.95, 0.22);
    reefFoam.position.y = 0.03;
    reefFoam.userData.noShadow = true;

    const fgKelpBlades = [];
    const kelpGeo = createGrassTuftGeometry();
    for (let k = 0; k < 3; k++) {
      const km = new THREE.Mesh(kelpGeo, M.mat_foliage_cypress);
      km.position.set(0.75 + k * 0.34, 0.02, 0.42 - k * 0.26);
      km.scale.set(1.6, 2.2, 1.6);
      fgReefGroup.add(km);
      fgKelpBlades.push(km);
    }

    const perchedBird = new THREE.Group();
    perchedBird.position.set(-0.10, 0.68, 0.06);
    perchedBird.rotation.y = 0.65;
    const pbBody = new THREE.Mesh(
      createSafeLathe([[0.008, -0.18], [0.085, -0.06], [0.095, 0.06], [0.055, 0.16], [0.008, 0.20]], 16),
      M.mat_seagull_white
    );
    pbBody.rotation.x = Math.PI * 0.5;
    const pbTail = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.12, 8), M.mat_gull_wingtip);
    pbTail.rotation.x = -Math.PI * 0.45;
    pbTail.position.set(0, -0.01, -0.19);
    const pbHead = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 12), M.mat_seagull_white);
    pbHead.position.set(0, 0.10, 0.13);
    const pbBeak = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.10, 10), M.mat_cloth_gold);
    pbBeak.rotation.x = Math.PI * 0.5;
    pbBeak.position.set(0, 0.095, 0.23);
    perchedBird.add(pbBody, pbTail, pbHead, pbBeak);

    fgReefGroup.add(reefMain, reefSub1, reefSub2, reefFoam, perchedBird);
    enableShadows(fgReefGroup, true, true);
    foregroundGroup.add(fgReefGroup);

    // (b) 右手前草地外縁の複合葉房低木 ＆ 5枚花弁花冠
    const tuftedClumpGeo0 = createTuftedFoliageClumpGeometry(0);
    const tuftedClumpGeo1 = createTuftedFoliageClumpGeometry(1);
    const tuftedClumpGeo2 = createTuftedFoliageClumpGeometry(2);

    const fgMeadowCorner = new THREE.Group();
    fgMeadowCorner.position.set(9.7, getSurfaceHeightAt(9.7, 10.2), 10.2);
    const fgBush1 = new THREE.Mesh(tuftedClumpGeo0, M.mat_foliage_canopy);
    fgBush1.position.set(0, 0.36, 0);
    fgBush1.scale.set(1.28, 0.92, 1.15);
    const fgBush2 = new THREE.Mesh(tuftedClumpGeo1, M.mat_foliage_cypress);
    fgBush2.position.set(-0.82, 0.28, 0.38);
    fgBush2.scale.set(0.95, 0.74, 0.90);
    fgMeadowCorner.add(fgBush1, fgBush2);

    const blossomMats = [M.mat_cloth_coral, M.mat_cloth_gold, M.mat_cloud_cheek];
    for (let bf = 0; bf < 9; bf++) {
      const ba = (bf / 9) * Math.PI * 2;
      const fl = createBlossomCluster(
        blossomMats[bf % 3],
        bf % 3 === 1 ? M.mat_cloth_coral : M.mat_cloth_gold,
        0.92
      );
      fl.position.set(
        Math.cos(ba) * 0.56 - (bf % 2) * 0.24,
        0.52 + (bf % 3) * 0.11,
        Math.sin(ba) * 0.48
      );
      fl.rotation.set(-0.25, ba, 0.12);
      fgMeadowCorner.add(fl);
    }
    const fgBoulder = new THREE.Mesh(rockGeoB, M.mat_stone_rim);
    fgBoulder.position.set(0.85, 0.18, -0.25);
    fgBoulder.scale.set(0.54, 0.36, 0.48);
    fgMeadowCorner.add(fgBoulder);
    enableShadows(fgMeadowCorner, true, true);
    foregroundGroup.add(fgMeadowCorner);
    addContactAO(9.7, 0.0, 10.2, 2.3, 1.9, 0.82);

    // (c) 沿岸中高度を旋回する立体カモメ 3羽（scale.x = -1 禁止・正方向ジオメトリ・M字2関節ベントウイング）
    function createPositiveWingSegmentGeo(sideSign, span, rootChord, tipChord, sweepZ) {
      // sideSign = +1 (+X側翼) または -1 (-X側翼) を最初から正方向の頂点順序で構築（負スケール一切不使用）
      const segs = 5;
      const halfThick = 0.011;
      const positions = [];
      const uvs = [];
      const indices = [];

      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const x = sideSign * span * t;
        const chord = rootChord + (tipChord - rootChord) * t;
        const zCenter = sweepZ * t * t;
        const zLead = zCenter + chord * 0.45;
        const zTrail = zCenter - chord * 0.55;
        const camber = Math.sin((1.0 - t * 0.65) * Math.PI * 0.5) * halfThick;
        // 各断面4頂点: [0]前縁, [1]上面峰, [2]後縁, [3]下面
        positions.push(
          x, 0.0, zLead,
          x, camber, zCenter + chord * 0.08,
          x, -0.003, zTrail,
          x, -camber * 0.45, zCenter + chord * 0.05
        );
        uvs.push(t, 0.0, t, 0.35, t, 1.0, t, 0.65);
      }

      for (let i = 0; i < segs; i++) {
        const b0 = i * 4;
        const b1 = (i + 1) * 4;
        for (let f = 0; f < 4; f++) {
          const fn = (f + 1) % 4;
          const v00 = b0 + f;
          const v01 = b0 + fn;
          const v10 = b1 + f;
          const v11 = b1 + fn;
          if (sideSign > 0) {
            indices.push(v00, v10, v01, v01, v10, v11);
          } else {
            indices.push(v00, v01, v10, v01, v11, v10);
          }
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    }

    const gullBodyGeo = createSafeLathe([
      [0.005, -0.21],
      [0.032, -0.14],
      [0.055, -0.02],
      [0.052, 0.09],
      [0.036, 0.17],
      [0.006, 0.21]
    ], 16);
    gullBodyGeo.rotateX(Math.PI * 0.5);

    const tailShape = new THREE.Shape();
    tailShape.moveTo(0, 0.03);
    tailShape.lineTo(-0.10, -0.13);
    tailShape.quadraticCurveTo(0, -0.15, 0.10, -0.13);
    tailShape.closePath();
    const gullTailGeo = normalizeBoxUVs(
      new THREE.ExtrudeGeometry(tailShape, { depth: 0.012, bevelEnabled: false }),
      2.0
    );
    gullTailGeo.rotateX(Math.PI * 0.5);

    const wingInnerGeoPos = createPositiveWingSegmentGeo(+1, 0.30, 0.16, 0.125, -0.03);
    const wingInnerGeoNeg = createPositiveWingSegmentGeo(-1, 0.30, 0.16, 0.125, -0.03);
    const wingMidGeoPos = createPositiveWingSegmentGeo(+1, 0.20, 0.125, 0.082, -0.045);
    const wingMidGeoNeg = createPositiveWingSegmentGeo(-1, 0.20, 0.125, 0.082, -0.045);
    const wingTipGeoPos = createPositiveWingSegmentGeo(+1, 0.12, 0.082, 0.024, -0.048);
    const wingTipGeoNeg = createPositiveWingSegmentGeo(-1, 0.12, 0.082, 0.024, -0.048);

    const seagullActors = BAKE.SEAGULL_ORBITS.map((sgDef) => {
      const bird = new THREE.Group();
      bird.rotation.order = 'YXZ';

      const bankGroup = new THREE.Group();
      bird.add(bankGroup);

      // 流線型胴体（全長約0.52m）＋丸い頭部＋山吹色くちばし＋扇形白尾羽
      const body = new THREE.Mesh(gullBodyGeo, M.mat_seagull_white);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.072, 16, 12), M.mat_seagull_white);
      head.position.set(0, 0.07, 0.19);

      [-0.048, 0.048].forEach((ex) => {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 8), M.mat_eye_dark);
        eye.position.set(ex, 0.082, 0.232);
        bankGroup.add(eye);
      });

      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.11, 10), M.mat_cloth_gold);
      beak.rotation.x = Math.PI * 0.5;
      beak.position.set(0, 0.064, 0.28);

      const tail = new THREE.Mesh(gullTailGeo, M.mat_seagull_white);
      tail.position.set(0, 0.012, -0.18);

      // +X側（鳥の左翼）2関節M字ベントウイング
      const wingInnerPos = new THREE.Group();
      wingInnerPos.position.set(0.042, 0.026, 0.03);
      const innerMeshPos = new THREE.Mesh(wingInnerGeoPos, M.mat_seagull_white);
      innerMeshPos.rotation.y = -0.10;
      wingInnerPos.add(innerMeshPos);

      const wingOuterPos = new THREE.Group();
      wingOuterPos.position.set(0.295, 0.0, -0.03);
      const midMeshPos = new THREE.Mesh(wingMidGeoPos, M.mat_seagull_white);
      midMeshPos.rotation.y = -0.22;
      const tipMeshPos = new THREE.Mesh(wingTipGeoPos, M.mat_gull_wingtip);
      tipMeshPos.position.set(0.19, 0.0, -0.042);
      tipMeshPos.rotation.y = -0.28;
      wingOuterPos.add(midMeshPos, tipMeshPos);
      wingInnerPos.add(wingOuterPos);

      // -X側（鳥の右翼）2関節M字ベントウイング（正方向ジオメトリ、scale.x = -1 不使用）
      const wingInnerNeg = new THREE.Group();
      wingInnerNeg.position.set(-0.042, 0.026, 0.03);
      const innerMeshNeg = new THREE.Mesh(wingInnerGeoNeg, M.mat_seagull_white);
      innerMeshNeg.rotation.y = 0.10;
      wingInnerNeg.add(innerMeshNeg);

      const wingOuterNeg = new THREE.Group();
      wingOuterNeg.position.set(-0.295, 0.0, -0.03);
      const midMeshNeg = new THREE.Mesh(wingMidGeoNeg, M.mat_seagull_white);
      midMeshNeg.rotation.y = 0.22;
      const tipMeshNeg = new THREE.Mesh(wingTipGeoNeg, M.mat_gull_wingtip);
      tipMeshNeg.position.set(-0.19, 0.0, -0.042);
      tipMeshNeg.rotation.y = 0.28;
      wingOuterNeg.add(midMeshNeg, tipMeshNeg);
      wingInnerNeg.add(wingOuterNeg);

      bankGroup.add(body, head, beak, tail, wingInnerPos, wingInnerNeg);
      enableShadows(bird, false, false);
      scene.add(bird);

      return {
        def: sgDef,
        group: bird,
        bankGroup: bankGroup,
        wingInnerPos: wingInnerPos,
        wingOuterPos: wingOuterPos,
        wingInnerNeg: wingInnerNeg,
        wingOuterNeg: wingOuterNeg
      };
    });

    // -------------------------------------------------------------------------
    // 6. 畑エリア（盛り土ベッド＋畝4本＋8条溝カボチャ＆外葉キャベツ＆個体差野菜16株＋木製風車）
    // -------------------------------------------------------------------------
    const farmGroup = new THREE.Group();
    scene.add(farmGroup);

    const farmSoilBase = new THREE.Mesh(
      new THREE.RoundedBoxGeometry(4.9, 0.16, 3.9, 3, 0.07),
      M.mat_farm_soil
    );
    farmSoilBase.position.set(farmDef.centerX, 0.06, farmDef.centerZ);
    farmSoilBase.castShadow = true;
    farmSoilBase.receiveShadow = true;
    farmGroup.add(farmSoilBase);

    [
      { x: farmDef.centerX, z: farmDef.centerZ - 1.96, w: 5.0, d: 0.14 },
      { x: farmDef.centerX, z: farmDef.centerZ + 1.96, w: 5.0, d: 0.14 },
      { x: farmDef.centerX - 2.46, z: farmDef.centerZ, w: 0.14, d: 3.9 },
      { x: farmDef.centerX + 2.46, z: farmDef.centerZ, w: 0.14, d: 3.9 }
    ].forEach((b) => {
      const borderLog = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(b.w, 0.15, b.d, 2, 0.04),
        M.mat_timber_dark
      );
      borderLog.position.set(b.x, 0.075, b.z);
      borderLog.castShadow = true;
      borderLog.receiveShadow = true;
      farmGroup.add(borderLog);
    });
    addContactAO(farmDef.centerX, 0.0, farmDef.centerZ, 5.45, 4.45, 0.88);

    for (let r = 0; r < 4; r++) {
      const rz = +(farmDef.centerZ - 1.32 + r * 0.88).toFixed(3);
      const ridgeGeo = new THREE.CylinderGeometry(0.28, 0.34, 4.3, 24);
      ridgeGeo.rotateZ(Math.PI * 0.5);
      const ridge = new THREE.Mesh(ridgeGeo, M.mat_farm_soil);
      ridge.position.set(farmDef.centerX, 0.12, rz);
      ridge.scale.set(1, 0.55, 1);
      ridge.castShadow = true;
      ridge.receiveShadow = true;
      farmGroup.add(ridge);
    }

    const tomatoGeo = createSafeLathe([
      [0.01, 0.0], [0.18, 0.02], [0.28, 0.14], [0.29, 0.28], [0.21, 0.40], [0.06, 0.43], [0.01, 0.41]
    ], 26);
    const carrotGeo = createSafeLathe([
      [0.01, 0.0], [0.08, 0.06], [0.17, 0.22], [0.20, 0.36], [0.14, 0.44], [0.01, 0.45]
    ], 26);
    const pumpkinGeo = createRibbedPumpkinGeometry();
    const pumpkinStemCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, 0.38, 0.0),
      new THREE.Vector3(0.02, 0.47, 0.01),
      new THREE.Vector3(0.07, 0.52, 0.04)
    ]);
    const pumpkinStemGeo = new THREE.TubeGeometry(pumpkinStemCurve, 8, 0.026, 8, false);
    const cabbageGeo = createLayeredCabbageGeometry();
    const sproutLeafGeo = createPointedLeafBladeGeometry(0.20, 0.115);

    const vegetableActors = BAKE.VEGETABLE_SLOTS.map((slot) => {
      const root = new THREE.Group();
      root.position.set(slot.x, slot.y + 0.01, slot.z);
      root.rotation.set(slot.tiltX || 0, slot.rotY, slot.tiltZ || 0);

      const sproutGroup = new THREE.Group();
      for (let lf = 0; lf < 3; lf++) {
        const leaf = new THREE.Mesh(sproutLeafGeo, M.mat_foliage_canopy);
        const a = (lf / 3) * Math.PI * 2;
        leaf.position.set(Math.cos(a) * 0.02, 0.03, Math.sin(a) * 0.02);
        leaf.rotation.y = -a;
        leaf.rotation.z = 0.22;
        leaf.castShadow = true;
        sproutGroup.add(leaf);
      }

      let bodyGeo = tomatoGeo;
      let bodyMat = M.mat_veg_tomato;
      if (slot.vegType === 'carrot') {
        bodyGeo = carrotGeo;
        bodyMat = M.mat_veg_carrot;
      } else if (slot.vegType === 'pumpkin') {
        bodyGeo = pumpkinGeo;
        bodyMat = M.mat_veg_pumpkin;
      } else if (slot.vegType === 'cabbage') {
        bodyGeo = cabbageGeo;
        bodyMat = M.mat_veg_cabbage;
      }

      const fruit = new THREE.Mesh(bodyGeo, bodyMat);
      fruit.castShadow = true;
      fruit.receiveShadow = true;
      fruit.scale.setScalar(0.001);

      if (slot.vegType === 'pumpkin') {
        const pStem = new THREE.Mesh(pumpkinStemGeo, M.mat_timber_dark);
        pStem.castShadow = true;
        fruit.add(pStem);
      } else if (slot.vegType !== 'cabbage') {
        const crown = sproutGroup.clone();
        crown.scale.setScalar(0.76);
        crown.position.y = 0.39;
        fruit.add(crown);
      }

      root.add(sproutGroup, fruit);
      farmGroup.add(root);
      return { slot: slot, root: root, sproutGroup: sproutGroup, fruit: fruit };
    });

    // 北側段丘の西端に立つ木製風車（安全な稲妻ターゲット #0）
    const wmTarget = BAKE.SAFE_LIGHTNING_TARGETS[0];
    const wmBaseY = getSurfaceHeightAt(wmTarget.x, wmTarget.z);
    const windmillGroup = new THREE.Group();
    windmillGroup.position.set(wmTarget.x, wmBaseY, wmTarget.z);

    const wmStonePlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.94, 1.02, 0.26, 24), M.mat_stone_rim);
    wmStonePlinth.position.y = 0.13;
    const wmTower = new THREE.Mesh(
      createSafeLathe([[0.01, 0.2], [0.90, 0.2], [0.84, 0.55], [0.56, 3.0], [0.61, 3.16], [0.01, 3.2]], 28),
      M.mat_timber_warm
    );
    const wmRoof = new THREE.Mesh(
      createSafeLathe([[0.01, 1.06], [0.76, 0.08], [0.80, 0.0], [0.01, 0.0]], 28),
      M.mat_roof_terracotta
    );
    wmRoof.position.y = 3.12;
    const wmDoor = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.46, 0.86, 0.12, 2, 0.04), M.mat_timber_dark);
    wmDoor.position.set(0, 0.62, 0.84);

    const wmRod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.55, 20), M.mat_metal_copper);
    wmRod.position.y = 4.35;
    const wmFinial = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 20), M.mat_lantern_glass.clone());
    wmFinial.position.y = 4.62;

    const wmRotor = new THREE.Group();
    wmRotor.position.set(0, 2.75, 0.65);
    const wmHub = new THREE.Mesh(new THREE.SphereGeometry(0.20, 24, 20), M.mat_metal_copper);
    wmRotor.add(wmHub);
    for (let b = 0; b < 4; b++) {
      const arm = new THREE.Group();
      arm.rotation.z = (b * Math.PI) * 0.5;
      const spar = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.11, 1.78, 0.08, 2, 0.025), M.mat_timber_dark);
      spar.position.y = 0.92;
      const crossLattice = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.46, 1.38, 0.035, 2, 0.012), M.mat_cloth_sail);
      crossLattice.position.set(0.21, 1.02, 0.025);
      arm.add(spar, crossLattice);
      wmRotor.add(arm);
    }
    windmillGroup.add(wmStonePlinth, wmTower, wmRoof, wmDoor, wmRod, wmFinial, wmRotor);
    enableShadows(windmillGroup, true, true);
    scene.add(windmillGroup);
    addContactAO(wmTarget.x, wmBaseY, wmTarget.z, 2.35, 2.35, 1.0);

    // -------------------------------------------------------------------------
    // 7. 乾いた池エリア（石積みすり鉢＋高反射水面＋艶蓮の葉5枚＋濡れ艶カエル6匹）
    // -------------------------------------------------------------------------
    const pondGroup = new THREE.Group();
    scene.add(pondGroup);

    const pondBasinGeo = createSafeLathe([
      [0.01, 0.02],
      [2.05, 0.02],
      [2.32, 0.34],
      [2.64, 0.36],
      [2.74, 0.0],
      [0.01, 0.0]
    ], 36);
    const pondBasin = new THREE.Mesh(pondBasinGeo, M.mat_stone_rim);
    pondBasin.position.set(pondDef.centerX, 0.0, pondDef.centerZ);
    pondBasin.receiveShadow = true;
    pondBasin.castShadow = true;
    pondGroup.add(pondBasin);
    addContactAO(pondDef.centerX, 0.0, pondDef.centerZ, 5.85, 5.85, 0.92);

    const pondDryFloor = new THREE.Mesh(new THREE.CylinderGeometry(2.12, 2.12, 0.06, 32), M.mat_pond_dry_bed);
    pondDryFloor.position.set(pondDef.centerX, 0.02, pondDef.centerZ);
    pondDryFloor.receiveShadow = true;
    pondGroup.add(pondDryFloor);

    const pondWaterMesh = new THREE.Mesh(new THREE.CylinderGeometry(2.22, 2.05, 0.08, 36), M.mat_pond_water);
    pondWaterMesh.position.set(pondDef.centerX, 0.01, pondDef.centerZ);
    pondWaterMesh.scale.set(0.15, 1, 0.15);
    pondWaterMesh.visible = false;
    pondWaterMesh.receiveShadow = true;
    pondGroup.add(pondWaterMesh);

    const lilyPadActors = BAKE.LILY_PADS.map((lp) => {
      const shape = new THREE.Shape();
      const notch = 0.24;
      shape.moveTo(0, 0);
      shape.absarc(0, 0, lp.r, notch, Math.PI * 2 - notch, false);
      shape.closePath();
      const geo = normalizeBoxUVs(
        new THREE.ExtrudeGeometry(shape, {
          depth: 0.035,
          bevelEnabled: true,
          bevelThickness: 0.015,
          bevelSize: 0.015,
          bevelSegments: 3,
          curveSegments: 24
        }),
        1.2
      );
      geo.rotateX(Math.PI * 0.5);
      const padGroup = new THREE.Group();
      padGroup.position.set(lp.x, 0.06, lp.z);
      padGroup.rotation.y = lp.rotY;
      const padMesh = new THREE.Mesh(geo, M.mat_lily_pad);
      padGroup.add(padMesh);

      if (lp.hasLotus) {
        const lotus = createBlossomCluster(M.mat_cloud_cheek, M.mat_cloth_gold, 1.35);
        lotus.position.set(lp.r * 0.24, 0.03, 0);
        padGroup.add(lotus);
      }
      enableShadows(padGroup, true, true);
      padGroup.scale.setScalar(0.001);
      padGroup.visible = false;
      pondGroup.add(padGroup);
      return { def: lp, group: padGroup };
    });

    const frogBodyGeo = createSafeLathe([
      [0.01, 0.0], [0.19, 0.02], [0.25, 0.13], [0.23, 0.27], [0.15, 0.36], [0.01, 0.38]
    ], 26);
    const frogEyeWhiteGeo = new THREE.SphereGeometry(0.075, 24, 18);
    const frogPupilGeo = new THREE.SphereGeometry(0.042, 20, 16);
    const frogThroatGeo = new THREE.SphereGeometry(0.11, 24, 18);

    const frogActors = BAKE.FROG_PERCHES.map((fp) => {
      const fg = new THREE.Group();
      fg.position.set(fp.x, 0.10, fp.z);
      fg.rotation.y = fp.rotY;

      const body = new THREE.Mesh(frogBodyGeo, M.mat_frog_green);
      const throat = new THREE.Mesh(frogThroatGeo, M.mat_frog_belly);
      throat.position.set(0, 0.17, 0.18);

      [-0.10, 0.10].forEach((ex) => {
        const ew = new THREE.Mesh(frogEyeWhiteGeo, M.mat_cloth_white);
        ew.position.set(ex, 0.36, 0.10);
        const ep = new THREE.Mesh(frogPupilGeo, M.mat_eye_dark);
        ep.position.set(ex, 0.37, 0.155);
        fg.add(ew, ep);
      });

      [-0.18, 0.18].forEach((lx) => {
        const leg = new THREE.Mesh(new THREE.SphereGeometry(0.10, 22, 16), M.mat_frog_green);
        leg.position.set(lx, 0.08, -0.04);
        leg.scale.set(0.8, 0.75, 1.35);
        fg.add(leg);
      });

      fg.add(body, throat);
      enableShadows(fg, true, true);
      fg.scale.setScalar(0.001);
      fg.visible = false;
      pondGroup.add(fg);
      return { def: fp, group: fg, throat: throat, returned: false, hopPhase: fp.index * 1.1 };
    });

    // -------------------------------------------------------------------------
    // 8. 干してある洗濯物エリア（風と重みのたわみ曲面を持つ立体布12枚）
    // -------------------------------------------------------------------------
    const laundryGroup = new THREE.Group();
    scene.add(laundryGroup);

    const rackTransforms = BAKE.LAUNDRY_RACKS.map((rk) => {
      const baseY = getSurfaceHeightAt(rk.x, rk.z);
      const rg = new THREE.Group();
      rg.position.set(rk.x, baseY, rk.z);
      rg.rotation.y = rk.rotY;

      [-rk.spanWidth * 0.5, rk.spanWidth * 0.5].forEach((px) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.082, 1.62, 24), M.mat_timber_dark);
        post.position.set(px, 0.80, 0);
        const brace = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.05, 0.38, 0.05, 2, 0.01), M.mat_timber_dark);
        brace.position.set(px - Math.sign(px) * 0.12, 1.34, 0);
        brace.rotation.z = Math.sign(px) * 0.68;
        const foot = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.34, 0.12, 0.50, 2, 0.03), M.mat_stone_rim);
        foot.position.set(px, 0.06, 0);
        rg.add(post, brace, foot);

        const wx = rk.x + px * Math.cos(rk.rotY);
        const wz = rk.z - px * Math.sin(rk.rotY);
        addContactAO(wx, getSurfaceHeightAt(wx, wz), wz, 0.72, 0.72, 0.82);
      });

      const barGeo = new THREE.CylinderGeometry(0.036, 0.036, rk.spanWidth + 0.38, 22);
      barGeo.rotateZ(Math.PI * 0.5);
      const bar = new THREE.Mesh(barGeo, M.mat_timber_warm);
      bar.position.y = rk.barY;
      rg.add(bar);

      enableShadows(rg, true, true);
      laundryGroup.add(rg);
      return rg;
    });

    // 分割グリッドで柔らかい布ドレープ曲面 (sin(u*π)*0.032 + sin(v*π)*0.022 + 裾ひだ) を付与した洗濯物ジオメトリ
    function makeDrapedGarmentGeo(kind, foldPhase) {
      const segU = 10;
      const segV = 12;
      const height = kind === 'dress' ? 0.78 : kind === 'towel' ? 0.68 : 0.64;
      const positions = [];
      const uvs = [];
      const indices = [];

      function halfWidthAt(v) {
        if (kind === 'shirt') {
          if (v < 0.34) {
            // 肩〜半袖の張り出し
            return 0.21 + Math.sin((v / 0.34) * Math.PI) * 0.13;
          }
          return 0.175 + v * 0.015;
        }
        if (kind === 'dress') {
          return 0.155 + Math.pow(v, 0.92) * 0.135;
        }
        return 0.19;
      }

      // 表裏厚み 0.018m の2枚曲面を縁で縫い合わせた立体布メッシュ
      const halfT = 0.009;
      for (let side = 0; side < 2; side++) {
        const zOff = side === 0 ? halfT : -halfT;
        for (let iv = 0; iv <= segV; iv++) {
          const v = iv / segV;
          const hw = halfWidthAt(v);
          const neckDip = kind === 'shirt' && v < 0.12 ? (1.0 - v / 0.12) * 0.045 : 0;
          const hemArc = kind === 'dress' ? Math.sin(v * Math.PI * 0.5) * 0.035 : 0;
          for (let iu = 0; iu <= segU; iu++) {
            const u = iu / segU;
            const px = (u - 0.5) * 2.0 * hw;
            const centerFactor = Math.sin(u * Math.PI);
            const py = -v * height - centerFactor * (hemArc - neckDip);
            const billow =
              Math.sin(u * Math.PI) * 0.032 * Math.pow(v, 0.55) +
              Math.sin(v * Math.PI) * 0.022 +
              Math.sin(u * Math.PI * 3.0 + foldPhase) * 0.012 * v;
            positions.push(px, py, billow + zOff);
            uvs.push(u, 1.0 - v);
          }
        }
      }

      const stride = segU + 1;
      const planeVerts = (segV + 1) * stride;
      for (let iv = 0; iv < segV; iv++) {
        for (let iu = 0; iu < segU; iu++) {
          const a = iv * stride + iu;
          const b = a + 1;
          const c = a + stride;
          const d = c + 1;
          indices.push(a, c, b, b, c, d);

          const a2 = planeVerts + a;
          const b2 = planeVerts + b;
          const c2 = planeVerts + c;
          const d2 = planeVerts + d;
          indices.push(a2, b2, c2, b2, d2, c2);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    }

    const garmentActors = BAKE.LAUNDRY_GARMENTS.map((gm, gIdx) => {
      const parentRack = rackTransforms[gm.rackIndex];
      const pivot = new THREE.Group();
      pivot.position.set(gm.localX, gm.barY, 0);

      const mat = M.mat_cloth_white.clone();
      const dryHex = OKLCH.toHex(gm.dryColorOKLCH.l, gm.dryColorOKLCH.c, gm.dryColorOKLCH.h);
      const wetHex = OKLCH.toHex(gm.dryColorOKLCH.l * 0.56, gm.dryColorOKLCH.c * 0.88, gm.dryColorOKLCH.h + 8);
      mat.color.setHex(dryHex);

      const geo = makeDrapedGarmentGeo(gm.kind, gIdx * 1.15);
      const clothMesh = new THREE.Mesh(geo, mat);
      clothMesh.castShadow = true;
      clothMesh.receiveShadow = true;

      [-0.11, 0.11].forEach((cx) => {
        const pin = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.035, 0.085, 0.05, 2, 0.01), M.mat_cloth_coral);
        pin.position.set(cx, 0.02, 0);
        pin.castShadow = true;
        pivot.add(pin);
      });

      const drip = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 14), M.mat_raindrop_3d);
      drip.position.set(0, -0.72, 0);
      drip.visible = false;

      pivot.add(clothMesh, drip);
      parentRack.add(pivot);
      return {
        def: gm,
        pivot: pivot,
        mesh: clothMesh,
        mat: mat,
        drip: drip,
        dryColor: new THREE.Color(dryHex),
        wetColor: new THREE.Color(wetHex)
      };
    });

    // -------------------------------------------------------------------------
    // 9. 運動会の広場（トラック・玉入れ2基・万国旗16枚・体格＆帽子3種バリエーション付き走者6体）
    // -------------------------------------------------------------------------
    const sportsGroup = new THREE.Group();
    scene.add(sportsGroup);

    const trackDisk = new THREE.Mesh(new THREE.CylinderGeometry(3.25, 3.35, 0.07, 40), M.mat_sports_track);
    trackDisk.position.set(sportsDef.centerX, 0.01, sportsDef.centerZ);
    trackDisk.scale.set(1.05, 1, 0.80);
    trackDisk.receiveShadow = true;
    sportsGroup.add(trackDisk);

    const trackInfield = new THREE.Mesh(new THREE.CylinderGeometry(1.62, 1.66, 0.076, 36), M.mat_meadow_ground);
    trackInfield.position.set(sportsDef.centerX, 0.012, sportsDef.centerZ);
    trackInfield.scale.set(1.0, 1, 0.74);
    trackInfield.receiveShadow = true;
    sportsGroup.add(trackInfield);

    const whiteLine = new THREE.Mesh(new THREE.TorusGeometry(2.25, 0.042, 14, 48), M.mat_cloth_white);
    whiteLine.rotation.x = Math.PI * 0.5;
    whiteLine.position.set(sportsDef.centerX, 0.048, sportsDef.centerZ);
    whiteLine.scale.set(1.0, 0.74, 1.0);
    whiteLine.receiveShadow = true;
    sportsGroup.add(whiteLine);

    const basketGeo = createSafeLathe([
      [0.04, 0.0], [0.24, 0.08], [0.34, 0.36], [0.36, 0.42], [0.31, 0.42], [0.20, 0.12], [0.04, 0.04]
    ], 26);
    const poleCoords = [
      { x: sportsDef.centerX - 0.95, z: sportsDef.centerZ, mat: M.mat_cloth_coral },
      { x: sportsDef.centerX + 0.95, z: sportsDef.centerZ, mat: M.mat_cloth_white }
    ];
    poleCoords.forEach((pc) => {
      const pBaseY = getSurfaceHeightAt(pc.x, pc.z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 2.25, 22), M.mat_timber_warm);
      pole.position.set(pc.x, pBaseY + 1.10, pc.z);
      pole.castShadow = true;
      pole.receiveShadow = true;
      const basket = new THREE.Mesh(basketGeo, pc.mat);
      basket.position.set(pc.x, pBaseY + 2.06, pc.z);
      basket.castShadow = true;
      basket.receiveShadow = true;
      sportsGroup.add(pole, basket);
      addContactAO(pc.x, pBaseY, pc.z, 0.88, 0.88, 0.88);
    });

    const buntingLeftX = sportsDef.centerX - 2.86;
    const buntingRightX = sportsDef.centerX + 2.86;
    const buntingPoleZ = sportsDef.centerZ - 1.62;
    [buntingLeftX, buntingRightX].forEach((bx) => {
      const by = getSurfaceHeightAt(bx, buntingPoleZ);
      const bPole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 2.48, 20), M.mat_timber_dark);
      bPole.position.set(bx, by + 1.24, buntingPoleZ);
      bPole.castShadow = true;
      bPole.receiveShadow = true;
      const bFinial = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), M.mat_metal_copper);
      bFinial.position.set(bx, by + 2.50, buntingPoleZ);
      bFinial.castShadow = true;
      sportsGroup.add(bPole, bFinial);
      addContactAO(bx, by, buntingPoleZ, 0.72, 0.72, 0.85);
    });

    const ropeControlPts = [];
    for (let rp = 0; rp <= 8; rp++) {
      const t = rp / 8;
      const rx = buntingLeftX + t * (buntingRightX - buntingLeftX);
      const sag = Math.sin(t * Math.PI);
      const rz = buntingPoleZ + sag * 0.42;
      const ry = 2.44 - sag * 0.36;
      ropeControlPts.push(new THREE.Vector3(rx, ry, rz));
    }
    const buntingCurve = new THREE.CatmullRomCurve3(ropeControlPts);
    const buntingRopeGeo = new THREE.TubeGeometry(buntingCurve, 36, 0.017, 8, false);
    const buntingRope = new THREE.Mesh(buntingRopeGeo, M.mat_timber_warm);
    buntingRope.castShadow = true;
    sportsGroup.add(buntingRope);

    const flagShape = new THREE.Shape();
    flagShape.moveTo(-0.14, 0);
    flagShape.lineTo(0.14, 0);
    flagShape.lineTo(0, -0.28);
    flagShape.closePath();
    const flagGeo = normalizeBoxUVs(
      new THREE.ExtrudeGeometry(flagShape, {
        depth: 0.018,
        bevelEnabled: true,
        bevelThickness: 0.006,
        bevelSize: 0.006,
        bevelSegments: 2
      }),
      2.0
    );
    const flagMats = [M.mat_cloth_coral, M.mat_cloth_gold, M.mat_cloth_sky, M.mat_cloth_white];
    const buntingFlags = [];
    for (let f = 0; f < 16; f++) {
      const u = (f + 0.5) / 16;
      const pt = buntingCurve.getPointAt(u);
      const tan = buntingCurve.getTangentAt(u);
      const fm = new THREE.Mesh(flagGeo, flagMats[f % flagMats.length]);
      fm.position.set(pt.x, pt.y - 0.01, pt.z - 0.009);
      fm.rotation.z = Math.atan2(tan.y, tan.x);
      fm.castShadow = true;
      fm.receiveShadow = true;
      sportsGroup.add(fm);
      buntingFlags.push(fm);
    }

    // 身長・体格スケール (0.88〜1.10) ＆ 帽子3種類（丸キャップ／麦わらつば広帽／鉢巻きヘッドバンド）対応チビ住民
    function createChibiPerson(shirtMat, hatMat, variantOpts) {
      const vo = variantOpts || {};
      const hScale = vo.heightScale || 1.0;
      const wScale = vo.widthScale || 1.0;
      const hatKind = vo.hatKind || 'cap';

      const g = new THREE.Group();
      const bodyWrap = new THREE.Group();
      bodyWrap.scale.set(wScale, hScale, wScale);
      g.add(bodyWrap);

      const torso = new THREE.Mesh(
        createSafeLathe([[0.01, 0], [0.20, 0.02], [0.22, 0.24], [0.15, 0.46], [0.01, 0.48]], 24),
        shirtMat
      );
      torso.position.y = 0.14;

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.185, 24, 18), M.mat_resident_skin);
      head.position.y = 0.76;

      const headwear = new THREE.Group();
      if (hatKind === 'straw') {
        const crown = new THREE.Mesh(
          new THREE.CylinderGeometry(0.145, 0.175, 0.13, 20),
          M.mat_cloth_gold
        );
        crown.position.y = 0.90;
        const brim = new THREE.Mesh(
          new THREE.CylinderGeometry(0.31, 0.32, 0.025, 24),
          M.mat_cloth_gold
        );
        brim.position.y = 0.84;
        const ribbon = new THREE.Mesh(
          new THREE.CylinderGeometry(0.176, 0.178, 0.032, 20),
          hatMat
        );
        ribbon.position.y = 0.858;
        headwear.add(crown, brim, ribbon);
      } else if (hatKind === 'headband') {
        const hairTop = new THREE.Mesh(
          new THREE.SphereGeometry(0.188, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.45),
          M.mat_timber_dark
        );
        hairTop.position.y = 0.77;
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.176, 0.024, 10, 24), hatMat);
        band.rotation.x = Math.PI * 0.5;
        band.position.y = 0.82;
        const knot = new THREE.Mesh(new THREE.SphereGeometry(0.038, 10, 8), hatMat);
        knot.position.set(0, 0.82, -0.185);
        headwear.add(hairTop, band, knot);
      } else {
        const capDome = new THREE.Mesh(
          new THREE.SphereGeometry(0.194, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.52),
          hatMat
        );
        capDome.position.y = 0.78;
        const visor = new THREE.Mesh(
          new THREE.CylinderGeometry(0.16, 0.16, 0.022, 16, 1, false, -Math.PI * 0.35, Math.PI * 0.7),
          hatMat
        );
        visor.position.set(0, 0.80, 0.09);
        visor.rotation.x = 0.15;
        headwear.add(capDome, visor);
      }

      [-0.065, 0.065].forEach((ex) => {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 14, 12), M.mat_eye_dark);
        eye.position.set(ex, 0.755, 0.168);
        bodyWrap.add(eye);
      });

      const armL = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.038, 0.28, 16), shirtMat);
      armL.position.set(-0.22, 0.50, 0.04);
      armL.rotation.z = 0.45;
      const armR = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.038, 0.28, 16), shirtMat);
      armR.position.set(0.22, 0.50, 0.04);
      armR.rotation.z = -0.45;

      const steam = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), M.mat_cloth_white);
      steam.position.set(0, 1.10, 0);
      steam.visible = false;

      bodyWrap.add(torso, head, headwear, armL, armR, steam);
      enableShadows(g, true, true);
      return { group: g, armL: armL, armR: armR, head: head, steam: steam };
    }

    const sportsVariations = [
      { heightScale: 0.90, widthScale: 0.94, hatKind: 'cap' },
      { heightScale: 1.06, widthScale: 1.02, hatKind: 'headband' },
      { heightScale: 0.98, widthScale: 1.05, hatKind: 'cap' },
      { heightScale: 0.88, widthScale: 0.92, hatKind: 'straw' },
      { heightScale: 1.10, widthScale: 1.04, hatKind: 'straw' },
      { heightScale: 0.95, widthScale: 0.98, hatKind: 'headband' }
    ];

    const sportsActors = BAKE.SPORTS_RUNNERS.map((sr, idx) => {
      const isRed = idx % 2 === 0;
      const actor = createChibiPerson(
        isRed ? M.mat_cloth_coral : M.mat_cloth_sky,
        isRed ? M.mat_cloth_coral : M.mat_cloth_white,
        sportsVariations[idx % sportsVariations.length]
      );
      const ao = addContactAO(sportsDef.centerX, 0.045, sportsDef.centerZ, 0.64, 0.64, 1.0, sportsGroup);
      ao.material = contactAOMat.clone();
      sportsGroup.add(actor.group);
      return {
        def: sr,
        actor: actor,
        ao: ao,
        angle: sr.baseAngle
      };
    });

    // -------------------------------------------------------------------------
    // 10. 家屋4棟の建築ディテール ＆ 5枚花弁鉢花・プランター花
    // -------------------------------------------------------------------------
    const housesGroup = new THREE.Group();
    scene.add(housesGroup);

    function getRoofMaterial(style) {
      if (style === 'cobalt') return M.mat_roof_cobalt;
      if (style === 'moss_slate') return M.mat_roof_moss;
      if (style === 'ochre_tile') return M.mat_roof_ochre;
      return M.mat_roof_terracotta;
    }

    const barrelGeo = createSafeLathe([
      [0.01, 0.0], [0.22, 0.0], [0.27, 0.24], [0.27, 0.42], [0.22, 0.64], [0.01, 0.64]
    ], 22);
    const basketPropGeo = createSafeLathe([
      [0.01, 0.0], [0.20, 0.0], [0.28, 0.34], [0.25, 0.35], [0.18, 0.05], [0.01, 0.05]
    ], 22);
    const flowerPotGeo = createSafeLathe([
      [0.01, 0.0], [0.13, 0.0], [0.19, 0.26], [0.21, 0.30], [0.16, 0.30], [0.01, 0.22]
    ], 18);

    const houseGroups = BAKE.HOUSES.map((hd) => {
      const hBaseY = getSurfaceHeightAt(hd.x, hd.z);
      const hg = new THREE.Group();
      hg.position.set(hd.x, hBaseY, hd.z);
      hg.rotation.y = hd.rotY;

      const wallMat = hd.wallTint === 'ochre_cream' ? M.mat_plaster_ochre : M.mat_plaster_cream;
      const roofMat = getRoofMaterial(hd.roofStyle);

      const body = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(hd.width, hd.height, hd.depth, 3, 0.10),
        wallMat
      );
      body.position.y = hd.height * 0.5;
      hg.add(body);

      const plinth = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(hd.width + 0.20, 0.30, hd.depth + 0.20, 2, 0.05),
        M.mat_stone_rim
      );
      plinth.position.y = 0.15;
      hg.add(plinth);

      const qCorners = [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1]
      ];
      qCorners.forEach(([sx, sz]) => {
        for (let q = 0; q < 5; q++) {
          const longX = q % 2 === 0;
          const qw = longX ? 0.30 : 0.20;
          const qd = longX ? 0.20 : 0.30;
          const quoin = new THREE.Mesh(
            new THREE.RoundedBoxGeometry(qw, 0.30, qd, 2, 0.025),
            M.mat_stone_rim
          );
          quoin.position.set(
            sx * (hd.width * 0.5 - qw * 0.42),
            0.46 + q * 0.38,
            sz * (hd.depth * 0.5 - qd * 0.42)
          );
          hg.add(quoin);
        }
      });

      const overhangX = 0.34;
      const overhangZ = 0.28;
      const rw = hd.width * 0.5 + overhangX;
      const rh = 1.34;
      const roofLenZ = hd.depth + overhangZ * 2;
      const roofShape = new THREE.Shape();
      roofShape.moveTo(-rw, 0);
      roofShape.lineTo(0, rh);
      roofShape.lineTo(rw, 0);
      roofShape.lineTo(-rw, 0);
      const roofGeo = normalizeBoxUVs(
        new THREE.ExtrudeGeometry(roofShape, {
          depth: roofLenZ,
          bevelEnabled: true,
          bevelThickness: 0.07,
          bevelSize: 0.07,
          bevelSegments: 3
        }),
        0.55
      );
      const roofBaseY = hd.height - 0.06;
      const roof = new THREE.Mesh(roofGeo, roofMat);
      roof.position.set(0, roofBaseY, -roofLenZ * 0.5);
      hg.add(roof);

      const ridgeCapGeo = new THREE.CylinderGeometry(0.11, 0.11, roofLenZ + 0.18, 18);
      ridgeCapGeo.rotateX(Math.PI * 0.5);
      const ridgeCap = new THREE.Mesh(ridgeCapGeo, roofMat);
      ridgeCap.position.set(0, roofBaseY + rh + 0.05, 0);
      hg.add(ridgeCap);

      [-1, 1].forEach((endDir) => {
        const endZ = endDir * (roofLenZ * 0.5 + 0.08);
        const oniCap = new THREE.Mesh(
          new THREE.CylinderGeometry(0.16, 0.14, 0.10, 16),
          M.mat_stone_rim
        );
        oniCap.rotation.x = Math.PI * 0.5;
        oniCap.position.set(0, roofBaseY + rh + 0.08, endZ);
        hg.add(oniCap);

        const slopeLen = Math.hypot(rw + 0.08, rh + 0.06);
        const slopeAng = Math.atan2(rh, rw);
        [-1, 1].forEach((sideSign) => {
          const barge = new THREE.Mesh(
            new THREE.RoundedBoxGeometry(slopeLen, 0.13, 0.09, 2, 0.02),
            M.mat_timber_dark
          );
          barge.position.set(
            sideSign * rw * 0.5,
            roofBaseY + rh * 0.5 - 0.02,
            endDir * (roofLenZ * 0.5 + 0.04)
          );
          barge.rotation.z = -sideSign * slopeAng;
          hg.add(barge);
        });

        const collarTie = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(rw * 0.92, 0.10, 0.08, 2, 0.02),
          M.mat_timber_dark
        );
        collarTie.position.set(0, roofBaseY + rh * 0.46, endDir * (roofLenZ * 0.5 + 0.03));
        hg.add(collarTie);
      });

      for (let rf = 0; rf < 5; rf++) {
        const rz = -hd.depth * 0.42 + (rf / 4) * (hd.depth * 0.84);
        [-1, 1].forEach((sideSign) => {
          const rafter = new THREE.Mesh(
            new THREE.RoundedBoxGeometry(0.42, 0.08, 0.08, 2, 0.015),
            M.mat_timber_dark
          );
          rafter.position.set(sideSign * (hd.width * 0.5 + 0.14), roofBaseY - 0.04, rz);
          rafter.rotation.z = -sideSign * 0.45;
          hg.add(rafter);
        });
      }

      const frontZ = hd.depth * 0.5;
      const doorFrame = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(0.72, 1.18, 0.12, 2, 0.03),
        M.mat_stone_rim
      );
      doorFrame.position.set(0, 0.72, frontZ + 0.02);
      const door = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(0.56, 1.08, 0.12, 2, 0.04),
        M.mat_timber_dark
      );
      door.position.set(0, 0.68, frontZ + 0.04);
      const doorKnob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 10), M.mat_metal_copper);
      doorKnob.position.set(0.18, 0.66, frontZ + 0.11);

      const porchCanopy = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(1.06, 0.10, 0.54, 2, 0.03),
        roofMat
      );
      porchCanopy.position.set(0, 1.40, frontZ + 0.24);
      porchCanopy.rotation.x = 0.22;
      [-0.40, 0.40].forEach((bx) => {
        const bracket = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(0.07, 0.34, 0.34, 2, 0.015),
          M.mat_timber_dark
        );
        bracket.position.set(bx, 1.24, frontZ + 0.14);
        bracket.rotation.x = 0.45;
        hg.add(bracket);
      });

      const step1 = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(0.96, 0.14, 0.46, 2, 0.03),
        M.mat_stone_path
      );
      step1.position.set(0, 0.07, frontZ + 0.28);
      const step2 = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(0.80, 0.14, 0.30, 2, 0.03),
        M.mat_stone_path
      );
      step2.position.set(0, 0.17, frontZ + 0.18);

      hg.add(doorFrame, door, doorKnob, porchCanopy, step1, step2);

      if (hd.variant === 'barn_wing') {
        const wingW = 1.38;
        const wingH = 1.66;
        const wingD = 2.15;
        const wingX = -(hd.width * 0.5 + wingW * 0.5 - 0.08);
        const barnBody = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(wingW, wingH, wingD, 2, 0.06),
          M.mat_timber_warm
        );
        barnBody.position.set(wingX, wingH * 0.5 + 0.10, -0.10);
        const barnRoof = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(wingW + 0.32, 0.11, wingD + 0.36, 2, 0.03),
          roofMat
        );
        barnRoof.position.set(wingX - 0.05, wingH + 0.22, -0.10);
        barnRoof.rotation.z = 0.26;
        hg.add(barnBody, barnRoof);

        [0.0, 0.56].forEach((bz, bi) => {
          const barrel = new THREE.Mesh(barrelGeo, M.mat_timber_dark);
          barrel.position.set(wingX - 0.12 + bi * 0.44, 0.02, wingD * 0.5 + 0.22 - bz * 0.3);
          hg.add(barrel);
        });
        const hayRoll = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.30, 0.52, 20), M.mat_cloth_gold);
        hayRoll.rotation.z = Math.PI * 0.5;
        hayRoll.position.set(wingX - 0.45, 0.30, 0.65);
        hg.add(hayRoll);

        const chimney = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.42, 0.88, 0.42, 2, 0.05), M.mat_stone_path);
        chimney.position.set(hd.width * 0.26, hd.height + 0.68, -0.38);
        hg.add(chimney);
      } else if (hd.variant === 'dormer_chimney') {
        const dormerBox = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(0.92, 0.72, 0.95, 2, 0.04),
          wallMat
        );
        dormerBox.position.set(0, roofBaseY + 0.56, 0.52);
        const dShape = new THREE.Shape();
        dShape.moveTo(-0.58, 0);
        dShape.lineTo(0, 0.44);
        dShape.lineTo(0.58, 0);
        dShape.closePath();
        const dormerRoof = new THREE.Mesh(
          normalizeBoxUVs(
            new THREE.ExtrudeGeometry(dShape, { depth: 1.12, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2 }),
            1.0
          ),
          roofMat
        );
        dormerRoof.position.set(0, roofBaseY + 0.88, 0.02);
        const dormerWinFrame = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(0.48, 0.44, 0.08, 2, 0.02),
          M.mat_timber_dark
        );
        dormerWinFrame.position.set(0, roofBaseY + 0.58, 1.00);
        const dormerGlass = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(0.34, 0.32, 0.06, 2, 0.01),
          M.mat_lantern_glass
        );
        dormerGlass.position.set(0, roofBaseY + 0.58, 1.03);
        hg.add(dormerBox, dormerRoof, dormerWinFrame, dormerGlass);

        const tallChimBase = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(0.58, hd.height + 0.4, 0.78, 2, 0.05),
          M.mat_stone_rim
        );
        tallChimBase.position.set(hd.width * 0.5 + 0.22, (hd.height + 0.4) * 0.5, -0.15);
        const tallChimFlue = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(0.44, 1.55, 0.48, 2, 0.04),
          M.mat_stone_path
        );
        tallChimFlue.position.set(hd.width * 0.5 + 0.18, hd.height + 1.05, -0.15);
        const chimPot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.32, 16), M.mat_roof_terracotta);
        chimPot.position.set(hd.width * 0.5 + 0.18, hd.height + 1.92, -0.15);
        hg.add(tallChimBase, tallChimFlue, chimPot);

        // 玄関脇の花鉢2個（丸玉を廃止し複合小葉＋5枚花弁花冠3輪へ刷新）
        [-0.64, 0.64].forEach((px, pi) => {
          const pot = new THREE.Mesh(flowerPotGeo, M.mat_roof_terracotta);
          pot.position.set(px, 0.02, frontZ + 0.34);
          const foliagePillow = new THREE.Mesh(tuftedClumpGeo2, M.mat_foliage_canopy);
          foliagePillow.position.set(px, 0.30, frontZ + 0.34);
          foliagePillow.scale.set(0.36, 0.26, 0.36);
          hg.add(pot, foliagePillow);

          for (let fb = 0; fb < 3; fb++) {
            const fa = (fb / 3) * Math.PI * 2 + pi;
            const fl = createBlossomCluster(
              pi === 0 ? M.mat_cloth_coral : M.mat_cloth_gold,
              pi === 0 ? M.mat_cloth_gold : M.mat_cloth_coral,
              1.05
            );
            fl.position.set(
              px + Math.cos(fa) * 0.09,
              0.39 + (fb % 2) * 0.04,
              frontZ + 0.34 + Math.sin(fa) * 0.09
            );
            fl.rotation.y = fa;
            hg.add(fl);
          }
        });
      } else if (hd.variant === 'pergola_laundry') {
        const pergX = -(hd.width * 0.5 + 0.68);
        const pergBeam = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(1.36, 0.09, 2.15, 2, 0.02),
          M.mat_timber_dark
        );
        pergBeam.position.set(pergX, 1.78, 0.05);
        pergBeam.rotation.z = 0.12;
        const pergShade = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(1.24, 0.04, 1.92, 2, 0.015),
          M.mat_cloth_sail
        );
        pergShade.position.set(pergX, 1.84, 0.05);
        pergShade.rotation.z = 0.12;
        hg.add(pergBeam, pergShade);

        [-0.86, 0.86].forEach((pz) => {
          const pPost = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.75, 18), M.mat_timber_dark);
          pPost.position.set(pergX - 0.52, 0.86, 0.05 + pz);
          hg.add(pPost);
        });

        [-0.36, 0.34].forEach((bz, bi) => {
          const basket = new THREE.Mesh(basketPropGeo, M.mat_timber_warm);
          basket.position.set(pergX - 0.18 + bi * 0.18, 0.02, bz);
          const foldedCloth = new THREE.Mesh(
            new THREE.RoundedBoxGeometry(0.32, 0.14, 0.28, 2, 0.05),
            bi === 0 ? M.mat_cloth_white : M.mat_cloth_sky
          );
          foldedCloth.position.set(pergX - 0.18 + bi * 0.18, 0.32, bz);
          foldedCloth.rotation.y = bi * 0.4;
          hg.add(basket, foldedCloth);
        });

        const chimney = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.40, 0.92, 0.40, 2, 0.05), M.mat_stone_path);
        chimney.position.set(hd.width * 0.25, hd.height + 0.70, -0.35);
        hg.add(chimney);
      } else {
        const cupolaBase = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.48, 0.52, 8), wallMat);
        cupolaBase.position.set(0, roofBaseY + rh + 0.14, 0.0);
        const cupolaLouver = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.34, 8), M.mat_timber_dark);
        cupolaLouver.position.set(0, roofBaseY + rh + 0.48, 0.0);
        const cupolaCap = new THREE.Mesh(new THREE.ConeGeometry(0.54, 0.56, 8), roofMat);
        cupolaCap.position.set(0, roofBaseY + rh + 0.90, 0.0);
        const vaneMast = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.48, 12), M.mat_metal_copper);
        vaneMast.position.set(0, roofBaseY + rh + 1.32, 0.0);
        const vaneArrow = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(0.48, 0.09, 0.03, 2, 0.01),
          M.mat_metal_copper
        );
        vaneArrow.position.set(0, roofBaseY + rh + 1.48, 0.0);
        vaneArrow.rotation.y = 0.4;
        hg.add(cupolaBase, cupolaLouver, cupolaCap, vaneMast, vaneArrow);

        const bench = new THREE.Group();
        bench.position.set(1.08, 0.0, frontZ + 0.42);
        const seat = new THREE.Mesh(new THREE.RoundedBoxGeometry(1.12, 0.07, 0.38, 2, 0.02), M.mat_timber_warm);
        seat.position.y = 0.34;
        const back = new THREE.Mesh(new THREE.RoundedBoxGeometry(1.12, 0.32, 0.06, 2, 0.02), M.mat_timber_warm);
        back.position.set(0, 0.54, -0.16);
        back.rotation.x = -0.14;
        [-0.44, 0.44].forEach((lx) => {
          const leg = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.08, 0.34, 0.34, 2, 0.015), M.mat_timber_dark);
          leg.position.set(lx, 0.17, 0);
          bench.add(leg);
        });
        bench.add(seat, back);
        hg.add(bench);
      }

      enableShadows(hg, true, true);
      housesGroup.add(hg);
      addContactAO(hd.x, hBaseY, hd.z, hd.width + 1.35, hd.depth + 1.35, 1.0);
      return hg;
    });

    // 全8窓と立体住民の顔（窓辺プランター花も5枚花弁立体花冠へ更新）
    const windowActors = BAKE.RESIDENT_WINDOWS.map((wd) => {
      const parentHouse = houseGroups[wd.houseIndex];
      const wg = new THREE.Group();
      wg.position.set(wd.localX, wd.localY, wd.localZ);

      const frame = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.92, 0.96, 0.14, 2, 0.04), M.mat_timber_dark);
      const interior = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.74, 0.78, 0.10, 2, 0.02), M.mat_eye_dark);
      interior.position.z = 0.03;

      [-0.56, 0.56].forEach((sx) => {
        const shutter = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.24, 0.86, 0.06, 2, 0.02), M.mat_timber_warm);
        shutter.position.set(sx, 0, 0.06);
        shutter.rotation.y = sx < 0 ? -0.28 : 0.28;
        wg.add(shutter);
      });

      const sill = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.98, 0.14, 0.26, 2, 0.03), M.mat_timber_warm);
      sill.position.set(0, -0.50, 0.11);
      const sillFlowers = new THREE.Group();
      sillFlowers.position.set(0, -0.40, 0.15);
      for (let sf = -1; sf <= 1; sf++) {
        const fl = createBlossomCluster(
          sf === 0 ? M.mat_cloth_gold : M.mat_cloud_cheek,
          sf === 0 ? M.mat_cloth_coral : M.mat_cloth_gold,
          0.95
        );
        fl.position.x = sf * 0.24;
        fl.rotation.x = 0.25;
        sillFlowers.add(fl);
      }
      sillFlowers.scale.setScalar(0.001);

      const resident = new THREE.Group();
      resident.position.set(0, -0.14, 0.14);

      const shirtMat = M.mat_cloth_sky.clone();
      shirtMat.color.setHex(OKLCH.toHex(0.62, 0.16, wd.shirtHue));
      const shoulders = new THREE.Mesh(new THREE.SphereGeometry(0.22, 24, 18), shirtMat);
      shoulders.position.set(0, -0.12, 0);
      shoulders.scale.set(1.15, 0.78, 0.85);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 28, 22), M.mat_resident_skin);
      head.position.set(0, 0.16, 0.03);

      const cheekL = new THREE.Mesh(new THREE.SphereGeometry(0.062, 18, 14), M.mat_cloud_cheek);
      cheekL.position.set(-0.14, 0.12, 0.18);
      const cheekR = cheekL.clone();
      cheekR.position.x = 0.14;

      const neutralEyes = new THREE.Group();
      [-0.08, 0.08].forEach((ex) => {
        const e = new THREE.Mesh(new THREE.SphereGeometry(0.032, 16, 14), M.mat_eye_dark);
        e.position.set(ex, 0.18, 0.22);
        neutralEyes.add(e);
      });

      const happyFace = new THREE.Group();
      const smileArcGeo = new THREE.TorusGeometry(0.048, 0.014, 12, 20, Math.PI);
      [-0.085, 0.085].forEach((ex) => {
        const he = new THREE.Mesh(smileArcGeo, M.mat_eye_dark);
        he.position.set(ex, 0.17, 0.215);
        happyFace.add(he);
      });
      const happyMouth = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.016, 12, 20, Math.PI), M.mat_cloth_coral);
      happyMouth.rotation.z = Math.PI;
      happyMouth.position.set(0, 0.11, 0.22);
      happyFace.add(happyMouth);
      happyFace.visible = false;

      const angryFace = new THREE.Group();
      [-1, 1].forEach((dir) => {
        const brow = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.095, 0.024, 0.024, 2, 0.008), M.mat_eye_dark);
        brow.position.set(dir * 0.085, 0.235, 0.225);
        brow.rotation.z = -dir * 0.42;
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.028, 14, 12), M.mat_eye_dark);
        eye.position.set(dir * 0.08, 0.18, 0.22);
        angryFace.add(brow, eye);
      });
      const poutMouth = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.015, 12, 18, Math.PI), M.mat_eye_dark);
      poutMouth.position.set(0, 0.065, 0.225);
      angryFace.add(poutMouth);

      const angrySteam = new THREE.Group();
      angrySteam.position.set(0, 0.46, 0.08);
      [-0.09, 0.09].forEach((sx, si) => {
        const sp = new THREE.Mesh(new THREE.SphereGeometry(0.07 - si * 0.01, 18, 14), M.mat_cloth_white);
        sp.position.set(sx, si * 0.06, 0);
        angrySteam.add(sp);
      });
      angryFace.add(angrySteam);
      angryFace.visible = false;

      const handL = new THREE.Mesh(new THREE.SphereGeometry(0.058, 18, 14), M.mat_resident_skin);
      handL.position.set(-0.24, 0.02, 0.15);
      const handR = handL.clone();
      handR.position.x = 0.24;

      resident.add(shoulders, head, cheekL, cheekR, neutralEyes, happyFace, angryFace, handL, handR);
      wg.add(frame, interior, sill, sillFlowers, resident);
      enableShadows(wg, true, true);
      parentHouse.add(wg);

      return {
        def: wd,
        group: wg,
        resident: resident,
        head: head,
        cheekL: cheekL,
        cheekR: cheekR,
        neutralEyes: neutralEyes,
        happyFace: happyFace,
        angryFace: angryFace,
        angrySteam: angrySteam,
        handL: handL,
        handR: handR,
        sillFlowers: sillFlowers,
        mood: 'NEUTRAL',
        moodScore: 0.0
      };
    });

    // -------------------------------------------------------------------------
    // 11. 街灯4基＋お祭り櫓ポール2基（安全な稲妻ターゲット #1〜#6）
    // -------------------------------------------------------------------------
    const safeTargetActors = [];
    safeTargetActors.push({
      def: BAKE.SAFE_LIGHTNING_TARGETS[0],
      glowMat: wmFinial.material,
      energizedTimer: 0,
      rotor: wmRotor
    });

    const lampShadeGeo = createSafeLathe([
      [0.04, 0.34], [0.24, 0.18], [0.26, 0.14], [0.05, 0.14]
    ], 26);

    for (let i = 1; i < BAKE.SAFE_LIGHTNING_TARGETS.length; i++) {
      const st = BAKE.SAFE_LIGHTNING_TARGETS[i];
      const baseY = getSurfaceHeightAt(st.x, st.z);
      const sg = new THREE.Group();
      sg.position.set(st.x, baseY, st.z);

      const isPole = st.kind === 'festival_pole';
      const postH = st.topY - baseY - 0.35;
      const baseCollar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.18, 0.18, 20),
        isPole ? M.mat_stone_rim : M.mat_metal_iron
      );
      baseCollar.position.y = 0.09;

      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.09, postH, 24),
        isPole ? M.mat_timber_dark : M.mat_metal_iron
      );
      post.position.y = postH * 0.5;

      const glowMat = (isPole ? M.mat_festival_lantern : M.mat_lantern_glass).clone();
      glowMat.emissiveIntensity = 0.26;
      const bulb = new THREE.Mesh(
        createSafeLathe([[0.01, 0], [0.16, 0.06], [0.19, 0.22], [0.12, 0.36], [0.01, 0.38]], 24),
        glowMat
      );
      bulb.position.y = postH;

      const cap = new THREE.Mesh(lampShadeGeo, isPole ? M.mat_metal_copper : M.mat_metal_iron);
      cap.position.y = postH + 0.16;
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.03, 0.28, 16), M.mat_metal_copper);
      tip.position.y = postH + 0.54;

      sg.add(baseCollar, post, bulb, cap, tip);
      enableShadows(sg, true, true);
      scene.add(sg);
      addContactAO(st.x, baseY, st.z, 0.88, 0.88, 0.90);

      safeTargetActors.push({
        def: st,
        group: sg,
        glowMat: glowMat,
        energizedTimer: 0,
        rotor: null
      });
    }

    // -------------------------------------------------------------------------
    // 12. 有機水たまり10個 ＋ 着水波紋 ＋ 7色虹 ＋ お祭り広場（個体差輪踊り住民6体） ＋ 巨大扇風機
    // -------------------------------------------------------------------------
    const puddleGeos = [
      createOrganicPuddleGeometry(0),
      createOrganicPuddleGeometry(1),
      createOrganicPuddleGeometry(2)
    ];

    const puddleActors = BAKE.PUDDLE_SLOTS.map((ps, idx) => {
      const baseY = getSurfaceHeightAt(ps.x, ps.z);
      const mesh = new THREE.Mesh(puddleGeos[idx % 3], M.mat_puddle_water);
      mesh.position.set(ps.x, baseY + 0.016, ps.z);
      mesh.rotation.y = ps.rotY;
      mesh.scale.set(0.001, 1, 0.001);
      mesh.receiveShadow = true;
      mesh.visible = false;
      scene.add(mesh);
      return { def: ps, mesh: mesh, baseY: baseY, wetness: 0 };
    });

    const splashRippleGeo = new THREE.TorusGeometry(0.32, 0.014, 8, 28);
    splashRippleGeo.rotateX(Math.PI * 0.5);
    const splashRippleBaseMat = new THREE.MeshBasicMaterial({
      color: OKLCH.toHex(0.90, 0.04, 224),
      transparent: true,
      opacity: 0.0,
      depthWrite: false
    });
    const splashRipples = [];
    for (let sr = 0; sr < 8; sr++) {
      const rm = new THREE.Mesh(splashRippleGeo, splashRippleBaseMat.clone());
      rm.visible = false;
      rm.userData.noShadow = true;
      rm.renderOrder = 3;
      scene.add(rm);
      splashRipples.push({ mesh: rm, phase: sr / 8, x: 0, y: 0.1, z: 0 });
    }

    const rainbowGroup = new THREE.Group();
    const rbCfg = BAKE.CLIMAX_CONFIG.rainbow;
    rainbowGroup.position.set(rbCfg.centerX, 0.1, rbCfg.centerZ);
    rainbowGroup.rotation.y = rbCfg.rotY;
    const rainbowMats = [
      M.mat_rainbow_0_red,
      M.mat_rainbow_1_orange,
      M.mat_rainbow_2_yellow,
      M.mat_rainbow_3_green,
      M.mat_rainbow_4_cyan,
      M.mat_rainbow_5_blue,
      M.mat_rainbow_6_violet
    ];
    for (let b = 0; b < 7; b++) {
      const archR = rbCfg.archRadius - b * 0.27;
      const archGeo = new THREE.TorusGeometry(archR, rbCfg.tubeRadius, 20, 64, Math.PI);
      const archMesh = new THREE.Mesh(archGeo, rainbowMats[b]);
      rainbowGroup.add(archMesh);
    }
    rainbowGroup.visible = false;
    scene.add(rainbowGroup);

    const festivalGroup = new THREE.Group();
    const festCfg = BAKE.CLIMAX_CONFIG.festivalPlaza;
    const lanternBodyGeo = createSafeLathe([
      [0.04, 0.02], [0.16, 0.06], [0.20, 0.18], [0.16, 0.30], [0.04, 0.34]
    ], 24);
    const lanternRimGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.035, 18);

    function createWashiChochin(hangerLen) {
      const lg = new THREE.Group();
      const body = new THREE.Mesh(lanternBodyGeo, M.mat_festival_lantern);
      const botRim = new THREE.Mesh(lanternRimGeo, M.mat_metal_iron);
      botRim.position.y = 0.018;
      const topRim = new THREE.Mesh(lanternRimGeo, M.mat_metal_iron);
      topRim.position.y = 0.345;
      lg.add(body, botRim, topRim);
      if (hangerLen && hangerLen > 0) {
        const cord = new THREE.Mesh(
          new THREE.CylinderGeometry(0.010, 0.010, hangerLen, 8),
          M.mat_metal_iron
        );
        cord.position.y = 0.35 + hangerLen * 0.5;
        lg.add(cord);
      }
      enableShadows(lg, true, true);
      return lg;
    }

    festCfg.stalls.forEach((st, sIdx) => {
      const stBaseY = getSurfaceHeightAt(st.x, st.z);
      const stall = new THREE.Group();
      stall.position.set(st.x, stBaseY, st.z);
      stall.rotation.y = st.rotY;

      const counter = new THREE.Mesh(new THREE.RoundedBoxGeometry(1.55, 0.78, 0.92, 3, 0.06), M.mat_timber_warm);
      counter.position.y = 0.39;

      const awningMat = sIdx === 0 ? M.mat_cloth_coral : sIdx === 1 ? M.mat_cloth_sky : M.mat_cloth_gold;
      const roof = new THREE.Mesh(new THREE.RoundedBoxGeometry(1.78, 0.16, 1.18, 3, 0.05), awningMat);
      roof.position.y = 1.62;
      roof.rotation.x = 0.12;

      [-0.68, 0.68].forEach((px) => {
        [-0.36, 0.36].forEach((pz) => {
          const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 1.6, 18), M.mat_timber_dark);
          p.position.set(px, 0.80, pz);
          stall.add(p);
        });
      });

      [-0.52, 0.52].forEach((lx) => {
        const lan = createWashiChochin(0.18);
        lan.position.set(lx, 1.18, 0.52);
        stall.add(lan);
      });

      stall.add(counter, roof);
      enableShadows(stall, true, true);
      addContactAO(0, 0.0, 0, 1.98, 1.38, 0.90, stall);
      festivalGroup.add(stall);
    });

    const lanternAnchorAngles = [0, Math.PI * 0.25, Math.PI * 0.5, Math.PI * 0.75, Math.PI, Math.PI * 1.25, Math.PI * 1.5, Math.PI * 1.75];
    const cordRingPts = [];
    for (let k = 0; k < lanternAnchorAngles.length; k++) {
      const a = lanternAnchorAngles[k];
      const ax = festCfg.centerX + Math.cos(a) * 2.58;
      const az = festCfg.centerZ + Math.sin(a) * 2.38;
      const isSupportPost = k % 2 === 1;
      if (isSupportPost) {
        const py = getSurfaceHeightAt(ax, az);
        const lPost = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 2.86, 16), M.mat_timber_dark);
        lPost.position.set(ax, py + 1.43, az);
        lPost.castShadow = true;
        lPost.receiveShadow = true;
        festivalGroup.add(lPost);
        addContactAO(ax, py, az, 0.65, 0.65, 0.80, festivalGroup);
      }
      cordRingPts.push(new THREE.Vector3(ax, isSupportPost || k % 4 === 2 ? 2.84 : 2.66, az));
    }

    const detailedCordPts = [];
    for (let seg = 0; seg < cordRingPts.length; seg++) {
      const p0 = cordRingPts[seg];
      const p1 = cordRingPts[(seg + 1) % cordRingPts.length];
      detailedCordPts.push(p0);
      const mid = new THREE.Vector3().lerpVectors(p0, p1, 0.5);
      mid.y -= 0.16;
      detailedCordPts.push(mid);
    }
    const lanternCordCurve = new THREE.CatmullRomCurve3(detailedCordPts, true);
    const lanternCordMesh = new THREE.Mesh(
      new THREE.TubeGeometry(lanternCordCurve, 72, 0.015, 8, true),
      M.mat_metal_iron
    );
    lanternCordMesh.castShadow = true;
    festivalGroup.add(lanternCordMesh);

    const festivalLanterns = [];
    for (let l = 0; l < festCfg.lanternCount; l++) {
      const u = l / festCfg.lanternCount;
      const cordPt = lanternCordCurve.getPointAt(u);
      const lan = createWashiChochin(0.16);
      lan.position.set(cordPt.x, cordPt.y - 0.50, cordPt.z);
      festivalGroup.add(lan);
      festivalLanterns.push(lan);
    }

    const dancerVariations = [
      { heightScale: 0.92, widthScale: 0.96, hatKind: 'headband' },
      { heightScale: 1.08, widthScale: 1.03, hatKind: 'straw' },
      { heightScale: 0.88, widthScale: 0.93, hatKind: 'cap' },
      { heightScale: 1.03, widthScale: 1.05, hatKind: 'headband' },
      { heightScale: 0.96, widthScale: 0.98, hatKind: 'straw' },
      { heightScale: 1.10, widthScale: 1.02, hatKind: 'headband' }
    ];
    const dancerShirtMats = [M.mat_cloth_gold, M.mat_cloth_coral, M.mat_cloth_sky];

    const festivalDancers = [];
    for (let d = 0; d < festCfg.dancersCount; d++) {
      const dancer = createChibiPerson(
        dancerShirtMats[d % 3],
        d % 2 === 0 ? M.mat_cloth_white : M.mat_cloth_coral,
        dancerVariations[d % dancerVariations.length]
      );
      const dAO = addContactAO(festCfg.centerX, 0.045, festCfg.centerZ, 0.62, 0.62, 0.90, festivalGroup);
      dAO.material = contactAOMat.clone();
      festivalGroup.add(dancer.group);
      festivalDancers.push({ actor: dancer, ao: dAO, baseAngle: (d / festCfg.dancersCount) * Math.PI * 2 });
    }

    const confettiPieces = [];
    const confettiGeo = new THREE.RoundedBoxGeometry(0.11, 0.02, 0.08, 2, 0.008);
    const confettiMats = [M.mat_cloth_coral, M.mat_cloth_gold, M.mat_cloth_sky, M.mat_cloth_white];
    for (let c = 0; c < 48; c++) {
      const cm = new THREE.Mesh(confettiGeo, confettiMats[c % 4]);
      cm.position.set(
        festCfg.centerX + Math.cos(c * 2.1) * 2.8,
        1.2 + (c % 8) * 0.45,
        festCfg.centerZ + Math.sin(c * 1.7) * 2.6
      );
      cm.castShadow = true;
      festivalGroup.add(cm);
      confettiPieces.push(cm);
    }
    festivalGroup.visible = false;
    scene.add(festivalGroup);

    // 第4段階B：巨大扇風機グループ
    const fanCfg = BAKE.CLIMAX_CONFIG.giantFan;
    const fanBaseY = getSurfaceHeightAt(fanCfg.baseX, fanCfg.baseZ);
    const giantFanGroup = new THREE.Group();
    giantFanGroup.position.set(fanCfg.baseX, fanBaseY, fanCfg.baseZ);

    const fanBase = new THREE.Mesh(
      createSafeLathe([[0.01, 0], [1.05, 0], [1.08, 0.16], [0.82, 0.34], [0.32, 0.45], [0.01, 0.46]], 32),
      M.mat_metal_fan_body
    );
    const fanStand = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.28, 2.25, 26), M.mat_metal_chrome);
    fanStand.position.y = 1.45;

    const fanHead = new THREE.Group();
    fanHead.position.set(0, 2.65, 0);

    const cowlingGeo = createSafeLathe([
      [0.01, 0.0], [0.42, 0.06], [0.58, 0.35], [0.56, 0.82], [0.32, 1.04], [0.01, 1.08]
    ], 30);
    cowlingGeo.rotateZ(Math.PI * 0.5);
    const cowling = new THREE.Mesh(cowlingGeo, M.mat_metal_fan_body);
    cowling.position.x = 0.35;

    const guardOuter = new THREE.Mesh(new THREE.TorusGeometry(1.38, 0.055, 18, 42), M.mat_metal_chrome);
    guardOuter.rotation.y = Math.PI * 0.5;
    guardOuter.position.x = -0.26;
    const guardInner = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.035, 16, 36), M.mat_metal_chrome);
    guardInner.rotation.y = Math.PI * 0.5;
    guardInner.position.x = -0.29;

    const fanRotor = new THREE.Group();
    fanRotor.position.x = -0.22;
    const fanNose = new THREE.Mesh(new THREE.SphereGeometry(0.26, 26, 20), M.mat_cloth_coral);
    fanRotor.add(fanNose);

    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(0, 0.12);
    bladeShape.quadraticCurveTo(0.42, 0.55, 0.32, 1.18);
    bladeShape.quadraticCurveTo(0.0, 1.30, -0.24, 1.08);
    bladeShape.quadraticCurveTo(-0.22, 0.48, 0, 0.12);
    const bladeGeo = normalizeBoxUVs(
      new THREE.ExtrudeGeometry(bladeShape, {
        depth: 0.04,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.015,
        bevelSegments: 3
      }),
      1.2
    );
    for (let b = 0; b < 4; b++) {
      const bladeHolder = new THREE.Group();
      bladeHolder.rotation.x = (b * Math.PI) * 0.5;
      const blade = new THREE.Mesh(bladeGeo, M.mat_metal_chrome);
      blade.rotation.y = Math.PI * 0.5 + 0.32;
      bladeHolder.add(blade);
      fanRotor.add(bladeHolder);
    }

    fanHead.add(cowling, guardOuter, guardInner, fanRotor);
    giantFanGroup.add(fanBase, fanStand, fanHead);
    enableShadows(giantFanGroup, true, true);

    const windRings = [];
    const windRingMat = new THREE.MeshBasicMaterial({
      color: OKLCH.toHex(0.90, 0.05, 222),
      transparent: true,
      opacity: 0.45,
      depthWrite: false
    });
    for (let wr = 0; wr < 5; wr++) {
      const rg = new THREE.Mesh(new THREE.TorusGeometry(1.15 + wr * 0.25, 0.035, 14, 36), windRingMat.clone());
      rg.rotation.y = Math.PI * 0.5;
      rg.position.set(-0.8 - wr * 2.1, 2.75, 0);
      rg.userData.noShadow = true;
      giantFanGroup.add(rg);
      windRings.push(rg);
    }

    addContactAO(0, 0.0, 0, 2.45, 2.45, 1.0, giantFanGroup);
    giantFanGroup.visible = false;
    scene.add(giantFanGroup);

    // -------------------------------------------------------------------------
    // 13. InstancedMesh 群（脱プラスチック複合葉房樹木36本・自然割石90個・草束220株・花畑72株・木柵48本・雨粒320）
    // -------------------------------------------------------------------------
    const dummy = new THREE.Object3D();
    const cCol = new THREE.Color();

    function setOKLCHInstanceColor(instMesh, idx, L, C, H) {
      const clampedL = Math.max(0.28, Math.min(0.86, L));
      cCol.setHex(OKLCH.toHex(clampedL, C, H));
      instMesh.setColorAt(idx, cCol);
    }

    const broadleafList = BAKE.TREE_INSTANCES.filter((t) => t.species === 'broadleaf');
    const cypressList = BAKE.TREE_INSTANCES.filter((t) => t.species === 'cypress');
    const fruitTreeList = BAKE.TREE_INSTANCES.filter((t) => t.species === 'fruit');

    const flaredTrunkGeo = createSafeLathe([
      [0.01, 0.0], [0.34, 0.0], [0.23, 0.22], [0.17, 0.65], [0.14, 1.25], [0.11, 1.48], [0.01, 1.50]
    ], 18);
    const branchLimbGeo = new THREE.CylinderGeometry(0.055, 0.095, 0.76, 10);

    // --- 樹種A：広葉樹 20本（根張り幹＋3分岐枝＋非対称6房複合葉房、白飛び乗算禁止 max L <= 0.86） ---
    const trunkBroadInst = new THREE.InstancedMesh(flaredTrunkGeo, M.mat_timber_dark, broadleafList.length);
    const branchBroadInst = new THREE.InstancedMesh(branchLimbGeo, M.mat_timber_dark, broadleafList.length * 3);
    const crownBroadLowInst = new THREE.InstancedMesh(tuftedClumpGeo0, M.mat_foliage_canopy, broadleafList.length * 2);
    const crownBroadMidInst = new THREE.InstancedMesh(tuftedClumpGeo1, M.mat_foliage_canopy, broadleafList.length * 2);
    const crownBroadTopInst = new THREE.InstancedMesh(tuftedClumpGeo2, M.mat_foliage_canopy, broadleafList.length * 2);

    [trunkBroadInst, branchBroadInst, crownBroadLowInst, crownBroadMidInst, crownBroadTopInst].forEach((im) => {
      im.castShadow = true;
      im.receiveShadow = true;
      scene.add(im);
    });

    broadleafList.forEach((tr, i) => {
      const s = tr.scale;
      const spread = tr.crownSpread || 1.0;
      const lShift = tr.lightnessShift || 0.0;
      const hShift = tr.hueShift || 0.0;
      const baseY = getSurfaceHeightAt(tr.x, tr.z);

      dummy.position.set(tr.x, baseY, tr.z);
      dummy.rotation.set(0, tr.rotY, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunkBroadInst.setMatrixAt(i, dummy.matrix);

      // 樹冠の隙間から覗く3本の枝
      for (let b = 0; b < 3; b++) {
        const ba = tr.rotY + (b / 3) * Math.PI * 2 + 0.35;
        dummy.position.set(
          tr.x + Math.cos(ba) * 0.22 * s * spread,
          baseY + 1.28 * s,
          tr.z + Math.sin(ba) * 0.22 * s * spread
        );
        dummy.rotation.set(Math.sin(ba) * 0.45, ba, -Math.cos(ba) * 0.48);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        branchBroadInst.setMatrixAt(i * 3 + b, dummy.matrix);
      }

      // 下房2個：幹を包む深い影の房 OKLCH(0.54 + lShift, 0.10, 148 + hShift)
      const lowOffsets = [
        { a: 0.2, r: 0.34, y: 1.32, sx: 1.15, sy: 0.92, sz: 1.08 },
        { a: 3.25, r: 0.38, y: 1.38, sx: 1.08, sy: 0.88, sz: 1.04 }
      ];
      lowOffsets.forEach((lo, k) => {
        const ang = tr.rotY + lo.a;
        dummy.position.set(
          tr.x + Math.cos(ang) * lo.r * s * spread,
          baseY + lo.y * s,
          tr.z + Math.sin(ang) * lo.r * s * spread
        );
        dummy.rotation.set(0.06 * (k === 0 ? 1 : -1), ang, -0.05);
        dummy.scale.set(s * lo.sx * spread, s * lo.sy, s * lo.sz * spread);
        dummy.updateMatrix();
        crownBroadLowInst.setMatrixAt(i * 2 + k, dummy.matrix);
        setOKLCHInstanceColor(crownBroadLowInst, i * 2 + k, 0.54 + lShift, 0.10, 148 + hShift);
      });

      // 中房2個：枝先へ張り出す房 OKLCH(0.72 + lShift, 0.11, 138 + hShift)
      const midOffsets = [
        { a: 1.55, r: 0.52, y: 1.66, sx: 1.06, sy: 0.94, sz: 1.02 },
        { a: 4.55, r: 0.48, y: 1.72, sx: 1.02, sy: 0.92, sz: 0.98 }
      ];
      midOffsets.forEach((mo, k) => {
        const ang = tr.rotY + mo.a;
        dummy.position.set(
          tr.x + Math.cos(ang) * mo.r * s * spread,
          baseY + mo.y * s,
          tr.z + Math.sin(ang) * mo.r * s * spread
        );
        dummy.rotation.set(-0.08, ang + 0.9, 0.08);
        dummy.scale.set(s * mo.sx * spread, s * mo.sy, s * mo.sz * spread);
        dummy.updateMatrix();
        crownBroadMidInst.setMatrixAt(i * 2 + k, dummy.matrix);
        setOKLCHInstanceColor(crownBroadMidInst, i * 2 + k, 0.72 + lShift, 0.11, 138 + hShift);
      });

      // 頂上房2個：陽当たり若葉房 OKLCH(0.84 + lShift <= 0.86, 0.12, 128 + hShift)
      const topOffsets = [
        { a: 0.85, r: 0.20, y: 2.08, sx: 0.98, sy: 0.95, sz: 0.95 },
        { a: 3.85, r: 0.26, y: 1.96, sx: 0.88, sy: 0.86, sz: 0.88 }
      ];
      topOffsets.forEach((to, k) => {
        const ang = tr.rotY + to.a;
        dummy.position.set(
          tr.x + Math.cos(ang) * to.r * s * spread,
          baseY + to.y * s,
          tr.z + Math.sin(ang) * to.r * s * spread
        );
        dummy.rotation.set(0.04, ang + 1.8, -0.04);
        dummy.scale.set(s * to.sx * spread, s * to.sy, s * to.sz * spread);
        dummy.updateMatrix();
        crownBroadTopInst.setMatrixAt(i * 2 + k, dummy.matrix);
        setOKLCHInstanceColor(crownBroadTopInst, i * 2 + k, Math.min(0.86, 0.84 + lShift), 0.12, 128 + hShift);
      });

      addContactAO(tr.x, baseY, tr.z, 1.95 * s * spread, 1.95 * s * spread, 0.88);
    });

    // --- 樹種B：海岸糸杉 10本（縦ひだ凹凸 createFlutedCypressTierGeometry の5段重ね L = 0.52 → 0.80） ---
    const flutedCypressGeo = createFlutedCypressTierGeometry();
    const trunkCypressInst = new THREE.InstancedMesh(flaredTrunkGeo, M.mat_timber_dark, cypressList.length);
    const cypressTierInst = new THREE.InstancedMesh(flutedCypressGeo, M.mat_foliage_cypress, cypressList.length * 5);
    [trunkCypressInst, cypressTierInst].forEach((im) => {
      im.castShadow = true;
      im.receiveShadow = true;
      scene.add(im);
    });

    const cypressTiers = [
      { y: 0.62, rScale: 1.06, hScale: 0.86, L: 0.52 },
      { y: 1.08, rScale: 0.94, hScale: 0.84, L: 0.59 },
      { y: 1.52, rScale: 0.80, hScale: 0.82, L: 0.66 },
      { y: 1.94, rScale: 0.65, hScale: 0.80, L: 0.73 },
      { y: 2.34, rScale: 0.48, hScale: 0.78, L: 0.80 }
    ];
    cypressList.forEach((tr, i) => {
      const s = tr.scale;
      const spread = 0.92 + ((tr.crownSpread || 1.0) - 1.0) * 0.5;
      const lShift = (tr.lightnessShift || 0.0) * 0.8;
      const hShift = (tr.hueShift || 0.0) * 0.65;
      const baseY = getSurfaceHeightAt(tr.x, tr.z);

      dummy.position.set(tr.x, baseY, tr.z);
      dummy.rotation.set(0, tr.rotY, 0);
      dummy.scale.set(s * 0.74, s * 0.95, s * 0.74);
      dummy.updateMatrix();
      trunkCypressInst.setMatrixAt(i, dummy.matrix);

      for (let t = 0; t < 5; t++) {
        const td = cypressTiers[t];
        dummy.position.set(tr.x, baseY + td.y * s, tr.z);
        dummy.rotation.set(0.015 * ((t % 2) * 2 - 1), tr.rotY + t * 0.72, 0.012);
        dummy.scale.set(s * td.rScale * spread, s * td.hScale, s * td.rScale * spread);
        dummy.updateMatrix();
        const instIdx = i * 5 + t;
        cypressTierInst.setMatrixAt(instIdx, dummy.matrix);
        setOKLCHInstanceColor(cypressTierInst, instIdx, td.L + lShift, 0.085, 154 - t * 2 + hShift);
      }

      addContactAO(tr.x, baseY, tr.z, 1.48 * s, 1.48 * s, 0.90);
    });

    // --- 樹種C：花果樹 6本（hueShift & lightnessShift 反映の5房構成 L = 0.58 → 0.84 ＋ ツヤ果実） ---
    const trunkFruitInst = new THREE.InstancedMesh(flaredTrunkGeo, M.mat_timber_warm, fruitTreeList.length);
    const crownFruitInst = new THREE.InstancedMesh(tuftedClumpGeo1, M.mat_foliage_canopy, fruitTreeList.length * 5);
    const orchardFruitInst = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.095, 16, 12),
      M.mat_veg_carrot,
      fruitTreeList.length * 6
    );
    [trunkFruitInst, crownFruitInst, orchardFruitInst].forEach((im) => {
      im.castShadow = true;
      im.receiveShadow = true;
      scene.add(im);
    });

    const fruitClumpSpecs = [
      { a: 0.0,  r: 0.34, y: 1.18, sx: 1.02, sy: 0.84, L: 0.58 },
      { a: 2.1,  r: 0.36, y: 1.22, sx: 0.98, sy: 0.82, L: 0.63 },
      { a: 4.2,  r: 0.35, y: 1.26, sx: 0.96, sy: 0.82, L: 0.68 },
      { a: 1.05, r: 0.24, y: 1.58, sx: 0.92, sy: 0.84, L: 0.76 },
      { a: 3.6,  r: 0.14, y: 1.76, sx: 0.86, sy: 0.82, L: 0.84 }
    ];
    fruitTreeList.forEach((tr, i) => {
      const s = tr.scale;
      const spread = tr.crownSpread || 1.0;
      const lShift = tr.lightnessShift || 0.0;
      const hShift = tr.hueShift || 0.0;
      const baseY = getSurfaceHeightAt(tr.x, tr.z);

      dummy.position.set(tr.x, baseY, tr.z);
      dummy.rotation.set(0, tr.rotY, 0);
      dummy.scale.set(s * 0.84, s * 0.82, s * 0.84);
      dummy.updateMatrix();
      trunkFruitInst.setMatrixAt(i, dummy.matrix);

      for (let c = 0; c < 5; c++) {
        const cs = fruitClumpSpecs[c];
        const ang = tr.rotY + cs.a;
        dummy.position.set(
          tr.x + Math.cos(ang) * cs.r * s * spread,
          baseY + cs.y * s,
          tr.z + Math.sin(ang) * cs.r * s * spread
        );
        dummy.rotation.set(0.05, ang + c * 0.8, -0.04);
        dummy.scale.set(s * cs.sx * spread, s * cs.sy, s * cs.sx * spread);
        dummy.updateMatrix();
        const cIdx = i * 5 + c;
        crownFruitInst.setMatrixAt(cIdx, dummy.matrix);
        setOKLCHInstanceColor(crownFruitInst, cIdx, cs.L + lShift, 0.11, 134 - c * 2 + hShift);
      }

      for (let f = 0; f < 6; f++) {
        const fa = tr.rotY + (f / 6) * Math.PI * 2;
        const fr = (f % 2 === 0 ? 0.68 : 0.52) * s * spread;
        const fy = baseY + (f % 2 === 0 ? 1.20 : 1.58) * s;
        dummy.position.set(tr.x + Math.cos(fa) * fr, fy, tr.z + Math.sin(fa) * fr);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        const fIdx = i * 6 + f;
        orchardFruitInst.setMatrixAt(fIdx, dummy.matrix);
        cCol.setHex(i % 2 === 0 ? OKLCH.toHex(0.86, 0.17, 52) : OKLCH.toHex(0.76, 0.20, 24));
        orchardFruitInst.setColorAt(fIdx, cCol);
      }

      addContactAO(tr.x, baseY, tr.z, 1.60 * s * spread, 1.60 * s * spread, 0.86);
    });

    // (b) 自然割石 90個
    const stonesVarA = BAKE.STONE_INSTANCES.filter((s) => s.variant === 0);
    const stonesVarB = BAKE.STONE_INSTANCES.filter((s) => s.variant !== 0);
    const stoneInstA = new THREE.InstancedMesh(rockGeoA, M.mat_cliff_rock, stonesVarA.length);
    const stoneInstB = new THREE.InstancedMesh(rockGeoB, M.mat_stone_rim, stonesVarB.length);
    [stoneInstA, stoneInstB].forEach((im) => {
      im.castShadow = true;
      im.receiveShadow = true;
      scene.add(im);
    });

    function populateStoneBatch(list, instMesh) {
      list.forEach((st, i) => {
        const surfY = getSurfaceHeightAt(st.x, st.z);
        dummy.position.set(st.x, surfY + st.sy * 0.36, st.z);
        dummy.rotation.set(st.rotX || 0.1, st.rotY, st.rotZ || -0.08);
        dummy.scale.set(st.sx, st.sy, st.sz);
        dummy.updateMatrix();
        instMesh.setMatrixAt(i, dummy.matrix);
      });
    }
    populateStoneBatch(stonesVarA, stoneInstA);
    populateStoneBatch(stonesVarB, stoneInstB);

    // (c) 立体草束タフト 220株（頂点カラーAO付き）
    const grassTuftGeo = createGrassTuftGeometry();
    const grassInst = new THREE.InstancedMesh(grassTuftGeo, M.mat_foliage_canopy, BAKE.GRASS_INSTANCES.length);
    grassInst.castShadow = true;
    grassInst.receiveShadow = true;
    BAKE.GRASS_INSTANCES.forEach((gr, i) => {
      const surfY = getSurfaceHeightAt(gr.x, gr.z);
      dummy.position.set(gr.x, surfY - 0.01, gr.z);
      dummy.rotation.set(0.05, gr.rotY, -0.04);
      dummy.scale.set(gr.scale, gr.scale, gr.scale);
      dummy.updateMatrix();
      grassInst.setMatrixAt(i, dummy.matrix);
      setOKLCHInstanceColor(grassInst, i, 0.72 + (i % 4) * 0.035, 0.08, 130 + (i % 7) * 5);
    });
    scene.add(grassInst);

    // (d) 花畑 72株（茎に頂点カラーAO付き、花冠は5枚花弁ジオメトリ）
    const flowerBaseHeights = BAKE.FLOWER_SLOTS.map((fl) => getSurfaceHeightAt(fl.x, fl.z));
    const stemGeo = ensureVerticalVertexAO(new THREE.CylinderGeometry(0.022, 0.028, 0.28, 10), 0.58, 1.02);
    const flowerStemInst = new THREE.InstancedMesh(
      stemGeo,
      M.mat_foliage_canopy,
      BAKE.FLOWER_SLOTS.length
    );
    const petalHeadGeo = createFivePetalFlowerGeometry(0.165);
    const flowerHeadInst = new THREE.InstancedMesh(
      petalHeadGeo,
      M.mat_flower_petal,
      BAKE.FLOWER_SLOTS.length
    );
    flowerStemInst.castShadow = true;
    flowerHeadInst.castShadow = true;
    flowerHeadInst.receiveShadow = true;
    BAKE.FLOWER_SLOTS.forEach((fl, i) => {
      dummy.position.set(fl.x, -5, fl.z);
      dummy.scale.setScalar(0.001);
      dummy.updateMatrix();
      flowerStemInst.setMatrixAt(i, dummy.matrix);
      flowerHeadInst.setMatrixAt(i, dummy.matrix);
      setOKLCHInstanceColor(flowerStemInst, i, 0.70, 0.09, 138);
      cCol.setHex(OKLCH.toHex(fl.colorOKLCH.l, fl.colorOKLCH.c, fl.colorOKLCH.h));
      flowerHeadInst.setColorAt(i, cCol);
    });
    scene.add(flowerStemInst, flowerHeadInst);

    // (e) 木柵ポスト 48本 ＋ 上下2段の横桟レール連結
    const fencePostGeo = createSafeLathe([
      [0.01, 0.0], [0.078, 0.0], [0.070, 0.60], [0.082, 0.64], [0.048, 0.70], [0.01, 0.71]
    ], 16);
    const fencePostInst = new THREE.InstancedMesh(
      fencePostGeo,
      M.mat_timber_warm,
      BAKE.FENCE_POSTS.length
    );
    fencePostInst.castShadow = true;
    fencePostInst.receiveShadow = true;

    const postWorldPositions = BAKE.FENCE_POSTS.map((fp, i) => {
      const py = getSurfaceHeightAt(fp.x, fp.z);
      dummy.position.set(fp.x, py - 0.02, fp.z);
      dummy.rotation.set(0, fp.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      fencePostInst.setMatrixAt(i, dummy.matrix);
      addContactAO(fp.x, py, fp.z, 0.34, 0.34, 0.65);
      return new THREE.Vector3(fp.x, py, fp.z);
    });
    scene.add(fencePostInst);

    const railUnitGeo = new THREE.RoundedBoxGeometry(1.0, 0.068, 0.046, 2, 0.014);
    const fenceRailInst = new THREE.InstancedMesh(
      railUnitGeo,
      M.mat_timber_warm,
      BAKE.FENCE_RAILS.length * 2
    );
    fenceRailInst.castShadow = true;
    fenceRailInst.receiveShadow = true;

    const railXAxis = new THREE.Vector3(1, 0, 0);
    const railDir = new THREE.Vector3();
    const railQuat = new THREE.Quaternion();

    BAKE.FENCE_RAILS.forEach((seg, sIdx) => {
      const pA = postWorldPositions[seg.a];
      const pB = postWorldPositions[seg.b];
      railDir.subVectors(pB, pA);
      const spanLen = railDir.length();
      railDir.normalize();
      railQuat.setFromUnitVectors(railXAxis, railDir);

      [0.24, 0.48].forEach((railH, tierIdx) => {
        dummy.position.set(
          (pA.x + pB.x) * 0.5,
          (pA.y + pB.y) * 0.5 + railH,
          (pA.z + pB.z) * 0.5
        );
        dummy.quaternion.copy(railQuat);
        dummy.scale.set(spanLen + 0.05, 1, 1);
        dummy.updateMatrix();
        fenceRailInst.setMatrixAt(sIdx * 2 + tierIdx, dummy.matrix);
      });
    });
    dummy.rotation.set(0, 0, 0);
    scene.add(fenceRailInst);

    // (f) 立体雨粒 320粒
    const MAX_RAINDROPS = 320;
    const teardropGeo = createSafeLathe([
      [0.005, -0.14], [0.042, -0.09], [0.046, -0.03], [0.024, 0.06], [0.005, 0.16]
    ], 18);
    const raindropInst = new THREE.InstancedMesh(teardropGeo, M.mat_raindrop_3d, MAX_RAINDROPS);
    const raindropParticles = [];
    for (let i = 0; i < MAX_RAINDROPS; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random());
      raindropParticles.push({
        normR: r,
        angle: a,
        yFrac: Math.random(),
        speedJitter: 0.85 + Math.random() * 0.32
      });
      dummy.position.set(0, -20, 0);
      dummy.scale.setScalar(0.001);
      dummy.updateMatrix();
      raindropInst.setMatrixAt(i, dummy.matrix);
    }
    scene.add(raindropInst);

    // -------------------------------------------------------------------------
    // 14. 主役の「あめふり雲」：19パフごとの雲ボリューム3D座標 & パフ間くぼみAO焼き込み
    // -------------------------------------------------------------------------
    const cloudGroup = new THREE.Group();
    cloudGroup.position.set(-7.6, BAKE.SEA_CONFIG.cloudCruiseY, 0.4);
    scene.add(cloudGroup);

    const cloudBodyGroup = new THREE.Group();
    cloudGroup.add(cloudBodyGroup);

    const baseCloudPuffTemplates = [
      createOrganicLumpGeometry(1.0, 30, 22, 0.058, 0.4),
      createOrganicLumpGeometry(1.0, 30, 22, 0.058, 2.1),
      createOrganicLumpGeometry(1.0, 30, 22, 0.058, 4.0)
    ];

    const puffSpecs = [
      // 下層：雲底ベース（7パフ）
      { tier: 'base', x: 0.02, y: -0.16, z: 0.04, rx: 0.78, ry: 0.36, rz: 0.72 },
      { tier: 'base', x: -0.66, y: -0.15, z: 0.08, rx: 0.64, ry: 0.35, rz: 0.58 },
      { tier: 'base', x: 0.68, y: -0.14, z: 0.06, rx: 0.62, ry: 0.36, rz: 0.56 },
      { tier: 'base', x: -0.36, y: -0.16, z: 0.42, rx: 0.54, ry: 0.34, rz: 0.48 },
      { tier: 'base', x: 0.34, y: -0.15, z: 0.40, rx: 0.52, ry: 0.34, rz: 0.46 },
      { tier: 'base', x: -0.34, y: -0.15, z: -0.44, rx: 0.58, ry: 0.36, rz: 0.50 },
      { tier: 'base', x: 0.38, y: -0.14, z: -0.40, rx: 0.56, ry: 0.35, rz: 0.48 },

      // 中層：張り出しボディ＆サイドローブ（7パフ）
      { tier: 'mid', x: 0.00, y: 0.12, z: 0.24, rx: 0.74, ry: 0.56, rz: 0.64 },
      { tier: 'mid', x: -0.76, y: 0.06, z: 0.04, rx: 0.58, ry: 0.48, rz: 0.54 },
      { tier: 'mid', x: 0.74, y: 0.10, z: 0.12, rx: 0.56, ry: 0.50, rz: 0.52 },
      { tier: 'mid', x: -0.48, y: 0.22, z: -0.26, rx: 0.60, ry: 0.52, rz: 0.54 },
      { tier: 'mid', x: 0.46, y: 0.18, z: -0.30, rx: 0.58, ry: 0.50, rz: 0.52 },
      { tier: 'mid', x: -0.98, y: -0.02, z: -0.06, rx: 0.44, ry: 0.38, rz: 0.42 },
      { tier: 'mid', x: 0.92, y: 0.02, z: -0.08, rx: 0.42, ry: 0.38, rz: 0.42 },

      // 上層：カリフラワートップ（5パフ）
      { tier: 'crown', x: -0.16, y: 0.56, z: -0.04, rx: 0.58, ry: 0.56, rz: 0.56 },
      { tier: 'crown', x: 0.34, y: 0.44, z: -0.10, rx: 0.48, ry: 0.46, rz: 0.48 },
      { tier: 'crown', x: -0.50, y: 0.36, z: 0.18, rx: 0.40, ry: 0.38, rz: 0.38 },
      { tier: 'crown', x: 0.44, y: 0.34, z: 0.20, rx: 0.38, ry: 0.35, rz: 0.36 },
      { tier: 'crown', x: 0.06, y: 0.46, z: -0.34, rx: 0.43, ry: 0.41, rz: 0.41 }
    ];

    const cloudPuffs = puffSpecs.map((ps, idx) => {
      const mat =
        ps.tier === 'crown'
          ? M.mat_cloud_crown
          : ps.tier === 'mid'
          ? M.mat_cloud_mid
          : M.mat_cloud_base;

      const rotY = (idx * 0.85) % (Math.PI * 2);
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);

      const puffGeo = baseCloudPuffTemplates[idx % 3].clone();
      const pos = puffGeo.attributes.position;
      const volPosArr = new Float32Array(pos.count * 3);
      const creviceArr = new Float32Array(pos.count);

      for (let v = 0; v < pos.count; v++) {
        // パフ自身の回転・スケール・位置を適用した雲ローカル座標
        const lx = pos.getX(v);
        const ly = pos.getY(v);
        const lz = pos.getZ(v);
        const sx = lx * ps.rx;
        const sy = ly * ps.ry;
        const sz = lz * ps.rz;
        const cx = ps.x + sx * cosR + sz * sinR;
        const cy = ps.y + sy;
        const cz = ps.z - sx * sinR + sz * cosR;

        // 雲全体中心 (0, 0.12, 0) からの3D位置ベクトル
        volPosArr[v * 3] = cx;
        volPosArr[v * 3 + 1] = cy - 0.12;
        volPosArr[v * 3 + 2] = cz;

        // 隣接18パフ楕円体への接近・食い込み度から谷間くぼみAO (0.68〜1.00) を事前計算
        let occSum = 0.0;
        for (let j = 0; j < puffSpecs.length; j++) {
          if (j === idx) continue;
          const nb = puffSpecs[j];
          const nd = Math.hypot((cx - nb.x) / nb.rx, (cy - nb.y) / nb.ry, (cz - nb.z) / nb.rz);
          if (nd < 1.26) {
            const pen = (1.26 - nd) / 0.42;
            occSum += Math.min(1.0, pen * pen) * 0.16;
          }
        }
        creviceArr[v] = Math.max(0.68, Math.min(1.0, 1.0 - occSum));
      }

      puffGeo.setAttribute('aCloudVolPos', new THREE.BufferAttribute(volPosArr, 3));
      puffGeo.setAttribute('aCreviceAO', new THREE.BufferAttribute(creviceArr, 1));

      const m = new THREE.Mesh(puffGeo, mat);
      m.position.set(ps.x, ps.y, ps.z);
      m.scale.set(ps.rx, ps.ry, ps.rz);
      m.rotation.y = rotY;
      m.castShadow = true;
      m.receiveShadow = true;
      cloudBodyGroup.add(m);
      return { mesh: m, base: ps };
    });

    const cloudFace = new THREE.Group();
    cloudFace.position.set(0, 0.08, 0.88);
    cloudFace.rotation.x = -0.22;

    const cEyeL = new THREE.Mesh(new THREE.SphereGeometry(0.086, 24, 18), M.mat_eye_dark);
    cEyeL.position.set(-0.26, 0.10, 0.055);
    const cEyeR = cEyeL.clone();
    cEyeR.position.x = 0.26;

    [-0.23, 0.29].forEach((hx) => {
      const hi = new THREE.Mesh(new THREE.SphereGeometry(0.028, 14, 12), M.mat_cloth_white);
      hi.position.set(hx, 0.132, 0.125);
      cloudFace.add(hi);
    });

    const cCheekL = new THREE.Mesh(new THREE.SphereGeometry(0.115, 22, 16), M.mat_cloud_cheek);
    cCheekL.position.set(-0.43, -0.02, 0.02);
    cCheekL.scale.set(1.22, 0.82, 0.72);
    const cCheekR = cCheekL.clone();
    cCheekR.position.x = 0.43;

    const cSmile = new THREE.Mesh(new THREE.TorusGeometry(0.108, 0.027, 14, 24, Math.PI), M.mat_eye_dark);
    cSmile.rotation.z = Math.PI;
    cSmile.position.set(0, -0.01, 0.065);

    const crownBoltShape = new THREE.Shape();
    crownBoltShape.moveTo(0.0, 0.44);
    crownBoltShape.lineTo(-0.16, 0.14);
    crownBoltShape.lineTo(-0.02, 0.14);
    crownBoltShape.lineTo(-0.10, -0.16);
    crownBoltShape.lineTo(0.18, 0.18);
    crownBoltShape.lineTo(0.03, 0.18);
    crownBoltShape.closePath();
    const crownBoltGeo = normalizeBoxUVs(
      new THREE.ExtrudeGeometry(crownBoltShape, {
        depth: 0.07,
        bevelEnabled: true,
        bevelThickness: 0.02,
        bevelSize: 0.02,
        bevelSegments: 3
      }),
      2.0
    );
    const thunderCrown = new THREE.Mesh(crownBoltGeo, M.mat_lantern_glass);
    thunderCrown.position.set(-0.10, 1.06, -0.04);
    thunderCrown.castShadow = true;
    thunderCrown.visible = false;

    cloudFace.add(cEyeL, cEyeR, cCheekL, cCheekR, cSmile);
    cloudBodyGroup.add(cloudFace, thunderCrown);

    const thunderLight = new THREE.PointLight(0xffdf6b, 0.0, 14.0, 2);
    cloudGroup.add(thunderLight);

    const cloudGroundShadow = addContactAO(-7.6, -0.09, 0.4, 3.2, 2.8, 1.0);
    cloudGroundShadow.material = contactAOMat.clone();
    cloudGroundShadow.material.opacity = 0.50;

    const rainTargetMat = new THREE.MeshBasicMaterial({
      map: texLib.rainTargetRingTex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    const rainTargetRing = new THREE.Mesh(aoPlaneGeo, rainTargetMat);
    rainTargetRing.userData.noShadow = true;
    rainTargetRing.position.set(-7.6, -0.066, 0.4);
    rainTargetRing.scale.set(3.4, 1, 3.4);
    rainTargetRing.renderOrder = 2;
    scene.add(rainTargetRing);

    const absorbDrops = [];
    for (let i = 0; i < 18; i++) {
      const dm = new THREE.Mesh(teardropGeo, M.mat_raindrop_3d);
      dm.visible = false;
      dm.scale.setScalar(2.1);
      scene.add(dm);
      absorbDrops.push({ mesh: dm, active: false, t: i / 18, startX: 0, startZ: 0 });
    }

    const lightningGroup = new THREE.Group();
    scene.add(lightningGroup);

    return {
      scene: scene,
      skyUniforms: skyUniforms,
      sunLight: sunLight,
      hemiLight: hemiLight,
      fillLight: fillLight,
      getSurfaceHeightAt: getSurfaceHeightAt,
      seaMesh: seaMesh,
      shoreFoamBands: shoreFoamBands,
      skerryFoamRings: skerryFoamRings,
      navigationBuoys: navigationBuoys,
      distantBoatGroup: distantBoatGroup,
      seaHintRings: seaHintRings,
      boatGroup: boatGroup,
      distantCloudActors: distantCloudActors,
      fgKelpBlades: fgKelpBlades,
      seagullActors: seagullActors,
      farmSoilBase: farmSoilBase,
      vegetableActors: vegetableActors,
      windmillRotor: wmRotor,
      pondWaterMesh: pondWaterMesh,
      lilyPadActors: lilyPadActors,
      frogActors: frogActors,
      garmentActors: garmentActors,
      buntingFlags: buntingFlags,
      sportsActors: sportsActors,
      windowActors: windowActors,
      safeTargetActors: safeTargetActors,
      puddleActors: puddleActors,
      splashRipples: splashRipples,
      rainbowGroup: rainbowGroup,
      rainbowMats: rainbowMats,
      festivalGroup: festivalGroup,
      festivalLanterns: festivalLanterns,
      festivalDancers: festivalDancers,
      confettiPieces: confettiPieces,
      giantFanGroup: giantFanGroup,
      fanRotor: fanRotor,
      fanHead: fanHead,
      windRings: windRings,
      flowerStemInst: flowerStemInst,
      flowerHeadInst: flowerHeadInst,
      flowerBaseHeights: flowerBaseHeights,
      raindropInst: raindropInst,
      raindropParticles: raindropParticles,
      cloudGroup: cloudGroup,
      cloudBodyGroup: cloudBodyGroup,
      cloudPuffs: cloudPuffs,
      cloudFace: cloudFace,
      cEyeL: cEyeL,
      cEyeR: cEyeR,
      cCheekL: cCheekL,
      cCheekR: cCheekR,
      cSmile: cSmile,
      thunderCrown: thunderCrown,
      thunderLight: thunderLight,
      cloudGroundShadow: cloudGroundShadow,
      rainTargetRing: rainTargetRing,
      absorbDrops: absorbDrops,
      lightningGroup: lightningGroup
    };
  }

  Amefuri.buildWorldScene = buildWorldScene;
})(typeof window !== 'undefined' ? window : globalThis);
