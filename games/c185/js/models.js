/**
 * js/models.js
 * High-Craft True-3D Geometry Builders (Three.js r128 compatible, zero CapsuleGeometry):
 * - Plank-directional grain UVs (applyPlankUVs) & organic sculpted meshes
 * - Multi-plank workbench counter (4 top planks, 12 tongue-and-groove vertical slats, dark toe-kick)
 * - 6 Open slatted market crates lined with dark burlap & 7-item bountiful piles
 * - 6 Distinctly colored & sculpted Animal Rigs (legs, tails, glossy eyes, brows, 2-state mouths)
 * - 2-layer Courtyard & Rolling Meadow terrain, Stepping-stone forest path, Grass tufts, Leaves
 * - Non-grid organic Woodland with root flares, crooked forked trunks, asymmetric foliage & distant Hills/Clouds
 * - Detailed Stage 1 Stall (4 posts, braces, sagging scalloped awning, lanterns), Stage 2 Brick Bistro, Stage 3 Royal Hall
 */
(function (root) {
  'use strict';

  const TEX = root.HentekoTextures;

  // Deterministic PRNG for model placement & organic vertex sculpting
  function makeRng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  // Merge multiple non-indexed/indexed BufferGeometries with position, normal, uv into one single BufferGeometry
  function mergeBufferGeometriesSimple(geos) {
    const clean = geos.map(function (g) {
      const gi = g.index ? g.toNonIndexed() : g.clone();
      gi.computeVertexNormals();
      return gi;
    });

    let totalVerts = 0;
    clean.forEach(function (g) {
      totalVerts += g.attributes.position.count;
    });

    const posArr = new Float32Array(totalVerts * 3);
    const normArr = new Float32Array(totalVerts * 3);
    const uvArr = new Float32Array(totalVerts * 2);

    let offset = 0;
    clean.forEach(function (g) {
      const p = g.attributes.position;
      const n = g.attributes.normal;
      const u = g.attributes.uv;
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
      }
      offset += p.count;
    });

    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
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
    return applyWorldBoxUVs(geo, uvScale || 0.85);
  }

  function createPlankBox(w, h, d, radius, bevel, scaleLong, scaleCross, offU, offV, grainAxis, flipU) {
    const geo = createBevelBox(w, h, d, radius, bevel, 1.0);
    return applyPlankUVs(geo, scaleLong, scaleCross, offU, offV, grainAxis, flipU);
  }

  // Planar front-facing UV box for illustrated plaques (speech bubbles & picture cards)
  function createPlaqueGeometry(w, h, d, radius) {
    const b = Math.min(0.018, d * 0.3);
    const innerW = Math.max(0.04, w - 2 * b);
    const innerH = Math.max(0.04, h - 2 * b);
    const r = Math.min(radius || 0.06, Math.min(innerW, innerH) * 0.42);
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
      depth: Math.max(0.01, d - 2 * b),
      bevelEnabled: true,
      bevelThickness: b,
      bevelSize: b,
      bevelSegments: 3,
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
    const geo = new THREE.PlaneGeometry(rx * 2, rz * 2);
    const m = new THREE.Mesh(geo, aoMat);
    m.rotation.x = -Math.PI * 0.5;
    m.position.y = yPos !== undefined ? yPos : 0.006;
    m.renderOrder = 1;
    return m;
  }

  // -------------------------------------------------------------------------
  // 2. LatheGeometry Utensils (Hammered Copper Pot + Glowing Embers, Porcelain Plate)
  // -------------------------------------------------------------------------
  function createCopperPotGroup(mats, aoMat) {
    const group = new THREE.Group();
    const pts = [
      new THREE.Vector2(0.006, 0.03),
      new THREE.Vector2(0.32, 0.03),
      new THREE.Vector2(0.42, 0.13),
      new THREE.Vector2(0.44, 0.30),
      new THREE.Vector2(0.39, 0.44),
      new THREE.Vector2(0.45, 0.48),
      new THREE.Vector2(0.42, 0.51),
      new THREE.Vector2(0.36, 0.45),
      new THREE.Vector2(0.35, 0.10),
      new THREE.Vector2(0.006, 0.10)
    ];
    const potGeo = new THREE.LatheGeometry(pts, 36);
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

    // Glowing stove charcoal / embers bed underneath the trivet (y = 0.015m)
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
      bracket.position.set(dir * 0.425, 0.34, 0);
      group.add(bracket);

      const h = new THREE.Mesh(
        new THREE.TorusGeometry(0.095, 0.024, 16, 26, Math.PI * 1.15),
        mats.get('mat_metal_wrought_iron')
      );
      h.position.set(dir * 0.43, 0.35, 0);
      h.rotation.z = dir * -Math.PI * 0.45;
      group.add(h);
    });

    // Dynamic simmering soup surface inside pot
    const liquidMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.365, 0.365, 0.04, 32),
      mats.get('mat_liquid_soup_gold')
    );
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

    group.add(createContactAODisc(aoMat, 0.56, 0.56, 0.004));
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
  // 3. Six Distinct, Tactile 3D Ingredient Models
  // -------------------------------------------------------------------------
  function createIngredientMesh(id, mats) {
    const g = new THREE.Group();
    if (id === 'tomato') {
      // Slightly ribbed heirloom-style plump glossy tomato + curled calyx sepals + stem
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
      // Aged Emmental cheese wedge with 4 sunken darker-walled cheese holes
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

      // 4 Sunken dark-amber cheese holes on top & sides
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
      // Tapered curved glossy red chili pepper (custom tapered rings instead of uniform sausage tube)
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
      // Twisted pastel spiral pillow cylinder (replaces v1's 4-sphere blob)
      const cylGeo = new THREE.CylinderGeometry(0.108, 0.108, 0.22, 28, 12, false);
      const pos = cylGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const ny = y / 0.11; // -1..+1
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
      // rainbow_shroom: bulbous organic stem + underside white gill ring + rainbow cap with plump white spots
      const stemPts = [
        new THREE.Vector2(0.004, -0.13),
        new THREE.Vector2(0.068, -0.12),
        new THREE.Vector2(0.072, -0.06),
        new THREE.Vector2(0.048, 0.02),
        new THREE.Vector2(0.004, 0.03)
      ];
      const stem = new THREE.Mesh(new THREE.LatheGeometry(stemPts, 24), mats.get('mat_fur_cream_white'));
      g.add(stem);

      // Underside gill disc with radial ridges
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

      // Plump raised white mushroom spots on cap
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
  // 4. Twelve Distinct 3D Finished Dish Models
  // -------------------------------------------------------------------------
  function createDishMesh(dishSpec, mats) {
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

      const soupTop = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.245, 0.03, 28), mats.get(liqMatName));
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

    enableShadows(g, true, true);
    return g;
  }

  // -------------------------------------------------------------------------
  // 5. Six Expressive, Distinctly Colored & Sculpted 3D Animal Rigs
  //    (All 6 have legs, tails, glossy eyes, brows, and 2-state mouths!)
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

    // Species-proportioned Lathe torso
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

    // Frog dorsal dark-olive spots on back/shoulders
    if (species === 'frog') {
      [[-0.18, 0.44, -0.22, 0.075], [0.19, 0.40, -0.24, 0.068], [0.0, 0.28, -0.34, 0.085]].forEach(function (sp) {
        const spot = new THREE.Mesh(new THREE.SphereGeometry(sp[3], 14, 12), mats.get('mat_foliage_green'));
        spot.scale.set(1.1, 0.45, 1.1);
        spot.position.set(sp[0], sp[1], sp[2]);
        animPivot.add(spot);
      });
    }

    // Rabbit sky-blue neckerchief scarf ring separating head & torso cleanly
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

    // Seated Legs & Paws / Hooves / Webbed Feet resting forward on stool cushion (y = 0.07, z = +0.26)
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
        // Cloven dark-coral hooves
        [-0.026, 0.026].forEach(function (hx) {
          const hoof = new THREE.Mesh(createBevelBox(0.044, 0.055, 0.075, 0.012, 0.006), mats.get('mat_skin_pig_snout'));
          hoof.position.set(hx, -0.015, 0.11);
          legGrp.add(hoof);
        });
      } else {
        // Bear, Rabbit, Lion King: plump seated paw + contrasting paw pad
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

    // Species Tails on back of torso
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

    // Arms / Flippers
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

    // Head Group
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

    // Penguin heart-shaped white face mask so glossy black eyes pop with crisp contrast!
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

    // Frog lemon-yellow throat/lower jaw highlight
    if (species === 'frog') {
      const throat = new THREE.Mesh(new THREE.SphereGeometry(0.26, 22, 18), bellyMat);
      throat.scale.set(1.18, 0.54, 0.92);
      throat.position.set(0, -0.10, 0.11);
      headGroup.add(throat);
    }

    // Glossy Corneal Eyes (dual specular glints) & Expressive 3D Eyebrow Arcs (browL, browR)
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

      // Primary + secondary corneal catchlight spheres
      const glintBig = new THREE.Mesh(new THREE.SphereGeometry(0.017, 12, 10), creamMat);
      glintBig.position.set(eyeX - 0.015, eyeY + 0.018, eyeZ + 0.040);
      const glintSmall = new THREE.Mesh(new THREE.SphereGeometry(0.009, 10, 8), creamMat);
      glintSmall.position.set(eyeX + 0.016, eyeY - 0.014, eyeZ + 0.043);
      headGroup.add(glintBig, glintSmall);

      // 3D Brow Pivot & Curved Brow Arc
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

    // Rosy Cheeks
    const cheekL = new THREE.Mesh(new THREE.SphereGeometry(0.072, 20, 16), mats.get('mat_flower_pink'));
    cheekL.scale.set(1.1, 0.85, 0.65);
    cheekL.position.set(species === 'frog' ? -0.28 : -0.225, species === 'frog' ? 0.01 : -0.04, 0.235);
    const cheekR = cheekL.clone();
    cheekR.position.x = -cheekL.position.x;
    headGroup.add(cheekL, cheekR);

    // 2-State Expressive 3D Mouth Groups (mouthCalm & mouthOpen — mandatory on ALL 6 species!)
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

    // Species-specific Muzzles, Ears, Noses, Mouths & Morph Props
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

        // Honey-tan inner ear cup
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
      // Warm biscuit-cream outer ears + distinct recessed rose-pink inner ear hollows!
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

      // Plump cream-white double muzzle puffs + rose-pink nose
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
      // Wide amphibian smile (calm) vs big joyful frog laugh (open)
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
      // Oval coral snout disc + 2 dark nostril hollows + forward-folded floppy ears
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

        // Forward-folded floppy ear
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
      // Split upper & lower 3D orange beak (closed in mouthCalm, wide open with pink tongue in mouthOpen!)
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
      // Royal crimson velvet cape + white ermine collar trim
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

      // Round lion ears poking out + white whisker pads + triangular dark nose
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

      // Two-layer sculpted royal mane (dark inner ring L=0.30 + rich outer ring L=0.44)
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

      // Jewelled Golden Royal Crown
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

    // Mega Rainbow Afro Group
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

    // Comical Cartoon Star-Flame Breath Cone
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

    // Floating 3D Speech Bubble Plaque above head (tail points cleanly downward toward guest!)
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

    // Dual-level Contact AO (eliminates floating halo disc around stool!)
    // (1) Seat cushion contact AO at local y = 0.055 -> world y = 0.415m on stool cushion top (0.41m)
    const seatContactMat = aoMat.clone();
    seatContactMat.name = 'mat_fx_contact_ao';
    const seatAODisc = createContactAODisc(seatContactMat, 0.27, 0.27, 0.055);
    rootGroup.add(seatAODisc);

    // (2) Ground-level shadow anchor at local y = -0.354 -> world y = 0.006m on courtyard stone
    const groundAODisc = createContactAODisc(aoMat, 0.44, 0.44, -0.354);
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
  // 6. Three Visible Accumulations (6 Cards, 16 Organic Mess Splats, 12 Flowers + Arch)
  // -------------------------------------------------------------------------
  function createCardCollectionBoard(mats, aoMat) {
    const group = new THREE.Group();
    const frame = new THREE.Mesh(
      createPlankBox(1.56, 1.18, 0.10, 0.06, 0.02, 0.42, 0.9, 0.15, 0.2, 'x', false),
      mats.get('mat_wood_dark_timber')
    );
    frame.position.y = 0.66;
    group.add(frame);

    const cork = new THREE.Mesh(createBevelBox(1.40, 1.02, 0.11, 0.04, 0.01), mats.get('mat_cork_board'));
    cork.position.set(0, 0.66, 0.015);
    group.add(cork);

    [-0.56, 0.56].forEach(function (lx) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.42, 20), mats.get('mat_wood_dark_timber'));
      leg.position.set(lx, 0.21, 0);
      group.add(leg);

      const footBlock = new THREE.Mesh(
        createPlankBox(0.14, 0.04, 0.28, 0.015, 0.008, 1.2, 1.2, lx, 0, 'z', false),
        mats.get('mat_wood_dark_timber')
      );
      footBlock.position.set(lx, 0.02, 0);
      group.add(footBlock);
    });

    const speciesOrder = ['bear', 'rabbit', 'frog', 'pig', 'penguin', 'lion_king'];
    const cardMeshes = {};
    const cardGeo = createPlaqueGeometry(0.38, 0.40, 0.035, 0.04);

    speciesOrder.forEach(function (sp, idx) {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const cx = (col - 1) * 0.44;
      const cy = 0.88 - row * 0.45;

      const cardGroup = new THREE.Group();
      cardGroup.position.set(cx, cy, 0.085);
      cardGroup.rotation.z = ((idx % 2 === 0) ? -1 : 1) * 0.045;

      const mesh = new THREE.Mesh(cardGeo, mats.get('mat_card_' + sp + '_slot'));
      mesh.userData = { interactType: 'CARD_SLOT', species: sp };
      cardGroup.add(mesh);

      const pin = new THREE.Mesh(new THREE.SphereGeometry(0.032, 18, 14), mats.get('mat_food_tomato'));
      pin.position.set(0, 0.16, 0.025);
      pin.visible = false;
      cardGroup.add(pin);

      group.add(cardGroup);
      cardMeshes[sp] = { group: cardGroup, mesh: mesh, pin: pin, unlocked: false };
    });

    group.add(createContactAODisc(aoMat, 0.84, 0.34, 0.005));
    enableShadows(group, true, true);
    group.userData.cards = cardMeshes;
    return group;
  }

  // Organic 7-9 Lobe Extruded Splash Splat Geometry (replaces squashed spheres!)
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

  // 16 Organic Asymmetric Kitchen Mess Splats (aligned onto countertop y = 0.942m & floor y = 0.012m)
  function createKitchenMessNodes(mats) {
    const group = new THREE.Group();
    const nodes = [];
    const slotCoords = [
      // Countertop spots (strictly seated on y = 0.942m top plank surface!)
      { x: -0.95, y: 0.942, z: 0.82, type: 'SAUCE_SPLASH' },
      { x: -0.42, y: 0.942, z: 1.24, type: 'FLOUR_PUFF' },
      { x: 0.38, y: 0.942, z: 1.26, type: 'SOAP_FOAM' },
      { x: 0.98, y: 0.942, z: 0.78, type: 'RAINBOW_DUST' },
      { x: -1.42, y: 0.942, z: 1.05, type: 'SOAP_FOAM' },
      { x: 1.36, y: 0.942, z: 1.10, type: 'SAUCE_SPLASH' },
      { x: 0.02, y: 0.942, z: 0.58, type: 'FLOUR_PUFF' },
      { x: 0.66, y: 0.942, z: 0.60, type: 'RAINBOW_DUST' },
      // Front courtyard floor spots (y = 0.010m)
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

  // 12 Regular-Customer Flowers + 4-Tier Vine Arch Planter
  function createFlowerPlanterGroup(mats, aoMat) {
    const group = new THREE.Group();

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

    // Slatted wooden planter trough with dark soil fill
    const box = new THREE.Mesh(
      createPlankBox(0.88, 0.24, 0.38, 0.04, 0.016, 0.7, 1.4, 0.31, 0.18, 'x', false),
      mats.get('mat_wood_crate_slat_b')
    );
    box.position.set(0.22, 0.12, 0);
    group.add(box);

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

      // Pair of stem leaves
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

    group.add(createContactAODisc(aoMat, 0.72, 0.34, 0.005));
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
  // 8. Environment Helpers: Terrain Height, Organic Trunks, Grass, Leaves, Hills
  // -------------------------------------------------------------------------
  function terrainHeightAt(x, z) {
    const r = Math.hypot(x, z);
    if (r <= 6.0) return -0.02;
    const t = Math.min(1.0, (r - 6.0) / 22.0);
    const smooth = t * t * (3 - 2 * t);
    // Keep center forest path corridor (x in -1.5..+2.0, z < 0) gently depressed so path reads cleanly
    const pathCorridor = z < -4.0 ? Math.exp(-Math.pow((x - 0.35) / 2.6, 2)) * 0.45 : 0;
    const undulation =
      0.52 * Math.sin(x * 0.21 + 0.4) * Math.cos(z * 0.19 - 0.3) +
      0.34 * Math.sin(x * 0.43 - z * 0.31 + 1.2) +
      0.65;
    return -0.02 + smooth * Math.max(0.18, (0.25 + undulation * 0.85) - pathCorridor);
  }

  // Organic Tree Trunk with Buttress Root Flare, S-bend & 2-3 Forked Upper Limbs
  function createOrganicTreeTrunkGeometry(variantSeed) {
    const trunkGeo = new THREE.CylinderGeometry(0.13, 0.36, 2.5, 18, 10, false);
    trunkGeo.translate(0, 1.25, 0); // Base at y = 0.0, top at y = 2.5
    const pos = trunkGeo.attributes.position;
    const phase = variantSeed * 2.1;

    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      const ang = Math.atan2(z, x);

      // Buttress root flare at y = 0.0..0.48m (expands up to ~0.48m radius with 5 root lobes)
      if (y < 0.52) {
        const rootT = 1.0 - (y / 0.52);
        const buttress = 1.0 + rootT * rootT * (0.34 + 0.22 * Math.cos(ang * 5 + phase));
        x *= buttress;
        z *= buttress;
      }

      // Natural S-bend along trunk height
      const bendX = Math.sin(y * 1.35 + phase) * 0.095 - Math.sin(phase) * 0.095;
      const bendZ = Math.cos(y * 1.15 + phase * 0.7) * 0.065 - Math.cos(phase * 0.7) * 0.065;
      pos.setXYZ(i, x + bendX, y, z + bendZ);
    }

    // Add 2 or 3 forked primary limbs reaching out from y = 1.65..2.35m
    const parts = [trunkGeo];
    const branchSpecs = variantSeed % 2 === 0
      ? [
        { y0: 1.78, angY: 0.35, tiltZ: -0.68, len: 1.05, r0: 0.105, r1: 0.055 },
        { y0: 2.02, angY: 2.75, tiltZ: -0.62, len: 0.95, r0: 0.095, r1: 0.048 },
        { y0: 2.15, angY: 4.80, tiltZ: -0.55, len: 0.82, r0: 0.085, r1: 0.044 }
      ]
      : [
        { y0: 1.70, angY: 1.10, tiltZ: -0.72, len: 1.12, r0: 0.110, r1: 0.052 },
        { y0: 1.98, angY: 3.95, tiltZ: -0.60, len: 0.98, r0: 0.098, r1: 0.048 }
      ];

    branchSpecs.forEach(function (bs) {
      const bGeo = new THREE.CylinderGeometry(bs.r1, bs.r0, bs.len, 12, 4, false);
      bGeo.translate(0, bs.len * 0.5, 0);
      bGeo.rotateZ(bs.tiltZ);
      bGeo.rotateY(bs.angY);
      const bxOff = Math.sin(bs.y0 * 1.35 + phase) * 0.095 - Math.sin(phase) * 0.095;
      const bzOff = Math.cos(bs.y0 * 1.15 + phase * 0.7) * 0.065 - Math.cos(phase * 0.7) * 0.065;
      bGeo.translate(bxOff, bs.y0, bzOff);
      parts.push(bGeo);
    });

    return mergeBufferGeometriesSimple(parts);
  }

  // Sculpted High-Subdivision Organic Foliage Cluster (Icosahedron detail=3 -> smooth natural leaf boughs, zero raw spheres & zero flat low-poly facets!)
  function createOrganicFoliageClusterGeometry() {
    const geo = new THREE.SphereGeometry(0.88, 22, 16);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const bump =
        1.0 +
        0.12 * Math.sin(x * 3.8 + 0.5) * Math.cos(z * 3.6 - 0.3) +
        0.08 * Math.cos(y * 4.6 + x * 2.5) +
        0.05 * Math.sin(z * 5.8 - y * 3.2);
      pos.setXYZ(i, x * bump * 1.14, y * bump * 0.84, z * bump * 1.10);
    }
    geo.computeVertexNormals();
    return geo;
  }

  // 3-Blade Curved Tapered Grass Tuft Clump Geometry (height ~0.22m, zero discs!)
  function createGrassTuftGeometry() {
    const blades = [];
    for (let b = 0; b < 4; b++) {
      const h = 0.19 + (b % 2) * 0.055;
      const blade = new THREE.ConeGeometry(0.032, h, 4, 4);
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
      blades.push(blade);
    }
    return mergeBufferGeometriesSimple(blades);
  }

  // Stemmed 5-Petal Wildflower Geometry emerging from grass clumps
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

  // Curled Fallen Forest Leaf Geometry (0.13m x 0.075m x 0.008m)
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

  // Distant Mountain/Hill Ring Mesh with Vertex Colors for Atmospheric Perspective
  function createDistantHillRingMesh(radius, minH, maxH, seed, mat) {
    const segsR = 96;
    const segsY = 8;
    const geo = new THREE.CylinderGeometry(radius, radius + 3.5, 1.0, segsR, segsY, true);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const yNorm = pos.getY(i) + 0.5; // 0..1
      const z = pos.getZ(i);
      const ang = Math.atan2(z, x);

      const ridge =
        0.50 +
        0.26 * Math.sin(ang * 5 + seed) +
        0.15 * Math.cos(ang * 9 - seed * 1.4) +
        0.09 * Math.sin(ang * 15 + seed * 0.7);
      const h = minH + ridge * (maxH - minH);
      // Taper gently in front behind camera so focus is on northern horizon
      const backWeight = z < 4.0 ? 1.0 : Math.max(0.25, 1.0 - (z - 4.0) / (radius * 0.9));
      const finalY = -0.6 + yNorm * h * backWeight;
      pos.setY(i, finalY);

      // Darker forest base, slightly mist-lit ridge crest
      const cShade = 0.68 + yNorm * 0.34;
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
  function buildWorldEnvironment(scene, mats, aoMat) {
    const world = new THREE.Group();
    scene.add(world);
    const rng = makeRng(2026);
    const dummy = new THREE.Object3D();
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
      // Bake rich woodland canopy shade under the rear tree belt (r = 7.0..14.5m, z < 0)
      let shade = 1.0;
      if (z < 0.5 && r > 5.8 && r < 15.5) {
        const ringT = 1.0 - Math.abs(r - 10.2) / 5.2;
        shade = 1.0 - Math.max(0, ringT) * 0.38;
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

    // ---- A2. Irregular Voronoi Flagstone Courtyard Slab (r ≈ 5.5m, organic rim & world XZ UVs) ----
    const padGeo = new THREE.CylinderGeometry(5.5, 5.65, 0.08, 64, 1);
    padGeo.translate(0, -0.04, 0); // Top surface strictly at y = 0.00m
    const pPos = padGeo.attributes.position;
    const pUvs = new Float32Array(pPos.count * 2);
    const pColors = new Float32Array(pPos.count * 3);

    for (let i = 0; i < pPos.count; i++) {
      let x = pPos.getX(i);
      let y = pPos.getY(i);
      let z = pPos.getZ(i);
      const r = Math.hypot(x, z);
      const ang = Math.atan2(z, x);

      if (r > 2.2) {
        const wobble =
          0.20 * Math.sin(ang * 5 + 0.7) +
          0.11 * Math.cos(ang * 9 - 1.2) +
          0.06 * Math.sin(ang * 13 + 2.1);
        const scaleR = (r + wobble * (r / 5.5)) / Math.max(0.001, r);
        x *= scaleR;
        z *= scaleR;
        if (r > 5.15 && y > -0.02) {
          y = -0.028; // Subtle organic edge bevel into meadow soil
        }
      }
      pPos.setXYZ(i, x, y, z);

      // World XZ planar projection (3.4m tile period -> stones are realistic 0.35..0.75m)
      pUvs[i * 2] = x / 3.4 + 0.5;
      pUvs[i * 2 + 1] = z / 3.4 + 0.5;

      // Grounded wear darkening beneath workbench & guest stools (r < 2.7m)
      const wearDist = Math.hypot(x * 0.75, z - 0.15);
      const wearFactor = wearDist < 2.7 ? (0.82 + 0.18 * (wearDist / 2.7)) : 1.0;
      pColors[i * 3] = wearFactor;
      pColors[i * 3 + 1] = wearFactor;
      pColors[i * 3 + 2] = wearFactor;
    }
    padGeo.setAttribute('uv', new THREE.BufferAttribute(pUvs, 2));
    padGeo.setAttribute('color', new THREE.BufferAttribute(pColors, 3));
    padGeo.computeVertexNormals();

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
        // S-curve forest path from z = -11.5m into courtyard edge z = -4.8m
        const t = i / 12;
        sz = -11.5 + t * 6.7;
        sx = 0.35 + Math.sin(t * Math.PI * 1.85) * 0.85 + (i % 2 === 0 ? -0.16 : 0.16);
        sy = terrainHeightAt(sx, sz) + 0.025;
        rotY = Math.cos(t * Math.PI * 1.85) * 0.35 + (rng() - 0.5) * 0.6;
        scX = 1.05 + rng() * 0.45;
        scZ = 0.95 + rng() * 0.35;
      } else {
        // Natural mossy curb fieldstones tucked along the courtyard rim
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

    // ---- B1. Non-Grid Organic Woodland (24 Trees in 3 Natural Groves, 2 Branching Trunk Variants) ----
    const treePlacements = [
      // Left Grove (9 trees: x in [-11.5, -3.8], z in [-3.4, -11.8])
      { x: -4.4, z: -3.7 }, { x: -6.3, z: -4.4 }, { x: -8.6, z: -3.8 },
      { x: -5.4, z: -6.6 }, { x: -7.9, z: -6.9 }, { x: -10.8, z: -6.1 },
      { x: -4.8, z: -9.4 }, { x: -7.4, z: -10.3 }, { x: -10.6, z: -10.8 },
      // Center Path-Flanking Deep Grove (5 trees leaving center path x ≈ -0.6..+1.4 open!)
      { x: -2.2, z: -8.6 }, { x: 2.3, z: -8.9 },
      { x: -1.8, z: -12.4 }, { x: 2.6, z: -12.8 }, { x: -3.2, z: -14.5 },
      // Right Grove (10 trees: x in [+3.6, +11.8], z in [-3.2, -12.2])
      { x: 4.3, z: -3.5 }, { x: 6.2, z: -4.2 }, { x: 8.8, z: -3.6 },
      { x: 5.1, z: -6.3 }, { x: 7.6, z: -6.7 }, { x: 10.7, z: -5.8 },
      { x: 4.5, z: -9.2 }, { x: 7.1, z: -9.8 }, { x: 9.8, z: -9.4 }, { x: 6.2, z: -12.2 }
    ];

    const trunkGeoA = createOrganicTreeTrunkGeometry(1);
    const trunkGeoB = createOrganicTreeTrunkGeometry(2);
    const countA = Math.ceil(treePlacements.length / 2);
    const countB = Math.floor(treePlacements.length / 2);
    const trunkInstA = new THREE.InstancedMesh(trunkGeoA, mats.get('mat_wood_tree_bark'), countA);
    const trunkInstB = new THREE.InstancedMesh(trunkGeoB, mats.get('mat_wood_tree_bark'), countB);
    trunkInstA.castShadow = trunkInstB.castShadow = true;
    trunkInstA.receiveShadow = trunkInstB.receiveShadow = true;

    const foliageClusterGeo = createOrganicFoliageClusterGeometry();
    const clustersPerTree = 5;
    const foliageInst = new THREE.InstancedMesh(
      foliageClusterGeo,
      mats.get('mat_foliage_green'),
      treePlacements.length * clustersPerTree
    );
    foliageInst.castShadow = true;
    foliageInst.receiveShadow = true;

    const canopyTiers = [
      // Deep lower shadow boughs
      { ox: -0.52, oy: 1.92, oz: 0.24, sc: 0.92, rgb: TEX.oklchRgb(0.32, 0.12, 145) },
      { ox: 0.54, oy: 1.98, oz: -0.22, sc: 0.88, rgb: TEX.oklchRgb(0.34, 0.13, 143) },
      // Mid-level rich leaf masses
      { ox: -0.22, oy: 2.38, oz: -0.44, sc: 0.96, rgb: TEX.oklchRgb(0.45, 0.16, 139) },
      { ox: 0.28, oy: 2.46, oz: 0.36, sc: 0.86, rgb: TEX.oklchRgb(0.48, 0.16, 136) },
      // Sun-kissed crown top
      { ox: 0.04, oy: 2.92, oz: -0.04, sc: 0.80, rgb: TEX.oklchRgb(0.58, 0.17, 126) }
    ];

    let idxA = 0;
    let idxB = 0;
    treePlacements.forEach(function (tp, tIdx) {
      const tx = tp.x + (rng() - 0.5) * 0.45;
      const tz = tp.z + (rng() - 0.5) * 0.45;
      const ty = Math.max(-0.04, terrainHeightAt(tx, tz)) - 0.05;

      const scX = 0.70 + rng() * 0.82;
      const scZ = scX * (0.84 + rng() * 0.32); // Elliptical organic trunk cross-section
      const scY = 0.80 + rng() * 0.66;
      const tiltX = -0.10 + rng() * 0.18;
      const tiltZ = -0.12 + rng() * 0.24;
      const yaw = rng() * Math.PI * 2;

      dummy.position.set(tx, ty, tz);
      dummy.rotation.set(tiltX, yaw, tiltZ);
      dummy.scale.set(scX, scY, scZ);
      dummy.updateMatrix();

      const barkShade = 0.82 + rng() * 0.34;
      tmpColor.setRGB(barkShade, barkShade * (0.95 + rng() * 0.08), barkShade * 0.90);

      if (tIdx % 2 === 0) {
        trunkInstA.setMatrixAt(idxA, dummy.matrix);
        trunkInstA.setColorAt(idxA, tmpColor);
        idxA++;
      } else {
        trunkInstB.setMatrixAt(idxB, dummy.matrix);
        trunkInstB.setColorAt(idxB, tmpColor);
        idxB++;
      }

      // 5 asymmetrically layered, 3-tone shaded foliage clusters per tree
      const avgW = (scX + scZ) * 0.5;
      for (let c = 0; c < clustersPerTree; c++) {
        const tier = canopyTiers[c];
        const rotAng = yaw + (rng() - 0.5) * 0.4;
        const rx = tier.ox * Math.cos(rotAng) - tier.oz * Math.sin(rotAng);
        const rz = tier.ox * Math.sin(rotAng) + tier.oz * Math.cos(rotAng);

        dummy.position.set(
          tx + rx * avgW + Math.sin(tiltZ) * -tier.oy * scY * 0.5,
          ty + tier.oy * scY,
          tz + rz * avgW + Math.sin(tiltX) * tier.oy * scY * 0.5
        );
        dummy.rotation.set(rng() * 0.5, rng() * 6.28, rng() * 0.5);
        const fScale = tier.sc * (0.82 + avgW * 0.34) * (0.90 + rng() * 0.22);
        dummy.scale.set(fScale * (0.92 + rng() * 0.18), fScale * (0.84 + rng() * 0.18), fScale * (0.92 + rng() * 0.18));
        dummy.updateMatrix();

        const fIdx = tIdx * clustersPerTree + c;
        foliageInst.setMatrixAt(fIdx, dummy.matrix);
        const jitter = 0.92 + rng() * 0.16;
        tmpColor.setRGB(
          (tier.rgb[0] / 255) * jitter,
          (tier.rgb[1] / 255) * jitter,
          (tier.rgb[2] / 255) * jitter
        );
        foliageInst.setColorAt(fIdx, tmpColor);
      }

      const aoR = Math.max(0.85, Math.min(1.48, 0.98 * avgW));
      const treeAo = createContactAODisc(aoMat, aoR, aoR, 0);
      treeAo.position.set(tx, ty + 0.06, tz);
      world.add(treeAo);
    });
    trunkInstA.instanceColor.needsUpdate = true;
    trunkInstB.instanceColor.needsUpdate = true;
    foliageInst.instanceColor.needsUpdate = true;
    world.add(trunkInstA, trunkInstB, foliageInst);

    // ---- B2. Midground Transition: Split-Rail Log Fences & Low Woodland Shrubs (z = -2.8..-5.8m) ----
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
          new THREE.CylinderGeometry(0.062, 0.078, 0.82, 12),
          mats.get('mat_wood_tree_bark')
        );
        post.position.set(px, 0.39, pz);
        post.rotation.z = (pIdx % 2 === 0 ? 0.03 : -0.03);
        fenceGroup.add(post);

        const pAo = createContactAODisc(aoMat, 0.22, 0.22, 0.005);
        pAo.position.set(px, 0.005, pz);
        fenceGroup.add(pAo);
      });

      [0.32, 0.62].forEach(function (ry, rIdx) {
        const rail = new THREE.Mesh(
          new THREE.CylinderGeometry(0.042, 0.048, span + 0.16, 10),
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

    // 14 Midground Bush Shrubs along fence & tree line
    const shrubInst = new THREE.InstancedMesh(foliageClusterGeo, mats.get('mat_foliage_green'), 14);
    shrubInst.castShadow = true;
    shrubInst.receiveShadow = true;
    const shrubCoords = [
      [-4.9, -2.9], [-3.6, -3.6], [-2.1, -4.1], [2.2, -4.1], [3.5, -3.6], [4.9, -2.8],
      [-5.6, -1.5], [5.5, -1.4], [-3.1, -5.6], [2.9, -5.7], [-6.2, -3.2], [6.1, -3.1],
      [-1.4, -6.2], [1.9, -6.4]
    ];
    shrubCoords.forEach(function (sc, idx) {
      const sy = Math.max(-0.02, terrainHeightAt(sc[0], sc[1]));
      const s = 0.34 + (idx % 3) * 0.10;
      dummy.position.set(sc[0], sy + s * 0.52, sc[1]);
      dummy.rotation.set(0, idx * 1.3, 0);
      dummy.scale.set(s * 1.25, s * 0.85, s * 1.15);
      dummy.updateMatrix();
      shrubInst.setMatrixAt(idx, dummy.matrix);

      const shrubRgb = TEX.oklchRgb(0.34 + (idx % 3) * 0.04, 0.13, 138 + (idx % 2) * 5);
      tmpColor.setRGB(shrubRgb[0] / 255, shrubRgb[1] / 255, shrubRgb[2] / 255);
      shrubInst.setColorAt(idx, tmpColor);
    });
    shrubInst.instanceColor.needsUpdate = true;
    world.add(shrubInst);

    // ---- B3. Meaningful Ground Details: 48 Grass Tufts + 16 Stemmed Wildflowers + 30 Fallen Leaves ----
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
        // Clustered around courtyard rim, fence posts & barrel base
        const ang = Math.PI * 0.72 + (g / 21) * Math.PI * 1.56;
        const rad = 5.15 + (rng() - 0.3) * 0.85;
        gx = Math.cos(ang) * rad;
        gz = Math.sin(ang) * rad;
      } else {
        // Around tree roots & path edges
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

      // Every 3rd grass clump sprouts a stemmed 5-petal wildflower right out of the tuft!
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

    // 30 Curled Fallen Leaves scattered near courtyard outer stones & tree path
    const leafGeo = createFallenLeafGeometry();
    const fallenLeafInst = new THREE.InstancedMesh(leafGeo, mats.get('mat_foliage_green'), 30);
    const leafColors = [
      TEX.oklchRgb(0.54, 0.14, 62),  // warm amber
      TEX.oklchRgb(0.44, 0.13, 42),  // russet brown
      TEX.oklchRgb(0.48, 0.11, 108)  // olive gold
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

    // ---- B4. Far-Background Layers: 2 Distant Hill Rings, Story Cottage/Windmill Silhouette & 5 3D Clouds ----
    const nearHills = createDistantHillRingMesh(20.5, 3.6, 5.8, 1.3, mats.get('mat_distant_hills'));
    const farHills = createDistantHillRingMesh(31.5, 5.6, 8.8, 3.8, mats.get('mat_distant_hills'));
    world.add(nearHills, farHills);

    // Distant Storybook Cottage & Windmill Tower Silhouette at end of forest path (z = -22.5m)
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

    // Distant Windmill / Spire silhouette beside cottage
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

    // 5 Volumetric 3D Cloud Clusters floating in upper sky (y = 9.5..13.5m, z = -22..-30m)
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
        const puff = new THREE.Mesh(foliageClusterGeo, mats.get('mat_sky_cloud_puff'));
        puff.position.set(pf[0], pf[1], pf[2]);
        puff.scale.set(pf[3], pf[4], pf[3] * 0.75);
        puff.castShadow = false;
        puff.receiveShadow = false;
        cl.add(puff);
      });
      cloudGroup.add(cl);
    });
    world.add(cloudGroup);

    // ---- B5. Foreground Edge Framing Props (Raycast-Safe Left & Right Corners) ----
    // Left foreground (x = -3.25, z = 1.65): Plump burlap grain sack & woven herb basket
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
    const sack = new THREE.Mesh(new THREE.LatheGeometry(sackPts, 22), mats.get('mat_fabric_burlap_liner'));
    sack.scale.set(1.08, 1.0, 0.88);
    sack.rotation.z = 0.08;
    fgLeft.add(sack);

    const sackTie = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.020, 10, 20), mats.get('mat_fabric_awning_stripe'));
    sackTie.rotation.x = Math.PI * 0.5;
    sackTie.position.set(-0.04, 0.51, 0);
    fgLeft.add(sackTie);

    const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.24, 20), mats.get('mat_wood_crate_slat_b'));
    basket.position.set(0.34, 0.12, 0.18);
    fgLeft.add(basket);
    for (let h = 0; h < 5; h++) {
      const herb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 12), mats.get('mat_foliage_green'));
      herb.scale.set(0.85, 1.35, 0.75);
      const ha = (h / 5) * Math.PI * 2;
      herb.position.set(0.34 + Math.cos(ha) * 0.09, 0.26, 0.18 + Math.sin(ha) * 0.09);
      fgLeft.add(herb);
    }
    fgLeft.add(createContactAODisc(aoMat, 0.62, 0.52, 0.005));
    enableShadows(fgLeft, true, true);
    world.add(fgLeft);

    // Right foreground (x = +3.25, z = 1.62): Small wooden crate step & stacked terracotta pots
    const fgRight = new THREE.Group();
    fgRight.position.set(3.25, 0, 1.62);
    const miniBench = new THREE.Mesh(
      createPlankBox(0.52, 0.24, 0.38, 0.03, 0.014, 0.9, 1.2, 0.42, 0.19, 'x', true),
      mats.get('mat_wood_dark_timber')
    );
    miniBench.position.set(0.06, 0.12, -0.04);
    miniBench.rotation.y = -0.24;
    fgRight.add(miniBench);

    const potBig = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.11, 0.26, 20), mats.get('mat_ceramic_terracotta_vase'));
    potBig.position.set(-0.26, 0.13, 0.16);
    const potTop = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.09, 0.22, 20), mats.get('mat_ceramic_terracotta_vase'));
    potTop.position.set(0.06, 0.35, -0.04);
    potTop.rotation.z = 0.06;
    fgRight.add(potBig, potTop);
    fgRight.add(createContactAODisc(aoMat, 0.58, 0.48, 0.005));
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

    // 4 Separate Thick Oak Top Planks (width 5.44m, thickness 0.09m, depth 0.365m, y-center 0.895m -> top y = 0.940m)
    const plankZs = [0.390, 0.765, 1.140, 1.515];
    plankZs.forEach(function (pz, pIdx) {
      const topPlank = new THREE.Mesh(
        createPlankBox(
          5.44, 0.090, 0.365, 0.018, 0.010,
          0.32, 1.45,
          pIdx * 0.41 + 0.13, pIdx * 0.27,
          'x', pIdx % 2 === 1
        ),
        mats.get(plankMatCycle[pIdx])
      );
      topPlank.position.set(0, 0.895, pz);
      counterGroup.add(topPlank);
    });

    // Dark recessed shadow strip beneath top planks so physical 1cm plank seams read dark & crisp
    const underTopShadowCore = new THREE.Mesh(
      createBevelBox(5.26, 0.08, 1.42, 0.02, 0.008),
      mats.get('mat_wood_dark_timber')
    );
    underTopShadowCore.position.set(0, 0.835, 0.952);
    counterGroup.add(underTopShadowCore);

    // Wrought-iron corner brackets & rivets on workbench ends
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

    // Recessed Dark Timber Toe-Kick (y = 0.00..0.11m, set 0.07m deeper inside)
    const toeKick = new THREE.Mesh(
      createPlankBox(5.06, 0.12, 1.22, 0.02, 0.008, 0.35, 1.2, 0.2, 0.1, 'x', false),
      mats.get('mat_wood_dark_timber')
    );
    toeKick.position.set(0, 0.06, 0.95);
    counterGroup.add(toeKick);

    // 4 Heavy Corner Timber Posts + Under-Counter Apron Shadow Rail (y = 0.81m)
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

    // Back & Side Structural Backing Core (provides dark groove shadow behind tongue-and-groove slats)
    const carcassCore = new THREE.Mesh(
      createBevelBox(4.98, 0.70, 1.26, 0.02, 0.008),
      mats.get('mat_wood_dark_timber')
    );
    carcassCore.position.set(0, 0.45, 0.95);
    counterGroup.add(carcassCore);

    // 12 Individual Tongue-and-Groove Vertical Front Slats (width 0.402m, 1.2cm shadow groove, grainAxis='y')
    const frontSlatMats = ['mat_wood_counter_plank_a', 'mat_wood_counter_plank_b', 'mat_wood_counter_plank_c'];
    for (let s = 0; s < 12; s++) {
      const sx = -2.277 + s * 0.414;
      const slatMat = mats.get(frontSlatMats[(s * 2 + (s % 2)) % 3]);
      const vSlat = new THREE.Mesh(
        createPlankBox(
          0.402, 0.68, 0.045, 0.014, 0.007,
          0.95, 1.55,
          s * 0.31 + 0.07, s * 0.43,
          'y', s % 2 === 1
        ),
        slatMat
      );
      vSlat.position.set(sx, 0.45, 1.585);
      counterGroup.add(vSlat);

      // Matching vertical slats on rear guest-facing facade too!
      const rearSlat = new THREE.Mesh(
        createPlankBox(
          0.402, 0.68, 0.045, 0.014, 0.007,
          0.95, 1.55,
          s * 0.29 + 0.51, s * 0.37,
          'y', s % 2 === 0
        ),
        mats.get(frontSlatMats[(s + 1) % 3])
      );
      rearSlat.position.set(sx, 0.45, 0.315);
      counterGroup.add(rearSlat);
    }

    const counterAO = createContactAODisc(aoMat, 2.92, 0.96, 0.005);
    counterAO.position.set(0, 0.005, 0.95);
    counterGroup.add(counterAO);
    enableShadows(counterGroup, true, true);
    world.add(counterGroup);

    // ---- C2. Six Open Slatted Market Crates with Dark Burlap Liners & 7-Item Bountiful Piles ----
    const ingredientIds = ['tomato', 'cheese', 'strawberry', 'chili', 'marshmallow', 'rainbow_shroom'];
    const crateEntries = [];

    ingredientIds.forEach(function (id, idx) {
      const cx = -2.15 + idx * 0.86;
      const cz = 1.92;
      const crateGroup = new THREE.Group();
      crateGroup.position.set(cx, 0, cz);

      // Ground contact AO stays level on courtyard floor
      crateGroup.add(createContactAODisc(aoMat, 0.48, 0.46, 0.005));

      // Tilted crate body (0.12 rad forward tilt toward camera so open interior & burlap liner read richly!)
      const tiltBody = new THREE.Group();
      tiltBody.position.y = 0.02;
      tiltBody.rotation.x = 0.12;
      crateGroup.add(tiltBody);

      // 4 Dark Timber Corner Posts (0.06 x 0.56 x 0.06m)
      [[-0.33, -0.30], [0.33, -0.30], [-0.33, 0.30], [0.33, 0.30]].forEach(function (cp, pIdx) {
        const post = new THREE.Mesh(
          createPlankBox(0.062, 0.56, 0.062, 0.012, 0.006, 1.2, 2.0, idx * 0.2 + pIdx * 0.3, 0.1, 'y', false),
          mats.get('mat_wood_dark_timber')
        );
        post.position.set(cp[0], 0.28, cp[1]);
        tiltBody.add(post);
      });

      // Lower crate floor plank & deep dark interior recess
      const bottomFloor = new THREE.Mesh(
        createPlankBox(0.68, 0.04, 0.62, 0.01, 0.005, 1.1, 1.1, idx * 0.31, 0.2, 'x', false),
        mats.get('mat_wood_dark_timber')
      );
      bottomFloor.position.y = 0.05;
      tiltBody.add(bottomFloor);

      // Dark coarse burlap sack liner draped inside open crate (y = 0.33m floor + draped inner walls)
      const burlapFloor = new THREE.Mesh(
        createBevelBox(0.65, 0.28, 0.59, 0.03, 0.012),
        mats.get('mat_fabric_burlap_liner')
      );
      burlapFloor.position.y = 0.21;
      tiltBody.add(burlapFloor);

      // 2 Tiers of Horizontal Wooden Slats on Front, Back, Left, Right (0.045m air gap between tiers!)
      const slatYLevels = [0.16, 0.395];
      slatYLevels.forEach(function (sy, tierIdx) {
        // Front & Back slats (grain along X)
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

        // Left & Right slats (grain along Z)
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

      // Supercharged Wacky Crate Open Golden Frame Rim (Chain A, y = 0.56m, hollow so items stay visible!)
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

      // Bountiful Mound of 7 Tactile 3D Ingredients (4 lower nestled on dark burlap + 3 upper crown items)
      const pileLayout = [
        // Lower layer of 4 resting on dark burlap liner (y ≈ 0.44m)
        { x: -0.155, y: 0.445, z: -0.125, rx: 0.14, ry: 0.3, rz: -0.16, s: 0.96 },
        { x: 0.155, y: 0.445, z: -0.115, rx: -0.12, ry: 1.5, rz: 0.18, s: 0.96 },
        { x: -0.145, y: 0.445, z: 0.135, rx: 0.22, ry: 2.6, rz: 0.10, s: 0.95 },
        { x: 0.150, y: 0.445, z: 0.125, rx: -0.18, ry: 4.1, rz: -0.14, s: 0.95 },
        // Upper crown layer of 3 heaped above crate rim (y ≈ 0.58..0.63m)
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

      // Guarantee every visible mesh in the open crate carries raycast userData!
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

    // ---- C3. Grounded Kitchen Cleaning Sponge on Countertop (local bottom at y = 0.0 -> world y = 0.94m!) ----
    const spongeGroup = new THREE.Group();
    spongeGroup.position.set(2.22, 0.94, 1.24);
    const spongeScrub = new THREE.Mesh(createBevelBox(0.37, 0.036, 0.25, 0.035, 0.010), mats.get('mat_foliage_green'));
    spongeScrub.position.y = 0.020;
    const spongeBody = new THREE.Mesh(createBevelBox(0.38, 0.105, 0.26, 0.045, 0.018), mats.get('mat_sponge_foam'));
    spongeBody.position.y = 0.088;
    const spongeAO = createContactAODisc(aoMat, 0.26, 0.19, 0.003);
    spongeBody.userData = { interactType: 'SPONGE' };
    spongeScrub.userData = { interactType: 'SPONGE' };
    spongeGroup.add(spongeScrub, spongeBody, spongeAO);
    enableShadows(spongeGroup, true, true);
    world.add(spongeGroup);

    // Stage-Specific Architectural Sets
    const stage1Group = buildStage1StallSet(mats, aoMat);
    const stage2Group = buildStage2RestaurantSet(mats, aoMat);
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

  // ---- E1. Stage 1: Timber-Framed Market Stall with Sagging Striped Canopy, Scalloped Valance & Lanterns ----
  function buildStage1StallSet(mats, aoMat) {
    const g = new THREE.Group();
    const darkWood = mats.get('mat_wood_dark_timber');
    const stripeFabric = mats.get('mat_fabric_awning_stripe');

    // 2 Front Timber Posts (x = ±2.55, z = 0.42) + 2 Rear Timber Posts (x = ±2.55, z = -1.08) + AO discs
    const postSpecs = [
      { x: -2.55, z: 0.42, h: 2.94 },
      { x: 2.55, z: 0.42, h: 2.94 },
      { x: -2.55, z: -1.08, h: 3.22 },
      { x: 2.55, z: -1.08, h: 3.22 }
    ];
    postSpecs.forEach(function (ps, idx) {
      const post = new THREE.Mesh(
        createPlankBox(0.16, ps.h, 0.16, 0.022, 0.010, 0.65, 1.8, idx * 0.27, 0.1, 'y', false),
        darkWood
      );
      post.position.set(ps.x, ps.h * 0.5, ps.z);
      g.add(post);

      // Stone plinth base + contact AO disc (r = 0.26m)
      const plinth = new THREE.Mesh(createBevelBox(0.24, 0.10, 0.24, 0.025, 0.01), mats.get('mat_stone_stepping_slab'));
      plinth.position.set(ps.x, 0.05, ps.z);
      g.add(plinth);

      const pAo = createContactAODisc(aoMat, 0.28, 0.28, 0.005);
      pAo.position.set(ps.x, 0.005, ps.z);
      g.add(pAo);
    });

    // Horizontal Cross-Beams, Side Tie-Rafters & Diagonal Knee Braces (方杖)
    const frontHeader = new THREE.Mesh(createPlankBox(5.46, 0.14, 0.15, 0.02, 0.01, 0.35, 1.5, 0.1, 0.2, 'x', false), darkWood);
    frontHeader.position.set(0, 2.86, 0.42);
    const rearHeader = new THREE.Mesh(createPlankBox(5.46, 0.14, 0.15, 0.02, 0.01, 0.35, 1.5, 0.4, 0.5, 'x', true), darkWood);
    rearHeader.position.set(0, 3.14, -1.08);
    g.add(frontHeader, rearHeader);

    [-2.55, 2.55].forEach(function (sx, sIdx) {
      // Side sloped rafter beam connecting rear post to front post
      const tieBeam = new THREE.Mesh(createPlankBox(0.14, 0.13, 2.45, 0.02, 0.01, 0.55, 1.5, sIdx * 0.3, 0.2, 'z', false), darkWood);
      tieBeam.position.set(sx, 3.04, 0.20);
      tieBeam.rotation.x = 0.18;
      g.add(tieBeam);

      // Diagonal knee braces on front & rear posts
      const braceIn = new THREE.Mesh(createPlankBox(0.68, 0.10, 0.10, 0.015, 0.008, 1.1, 1.6, sIdx * 0.4, 0.1, 'x', false), darkWood);
      const dir = sx < 0 ? 1 : -1;
      braceIn.position.set(sx + dir * 0.26, 2.60, 0.42);
      braceIn.rotation.z = dir * 0.78;
      g.add(braceIn);

      const braceDepth = new THREE.Mesh(createPlankBox(0.10, 0.10, 0.68, 0.015, 0.008, 1.1, 1.6, sIdx * 0.2, 0.3, 'z', false), darkWood);
      braceDepth.position.set(sx, 2.62, 0.16);
      braceDepth.rotation.x = -0.72;
      g.add(braceDepth);
    });

    // Sagging Striped Fabric Canopy Roof + Wavy Scalloped Frill Valances (Front 10 scallops, Sides 4 scallops)
    const canopyGroup = new THREE.Group();
    canopyGroup.position.set(0, 3.12, 0.20);
    canopyGroup.rotation.x = 0.18;
    g.add(canopyGroup);

    const canopyW = 5.85;
    const canopyD = 2.65;
    const segX = 32;
    const segZ = 14;
    const roofGeo = new THREE.BoxGeometry(canopyW, 0.055, canopyD, segX, 1, segZ);
    const rPos = roofGeo.attributes.position;
    const rUvs = roofGeo.attributes.uv;

    for (let i = 0; i < rPos.count; i++) {
      const x = rPos.getX(i);
      const y = rPos.getY(i);
      const z = rPos.getZ(i);
      // Gravity sag catenary between rafters (-2.55, 0.0, +2.55) and front/back slope catenary
      const bayU = Math.abs(x) / 2.55;
      const baySag = bayU <= 1.0 ? Math.sin(bayU * Math.PI) * 0.085 : 0;
      const depthU = (z / (canopyD * 0.5)); // -1..+1
      const depthSag = (1.0 - depthU * depthU) * 0.055;
      rPos.setY(i, y - baySag - depthSag);

      // Crisp longitudinal awning stripes running back-to-front
      rUvs.setXY(i, (x / canopyW + 0.5) * 3.0, (z / canopyD + 0.5) * 1.5);
    }
    roofGeo.computeVertexNormals();
    const canopyMesh = new THREE.Mesh(roofGeo, stripeFabric);
    canopyGroup.add(canopyMesh);

    // Center & intermediate wooden rafters underneath fabric
    [-1.28, 0, 1.28].forEach(function (rx) {
      const rafter = new THREE.Mesh(createPlankBox(0.09, 0.09, canopyD - 0.12, 0.015, 0.006, 0.5, 1.6, rx, 0.2, 'z', false), darkWood);
      rafter.position.set(rx, -0.08, 0);
      canopyGroup.add(rafter);
    });

    // Helper to build a wavy 3D scalloped fabric valance skirt
    function createScallopValanceMesh(totalLen, scallopCount, skirtH, uvRepeat) {
      const shape = new THREE.Shape();
      const half = totalLen * 0.5;
      const stepW = totalLen / scallopCount;
      shape.moveTo(-half, 0);
      shape.lineTo(half, 0);
      shape.lineTo(half, -skirtH * 0.42);

      for (let i = scallopCount - 1; i >= 0; i--) {
        const xRight = -half + (i + 1) * stepW;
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
        // Gentle fabric pleat wave in Z
        vp.setZ(i, vp.getZ(i) + Math.sin(((vx + half) / stepW) * Math.PI) * 0.018 * (-vy / skirtH));
        vu[i * 2] = ((vx + half) / totalLen) * uvRepeat;
        vu[i * 2 + 1] = (vy + skirtH) / skirtH;
      }
      vGeo.setAttribute('uv', new THREE.BufferAttribute(vu, 2));
      vGeo.computeVertexNormals();
      return new THREE.Mesh(vGeo, stripeFabric);
    }

    const frontValance = createScallopValanceMesh(canopyW, 10, 0.24, 3.0);
    frontValance.position.set(0, -0.01, canopyD * 0.5 - 0.02);
    frontValance.rotation.x = -0.18; // hangs vertically with gravity!
    canopyGroup.add(frontValance);

    [-1, 1].forEach(function (dir) {
      const sideValance = createScallopValanceMesh(canopyD, 4, 0.22, 1.4);
      sideValance.position.set(dir * (canopyW * 0.5 - 0.02), -0.01, 0);
      sideValance.rotation.y = dir * Math.PI * 0.5;
      canopyGroup.add(sideValance);
    });

    // Two Warm Glowing Hanging Glass Lanterns under Stall Eaves
    [-2.18, 2.18].forEach(function (lx) {
      const lantern = new THREE.Group();
      lantern.position.set(lx, 2.52, 0.42);
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.26, 8), mats.get('mat_metal_wrought_iron'));
      chain.position.y = 0.22;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.115, 0.09, 12), mats.get('mat_metal_wrought_iron'));
      cap.position.y = 0.09;
      const glassBody = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.070, 0.16, 12), mats.get('mat_glass_jar'));
      const flameCore = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), mats.get('mat_vfx_star_flame'));
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.062, 0.03, 12), mats.get('mat_metal_wrought_iron'));
      base.position.y = -0.09;
      lantern.add(chain, cap, glassBody, flameCore, base);
      g.add(lantern);
    });

    // Cozy Oak Barrel beside stall WITH 3 Wrought-Iron Hoops (y = 0.12, 0.38, 0.64m)
    const barrelGroup = new THREE.Group();
    barrelGroup.position.set(-3.25, 0, -0.35);
    const barrelPts = [
      new THREE.Vector2(0.006, 0),
      new THREE.Vector2(0.32, 0),
      new THREE.Vector2(0.405, 0.38),
      new THREE.Vector2(0.32, 0.76),
      new THREE.Vector2(0.006, 0.76)
    ];
    const barrel = new THREE.Mesh(new THREE.LatheGeometry(barrelPts, 28), mats.get('mat_wood_counter_plank_b'));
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

  // ---- E4-A. Stage 2: Half-Timbered Terracotta Brick Bistro with Arched Glowing Windows, Tile Eave & Filled Spice Jars ----
  function buildStage2RestaurantSet(mats, aoMat) {
    const g = new THREE.Group();
    const brickMat = mats.get('mat_brick_terracotta');
    const darkWood = mats.get('mat_wood_dark_timber');

    // Connected Half-Timbered Rear & Side Brick Architecture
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

      const wAo = createContactAODisc(aoMat, 0.88, 0.42, 0.005);
      wAo.position.set(wx, 0.005, -2.45);
      g.add(wAo);
    });

    // Full Rear Half-Timbered Wall with Two Warm Glowing Arched Bistro Windows
    const backWallLower = new THREE.Mesh(createBevelBox(6.30, 1.35, 0.42, 0.05, 0.02), brickMat);
    backWallLower.position.set(0, 0.675, -2.68);
    g.add(backWallLower);

    const backWallUpper = new THREE.Mesh(createBevelBox(6.30, 2.05, 0.38, 0.05, 0.02), mats.get('mat_stone_castle_pillar'));
    backWallUpper.position.set(0, 2.35, -2.70);
    g.add(backWallUpper);

    // Timber framing beams across upper plaster wall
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

    // Two Arched Windows leaking warm interior golden light + timber muntin bars
    [-1.42, 1.42].forEach(function (winX) {
      const winGroup = new THREE.Group();
      winGroup.position.set(winX, 2.22, -2.49);

      const frameRect = new THREE.Mesh(createPlankBox(0.96, 1.12, 0.10, 0.03, 0.012, 0.9, 1.4, winX, 0.1, 'y', false), darkWood);
      const frameArch = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.10, 22, 1, false, 0, Math.PI), darkWood);
      frameArch.rotation.z = Math.PI * 0.5;
      frameArch.rotation.y = Math.PI * 0.5;
      frameArch.position.y = 0.56;
      winGroup.add(frameRect);

      const paneGlow = new THREE.Mesh(createBevelBox(0.80, 1.02, 0.12, 0.04, 0.01), mats.get('mat_vfx_star_flame'));
      winGroup.add(paneGlow);

      const mullionV = new THREE.Mesh(createBevelBox(0.05, 1.04, 0.14, 0.01, 0.004), darkWood);
      const mullionH = new THREE.Mesh(createBevelBox(0.82, 0.05, 0.14, 0.01, 0.004), darkWood);
      winGroup.add(mullionV, mullionH);
      g.add(winGroup);
    });

    // Terracotta Tile Overhanging Roof Eave (y = 3.25m, z = -2.75..+0.05m -> casts real shadow onto counter & stools!)
    const eaveGroup = new THREE.Group();
    eaveGroup.position.set(0, 3.22, -1.25);
    eaveGroup.rotation.x = 0.22;
    const eaveSlab = new THREE.Mesh(createBevelBox(8.6, 0.12, 2.85, 0.04, 0.018), brickMat);
    eaveGroup.add(eaveSlab);

    // Scalloped terracotta barrel-tile ribs along roof overhang
    for (let r = 0; r < 15; r++) {
      const rx = -4.06 + r * 0.58;
      const tileRib = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 2.88, 12), brickMat);
      tileRib.rotation.x = Math.PI * 0.5;
      tileRib.position.set(rx, 0.08, 0);
      eaveGroup.add(tileRib);
    }
    g.add(eaveGroup);

    // 16 Refractive Clear Glass Jars WITH Red/Gold/Green Spice Cylinders visible inside! + Cork Stoppers
    const jarGeo = new THREE.CylinderGeometry(0.088, 0.096, 0.24, 22);
    const jarInst = new THREE.InstancedMesh(jarGeo, mats.get('mat_glass_jar'), 16);
    const spiceGeo = new THREE.CylinderGeometry(0.068, 0.074, 0.155, 18);
    const spiceInst = new THREE.InstancedMesh(spiceGeo, mats.get('mat_cork_board'), 16);
    const corkGeo = new THREE.CylinderGeometry(0.064, 0.056, 0.048, 16);
    const corkMat = mats.get('mat_cork_board').clone();
    const corkInst = new THREE.InstancedMesh(corkGeo, corkMat, 16);

    const spiceColors = [
      TEX.oklchRgb(0.52, 0.22, 28),  // paprika red
      TEX.oklchRgb(0.76, 0.18, 84),  // turmeric gold
      TEX.oklchRgb(0.46, 0.15, 138)  // dried herb green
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

    // 3 Simultaneous 4-Legged Counter Stools
    [-1.55, 0, 1.55].forEach(function (sx) {
      const st = createGuestStool(mats, aoMat, false);
      st.position.set(sx, 0, -1.25);
      g.add(st);
    });

    g.visible = false;
    enableShadows(g, true, true);
    return g;
  }

  // ---- E4-B. Stage 3: Royal Banquet Hall with Stone Architraves, Crimson Banners & Stone Terrace Balustrade ----
  function buildStage3RoyalSet(mats, aoMat) {
    const g = new THREE.Group();
    const stoneMat = mats.get('mat_stone_castle_pillar');
    const goldMat = mats.get('mat_metal_royal_gold');
    const crimsonMat = mats.get('mat_fabric_royal_carpet');

    // Plush Royal Red Carpet with Golden Trim Border
    const carpetTrim = new THREE.Mesh(createBevelBox(6.76, 0.026, 5.76, 0.09, 0.008), goldMat);
    carpetTrim.position.set(0, 0.013, -0.5);
    const carpet = new THREE.Mesh(createBevelBox(6.52, 0.036, 5.52, 0.08, 0.010), crimsonMat);
    carpet.position.set(0, 0.020, -0.5);
    g.add(carpetTrim, carpet);

    // 4 Sculpted Stone Columns + Connecting Stone Architrave Lintels & Crimson Royal Banners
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

      // Hanging Royal Crimson Velvet Pennant Banner with Gold Trim on front & back pillars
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

    // Overhead Stone Architrave Beams & Vaulted Arches linking the 4 Columns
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

    // Rear Stone Terrace Balustrade (left & right of the Grand Easel)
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

    // Ornate Two-Tier Golden Chandelier overhead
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

    // 4 Party Seats (-2.15, -0.72 [Sculpted Royal Throne with Armrests!], 0.72, 2.15)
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

  // ---- E2. Guest Stool: 4 Splayed Wooden Legs + Footrest Stretcher Ring + Tack-Studded Cushion (Seat top y = 0.41m!)
  //          & Sculpted Armrest Royal Throne for Stage 3 King ----
  function createGuestStool(mats, aoMat, isRoyalThrone) {
    const g = new THREE.Group();

    if (isRoyalThrone) {
      const goldMat = mats.get('mat_metal_royal_gold');
      const velvetMat = mats.get('mat_fabric_royal_carpet');

      // 4 Carved Golden Cabriole Legs
      [[-0.28, -0.24], [0.28, -0.24], [-0.28, 0.24], [0.28, 0.24]].forEach(function (lp) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.038, 0.32, 16), goldMat);
        leg.position.set(lp[0], 0.16, lp[1]);
        const pawFoot = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 12), goldMat);
        pawFoot.scale.set(1.0, 0.65, 1.25);
        pawFoot.position.set(lp[0], 0.025, lp[1] + 0.015);
        g.add(leg, pawFoot);
      });

      const seatFrame = new THREE.Mesh(createBevelBox(0.72, 0.07, 0.62, 0.04, 0.015), goldMat);
      seatFrame.position.y = 0.31;
      // Plush crimson velvet cushion whose top surface is strictly at y = 0.41m!
      const cushion = new THREE.Mesh(createBevelBox(0.66, 0.10, 0.56, 0.05, 0.022), velvetMat);
      cushion.position.y = 0.36;
      g.add(seatFrame, cushion);

      // Sculpted Golden Armrests with Velvet Pads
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

      // High Carved Throne Backrest + Velvet Inlay + Finials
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

      g.add(createContactAODisc(aoMat, 0.46, 0.44, 0.005));
      return g;
    }

    // Stages 1 & 2: 4 Splayed Turned Wood Legs + Circular Stretcher Footrest Ring + Brass-Tacked Thick Cushion
    const darkWood = mats.get('mat_wood_dark_timber');
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const legPivot = new THREE.Group();
      legPivot.rotation.y = -ang;
      const legMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.024, 0.35, 14), darkWood);
      legMesh.position.set(0.20, 0.165, 0);
      legMesh.rotation.z = 0.21; // Splayed outward 'ハ' stance
      legPivot.add(legMesh);
      g.add(legPivot);
    }

    // Turned wooden under-seat apron + footrest stretcher ring
    const underPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.24, 0.045, 24), darkWood);
    underPlate.position.y = 0.315;
    const footRing = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.018, 12, 26), darkWood);
    footRing.rotation.x = Math.PI * 0.5;
    footRing.position.y = 0.135;
    g.add(underPlate, footRing);

    // Thick upholstered cushion whose top surface is strictly at y = 0.41m!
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

    // 10 Decorative Brass Upholstery Tack Studs around cushion skirt
    for (let t = 0; t < 10; t++) {
      const ta = (t / 10) * Math.PI * 2;
      const tack = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), mats.get('mat_metal_royal_gold'));
      tack.position.set(Math.cos(ta) * 0.322, 0.345, Math.sin(ta) * 0.322);
      g.add(tack);
    }

    g.add(createContactAODisc(aoMat, 0.40, 0.40, 0.005));
    return g;
  }

  const ModelsModule = Object.freeze({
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
    buildWorldEnvironment: buildWorldEnvironment
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ModelsModule;
  }
  root.HentekoModels = ModelsModule;
})(typeof window !== 'undefined' ? window : globalThis);
