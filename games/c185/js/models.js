/**
 * js/models.js
 * Smooth True-3D Geometry Builders (Bevelled Extrude, LatheGeometry, >=24-seg Spheres/Cylinders),
 * InstancedMesh Environment Batches, 6 Articulated Animals, 6 Ingredients, 12 Finished Dishes,
 * 3 Physical Accumulations (6 Cards, 16 Comical Mess Nodes, 12 Flowers + 4 Arch Stages),
 * and 3 Sculpted 3D Relief Finale Paintings.
 */
(function (root) {
  'use strict';

  // -------------------------------------------------------------------------
  // 1. Smooth Geometry Helpers (Zero raw BoxGeometry on hero meshes!)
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

  function createBevelBox(w, h, d, radius, bevel, uvScale) {
    const b = Math.min(bevel !== undefined ? bevel : 0.025, Math.min(w, h, d) * 0.22);
    const innerW = Math.max(0.02, w - 2 * b);
    const innerH = Math.max(0.02, h - 2 * b);
    const innerD = Math.max(0.02, d - 2 * b);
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
      bevelSegments: 4,
      curveSegments: 10,
      steps: 1
    });
    geo.center();
    return applyWorldBoxUVs(geo, uvScale || 0.85);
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
  // 2. LatheGeometry Utensils (Copper Boiling Pot, Glazed Plate, Flower Vase)
  // -------------------------------------------------------------------------
  function createCopperPotGroup(mats, aoMat) {
    const group = new THREE.Group();
    const pts = [
      new THREE.Vector2(0.006, 0.00),
      new THREE.Vector2(0.32, 0.00),
      new THREE.Vector2(0.42, 0.12),
      new THREE.Vector2(0.44, 0.30),
      new THREE.Vector2(0.39, 0.44),
      new THREE.Vector2(0.45, 0.48),
      new THREE.Vector2(0.42, 0.51),
      new THREE.Vector2(0.36, 0.45),
      new THREE.Vector2(0.35, 0.08),
      new THREE.Vector2(0.006, 0.08)
    ];
    const potGeo = new THREE.LatheGeometry(pts, 32);
    const potMesh = new THREE.Mesh(potGeo, mats.get('mat_metal_copper_pot'));
    group.add(potMesh);

    // Wrought-iron burner stand
    const burnerRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.035, 18, 32),
      mats.get('mat_metal_wrought_iron')
    );
    burnerRim.rotation.x = Math.PI * 0.5;
    burnerRim.position.y = 0.025;
    group.add(burnerRim);

    // Side loop handles
    [-1, 1].forEach(function (dir) {
      const h = new THREE.Mesh(
        new THREE.TorusGeometry(0.095, 0.024, 16, 26, Math.PI * 1.15),
        mats.get('mat_metal_wrought_iron')
      );
      h.position.set(dir * 0.42, 0.34, 0);
      h.rotation.z = dir * -Math.PI * 0.45;
      group.add(h);
    });

    // Dynamic simmering soup surface inside pot
    const liquidMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.365, 0.365, 0.04, 30),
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

    group.add(createContactAODisc(aoMat, 0.52, 0.52, 0.005));
    enableShadows(group, true, true);

    group.userData.liquidMesh = liquidMesh;
    group.userData.bubbleRing = bubbleRing;
    group.userData.foamLockGroup = foamLockGroup;
    return group;
  }

  function createServingPlateGroup(mats, aoMat) {
    const group = new THREE.Group();
    const pts = [
      new THREE.Vector2(0.006, 0.00),
      new THREE.Vector2(0.24, 0.00),
      new THREE.Vector2(0.36, 0.045),
      new THREE.Vector2(0.42, 0.085),
      new THREE.Vector2(0.39, 0.10),
      new THREE.Vector2(0.26, 0.035),
      new THREE.Vector2(0.006, 0.032)
    ];
    const plateGeo = new THREE.LatheGeometry(pts, 32);
    const plateMesh = new THREE.Mesh(plateGeo, mats.get('mat_ceramic_plate'));
    group.add(plateMesh);

    // Decorative gold rim ring
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.40, 0.011, 14, 32),
      mats.get('mat_metal_royal_gold')
    );
    rim.rotation.x = Math.PI * 0.5;
    rim.position.y = 0.092;
    group.add(rim);

    const foamLockGroup = createFoamOverflowDome(mats);
    foamLockGroup.position.y = 0.12;
    foamLockGroup.visible = false;
    group.add(foamLockGroup);

    group.add(createContactAODisc(aoMat, 0.46, 0.46, 0.004));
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
  // 3. Six Distinct 3D Ingredient Models
  // -------------------------------------------------------------------------
  function createIngredientMesh(id, mats) {
    const g = new THREE.Group();
    if (id === 'tomato') {
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.145, 28, 24), mats.get('mat_food_tomato'));
      body.scale.set(1.06, 0.88, 1.06);
      g.add(body);
      for (let i = 0; i < 5; i++) {
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.042, 24, 18), mats.get('mat_foliage_green'));
        const a = (i / 5) * Math.PI * 2;
        leaf.scale.set(1.5, 0.35, 0.6);
        leaf.position.set(Math.cos(a) * 0.055, 0.125, Math.sin(a) * 0.055);
        leaf.rotation.y = -a;
        g.add(leaf);
      }
    } else if (id === 'cheese') {
      const shape = new THREE.Shape();
      shape.moveTo(-0.14, -0.09);
      shape.lineTo(0.15, -0.09);
      shape.lineTo(0.11, 0.11);
      shape.closePath();
      const wedgeGeo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.13,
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
    } else if (id === 'strawberry') {
      const pts = [
        new THREE.Vector2(0.005, -0.14),
        new THREE.Vector2(0.06, -0.10),
        new THREE.Vector2(0.13, 0.02),
        new THREE.Vector2(0.11, 0.11),
        new THREE.Vector2(0.005, 0.13)
      ];
      const berry = new THREE.Mesh(new THREE.LatheGeometry(pts, 26), mats.get('mat_food_strawberry'));
      g.add(berry);
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.02, 0.035, 24), mats.get('mat_foliage_green'));
      crown.position.y = 0.13;
      g.add(crown);
    } else if (id === 'chili') {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.12, 0.08, 0),
        new THREE.Vector3(-0.04, -0.03, 0.02),
        new THREE.Vector3(0.07, -0.06, 0),
        new THREE.Vector3(0.15, 0.01, -0.02)
      ]);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.052, 24, false), mats.get('mat_food_chili'));
      g.add(tube);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.048, 24, 18), mats.get('mat_foliage_green'));
      cap.position.set(-0.13, 0.09, 0);
      g.add(cap);
    } else if (id === 'marshmallow') {
      [[-0.065, 0, 0.095], [0.065, 0, 0.095], [0, 0.065, 0.10], [0, -0.02, 0.09]].forEach(function (p) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(p[2], 24, 20), mats.get('mat_food_marshmallow'));
        puff.position.set(p[0], p[1], 0);
        g.add(puff);
      });
    } else {
      // rainbow_shroom
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.062, 0.14, 24), mats.get('mat_fur_rabbit'));
      stem.position.y = -0.05;
      g.add(stem);
      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(0.145, 28, 22, 0, Math.PI * 2, 0, Math.PI * 0.58),
        mats.get('mat_hair_rainbow_afro')
      );
      cap.position.y = 0.01;
      g.add(cap);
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
      // Deep soup bowl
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
      // Garnished dessert/salad tart base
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

    // Distinct toppings per dish shape
    const shape = dishSpec.meshShape;
    if (shape === 'SOUP_BOWL_RED') {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.055, 24, 18), mats.get('mat_foliage_green'));
      leaf.scale.set(1.5, 0.4, 0.8);
      leaf.position.set(0, 0.165, 0);
      g.add(leaf);
    } else if (shape === 'CREAM_STEW_GOLD') {
      [-0.07, 0.07].forEach(function (ox) {
        const chunk = new THREE.Mesh(createBevelBox(0.08, 0.06, 0.08, 0.02, 0.01), mats.get('mat_food_tomato'));
        chunk.position.set(ox, 0.165, 0.02);
        g.add(chunk);
      });
    } else if (shape === 'COMPOTE_RUBY') {
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.06, 24, 18), mats.get('mat_food_strawberry'));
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
    } else if (shape === 'CROWN_TART_GOLD') {
      const crust = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.17, 0.08, 28), mats.get('mat_food_pastry_crust'));
      crust.position.y = 0.065;
      g.add(crust);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.16, 26, 20, 0, Math.PI * 2, 0, Math.PI * 0.5), mats.get('mat_food_cheese'));
      dome.position.y = 0.10;
      g.add(dome);
    } else if (shape === 'SHORTCAKE_BERRY') {
      const sponge = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.11, 28), mats.get('mat_fur_rabbit'));
      sponge.position.y = 0.08;
      g.add(sponge);
      const topBerry = new THREE.Mesh(new THREE.SphereGeometry(0.07, 24, 20), mats.get('mat_food_strawberry'));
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
        const puff = new THREE.Mesh(new THREE.SphereGeometry(o[3], 26, 20), mats.get('mat_liquid_soap_bubble'));
        puff.position.set(o[0], o[1], o[2]);
        g.add(puff);
      });
    } else {
      // AURORA_SWIRL_BOWL or PRISM_TOWER_PARFAIT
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
  // 5. Six Articulated 3D Animal Rigs + Dynamic Runaway Morph Parts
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
      rabbit: 'mat_fur_rabbit_ear',
      frog: 'mat_skin_frog_belly',
      pig: 'mat_fur_rabbit_ear',
      penguin: 'mat_fur_rabbit',
      lion_king: 'mat_fur_bear_muzzle'
    };

    const baseBodyMat = mats.get(bodyMatMap[species] || 'mat_fur_bear');
    const bellyMat = mats.get(bellyMatMap[species] || 'mat_fur_bear_muzzle');

    // Plump Lathe torso
    const torsoPts = [
      new THREE.Vector2(0.008, 0.00),
      new THREE.Vector2(0.32, 0.02),
      new THREE.Vector2(0.42, 0.22),
      new THREE.Vector2(0.39, 0.48),
      new THREE.Vector2(0.28, 0.66),
      new THREE.Vector2(0.008, 0.70)
    ];
    const torsoMesh = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 28), baseBodyMat);
    animPivot.add(torsoMesh);

    const bellyPatch = new THREE.Mesh(new THREE.SphereGeometry(0.27, 26, 20), bellyMat);
    bellyPatch.scale.set(0.95, 1.05, 0.45);
    bellyPatch.position.set(0, 0.33, 0.27);
    animPivot.add(bellyPatch);

    // Arms (clap during floral harmony & reactions!)
    const armL = new THREE.Mesh(new THREE.SphereGeometry(0.115, 24, 20), baseBodyMat);
    armL.scale.set(0.75, 1.5, 0.75);
    armL.position.set(-0.40, 0.40, 0.10);
    const armR = armL.clone();
    armR.position.x = 0.40;
    animPivot.add(armL, armR);

    // Head Group
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.86, 0.04);
    animPivot.add(headGroup);

    const headSphere = new THREE.Mesh(new THREE.SphereGeometry(0.33, 28, 24), baseBodyMat);
    headSphere.scale.set(1.06, 0.96, 1.0);
    headGroup.add(headSphere);

    // Eyes & cheeks
    [-1, 1].forEach(function (dir) {
      const eyeY = species === 'frog' ? 0.24 : 0.06;
      const eyeZ = species === 'frog' ? 0.16 : 0.28;
      if (species === 'frog') {
        const socket = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 20), baseBodyMat);
        socket.position.set(dir * 0.16, 0.23, 0.12);
        headGroup.add(socket);
      }
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.048, 24, 18), mats.get('mat_eye_dark'));
      eye.position.set(dir * 0.14, eyeY, eyeZ);
      headGroup.add(eye);

      const glint = new THREE.Mesh(new THREE.SphereGeometry(0.017, 16, 14), mats.get('mat_fur_rabbit'));
      glint.position.set(dir * 0.14 + 0.016, eyeY + 0.018, eyeZ + 0.036);
      headGroup.add(glint);
    });

    const cheekL = new THREE.Mesh(new THREE.SphereGeometry(0.075, 24, 18), mats.get('mat_flower_pink'));
    cheekL.position.set(-0.22, -0.04, 0.24);
    const cheekR = cheekL.clone();
    cheekR.position.x = 0.22;
    headGroup.add(cheekL, cheekR);

    // Species-specific features & morph props
    const earsPivot = new THREE.Group();
    headGroup.add(earsPivot);
    let hatGroup = null;
    let crownGroup = null;
    let bubbleShell = null;
    let cloudHalo = null;

    if (species === 'bear') {
      [-1, 1].forEach(function (dir) {
        const ear = new THREE.Mesh(new THREE.SphereGeometry(0.115, 24, 20), baseBodyMat);
        ear.position.set(dir * 0.25, 0.25, -0.02);
        earsPivot.add(ear);
      });
      const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.13, 24, 20), bellyMat);
      muzzle.scale.set(1.1, 0.85, 0.8);
      muzzle.position.set(0, -0.05, 0.29);
      headGroup.add(muzzle);

      hatGroup = new THREE.Group();
      hatGroup.position.set(0, 0.31, 0);
      const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.08, 24), mats.get('mat_fabric_chef_linen'));
      const hatPuff = new THREE.Mesh(new THREE.SphereGeometry(0.18, 24, 20), mats.get('mat_fabric_chef_linen'));
      hatPuff.position.y = 0.10;
      hatGroup.add(hatBrim, hatPuff);
      headGroup.add(hatGroup);
    } else if (species === 'rabbit') {
      [-1, 1].forEach(function (dir) {
        const earOuter = new THREE.Mesh(new THREE.SphereGeometry(0.095, 24, 20), baseBodyMat);
        earOuter.scale.set(0.75, 2.7, 0.45);
        earOuter.position.set(dir * 0.14, 0.42, 0);
        earOuter.rotation.z = dir * -0.15;
        earsPivot.add(earOuter);
      });
      const nose = new THREE.Mesh(new THREE.SphereGeometry(0.042, 20, 16), mats.get('mat_flower_pink'));
      nose.position.set(0, -0.02, 0.32);
      headGroup.add(nose);
    } else if (species === 'frog') {
      const smile = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.022, 14, 24, Math.PI), mats.get('mat_food_tomato'));
      smile.rotation.x = Math.PI;
      smile.position.set(0, -0.05, 0.29);
      headGroup.add(smile);
    } else if (species === 'pig') {
      const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.09, 26), mats.get('mat_flower_pink'));
      snout.rotation.x = Math.PI * 0.5;
      snout.position.set(0, -0.03, 0.31);
      headGroup.add(snout);
      [-1, 1].forEach(function (dir) {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.16, 24), baseBodyMat);
        ear.position.set(dir * 0.23, 0.25, 0.04);
        ear.rotation.z = dir * -0.45;
        earsPivot.add(ear);
      });
      bubbleShell = new THREE.Mesh(new THREE.SphereGeometry(0.68, 28, 24), mats.get('mat_liquid_soap_bubble'));
      bubbleShell.position.y = 0.52;
      bubbleShell.visible = false;
      animPivot.add(bubbleShell);
    } else if (species === 'penguin') {
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.16, 24), mats.get('mat_beak_orange'));
      beak.rotation.x = Math.PI * 0.5;
      beak.position.set(0, -0.02, 0.35);
      headGroup.add(beak);

      cloudHalo = new THREE.Group();
      cloudHalo.position.set(0, 0.55, 0);
      [[-0.14, 0, 0.11], [0.14, 0, 0.11], [0, 0.05, 0.13]].forEach(function (c) {
        const cl = new THREE.Mesh(new THREE.SphereGeometry(c[2], 24, 18), mats.get('mat_food_marshmallow'));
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
      // Royal velvet cape
      const cape = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.52, 0.68, 26, 1, true, Math.PI * 0.65, Math.PI * 1.7),
        mats.get('mat_fabric_royal_carpet')
      );
      cape.position.y = 0.35;
      animPivot.add(cape);

      // Dignified sculpted mane ring
      const maneGroup = new THREE.Group();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const tuft = new THREE.Mesh(new THREE.SphereGeometry(0.14, 24, 18), mats.get('mat_mane_lion_rich'));
        tuft.position.set(Math.cos(a) * 0.31, Math.sin(a) * 0.30, -0.05);
        maneGroup.add(tuft);
      }
      headGroup.add(maneGroup);
      rootGroup.userData.maneGroup = maneGroup;

      // Golden Royal Crown
      crownGroup = new THREE.Group();
      crownGroup.position.set(0, 0.36, 0);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.10, 26), mats.get('mat_metal_royal_gold'));
      crownGroup.add(band);
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2;
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.11, 20), mats.get('mat_metal_royal_gold'));
        spike.position.set(Math.cos(a) * 0.13, 0.09, Math.sin(a) * 0.13);
        crownGroup.add(spike);
      }
      headGroup.add(crownGroup);
    }

    // Mega Rainbow Afro Group (available on Lion King & rainbow prism reactions!)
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
      const curl = new THREE.Mesh(new THREE.SphereGeometry(o[3], 24, 20), mats.get('mat_hair_rainbow_afro'));
      curl.position.set(o[0], o[1], o[2]);
      afroGroup.add(curl);
    });
    afroGroup.visible = false;
    afroGroup.scale.setScalar(0.01);
    headGroup.add(afroGroup);

    // Comical Cartoon Star-Flame Breath Cone (hidden unless WACKY_FIRE!)
    const flameGroup = new THREE.Group();
    flameGroup.position.set(0, -0.05, 0.34);
    const flameCone = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.72, 26), mats.get('mat_vfx_star_flame'));
    flameCone.rotation.x = Math.PI * 0.52;
    flameCone.position.z = 0.36;
    flameGroup.add(flameCone);
    for (let s = 0; s < 3; s++) {
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 16), mats.get('mat_food_cheese'));
      orb.position.set((s - 1) * 0.15, 0.05, 0.55 + s * 0.12);
      flameGroup.add(orb);
    }
    flameGroup.visible = false;
    headGroup.add(flameGroup);

    // Floating 3D Speech Bubble Plaque above head
    const bubbleGroup = new THREE.Group();
    bubbleGroup.position.set(0.42, 1.56, 0.12);
    const plaqueGeo = createPlaqueGeometry(0.96, 0.64, 0.07, 0.14);
    const plaqueMesh = new THREE.Mesh(plaqueGeo, mats.get('mat_ceramic_plate'));
    const tailMesh = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.20, 20), mats.get('mat_ceramic_plate'));
    tailMesh.position.set(-0.26, -0.36, 0);
    tailMesh.rotation.z = -0.45;
    bubbleGroup.add(plaqueMesh, tailMesh);
    bubbleGroup.visible = false;
    rootGroup.add(bubbleGroup);

    rootGroup.add(createContactAODisc(aoMat, 0.46, 0.46, 0.005));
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
      cheekL: cheekL,
      cheekR: cheekR,
      earsPivot: earsPivot,
      hatGroup: hatGroup,
      crownGroup: crownGroup,
      bubbleShell: bubbleShell,
      cloudHalo: cloudHalo,
      afroGroup: afroGroup,
      flameGroup: flameGroup,
      bubbleGroup: bubbleGroup,
      bubblePlaqueMesh: plaqueMesh
    });

    return rootGroup;
  }

  // -------------------------------------------------------------------------
  // 6. Three Visible Accumulations (6 Cards, 16 Mess Nodes, 12 Flowers + Arch)
  // -------------------------------------------------------------------------
  function createCardCollectionBoard(mats, aoMat) {
    const group = new THREE.Group();
    const frame = new THREE.Mesh(createBevelBox(1.56, 1.18, 0.10, 0.06, 0.02), mats.get('mat_wood_dark_timber'));
    frame.position.y = 0.66;
    group.add(frame);

    const cork = new THREE.Mesh(createBevelBox(1.40, 1.02, 0.11, 0.04, 0.01), mats.get('mat_cork_board'));
    cork.position.set(0, 0.66, 0.015);
    group.add(cork);

    // Two support legs
    [-0.56, 0.56].forEach(function (lx) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.42, 24), mats.get('mat_wood_dark_timber'));
      leg.position.set(lx, 0.20, 0);
      group.add(leg);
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

      const pin = new THREE.Mesh(new THREE.SphereGeometry(0.032, 20, 16), mats.get('mat_food_tomato'));
      pin.position.set(0, 0.16, 0.025);
      pin.visible = false;
      cardGroup.add(pin);

      group.add(cardGroup);
      cardMeshes[sp] = { group: cardGroup, mesh: mesh, pin: pin, unlocked: false };
    });

    group.add(createContactAODisc(aoMat, 0.82, 0.32, 0.005));
    enableShadows(group, true, true);
    group.userData.cards = cardMeshes;
    return group;
  }

  // 16 Comical Picture-Book Mess Nodes (4 types x 4 slots)
  function createKitchenMessNodes(mats) {
    const group = new THREE.Group();
    const nodes = [];
    const slotCoords = [
      // Countertop & stove rim spots (y = 0.92)
      { x: -0.95, y: 0.92, z: 0.82, type: 'SAUCE_SPLASH' },
      { x: -0.42, y: 0.92, z: 1.24, type: 'FLOUR_PUFF' },
      { x: 0.38, y: 0.92, z: 1.26, type: 'SOAP_FOAM' },
      { x: 0.98, y: 0.92, z: 0.78, type: 'RAINBOW_DUST' },
      { x: -1.42, y: 0.92, z: 1.05, type: 'SOAP_FOAM' },
      { x: 1.36, y: 0.92, z: 1.10, type: 'SAUCE_SPLASH' },
      { x: 0.02, y: 0.92, z: 0.58, type: 'FLOUR_PUFF' },
      { x: 0.66, y: 0.92, z: 0.60, type: 'RAINBOW_DUST' },
      // Front apron & kitchen floor spots (y = 0.02)
      { x: -1.65, y: 0.02, z: 2.15, type: 'SAUCE_SPLASH' },
      { x: -0.75, y: 0.02, z: 2.28, type: 'FLOUR_PUFF' },
      { x: 0.22, y: 0.02, z: 2.25, type: 'SOAP_FOAM' },
      { x: 1.15, y: 0.02, z: 2.18, type: 'RAINBOW_DUST' },
      { x: 1.88, y: 0.02, z: 2.05, type: 'SOAP_FOAM' },
      { x: -1.18, y: 0.92, z: 0.58, type: 'RAINBOW_DUST' },
      { x: 1.58, y: 0.92, z: 0.68, type: 'FLOUR_PUFF' },
      { x: -0.48, y: 0.92, z: 0.56, type: 'SAUCE_SPLASH' }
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

      // Main puddle/puff + 2 cute satellite droplets
      const center = new THREE.Mesh(new THREE.SphereGeometry(0.115, 24, 18), m);
      center.scale.set(1.35, sc.type === 'SOAP_FOAM' ? 0.95 : 0.35, 1.25);
      node.add(center);

      [[-0.12, 0.08, 0.055], [0.13, -0.07, 0.048]].forEach(function (d) {
        const drop = new THREE.Mesh(new THREE.SphereGeometry(d[2], 20, 16), m);
        drop.scale.y = sc.type === 'SOAP_FOAM' ? 1.0 : 0.45;
        drop.position.set(d[0], 0.01, d[1]);
        node.add(drop);
      });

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

    // Lathe terracotta vase + bevelled planter box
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
    group.add(vase);

    const box = new THREE.Mesh(createBevelBox(0.92, 0.24, 0.38, 0.05, 0.02), mats.get('mat_wood_pine_crate'));
    box.position.set(0.18, 0.12, 0);
    group.add(box);

    const flowerMatCycle = ['mat_flower_red', 'mat_flower_yellow', 'mat_flower_pink', 'mat_flower_blue'];
    const flowerSlots = [];

    for (let i = 0; i < 12; i++) {
      const fGroup = new THREE.Group();
      const row = Math.floor(i / 4);
      const col = i % 4;
      const fx = -0.14 + col * 0.21 + (row % 2) * 0.05;
      const fz = (row - 1) * 0.09;
      const height = 0.36 + (i % 3) * 0.10 + row * 0.06;

      fGroup.position.set(fx, 0.24, fz);
      fGroup.rotation.z = (1.5 - col) * 0.12;

      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, height, 18), mats.get('mat_foliage_green'));
      stem.position.y = height * 0.5;
      fGroup.add(stem);

      const head = new THREE.Group();
      head.position.y = height;
      const pMat = mats.get(flowerMatCycle[i % 4]);
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2;
        const petal = new THREE.Mesh(new THREE.SphereGeometry(0.055, 20, 16), pMat);
        petal.scale.set(1.2, 0.45, 0.85);
        petal.position.set(Math.cos(a) * 0.062, 0, Math.sin(a) * 0.062);
        petal.rotation.y = -a;
        head.add(petal);
      }
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.042, 20, 16), mats.get('mat_food_cheese'));
      head.add(core);
      fGroup.add(head);

      fGroup.visible = false;
      fGroup.scale.setScalar(0.01);
      group.add(fGroup);
      flowerSlots.push(fGroup);
    }

    // 4-tier progressive floral arch vines (unlocked at 3, 6, 9, 12 flowers)
    const archTiers = [];
    for (let t = 0; t < 4; t++) {
      const tierGroup = new THREE.Group();
      const arc = new THREE.Mesh(
        new THREE.TorusGeometry(0.35 + t * 0.12, 0.026, 16, 28, Math.PI * 0.85),
        mats.get('mat_foliage_green')
      );
      arc.position.set(0.12, 0.42 + t * 0.08, -0.08);
      tierGroup.add(arc);
      for (let b = 0; b < 3; b++) {
        const bud = new THREE.Mesh(new THREE.SphereGeometry(0.048, 20, 16), mats.get(flowerMatCycle[(t + b) % 4]));
        const ang = 0.35 + b * 0.95;
        bud.position.set(0.12 + Math.cos(ang) * (0.35 + t * 0.12), 0.42 + t * 0.08 + Math.sin(ang) * (0.35 + t * 0.12), -0.06);
        tierGroup.add(bud);
      }
      tierGroup.visible = false;
      group.add(tierGroup);
      archTiers.push(tierGroup);
    }

    group.add(createContactAODisc(aoMat, 0.65, 0.32, 0.005));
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

    // Tripod easel legs
    [-0.85, 0.85].forEach(function (lx) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.3, 24), mats.get('mat_wood_dark_timber'));
      leg.position.set(lx, 1.55, 0);
      leg.rotation.z = lx * -0.10;
      group.add(leg);
    });
    const backLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.2, 24), mats.get('mat_wood_dark_timber'));
    backLeg.position.set(0, 1.5, -0.55);
    backLeg.rotation.x = 0.22;
    group.add(backLeg);

    // Ornate bevelled Golden Picture Frame
    const outerFrame = new THREE.Mesh(createBevelBox(2.90, 2.15, 0.18, 0.12, 0.045), mats.get('mat_metal_royal_gold'));
    outerFrame.position.set(0, 1.85, 0.08);
    group.add(outerFrame);

    // Painting relief canvas backing
    const canvasBacking = new THREE.Mesh(createBevelBox(2.52, 1.78, 0.12, 0.05, 0.015), mats.get('mat_ceramic_plate'));
    canvasBacking.position.set(0, 1.85, 0.14);
    group.add(canvasBacking);

    // Build 3 sculpted 3D relief scenes inside the frame!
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

    // Backdrop medallion colour
    const bgMat = isAfro ? mats.get('mat_liquid_soup_prism') : mats.get('mat_fabric_royal_carpet');
    const bgPlate = new THREE.Mesh(createBevelBox(2.42, 1.68, 0.04, 0.04, 0.01), bgMat);
    g.add(bgPlate);

    // Center Sculpted Lion King Bust
    const kingBust = new THREE.Group();
    kingBust.position.set(0, -0.08, 0.08);
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.32, 26, 22), mats.get('mat_fur_lion_gold'));
    torso.position.y = -0.32;
    kingBust.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 28, 24), mats.get('mat_fur_lion_gold'));
    head.position.y = 0.08;
    kingBust.add(head);

    [-0.10, 0.10].forEach(function (ex) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.036, 18, 16), mats.get('mat_eye_dark'));
      eye.position.set(ex, 0.12, 0.25);
      kingBust.add(eye);
    });

    if (isAfro) {
      // Giant sculpted Rainbow Afro in the painting!
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const puff = new THREE.Mesh(new THREE.SphereGeometry(0.19, 24, 20), mats.get('mat_hair_rainbow_afro'));
        puff.position.set(Math.cos(a) * 0.34, 0.16 + Math.sin(a) * 0.28, 0.02);
        kingBust.add(puff);
      }
      const topPuff = new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 20), mats.get('mat_hair_rainbow_afro'));
      topPuff.position.set(0, 0.36, 0.05);
      kingBust.add(topPuff);
    } else {
      // Dignified Royal Mane
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const mane = new THREE.Mesh(new THREE.SphereGeometry(0.12, 22, 18), mats.get('mat_mane_lion_rich'));
        mane.position.set(Math.cos(a) * 0.27, 0.08 + Math.sin(a) * 0.26, -0.02);
        kingBust.add(mane);
      }
    }

    // Golden Crown perched on mane or high atop the Afro!
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.11, 0.11, 24), mats.get('mat_metal_royal_gold'));
    crown.position.set(0, isAfro ? 0.58 : 0.38, 0.06);
    kingBust.add(crown);

    // Flower wreath crown on top of Afro in Legendary Both-Max ending!
    if (hasFlowersAndAfro || !isAfro) {
      const fMats = ['mat_flower_red', 'mat_flower_yellow', 'mat_flower_pink', 'mat_flower_blue'];
      for (let f = 0; f < 8; f++) {
        const a = (f / 8) * Math.PI * 2;
        const bl = new THREE.Mesh(new THREE.SphereGeometry(0.085, 20, 16), mats.get(fMats[f % 4]));
        bl.position.set(Math.cos(a) * 0.96, Math.sin(a) * 0.62, 0.07);
        g.add(bl);
      }
    }

    // Surrounding joyful animal friends medallions
    const friendSpecs = [
      [-0.76, 0.26, 'mat_fur_bear'],
      [0.76, 0.26, 'mat_fur_rabbit'],
      [-0.82, -0.32, 'mat_skin_frog'],
      [0.82, -0.32, 'mat_skin_pig']
    ];
    friendSpecs.forEach(function (fs, idx) {
      const pal = new THREE.Mesh(new THREE.SphereGeometry(isAfro && idx === 1 ? 0.24 : 0.18, 24, 20), mats.get(fs[2]));
      pal.position.set(fs[0], fs[1], 0.08);
      g.add(pal);
      if (isAfro) {
        const spark = new THREE.Mesh(
          new THREE.SphereGeometry(0.09, 20, 16),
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
  // 8. High-Density Environment & Stage Architecture (with InstancedMesh!)
  // -------------------------------------------------------------------------
  function buildWorldEnvironment(scene, mats, aoMat) {
    const world = new THREE.Group();
    scene.add(world);

    // 1024x1024 Courtyard Ground Mesh
    const groundGeo = new THREE.CylinderGeometry(24, 24, 0.3, 48);
    const groundMesh = new THREE.Mesh(groundGeo, mats.get('mat_ground_courtyard'));
    groundMesh.position.y = -0.15;
    groundMesh.receiveShadow = true;
    world.add(groundMesh);

    // InstancedMesh #1: 48 Rounded Courtyard Border Cobblestones
    const cobbleGeo = new THREE.SphereGeometry(0.24, 24, 18);
    cobbleGeo.scale(1.25, 0.45, 1.05);
    const cobbleInst = new THREE.InstancedMesh(cobbleGeo, mats.get('mat_stone_castle_pillar'), 48);
    cobbleInst.castShadow = true;
    cobbleInst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const rad = 5.4 + (i % 3) * 0.42;
      dummy.position.set(Math.cos(a) * rad, 0.06, Math.sin(a) * rad - 0.8);
      dummy.rotation.set(0, a + i * 0.5, 0);
      dummy.scale.setScalar(0.85 + (i % 4) * 0.14);
      dummy.updateMatrix();
      cobbleInst.setMatrixAt(i, dummy.matrix);
    }
    world.add(cobbleInst);

    // InstancedMesh #2: 36 Stylized Forest / Garden Tree Canopies + 18 Trunks
    const foliageGeo = new THREE.SphereGeometry(0.95, 24, 20);
    const foliageInst = new THREE.InstancedMesh(foliageGeo, mats.get('mat_foliage_green'), 36);
    foliageInst.castShadow = true;
    foliageInst.receiveShadow = true;

    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.26, 1.8, 20);
    const trunkInst = new THREE.InstancedMesh(trunkGeo, mats.get('mat_wood_dark_timber'), 18);
    trunkInst.castShadow = true;
    trunkInst.receiveShadow = true;

    for (let t = 0; t < 18; t++) {
      const ang = Math.PI * 0.12 + (t / 17) * Math.PI * 0.76 + Math.PI; // semicircle behind stage (z < 0)
      const dist = 7.8 + (t % 3) * 1.6;
      const tx = Math.cos(ang) * dist;
      const tz = Math.sin(ang) * dist - 1.2;

      dummy.position.set(tx, 0.9, tz);
      dummy.rotation.set(0, t, 0);
      dummy.scale.set(1, 1 + (t % 3) * 0.2, 1);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(t, dummy.matrix);

      // Two layered spherical puffs per tree
      for (let layer = 0; layer < 2; layer++) {
        dummy.position.set(tx + (layer === 1 ? 0.22 : -0.12), 2.1 + layer * 0.82, tz);
        dummy.scale.setScalar(1.05 - layer * 0.22 + (t % 2) * 0.15);
        dummy.updateMatrix();
        foliageInst.setMatrixAt(t * 2 + layer, dummy.matrix);
      }

      const treeAo = createContactAODisc(aoMat, 1.1, 1.1, 0.004);
      treeAo.position.set(tx, 0.004, tz);
      world.add(treeAo);
    }
    world.add(trunkInst, foliageInst);

    // InstancedMesh #3: 40 Garden Wildflower Blossoms
    const wildGeo = new THREE.SphereGeometry(0.11, 18, 14);
    wildGeo.scale(1.2, 0.55, 1.2);
    const wildInst = new THREE.InstancedMesh(wildGeo, mats.get('mat_flower_yellow'), 40);
    for (let w = 0; w < 40; w++) {
      const ang = (w / 40) * Math.PI * 2;
      const rad = 6.2 + (w % 5) * 0.85;
      dummy.position.set(Math.cos(ang) * rad, 0.08, Math.sin(ang) * rad - 0.8);
      dummy.rotation.set(0, w, 0);
      dummy.scale.setScalar(0.8 + (w % 3) * 0.25);
      dummy.updateMatrix();
      wildInst.setMatrixAt(w, dummy.matrix);
    }
    world.add(wildInst);

    // Shared Chef Workbench Counter (Foreground)
    const counterGroup = new THREE.Group();
    const counterBase = new THREE.Mesh(createBevelBox(5.20, 0.88, 1.38, 0.08, 0.03), mats.get('mat_wood_oak_counter'));
    counterBase.position.set(0, 0.44, 0.95);
    counterGroup.add(counterBase);

    const counterTop = new THREE.Mesh(createBevelBox(5.40, 0.10, 1.52, 0.06, 0.025), mats.get('mat_wood_pine_crate'));
    counterTop.position.set(0, 0.89, 0.95);
    counterGroup.add(counterTop);

    const counterAO = createContactAODisc(aoMat, 2.85, 0.92, 0.005);
    counterAO.position.set(0, 0.005, 0.95);
    counterGroup.add(counterAO);
    enableShadows(counterGroup, true, true);
    world.add(counterGroup);

    // Six Front Ingredient Crates
    const ingredientIds = ['tomato', 'cheese', 'strawberry', 'chili', 'marshmallow', 'rainbow_shroom'];
    const crateEntries = [];
    ingredientIds.forEach(function (id, idx) {
      const cx = -2.15 + idx * 0.86;
      const cz = 1.92;
      const crateGroup = new THREE.Group();
      crateGroup.position.set(cx, 0, cz);

      const box = new THREE.Mesh(createBevelBox(0.74, 0.62, 0.68, 0.06, 0.022), mats.get('mat_wood_pine_crate'));
      box.position.y = 0.31;
      box.userData = { interactType: 'INGREDIENT_CRATE', ingredientId: id };
      crateGroup.add(box);

      // Gold rim highlight for supercharged wacky crates (Chain 1!)
      const superRim = new THREE.Mesh(
        createBevelBox(0.78, 0.10, 0.72, 0.05, 0.015),
        mats.get('mat_metal_royal_gold')
      );
      superRim.position.y = 0.60;
      superRim.visible = false;
      crateGroup.add(superRim);

      // Pile of 3 tactile 3D ingredients inside each crate
      [[-0.14, 0.66, -0.06], [0.14, 0.66, -0.04], [0, 0.72, 0.08]].forEach(function (ip) {
        const item = createIngredientMesh(id, mats);
        item.position.set(ip[0], ip[1], ip[2]);
        item.traverse(function (m) {
          if (m.isMesh) {
            m.userData = { interactType: 'INGREDIENT_CRATE', ingredientId: id };
          }
        });
        crateGroup.add(item);
      });

      crateGroup.add(createContactAODisc(aoMat, 0.44, 0.42, 0.005));
      enableShadows(crateGroup, true, true);
      world.add(crateGroup);

      crateEntries.push({
        id: id,
        isWacky: idx >= 3,
        group: crateGroup,
        superRim: superRim
      });
    });

    // Yellow Kitchen Cleaning Sponge on right side of counter
    const spongeGroup = new THREE.Group();
    spongeGroup.position.set(2.22, 0.99, 1.24);
    const spongeBody = new THREE.Mesh(createBevelBox(0.38, 0.12, 0.26, 0.05, 0.02), mats.get('mat_sponge_foam'));
    const spongeScrub = new THREE.Mesh(createBevelBox(0.36, 0.04, 0.24, 0.04, 0.01), mats.get('mat_foliage_green'));
    spongeScrub.position.y = -0.06;
    spongeBody.userData = { interactType: 'SPONGE' };
    spongeScrub.userData = { interactType: 'SPONGE' };
    spongeGroup.add(spongeBody, spongeScrub);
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
      crates: crateEntries,
      spongeGroup: spongeGroup,
      stageSets: [stage1Group, stage2Group, stage3Group],
      grandEasel: stage3Group.userData.grandEasel
    };
  }

  function buildStage1StallSet(mats, aoMat) {
    const g = new THREE.Group();
    // Two warm wooden stall posts + striped fabric canopy + wood barrel
    [-2.55, 2.55].forEach(function (px) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 3.35, 24), mats.get('mat_wood_dark_timber'));
      post.position.set(px, 1.67, 0.35);
      g.add(post);
    });
    const awning = new THREE.Mesh(createBevelBox(5.65, 0.14, 2.25, 0.06, 0.025), mats.get('mat_fabric_awning_stripe'));
    awning.position.set(0, 3.28, 0.55);
    awning.rotation.x = 0.20;
    g.add(awning);

    // Cozy wooden barrel beside stall
    const barrelPts = [
      new THREE.Vector2(0.006, 0),
      new THREE.Vector2(0.32, 0),
      new THREE.Vector2(0.40, 0.38),
      new THREE.Vector2(0.32, 0.76),
      new THREE.Vector2(0.006, 0.76)
    ];
    const barrel = new THREE.Mesh(new THREE.LatheGeometry(barrelPts, 26), mats.get('mat_wood_oak_counter'));
    barrel.position.set(-3.25, 0, -0.35);
    g.add(barrel);
    const bAo = createContactAODisc(aoMat, 0.45, 0.45, 0.005);
    bAo.position.set(-3.25, 0.005, -0.35);
    g.add(bAo);

    // Single wooden stool at center guest spot
    const stool = createGuestStool(mats, aoMat, false);
    stool.position.set(0, 0, -1.25);
    g.add(stool);

    enableShadows(g, true, true);
    return g;
  }

  function buildStage2RestaurantSet(mats, aoMat) {
    const g = new THREE.Group();

    // Terracotta Brick side & low back walls + spice jar shelves (InstancedMesh #4: 24 spice jars!)
    [-3.75, 3.75].forEach(function (wx) {
      const wall = new THREE.Mesh(createBevelBox(1.45, 3.4, 0.45, 0.06, 0.02), mats.get('mat_brick_terracotta'));
      wall.position.set(wx, 1.7, -2.55);
      g.add(wall);

      const shelf = new THREE.Mesh(createBevelBox(1.30, 0.09, 0.34, 0.03, 0.015), mats.get('mat_wood_dark_timber'));
      shelf.position.set(wx, 2.05, -2.24);
      g.add(shelf);
    });

    const lowBackWall = new THREE.Mesh(createBevelBox(6.2, 1.25, 0.40, 0.06, 0.02), mats.get('mat_brick_terracotta'));
    lowBackWall.position.set(0, 0.62, -2.75);
    g.add(lowBackWall);

    const jarGeo = new THREE.CylinderGeometry(0.085, 0.095, 0.24, 22);
    const jarInst = new THREE.InstancedMesh(jarGeo, mats.get('mat_glass_jar'), 16);
    const dummy = new THREE.Object3D();
    for (let j = 0; j < 16; j++) {
      const side = j < 8 ? -3.75 : 3.75;
      const localIdx = j % 8;
      dummy.position.set(side - 0.46 + (localIdx % 4) * 0.30, 2.22 - Math.floor(localIdx / 4) * 0.52, -2.22);
      dummy.scale.setScalar(0.9 + (j % 3) * 0.12);
      dummy.updateMatrix();
      jarInst.setMatrixAt(j, dummy.matrix);
    }
    g.add(jarInst);

    // 3 simultaneous counter stools
    [-1.55, 0, 1.55].forEach(function (sx) {
      const st = createGuestStool(mats, aoMat, false);
      st.position.set(sx, 0, -1.25);
      g.add(st);
    });

    g.visible = false;
    enableShadows(g, true, true);
    return g;
  }

  function buildStage3RoyalSet(mats, aoMat) {
    const g = new THREE.Group();

    // Plush Royal Red Carpet
    const carpet = new THREE.Mesh(createBevelBox(6.6, 0.035, 5.6, 0.08, 0.01), mats.get('mat_fabric_royal_carpet'));
    carpet.position.set(0, 0.018, -0.5);
    g.add(carpet);

    // 4 Lathe Castle Marble Columns with Gold Capitals
    [[-3.8, -1.4], [3.8, -1.4], [-3.5, -3.6], [3.5, -3.6]].forEach(function (cp) {
      const colPts = [
        new THREE.Vector2(0.01, 0),
        new THREE.Vector2(0.36, 0),
        new THREE.Vector2(0.32, 0.25),
        new THREE.Vector2(0.26, 3.3),
        new THREE.Vector2(0.38, 3.55),
        new THREE.Vector2(0.01, 3.55)
      ];
      const pillar = new THREE.Mesh(new THREE.LatheGeometry(colPts, 28), mats.get('mat_stone_castle_pillar'));
      pillar.position.set(cp[0], 0, cp[1]);
      g.add(pillar);

      const goldRing = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.04, 16, 28), mats.get('mat_metal_royal_gold'));
      goldRing.rotation.x = Math.PI * 0.5;
      goldRing.position.set(cp[0], 3.25, cp[1]);
      g.add(goldRing);
    });

    // Golden Chandelier overhead
    const chandelier = new THREE.Group();
    chandelier.position.set(0, 3.65, -1.1);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.045, 18, 32), mats.get('mat_metal_royal_gold'));
    ring.rotation.x = Math.PI * 0.5;
    chandelier.add(ring);
    for (let c = 0; c < 6; c++) {
      const a = (c / 6) * Math.PI * 2;
      const candle = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 16), mats.get('mat_vfx_star_flame'));
      candle.position.set(Math.cos(a) * 0.85, 0.12, Math.sin(a) * 0.85);
      chandelier.add(candle);
    }
    g.add(chandelier);

    // 4 Party Seats (Seats: -2.15, -0.72 [King Throne!], 0.72, 2.15)
    [-2.15, -0.72, 0.72, 2.15].forEach(function (sx, idx) {
      const isThrone = idx === 1;
      const st = createGuestStool(mats, aoMat, isThrone);
      st.position.set(sx, 0, -1.32);
      g.add(st);
    });

    // Golden Grand Easel centered behind the Royal Banquet for Finale Reveal!
    const grandEasel = createGrandEaselGroup(mats, aoMat);
    grandEasel.position.set(0, 0, -3.55);
    g.add(grandEasel);

    g.visible = false;
    enableShadows(g, true, true);
    g.userData.grandEasel = grandEasel;
    return g;
  }

  function createGuestStool(mats, aoMat, isRoyalThrone) {
    const g = new THREE.Group();
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.22, 0.34, 24),
      mats.get(isRoyalThrone ? 'mat_metal_royal_gold' : 'mat_wood_dark_timber')
    );
    leg.position.y = 0.17;
    g.add(leg);

    const cushion = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.30, 0.10, 28),
      mats.get(isRoyalThrone ? 'mat_fabric_royal_carpet' : 'mat_fabric_awning_stripe')
    );
    cushion.position.y = 0.36;
    g.add(cushion);

    if (isRoyalThrone) {
      const back = new THREE.Mesh(createBevelBox(0.76, 0.95, 0.12, 0.10, 0.03), mats.get('mat_metal_royal_gold'));
      back.position.set(0, 0.85, -0.28);
      g.add(back);
    }

    g.add(createContactAODisc(aoMat, 0.38, 0.38, 0.005));
    return g;
  }

  const ModelsModule = Object.freeze({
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
