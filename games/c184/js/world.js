/* global THREE, CaveTextures */
/**
 * js/world.js
 * True-3D World Builder for 『ほたるのランタンと影のどうくつ』
 * Exact object quantities from 核の指示文:
 * - 3 Stages (9 sub-zones): Stage 1 Shallow Cave -> Stage 2 Subterranean Lake Raft -> Stage 3 Grand Crystal Hall
 * - 18 Wall/Pillar Cracks (6 per stage, 2.2x forgiving hit radius, 2 fireflies per crack -> 36 max)
 * - 12 Multi-Facet Gems (4 colors x 3 = 12, mounted onto 12 real slots on explorer's glowing backpack)
 * - 6 Big Shadows & Comical 3D Creatures (8 total character bodies including 3-stacked Rock-Bear Cubs)
 * - 19 Crystals (6 Resonance Gate Crystals + 13-crystal Grand Altar Cluster [1 Main + 12 Sub])
 * - 1 Wooden Raft (movable oar + 6 companion boarding slots) + 6 Movable Route Gimmicks
 * - 65 InstancedMesh Cave Rocks / Arches / Stalactites
 * - 1 Reflective Lake Water Surface Mesh
 * - 36 InstancedMesh Glowing Moss Cushions (18) & Round Night-Mushrooms (18)
 */
(function (global) {
  'use strict';

  const GEM_TYPES = [
    { key: 'amber', matKey: 'gemAmber', hue: 78 },
    { key: 'emerald', matKey: 'gemEmerald', hue: 154 },
    { key: 'sapphire', matKey: 'gemSapphire', hue: 248 },
    { key: 'rose', matKey: 'gemRose', hue: 348 }
  ];

  // Helper: LatheGeometry with guaranteed bottom-center -> outer rim -> top-center winding (+Y top normals)
  function createLatheFromBottomToTop(profilePairs, segments) {
    const pts = profilePairs.map((p) => new THREE.Vector2(Math.max(0.001, p[0]), p[1]));
    const geo = new THREE.LatheGeometry(pts, segments || 32);
    geo.computeVertexNormals();
    return geo;
  }

  // Helper: Beveled hexagonal crystal prism via ExtrudeGeometry
  function createFacetedCrystalGeometry(radius, height, bevel) {
    const shape = new THREE.Shape();
    const sides = 6;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const r = radius * (i % 2 === 0 ? 1.0 : 0.88);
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
    geo.computeVertexNormals();
    return geo;
  }

  // Helper: Ground Contact Shadow (AO disc)
  function createContactAO(radiusX, radiusZ, mat) {
    const geo = new THREE.PlaneGeometry(radiusX * 2, radiusZ * 2);
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, mat);
    m.position.y = 0.025;
    m.renderOrder = 1;
    return m;
  }

  // Helper: Spooky-yet-playful 3D Silhouette Cutout projected behind/ahead of an unrevealed creature
  function createShadowSilhouetteMesh(speciesIdx, mat) {
    const shape = new THREE.Shape();
    if (speciesIdx === 0) {
      // Big Horned Monster silhouette (actually Mole's mushroom hat + digging claws!)
      shape.moveTo(-1.1, 0);
      shape.quadraticCurveTo(-1.3, 1.3, -0.7, 1.8);
      shape.lineTo(-1.15, 2.65);
      shape.quadraticCurveTo(-0.4, 2.4, 0, 2.5);
      shape.quadraticCurveTo(0.4, 2.4, 1.15, 2.65);
      shape.lineTo(0.7, 1.8);
      shape.quadraticCurveTo(1.3, 1.3, 1.1, 0);
    } else if (speciesIdx === 1) {
      // Tall swaying Serpent silhouette (actually Rabbit-Lizard's long ears!)
      shape.moveTo(-0.7, 0);
      shape.quadraticCurveTo(-1.0, 1.1, -0.35, 1.8);
      shape.quadraticCurveTo(-0.85, 2.6, -0.15, 3.1);
      shape.quadraticCurveTo(0.55, 2.7, 0.35, 1.8);
      shape.quadraticCurveTo(0.95, 1.0, 0.7, 0);
    } else if (speciesIdx === 2) {
      // Sea-Dragon neck & fin silhouette (actually Frog on swim-ring!)
      shape.moveTo(-1.3, 0);
      shape.quadraticCurveTo(-1.4, 1.0, -0.5, 1.4);
      shape.quadraticCurveTo(-0.6, 2.5, 0.1, 2.8);
      shape.quadraticCurveTo(0.7, 2.5, 0.5, 1.4);
      shape.quadraticCurveTo(1.4, 1.0, 1.3, 0);
    } else if (speciesIdx === 3) {
      // Multi-armed swaying Kraken-weed silhouette (actually Otter's waterweed wig!)
      shape.moveTo(-1.0, 0);
      shape.lineTo(-1.1, 1.5);
      shape.quadraticCurveTo(-1.4, 2.4, -0.7, 2.6);
      shape.quadraticCurveTo(-0.3, 2.1, 0, 2.8);
      shape.quadraticCurveTo(0.3, 2.1, 0.7, 2.6);
      shape.quadraticCurveTo(1.4, 2.4, 1.1, 1.5);
      shape.lineTo(1.0, 0);
    } else if (speciesIdx === 4) {
      // Towering Giant Golem silhouette (actually 3 tiny Bear Cubs stacked 3-high!)
      shape.moveTo(-1.25, 0);
      shape.lineTo(-1.35, 1.3);
      shape.lineTo(-1.05, 2.3);
      shape.quadraticCurveTo(-0.8, 3.3, 0, 3.45);
      shape.quadraticCurveTo(0.8, 3.3, 1.05, 2.3);
      shape.lineTo(1.35, 1.3);
      shape.lineTo(1.25, 0);
    } else {
      // Giant Winged Bird Monster silhouette (actually sleepy Owl-Squirrel in fern blanket!)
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
    const m = mat.clone();
    const mesh = new THREE.Mesh(geo, m);
    return mesh;
  }

  // Build each of the 6 Comical 3D Creatures (with 8 total character bodies for species 0..5)
  function buildComicalCreature(speciesIdx, materials) {
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const sphere28 = new THREE.SphereGeometry(1, 28, 24);
    const eyeGeo = new THREE.SphereGeometry(0.065, 24, 18);
    const pupilMat = materials.eyeDark;
    const parts = { ears: [], extra: null, cubs: [] };

    const addEyes = (parent, y, z, spread, scale) => {
      const eL = new THREE.Mesh(eyeGeo, pupilMat);
      const eR = new THREE.Mesh(eyeGeo, pupilMat);
      eL.position.set(-spread, y, z);
      eR.position.set(spread, y, z);
      eL.scale.setScalar(scale || 1);
      eR.scale.setScalar(scale || 1);
      parent.add(eL, eR);
    };

    if (speciesIdx === 0) {
      // 0: Chubby Mole with Giant Red-Spotted Mushroom Cap Hat
      const torso = new THREE.Mesh(sphere28, materials.creatureMole);
      torso.scale.set(0.46, 0.44, 0.44);
      torso.position.y = 0.44;
      torso.castShadow = true;
      bodyGroup.add(torso);

      const snout = new THREE.Mesh(sphere28, materials.explorerSkin);
      snout.scale.set(0.16, 0.13, 0.18);
      snout.position.set(0, 0.42, 0.42);
      bodyGroup.add(snout);
      addEyes(bodyGroup, 0.53, 0.39, 0.16, 1.0);

      // LatheGeometry mushroom cap (bottom-center -> outer rim -> top-center -> +Y normal!)
      const capGeo = createLatheFromBottomToTop([
        [0.0, 0.0],
        [0.58, 0.02],
        [0.64, 0.12],
        [0.48, 0.30],
        [0.22, 0.42],
        [0.0, 0.45]
      ], 32);
      const cap = new THREE.Mesh(capGeo, materials.mushroomCapRed);
      cap.position.set(0, 0.75, -0.02);
      cap.rotation.x = -0.12;
      cap.castShadow = true;
      bodyGroup.add(cap);
      parts.extra = cap;

      const pawGeo = new THREE.SphereGeometry(0.11, 24, 18);
      const pawL = new THREE.Mesh(pawGeo, materials.explorerSkin);
      const pawR = new THREE.Mesh(pawGeo, materials.explorerSkin);
      pawL.position.set(-0.34, 0.24, 0.28);
      pawR.position.set(0.34, 0.24, 0.28);
      bodyGroup.add(pawL, pawR);

    } else if (speciesIdx === 1) {
      // 1: Sleepy Lop-Eared Rabbit-Lizard (Light-Shy)
      const torso = new THREE.Mesh(sphere28, materials.creatureRabbitLizard);
      torso.scale.set(0.38, 0.42, 0.46);
      torso.position.y = 0.42;
      torso.castShadow = true;
      bodyGroup.add(torso);

      const head = new THREE.Mesh(sphere28, materials.creatureRabbitLizard);
      head.scale.set(0.32, 0.30, 0.32);
      head.position.set(0, 0.76, 0.12);
      head.castShadow = true;
      bodyGroup.add(head);
      addEyes(bodyGroup, 0.79, 0.40, 0.13, 0.95);

      // Long ribbon ears (fold over face if startled!)
      const earGeo = new THREE.CylinderGeometry(0.07, 0.11, 0.72, 24);
      earGeo.translate(0, 0.32, 0);
      const earL = new THREE.Mesh(earGeo, materials.creatureRabbitLizard);
      const earR = new THREE.Mesh(earGeo, materials.creatureRabbitLizard);
      earL.position.set(-0.18, 0.95, 0.08);
      earR.position.set(0.18, 0.95, 0.08);
      earL.rotation.z = 0.38;
      earR.rotation.z = -0.38;
      earL.castShadow = earR.castShadow = true;
      bodyGroup.add(earL, earR);
      parts.ears.push(earL, earR);

      // Curly tail
      const tail = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.065, 20, 28, Math.PI * 1.4), materials.creatureRabbitLizard);
      tail.position.set(0, 0.42, -0.45);
      tail.rotation.y = Math.PI * 0.5;
      bodyGroup.add(tail);

    } else if (speciesIdx === 2) {
      // 2: Big Frog Hugging Round Pumice Swim-Ring (Light-Lover)
      const torso = new THREE.Mesh(sphere28, materials.creatureFrog);
      torso.scale.set(0.45, 0.42, 0.42);
      torso.position.y = 0.45;
      torso.castShadow = true;
      bodyGroup.add(torso);

      // Bulging cheerful frog eyes on top
      const bumpL = new THREE.Mesh(sphere28, materials.creatureFrog);
      const bumpR = new THREE.Mesh(sphere28, materials.creatureFrog);
      bumpL.scale.setScalar(0.14);
      bumpR.scale.setScalar(0.14);
      bumpL.position.set(-0.20, 0.82, 0.16);
      bumpR.position.set(0.20, 0.82, 0.16);
      bodyGroup.add(bumpL, bumpR);
      addEyes(bodyGroup, 0.84, 0.27, 0.20, 1.1);

      // Round pumice stone swim-ring around waist (Torus 24x32 segments)
      const ringGeo = new THREE.TorusGeometry(0.48, 0.14, 24, 32);
      ringGeo.rotateX(Math.PI / 2);
      const ring = new THREE.Mesh(ringGeo, materials.bridgeStone);
      ring.position.y = 0.36;
      ring.castShadow = true;
      bodyGroup.add(ring);
      parts.extra = ring;

    } else if (speciesIdx === 3) {
      // 3: Sleeping Otter with Fluffy Waterweed Wig (Light-Shy)
      const torso = new THREE.Mesh(sphere28, materials.creatureOtter);
      torso.scale.set(0.36, 0.48, 0.38);
      torso.position.y = 0.46;
      torso.castShadow = true;
      bodyGroup.add(torso);

      const head = new THREE.Mesh(sphere28, materials.creatureOtter);
      head.scale.set(0.30, 0.28, 0.30);
      head.position.set(0, 0.86, 0.06);
      head.castShadow = true;
      bodyGroup.add(head);

      const muzzle = new THREE.Mesh(sphere28, materials.explorerSkin);
      muzzle.scale.set(0.17, 0.11, 0.14);
      muzzle.position.set(0, 0.83, 0.31);
      bodyGroup.add(muzzle);
      addEyes(bodyGroup, 0.90, 0.31, 0.12, 0.9);

      // Comical waterweed wig (6 curved moss strands on top of head)
      const wig = new THREE.Group();
      wig.position.set(0, 1.06, 0.04);
      const strandGeo = new THREE.CylinderGeometry(0.035, 0.065, 0.44, 24);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const st = new THREE.Mesh(strandGeo, materials.glowMoss);
        st.position.set(Math.cos(a) * 0.14, -0.05, Math.sin(a) * 0.14);
        st.rotation.z = Math.cos(a) * 0.65;
        st.rotation.x = Math.sin(a) * 0.65;
        wig.add(st);
      }
      bodyGroup.add(wig);
      parts.extra = wig;

    } else if (speciesIdx === 4) {
      // 4: Three Tiny Round Rock-Bear Cubs Stacked Vertically on Shoulders (3 bodies = 8 meshes total!)
      const sizes = [0.36, 0.29, 0.23];
      const heights = [0.34, 0.84, 1.24];
      for (let c = 0; c < 3; c++) {
        const cub = new THREE.Group();
        cub.position.y = heights[c];
        const bMesh = new THREE.Mesh(sphere28, materials.creatureRockBear);
        bMesh.scale.set(sizes[c], sizes[c] * 0.92, sizes[c] * 0.92);
        bMesh.castShadow = true;
        cub.add(bMesh);

        // Round bear ears
        const earL = new THREE.Mesh(sphere28, materials.creatureRockBear);
        const earR = new THREE.Mesh(sphere28, materials.creatureRockBear);
        earL.scale.setScalar(sizes[c] * 0.34);
        earR.scale.setScalar(sizes[c] * 0.34);
        earL.position.set(-sizes[c] * 0.68, sizes[c] * 0.72, 0);
        earR.position.set(sizes[c] * 0.68, sizes[c] * 0.72, 0);
        cub.add(earL, earR);
        addEyes(cub, sizes[c] * 0.15, sizes[c] * 0.86, sizes[c] * 0.36, sizes[c] * 2.5);

        if (c === 2) {
          // Tiny amber crystal crown on the top cub!
          const crown = new THREE.Mesh(createFacetedCrystalGeometry(0.08, 0.20, 0.02), materials.gemAmber);
          crown.position.y = sizes[c] * 0.88;
          cub.add(crown);
        }
        bodyGroup.add(cub);
        parts.cubs.push(cub);
      }

    } else {
      // 5: Sleepy Owl-Squirrel Wrapped in Fern-Leaf Blanket (Light-Shy)
      const torso = new THREE.Mesh(sphere28, materials.creatureOwlSquirrel);
      torso.scale.set(0.42, 0.48, 0.40);
      torso.position.y = 0.48;
      torso.castShadow = true;
      bodyGroup.add(torso);

      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.14, 24), materials.explorerHat);
      beak.rotation.x = Math.PI * 0.5;
      beak.position.set(0, 0.58, 0.41);
      bodyGroup.add(beak);
      addEyes(bodyGroup, 0.64, 0.36, 0.15, 1.15);

      // Fern-leaf blanket wings (close tightly over face if over-illuminated!)
      const wingGeo = new THREE.SphereGeometry(0.38, 24, 20);
      wingGeo.scale(0.32, 1.12, 0.78);
      const wingL = new THREE.Mesh(wingGeo, materials.glowMoss);
      const wingR = new THREE.Mesh(wingGeo, materials.glowMoss);
      wingL.position.set(-0.38, 0.50, 0.10);
      wingR.position.set(0.38, 0.50, 0.10);
      wingL.castShadow = wingR.castShadow = true;
      bodyGroup.add(wingL, wingR);
      parts.ears.push(wingL, wingR);
    }

    const ao = createContactAO(0.62, 0.62, materials.contactShadow);
    root.add(ao);

    return { root, bodyGroup, parts, ao };
  }

  // Build Protagonist Explorer with Glass Lantern Jar + Expandable 12-Slot Glowing Backpack
  function buildExplorer(materials) {
    const root = new THREE.Group();
    const rig = new THREE.Group();
    root.add(rig);

    // Contact shadow AO disc
    const ao = createContactAO(0.58, 0.58, materials.contactShadow);
    root.add(ao);

    // Boots (24-segment spheres)
    const bootGeo = new THREE.SphereGeometry(0.13, 24, 18);
    bootGeo.scale(1.0, 0.75, 1.35);
    const bootL = new THREE.Mesh(bootGeo, materials.raftWood);
    const bootR = new THREE.Mesh(bootGeo, materials.raftWood);
    bootL.position.set(-0.14, 0.10, 0.03);
    bootR.position.set(0.14, 0.10, 0.03);
    bootL.castShadow = bootR.castShadow = true;
    rig.add(bootL, bootR);

    // Bell-shaped Explorer Cloak via LatheGeometry (bottom -> outer -> top -> +Y normals!)
    const cloakGeo = createLatheFromBottomToTop([
      [0.0, 0.14],
      [0.34, 0.16],
      [0.36, 0.30],
      [0.28, 0.56],
      [0.18, 0.74],
      [0.0, 0.76]
    ], 32);
    const cloak = new THREE.Mesh(cloakGeo, materials.explorerCloak);
    cloak.castShadow = true;
    cloak.receiveShadow = true;
    rig.add(cloak);

    // Head (28x24 segments)
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 28, 24), materials.explorerSkin);
    head.position.set(0, 0.93, 0.02);
    head.castShadow = true;
    rig.add(head);

    const eyeGeo = new THREE.SphereGeometry(0.032, 20, 16);
    const eyeL = new THREE.Mesh(eyeGeo, materials.eyeDark);
    const eyeR = new THREE.Mesh(eyeGeo, materials.eyeDark);
    eyeL.position.set(-0.08, 0.94, 0.22);
    eyeR.position.set(0.08, 0.94, 0.22);
    rig.add(eyeL, eyeR);

    // Wide-brimmed Rounded Adventure Hat via LatheGeometry (bottom -> rim -> crown top -> +Y normals!)
    const hatGeo = createLatheFromBottomToTop([
      [0.0, 0.0],
      [0.40, 0.0],
      [0.42, 0.035],
      [0.25, 0.07],
      [0.22, 0.24],
      [0.11, 0.33],
      [0.0, 0.35]
    ], 32);
    const hat = new THREE.Mesh(hatGeo, materials.explorerHat);
    hat.position.set(0, 1.08, 0.0);
    hat.rotation.x = -0.10;
    hat.castShadow = true;
    rig.add(hat);

    // Expandable Glowing Backpack (RoundedBoxGeometry + 12 physical 3D gem slots + internal PointLight!)
    const backpackGroup = new THREE.Group();
    backpackGroup.position.set(0, 0.56, -0.28);
    rig.add(backpackGroup);

    const packMat = materials.backpackCloth.clone();
    const packBodyGeo = new CaveTextures.RoundedBoxGeometry(0.42, 0.44, 0.26, 3, 0.08);
    const packBody = new THREE.Mesh(packBodyGeo, packMat);
    packBody.castShadow = true;
    backpackGroup.add(packBody);

    const packFlapGeo = new CaveTextures.RoundedBoxGeometry(0.44, 0.14, 0.28, 3, 0.06);
    const packFlap = new THREE.Mesh(packFlapGeo, materials.explorerHat);
    packFlap.position.set(0, 0.18, -0.01);
    backpackGroup.add(packFlap);

    // 12 Physical Gem Sockets on the backpack (3 rows x 4 columns)
    const backpackGemSlots = [];
    const miniGemGeo = createFacetedCrystalGeometry(0.042, 0.10, 0.012);
    miniGemGeo.rotateX(-Math.PI * 0.5);
    for (let i = 0; i < 12; i++) {
      const col = i % 4;
      const row = Math.floor(i / 4);
      const gMat = materials[GEM_TYPES[col].matKey];
      const slotMesh = new THREE.Mesh(miniGemGeo, gMat);
      slotMesh.position.set(-0.135 + col * 0.09, -0.11 + row * 0.095, -0.13);
      slotMesh.visible = false;
      backpackGroup.add(slotMesh);
      backpackGemSlots.push(slotMesh);
    }

    // Internal glowing backpack PointLight illuminating behind the explorer
    const backpackLight = new THREE.PointLight(CaveTextures.oklchToHex(0.75, 0.15, 78), 0.0, 4.2, 2);
    backpackLight.position.set(0, 0.0, -0.25);
    backpackGroup.add(backpackLight);

    // Right Arm & Glass Lantern Jar Rig
    const lanternArm = new THREE.Group();
    lanternArm.position.set(0.28, 0.68, 0.18);
    rig.add(lanternArm);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.075, 24, 18), materials.explorerSkin);
    hand.position.set(0, 0, 0.16);
    lanternArm.add(hand);

    const lanternJarGroup = new THREE.Group();
    lanternJarGroup.position.set(0, -0.16, 0.22);
    lanternArm.add(lanternJarGroup);

    // Brass bail handle
    const bail = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.014, 16, 28, Math.PI), materials.lanternBrass);
    bail.position.y = 0.14;
    lanternJarGroup.add(bail);

    // Brass top cap & bottom base via LatheGeometry (+Y winding)
    const capGeo = createLatheFromBottomToTop([
      [0.0, 0.10],
      [0.105, 0.10],
      [0.115, 0.125],
      [0.07, 0.16],
      [0.0, 0.17]
    ], 28);
    const jarCap = new THREE.Mesh(capGeo, materials.lanternBrass);
    lanternJarGroup.add(jarCap);

    const baseGeo = createLatheFromBottomToTop([
      [0.0, -0.145],
      [0.105, -0.145],
      [0.112, -0.115],
      [0.0, -0.115]
    ], 28);
    const jarBase = new THREE.Mesh(baseGeo, materials.lanternBrass);
    lanternJarGroup.add(jarBase);

    // Glass Jar Cylinder via LatheGeometry (+Y winding, MeshPhysicalMaterial with clearcoat & envMap)
    const glassGeo = createLatheFromBottomToTop([
      [0.0, -0.115],
      [0.098, -0.115],
      [0.108, -0.02],
      [0.102, 0.095],
      [0.0, 0.10]
    ], 32);
    const jarGlass = new THREE.Mesh(glassGeo, materials.lanternGlass);
    jarGlass.renderOrder = 3;
    lanternJarGroup.add(jarGlass);

    // Distance-attenuated omnidirectional Lantern PointLight (decay = 2!)
    const lanternLight = new THREE.PointLight(CaveTextures.oklchToHex(0.85, 0.155, 78), 6.2, 9.5, 1.55);
    lanternLight.position.set(0, 0.02, 0);
    lanternJarGroup.add(lanternLight);

    // Aimable Directional Lantern Beam (SpotLight + subtle 3D translucent cone when aiming at shadows!)
    const beamSpot = new THREE.SpotLight(CaveTextures.oklchToHex(0.86, 0.14, 80), 0.0, 14.0, Math.PI / 5.2, 0.55, 1.6);
    beamSpot.position.set(0, 0.05, 0);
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
      bootL,
      bootR,
      backpackGroup,
      packMat,
      backpackGemSlots,
      backpackLight,
      lanternArm,
      lanternJarGroup,
      lanternLight,
      beamSpot,
      beamTarget,
      beamConeMesh,
      ao
    };
  }

  // Main World Construction Function
  function buildCaveWorld(scene, materials) {
    const worldGroup = new THREE.Group();
    scene.add(worldGroup);

    // 1. Sky / Cavern Vault Gradient Dome
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(142, 32, 24), materials.skyVault);
    skyDome.position.set(0, 0, -48);
    scene.add(skyDome);

    // 2. Continuous Sculpted 3D Cavern Terrain Floor (Stage 1 + Stage 3 + Lake Banks, 1024x1024 map/bump/roughness)
    const floorGeo = new THREE.PlaneGeometry(26, 128, 72, 220);
    floorGeo.rotateX(-Math.PI / 2);
    const posAttr = floorGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i) - 48; // spans Z = +16 down to -112
      posAttr.setZ(i, z);

      let y = 0.0;
      // Gently raised cave walls along |x| > 6.6
      const absX = Math.abs(x);
      if (absX > 6.4) {
        y += Math.pow(absX - 6.4, 1.55) * 0.55;
      }
      // Stage 1 crossing trench (Z = -18.5 .. -24.0): central chasm bridged by Stone Bridge, while right side (x > 2.2) is solid sneak tunnel floor!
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
      // Stage 3 Altar Chasm (Z = -86.5 .. -95.2): bridged only by whichever of the 3 Altar Routes opens!
      if (z < -86.5 && z > -95.2 && absX < 6.5) {
        const cz = Math.sin(((z + 86.5) / -8.7) * Math.PI);
        y -= cz * 3.2;
      }
      // Subtle organic cobblestone undulation
      y += Math.sin(x * 0.8 + z * 0.45) * 0.045;
      posAttr.setY(i, y);
    }
    floorGeo.computeVertexNormals();
    const floorMesh = new THREE.Mesh(floorGeo, materials.caveGround);
    floorMesh.receiveShadow = true;
    worldGroup.add(floorMesh);

    // 3. Reflective Subterranean Lake Water Surface (1 Mesh, Stage 2: Z = -26.8 .. -66.0)
    const waterGeo = new THREE.PlaneGeometry(18.5, 40.0, 36, 64);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMesh = new THREE.Mesh(waterGeo, materials.lakeWater);
    waterMesh.position.set(0, -0.22, -46.4);
    waterMesh.receiveShadow = true;
    worldGroup.add(waterMesh);

    // Wooden Boarding Dock (Z = -26.8) & Disembark Stone Pier (Z = -65.8)
    const dockGeo = new CaveTextures.RoundedBoxGeometry(3.2, 0.28, 2.4, 3, 0.06);
    const startDock = new THREE.Mesh(dockGeo, materials.raftWood);
    startDock.position.set(0, -0.02, -26.8);
    startDock.receiveShadow = startDock.castShadow = true;
    worldGroup.add(startDock);

    const endDock = new THREE.Mesh(dockGeo, materials.raftWood);
    endDock.position.set(0, -0.02, -65.8);
    endDock.receiveShadow = endDock.castShadow = true;
    worldGroup.add(endDock);

    // 4. Wooden Raft (木組みのいかだ1艘, movable oar + 6 companion seats)
    const raftGroup = new THREE.Group();
    raftGroup.position.set(0, -0.14, -28.6);
    worldGroup.add(raftGroup);

    const logGeo = new CaveTextures.RoundedBoxGeometry(0.42, 0.36, 3.4, 3, 0.14);
    for (let l = -2; l <= 2; l++) {
      const log = new THREE.Mesh(logGeo, materials.raftWood);
      log.position.set(l * 0.44, 0.06, 0);
      log.castShadow = log.receiveShadow = true;
      raftGroup.add(log);
    }
    const crossPlankGeo = new CaveTextures.RoundedBoxGeometry(2.35, 0.12, 0.48, 3, 0.04);
    for (let p = -1; p <= 1; p++) {
      const plank = new THREE.Mesh(crossPlankGeo, materials.raftWood);
      plank.position.set(0, 0.24, p * 1.05);
      plank.castShadow = plank.receiveShadow = true;
      raftGroup.add(plank);
    }
    const raftAO = createContactAO(1.45, 1.95, materials.contactShadow);
    raftAO.position.y = -0.06;
    raftGroup.add(raftAO);

    // Movable Wooden Oar
    const oarPivot = new THREE.Group();
    oarPivot.position.set(0.98, 0.36, 0.2);
    raftGroup.add(oarPivot);
    const oarShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.75, 24), materials.raftWood);
    oarShaft.rotation.z = -0.78;
    oarShaft.position.set(0.45, -0.18, 0);
    oarPivot.add(oarShaft);
    const oarBlade = new THREE.Mesh(new CaveTextures.RoundedBoxGeometry(0.52, 0.05, 0.22, 2, 0.02), materials.raftWood);
    oarBlade.rotation.z = -0.78;
    oarBlade.position.set(0.96, -0.68, 0);
    oarPivot.add(oarBlade);

    // 6 Companion Boarding Offsets on Raft
    const raftSeatOffsets = [
      new THREE.Vector3(-0.75, 0.30, -1.05),
      new THREE.Vector3(0.75, 0.30, -1.05),
      new THREE.Vector3(-0.82, 0.30, 0.15),
      new THREE.Vector3(-0.75, 0.30, 1.12),
      new THREE.Vector3(0.75, 0.30, 1.12),
      new THREE.Vector3(0.0, 0.30, 1.25)
    ];

    // 5. Background Prop InstancedMesh #1: 65 Cave Rocks, Arches & Stalactites (exact count = 65!)
    const ROCK_INSTANCE_COUNT = 65;
    const boulderGeo = new THREE.SphereGeometry(1.0, 26, 22);
    // Organically sculpt vertices of shared boulder prototype so every scaled/rotated instance is a smooth natural rock
    const bPos = boulderGeo.attributes.position;
    for (let i = 0; i < bPos.count; i++) {
      const vx = bPos.getX(i);
      const vy = bPos.getY(i);
      const vz = bPos.getZ(i);
      const n = 1.0 + 0.16 * Math.sin(vx * 3.7 + vy * 2.3) + 0.11 * Math.cos(vz * 4.1 - vy * 3.1);
      bPos.setXYZ(i, vx * n, vy * n * 0.88, vz * n);
    }
    boulderGeo.computeVertexNormals();
    const rockInstances = new THREE.InstancedMesh(boulderGeo, materials.caveRock, ROCK_INSTANCE_COUNT);
    rockInstances.castShadow = true;
    rockInstances.receiveShadow = true;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < ROCK_INSTANCE_COUNT; i++) {
      const t = i / ROCK_INSTANCE_COUNT;
      const z = 8.0 - t * 116.0;
      let x, y, sx, sy, sz;
      if (i % 5 === 4) {
        // Overhead cave arch / ceiling stalactite cluster
        x = ((i % 3) - 1) * 2.8;
        y = 5.4 + (i % 2) * 0.7;
        sx = 2.6 + (i % 3) * 0.7;
        sy = 1.45;
        sz = 1.9;
      } else if (z < -28 && z > -64 && i % 3 === 0) {
        // Subterranean lake rock pillar islands
        x = (i % 2 === 0 ? -1 : 1) * (4.2 + (i % 3) * 0.85);
        y = 0.8;
        sx = 1.25;
        sy = 2.6;
        sz = 1.25;
      } else {
        // Left & right cavern wall formations
        const side = i % 2 === 0 ? -1 : 1;
        x = side * (6.3 + (i % 4) * 0.65);
        y = 0.9 + (i % 3) * 0.65;
        sx = 1.7 + (i % 4) * 0.45;
        sy = 1.6 + (i % 3) * 0.85;
        sz = 1.8 + (i % 3) * 0.45;
      }
      dummy.position.set(x, y, z);
      dummy.rotation.set((i * 0.37) % 0.5, (i * 1.13) % (Math.PI * 2), (i * 0.29) % 0.4);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      rockInstances.setMatrixAt(i, dummy.matrix);
    }
    rockInstances.instanceMatrix.needsUpdate = true;
    worldGroup.add(rockInstances);

    // 6. Background Prop InstancedMesh #2: 36 Glowing Moss Patches (18) & Round Night-Mushrooms (18) = 36 total!
    const MOSS_COUNT = 18;
    const MUSHROOM_COUNT = 18;
    const mossGeo = new THREE.SphereGeometry(0.48, 24, 16);
    mossGeo.scale(1.25, 0.32, 1.1);
    const mossInstances = new THREE.InstancedMesh(mossGeo, materials.glowMoss, MOSS_COUNT);
    mossInstances.receiveShadow = true;

    for (let i = 0; i < MOSS_COUNT; i++) {
      let z = 6.5 - (i / MOSS_COUNT) * 110.0;
      if (z < -27.5 && z > -65.0) {
        // Place on rock pillar ledges in Stage 2 lake
        z = -31.0 - (i % 6) * 5.6;
      }
      const side = i % 2 === 0 ? -1 : 1;
      const x = (z < -27.5 && z > -65.0) ? side * 4.3 : side * (2.6 + (i % 3) * 1.15);
      dummy.position.set(x, 0.05, z);
      dummy.rotation.set(0, i * 1.7, 0);
      const s = 0.8 + (i % 4) * 0.25;
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      mossInstances.setMatrixAt(i, dummy.matrix);
    }
    mossInstances.instanceMatrix.needsUpdate = true;
    worldGroup.add(mossInstances);

    // Round Night-Mushroom Cap LatheGeometry (+Y winding: stem + round cap in one continuous lathe!)
    const nightMushGeo = createLatheFromBottomToTop([
      [0.0, 0.0],
      [0.07, 0.0],
      [0.055, 0.26],
      [0.32, 0.28],
      [0.35, 0.36],
      [0.22, 0.48],
      [0.0, 0.52]
    ], 28);
    const mushroomInstances = new THREE.InstancedMesh(nightMushGeo, materials.nightMushroomBiolum, MUSHROOM_COUNT);
    mushroomInstances.castShadow = true;
    // Concentrate several mushrooms along the dark sneak lanes so sneaking in the dark feels magical!
    const mushCoords = [
      [-3.8, 3.5], [4.1, -1.5], [3.6, -12.5], [3.8, -16.2], [3.9, -21.0], [-4.4, -24.8],
      [-4.2, -33.5], [4.3, -38.0], [4.2, -50.5], [4.0, -56.0], [4.1, -61.0], [-3.8, -66.8],
      [-4.4, -73.0], [4.4, -77.5], [-4.2, -83.5], [-3.9, -89.5], [-3.6, -96.5], [3.7, -97.0]
    ];
    for (let i = 0; i < MUSHROOM_COUNT; i++) {
      const mx = mushCoords[i][0];
      const mz = mushCoords[i][1];
      const my = (mz < -27.5 && mz > -65.0) ? -0.08 : 0.0;
      dummy.position.set(mx, my, mz);
      dummy.rotation.set(0.06 * Math.sin(i), i * 1.1, 0.06 * Math.cos(i));
      const s = 0.85 + (i % 3) * 0.24;
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      mushroomInstances.setMatrixAt(i, dummy.matrix);
    }
    mushroomInstances.instanceMatrix.needsUpdate = true;
    worldGroup.add(mushroomInstances);

    // 7. Eighteen Glowing Wall / Pillar Cracks (計18か所: 6 per stage, 2.2x generous hit radius!)
    const crackSpecs = [
      // Stage 1 (6 cracks)
      { x: -3.9, y: 1.25, z: 4.2, stage: 1 },
      { x: 4.1, y: 1.35, z: 0.2, stage: 1 },
      { x: -4.2, y: 1.40, z: -4.8, stage: 1 },
      { x: 4.3, y: 1.30, z: -9.6, stage: 1 },
      { x: -4.0, y: 1.25, z: -14.8, stage: 1 },
      { x: 4.4, y: 1.35, z: -18.0, stage: 1 },
      // Stage 2 Lake Rock Pillars (6 cracks)
      { x: -3.8, y: 1.10, z: -31.2, stage: 2 },
      { x: 3.9, y: 1.15, z: -36.6, stage: 2 },
      { x: -4.1, y: 1.10, z: -42.4, stage: 2 },
      { x: 4.0, y: 1.20, z: -48.2, stage: 2 },
      { x: -3.9, y: 1.15, z: -54.0, stage: 2 },
      { x: 4.1, y: 1.10, z: -59.8, stage: 2 },
      // Stage 3 Grand Hall Pillars (6 cracks)
      { x: -4.5, y: 1.35, z: -69.2, stage: 3 },
      { x: 4.5, y: 1.40, z: -73.4, stage: 3 },
      { x: -4.6, y: 1.35, z: -77.8, stage: 3 },
      { x: 4.6, y: 1.45, z: -81.6, stage: 3 },
      { x: -4.3, y: 1.30, z: -84.8, stage: 3 },
      { x: 4.3, y: 1.30, z: -86.2, stage: 3 }
    ];

    const cracks = [];
    const crackHousingGeo = new CaveTextures.RoundedBoxGeometry(0.95, 1.35, 0.55, 3, 0.16);
    const crackSlitGeo = createFacetedCrystalGeometry(0.16, 0.92, 0.04);
    const hitSphereGeo = new THREE.SphereGeometry(1.75, 12, 10); // > 2.2x forgiving tap hitbox!
    const invisibleMat = new THREE.MeshBasicMaterial({ visible: false });

    for (let i = 0; i < crackSpecs.length; i++) {
      const sp = crackSpecs[i];
      const g = new THREE.Group();
      g.position.set(sp.x, sp.y, sp.z);
      g.rotation.y = sp.x < 0 ? Math.PI * 0.35 : -Math.PI * 0.35;

      const housing = new THREE.Mesh(crackHousingGeo, materials.caveRock);
      housing.castShadow = housing.receiveShadow = true;
      g.add(housing);

      // If in Stage 2 lake, give it a rock pillar base down into the water
      if (sp.stage === 2) {
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.85, 2.2, 24), materials.caveRock);
        pillar.position.y = -1.05;
        pillar.castShadow = pillar.receiveShadow = true;
        g.add(pillar);
      }

      const glowMat = materials.crackGlow.clone();
      const slit = new THREE.Mesh(crackSlitGeo, glowMat);
      slit.position.set(0, -0.42, 0.23);
      slit.rotation.z = 0.18 * (i % 2 === 0 ? 1 : -1);
      g.add(slit);

      const hitMesh = new THREE.Mesh(hitSphereGeo, invisibleMat);
      hitMesh.userData = { interactType: 'crack', index: i };
      g.add(hitMesh);

      worldGroup.add(g);
      cracks.push({
        id: i,
        stage: sp.stage,
        group: g,
        slitMesh: slit,
        glowMat,
        hitMesh,
        worldPos: new THREE.Vector3(sp.x, sp.y, sp.z),
        remainingFireflies: 2, // 18 cracks * 2 = 36 fireflies total!
        pulsePhase: i * 0.9
      });
    }

    // 8. Twelve Collectible 4-Color Gems (全4色×3個＝計12個, 4 per stage)
    const gemSpecs = [
      // Stage 1 (4 gems)
      { x: -1.8, y: 0.32, z: -2.2, colorIdx: 0, darkLane: false },
      { x: 2.2, y: 0.32, z: -8.2, colorIdx: 1, darkLane: false },
      { x: 3.5, y: 0.32, z: -15.6, colorIdx: 2, darkLane: true },  // Along Rabbit-Lizard sneak side!
      { x: 3.4, y: 0.32, z: -21.2, colorIdx: 3, darkLane: true },  // Inside dark side tunnel!
      // Stage 2 (4 gems floating on lily-rock ledges)
      { x: -2.4, y: 0.16, z: -34.0, colorIdx: 0, darkLane: false },
      { x: 2.3, y: 0.16, z: -44.5, colorIdx: 1, darkLane: false },
      { x: 3.4, y: 0.16, z: -53.2, colorIdx: 2, darkLane: true },  // Along Otter sneak channel!
      { x: 3.3, y: 0.16, z: -60.6, colorIdx: 3, darkLane: true },
      // Stage 3 (4 gems)
      { x: -2.6, y: 0.32, z: -71.5, colorIdx: 0, darkLane: false },
      { x: 2.6, y: 0.32, z: -76.2, colorIdx: 1, darkLane: false },
      { x: -3.5, y: 0.32, z: -83.2, colorIdx: 2, darkLane: true }, // Along Owl-Squirrel sneak side!
      { x: 3.3, y: 0.32, z: -85.4, colorIdx: 3, darkLane: false }
    ];

    const gems = [];
    const gemGeo = createFacetedCrystalGeometry(0.24, 0.56, 0.06);
    const gemPedestalGeo = createLatheFromBottomToTop([
      [0.0, 0.0],
      [0.36, 0.0],
      [0.30, 0.14],
      [0.0, 0.15]
    ], 24);
    const gemHitGeo = new THREE.SphereGeometry(1.35, 12, 10);

    for (let i = 0; i < gemSpecs.length; i++) {
      const sp = gemSpecs[i];
      const gType = GEM_TYPES[sp.colorIdx];
      const grp = new THREE.Group();
      grp.position.set(sp.x, sp.y, sp.z);

      const ped = new THREE.Mesh(gemPedestalGeo, materials.caveRock);
      ped.position.y = -0.14;
      ped.receiveShadow = true;
      grp.add(ped);

      const mat = materials[gType.matKey].clone();
      const mesh = new THREE.Mesh(gemGeo, mat);
      mesh.castShadow = true;
      grp.add(mesh);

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
        mesh,
        mat,
        hitMesh,
        worldPos: new THREE.Vector3(sp.x, sp.y, sp.z),
        visibilityState: 'HIDDEN_DARK', // Transitions HIDDEN_DARK -> GLINTING_REVEALED -> COLLECTED
        collected: false,
        flyAnim: 0
      });
    }

    // 9. Six Big Shadows & Comical 3D Creatures (全6種・最大6体, 2 per stage)
    const creatureSpecs = [
      // Stage 1
      { id: 0, stage: 1, trait: 'LIGHT_LOVER', x: -1.6, y: 0.0, z: -7.2, shadowOffset: [-1.1, 0, -2.1] },
      { id: 1, stage: 1, trait: 'LIGHT_SHY',   x: 2.3,  y: 0.0, z: -15.2, shadowOffset: [1.3, 0, -2.0] },
      // Stage 2 (on rock islands in the subterranean lake)
      { id: 2, stage: 2, trait: 'LIGHT_LOVER', x: -2.3, y: -0.05, z: -39.5, shadowOffset: [-1.2, 0, -2.1] },
      { id: 3, stage: 2, trait: 'LIGHT_SHY',   x: 2.4,  y: -0.05, z: -52.5, shadowOffset: [1.3, 0, -2.0] },
      // Stage 3
      { id: 4, stage: 3, trait: 'LIGHT_LOVER', x: 2.2,  y: 0.0, z: -74.8, shadowOffset: [1.2, 0, -2.2] },
      { id: 5, stage: 3, trait: 'LIGHT_SHY',   x: -2.8, y: 0.0, z: -82.4, shadowOffset: [-1.3, 0, -2.0] }
    ];

    const creatures = [];
    const creatureHitGeo = new THREE.SphereGeometry(1.6, 12, 10);

    for (let i = 0; i < creatureSpecs.length; i++) {
      const sp = creatureSpecs[i];
      const built = buildComicalCreature(i, materials);
      built.root.position.set(sp.x, sp.y, sp.z);

      // If Stage 2 lake creature, give it a cozy flat rock island pad
      if (sp.stage === 2) {
        const island = new THREE.Mesh(
          createLatheFromBottomToTop([[0, -0.5], [1.15, -0.45], [1.05, 0.0], [0, 0.02]], 28),
          materials.caveRock
        );
        island.position.set(sp.x, sp.y, sp.z);
        island.receiveShadow = true;
        worldGroup.add(island);
      }

      // Oversized Mysterious Shadow Silhouette projected behind the creature before illumination!
      const silhouette = createShadowSilhouetteMesh(i, materials.shadowSilhouette);
      silhouette.position.set(
        sp.x + sp.shadowOffset[0],
        sp.y + 0.05,
        sp.z + sp.shadowOffset[2]
      );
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
        trait: sp.trait, // 'LIGHT_LOVER' or 'LIGHT_SHY'
        root: built.root,
        bodyGroup: built.bodyGroup,
        parts: built.parts,
        ao: built.ao,
        silhouette,
        hitMesh,
        homePos: new THREE.Vector3(sp.x, sp.y, sp.z),
        // States: 'SHADOW_MYSTERY' | 'REVEALED_HAPPY' | 'STARTLED_SEALED' | 'SNEAKED_SLEEPING' | 'FRIEND_JOINED'
        state: 'SHADOW_MYSTERY',
        beamExposure: 0,
        squintWarningGiven: false,
        sneakCounted: false,
        happyBounce: 0
      });
    }

    // 10. Six Resonance Gate Crystals + 13-Crystal Grand Altar Cluster = 19 Crystals Total!
    const gateSpecs = [
      { id: 0, stage: 1, kind: 'SOLAR', x: -1.7, y: 0.0, z: -18.2 },
      { id: 1, stage: 1, kind: 'MOON',  x: 2.3,  y: 0.0, z: -18.2 },
      { id: 2, stage: 2, kind: 'SOLAR', x: -2.4, y: -0.05, z: -56.5 },
      { id: 3, stage: 2, kind: 'MOON',  x: 2.4,  y: -0.05, z: -56.5 },
      { id: 4, stage: 3, kind: 'SOLAR', x: -1.6, y: 0.0, z: -86.0 },
      { id: 5, stage: 3, kind: 'MOON',  x: -3.9, y: 0.0, z: -86.0 }
    ];

    const gateCrystals = [];
    const gateCrystalGeo = createFacetedCrystalGeometry(0.36, 1.45, 0.08);
    const gateBaseGeo = createLatheFromBottomToTop([[0, 0], [0.62, 0], [0.50, 0.24], [0, 0.26]], 28);

    for (let i = 0; i < gateSpecs.length; i++) {
      const sp = gateSpecs[i];
      const grp = new THREE.Group();
      grp.position.set(sp.x, sp.y, sp.z);

      const base = new THREE.Mesh(gateBaseGeo, materials.bridgeStone);
      base.receiveShadow = base.castShadow = true;
      grp.add(base);

      const cMat = materials.gateCrystalBase.clone();
      const cMesh = new THREE.Mesh(gateCrystalGeo, cMat);
      cMesh.position.y = 0.22;
      cMesh.castShadow = true;
      grp.add(cMesh);

      const ao = createContactAO(0.75, 0.75, materials.contactShadow);
      grp.add(ao);

      worldGroup.add(grp);
      gateCrystals.push({
        id: i,
        stage: sp.stage,
        kind: sp.kind,
        group: grp,
        mesh: cMesh,
        mat: cMat,
        chargeLevel: 0
      });
    }

    // Grand Crystal Cluster at Z = -99.5 (1 Central Main Crystal + 12 Surrounding Sub-Crystals = 13 Crystals!)
    const grandAltarGroup = new THREE.Group();
    grandAltarGroup.position.set(0, 0, -99.5);
    worldGroup.add(grandAltarGroup);

    const altarDaisGeo = createLatheFromBottomToTop([
      [0.0, -0.2],
      [4.6, -0.2],
      [4.4, 0.18],
      [3.2, 0.22],
      [3.0, 0.48],
      [1.8, 0.52],
      [0.0, 0.55]
    ], 36);
    const altarDais = new THREE.Mesh(altarDaisGeo, materials.bridgeStone);
    altarDais.receiveShadow = altarDais.castShadow = true;
    grandAltarGroup.add(altarDais);

    const mainCrystalMat = materials.gateCrystalBase.clone();
    const mainCrystalGeo = createFacetedCrystalGeometry(0.88, 3.8, 0.18);
    const mainCrystalMesh = new THREE.Mesh(mainCrystalGeo, mainCrystalMat);
    mainCrystalMesh.position.y = 0.48;
    mainCrystalMesh.castShadow = true;
    grandAltarGroup.add(mainCrystalMesh);

    const grandHitMesh = new THREE.Mesh(new THREE.SphereGeometry(2.6, 14, 12), invisibleMat);
    grandHitMesh.position.y = 2.0;
    grandHitMesh.userData = { interactType: 'grandCrystal', index: 0 };
    grandAltarGroup.add(grandHitMesh);

    const subCrystals = [];
    const subCrystalGeo = createFacetedCrystalGeometry(0.32, 1.55, 0.08);
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const rad = i % 2 === 0 ? 1.85 : 2.35;
      const sMat = materials.gateCrystalBase.clone();
      const sMesh = new THREE.Mesh(subCrystalGeo, sMat);
      sMesh.position.set(Math.cos(ang) * rad, 0.35, Math.sin(ang) * rad);
      sMesh.rotation.z = -Math.cos(ang) * 0.24;
      sMesh.rotation.x = Math.sin(ang) * 0.24;
      sMesh.scale.y = 0.82 + (i % 3) * 0.18;
      sMesh.castShadow = true;
      grandAltarGroup.add(sMesh);
      subCrystals.push({ mesh: sMesh, mat: sMat, angle: ang });
    }

    const grandCrystalLight = new THREE.PointLight(CaveTextures.oklchToHex(0.76, 0.14, 205), 0.65, 22.0, 1.8);
    grandCrystalLight.position.set(0, 2.8, 0);
    grandAltarGroup.add(grandCrystalLight);

    // 11. Six Movable Route Gimmicks (可動通路ギミック計6基)
    // Gimmick 1: Stage 1 Rising Stone Bridge (X = -0.8, Z = -18.8 .. -23.8)
    const g1StoneBridge = new THREE.Group();
    g1StoneBridge.position.set(-0.8, -1.85, -21.2); // Submerged until Solar Gate 0 charges!
    for (let s = 0; s < 4; s++) {
      const slab = new THREE.Mesh(
        new CaveTextures.RoundedBoxGeometry(2.4, 0.34, 1.25, 3, 0.08),
        materials.bridgeStone
      );
      slab.position.z = -1.9 + s * 1.28;
      slab.castShadow = slab.receiveShadow = true;
      g1StoneBridge.add(slab);
    }
    worldGroup.add(g1StoneBridge);

    // Gimmick 2: Stage 1 Shy Creature Rock Door Shutter across the Right Dark Tunnel (X = 3.3, Z = -18.6)
    const g2ShyRockShutter = new THREE.Mesh(
      new CaveTextures.RoundedBoxGeometry(2.7, 2.5, 0.55, 3, 0.12),
      materials.caveRock
    );
    g2ShyRockShutter.position.set(3.3, 2.9, -18.6); // Open overhead initially; drops to y=1.1 if Rabbit-Lizard is startled!
    g2ShyRockShutter.castShadow = g2ShyRockShutter.receiveShadow = true;
    worldGroup.add(g2ShyRockShutter);

    // Gimmick 3: Stage 2 Twin Waterway Gate / Log Boom (Z = -58.2)
    // Left Solar Arch Crystal Barrier (opens with Frog/Solar) + Right Otter Log Boom (slams shut if Otter startled!)
    const g3WaterwayGroup = new THREE.Group();
    worldGroup.add(g3WaterwayGroup);
    const solarWaterBar = new THREE.Mesh(
      new CaveTextures.RoundedBoxGeometry(3.6, 1.5, 0.45, 3, 0.1),
      materials.bridgeStone
    );
    solarWaterBar.position.set(-2.2, 0.45, -58.2); // Retracts down into water when Solar Gate 2 opens!
    g3WaterwayGroup.add(solarWaterBar);

    const shyLogBoom = new THREE.Mesh(
      new CaveTextures.RoundedBoxGeometry(3.6, 1.3, 0.48, 3, 0.14),
      materials.raftWood
    );
    shyLogBoom.position.set(2.4, 2.8, -58.2); // Drops to y=0.35 blocking right channel if Otter is startled!
    g3WaterwayGroup.add(shyLogBoom);

    // Gimmick 4: Stage 3 Central Golden Grand Staircase (X = 0, Z = -86.6 .. -95.0)
    const g4SolarStair = new THREE.Group();
    g4SolarStair.position.set(0, -3.2, -90.8); // Rises to y = 0 when Solar condition met!
    for (let s = 0; s < 6; s++) {
      const step = new THREE.Mesh(
        new CaveTextures.RoundedBoxGeometry(2.7, 0.36, 1.38, 3, 0.08),
        materials.bridgeStone
      );
      step.position.set(0, Math.sin((s / 5) * Math.PI) * 0.25, 3.5 - s * 1.4);
      step.castShadow = step.receiveShadow = true;
      g4SolarStair.add(step);
    }
    worldGroup.add(g4SolarStair);

    // Gimmick 5: Stage 3 Left Moon-Shadow Floating Stone Bridge (X = -3.8, Z = -86.6 .. -95.0)
    // Also has Owl-Squirrel's Fern-Rock Curtain at Z = -86.4 that seals if Owl-Squirrel is startled!
    const g5MoonBridge = new THREE.Group();
    g5MoonBridge.position.set(-3.8, -3.0, -90.8);
    const moonStones = [];
    const floatStoneGeo = createLatheFromBottomToTop([
      [0.0, -0.35],
      [0.55, -0.18],
      [0.85, 0.04],
      [0.78, 0.14],
      [0.0, 0.16]
    ], 28);
    for (let s = 0; s < 5; s++) {
      const st = new THREE.Mesh(floatStoneGeo, materials.nightMushroomBiolum);
      st.position.set((s % 2 === 0 ? -0.22 : 0.22), 0, 3.3 - s * 1.65);
      st.castShadow = st.receiveShadow = true;
      g5MoonBridge.add(st);
      moonStones.push(st);
    }
    worldGroup.add(g5MoonBridge);

    const owlShutterDoor = new THREE.Mesh(
      new CaveTextures.RoundedBoxGeometry(2.6, 2.6, 0.5, 3, 0.12),
      materials.caveRock
    );
    owlShutterDoor.position.set(-3.8, 3.2, -86.3);
    worldGroup.add(owlShutterDoor);

    // Gimmick 6: Stage 3 Right Rainbow Hidden Crystal Slope (X = +3.8, Z = -86.6 .. -95.0)
    const g6RainbowSlope = new THREE.Group();
    g6RainbowSlope.position.set(3.8, -3.4, -90.8);
    const rainbowMatNames = ['gemAmber', 'gemEmerald', 'gemSapphire', 'gemRose'];
    for (let s = 0; s < 6; s++) {
      const crystalSlab = new THREE.Mesh(
        new CaveTextures.RoundedBoxGeometry(2.35, 0.30, 1.38, 3, 0.09),
        materials[rainbowMatNames[s % 4]]
      );
      crystalSlab.position.set(0, Math.sin((s / 5) * Math.PI) * 0.38, 3.5 - s * 1.4);
      crystalSlab.castShadow = true;
      g6RainbowSlope.add(crystalSlab);
    }
    worldGroup.add(g6RainbowSlope);

    // Soft walk target indicator ring on floor (pure visual ripple, no text)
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
      rockInstances,
      mossInstances,
      mushroomInstances,
      cracks,
      gems,
      creatures,
      gateCrystals,
      grandAltar: {
        group: grandAltarGroup,
        mainMesh: mainCrystalMesh,
        mainMat: mainCrystalMat,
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
    buildExplorer,
    buildCaveWorld
  };
})(window);
