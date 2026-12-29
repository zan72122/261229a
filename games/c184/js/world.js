/* global THREE, CaveTextures */
/**
 * js/world.js
 * v2 Visual Overhaul — True-3D Sculpted Cavern Architecture, Character Rig & Organic Creatures
 * - Preserves 100% of game mechanics, coordinates, hitboxes, and state-machine invariants:
 *   3 Stages, 18 Cracks, 12 4-Color Gems, 6 Shadow Creatures (8 bodies), 19 Resonance/Altar Crystals,
 *   1 Wooden Raft + 6 Companion Seats, and 6 Movable Route Gimmicks.
 * - Eliminates every raw primitive & flat void:
 *   * Exact shared `getFloorHeight(x, z)` terrain grounding (zero floating / sinking props)
 *   * Continuous 3-stage 3D sculpted Cave Ceiling Vault (Stage 1 intimate arch -> Stage 2 lake vault
 *     with distant skylight fissures -> Stage 3 soaring cathedral dome + 18 distant crystal spires)
 *   * 4 sculpted fracture-sliced rock prototypes across 44 macro cliff slabs, 52 midground alternating
 *     rock buttresses, 16 transverse overhead arch ribs, and 110 wall-base talus/scree boulders
 *   * 300 non-uniform beveled polygonal 3D flagstones with per-stone OKLCH slate/sandstone/moss/basalt variation
 *   * Midground spatial cue trio: 56 hanging wet fluted stalactite clusters + 26 stalagmites,
 *     12 real-time light-reflecting mirror puddles with dripping water & ripples, and 8 mossy Ishidoro
 *     stone-lantern waymarkers + 6 carved stone-lantern gate shrines
 *   * Full multi-layered Explorer character with chestnut hair, catchlight eyes, animated expressions,
 *     terracotta scarf tails, trimmed indigo poncho, linen tunic, leather belt/straps, breeches, laced boots,
 *     and articulated right & left arms physically gripping and swinging the glass firefly lantern
 */
(function (global) {
  'use strict';

  const GEM_TYPES = [
    { key: 'amber', matKey: 'gemAmber', hue: 78 },
    { key: 'emerald', matKey: 'gemEmerald', hue: 154 },
    { key: 'sapphire', matKey: 'gemSapphire', hue: 248 },
    { key: 'rose', matKey: 'gemRose', hue: 348 }
  ];

  // Deterministic pseudo-random helper for repeatable procedural masonry & rock layout
  function seededHash(n) {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return s - Math.floor(s);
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

  // Helper: LatheGeometry enforcing r >= 0.005 at poles and bottom -> outer -> top (+Y normal) winding
  function createLatheFromBottomToTop(profilePairs, segments) {
    const pts = profilePairs.map((p) => new THREE.Vector2(Math.max(0.005, p[0]), p[1]));
    const geo = new THREE.LatheGeometry(pts, segments || 32);
    geo.computeVertexNormals();
    return geo;
  }

  // Helper: Apply clean box-projected UVs in object/world meters so sculpted rocks & extrusions never stretch
  function applyBoxProjectedUVs(geo, scaleU = 0.45, scaleV = 0.45) {
    geo.computeVertexNormals();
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

  // Helper: Sculpted Fracture-Sliced Rock Prototype (4 geological variants, zero spherical silhouette!)
  function createSculptedRockPrototype(variantIdx) {
    const baseGeo = new THREE.IcosahedronGeometry(1.0, 2);
    const geo = baseGeo.index ? baseGeo.toNonIndexed() : baseGeo;
    const pos = geo.attributes.position;

    // Define 7 deterministic planar cleavage cuts per variant for natural angular strata facets & chips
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
        dist: 0.58 + seededHash(s + 7.4) * 0.28
      });
    }

    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);

      // Asymmetric strata elongation by variant
      if (variantIdx === 0) {
        // Towering cliff fault slab
        x *= 0.92 + 0.14 * y;
        z *= 1.06;
      } else if (variantIdx === 1) {
        // Overhanging horizontal rock shelf / buttress
        x *= 1.18 + 0.22 * Math.max(0, y);
        y *= 0.78;
        z *= 1.08;
      } else if (variantIdx === 2) {
        // Angular talus / scree boulder
        x *= 1.12;
        y *= 0.74;
        z *= 0.95;
      } else {
        // Transverse arch rib block
        x *= 1.24;
        y *= 0.82;
        z *= 0.88;
      }

      // Apply soft-beveled fracture plane slices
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

      // Stepped geological strata terrace & chipped edge ridges
      const strata = Math.sin(y * 5.2 + x * 1.4 + variantIdx * 1.7) * 0.065;
      const ridge = (1.0 - Math.abs(Math.sin(x * 3.8 - z * 3.3 + variantIdx))) * 0.085;
      const chip = Math.cos(x * 7.1 + y * 6.3 - z * 5.7) * 0.028;
      const disp = 1.0 + strata + ridge + chip;

      pos.setXYZ(i, x * disp, y * disp, z * disp);
    }

    return applyBoxProjectedUVs(geo, 0.36, 0.36);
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
    // Shift so top face sits cleanly at local y = 0 (sides extend down to -0.11m into soil!)
    geo.translate(0, -0.083, 0);

    // Subtly sculpt top face so flagstones catch raking lantern light naturally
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

  // Helper: Wet Fluted Stalactite / Stalagmite Cluster Geometry (main fluted cone + 2 fused side icicles + drip tip)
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
      // Anchor root at y = 0 (extending -Y for hanging stalactites, +Y for ground stalagmites)
      g.translate(0, isHanging ? -sp.len * 0.5 : sp.len * 0.5, 0);

      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        let vx = pos.getX(i);
        let vy = pos.getY(i);
        let vz = pos.getZ(i);
        const t = Math.abs(vy) / sp.len; // 0 at root -> 1 at tip
        const ang = Math.atan2(vz, vx);
        // Natural calcite fluting ribs + bulbous wet mineral rings + tiny terminal water-drop bead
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

  // Lightweight BufferGeometry merger for r128 core (without external BufferGeometryUtils)
  function mergeSimpleBufferGeometries(geos) {
    const nonIdx = geos.map((g) => (g.index ? g.toNonIndexed() : g));
    let totalVerts = 0;
    for (let i = 0; i < nonIdx.length; i++) {
      nonIdx[i].computeVertexNormals();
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
    // Left jagged edge bottom -> top
    shape.moveTo(-0.04, -0.54);
    shape.lineTo(-0.11, -0.32);
    shape.lineTo(-0.03, -0.10);
    shape.lineTo(-0.13, 0.14);
    shape.lineTo(-0.05, 0.36);
    shape.lineTo(0.01, 0.56);
    // Right jagged edge top -> bottom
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

    // Conform each vertex to exact terrain height + 0.016m thin water film so edges never float or clip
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

  // Helper: Terrain-Conformed Contact Shadow (AO disc) — zero Z-fighting, zero floating on undulating floor!
  function createContactAO(radiusX, radiusZ, mat, localY = 0.012) {
    const geo = new THREE.PlaneGeometry(radiusX * 2, radiusZ * 2, 4, 4);
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, mat);
    m.position.y = localY;
    m.renderOrder = 1;
    return m;
  }

  // Helper: Carved Multi-Tier Cave Stone-Lantern (Ishidoro) Builder
  // Used for both 8 Midground Waymarkers (isGateShrine = false) and 6 Resonance Gate Pedestals (isGateShrine = true)
  function buildStoneLanternStructure(materials, isGateShrine, seedIdx) {
    const grp = new THREE.Group();
    const s = isGateShrine ? 1.15 : 0.84;

    // 1. Foundation Stone (基礎石 - octagonal chiseled plinth)
    const kisoGeo = createLatheFromBottomToTop([
      [0.005, -0.06 * s],
      [0.54 * s, -0.06 * s],
      [0.52 * s, 0.10 * s],
      [0.40 * s, 0.18 * s],
      [0.005, 0.19 * s]
    ], 8);
    const kiso = new THREE.Mesh(kisoGeo, materials.bridgeStone);
    kiso.castShadow = kiso.receiveShadow = true;
    grp.add(kiso);

    // 2. Carved Fluted Shaft (竿) with middle band ring (節)
    const saoGeo = createLatheFromBottomToTop([
      [0.005, 0.17 * s],
      [0.21 * s, 0.18 * s],
      [0.18 * s, 0.42 * s],
      [0.22 * s, 0.47 * s],
      [0.18 * s, 0.52 * s],
      [0.17 * s, 0.74 * s],
      [0.005, 0.75 * s]
    ], 16);
    const sao = new THREE.Mesh(saoGeo, materials.bridgeStone);
    sao.castShadow = sao.receiveShadow = true;
    grp.add(sao);

    // 3. Mossy Middle Platform (中台 - lotus-carved flare)
    const chudaiGeo = createLatheFromBottomToTop([
      [0.005, 0.73 * s],
      [0.20 * s, 0.74 * s],
      [0.42 * s, 0.86 * s],
      [0.45 * s, 0.94 * s],
      [0.005, 0.95 * s]
    ], 8);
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

    for (let p = 0; p < 4; p++) {
      const pa = (p + 0.5) * Math.PI * 0.5;
      const pil = new THREE.Mesh(pillarGeo, materials.bridgeStone);
      pil.position.set(Math.cos(pa) * pillarOffset, 0.93 * s, Math.sin(pa) * pillarOffset);
      pil.castShadow = true;
      grp.add(pil);
    }

    // Curved Upturned Stone Roof (反り笠 + 宝珠 finial)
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
    const kasa = new THREE.Mesh(kasaGeo, materials.bridgeStone);
    kasa.castShadow = kasa.receiveShadow = true;
    grp.add(kasa);

    const roofMoss = new THREE.Mesh(mossPuffGeo, materials.glowMoss);
    roofMoss.position.set(0.22 * s, roofBaseY + 0.17 * s, 0.14 * s);
    roofMoss.rotation.z = -0.36;
    grp.add(roofMoss);

    const ao = createContactAO(0.76 * s, 0.76 * s, materials.contactShadow, 0.014);
    grp.add(ao);

    return {
      group: grp,
      cradleY: 0.95 * s,
      fireboxCenterY: 0.95 * s + pillarH * 0.46
    };
  }

  // Helper: Organic Curved Leaf / Kelp Ribbon Geometry (eliminates raw cylinders/spheres on Rabbit-Lizard, Otter, Owl-Squirrel)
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
      // 0: Plump Velvety Mole with Gilled Red-Spotted Mushroom Cap Hat & Digging Claws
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

      // Two-part Mushroom Cap Hat: thick rolled red-spotted cap top + radially gilled cream underside!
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
      // Organic wavy rim undulation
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

      // 3-clawed digging forepaws & hind feet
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
      // 1: Sleepy Lop-Eared Rabbit-Lizard (Curved leaf-blade ears + dorsal crests + curled tapered tail)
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

      // Curved supple leaf-blade ears (replaces raw CylinderGeometry!)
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

      // Cute lizard dorsal ridge plates & segmented curled tail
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
      // 2: Glossy Big Frog Hugging Vesicular Pumice Swim-Ring with Webbed Hands & Feet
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

      // Cream vocal throat sac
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

      // Sculpted organic vesicular pumice stone float-ring (deformed irregular stone ring, not smooth primitive torus!)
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

      // Webbed 3-toed hands hugging the pumice ring + webbed hind flippers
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
      // 3: Sleeping Otter with Undulating Kelp-Ribbon Wig & Favorite Tummy River Stone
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

      // Favorite smooth river stone held by both paws on the otter's belly!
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

      // Tapered otter rudder tail
      const otterTail = new THREE.Mesh(createOrganicLeafBladeGeometry(0.18, 0.52, -0.14, 0.025), materials.creatureOtter);
      otterTail.rotation.x = -Math.PI * 0.42;
      otterTail.position.set(0, 0.16, -0.24);
      bodyGroup.add(otterTail);

      // Undulating kelp/seaweed ribbon wig (7 curved organic kelp blades, zero straight cylinders!)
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
      // 4: Three Stacked Rock-Bear Cubs with Cream Belly Bibs & Shoulder-Gripping Forepaws!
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

        // Cream crescent chest/belly bib (腹当て模様) + sculpted snout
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

          // Forepaws: upper cubs reach down to grip the shoulders of the cub below!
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
          // Translucent amber crystal crown + inner core on top cub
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
      // 5: Plumed Owl-Squirrel with Feather Ear-Tufts, Curled Squirrel Tail & Veined Overlapping Fern Wings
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

      // Curved owl beak (sculpted organic leaf/beak taper, not raw cone)
      const beak = new THREE.Mesh(createOrganicLeafBladeGeometry(0.11, 0.16, -0.06, 0.025), materials.explorerHat);
      beak.rotation.x = Math.PI * 0.58;
      beak.position.set(0, 0.62, 0.37);
      bodyGroup.add(beak);
      addExpressiveEyes(bodyGroup, 0.68, 0.35, 0.15, 1.12);

      // Decorative feather ear-tufts (飾り羽耳)
      [-1, 1].forEach((dir) => {
        const tuft = new THREE.Mesh(createOrganicLeafBladeGeometry(0.12, 0.32, -0.08, 0.02), materials.creatureOwlSquirrel);
        tuft.position.set(dir * 0.20, 0.86, 0.06);
        tuft.rotation.set(-0.15, 0, -dir * 0.42);
        bodyGroup.add(tuft);
      });

      // Fluffy curled squirrel tail behind
      const tailLeaf = new THREE.Mesh(createOrganicLeafBladeGeometry(0.28, 0.68, 0.34, 0.06), materials.creatureOwlSquirrel);
      tailLeaf.position.set(0, 0.24, -0.34);
      tailLeaf.rotation.x = -0.38;
      bodyGroup.add(tailLeaf);

      // Overlapping veined fern-frond blanket wings (2 layered fronds per wing!)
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
  // Build Protagonist Explorer (Full Layered Wardrobe, Chestnut Hair, Expressions & Articulated Arms)
  // ---------------------------------------------------------------------------
  function buildExplorer(materials) {
    const root = new THREE.Group();
    const rig = new THREE.Group();
    root.add(rig);

    // Body & independent per-foot Contact Shadow AO discs
    const ao = createContactAO(0.54, 0.54, materials.contactShadow, 0.012);
    const footAOL = createContactAO(0.19, 0.24, materials.contactShadow, 0.014);
    const footAOR = createContactAO(0.19, 0.24, materials.contactShadow, 0.014);
    footAOL.position.set(-0.13, 0.014, 0.03);
    footAOR.position.set(0.13, 0.014, 0.03);
    root.add(ao, footAOL, footAOR);

    // 1. Articulated Lower Body: Olive-Taupe Breeches, Folded Socks & Laced Oiled-Leather Boots
    function buildArticulatedLeg(sideSign) {
      const hipPivot = new THREE.Group();
      hipPivot.position.set(sideSign * 0.125, 0.36, 0.0);

      // Puffy explorer breeches thigh
      const pantGeo = createLatheFromBottomToTop([
        [0.005, -0.15],
        [0.088, -0.14],
        [0.118, -0.06],
        [0.112, 0.02],
        [0.005, 0.04]
      ], 24);
      const pant = new THREE.Mesh(pantGeo, materials.explorerPants);
      pant.castShadow = pant.receiveShadow = true;
      hipPivot.add(pant);

      // Calf & folded cream wool sock cuff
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
      hipPivot.add(sock);

      // Detailed Oiled-Leather Adventure Boot (ankle cuff + contoured toe + dark lugged sole + laces)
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

    // Pelvis / shorts waist bridge
    const pelvis = new THREE.Mesh(
      createLatheFromBottomToTop([[0.005, 0.29], [0.22, 0.31], [0.23, 0.39], [0.005, 0.41]], 26),
      materials.explorerPants
    );
    pelvis.castShadow = true;
    rig.add(pelvis);

    // 2. Unbleached Cream-Linen Inner Tunic Hem (y = 0.34 .. 0.51m)
    const tunicGeo = createLatheFromBottomToTop([
      [0.005, 0.34],
      [0.315, 0.345],
      [0.305, 0.42],
      [0.265, 0.52],
      [0.005, 0.54]
    ], 32);
    const tunic = new THREE.Mesh(tunicGeo, materials.explorerTunic);
    tunic.castShadow = tunic.receiveShadow = true;
    rig.add(tunic);

    // Oiled-Leather Waist Belt & Brass Buckle at y = 0.44m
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

    // 3. Flared Indigo-Blue Wool Poncho (y = 0.47 .. 0.77m) with Pleats & Cream Border Trim
    const ponchoGeo = createLatheFromBottomToTop([
      [0.005, 0.47],
      [0.352, 0.475],
      [0.335, 0.56],
      [0.275, 0.68],
      [0.195, 0.76],
      [0.005, 0.775]
    ], 36);
    // Add gentle natural cloth fold pleats around poncho skirt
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
    poncho.castShadow = poncho.receiveShadow = true;
    rig.add(poncho);

    // Cream linen border trim band along poncho lower hem + brass collar brooch
    const ponchoTrim = new THREE.Mesh(
      new THREE.TorusGeometry(0.344, 0.016, 16, 36),
      materials.explorerTunic
    );
    ponchoTrim.rotation.x = Math.PI * 0.5;
    ponchoTrim.position.y = 0.482;
    rig.add(ponchoTrim);

    const collarBrooch = new THREE.Mesh(new THREE.SphereGeometry(0.034, 18, 14), materials.lanternBrass);
    collarBrooch.scale.set(1.1, 1.1, 0.6);
    collarBrooch.position.set(0, 0.72, 0.235);
    rig.add(collarBrooch);

    // Leather Backpack Shoulder Straps wrapping from front chest over shoulders to back
    [-1, 1].forEach((dir) => {
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.022, 14, 26, Math.PI * 1.18), materials.explorerLeather);
      strap.rotation.y = Math.PI * 0.5 + dir * 0.16;
      strap.rotation.x = 0.25;
      strap.position.set(dir * 0.145, 0.62, -0.02);
      rig.add(strap);
    });

    // 4. Madder-Terracotta Twill Scarf Collar + 2 Swaying Back Scarf Tails
    const scarfCollar = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.056, 20, 30), materials.explorerScarf);
    scarfCollar.rotation.x = Math.PI * 0.5 + 0.10;
    scarfCollar.position.set(0, 0.775, 0.015);
    scarfCollar.castShadow = true;
    rig.add(scarfCollar);

    const scarfTailGeo = createOrganicLeafBladeGeometry(0.095, 0.30, 0.06, 0.016);
    const scarfTailL = new THREE.Mesh(scarfTailGeo, materials.explorerScarf);
    const scarfTailR = new THREE.Mesh(scarfTailGeo, materials.explorerScarf);
    scarfTailL.position.set(-0.17, 0.76, -0.11);
    scarfTailR.position.set(-0.09, 0.75, -0.14);
    scarfTailL.rotation.set(Math.PI * 0.88, 0.2, -0.18);
    scarfTailR.rotation.set(Math.PI * 0.90, -0.1, 0.12);
    scarfTailL.castShadow = scarfTailR.castShadow = true;
    rig.add(scarfTailL, scarfTailR);

    // 5. Head, Chestnut Bob Hair, Ears, Catchlight Eyes, Expressions & Leather-Banded Hat
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.935, 0.02);
    rig.add(headGroup);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.225, 28, 24), materials.explorerSkin);
    head.castShadow = head.receiveShadow = true;
    headGroup.add(head);

    // Cute rounded ears & small button nose
    [-1, 1].forEach((dir) => {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.048, 18, 14), materials.explorerSkin);
      ear.scale.set(0.55, 0.95, 0.85);
      ear.position.set(dir * 0.218, -0.01, -0.01);
      headGroup.add(ear);

      const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.038, 16, 12), materials.explorerBlush);
      cheek.scale.set(1.25, 0.72, 0.45);
      cheek.position.set(dir * 0.128, -0.045, 0.185);
      headGroup.add(cheek);
    });

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.026, 16, 12), materials.explorerSkin);
    nose.position.set(0, -0.018, 0.226);
    headGroup.add(nose);

    // Glossy eyes with white catchlights + blinking eyelids + movable eyebrows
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
      lid.rotation.x = -1.35; // Open upward by default; rotates to 0.15 when blinking!
      eyeSocket.add(lid);
      eyelids.push(lid);

      headGroup.add(eyeSocket);

      const brow = new THREE.Mesh(browGeo, materials.explorerHair);
      brow.position.set(dir * 0.084, 0.068, 0.205);
      brow.rotation.z = -dir * 0.08;
      headGroup.add(brow);
      brows.push(brow);
    });

    // 3D Sculpted Mouth Expressions (mouthCalm, mouthHappy, mouthCareful)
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

    // Sculpted Chestnut Bob Hair (back bob locks + side cheek locks + front bangs under hat brim!)
    const hairGroup = new THREE.Group();
    headGroup.add(hairGroup);

    const hairSkullCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.232, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.65),
      materials.explorerHair
    );
    hairSkullCap.rotation.x = -0.24;
    hairGroup.add(hairSkullCap);

    // 7 rounded bob-hair tufts framing the back & sides of the head (clearly visible from the gameplay rear/3-4 camera!)
    const backLockGeo = createOrganicLeafBladeGeometry(0.115, 0.24, -0.07, 0.025);
    for (let h = 0; h < 7; h++) {
      const ha = Math.PI * 0.62 + (h / 6) * Math.PI * 0.76; // spans left-side -> back -> right-side
      const lock = new THREE.Mesh(backLockGeo, materials.explorerHair);
      lock.position.set(Math.sin(ha) * 0.20, 0.05, Math.cos(ha) * 0.20);
      lock.rotation.set(Math.PI * 0.94, ha, (h - 3) * 0.06);
      lock.castShadow = true;
      hairGroup.add(lock);
    }

    // Side locks & front bangs peeking under hat brim
    [-1, 1].forEach((dir) => {
      const sideLock = new THREE.Mesh(createOrganicLeafBladeGeometry(0.078, 0.19, 0.05, 0.018), materials.explorerHair);
      sideLock.position.set(dir * 0.185, 0.06, 0.11);
      sideLock.rotation.set(Math.PI * 0.92, dir * 0.55, dir * 0.15);
      hairGroup.add(sideLock);
    });
    for (let b = -1; b <= 1; b++) {
      const bang = new THREE.Mesh(createOrganicLeafBladeGeometry(0.072, 0.12, 0.04, 0.015), materials.explorerHair);
      bang.position.set(b * 0.062, 0.125, 0.185);
      bang.rotation.set(Math.PI * 0.90, 0, b * 0.14);
      hairGroup.add(bang);
    }

    // Wide-Brimmed Felt Adventure Hat + Oiled-Leather Hatband + Forged Brass Buckle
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
    // Subtle organic explorer-brim curve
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
    hatGroup.add(hatMesh);

    const hatBand = new THREE.Mesh(
      createLatheFromBottomToTop([[0.238, 0.065], [0.254, 0.068], [0.249, 0.115], [0.235, 0.118]], 32),
      materials.explorerLeather
    );
    hatGroup.add(hatBand);

    const hatBuckle = new THREE.Mesh(
      new CaveTextures.RoundedBoxGeometry(0.068, 0.054, 0.026, 2, 0.008),
      materials.lanternBrass
    );
    hatBuckle.position.set(0.155, 0.092, 0.195);
    hatBuckle.rotation.y = 0.68;
    hatGroup.add(hatBuckle);

    // 6. Expandable Glowing 12-Gem Backpack (with Leather Trim, Brass Clasps & Gem Bezels)
    const backpackGroup = new THREE.Group();
    backpackGroup.position.set(0, 0.57, -0.275);
    rig.add(backpackGroup);

    const packMat = materials.backpackCloth.clone();
    const packBody = new THREE.Mesh(
      new CaveTextures.RoundedBoxGeometry(0.41, 0.43, 0.25, 3, 0.075),
      packMat
    );
    packBody.castShadow = true;
    backpackGroup.add(packBody);

    const packFlap = new THREE.Mesh(
      new CaveTextures.RoundedBoxGeometry(0.43, 0.135, 0.27, 3, 0.055),
      materials.explorerLeather
    );
    packFlap.position.set(0, 0.175, -0.008);
    packFlap.castShadow = true;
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

    const backpackLight = new THREE.PointLight(CaveTextures.oklchToHex(0.75, 0.15, 78), 0.0, 4.4, 2.0);
    backpackLight.position.set(0, 0.0, -0.26);
    backpackGroup.add(backpackLight);

    // 7. Articulated Left Arm (Upper Sleeve -> Rolled Cuff & Elbow -> Forearm -> Hand with Thumb)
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
    leftShoulder.position.set(-0.23, 0.69, 0.02);
    leftShoulder.rotation.z = 0.22;
    rig.add(leftShoulder);

    const leftUpperMesh = new THREE.Mesh(upperSleeveGeo, materials.explorerCloak);
    leftUpperMesh.castShadow = true;
    leftShoulder.add(leftUpperMesh);

    const leftElbow = new THREE.Group();
    leftElbow.position.set(0, -0.18, 0);
    leftElbow.rotation.x = -0.34;
    leftShoulder.add(leftElbow);

    const leftCuff = new THREE.Mesh(cuffGeo, materials.explorerTunic);
    const leftForearmMesh = new THREE.Mesh(forearmGeo, materials.explorerSkin);
    leftForearmMesh.castShadow = true;
    const leftHand = new THREE.Mesh(new THREE.SphereGeometry(0.052, 20, 16), materials.explorerSkin);
    leftHand.scale.set(0.95, 1.08, 0.85);
    leftHand.position.set(0, -0.19, 0.0);
    const leftThumb = new THREE.Mesh(new THREE.SphereGeometry(0.022, 14, 12), materials.explorerSkin);
    leftThumb.scale.set(0.8, 1.3, 0.8);
    leftThumb.position.set(0.038, -0.18, 0.024);
    leftElbow.add(leftCuff, leftForearmMesh, leftHand, leftThumb);

    // 8. Articulated Right Arm Physically Gripping the Glass Lantern's Brass Bail!
    const rightShoulder = new THREE.Group();
    rightShoulder.position.set(0.23, 0.69, 0.03);
    rightShoulder.rotation.set(-0.52, -0.08, -0.18);
    rig.add(rightShoulder);

    const rightUpperMesh = new THREE.Mesh(upperSleeveGeo, materials.explorerCloak);
    rightUpperMesh.castShadow = true;
    rightShoulder.add(rightUpperMesh);

    const rightElbow = new THREE.Group();
    rightElbow.position.set(0, -0.18, 0);
    rightElbow.rotation.x = -0.68; // bends forearm forward-downward to hold lantern cleanly ahead
    rightShoulder.add(rightElbow);

    const rightCuff = new THREE.Mesh(cuffGeo, materials.explorerTunic);
    const rightForearmMesh = new THREE.Mesh(forearmGeo, materials.explorerSkin);
    rightForearmMesh.castShadow = true;
    rightElbow.add(rightCuff, rightForearmMesh);

    // Sculpted gripping right hand at wrist tip (0, -0.19, 0)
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
    gripThumb.position.set(-0.038, 0.004, 0.022);
    rightWristGrip.add(gripPalm, gripFingers, gripThumb);

    // Pendulum suspension pivot right inside the gripped hand -> hangs vertically in world gravity!
    const lanternPendulumPivot = new THREE.Group();
    lanternPendulumPivot.position.set(0, -0.008, 0.012);
    rightWristGrip.add(lanternPendulumPivot);

    // Lantern jar center sits 0.225m below the top apex of the brass bail so the hand literally holds the bail!
    const lanternJarGroup = new THREE.Group();
    lanternJarGroup.position.set(0, -0.225, 0);
    lanternPendulumPivot.add(lanternJarGroup);

    // Forged Brass Bail Handle (top apex at y = +0.225 -> meets gripFingers at (0,0,0) of pendulum pivot!)
    const bail = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.013, 16, 28, Math.PI), materials.lanternBrass);
    bail.position.y = 0.13;
    bail.castShadow = false; // Zero self-shadowing on internal lantern PointLight!
    lanternJarGroup.add(bail);

    // Brass suspension ears, ventilator chimney cap, 4 protective cage rods & contoured base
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

    // Physical inverse-square (decay = 2.0!) shadow-casting Lantern PointLight
    const lanternLight = new THREE.PointLight(CaveTextures.oklchToHex(0.85, 0.155, 79), 7.6, 10.5, 2.0);
    lanternLight.position.set(0, 0.01, 0);
    lanternLight.castShadow = true;
    lanternLight.shadow.mapSize.set(512, 512);
    lanternLight.shadow.camera.near = 0.18;
    lanternLight.shadow.camera.far = 18.0;
    lanternLight.shadow.bias = -0.0025;
    if ('normalBias' in lanternLight.shadow) {
      lanternLight.shadow.normalBias = 0.02;
    }
    lanternJarGroup.add(lanternLight);

    // Aimable Directional Lantern Beam SpotLight (shadow enabled dynamically while aiming!)
    const beamSpot = new THREE.SpotLight(CaveTextures.oklchToHex(0.86, 0.145, 80), 0.0, 15.0, Math.PI / 5.2, 0.55, 1.8);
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

    const coneGeo = new THREE.ConeGeometry(1.55, 6.2, 28, 1, true);
    coneGeo.translate(0, -3.1, 0);
    coneGeo.rotateX(Math.PI * 0.5);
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
      leftShoulder,
      leftElbow,
      lanternArm: rightShoulder,
      lanternPendulumPivot,
      lanternJarGroup,
      lanternLight,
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

    // 1. Deep Abyssal Safety Sky Vault behind sculpted 3D cavern enclosure
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(148, 28, 20), materials.skyVault);
    skyDome.position.set(0, 0, -48);
    scene.add(skyDome);

    // 2. Sculpted Cavern Base Floor with Vertex-Color Ambient Occlusion & Exact `getFloorHeight`
    const floorGeo = new THREE.PlaneGeometry(24, 130, 76, 228);
    floorGeo.rotateX(-Math.PI / 2);
    const posAttr = floorGeo.attributes.position;
    const floorColors = new Float32Array(posAttr.count * 3);

    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i) - 48; // spans Z = +17 down to -113
      posAttr.setZ(i, z);
      const y = getFloorHeight(x, z);
      posAttr.setY(i, y);

      // Bake vertex-color AO: darker along wall skirts, chasm trenches, and lake floor
      const absX = Math.abs(x);
      let aoShade = 0.94 - smoothstepLocal(2.6, 6.4, absX) * 0.56;
      if (y < -0.25) {
        aoShade *= Math.max(0.16, 1.0 + y * 0.34);
      }
      const patch = 0.90 + 0.14 * Math.sin(x * 0.55 - z * 0.22);
      const vShade = Math.max(0.10, Math.min(1.0, aoShade * patch));
      floorColors[i * 3] = vShade * 0.96;
      floorColors[i * 3 + 1] = vShade * 0.98;
      floorColors[i * 3 + 2] = vShade * 1.02;
    }
    floorGeo.setAttribute('color', new THREE.BufferAttribute(floorColors, 3));
    floorGeo.computeVertexNormals();
    const floorMesh = new THREE.Mesh(floorGeo, materials.caveGround);
    floorMesh.receiveShadow = true;
    worldGroup.add(floorMesh);

    function smoothstepLocal(e0, e1, v) {
      const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0)));
      return t * t * (3 - 2 * t);
    }

    // 3. Continuous 3-Stage 3D Cave Ceiling Dome (`ceilingMesh`) + Apse Back Cliff + Stage 2 Skylight Fissures
    // Eliminates the empty flat background at top/back of screen across all 3 stages!
    (function buildCaveCeilingDome() {
      const uSegs = 44; // cross-section arch from right base -> crown -> left base
      const vSegs = 176; // Z = +16 down to -114
      const verts = [];
      const uvs = [];
      const cols = [];
      const indices = [];

      for (let iv = 0; iv <= vSegs; iv++) {
        const fv = iv / vSegs;
        const z = 16.0 - fv * 130.0;

        // Stage-dependent cavern crown height & width:
        // Stage 1 (+16..-26): intimate low ceiling 4.8..6.1m
        // Stage 2 (-26..-66): broad lake cavern vault 6.9..9.2m
        // Stage 3 (-66..-114): soaring cathedral dome 8.8..13.4m tapering down into back apse wall at Z=-114
        const toStage2 = smoothstepLocal(-21.0, -31.0, z);
        const toStage3 = smoothstepLocal(-62.0, -72.0, z);
        const apseClose = smoothstepLocal(-105.0, -113.8, z);

        let crownH = 5.25 + toStage2 * 2.85 + toStage3 * 3.95;
        crownH += Math.sin(z * 0.24) * 0.45 + Math.cos(z * 0.53) * 0.28;
        crownH *= (1.0 - apseClose * 0.88);

        let halfSpanX = 7.4 + toStage2 * 2.1 + toStage3 * 1.4;
        halfSpanX *= (1.0 - apseClose * 0.85);

        for (let iu = 0; iu <= uSegs; iu++) {
          const fu = iu / uSegs;
          const archTheta = fu * Math.PI; // 0 (right wall base) -> PI/2 (crown) -> PI (left wall base)
          const cosT = Math.cos(archTheta);
          const sinT = Math.sin(archTheta);

          // Sculpted rock vault ribs & pockets
          const rib =
            Math.sin(z * 0.42 + archTheta * 3.0) * 0.42 +
            Math.cos(z * 0.88 - archTheta * 5.0) * 0.26 +
            Math.sin(z * 1.65 + archTheta * 9.0) * 0.14;
          const pocket = Math.max(0, Math.sin(z * 0.61 + archTheta * 4.0));

          const x = cosT * (halfSpanX + rib * 0.55);
          // Arch profile starts below floor (-0.9m) at side walls and rises to crownH
          const archShape = Math.pow(sinT, 0.76);
          const y = -0.9 + archShape * (crownH + 0.9) + rib * 0.48 * sinT;

          verts.push(x, y, z);
          uvs.push(fu * 5.5, fv * 22.0);

          // Deep pocket vertex-color AO (crown crevices drop to dark L ~0.04..0.10, lower ribs catch bounce)
          let cR = 0.22 + (1.0 - sinT) * 0.32 - pocket * 0.15;
          let cG = 0.23 + (1.0 - sinT) * 0.32 - pocket * 0.15;
          let cB = 0.27 + (1.0 - sinT) * 0.34 - pocket * 0.14;

          // Stage 2 high ceiling skylight fissures leaking subtle cool moonlight cyan!
          if (z < -30 && z > -61 && Math.abs(archTheta - Math.PI * 0.5) < 0.24) {
            const skyPulse = Math.pow(Math.max(0, Math.sin((z + 30) * 0.38)), 6.0);
            cR += skyPulse * 0.22;
            cG += skyPulse * 0.42;
            cB += skyPulse * 0.58;
          }

          cols.push(
            Math.max(0.04, Math.min(0.95, cR)),
            Math.max(0.04, Math.min(0.95, cG)),
            Math.max(0.05, Math.min(1.0, cB))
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
          // Inward-facing winding (normals point toward cave interior (0, 1.5, z))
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

      // Stage 2 Distant Ceiling Skylight Fissure Glow Slits (3 subtle cool cyan cracks high at y ~ 8.4m)
      const skySlitMat = new THREE.MeshBasicMaterial({
        color: CaveTextures.oklchToHex(0.62, 0.095, 214),
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: true
      });
      [-34.5, -45.5, -54.5].forEach((sz, idx) => {
        const slit = new THREE.Mesh(createJaggedFissureGeometry(), skySlitMat);
        slit.position.set((idx - 1) * 1.1, 8.35, sz);
        slit.rotation.set(Math.PI * 0.5, 0, 0.35 + idx * 0.4);
        slit.scale.set(2.4, 3.6, 1.0);
        worldGroup.add(slit);
      });
    })();

    // 4. Multi-Hierarchy Rock Formations (4 Sculpted Prototypes: 44 Macro Walls + 52 Midground Buttresses + 110 Talus + 48 Transverse Arch Stones)
    const rockProtoWall = createSculptedRockPrototype(0);
    const rockProtoButtress = createSculptedRockPrototype(1);
    const rockProtoTalus = createSculptedRockPrototype(2);
    const rockProtoArch = createSculptedRockPrototype(3);

    const applyRockTint = (instMesh, idx, seed, darkBias = 0) => {
      const warmMix = seededHash(seed * 3.7);
      const hue = warmMix > 0.62 ? (64 + seededHash(seed + 1.1) * 14) : (244 + seededHash(seed + 2.3) * 20);
      const L = Math.max(0.32, Math.min(0.86, 0.64 + (seededHash(seed + 5.9) - 0.5) * 0.24 - darkBias));
      const C = warmMix > 0.62 ? 0.045 : 0.032;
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

    // (4b) 52 Midground Alternating Rock Ledges & Buttresses (|x| = 2.9 .. 5.2m, framing midground depth without blocking paths!)
    const BUTTRESS_COUNT = 52;
    const rockButtressInstances = new THREE.InstancedMesh(rockProtoButtress, materials.caveRock, BUTTRESS_COUNT);
    rockButtressInstances.castShadow = true;
    rockButtressInstances.receiveShadow = true;
    for (let i = 0; i < BUTTRESS_COUNT; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const z = 9.5 - (i / (BUTTRESS_COUNT - 1)) * 113.0;

      // Respect right sneak tunnel (Stage 1: z in [-14.2..-25.0], x > 1.9), Stage 2 right sneak channel, & Stage 3 outer bridges
      const inS1RightSneak = side > 0 && z < -13.8 && z > -25.2;
      const inS2RightSneak = side > 0 && z < -50.5 && z > -61.5;
      const inS3Bridges = z < -81.0 && z > -96.2;

      let x = side * (3.35 + seededHash(i * 8.7) * 1.45);
      let sx = 1.35 + seededHash(i * 4.9) * 1.15;
      let sy = 1.05 + seededHash(i * 6.3) * 1.30;
      let sz = 1.50 + seededHash(i * 12.1) * 1.20;
      let y = getFloorHeight(x, z) + sy * 0.42;

      if (inS1RightSneak || inS2RightSneak || inS3Bridges) {
        // Elevate into an overhanging rock brow arch (y = 3.0..4.1m) so players walk smoothly underneath while seeing rich midground rock!
        x = side * (3.2 + seededHash(i * 3.9) * 1.3);
        y = 3.15 + seededHash(i * 15.7) * 0.95;
        sy = 0.95 + seededHash(i * 2.7) * 0.65;
      } else if (z < -27.5 && z > -65.0) {
        // Lake rocky sea-stack outcrops flanking the raft route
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

    // (4c) 16 Transverse Overhead Rock Arch Ribs (16 arches x 3 stones = 48 instances framing foreground/midground top!)
    const ARCH_COUNT = 16;
    const ARCH_STONES = ARCH_COUNT * 3;
    const archRibInstances = new THREE.InstancedMesh(rockProtoArch, materials.caveRock, ARCH_STONES);
    archRibInstances.castShadow = true;
    archRibInstances.receiveShadow = true;
    const archZList = [5.2, -2.5, -10.5, -18.4, -26.4, -34.0, -43.0, -51.5, -58.2, -65.8, -72.5, -79.5, -86.1, -93.0, -100.8, -106.5];
    for (let a = 0; a < ARCH_COUNT; a++) {
      const az = archZList[a];
      const isS2 = az < -26.5 && az >= -65.8;
      const isS3 = az < -65.8;
      const archH = isS3 ? 6.8 + (a % 3) * 0.9 : (isS2 ? 5.8 + (a % 2) * 0.7 : 4.35 + (a % 2) * 0.45);
      const span = isS3 ? 5.6 : (isS2 ? 5.8 : 4.5);

      // Left haunch, Crown keystone, Right haunch
      const subSpecs = [
        { x: -span * 0.72, y: archH - 0.85, rz: -0.58, sx: 2.2, sy: 1.15, sz: 1.35 },
        { x: (a % 2 === 0 ? 0.35 : -0.35), y: archH, rz: 0.05, sx: 2.6, sy: 1.05, sz: 1.45 },
        { x: span * 0.72, y: archH - 0.85, rz: 0.58, sx: 2.2, sy: 1.15, sz: 1.35 }
      ];
      for (let k = 0; k < 3; k++) {
        const idx = a * 3 + k;
        const sp = subSpecs[k];
        dummy.position.set(sp.x, sp.y, az);
        dummy.rotation.set((seededHash(idx * 4.1) - 0.5) * 0.18, (seededHash(idx * 6.7) - 0.5) * 0.35, sp.rz);
        dummy.scale.set(sp.sx, sp.sy, sp.sz);
        dummy.updateMatrix();
        archRibInstances.setMatrixAt(idx, dummy.matrix);
        applyRockTint(archRibInstances, idx, idx + 400, 0.08);
      }
    }
    archRibInstances.instanceMatrix.needsUpdate = true;
    if (archRibInstances.instanceColor) archRibInstances.instanceColor.needsUpdate = true;
    worldGroup.add(archRibInstances);

    // (4d) 110 Wall-Base & Pedestal Scree / Talus Boulders (0.25..0.85m, clustered in natural groups of 3..5!)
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
        // Group around lake shore docks & rock islands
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

    // 5. Midground Puddle Coordinates (Defined early so nearby flagstones turn dark wet basalt!)
    const puddleCoords = [
      // Stage 1 (7 puddles)
      { x: 0.55,  z: 2.5,   rx: 0.95, rz: 0.78 },
      { x: -0.85, z: -1.6,  rx: 1.18, rz: 0.92 },
      { x: 0.75,  z: -5.8,  rx: 1.05, rz: 0.86 },
      { x: -0.60, z: -10.5, rx: 1.32, rz: 1.02 },
      { x: 0.88,  z: -13.7, rx: 0.98, rz: 0.82 },
      { x: 3.05,  z: -17.1, rx: 0.86, rz: 0.76 },
      { x: -0.25, z: -25.1, rx: 1.24, rz: 0.90 },
      // Stage 3 (5 puddles)
      { x: 0.42,  z: -67.8, rx: 1.28, rz: 0.96 },
      { x: -1.05, z: -72.0, rx: 1.15, rz: 0.88 },
      { x: 0.92,  z: -76.8, rx: 1.38, rz: 1.05 },
      { x: -0.68, z: -81.0, rx: 1.12, rz: 0.86 },
      { x: 0.15,  z: -96.4, rx: 1.45, rz: 1.08 }
    ];

    // 6. 300 Non-Uniform 3D Beveled Polygonal Flagstones (3 geometries x 100 instances = 300)
    const flagGeos = [
      createIrregularFlagstoneGeometry(5, 11.4),
      createIrregularFlagstoneGeometry(6, 29.8),
      createIrregularFlagstoneGeometry(7, 53.2)
    ];
    const flagBuckets = [[], [], []];

    // Generate 300 organic crazy-paving coordinates across Stage 1 (+8.0..-26.0) & Stage 3 (-66.2..-101.0)
    const candidateStones = [];
    let attemptSeed = 1;
    while (candidateStones.length < 300 && attemptSeed < 4500) {
      attemptSeed++;
      const inStage1 = candidateStones.length < 168;
      const z = inStage1
        ? (8.0 - seededHash(attemptSeed * 3.1) * 34.0)
        : (-66.2 - seededHash(attemptSeed * 3.7) * 34.8);

      // Determine path width band (wider at altar plaza & sneak forks)
      let minX = -3.2;
      let maxX = 3.2;
      if (z < -18.1 && z > -24.3) {
        // Stage 1 chasm: pave ONLY the solid right sneak tunnel floor (x in [2.25, 4.35])!
        minX = 2.25;
        maxX = 4.35;
      } else if (z < -86.1 && z > -95.4) {
        // Stage 3 chasm: bridged by 3 movable bridges, skip floor stones
        continue;
      } else if (z <= -95.4) {
        minX = -4.2;
        maxX = 4.2;
      }
      const x = minX + seededHash(attemptSeed * 7.3) * (maxX - minX);

      // Size tier: hero slab (1.05..1.38m), medium stone (0.65..0.95m), small cobble (0.40..0.58m)
      const tierRoll = seededHash(attemptSeed * 11.9);
      const radius = tierRoll > 0.76
        ? (1.05 + seededHash(attemptSeed * 13.7) * 0.33)
        : (tierRoll > 0.30
          ? (0.65 + seededHash(attemptSeed * 17.1) * 0.30)
          : (0.40 + seededHash(attemptSeed * 19.3) * 0.18));

      // Enforce natural joint spacing (0.06..0.18m mortar gap, zero overlap grid!)
      let overlaps = false;
      for (let j = candidateStones.length - 1; j >= 0; j--) {
        const other = candidateStones[j];
        if (Math.abs(other.z - z) > 1.8) continue;
        const minDist = (radius + other.radius) * 0.50 + 0.07;
        const dx = other.x - x;
        const dz = other.z - z;
        if (dx * dx + dz * dz < minDist * minDist) {
          overlaps = true;
          break;
        }
      }
      if (!overlaps) {
        candidateStones.push({ x, z, radius, seed: attemptSeed });
      }
    }
    // Fill any remaining up to exact 300 along stone edges
    while (candidateStones.length < 300) {
      const idx = candidateStones.length;
      const z = idx % 2 === 0 ? (7.5 - (idx % 32) * 0.95) : (-66.5 - (idx % 20) * 0.95);
      const x = (idx % 2 === 0 ? -1 : 1) * (2.5 + seededHash(idx * 5.1) * 0.9);
      candidateStones.push({ x, z, radius: 0.46 + seededHash(idx * 9.3) * 0.18, seed: idx + 5000 });
    }

    for (let i = 0; i < 300; i++) {
      flagBuckets[i % 3].push(candidateStones[i]);
    }

    const flagstoneMeshes = [];
    for (let b = 0; b < 3; b++) {
      const list = flagBuckets[b];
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

        // Check proximity to puddles or lake shore -> wet black basalt!
        let nearWet = (st.z < -24.0 && st.z > -27.5) || (st.z < -65.5 && st.z > -68.5);
        for (let p = 0; p < puddleCoords.length && !nearWet; p++) {
          const pd = puddleCoords[p];
          if (Math.hypot(st.x - pd.x, st.z - pd.z) < Math.max(pd.rx, pd.rz) + 0.72) {
            nearWet = true;
          }
        }

        // Exact flagstone top protrusion (0.018..0.046m above soil); depress beneath mirror puddles so water pools cleanly!
        let extraLift = 0.018 + seededHash(st.seed * 4.3) * 0.028;
        for (let p = 0; p < puddleCoords.length; p++) {
          const pd = puddleCoords[p];
          const ex = (st.x - pd.x) / (pd.rx + st.radius * 0.45 + 0.12);
          const ez = (st.z - pd.z) / (pd.rz + st.radius * 0.45 + 0.12);
          if (ex * ex + ez * ez < 1.0) {
            extraLift = 0.004; // Sits submerged beneath puddle water surface (+0.018m)!
            break;
          }
        }

        dummy.position.set(st.x, h0 + extraLift, st.z);
        dummy.rotation.set(
          slopeX + (seededHash(st.seed * 2.9) - 0.5) * 0.065,
          seededHash(st.seed * 8.1) * Math.PI * 2,
          slopeZ + (seededHash(st.seed * 6.3) - 0.5) * 0.065
        );
        const sy = 0.75 + seededHash(st.seed * 12.7) * 0.55;
        dummy.scale.set(st.radius, sy, st.radius * (0.86 + seededHash(st.seed * 15.1) * 0.28));
        dummy.updateMatrix();
        fMesh.setMatrixAt(i, dummy.matrix);

        // Per-stone OKLCH color family (compensating for neutral-light texture albedo L~0.76)
        const fam = seededHash(st.seed * 17.7);
        let cL, cC, cH;
        if (nearWet || fam < 0.20) {
          // Wet dark basalt (OKLCH 0.17..0.25 -> multiplier ~0.24..0.35)
          cL = 0.24 + seededHash(st.seed + 1) * 0.11;
          cC = 0.028;
          cH = 255;
        } else if (fam < 0.52) {
          // Blue-gray slate (OKLCH 0.30..0.44 -> multiplier ~0.40..0.58)
          cL = 0.40 + seededHash(st.seed + 2) * 0.18;
          cC = 0.038;
          cH = 248;
        } else if (fam < 0.80) {
          // Ochre sandstone (OKLCH 0.38..0.52 -> multiplier ~0.50..0.68)
          cL = 0.50 + seededHash(st.seed + 3) * 0.18;
          cC = 0.058;
          cH = 72;
        } else {
          // Mossy damp stone (OKLCH 0.26..0.38 -> multiplier ~0.35..0.50)
          cL = 0.35 + seededHash(st.seed + 4) * 0.15;
          cC = 0.082;
          cH = 146;
        }
        colorTmp.setHex(CaveTextures.oklchToHex(cL, cC, cH));
        fMesh.setColorAt(i, colorTmp);
      }
      fMesh.instanceMatrix.needsUpdate = true;
      if (fMesh.instanceColor) fMesh.instanceColor.needsUpdate = true;
      worldGroup.add(fMesh);
      flagstoneMeshes.push(fMesh);
    }

    // 7. Midground Cue #1: 56 Hanging Wet Stalactite Clusters + 26 Ground Stalagmite Clusters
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
        // First 12 hang directly above the 12 midground puddles so water droplets drip straight into them!
        x = puddleCoords[i].x + (seededHash(i * 4.1) - 0.5) * 0.25;
        z = puddleCoords[i].z;
        const isS3 = z < -65.0;
        rootY = isS3 ? 5.6 : 4.65;
        scaleLen = isS3 ? 1.45 : 1.22; // tips hang at y ~ 2.4..3.5m inside camera midground!
      } else {
        const frac = (i - 12) / (STALACTITE_COUNT - 13);
        z = 10.5 - frac * 116.0;
        // Alternate left-center-right across [-4.4, +4.4] right inside camera vertical & horizontal FOV!
        const lane = (i % 5) - 2; // -2, -1, 0, +1, +2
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

    // 26 Ground Stalagmite Clusters along non-blocking corridor flanks (|x| = 2.6..4.5m)
    const STALAGMITE_COUNT = 26;
    const stalagmiteGeo = createDripstoneClusterGeometry(false, 1);
    const stalagmiteInstances = new THREE.InstancedMesh(stalagmiteGeo, materials.wetDripstone, STALAGMITE_COUNT);
    stalagmiteInstances.castShadow = true;
    stalagmiteInstances.receiveShadow = true;
    for (let i = 0; i < STALAGMITE_COUNT; i++) {
      const inS1 = i < 14;
      let z = inS1 ? (7.2 - (i / 13) * 31.0) : (-67.0 - ((i - 14) / 11) * 31.0);
      let side = i % 2 === 0 ? -1 : 1;
      // Avoid Stage 1 right sneak tunnel & Stage 3 chasm
      if (z < -14.0 && z > -24.8) side = -1;
      if (z < -85.5 && z > -95.8) z = -97.5 - (i % 3) * 1.2;
      const x = side * (2.68 + seededHash(i * 5.9) * 1.55);
      const y = getFloorHeight(x, z) - 0.04;
      const sc = 0.65 + seededHash(i * 8.3) * 0.65;

      dummy.position.set(x, y, z);
      dummy.rotation.set(0, seededHash(i * 13.7) * Math.PI * 2, 0);
      dummy.scale.set(sc, sc * (0.75 + seededHash(i * 4.3) * 0.55), sc);
      dummy.updateMatrix();
      stalagmiteInstances.setMatrixAt(i, dummy.matrix);

      const smAO = createContactAO(0.45 * sc, 0.45 * sc, materials.contactShadow, y + 0.055);
      smAO.position.x = x;
      smAO.position.z = z;
      worldGroup.add(smAO);
    }
    stalagmiteInstances.instanceMatrix.needsUpdate = true;
    worldGroup.add(stalagmiteInstances);

    // 8. Midground Cue #2: 12 Light-Reflecting Mirror Puddles + Wet Shore Rims + Dripping Water & Ripples
    const puddles = [];
    const reflectQuadGeo = new THREE.PlaneGeometry(1.0, 1.0);
    reflectQuadGeo.rotateX(-Math.PI / 2);
    const dropletGeo = new THREE.SphereGeometry(0.028, 12, 10);
    dropletGeo.scale(0.85, 1.45, 0.85);

    for (let i = 0; i < puddleCoords.length; i++) {
      const pc = puddleCoords[i];
      const baseY = getFloorHeight(pc.x, pc.z);

      // 0.28m darkened damp shore rim around the puddle
      const wetRim = new THREE.Mesh(reflectQuadGeo, materials.puddleWetRim);
      wetRim.position.set(pc.x, baseY + 0.011, pc.z);
      wetRim.scale.set((pc.rx + 0.34) * 2.0, 1, (pc.rz + 0.34) * 2.0);
      wetRim.renderOrder = 1;
      worldGroup.add(wetRim);

      // Organic multi-lobed mirror water film conformed to terrain
      const pGeo = createOrganicPuddleGeometry(pc.x, pc.z, pc.rx, pc.rz, i * 2.7 + 1.3);
      const waterFilm = new THREE.Mesh(pGeo, materials.puddleWater);
      waterFilm.position.set(pc.x, 0, pc.z);
      waterFilm.receiveShadow = true;
      waterFilm.renderOrder = 2;
      worldGroup.add(waterFilm);

      // 4 Real-Time Light-Reflection Glow Patches masked onto puddle surface (lantern, firefly, stone-lantern, flora)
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

      // Falling water droplet from overhead stalactite + expanding concentric ripple ring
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

    // 9. Midground Cue #3: 8 Mossy Ishidoro Stone-Lantern Waymarkers Guiding into the Dark Cavern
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
    const emberGeo = createFacetedCrystalGeometry(0.085, 0.22, 0.02);

    for (let i = 0; i < waymarkerSpecs.length; i++) {
      const ws = waymarkerSpecs[i];
      let wy = getFloorHeight(ws.x, ws.z) + 0.024;
      if (ws.stage === 2) {
        // Place Stage 2 stone lanterns atop sculpted mossy lake rock outcrops!
        wy = -0.04;
        const outcrop = new THREE.Mesh(
          createLatheFromBottomToTop([[0.005, -0.65], [0.95, -0.55], [0.82, -0.02], [0.64, 0.04], [0.005, 0.05]], 18),
          materials.caveRock
        );
        outcrop.position.set(ws.x, -0.04, ws.z);
        outcrop.receiveShadow = outcrop.castShadow = true;
        worldGroup.add(outcrop);
      }

      const built = buildStoneLanternStructure(materials, false, i + 3);
      built.group.position.set(ws.x, wy, ws.z);
      built.group.rotation.y = i * 0.72;

      const emberMat = ws.jade ? materials.stoneLanternJadeEmber.clone() : materials.stoneLanternEmber.clone();
      const ember = new THREE.Mesh(emberGeo, emberMat);
      ember.position.y = built.cradleY + 0.02;
      built.group.add(ember);

      // Soft warm/jade firebox halo & subtle floor light pool around the stone lantern
      const lanternHaloMat = materials.fireflyHalo.clone();
      const hue = ws.jade ? 162 : 76;
      lanternHaloMat.color.setHex(CaveTextures.oklchToHex(0.82, 0.16, hue));
      lanternHaloMat.opacity = 0.55;
      const fbHalo = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46), lanternHaloMat);
      fbHalo.position.y = built.fireboxCenterY;
      fbHalo.renderOrder = 4;
      built.group.add(fbHalo);

      const floorGlowMat = materials.puddleReflectGlow.clone();
      floorGlowMat.color.setHex(CaveTextures.oklchToHex(0.74, 0.15, hue));
      floorGlowMat.opacity = 0.20;
      const floorGlow = new THREE.Mesh(reflectQuadGeo, floorGlowMat);
      floorGlow.position.set(0, 0.022, 0);
      floorGlow.scale.set(2.4, 1, 2.4);
      built.group.add(floorGlow);

      worldGroup.add(built.group);
      stoneLanterns.push({
        id: i,
        x: ws.x,
        y: wy + built.fireboxCenterY,
        z: ws.z,
        hue,
        jade: ws.jade,
        group: built.group,
        ember,
        emberMat,
        fbHalo,
        lanternHaloMat
      });
    }

    // 2 Reusable Short-Range PointLights dynamically attached by main.js to the 2 nearest stone-lantern waymarkers!
    const waymarkerLights = [
      new THREE.PointLight(CaveTextures.oklchToHex(0.80, 0.15, 76), 0.45, 3.2, 2.0),
      new THREE.PointLight(CaveTextures.oklchToHex(0.76, 0.16, 162), 0.45, 3.2, 2.0)
    ];
    waymarkerLights.forEach((pl) => scene.add(pl));

    // 10. Reflective Subterranean Lake Water Surface, Weathered Timber Docks & Rope-Lashed Log Raft
    const waterGeo = new THREE.PlaneGeometry(18.5, 40.0, 36, 64);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMesh = new THREE.Mesh(waterGeo, materials.lakeWater);
    waterMesh.position.set(0, -0.22, -46.4);
    waterMesh.receiveShadow = true;
    worldGroup.add(waterMesh);

    function buildDetailedTimberDock(zPos) {
      const dockGrp = new THREE.Group();
      dockGrp.position.set(0, -0.02, zPos);
      // 6 weathered cross planks of slightly varied lengths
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
      // 4 vertical mooring posts with concentric wood end-grain caps & hemp-rope wraps
      const postPos = [[-1.45, -0.95], [1.45, -0.95], [-1.45, 0.95], [1.45, 0.95]];
      const postCylGeo = new THREE.CylinderGeometry(0.13, 0.15, 0.95, 20);
      const endCapGeo = new THREE.CircleGeometry(0.128, 20);
      endCapGeo.rotateX(-Math.PI / 2);
      const ropeCoilGeo = new THREE.TorusGeometry(0.145, 0.026, 12, 22);
      ropeCoilGeo.rotateX(Math.PI / 2);

      postPos.forEach((pp) => {
        const post = new THREE.Mesh(postCylGeo, materials.raftWood);
        post.position.set(pp[0], -0.08, pp[1]);
        post.castShadow = true;
        const cap = new THREE.Mesh(endCapGeo, materials.woodEndGrain);
        cap.position.set(pp[0], 0.398, pp[1]);
        const rope1 = new THREE.Mesh(ropeCoilGeo, materials.ropeHemp);
        rope1.position.set(pp[0], 0.14, pp[1]);
        const rope2 = new THREE.Mesh(ropeCoilGeo, materials.ropeHemp);
        rope2.position.set(pp[0], 0.19, pp[1]);
        dockGrp.add(post, cap, rope1, rope2);
      });
      worldGroup.add(dockGrp);
      return dockGrp;
    }

    buildDetailedTimberDock(-26.8);
    buildDetailedTimberDock(-65.8);

    // Wooden Log Raft with Round Tapered Cedar Logs, Concentric End-Grain Caps & Hemp-Rope Lashings
    const raftGroup = new THREE.Group();
    raftGroup.position.set(0, -0.14, -28.6);
    worldGroup.add(raftGroup);

    const endDiscGeo = new THREE.CircleGeometry(0.19, 22);
    for (let l = -2; l <= 2; l++) {
      const logLen = 3.35 + ((Math.abs(l) % 2 === 0) ? 0.16 : -0.10);
      const logCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.205, logLen, 24), materials.raftWood);
      logCyl.rotation.x = Math.PI * 0.5;
      logCyl.position.set(l * 0.43, 0.06, (l % 2) * 0.05);
      logCyl.castShadow = logCyl.receiveShadow = true;
      raftGroup.add(logCyl);

      [-1, 1].forEach((endDir) => {
        const cap = new THREE.Mesh(endDiscGeo, materials.woodEndGrain);
        cap.position.set(l * 0.43, 0.06, (l % 2) * 0.05 + endDir * (logLen * 0.5 + 0.002));
        if (endDir < 0) cap.rotation.y = Math.PI;
        raftGroup.add(cap);
      });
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

    // Movable Wooden Oar with Rope Grip & Curved Paddle Blade
    const oarPivot = new THREE.Group();
    oarPivot.position.set(0.98, 0.36, 0.2);
    raftGroup.add(oarPivot);
    const oarLock = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 12, 18), materials.ropeHemp);
    oarLock.rotation.x = Math.PI * 0.5;
    oarPivot.add(oarLock);

    const oarShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 1.75, 24), materials.raftWood);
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

    // 11. 18 Glowing Moss Cushions & 18 Two-Part Bioluminescent Night-Mushrooms (Dark Spotted Cap Top + Glowing Gills!)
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

    // Night-Mushroom Stem + Glowing Radial Gills Underside vs Dark Spotted Pellicle Cap Top!
    const nightStemGillsGeo = createLatheFromBottomToTop([
      [0.005, 0.0],
      [0.075, 0.01],
      [0.052, 0.26],
      [0.32, 0.31],
      [0.34, 0.33],
      [0.005, 0.35]
    ], 28);
    const nightCapTopGeo = createLatheFromBottomToTop([
      [0.33, 0.32],
      [0.37, 0.37],
      [0.24, 0.49],
      [0.005, 0.54]
    ], 28);
    const mushroomInstances = new THREE.InstancedMesh(nightStemGillsGeo, materials.nightMushroomBiolum, MUSHROOM_COUNT);
    const mushroomCapInstances = new THREE.InstancedMesh(nightCapTopGeo, materials.nightMushroomCapTop, MUSHROOM_COUNT);
    mushroomInstances.castShadow = true;
    mushroomCapInstances.castShadow = true;

    const mushCoords = [
      [-3.8, 3.5], [4.1, -1.5], [3.6, -12.5], [3.8, -16.2], [3.9, -21.0], [-4.4, -24.8],
      [-4.2, -33.5], [4.3, -38.0], [4.2, -50.5], [4.0, -56.0], [4.1, -61.0], [-3.8, -66.8],
      [-4.4, -73.0], [4.4, -77.5], [-4.2, -83.5], [-3.9, -89.5], [-3.6, -96.5], [3.7, -97.0]
    ];
    for (let i = 0; i < MUSHROOM_COUNT; i++) {
      const mx = mushCoords[i][0];
      const mz = mushCoords[i][1];
      const inLake = mz < -27.5 && mz > -65.0;
      const my = inLake ? -0.14 : getFloorHeight(mx, mz);
      dummy.position.set(mx, my, mz);
      dummy.rotation.set(0.08 * Math.sin(i), i * 1.1, 0.08 * Math.cos(i));
      const s = 0.88 + (i % 3) * 0.25;
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      mushroomInstances.setMatrixAt(i, dummy.matrix);
      mushroomCapInstances.setMatrixAt(i, dummy.matrix);
    }
    mushroomInstances.instanceMatrix.needsUpdate = true;
    mushroomCapInstances.instanceMatrix.needsUpdate = true;
    worldGroup.add(mushroomInstances, mushroomCapInstances);

    // 12. Eighteen Re-Sculpted Split-Rock Cracks (3 Interlocking Fractured Slabs + Pitch-Black Crevice + Lightning Fissure!)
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
    const splitSlabGeoA = createSculptedRockPrototype(0);
    const splitSlabGeoB = createSculptedRockPrototype(2);
    const fissureGeo = createJaggedFissureGeometry();
    const hitSphereGeo = new THREE.SphereGeometry(1.82, 12, 10); // >= 1.75m forgiving child hitbox
    const invisibleMat = new THREE.MeshBasicMaterial({ visible: false });

    for (let i = 0; i < crackSpecs.length; i++) {
      const sp = crackSpecs[i];
      const g = new THREE.Group();
      g.position.set(sp.x, sp.y, sp.z);
      g.rotation.y = sp.x < 0 ? Math.PI * 0.36 : -Math.PI * 0.36;

      // Deep dark inner void (L = 0.035) recessed behind interlocking split-rock slabs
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

      // Stage 2 Lake Pillars: Stepped stratified sea-stack rock column + dark wet waterline + water-ripple ring!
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

        // Darkened wet-rim collar at lake waterline (world y = -0.22 .. +0.12 -> local y = -sp.y - 0.08)
        const wetCollar = new THREE.Mesh(splitSlabGeoB, materials.creviceVoid);
        wetCollar.position.set(0, -sp.y - 0.10, 0);
        wetCollar.scale.set(0.92, 0.22, 0.90);
        g.add(wetCollar);

        const waterRing = new THREE.Mesh(reflectQuadGeo, materials.puddleRippleRing);
        waterRing.position.set(0, -sp.y - 0.205, 0);
        waterRing.scale.set(2.25, 1, 2.25);
        g.add(waterRing);
      }

      const glowMat = materials.crackGlow.clone();
      const slit = new THREE.Mesh(fissureGeo, glowMat);
      slit.position.set(0, -0.02, 0.11);
      slit.rotation.z = 0.14 * (i % 2 === 0 ? 1 : -1);
      g.add(slit);

      // Soft yellow-green bioluminescent halo leaking out of the rock split
      const leakHaloMat = materials.fireflyHalo.clone();
      leakHaloMat.opacity = 0.65;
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

    // 13. Twelve Collectible 4-Color Gems (Outer Translucent Crystal Shell + Inner Luminous Refractive Core!)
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
      const baseFloor = sp.stage === 2 ? -0.18 : getFloorHeight(sp.x, sp.z);
      const gy = baseFloor + 0.32;

      const grp = new THREE.Group();
      grp.position.set(sp.x, gy, sp.z);

      // Chiseled natural rock socket pedestal + contact AO
      const ped = new THREE.Mesh(splitSlabGeoB, materials.caveRock);
      ped.position.y = -0.26;
      ped.scale.set(0.46, 0.22, 0.44);
      ped.rotation.y = i * 1.3;
      ped.receiveShadow = ped.castShadow = true;
      grp.add(ped);

      const pedAO = createContactAO(0.54, 0.54, materials.contactShadow, -0.30);
      grp.add(pedAO);

      const crystalHolder = new THREE.Group();
      const mat = materials[gType.matKey].clone();
      const outerShell = new THREE.Mesh(gemOuterGeo, mat);
      outerShell.castShadow = true;

      const coreMat = materials.crystalInnerCore.clone();
      coreMat.color.setHex(CaveTextures.oklchToHex(0.88, 0.16, gType.hue));
      coreMat.emissive.setHex(CaveTextures.oklchToHex(0.82, 0.18, gType.hue));
      coreMat.emissiveIntensity = 0.25;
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

    // 14. Six Big Shadows & Comical 3D Creatures (Strictly grounded to `getFloorHeight` / lake rock islands)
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
        // Multi-tiered mossy rock island in the subterranean lake with waterline ring
        const islandGrp = new THREE.Group();
        islandGrp.position.set(sp.x, groundY, sp.z);
        const mainPad = new THREE.Mesh(
          createLatheFromBottomToTop([[0.005, -0.58], [1.25, -0.46], [1.14, -0.06], [1.02, 0.0], [0.005, 0.01]], 20),
          materials.caveRock
        );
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

    // 15. Six Carved Ishidoro Gate Crystal Shrines + 13-Crystal Grand Altar + 18 Far-Background Cathedral Spires!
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
      const gy = sp.stage === 2 ? -0.06 : (getFloorHeight(sp.x, sp.z) + 0.026);

      if (sp.stage === 2) {
        const lakePlinth = new THREE.Mesh(
          createLatheFromBottomToTop([[0.005, -0.65], [1.05, -0.50], [0.85, 0.0], [0.005, 0.02]], 16),
          materials.caveRock
        );
        lakePlinth.position.set(sp.x, gy, sp.z);
        worldGroup.add(lakePlinth);
      }

      const lanternShrine = buildStoneLanternStructure(materials, true, i + 20);
      lanternShrine.group.position.set(sp.x, gy, sp.z);

      const crystalGrp = new THREE.Group();
      crystalGrp.position.y = lanternShrine.cradleY + 0.02;

      const cMat = materials.gateCrystalBase.clone();
      const outerMesh = new THREE.Mesh(gateCrystalOuterGeo, cMat);
      outerMesh.castShadow = true;

      const coreMat = materials.crystalInnerCore.clone();
      const coreHue = sp.kind === 'SOLAR' ? 78 : 196;
      coreMat.color.setHex(CaveTextures.oklchToHex(0.86, 0.14, coreHue));
      coreMat.emissive.setHex(CaveTextures.oklchToHex(0.76, 0.16, coreHue));
      coreMat.emissiveIntensity = 0.45;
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

    // Grand Crystal Altar Cluster at Z = -99.5 (1 Central Main Crystal + 12 Surrounding Sub-Crystals, all translucent + inner refractive core!)
    const grandAltarGroup = new THREE.Group();
    const altarFloorY = getFloorHeight(0, -99.5);
    grandAltarGroup.position.set(0, altarFloorY, -99.5);
    worldGroup.add(grandAltarGroup);

    const altarDaisGeo = createLatheFromBottomToTop([
      [0.005, -0.25],
      [4.7, -0.22],
      [4.45, 0.16],
      [3.35, 0.22],
      [3.15, 0.48],
      [1.92, 0.54],
      [0.005, 0.58]
    ], 36);
    const altarDais = new THREE.Mesh(altarDaisGeo, materials.bridgeStone);
    altarDais.receiveShadow = altarDais.castShadow = true;
    grandAltarGroup.add(altarDais);

    // Carved stone ring steps & mossy talus accents around dais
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

    const grandCrystalLight = new THREE.PointLight(CaveTextures.oklchToHex(0.76, 0.14, 205), 0.72, 23.0, 2.0);
    grandCrystalLight.position.set(0, 2.8, 0);
    grandAltarGroup.add(grandCrystalLight);

    // Stage 3 Far-Background Cathedral Silhouette (Z = -103.5 .. -112.0: 18 Giant Crystal Spires + Rock Balconies!)
    const spireGeo = createFacetedCrystalGeometry(0.75, 6.2, 0.16);
    const DISTANT_SPIRE_COUNT = 18;
    const distantSpireInstances = new THREE.InstancedMesh(spireGeo, materials.distantCrystalSpire, DISTANT_SPIRE_COUNT);
    for (let i = 0; i < DISTANT_SPIRE_COUNT; i++) {
      const frac = i / (DISTANT_SPIRE_COUNT - 1);
      const ang = Math.PI * 0.14 + frac * Math.PI * 0.72; // sweeping cathedral apse behind altar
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

      // Rock balcony pedestal beneath each distant spire cluster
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

    // 16. Six Movable Route Gimmicks (Carved Masonry Joints, Moss, Reliefs, Wood End-Grain & Hemp-Rope Lashings!)
    function buildCarvedStoneBridgeSpan(width, length, thickness) {
      const spanGrp = new THREE.Group();
      // 3 irregular dressed masonry blocks per span with recessed mortar seams + chiseled side kerbs
      const subW = (width - 0.18) / 3;
      for (let b = 0; b < 3; b++) {
        const blk = new THREE.Mesh(
          new CaveTextures.RoundedBoxGeometry(subW - 0.04, thickness, length - 0.04, 2, 0.045),
          materials.bridgeStone
        );
        blk.position.set(-subW + b * subW, (b % 2) * 0.012, 0);
        blk.castShadow = blk.receiveShadow = true;
        spanGrp.add(blk);
      }
      [-1, 1].forEach((side) => {
        const kerb = new THREE.Mesh(
          new CaveTextures.RoundedBoxGeometry(0.18, thickness + 0.12, length * 0.94, 2, 0.04),
          materials.caveRock
        );
        kerb.position.set(side * (width * 0.5 - 0.06), 0.05, 0);
        kerb.castShadow = true;
        spanGrp.add(kerb);
      });
      const mossAccent = new THREE.Mesh(mossGeo, materials.glowMoss);
      mossAccent.position.set(width * 0.36, thickness * 0.52, length * 0.25);
      mossAccent.scale.setScalar(0.55);
      spanGrp.add(mossAccent);
      return spanGrp;
    }

    // Gimmick 1: Stage 1 Rising Stone Bridge (X = -0.8, Z = -18.8 .. -23.8)
    const g1StoneBridge = new THREE.Group();
    g1StoneBridge.position.set(-0.8, -1.85, -21.2);
    for (let s = 0; s < 4; s++) {
      const span = buildCarvedStoneBridgeSpan(2.42, 1.24, 0.34);
      span.position.set(0, Math.sin((s / 3) * Math.PI) * 0.06, -1.9 + s * 1.28);
      g1StoneBridge.add(span);
    }
    worldGroup.add(g1StoneBridge);

    // Helper: Carved Megalithic Rock Shutter Door (irregular fractured slabs + crescent relief + moss)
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

      const reliefRing = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.045, 14, 24, Math.PI * 1.35), materials.bridgeStone);
      reliefRing.position.set(0, 0.05, 0.26);
      reliefRing.rotation.z = 0.5;

      const doorMoss = new THREE.Mesh(mossGeo, materials.glowMoss);
      doorMoss.position.set(-w * 0.25, h * 0.38, 0.22);
      doorMoss.scale.setScalar(0.8);

      doorGrp.add(leftPanel, rightPanel, lintel, reliefRing, doorMoss);
      return doorGrp;
    }

    // Gimmick 2: Stage 1 Shy Creature Carved Megalithic Shutter Door (X = 3.3, Z = -18.6)
    const g2ShyRockShutter = buildCarvedRockShutterDoor(2.7, 2.5);
    g2ShyRockShutter.position.set(3.3, 2.9, -18.6);
    worldGroup.add(g2ShyRockShutter);

    // Gimmick 3: Stage 2 Twin Waterway Gate (Carved Stone-Crystal Sluice + Rope-Bound 3-Log Boom!)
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
    const crossLintel = new THREE.Mesh(
      new CaveTextures.RoundedBoxGeometry(3.55, 0.32, 0.44, 2, 0.06),
      materials.bridgeStone
    );
    crossLintel.position.y = 0.52;
    solarWaterBar.add(crossLintel);
    g3WaterwayGroup.add(solarWaterBar);

    const shyLogBoom = new THREE.Group();
    shyLogBoom.position.set(2.4, 2.8, -58.2);
    for (let lg = 0; lg < 3; lg++) {
      const bLen = 3.55 + (lg === 1 ? 0.18 : -0.06);
      const boomLog = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.20, bLen, 22), materials.raftWood);
      boomLog.rotation.z = Math.PI * 0.5 + (lg - 1) * 0.025;
      boomLog.position.y = -0.36 + lg * 0.36;
      boomLog.castShadow = true;
      shyLogBoom.add(boomLog);
      [-1, 1].forEach((ed) => {
        const cap = new THREE.Mesh(endDiscGeo, materials.woodEndGrain);
        cap.rotation.y = ed * Math.PI * 0.5;
        cap.position.set(ed * (bLen * 0.5 + 0.003), -0.36 + lg * 0.36, 0);
        shyLogBoom.add(cap);
      });
    }
    [-1.15, 0.0, 1.15].forEach((rx) => {
      const ropeBand = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.038, 12, 24), materials.ropeHemp);
      ropeBand.rotation.y = Math.PI * 0.5;
      ropeBand.scale.set(0.55, 1.18, 1.0);
      ropeBand.position.x = rx;
      shyLogBoom.add(ropeBand);
    });
    g3WaterwayGroup.add(shyLogBoom);

    // Gimmick 4: Stage 3 Central Golden Grand Staircase (X = 0, Z = -86.6 .. -95.0)
    const g4SolarStair = new THREE.Group();
    g4SolarStair.position.set(0, -3.2, -90.8);
    for (let s = 0; s < 6; s++) {
      const step = buildCarvedStoneBridgeSpan(2.72, 1.36, 0.36);
      step.position.set(0, Math.sin((s / 5) * Math.PI) * 0.25, 3.5 - s * 1.4);
      g4SolarStair.add(step);
    }
    worldGroup.add(g4SolarStair);

    // Gimmick 5: Stage 3 Left Moon-Shadow Floating Stone Bridge (X = -3.8, Z = -86.6 .. -95.0) + Carved Owl Shutter
    const g5MoonBridge = new THREE.Group();
    g5MoonBridge.position.set(-3.8, -3.0, -90.8);
    const moonStones = [];
    const floatTopGeo = createIrregularFlagstoneGeometry(7, 88.2);
    floatTopGeo.translate(0, 0.045, 0);
    floatTopGeo.scale(1.65, 2.2, 1.65);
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

    // Gimmick 6: Stage 3 Right Rainbow Hidden Crystal Slope (Translucent Faceted Crystal Steps + Inner Core + Stone Kerbs)
    const g6RainbowSlope = new THREE.Group();
    g6RainbowSlope.position.set(3.8, -3.4, -90.8);
    const rainbowMatNames = ['gemAmber', 'gemEmerald', 'gemSapphire', 'gemRose'];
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
        const kerb = new THREE.Mesh(
          new CaveTextures.RoundedBoxGeometry(0.16, 0.36, 1.28, 2, 0.04),
          materials.bridgeStone
        );
        kerb.position.x = side * 1.16;
        stepGrp.add(kerb);
      });
      g6RainbowSlope.add(stepGrp);
    }
    worldGroup.add(g6RainbowSlope);

    // Soft walk target indicator ring on floor (pure visual ripple, zero text)
    const targetRingGeo = new THREE.RingGeometry(0.24, 0.36, 32);
    targetRingGeo.rotateX(-Math.PI / 2);
    const targetRingMat = new THREE.MeshBasicMaterial({
      color: CaveTextures.oklchToHex(0.82, 0.15, 80),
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
