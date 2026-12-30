/* global THREE, CaveTextures */
/**
 * js/world.js
 * v3 Visual Overhaul — Natural Creased-Normal Matte Cavern, Route-Aligned Stepping Stones,
 * Open-Arm Lantern Rig with Bounce Rim, Unified Bioluminescent Ishidoro & Midground Spatial Depth
 * - Preserves 100% of game mechanics, coordinates, hitboxes, `getFloorHeight(x, z)` and FSM invariants:
 *   3 Stages, 18 Cracks, 12 4-Color Gems, 6 Shadow Creatures, 19 Resonance/Altar Crystals,
 *   1 Wooden Raft + 6 Companion Seats, and 6 Movable Route Gimmicks.
 * - Eliminates every synthetic / metallic / scattered / ungrounded artifact:
 *   * `IcosahedronGeometry(1, 3)` (1,280 tris) rock prototypes with 42-deg creased smooth/sharp normals,
 *     baked root/cavity vertex-color AO, and warm ochre/brown/moss-gray natural sedimentary rock tints
 *   * 300 irregular beveled flagstones laid strictly along walkable routes & landmark spurs in a
 *     rhythmic staggered river-stepping layout (main tread + companion stone + threshold slabs, tangent-aligned)
 *   * Open right-hand lantern hold pose + dedicated short-range right-shoulder lantern bounce light +
 *     self-shadow acne suppression so the protagonist's wardrobe & glass jar read clearly in 3/4 view
 *   * Structural vertex-color AO on all 14 carved Ishidoro stone lanterns, unified Genji-firefly
 *     yellow-green embers (no whiteout clipping, no terrain-slicing floorGlow disc), and terrain-conformed AO
 *   * 7-light midground guide pool (3 firefly cluster lights + 4 forward waypoint lights), 220 ceiling
 *     glowworm constellations, stage portal arch buttresses, organic crooked/knotted logs, and 3-variant
 *     clustered night-mushrooms
 */
(function (global) {
  'use strict';

  const GEM_TYPES = [
    { key: 'amber', matKey: 'gemAmber', hue: 82 },
    { key: 'emerald', matKey: 'gemEmerald', hue: 148 },
    { key: 'sapphire', matKey: 'gemSapphire', hue: 246 },
    { key: 'rose', matKey: 'gemRose', hue: 348 }
  ];

  // Deterministic pseudo-random helper for repeatable procedural masonry & rock layout
  function seededHash(n) {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return s - Math.floor(s);
  }

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  function smoothstepLocal(e0, e1, v) {
    const t = clamp01((v - e0) / (e1 - e0));
    return t * t * (3 - 2 * t);
  }

  // Exact Terrain Elevation Function shared across floor mesh, props, flagstones, puddles, explorer & companions
  function getFloorHeight(x, z) {
    let y = 0.0;
    const absX = Math.abs(x);
    if (absX > 6.8) {
      y += Math.pow(absX - 6.8, 1.45) * 0.42;
    }
    // Stage 1 crossing trench (Z = -18.5 .. -24.0): central chasm bridged by Stone Bridge; right side (x >= 2.1) is solid sneak tunnel
    if (z < -18.5 && z > -24.0 && x < 2.1) {
      const tz = Math.sin(((z + 18.5) / -5.5) * Math.PI);
      y -= tz * 2.2;
    }
    // Stage 2 Subterranean Lake Basin (Z = -27.2 .. -65.5)
    if (z < -27.2 && z > -65.5) {
      const lakeDepth = Math.min(1, Math.min((-27.2 - z) * 0.45, (z + 65.5) * 0.45));
      if (absX < 7.5) {
        y -= lakeDepth * 1.65;
      }
    }
    // Stage 3 Altar Chasm (Z = -86.5 .. -95.2)
    if (z < -86.5 && z > -95.2 && absX < 6.5) {
      const cz = Math.sin(((z + 86.5) / -8.7) * Math.PI);
      y -= cz * 3.2;
    }
    // Natural cave floor micro-undulation
    y += Math.sin(x * 0.8 + z * 0.45) * 0.042 + Math.cos(x * 1.65 - z * 1.05) * 0.015;
    return y;
  }

  // Helper: Bake vertical + downward-facing vertex-color AO onto any BufferGeometry used with vertexColors:true
  function bakeHeightVertexAO(geo, yMin, yMax, aoBottom = 0.46, aoTop = 1.0, downShadowWeight = 0.18) {
    if (!geo.attributes.normal) {
      geo.computeVertexNormals();
    }
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    const cols = new Float32Array(pos.count * 3);
    const span = Math.max(0.001, yMax - yMin);

    for (let i = 0; i < pos.count; i++) {
      const py = pos.getY(i);
      const ny = norm ? norm.getY(i) : 0.5;
      const hFrac = smoothstepLocal(0.0, 1.0, (py - yMin) / span);
      let ao = aoBottom + (aoTop - aoBottom) * hFrac;
      if (ny < 0.0) {
        ao *= (1.0 + ny * downShadowWeight);
      }
      ao = Math.max(0.28, Math.min(1.0, ao));
      cols[i * 3] = ao;
      cols[i * 3 + 1] = ao * 0.99;
      cols[i * 3 + 2] = ao * 0.96;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return geo;
  }

  // Helper: LatheGeometry enforcing r >= 0.005 at poles and bottom -> outer -> top (+Y normal) winding
  function createLatheFromBottomToTop(profilePairs, segments) {
    const pts = profilePairs.map((p) => new THREE.Vector2(Math.max(0.005, p[0]), p[1]));
    const geo = new THREE.LatheGeometry(pts, segments || 32);
    geo.computeVertexNormals();
    return geo;
  }

  // Helper: Apply clean box-projected UVs without overwriting custom creased normals when preserveNormals = true
  function applyBoxProjectedUVs(geo, scaleU = 0.45, scaleV = 0.45, preserveNormals = false) {
    if (!preserveNormals || !geo.attributes.normal) {
      geo.computeVertexNormals();
    }
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      const nx = Math.abs(norm.getX(i));
      const ny = Math.abs(norm.getY(i));
      const nz = Math.abs(norm.getZ(i));
      let u, v;
      if (ny >= nx && ny >= nz) {
        u = px * scaleU;
        v = pz * scaleV;
      } else if (nx >= ny && nx >= nz) {
        u = pz * scaleU;
        v = py * scaleV;
      } else {
        u = px * scaleU;
        v = py * scaleV;
      }
      uvs[i * 2] = u;
      uvs[i * 2 + 1] = v;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    return geo;
  }

  /**
   * Sculpted Fracture-Sliced Rock Prototype (v3):
   * - High-density `IcosahedronGeometry(1.0, 3)` (1,280 triangles)
   * - 42-deg Creased Vertex Normals: smooth continuous shading across broad strata faces,
   *   crisp hard edges only along sharp fracture joints (> 42 deg) — zero aluminum-foil micro-facets!
   * - Baked root-skirt & joint-cavity Vertex-Color AO (`color` attribute)
   */
  function createSculptedRockPrototype(variantIdx) {
    const baseGeo = new THREE.IcosahedronGeometry(1.0, 3);
    const geo = baseGeo.index ? baseGeo.toNonIndexed() : baseGeo;
    const pos = geo.attributes.position;
    const vCount = pos.count;

    const planes = [];
    for (let k = 0; k < 7; k++) {
      const s = variantIdx * 31.7 + k * 13.9;
      const theta = seededHash(s) * Math.PI * 2;
      const phi = (seededHash(s + 3.1) - 0.5) * Math.PI * 0.88;
      const nx = Math.cos(phi) * Math.cos(theta);
      const ny = Math.sin(phi) * (variantIdx === 1 ? 1.35 : 0.95);
      const nz = Math.cos(phi) * Math.sin(theta);
      const len = Math.hypot(nx, ny, nz) || 1;
      planes.push({
        nx: nx / len,
        ny: ny / len,
        nz: nz / len,
        dist: 0.60 + seededHash(s + 7.4) * 0.26
      });
    }

    const colors = new Float32Array(vCount * 3);

    for (let i = 0; i < vCount; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);

      if (variantIdx === 0) {
        x *= 0.92 + 0.14 * y;
        z *= 1.06;
      } else if (variantIdx === 1) {
        x *= 1.18 + 0.22 * Math.max(0, y);
        y *= 0.78;
        z *= 1.08;
      } else if (variantIdx === 2) {
        x *= 1.12;
        y *= 0.74;
        z *= 0.95;
      } else {
        x *= 1.24;
        y *= 0.82;
        z *= 0.88;
      }

      for (let p = 0; p < planes.length; p++) {
        const pl = planes[p];
        const dot = x * pl.nx + y * pl.ny + z * pl.nz;
        if (dot > pl.dist) {
          const excess = (dot - pl.dist) * 0.78;
          x -= pl.nx * excess;
          y -= pl.ny * excess;
          z -= pl.nz * excess;
        }
      }

      const strata = Math.sin(y * 5.0 + x * 1.35 + variantIdx * 1.7) * 0.056;
      const ridge = (1.0 - Math.abs(Math.sin(x * 3.6 - z * 3.1 + variantIdx))) * 0.072;
      const chip = Math.cos(x * 6.5 + y * 5.8 - z * 5.2) * 0.022;
      const disp = 1.0 + strata + ridge + chip;

      const fx = x * disp;
      const fy = y * disp;
      const fz = z * disp;
      pos.setXYZ(i, fx, fy, fz);

      // Root skirt darkening + recessed cleavage/joint cavity AO
      const baseAO = smoothstepLocal(-0.85, -0.15, fy) * 0.48 + 0.52;
      const cavityAO = clamp01(0.55 + (disp - 0.94) * 2.4);
      const ao = Math.max(0.36, Math.min(1.0, baseAO * cavityAO));
      colors[i * 3] = ao;
      colors[i * 3 + 1] = ao * 0.985;
      colors[i * 3 + 2] = ao * 0.955;
    }

    // Compute 42-deg Creased Vertex Normals across shared spatial vertices
    const triCount = (vCount / 3) | 0;
    const fnX = new Float32Array(triCount);
    const fnY = new Float32Array(triCount);
    const fnZ = new Float32Array(triCount);
    const buckets = new Map();

    for (let t = 0; t < triCount; t++) {
      const i0 = t * 3;
      const i1 = i0 + 1;
      const i2 = i0 + 2;

      const x0 = pos.getX(i0), y0 = pos.getY(i0), z0 = pos.getZ(i0);
      const x1 = pos.getX(i1), y1 = pos.getY(i1), z1 = pos.getZ(i1);
      const x2 = pos.getX(i2), y2 = pos.getY(i2), z2 = pos.getZ(i2);

      const e1x = x1 - x0, e1y = y1 - y0, e1z = z1 - z0;
      const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0;
      let cx = e1y * e2z - e1z * e2y;
      let cy = e1z * e2x - e1x * e2z;
      let cz = e1x * e2y - e1y * e2x;
      const len = Math.hypot(cx, cy, cz) || 1.0;
      fnX[t] = cx / len;
      fnY[t] = cy / len;
      fnZ[t] = cz / len;

      for (let c = 0; c < 3; c++) {
        const vi = i0 + c;
        const key =
          Math.round(pos.getX(vi) * 10000) + ',' +
          Math.round(pos.getY(vi) * 10000) + ',' +
          Math.round(pos.getZ(vi) * 10000);
        let list = buckets.get(key);
        if (!list) {
          list = [];
          buckets.set(key, list);
        }
        list.push(vi);
      }
    }

    const cosCrease = Math.cos((42.0 * Math.PI) / 180.0);
    const creasedNormals = new Float32Array(vCount * 3);

    buckets.forEach((list) => {
      const n = list.length;
      for (let a = 0; a < n; a++) {
        const vi = list[a];
        const ti = (vi / 3) | 0;
        const nx0 = fnX[ti], ny0 = fnY[ti], nz0 = fnZ[ti];
        let sx = nx0, sy = ny0, sz = nz0;

        for (let b = 0; b < n; b++) {
          if (a === b) continue;
          const tj = (list[b] / 3) | 0;
          const dot = nx0 * fnX[tj] + ny0 * fnY[tj] + nz0 * fnZ[tj];
          if (dot >= cosCrease) {
            sx += fnX[tj];
            sy += fnY[tj];
            sz += fnZ[tj];
          }
        }
        const sLen = Math.hypot(sx, sy, sz) || 1.0;
        creasedNormals[vi * 3] = sx / sLen;
        creasedNormals[vi * 3 + 1] = sy / sLen;
        creasedNormals[vi * 3 + 2] = sz / sLen;
      }
    });

    geo.setAttribute('normal', new THREE.BufferAttribute(creasedNormals, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return applyBoxProjectedUVs(geo, 0.36, 0.36, true);
  }

  // Helper: Organic Crooked, Knotted & End-Chamfered Natural Log Geometry
  // Replaces raw CylinderGeometry + floating CircleGeometry discs on raft, mooring posts, oar & 3-log boom!
  function createOrganicLogGeometry(radius, length, seed) {
    const radialSegs = 24;
    const heightSegs = 18;
    const geo = new THREE.CylinderGeometry(radius * 0.96, radius * 1.04, length, radialSegs, heightSegs, false);
    const pos = geo.attributes.position;

    const knot1U = 0.28 + seededHash(seed * 3.1) * 0.18;
    const knot1Ang = seededHash(seed * 7.3) * Math.PI * 2;
    const knot2U = 0.64 + seededHash(seed * 11.7) * 0.18;
    const knot2Ang = knot1Ang + 2.2 + seededHash(seed * 5.9);
    const bowAmpX = (0.022 + seededHash(seed * 13.1) * 0.018) * (seededHash(seed + 2.0) > 0.5 ? 1 : -1);
    const bowAmpZ = (0.016 + seededHash(seed * 17.3) * 0.014) * (seededHash(seed + 4.0) > 0.5 ? 1 : -1);

    for (let i = 0; i < pos.count; i++) {
      let vx = pos.getX(i);
      let vy = pos.getY(i);
      let vz = pos.getZ(i);

      const u = clamp01(vy / Math.max(0.01, length) + 0.5);
      const r = Math.hypot(vx, vz);
      const ang = Math.atan2(vz, vx);

      const bowX = Math.sin(u * Math.PI) * bowAmpX;
      const bowZ = Math.sin(u * Math.PI * 1.2 + 0.4) * bowAmpZ;

      if (r > radius * 0.08) {
        // Bark longitudinal furrow ridges + branch knot swells + hand-hewn chamfered end bevel
        const barkFurrow = 1.0 + 0.042 * Math.sin(ang * 9.0 + u * 3.2 + seed) + 0.024 * Math.cos(ang * 15.0 - u * 4.5);
        const dAng1 = Math.atan2(Math.sin(ang - knot1Ang), Math.cos(ang - knot1Ang));
        const dAng2 = Math.atan2(Math.sin(ang - knot2Ang), Math.cos(ang - knot2Ang));
        const knot1 = 0.085 * Math.exp(-((u - knot1U) * (u - knot1U) * 95.0 + dAng1 * dAng1 * 3.8));
        const knot2 = 0.068 * Math.exp(-((u - knot2U) * (u - knot2U) * 110.0 + dAng2 * dAng2 * 4.2));
        const endDist = Math.min(u, 1.0 - u);
        const chamfer = 0.87 + 0.13 * smoothstepLocal(0.0, 0.065, endDist);
        const scaleR = (barkFurrow + knot1 + knot2) * chamfer;
        vx *= scaleR;
        vz *= scaleR;
      } else {
        // Slight natural unevenness on end-grain pith center
        vy += (u > 0.5 ? -1 : 1) * radius * 0.02;
      }

      pos.setXYZ(i, vx + bowX, vy, vz + bowZ);
    }

    geo.computeVertexNormals();
    return geo;
  }

  // Helper: Irregular Beveled Polygonal Flagstone Slab (5..7 sides, chiseled uneven top & angled bevel sides)
  function createIrregularFlagstoneGeometry(sides, seedOffset) {
    const shape = new THREE.Shape();
    for (let i = 0; i < sides; i++) {
      const baseAng = (i / sides) * Math.PI * 2;
      const jitterAng = (seededHash(seedOffset + i * 5.3) - 0.5) * (0.36 / sides) * Math.PI * 2;
      const ang = baseAng + jitterAng;
      const rad = 0.42 + seededHash(seedOffset + i * 11.7 + 2.1) * 0.14;
      const px = Math.cos(ang) * rad;
      const py = Math.sin(ang) * rad;
      if (i === 0) shape.moveTo(px, py);
      else shape.lineTo(px, py);
    }
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.055,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.038,
      bevelThickness: 0.028
    });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, -0.083, 0);

    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      if (vy > -0.03) {
        const undul = Math.sin(vx * 7.5 + seedOffset) * 0.005 + Math.cos(vz * 6.8 - seedOffset) * 0.005;
        pos.setY(i, vy + undul);
      }
    }
    return applyBoxProjectedUVs(geo, 0.95, 0.95);
  }

  // Helper: Wet Fluted Stalactite / Stalagmite Cluster Geometry
  function createDripstoneClusterGeometry(isHanging, variant) {
    const subGeos = [];
    const specs = [
      { ox: 0.0, oz: 0.0, r: 0.24, len: 1.45 + variant * 0.22 },
      { ox: 0.15, oz: 0.09, r: 0.13, len: 0.82 + (variant % 2) * 0.24 },
      { ox: -0.13, oz: -0.10, r: 0.11, len: 0.64 + ((variant + 1) % 2) * 0.18 }
    ];

    for (let s = 0; s < specs.length; s++) {
      const sp = specs[s];
      const segR = 24;
      const segH = 14;
      const g = new THREE.CylinderGeometry(
        isHanging ? sp.r : 0.016,
        isHanging ? 0.014 : sp.r * 1.18,
        sp.len,
        segR,
        segH
      );
      g.translate(0, isHanging ? -sp.len * 0.5 : sp.len * 0.5, 0);

      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        let vx = pos.getX(i);
        let vy = pos.getY(i);
        let vz = pos.getZ(i);
        const t = Math.abs(vy) / sp.len;
        const ang = Math.atan2(vz, vx);
        const flutes = 1.0 + 0.13 * Math.sin(ang * (7 + s * 2) + t * 2.5) * (1.0 - t * 0.55);
        const bulge = 1.0 + 0.09 * Math.sin(t * Math.PI * 5.0) * (1.0 - t * 0.4);
        const tipBead = t > 0.90 ? (1.0 + (t - 0.90) * 4.5) : 1.0;
        const bend = Math.sin(t * Math.PI) * 0.03 * (variant - 1);
        vx = vx * flutes * bulge * tipBead + sp.ox * (1.0 - t * 0.35) + bend;
        vz = vz * flutes * bulge * tipBead + sp.oz * (1.0 - t * 0.35);
        pos.setXYZ(i, vx, vy, vz);
      }
      g.computeVertexNormals();
      subGeos.push(g);
    }
    return mergeSimpleBufferGeometries(subGeos);
  }

  // Lightweight BufferGeometry merger for r128 core
  function mergeSimpleBufferGeometries(geos) {
    const nonIdx = geos.map((g) => (g.index ? g.toNonIndexed() : g));
    let totalVerts = 0;
    for (let i = 0; i < nonIdx.length; i++) {
      if (!nonIdx[i].attributes.normal) {
        nonIdx[i].computeVertexNormals();
      }
      totalVerts += nonIdx[i].attributes.position.count;
    }
    const posArr = new Float32Array(totalVerts * 3);
    const normArr = new Float32Array(totalVerts * 3);
    const uvArr = new Float32Array(totalVerts * 2);

    let vOffset = 0;
    for (let i = 0; i < nonIdx.length; i++) {
      const g = nonIdx[i];
      const p = g.attributes.position.array;
      const n = g.attributes.normal.array;
      const u = g.attributes.uv ? g.attributes.uv.array : null;
      posArr.set(p, vOffset * 3);
      normArr.set(n, vOffset * 3);
      if (u) {
        uvArr.set(u, vOffset * 2);
      }
      vOffset += g.attributes.position.count;
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    return merged;
  }

  // Helper: 3 Asymmetric Clustered Bioluminescent Night-Mushroom Geometries (Parent + Leaning Sibling + Young Sprout)
  function createClusteredNightMushroomGeometries() {
    const variantSpecs = [
      [
        { ox: -0.04, oz: 0.02, scale: 1.02, tiltX: 0.14, tiltZ: -0.11, bend: 0.045, wave: 5 },
        { ox: 0.21, oz: -0.10, scale: 0.68, tiltX: -0.18, tiltZ: -0.24, bend: -0.035, wave: 6 },
        { ox: -0.18, oz: -0.14, scale: 0.44, tiltX: -0.12, tiltZ: 0.26, bend: 0.025, wave: 4 }
      ],
      [
        { ox: 0.03, oz: -0.02, scale: 0.96, tiltX: -0.12, tiltZ: 0.15, bend: -0.040, wave: 6 },
        { ox: -0.22, oz: 0.11, scale: 0.72, tiltX: 0.20, tiltZ: 0.22, bend: 0.038, wave: 5 },
        { ox: 0.16, oz: 0.17, scale: 0.40, tiltX: 0.22, tiltZ: -0.18, bend: -0.020, wave: 4 }
      ],
      [
        { ox: 0.0, oz: 0.03, scale: 1.08, tiltX: 0.10, tiltZ: 0.13, bend: 0.050, wave: 5 },
        { ox: 0.23, oz: 0.09, scale: 0.62, tiltX: 0.16, tiltZ: -0.26, bend: -0.032, wave: 6 }
      ]
    ];

    const stemGillGeos = [];
    const capTopGeos = [];
    const rotMat = new THREE.Matrix4();
    const eulerTmp = new THREE.Euler();

    for (let v = 0; v < variantSpecs.length; v++) {
      const cluster = variantSpecs[v];
      const stemParts = [];
      const capParts = [];

      for (let m = 0; m < cluster.length; m++) {
        const sp = cluster[m];
        const stemG = createLatheFromBottomToTop([
          [0.005, 0.0],
          [0.078, 0.01],
          [0.056, 0.14],
          [0.048, 0.26],
          [0.32, 0.31],
          [0.34, 0.33],
          [0.005, 0.35]
        ], 26);

        const capG = createLatheFromBottomToTop([
          [0.33, 0.32],
          [0.37, 0.365],
          [0.25, 0.48],
          [0.09, 0.53],
          [0.005, 0.545]
        ], 26);

        // Apply organic stem curve & wavy cap margin undulation before tilting/offsetting
        [stemG, capG].forEach((g) => {
          const p = g.attributes.position;
          for (let i = 0; i < p.count; i++) {
            let px = p.getX(i);
            let py = p.getY(i);
            let pz = p.getZ(i);
            const r = Math.hypot(px, pz);
            const ang = Math.atan2(pz, px);
            const hNorm = clamp01(py / 0.54);
            // Organic curved stem sweep
            px += Math.sin(hNorm * Math.PI * 0.85) * sp.bend;
            if (r > 0.18) {
              py += Math.sin(ang * sp.wave + v * 1.9 + m) * 0.022 * ((r - 0.18) / 0.20);
            }
            p.setXYZ(i, px * sp.scale, py * sp.scale, pz * sp.scale);
          }
          eulerTmp.set(sp.tiltX, m * 1.4 + v, sp.tiltZ);
          rotMat.makeRotationFromEuler(eulerTmp);
          g.applyMatrix4(rotMat);
          g.translate(sp.ox, -0.012, sp.oz);
          g.computeVertexNormals();
        });

        stemParts.push(stemG);
        capParts.push(capG);
      }

      stemGillGeos.push(mergeSimpleBufferGeometries(stemParts));
      capTopGeos.push(mergeSimpleBufferGeometries(capParts));
    }

    return { stemGillGeos, capTopGeos };
  }

  // Helper: Faceted hexagonal/quartz crystal prism via ExtrudeGeometry
  function createFacetedCrystalGeometry(radius, height, bevel) {
    const shape = new THREE.Shape();
    const sides = 6;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const r = radius * (i % 2 === 0 ? 1.0 : 0.86);
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    const b = bevel || radius * 0.28;
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(0.05, height - b * 2),
      bevelEnabled: true,
      bevelSegments: 4,
      steps: 1,
      bevelSize: b * 0.75,
      bevelThickness: b * 1.35
    });
    geo.rotateX(-Math.PI / 2);
    return applyBoxProjectedUVs(geo, 1.2, 1.2);
  }

  // Helper: Jagged Lightning-Bent Glowing Fissure Geometry inside split-rock wall cracks
  function createJaggedFissureGeometry() {
    const shape = new THREE.Shape();
    shape.moveTo(-0.04, -0.54);
    shape.lineTo(-0.11, -0.32);
    shape.lineTo(-0.03, -0.10);
    shape.lineTo(-0.13, 0.14);
    shape.lineTo(-0.05, 0.36);
    shape.lineTo(0.01, 0.56);
    shape.lineTo(0.08, 0.35);
    shape.lineTo(0.01, 0.12);
    shape.lineTo(0.11, -0.11);
    shape.lineTo(0.03, -0.33);
    shape.lineTo(0.05, -0.52);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.10,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.018,
      bevelThickness: 0.02
    });
    geo.computeVertexNormals();
    return geo;
  }

  // Helper: Organic Multi-Lobed Puddle Surface Geometry conformed to local terrain heights
  function createOrganicPuddleGeometry(cx, cz, rx, rz, seed) {
    const segs = 32;
    const shape = new THREE.Shape();
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const lobe =
        1.0 +
        0.18 * Math.sin(a * 3.0 + seed) +
        0.11 * Math.cos(a * 5.0 - seed * 1.7) +
        0.06 * Math.sin(a * 7.0 + seed * 2.3);
      const px = Math.cos(a) * rx * lobe;
      const pz = Math.sin(a) * rz * lobe;
      if (i === 0) shape.moveTo(px, pz);
      else shape.lineTo(px, pz);
    }
    shape.closePath();
    const geo = new THREE.ShapeGeometry(shape, 16);
    geo.rotateX(Math.PI / 2);

    const pos = geo.attributes.position;
    const uvs = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      const wy = getFloorHeight(cx + lx, cz + lz) + 0.016;
      pos.setY(i, wy);
      uvs.setXY(i, (lx / (rx * 2)) + 0.5, (lz / (rz * 2)) + 0.5);
    }
    geo.computeVertexNormals();
    return geo;
  }

  // Helper: Dynamic Contact Shadow Disc (for moving characters/creatures/raft)
  function createContactAO(radiusX, radiusZ, mat, localY = 0.012) {
    const geo = new THREE.PlaneGeometry(radiusX * 2, radiusZ * 2, 4, 4);
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, mat);
    m.position.y = localY;
    m.renderOrder = 1;
    return m;
  }

  // Helper: Exact Terrain-Slope-Conformed Static Contact AO (zero floating or clipping on undulating cave floor!)
  function createTerrainConformedAO(worldX, worldZ, radiusX, radiusZ, mat, liftY = 0.014, parentYaw = 0, flatPlinth = false) {
    const geo = new THREE.PlaneGeometry(radiusX * 2, radiusZ * 2, 4, 4);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const baseH = flatPlinth ? 0.0 : getFloorHeight(worldX, worldZ);
    const cosY = Math.cos(parentYaw);
    const sinY = Math.sin(parentYaw);

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      if (flatPlinth) {
        pos.setY(i, liftY);
      } else {
        const wx = worldX + lx * cosY + lz * sinY;
        const wz = worldZ - lx * sinY + lz * cosY;
        pos.setY(i, getFloorHeight(wx, wz) - baseH + liftY);
      }
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = 1;
    return m;
  }

  /**
   * Carved Multi-Tier Cave Stone-Lantern (Ishidoro) Builder with Baked Structural Vertex-Color AO:
   * - Darkens ground skirt of kiso (0.42 -> 1.0), top of sao under chudai overhang (0.38),
   *   chudai underside (0.35), and kasa finial creases while warming kasa under-eaves with firebox bounce!
   */
  function buildStoneLanternStructure(materials, isGateShrine, seedIdx, worldX = 0, worldZ = 0, rotY = 0, flatPlinth = false) {
    const grp = new THREE.Group();
    const s = isGateShrine ? 1.15 : 0.84;

    // 1. Foundation Stone (基礎石) with ground-contact gradient darkening
    const kisoGeo = createLatheFromBottomToTop([
      [0.005, -0.06 * s],
      [0.54 * s, -0.06 * s],
      [0.52 * s, 0.10 * s],
      [0.40 * s, 0.18 * s],
      [0.005, 0.19 * s]
    ], 8);
    {
      const p = kisoGeo.attributes.position;
      const cols = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        const py = p.getY(i);
        const ao = 0.42 + 0.58 * smoothstepLocal(-0.04 * s, 0.08 * s, py);
        cols[i * 3] = ao;
        cols[i * 3 + 1] = ao * 0.99;
        cols[i * 3 + 2] = ao * 0.95;
      }
      kisoGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    }
    const kiso = new THREE.Mesh(kisoGeo, materials.bridgeStone);
    kiso.castShadow = kiso.receiveShadow = true;
    grp.add(kiso);

    // 2. Carved Fluted Shaft (竿) with baked overhang shadow (0.38) beneath chudai
    const saoGeo = createLatheFromBottomToTop([
      [0.005, 0.17 * s],
      [0.21 * s, 0.18 * s],
      [0.18 * s, 0.42 * s],
      [0.22 * s, 0.47 * s],
      [0.18 * s, 0.52 * s],
      [0.17 * s, 0.74 * s],
      [0.005, 0.75 * s]
    ], 16);
    {
      const p = saoGeo.attributes.position;
      const cols = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        const py = p.getY(i);
        const footAO = 0.62 + 0.32 * smoothstepLocal(0.18 * s, 0.30 * s, py);
        const overhangShadow = 1.0 - 0.60 * smoothstepLocal(0.56 * s, 0.73 * s, py);
        const ao = Math.max(0.38, Math.min(0.95, footAO * overhangShadow));
        cols[i * 3] = ao;
        cols[i * 3 + 1] = ao * 0.99;
        cols[i * 3 + 2] = ao * 0.96;
      }
      saoGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    }
    const sao = new THREE.Mesh(saoGeo, materials.bridgeStone);
    sao.castShadow = sao.receiveShadow = true;
    grp.add(sao);

    // 3. Mossy Middle Platform (中台) with deep underside shadow (0.35) & warm firebox cradle top
    const chudaiGeo = createLatheFromBottomToTop([
      [0.005, 0.73 * s],
      [0.20 * s, 0.74 * s],
      [0.42 * s, 0.86 * s],
      [0.45 * s, 0.94 * s],
      [0.005, 0.95 * s]
    ], 8);
    {
      const p = chudaiGeo.attributes.position;
      const n = chudaiGeo.attributes.normal;
      const cols = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        const py = p.getY(i);
        const ny = n.getY(i);
        const topFrac = smoothstepLocal(0.83 * s, 0.94 * s, py);
        let ao = 0.35 + 0.61 * topFrac;
        if (ny < -0.15) ao = Math.min(ao, 0.36);
        cols[i * 3] = ao * (topFrac > 0.8 ? 0.98 : 1.0);
        cols[i * 3 + 1] = ao * (topFrac > 0.8 ? 1.03 : 0.99);
        cols[i * 3 + 2] = ao * 0.94;
      }
      chudaiGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    }
    const chudai = new THREE.Mesh(chudaiGeo, materials.bridgeStone);
    chudai.castShadow = chudai.receiveShadow = true;
    grp.add(chudai);

    // Moss cushions nestled on the stone lantern ledges
    const mossPuffGeo = new THREE.SphereGeometry(0.11 * s, 16, 12);
    mossPuffGeo.scale(1.4, 0.45, 1.1);
    for (let m = 0; m < 3; m++) {
      const ma = seedIdx * 1.3 + m * 2.1;
      const mp = new THREE.Mesh(mossPuffGeo, materials.glowMoss);
      mp.position.set(
        Math.cos(ma) * (m === 0 ? 0.34 : 0.28) * s,
        (m === 0 ? 0.94 : 0.16) * s,
        Math.sin(ma) * (m === 0 ? 0.34 : 0.28) * s
      );
      grp.add(mp);
    }

    // 4. Four Carved Corner Pillars of Firebox (火袋) + Upturned Pagoda Roof (反り笠 & 宝珠)
    const pillarH = (isGateShrine ? 0.98 : 0.42) * s;
    const roofBaseY = 0.94 * s + pillarH;
    const pillarOffset = (isGateShrine ? 0.29 : 0.22) * s;
    const pillarGeo = createLatheFromBottomToTop([
      [0.005, 0],
      [0.048 * s, 0.01],
      [0.042 * s, pillarH * 0.5],
      [0.048 * s, pillarH],
      [0.005, pillarH + 0.01]
    ], 12);
    {
      const p = pillarGeo.attributes.position;
      const cols = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        const py = p.getY(i);
        const mid = Math.sin(clamp01(py / Math.max(0.01, pillarH)) * Math.PI);
        const ao = 0.58 + 0.36 * mid;
        cols[i * 3] = ao * 0.97;
        cols[i * 3 + 1] = ao * 1.02;
        cols[i * 3 + 2] = ao * 0.93;
      }
      pillarGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    }

    for (let p = 0; p < 4; p++) {
      const pa = (p + 0.5) * Math.PI * 0.5;
      const pil = new THREE.Mesh(pillarGeo, materials.bridgeStone);
      pil.position.set(Math.cos(pa) * pillarOffset, 0.93 * s, Math.sin(pa) * pillarOffset);
      pil.castShadow = true;
      grp.add(pil);
    }

    // Curved Upturned Stone Roof (反り笠 + 宝珠 finial) with warm-chartreuse eave underside & finial neck AO
    const kasaGeo = createLatheFromBottomToTop([
      [0.005, roofBaseY - 0.02 * s],
      [0.54 * s, roofBaseY],
      [0.58 * s, roofBaseY + 0.05 * s],
      [0.36 * s, roofBaseY + 0.18 * s],
      [0.16 * s, roofBaseY + 0.28 * s],
      [0.07 * s, roofBaseY + 0.33 * s],
      [0.11 * s, roofBaseY + 0.40 * s],
      [0.04 * s, roofBaseY + 0.48 * s],
      [0.005, roofBaseY + 0.50 * s]
    ], 8);
    {
      const p = kasaGeo.attributes.position;
      const n = kasaGeo.attributes.normal;
      const cols = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        const py = p.getY(i) - roofBaseY;
        const ny = n.getY(i);
        if (ny < -0.25 && py < 0.04 * s) {
          // Warm yellow-green firebox bounce under eaves
          cols[i * 3] = 0.78;
          cols[i * 3 + 1] = 0.88;
          cols[i * 3 + 2] = 0.70;
        } else {
          const neckDip = Math.exp(-Math.pow((py - 0.32 * s) / (0.045 * s), 2)) * 0.40;
          const eaveRimShade = (1.0 - smoothstepLocal(0.01 * s, 0.16 * s, py)) * 0.22;
          const ao = Math.max(0.52, Math.min(0.96, 0.94 - neckDip - eaveRimShade));
          cols[i * 3] = ao;
          cols[i * 3 + 1] = ao * 0.99;
          cols[i * 3 + 2] = ao * 0.95;
        }
      }
      kasaGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    }
    const kasa = new THREE.Mesh(kasaGeo, materials.bridgeStone);
    kasa.castShadow = kasa.receiveShadow = true;
    grp.add(kasa);

    const roofMoss = new THREE.Mesh(mossPuffGeo, materials.glowMoss);
    roofMoss.position.set(0.22 * s, roofBaseY + 0.17 * s, 0.14 * s);
    roofMoss.rotation.z = -0.36;
    grp.add(roofMoss);

    const ao = createTerrainConformedAO(worldX, worldZ, 0.88 * s, 0.88 * s, materials.contactShadow, 0.012, rotY, flatPlinth);
    grp.add(ao);

    return {
      group: grp,
      cradleY: 0.95 * s,
      fireboxCenterY: 0.95 * s + pillarH * 0.46
    };
  }

  // Helper: Organic Curved Leaf / Kelp Ribbon Geometry
  function createOrganicLeafBladeGeometry(width, length, curlAmt, midribAmt) {
    const solid = new THREE.ExtrudeGeometry(
      (() => {
        const s = new THREE.Shape();
        for (let k = 0; k <= 14; k++) {
          const t = k / 14;
          const w = width * 0.5 * (Math.sin(Math.pow(t, 0.7) * Math.PI * 0.95) * 0.9 + 0.16 * (1 - t));
          if (k === 0) s.moveTo(w, 0);
          else s.lineTo(w, t * length);
        }
        for (let k = 14; k >= 0; k--) {
          const t = k / 14;
          const w = width * 0.5 * (Math.sin(Math.pow(t, 0.7) * Math.PI * 0.95) * 0.9 + 0.16 * (1 - t));
          s.lineTo(-w, t * length);
        }
        s.closePath();
        return s;
      })(),
      { depth: 0.028, bevelEnabled: true, bevelSegments: 2, steps: 6, bevelSize: 0.014, bevelThickness: 0.014 }
    );
    const sPos = solid.attributes.position;
    for (let i = 0; i < sPos.count; i++) {
      const sx = sPos.getX(i);
      const sy = sPos.getY(i);
      const sz = sPos.getZ(i);
      const t = Math.max(0, Math.min(1, sy / Math.max(0.01, length)));
      const bendZ = Math.pow(t, 1.85) * curlAmt + Math.sin(t * Math.PI * 2.5) * midribAmt;
      const droopY = sy - Math.pow(t, 2.2) * Math.abs(curlAmt) * 0.22;
      sPos.setXYZ(i, sx, droopY, sz + bendZ);
    }
    return applyBoxProjectedUVs(solid, 1.4, 1.4);
  }

  // Helper: Spooky-yet-playful 3D Silhouette Cutout projected behind an unrevealed creature
  function createShadowSilhouetteMesh(speciesIdx, mat) {
    const shape = new THREE.Shape();
    if (speciesIdx === 0) {
      shape.moveTo(-1.1, 0);
      shape.quadraticCurveTo(-1.3, 1.3, -0.7, 1.8);
      shape.lineTo(-1.15, 2.65);
      shape.quadraticCurveTo(-0.4, 2.4, 0, 2.5);
      shape.quadraticCurveTo(0.4, 2.4, 1.15, 2.65);
      shape.lineTo(0.7, 1.8);
      shape.quadraticCurveTo(1.3, 1.3, 1.1, 0);
    } else if (speciesIdx === 1) {
      shape.moveTo(-0.7, 0);
      shape.quadraticCurveTo(-1.0, 1.1, -0.35, 1.8);
      shape.quadraticCurveTo(-0.85, 2.6, -0.15, 3.1);
      shape.quadraticCurveTo(0.55, 2.7, 0.35, 1.8);
      shape.quadraticCurveTo(0.95, 1.0, 0.7, 0);
    } else if (speciesIdx === 2) {
      shape.moveTo(-1.3, 0);
      shape.quadraticCurveTo(-1.4, 1.0, -0.5, 1.4);
      shape.quadraticCurveTo(-0.6, 2.5, 0.1, 2.8);
      shape.quadraticCurveTo(0.7, 2.5, 0.5, 1.4);
      shape.quadraticCurveTo(1.4, 1.0, 1.3, 0);
    } else if (speciesIdx === 3) {
      shape.moveTo(-1.0, 0);
      shape.lineTo(-1.1, 1.5);
      shape.quadraticCurveTo(-1.4, 2.4, -0.7, 2.6);
      shape.quadraticCurveTo(-0.3, 2.1, 0, 2.8);
      shape.quadraticCurveTo(0.3, 2.1, 0.7, 2.6);
      shape.quadraticCurveTo(1.4, 2.4, 1.1, 1.5);
      shape.lineTo(1.0, 0);
    } else if (speciesIdx === 4) {
      shape.moveTo(-1.25, 0);
      shape.lineTo(-1.35, 1.3);
      shape.lineTo(-1.05, 2.3);
      shape.quadraticCurveTo(-0.8, 3.3, 0, 3.45);
      shape.quadraticCurveTo(0.8, 3.3, 1.05, 2.3);
      shape.lineTo(1.35, 1.3);
      shape.lineTo(1.25, 0);
    } else {
      shape.moveTo(-0.6, 0);
      shape.lineTo(-1.85, 1.65);
      shape.quadraticCurveTo(-1.1, 2.55, -0.35, 2.3);
      shape.lineTo(0, 2.75);
      shape.lineTo(0.35, 2.3);
      shape.quadraticCurveTo(1.1, 2.55, 1.85, 1.65);
      shape.lineTo(0.6, 0);
    }
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.04,
      bevelThickness: 0.04
    });
    applyBoxProjectedUVs(geo, 0.5, 0.5);
    const m = mat.clone();
    return new THREE.Mesh(geo, m);
  }

  // ---------------------------------------------------------------------------
  // Build Six Comical 3D Creatures (Organic Silhouettes, Fur/Wet Skin, Catchlight Eyes)
  // ---------------------------------------------------------------------------
  function buildComicalCreature(speciesIdx, materials) {
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const sphere28 = new THREE.SphereGeometry(1, 28, 24);
    const eyeGeo = new THREE.SphereGeometry(0.064, 24, 18);
    const catchGeo = new THREE.SphereGeometry(0.020, 14, 12);
    const blushGeo = new THREE.SphereGeometry(0.055, 16, 12);
    blushGeo.scale(1.3, 0.75, 0.45);
    const parts = { ears: [], extra: null, cubs: [] };

    const addExpressiveEyes = (parent, y, z, spread, scale) => {
      const s = scale || 1;
      [-1, 1].forEach((dir) => {
        const eGrp = new THREE.Group();
        eGrp.position.set(dir * spread, y, z);
        eGrp.scale.setScalar(s);
        const iris = new THREE.Mesh(eyeGeo, materials.eyeDark);
        const catchBall = new THREE.Mesh(catchGeo, materials.eyeCatchlight);
        catchBall.position.set(dir * 0.018, 0.022, 0.052);
        eGrp.add(iris, catchBall);
        parent.add(eGrp);

        const blush = new THREE.Mesh(blushGeo, materials.explorerBlush);
        blush.position.set(dir * (spread + 0.065 * s), y - 0.065 * s, z - 0.01 * s);
        blush.scale.setScalar(s * 0.85);
        parent.add(blush);
      });
    };

    if (speciesIdx === 0) {
      const torsoGeo = createLatheFromBottomToTop([
        [0.005, 0.04],
        [0.36, 0.08],
        [0.47, 0.28],
        [0.43, 0.54],
        [0.31, 0.76],
        [0.005, 0.82]
      ], 28);
      const torso = new THREE.Mesh(torsoGeo, materials.creatureMole);
      torso.castShadow = torso.receiveShadow = true;
      bodyGroup.add(torso);

      const belly = new THREE.Mesh(sphere28, materials.creatureCreamFur);
      belly.scale.set(0.28, 0.30, 0.16);
      belly.position.set(0, 0.35, 0.33);
      bodyGroup.add(belly);

      const snout = new THREE.Mesh(
        createLatheFromBottomToTop([[0.005, 0], [0.15, 0.03], [0.11, 0.16], [0.045, 0.24], [0.005, 0.25]], 24),
        materials.explorerSkin
      );
      snout.rotation.x = Math.PI * 0.48;
      snout.position.set(0, 0.46, 0.34);
      bodyGroup.add(snout);

      const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.042, 18, 14), materials.explorerBlush);
      noseTip.position.set(0, 0.47, 0.58);
      bodyGroup.add(noseTip);
      addExpressiveEyes(bodyGroup, 0.56, 0.37, 0.155, 0.98);

      const hatGroup = new THREE.Group();
      hatGroup.position.set(0, 0.74, -0.02);
      hatGroup.rotation.x = -0.14;

      const capTopGeo = createLatheFromBottomToTop([
        [0.42, 0.03],
        [0.64, 0.05],
        [0.67, 0.13],
        [0.50, 0.30],
        [0.24, 0.42],
        [0.005, 0.46]
      ], 32);
      const cPos = capTopGeo.attributes.position;
      for (let k = 0; k < cPos.count; k++) {
        const cx = cPos.getX(k);
        const cy = cPos.getY(k);
        const cz = cPos.getZ(k);
        const r = Math.hypot(cx, cz);
        if (r > 0.32) {
          cPos.setY(k, cy + Math.sin(Math.atan2(cz, cx) * 5.0) * 0.024);
        }
      }
      capTopGeo.computeVertexNormals();
      const capTop = new THREE.Mesh(capTopGeo, materials.mushroomCapRed);
      capTop.castShadow = true;

      const gillUndersideGeo = createLatheFromBottomToTop([
        [0.005, -0.01],
        [0.26, 0.02],
        [0.59, 0.05],
        [0.005, 0.07]
      ], 32);
      const gillUnderside = new THREE.Mesh(gillUndersideGeo, materials.mushroomGillsCream);
      hatGroup.add(capTop, gillUnderside);
      bodyGroup.add(hatGroup);
      parts.extra = hatGroup;

      [-1, 1].forEach((dir) => {
        const pawGrp = new THREE.Group();
        pawGrp.position.set(dir * 0.35, 0.25, 0.28);
        pawGrp.rotation.y = -dir * 0.35;
        const palm = new THREE.Mesh(new THREE.SphereGeometry(0.095, 20, 16), materials.explorerSkin);
        palm.scale.set(1.15, 0.72, 1.2);
        pawGrp.add(palm);
        for (let c = -1; c <= 1; c++) {
          const claw = new THREE.Mesh(createOrganicLeafBladeGeometry(0.036, 0.09, -0.02, 0.008), materials.explorerTunic);
          claw.rotation.x = Math.PI * 0.45;
          claw.position.set(c * 0.036, -0.01, 0.08);
          pawGrp.add(claw);
        }
        bodyGroup.add(pawGrp);

        const foot = new THREE.Mesh(new THREE.SphereGeometry(0.10, 18, 14), materials.explorerSkin);
        foot.scale.set(1.0, 0.55, 1.35);
        foot.position.set(dir * 0.22, 0.06, 0.10);
        bodyGroup.add(foot);
      });

    } else if (speciesIdx === 1) {
      const bodyGeo = createLatheFromBottomToTop([
        [0.005, 0.04],
        [0.32, 0.08],
        [0.39, 0.26],
        [0.31, 0.54],
        [0.22, 0.68],
        [0.005, 0.72]
      ], 28);
      const torso = new THREE.Mesh(bodyGeo, materials.creatureRabbitLizard);
      torso.castShadow = torso.receiveShadow = true;
      bodyGroup.add(torso);

      const belly = new THREE.Mesh(sphere28, materials.creatureCreamFur);
      belly.scale.set(0.23, 0.26, 0.14);
      belly.position.set(0, 0.32, 0.27);
      bodyGroup.add(belly);

      const head = new THREE.Mesh(sphere28, materials.creatureRabbitLizard);
      head.scale.set(0.31, 0.28, 0.34);
      head.position.set(0, 0.77, 0.10);
      head.castShadow = true;
      bodyGroup.add(head);
      addExpressiveEyes(bodyGroup, 0.80, 0.39, 0.13, 0.94);

      const leafEarGeo = createOrganicLeafBladeGeometry(0.22, 0.76, 0.24, 0.035);
      const earL = new THREE.Mesh(leafEarGeo, materials.creatureRabbitLizard);
      const earR = new THREE.Mesh(leafEarGeo, materials.creatureRabbitLizard);
      earL.position.set(-0.17, 0.96, 0.06);
      earR.position.set(0.17, 0.96, 0.06);
      earL.rotation.set(0.18, -0.2, 0.44);
      earR.rotation.set(0.18, 0.2, -0.44);
      earL.castShadow = earR.castShadow = true;
      bodyGroup.add(earL, earR);
      parts.ears.push(earL, earR);

      for (let d = 0; d < 4; d++) {
        const fin = new THREE.Mesh(createOrganicLeafBladeGeometry(0.06, 0.13, -0.03, 0.01), materials.glowMoss);
        fin.position.set(0, 0.62 - d * 0.12, -0.26 - d * 0.04);
        fin.rotation.x = -0.55;
        bodyGroup.add(fin);
      }
      for (let t = 0; t < 6; t++) {
        const frac = t / 5;
        const seg = new THREE.Mesh(sphere28, materials.creatureRabbitLizard);
        seg.scale.setScalar(0.14 * (1.0 - frac * 0.58));
        const ang = frac * Math.PI * 1.25;
        seg.position.set(Math.sin(ang) * 0.12, 0.18 + (1 - Math.cos(ang)) * 0.16, -0.32 - Math.sin(ang * 0.7) * 0.28);
        bodyGroup.add(seg);
      }

    } else if (speciesIdx === 2) {
      const frogBodyGeo = createLatheFromBottomToTop([
        [0.005, 0.06],
        [0.36, 0.10],
        [0.46, 0.34],
        [0.42, 0.62],
        [0.28, 0.78],
        [0.005, 0.83]
      ], 28);
      const torso = new THREE.Mesh(frogBodyGeo, materials.creatureFrog);
      torso.castShadow = torso.receiveShadow = true;
      bodyGroup.add(torso);

      const throat = new THREE.Mesh(sphere28, materials.creatureCreamFur);
      throat.scale.set(0.28, 0.22, 0.20);
      throat.position.set(0, 0.54, 0.30);
      bodyGroup.add(throat);

      [-1, 1].forEach((dir) => {
        const ridge = new THREE.Mesh(sphere28, materials.creatureFrog);
        ridge.scale.set(0.15, 0.14, 0.15);
        ridge.position.set(dir * 0.20, 0.82, 0.15);
        bodyGroup.add(ridge);
      });
      addExpressiveEyes(bodyGroup, 0.84, 0.27, 0.20, 1.08);

      const ringGeo = new THREE.TorusGeometry(0.49, 0.15, 24, 36);
      ringGeo.rotateX(Math.PI / 2);
      const rPos = ringGeo.attributes.position;
      for (let i = 0; i < rPos.count; i++) {
        const rx = rPos.getX(i);
        const ry = rPos.getY(i);
        const rz = rPos.getZ(i);
        const ang = Math.atan2(rz, rx);
        const lump = 1.0 + 0.09 * Math.sin(ang * 5.0 + ry * 8.0) + 0.06 * Math.cos(ang * 9.0 - ry * 6.0);
        rPos.setXYZ(i, rx * lump, ry * (0.88 + 0.14 * Math.sin(ang * 3.0)), rz * lump);
      }
      ringGeo.computeVertexNormals();
      const ring = new THREE.Mesh(ringGeo, materials.pumiceRing);
      ring.position.y = 0.36;
      ring.castShadow = ring.receiveShadow = true;
      bodyGroup.add(ring);
      parts.extra = ring;

      [-1, 1].forEach((dir) => {
        const arm = new THREE.Group();
        arm.position.set(dir * 0.42, 0.47, 0.26);
        for (let toe = -1; toe <= 1; toe++) {
          const digit = new THREE.Mesh(createOrganicLeafBladeGeometry(0.06, 0.17, 0.04, 0.01), materials.creatureFrog);
          digit.rotation.set(Math.PI * 0.55, 0, toe * 0.35 - dir * 0.25);
          arm.add(digit);
        }
        bodyGroup.add(arm);

        const flipper = new THREE.Mesh(createOrganicLeafBladeGeometry(0.24, 0.30, 0.02, 0.015), materials.creatureFrog);
        flipper.rotation.set(Math.PI * 0.48, dir * 0.32, 0);
        flipper.position.set(dir * 0.28, 0.07, 0.18);
        bodyGroup.add(flipper);
      });

    } else if (speciesIdx === 3) {
      const otterBodyGeo = createLatheFromBottomToTop([
        [0.005, 0.04],
        [0.30, 0.08],
        [0.37, 0.32],
        [0.32, 0.68],
        [0.25, 0.86],
        [0.005, 0.90]
      ], 28);
      const torso = new THREE.Mesh(otterBodyGeo, materials.creatureOtter);
      torso.castShadow = torso.receiveShadow = true;
      bodyGroup.add(torso);

      const chestBib = new THREE.Mesh(sphere28, materials.creatureCreamFur);
      chestBib.scale.set(0.23, 0.32, 0.15);
      chestBib.position.set(0, 0.46, 0.26);
      bodyGroup.add(chestBib);

      const head = new THREE.Mesh(sphere28, materials.creatureOtter);
      head.scale.set(0.29, 0.27, 0.30);
      head.position.set(0, 0.90, 0.05);
      head.castShadow = true;
      bodyGroup.add(head);

      const muzzle = new THREE.Mesh(sphere28, materials.creatureCreamFur);
      muzzle.scale.set(0.16, 0.10, 0.13);
      muzzle.position.set(0, 0.86, 0.30);
      bodyGroup.add(muzzle);
      const nose = new THREE.Mesh(new THREE.SphereGeometry(0.036, 16, 12), materials.darkSole);
      nose.position.set(0, 0.89, 0.42);
      bodyGroup.add(nose);
      addExpressiveEyes(bodyGroup, 0.94, 0.29, 0.115, 0.88);

      const favStone = new THREE.Mesh(createSculptedRockPrototype(2), materials.flagstone);
      favStone.scale.set(0.13, 0.09, 0.11);
      favStone.position.set(0, 0.48, 0.38);
      bodyGroup.add(favStone);

      [-1, 1].forEach((dir) => {
        const paw = new THREE.Mesh(sphere28, materials.creatureOtter);
        paw.scale.set(0.09, 0.07, 0.15);
        paw.position.set(dir * 0.16, 0.49, 0.33);
        paw.rotation.y = -dir * 0.45;
        bodyGroup.add(paw);
      });

      const otterTail = new THREE.Mesh(createOrganicLeafBladeGeometry(0.18, 0.52, -0.14, 0.025), materials.creatureOtter);
      otterTail.rotation.x = -Math.PI * 0.42;
      otterTail.position.set(0, 0.16, -0.24);
      bodyGroup.add(otterTail);

      const wig = new THREE.Group();
      wig.position.set(0, 1.11, 0.04);
      const kelpGeo = createOrganicLeafBladeGeometry(0.13, 0.52, 0.26, 0.04);
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2;
        const blade = new THREE.Mesh(kelpGeo, materials.glowMoss);
        blade.position.set(Math.cos(a) * 0.11, 0.02, Math.sin(a) * 0.11);
        blade.rotation.set(Math.PI * 0.86 + Math.sin(a) * 0.24, -a + Math.PI * 0.5, Math.cos(a) * 0.18);
        wig.add(blade);
      }
      bodyGroup.add(wig);
      parts.extra = wig;

    } else if (speciesIdx === 4) {
      const sizes = [0.36, 0.29, 0.23];
      const heights = [0.34, 0.83, 1.22];
      for (let c = 0; c < 3; c++) {
        const cub = new THREE.Group();
        cub.position.y = heights[c];
        const sz = sizes[c];

        const cubBodyGeo = createLatheFromBottomToTop([
          [0.005, -sz * 0.90],
          [sz * 0.85, -sz * 0.78],
          [sz * 1.02, -sz * 0.15],
          [sz * 0.88, sz * 0.58],
          [sz * 0.55, sz * 0.86],
          [0.005, sz * 0.92]
        ], 26);
        const bMesh = new THREE.Mesh(cubBodyGeo, materials.creatureRockBear);
        bMesh.castShadow = bMesh.receiveShadow = true;
        cub.add(bMesh);

        const bib = new THREE.Mesh(sphere28, materials.creatureCreamFur);
        bib.scale.set(sz * 0.64, sz * 0.52, sz * 0.30);
        bib.position.set(0, -sz * 0.14, sz * 0.76);
        cub.add(bib);

        const snout = new THREE.Mesh(sphere28, materials.creatureCreamFur);
        snout.scale.set(sz * 0.34, sz * 0.24, sz * 0.26);
        snout.position.set(0, sz * 0.12, sz * 0.86);
        cub.add(snout);
        const nose = new THREE.Mesh(new THREE.SphereGeometry(sz * 0.10, 14, 12), materials.darkSole);
        nose.position.set(0, sz * 0.18, sz * 1.08);
        cub.add(nose);

        [-1, 1].forEach((dir) => {
          const ear = new THREE.Mesh(sphere28, materials.creatureRockBear);
          ear.scale.set(sz * 0.33, sz * 0.33, sz * 0.22);
          ear.position.set(dir * sz * 0.68, sz * 0.74, 0.02);
          const earInner = new THREE.Mesh(sphere28, materials.creatureCreamFur);
          earInner.scale.set(sz * 0.18, sz * 0.18, sz * 0.10);
          earInner.position.set(dir * sz * 0.68, sz * 0.74, sz * 0.16);
          cub.add(ear, earInner);

          const paw = new THREE.Mesh(sphere28, materials.creatureRockBear);
          paw.scale.set(sz * 0.24, sz * 0.42, sz * 0.26);
          if (c > 0) {
            paw.position.set(dir * sz * 0.72, -sz * 0.68, sz * 0.36);
            paw.rotation.set(0.45, 0, dir * 0.28);
          } else {
            paw.position.set(dir * sz * 0.84, -sz * 0.12, sz * 0.40);
            paw.rotation.set(-0.35, 0, -dir * 0.32);
          }
          cub.add(paw);
        });

        addExpressiveEyes(cub, sz * 0.28, sz * 0.82, sz * 0.36, sz * 2.35);

        if (c === 2) {
          const crownGrp = new THREE.Group();
          crownGrp.position.y = sz * 0.90;
          const crownOuter = new THREE.Mesh(createFacetedCrystalGeometry(0.085, 0.22, 0.022), materials.gemAmber);
          const crownCore = new THREE.Mesh(createFacetedCrystalGeometry(0.042, 0.15, 0.01), materials.stoneLanternEmber);
          crownCore.position.y = 0.03;
          crownGrp.add(crownOuter, crownCore);
          cub.add(crownGrp);
        }
        bodyGroup.add(cub);
        parts.cubs.push(cub);
      }

    } else {
      const owlBodyGeo = createLatheFromBottomToTop([
        [0.005, 0.04],
        [0.34, 0.10],
        [0.43, 0.36],
        [0.38, 0.68],
        [0.26, 0.88],
        [0.005, 0.93]
      ], 28);
      const torso = new THREE.Mesh(owlBodyGeo, materials.creatureOwlSquirrel);
      torso.castShadow = torso.receiveShadow = true;
      bodyGroup.add(torso);

      const breastPlume = new THREE.Mesh(sphere28, materials.creatureCreamFur);
      breastPlume.scale.set(0.26, 0.29, 0.15);
      breastPlume.position.set(0, 0.44, 0.31);
      bodyGroup.add(breastPlume);

      const beak = new THREE.Mesh(createOrganicLeafBladeGeometry(0.11, 0.16, -0.06, 0.025), materials.explorerHat);
      beak.rotation.x = Math.PI * 0.58;
      beak.position.set(0, 0.62, 0.37);
      bodyGroup.add(beak);
      addExpressiveEyes(bodyGroup, 0.68, 0.35, 0.15, 1.12);

      [-1, 1].forEach((dir) => {
        const tuft = new THREE.Mesh(createOrganicLeafBladeGeometry(0.12, 0.32, -0.08, 0.02), materials.creatureOwlSquirrel);
        tuft.position.set(dir * 0.20, 0.86, 0.06);
        tuft.rotation.set(-0.15, 0, -dir * 0.42);
        bodyGroup.add(tuft);
      });

      const tailLeaf = new THREE.Mesh(createOrganicLeafBladeGeometry(0.28, 0.68, 0.34, 0.06), materials.creatureOwlSquirrel);
      tailLeaf.position.set(0, 0.24, -0.34);
      tailLeaf.rotation.x = -0.38;
      bodyGroup.add(tailLeaf);

      const primaryFrondGeo = createOrganicLeafBladeGeometry(0.34, 0.78, 0.18, 0.045);
      const secondaryFrondGeo = createOrganicLeafBladeGeometry(0.24, 0.60, 0.14, 0.035);
      [-1, 1].forEach((dir) => {
        const wingPivot = new THREE.Group();
        wingPivot.position.set(dir * 0.36, 0.80, 0.08);
        const f1 = new THREE.Mesh(primaryFrondGeo, materials.glowMoss);
        f1.rotation.set(Math.PI, dir * 0.35, dir * 0.16);
        const f2 = new THREE.Mesh(secondaryFrondGeo, materials.glowMoss);
        f2.position.set(dir * 0.04, -0.05, 0.05);
        f2.rotation.set(Math.PI, dir * 0.55, dir * 0.28);
        f1.castShadow = f2.castShadow = true;
        wingPivot.add(f1, f2);
        bodyGroup.add(wingPivot);
        parts.ears.push(wingPivot);
      });
    }

    const ao = createContactAO(0.64, 0.64, materials.contactShadow, 0.015);
    root.add(ao);

    return { root, bodyGroup, parts, ao };
  }

  // ---------------------------------------------------------------------------
  // Build Protagonist Explorer (Open Lateral Right-Hand Lantern Hold + Bounce Rim + Zero Self-Shadow Acne)
  // ---------------------------------------------------------------------------
  function buildExplorer(materials) {
    const root = new THREE.Group();
    const rig = new THREE.Group();
    root.add(rig);

    const ao = createContactAO(0.54, 0.54, materials.contactShadow, 0.012);
    const footAOL = createContactAO(0.19, 0.24, materials.contactShadow, 0.014);
    const footAOR = createContactAO(0.19, 0.24, materials.contactShadow, 0.014);
    footAOL.position.set(-0.13, 0.014, 0.03);
    footAOR.position.set(0.13, 0.014, 0.03);
    root.add(ao, footAOL, footAOR);

    // 1. Articulated Lower Body
    function buildArticulatedLeg(sideSign) {
      const hipPivot = new THREE.Group();
      hipPivot.position.set(sideSign * 0.125, 0.36, 0.0);

      const pantGeo = createLatheFromBottomToTop([
        [0.005, -0.15],
        [0.088, -0.14],
        [0.118, -0.06],
        [0.112, 0.02],
        [0.005, 0.04]
      ], 24);
      const pant = new THREE.Mesh(pantGeo, materials.explorerPants);
      pant.castShadow = true;
      pant.receiveShadow = false;
      hipPivot.add(pant);

      const sockGeo = createLatheFromBottomToTop([
        [0.005, -0.25],
        [0.064, -0.24],
        [0.068, -0.18],
        [0.082, -0.16],
        [0.078, -0.13],
        [0.005, -0.12]
      ], 24);
      const sock = new THREE.Mesh(sockGeo, materials.explorerTunic);
      sock.castShadow = true;
      sock.receiveShadow = false;
      hipPivot.add(sock);

      const bootGroup = new THREE.Group();
      bootGroup.position.set(0, -0.27, 0.02);

      const ankleGeo = createLatheFromBottomToTop([
        [0.005, -0.02],
        [0.076, -0.01],
        [0.072, 0.07],
        [0.082, 0.09],
        [0.005, 0.10]
      ], 24);
      const ankle = new THREE.Mesh(ankleGeo, materials.explorerLeather);
      ankle.castShadow = true;
      bootGroup.add(ankle);

      const vampGeo = new THREE.SphereGeometry(0.088, 24, 18);
      vampGeo.scale(0.95, 0.72, 1.48);
      const vamp = new THREE.Mesh(vampGeo, materials.explorerLeather);
      vamp.position.set(0, -0.02, 0.038);
      vamp.castShadow = true;
      bootGroup.add(vamp);

      const soleGeo = new CaveTextures.RoundedBoxGeometry(0.168, 0.036, 0.255, 2, 0.014);
      const sole = new THREE.Mesh(soleGeo, materials.darkSole);
      sole.position.set(0, -0.072, 0.036);
      sole.castShadow = true;
      bootGroup.add(sole);

      for (let lc = 0; lc < 2; lc++) {
        const lace = new THREE.Mesh(
          new CaveTextures.RoundedBoxGeometry(0.095, 0.018, 0.022, 1, 0.006),
          materials.ropeHemp
        );
        lace.position.set(0, 0.025 + lc * 0.028, 0.068 - lc * 0.012);
        bootGroup.add(lace);
      }

      hipPivot.add(bootGroup);
      return { hipPivot, bootGroup };
    }

    const legLeft = buildArticulatedLeg(-1);
    const legRight = buildArticulatedLeg(1);
    rig.add(legLeft.hipPivot, legRight.hipPivot);

    const pelvis = new THREE.Mesh(
      createLatheFromBottomToTop([[0.005, 0.29], [0.22, 0.31], [0.23, 0.39], [0.005, 0.41]], 26),
      materials.explorerPants
    );
    pelvis.castShadow = true;
    pelvis.receiveShadow = false;
    rig.add(pelvis);

    // 2. Unbleached Cream-Linen Inner Tunic Hem
    const tunicGeo = createLatheFromBottomToTop([
      [0.005, 0.34],
      [0.315, 0.345],
      [0.305, 0.42],
      [0.265, 0.52],
      [0.005, 0.54]
    ], 32);
    const tunic = new THREE.Mesh(tunicGeo, materials.explorerTunic);
    tunic.castShadow = true;
    tunic.receiveShadow = false;
    rig.add(tunic);

    const belt = new THREE.Mesh(
      createLatheFromBottomToTop([[0.275, 0.42], [0.292, 0.425], [0.290, 0.465], [0.272, 0.47]], 28),
      materials.explorerLeather
    );
    rig.add(belt);
    const beltBuckle = new THREE.Mesh(
      new CaveTextures.RoundedBoxGeometry(0.085, 0.068, 0.036, 2, 0.012),
      materials.lanternBrass
    );
    beltBuckle.position.set(0, 0.445, 0.285);
    rig.add(beltBuckle);

    // 3. Flared Indigo-Blue Wool Poncho with Pleats & Cream Border Trim
    const ponchoGeo = createLatheFromBottomToTop([
      [0.005, 0.47],
      [0.352, 0.475],
      [0.335, 0.56],
      [0.275, 0.68],
      [0.195, 0.76],
      [0.005, 0.775]
    ], 36);
    const pPos = ponchoGeo.attributes.position;
    for (let i = 0; i < pPos.count; i++) {
      const px = pPos.getX(i);
      const py = pPos.getY(i);
      const pz = pPos.getZ(i);
      const r = Math.hypot(px, pz);
      if (r > 0.16 && py < 0.66) {
        const ang = Math.atan2(pz, px);
        const pleat = 1.0 + 0.035 * Math.sin(ang * 7.0) * ((0.68 - py) / 0.22);
        pPos.setXYZ(i, px * pleat, py + Math.cos(ang * 4.0) * 0.008, pz * pleat);
      }
    }
    ponchoGeo.computeVertexNormals();
    const poncho = new THREE.Mesh(ponchoGeo, materials.explorerCloak);
    poncho.castShadow = true;
    poncho.receiveShadow = false;
    rig.add(poncho);

    const ponchoTrim = new THREE.Mesh(
      new THREE.TorusGeometry(0.344, 0.016, 16, 36),
      materials.explorerTunic
    );
    ponchoTrim.rotation.x = Math.PI * 0.5;
    ponchoTrim.position.y = 0.482;
    ponchoTrim.receiveShadow = false;
    rig.add(ponchoTrim);

    const collarBrooch = new THREE.Mesh(new THREE.SphereGeometry(0.034, 18, 14), materials.lanternBrass);
    collarBrooch.scale.set(1.1, 1.1, 0.6);
    collarBrooch.position.set(0, 0.72, 0.235);
    rig.add(collarBrooch);

    [-1, 1].forEach((dir) => {
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.022, 14, 26, Math.PI * 1.18), materials.explorerLeather);
      strap.rotation.y = Math.PI * 0.5 + dir * 0.16;
      strap.rotation.x = 0.25;
      strap.position.set(dir * 0.145, 0.62, -0.02);
      rig.add(strap);
    });

    // 4. Madder-Terracotta Twill Scarf Collar + 2 Swaying Back Scarf Tails (placed toward right shoulder for lantern rim!)
    const scarfCollar = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.056, 20, 30), materials.explorerScarf);
    scarfCollar.rotation.x = Math.PI * 0.5 + 0.10;
    scarfCollar.position.set(0, 0.775, 0.015);
    scarfCollar.castShadow = true;
    scarfCollar.receiveShadow = false;
    rig.add(scarfCollar);

    const scarfTailGeo = createOrganicLeafBladeGeometry(0.095, 0.30, 0.06, 0.016);
    const scarfTailL = new THREE.Mesh(scarfTailGeo, materials.explorerScarf);
    const scarfTailR = new THREE.Mesh(scarfTailGeo, materials.explorerScarf);
    scarfTailL.position.set(-0.17, 0.76, -0.11);
    scarfTailR.position.set(-0.08, 0.75, -0.14);
    scarfTailL.rotation.set(Math.PI * 0.88, 0.2, -0.18);
    scarfTailR.rotation.set(Math.PI * 0.90, -0.1, 0.12);
    scarfTailL.castShadow = scarfTailR.castShadow = true;
    scarfTailL.receiveShadow = scarfTailR.receiveShadow = false;
    rig.add(scarfTailL, scarfTailR);

    // 5. Head, Chestnut Bob Hair, Ears, Catchlight Eyes, Expressions & Mustard Felt Hat
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.935, 0.02);
    rig.add(headGroup);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.225, 28, 24), materials.explorerSkin);
    head.castShadow = true;
    head.receiveShadow = false;
    headGroup.add(head);

    [-1, 1].forEach((dir) => {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.048, 18, 14), materials.explorerSkin);
      ear.scale.set(0.55, 0.95, 0.85);
      ear.position.set(dir * 0.218, -0.01, -0.01);
      ear.receiveShadow = false;
      headGroup.add(ear);

      const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.038, 16, 12), materials.explorerBlush);
      cheek.scale.set(1.25, 0.72, 0.45);
      cheek.position.set(dir * 0.128, -0.045, 0.185);
      cheek.receiveShadow = false;
      headGroup.add(cheek);
    });

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.026, 16, 12), materials.explorerSkin);
    nose.position.set(0, -0.018, 0.226);
    headGroup.add(nose);

    const eyelids = [];
    const brows = [];
    const eyeSphereGeo = new THREE.SphereGeometry(0.035, 22, 18);
    const catchPrimaryGeo = new THREE.SphereGeometry(0.0115, 14, 12);
    const catchTinyGeo = new THREE.SphereGeometry(0.0055, 10, 10);
    const eyelidGeo = new THREE.SphereGeometry(0.038, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.52);
    const browGeo = new CaveTextures.RoundedBoxGeometry(0.064, 0.016, 0.018, 2, 0.006);

    [-1, 1].forEach((dir) => {
      const eyeSocket = new THREE.Group();
      eyeSocket.position.set(dir * 0.082, 0.012, 0.198);

      const iris = new THREE.Mesh(eyeSphereGeo, materials.eyeDark);
      const catch1 = new THREE.Mesh(catchPrimaryGeo, materials.eyeCatchlight);
      catch1.position.set(dir * 0.010, 0.012, 0.029);
      const catch2 = new THREE.Mesh(catchTinyGeo, materials.eyeCatchlight);
      catch2.position.set(-dir * 0.009, -0.010, 0.031);
      eyeSocket.add(iris, catch1, catch2);

      const lid = new THREE.Mesh(eyelidGeo, materials.explorerSkin);
      lid.rotation.x = -1.35;
      eyeSocket.add(lid);
      eyelids.push(lid);

      headGroup.add(eyeSocket);

      const brow = new THREE.Mesh(browGeo, materials.explorerHair);
      brow.position.set(dir * 0.084, 0.068, 0.205);
      brow.rotation.z = -dir * 0.08;
      headGroup.add(brow);
      brows.push(brow);
    });

    const mouthCalm = new THREE.Mesh(
      new THREE.TorusGeometry(0.034, 0.0075, 12, 20, Math.PI * 0.72),
      materials.explorerScarf
    );
    mouthCalm.position.set(0, -0.056, 0.208);
    mouthCalm.rotation.z = Math.PI * 1.14;
    headGroup.add(mouthCalm);

    const mouthHappy = new THREE.Mesh(
      new THREE.SphereGeometry(0.038, 18, 14),
      materials.explorerScarf
    );
    mouthHappy.scale.set(1.15, 0.78, 0.42);
    mouthHappy.position.set(0, -0.072, 0.212);
    mouthHappy.visible = false;
    headGroup.add(mouthHappy);

    const mouthCareful = new THREE.Mesh(
      new THREE.TorusGeometry(0.016, 0.006, 12, 16),
      materials.explorerScarf
    );
    mouthCareful.position.set(0, -0.074, 0.216);
    mouthCareful.visible = false;
    headGroup.add(mouthCareful);

    // Sculpted Warm Chestnut Bob Hair (receiveShadow = false so hat brim never blackens hair locks!)
    const hairGroup = new THREE.Group();
    headGroup.add(hairGroup);

    const hairSkullCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.232, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.65),
      materials.explorerHair
    );
    hairSkullCap.rotation.x = -0.24;
    hairSkullCap.receiveShadow = false;
    hairGroup.add(hairSkullCap);

    const backLockGeo = createOrganicLeafBladeGeometry(0.115, 0.24, -0.07, 0.025);
    for (let h = 0; h < 7; h++) {
      const ha = Math.PI * 0.62 + (h / 6) * Math.PI * 0.76;
      const lock = new THREE.Mesh(backLockGeo, materials.explorerHair);
      lock.position.set(Math.sin(ha) * 0.20, 0.05, Math.cos(ha) * 0.20);
      lock.rotation.set(Math.PI * 0.94, ha, (h - 3) * 0.06);
      lock.castShadow = true;
      lock.receiveShadow = false;
      hairGroup.add(lock);
    }

    [-1, 1].forEach((dir) => {
      const sideLock = new THREE.Mesh(createOrganicLeafBladeGeometry(0.078, 0.19, 0.05, 0.018), materials.explorerHair);
      sideLock.position.set(dir * 0.185, 0.06, 0.11);
      sideLock.rotation.set(Math.PI * 0.92, dir * 0.55, dir * 0.15);
      sideLock.receiveShadow = false;
      hairGroup.add(sideLock);
    });
    for (let b = -1; b <= 1; b++) {
      const bang = new THREE.Mesh(createOrganicLeafBladeGeometry(0.072, 0.12, 0.04, 0.015), materials.explorerHair);
      bang.position.set(b * 0.062, 0.125, 0.185);
      bang.rotation.set(Math.PI * 0.90, 0, b * 0.14);
      bang.receiveShadow = false;
      hairGroup.add(bang);
    }

    const hatGroup = new THREE.Group();
    hatGroup.position.set(0, 0.145, -0.015);
    hatGroup.rotation.x = -0.11;
    headGroup.add(hatGroup);

    const hatGeo = createLatheFromBottomToTop([
      [0.005, 0.0],
      [0.395, 0.005],
      [0.425, 0.032],
      [0.252, 0.068],
      [0.232, 0.22],
      [0.145, 0.31],
      [0.005, 0.34]
    ], 36);
    const hPos = hatGeo.attributes.position;
    for (let i = 0; i < hPos.count; i++) {
      const hx = hPos.getX(i);
      const hy = hPos.getY(i);
      const hz = hPos.getZ(i);
      const hr = Math.hypot(hx, hz);
      if (hr > 0.27) {
        hPos.setY(i, hy + Math.cos(Math.atan2(hz, hx) * 2.0) * 0.018);
      }
    }
    hatGeo.computeVertexNormals();
    const hatMesh = new THREE.Mesh(hatGeo, materials.explorerHat);
    hatMesh.castShadow = true;
    hatMesh.receiveShadow = false;
    hatGroup.add(hatMesh);

    const hatBand = new THREE.Mesh(
      createLatheFromBottomToTop([[0.238, 0.065], [0.254, 0.068], [0.249, 0.115], [0.235, 0.118]], 32),
      materials.explorerLeather
    );
    hatBand.receiveShadow = false;
    hatGroup.add(hatBand);

    // Brass buckle positioned on right-rear-side of hatband so it catches warm lantern glint in 3/4 view!
    const hatBuckle = new THREE.Mesh(
      new CaveTextures.RoundedBoxGeometry(0.068, 0.054, 0.026, 2, 0.008),
      materials.lanternBrass
    );
    hatBuckle.position.set(-0.205, 0.092, -0.135);
    hatBuckle.rotation.y = -0.96;
    hatGroup.add(hatBuckle);

    // 6. Expandable Glowing 12-Gem Backpack
    const backpackGroup = new THREE.Group();
    backpackGroup.position.set(0, 0.57, -0.275);
    rig.add(backpackGroup);

    const packMat = materials.backpackCloth.clone();
    const packBody = new THREE.Mesh(
      new CaveTextures.RoundedBoxGeometry(0.41, 0.43, 0.25, 3, 0.075),
      packMat
    );
    packBody.castShadow = true;
    packBody.receiveShadow = false;
    backpackGroup.add(packBody);

    const packFlap = new THREE.Mesh(
      new CaveTextures.RoundedBoxGeometry(0.43, 0.135, 0.27, 3, 0.055),
      materials.explorerLeather
    );
    packFlap.position.set(0, 0.175, -0.008);
    packFlap.castShadow = true;
    packFlap.receiveShadow = false;
    backpackGroup.add(packFlap);

    [-0.12, 0.12].forEach((bx) => {
      const strapV = new THREE.Mesh(
        new CaveTextures.RoundedBoxGeometry(0.038, 0.16, 0.03, 1, 0.008),
        materials.explorerLeather
      );
      strapV.position.set(bx, 0.11, -0.132);
      const clasp = new THREE.Mesh(
        new CaveTextures.RoundedBoxGeometry(0.048, 0.038, 0.034, 1, 0.008),
        materials.lanternBrass
      );
      clasp.position.set(bx, 0.05, -0.136);
      backpackGroup.add(strapV, clasp);
    });

    const backpackGemSlots = [];
    const miniGemGeo = createFacetedCrystalGeometry(0.040, 0.096, 0.012);
    miniGemGeo.rotateX(-Math.PI * 0.5);
    const bezelGeo = new THREE.TorusGeometry(0.038, 0.007, 10, 18);
    for (let i = 0; i < 12; i++) {
      const col = i % 4;
      const row = Math.floor(i / 4);
      const sx = -0.135 + col * 0.09;
      const sy = -0.115 + row * 0.088;

      const bezel = new THREE.Mesh(bezelGeo, materials.lanternBrass);
      bezel.position.set(sx, sy, -0.126);
      backpackGroup.add(bezel);

      const gMat = materials[GEM_TYPES[col].matKey];
      const slotMesh = new THREE.Mesh(miniGemGeo, gMat);
      slotMesh.position.set(sx, sy, -0.132);
      slotMesh.visible = false;
      backpackGroup.add(slotMesh);
      backpackGemSlots.push(slotMesh);
    }

    const backpackLight = new THREE.PointLight(CaveTextures.oklchToHex(0.75, 0.15, 86), 0.0, 4.4, 2.0);
    backpackLight.position.set(0, 0.0, -0.26);
    backpackGroup.add(backpackLight);

    // 7. Articulated Anatomical Left Arm (rig +X = screen LEFT when facing forward -Z_world!)
    const upperSleeveGeo = createLatheFromBottomToTop([
      [0.005, -0.185],
      [0.062, -0.18],
      [0.068, -0.06],
      [0.076, 0.0],
      [0.005, 0.02]
    ], 24);
    const cuffGeo = new THREE.TorusGeometry(0.058, 0.015, 14, 24);
    cuffGeo.rotateX(Math.PI * 0.5);
    const forearmGeo = createLatheFromBottomToTop([
      [0.005, -0.185],
      [0.042, -0.175],
      [0.050, -0.03],
      [0.005, 0.01]
    ], 24);

    const leftShoulder = new THREE.Group();
    leftShoulder.position.set(0.23, 0.69, 0.02);
    leftShoulder.rotation.z = 0.24;
    rig.add(leftShoulder);

    const leftUpperMesh = new THREE.Mesh(upperSleeveGeo, materials.explorerCloak);
    leftUpperMesh.castShadow = true;
    leftUpperMesh.receiveShadow = false;
    leftShoulder.add(leftUpperMesh);

    const leftElbow = new THREE.Group();
    leftElbow.position.set(0, -0.18, 0);
    leftElbow.rotation.x = -0.34;
    leftShoulder.add(leftElbow);

    const leftCuff = new THREE.Mesh(cuffGeo, materials.explorerTunic);
    const leftForearmMesh = new THREE.Mesh(forearmGeo, materials.explorerSkin);
    leftForearmMesh.castShadow = true;
    leftForearmMesh.receiveShadow = false;
    const leftHand = new THREE.Mesh(new THREE.SphereGeometry(0.052, 20, 16), materials.explorerSkin);
    leftHand.scale.set(0.95, 1.08, 0.85);
    leftHand.position.set(0, -0.19, 0.0);
    const leftThumb = new THREE.Mesh(new THREE.SphereGeometry(0.022, 14, 12), materials.explorerSkin);
    leftThumb.scale.set(0.8, 1.3, 0.8);
    leftThumb.position.set(-0.038, -0.18, 0.024);
    leftElbow.add(leftCuff, leftForearmMesh, leftHand, leftThumb);

    // 8. Articulated Anatomical Right Arm (rig -X = screen RIGHT when walking forward -Z_world!)
    // Open lateral hold pose places the glass lantern clearly outside the right torso silhouette (world x ~ +0.46m, y ~ 0.34m)
    const rightShoulder = new THREE.Group();
    rightShoulder.position.set(-0.25, 0.70, -0.01);
    rightShoulder.rotation.set(-0.48, -0.22, -0.58);
    rig.add(rightShoulder);

    const rightUpperMesh = new THREE.Mesh(upperSleeveGeo, materials.explorerCloak);
    rightUpperMesh.castShadow = true;
    rightUpperMesh.receiveShadow = false;
    rightShoulder.add(rightUpperMesh);

    const rightElbow = new THREE.Group();
    rightElbow.position.set(0, -0.18, 0);
    rightElbow.rotation.set(-0.80, -0.06, -0.12);
    rightShoulder.add(rightElbow);

    const rightCuff = new THREE.Mesh(cuffGeo, materials.explorerTunic);
    const rightForearmMesh = new THREE.Mesh(forearmGeo, materials.explorerSkin);
    rightForearmMesh.castShadow = true;
    rightForearmMesh.receiveShadow = false;
    rightElbow.add(rightCuff, rightForearmMesh);

    const rightWristGrip = new THREE.Group();
    rightWristGrip.position.set(0, -0.19, 0.0);
    rightElbow.add(rightWristGrip);

    const gripPalm = new THREE.Mesh(new THREE.SphereGeometry(0.054, 20, 16), materials.explorerSkin);
    gripPalm.scale.set(1.02, 0.88, 1.12);
    const gripFingers = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.018, 14, 20, Math.PI * 1.25), materials.explorerSkin);
    gripFingers.rotation.y = Math.PI * 0.5;
    gripFingers.position.set(0, -0.010, 0.012);
    const gripThumb = new THREE.Mesh(new THREE.SphereGeometry(0.024, 14, 12), materials.explorerSkin);
    gripThumb.scale.set(0.85, 0.85, 1.35);
    gripThumb.position.set(0.038, 0.004, 0.022);
    rightWristGrip.add(gripPalm, gripFingers, gripThumb);

    // Short-range Right-Shoulder Lantern Rim / Bounce Light (illuminates lantern-side hat/hair/scarf/poncho/pack, leaves left side in cave shadow!)
    const lanternBounceLight = new THREE.PointLight(CaveTextures.oklchToHex(0.85, 0.145, 96), 2.35, 2.25, 2.0);
    lanternBounceLight.castShadow = false;
    lanternBounceLight.position.set(-0.54, 1.26, -0.28);
    rig.add(lanternBounceLight);

    // Pendulum suspension pivot inside gripped hand -> aligned to world vertical gravity in main.js
    const lanternPendulumPivot = new THREE.Group();
    lanternPendulumPivot.position.set(0, -0.008, 0.012);
    rightWristGrip.add(lanternPendulumPivot);

    const lanternJarGroup = new THREE.Group();
    lanternJarGroup.position.set(0, -0.225, 0);
    lanternPendulumPivot.add(lanternJarGroup);

    const bail = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.013, 16, 28, Math.PI), materials.lanternBrass);
    bail.position.y = 0.13;
    bail.castShadow = false;
    lanternJarGroup.add(bail);

    const capGeo = createLatheFromBottomToTop([
      [0.005, 0.095],
      [0.106, 0.098],
      [0.118, 0.122],
      [0.072, 0.156],
      [0.048, 0.185],
      [0.062, 0.195],
      [0.005, 0.208]
    ], 28);
    const jarCap = new THREE.Mesh(capGeo, materials.lanternBrass);
    jarCap.castShadow = false;
    lanternJarGroup.add(jarCap);

    const baseGeo = createLatheFromBottomToTop([
      [0.005, -0.148],
      [0.110, -0.146],
      [0.116, -0.118],
      [0.096, -0.110],
      [0.005, -0.108]
    ], 28);
    const jarBase = new THREE.Mesh(baseGeo, materials.lanternBrass);
    jarBase.castShadow = false;
    lanternJarGroup.add(jarBase);

    const cageRodGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.22, 10);
    for (let r = 0; r < 4; r++) {
      const ra = (r + 0.5) * Math.PI * 0.5;
      const rod = new THREE.Mesh(cageRodGeo, materials.lanternBrass);
      rod.position.set(Math.cos(ra) * 0.108, -0.008, Math.sin(ra) * 0.108);
      rod.castShadow = false;
      lanternJarGroup.add(rod);
    }

    const glassGeo = createLatheFromBottomToTop([
      [0.005, -0.112],
      [0.098, -0.110],
      [0.108, -0.015],
      [0.102, 0.094],
      [0.005, 0.098]
    ], 32);
    const jarGlass = new THREE.Mesh(glassGeo, materials.lanternGlass);
    jarGlass.castShadow = false;
    jarGlass.renderOrder = 3;
    lanternJarGroup.add(jarGlass);

    // Warm Golden-Chartreuse Lantern PointLight (hue = 94, blending 36 jar fireflies + brass frame!)
    const lanternLight = new THREE.PointLight(CaveTextures.oklchToHex(0.85, 0.150, 94), 7.6, 10.5, 2.0);
    lanternLight.position.set(0, 0.01, 0);
    lanternLight.castShadow = true;
    lanternLight.shadow.mapSize.set(1024, 1024);
    lanternLight.shadow.camera.near = 0.18;
    lanternLight.shadow.camera.far = 18.0;
    lanternLight.shadow.bias = -0.0006;
    if ('normalBias' in lanternLight.shadow) {
      lanternLight.shadow.normalBias = 0.018;
    }
    lanternJarGroup.add(lanternLight);

    // Aimable Directional Lantern Beam SpotLight
    const beamSpot = new THREE.SpotLight(CaveTextures.oklchToHex(0.86, 0.145, 96), 0.0, 15.0, Math.PI / 5.2, 0.55, 1.8);
    beamSpot.position.set(0, 0.03, 0);
    beamSpot.castShadow = false;
    beamSpot.shadow.mapSize.set(1024, 1024);
    beamSpot.shadow.camera.near = 0.25;
    beamSpot.shadow.camera.far = 18.0;
    beamSpot.shadow.bias = -0.0008;
    if ('normalBias' in beamSpot.shadow) {
      beamSpot.shadow.normalBias = 0.015;
    }
    const beamTarget = new THREE.Object3D();
    beamTarget.position.set(0, 0.0, -5.0);
    lanternJarGroup.add(beamSpot);
    root.add(beamTarget);
    beamSpot.target = beamTarget;

    // Soft Silhouette-Fading Volumetric Beam Cone (16 height segments + -PI/2 rotation so +Z points forward at lookAt target!)
    const coneGeo = new THREE.ConeGeometry(1.55, 6.2, 32, 16, true);
    coneGeo.translate(0, -3.1, 0);
    coneGeo.rotateX(-Math.PI * 0.5);
    const beamConeMesh = new THREE.Mesh(coneGeo, materials.lanternBeamCone);
    beamConeMesh.visible = false;
    beamConeMesh.renderOrder = 4;
    lanternJarGroup.add(beamConeMesh);

    return {
      root,
      rig,
      headGroup,
      eyelids,
      brows,
      mouthCalm,
      mouthHappy,
      mouthCareful,
      scarfTailL,
      scarfTailR,
      legPivotL: legLeft.hipPivot,
      legPivotR: legRight.hipPivot,
      bootL: legLeft.bootGroup,
      bootR: legRight.bootGroup,
      backpackGroup,
      packMat,
      backpackGemSlots,
      backpackLight,
      rightShoulder,
      rightElbow,
      rightWristGrip,
      leftShoulder,
      leftElbow,
      lanternArm: rightShoulder,
      lanternPendulumPivot,
      lanternJarGroup,
      lanternLight,
      lanternBounceLight,
      beamSpot,
      beamTarget,
      beamConeMesh,
      ao,
      footAOL,
      footAOR
    };
  }

  // ---------------------------------------------------------------------------
  // Build Complete 3-Stage 3D Cavern World
  // ---------------------------------------------------------------------------
  function buildCaveWorld(scene, materials) {
    const worldGroup = new THREE.Group();
    scene.add(worldGroup);
    const dummy = new THREE.Object3D();
    const colorTmp = new THREE.Color();

    // 1. Deep Abyssal Safety Sky Vault
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(148, 28, 20), materials.skyVault);
    skyDome.position.set(0, 0, -48);
    scene.add(skyDome);

    // 2. Sculpted Cavern Base Floor with Vertex-Color Ambient Occlusion
    const floorGeo = new THREE.PlaneGeometry(24, 130, 76, 228);
    floorGeo.rotateX(-Math.PI / 2);
    const posAttr = floorGeo.attributes.position;
    const floorColors = new Float32Array(posAttr.count * 3);

    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i) - 48;
      posAttr.setZ(i, z);
      const y = getFloorHeight(x, z);
      posAttr.setY(i, y);

      const absX = Math.abs(x);
      let aoShade = 0.94 - smoothstepLocal(2.6, 6.4, absX) * 0.56;
      if (y < -0.25) {
        aoShade *= Math.max(0.16, 1.0 + y * 0.34);
      }
      const patch = 0.90 + 0.14 * Math.sin(x * 0.55 - z * 0.22);
      const vShade = Math.max(0.10, Math.min(1.0, aoShade * patch));
      floorColors[i * 3] = vShade * 0.98;
      floorColors[i * 3 + 1] = vShade * 0.97;
      floorColors[i * 3 + 2] = vShade * 0.94;
    }
    floorGeo.setAttribute('color', new THREE.BufferAttribute(floorColors, 3));
    floorGeo.computeVertexNormals();
    const floorMesh = new THREE.Mesh(floorGeo, materials.caveGround);
    floorMesh.receiveShadow = true;
    worldGroup.add(floorMesh);

    // Shared Ceiling Vault Surface Evaluator (shared by ceilingMesh AND 220 ceiling glowworm constellations!)
    function evaluateCeilingVaultPoint(fu, z, outPt) {
      const toStage2 = smoothstepLocal(-21.0, -31.0, z);
      const toStage3 = smoothstepLocal(-62.0, -72.0, z);
      const apseClose = smoothstepLocal(-105.0, -113.8, z);

      let crownH = 5.25 + toStage2 * 2.85 + toStage3 * 3.95;
      crownH += Math.sin(z * 0.24) * 0.45 + Math.cos(z * 0.53) * 0.28;
      crownH *= (1.0 - apseClose * 0.88);

      let halfSpanX = 7.4 + toStage2 * 2.1 + toStage3 * 1.4;
      halfSpanX *= (1.0 - apseClose * 0.85);

      const archTheta = fu * Math.PI;
      const cosT = Math.cos(archTheta);
      const sinT = Math.sin(archTheta);

      const rib =
        Math.sin(z * 0.42 + archTheta * 3.0) * 0.42 +
        Math.cos(z * 0.88 - archTheta * 5.0) * 0.26 +
        Math.sin(z * 1.65 + archTheta * 9.0) * 0.14;
      const pocket = Math.max(0, Math.sin(z * 0.61 + archTheta * 4.0));

      outPt.x = cosT * (halfSpanX + rib * 0.55);
      outPt.y = -0.9 + Math.pow(sinT, 0.76) * (crownH + 0.9) + rib * 0.48 * sinT;
      outPt.z = z;
      outPt.sinT = sinT;
      outPt.pocket = pocket;
      outPt.archTheta = archTheta;
      return outPt;
    }

    // 3. Continuous 3-Stage 3D Cave Ceiling Dome + Stage 2 Moonlit Emerald Skylight Fissures + 220 Ceiling Glowworms
    (function buildCaveCeilingAndGlowworms() {
      const uSegs = 44;
      const vSegs = 176;
      const verts = [];
      const uvs = [];
      const cols = [];
      const indices = [];
      const pt = { x: 0, y: 0, z: 0, sinT: 0, pocket: 0, archTheta: 0 };

      for (let iv = 0; iv <= vSegs; iv++) {
        const fv = iv / vSegs;
        const z = 16.0 - fv * 130.0;

        for (let iu = 0; iu <= uSegs; iu++) {
          const fu = iu / uSegs;
          evaluateCeilingVaultPoint(fu, z, pt);

          verts.push(pt.x, pt.y, pt.z);
          uvs.push(fu * 5.5, fv * 22.0);

          let cR = 0.24 + (1.0 - pt.sinT) * 0.34 - pt.pocket * 0.15;
          let cG = 0.24 + (1.0 - pt.sinT) * 0.33 - pt.pocket * 0.15;
          let cB = 0.23 + (1.0 - pt.sinT) * 0.31 - pt.pocket * 0.14;

          // Stage 2 high ceiling skylight fissures leaking subtle moonlit emerald-jade (hue ~ 156)!
          if (z < -30 && z > -61 && Math.abs(pt.archTheta - Math.PI * 0.5) < 0.24) {
            const skyPulse = Math.pow(Math.max(0, Math.sin((z + 30) * 0.38)), 6.0);
            cR += skyPulse * 0.16;
            cG += skyPulse * 0.44;
            cB += skyPulse * 0.32;
          }

          cols.push(
            Math.max(0.04, Math.min(0.95, cR)),
            Math.max(0.04, Math.min(0.95, cG)),
            Math.max(0.04, Math.min(0.95, cB))
          );
        }
      }

      const stride = uSegs + 1;
      for (let iv = 0; iv < vSegs; iv++) {
        for (let iu = 0; iu < uSegs; iu++) {
          const a = iv * stride + iu;
          const b = a + 1;
          const c = (iv + 1) * stride + iu;
          const d = c + 1;
          indices.push(a, b, c);
          indices.push(b, d, c);
        }
      }

      const ceilGeo = new THREE.BufferGeometry();
      ceilGeo.setIndex(indices);
      ceilGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      ceilGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      ceilGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      ceilGeo.computeVertexNormals();

      const ceilingMesh = new THREE.Mesh(ceilGeo, materials.caveCeiling);
      ceilingMesh.receiveShadow = true;
      worldGroup.add(ceilingMesh);

      // Stage 2 Distant Ceiling Skylight Fissure Glow Slits (harmonized moonlit emerald-jade hue = 156) + lake water reflections
      const skySlitMat = new THREE.MeshBasicMaterial({
        color: CaveTextures.oklchToHex(0.62, 0.09, 156),
        transparent: true,
        opacity: 0.38,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: true
      });
      const lakeSkyPoolMat = materials.puddleReflectGlow.clone();
      lakeSkyPoolMat.color.setHex(CaveTextures.oklchToHex(0.64, 0.11, 156));
      lakeSkyPoolMat.opacity = 0.16;
      const lakeSkyQuad = new THREE.PlaneGeometry(3.2, 2.2);
      lakeSkyQuad.rotateX(-Math.PI / 2);

      [-34.5, -45.5, -54.5].forEach((sz, idx) => {
        const sx = (idx - 1) * 1.1;
        const slit = new THREE.Mesh(createJaggedFissureGeometry(), skySlitMat);
        slit.position.set(sx, 8.35, sz);
        slit.rotation.set(Math.PI * 0.5, 0, 0.35 + idx * 0.4);
        slit.scale.set(2.4, 3.6, 1.0);
        worldGroup.add(slit);

        const waterPool = new THREE.Mesh(lakeSkyQuad, lakeSkyPoolMat);
        waterPool.position.set(sx * 0.85, -0.206, sz);
        waterPool.renderOrder = 3;
        worldGroup.add(waterPool);
      });

      // 220 Ceiling Glowworm (Hikarigoke / Cave Glowworm) Constellations eliminating empty black background at top/depth!
      const GLOWWORM_COUNT = 220;
      const gwCoreGeo = new THREE.SphereGeometry(0.024, 8, 6);
      const gwCoreMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        fog: true,
        toneMapped: true
      });
      const gwHaloGeo = new THREE.PlaneGeometry(0.22, 0.22);
      const gwHaloMat = new THREE.MeshBasicMaterial({
        map: materials.fireflyHalo.map,
        color: 0xffffff,
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: true,
        toneMapped: true,
        side: THREE.DoubleSide
      });

      const gwCores = new THREE.InstancedMesh(gwCoreGeo, gwCoreMat, GLOWWORM_COUNT);
      const gwHalos = new THREE.InstancedMesh(gwHaloGeo, gwHaloMat, GLOWWORM_COUNT);
      gwCores.castShadow = gwHalos.castShadow = false;

      for (let i = 0; i < GLOWWORM_COUNT; i++) {
        const strand = i % 5;
        const frac = i / GLOWWORM_COUNT;
        const gz = 10.0 - frac * 119.5 + (seededHash(i * 5.7) - 0.5) * 1.4;
        // Sinuous constellation veins across upper ceiling vault (fu in 0.26 .. 0.74)
        const baseFu = 0.30 + (strand / 4) * 0.40 + Math.sin(gz * 0.14 + strand * 1.3) * 0.07;
        const fu = Math.max(0.22, Math.min(0.78, baseFu + (seededHash(i * 9.3) - 0.5) * 0.045));
        evaluateCeilingVaultPoint(fu, gz, pt);

        const gx = pt.x;
        const gy = pt.y - 0.11;
        const sc = 0.70 + seededHash(i * 13.1) * 0.75;

        dummy.position.set(gx, gy, gz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        gwCores.setMatrixAt(i, dummy.matrix);

        // Slight tilt facing downward-forward toward rear camera
        dummy.rotation.set(0.52, 0, 0);
        dummy.scale.set(sc, sc, 1.0);
        dummy.updateMatrix();
        gwHalos.setMatrixAt(i, dummy.matrix);

        const gwHue = 124 + seededHash(i * 3.9) * 16;
        const gwL = 0.74 + seededHash(i * 7.7) * 0.16;
        colorTmp.setHex(CaveTextures.oklchToHex(gwL, 0.20, gwHue));
        gwCores.setColorAt(i, colorTmp);
        gwHalos.setColorAt(i, colorTmp);
      }
      gwCores.instanceMatrix.needsUpdate = true;
      gwHalos.instanceMatrix.needsUpdate = true;
      if (gwCores.instanceColor) gwCores.instanceColor.needsUpdate = true;
      if (gwHalos.instanceColor) gwHalos.instanceColor.needsUpdate = true;
      worldGroup.add(gwCores, gwHalos);
    })();

    // 4. Multi-Hierarchy Rock Formations (4 Sculpted Creased-Normal Prototypes + Portal Arch Buttresses)
    const rockProtoWall = createSculptedRockPrototype(0);
    const rockProtoButtress = createSculptedRockPrototype(1);
    const rockProtoTalus = createSculptedRockPrototype(2);
    const rockProtoArch = createSculptedRockPrototype(3);

    // Natural sedimentary cave rock tints: 55% ochre-brown travertine/sandstone, 30% dark umber-brown, 15% mossy warm-gray
    const applyRockTint = (instMesh, idx, seed, darkBias = 0) => {
      const roll = seededHash(seed * 3.7);
      let hue, C, L;
      if (roll < 0.55) {
        hue = 56 + seededHash(seed + 1.1) * 22;
        C = 0.048 + seededHash(seed + 4.2) * 0.024;
        L = Math.max(0.28, 0.56 + seededHash(seed + 5.9) * 0.20 - darkBias);
      } else if (roll < 0.85) {
        hue = 38 + seededHash(seed + 2.3) * 18;
        C = 0.038 + seededHash(seed + 6.4) * 0.020;
        L = Math.max(0.24, 0.46 + seededHash(seed + 7.1) * 0.18 - darkBias);
      } else {
        hue = 105 + seededHash(seed + 3.7) * 30;
        C = 0.022 + seededHash(seed + 8.5) * 0.016;
        L = Math.max(0.26, 0.50 + seededHash(seed + 9.3) * 0.18 - darkBias);
      }
      colorTmp.setHex(CaveTextures.oklchToHex(L, C, hue));
      instMesh.setColorAt(idx, colorTmp);
    };

    // (4a) 44 Macro Cliff Wall Slabs (|x| = 5.5 .. 8.6m)
    const WALL_SLAB_COUNT = 44;
    const rockWallInstances = new THREE.InstancedMesh(rockProtoWall, materials.caveRock, WALL_SLAB_COUNT);
    rockWallInstances.castShadow = false;
    rockWallInstances.receiveShadow = true;
    for (let i = 0; i < WALL_SLAB_COUNT; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const pairIdx = (i / 2) | 0;
      const z = 12.0 - (pairIdx / (WALL_SLAB_COUNT / 2 - 1)) * 120.0 + (seededHash(i * 7.1) - 0.5) * 2.4;
      const inLake = z < -27.5 && z > -65.0;
      const x = side * ((inLake ? 6.8 : 5.7) + seededHash(i * 11.3) * 1.6);
      const sy = 3.4 + seededHash(i * 17.9) * 2.4;
      const sx = 2.8 + seededHash(i * 5.3) * 1.9;
      const sz = 2.6 + seededHash(i * 19.1) * 1.6;
      const y = getFloorHeight(side * 4.5, z) + sy * 0.52;

      dummy.position.set(x, y, z);
      dummy.rotation.set(
        (seededHash(i * 3.1) - 0.5) * 0.26,
        seededHash(i * 9.7) * Math.PI * 2,
        side * (0.08 + seededHash(i * 13.3) * 0.18)
      );
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      rockWallInstances.setMatrixAt(i, dummy.matrix);
      applyRockTint(rockWallInstances, i, i + 10);
    }
    rockWallInstances.instanceMatrix.needsUpdate = true;
    if (rockWallInstances.instanceColor) rockWallInstances.instanceColor.needsUpdate = true;
    worldGroup.add(rockWallInstances);

    // (4b) 52 Midground Alternating Rock Ledges & Buttresses
    const BUTTRESS_COUNT = 52;
    const rockButtressInstances = new THREE.InstancedMesh(rockProtoButtress, materials.caveRock, BUTTRESS_COUNT);
    rockButtressInstances.castShadow = true;
    rockButtressInstances.receiveShadow = true;
    for (let i = 0; i < BUTTRESS_COUNT; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const z = 9.5 - (i / (BUTTRESS_COUNT - 1)) * 113.0;

      const inS1RightSneak = side > 0 && z < -13.8 && z > -25.2;
      const inS2RightSneak = side > 0 && z < -50.5 && z > -61.5;
      const inS3Bridges = z < -81.0 && z > -96.2;

      let x = side * (3.35 + seededHash(i * 8.7) * 1.45);
      let sx = 1.35 + seededHash(i * 4.9) * 1.15;
      let sy = 1.05 + seededHash(i * 6.3) * 1.30;
      let sz = 1.50 + seededHash(i * 12.1) * 1.20;
      let y = getFloorHeight(x, z) + sy * 0.42;

      if (inS1RightSneak || inS2RightSneak || inS3Bridges) {
        x = side * (3.2 + seededHash(i * 3.9) * 1.3);
        y = 3.15 + seededHash(i * 15.7) * 0.95;
        sy = 0.95 + seededHash(i * 2.7) * 0.65;
      } else if (z < -27.5 && z > -65.0) {
        x = side * (4.15 + seededHash(i * 5.7) * 1.35);
        y = -0.35 + sy * 0.48;
      }

      dummy.position.set(x, y, z);
      dummy.rotation.set(
        (seededHash(i * 7.7) - 0.5) * 0.24,
        seededHash(i * 14.3) * Math.PI * 2,
        -side * (0.12 + seededHash(i * 5.1) * 0.20)
      );
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      rockButtressInstances.setMatrixAt(i, dummy.matrix);
      applyRockTint(rockButtressInstances, i, i + 200);
    }
    rockButtressInstances.instanceMatrix.needsUpdate = true;
    if (rockButtressInstances.instanceColor) rockButtressInstances.instanceColor.needsUpdate = true;
    worldGroup.add(rockButtressInstances);

    // (4c) 16 Asymmetric Transverse Overhead Rock Arch Ribs (individually varied keystones & haunches — zero clone look!)
    const ARCH_COUNT = 16;
    const ARCH_STONES = ARCH_COUNT * 3;
    const archRibInstances = new THREE.InstancedMesh(rockProtoArch, materials.caveRock, ARCH_STONES);
    archRibInstances.castShadow = true;
    archRibInstances.receiveShadow = true;
    const archZList = [5.2, -2.5, -10.5, -18.4, -26.4, -34.0, -43.0, -51.5, -58.2, -65.8, -72.5, -79.5, -86.1, -93.0, -100.8, -106.5];
    for (let a = 0; a < ARCH_COUNT; a++) {
      const az = archZList[a] + (seededHash(a * 3.7) - 0.5) * 0.55;
      const isS2 = az < -26.5 && az >= -65.8;
      const isS3 = az < -65.8;
      const archH = isS3
        ? (6.7 + seededHash(a * 5.1) * 1.9)
        : (isS2 ? (5.6 + seededHash(a * 5.1) * 1.2) : (4.25 + seededHash(a * 5.1) * 0.85));
      const span = isS3 ? 5.6 : (isS2 ? 5.8 : 4.5);
      const asym = (a % 2 === 0 ? 1 : -1) * (0.28 + seededHash(a * 9.3) * 0.42);

      const subSpecs = [
        {
          x: -span * (0.68 + seededHash(a * 2.1) * 0.12),
          y: archH - 0.65 - seededHash(a * 4.7) * 0.45,
          rz: -0.50 - seededHash(a * 6.3) * 0.22,
          sx: 1.95 + seededHash(a * 8.1) * 0.55,
          sy: 1.0 + seededHash(a * 10.3) * 0.35,
          sz: 1.2 + seededHash(a * 11.7) * 0.4
        },
        {
          x: asym,
          y: archH + (seededHash(a * 7.9) - 0.5) * 0.22,
          rz: (a % 2 === 0 ? 0.09 : -0.11) + (seededHash(a * 12.9) - 0.5) * 0.12,
          sx: 2.35 + seededHash(a * 14.1) * 0.60,
          sy: 0.92 + seededHash(a * 15.3) * 0.32,
          sz: 1.28 + seededHash(a * 16.7) * 0.42
        },
        {
          x: span * (0.68 + seededHash(a * 3.3) * 0.12),
          y: archH - 0.65 - seededHash(a * 5.9) * 0.45,
          rz: 0.50 + seededHash(a * 7.1) * 0.22,
          sx: 1.95 + seededHash(a * 9.9) * 0.55,
          sy: 1.0 + seededHash(a * 11.1) * 0.35,
          sz: 1.2 + seededHash(a * 13.5) * 0.4
        }
      ];
      for (let k = 0; k < 3; k++) {
        const idx = a * 3 + k;
        const sp = subSpecs[k];
        dummy.position.set(sp.x, sp.y, az + (k - 1) * 0.14);
        dummy.rotation.set((seededHash(idx * 4.1) - 0.5) * 0.22, (seededHash(idx * 6.7) - 0.5) * 0.48, sp.rz);
        dummy.scale.set(sp.sx, sp.sy, sp.sz);
        dummy.updateMatrix();
        archRibInstances.setMatrixAt(idx, dummy.matrix);
        applyRockTint(archRibInstances, idx, idx + 400, 0.08);
      }
    }
    archRibInstances.instanceMatrix.needsUpdate = true;
    if (archRibInstances.instanceColor) archRibInstances.instanceColor.needsUpdate = true;
    worldGroup.add(archRibInstances);

    // (4d) Stage Boundary Portal Arch Buttresses (Z = -25.5 Lake Portal & Z = -65.0 Cathedral Portal)
    // Creates strong foreground/midground/background silhouette layering framing distant lake & cathedral glow!
    const portalSpecs = [
      // Stage 1 -> Stage 2 Subterranean Lake Portal (Z ~ -25.5, clear central dock passage x in [-2.3, +2.3])
      { x: -3.55, y: 1.65, z: -25.5, rx: 0.08, ry: 0.42, rz: -0.24, sx: 1.65, sy: 2.85, sz: 1.55 },
      { x: 3.65,  y: 1.75, z: -25.4, rx: -0.06, ry: -0.55, rz: 0.22, sx: 1.58, sy: 2.95, sz: 1.52 },
      { x: -1.85, y: 3.95, z: -25.5, rx: 0.12, ry: 0.18, rz: -0.68, sx: 2.15, sy: 1.15, sz: 1.45 },
      { x: 1.95,  y: 4.08, z: -25.4, rx: -0.10, ry: -0.22, rz: 0.64, sx: 2.25, sy: 1.10, sz: 1.42 },
      // Stage 2 -> Stage 3 Grand Crystal Hall Portal (Z ~ -65.0, clear exit dock passage x in [-2.4, +2.4])
      { x: -3.85, y: 1.95, z: -65.0, rx: 0.06, ry: 0.36, rz: -0.20, sx: 1.85, sy: 3.45, sz: 1.68 },
      { x: 3.75,  y: 1.88, z: -65.1, rx: -0.08, ry: -0.44, rz: 0.22, sx: 1.80, sy: 3.35, sz: 1.65 },
      { x: -2.05, y: 4.85, z: -65.0, rx: 0.10, ry: 0.20, rz: -0.62, sx: 2.45, sy: 1.25, sz: 1.55 },
      { x: 2.15,  y: 4.98, z: -65.1, rx: -0.09, ry: -0.18, rz: 0.58, sx: 2.40, sy: 1.22, sz: 1.52 }
    ];
    const portalInstances = new THREE.InstancedMesh(rockProtoWall, materials.caveRock, portalSpecs.length);
    portalInstances.castShadow = true;
    portalInstances.receiveShadow = true;
    for (let i = 0; i < portalSpecs.length; i++) {
      const ps = portalSpecs[i];
      dummy.position.set(ps.x, ps.y, ps.z);
      dummy.rotation.set(ps.rx, ps.ry, ps.rz);
      dummy.scale.set(ps.sx, ps.sy, ps.sz);
      dummy.updateMatrix();
      portalInstances.setMatrixAt(i, dummy.matrix);
      applyRockTint(portalInstances, i, i + 920, 0.10);
    }
    portalInstances.instanceMatrix.needsUpdate = true;
    if (portalInstances.instanceColor) portalInstances.instanceColor.needsUpdate = true;
    worldGroup.add(portalInstances);

    // (4e) 110 Wall-Base & Pedestal Scree / Talus Boulders
    const TALUS_COUNT = 110;
    const talusInstances = new THREE.InstancedMesh(rockProtoTalus, materials.caveRock, TALUS_COUNT);
    talusInstances.castShadow = false;
    talusInstances.receiveShadow = true;
    for (let i = 0; i < TALUS_COUNT; i++) {
      const clusterId = (i / 4) | 0;
      const inClusterIdx = i % 4;
      const side = clusterId % 2 === 0 ? -1 : 1;
      let cz = 8.2 - (clusterId / 27) * 110.0;
      if (cz < -27.2 && cz > -65.2) {
        cz = (clusterId % 2 === 0) ? (-25.6 - (clusterId % 3) * 0.6) : (-66.2 - (clusterId % 4) * 1.2);
      }
      const cx = side * (3.85 + seededHash(clusterId * 9.1) * 1.55);
      const x = cx + (seededHash(i * 5.7) - 0.5) * 0.95;
      const z = cz + (seededHash(i * 8.3) - 0.5) * 1.05;
      const sBase = inClusterIdx === 0
        ? (0.58 + seededHash(i * 3.3) * 0.27)
        : (0.24 + seededHash(i * 11.9) * 0.28);
      const sy = sBase * (0.62 + seededHash(i * 7.5) * 0.35);
      const y = getFloorHeight(x, z) + sy * 0.38;

      dummy.position.set(x, y, z);
      dummy.rotation.set(seededHash(i * 2.1) * 0.5, seededHash(i * 6.9) * Math.PI * 2, seededHash(i * 4.7) * 0.5);
      dummy.scale.set(sBase, sy, sBase * (0.85 + seededHash(i * 13.1) * 0.35));
      dummy.updateMatrix();
      talusInstances.setMatrixAt(i, dummy.matrix);
      applyRockTint(talusInstances, i, i + 700, 0.05);
    }
    talusInstances.instanceMatrix.needsUpdate = true;
    if (talusInstances.instanceColor) talusInstances.instanceColor.needsUpdate = true;
    worldGroup.add(talusInstances);

    // 5. Midground Puddle Coordinates
    const puddleCoords = [
      { x: 0.55,  z: 2.5,   rx: 0.95, rz: 0.78 },
      { x: -0.85, z: -1.6,  rx: 1.18, rz: 0.92 },
      { x: 0.75,  z: -5.8,  rx: 1.05, rz: 0.86 },
      { x: -0.60, z: -10.5, rx: 1.32, rz: 1.02 },
      { x: 0.88,  z: -13.7, rx: 0.98, rz: 0.82 },
      { x: 3.05,  z: -17.1, rx: 0.86, rz: 0.76 },
      { x: -0.25, z: -25.1, rx: 1.24, rz: 0.90 },
      { x: 0.42,  z: -67.8, rx: 1.28, rz: 0.96 },
      { x: -1.05, z: -72.0, rx: 1.15, rz: 0.88 },
      { x: 0.92,  z: -76.8, rx: 1.38, rz: 1.05 },
      { x: -0.68, z: -81.0, rx: 1.12, rz: 0.86 },
      { x: 0.15,  z: -96.4, rx: 1.45, rz: 1.08 }
    ];

    // 6. 300 Route-Aligned Staggered Stepping Stones (沢飛び・千鳥・延段 Layout — Zero Random Off-Path Scatter!)
    const flagGeos = [
      createIrregularFlagstoneGeometry(5, 11.4),
      createIrregularFlagstoneGeometry(6, 29.8),
      createIrregularFlagstoneGeometry(7, 53.2)
    ];
    const flagSides = [5, 6, 7];
    const flagBuckets = [[], [], []];

    const candidateStones = [];
    const tryAddPathStone = (x, z, radius, tangentYaw, stepIdx, seed, minGapFactor = 0.46) => {
      // Skip Stage 1 open chasm (left of sneak tunnel) & Stage 2 lake & Stage 3 chasm
      if (z < -18.25 && z > -24.05 && x < 2.22) return false;
      if (z < -26.55 && z > -66.05) return false;
      if (z < -86.05 && z > -95.25) return false;

      for (let j = candidateStones.length - 1; j >= 0; j--) {
        const other = candidateStones[j];
        if (Math.abs(other.z - z) > 1.9) continue;
        const minDist = (radius + other.radius) * minGapFactor + 0.065;
        const dx = other.x - x;
        const dz = other.z - z;
        if (dx * dx + dz * dz < minDist * minDist) {
          return false;
        }
      }
      candidateStones.push({ x, z, radius, tangentYaw, stepIdx, seed });
      return true;
    };

    // (6a) Place 6 Key Threshold Slabs (役石, radius 0.96 .. 1.08m) at major forks & bridge/dock heads
    const thresholdSpecs = [
      { x: 0.0,   z: 6.55,   yaw: Math.PI, seed: 101 },
      { x: 0.20,  z: -12.40, yaw: Math.PI, seed: 102 },
      { x: -0.80, z: -18.10, yaw: Math.PI, seed: 103 },
      { x: 0.0,   z: -26.25, yaw: Math.PI, seed: 104 },
      { x: 0.0,   z: -66.35, yaw: Math.PI, seed: 105 },
      { x: 0.0,   z: -80.20, yaw: Math.PI, seed: 106 }
    ];
    for (let t = 0; t < thresholdSpecs.length; t++) {
      const ts = thresholdSpecs[t];
      const rad = 0.96 + seededHash(ts.seed * 3.7) * 0.12;
      tryAddPathStone(ts.x, ts.z, rad, ts.yaw, t, ts.seed, 0.44);
    }

    // Helper: Sample smooth curve into arc-length steps of pitch ~0.84m and lay Main Tread + Companion stones
    let globalStepCounter = 10;
    function laySteppingRouteCurve(evalCurveFn, sampleCount, pitchBase, companionProb, routeSalt) {
      const pts = [];
      let totalArc = 0;
      for (let i = 0; i <= sampleCount; i++) {
        const u = i / sampleCount;
        const p = evalCurveFn(u);
        if (i > 0) {
          totalArc += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
        }
        pts.push({ x: p.x, z: p.z, s: totalArc });
      }

      let cursorS = 0.15;
      let localK = 0;
      let sampleIdx = 0;
      while (cursorS <= totalArc - 0.10 && candidateStones.length < 300) {
        while (sampleIdx < pts.length - 2 && pts[sampleIdx + 1].s < cursorS) {
          sampleIdx++;
        }
        const p0 = pts[sampleIdx];
        const p1 = pts[sampleIdx + 1];
        const segS = Math.max(0.0001, p1.s - p0.s);
        const f = clamp01((cursorS - p0.s) / segS);
        const cx = p0.x + (p1.x - p0.x) * f;
        const cz = p0.z + (p1.z - p0.z) * f;

        const tx = p1.x - p0.x;
        const tz = p1.z - p0.z;
        const tLen = Math.hypot(tx, tz) || 1.0;
        const ux = tx / tLen;
        const uz = tz / tLen;
        // Normal vector perpendicular to forward tangent in XZ plane
        const nx = -uz;
        const nz = ux;
        const tangentYaw = Math.atan2(ux, uz);

        const seedA = routeSalt * 1000 + localK * 17 + 1;
        const staggerSign = (localK % 2 === 0) ? 1 : -1;

        // 1. Main Tread Stone (主踏み石: offset +-0.16..0.26m, uniform radius 0.74..0.88m)
        const mainOff = staggerSign * (0.16 + seededHash(seedA * 2.3) * 0.10);
        const mainRad = 0.74 + seededHash(seedA * 5.1) * 0.14;
        tryAddPathStone(cx + nx * mainOff, cz + nz * mainOff, mainRad, tangentYaw, globalStepCounter++, seedA);

        // 2. Companion Stone (添え石: opposite side -+0.54..0.68m, radius 0.48..0.60m)
        if (seededHash(seedA * 7.9) < companionProb && candidateStones.length < 300) {
          const compOff = -staggerSign * (0.54 + seededHash(seedA * 11.3) * 0.14);
          const compRad = 0.48 + seededHash(seedA * 13.7) * 0.12;
          tryAddPathStone(cx + nx * compOff, cz + nz * compOff, compRad, tangentYaw, globalStepCounter++, seedA + 500);
        }

        const jitterPitch = (seededHash(seedA * 19.1) - 0.5) * 0.10;
        cursorS += pitchBase + jitterPitch;
        localK++;
      }
    }

    // Route 1: Stage 1 Main Trunk (Z = +7.4 -> -12.4)
    laySteppingRouteCurve((u) => {
      const z = 7.4 - u * 19.8;
      const sWave = Math.sin((z - 6.4) * 0.26) * 0.68;
      const toFork = smoothstepLocal(-9.2, -12.4, z);
      return { x: sWave * (1.0 - toFork) + 0.20 * toFork, z };
    }, 96, 0.84, 0.82, 1);

    // Route 2a: Stage 1 Left Stone Bridge Approach (Z = -12.4 -> -18.2)
    laySteppingRouteCurve((u) => {
      const z = -12.4 - u * 5.8;
      const s = u * u * (3 - 2 * u);
      return { x: 0.20 + (-0.80 - 0.20) * s, z };
    }, 36, 0.82, 0.80, 2);

    // Route 2b: Stage 1 Post-Bridge Landing to Dock (Z = -24.15 -> -26.35)
    laySteppingRouteCurve((u) => {
      const z = -24.15 - u * 2.20;
      const s = u * u * (3 - 2 * u);
      return { x: -0.80 + (0.0 - -0.80) * s, z };
    }, 20, 0.80, 0.85, 3);

    // Route 3: Stage 1 Right Shy Sneak Side-Route (Z = -12.4 -> -26.2 via right tunnel x = 3.25)
    laySteppingRouteCurve((u) => {
      const z = -12.4 - u * 13.8;
      let x;
      if (z > -16.2) {
        const t = smoothstepLocal(-12.4, -16.2, z);
        x = 0.20 + (3.22 - 0.20) * t;
      } else if (z > -23.8) {
        x = 3.25 + Math.sin((z + 16.2) * 0.55) * 0.12;
      } else {
        const t = smoothstepLocal(-23.8, -26.2, z);
        x = 3.22 + (0.55 - 3.22) * t;
      }
      return { x, z };
    }, 76, 0.84, 0.78, 4);

    // Route 4: Stage 3 Grand Hall Main Approach (Z = -66.2 -> -80.2)
    laySteppingRouteCurve((u) => {
      const z = -66.2 - u * 14.0;
      const fade = 1.0 - smoothstepLocal(-77.2, -80.2, z);
      return { x: Math.sin((z + 66.2) * 0.30) * 0.72 * fade, z };
    }, 72, 0.84, 0.84, 5);

    // Route 5a: Stage 3 Central Solar Stair Approach (Z = -80.2 -> -85.9)
    laySteppingRouteCurve((u) => ({ x: 0.0, z: -80.2 - u * 5.7 }), 28, 0.82, 0.80, 6);

    // Route 5b: Stage 3 Left Moon Bridge Approach (Z = -80.2 -> -85.9, curving to x = -3.8)
    laySteppingRouteCurve((u) => {
      const s = u * u * (3 - 2 * u);
      return { x: -3.80 * s, z: -80.2 - u * 5.7 };
    }, 34, 0.84, 0.76, 7);

    // Route 5c: Stage 3 Right Rainbow Slope Approach (Z = -80.2 -> -85.9, curving to x = +3.8)
    laySteppingRouteCurve((u) => {
      const s = u * u * (3 - 2 * u);
      return { x: 3.80 * s, z: -80.2 - u * 5.7 };
    }, 34, 0.84, 0.76, 8);

    // Route 6a/b/c: Stage 3 Altar Landing Approaches (Z = -95.3 -> -98.6 from 3 bridges to Grand Altar Dais!)
    [-3.8, 0.0, 3.8].forEach((startX, bIdx) => {
      const endX = startX * 0.42;
      laySteppingRouteCurve((u) => {
        const s = u * u * (3 - 2 * u);
        return { x: startX + (endX - startX) * s, z: -95.35 - u * 3.15 };
      }, 20, 0.80, 0.78, 9 + bIdx);
    });

    // (6b) 3-Stone Branch Spurs to Wayside Ishidoro Stone Lanterns & Gem Pedestals (radius 0.44 .. 0.54m)
    const spurTargets = [
      // Land-based Stone Lanterns (Stage 1 & Stage 3)
      { tx: -2.20, tz: 1.50,  fx: -0.65, fz: 1.95 },
      { tx: 2.30,  tz: -11.5, fx: 0.55,  fz: -11.1 },
      { tx: -2.10, tz: -24.8, fx: -0.65, fz: -24.6 },
      { tx: -2.40, tz: -70.5, fx: -0.70, fz: -70.1 },
      { tx: 2.50,  tz: -80.0, fx: 0.65,  fz: -79.7 },
      // Land-based Gem Pedestals
      { tx: -1.65, tz: -2.2,  fx: -0.55, fz: -1.8 },
      { tx: 2.05,  tz: -8.2,  fx: 0.65,  fz: -7.8 },
      { tx: -2.40, tz: -71.5, fx: -0.75, fz: -71.1 },
      { tx: 2.40,  tz: -76.2, fx: 0.75,  fz: -75.8 }
    ];
    for (let s = 0; s < spurTargets.length && candidateStones.length < 300; s++) {
      const sp = spurTargets[s];
      const yaw = Math.atan2(sp.tx - sp.fx, sp.tz - sp.fz);
      for (let k = 1; k <= 3 && candidateStones.length < 300; k++) {
        const t = k / 3.3;
        const bx = sp.fx + (sp.tx - sp.fx) * t;
        const bz = sp.fz + (sp.tz - sp.fz) * t;
        const rad = 0.44 + seededHash((s * 7 + k) * 9.1) * 0.10;
        tryAddPathStone(bx, bz, rad, yaw, globalStepCounter++, 9000 + s * 10 + k, 0.42);
      }
    }

    // (6c) Ceremonial Stepping Ring around the Grand Altar Dais (r = 4.78m around (0, -99.5), matching companion parade ring!)
    const ringCount = 26;
    for (let r = 0; r < ringCount && candidateStones.length < 300; r++) {
      const ang = (r / ringCount) * Math.PI * 2;
      const radR = 4.78 + (r % 2 === 0 ? 0.14 : -0.12);
      const rx = Math.cos(ang) * radR;
      const rz = -99.5 + Math.sin(ang) * radR;
      if (rz > -95.35) continue;
      const tangentYaw = Math.atan2(-Math.sin(ang), Math.cos(ang));
      const stoneRad = 0.56 + seededHash(r * 13.3 + 400) * 0.16;
      tryAddPathStone(rx, rz, stoneRad, tangentYaw, globalStepCounter++, 12000 + r, 0.42);
    }

    // (6d) Complete exact 300 count with tightly-tucked joint kerbstones nestled right along the existing route treads (never in off-path mud!)
    const baseRouteLen = candidateStones.length;
    let fillAttempt = 0;
    while (candidateStones.length < 300 && fillAttempt < 1600) {
      const anchor = candidateStones[fillAttempt % baseRouteLen];
      fillAttempt++;
      const sideSign = (fillAttempt % 2 === 0) ? 1 : -1;
      const perpX = -Math.cos(anchor.tangentYaw);
      const perpZ = Math.sin(anchor.tangentYaw);
      const fwdX = Math.sin(anchor.tangentYaw);
      const fwdZ = Math.cos(anchor.tangentYaw);
      const latDist = sideSign * (anchor.radius * 0.56 + 0.34);
      const fwdDist = (seededHash(fillAttempt * 6.7) - 0.5) * 0.46;
      const kx = anchor.x + perpX * latDist + fwdX * fwdDist;
      const kz = anchor.z + perpZ * latDist + fwdZ * fwdDist;
      const kRad = 0.44 + seededHash(fillAttempt * 11.9) * 0.10;
      tryAddPathStone(kx, kz, kRad, anchor.tangentYaw, globalStepCounter++, 15000 + fillAttempt, 0.42);
    }

    // Fallback safety in case exact 300 needs a few last altar-plaza kerb stones
    while (candidateStones.length < 300) {
      const idx = candidateStones.length;
      const ang = (idx / 16) * Math.PI * 2;
      candidateStones.push({
        x: Math.cos(ang) * 5.25,
        z: -99.5 + Math.sin(ang) * 3.8,
        radius: 0.46,
        tangentYaw: ang,
        stepIdx: idx,
        seed: 20000 + idx
      });
    }

    for (let i = 0; i < 300; i++) {
      flagBuckets[i % 3].push(candidateStones[i]);
    }

    const flagstoneMeshes = [];
    for (let b = 0; b < 3; b++) {
      const list = flagBuckets[b];
      const sides = flagSides[b];
      const fMesh = new THREE.InstancedMesh(flagGeos[b], materials.flagstone, list.length);
      fMesh.castShadow = true;
      fMesh.receiveShadow = true;

      for (let i = 0; i < list.length; i++) {
        const st = list[i];
        const h0 = getFloorHeight(st.x, st.z);
        const hx = getFloorHeight(st.x + 0.25, st.z);
        const hz = getFloorHeight(st.x, st.z + 0.25);
        const slopeZ = -Math.atan2(hx - h0, 0.25);
        const slopeX = Math.atan2(hz - h0, 0.25);

        let nearWet = (st.z < -24.0 && st.z > -27.5) || (st.z < -65.5 && st.z > -68.5);
        for (let p = 0; p < puddleCoords.length && !nearWet; p++) {
          const pd = puddleCoords[p];
          if (Math.hypot(st.x - pd.x, st.z - pd.z) < Math.max(pd.rx, pd.rz) + 0.72) {
            nearWet = true;
          }
        }

        // Crisp 0.032..0.058m bevel relief above damp soil; submerged cleanly inside mirror puddles!
        let extraLift = 0.032 + seededHash(st.seed * 4.3) * 0.026;
        for (let p = 0; p < puddleCoords.length; p++) {
          const pd = puddleCoords[p];
          const ex = (st.x - pd.x) / (pd.rx + st.radius * 0.45 + 0.12);
          const ez = (st.z - pd.z) / (pd.rz + st.radius * 0.45 + 0.12);
          if (ex * ex + ez * ez < 1.0) {
            extraLift = 0.004;
            break;
          }
        }

        // Align stone face & joint flow along route tangent direction!
        const stoneYaw =
          st.tangentYaw +
          (st.stepIdx % sides) * ((Math.PI * 2) / sides) +
          (seededHash(st.seed * 8.1) - 0.5) * 0.32;

        dummy.position.set(st.x, h0 + extraLift, st.z);
        dummy.rotation.set(
          slopeX + (seededHash(st.seed * 2.9) - 0.5) * 0.05,
          stoneYaw,
          slopeZ + (seededHash(st.seed * 6.3) - 0.5) * 0.05
        );
        const sy = 0.86 + seededHash(st.seed * 12.7) * 0.46;
        dummy.scale.set(
          st.radius * (0.90 + seededHash(st.seed * 14.3) * 0.14),
          sy,
          st.radius * (1.00 + seededHash(st.seed * 15.1) * 0.16)
        );
        dummy.updateMatrix();
        fMesh.setMatrixAt(i, dummy.matrix);

        // Preserve per-stone slate / sandstone / mossy stone / wet basalt individuality
        const fam = seededHash(st.seed * 17.7);
        let cL, cC, cH;
        if (nearWet || fam < 0.20) {
          cL = 0.25 + seededHash(st.seed + 1) * 0.11;
          cC = 0.024;
          cH = 245;
        } else if (fam < 0.52) {
          cL = 0.42 + seededHash(st.seed + 2) * 0.16;
          cC = 0.032;
          cH = 238;
        } else if (fam < 0.80) {
          cL = 0.50 + seededHash(st.seed + 3) * 0.17;
          cC = 0.058;
          cH = 72;
        } else {
          cL = 0.36 + seededHash(st.seed + 4) * 0.15;
          cC = 0.082;
          cH = 142;
        }
        colorTmp.setHex(CaveTextures.oklchToHex(cL, cC, cH));
        fMesh.setColorAt(i, colorTmp);
      }
      fMesh.instanceMatrix.needsUpdate = true;
      if (fMesh.instanceColor) fMesh.instanceColor.needsUpdate = true;
      worldGroup.add(fMesh);
      flagstoneMeshes.push(fMesh);
    }

    // 7. Midground Cue #1: 56 Hanging Wet Stalactite Clusters + 26 Ground Stalagmite Clusters (with Terrain-Conformed AO)
    const stalactiteGeos = [
      createDripstoneClusterGeometry(true, 0),
      createDripstoneClusterGeometry(true, 1),
      createDripstoneClusterGeometry(true, 2)
    ];
    const STALACTITE_COUNT = 56;
    const stalactiteBuckets = [[], [], []];
    for (let i = 0; i < STALACTITE_COUNT; i++) {
      let x, z, rootY, scaleLen;
      if (i < 12) {
        x = puddleCoords[i].x + (seededHash(i * 4.1) - 0.5) * 0.25;
        z = puddleCoords[i].z;
        const isS3 = z < -65.0;
        rootY = isS3 ? 5.6 : 4.65;
        scaleLen = isS3 ? 1.45 : 1.22;
      } else {
        const frac = (i - 12) / (STALACTITE_COUNT - 13);
        z = 10.5 - frac * 116.0;
        const lane = (i % 5) - 2;
        x = lane * 1.65 + (seededHash(i * 9.3) - 0.5) * 0.95;
        x = Math.max(-4.4, Math.min(4.4, x));
        const inS2 = z < -26.5 && z > -65.5;
        const inS3 = z <= -65.5;
        rootY = inS3 ? (5.4 + seededHash(i * 3.7) * 2.1) : (inS2 ? (4.8 + seededHash(i * 3.7) * 1.6) : (4.2 + seededHash(i * 3.7) * 1.1));
        scaleLen = 0.85 + seededHash(i * 7.9) * 0.88;
      }
      stalactiteBuckets[i % 3].push({ x, y: rootY, z, scaleLen, seed: i });
    }

    const stalactiteMeshes = [];
    for (let b = 0; b < 3; b++) {
      const list = stalactiteBuckets[b];
      const sMesh = new THREE.InstancedMesh(stalactiteGeos[b], materials.wetDripstone, list.length);
      sMesh.castShadow = true;
      sMesh.receiveShadow = true;
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const radScale = 0.78 + seededHash(item.seed * 6.1) * 0.52;
        dummy.position.set(item.x, item.y, item.z);
        dummy.rotation.set(0, seededHash(item.seed * 11.1) * Math.PI * 2, 0);
        dummy.scale.set(radScale, item.scaleLen, radScale);
        dummy.updateMatrix();
        sMesh.setMatrixAt(i, dummy.matrix);
      }
      sMesh.instanceMatrix.needsUpdate = true;
      worldGroup.add(sMesh);
      stalactiteMeshes.push(sMesh);
    }

    const STALAGMITE_COUNT = 26;
    const stalagmiteGeo = createDripstoneClusterGeometry(false, 1);
    const stalagmiteInstances = new THREE.InstancedMesh(stalagmiteGeo, materials.wetDripstone, STALAGMITE_COUNT);
    stalagmiteInstances.castShadow = true;
    stalagmiteInstances.receiveShadow = true;
    for (let i = 0; i < STALAGMITE_COUNT; i++) {
      const inS1 = i < 14;
      let z = inS1 ? (7.2 - (i / 13) * 31.0) : (-67.0 - ((i - 14) / 11) * 31.0);
      let side = i % 2 === 0 ? -1 : 1;
      if (z < -14.0 && z > -24.8) side = -1;
      if (z < -85.5 && z > -95.8) z = -97.5 - (i % 3) * 1.2;
      const x = side * (2.68 + seededHash(i * 5.9) * 1.55);
      const baseH = getFloorHeight(x, z);
      const sc = 0.65 + seededHash(i * 8.3) * 0.65;

      dummy.position.set(x, baseH - 0.04, z);
      dummy.rotation.set(0, seededHash(i * 13.7) * Math.PI * 2, 0);
      dummy.scale.set(sc, sc * (0.75 + seededHash(i * 4.3) * 0.55), sc);
      dummy.updateMatrix();
      stalagmiteInstances.setMatrixAt(i, dummy.matrix);

      const smAO = createTerrainConformedAO(x, z, 0.48 * sc, 0.48 * sc, materials.contactShadow, 0.015);
      smAO.position.set(x, baseH, z);
      worldGroup.add(smAO);
    }
    stalagmiteInstances.instanceMatrix.needsUpdate = true;
    worldGroup.add(stalagmiteInstances);

    // 8. Midground Cue #2: 12 Light-Reflecting Mirror Puddles
    const puddles = [];
    const reflectQuadGeo = new THREE.PlaneGeometry(1.0, 1.0);
    reflectQuadGeo.rotateX(-Math.PI / 2);
    const dropletGeo = new THREE.SphereGeometry(0.028, 12, 10);
    dropletGeo.scale(0.85, 1.45, 0.85);

    for (let i = 0; i < puddleCoords.length; i++) {
      const pc = puddleCoords[i];
      const baseY = getFloorHeight(pc.x, pc.z);

      const wetRim = createTerrainConformedAO(pc.x, pc.z, pc.rx + 0.34, pc.rz + 0.34, materials.puddleWetRim, 0.010);
      wetRim.position.set(pc.x, baseY, pc.z);
      worldGroup.add(wetRim);

      const pGeo = createOrganicPuddleGeometry(pc.x, pc.z, pc.rx, pc.rz, i * 2.7 + 1.3);
      const waterFilm = new THREE.Mesh(pGeo, materials.puddleWater);
      waterFilm.position.set(pc.x, 0, pc.z);
      waterFilm.receiveShadow = true;
      waterFilm.renderOrder = 2;
      worldGroup.add(waterFilm);

      const reflectPatches = [];
      for (let r = 0; r < 4; r++) {
        const pMat = materials.puddleReflectGlow.clone();
        pMat.opacity = 0;
        const patch = new THREE.Mesh(reflectQuadGeo, pMat);
        patch.position.set(pc.x, baseY + 0.020 + r * 0.0005, pc.z);
        patch.renderOrder = 3;
        patch.visible = false;
        worldGroup.add(patch);
        reflectPatches.push({ mesh: patch, mat: pMat });
      }

      const dropMesh = new THREE.Mesh(dropletGeo, materials.wetDripstone);
      const dropStartY = pc.z < -65.0 ? 3.8 : 2.95;
      dropMesh.position.set(pc.x, dropStartY, pc.z);
      worldGroup.add(dropMesh);

      const rippleMat = materials.puddleRippleRing.clone();
      rippleMat.opacity = 0;
      const rippleRing = new THREE.Mesh(reflectQuadGeo, rippleMat);
      rippleRing.position.set(pc.x, baseY + 0.022, pc.z);
      rippleRing.renderOrder = 3;
      worldGroup.add(rippleRing);

      puddles.push({
        id: i,
        x: pc.x,
        y: baseY + 0.018,
        z: pc.z,
        rx: pc.rx,
        rz: pc.rz,
        waterFilm,
        reflectPatches,
        dropMesh,
        dropStartY,
        rippleRing,
        rippleMat,
        dripPeriod: 2.8 + (i % 5) * 0.65,
        dripOffset: i * 0.83
      });
    }

    // 9. Midground Cue #3: 8 Mossy Ishidoro Stone-Lantern Waymarkers (Unified Yellow-Green Firefly Embers, Zero Whiteout, Zero floorGlow Cut!)
    const waymarkerSpecs = [
      { x: -2.45, z: 1.5,   jade: false, stage: 1 },
      { x: 2.55,  z: -11.5, jade: true,  stage: 1 },
      { x: -2.35, z: -24.8, jade: false, stage: 1 },
      { x: 3.15,  z: -35.0, jade: true,  stage: 2 },
      { x: -3.20, z: -49.0, jade: false, stage: 2 },
      { x: 2.45,  z: -64.2, jade: true,  stage: 2 },
      { x: -2.65, z: -70.5, jade: false, stage: 3 },
      { x: 2.75,  z: -80.0, jade: true,  stage: 3 }
    ];
    const stoneLanterns = [];
    const fireflySeedSphereGeo = new THREE.SphereGeometry(0.028, 12, 10);

    for (let i = 0; i < waymarkerSpecs.length; i++) {
      const ws = waymarkerSpecs[i];
      const isStage2 = ws.stage === 2;
      let wy = getFloorHeight(ws.x, ws.z) + 0.012;
      if (isStage2) {
        wy = -0.04;
        const outcropGeo = bakeHeightVertexAO(
          createLatheFromBottomToTop([[0.005, -0.65], [0.95, -0.55], [0.82, -0.02], [0.64, 0.04], [0.005, 0.05]], 18),
          -0.65,
          0.05,
          0.38,
          0.96
        );
        const outcrop = new THREE.Mesh(outcropGeo, materials.caveRock);
        outcrop.position.set(ws.x, -0.04, ws.z);
        outcrop.receiveShadow = outcrop.castShadow = true;
        worldGroup.add(outcrop);
      }

      const rotY = i * 0.72;
      const built = buildStoneLanternStructure(materials, false, i + 3, ws.x, ws.z, rotY, isStage2);
      built.group.position.set(ws.x, wy, ws.z);
      built.group.rotation.y = rotY;

      // 3 small resting firefly-ember orbs nestled inside the firebox (replaces harsh white-clipping single crystal!)
      const emberMat = ws.jade ? materials.stoneLanternJadeEmber.clone() : materials.stoneLanternEmber.clone();
      const emberGroup = new THREE.Group();
      const seedOffsets = [
        [-0.042, built.cradleY + 0.065, 0.028, 1.0],
        [0.044,  built.cradleY + 0.125, -0.024, 0.88],
        [-0.008, built.cradleY + 0.175, -0.036, 0.76]
      ];
      for (let e = 0; e < 3; e++) {
        const so = seedOffsets[e];
        const orb = new THREE.Mesh(fireflySeedSphereGeo, emberMat);
        orb.position.set(so[0], so[1], so[2]);
        orb.scale.setScalar(so[3]);
        emberGroup.add(orb);
      }
      built.group.add(emberGroup);

      // Tone-mapped soft yellow-green firebox halo (0.62m x 0.62m, opacity 0.28, hue 120..132, zero pure-white clipping!)
      const hue = ws.jade ? 132 : 120;
      const lanternHaloMat = materials.fireflyHalo.clone();
      lanternHaloMat.toneMapped = true;
      lanternHaloMat.color.setHex(CaveTextures.oklchToHex(0.76, 0.19, hue));
      lanternHaloMat.opacity = 0.28;
      const fbHalo = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62), lanternHaloMat);
      fbHalo.position.y = built.fireboxCenterY;
      fbHalo.renderOrder = 4;
      built.group.add(fbHalo);

      worldGroup.add(built.group);
      stoneLanterns.push({
        id: i,
        x: ws.x,
        y: wy + built.fireboxCenterY,
        z: ws.z,
        hue,
        jade: ws.jade,
        group: built.group,
        ember: emberGroup,
        emberMat,
        fbHalo,
        lanternHaloMat
      });
    }

    // 7-Light Midground Spatial Guide Pool:
    // - 3 Firefly Cluster Lights tracking forward swarm centroids (near-mid, mid, far-mid)
    // - 4 Forward Waymarker Lights illuminating upcoming cracks, stone lanterns, gates & night-mushrooms
    const fireflyClusterLights = [
      new THREE.PointLight(CaveTextures.oklchToHex(0.80, 0.19, 128), 1.15, 11.5, 2.0),
      new THREE.PointLight(CaveTextures.oklchToHex(0.80, 0.19, 128), 1.10, 11.5, 2.0),
      new THREE.PointLight(CaveTextures.oklchToHex(0.80, 0.19, 128), 0.85, 11.5, 2.0)
    ];
    fireflyClusterLights.forEach((pl) => {
      pl.castShadow = false;
      scene.add(pl);
    });

    const waymarkerLights = [
      new THREE.PointLight(CaveTextures.oklchToHex(0.78, 0.18, 124), 1.10, 8.8, 2.0),
      new THREE.PointLight(CaveTextures.oklchToHex(0.78, 0.18, 124), 1.10, 8.8, 2.0),
      new THREE.PointLight(CaveTextures.oklchToHex(0.78, 0.18, 124), 1.00, 8.5, 2.0),
      new THREE.PointLight(CaveTextures.oklchToHex(0.78, 0.18, 124), 0.95, 8.5, 2.0)
    ];
    waymarkerLights.forEach((pl) => {
      pl.castShadow = false;
      scene.add(pl);
    });

    // 10. Reflective Subterranean Lake Water, Organic Mooring Docks & Organic Crooked-Log Raft
    const waterGeo = new THREE.PlaneGeometry(18.5, 40.0, 36, 64);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMesh = new THREE.Mesh(waterGeo, materials.lakeWater);
    waterMesh.position.set(0, -0.22, -46.4);
    waterMesh.receiveShadow = true;
    worldGroup.add(waterMesh);

    const logMaterials = [materials.raftWood, materials.woodEndGrain, materials.woodEndGrain];

    function buildDetailedTimberDock(zPos, dockSalt) {
      const dockGrp = new THREE.Group();
      dockGrp.position.set(0, -0.02, zPos);
      for (let p = 0; p < 6; p++) {
        const w = 3.05 + (seededHash(p * 7.1 + zPos) - 0.5) * 0.36;
        const plank = new THREE.Mesh(
          new CaveTextures.RoundedBoxGeometry(w, 0.13, 0.37, 2, 0.03),
          materials.raftWood
        );
        plank.position.set((seededHash(p * 3.3) - 0.5) * 0.10, 0.06, -1.0 + p * 0.40);
        plank.rotation.y = (seededHash(p * 11.7) - 0.5) * 0.03;
        plank.castShadow = plank.receiveShadow = true;
        dockGrp.add(plank);
      }

      const postPos = [[-1.45, -0.95], [1.45, -0.95], [-1.45, 0.95], [1.45, 0.95]];
      const ropeCoilGeo = new THREE.TorusGeometry(0.148, 0.026, 12, 22);
      ropeCoilGeo.rotateX(Math.PI / 2);

      postPos.forEach((pp, idx) => {
        const postGeo = createOrganicLogGeometry(0.14, 0.96, dockSalt + idx * 5.7);
        const post = new THREE.Mesh(postGeo, logMaterials);
        post.position.set(pp[0], -0.08, pp[1]);
        post.rotation.set((seededHash(idx * 3.1 + dockSalt) - 0.5) * 0.05, idx * 1.4, (seededHash(idx * 7.9 + dockSalt) - 0.5) * 0.05);
        post.castShadow = post.receiveShadow = true;

        const rope1 = new THREE.Mesh(ropeCoilGeo, materials.ropeHemp);
        rope1.position.set(pp[0], 0.14, pp[1]);
        const rope2 = new THREE.Mesh(ropeCoilGeo, materials.ropeHemp);
        rope2.position.set(pp[0], 0.19, pp[1]);
        dockGrp.add(post, rope1, rope2);
      });
      worldGroup.add(dockGrp);
      return dockGrp;
    }

    buildDetailedTimberDock(-26.8, 10);
    buildDetailedTimberDock(-65.8, 40);

    // Wooden Log Raft with 5 Individually Sculpted Crooked & Knotted Cedar Logs
    const raftGroup = new THREE.Group();
    raftGroup.position.set(0, -0.14, -28.6);
    worldGroup.add(raftGroup);

    for (let l = -2; l <= 2; l++) {
      const logLen = 3.35 + ((Math.abs(l) % 2 === 0) ? 0.16 : -0.10);
      const logGeo = createOrganicLogGeometry(0.20, logLen, 70 + l * 9.3);
      const logMesh = new THREE.Mesh(logGeo, logMaterials);
      logMesh.rotation.x = Math.PI * 0.5;
      logMesh.rotation.z = (l % 2) * 0.014;
      logMesh.position.set(l * 0.43, 0.06, (l % 2) * 0.05);
      logMesh.castShadow = logMesh.receiveShadow = true;
      raftGroup.add(logMesh);
    }

    const crossBeamGeo = new CaveTextures.RoundedBoxGeometry(2.38, 0.11, 0.36, 2, 0.035);
    const lashingGeo = new THREE.TorusGeometry(0.22, 0.028, 12, 22);
    for (let p = -1; p <= 1; p++) {
      const plank = new THREE.Mesh(crossBeamGeo, materials.raftWood);
      plank.position.set(0, 0.24, p * 1.05);
      plank.castShadow = plank.receiveShadow = true;
      raftGroup.add(plank);

      if (p !== 0) {
        for (let l = -2; l <= 2; l++) {
          const lashA = new THREE.Mesh(lashingGeo, materials.ropeHemp);
          lashA.position.set(l * 0.43, 0.14, p * 1.05);
          lashA.rotation.y = Math.PI * 0.25;
          const lashB = new THREE.Mesh(lashingGeo, materials.ropeHemp);
          lashB.position.set(l * 0.43, 0.14, p * 1.05);
          lashB.rotation.y = -Math.PI * 0.25;
          raftGroup.add(lashA, lashB);
        }
      }
    }
    const raftAO = createContactAO(1.48, 1.98, materials.contactShadow, -0.06);
    raftGroup.add(raftAO);

    const oarPivot = new THREE.Group();
    oarPivot.position.set(0.98, 0.36, 0.2);
    raftGroup.add(oarPivot);
    const oarLock = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 12, 18), materials.ropeHemp);
    oarLock.rotation.x = Math.PI * 0.5;
    oarPivot.add(oarLock);

    const oarShaft = new THREE.Mesh(createOrganicLogGeometry(0.039, 1.75, 111.5), logMaterials);
    oarShaft.rotation.z = -0.78;
    oarShaft.position.set(0.45, -0.18, 0);
    oarPivot.add(oarShaft);
    const oarBlade = new THREE.Mesh(createOrganicLeafBladeGeometry(0.24, 0.58, 0.04, 0.018), materials.raftWood);
    oarBlade.rotation.z = -0.78 - Math.PI * 0.5;
    oarBlade.position.set(0.76, -0.48, 0);
    oarPivot.add(oarBlade);

    const raftSeatOffsets = [
      new THREE.Vector3(-0.75, 0.30, -1.05),
      new THREE.Vector3(0.75, 0.30, -1.05),
      new THREE.Vector3(-0.82, 0.30, 0.15),
      new THREE.Vector3(-0.75, 0.30, 1.12),
      new THREE.Vector3(0.75, 0.30, 1.12),
      new THREE.Vector3(0.0, 0.30, 1.25)
    ];

    // 11. 18 Glowing Moss Cushions & 18 Asymmetric Clustered Night-Mushrooms (3 Cluster Variants + Terrain-Conformed AO)
    const MOSS_COUNT = 18;
    const MUSHROOM_COUNT = 18;
    const mossGeo = createSculptedRockPrototype(2);
    mossGeo.scale(0.55, 0.22, 0.48);
    const mossInstances = new THREE.InstancedMesh(mossGeo, materials.glowMoss, MOSS_COUNT);
    mossInstances.receiveShadow = true;

    for (let i = 0; i < MOSS_COUNT; i++) {
      let z = 6.5 - (i / MOSS_COUNT) * 110.0;
      if (z < -27.5 && z > -65.0) {
        z = -31.0 - (i % 6) * 5.6;
      }
      const side = i % 2 === 0 ? -1 : 1;
      const inLake = z < -27.5 && z > -65.0;
      const x = inLake ? side * 4.25 : side * (2.6 + (i % 3) * 1.12);
      const y = inLake ? -0.10 : getFloorHeight(x, z) + 0.02;
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, i * 1.7, 0);
      const s = 0.85 + (i % 4) * 0.26;
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      mossInstances.setMatrixAt(i, dummy.matrix);
    }
    mossInstances.instanceMatrix.needsUpdate = true;
    worldGroup.add(mossInstances);

    const mushClusterGeos = createClusteredNightMushroomGeometries();
    const mushCoords = [
      [-3.8, 3.5], [4.1, -1.5], [3.6, -12.5], [3.8, -16.2], [3.9, -21.0], [-4.4, -24.8],
      [-4.2, -33.5], [4.3, -38.0], [4.2, -50.5], [4.0, -56.0], [4.1, -61.0], [-3.8, -66.8],
      [-4.4, -73.0], [4.4, -77.5], [-4.2, -83.5], [-3.9, -89.5], [-3.6, -96.5], [3.7, -97.0]
    ];
    const mushBuckets = [[], [], []];
    for (let i = 0; i < MUSHROOM_COUNT; i++) {
      mushBuckets[i % 3].push({ idx: i, x: mushCoords[i][0], z: mushCoords[i][1] });
    }

    const mushroomInstances = [];
    const mushroomCapInstances = [];
    for (let v = 0; v < 3; v++) {
      const list = mushBuckets[v];
      const stemMesh = new THREE.InstancedMesh(mushClusterGeos.stemGillGeos[v], materials.nightMushroomBiolum, list.length);
      const capMesh = new THREE.InstancedMesh(mushClusterGeos.capTopGeos[v], materials.nightMushroomCapTop, list.length);
      stemMesh.castShadow = true;
      capMesh.castShadow = true;

      for (let k = 0; k < list.length; k++) {
        const item = list[k];
        const mx = item.x;
        const mz = item.z;
        const inLake = mz < -27.5 && mz > -65.0;
        const my = inLake ? -0.14 : getFloorHeight(mx, mz);
        const s = 0.88 + (item.idx % 3) * 0.22;

        dummy.position.set(mx, my, mz);
        dummy.rotation.set(0.05 * Math.sin(item.idx), item.idx * 1.25, 0.05 * Math.cos(item.idx));
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        stemMesh.setMatrixAt(k, dummy.matrix);
        capMesh.setMatrixAt(k, dummy.matrix);

        if (!inLake) {
          const mAO = createTerrainConformedAO(mx, mz, 0.56 * s, 0.56 * s, materials.contactShadow, 0.013);
          mAO.position.set(mx, my, mz);
          worldGroup.add(mAO);
        }
      }
      stemMesh.instanceMatrix.needsUpdate = true;
      capMesh.instanceMatrix.needsUpdate = true;
      worldGroup.add(stemMesh, capMesh);
      mushroomInstances.push(stemMesh);
      mushroomCapInstances.push(capMesh);
    }

    // 12. Eighteen Re-Sculpted Split-Rock Cracks (with Terrain-Conformed Base AO)
    const crackSpecs = [
      { x: -3.9, y: 1.25, z: 4.2, stage: 1 },
      { x: 4.1, y: 1.35, z: 0.2, stage: 1 },
      { x: -4.2, y: 1.40, z: -4.8, stage: 1 },
      { x: 4.3, y: 1.30, z: -9.6, stage: 1 },
      { x: -4.0, y: 1.25, z: -14.8, stage: 1 },
      { x: 4.4, y: 1.35, z: -18.0, stage: 1 },
      { x: -3.8, y: 1.10, z: -31.2, stage: 2 },
      { x: 3.9, y: 1.15, z: -36.6, stage: 2 },
      { x: -4.1, y: 1.10, z: -42.4, stage: 2 },
      { x: 4.0, y: 1.20, z: -48.2, stage: 2 },
      { x: -3.9, y: 1.15, z: -54.0, stage: 2 },
      { x: 4.1, y: 1.10, z: -59.8, stage: 2 },
      { x: -4.5, y: 1.35, z: -69.2, stage: 3 },
      { x: 4.5, y: 1.40, z: -73.4, stage: 3 },
      { x: -4.6, y: 1.35, z: -77.8, stage: 3 },
      { x: 4.6, y: 1.45, z: -81.6, stage: 3 },
      { x: -4.3, y: 1.30, z: -84.8, stage: 3 },
      { x: 4.3, y: 1.30, z: -86.2, stage: 3 }
    ];

    const cracks = [];
    const splitSlabGeoA = rockProtoWall;
    const splitSlabGeoB = rockProtoTalus;
    const fissureGeo = createJaggedFissureGeometry();
    const hitSphereGeo = new THREE.SphereGeometry(1.82, 12, 10);
    const invisibleMat = new THREE.MeshBasicMaterial({ visible: false });

    for (let i = 0; i < crackSpecs.length; i++) {
      const sp = crackSpecs[i];
      const g = new THREE.Group();
      g.position.set(sp.x, sp.y, sp.z);
      g.rotation.y = sp.x < 0 ? Math.PI * 0.36 : -Math.PI * 0.36;

      const voidBack = new THREE.Mesh(splitSlabGeoB, materials.creviceVoid);
      voidBack.scale.set(0.56, 0.86, 0.32);
      voidBack.position.set(0, 0, -0.04);
      g.add(voidBack);

      const slabL = new THREE.Mesh(splitSlabGeoA, materials.caveRock);
      slabL.position.set(-0.44, -0.04, 0.06);
      slabL.rotation.set(0.12, 0.25, 0.14);
      slabL.scale.set(0.46, 0.94, 0.48);
      slabL.castShadow = slabL.receiveShadow = true;

      const slabR = new THREE.Mesh(splitSlabGeoA, materials.caveRock);
      slabR.position.set(0.45, 0.05, 0.05);
      slabR.rotation.set(-0.10, -0.32, -0.16);
      slabR.scale.set(0.48, 0.92, 0.46);
      slabR.castShadow = slabR.receiveShadow = true;

      const browSlab = new THREE.Mesh(splitSlabGeoB, materials.caveRock);
      browSlab.position.set(0.02, 0.72, 0.10);
      browSlab.rotation.set(0.22, i * 0.8, 0.08);
      browSlab.scale.set(0.68, 0.34, 0.50);
      browSlab.castShadow = browSlab.receiveShadow = true;

      const baseSkirt = new THREE.Mesh(splitSlabGeoB, materials.caveRock);
      baseSkirt.position.set(0, -0.84, 0.04);
      baseSkirt.scale.set(0.82, 0.55, 0.58);
      baseSkirt.castShadow = baseSkirt.receiveShadow = true;
      g.add(slabL, slabR, browSlab, baseSkirt);

      if (sp.stage === 2) {
        const stack1 = new THREE.Mesh(splitSlabGeoA, materials.caveRock);
        stack1.position.set(0.04, -1.25, -0.02);
        stack1.scale.set(0.76, 0.78, 0.74);
        stack1.rotation.y = i * 1.1;
        stack1.castShadow = stack1.receiveShadow = true;

        const stack2 = new THREE.Mesh(splitSlabGeoB, materials.caveRock);
        stack2.position.set(-0.05, -1.95, 0.03);
        stack2.scale.set(1.02, 0.75, 0.98);
        stack2.rotation.y = -i * 0.7;
        g.add(stack1, stack2);

        const wetCollar = new THREE.Mesh(splitSlabGeoB, materials.creviceVoid);
        wetCollar.position.set(0, -sp.y - 0.10, 0);
        wetCollar.scale.set(0.92, 0.22, 0.90);
        g.add(wetCollar);

        const waterRing = new THREE.Mesh(reflectQuadGeo, materials.puddleRippleRing);
        waterRing.position.set(0, -sp.y - 0.205, 0);
        waterRing.scale.set(2.25, 1, 2.25);
        g.add(waterRing);
      } else {
        const crackFloorY = getFloorHeight(sp.x, sp.z);
        const crackBaseAO = createTerrainConformedAO(sp.x, sp.z, 1.05, 1.05, materials.contactShadow, 0.015);
        crackBaseAO.position.set(sp.x, crackFloorY, sp.z);
        worldGroup.add(crackBaseAO);
      }

      const glowMat = materials.crackGlow.clone();
      const slit = new THREE.Mesh(fissureGeo, glowMat);
      slit.position.set(0, -0.02, 0.11);
      slit.rotation.z = 0.14 * (i % 2 === 0 ? 1 : -1);
      g.add(slit);

      const leakHaloMat = materials.fireflyHalo.clone();
      leakHaloMat.toneMapped = true;
      leakHaloMat.opacity = 0.48;
      const leakHalo = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.35), leakHaloMat);
      leakHalo.position.set(0, 0.0, 0.24);
      leakHalo.renderOrder = 4;
      g.add(leakHalo);

      const hitMesh = new THREE.Mesh(hitSphereGeo, invisibleMat);
      hitMesh.userData = { interactType: 'crack', index: i };
      g.add(hitMesh);

      worldGroup.add(g);
      cracks.push({
        id: i,
        stage: sp.stage,
        group: g,
        slitMesh: slit,
        leakHalo,
        leakHaloMat,
        glowMat,
        hitMesh,
        worldPos: new THREE.Vector3(sp.x, sp.y, sp.z),
        remainingFireflies: 2,
        pulsePhase: i * 0.9
      });
    }

    // 13. Twelve Collectible 4-Color Gems (with Terrain-Conformed Pedestal AO)
    const gemSpecs = [
      { x: -1.8, z: -2.2,  colorIdx: 0, darkLane: false, stage: 1 },
      { x: 2.2,  z: -8.2,  colorIdx: 1, darkLane: false, stage: 1 },
      { x: 3.5,  z: -15.6, colorIdx: 2, darkLane: true,  stage: 1 },
      { x: 3.4,  z: -21.2, colorIdx: 3, darkLane: true,  stage: 1 },
      { x: -2.4, z: -34.0, colorIdx: 0, darkLane: false, stage: 2 },
      { x: 2.3,  z: -44.5, colorIdx: 1, darkLane: false, stage: 2 },
      { x: 3.4,  z: -53.2, colorIdx: 2, darkLane: true,  stage: 2 },
      { x: 3.3,  z: -60.6, colorIdx: 3, darkLane: true,  stage: 2 },
      { x: -2.6, z: -71.5, colorIdx: 0, darkLane: false, stage: 3 },
      { x: 2.6,  z: -76.2, colorIdx: 1, darkLane: false, stage: 3 },
      { x: -3.5, z: -83.2, colorIdx: 2, darkLane: true,  stage: 3 },
      { x: 3.3,  z: -85.4, colorIdx: 3, darkLane: false, stage: 3 }
    ];

    const gems = [];
    const gemOuterGeo = createFacetedCrystalGeometry(0.24, 0.56, 0.06);
    const gemInnerGeo = createFacetedCrystalGeometry(0.11, 0.36, 0.025);
    const gemHitGeo = new THREE.SphereGeometry(1.38, 12, 10);

    for (let i = 0; i < gemSpecs.length; i++) {
      const sp = gemSpecs[i];
      const gType = GEM_TYPES[sp.colorIdx];
      const isStage2 = sp.stage === 2;
      const baseFloor = isStage2 ? -0.18 : getFloorHeight(sp.x, sp.z);
      const gy = baseFloor + 0.32;

      const grp = new THREE.Group();
      grp.position.set(sp.x, gy, sp.z);

      const ped = new THREE.Mesh(splitSlabGeoB, materials.caveRock);
      ped.position.y = -0.26;
      ped.scale.set(0.46, 0.22, 0.44);
      ped.rotation.y = i * 1.3;
      ped.receiveShadow = ped.castShadow = true;
      grp.add(ped);

      const pedAO = createTerrainConformedAO(sp.x, sp.z, 0.58, 0.58, materials.contactShadow, 0.014, 0, isStage2);
      pedAO.position.y = -0.32;
      grp.add(pedAO);

      const crystalHolder = new THREE.Group();
      const mat = materials[gType.matKey].clone();
      const outerShell = new THREE.Mesh(gemOuterGeo, mat);
      outerShell.castShadow = true;

      const coreMat = materials.crystalInnerCore.clone();
      coreMat.color.setHex(CaveTextures.oklchToHex(0.86, 0.16, gType.hue));
      coreMat.emissive.setHex(CaveTextures.oklchToHex(0.80, 0.18, gType.hue));
      coreMat.emissiveIntensity = 0.24;
      const innerCore = new THREE.Mesh(gemInnerGeo, coreMat);
      innerCore.position.y = 0.09;
      crystalHolder.add(innerCore, outerShell);
      grp.add(crystalHolder);

      const hitMesh = new THREE.Mesh(gemHitGeo, invisibleMat);
      hitMesh.userData = { interactType: 'gem', index: i };
      grp.add(hitMesh);

      worldGroup.add(grp);
      gems.push({
        id: i,
        colorIdx: sp.colorIdx,
        colorKey: gType.key,
        hue: gType.hue,
        darkLane: sp.darkLane,
        group: grp,
        mesh: crystalHolder,
        mat,
        coreMat,
        hitMesh,
        worldPos: new THREE.Vector3(sp.x, gy, sp.z),
        visibilityState: 'HIDDEN_DARK',
        collected: false,
        flyAnim: 0
      });
    }

    // 14. Six Big Shadows & Comical 3D Creatures
    const creatureSpecs = [
      { id: 0, stage: 1, trait: 'LIGHT_LOVER', x: -1.6, z: -7.2,  shadowOffset: [-1.1, 0, -2.1] },
      { id: 1, stage: 1, trait: 'LIGHT_SHY',   x: 2.3,  z: -15.2, shadowOffset: [1.3, 0, -2.0] },
      { id: 2, stage: 2, trait: 'LIGHT_LOVER', x: -2.3, z: -39.5, shadowOffset: [-1.2, 0, -2.1] },
      { id: 3, stage: 2, trait: 'LIGHT_SHY',   x: 2.4,  z: -52.5, shadowOffset: [1.3, 0, -2.0] },
      { id: 4, stage: 3, trait: 'LIGHT_LOVER', x: 2.2,  z: -74.8, shadowOffset: [1.2, 0, -2.2] },
      { id: 5, stage: 3, trait: 'LIGHT_SHY',   x: -2.8, z: -82.4, shadowOffset: [-1.3, 0, -2.0] }
    ];

    const creatures = [];
    const creatureHitGeo = new THREE.SphereGeometry(1.65, 12, 10);

    for (let i = 0; i < creatureSpecs.length; i++) {
      const sp = creatureSpecs[i];
      const groundY = sp.stage === 2 ? -0.05 : (getFloorHeight(sp.x, sp.z) + 0.026);
      const built = buildComicalCreature(i, materials);
      built.root.position.set(sp.x, groundY, sp.z);

      if (sp.stage === 2) {
        const islandGrp = new THREE.Group();
        islandGrp.position.set(sp.x, groundY, sp.z);
        const mainPadGeo = bakeHeightVertexAO(
          createLatheFromBottomToTop([[0.005, -0.58], [1.25, -0.46], [1.14, -0.06], [1.02, 0.0], [0.005, 0.01]], 20),
          -0.58,
          0.01,
          0.38,
          0.96
        );
        const mainPad = new THREE.Mesh(mainPadGeo, materials.caveRock);
        mainPad.receiveShadow = mainPad.castShadow = true;
        const sideBoulder = new THREE.Mesh(splitSlabGeoB, materials.caveRock);
        sideBoulder.position.set(0.75, -0.14, -0.45);
        sideBoulder.scale.set(0.45, 0.30, 0.42);
        const islandRing = new THREE.Mesh(reflectQuadGeo, materials.puddleRippleRing);
        islandRing.position.y = -0.155;
        islandRing.scale.set(2.75, 1, 2.75);
        islandGrp.add(mainPad, sideBoulder, islandRing);
        worldGroup.add(islandGrp);
      }

      const silhouette = createShadowSilhouetteMesh(i, materials.shadowSilhouette);
      const silX = sp.x + sp.shadowOffset[0];
      const silZ = sp.z + sp.shadowOffset[2];
      const silY = sp.stage === 2 ? -0.18 : getFloorHeight(silX, silZ);
      silhouette.position.set(silX, silY + 0.02, silZ);
      silhouette.rotation.y = sp.x < 0 ? 0.32 : -0.32;
      silhouette.scale.setScalar(1.25);
      worldGroup.add(silhouette);

      const hitMesh = new THREE.Mesh(creatureHitGeo, invisibleMat);
      hitMesh.position.y = 0.6;
      hitMesh.userData = { interactType: 'creature', index: i };
      built.root.add(hitMesh);

      worldGroup.add(built.root);
      creatures.push({
        id: i,
        stage: sp.stage,
        trait: sp.trait,
        root: built.root,
        bodyGroup: built.bodyGroup,
        parts: built.parts,
        ao: built.ao,
        silhouette,
        hitMesh,
        homePos: new THREE.Vector3(sp.x, groundY, sp.z),
        state: 'SHADOW_MYSTERY',
        beamExposure: 0,
        squintWarningGiven: false,
        sneakCounted: false,
        happyBounce: 0
      });
    }

    // 15. Six Carved Ishidoro Gate Crystal Shrines (Harmonized SOLAR=94, MOON=148) + 13-Crystal Grand Altar + 18 Cathedral Spires
    const gateSpecs = [
      { id: 0, stage: 1, kind: 'SOLAR', x: -1.7, z: -18.2 },
      { id: 1, stage: 1, kind: 'MOON',  x: 2.3,  z: -18.2 },
      { id: 2, stage: 2, kind: 'SOLAR', x: -2.4, z: -56.5 },
      { id: 3, stage: 2, kind: 'MOON',  x: 2.4,  z: -56.5 },
      { id: 4, stage: 3, kind: 'SOLAR', x: -1.6, z: -86.0 },
      { id: 5, stage: 3, kind: 'MOON',  x: -3.9, z: -86.0 }
    ];

    const gateCrystals = [];
    const gateCrystalOuterGeo = createFacetedCrystalGeometry(0.24, 0.96, 0.055);
    const gateCrystalInnerGeo = createFacetedCrystalGeometry(0.11, 0.66, 0.02);

    for (let i = 0; i < gateSpecs.length; i++) {
      const sp = gateSpecs[i];
      const isStage2 = sp.stage === 2;
      const gy = isStage2 ? -0.06 : (getFloorHeight(sp.x, sp.z) + 0.014);

      if (isStage2) {
        const lakePlinthGeo = bakeHeightVertexAO(
          createLatheFromBottomToTop([[0.005, -0.65], [1.05, -0.50], [0.85, 0.0], [0.005, 0.02]], 16),
          -0.65,
          0.02,
          0.38,
          0.96
        );
        const lakePlinth = new THREE.Mesh(lakePlinthGeo, materials.caveRock);
        lakePlinth.position.set(sp.x, gy, sp.z);
        worldGroup.add(lakePlinth);
      }

      const lanternShrine = buildStoneLanternStructure(materials, true, i + 20, sp.x, sp.z, 0, isStage2);
      lanternShrine.group.position.set(sp.x, gy, sp.z);

      const crystalGrp = new THREE.Group();
      crystalGrp.position.y = lanternShrine.cradleY + 0.02;

      const cMat = materials.gateCrystalBase.clone();
      const outerMesh = new THREE.Mesh(gateCrystalOuterGeo, cMat);
      outerMesh.castShadow = true;

      const coreMat = materials.crystalInnerCore.clone();
      const coreHue = sp.kind === 'SOLAR' ? 94 : 148;
      coreMat.color.setHex(CaveTextures.oklchToHex(0.84, 0.16, coreHue));
      coreMat.emissive.setHex(CaveTextures.oklchToHex(0.76, 0.17, coreHue));
      coreMat.emissiveIntensity = 0.36;
      const innerMesh = new THREE.Mesh(gateCrystalInnerGeo, coreMat);
      innerMesh.position.y = 0.12;

      crystalGrp.add(innerMesh, outerMesh);
      lanternShrine.group.add(crystalGrp);
      worldGroup.add(lanternShrine.group);

      gateCrystals.push({
        id: i,
        stage: sp.stage,
        kind: sp.kind,
        group: lanternShrine.group,
        mesh: crystalGrp,
        mat: cMat,
        coreMat,
        chargeLevel: 0
      });
    }

    // Grand Crystal Altar Cluster at Z = -99.5
    const grandAltarGroup = new THREE.Group();
    const altarFloorY = getFloorHeight(0, -99.5);
    grandAltarGroup.position.set(0, altarFloorY, -99.5);
    worldGroup.add(grandAltarGroup);

    const altarDaisGeo = bakeHeightVertexAO(
      createLatheFromBottomToTop([
        [0.005, -0.25],
        [4.7, -0.22],
        [4.45, 0.16],
        [3.35, 0.22],
        [3.15, 0.48],
        [1.92, 0.54],
        [0.005, 0.58]
      ], 36),
      -0.25,
      0.58,
      0.46,
      0.98
    );
    const altarDais = new THREE.Mesh(altarDaisGeo, materials.bridgeStone);
    altarDais.receiveShadow = altarDais.castShadow = true;
    grandAltarGroup.add(altarDais);

    for (let k = 0; k < 8; k++) {
      const ka = (k / 8) * Math.PI * 2;
      const accentRock = new THREE.Mesh(splitSlabGeoB, materials.caveRock);
      accentRock.position.set(Math.cos(ka) * 4.2, 0.08, Math.sin(ka) * 4.2);
      accentRock.scale.set(0.55, 0.32, 0.48);
      accentRock.rotation.y = ka;
      grandAltarGroup.add(accentRock);
    }

    const mainCrystalHolder = new THREE.Group();
    mainCrystalHolder.position.y = 0.52;
    const mainCrystalMat = materials.gateCrystalBase.clone();
    const mainOuter = new THREE.Mesh(createFacetedCrystalGeometry(0.88, 3.85, 0.18), mainCrystalMat);
    mainOuter.castShadow = true;
    const mainCoreMat = materials.crystalInnerCore.clone();
    const mainCore = new THREE.Mesh(createFacetedCrystalGeometry(0.42, 2.85, 0.08), mainCoreMat);
    mainCore.position.y = 0.38;
    mainCrystalHolder.add(mainCore, mainOuter);
    grandAltarGroup.add(mainCrystalHolder);

    const grandHitMesh = new THREE.Mesh(new THREE.SphereGeometry(2.7, 14, 12), invisibleMat);
    grandHitMesh.position.y = 2.0;
    grandHitMesh.userData = { interactType: 'grandCrystal', index: 0 };
    grandAltarGroup.add(grandHitMesh);

    const subCrystals = [];
    const subOuterGeo = createFacetedCrystalGeometry(0.32, 1.58, 0.08);
    const subInnerGeo = createFacetedCrystalGeometry(0.14, 1.12, 0.03);
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const rad = i % 2 === 0 ? 1.88 : 2.38;
      const sGrp = new THREE.Group();
      sGrp.position.set(Math.cos(ang) * rad, 0.38, Math.sin(ang) * rad);
      sGrp.rotation.z = -Math.cos(ang) * 0.25;
      sGrp.rotation.x = Math.sin(ang) * 0.25;
      sGrp.scale.y = 0.82 + (i % 3) * 0.18;

      const sMat = materials.gateCrystalBase.clone();
      const sOuter = new THREE.Mesh(subOuterGeo, sMat);
      sOuter.castShadow = true;
      const sCoreMat = materials.crystalInnerCore.clone();
      const sCore = new THREE.Mesh(subInnerGeo, sCoreMat);
      sCore.position.y = 0.16;
      sGrp.add(sCore, sOuter);
      grandAltarGroup.add(sGrp);
      subCrystals.push({ mesh: sGrp, mat: sMat, coreMat: sCoreMat, angle: ang });
    }

    const grandCrystalLight = new THREE.PointLight(CaveTextures.oklchToHex(0.76, 0.15, 146), 0.85, 24.0, 2.0);
    grandCrystalLight.position.set(0, 2.8, 0);
    grandAltarGroup.add(grandCrystalLight);

    // Stage 3 Far-Background Cathedral Silhouette (18 Giant Crystal Spires + Rock Balconies)
    const spireGeo = createFacetedCrystalGeometry(0.75, 6.2, 0.16);
    const DISTANT_SPIRE_COUNT = 18;
    const distantSpireInstances = new THREE.InstancedMesh(spireGeo, materials.distantCrystalSpire, DISTANT_SPIRE_COUNT);
    for (let i = 0; i < DISTANT_SPIRE_COUNT; i++) {
      const frac = i / (DISTANT_SPIRE_COUNT - 1);
      const ang = Math.PI * 0.14 + frac * Math.PI * 0.72;
      const rad = 6.2 + (i % 3) * 1.65;
      const sx = Math.cos(ang) * rad * 1.15;
      const sz = -99.5 - Math.sin(ang) * rad;
      const hScale = 0.72 + seededHash(i * 9.7) * 1.05;

      dummy.position.set(sx, -0.6, sz);
      dummy.rotation.set(
        0.16 + seededHash(i * 4.3) * 0.18,
        seededHash(i * 7.1) * Math.PI * 2,
        -Math.cos(ang) * 0.28
      );
      dummy.scale.set(0.75 + (i % 3) * 0.28, hScale, 0.75 + (i % 2) * 0.25);
      dummy.updateMatrix();
      distantSpireInstances.setMatrixAt(i, dummy.matrix);

      if (i % 2 === 0) {
        const balc = new THREE.Mesh(rockProtoButtress, materials.caveRock);
        balc.position.set(sx * 1.05, 0.4 + (i % 3) * 0.65, sz - 0.5);
        balc.scale.set(2.2, 1.5, 1.8);
        balc.rotation.y = ang;
        worldGroup.add(balc);
      }
    }
    distantSpireInstances.instanceMatrix.needsUpdate = true;
    worldGroup.add(distantSpireInstances);

    // 16. Six Movable Route Gimmicks (Individually Varied Masonry Spans, Carved Megalith Doors & Organic 3-Log Boom!)
    function buildCarvedStoneBridgeSpan(width, length, thickness, spanSeed = 1) {
      const spanGrp = new THREE.Group();
      const usableW = width - 0.18;
      // Non-uniform block width ratios per span so adjacent spans never look cloned!
      const r0 = 0.26 + seededHash(spanSeed * 3.1) * 0.12;
      const r1 = 0.31 + seededHash(spanSeed * 7.7) * 0.12;
      const r2 = Math.max(0.22, 1.0 - r0 - r1);
      const ratios = [r0, r1, r2];

      let cursorX = -usableW * 0.5;
      for (let b = 0; b < 3; b++) {
        const bw = usableW * ratios[b];
        const blkGeo = bakeHeightVertexAO(
          new CaveTextures.RoundedBoxGeometry(bw - 0.045, thickness, length - 0.045, 2, 0.045),
          -thickness * 0.5,
          thickness * 0.5,
          0.52,
          0.98
        );
        const blk = new THREE.Mesh(blkGeo, materials.bridgeStone);
        blk.position.set(
          cursorX + bw * 0.5,
          (seededHash(spanSeed * 11.3 + b) - 0.5) * 0.022,
          (seededHash(spanSeed * 5.9 + b) - 0.5) * 0.02
        );
        blk.rotation.set(
          (seededHash(spanSeed * 13.7 + b) - 0.5) * 0.018,
          (seededHash(spanSeed * 17.1 + b) - 0.5) * 0.022,
          (seededHash(spanSeed * 19.3 + b) - 0.5) * 0.018
        );
        blk.castShadow = blk.receiveShadow = true;
        spanGrp.add(blk);
        cursorX += bw;
      }

      [-1, 1].forEach((side, sIdx) => {
        const chipScale = 0.84 + seededHash(spanSeed * 23.1 + sIdx) * 0.14;
        const kerbH = thickness + 0.09 + seededHash(spanSeed * 29.7 + sIdx) * 0.06;
        const kerbGeo = bakeHeightVertexAO(
          new CaveTextures.RoundedBoxGeometry(0.18, kerbH, length * chipScale, 2, 0.042),
          -kerbH * 0.5,
          kerbH * 0.5,
          0.48,
          0.96
        );
        const kerb = new THREE.Mesh(kerbGeo, materials.caveRock);
        kerb.position.set(
          side * (width * 0.5 - 0.06),
          0.045 + (seededHash(spanSeed * 31.3 + sIdx) - 0.5) * 0.015,
          (seededHash(spanSeed * 37.9 + sIdx) - 0.5) * 0.06
        );
        kerb.rotation.z = side * (seededHash(spanSeed * 41.1 + sIdx) - 0.5) * 0.04;
        kerb.castShadow = true;
        spanGrp.add(kerb);
      });

      const mossSide = seededHash(spanSeed * 43.7) > 0.5 ? 1 : -1;
      const mossAccent = new THREE.Mesh(mossGeo, materials.glowMoss);
      mossAccent.position.set(
        mossSide * (width * (0.28 + seededHash(spanSeed * 47.3) * 0.14)),
        thickness * 0.52,
        (seededHash(spanSeed * 53.1) - 0.5) * length * 0.55
      );
      mossAccent.rotation.y = spanSeed * 1.7;
      mossAccent.scale.setScalar(0.45 + seededHash(spanSeed * 59.3) * 0.28);
      spanGrp.add(mossAccent);
      return spanGrp;
    }

    // Gimmick 1: Stage 1 Rising Stone Bridge
    const g1StoneBridge = new THREE.Group();
    g1StoneBridge.position.set(-0.8, -1.85, -21.2);
    for (let s = 0; s < 4; s++) {
      const span = buildCarvedStoneBridgeSpan(2.42, 1.24, 0.34, 10 + s * 7);
      span.position.set(0, Math.sin((s / 3) * Math.PI) * 0.06, -1.9 + s * 1.28);
      g1StoneBridge.add(span);
    }
    worldGroup.add(g1StoneBridge);

    function buildCarvedRockShutterDoor(w, h) {
      const doorGrp = new THREE.Group();
      const leftPanel = new THREE.Mesh(splitSlabGeoA, materials.caveRock);
      leftPanel.position.set(-w * 0.22, 0, 0);
      leftPanel.scale.set(w * 0.34, h * 0.54, 0.34);
      leftPanel.castShadow = leftPanel.receiveShadow = true;

      const rightPanel = new THREE.Mesh(splitSlabGeoA, materials.caveRock);
      rightPanel.position.set(w * 0.22, 0.04, 0.02);
      rightPanel.scale.set(w * 0.34, h * 0.52, 0.32);
      rightPanel.rotation.z = 0.06;
      rightPanel.castShadow = rightPanel.receiveShadow = true;

      const lintel = new THREE.Mesh(splitSlabGeoB, materials.bridgeStone);
      lintel.position.set(0, h * 0.44, 0.04);
      lintel.scale.set(w * 0.56, 0.24, 0.38);

      const reliefRingGeo = bakeHeightVertexAO(
        new THREE.TorusGeometry(0.32, 0.045, 14, 24, Math.PI * 1.35),
        -0.36,
        0.36,
        0.62,
        0.96
      );
      const reliefRing = new THREE.Mesh(reliefRingGeo, materials.bridgeStone);
      reliefRing.position.set(0, 0.05, 0.26);
      reliefRing.rotation.z = 0.5;

      const doorMoss = new THREE.Mesh(mossGeo, materials.glowMoss);
      doorMoss.position.set(-w * 0.25, h * 0.38, 0.22);
      doorMoss.scale.setScalar(0.8);

      doorGrp.add(leftPanel, rightPanel, lintel, reliefRing, doorMoss);
      return doorGrp;
    }

    // Gimmick 2: Stage 1 Shy Creature Carved Megalithic Shutter Door
    const g2ShyRockShutter = buildCarvedRockShutterDoor(2.7, 2.5);
    g2ShyRockShutter.position.set(3.3, 2.9, -18.6);
    worldGroup.add(g2ShyRockShutter);

    // Gimmick 3: Stage 2 Twin Waterway Gate (Stone Sluice + Organic Crooked 3-Log Boom!)
    const g3WaterwayGroup = new THREE.Group();
    worldGroup.add(g3WaterwayGroup);

    const solarWaterBar = new THREE.Group();
    solarWaterBar.position.set(-2.2, 0.45, -58.2);
    for (let p = -1; p <= 1; p++) {
      const sluiceBlock = new THREE.Mesh(splitSlabGeoA, materials.bridgeStone);
      sluiceBlock.position.set(p * 1.08, 0, 0);
      sluiceBlock.scale.set(0.62, 0.85, 0.32);
      sluiceBlock.castShadow = true;
      solarWaterBar.add(sluiceBlock);
    }
    const crossLintelGeo = bakeHeightVertexAO(
      new CaveTextures.RoundedBoxGeometry(3.55, 0.32, 0.44, 2, 0.06),
      -0.16,
      0.16,
      0.56,
      0.96
    );
    const crossLintel = new THREE.Mesh(crossLintelGeo, materials.bridgeStone);
    crossLintel.position.y = 0.52;
    solarWaterBar.add(crossLintel);
    g3WaterwayGroup.add(solarWaterBar);

    const shyLogBoom = new THREE.Group();
    shyLogBoom.position.set(2.4, 2.8, -58.2);
    for (let lg = 0; lg < 3; lg++) {
      const bLen = 3.55 + (lg === 1 ? 0.18 : -0.06);
      const boomLogGeo = createOrganicLogGeometry(0.19, bLen, 210 + lg * 13.7);
      const boomLog = new THREE.Mesh(boomLogGeo, logMaterials);
      boomLog.rotation.z = Math.PI * 0.5 + (lg - 1) * 0.025;
      boomLog.rotation.x = lg * 1.1;
      boomLog.position.y = -0.36 + lg * 0.36;
      boomLog.castShadow = boomLog.receiveShadow = true;
      shyLogBoom.add(boomLog);
    }
    [-1.15, 0.0, 1.15].forEach((rx) => {
      const ropeBand = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.038, 12, 24), materials.ropeHemp);
      ropeBand.rotation.y = Math.PI * 0.5;
      ropeBand.scale.set(0.55, 1.18, 1.0);
      ropeBand.position.x = rx;
      shyLogBoom.add(ropeBand);
    });
    g3WaterwayGroup.add(shyLogBoom);

    // Gimmick 4: Stage 3 Central Golden Grand Staircase
    const g4SolarStair = new THREE.Group();
    g4SolarStair.position.set(0, -3.2, -90.8);
    for (let s = 0; s < 6; s++) {
      const step = buildCarvedStoneBridgeSpan(2.72, 1.36, 0.36, 80 + s * 11);
      step.position.set(0, Math.sin((s / 5) * Math.PI) * 0.25, 3.5 - s * 1.4);
      g4SolarStair.add(step);
    }
    worldGroup.add(g4SolarStair);

    // Gimmick 5: Stage 3 Left Moon-Shadow Floating Stone Bridge + Carved Owl Shutter
    const g5MoonBridge = new THREE.Group();
    g5MoonBridge.position.set(-3.8, -3.0, -90.8);
    const moonStones = [];
    const floatTopGeo = createIrregularFlagstoneGeometry(7, 88.2);
    floatTopGeo.translate(0, 0.045, 0);
    floatTopGeo.scale(1.65, 2.2, 1.65);
    bakeHeightVertexAO(floatTopGeo, -0.18, 0.12, 0.45, 0.98);
    const floatRootGeo = createDripstoneClusterGeometry(true, 1);
    floatRootGeo.scale(0.85, 0.52, 0.85);

    for (let s = 0; s < 5; s++) {
      const stGrp = new THREE.Group();
      stGrp.position.set((s % 2 === 0 ? -0.22 : 0.22), 0, 3.3 - s * 1.65);
      const topSlab = new THREE.Mesh(floatTopGeo, materials.bridgeStone);
      topSlab.rotation.y = s * 1.2;
      topSlab.castShadow = topSlab.receiveShadow = true;
      const underGlow = new THREE.Mesh(floatRootGeo, materials.nightMushroomBiolum);
      underGlow.position.y = -0.02;
      stGrp.add(topSlab, underGlow);
      g5MoonBridge.add(stGrp);
      moonStones.push(stGrp);
    }
    worldGroup.add(g5MoonBridge);

    const owlShutterDoor = buildCarvedRockShutterDoor(2.6, 2.6);
    owlShutterDoor.position.set(-3.8, 3.2, -86.3);
    worldGroup.add(owlShutterDoor);

    // Gimmick 6: Stage 3 Right Rainbow Hidden Crystal Slope
    const g6RainbowSlope = new THREE.Group();
    g6RainbowSlope.position.set(3.8, -3.4, -90.8);
    const rainbowMatNames = ['gemAmber', 'gemEmerald', 'gemSapphire', 'gemRose'];
    const rainbowKerbGeo = bakeHeightVertexAO(
      new CaveTextures.RoundedBoxGeometry(0.16, 0.36, 1.28, 2, 0.04),
      -0.18,
      0.18,
      0.52,
      0.96
    );
    for (let s = 0; s < 6; s++) {
      const stepGrp = new THREE.Group();
      stepGrp.position.set(0, Math.sin((s / 5) * Math.PI) * 0.38, 3.5 - s * 1.4);
      const crystalSlab = new THREE.Mesh(
        new CaveTextures.RoundedBoxGeometry(2.22, 0.28, 1.32, 3, 0.08),
        materials[rainbowMatNames[s % 4]]
      );
      crystalSlab.castShadow = true;
      const innerVein = new THREE.Mesh(
        new CaveTextures.RoundedBoxGeometry(1.75, 0.11, 0.85, 2, 0.04),
        materials.crystalInnerCore
      );
      stepGrp.add(innerVein, crystalSlab);
      [-1, 1].forEach((side) => {
        const kerb = new THREE.Mesh(rainbowKerbGeo, materials.bridgeStone);
        kerb.position.x = side * 1.16;
        stepGrp.add(kerb);
      });
      g6RainbowSlope.add(stepGrp);
    }
    worldGroup.add(g6RainbowSlope);

    // Safety Pass: guarantee every mesh referencing a vertexColors:true material owns a valid `color` attribute
    worldGroup.traverse((obj) => {
      if (obj.isMesh && obj.geometry && obj.material && !Array.isArray(obj.material)) {
        if (obj.material.vertexColors && !obj.geometry.attributes.color) {
          obj.geometry.computeBoundingBox();
          const bb = obj.geometry.boundingBox;
          bakeHeightVertexAO(obj.geometry, bb ? bb.min.y : -0.5, bb ? bb.max.y : 0.5, 0.55, 0.98);
        }
      }
    });

    // Soft walk target indicator ring on floor
    const targetRingGeo = new THREE.RingGeometry(0.24, 0.36, 32);
    targetRingGeo.rotateX(-Math.PI / 2);
    const targetRingMat = new THREE.MeshBasicMaterial({
      color: CaveTextures.oklchToHex(0.82, 0.15, 96),
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const walkTargetRing = new THREE.Mesh(targetRingGeo, targetRingMat);
    walkTargetRing.position.y = 0.06;
    worldGroup.add(walkTargetRing);

    return {
      worldGroup,
      skyDome,
      floorMesh,
      waterMesh,
      raft: {
        group: raftGroup,
        oarPivot,
        seatOffsets: raftSeatOffsets,
        boarded: false
      },
      rockInstances: rockWallInstances,
      rockButtressInstances,
      archRibInstances,
      talusInstances,
      flagstoneMeshes,
      stalactiteMeshes,
      stalagmiteInstances,
      puddles,
      stoneLanterns,
      fireflyClusterLights,
      waymarkerLights,
      mossInstances,
      mushroomInstances,
      mushroomCapInstances,
      mushCoords,
      cracks,
      gems,
      creatures,
      gateCrystals,
      grandAltar: {
        group: grandAltarGroup,
        mainMesh: mainCrystalHolder,
        mainMat: mainCrystalMat,
        mainCoreMat,
        subCrystals,
        light: grandCrystalLight,
        hitMesh: grandHitMesh
      },
      gimmicks: {
        g1StoneBridge: { group: g1StoneBridge, open: false, targetY: -1.85 },
        g2ShyRockShutter: { mesh: g2ShyRockShutter, sealed: false, targetY: 2.9 },
        g3Waterway: { solarBar: solarWaterBar, shyLogBoom, solarOpen: false, shySealed: false },
        g4SolarStair: { group: g4SolarStair, open: false, targetY: -3.2 },
        g5MoonBridge: { group: g5MoonBridge, stones: moonStones, shutter: owlShutterDoor, open: false, sealed: false },
        g6RainbowSlope: { group: g6RainbowSlope, open: false, targetY: -3.4 }
      },
      walkTargetRing,
      targetRingMat
    };
  }

  global.CaveWorld = {
    GEM_TYPES,
    getFloorHeight,
    buildExplorer,
    buildCaveWorld
  };
})(window);
