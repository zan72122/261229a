/**
 * js/models.js
 * High-Craft True-3D Geometry Builders (Three.js r128 compatible, zero CapsuleGeometry) — v3 Visual Upgrade:
 * - Fixed smooth-normal + vertex-color geometry merger (computeVertexNormals BEFORE toNonIndexed!)
 * - 3 Natural Broadleaf Woodland Tree Architectures (curved CatmullRom primary/secondary limbs & baked vertex AO)
 * - Multi-layered Woodland Shrubs (5 asymmetric leaf mounds + 16 protruding 3D pointed leaf blades + 3-tier vertex colors)
 * - Compact Honey-Pine Tabletop Easel Photo Stand with 3D Miniature Camera, Hemp Twine, Clothespins & 6 Polaroids
 * - Rolled Bead-Rim Hammered Copper Pot with Darkened Inner Wall Vertex Colors & Opaque Deep Soup
 * - Expanded Stage 1 Awning & Stage 2 Arched Windows/Eave with Under-Roof Sky-Occlusion & Rounded-Rect SDF Contact AO
 */
(function (root) {
  'use strict';

  const TEX = root.HentekoTextures;
  let cachedFallbackAoMat = null;

  function getFallbackAoMat(aoMat) {
    if (aoMat) return aoMat;
    if (!cachedFallbackAoMat && TEX && TEX.createContactAOMaterial) {
      cachedFallbackAoMat = TEX.createContactAOMaterial();
    }
    return cachedFallbackAoMat;
  }

  // Deterministic PRNG for model placement & organic vertex sculpting
  function makeRng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function ensureVertexColors(geometry, r, g, b) {
    const pos = geometry.attributes.position;
    if (!pos) return geometry;
    const cr = r !== undefined ? r : 1.0;
    const cg = g !== undefined ? g : 1.0;
    const cb = b !== undefined ? b : 1.0;
    const arr = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      arr[i * 3] = cr;
      arr[i * 3 + 1] = cg;
      arr[i * 3 + 2] = cb;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return geometry;
  }

  // Welds normals across the UV wrap seam (col 0 and col radialSegs) on Cylinder/Tube/Lathe geometries
  // so 360-degree trunks, branches, pots, and torsos have 100% continuous smooth normals with zero seam crease!
  function weldSeamNormals(geometry) {
    geometry.computeVertexNormals();
    const pos = geometry.attributes.position;
    const norm = geometry.attributes.normal;
    if (!pos || !norm) return geometry;

    const buckets = new Map();
    for (let i = 0; i < pos.count; i++) {
      const key =
        Math.round(pos.getX(i) * 2000) + ',' +
        Math.round(pos.getY(i) * 2000) + ',' +
        Math.round(pos.getZ(i) * 2000);
      let list = buckets.get(key);
      if (!list) {
        list = [];
        buckets.set(key, list);
      }
      list.push(i);
    }

    buckets.forEach(function (idxs) {
      if (idxs.length < 2) return;
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (let k = 0; k < idxs.length; k++) {
        const idx = idxs[k];
        sx += norm.getX(idx);
        sy += norm.getY(idx);
        sz += norm.getZ(idx);
      }
      const len = Math.hypot(sx, sy, sz);
      if (len > 1e-5) {
        sx /= len;
        sy /= len;
        sz /= len;
        for (let k = 0; k < idxs.length; k++) {
          norm.setXYZ(idxs[k], sx, sy, sz);
        }
      }
    });
    norm.needsUpdate = true;
    return geometry;
  }

  // Merge multiple indexed/non-indexed BufferGeometries preserving SMOOTH shared-vertex normals & vertex colors!
  function mergeBufferGeometriesSimple(geos) {
    const clean = geos.map(function (g) {
      const src = g.clone();
      if (!src.userData || !src.userData.preserveNormals) {
        src.computeVertexNormals();
      }
      const gi = src.index ? src.toNonIndexed() : src;
      if (!gi.attributes.normal) {
        gi.computeVertexNormals();
      }
      return gi;
    });

    let totalVerts = 0;
    clean.forEach(function (g) {
      totalVerts += g.attributes.position.count;
    });

    const posArr = new Float32Array(totalVerts * 3);
    const normArr = new Float32Array(totalVerts * 3);
    const uvArr = new Float32Array(totalVerts * 2);
    const colArr = new Float32Array(totalVerts * 3);

    let offset = 0;
    clean.forEach(function (g) {
      const p = g.attributes.position;
      const n = g.attributes.normal;
      const u = g.attributes.uv;
      const c = g.attributes.color;
      for (let i = 0; i < p.count; i++) {
        const idx3 = (offset + i) * 3;
        const idx2 = (offset + i) * 2;
        posArr[idx3] = p.getX(i);
        posArr[idx3 + 1] = p.getY(i);
        posArr[idx3 + 2] = p.getZ(i);
        normArr[idx3] = n.getX(i);
        normArr[idx3 + 1] = n.getY(i);
        normArr[idx3 + 2] = n.getZ(i);
        if (u) {
          uvArr[idx2] = u.getX(i);
          uvArr[idx2 + 1] = u.getY(i);
        } else {
          uvArr[idx2] = 0.5;
          uvArr[idx2 + 1] = 0.5;
        }
        if (c) {
          colArr[idx3] = c.getX(i);
          colArr[idx3 + 1] = c.getY(i);
          colArr[idx3 + 2] = c.getZ(i);
        } else {
          colArr[idx3] = 1.0;
          colArr[idx3 + 1] = 1.0;
          colArr[idx3 + 2] = 1.0;
        }
      }
      offset += p.count;
    });

    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    merged.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    return merged;
  }

  // -------------------------------------------------------------------------
  // 1. Smooth Geometry & Plank-Directional UV Helpers
  // -------------------------------------------------------------------------
  function applyWorldBoxUVs(geometry, scale) {
    const uvScale = scale || 1.0;
    geometry.computeVertexNormals();
    const pos = geometry.attributes.position;
    const norm = geometry.attributes.normal;
    const uvs = new Float32Array(pos.count * 2);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const nx = Math.abs(norm.getX(i));
      const ny = Math.abs(norm.getY(i));
      const nz = Math.abs(norm.getZ(i));

      if (ny >= nx && ny >= nz) {
        uvs[i * 2] = x * uvScale + 0.5;
        uvs[i * 2 + 1] = z * uvScale + 0.5;
      } else if (nx >= ny && nx >= nz) {
        uvs[i * 2] = z * uvScale + 0.5;
        uvs[i * 2 + 1] = y * uvScale + 0.5;
      } else {
        uvs[i * 2] = x * uvScale + 0.5;
        uvs[i * 2 + 1] = y * uvScale + 0.5;
      }
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    return geometry;
  }

  // Flows wood grain U along grainAxis ('x' | 'y' | 'z') with per-plank UV offsets & U-flip
  function applyPlankUVs(geometry, scaleLong, scaleCross, offU, offV, grainAxis, flipU) {
    const sL = scaleLong || 0.45;
    const sC = scaleCross || 1.25;
    const oU = offU || 0;
    const oV = offV || 0;
    const axis = grainAxis || 'x';
    const dir = flipU ? -1 : 1;

    geometry.computeVertexNormals();
    const pos = geometry.attributes.position;
    const norm = geometry.attributes.normal;
    const uvs = new Float32Array(pos.count * 2);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const nx = Math.abs(norm.getX(i));
      const ny = Math.abs(norm.getY(i));
      const nz = Math.abs(norm.getZ(i));

      let longCoord = x;
      let crossCoord = z;
      if (axis === 'x') {
        longCoord = x;
        crossCoord = (ny >= nz) ? z : y;
      } else if (axis === 'y') {
        longCoord = y;
        crossCoord = (nz >= nx) ? x : z;
      } else {
        longCoord = z;
        crossCoord = (ny >= nx) ? x : y;
      }

      uvs[i * 2] = dir * longCoord * sL + 0.5 + oU;
      uvs[i * 2 + 1] = crossCoord * sC + 0.5 + oV;
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    return geometry;
  }

  function createBevelBox(w, h, d, radius, bevel, uvScale) {
    const b = Math.min(bevel !== undefined ? bevel : 0.025, Math.min(w, h, d) * 0.22);
    const innerW = Math.max(0.012, w - 2 * b);
    const innerH = Math.max(0.012, h - 2 * b);
    const innerD = Math.max(0.012, d - 2 * b);
    const r = Math.min(radius !== undefined ? radius : 0.05, Math.min(innerW, innerH) * 0.45);

    const hw = innerW * 0.5;
    const hh = innerH * 0.5;
    const shape = new THREE.Shape();
    shape.moveTo(-hw + r, -hh);
    shape.lineTo(hw - r, -hh);
    shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
    shape.lineTo(hw, hh - r);
    shape.quadraticCurveTo(hw, hh, hw - r, hh);
    shape.lineTo(-hw + r, hh);
    shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
    shape.lineTo(-hw, -hh + r);
    shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: innerD,
      bevelEnabled: true,
      bevelThickness: b,
      bevelSize: b,
      bevelSegments: 3,
      curveSegments: 8,
      steps: 1
    });
    geo.center();
    applyWorldBoxUVs(geo, uvScale || 0.85);
    return ensureVertexColors(geo, 1.0, 1.0, 1.0);
  }

  function createPlankBox(w, h, d, radius, bevel, scaleLong, scaleCross, offU, offV, grainAxis, flipU) {
    const geo = createBevelBox(w, h, d, radius, bevel, 1.0);
    return applyPlankUVs(geo, scaleLong, scaleCross, offU, offV, grainAxis, flipU);
  }

  // Planar front-facing UV box for illustrated plaques (speech bubbles & Polaroid picture cards)
  function createPlaqueGeometry(w, h, d, radius) {
    const b = Math.min(0.016, d * 0.28);
    const innerW = Math.max(0.04, w - 2 * b);
    const innerH = Math.max(0.04, h - 2 * b);
    const r = Math.min(radius || 0.04, Math.min(innerW, innerH) * 0.42);
    const hw = innerW * 0.5;
    const hh = innerH * 0.5;

    const shape = new THREE.Shape();
    shape.moveTo(-hw + r, -hh);
    shape.lineTo(hw - r, -hh);
    shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
    shape.lineTo(hw, hh - r);
    shape.quadraticCurveTo(hw, hh, hw - r, hh);
    shape.lineTo(-hw + r, hh);
    shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
    shape.lineTo(-hw, -hh + r);
    shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(0.006, d - 2 * b),
      bevelEnabled: true,
      bevelThickness: b,
      bevelSize: b,
      bevelSegments: 2,
      curveSegments: 10
    });
    geo.center();
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    const spanX = Math.max(0.001, bb.max.x - bb.min.x);
    const spanY = Math.max(0.001, bb.max.y - bb.min.y);
    const pos = geo.attributes.position;
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uvs[i * 2] = (pos.getX(i) - bb.min.x) / spanX;
      uvs[i * 2 + 1] = (pos.getY(i) - bb.min.y) / spanY;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    return geo;
  }

  function enableShadows(rootObj, cast, receive) {
    rootObj.traverse(function (child) {
      if (child.isMesh) {
        if (child.material && child.material.name === 'mat_fx_contact_ao') {
          child.castShadow = false;
          child.receiveShadow = false;
        } else {
          child.castShadow = cast !== false;
          child.receiveShadow = receive !== false;
        }
      }
    });
    return rootObj;
  }

  function createContactAODisc(aoMat, rx, rz, yPos) {
    const mat = getFallbackAoMat(aoMat);
    const geo = new THREE.PlaneGeometry(rx * 2, rz * 2);
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI * 0.5;
    m.position.y = yPos !== undefined ? yPos : 0.006;
    m.renderOrder = 1;
    return m;
  }

  // -------------------------------------------------------------------------
  // 2. LatheGeometry Utensils (Rolled Bead-Rim Copper Pot + Dark Inner Wall, Porcelain Plate)
  // -------------------------------------------------------------------------
  function createCopperPotGroup(mats, aoMat) {
    const group = new THREE.Group();

    // 14-point fine rolled bead-rim (玉縁 <= 1.8cm thick, zero flat upward reflection shelf!)
    const pts = [
      new THREE.Vector2(0.006, 0.030), // 0: outer bottom center
      new THREE.Vector2(0.310, 0.030), // 1: outer bottom base
      new THREE.Vector2(0.415, 0.130), // 2: lower belly curve
      new THREE.Vector2(0.435, 0.265), // 3: widest hammered belly
      new THREE.Vector2(0.396, 0.430), // 4: upper neck taper
      new THREE.Vector2(0.411, 0.458), // 5: outer roll start
      new THREE.Vector2(0.417, 0.474), // 6: outer roll equator
      new THREE.Vector2(0.410, 0.486), // 7: narrow rolled bead top
      new THREE.Vector2(0.398, 0.486), // 8: inner roll transition
      new THREE.Vector2(0.388, 0.473), // 9: inner roll tuck
      new THREE.Vector2(0.382, 0.435), // 10: inner upper wall above soup
      new THREE.Vector2(0.373, 0.340), // 11: inner wall below soup surface
      new THREE.Vector2(0.362, 0.100), // 12: inner bottom corner
      new THREE.Vector2(0.006, 0.100)  // 13: inner bottom center
    ];
    const radialSegs = 44;
    const potGeo = new THREE.LatheGeometry(pts, radialSegs);
    weldSeamNormals(potGeo);

    // Bake realistic interior copper shadow (0.46, 0.40, 0.36) on inner wall & subtle base soot darkening
    const pPos = potGeo.attributes.position;
    const pNorm = potGeo.attributes.normal;
    const pCols = new Float32Array(pPos.count * 3);
    for (let i = 0; i < pPos.count; i++) {
      const x = pPos.getX(i);
      const y = pPos.getY(i);
      const z = pPos.getZ(i);
      const nx = pNorm.getX(i);
      const nz = pNorm.getZ(i);
      const radialDot = x * nx + z * nz; // < 0 means inward-facing inner pot wall

      let cr = 1.0;
      let cg = 1.0;
      let cb = 1.0;

      if (y < 0.06) {
        // Sooty bottom underside
        cr = 0.72;
        cg = 0.68;
        cb = 0.66;
      } else if (radialDot < -0.02 && y < 0.480) {
        // Inner copper wall above and below simmering soup
        cr = 0.46;
        cg = 0.40;
        cb = 0.36;
      } else if (y >= 0.478 && radialDot < 0.04) {
        // Smooth transition over inner lip of rolled bead rim
        cr = 0.74;
        cg = 0.68;
        cb = 0.64;
      }
      pCols[i * 3] = cr;
      pCols[i * 3 + 1] = cg;
      pCols[i * 3 + 2] = cb;
    }
    potGeo.setAttribute('color', new THREE.BufferAttribute(pCols, 3));

    const potMesh = new THREE.Mesh(potGeo, mats.get('mat_metal_copper_pot'));
    group.add(potMesh);

    // Wrought-iron trivet burner stand + 4 iron support feet
    const burnerRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.365, 0.030, 18, 32),
      mats.get('mat_metal_wrought_iron')
    );
    burnerRim.rotation.x = Math.PI * 0.5;
    burnerRim.position.y = 0.032;
    group.add(burnerRim);

    for (let f = 0; f < 4; f++) {
      const a = (f / 4) * Math.PI * 2 + Math.PI * 0.25;
      const foot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.030, 0.048, 14),
        mats.get('mat_metal_wrought_iron')
      );
      foot.position.set(Math.cos(a) * 0.34, 0.024, Math.sin(a) * 0.34);
      group.add(foot);
    }

    // Glowing stove charcoal / embers bed underneath the trivet
    const emberPlate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.31, 0.022, 24),
      mats.get('mat_metal_wrought_iron')
    );
    emberPlate.position.y = 0.011;
    group.add(emberPlate);

    const emberGlow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.26, 0.018, 24),
      mats.get('mat_vfx_glowing_embers')
    );
    emberGlow.position.y = 0.018;
    group.add(emberGlow);

    for (let c = 0; c < 6; c++) {
      const ca = (c / 6) * Math.PI * 2 + 0.3;
      const coal = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.042, 0),
        mats.get(c % 2 === 0 ? 'mat_vfx_glowing_embers' : 'mat_metal_wrought_iron')
      );
      coal.scale.set(1.2, 0.55, 1.0);
      coal.position.set(Math.cos(ca) * 0.14, 0.026, Math.sin(ca) * 0.14);
      group.add(coal);
    }

    // Riveted side loop handles
    [-1, 1].forEach(function (dir) {
      const bracket = new THREE.Mesh(
        createBevelBox(0.03, 0.09, 0.12, 0.01, 0.005),
        mats.get('mat_metal_wrought_iron')
      );
      bracket.position.set(dir * 0.422, 0.34, 0);
      group.add(bracket);

      const h = new THREE.Mesh(
        new THREE.TorusGeometry(0.095, 0.024, 16, 26, Math.PI * 1.15),
        mats.get('mat_metal_wrought_iron')
      );
      h.position.set(dir * 0.428, 0.35, 0);
      h.rotation.z = dir * -Math.PI * 0.45;
      group.add(h);
    });

    // Dynamic simmering soup surface inside pot (planar radial UVs so perimeter depth gradient fits cleanly!)
    const liquidGeo = new THREE.CylinderGeometry(0.376, 0.376, 0.04, 36);
    const lPos = liquidGeo.attributes.position;
    const lUvs = new Float32Array(lPos.count * 2);
    for (let i = 0; i < lPos.count; i++) {
      lUvs[i * 2] = lPos.getX(i) / (0.376 * 2) + 0.5;
      lUvs[i * 2 + 1] = lPos.getZ(i) / (0.376 * 2) + 0.5;
    }
    liquidGeo.setAttribute('uv', new THREE.BufferAttribute(lUvs, 2));
    const liquidMesh = new THREE.Mesh(liquidGeo, mats.get('mat_liquid_soup_gold'));
    liquidMesh.position.y = 0.37;
    group.add(liquidMesh);

    // Simmering mini bubbles on surface
    const bubbleRing = new THREE.Group();
    bubbleRing.position.y = 0.40;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const b = new THREE.Mesh(
        new THREE.SphereGeometry(0.035 + (i % 3) * 0.012, 24, 20),
        mats.get('mat_liquid_soap_bubble')
      );
      b.position.set(Math.cos(a) * 0.20, 0, Math.sin(a) * 0.20);
      bubbleRing.add(b);
    }
    group.add(bubbleRing);

    // Foam overflow lock dome (hidden unless FOAM_OVERFLOW_LOCKED!)
    const foamLockGroup = createFoamOverflowDome(mats);
    foamLockGroup.position.y = 0.48;
    foamLockGroup.visible = false;
    group.add(foamLockGroup);

    group.add(createContactAODisc(aoMat, 0.58, 0.58, 0.004));
    enableShadows(group, true, true);

    group.userData.liquidMesh = liquidMesh;
    group.userData.bubbleRing = bubbleRing;
    group.userData.foamLockGroup = foamLockGroup;
    group.userData.emberGlow = emberGlow;
    return group;
  }

  function createServingPlateGroup(mats, aoMat) {
    const group = new THREE.Group();
    const pts = [
      new THREE.Vector2(0.006, 0.00),
      new THREE.Vector2(0.24, 0.00),
      new THREE.Vector2(0.27, 0.016),
      new THREE.Vector2(0.36, 0.048),
      new THREE.Vector2(0.425, 0.086),
      new THREE.Vector2(0.395, 0.100),
      new THREE.Vector2(0.26, 0.036),
      new THREE.Vector2(0.006, 0.032)
    ];
    const plateGeo = new THREE.LatheGeometry(pts, 36);
    const plateMesh = new THREE.Mesh(plateGeo, mats.get('mat_ceramic_plate'));
    group.add(plateMesh);

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.408, 0.009, 14, 36),
      mats.get('mat_metal_royal_gold')
    );
    rim.rotation.x = Math.PI * 0.5;
    rim.position.y = 0.094;
    group.add(rim);

    const foamLockGroup = createFoamOverflowDome(mats);
    foamLockGroup.position.y = 0.12;
    foamLockGroup.visible = false;
    group.add(foamLockGroup);

    group.add(createContactAODisc(aoMat, 0.48, 0.48, 0.004));
    enableShadows(group, true, true);
    group.userData.foamLockGroup = foamLockGroup;
    return group;
  }

  function createFoamOverflowDome(mats) {
    const g = new THREE.Group();
    const offsets = [
      [0, 0.12, 0, 0.24],
      [-0.22, 0.04, 0.10, 0.18],
      [0.22, 0.05, 0.08, 0.19],
      [0.05, 0.04, -0.22, 0.18],
      [-0.14, 0.05, -0.18, 0.16],
      [0.16, 0.18, -0.08, 0.15],
      [-0.15, 0.19, 0.08, 0.15],
      [0.02, 0.26, 0.04, 0.16]
    ];
    offsets.forEach(function (o) {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(o[3], 24, 20),
        mats.get('mat_liquid_soap_bubble')
      );
      m.position.set(o[0], o[1], o[2]);
      g.add(m);
    });
    return g;
  }

  // -------------------------------------------------------------------------
  // 3. Six Distinct, Tactile 3D Ingredient Models (v2 high-craft details preserved!)
  // -------------------------------------------------------------------------
  function createIngredientMesh(id, mats) {
    const g = new THREE.Group();
    if (id === 'tomato') {
      const bodyGeo = new THREE.SphereGeometry(0.145, 28, 22);
      const pos = bodyGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const ang = Math.atan2(z, x);
        const rib = 1.0 + 0.032 * Math.cos(ang * 6);
        const dimpleTop = y > 0.09 ? -0.018 * ((y - 0.09) / 0.055) : 0;
        pos.setXYZ(i, x * 1.07 * rib, y * 0.86 + dimpleTop, z * 1.07 * rib);
      }
      bodyGeo.computeVertexNormals();
      const body = new THREE.Mesh(bodyGeo, mats.get('mat_food_tomato'));
      g.add(body);

      for (let i = 0; i < 5; i++) {
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.042, 18, 14), mats.get('mat_foliage_green'));
        const a = (i / 5) * Math.PI * 2;
        leaf.scale.set(1.65, 0.30, 0.58);
        leaf.position.set(Math.cos(a) * 0.058, 0.112, Math.sin(a) * 0.058);
        leaf.rotation.y = -a;
        leaf.rotation.z = -0.22;
        g.add(leaf);
      }
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.016, 0.048, 12), mats.get('mat_foliage_green'));
      stem.position.set(0.005, 0.132, 0);
      stem.rotation.z = 0.18;
      g.add(stem);
    } else if (id === 'cheese') {
      const shape = new THREE.Shape();
      shape.moveTo(-0.145, -0.095);
      shape.lineTo(0.155, -0.095);
      shape.lineTo(0.115, 0.115);
      shape.closePath();
      const wedgeGeo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.135,
        bevelEnabled: true,
        bevelThickness: 0.018,
        bevelSize: 0.018,
        bevelSegments: 3
      });
      wedgeGeo.center();
      applyWorldBoxUVs(wedgeGeo, 2.0);
      const wedge = new THREE.Mesh(wedgeGeo, mats.get('mat_food_cheese'));
      wedge.rotation.x = Math.PI * 0.5;
      g.add(wedge);

      const holeSpecs = [
        { pos: [-0.02, 0.068, -0.015], r: 0.030, rot: [0, 0, 0] },
        { pos: [0.065, 0.068, 0.025], r: 0.022, rot: [0, 0, 0] },
        { pos: [0.025, 0.005, -0.094], r: 0.028, rot: [Math.PI * 0.5, 0, 0] },
        { pos: [-0.065, -0.012, -0.094], r: 0.021, rot: [Math.PI * 0.5, 0, 0] }
      ];
      holeSpecs.forEach(function (hs) {
        const pocket = new THREE.Mesh(
          new THREE.SphereGeometry(hs.r, 18, 14),
          mats.get('mat_food_cheese_hole')
        );
        pocket.scale.set(1.0, 0.42, 1.0);
        pocket.position.set(hs.pos[0], hs.pos[1], hs.pos[2]);
        pocket.rotation.set(hs.rot[0], hs.rot[1], hs.rot[2]);
        g.add(pocket);
      });
    } else if (id === 'strawberry') {
      const pts = [
        new THREE.Vector2(0.005, -0.145),
        new THREE.Vector2(0.055, -0.105),
        new THREE.Vector2(0.132, 0.018),
        new THREE.Vector2(0.115, 0.108),
        new THREE.Vector2(0.005, 0.128)
      ];
      const berry = new THREE.Mesh(new THREE.LatheGeometry(pts, 28), mats.get('mat_food_strawberry'));
      g.add(berry);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const sepal = new THREE.Mesh(new THREE.SphereGeometry(0.036, 16, 12), mats.get('mat_foliage_green'));
        sepal.scale.set(1.5, 0.28, 0.65);
        sepal.position.set(Math.cos(a) * 0.048, 0.126, Math.sin(a) * 0.048);
        sepal.rotation.y = -a;
        sepal.rotation.z = 0.16;
        g.add(sepal);
      }
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.013, 0.04, 10), mats.get('mat_foliage_green'));
      stem.position.y = 0.146;
      g.add(stem);
    } else if (id === 'chili') {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.125, 0.085, 0),
        new THREE.Vector3(-0.045, -0.025, 0.022),
        new THREE.Vector3(0.075, -0.055, 0),
        new THREE.Vector3(0.165, 0.025, -0.025)
      ]);
      const tubeGeo = new THREE.TubeGeometry(curve, 26, 0.052, 20, false);
      const tPos = tubeGeo.attributes.position;
      const centerPt = new THREE.Vector3();
      for (let i = 0; i < tPos.count; i++) {
        const segIdx = Math.min(26, Math.floor(i / 21));
        const u = segIdx / 26;
        curve.getPointAt(u, centerPt);
        const taper = u < 0.15 ? (0.72 + u * 1.85) : Math.max(0.14, 1.0 - (u - 0.15) * 0.96);
        tPos.setXYZ(
          i,
          centerPt.x + (tPos.getX(i) - centerPt.x) * taper,
          centerPt.y + (tPos.getY(i) - centerPt.y) * taper,
          centerPt.z + (tPos.getZ(i) - centerPt.z) * taper
        );
      }
      tubeGeo.computeVertexNormals();
      const tube = new THREE.Mesh(tubeGeo, mats.get('mat_food_chili'));
      g.add(tube);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.046, 0.036, 16), mats.get('mat_foliage_green'));
      cap.position.set(-0.130, 0.095, 0);
      cap.rotation.z = 0.65;
      g.add(cap);
      const stemCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.135, 0.105, 0),
        new THREE.Vector3(-0.165, 0.145, 0.01),
        new THREE.Vector3(-0.150, 0.175, 0.02)
      ]);
      const stem = new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 10, 0.011, 10, false), mats.get('mat_foliage_green'));
      g.add(stem);
    } else if (id === 'marshmallow') {
      const cylGeo = new THREE.CylinderGeometry(0.108, 0.108, 0.22, 28, 12, false);
      const pos = cylGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const ny = y / 0.11;
        const twist = ny * 1.15;
        const ang = Math.atan2(z, x);
        const flute = 1.0 + 0.085 * Math.cos(ang * 4 - twist * 2.2);
        const pillow = 1.0 - 0.14 * (ny * ny);
        const rx = (x * Math.cos(twist * 0.35) - z * Math.sin(twist * 0.35)) * flute * pillow;
        const rz = (x * Math.sin(twist * 0.35) + z * Math.cos(twist * 0.35)) * flute * pillow;
        pos.setXYZ(i, rx, y, rz);
      }
      cylGeo.computeVertexNormals();
      const pillowMesh = new THREE.Mesh(cylGeo, mats.get('mat_food_marshmallow'));
      pillowMesh.rotation.z = 0.28;
      pillowMesh.rotation.x = 0.18;
      g.add(pillowMesh);
    } else {
      const stemPts = [
        new THREE.Vector2(0.004, -0.13),
        new THREE.Vector2(0.068, -0.12),
        new THREE.Vector2(0.072, -0.06),
        new THREE.Vector2(0.048, 0.02),
        new THREE.Vector2(0.004, 0.03)
      ];
      const stem = new THREE.Mesh(new THREE.LatheGeometry(stemPts, 24), mats.get('mat_fur_cream_white'));
      g.add(stem);

      const gillGeo = new THREE.CylinderGeometry(0.136, 0.050, 0.022, 28, 1);
      const gills = new THREE.Mesh(gillGeo, mats.get('mat_fur_cream_white'));
      gills.position.y = 0.014;
      g.add(gills);

      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(0.148, 30, 22, 0, Math.PI * 2, 0, Math.PI * 0.56),
        mats.get('mat_hair_rainbow_afro')
      );
      cap.position.y = 0.006;
      g.add(cap);

      const spotAngles = [
        [0.0, 0.148, 0.0, 0.026],
        [0.088, 0.112, 0.045, 0.022],
        [-0.085, 0.110, 0.052, 0.023],
        [0.035, 0.098, -0.098, 0.022],
        [-0.065, 0.095, -0.082, 0.020],
        [0.098, 0.078, -0.055, 0.019],
        [-0.015, 0.085, 0.112, 0.021]
      ];
      spotAngles.forEach(function (sp) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(sp[3], 14, 12), mats.get('mat_fur_cream_white'));
        dot.scale.set(1.0, 0.62, 1.0);
        dot.position.set(sp[0], sp[1], sp[2]);
        g.add(dot);
      });
    }
    enableShadows(g, true, true);
    return g;
  }

  // -------------------------------------------------------------------------
  // 4. Twelve Distinct 3D Finished Dish Models (with Grounding Contact AO Disc!)
  // -------------------------------------------------------------------------
  function createDishMesh(dishSpec, mats, aoMat) {
    const g = new THREE.Group();
    const isPotDish = dishSpec.utensil === 'pot';

    if (isPotDish) {
      const bowlPts = [
        new THREE.Vector2(0.006, 0.00),
        new THREE.Vector2(0.16, 0.00),
        new THREE.Vector2(0.27, 0.10),
        new THREE.Vector2(0.29, 0.17),
        new THREE.Vector2(0.25, 0.17),
        new THREE.Vector2(0.21, 0.06),
        new THREE.Vector2(0.006, 0.05)
      ];
      const bowl = new THREE.Mesh(new THREE.LatheGeometry(bowlPts, 28), mats.get('mat_ceramic_plate'));
      g.add(bowl);

      const liqMatName = dishSpec.category === 'WACKY'
        ? (dishSpec.baseProfile === 'WACKY_FIRE' ? 'mat_liquid_soup_red' : 'mat_liquid_soup_prism')
        : (dishSpec.id === 'DISH_CHEESE_STEW' ? 'mat_liquid_soup_gold' : 'mat_liquid_soup_red');

      const soupGeo = new THREE.CylinderGeometry(0.245, 0.245, 0.03, 28);
      const sPos = soupGeo.attributes.position;
      const sUvs = new Float32Array(sPos.count * 2);
      for (let i = 0; i < sPos.count; i++) {
        sUvs[i * 2] = sPos.getX(i) / (0.245 * 2) + 0.5;
        sUvs[i * 2 + 1] = sPos.getZ(i) / (0.245 * 2) + 0.5;
      }
      soupGeo.setAttribute('uv', new THREE.BufferAttribute(sUvs, 2));
      const soupTop = new THREE.Mesh(soupGeo, mats.get(liqMatName));
      soupTop.position.y = 0.14;
      g.add(soupTop);
    } else {
      const platePts = [
        new THREE.Vector2(0.006, 0.00),
        new THREE.Vector2(0.22, 0.00),
        new THREE.Vector2(0.30, 0.04),
        new THREE.Vector2(0.27, 0.05),
        new THREE.Vector2(0.006, 0.02)
      ];
      const platter = new THREE.Mesh(new THREE.LatheGeometry(platePts, 28), mats.get('mat_ceramic_plate'));
      g.add(platter);
    }

    const shape = dishSpec.meshShape;
    if (shape === 'SOUP_BOWL_RED') {
      [-1, 1].forEach(function (dir) {
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.048, 18, 14), mats.get('mat_foliage_green'));
        leaf.scale.set(1.5, 0.35, 0.75);
        leaf.position.set(dir * 0.035, 0.165, 0);
        leaf.rotation.y = dir * 0.5;
        g.add(leaf);
      });
    } else if (shape === 'CREAM_STEW_GOLD') {
      [-0.07, 0.07].forEach(function (ox) {
        const chunk = new THREE.Mesh(createBevelBox(0.08, 0.06, 0.08, 0.02, 0.01), mats.get('mat_food_tomato'));
        chunk.position.set(ox, 0.165, 0.02);
        chunk.rotation.y = ox * 3;
        g.add(chunk);
      });
    } else if (shape === 'COMPOTE_RUBY') {
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.06, 22, 18), mats.get('mat_food_strawberry'));
        b.position.set(Math.cos(a) * 0.08, 0.17, Math.sin(a) * 0.08);
        g.add(b);
      }
    } else if (shape === 'SALAD_STACK') {
      for (let i = 0; i < 3; i++) {
        const sliceMat = i % 2 === 0 ? mats.get('mat_food_tomato') : mats.get('mat_food_cheese');
        const disk = new THREE.Mesh(new THREE.CylinderGeometry(0.16 - i * 0.02, 0.17 - i * 0.02, 0.045, 26), sliceMat);
        disk.position.y = 0.055 + i * 0.045;
        g.add(disk);
      }
      const sprig = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 12), mats.get('mat_foliage_green'));
      sprig.scale.set(1.5, 0.4, 0.7);
      sprig.position.y = 0.18;
      g.add(sprig);
    } else if (shape === 'CROWN_TART_GOLD') {
      const crust = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.17, 0.08, 28), mats.get('mat_food_pastry_crust'));
      crust.position.y = 0.065;
      g.add(crust);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.16, 26, 20, 0, Math.PI * 2, 0, Math.PI * 0.5), mats.get('mat_food_cheese'));
      dome.position.y = 0.10;
      g.add(dome);
    } else if (shape === 'SHORTCAKE_BERRY') {
      const sponge = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.11, 28), mats.get('mat_fur_cream_white'));
      sponge.position.y = 0.08;
      g.add(sponge);
      const topBerry = new THREE.Mesh(new THREE.SphereGeometry(0.07, 22, 18), mats.get('mat_food_strawberry'));
      topBerry.position.y = 0.17;
      g.add(topBerry);
    } else if (shape === 'MAGMA_BUBBLE_POT' || shape === 'VOLCANO_CURRY_PLATE') {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.22, 26), mats.get('mat_vfx_star_flame'));
      cone.position.y = isPotDish ? 0.22 : 0.14;
      g.add(cone);
      [-0.10, 0.10].forEach(function (ox) {
        const pepper = createIngredientMesh('chili', mats);
        pepper.scale.setScalar(0.65);
        pepper.position.set(ox, 0.18, 0.06);
        g.add(pepper);
      });
    } else if (shape === 'CLOUD_FOAM_BOWL' || shape === 'PUFF_BALLOON_JELLY') {
      [[0, 0.18, 0, 0.13], [-0.09, 0.14, 0.06, 0.095], [0.09, 0.14, -0.05, 0.095]].forEach(function (o) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(o[3], 24, 20), mats.get('mat_liquid_soap_bubble'));
        puff.position.set(o[0], o[1], o[2]);
        g.add(puff);
      });
    } else {
      for (let i = 0; i < 3; i++) {
        const scoop = new THREE.Mesh(new THREE.SphereGeometry(0.12 - i * 0.022, 26, 22), mats.get('mat_hair_rainbow_afro'));
        scoop.position.y = (isPotDish ? 0.16 : 0.09) + i * 0.09;
        g.add(scoop);
      }
    }

    // Contact shadow disc so served dishes sit tightly grounded on the oak countertop!
    const dishAo = createContactAODisc(aoMat, 0.34, 0.34, 0.003);
    g.add(dishAo);
    g.userData.contactAODisc = dishAo;

    enableShadows(g, true, true);
    return g;
  }

  // -------------------------------------------------------------------------
  // 5. Six Expressive, Distinctly Colored & Sculpted 3D Animal Rigs
  // -------------------------------------------------------------------------
  function createAnimalRig(species, mats, aoMat) {
    const rootGroup = new THREE.Group();
    const animPivot = new THREE.Group();
    rootGroup.add(animPivot);

    const bodyMatMap = {
      bear: 'mat_fur_bear',
      rabbit: 'mat_fur_rabbit',
      frog: 'mat_skin_frog',
      pig: 'mat_skin_pig',
      penguin: 'mat_feather_penguin',
      lion_king: 'mat_fur_lion_gold'
    };
    const bellyMatMap = {
      bear: 'mat_fur_bear_muzzle',
      rabbit: 'mat_fur_cream_white',
      frog: 'mat_skin_frog_belly',
      pig: 'mat_fur_rabbit_ear',
      penguin: 'mat_fur_cream_white',
      lion_king: 'mat_fur_bear_muzzle'
    };

    const baseBodyMat = mats.get(bodyMatMap[species] || 'mat_fur_bear');
    const bellyMat = mats.get(bellyMatMap[species] || 'mat_fur_bear_muzzle');
    const creamMat = mats.get('mat_fur_cream_white');
    const darkEyeMat = mats.get('mat_eye_dark');

    const torsoPts = species === 'frog'
      ? [
        new THREE.Vector2(0.008, 0.02),
        new THREE.Vector2(0.35, 0.04),
        new THREE.Vector2(0.44, 0.22),
        new THREE.Vector2(0.38, 0.44),
        new THREE.Vector2(0.28, 0.58),
        new THREE.Vector2(0.008, 0.62)
      ]
      : species === 'penguin'
        ? [
          new THREE.Vector2(0.008, 0.02),
          new THREE.Vector2(0.31, 0.04),
          new THREE.Vector2(0.39, 0.24),
          new THREE.Vector2(0.36, 0.50),
          new THREE.Vector2(0.27, 0.68),
          new THREE.Vector2(0.008, 0.72)
        ]
        : [
          new THREE.Vector2(0.008, 0.02),
          new THREE.Vector2(0.32, 0.04),
          new THREE.Vector2(0.41, 0.22),
          new THREE.Vector2(0.38, 0.48),
          new THREE.Vector2(0.26, 0.66),
          new THREE.Vector2(0.008, 0.70)
        ];

    const torsoMesh = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 30), baseBodyMat);
    animPivot.add(torsoMesh);

    const bellyPatch = new THREE.Mesh(new THREE.SphereGeometry(0.26, 26, 20), bellyMat);
    if (species === 'penguin') {
      bellyPatch.scale.set(1.05, 1.18, 0.68);
      bellyPatch.position.set(0, 0.34, 0.225);
    } else if (species === 'frog') {
      bellyPatch.scale.set(1.02, 0.94, 0.66);
      bellyPatch.position.set(0, 0.28, 0.245);
    } else {
      bellyPatch.scale.set(0.82, 0.88, 0.62);
      bellyPatch.position.set(0, 0.33, 0.258);
    }
    bellyPatch.rotation.x = -0.14;
    animPivot.add(bellyPatch);

    if (species === 'frog') {
      [[-0.18, 0.44, -0.22, 0.075], [0.19, 0.40, -0.24, 0.068], [0.0, 0.28, -0.34, 0.085]].forEach(function (sp) {
        const spot = new THREE.Mesh(new THREE.SphereGeometry(sp[3], 14, 12), mats.get('mat_foliage_green'));
        spot.scale.set(1.1, 0.45, 1.1);
        spot.position.set(sp[0], sp[1], sp[2]);
        animPivot.add(spot);
      });
    }

    if (species === 'rabbit') {
      const scarf = new THREE.Mesh(
        new THREE.TorusGeometry(0.235, 0.052, 16, 28),
        mats.get('mat_fabric_scarf_blue')
      );
      scarf.rotation.x = Math.PI * 0.52;
      scarf.position.set(0, 0.64, 0.03);
      animPivot.add(scarf);

      [-0.06, 0.06].forEach(function (kx, ki) {
        const tailKnot = new THREE.Mesh(
          new THREE.ConeGeometry(0.045, 0.14, 14),
          mats.get('mat_fabric_scarf_blue')
        );
        tailKnot.position.set(0.12 + kx, 0.58, 0.24);
        tailKnot.rotation.z = (ki === 0 ? -0.32 : 0.28);
        tailKnot.rotation.x = 0.35;
        animPivot.add(tailKnot);
      });
    }

    let legL = null;
    let legR = null;
    [-1, 1].forEach(function (dir) {
      const legGrp = new THREE.Group();
      legGrp.position.set(dir * 0.20, 0.085, 0.25);

      if (species === 'penguin' || species === 'frog') {
        const footMat = species === 'penguin' ? mats.get('mat_beak_orange') : baseBodyMat;
        for (let toe = -1; toe <= 1; toe++) {
          const webToe = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12), footMat);
          webToe.scale.set(0.72, 0.42, 1.85);
          webToe.position.set(toe * 0.042, 0, 0.06);
          webToe.rotation.y = toe * -0.22;
          legGrp.add(webToe);
        }
      } else if (species === 'pig') {
        const thigh = new THREE.Mesh(new THREE.SphereGeometry(0.105, 18, 14), baseBodyMat);
        thigh.scale.set(0.88, 0.72, 1.25);
        legGrp.add(thigh);
        [-0.026, 0.026].forEach(function (hx) {
          const hoof = new THREE.Mesh(createBevelBox(0.044, 0.055, 0.075, 0.012, 0.006), mats.get('mat_skin_pig_snout'));
          hoof.position.set(hx, -0.015, 0.11);
          legGrp.add(hoof);
        });
      } else {
        const paw = new THREE.Mesh(new THREE.SphereGeometry(0.112, 20, 16), species === 'rabbit' ? creamMat : baseBodyMat);
        paw.scale.set(0.86, 0.72, 1.38);
        legGrp.add(paw);

        const padMat = species === 'rabbit' ? mats.get('mat_fur_rabbit_ear') : bellyMat;
        const mainPad = new THREE.Mesh(new THREE.SphereGeometry(0.058, 16, 12), padMat);
        mainPad.scale.set(1.0, 0.75, 0.45);
        mainPad.position.set(0, 0.005, 0.138);
        legGrp.add(mainPad);

        for (let t = -1; t <= 1; t++) {
          const toeBean = new THREE.Mesh(new THREE.SphereGeometry(0.024, 12, 10), padMat);
          toeBean.position.set(t * 0.036, 0.048, 0.132);
          legGrp.add(toeBean);
        }
      }

      legGrp.rotation.y = dir * 0.16;
      animPivot.add(legGrp);
      if (dir === -1) legL = legGrp;
      else legR = legGrp;
    });

    if (species === 'rabbit') {
      const puffTail = new THREE.Mesh(new THREE.SphereGeometry(0.125, 20, 16), creamMat);
      puffTail.position.set(0, 0.18, -0.36);
      animPivot.add(puffTail);
    } else if (species === 'bear') {
      const bearTail = new THREE.Mesh(new THREE.SphereGeometry(0.095, 18, 14), baseBodyMat);
      bearTail.position.set(0, 0.18, -0.35);
      animPivot.add(bearTail);
    } else if (species === 'pig') {
      const curlPts = [];
      for (let i = 0; i <= 20; i++) {
        const t = i / 20;
        const ang = t * Math.PI * 2.4;
        curlPts.push(new THREE.Vector3(
          Math.cos(ang) * 0.055 * (1 - t * 0.3),
          0.22 + Math.sin(ang) * 0.055 + t * 0.07,
          -0.34 - t * 0.14
        ));
      }
      const tailCurve = new THREE.CatmullRomCurve3(curlPts);
      const curlyTail = new THREE.Mesh(new THREE.TubeGeometry(tailCurve, 20, 0.022, 12, false), baseBodyMat);
      animPivot.add(curlyTail);
    } else if (species === 'penguin') {
      const tailWedge = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.18, 16), baseBodyMat);
      tailWedge.position.set(0, 0.14, -0.36);
      tailWedge.rotation.x = -Math.PI * 0.42;
      animPivot.add(tailWedge);
    } else if (species === 'lion_king') {
      const lCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.05, 0.14, -0.32),
        new THREE.Vector3(0.28, 0.18, -0.44),
        new THREE.Vector3(0.42, 0.36, -0.28)
      ]);
      const tailCord = new THREE.Mesh(new THREE.TubeGeometry(lCurve, 16, 0.026, 12, false), baseBodyMat);
      const tailTuft = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 14), mats.get('mat_mane_lion_rich'));
      tailTuft.scale.set(0.85, 1.35, 0.85);
      tailTuft.position.set(0.42, 0.38, -0.27);
      animPivot.add(tailCord, tailTuft);
    }

    const armL = new THREE.Mesh(new THREE.SphereGeometry(0.115, 22, 18), baseBodyMat);
    if (species === 'penguin') {
      armL.scale.set(0.38, 1.72, 0.82);
      armL.rotation.z = 0.18;
    } else {
      armL.scale.set(0.76, 1.48, 0.78);
    }
    armL.position.set(-0.40, 0.40, 0.10);
    const armR = armL.clone();
    armR.position.x = 0.40;
    if (species === 'penguin') armR.rotation.z = -0.18;
    animPivot.add(armL, armR);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, species === 'frog' ? 0.78 : 0.86, 0.04);
    animPivot.add(headGroup);

    const headSphere = new THREE.Mesh(new THREE.SphereGeometry(0.33, 30, 24), baseBodyMat);
    if (species === 'frog') {
      headSphere.scale.set(1.24, 0.80, 1.02);
    } else if (species === 'rabbit') {
      headSphere.scale.set(1.05, 0.96, 1.00);
    } else {
      headSphere.scale.set(1.06, 0.96, 1.00);
    }
    headGroup.add(headSphere);

    if (species === 'penguin') {
      [-1, 1].forEach(function (dir) {
        const maskLobe = new THREE.Mesh(new THREE.SphereGeometry(0.175, 22, 18), creamMat);
        maskLobe.scale.set(0.95, 1.05, 0.48);
        maskLobe.position.set(dir * 0.105, 0.03, 0.255);
        headGroup.add(maskLobe);
      });
      const maskChin = new THREE.Mesh(new THREE.SphereGeometry(0.19, 22, 18), creamMat);
      maskChin.scale.set(1.08, 0.85, 0.46);
      maskChin.position.set(0, -0.08, 0.255);
      headGroup.add(maskChin);
    }

    if (species === 'frog') {
      const throat = new THREE.Mesh(new THREE.SphereGeometry(0.26, 22, 18), bellyMat);
      throat.scale.set(1.18, 0.54, 0.92);
      throat.position.set(0, -0.10, 0.11);
      headGroup.add(throat);
    }

    const browMatName = (species === 'penguin' || species === 'rabbit')
      ? (species === 'penguin' ? 'mat_feather_penguin' : 'mat_wood_dark_timber')
      : 'mat_mane_lion_inner';
    let browL = null;
    let browR = null;

    [-1, 1].forEach(function (dir) {
      const eyeX = species === 'frog' ? dir * 0.185 : dir * 0.142;
      const eyeY = species === 'frog' ? 0.235 : 0.065;
      const eyeZ = species === 'frog' ? 0.155 : (species === 'penguin' ? 0.305 : 0.285);

      if (species === 'frog') {
        const socket = new THREE.Mesh(new THREE.SphereGeometry(0.122, 22, 18), baseBodyMat);
        socket.position.set(eyeX, 0.225, 0.115);
        headGroup.add(socket);
      }

      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.052, 22, 18), darkEyeMat);
      eye.position.set(eyeX, eyeY, eyeZ);
      headGroup.add(eye);

      const glintBig = new THREE.Mesh(new THREE.SphereGeometry(0.017, 12, 10), creamMat);
      glintBig.position.set(eyeX - 0.015, eyeY + 0.018, eyeZ + 0.040);
      const glintSmall = new THREE.Mesh(new THREE.SphereGeometry(0.009, 10, 8), creamMat);
      glintSmall.position.set(eyeX + 0.016, eyeY - 0.014, eyeZ + 0.043);
      headGroup.add(glintBig, glintSmall);

      const browPivot = new THREE.Group();
      browPivot.position.set(eyeX, eyeY + (species === 'frog' ? 0.095 : 0.088), eyeZ - 0.01);
      const browArc = new THREE.Mesh(
        new THREE.TorusGeometry(0.052, 0.013, 10, 18, Math.PI * 0.72),
        mats.get(browMatName)
      );
      browArc.rotation.z = Math.PI * 0.14;
      browPivot.add(browArc);
      browPivot.rotation.z = dir * -0.06;
      headGroup.add(browPivot);
      if (dir === -1) browL = browPivot;
      else browR = browPivot;
    });

    const cheekL = new THREE.Mesh(new THREE.SphereGeometry(0.072, 20, 16), mats.get('mat_flower_pink'));
    cheekL.scale.set(1.1, 0.85, 0.65);
    cheekL.position.set(species === 'frog' ? -0.28 : -0.225, species === 'frog' ? 0.01 : -0.04, 0.235);
    const cheekR = cheekL.clone();
    cheekR.position.x = -cheekL.position.x;
    headGroup.add(cheekL, cheekR);

    const mouthCalm = new THREE.Group();
    const mouthOpen = new THREE.Group();
    mouthOpen.visible = false;
    headGroup.add(mouthCalm, mouthOpen);

    function buildOmegaMouth(parent, yPos, zPos, scaleW, lipMat) {
      [-1, 1].forEach(function (dir) {
        const arc = new THREE.Mesh(
          new THREE.TorusGeometry(0.036 * scaleW, 0.010, 10, 18, Math.PI * 0.92),
          lipMat
        );
        arc.rotation.x = Math.PI;
        arc.position.set(dir * 0.035 * scaleW, yPos, zPos);
        parent.add(arc);
      });
    }

    function buildJoyOpenMouth(parent, yPos, zPos, widthScale) {
      const cavity = new THREE.Mesh(
        new THREE.SphereGeometry(0.088 * widthScale, 20, 16),
        mats.get('mat_mouth_interior')
      );
      cavity.scale.set(1.12, 0.92, 0.45);
      cavity.position.set(0, yPos, zPos);
      parent.add(cavity);

      const tongue = new THREE.Mesh(
        new THREE.SphereGeometry(0.052 * widthScale, 16, 12),
        mats.get('mat_fur_rabbit_ear')
      );
      tongue.scale.set(1.05, 0.55, 0.55);
      tongue.position.set(0, yPos - 0.034 * widthScale, zPos + 0.020);
      parent.add(tongue);
    }

    const earsPivot = new THREE.Group();
    headGroup.add(earsPivot);
    let hatGroup = null;
    let crownGroup = null;
    let bubbleShell = null;
    let cloudHalo = null;

    if (species === 'bear') {
      [-1, 1].forEach(function (dir) {
        const ear = new THREE.Mesh(new THREE.SphereGeometry(0.120, 22, 18), baseBodyMat);
        ear.scale.set(1.0, 1.0, 0.72);
        ear.position.set(dir * 0.255, 0.255, -0.02);
        earsPivot.add(ear);

        const earCup = new THREE.Mesh(new THREE.SphereGeometry(0.072, 18, 14), bellyMat);
        earCup.scale.set(1.0, 1.0, 0.45);
        earCup.position.set(dir * 0.255, 0.252, 0.032);
        earsPivot.add(earCup);
      });

      const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.138, 22, 18), bellyMat);
      muzzle.scale.set(1.12, 0.88, 0.78);
      muzzle.position.set(0, -0.055, 0.275);
      headGroup.add(muzzle);

      const nose = new THREE.Mesh(new THREE.SphereGeometry(0.044, 18, 14), darkEyeMat);
      nose.scale.set(1.22, 0.88, 0.90);
      nose.position.set(0, -0.012, 0.375);
      headGroup.add(nose);

      buildOmegaMouth(mouthCalm, -0.068, 0.365, 1.05, mats.get('mat_mane_lion_inner'));
      buildJoyOpenMouth(mouthOpen, -0.095, 0.345, 1.08);

      hatGroup = new THREE.Group();
      hatGroup.position.set(0, 0.31, 0);
      const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.08, 24), mats.get('mat_fabric_chef_linen'));
      const hatPuff = new THREE.Mesh(new THREE.SphereGeometry(0.18, 24, 20), mats.get('mat_fabric_chef_linen'));
      hatPuff.position.y = 0.10;
      hatGroup.add(hatBrim, hatPuff);
      headGroup.add(hatGroup);
    } else if (species === 'rabbit') {
      [-1, 1].forEach(function (dir) {
        const earGrp = new THREE.Group();
        earGrp.position.set(dir * 0.145, 0.42, -0.01);
        earGrp.rotation.z = dir * -0.15;
        earGrp.rotation.x = 0.06;

        const earOuter = new THREE.Mesh(new THREE.SphereGeometry(0.098, 24, 20), baseBodyMat);
        earOuter.scale.set(0.80, 2.75, 0.48);
        earGrp.add(earOuter);

        const earInner = new THREE.Mesh(
          new THREE.SphereGeometry(0.068, 20, 16),
          mats.get('mat_fur_rabbit_ear')
        );
        earInner.scale.set(0.72, 2.35, 0.32);
        earInner.position.set(0, -0.015, 0.032);
        earGrp.add(earInner);

        earsPivot.add(earGrp);
      });

      [-1, 1].forEach(function (dir) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(0.078, 18, 14), creamMat);
        puff.scale.set(1.05, 0.88, 0.72);
        puff.position.set(dir * 0.056, -0.048, 0.295);
        headGroup.add(puff);
      });
      const nose = new THREE.Mesh(new THREE.SphereGeometry(0.038, 18, 14), mats.get('mat_fur_rabbit_ear'));
      nose.scale.set(1.18, 0.85, 0.90);
      nose.position.set(0, -0.008, 0.352);
      headGroup.add(nose);

      buildOmegaMouth(mouthCalm, -0.068, 0.342, 0.95, mats.get('mat_wood_dark_timber'));
      buildJoyOpenMouth(mouthOpen, -0.098, 0.325, 1.0);
    } else if (species === 'frog') {
      const smile = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.018, 12, 24, Math.PI * 0.88), mats.get('mat_mouth_interior'));
      smile.rotation.x = Math.PI;
      smile.rotation.z = -Math.PI * 0.06;
      smile.position.set(0, -0.02, 0.315);
      mouthCalm.add(smile);

      [-1, 1].forEach(function (dir) {
        const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), darkEyeMat);
        nostril.position.set(dir * 0.052, 0.065, 0.325);
        headGroup.add(nostril);
      });

      buildJoyOpenMouth(mouthOpen, -0.055, 0.305, 1.38);
    } else if (species === 'pig') {
      const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.125, 0.095, 26), mats.get('mat_skin_pig_snout'));
      snout.rotation.x = Math.PI * 0.5;
      snout.scale.set(1.16, 1.0, 0.86);
      snout.position.set(0, -0.020, 0.305);
      headGroup.add(snout);

      [-1, 1].forEach(function (dir) {
        const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.024, 14, 10), mats.get('mat_mouth_interior'));
        nostril.scale.set(0.78, 1.18, 0.45);
        nostril.position.set(dir * 0.044, -0.020, 0.354);
        headGroup.add(nostril);

        const earGrp = new THREE.Group();
        earGrp.position.set(dir * 0.24, 0.24, 0.06);
        earGrp.rotation.z = dir * -0.52;
        earGrp.rotation.x = 0.48;
        const earFlap = new THREE.Mesh(new THREE.SphereGeometry(0.105, 18, 14), baseBodyMat);
        earFlap.scale.set(0.88, 1.35, 0.34);
        earGrp.add(earFlap);
        earsPivot.add(earGrp);
      });

      const calmSmile = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.013, 10, 18, Math.PI * 0.85), mats.get('mat_mouth_interior'));
      calmSmile.rotation.x = Math.PI;
      calmSmile.position.set(0, -0.105, 0.295);
      mouthCalm.add(calmSmile);

      buildJoyOpenMouth(mouthOpen, -0.120, 0.285, 1.02);

      bubbleShell = new THREE.Mesh(new THREE.SphereGeometry(0.68, 28, 24), mats.get('mat_liquid_soap_bubble'));
      bubbleShell.position.y = 0.52;
      bubbleShell.visible = false;
      animPivot.add(bubbleShell);
    } else if (species === 'penguin') {
      const upperCalm = new THREE.Mesh(new THREE.ConeGeometry(0.082, 0.15, 22), mats.get('mat_beak_orange'));
      upperCalm.rotation.x = Math.PI * 0.48;
      upperCalm.scale.set(1.18, 1.0, 0.58);
      upperCalm.position.set(0, -0.012, 0.355);
      const lowerCalm = new THREE.Mesh(new THREE.ConeGeometry(0.072, 0.13, 22), mats.get('mat_beak_orange'));
      lowerCalm.rotation.x = Math.PI * 0.54;
      lowerCalm.scale.set(1.12, 1.0, 0.48);
      lowerCalm.position.set(0, -0.036, 0.345);
      mouthCalm.add(upperCalm, lowerCalm);

      const upperOpen = upperCalm.clone();
      upperOpen.rotation.x = Math.PI * 0.32;
      upperOpen.position.set(0, 0.018, 0.355);
      const lowerOpen = lowerCalm.clone();
      lowerOpen.rotation.x = Math.PI * 0.72;
      lowerOpen.position.set(0, -0.075, 0.340);
      const beakCavity = new THREE.Mesh(new THREE.SphereGeometry(0.058, 16, 12), mats.get('mat_mouth_interior'));
      beakCavity.position.set(0, -0.028, 0.315);
      const beakTongue = new THREE.Mesh(new THREE.SphereGeometry(0.038, 14, 10), mats.get('mat_fur_rabbit_ear'));
      beakTongue.scale.set(0.9, 0.45, 1.3);
      beakTongue.position.set(0, -0.048, 0.335);
      mouthOpen.add(upperOpen, lowerOpen, beakCavity, beakTongue);

      cloudHalo = new THREE.Group();
      cloudHalo.position.set(0, 0.55, 0);
      [[-0.14, 0, 0.11], [0.14, 0, 0.11], [0, 0.05, 0.13]].forEach(function (c) {
        const cl = new THREE.Mesh(new THREE.SphereGeometry(c[2], 22, 18), mats.get('mat_food_marshmallow'));
        cl.position.set(c[0], c[1], 0);
        cloudHalo.add(cl);
      });
      const rainbowArc = new THREE.Mesh(
        new THREE.TorusGeometry(0.24, 0.042, 16, 28, Math.PI),
        mats.get('mat_hair_rainbow_afro')
      );
      cloudHalo.add(rainbowArc);
      cloudHalo.visible = false;
      headGroup.add(cloudHalo);
    } else if (species === 'lion_king') {
      const cape = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.54, 0.68, 28, 1, true, Math.PI * 0.62, Math.PI * 1.76),
        mats.get('mat_fabric_royal_carpet')
      );
      cape.position.y = 0.35;
      animPivot.add(cape);

      const ermineCollar = new THREE.Mesh(
        new THREE.TorusGeometry(0.285, 0.058, 16, 28),
        creamMat
      );
      ermineCollar.rotation.x = Math.PI * 0.52;
      ermineCollar.position.set(0, 0.66, -0.01);
      animPivot.add(ermineCollar);

      [-1, 1].forEach(function (dir) {
        const ear = new THREE.Mesh(new THREE.SphereGeometry(0.095, 18, 14), baseBodyMat);
        ear.position.set(dir * 0.27, 0.24, 0.02);
        earsPivot.add(ear);

        const whiskerPad = new THREE.Mesh(new THREE.SphereGeometry(0.086, 18, 14), creamMat);
        whiskerPad.scale.set(1.08, 0.85, 0.72);
        whiskerPad.position.set(dir * 0.064, -0.048, 0.292);
        headGroup.add(whiskerPad);
      });

      const lionNose = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.045, 3), mats.get('mat_mane_lion_inner'));
      lionNose.rotation.x = Math.PI * 0.5;
      lionNose.rotation.z = Math.PI;
      lionNose.position.set(0, -0.005, 0.355);
      headGroup.add(lionNose);

      buildOmegaMouth(mouthCalm, -0.074, 0.338, 1.12, mats.get('mat_mane_lion_inner'));
      buildJoyOpenMouth(mouthOpen, -0.105, 0.320, 1.18);

      const maneGroup = new THREE.Group();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const innerTuft = new THREE.Mesh(new THREE.SphereGeometry(0.125, 20, 16), mats.get('mat_mane_lion_inner'));
        innerTuft.position.set(Math.cos(a) * 0.275, Math.sin(a) * 0.275, -0.01);
        maneGroup.add(innerTuft);

        const outerTuft = new THREE.Mesh(new THREE.SphereGeometry(0.150, 20, 16), mats.get('mat_mane_lion_rich'));
        outerTuft.position.set(Math.cos(a + Math.PI / 12) * 0.335, Math.sin(a + Math.PI / 12) * 0.325, -0.07);
        maneGroup.add(outerTuft);
      }
      headGroup.add(maneGroup);
      rootGroup.userData.maneGroup = maneGroup;

      crownGroup = new THREE.Group();
      crownGroup.position.set(0, 0.38, 0.01);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.145, 0.105, 26), mats.get('mat_metal_royal_gold'));
      crownGroup.add(band);
      const jewelMats = ['mat_food_tomato', 'mat_flower_blue', 'mat_skin_frog'];
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2;
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.115, 18), mats.get('mat_metal_royal_gold'));
        spike.position.set(Math.cos(a) * 0.138, 0.095, Math.sin(a) * 0.138);
        crownGroup.add(spike);

        const gem = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 10), mats.get(jewelMats[p % 3]));
        gem.position.set(Math.cos(a) * 0.155, 0.0, Math.sin(a) * 0.155);
        crownGroup.add(gem);
      }
      headGroup.add(crownGroup);
    }

    const afroGroup = new THREE.Group();
    afroGroup.position.set(0, 0.12, -0.02);
    const afroOffsets = [
      [0, 0.34, 0, 0.26],
      [-0.26, 0.24, 0.08, 0.23],
      [0.26, 0.24, 0.08, 0.23],
      [-0.32, 0.04, 0.02, 0.22],
      [0.32, 0.04, 0.02, 0.22],
      [0, 0.26, -0.22, 0.24],
      [-0.20, 0.28, -0.16, 0.22],
      [0.20, 0.28, -0.16, 0.22],
      [0, 0.30, 0.18, 0.21],
      [-0.22, 0.08, -0.20, 0.22],
      [0.22, 0.08, -0.20, 0.22]
    ];
    afroOffsets.forEach(function (o) {
      const curl = new THREE.Mesh(new THREE.SphereGeometry(o[3], 22, 18), mats.get('mat_hair_rainbow_afro'));
      curl.position.set(o[0], o[1], o[2]);
      afroGroup.add(curl);
    });
    afroGroup.visible = false;
    afroGroup.scale.setScalar(0.01);
    headGroup.add(afroGroup);

    const flameGroup = new THREE.Group();
    flameGroup.position.set(0, -0.05, 0.34);
    const flameCone = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.72, 26), mats.get('mat_vfx_star_flame'));
    flameCone.rotation.x = Math.PI * 0.52;
    flameCone.position.z = 0.36;
    flameGroup.add(flameCone);
    for (let s = 0; s < 3; s++) {
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 18, 14), mats.get('mat_food_cheese'));
      orb.position.set((s - 1) * 0.15, 0.05, 0.55 + s * 0.12);
      flameGroup.add(orb);
    }
    flameGroup.visible = false;
    headGroup.add(flameGroup);

    const bubbleGroup = new THREE.Group();
    bubbleGroup.position.set(0.46, 1.66, 0.12);
    const plaqueGeo = createPlaqueGeometry(0.96, 0.64, 0.07, 0.14);
    const plaqueMesh = new THREE.Mesh(plaqueGeo, mats.get('mat_ceramic_plate'));
    const tailMesh = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.16, 20), mats.get('mat_fabric_chef_linen'));
    tailMesh.position.set(-0.26, -0.35, -0.01);
    tailMesh.rotation.z = Math.PI - 0.42;
    bubbleGroup.add(plaqueMesh, tailMesh);
    bubbleGroup.visible = false;
    rootGroup.add(bubbleGroup);

    // Dual-level Contact AO (seat cushion top + courtyard stone floor)
    const seatContactMat = getFallbackAoMat(aoMat).clone();
    seatContactMat.name = 'mat_fx_contact_ao';
    const seatAODisc = createContactAODisc(seatContactMat, 0.28, 0.28, 0.055);
    rootGroup.add(seatAODisc);

    const groundAODisc = createContactAODisc(aoMat, 0.46, 0.46, -0.354);
    rootGroup.add(groundAODisc);

    enableShadows(rootGroup, true, true);

    Object.assign(rootGroup.userData, {
      species: species,
      animPivot: animPivot,
      torsoMesh: torsoMesh,
      headGroup: headGroup,
      headSphere: headSphere,
      baseBodyMat: baseBodyMat,
      armL: armL,
      armR: armR,
      legL: legL,
      legR: legR,
      cheekL: cheekL,
      cheekR: cheekR,
      browL: browL,
      browR: browR,
      mouthCalm: mouthCalm,
      mouthOpen: mouthOpen,
      earsPivot: earsPivot,
      hatGroup: hatGroup,
      crownGroup: crownGroup,
      bubbleShell: bubbleShell,
      cloudHalo: cloudHalo,
      afroGroup: afroGroup,
      flameGroup: flameGroup,
      bubbleGroup: bubbleGroup,
      bubblePlaqueMesh: plaqueMesh,
      seatAODisc: seatAODisc,
      groundAODisc: groundAODisc
    });

    return rootGroup;
  }

  // -------------------------------------------------------------------------
  // 6. Three Visible Accumulations:
  //    (1) Compact Honey-Pine Tabletop Easel Photo Stand (with 3D Camera Ornament & Twine Clips)
  //    (2) 16 Organic Kitchen Mess Splats
  //    (3) 12 Regular-Customer Flowers + 4-Tier Vine Arch Planter
  // -------------------------------------------------------------------------
  function createCardCollectionBoard(mats, aoMat, rectAoMat) {
    const group = new THREE.Group();
    const boxAo = rectAoMat || aoMat;
    const pineMat = mats.get('mat_wood_crate_slat_a');
    const pineTrimMat = mats.get('mat_wood_crate_slat_b');
    const darkWood = mats.get('mat_wood_dark_timber');
    const goldMat = mats.get('mat_metal_royal_gold');

    // Grounded tabletop wooden base rest feet + hinged rear easel leg
    [-0.33, 0.33].forEach(function (fx) {
      const frontFoot = new THREE.Mesh(
        createPlankBox(0.11, 0.036, 0.12, 0.014, 0.006, 1.2, 1.4, fx, 0.1, 'z', false),
        pineTrimMat
      );
      frontFoot.position.set(fx, 0.018, 0.11);
      group.add(frontFoot);
    });

    const easelBackLeg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.028, 0.52, 16),
      darkWood
    );
    easelBackLeg.position.set(0, 0.24, -0.05);
    easelBackLeg.rotation.x = 0.38;
    group.add(easelBackLeg);

    const backFootStop = new THREE.Mesh(
      createBevelBox(0.08, 0.024, 0.08, 0.012, 0.005),
      darkWood
    );
    backFootStop.position.set(0, 0.012, -0.14);
    group.add(backFootStop);

    // Tilted Tabletop Easel Frame Assembly (~8 deg backward tilt so face opens toward upper sun & camera!)
    const boardPivot = new THREE.Group();
    boardPivot.position.set(0, 0.032, 0.11);
    boardPivot.rotation.x = -0.14;
    group.add(boardPivot);

    // Compact honey-pine outer frame (0.94m wide x 0.66m high x 0.055m thick — ~35% of v2's huge dark slab!)
    const frameBack = new THREE.Mesh(
      createPlankBox(0.94, 0.66, 0.040, 0.038, 0.014, 0.65, 1.1, 0.12, 0.2, 'x', false),
      pineMat
    );
    frameBack.position.set(0, 0.348, -0.008);
    boardPivot.add(frameBack);

    // Raised mitered honey-pine picture frame rails around the cork interior
    [0.048, 0.648].forEach(function (ry, rIdx) {
      const hRail = new THREE.Mesh(
        createPlankBox(0.94, 0.064, 0.055, 0.016, 0.007, 0.75, 1.4, rIdx * 0.3, 0.1, 'x', rIdx === 1),
        pineMat
      );
      hRail.position.set(0, ry, 0);
      boardPivot.add(hRail);
    });
    [-0.438, 0.438].forEach(function (rx, rIdx) {
      const vRail = new THREE.Mesh(
        createPlankBox(0.064, 0.56, 0.055, 0.016, 0.007, 0.85, 1.4, rIdx * 0.4, 0.2, 'y', false),
        pineTrimMat
      );
      vRail.position.set(rx, 0.348, 0);
      boardPivot.add(vRail);
    });

    // Brass decorative corner plates on frame corners
    [[-0.435, 0.050], [0.435, 0.050], [-0.435, 0.646], [0.435, 0.646]].forEach(function (cp) {
      const cornerBrass = new THREE.Mesh(createBevelBox(0.058, 0.058, 0.058, 0.010, 0.004), goldMat);
      cornerBrass.position.set(cp[0], cp[1], 0.002);
      boardPivot.add(cornerBrass);
    });

    // Bright natural cork mounting surface (0.82 x 0.54m)
    const cork = new THREE.Mesh(
      createBevelBox(0.82, 0.54, 0.026, 0.02, 0.006),
      mats.get('mat_cork_board')
    );
    cork.position.set(0, 0.348, 0.012);
    boardPivot.add(cork);

    // 3D Miniature Vintage Camera Ornament perched on top center of frame (wordlessly signals "Photo Stand"!)
    const camOrnament = new THREE.Group();
    camOrnament.position.set(0, 0.722, 0.012);
    const camBody = new THREE.Mesh(
      createBevelBox(0.185, 0.112, 0.074, 0.022, 0.008),
      darkWood
    );
    const camTopPlate = new THREE.Mesh(
      createPlankBox(0.178, 0.032, 0.070, 0.012, 0.005, 1.2, 1.4, 0.2, 0.1, 'x', false),
      pineMat
    );
    camTopPlate.position.y = 0.046;
    const lensBarrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.043, 0.046, 0.036, 22),
      darkWood
    );
    lensBarrel.rotation.x = Math.PI * 0.5;
    lensBarrel.position.set(0, -0.004, 0.044);
    const lensBrassRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.042, 0.009, 14, 26),
      goldMat
    );
    lensBrassRing.position.set(0, -0.004, 0.060);
    const lensGlass = new THREE.Mesh(
      new THREE.SphereGeometry(0.035, 18, 14),
      mats.get('mat_glass_jar')
    );
    lensGlass.scale.set(1.0, 1.0, 0.48);
    lensGlass.position.set(0, -0.004, 0.056);
    const viewfinder = new THREE.Mesh(
      createBevelBox(0.036, 0.020, 0.014, 0.005, 0.003),
      mats.get('mat_glass_jar')
    );
    viewfinder.position.set(-0.048, 0.045, 0.034);
    const shutterBtn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.016, 0.024, 14),
      mats.get('mat_food_tomato')
    );
    shutterBtn.position.set(0.055, 0.068, 0.006);
    const flashDial = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.015, 0.018, 14),
      goldMat
    );
    flashDial.position.set(-0.055, 0.066, 0.004);
    camOrnament.add(camBody, camTopPlate, lensBarrel, lensBrassRing, lensGlass, viewfinder, shutterBtn, flashDial);
    boardPivot.add(camOrnament);

    // 2 Hemp Twine Photo Lines draped across upper & lower rows + Brass Screw-Eye Anchors
    [0.586, 0.332].forEach(function (ly) {
      const twineCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.39, ly + 0.010, 0.030),
        new THREE.Vector3(-0.18, ly - 0.004, 0.033),
        new THREE.Vector3(0.00, ly - 0.007, 0.034),
        new THREE.Vector3(0.18, ly - 0.004, 0.033),
        new THREE.Vector3(0.39, ly + 0.010, 0.030)
      ]);
      const twine = new THREE.Mesh(
        new THREE.TubeGeometry(twineCurve, 16, 0.0045, 8, false),
        mats.get('mat_fabric_burlap_liner')
      );
      boardPivot.add(twine);

      [-0.392, 0.392].forEach(function (ax) {
        const anchorPin = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), goldMat);
        anchorPin.position.set(ax, ly + 0.010, 0.030);
        boardPivot.add(anchorPin);
      });
    });

    // 6 Polaroid Photo Slots (0.22 x 0.24 x 0.014m) with Permanent Mini Wooden Clothespins & Pop-up Red Pushpins
    const speciesOrder = ['bear', 'rabbit', 'frog', 'pig', 'penguin', 'lion_king'];
    const cardMeshes = {};
    const cardGeo = createPlaqueGeometry(0.22, 0.24, 0.014, 0.016);
    const clipGeo = createPlankBox(0.022, 0.048, 0.018, 0.005, 0.003, 1.8, 2.0, 0.1, 0.2, 'y', false);

    speciesOrder.forEach(function (sp, idx) {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const cx = (col - 1) * 0.265;
      const cy = 0.474 - row * 0.254;

      const cardGroup = new THREE.Group();
      cardGroup.position.set(cx, cy, 0.034);
      cardGroup.rotation.z = ((idx % 2 === 0) ? -1 : 1) * 0.046;

      const mesh = new THREE.Mesh(cardGeo, mats.get('mat_card_' + sp + '_slot'));
      mesh.userData = { interactType: 'CARD_SLOT', species: sp };
      cardGroup.add(mesh);

      // Wooden clothespin gripping top of Polaroid onto the hemp twine
      const clip = new THREE.Mesh(clipGeo, pineTrimMat);
      clip.position.set(0, 0.118, 0.009);
      clip.userData = { interactType: 'CARD_SLOT', species: sp };
      cardGroup.add(clip);

      const clipSpring = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.024, 8), goldMat);
      clipSpring.rotation.z = Math.PI * 0.5;
      clipSpring.position.set(0, 0.116, 0.019);
      cardGroup.add(clipSpring);

      // Vivid red pushpin badge popping above clothespin when photo is unlocked!
      const pin = new THREE.Mesh(new THREE.SphereGeometry(0.024, 16, 12), mats.get('mat_food_tomato'));
      pin.position.set(0, 0.132, 0.022);
      pin.visible = false;
      cardGroup.add(pin);

      boardPivot.add(cardGroup);
      cardMeshes[sp] = { group: cardGroup, mesh: mesh, pin: pin, unlocked: false };
    });

    const standAo = createContactAODisc(boxAo, 0.43, 0.21, 0.004);
    standAo.position.set(0.02, 0.004, 0.02);
    group.add(standAo);

    enableShadows(group, true, true);
    group.userData.cards = cardMeshes;
    return group;
  }

  // Organic 7-9 Lobe Extruded Splash Splat Geometry
  function createOrganicSplatGeometry(seed, lobeCount, radiusBase, thickness) {
    const rng = makeRng(seed);
    const lobes = lobeCount || 8;
    const pts = [];
    const samples = lobes * 4;
    for (let i = 0; i < samples; i++) {
      const t = (i / samples) * Math.PI * 2;
      const lobeWave = Math.cos(t * lobes + rng() * 0.6);
      const r = radiusBase * (0.68 + 0.34 * Math.max(-0.5, lobeWave) + (rng() - 0.5) * 0.16);
      pts.push(new THREE.Vector2(Math.cos(t) * r, Math.sin(t) * r));
    }
    const shape = new THREE.Shape();
    shape.moveTo(pts[0].x, pts[0].y);
    for (let i = 0; i < pts.length; i++) {
      const curr = pts[i];
      const next = pts[(i + 1) % pts.length];
      const midX = (curr.x + next.x) * 0.5;
      const midY = (curr.y + next.y) * 0.5;
      shape.quadraticCurveTo(curr.x, curr.y, midX, midY);
    }
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: thickness || 0.012,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.010,
      bevelSegments: 2,
      curveSegments: 6
    });
    geo.rotateX(-Math.PI * 0.5);
    return applyWorldBoxUVs(geo, 3.0);
  }

  // 16 Organic Asymmetric Kitchen Mess Splats
  function createKitchenMessNodes(mats) {
    const group = new THREE.Group();
    const nodes = [];
    const slotCoords = [
      { x: -0.95, y: 0.942, z: 0.82, type: 'SAUCE_SPLASH' },
      { x: -0.42, y: 0.942, z: 1.24, type: 'FLOUR_PUFF' },
      { x: 0.38, y: 0.942, z: 1.26, type: 'SOAP_FOAM' },
      { x: 0.98, y: 0.942, z: 0.78, type: 'RAINBOW_DUST' },
      { x: -1.42, y: 0.942, z: 1.05, type: 'SOAP_FOAM' },
      { x: 1.36, y: 0.942, z: 1.10, type: 'SAUCE_SPLASH' },
      { x: 0.02, y: 0.942, z: 0.58, type: 'FLOUR_PUFF' },
      { x: 0.66, y: 0.942, z: 0.60, type: 'RAINBOW_DUST' },
      { x: -1.65, y: 0.010, z: 2.34, type: 'SAUCE_SPLASH' },
      { x: -0.75, y: 0.010, z: 2.40, type: 'FLOUR_PUFF' },
      { x: 0.22, y: 0.010, z: 2.38, type: 'SOAP_FOAM' },
      { x: 1.15, y: 0.010, z: 2.34, type: 'RAINBOW_DUST' },
      { x: 1.88, y: 0.010, z: 2.28, type: 'SOAP_FOAM' },
      { x: -1.18, y: 0.942, z: 0.58, type: 'RAINBOW_DUST' },
      { x: 1.58, y: 0.942, z: 0.68, type: 'FLOUR_PUFF' },
      { x: -0.48, y: 0.942, z: 0.56, type: 'SAUCE_SPLASH' }
    ];

    const matByType = {
      SAUCE_SPLASH: 'mat_food_tomato',
      FLOUR_PUFF: 'mat_mess_flour_white',
      RAINBOW_DUST: 'mat_hair_rainbow_afro',
      SOAP_FOAM: 'mat_liquid_soap_bubble'
    };

    slotCoords.forEach(function (sc, idx) {
      const node = new THREE.Group();
      node.position.set(sc.x, sc.y, sc.z);
      const m = mats.get(matByType[sc.type]);

      const splatGeo = createOrganicSplatGeometry(900 + idx * 37, 7 + (idx % 3), 0.135, sc.type === 'SOAP_FOAM' ? 0.026 : 0.010);
      const center = new THREE.Mesh(splatGeo, m);
      center.rotation.y = idx * 1.1;
      node.add(center);

      if (sc.type === 'SOAP_FOAM') {
        [[-0.06, 0.045, 0.03, 0.055], [0.07, 0.038, -0.04, 0.045], [0.0, 0.065, 0.01, 0.062]].forEach(function (b) {
          const bub = new THREE.Mesh(new THREE.SphereGeometry(b[3], 16, 14), m);
          bub.position.set(b[0], b[1], b[2]);
          node.add(bub);
        });
      } else {
        [[-0.145, 0.09, 0.036], [0.155, -0.08, 0.030], [0.09, 0.13, 0.024]].forEach(function (d, di) {
          const dropGeo = createOrganicSplatGeometry(1200 + idx * 19 + di, 5, d[2], 0.006);
          const drop = new THREE.Mesh(dropGeo, m);
          drop.position.set(d[0], 0.001, d[1]);
          node.add(drop);
        });
      }

      node.visible = false;
      node.scale.setScalar(0.01);
      node.userData = { slotIndex: idx, messType: sc.type, active: false };
      group.add(node);
      nodes.push(node);
    });

    enableShadows(group, true, true);
    group.userData.nodes = nodes;
    return group;
  }

  // 12 Regular-Customer Flowers + 4-Tier Vine Arch Planter (with Rect SDF AO under wooden trough!)
  function createFlowerPlanterGroup(mats, aoMat, rectAoMat) {
    const group = new THREE.Group();
    const boxAo = rectAoMat || aoMat;

    const vasePts = [
      new THREE.Vector2(0.006, 0.00),
      new THREE.Vector2(0.18, 0.00),
      new THREE.Vector2(0.26, 0.18),
      new THREE.Vector2(0.19, 0.34),
      new THREE.Vector2(0.24, 0.42),
      new THREE.Vector2(0.21, 0.43),
      new THREE.Vector2(0.16, 0.33),
      new THREE.Vector2(0.006, 0.10)
    ];
    const vase = new THREE.Mesh(new THREE.LatheGeometry(vasePts, 28), mats.get('mat_ceramic_terracotta_vase'));
    vase.position.x = -0.22;
    group.add(vase);

    const vaseAo = createContactAODisc(aoMat, 0.26, 0.26, 0.004);
    vaseAo.position.x = -0.22;
    group.add(vaseAo);

    const box = new THREE.Mesh(
      createPlankBox(0.88, 0.24, 0.38, 0.04, 0.016, 0.7, 1.4, 0.31, 0.18, 'x', false),
      mats.get('mat_wood_crate_slat_b')
    );
    box.position.set(0.22, 0.12, 0);
    group.add(box);

    const boxContactAo = createContactAODisc(boxAo, 0.54, 0.25, 0.004);
    boxContactAo.position.x = 0.22;
    group.add(boxContactAo);

    const soilBed = new THREE.Mesh(
      createBevelBox(0.80, 0.05, 0.30, 0.02, 0.008),
      mats.get('mat_fabric_burlap_liner')
    );
    soilBed.position.set(0.22, 0.225, 0);
    group.add(soilBed);

    const flowerMatCycle = ['mat_flower_red', 'mat_flower_yellow', 'mat_flower_pink', 'mat_flower_blue'];
    const flowerSlots = [];

    for (let i = 0; i < 12; i++) {
      const fGroup = new THREE.Group();
      const row = Math.floor(i / 4);
      const col = i % 4;
      const fx = -0.10 + col * 0.21 + (row % 2) * 0.05;
      const fz = (row - 1) * 0.09;
      const height = 0.36 + (i % 3) * 0.10 + row * 0.06;

      fGroup.position.set(fx, 0.24, fz);
      fGroup.rotation.z = (1.5 - col) * 0.12;

      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, height, 14), mats.get('mat_foliage_green'));
      stem.position.y = height * 0.5;
      fGroup.add(stem);

      [-1, 1].forEach(function (dir) {
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), mats.get('mat_foliage_green'));
        leaf.scale.set(1.6, 0.28, 0.65);
        leaf.position.set(dir * 0.04, height * 0.45, 0);
        leaf.rotation.z = dir * 0.35;
        fGroup.add(leaf);
      });

      const head = new THREE.Group();
      head.position.y = height;
      const pMat = mats.get(flowerMatCycle[i % 4]);
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2;
        const petal = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 14), pMat);
        petal.scale.set(1.2, 0.42, 0.85);
        petal.position.set(Math.cos(a) * 0.062, 0, Math.sin(a) * 0.062);
        petal.rotation.y = -a;
        head.add(petal);
      }
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.040, 16, 14), mats.get('mat_food_cheese'));
      head.add(core);
      fGroup.add(head);

      fGroup.visible = false;
      fGroup.scale.setScalar(0.01);
      group.add(fGroup);
      flowerSlots.push(fGroup);
    }

    const archTiers = [];
    for (let t = 0; t < 4; t++) {
      const tierGroup = new THREE.Group();
      const arc = new THREE.Mesh(
        new THREE.TorusGeometry(0.35 + t * 0.12, 0.026, 14, 26, Math.PI * 0.85),
        mats.get('mat_foliage_green')
      );
      arc.position.set(0.14, 0.42 + t * 0.08, -0.08);
      tierGroup.add(arc);
      for (let b = 0; b < 3; b++) {
        const bud = new THREE.Mesh(new THREE.SphereGeometry(0.048, 16, 14), mats.get(flowerMatCycle[(t + b) % 4]));
        const ang = 0.35 + b * 0.95;
        bud.position.set(0.14 + Math.cos(ang) * (0.35 + t * 0.12), 0.42 + t * 0.08 + Math.sin(ang) * (0.35 + t * 0.12), -0.06);
        tierGroup.add(bud);
      }
      tierGroup.visible = false;
      group.add(tierGroup);
      archTiers.push(tierGroup);
    }

    enableShadows(group, true, true);
    group.userData.flowerSlots = flowerSlots;
    group.userData.archTiers = archTiers;
    return group;
  }

  // -------------------------------------------------------------------------
  // 7. Golden Grand Easel & 3 Sculpted 3D Relief Finale Paintings
  // -------------------------------------------------------------------------
  function createGrandEaselGroup(mats, aoMat) {
    const group = new THREE.Group();

    [-0.85, 0.85].forEach(function (lx) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.3, 22), mats.get('mat_wood_dark_timber'));
      leg.position.set(lx, 1.55, 0);
      leg.rotation.z = lx * -0.10;
      group.add(leg);
    });
    const backLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.2, 22), mats.get('mat_wood_dark_timber'));
    backLeg.position.set(0, 1.5, -0.55);
    backLeg.rotation.x = 0.22;
    group.add(backLeg);

    const outerFrame = new THREE.Mesh(createBevelBox(2.90, 2.15, 0.18, 0.12, 0.045), mats.get('mat_metal_royal_gold'));
    outerFrame.position.set(0, 1.85, 0.08);
    group.add(outerFrame);

    const canvasBacking = new THREE.Mesh(createBevelBox(2.52, 1.78, 0.12, 0.05, 0.015), mats.get('mat_fabric_chef_linen'));
    canvasBacking.position.set(0, 1.85, 0.14);
    group.add(canvasBacking);

    const reliefRoot = new THREE.Group();
    reliefRoot.position.set(0, 1.85, 0.22);
    group.add(reliefRoot);

    const reliefs = {
      FINALE_ROYAL_FLOWER_BANQUET: buildFinaleRelief(mats, false, false),
      FINALE_AFRO_BOOM_PARTY: buildFinaleRelief(mats, true, false),
      FINALE_LEGENDARY_FESTIVAL: buildFinaleRelief(mats, true, true)
    };
    Object.keys(reliefs).forEach(function (k) {
      reliefs[k].visible = false;
      reliefRoot.add(reliefs[k]);
    });

    group.add(createContactAODisc(aoMat, 1.35, 0.85, 0.006));
    enableShadows(group, true, true);
    group.userData.reliefs = reliefs;
    return group;
  }

  function buildFinaleRelief(mats, isAfro, hasFlowersAndAfro) {
    const g = new THREE.Group();

    const bgMat = isAfro ? mats.get('mat_liquid_soup_prism') : mats.get('mat_fabric_royal_carpet');
    const bgPlate = new THREE.Mesh(createBevelBox(2.42, 1.68, 0.04, 0.04, 0.01), bgMat);
    g.add(bgPlate);

    const kingBust = new THREE.Group();
    kingBust.position.set(0, -0.08, 0.08);
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.32, 24, 20), mats.get('mat_fur_lion_gold'));
    torso.position.y = -0.32;
    kingBust.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 26, 22), mats.get('mat_fur_lion_gold'));
    head.position.y = 0.08;
    kingBust.add(head);

    [-0.10, 0.10].forEach(function (ex) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.036, 16, 14), mats.get('mat_eye_dark'));
      eye.position.set(ex, 0.12, 0.25);
      kingBust.add(eye);
    });

    if (isAfro) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const puff = new THREE.Mesh(new THREE.SphereGeometry(0.19, 22, 18), mats.get('mat_hair_rainbow_afro'));
        puff.position.set(Math.cos(a) * 0.34, 0.16 + Math.sin(a) * 0.28, 0.02);
        kingBust.add(puff);
      }
      const topPuff = new THREE.Mesh(new THREE.SphereGeometry(0.24, 22, 18), mats.get('mat_hair_rainbow_afro'));
      topPuff.position.set(0, 0.36, 0.05);
      kingBust.add(topPuff);
    } else {
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const mane = new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 16), mats.get('mat_mane_lion_rich'));
        mane.position.set(Math.cos(a) * 0.27, 0.08 + Math.sin(a) * 0.26, -0.02);
        kingBust.add(mane);
      }
    }

    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.11, 0.11, 24), mats.get('mat_metal_royal_gold'));
    crown.position.set(0, isAfro ? 0.58 : 0.38, 0.06);
    kingBust.add(crown);

    if (hasFlowersAndAfro || !isAfro) {
      const fMats = ['mat_flower_red', 'mat_flower_yellow', 'mat_flower_pink', 'mat_flower_blue'];
      for (let f = 0; f < 8; f++) {
        const a = (f / 8) * Math.PI * 2;
        const bl = new THREE.Mesh(new THREE.SphereGeometry(0.085, 18, 14), mats.get(fMats[f % 4]));
        bl.position.set(Math.cos(a) * 0.96, Math.sin(a) * 0.62, 0.07);
        g.add(bl);
      }
    }

    const friendSpecs = [
      [-0.76, 0.26, 'mat_fur_bear'],
      [0.76, 0.26, 'mat_fur_rabbit'],
      [-0.82, -0.32, 'mat_skin_frog'],
      [0.82, -0.32, 'mat_skin_pig']
    ];
    friendSpecs.forEach(function (fs, idx) {
      const pal = new THREE.Mesh(new THREE.SphereGeometry(isAfro && idx === 1 ? 0.24 : 0.18, 22, 18), mats.get(fs[2]));
      pal.position.set(fs[0], fs[1], 0.08);
      g.add(pal);
      if (isAfro) {
        const spark = new THREE.Mesh(
          new THREE.SphereGeometry(0.09, 18, 14),
          mats.get(idx === 0 ? 'mat_vfx_star_flame' : 'mat_liquid_soap_bubble')
        );
        spark.position.set(fs[0] * 0.72, fs[1] + 0.22, 0.14);
        g.add(spark);
      }
    });

    g.add(kingBust);
    return g;
  }

  // -------------------------------------------------------------------------
  // 8. Environment Helpers: Terrain, Broadleaf Trunks + Curved Limbs,
  //    Multi-Layer Leafy Canopy & Woodland Shrubs, Grass, Leaves, Hills
  // -------------------------------------------------------------------------
  function terrainHeightAt(x, z) {
    const r = Math.hypot(x, z);
    if (r <= 6.0) return -0.02;
    const t = Math.min(1.0, (r - 6.0) / 22.0);
    const smooth = t * t * (3 - 2 * t);
    const pathCorridor = z < -4.0 ? Math.exp(-Math.pow((x - 0.35) / 2.6, 2)) * 0.45 : 0;
    const undulation =
      0.52 * Math.sin(x * 0.21 + 0.4) * Math.cos(z * 0.19 - 0.3) +
      0.34 * Math.sin(x * 0.43 - z * 0.31 + 1.2) +
      0.65;
    return -0.02 + smooth * Math.max(0.18, (0.25 + undulation * 0.85) - pathCorridor);
  }

  // Helper: Build a smooth tapered curved limb from CatmullRomCurve3 (zero prism facets, continuous bark flow!)
  function createTaperedCurvedBranchGeometry(points, tubularSegs, radialSegs, rStart, rEnd) {
    const curve = new THREE.CatmullRomCurve3(points);
    const tSegs = tubularSegs || 14;
    const rSegs = radialSegs || 14;
    const geo = new THREE.TubeGeometry(curve, tSegs, 1.0, rSegs, false);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    const ringStride = rSegs + 1;
    const centerPt = new THREE.Vector3();

    for (let i = 0; i < pos.count; i++) {
      const segIdx = Math.min(tSegs, Math.floor(i / ringStride));
      const u = segIdx / tSegs;
      curve.getPointAt(u, centerPt);
      // Slight branch-collar swell near u=0, then natural smooth taper to tip
      const collar = u < 0.14 ? (1.0 + (1.0 - u / 0.14) * 0.10) : 1.0;
      const rad = (rStart * (1.0 - u) + rEnd * u) * collar;
      pos.setXYZ(
        i,
        centerPt.x + (pos.getX(i) - centerPt.x) * rad,
        centerPt.y + (pos.getY(i) - centerPt.y) * rad,
        centerPt.z + (pos.getZ(i) - centerPt.z) * rad
      );
      if (uv) {
        // Note: TubeGeometry maps uv.x along length and uv.y around circumference;
        // swap so bark plates run longitudinally along the branch!
        const uAlong = uv.getX(i);
        const vAround = uv.getY(i);
        uv.setXY(i, vAround * 0.65, uAlong * 0.95);
      }
    }
    weldSeamNormals(geo);
    geo.userData.preserveNormals = true;
    return geo;
  }

  // Natural Broadleaf Woodland Tree Trunk + 3..4 Curved Primary Limbs + 2..3 Secondary Branches + Baked Vertex AO
  function createOrganicTreeTrunkGeometry(variantSeed) {
    const v = ((variantSeed - 1) % 3) + 1; // 1, 2, 3
    const phase = v * 2.15;
    const trunkH = v === 1 ? 1.74 : (v === 2 ? 1.80 : 1.68);
    const rootLobes = v === 2 ? 5 : 4;

    function trunkCenterAt(y) {
      return {
        x: Math.sin(y * 1.08 + phase) * 0.082 - Math.sin(phase) * 0.082,
        z: Math.cos(y * 0.92 + phase * 0.7) * 0.062 - Math.cos(phase * 0.7) * 0.062
      };
    }

    // Sturdy broadleaf trunk (24 radial x 16 height segments — completely smooth silhouette, zero reverse-cone spear!)
    const trunkGeo = new THREE.CylinderGeometry(1.0, 1.0, trunkH, 24, 16, false);
    trunkGeo.translate(0, trunkH * 0.5, 0);
    const pos = trunkGeo.attributes.position;

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const radialLen = Math.hypot(vx, vz);
      const ang = Math.atan2(vz, vx);

      // Base radius profile: sturdy 0.26m waist -> 0.22m upper trunk -> gentle 1.08x crotch swell -> domed fork top
      let baseR;
      if (vy < 0.42) {
        const t = vy / 0.42;
        const s = t * t * (3 - 2 * t);
        baseR = 0.345 * (1 - s) + 0.262 * s;
      } else if (vy < trunkH - 0.22) {
        const t = (vy - 0.42) / Math.max(0.1, (trunkH - 0.64));
        baseR = 0.262 * (1 - t) + 0.220 * t;
      } else if (vy < trunkH - 0.045) {
        // Crotch collar swell (1.08x) where primary limbs emerge
        const t = (vy - (trunkH - 0.22)) / 0.175;
        baseR = 0.220 * (1.0 + Math.sin(t * Math.PI * 0.65) * 0.085);
      } else {
        // Rounded fork dome cap concealed inside branch junction
        const t = Math.min(1, (vy - (trunkH - 0.045)) / 0.045);
        baseR = 0.236 * Math.sqrt(Math.max(0.02, 1.0 - t * t));
      }

      // Gentle 4..5-direction root flare at ground level (max flare <= 1.21x, never spiky!)
      let flare = 1.0;
      if (vy < 0.40) {
        const rt = 1.0 - vy / 0.40;
        flare = 1.0 + rt * rt * (0.09 + 0.11 * Math.cos(ang * rootLobes + phase));
      }
      // Subtle organic oval trunk cross-section
      const oval = 1.0 + 0.055 * Math.cos(ang * 2 + vy * 1.3 + phase);
      const rScale = baseR * flare * oval;

      const c = trunkCenterAt(vy);
      if (radialLen > 1e-5) {
        pos.setXYZ(i, c.x + (vx / radialLen) * rScale, vy, c.z + (vz / radialLen) * rScale);
      } else {
        pos.setXYZ(i, c.x, vy, c.z);
      }
    }
    weldSeamNormals(trunkGeo);
    trunkGeo.userData.preserveNormals = true;

    const parts = [trunkGeo];

    // 3 distinct tree limb architectures whose tips terminate deep inside the 7 canopy leaf boughs!
    const primaryLimbConfigs = v === 1
      ? [
        { y0: 1.58, az: 0.28, spread: 0.76, hEnd: 2.18, r0: 0.146, r1: 0.056, bow: 0.12 },
        { y0: 1.62, az: 1.88, spread: 0.72, hEnd: 2.24, r0: 0.140, r1: 0.054, bow: -0.10 },
        { y0: 1.64, az: 3.48, spread: 0.74, hEnd: 2.20, r0: 0.142, r1: 0.055, bow: 0.11 },
        { y0: 1.68, az: 4.92, spread: 0.62, hEnd: 2.44, r0: 0.130, r1: 0.052, bow: -0.08 }
      ]
      : v === 2
        ? [
          { y0: 1.64, az: 0.62, spread: 0.80, hEnd: 2.22, r0: 0.150, r1: 0.056, bow: -0.12 },
          { y0: 1.68, az: 2.72, spread: 0.78, hEnd: 2.28, r0: 0.146, r1: 0.055, bow: 0.14 },
          { y0: 1.72, az: 4.68, spread: 0.70, hEnd: 2.42, r0: 0.138, r1: 0.054, bow: -0.09 }
        ]
        : [
          { y0: 1.52, az: 0.95, spread: 0.78, hEnd: 2.14, r0: 0.144, r1: 0.055, bow: 0.13 },
          { y0: 1.56, az: 2.42, spread: 0.68, hEnd: 2.30, r0: 0.136, r1: 0.052, bow: -0.11 },
          { y0: 1.58, az: 3.96, spread: 0.76, hEnd: 2.18, r0: 0.142, r1: 0.055, bow: 0.10 },
          { y0: 1.62, az: 5.45, spread: 0.64, hEnd: 2.46, r0: 0.128, r1: 0.050, bow: -0.09 }
        ];

    primaryLimbConfigs.forEach(function (lc, idx) {
      const c0 = trunkCenterAt(lc.y0);
      const dx = Math.cos(lc.az);
      const dz = Math.sin(lc.az);
      const px = -dz * lc.bow;
      const pz = dx * lc.bow;

      const p0 = new THREE.Vector3(c0.x + dx * 0.04, lc.y0 - 0.03, c0.z + dz * 0.04);
      const p1 = new THREE.Vector3(c0.x + dx * (lc.spread * 0.34) + px * 0.5, lc.y0 + (lc.hEnd - lc.y0) * 0.32, c0.z + dz * (lc.spread * 0.34) + pz * 0.5);
      const p2 = new THREE.Vector3(c0.x + dx * (lc.spread * 0.72) + px, lc.y0 + (lc.hEnd - lc.y0) * 0.68, c0.z + dz * (lc.spread * 0.72) + pz);
      const p3 = new THREE.Vector3(c0.x + dx * lc.spread + px * 0.7, lc.hEnd, c0.z + dz * lc.spread + pz * 0.7);

      parts.push(createTaperedCurvedBranchGeometry([p0, p1, p2, p3], 14, 14, lc.r0, lc.r1));

      // Secondary sub-branch forking off the first 2..3 primary limbs into upper/outer leaf clusters
      if (idx < 3) {
        const subAz = lc.az + (idx % 2 === 0 ? 0.58 : -0.55);
        const sdx = Math.cos(subAz);
        const sdz = Math.sin(subAz);
        const sp0 = p1.clone().lerp(p2, 0.35);
        const sp1 = new THREE.Vector3(sp0.x + sdx * 0.22, sp0.y + 0.20, sp0.z + sdz * 0.22);
        const sp2 = new THREE.Vector3(sp0.x + sdx * 0.44, sp0.y + 0.46, sp0.z + sdz * 0.44);
        parts.push(createTaperedCurvedBranchGeometry([sp0, sp1, sp2], 10, 10, 0.076, 0.032));
      }
    });

    const merged = mergeBufferGeometriesSimple(parts);

    // Bake Vertex Color AO: damp mossy root grounding (y < 0.35m) + branch crotch underside + deep canopy occlusion (y > 1.85m)
    const mPos = merged.attributes.position;
    const mNorm = merged.attributes.normal;
    const mCol = merged.attributes.color;
    for (let i = 0; i < mPos.count; i++) {
      const y = mPos.getY(i);
      const ny = mNorm.getY(i);
      let rMul = 1.0;
      let gMul = 1.0;
      let bMul = 1.0;

      if (y < 0.36) {
        const t = Math.max(0, y / 0.36);
        const rootAo = 0.62 + 0.38 * (t * t * (3 - 2 * t));
        rMul *= rootAo * 0.96;
        gMul *= rootAo * 1.01;
        bMul *= rootAo * 0.93;
      }
      if (y > 1.38 && ny < -0.05) {
        // Underside of branch forks shaded from sky
        const underAo = 1.0 - Math.min(0.26, (-ny - 0.05) * 0.30);
        rMul *= underAo;
        gMul *= underAo;
        bMul *= underAo;
      }
      if (y > 1.76) {
        // Limb tips disappearing into deep dark leaf foliage shadow
        const canT = Math.min(1.0, (y - 1.76) / 0.56);
        const canAo = 1.0 - canT * 0.40;
        rMul *= canAo * 0.97;
        gMul *= canAo;
        bMul *= canAo * 0.98;
      }

      mCol.setXYZ(i, rMul, gMul, bMul);
    }
    mCol.needsUpdate = true;
    return merged;
  }

  // Sculpted Multi-Lobe Tree Canopy Leaf Bough Geometry with Baked Bottom-to-Crown Vertex Shading
  function createTreeCanopyClusterGeometry() {
    const subBoughs = [
      { ox: 0.00, oy: 0.00, oz: 0.00, rx: 0.84, ry: 0.68, rz: 0.80, ph: 0.4 },
      { ox: -0.34, oy: -0.08, oz: 0.22, rx: 0.56, ry: 0.48, rz: 0.54, ph: 1.9 },
      { ox: 0.36, oy: -0.05, oz: -0.18, rx: 0.54, ry: 0.46, rz: 0.52, ph: 3.3 },
      { ox: 0.05, oy: 0.24, oz: 0.14, rx: 0.52, ry: 0.44, rz: 0.50, ph: 4.7 }
    ];

    const parts = subBoughs.map(function (sb) {
      const g = new THREE.SphereGeometry(1.0, 18, 14);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        const y = p.getY(i);
        const z = p.getZ(i);
        const lobe =
          1.0 +
          0.14 * Math.sin(x * 4.2 + sb.ph) * Math.cos(z * 4.0 - sb.ph * 0.6) +
          0.09 * Math.cos(y * 5.2 + x * 3.1) +
          0.06 * Math.sin(z * 6.4 - y * 4.3);
        p.setXYZ(
          i,
          sb.ox + x * sb.rx * lobe,
          sb.oy + y * sb.ry * lobe,
          sb.oz + z * sb.rz * lobe
        );
      }
      g.computeVertexNormals();
      g.userData.preserveNormals = true;
      return g;
    });

    const merged = mergeBufferGeometriesSimple(parts);
    const mPos = merged.attributes.position;
    const mNorm = merged.attributes.normal;
    const mCol = merged.attributes.color;
    for (let i = 0; i < mPos.count; i++) {
      const y = mPos.getY(i);
      const ny = mNorm.getY(i);
      // Deep cool leaf shadow underneath (0.64) -> bright warm sun-kissed crown top (1.12)
      const hNorm = Math.max(0, Math.min(1, (y + 0.62) / 1.35));
      const nLift = Math.max(0, ny) * 0.16 - Math.max(0, -ny) * 0.16;
      const shade = Math.max(0.58, Math.min(1.14, 0.66 + hNorm * 0.36 + nLift));
      mCol.setXYZ(
        i,
        shade * (0.94 + hNorm * 0.10),
        shade * 1.00,
        shade * (1.03 - hNorm * 0.10)
      );
    }
    mCol.needsUpdate = true;
    return merged;
  }

  // Helper: Sculpted Curved 3D Pointed Leaf-Tuft Blade for Woodland Shrub Silhouettes
  function createCurvedLeafBladeGeometry(len, wid, archAmt) {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.quadraticCurveTo(len * 0.38, wid, len, 0);
    shape.quadraticCurveTo(len * 0.38, -wid, 0, 0);

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.012,
      bevelEnabled: true,
      bevelThickness: 0.003,
      bevelSize: 0.003,
      bevelSegments: 1,
      curveSegments: 6
    });
    geo.translate(0, 0, -0.006);
    // Lay blade horizontally along +X (width along Z, thickness along Y) and arch tip gently downward
    geo.rotateX(-Math.PI * 0.5);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const u = Math.max(0, x / Math.max(0.01, len));
      const cup = Math.abs(z) * 0.18;
      const droop = -u * u * (archAmt || 0.045) + Math.sin(u * Math.PI) * 0.018;
      pos.setY(i, pos.getY(i) + droop + cup);
    }
    applyWorldBoxUVs(geo, 3.2);
    geo.computeVertexNormals();
    geo.userData.preserveNormals = true;
    return geo;
  }

  // Multi-Layered Woodland Shrub Geometry (5 asymmetric overlapping leaf mounds + 16 protruding 3D leaf blades + 3-tier vertex colors!)
  function createLayeredWoodlandShrubGeometry(variantSeed) {
    const rng = makeRng(4100 + variantSeed * 197);
    const parts = [];

    const moundSpecs = variantSeed === 1
      ? [
        { ox: -0.28, oy: 0.28, oz: 0.16, rx: 0.48, ry: 0.34, rz: 0.44 },
        { ox: 0.30, oy: 0.26, oz: 0.12, rx: 0.45, ry: 0.32, rz: 0.42 },
        { ox: -0.06, oy: 0.27, oz: -0.28, rx: 0.46, ry: 0.33, rz: 0.42 },
        { ox: 0.24, oy: 0.30, oz: -0.20, rx: 0.38, ry: 0.30, rz: 0.36 },
        { ox: -0.05, oy: 0.50, oz: 0.02, rx: 0.44, ry: 0.36, rz: 0.40 }
      ]
      : [
        { ox: -0.32, oy: 0.26, oz: -0.08, rx: 0.46, ry: 0.32, rz: 0.44 },
        { ox: 0.26, oy: 0.28, oz: 0.20, rx: 0.48, ry: 0.34, rz: 0.42 },
        { ox: 0.18, oy: 0.25, oz: -0.26, rx: 0.42, ry: 0.30, rz: 0.40 },
        { ox: -0.14, oy: 0.46, oz: 0.14, rx: 0.42, ry: 0.35, rz: 0.38 },
        { ox: 0.16, oy: 0.52, oz: -0.04, rx: 0.36, ry: 0.32, rz: 0.35 }
      ];

    moundSpecs.forEach(function (ms, mIdx) {
      const mGeo = new THREE.SphereGeometry(1.0, 18, 14);
      const p = mGeo.attributes.position;
      const ph = mIdx * 1.7 + variantSeed;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        const y = p.getY(i);
        const z = p.getZ(i);
        const sculpt =
          1.0 +
          0.16 * Math.sin(x * 4.5 + ph) * Math.cos(z * 4.3 - ph * 0.7) +
          0.10 * Math.cos(y * 5.6 + z * 3.4);
        p.setXYZ(
          i,
          ms.ox + x * ms.rx * sculpt,
          Math.max(0.01, ms.oy + y * ms.ry * sculpt),
          ms.oz + z * ms.rz * sculpt
        );
      }
      mGeo.computeVertexNormals();
      mGeo.userData.preserveNormals = true;
      ensureVertexColors(mGeo, 0.86, 0.92, 0.82);

      // Bake deep interior/skirt shadow -> sunlit upper mound gradient
      const c = mGeo.attributes.color;
      const n = mGeo.attributes.normal;
      for (let i = 0; i < p.count; i++) {
        const wy = p.getY(i);
        const wr = Math.hypot(p.getX(i), p.getZ(i));
        const ny = n.getY(i);
        const hT = Math.max(0, Math.min(1, (wy - 0.06) / 0.72));
        const coreOcclusion = wr < 0.28 && wy < 0.38 ? 0.76 : 1.0;
        if (hT < 0.42 || ny < -0.15) {
          const u = Math.min(1, hT / 0.42);
          c.setXYZ(
            i,
            (0.42 * (1 - u) + 0.84 * u) * coreOcclusion,
            (0.52 * (1 - u) + 0.90 * u) * coreOcclusion,
            (0.50 * (1 - u) + 0.82 * u) * coreOcclusion
          );
        } else {
          const u = (hT - 0.42) / 0.58;
          const sunLift = Math.max(0, ny) * 0.14;
          c.setXYZ(
            i,
            0.84 + (0.26 + sunLift) * u,
            0.90 + (0.24 + sunLift) * u,
            0.82 + 0.03 * u
          );
        }
      }
      parts.push(mGeo);
    });

    // 16 Protruding 3D Pointed Leaf-Tuft Blades breaking the outer & upper silhouette!
    const bladeCount = 16;
    for (let b = 0; b < bladeCount; b++) {
      const isCrownBlade = b >= 11;
      const len = 0.18 + rng() * 0.065;
      const wid = 0.052 + rng() * 0.018; // half-width -> full width 0.104..0.14m
      const bladeGeo = createCurvedLeafBladeGeometry(len, wid, 0.042);

      const az = (b / (isCrownBlade ? 5 : 11)) * Math.PI * 2 + (rng() - 0.5) * 0.34 + variantSeed * 0.8;
      const pitchUp = isCrownBlade ? (0.52 + rng() * 0.32) : (0.14 + rng() * 0.34);
      const roll = (rng() - 0.5) * 0.36;
      const anchorR = isCrownBlade ? (0.14 + rng() * 0.16) : (0.48 + rng() * 0.14);
      const anchorY = isCrownBlade ? (0.58 + rng() * 0.14) : (0.20 + (b % 3) * 0.11 + rng() * 0.08);

      bladeGeo.rotateX(roll);
      bladeGeo.rotateZ(pitchUp);
      bladeGeo.rotateY(-az);
      bladeGeo.translate(Math.cos(az) * anchorR, anchorY, Math.sin(az) * anchorR);

      // Fresh sun-warmed young-leaf tint on protruding blades (darker at base stem, bright yellow-green at tip!)
      ensureVertexColors(bladeGeo, 1.12, 1.16, 0.85);
      const bp = bladeGeo.attributes.position;
      const bc = bladeGeo.attributes.color;
      for (let i = 0; i < bp.count; i++) {
        const dCenter = Math.hypot(bp.getX(i), bp.getZ(i));
        const tipT = Math.max(0, Math.min(1, (dCenter - anchorR + 0.04) / len));
        bc.setXYZ(
          i,
          0.74 + 0.42 * tipT,
          0.84 + 0.34 * tipT,
          0.72 + 0.14 * tipT
        );
      }
      parts.push(bladeGeo);
    }

    return mergeBufferGeometriesSimple(parts);
  }

  // 4-Blade Curved Tapered Grass Tuft Clump Geometry
  function createGrassTuftGeometry() {
    const blades = [];
    for (let b = 0; b < 4; b++) {
      const h = 0.19 + (b % 2) * 0.055;
      const blade = new THREE.ConeGeometry(0.032, h, 5, 4);
      blade.translate(0, h * 0.5, 0);
      const pos = blade.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        const bend = (y / h) * (y / h) * 0.065;
        pos.setXYZ(i, pos.getX(i) * 0.55 + bend, y, pos.getZ(i));
      }
      blade.rotateZ(-0.22 - (b % 2) * 0.12);
      blade.rotateY((b / 4) * Math.PI * 2 + 0.4);
      blade.translate(Math.cos(b * 1.6) * 0.025, 0, Math.sin(b * 1.6) * 0.025);
      blade.computeVertexNormals();
      blade.userData.preserveNormals = true;
      blades.push(blade);
    }
    return mergeBufferGeometriesSimple(blades);
  }

  // Stemmed 5-Petal Wildflower Geometry
  function createStemmedWildflowerGeometry() {
    const parts = [];
    const stemCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.015, 0.12, 0.01),
      new THREE.Vector3(0.035, 0.23, 0.015)
    ]);
    const stemGeo = new THREE.TubeGeometry(stemCurve, 6, 0.008, 6, false);
    parts.push(stemGeo);

    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * Math.PI * 2;
      const petal = new THREE.SphereGeometry(0.030, 8, 6);
      petal.scale(1.25, 0.35, 0.80);
      petal.rotateY(-a);
      petal.translate(0.035 + Math.cos(a) * 0.034, 0.232, 0.015 + Math.sin(a) * 0.034);
      parts.push(petal);
    }
    const center = new THREE.SphereGeometry(0.020, 8, 6);
    center.translate(0.035, 0.236, 0.015);
    parts.push(center);
    return mergeBufferGeometriesSimple(parts);
  }

  // Curled Fallen Forest Leaf Geometry
  function createFallenLeafGeometry() {
    const shape = new THREE.Shape();
    shape.moveTo(-0.065, 0);
    shape.quadraticCurveTo(-0.015, 0.038, 0.065, 0);
    shape.quadraticCurveTo(-0.015, -0.038, -0.065, 0);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.005,
      bevelEnabled: true,
      bevelThickness: 0.002,
      bevelSize: 0.002,
      bevelSegments: 1,
      curveSegments: 6
    });
    geo.center();
    geo.rotateX(-Math.PI * 0.5);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const curl = (x * x) * 2.2 + Math.abs(z) * 0.18;
      pos.setY(i, pos.getY(i) + curl);
    }
    return applyWorldBoxUVs(geo, 6.0);
  }

  // Subdivided Organic Courtyard Stone Pad Geometry (18 radial rings x 72 angular segments so under-roof sky occlusion bakes smoothly!)
  function createSubdividedCourtyardPadGeometry() {
    const radialRings = 18;
    const angSegs = 72;
    const maxR = 5.52;
    const positions = [];
    const uvs = [];
    const colors = [];
    const indices = [];

    function smoothstep(edge0, edge1, val) {
      const t = Math.max(0, Math.min(1, (val - edge0) / Math.max(1e-5, edge1 - edge0)));
      return t * t * (3 - 2 * t);
    }

    function evalCourtyardVertex(rBase, ang, yBase) {
      let x = Math.cos(ang) * rBase;
      let z = Math.sin(ang) * rBase;
      let y = yBase;
      if (rBase > 2.2) {
        const wobble =
          0.20 * Math.sin(ang * 5 + 0.7) +
          0.11 * Math.cos(ang * 9 - 1.2) +
          0.06 * Math.sin(ang * 13 + 2.1);
        const scaleR = (rBase + wobble * (rBase / maxR)) / Math.max(0.001, rBase);
        x *= scaleR;
        z *= scaleR;
        if (rBase > 5.20 && yBase > -0.02) {
          y = -0.024 * ((rBase - 5.20) / (maxR - 5.20));
        }
      }

      // Under-canopy Sky Occlusion (|x| < 2.65, z in [-1.60, +1.05], 0.70m feathered transition -> cool shaded [0.66, 0.67, 0.70])
      const dxOut = Math.max(0, Math.abs(x) - 2.65);
      const dzOut = z < -1.60 ? (-1.60 - z) : (z > 1.05 ? (z - 1.05) : 0);
      const outDist = Math.hypot(dxOut, dzOut);
      const sunOpen = smoothstep(0.0, 0.70, outDist);

      // Subtle localized wear under counter & crates
      const wearDist = Math.hypot(x * 0.68, z - 0.55);
      const wear = wearDist < 2.8 ? (0.90 + 0.10 * (wearDist / 2.8)) : 1.0;

      const cr = (0.66 * (1 - sunOpen) + 1.00 * sunOpen) * wear;
      const cg = (0.67 * (1 - sunOpen) + 1.00 * sunOpen) * wear;
      const cb = (0.70 * (1 - sunOpen) + 1.00 * sunOpen) * wear;

      positions.push(x, y, z);
      uvs.push(x / 3.4 + 0.5, z / 3.4 + 0.5);
      colors.push(cr, cg, cb);
    }

    // Center vertex (index 0)
    evalCourtyardVertex(0, 0, 0.0);

    // 18 concentric top rings + 1 outer skirt bottom ring (index 19) at y = -0.085m
    const ringStride = angSegs + 1;
    for (let ri = 1; ri <= radialRings + 1; ri++) {
      const isSkirt = ri === radialRings + 1;
      const rVal = isSkirt ? (maxR + 0.14) : ((ri / radialRings) * maxR);
      const yVal = isSkirt ? -0.085 : 0.0;
      for (let ai = 0; ai <= angSegs; ai++) {
        const ang = (ai / angSegs) * Math.PI * 2;
        evalCourtyardVertex(rVal, ang, yVal);
      }
    }

    // Note on winding: (cos(a), 0, sin(a)) sweeps clockwise from +Y view as `a` increases,
    // so (0, b, a) and (a, c, b) give upward +Y normals!
    for (let ai = 0; ai < angSegs; ai++) {
      const v1 = 1 + ai;
      const v2 = 1 + ai + 1;
      indices.push(0, v2, v1);
    }

    for (let ri = 1; ri <= radialRings; ri++) {
      const rowA = 1 + (ri - 1) * ringStride;
      const rowB = 1 + ri * ringStride;
      for (let ai = 0; ai < angSegs; ai++) {
        const a0 = rowA + ai;
        const a1 = rowA + ai + 1;
        const b0 = rowB + ai;
        const b1 = rowB + ai + 1;
        indices.push(a0, a1, b0);
        indices.push(a1, b1, b0);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setIndex(indices);
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }

  // Distant Mountain/Hill Ring Mesh with Vertex Colors for Atmospheric Perspective
  function createDistantHillRingMesh(radius, minH, maxH, seed, mat) {
    const segsR = 96;
    const segsY = 8;
    const geo = new THREE.CylinderGeometry(radius, radius + 3.5, 1.0, segsR, segsY, true);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const yNorm = pos.getY(i) + 0.5;
      const z = pos.getZ(i);
      const ang = Math.atan2(z, x);

      const ridge =
        0.50 +
        0.26 * Math.sin(ang * 5 + seed) +
        0.15 * Math.cos(ang * 9 - seed * 1.4) +
        0.09 * Math.sin(ang * 15 + seed * 0.7);
      const h = minH + ridge * (maxH - minH);
      const backWeight = z < 4.0 ? 1.0 : Math.max(0.25, 1.0 - (z - 4.0) / (radius * 0.9));
      const finalY = -0.6 + yNorm * h * backWeight;
      pos.setY(i, finalY);

      const cShade = 0.64 + yNorm * 0.36;
      colors[i * 3] = cShade;
      colors[i * 3 + 1] = cShade * 1.02;
      colors[i * 3 + 2] = cShade * 1.05;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    return mesh;
  }

  // -------------------------------------------------------------------------
  // 9. Layered World Environment, Workbench Planks, Open Crates & 3 Stage Sets
  // -------------------------------------------------------------------------
  function buildWorldEnvironment(scene, mats, aoMat, rectAoMat) {
    const world = new THREE.Group();
    scene.add(world);
    const boxAo = rectAoMat || aoMat;
    const rng = makeRng(2026);
    const dummy = new THREE.Object3D();
    const localDummy = new THREE.Object3D();
    const finalMat = new THREE.Matrix4();
    const tmpColor = new THREE.Color();

    // ---- A1. Outer Rolling Meadow & Woodland Humus Terrain (64x64m, 72x72 segs) ----
    const outerGeo = new THREE.PlaneGeometry(64, 64, 72, 72);
    outerGeo.rotateX(-Math.PI * 0.5);
    const oPos = outerGeo.attributes.position;
    const oColors = new Float32Array(oPos.count * 3);
    for (let i = 0; i < oPos.count; i++) {
      const x = oPos.getX(i);
      const z = oPos.getZ(i);
      const y = terrainHeightAt(x, z);
      oPos.setY(i, y);

      const r = Math.hypot(x, z);
      let shade = 1.0;
      if (z < 0.5 && r > 5.6 && r < 16.0) {
        const ringT = 1.0 - Math.abs(r - 10.2) / 5.4;
        shade = 1.0 - Math.max(0, ringT) * 0.44;
      }
      oColors[i * 3] = shade;
      oColors[i * 3 + 1] = shade;
      oColors[i * 3 + 2] = shade;
    }
    outerGeo.setAttribute('color', new THREE.BufferAttribute(oColors, 3));
    outerGeo.computeVertexNormals();
    const groundOuterMesh = new THREE.Mesh(outerGeo, mats.get('mat_ground_meadow_soil'));
    groundOuterMesh.receiveShadow = true;
    world.add(groundOuterMesh);

    // ---- A2. Irregular Voronoi Flagstone Courtyard Slab with Baked Under-Roof Sky Occlusion ----
    const padGeo = createSubdividedCourtyardPadGeometry();
    const groundMesh = new THREE.Mesh(padGeo, mats.get('mat_ground_courtyard'));
    groundMesh.receiveShadow = true;
    world.add(groundMesh);

    // ---- A3. Winding S-Curve Stepping Stone Forest Path & Border Stones (24 irregular polyhedral slabs) ----
    const stepGeo = new THREE.DodecahedronGeometry(0.24, 0);
    stepGeo.scale(1.35, 0.30, 0.95);
    stepGeo.computeVertexNormals();
    const steppingStoneInst = new THREE.InstancedMesh(stepGeo, mats.get('mat_stone_stepping_slab'), 24);
    steppingStoneInst.castShadow = true;
    steppingStoneInst.receiveShadow = true;

    for (let i = 0; i < 24; i++) {
      let sx, sz, sy, rotY, scX, scZ;
      if (i < 13) {
        const t = i / 12;
        sz = -11.5 + t * 6.7;
        sx = 0.35 + Math.sin(t * Math.PI * 1.85) * 0.85 + (i % 2 === 0 ? -0.16 : 0.16);
        sy = terrainHeightAt(sx, sz) + 0.025;
        rotY = Math.cos(t * Math.PI * 1.85) * 0.35 + (rng() - 0.5) * 0.6;
        scX = 1.05 + rng() * 0.45;
        scZ = 0.95 + rng() * 0.35;
      } else {
        const bi = i - 13;
        const ang = Math.PI * 0.82 + (bi / 10) * Math.PI * 1.36;
        const rad = 5.38 + (rng() - 0.5) * 0.32;
        sx = Math.cos(ang) * rad;
        sz = Math.sin(ang) * rad;
        sy = 0.015;
        rotY = ang + Math.PI * 0.5 + (rng() - 0.5) * 0.35;
        scX = 0.90 + rng() * 0.40;
        scZ = 0.85 + rng() * 0.30;
      }
      dummy.position.set(sx, sy, sz);
      dummy.rotation.set((rng() - 0.5) * 0.08, rotY, (rng() - 0.5) * 0.08);
      dummy.scale.set(scX, 0.85 + rng() * 0.30, scZ);
      dummy.updateMatrix();
      steppingStoneInst.setMatrixAt(i, dummy.matrix);

      const shade = 0.86 + rng() * 0.28;
      tmpColor.setRGB(shade, shade * 0.99, shade * 0.96);
      steppingStoneInst.setColorAt(i, tmpColor);
    }
    steppingStoneInst.instanceColor.needsUpdate = true;
    world.add(steppingStoneInst);

    // ---- B1. Organic Broadleaf Woodland (24 Trees across 3 Trunk Architectures x 8 + 7 Canopy Boughs per Tree!) ----
    const treePlacements = [
      // Left Grove (9 trees)
      { x: -4.4, z: -3.7 }, { x: -6.3, z: -4.4 }, { x: -8.6, z: -3.8 },
      { x: -5.4, z: -6.6 }, { x: -7.9, z: -6.9 }, { x: -10.8, z: -6.1 },
      { x: -4.8, z: -9.4 }, { x: -7.4, z: -10.3 }, { x: -10.6, z: -10.8 },
      // Center Path-Flanking Deep Grove (5 trees leaving forest path x ≈ -0.6..+1.4 open)
      { x: -2.2, z: -8.6 }, { x: 2.3, z: -8.9 },
      { x: -1.8, z: -12.4 }, { x: 2.6, z: -12.8 }, { x: -3.2, z: -14.5 },
      // Right Grove (10 trees)
      { x: 4.3, z: -3.5 }, { x: 6.2, z: -4.2 }, { x: 8.8, z: -3.6 },
      { x: 5.1, z: -6.3 }, { x: 7.6, z: -6.7 }, { x: 10.7, z: -5.8 },
      { x: 4.5, z: -9.2 }, { x: 7.1, z: -9.8 }, { x: 9.8, z: -9.4 }, { x: 6.2, z: -12.2 }
    ];

    const trunkGeoA = createOrganicTreeTrunkGeometry(1);
    const trunkGeoB = createOrganicTreeTrunkGeometry(2);
    const trunkGeoC = createOrganicTreeTrunkGeometry(3);
    const barkVcMat = mats.get('mat_wood_tree_bark_vc');

    const trunkInstA = new THREE.InstancedMesh(trunkGeoA, barkVcMat, 8);
    const trunkInstB = new THREE.InstancedMesh(trunkGeoB, barkVcMat, 8);
    const trunkInstC = new THREE.InstancedMesh(trunkGeoC, barkVcMat, 8);
    [trunkInstA, trunkInstB, trunkInstC].forEach(function (inst) {
      inst.castShadow = true;
      inst.receiveShadow = true;
    });

    const treeCanopyGeo = createTreeCanopyClusterGeometry();
    const clustersPerTree = 7;
    const foliageInst = new THREE.InstancedMesh(
      treeCanopyGeo,
      mats.get('mat_foliage_tree_canopy'),
      treePlacements.length * clustersPerTree
    );
    foliageInst.castShadow = true;
    foliageInst.receiveShadow = true;

    // 7 Local-space canopy leaf boughs enveloping the curved primary/secondary limb tips!
    const canopyTiers = [
      // 3 Deep lower shadow boughs wrapping primary limb terminations
      { ox: 0.66, oy: 2.08, oz: 0.18, sc: 0.96, rgb: TEX.oklchRgb(0.28, 0.11, 148) },
      { ox: -0.54, oy: 2.12, oz: 0.44, sc: 0.94, rgb: TEX.oklchRgb(0.30, 0.11, 147) },
      { ox: -0.34, oy: 2.10, oz: -0.60, sc: 0.95, rgb: TEX.oklchRgb(0.27, 0.11, 149) },
      // 2 Mid-level lush canopy masses
      { ox: 0.42, oy: 2.48, oz: -0.38, sc: 0.92, rgb: TEX.oklchRgb(0.43, 0.15, 139) },
      { ox: -0.36, oy: 2.54, oz: 0.12, sc: 0.90, rgb: TEX.oklchRgb(0.46, 0.15, 136) },
      // 2 Sun-kissed upper crown boughs
      { ox: 0.18, oy: 2.88, oz: 0.16, sc: 0.84, rgb: TEX.oklchRgb(0.56, 0.17, 125) },
      { ox: -0.10, oy: 3.04, oz: -0.14, sc: 0.78, rgb: TEX.oklchRgb(0.60, 0.17, 122) }
    ];

    let idxA = 0;
    let idxB = 0;
    let idxC = 0;
    treePlacements.forEach(function (tp, tIdx) {
      const tx = tp.x + (rng() - 0.5) * 0.42;
      const tz = tp.z + (rng() - 0.5) * 0.42;
      const ty = Math.max(-0.04, terrainHeightAt(tx, tz)) - 0.04;

      const scX = 0.76 + rng() * 0.68;
      const scZ = scX * (0.88 + rng() * 0.24);
      const scY = 0.84 + rng() * 0.58;
      const tiltX = -0.07 + rng() * 0.14;
      const tiltZ = -0.08 + rng() * 0.16;
      const yaw = rng() * Math.PI * 2;

      dummy.position.set(tx, ty, tz);
      dummy.rotation.set(tiltX, yaw, tiltZ);
      dummy.scale.set(scX, scY, scZ);
      dummy.updateMatrix();

      const barkShade = 0.86 + rng() * 0.28;
      tmpColor.setRGB(barkShade, barkShade * (0.96 + rng() * 0.06), barkShade * 0.92);

      const vMod = tIdx % 3;
      if (vMod === 0) {
        trunkInstA.setMatrixAt(idxA, dummy.matrix);
        trunkInstA.setColorAt(idxA, tmpColor);
        idxA++;
      } else if (vMod === 1) {
        trunkInstB.setMatrixAt(idxB, dummy.matrix);
        trunkInstB.setColorAt(idxB, tmpColor);
        idxB++;
      } else {
        trunkInstC.setMatrixAt(idxC, dummy.matrix);
        trunkInstC.setColorAt(idxC, tmpColor);
        idxC++;
      }

      // Hue family shift per tree (warm spring oak vs classic woodland vs deep emerald)
      const treeHueDelta = (tIdx % 3 === 0) ? -6 : (tIdx % 3 === 1 ? 0 : 7);

      // Transform every canopy cluster directly by dummy.matrix so tilted trunks & branch tips never drift apart!
      for (let c = 0; c < clustersPerTree; c++) {
        const tier = canopyTiers[c];
        localDummy.position.set(
          tier.ox + (rng() - 0.5) * 0.10,
          tier.oy + (rng() - 0.5) * 0.08,
          tier.oz + (rng() - 0.5) * 0.10
        );
        localDummy.rotation.set((rng() - 0.5) * 0.32, rng() * Math.PI * 2, (rng() - 0.5) * 0.32);
        const cs = tier.sc * (0.92 + rng() * 0.18);
        localDummy.scale.set(cs * (0.95 + rng() * 0.12), cs * (0.88 + rng() * 0.14), cs * (0.95 + rng() * 0.12));
        localDummy.updateMatrix();

        finalMat.multiplyMatrices(dummy.matrix, localDummy.matrix);
        const fIdx = tIdx * clustersPerTree + c;
        foliageInst.setMatrixAt(fIdx, finalMat);

        const baseL = c < 3 ? (0.28 + rng() * 0.03) : (c < 5 ? (0.43 + rng() * 0.04) : (0.56 + rng() * 0.04));
        const baseC = c < 3 ? 0.11 : (c < 5 ? 0.15 : 0.17);
        const baseH = (c < 3 ? 148 : (c < 5 ? 138 : 124)) + treeHueDelta;
        const cRgb = TEX.oklchRgb(baseL, baseC, baseH);
        tmpColor.setRGB(cRgb[0] / 255, cRgb[1] / 255, cRgb[2] / 255);
        foliageInst.setColorAt(fIdx, tmpColor);
      }

      const avgW = (scX + scZ) * 0.5;
      const aoR = Math.max(0.88, Math.min(1.52, 1.04 * avgW));
      const treeAo = createContactAODisc(aoMat, aoR, aoR, 0);
      treeAo.position.set(tx, ty + 0.055, tz);
      world.add(treeAo);
    });
    trunkInstA.instanceColor.needsUpdate = true;
    trunkInstB.instanceColor.needsUpdate = true;
    trunkInstC.instanceColor.needsUpdate = true;
    foliageInst.instanceColor.needsUpdate = true;
    world.add(trunkInstA, trunkInstB, trunkInstC, foliageInst);

    // ---- B2. Midground Split-Rail Log Fences & 20 Asymmetric Multi-Layer Leafy Shrub Clusters ----
    const fenceGroup = new THREE.Group();
    [
      { x0: -4.6, z0: -3.2, x1: -1.7, z1: -3.85 },
      { x0: 1.85, z0: -3.85, x1: 4.7, z1: -3.15 }
    ].forEach(function (seg, sIdx) {
      const midX = (seg.x0 + seg.x1) * 0.5;
      const midZ = (seg.z0 + seg.z1) * 0.5;
      const span = Math.hypot(seg.x1 - seg.x0, seg.z1 - seg.z0);
      const yaw = Math.atan2(seg.x1 - seg.x0, seg.z1 - seg.z0);

      [0, 0.5, 1].forEach(function (u, pIdx) {
        const px = seg.x0 + (seg.x1 - seg.x0) * u;
        const pz = seg.z0 + (seg.z1 - seg.z0) * u;
        const post = new THREE.Mesh(
          new THREE.CylinderGeometry(0.062, 0.078, 0.82, 14),
          mats.get('mat_wood_tree_bark')
        );
        post.position.set(px, 0.39, pz);
        post.rotation.z = (pIdx % 2 === 0 ? 0.03 : -0.03);
        fenceGroup.add(post);

        const pAo = createContactAODisc(aoMat, 0.24, 0.24, 0.005);
        pAo.position.set(px, 0.005, pz);
        fenceGroup.add(pAo);
      });

      [0.32, 0.62].forEach(function (ry, rIdx) {
        const rail = new THREE.Mesh(
          new THREE.CylinderGeometry(0.042, 0.048, span + 0.16, 12),
          mats.get('mat_wood_dark_timber')
        );
        rail.rotation.z = Math.PI * 0.5;
        rail.rotation.y = yaw - Math.PI * 0.5;
        rail.position.set(midX, ry, midZ);
        rail.rotation.x += (sIdx + rIdx) % 2 === 0 ? 0.015 : -0.015;
        fenceGroup.add(rail);
      });
    });
    enableShadows(fenceGroup, true, true);
    world.add(fenceGroup);

    // 20 Asymmetric Woodland Shrubs (Variant A x 10 + Variant B x 10) clustered around fence posts, stone rim & path!
    const shrubGeoA = createLayeredWoodlandShrubGeometry(1);
    const shrubGeoB = createLayeredWoodlandShrubGeometry(2);
    const shrubMat = mats.get('mat_foliage_shrub');
    const shrubInstA = new THREE.InstancedMesh(shrubGeoA, shrubMat, 10);
    const shrubInstB = new THREE.InstancedMesh(shrubGeoB, shrubMat, 10);
    shrubInstA.castShadow = shrubInstB.castShadow = true;
    shrubInstA.receiveShadow = shrubInstB.receiveShadow = true;

    // Asymmetric natural groupings (big mother shrub + nestled smaller companion, varying heights & 3 foliage tint families)
    const shrubSpecs = [
      // Left fence & courtyard rim clusters
      { x: -4.85, z: -2.95, s: 0.58, tone: 0, accent: 'berry' },
      { x: -4.32, z: -2.72, s: 0.34, tone: 1, accent: null },
      { x: -3.28, z: -3.62, s: 0.50, tone: 1, accent: 'flower' },
      { x: -2.02, z: -4.02, s: 0.44, tone: 0, accent: null },
      { x: -1.58, z: -3.76, s: 0.29, tone: 2, accent: 'berry' },
      { x: -5.58, z: -1.35, s: 0.54, tone: 2, accent: null },
      { x: -5.18, z: -1.82, s: 0.33, tone: 0, accent: null },
      // Right fence & courtyard rim clusters (deliberately asymmetric to left!)
      { x: 1.96, z: -3.98, s: 0.52, tone: 1, accent: 'berry' },
      { x: 2.48, z: -4.22, s: 0.32, tone: 0, accent: null },
      { x: 3.45, z: -3.44, s: 0.46, tone: 0, accent: 'flower' },
      { x: 4.62, z: -3.02, s: 0.60, tone: 2, accent: null },
      { x: 5.12, z: -2.56, s: 0.36, tone: 1, accent: 'berry' },
      { x: 5.48, z: -1.18, s: 0.48, tone: 0, accent: null },
      // Deeper woodland edge & forest path flanking clusters
      { x: -3.35, z: -5.45, s: 0.56, tone: 2, accent: null },
      { x: -2.75, z: -5.75, s: 0.36, tone: 1, accent: null },
      { x: -1.35, z: -6.18, s: 0.45, tone: 0, accent: 'flower' },
      { x: 1.88, z: -6.38, s: 0.52, tone: 1, accent: null },
      { x: 2.95, z: -5.55, s: 0.40, tone: 2, accent: null },
      { x: -6.18, z: -3.28, s: 0.62, tone: 1, accent: null },
      { x: 6.12, z: -3.05, s: 0.55, tone: 2, accent: null }
    ];

    const shrubToneFamilies = [
      TEX.oklchRgb(0.88, 0.06, 120), // sunlit young yellow-green
      TEX.oklchRgb(0.82, 0.04, 138), // classic rich woodland green
      TEX.oklchRgb(0.72, 0.05, 156)  // cool shaded blue-green
    ];

    const shrubAccentGroup = new THREE.Group();
    const berrySphereGeo = new THREE.SphereGeometry(0.028, 10, 8);
    let sIdxA = 0;
    let sIdxB = 0;

    shrubSpecs.forEach(function (sp, idx) {
      const sy = Math.max(-0.02, terrainHeightAt(sp.x, sp.z));
      const s = sp.s;
      dummy.position.set(sp.x, sy - 0.01, sp.z);
      dummy.rotation.set((rng() - 0.5) * 0.06, idx * 1.45 + rng() * 0.5, (rng() - 0.5) * 0.06);
      dummy.scale.set(s * (1.06 + (idx % 3) * 0.08), s * (0.92 + (idx % 2) * 0.12), s * (1.04 + ((idx + 1) % 3) * 0.07));
      dummy.updateMatrix();

      const tf = shrubToneFamilies[sp.tone % 3];
      const jit = 0.95 + rng() * 0.10;
      tmpColor.setRGB((tf[0] / 255) * jit, (tf[1] / 255) * jit, (tf[2] / 255) * jit);

      if (idx % 2 === 0) {
        shrubInstA.setMatrixAt(sIdxA, dummy.matrix);
        shrubInstA.setColorAt(sIdxA, tmpColor);
        sIdxA++;
      } else {
        shrubInstB.setMatrixAt(sIdxB, dummy.matrix);
        shrubInstB.setColorAt(sIdxB, tmpColor);
        sIdxB++;
      }

      // Grounding Contact AO disc under every single woodland shrub!
      const sAo = createContactAODisc(aoMat, s * 1.15, s * 1.05, 0);
      sAo.position.set(sp.x, Math.max(0.005, sy + 0.012), sp.z);
      world.add(sAo);

      // Tiny woodland red berries or wild blossoms on selected prominent shrubs
      if (sp.accent) {
        const bMat = sp.accent === 'berry'
          ? mats.get('mat_food_tomato')
          : mats.get(idx % 2 === 0 ? 'mat_flower_yellow' : 'mat_flower_pink');
        for (let b = 0; b < 4; b++) {
          const ba = b * 1.55 + idx;
          const berry = new THREE.Mesh(berrySphereGeo, bMat);
          berry.position.set(
            sp.x + Math.cos(ba) * s * 0.36,
            sy + s * (0.58 + (b % 2) * 0.14),
            sp.z + Math.sin(ba) * s * 0.36
          );
          berry.scale.setScalar(0.85 + (b % 2) * 0.25);
          shrubAccentGroup.add(berry);
        }
      }
    });
    shrubInstA.instanceColor.needsUpdate = true;
    shrubInstB.instanceColor.needsUpdate = true;
    enableShadows(shrubAccentGroup, true, false);
    world.add(shrubInstA, shrubInstB, shrubAccentGroup);

    // ---- B3. Ground Details: 48 Grass Tufts + 16 Stemmed Wildflowers + 30 Fallen Leaves ----
    const grassGeo = createGrassTuftGeometry();
    const grassClumpInst = new THREE.InstancedMesh(grassGeo, mats.get('mat_foliage_green'), 48);
    grassClumpInst.castShadow = true;
    grassClumpInst.receiveShadow = true;

    const flowerGeo = createStemmedWildflowerGeometry();
    const meadowFlowerInst = new THREE.InstancedMesh(flowerGeo, mats.get('mat_flower_yellow'), 16);
    meadowFlowerInst.castShadow = true;

    const flowerPalette = [
      TEX.oklchRgb(0.84, 0.16, 88),
      TEX.oklchRgb(0.74, 0.18, 350),
      TEX.oklchRgb(0.88, 0.04, 90),
      TEX.oklchRgb(0.68, 0.16, 245)
    ];

    for (let g = 0; g < 48; g++) {
      let gx, gz;
      if (g < 22) {
        const ang = Math.PI * 0.72 + (g / 21) * Math.PI * 1.56;
        const rad = 5.15 + (rng() - 0.3) * 0.85;
        gx = Math.cos(ang) * rad;
        gz = Math.sin(ang) * rad;
      } else {
        const treeRef = treePlacements[(g - 22) % treePlacements.length];
        const a = rng() * Math.PI * 2;
        gx = treeRef.x + Math.cos(a) * (0.45 + rng() * 0.75);
        gz = treeRef.z + Math.sin(a) * (0.45 + rng() * 0.75);
      }
      const gy = Math.max(-0.02, terrainHeightAt(gx, gz));
      const gScale = 0.82 + rng() * 0.55;
      dummy.position.set(gx, gy, gz);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.scale.set(gScale, gScale * (0.85 + rng() * 0.4), gScale);
      dummy.updateMatrix();
      grassClumpInst.setMatrixAt(g, dummy.matrix);

      const gRgb = TEX.oklchRgb(0.38 + rng() * 0.14, 0.13 + rng() * 0.04, 128 + rng() * 18);
      tmpColor.setRGB(gRgb[0] / 255, gRgb[1] / 255, gRgb[2] / 255);
      grassClumpInst.setColorAt(g, tmpColor);

      if (g % 3 === 0 && Math.floor(g / 3) < 16) {
        const fIdx = Math.floor(g / 3);
        dummy.position.set(gx, gy, gz);
        dummy.rotation.set(0, rng() * Math.PI * 2, 0);
        dummy.scale.setScalar(0.88 + rng() * 0.35);
        dummy.updateMatrix();
        meadowFlowerInst.setMatrixAt(fIdx, dummy.matrix);
        const fp = flowerPalette[fIdx % flowerPalette.length];
        tmpColor.setRGB(fp[0] / 255, fp[1] / 255, fp[2] / 255);
        meadowFlowerInst.setColorAt(fIdx, tmpColor);
      }
    }
    grassClumpInst.instanceColor.needsUpdate = true;
    meadowFlowerInst.instanceColor.needsUpdate = true;
    world.add(grassClumpInst, meadowFlowerInst);

    // 30 Curled Fallen Leaves
    const leafGeo = createFallenLeafGeometry();
    const fallenLeafInst = new THREE.InstancedMesh(leafGeo, mats.get('mat_foliage_green'), 30);
    const leafColors = [
      TEX.oklchRgb(0.54, 0.14, 62),
      TEX.oklchRgb(0.44, 0.13, 42),
      TEX.oklchRgb(0.48, 0.11, 108)
    ];
    for (let l = 0; l < 30; l++) {
      const ang = Math.PI * 0.8 + rng() * Math.PI * 1.4;
      const rad = 3.4 + rng() * 4.2;
      const lx = Math.cos(ang) * rad;
      const lz = Math.sin(ang) * rad - 0.6;
      const ly = (Math.hypot(lx, lz) <= 5.4 ? 0.008 : terrainHeightAt(lx, lz) + 0.015);
      dummy.position.set(lx, ly, lz);
      dummy.rotation.set((rng() - 0.5) * 0.22, rng() * Math.PI * 2, (rng() - 0.5) * 0.22);
      dummy.scale.setScalar(0.85 + rng() * 0.55);
      dummy.updateMatrix();
      fallenLeafInst.setMatrixAt(l, dummy.matrix);

      const lc = leafColors[l % leafColors.length];
      tmpColor.setRGB(lc[0] / 255, lc[1] / 255, lc[2] / 255);
      fallenLeafInst.setColorAt(l, tmpColor);
    }
    fallenLeafInst.instanceColor.needsUpdate = true;
    world.add(fallenLeafInst);

    // ---- B4. Far-Background Layers: 2 Distant Hill Rings, Story Cottage/Windmill & 5 3D Clouds ----
    const nearHills = createDistantHillRingMesh(20.5, 3.6, 5.8, 1.3, mats.get('mat_distant_hills'));
    const farHills = createDistantHillRingMesh(31.5, 5.6, 8.8, 3.8, mats.get('mat_distant_hills'));
    world.add(nearHills, farHills);

    const distantVillage = new THREE.Group();
    distantVillage.position.set(0.6, 1.85, -22.2);
    const cottageWalls = new THREE.Mesh(createBevelBox(1.8, 1.3, 1.4, 0.05, 0.02), mats.get('mat_stone_castle_pillar'));
    cottageWalls.position.y = 0.65;
    const cottageRoof = new THREE.Mesh(new THREE.ConeGeometry(1.48, 1.25, 4), mats.get('mat_brick_terracotta'));
    cottageRoof.rotation.y = Math.PI * 0.25;
    cottageRoof.position.y = 1.82;
    const cottageWin = new THREE.Mesh(createBevelBox(0.32, 0.36, 0.08, 0.04, 0.01), mats.get('mat_vfx_star_flame'));
    cottageWin.position.set(0, 0.68, 0.70);
    distantVillage.add(cottageWalls, cottageRoof, cottageWin);

    const millTower = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, 2.7, 16), mats.get('mat_stone_castle_pillar'));
    millTower.position.set(2.4, 1.35, -1.2);
    const millCap = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.85, 16), mats.get('mat_wood_dark_timber'));
    millCap.position.set(2.4, 3.05, -1.2);
    const millSails = new THREE.Group();
    millSails.position.set(2.4, 2.35, -0.58);
    for (let s = 0; s < 4; s++) {
      const blade = new THREE.Mesh(createBevelBox(0.16, 1.25, 0.04, 0.02, 0.008), mats.get('mat_wood_crate_slat_a'));
      blade.position.y = 0.65;
      const arm = new THREE.Group();
      arm.rotation.z = (s / 4) * Math.PI * 2 + 0.38;
      arm.add(blade);
      millSails.add(arm);
    }
    distantVillage.add(millTower, millCap, millSails);
    world.add(distantVillage);

    // 5 Volumetric 3D Cloud Clusters
    const cloudPuffGeo = new THREE.SphereGeometry(0.88, 18, 14);
    const cpPos = cloudPuffGeo.attributes.position;
    for (let i = 0; i < cpPos.count; i++) {
      const cx = cpPos.getX(i);
      const cy = cpPos.getY(i);
      const cz = cpPos.getZ(i);
      const cb = 1.0 + 0.10 * Math.sin(cx * 3.6 + 0.5) * Math.cos(cz * 3.4 - 0.3);
      cpPos.setXYZ(i, cx * cb * 1.14, cy * cb * 0.82, cz * cb * 1.08);
    }
    cloudPuffGeo.computeVertexNormals();

    const cloudGroup = new THREE.Group();
    const cloudCoords = [
      [-10.2, 6.8, -21.5, 1.20],
      [-3.8, 7.6, -23.5, 1.35],
      [3.6, 7.2, -22.5, 1.30],
      [10.4, 6.6, -21.0, 1.18],
      [0.1, 8.2, -25.0, 1.25]
    ];
    cloudCoords.forEach(function (cc) {
      const cl = new THREE.Group();
      cl.position.set(cc[0], cc[1], cc[2]);
      cl.scale.setScalar(cc[3]);
      [
        [0, 0.22, 0, 1.15, 0.82],
        [-1.05, -0.05, 0.12, 0.88, 0.72],
        [1.08, -0.02, -0.08, 0.92, 0.74],
        [-0.48, 0.34, -0.15, 0.78, 0.76],
        [0.54, 0.30, 0.16, 0.80, 0.75]
      ].forEach(function (pf) {
        const puff = new THREE.Mesh(cloudPuffGeo, mats.get('mat_sky_cloud_puff'));
        puff.position.set(pf[0], pf[1], pf[2]);
        puff.scale.set(pf[3], pf[4], pf[3] * 0.75);
        puff.castShadow = false;
        puff.receiveShadow = false;
        cl.add(puff);
      });
      cloudGroup.add(cl);
    });
    world.add(cloudGroup);

    // ---- B5. Foreground Edge Framing Props (Zero Raw Cylinders/Spheres!) ----
    // Left foreground (x = -3.25, z = 1.65): Plump tied burlap grain sack & hollow woven herb basket with pointed herb bunches
    const fgLeft = new THREE.Group();
    fgLeft.position.set(-3.25, 0, 1.65);
    const sackPts = [
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(0.28, 0.02),
      new THREE.Vector2(0.32, 0.18),
      new THREE.Vector2(0.24, 0.42),
      new THREE.Vector2(0.11, 0.52),
      new THREE.Vector2(0.17, 0.62),
      new THREE.Vector2(0.01, 0.58)
    ];
    const sack = new THREE.Mesh(new THREE.LatheGeometry(sackPts, 24), mats.get('mat_fabric_burlap_liner'));
    sack.scale.set(1.08, 1.0, 0.88);
    sack.rotation.z = 0.08;
    fgLeft.add(sack);

    const sackTie = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.020, 10, 20), mats.get('mat_fabric_awning_stripe'));
    sackTie.rotation.x = Math.PI * 0.5;
    sackTie.position.set(-0.04, 0.51, 0);
    fgLeft.add(sackTie);

    // Hollow open woven basket (LatheGeometry with braided rim & dark recessed interior!)
    const basketGrp = new THREE.Group();
    basketGrp.position.set(0.36, 0, 0.18);
    const basketPts = [
      new THREE.Vector2(0.008, 0.00),
      new THREE.Vector2(0.155, 0.00),
      new THREE.Vector2(0.195, 0.10),
      new THREE.Vector2(0.228, 0.23),
      new THREE.Vector2(0.242, 0.252),
      new THREE.Vector2(0.222, 0.262),
      new THREE.Vector2(0.204, 0.235),
      new THREE.Vector2(0.172, 0.08),
      new THREE.Vector2(0.008, 0.075)
    ];
    const basketBody = new THREE.Mesh(new THREE.LatheGeometry(basketPts, 24), mats.get('mat_wood_crate_slat_b'));
    const basketBraidedRim = new THREE.Mesh(new THREE.TorusGeometry(0.228, 0.018, 12, 24), mats.get('mat_wood_crate_slat_a'));
    basketBraidedRim.rotation.x = Math.PI * 0.5;
    basketBraidedRim.position.y = 0.252;
    const basketDarkLiner = new THREE.Mesh(new THREE.CylinderGeometry(0.188, 0.170, 0.03, 20), mats.get('mat_fabric_burlap_liner'));
    basketDarkLiner.position.y = 0.185;
    basketGrp.add(basketBody, basketBraidedRim, basketDarkLiner);

    // Pointed curved herb bunches overflowing the woven basket
    const herbLeafGeo = createCurvedLeafBladeGeometry(0.17, 0.042, 0.035);
    for (let h = 0; h < 11; h++) {
      const ha = (h / 11) * Math.PI * 2 + 0.25;
      const isInner = h >= 7;
      const herbBlade = new THREE.Mesh(herbLeafGeo, mats.get('mat_foliage_green'));
      herbBlade.position.set(Math.cos(ha) * (isInner ? 0.04 : 0.09), isInner ? 0.23 : 0.21, Math.sin(ha) * (isInner ? 0.04 : 0.09));
      herbBlade.rotation.y = -ha;
      herbBlade.rotation.z = isInner ? 0.85 : 0.42;
      basketGrp.add(herbBlade);
    }
    fgLeft.add(basketGrp);
    fgLeft.add(createContactAODisc(aoMat, 0.66, 0.54, 0.005));
    enableShadows(fgLeft, true, true);
    world.add(fgLeft);

    // Right foreground (x = +3.25, z = 1.62): Wooden crate step & hollow rolled-rim terracotta pots (LatheGeometry!)
    const fgRight = new THREE.Group();
    fgRight.position.set(3.25, 0, 1.62);
    const miniBench = new THREE.Mesh(
      createPlankBox(0.52, 0.24, 0.38, 0.03, 0.014, 0.9, 1.2, 0.42, 0.19, 'x', true),
      mats.get('mat_wood_dark_timber')
    );
    miniBench.position.set(0.06, 0.12, -0.04);
    miniBench.rotation.y = -0.24;
    fgRight.add(miniBench);

    const benchAo = createContactAODisc(boxAo, 0.34, 0.26, 0.005);
    benchAo.position.set(0.06, 0.005, -0.04);
    benchAo.rotation.z = -0.24;
    fgRight.add(benchAo);

    function createHollowTerracottaPot(scaleVal, withSprout) {
      const pGrp = new THREE.Group();
      const potPts = [
        new THREE.Vector2(0.006, 0.00),
        new THREE.Vector2(0.112, 0.00),
        new THREE.Vector2(0.152, 0.21),
        new THREE.Vector2(0.168, 0.220),
        new THREE.Vector2(0.168, 0.262),
        new THREE.Vector2(0.146, 0.264),
        new THREE.Vector2(0.136, 0.215),
        new THREE.Vector2(0.102, 0.045),
        new THREE.Vector2(0.006, 0.045)
      ];
      const potMesh = new THREE.Mesh(new THREE.LatheGeometry(potPts, 24), mats.get('mat_ceramic_terracotta_vase'));
      const darkSoil = new THREE.Mesh(new THREE.CylinderGeometry(0.134, 0.126, 0.025, 20), mats.get('mat_wood_dark_timber'));
      darkSoil.position.y = 0.205;
      pGrp.add(potMesh, darkSoil);

      if (withSprout) {
        for (let lf = 0; lf < 4; lf++) {
          const la = (lf / 4) * Math.PI * 2 + 0.4;
          const sprout = new THREE.Mesh(herbLeafGeo, mats.get('mat_foliage_green'));
          sprout.scale.setScalar(0.75);
          sprout.position.set(Math.cos(la) * 0.02, 0.22, Math.sin(la) * 0.02);
          sprout.rotation.y = -la;
          sprout.rotation.z = 0.56;
          pGrp.add(sprout);
        }
      }
      pGrp.scale.setScalar(scaleVal);
      return pGrp;
    }

    const potBig = createHollowTerracottaPot(1.02, true);
    potBig.position.set(-0.26, 0, 0.16);
    const potBigAo = createContactAODisc(aoMat, 0.20, 0.20, 0.005);
    potBigAo.position.set(-0.26, 0.005, 0.16);
    const potTop = createHollowTerracottaPot(0.82, false);
    potTop.position.set(0.06, 0.24, -0.04);
    potTop.rotation.z = 0.06;
    fgRight.add(potBig, potBigAo, potTop);
    enableShadows(fgRight, true, true);
    world.add(fgRight);

    // ---- C1. Multi-Plank Chef Workbench Counter (Top surface strictly at y = 0.94m!) ----
    const counterGroup = new THREE.Group();
    const plankMatCycle = [
      'mat_wood_counter_plank_a',
      'mat_wood_counter_plank_b',
      'mat_wood_counter_plank_c',
      'mat_wood_counter_plank_a'
    ];

    // 4 Separate Thick Oak Top Planks with Baked Back-to-Front Under-Awning Sky Occlusion Gradient!
    const plankZs = [0.390, 0.765, 1.140, 1.515];
    const plankShadeLevels = [0.82, 0.87, 0.93, 1.00];
    plankZs.forEach(function (pz, pIdx) {
      const plankGeo = createPlankBox(
        5.44, 0.090, 0.365, 0.018, 0.010,
        0.32, 1.45,
        pIdx * 0.41 + 0.13, pIdx * 0.27,
        'x', pIdx % 2 === 1
      );
      const sh = plankShadeLevels[pIdx];
      ensureVertexColors(plankGeo, sh * 0.99, sh, sh * 1.02);

      const topPlank = new THREE.Mesh(plankGeo, mats.get(plankMatCycle[pIdx]));
      topPlank.position.set(0, 0.895, pz);
      counterGroup.add(topPlank);
    });

    const underTopShadowCore = new THREE.Mesh(
      createBevelBox(5.26, 0.08, 1.42, 0.02, 0.008),
      mats.get('mat_wood_dark_timber')
    );
    underTopShadowCore.position.set(0, 0.835, 0.952);
    counterGroup.add(underTopShadowCore);

    [-2.71, 2.71].forEach(function (bx) {
      [0.24, 1.66].forEach(function (bz) {
        const bracket = new THREE.Mesh(
          createBevelBox(0.08, 0.096, 0.12, 0.012, 0.006),
          mats.get('mat_metal_wrought_iron')
        );
        bracket.position.set(bx, 0.895, bz);
        counterGroup.add(bracket);
      });
    });

    const toeKick = new THREE.Mesh(
      createPlankBox(5.06, 0.12, 1.22, 0.02, 0.008, 0.35, 1.2, 0.2, 0.1, 'x', false),
      mats.get('mat_wood_dark_timber')
    );
    toeKick.position.set(0, 0.06, 0.95);
    counterGroup.add(toeKick);

    [-2.54, 2.54].forEach(function (cx) {
      [0.34, 1.56].forEach(function (cz) {
        const cPost = new THREE.Mesh(
          createPlankBox(0.14, 0.84, 0.14, 0.02, 0.008, 0.75, 1.8, cx * 0.3, cz * 0.2, 'y', false),
          mats.get('mat_wood_dark_timber')
        );
        cPost.position.set(cx, 0.43, cz);
        counterGroup.add(cPost);
      });
    });

    const apronRail = new THREE.Mesh(
      createPlankBox(5.16, 0.075, 1.32, 0.018, 0.008, 0.36, 1.4, 0.52, 0.14, 'x', false),
      mats.get('mat_wood_dark_timber')
    );
    apronRail.position.set(0, 0.815, 0.95);
    counterGroup.add(apronRail);

    const carcassCore = new THREE.Mesh(
      createBevelBox(4.98, 0.70, 1.26, 0.02, 0.008),
      mats.get('mat_wood_dark_timber')
    );
    carcassCore.position.set(0, 0.45, 0.95);
    counterGroup.add(carcassCore);

    // 12 Individual Tongue-and-Groove Vertical Front & Rear Slats (with top-apron & toe-kick vertical AO!)
    const frontSlatMats = ['mat_wood_counter_plank_a', 'mat_wood_counter_plank_b', 'mat_wood_counter_plank_c'];
    for (let s = 0; s < 12; s++) {
      const sx = -2.277 + s * 0.414;
      const slatGeoF = createPlankBox(
        0.402, 0.68, 0.045, 0.014, 0.007,
        0.95, 1.55,
        s * 0.31 + 0.07, s * 0.43,
        'y', s % 2 === 1
      );
      const sfPos = slatGeoF.attributes.position;
      const sfCol = slatGeoF.attributes.color;
      for (let vi = 0; vi < sfPos.count; vi++) {
        const ly = sfPos.getY(vi); // -0.34..+0.34
        const topShade = ly > 0.22 ? (1.0 - ((ly - 0.22) / 0.12) * 0.24) : 1.0;
        const botShade = ly < -0.22 ? (1.0 - ((-0.22 - ly) / 0.12) * 0.22) : 1.0;
        const vShade = topShade * botShade;
        sfCol.setXYZ(vi, vShade, vShade, vShade);
      }

      const vSlat = new THREE.Mesh(slatGeoF, mats.get(frontSlatMats[(s * 2 + (s % 2)) % 3]));
      vSlat.position.set(sx, 0.45, 1.585);
      counterGroup.add(vSlat);

      const slatGeoR = createPlankBox(
        0.402, 0.68, 0.045, 0.014, 0.007,
        0.95, 1.55,
        s * 0.29 + 0.51, s * 0.37,
        'y', s % 2 === 0
      );
      ensureVertexColors(slatGeoR, 0.80, 0.81, 0.83);
      const rearSlat = new THREE.Mesh(slatGeoR, mats.get(frontSlatMats[(s + 1) % 3]));
      rearSlat.position.set(sx, 0.45, 0.315);
      counterGroup.add(rearSlat);
    }

    // Crisp Rounded-Rectangle SDF Contact AO right along the counter's straight base perimeter!
    const counterAO = createContactAODisc(boxAo, 2.86, 0.84, 0.005);
    counterAO.position.set(0, 0.005, 0.95);
    counterGroup.add(counterAO);
    enableShadows(counterGroup, true, true);
    world.add(counterGroup);

    // ---- C2. Six Open Slatted Market Crates in Direct Sunlight with Rect SDF Ground AO ----
    const ingredientIds = ['tomato', 'cheese', 'strawberry', 'chili', 'marshmallow', 'rainbow_shroom'];
    const crateEntries = [];

    ingredientIds.forEach(function (id, idx) {
      const cx = -2.15 + idx * 0.86;
      const cz = 1.92;
      const crateGroup = new THREE.Group();
      crateGroup.position.set(cx, 0, cz);

      // Rectangular SDF Contact AO grounding all 4 corners and straight edges of the wooden crate!
      crateGroup.add(createContactAODisc(boxAo, 0.47, 0.45, 0.005));

      const tiltBody = new THREE.Group();
      tiltBody.position.y = 0.02;
      tiltBody.rotation.x = 0.12;
      crateGroup.add(tiltBody);

      [[-0.33, -0.30], [0.33, -0.30], [-0.33, 0.30], [0.33, 0.30]].forEach(function (cp, pIdx) {
        const post = new THREE.Mesh(
          createPlankBox(0.062, 0.56, 0.062, 0.012, 0.006, 1.2, 2.0, idx * 0.2 + pIdx * 0.3, 0.1, 'y', false),
          mats.get('mat_wood_dark_timber')
        );
        post.position.set(cp[0], 0.28, cp[1]);
        tiltBody.add(post);
      });

      const bottomFloor = new THREE.Mesh(
        createPlankBox(0.68, 0.04, 0.62, 0.01, 0.005, 1.1, 1.1, idx * 0.31, 0.2, 'x', false),
        mats.get('mat_wood_dark_timber')
      );
      bottomFloor.position.y = 0.05;
      tiltBody.add(bottomFloor);

      const burlapFloor = new THREE.Mesh(
        createBevelBox(0.65, 0.28, 0.59, 0.03, 0.012),
        mats.get('mat_fabric_burlap_liner')
      );
      burlapFloor.position.y = 0.21;
      tiltBody.add(burlapFloor);

      const slatYLevels = [0.16, 0.395];
      slatYLevels.forEach(function (sy, tierIdx) {
        [-0.318, 0.318].forEach(function (sz, fbIdx) {
          const slatIdx = tierIdx * 4 + fbIdx;
          const useB = (idx + tierIdx + fbIdx) % 2 === 1;
          const fbSlat = new THREE.Mesh(
            createPlankBox(
              0.745, 0.19, 0.036, 0.012, 0.006,
              0.92, 1.65,
              idx * 0.37 + slatIdx * 0.29, idx * 0.19 + tierIdx * 0.41,
              'x', (idx + tierIdx) % 2 === 1
            ),
            mats.get(useB ? 'mat_wood_crate_slat_b' : 'mat_wood_crate_slat_a')
          );
          fbSlat.position.set(0, sy, sz);
          tiltBody.add(fbSlat);
        });

        [-0.352, 0.352].forEach(function (sx, lrIdx) {
          const slatIdx = tierIdx * 4 + 2 + lrIdx;
          const useB = (idx + tierIdx + lrIdx + 1) % 2 === 1;
          const lrSlat = new THREE.Mesh(
            createPlankBox(
              0.036, 0.19, 0.655, 0.012, 0.006,
              0.95, 1.65,
              idx * 0.37 + slatIdx * 0.29, idx * 0.23 + lrIdx * 0.33,
              'z', (idx + lrIdx) % 2 === 1
            ),
            mats.get(useB ? 'mat_wood_crate_slat_b' : 'mat_wood_crate_slat_a')
          );
          lrSlat.position.set(sx, sy, 0);
          tiltBody.add(lrSlat);
        });
      });

      const superRim = new THREE.Group();
      superRim.position.y = 0.56;
      [[-0.32, 0, 0.78, 0.055], [0.32, 0, 0.78, 0.055]].forEach(function (b) {
        const bar = new THREE.Mesh(createBevelBox(b[2], 0.055, b[3], 0.015, 0.008), mats.get('mat_metal_royal_gold'));
        bar.position.z = b[0];
        superRim.add(bar);
      });
      [[-0.36, 0.055, 0.68], [0.36, 0.055, 0.68]].forEach(function (b) {
        const bar = new THREE.Mesh(createBevelBox(b[1], 0.055, b[2], 0.015, 0.008), mats.get('mat_metal_royal_gold'));
        bar.position.x = b[0];
        superRim.add(bar);
      });
      superRim.visible = false;
      tiltBody.add(superRim);

      const pileLayout = [
        { x: -0.155, y: 0.445, z: -0.125, rx: 0.14, ry: 0.3, rz: -0.16, s: 0.96 },
        { x: 0.155, y: 0.445, z: -0.115, rx: -0.12, ry: 1.5, rz: 0.18, s: 0.96 },
        { x: -0.145, y: 0.445, z: 0.135, rx: 0.22, ry: 2.6, rz: 0.10, s: 0.95 },
        { x: 0.150, y: 0.445, z: 0.125, rx: -0.18, ry: 4.1, rz: -0.14, s: 0.95 },
        { x: -0.095, y: 0.575, z: -0.015, rx: 0.10, ry: 0.9, rz: -0.12, s: 1.02 },
        { x: 0.105, y: 0.570, z: 0.020, rx: -0.08, ry: 2.2, rz: 0.15, s: 1.00 },
        { x: 0.005, y: 0.635, z: 0.055, rx: 0.16, ry: 3.5, rz: -0.06, s: 1.04 }
      ];

      pileLayout.forEach(function (ip, itemIdx) {
        const item = createIngredientMesh(id, mats);
        item.position.set(ip.x, ip.y, ip.z);
        item.rotation.set(ip.rx, ip.ry + idx * 0.7 + itemIdx * 0.4, ip.rz);
        item.scale.setScalar(ip.s);
        tiltBody.add(item);
      });

      tiltBody.traverse(function (m) {
        if (m.isMesh && (!m.material || m.material.name !== 'mat_fx_contact_ao')) {
          m.userData = { interactType: 'INGREDIENT_CRATE', ingredientId: id };
        }
      });

      enableShadows(crateGroup, true, true);
      world.add(crateGroup);

      crateEntries.push({
        id: id,
        isWacky: idx >= 3,
        group: crateGroup,
        superRim: superRim
      });
    });

    // ---- C3. Grounded Kitchen Cleaning Sponge on Countertop (with Rect SDF Contact AO!) ----
    const spongeGroup = new THREE.Group();
    spongeGroup.position.set(2.22, 0.94, 1.24);
    const spongeScrub = new THREE.Mesh(createBevelBox(0.37, 0.036, 0.25, 0.035, 0.010), mats.get('mat_foliage_green'));
    spongeScrub.position.y = 0.020;
    const spongeBody = new THREE.Mesh(createBevelBox(0.38, 0.105, 0.26, 0.045, 0.018), mats.get('mat_sponge_foam'));
    spongeBody.position.y = 0.088;
    const spongeAO = createContactAODisc(boxAo, 0.25, 0.18, 0.003);
    spongeBody.userData = { interactType: 'SPONGE' };
    spongeScrub.userData = { interactType: 'SPONGE' };
    spongeGroup.add(spongeScrub, spongeBody, spongeAO);
    enableShadows(spongeGroup, true, true);
    world.add(spongeGroup);

    // Stage-Specific Architectural Sets
    const stage1Group = buildStage1StallSet(mats, aoMat, boxAo);
    const stage2Group = buildStage2RestaurantSet(mats, aoMat, boxAo);
    const stage3Group = buildStage3RoyalSet(mats, aoMat);
    world.add(stage1Group, stage2Group, stage3Group);

    return {
      world: world,
      groundMesh: groundMesh,
      groundOuterMesh: groundOuterMesh,
      nearHills: nearHills,
      farHills: farHills,
      cloudGroup: cloudGroup,
      crates: crateEntries,
      spongeGroup: spongeGroup,
      stageSets: [stage1Group, stage2Group, stage3Group],
      grandEasel: stage3Group.userData.grandEasel
    };
  }

  // ---- E1. Stage 1: Timber-Framed Market Stall with Deep Overhanging Striped Canopy, Shaded Underside & 5 Rafters ----
  function buildStage1StallSet(mats, aoMat, rectAoMat) {
    const g = new THREE.Group();
    const boxAo = rectAoMat || aoMat;
    const darkWood = mats.get('mat_wood_dark_timber');
    const stripeFabric = mats.get('mat_fabric_awning_stripe');
    const undersideFabric = mats.get('mat_fabric_awning_underside') || stripeFabric;

    // Front posts (±2.68, 0.52, h=2.62m) & Rear posts (±2.68, -1.16, h=2.92m)
    const postSpecs = [
      { x: -2.68, z: 0.52, h: 2.62 },
      { x: 2.68, z: 0.52, h: 2.62 },
      { x: -2.68, z: -1.16, h: 2.92 },
      { x: 2.68, z: -1.16, h: 2.92 }
    ];
    postSpecs.forEach(function (ps, idx) {
      const post = new THREE.Mesh(
        createPlankBox(0.16, ps.h, 0.16, 0.022, 0.010, 0.65, 1.8, idx * 0.27, 0.1, 'y', false),
        darkWood
      );
      post.position.set(ps.x, ps.h * 0.5, ps.z);
      g.add(post);

      const plinth = new THREE.Mesh(createBevelBox(0.24, 0.10, 0.24, 0.025, 0.01), mats.get('mat_stone_stepping_slab'));
      plinth.position.set(ps.x, 0.05, ps.z);
      g.add(plinth);

      const pAo = createContactAODisc(boxAo, 0.24, 0.24, 0.005);
      pAo.position.set(ps.x, 0.005, ps.z);
      g.add(pAo);
    });

    // Horizontal Cross-Beams, Side Sloped Tie-Rafters & Diagonal Knee Braces
    const frontHeader = new THREE.Mesh(createPlankBox(5.74, 0.14, 0.15, 0.02, 0.01, 0.35, 1.5, 0.1, 0.2, 'x', false), darkWood);
    frontHeader.position.set(0, 2.55, 0.52);
    const rearHeader = new THREE.Mesh(createPlankBox(5.74, 0.14, 0.15, 0.02, 0.01, 0.35, 1.5, 0.4, 0.5, 'x', true), darkWood);
    rearHeader.position.set(0, 2.86, -1.16);
    g.add(frontHeader, rearHeader);

    [-2.68, 2.68].forEach(function (sx, sIdx) {
      const tieBeam = new THREE.Mesh(createPlankBox(0.14, 0.13, 2.88, 0.02, 0.01, 0.55, 1.5, sIdx * 0.3, 0.2, 'z', false), darkWood);
      tieBeam.position.set(sx, 2.75, 0.08);
      tieBeam.rotation.x = 0.19;
      g.add(tieBeam);

      const braceIn = new THREE.Mesh(createPlankBox(0.68, 0.10, 0.10, 0.015, 0.008, 1.1, 1.6, sIdx * 0.4, 0.1, 'x', false), darkWood);
      const dir = sx < 0 ? 1 : -1;
      braceIn.position.set(sx + dir * 0.26, 2.30, 0.52);
      braceIn.rotation.z = dir * 0.78;
      g.add(braceIn);

      const braceDepth = new THREE.Mesh(createPlankBox(0.10, 0.10, 0.68, 0.015, 0.008, 1.1, 1.6, sIdx * 0.2, 0.3, 'z', false), darkWood);
      braceDepth.position.set(sx, 2.32, 0.25);
      braceDepth.rotation.x = -0.72;
      g.add(braceDepth);
    });

    // Expanded Sagging Striped Canopy (6.26m x 3.12m at y=2.82, z=0.12, rotX=0.19 -> casts scalloped awning shadow across counter!)
    const canopyGroup = new THREE.Group();
    canopyGroup.position.set(0, 2.82, 0.12);
    canopyGroup.rotation.x = 0.19;
    g.add(canopyGroup);

    const canopyW = 6.26;
    const canopyD = 3.12;
    const segX = 36;
    const segZ = 16;
    const roofGeo = new THREE.BoxGeometry(canopyW, 0.055, canopyD, segX, 1, segZ);
    const rPos = roofGeo.attributes.position;
    const rUvs = roofGeo.attributes.uv;

    for (let i = 0; i < rPos.count; i++) {
      const x = rPos.getX(i);
      const y = rPos.getY(i);
      const z = rPos.getZ(i);
      // Gravity sag between the 5 rafters (-2.10, -1.05, 0, +1.05, +2.10) + longitudinal depth sag
      const baySag = Math.abs(x) <= 2.68 ? Math.abs(Math.sin((x / 1.05) * Math.PI)) * 0.048 : 0;
      const depthU = z / (canopyD * 0.5);
      const depthSag = (1.0 - depthU * depthU) * 0.058;
      rPos.setY(i, y - baySag - depthSag);

      rUvs.setXY(i, (x / canopyW + 0.5) * 3.0, (z / canopyD + 0.5) * 1.5);
    }
    roofGeo.computeVertexNormals();

    // 6-face material array: top (+Y, index 2) gets sunlit stripe, bottom (-Y, index 3) gets shaded underside!
    const roofMaterials = [
      stripeFabric,
      stripeFabric,
      stripeFabric,
      undersideFabric,
      stripeFabric,
      stripeFabric
    ];
    const canopyMesh = new THREE.Mesh(roofGeo, roofMaterials);
    canopyGroup.add(canopyMesh);

    // 5 Wooden Rafters underneath canopy fabric enhancing eave underside structural depth
    [-2.10, -1.05, 0, 1.05, 2.10].forEach(function (rx) {
      const rafter = new THREE.Mesh(
        createPlankBox(0.09, 0.09, canopyD - 0.12, 0.015, 0.006, 0.5, 1.6, rx, 0.2, 'z', false),
        darkWood
      );
      rafter.position.set(rx, -0.075, 0);
      canopyGroup.add(rafter);
    });

    // Wavy 3D Scalloped Fabric Valance Skirts (height 0.28m!)
    function createScallopValanceMesh(totalLen, scallopCount, skirtH, uvRepeat) {
      const shape = new THREE.Shape();
      const half = totalLen * 0.5;
      const stepW = totalLen / scallopCount;
      shape.moveTo(-half, 0);
      shape.lineTo(half, 0);
      shape.lineTo(half, -skirtH * 0.42);

      for (let i = scallopCount - 1; i >= 0; i--) {
        const xMid = -half + (i + 0.5) * stepW;
        const xLeft = -half + i * stepW;
        shape.quadraticCurveTo(xMid, -skirtH * 1.28, xLeft, -skirtH * 0.42);
      }
      shape.closePath();

      const vGeo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.026,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.008,
        bevelSegments: 2,
        curveSegments: 8
      });
      const vp = vGeo.attributes.position;
      const vu = new Float32Array(vp.count * 2);
      for (let i = 0; i < vp.count; i++) {
        const vx = vp.getX(i);
        const vy = vp.getY(i);
        vp.setZ(i, vp.getZ(i) + Math.sin(((vx + half) / stepW) * Math.PI) * 0.020 * (-vy / skirtH));
        vu[i * 2] = ((vx + half) / totalLen) * uvRepeat;
        vu[i * 2 + 1] = (vy + skirtH) / skirtH;
      }
      vGeo.setAttribute('uv', new THREE.BufferAttribute(vu, 2));
      vGeo.computeVertexNormals();
      return new THREE.Mesh(vGeo, stripeFabric);
    }

    const frontValance = createScallopValanceMesh(canopyW, 10, 0.28, 3.0);
    frontValance.position.set(0, -0.01, canopyD * 0.5 - 0.02);
    frontValance.rotation.x = -0.19; // hangs plumb with gravity!
    canopyGroup.add(frontValance);

    [-1, 1].forEach(function (dir) {
      const sideValance = createScallopValanceMesh(canopyD, 5, 0.28, 1.5);
      sideValance.position.set(dir * (canopyW * 0.5 - 0.02), -0.01, 0);
      sideValance.rotation.y = dir * Math.PI * 0.5;
      canopyGroup.add(sideValance);
    });

    // Two Hanging Glass Lanterns under Stall Eaves
    [-2.28, 2.28].forEach(function (lx) {
      const lantern = new THREE.Group();
      lantern.position.set(lx, 2.24, 0.52);
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.24, 8), mats.get('mat_metal_wrought_iron'));
      chain.position.y = 0.21;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.115, 0.09, 12), mats.get('mat_metal_wrought_iron'));
      cap.position.y = 0.09;
      const glassBody = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.070, 0.16, 12), mats.get('mat_glass_jar'));
      const flameCore = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), mats.get('mat_vfx_star_flame'));
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.062, 0.03, 12), mats.get('mat_metal_wrought_iron'));
      base.position.y = -0.09;
      lantern.add(chain, cap, glassBody, flameCore, base);
      g.add(lantern);
    });

    // Cozy Oak Barrel beside stall WITH 3 Wrought-Iron Hoops & Vertex Color Grounding
    const barrelGroup = new THREE.Group();
    barrelGroup.position.set(-3.32, 0, -0.35);
    const barrelPts = [
      new THREE.Vector2(0.006, 0),
      new THREE.Vector2(0.32, 0),
      new THREE.Vector2(0.405, 0.38),
      new THREE.Vector2(0.32, 0.76),
      new THREE.Vector2(0.006, 0.76)
    ];
    const barrelGeo = new THREE.LatheGeometry(barrelPts, 28);
    ensureVertexColors(barrelGeo, 1.0, 1.0, 1.0);
    const bPos = barrelGeo.attributes.position;
    const bCol = barrelGeo.attributes.color;
    for (let i = 0; i < bPos.count; i++) {
      const by = bPos.getY(i);
      const bShade = by < 0.22 ? (0.74 + (by / 0.22) * 0.26) : 1.0;
      bCol.setXYZ(i, bShade, bShade, bShade);
    }
    const barrel = new THREE.Mesh(barrelGeo, mats.get('mat_wood_counter_plank_b'));
    barrelGroup.add(barrel);

    [
      { y: 0.12, r: 0.352 },
      { y: 0.38, r: 0.406 },
      { y: 0.64, r: 0.352 }
    ].forEach(function (hp) {
      const hoop = new THREE.Mesh(
        new THREE.CylinderGeometry(hp.r + 0.008, hp.r + 0.008, 0.042, 28, 1, true),
        mats.get('mat_metal_wrought_iron')
      );
      hoop.position.y = hp.y;
      barrelGroup.add(hoop);
    });
    barrelGroup.add(createContactAODisc(aoMat, 0.48, 0.48, 0.005));
    g.add(barrelGroup);

    // 4-Legged Wooden Stool at center guest spot
    const stool = createGuestStool(mats, aoMat, false);
    stool.position.set(0, 0, -1.25);
    g.add(stool);

    enableShadows(g, true, true);
    return g;
  }

  // ---- E4-A. Stage 2: Half-Timbered Terracotta Brick Bistro with True Arched Windows & Deep Overhanging Tile Eave ----
  function buildStage2RestaurantSet(mats, aoMat, rectAoMat) {
    const g = new THREE.Group();
    const boxAo = rectAoMat || aoMat;
    const brickMat = mats.get('mat_brick_terracotta');
    const darkWood = mats.get('mat_wood_dark_timber');

    [-3.75, 3.75].forEach(function (wx) {
      const wall = new THREE.Mesh(createBevelBox(1.48, 3.45, 0.46, 0.05, 0.02), brickMat);
      wall.position.set(wx, 1.72, -2.45);
      g.add(wall);

      const pilaster = new THREE.Mesh(createPlankBox(0.16, 3.50, 0.52, 0.02, 0.01, 0.5, 1.5, wx, 0.1, 'y', false), darkWood);
      pilaster.position.set(wx + (wx < 0 ? 0.68 : -0.68), 1.75, -2.45);
      g.add(pilaster);

      [2.05, 1.52].forEach(function (sy) {
        const shelf = new THREE.Mesh(createPlankBox(1.30, 0.08, 0.34, 0.02, 0.01, 0.9, 1.5, sy, 0.2, 'x', false), darkWood);
        shelf.position.set(wx, sy, -2.14);
        g.add(shelf);
      });

      const wAo = createContactAODisc(boxAo, 0.88, 0.38, 0.005);
      wAo.position.set(wx, 0.005, -2.45);
      g.add(wAo);
    });

    const backWallLower = new THREE.Mesh(createBevelBox(6.30, 1.35, 0.42, 0.05, 0.02), brickMat);
    backWallLower.position.set(0, 0.675, -2.68);
    g.add(backWallLower);

    const backWallAo = createContactAODisc(boxAo, 3.25, 0.36, 0.005);
    backWallAo.position.set(0, 0.005, -2.65);
    g.add(backWallAo);

    const backWallUpper = new THREE.Mesh(createBevelBox(6.30, 2.05, 0.38, 0.05, 0.02), mats.get('mat_stone_castle_pillar'));
    backWallUpper.position.set(0, 2.35, -2.70);
    g.add(backWallUpper);

    [-2.8, 0, 2.8].forEach(function (tx) {
      const vTimber = new THREE.Mesh(createPlankBox(0.15, 2.10, 0.42, 0.02, 0.01, 0.6, 1.6, tx, 0.1, 'y', false), darkWood);
      vTimber.position.set(tx, 2.35, -2.70);
      g.add(vTimber);
    });
    [1.36, 3.34].forEach(function (ty) {
      const hTimber = new THREE.Mesh(createPlankBox(6.36, 0.14, 0.44, 0.02, 0.01, 0.35, 1.6, ty, 0.2, 'x', false), darkWood);
      hTimber.position.set(0, ty, -2.70);
      g.add(hTimber);
    });

    // Two True Arched Bistro Windows (with frameArch + semicircular glowing arch glass pane properly added!)
    [-1.42, 1.42].forEach(function (winX) {
      const winGroup = new THREE.Group();
      winGroup.position.set(winX, 2.08, -2.49);

      const frameRect = new THREE.Mesh(createPlankBox(0.96, 1.00, 0.10, 0.03, 0.012, 0.9, 1.4, winX, 0.1, 'y', false), darkWood);
      const frameArch = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.058, 12, 24, Math.PI), darkWood);
      frameArch.position.set(0, 0.48, 0);
      winGroup.add(frameRect, frameArch);

      const paneGlow = new THREE.Mesh(createBevelBox(0.82, 0.92, 0.12, 0.03, 0.008), mats.get('mat_vfx_star_flame'));
      const archGlassGeo = new THREE.CylinderGeometry(0.41, 0.41, 0.12, 24, 1, false, 0, Math.PI);
      archGlassGeo.rotateZ(Math.PI * 0.5);
      archGlassGeo.rotateY(Math.PI * 0.5);
      const archPaneGlow = new THREE.Mesh(archGlassGeo, mats.get('mat_vfx_star_flame'));
      archPaneGlow.position.set(0, 0.46, 0);
      winGroup.add(paneGlow, archPaneGlow);

      const mullionV = new THREE.Mesh(createBevelBox(0.05, 1.34, 0.14, 0.01, 0.004), darkWood);
      mullionV.position.y = 0.20;
      const mullionH = new THREE.Mesh(createBevelBox(0.86, 0.05, 0.14, 0.01, 0.004), darkWood);
      const mullionArchBar = new THREE.Mesh(createBevelBox(0.84, 0.045, 0.14, 0.01, 0.004), darkWood);
      mullionArchBar.position.y = 0.46;
      winGroup.add(mullionV, mullionH, mullionArchBar);
      g.add(winGroup);
    });

    // Extended Terracotta Tile Overhanging Roof Eave (y = 2.96, z = -0.45, depth = 3.55m -> casts crisp eave shadow onto counter!)
    const eaveGroup = new THREE.Group();
    eaveGroup.position.set(0, 2.96, -0.45);
    eaveGroup.rotation.x = 0.20;
    const eaveSlab = new THREE.Mesh(createBevelBox(8.6, 0.12, 3.55, 0.04, 0.018), brickMat);
    const eaveUnderBoard = new THREE.Mesh(createPlankBox(8.46, 0.06, 3.48, 0.02, 0.008, 0.3, 1.2, 0.1, 0.2, 'x', false), darkWood);
    eaveUnderBoard.position.y = -0.05;
    eaveGroup.add(eaveSlab, eaveUnderBoard);

    // Timber eave rafters underneath Stage 2 overhang
    [-3.2, -1.6, 0, 1.6, 3.2].forEach(function (rx) {
      const eRafter = new THREE.Mesh(createPlankBox(0.11, 0.11, 3.48, 0.015, 0.006, 0.5, 1.5, rx, 0.2, 'z', false), darkWood);
      eRafter.position.set(rx, -0.10, 0);
      eaveGroup.add(eRafter);
    });

    for (let r = 0; r < 15; r++) {
      const rx = -4.06 + r * 0.58;
      const tileRib = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 3.58, 12), brickMat);
      tileRib.rotation.x = Math.PI * 0.5;
      tileRib.position.set(rx, 0.08, 0);
      eaveGroup.add(tileRib);
    }
    g.add(eaveGroup);

    // 16 Refractive Clear Glass Spice Jars + Cork Stoppers
    const jarGeo = new THREE.CylinderGeometry(0.088, 0.096, 0.24, 22);
    const jarInst = new THREE.InstancedMesh(jarGeo, mats.get('mat_glass_jar'), 16);
    const spiceGeo = new THREE.CylinderGeometry(0.068, 0.074, 0.155, 18);
    const spiceInst = new THREE.InstancedMesh(spiceGeo, mats.get('mat_cork_board'), 16);
    const corkGeo = new THREE.CylinderGeometry(0.064, 0.056, 0.048, 16);
    const corkMat = mats.get('mat_cork_board').clone();
    const corkInst = new THREE.InstancedMesh(corkGeo, corkMat, 16);

    const spiceColors = [
      TEX.oklchRgb(0.52, 0.22, 28),
      TEX.oklchRgb(0.76, 0.18, 84),
      TEX.oklchRgb(0.46, 0.15, 138)
    ];
    const dummy = new THREE.Object3D();
    const cTmp = new THREE.Color();

    for (let j = 0; j < 16; j++) {
      const side = j < 8 ? -3.75 : 3.75;
      const localIdx = j % 8;
      const jx = side - 0.46 + (localIdx % 4) * 0.30;
      const jy = 2.21 - Math.floor(localIdx / 4) * 0.53;
      const jz = -2.12;
      const sc = 0.90 + (j % 3) * 0.10;

      dummy.position.set(jx, jy, jz);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      jarInst.setMatrixAt(j, dummy.matrix);

      dummy.position.set(jx, jy - 0.03 * sc, jz);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      spiceInst.setMatrixAt(j, dummy.matrix);

      const spCol = spiceColors[j % 3];
      cTmp.setRGB(spCol[0] / 255, spCol[1] / 255, spCol[2] / 255);
      spiceInst.setColorAt(j, cTmp);

      dummy.position.set(jx, jy + 0.132 * sc, jz);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      corkInst.setMatrixAt(j, dummy.matrix);
    }
    spiceInst.instanceColor.needsUpdate = true;
    g.add(spiceInst, corkInst, jarInst);

    [-1.55, 0, 1.55].forEach(function (sx) {
      const st = createGuestStool(mats, aoMat, false);
      st.position.set(sx, 0, -1.25);
      g.add(st);
    });

    g.visible = false;
    enableShadows(g, true, true);
    return g;
  }

  // ---- E4-B. Stage 3: Royal Banquet Hall with Stone Architraves, Crimson Banners & Balustrade ----
  function buildStage3RoyalSet(mats, aoMat) {
    const g = new THREE.Group();
    const stoneMat = mats.get('mat_stone_castle_pillar');
    const goldMat = mats.get('mat_metal_royal_gold');
    const crimsonMat = mats.get('mat_fabric_royal_carpet');

    const carpetTrim = new THREE.Mesh(createBevelBox(6.76, 0.026, 5.76, 0.09, 0.008), goldMat);
    carpetTrim.position.set(0, 0.013, -0.5);
    const carpet = new THREE.Mesh(createBevelBox(6.52, 0.036, 5.52, 0.08, 0.010), crimsonMat);
    carpet.position.set(0, 0.020, -0.5);
    g.add(carpetTrim, carpet);

    const colCoords = [[-3.8, -1.4], [3.8, -1.4], [-3.8, -3.7], [3.8, -3.7]];
    colCoords.forEach(function (cp) {
      const colPts = [
        new THREE.Vector2(0.01, 0),
        new THREE.Vector2(0.40, 0),
        new THREE.Vector2(0.34, 0.25),
        new THREE.Vector2(0.26, 3.30),
        new THREE.Vector2(0.40, 3.55),
        new THREE.Vector2(0.01, 3.55)
      ];
      const pillar = new THREE.Mesh(new THREE.LatheGeometry(colPts, 28), stoneMat);
      pillar.position.set(cp[0], 0, cp[1]);
      g.add(pillar);

      const goldRing = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.04, 16, 28), goldMat);
      goldRing.rotation.x = Math.PI * 0.5;
      goldRing.position.set(cp[0], 3.25, cp[1]);
      g.add(goldRing);

      const pAo = createContactAODisc(aoMat, 0.55, 0.55, 0.005);
      pAo.position.set(cp[0], 0.005, cp[1]);
      g.add(pAo);

      const banner = new THREE.Group();
      banner.position.set(cp[0] + (cp[0] < 0 ? 0.44 : -0.44), 2.45, cp[1] + 0.12);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.72, 12), goldMat);
      rod.rotation.z = Math.PI * 0.5;
      rod.position.y = 0.58;
      const drapeShape = new THREE.Shape();
      drapeShape.moveTo(-0.28, 0.56);
      drapeShape.lineTo(0.28, 0.56);
      drapeShape.lineTo(0.28, -0.35);
      drapeShape.lineTo(0, -0.62);
      drapeShape.lineTo(-0.28, -0.35);
      drapeShape.closePath();
      const drapeGeo = new THREE.ExtrudeGeometry(drapeShape, { depth: 0.025, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2 });
      applyWorldBoxUVs(drapeGeo, 1.5);
      const drape = new THREE.Mesh(drapeGeo, crimsonMat);
      banner.add(rod, drape);
      g.add(banner);
    });

    const frontArchBeam = new THREE.Mesh(createBevelBox(8.2, 0.28, 0.44, 0.04, 0.015), stoneMat);
    frontArchBeam.position.set(0, 3.68, -1.4);
    const backArchBeam = new THREE.Mesh(createBevelBox(8.2, 0.28, 0.44, 0.04, 0.015), stoneMat);
    backArchBeam.position.set(0, 3.68, -3.7);
    g.add(frontArchBeam, backArchBeam);

    [-3.8, 3.8].forEach(function (sx) {
      const sideArchBeam = new THREE.Mesh(createBevelBox(0.44, 0.28, 2.75, 0.04, 0.015), stoneMat);
      sideArchBeam.position.set(sx, 3.68, -2.55);
      const vaultArc = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.12, 14, 26, Math.PI), stoneMat);
      vaultArc.rotation.y = Math.PI * 0.5;
      vaultArc.position.set(sx, 2.95, -2.55);
      g.add(sideArchBeam, vaultArc);
    });

    [-2.55, 2.55].forEach(function (bx) {
      const plinthRail = new THREE.Mesh(createBevelBox(2.15, 0.12, 0.28, 0.02, 0.01), stoneMat);
      plinthRail.position.set(bx, 0.06, -4.15);
      const topRail = new THREE.Mesh(createBevelBox(2.20, 0.11, 0.32, 0.03, 0.012), stoneMat);
      topRail.position.set(bx, 0.86, -4.15);
      g.add(plinthRail, topRail);

      for (let k = -2; k <= 2; k++) {
        const balPts = [
          new THREE.Vector2(0.01, 0.10),
          new THREE.Vector2(0.075, 0.12),
          new THREE.Vector2(0.045, 0.28),
          new THREE.Vector2(0.088, 0.48),
          new THREE.Vector2(0.048, 0.72),
          new THREE.Vector2(0.072, 0.82),
          new THREE.Vector2(0.01, 0.82)
        ];
        const baluster = new THREE.Mesh(new THREE.LatheGeometry(balPts, 16), stoneMat);
        baluster.position.set(bx + k * 0.42, 0, -4.15);
        g.add(baluster);
      }
    });

    const chandelier = new THREE.Group();
    chandelier.position.set(0, 3.58, -1.1);
    const chainRod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.45, 12), goldMat);
    chainRod.position.y = 0.22;
    const ringOuter = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.045, 16, 32), goldMat);
    ringOuter.rotation.x = Math.PI * 0.5;
    const ringInner = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.032, 14, 24), goldMat);
    ringInner.rotation.x = Math.PI * 0.5;
    ringInner.position.y = 0.18;
    chandelier.add(chainRod, ringOuter, ringInner);
    for (let c = 0; c < 8; c++) {
      const a = (c / 8) * Math.PI * 2;
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.03, 0.05, 12), goldMat);
      cup.position.set(Math.cos(a) * 0.88, 0.04, Math.sin(a) * 0.88);
      const wax = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 0.10, 12), mats.get('mat_fur_cream_white'));
      wax.position.set(Math.cos(a) * 0.88, 0.10, Math.sin(a) * 0.88);
      const candle = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 12), mats.get('mat_vfx_star_flame'));
      candle.scale.set(0.75, 1.35, 0.75);
      candle.position.set(Math.cos(a) * 0.88, 0.18, Math.sin(a) * 0.88);
      chandelier.add(cup, wax, candle);
    }
    g.add(chandelier);

    [-2.15, -0.72, 0.72, 2.15].forEach(function (sx, idx) {
      const isThrone = idx === 1;
      const st = createGuestStool(mats, aoMat, isThrone);
      st.position.set(sx, 0, -1.32);
      g.add(st);
    });

    const grandEasel = createGrandEaselGroup(mats, aoMat);
    grandEasel.position.set(0, 0, -3.55);
    g.add(grandEasel);

    g.visible = false;
    enableShadows(g, true, true);
    g.userData.grandEasel = grandEasel;
    return g;
  }

  // ---- E2. Guest Stool (Seat top strictly y = 0.41m!) + 4 Per-Leg Grounding AO Discs ----
  function createGuestStool(mats, aoMat, isRoyalThrone) {
    const g = new THREE.Group();

    if (isRoyalThrone) {
      const goldMat = mats.get('mat_metal_royal_gold');
      const velvetMat = mats.get('mat_fabric_royal_carpet');

      [[-0.28, -0.24], [0.28, -0.24], [-0.28, 0.24], [0.28, 0.24]].forEach(function (lp) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.038, 0.32, 16), goldMat);
        leg.position.set(lp[0], 0.16, lp[1]);
        const pawFoot = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 12), goldMat);
        pawFoot.scale.set(1.0, 0.65, 1.25);
        pawFoot.position.set(lp[0], 0.025, lp[1] + 0.015);
        const legAo = createContactAODisc(aoMat, 0.085, 0.085, 0.026);
        legAo.position.set(lp[0], 0.026, lp[1] + 0.012);
        g.add(leg, pawFoot, legAo);
      });

      const seatFrame = new THREE.Mesh(createBevelBox(0.72, 0.07, 0.62, 0.04, 0.015), goldMat);
      seatFrame.position.y = 0.31;
      const cushion = new THREE.Mesh(createBevelBox(0.66, 0.10, 0.56, 0.05, 0.022), velvetMat);
      cushion.position.y = 0.36;
      g.add(seatFrame, cushion);

      [-0.33, 0.33].forEach(function (ax) {
        const armPost = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.24, 14), goldMat);
        armPost.position.set(ax, 0.46, 0.18);
        const armRail = new THREE.Mesh(createBevelBox(0.09, 0.06, 0.52, 0.025, 0.012), goldMat);
        armRail.position.set(ax, 0.58, -0.02);
        const armPad = new THREE.Mesh(createBevelBox(0.07, 0.035, 0.36, 0.015, 0.008), velvetMat);
        armPad.position.set(ax, 0.615, -0.02);
        const scrollKnob = new THREE.Mesh(new THREE.SphereGeometry(0.052, 14, 12), goldMat);
        scrollKnob.position.set(ax, 0.58, 0.24);
        g.add(armPost, armRail, armPad, scrollKnob);
      });

      const backFrame = new THREE.Mesh(createBevelBox(0.76, 0.96, 0.11, 0.08, 0.028), goldMat);
      backFrame.position.set(0, 0.86, -0.28);
      const backCushion = new THREE.Mesh(createBevelBox(0.58, 0.76, 0.06, 0.05, 0.018), velvetMat);
      backCushion.position.set(0, 0.85, -0.23);
      g.add(backFrame, backCushion);

      [-0.32, 0, 0.32].forEach(function (fx, fi) {
        const finial = new THREE.Mesh(new THREE.SphereGeometry(fi === 1 ? 0.075 : 0.055, 16, 12), goldMat);
        finial.position.set(fx, fi === 1 ? 1.40 : 1.36, -0.28);
        g.add(finial);
      });

      g.add(createContactAODisc(aoMat, 0.46, 0.44, 0.025));
      return g;
    }

    // Stages 1 & 2: 4 Splayed Turned Wood Legs + 4 Individual Foot Contact AO Discs!
    const darkWood = mats.get('mat_wood_dark_timber');
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const legPivot = new THREE.Group();
      legPivot.rotation.y = -ang;
      const legMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.024, 0.35, 14), darkWood);
      legMesh.position.set(0.20, 0.165, 0);
      legMesh.rotation.z = 0.21;
      legPivot.add(legMesh);
      g.add(legPivot);

      // Small dense contact shadow disc right under each splayed stool foot (r_foot ≈ 0.235m)
      const footAo = createContactAODisc(aoMat, 0.068, 0.068, 0.006);
      footAo.position.set(Math.cos(ang) * 0.235, 0.006, Math.sin(ang) * 0.235);
      g.add(footAo);
    }

    const underPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.24, 0.045, 24), darkWood);
    underPlate.position.y = 0.315;
    const footRing = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.018, 12, 26), darkWood);
    footRing.rotation.x = Math.PI * 0.5;
    footRing.position.y = 0.135;
    g.add(underPlate, footRing);

    const cushionPts = [
      new THREE.Vector2(0.008, 0.32),
      new THREE.Vector2(0.30, 0.32),
      new THREE.Vector2(0.325, 0.365),
      new THREE.Vector2(0.295, 0.405),
      new THREE.Vector2(0.22, 0.410),
      new THREE.Vector2(0.008, 0.410)
    ];
    const cushion = new THREE.Mesh(
      new THREE.LatheGeometry(cushionPts, 28),
      mats.get('mat_fabric_awning_stripe')
    );
    g.add(cushion);

    for (let t = 0; t < 10; t++) {
      const ta = (t / 10) * Math.PI * 2;
      const tack = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), mats.get('mat_metal_royal_gold'));
      tack.position.set(Math.cos(ta) * 0.322, 0.345, Math.sin(ta) * 0.322);
      g.add(tack);
    }

    g.add(createContactAODisc(aoMat, 0.36, 0.36, 0.004));
    return g;
  }

  const ModelsModule = Object.freeze({
    mergeBufferGeometriesSimple: mergeBufferGeometriesSimple,
    applyPlankUVs: applyPlankUVs,
    createBevelBox: createBevelBox,
    createPlaqueGeometry: createPlaqueGeometry,
    createCopperPotGroup: createCopperPotGroup,
    createServingPlateGroup: createServingPlateGroup,
    createIngredientMesh: createIngredientMesh,
    createDishMesh: createDishMesh,
    createAnimalRig: createAnimalRig,
    createCardCollectionBoard: createCardCollectionBoard,
    createKitchenMessNodes: createKitchenMessNodes,
    createFlowerPlanterGroup: createFlowerPlanterGroup,
    createGrandEaselGroup: createGrandEaselGroup,
    createOrganicTreeTrunkGeometry: createOrganicTreeTrunkGeometry,
    createLayeredWoodlandShrubGeometry: createLayeredWoodlandShrubGeometry,
    buildWorldEnvironment: buildWorldEnvironment
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ModelsModule;
  }
  root.HentekoModels = ModelsModule;
})(typeof window !== 'undefined' ? window : globalThis);
