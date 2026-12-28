/**
 * js/main.js
 * Three.js r128 True-3D Interactive Game Controller for『はらぺこ動物のへんてこレストラン』
 *
 * Implements:
 * - PerspectiveCamera with real 3D drag-reach parallax & free orbit viewing
 * - DirectionalLight 2048 PCFSoftShadowMap + PMREMGenerator RoomEnvironment + Contact AO
 * - ACESFilmicToneMapping (exposure 1.08), OKLCH sky gradient & FogExp2 depth
 * - Strict Rust-style FSM dispatch (js/fsm.js) + 166-combo / 30-reaction Table Lookups (js/reaction_table.js)
 * - 3 Stages (12 Orders), 3 Visible Accumulations (6 Cards, 16 Mess Nodes, 12 Flowers + 4 Arch Tiers),
 *   3 Cross-Entity Multi-Step Chains, 3 Finale Relief Paintings, and window.__verifyInteractiveStates()
 */
(function (root) {
  'use strict';

  const FSM = root.HentekoFSM;
  const RT = root.HentekoReactionTable;
  const TEX = root.HentekoTextures;
  const AUD = root.HentekoAudio;
  const MDL = root.HentekoModels;

  // Seat layouts per stage (x, z in 3D world space)
  const STAGE_SEAT_COORDS = Object.freeze([
    Object.freeze([{ x: 0.0, z: -1.25 }]),
    Object.freeze([{ x: -1.55, z: -1.25 }, { x: 0.0, z: -1.25 }, { x: 1.55, z: -1.25 }]),
    Object.freeze([{ x: -2.15, z: -1.32 }, { x: -0.72, z: -1.32 }, { x: 0.72, z: -1.32 }, { x: 2.15, z: -1.32 }])
  ]);

  const VESSEL_CATCH_RADIUS = 0.92;   // 2x generous hitbox around pot & plates
  const SEAT_SERVE_RADIUS = 1.48;     // Forgiving 3D serve hitbox around seated animals
  const VESSEL_REST_RADIUS = 0.90;    // Safe tap/nudge zone around vessel itself

  let appInstance = null;

  function initGame() {
    const canvas = document.getElementById('webgl-canvas');
    if (!canvas || typeof THREE === 'undefined') return null;

    // -----------------------------------------------------------------------
    // 1. Renderer, Scene, Sky Gradient, Fog, Camera & PMREM RoomEnvironment
    // -----------------------------------------------------------------------
    const renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(TEX.oklchHex(0.74, 0.08, 175), 0.024);

    // PMREMGenerator + RoomEnvironment IBL reflections for metal, water, glass
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    pmremGenerator.compileEquirectangularShader();
    const roomEnvScene = TEX.createRoomEnvironmentScene();
    const envRT = pmremGenerator.fromScene(roomEnvScene, 0.04);
    scene.environment = envRT.texture;

    // Sky gradient dome (backside sphere)
    const skyTextures = [
      TEX.createSkyDomeTexture(0),
      TEX.createSkyDomeTexture(1),
      TEX.createSkyDomeTexture(2)
    ];
    const skyMat = new THREE.MeshBasicMaterial({
      name: 'mat_fx_sky_gradient_dome',
      map: skyTextures[0],
      side: THREE.BackSide,
      depthWrite: false,
      fog: false
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(52, 32, 20), skyMat);
    scene.add(skyDome);

    // Perspective Camera (NEVER fixed: responds to drag reach parallax, orbit & stage framing)
    const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 95);
    const camState = {
      basePos: new THREE.Vector3(0, 3.65, 5.35),
      baseLook: new THREE.Vector3(0, 0.92, -0.35),
      currPos: new THREE.Vector3(0, 3.65, 5.35),
      currLook: new THREE.Vector3(0, 0.92, -0.35),
      reachOffset: new THREE.Vector3(0, 0, 0),
      lookOffset: new THREE.Vector3(0, 0, 0),
      orbitYaw: 0,
      orbitPitch: 0
    };
    camera.position.copy(camState.currPos);
    camera.lookAt(camState.currLook);

    // Lighting: Hemisphere + Warm Key DirectionalLight (2048 PCFSoftShadowMap) + Rim Fill
    const hemiLight = new THREE.HemisphereLight(
      TEX.oklchHex(0.86, 0.06, 90),
      TEX.oklchHex(0.42, 0.08, 65),
      0.66
    );
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(TEX.oklchHex(0.88, 0.07, 82), 1.24);
    dirLight.position.set(4.8, 8.6, 5.6);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(2048, 2048);
    dirLight.shadow.camera.near = 1.0;
    dirLight.shadow.camera.far = 26.0;
    dirLight.shadow.camera.left = -7.5;
    dirLight.shadow.camera.right = 7.5;
    dirLight.shadow.camera.top = 7.5;
    dirLight.shadow.camera.bottom = -7.5;
    dirLight.shadow.bias = -0.0005;
    dirLight.shadow.normalBias = 0.022;
    scene.add(dirLight);

    const warmFill = new THREE.PointLight(TEX.oklchHex(0.78, 0.15, 62), 0.55, 12);
    warmFill.position.set(-2.4, 2.6, 1.8);
    scene.add(warmFill);

    // -----------------------------------------------------------------------
    // 2. Materials, World Props, Utensils & 3 Visible Accumulations
    // -----------------------------------------------------------------------
    const mats = TEX.createMaterialLibrary();
    const aoMat = TEX.createContactAOMaterial();
    const audio = AUD.createAudioEngine();

    // Pre-register all canonical order speech-bubble PBR materials (std & bonus)
    const preOrders = [];
    RT.STAGE_CONFIG_TABLE.forEach(function (st) {
      st.orders.forEach(function (ord) {
        const keyBase = ord.utensil + '_' + ord.ingredients.slice().sort().join('_');
        if (preOrders.indexOf(keyBase) === -1) {
          preOrders.push(keyBase);
          TEX.createOrderBubbleMaterial(mats, ord, false, keyBase + '_std');
          TEX.createOrderBubbleMaterial(mats, ord, true, keyBase + '_bonus');
        }
      });
    });

    const env = MDL.buildWorldEnvironment(scene, mats, aoMat);

    // Accumulation 1: 6-Slot Reaction Picture Card Corkboard (Counter Left-Back)
    const cardBoard = MDL.createCardCollectionBoard(mats, aoMat);
    cardBoard.position.set(-2.12, 0.92, 0.42);
    cardBoard.rotation.y = 0.34;
    scene.add(cardBoard);

    // Accumulation 2: 16 Comical Kitchen Mess Nodes
    const messGroup = MDL.createKitchenMessNodes(mats);
    scene.add(messGroup);

    // Accumulation 3: 12 Regular-Customer Flowers + 4-Tier Vine Arch Planter (Counter Right-Back)
    const flowerPlanter = MDL.createFlowerPlanterGroup(mats, aoMat);
    flowerPlanter.position.set(1.85, 0.92, 0.46);
    flowerPlanter.rotation.y = -0.30;
    scene.add(flowerPlanter);

    // Utensils: 1 Boiling Copper Pot + 2 Glazed Serving Plates
    const potGroup = MDL.createCopperPotGroup(mats, aoMat);
    potGroup.position.set(-0.68, 0.94, 0.96);
    scene.add(potGroup);

    const plate0Group = MDL.createServingPlateGroup(mats, aoMat);
    plate0Group.position.set(0.46, 0.94, 0.98);
    scene.add(plate0Group);

    const plate1Group = MDL.createServingPlateGroup(mats, aoMat);
    plate1Group.position.set(1.42, 0.94, 1.02);
    plate1Group.visible = false; // Unlocked in Stage 2 & Stage 3!
    scene.add(plate1Group);

    function createVesselRecord(id, utensilType, meshGroup) {
      const tokenRoot = new THREE.Group();
      tokenRoot.position.y = utensilType === 'pot' ? 0.56 : 0.16;
      meshGroup.add(tokenRoot);

      const dishRoot = new THREE.Group();
      dishRoot.position.y = utensilType === 'pot' ? 0.50 : 0.10;
      meshGroup.add(dishRoot);

      // Boilover spice aura ring (Chain B visual indicator on neighbor plates!)
      const spiceRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.45, 0.022, 14, 30),
        mats.get('mat_hair_rainbow_afro')
      );
      spiceRing.rotation.x = Math.PI * 0.5;
      spiceRing.position.y = 0.11;
      spiceRing.visible = false;
      meshGroup.add(spiceRing);

      meshGroup.traverse(function (m) {
        if (m.isMesh) {
          m.userData.interactType = 'VESSEL';
          m.userData.vesselId = id;
        }
      });

      return {
        id: id,
        utensil: utensilType,
        activeInStage: id !== 'plate_1',
        group: meshGroup,
        tokenRoot: tokenRoot,
        dishRoot: dishRoot,
        spiceRing: spiceRing,
        fsm: FSM.createMachine(FSM.VESSEL_STATES.EMPTY, FSM.VESSEL_TRANSITION_TABLE, FSM.VESSEL_GUARDS),
        ingredients: [],
        boiloverInfused: false,
        supercharged: false,
        cookedDish: null
      };
    }

    const vessels = [
      createVesselRecord('pot_0', 'pot', potGroup),
      createVesselRecord('plate_0', 'plate', plate0Group),
      createVesselRecord('plate_1', 'plate', plate1Group)
    ];

    // Live 3D Particle Pool (using registered PBR materials!)
    const particles = [];
    const particleGeos = {
      sphere: new THREE.SphereGeometry(0.065, 18, 14),
      octa: new THREE.OctahedronGeometry(0.075, 1)
    };

    function spawnBurstParticles(origin, count, style) {
      const matChoices = style === 'FIRE'
        ? ['mat_vfx_star_flame', 'mat_food_cheese']
        : style === 'BUBBLE'
          ? ['mat_liquid_soap_bubble', 'mat_food_marshmallow']
          : style === 'FLOWER'
            ? ['mat_flower_pink', 'mat_flower_yellow', 'mat_flower_red']
            : ['mat_hair_rainbow_afro', 'mat_flower_yellow', 'mat_liquid_soap_bubble'];

      for (let i = 0; i < count; i++) {
        const mName = matChoices[i % matChoices.length];
        const geo = (i % 2 === 0) ? particleGeos.sphere : particleGeos.octa;
        const mesh = new THREE.Mesh(geo, mats.get(mName));
        mesh.position.copy(origin);
        const ang = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.5;
        const spd = 1.1 + Math.random() * 1.9;
        scene.add(mesh);
        particles.push({
          mesh: mesh,
          vel: new THREE.Vector3(Math.cos(ang) * spd, 1.8 + Math.random() * 2.2, Math.sin(ang) * spd),
          life: 0,
          maxLife: 0.75 + Math.random() * 0.45
        });
      }
    }

    // -----------------------------------------------------------------------
    // 3. Game State & FSM Orchestration
    // -----------------------------------------------------------------------
    const gameMachine = FSM.createMachine(
      FSM.GAME_STATES.STAGE_1_STALL,
      FSM.GAME_PHASE_TABLE,
      FSM.GAME_PHASE_GUARDS
    );

    const state = {
      stageIndex: 0,
      nextOrderCursor: 0,
      servedInStage: 0,
      totalServedAll: 0,
      orderOutcomes: [], // 'earnest' | 'wacky' (12 orders total)
      seats: [],
      pinnedCards: new Set(),
      activeMessCount: 0,
      flowerCount: 0,
      kingIsAfro: false,
      activeFinaleId: null,
      chains: FSM.evaluateEditorialChains({ pinnedCardCount: 0, activeMessCount: 0, flowerCount: 0 }),
      lastReachedStateId: null,
      cardBounceTimers: {}
    };

    // Build HUD 12-order wordless dots
    const orderDotsEl = document.getElementById('order-dots');
    function syncHud() {
      const pips = [
        document.getElementById('pip-stage-0'),
        document.getElementById('pip-stage-1'),
        document.getElementById('pip-stage-2')
      ];
      pips.forEach(function (el, idx) {
        if (!el) return;
        el.classList.toggle('active', state.stageIndex === idx && gameMachine.getState() !== FSM.GAME_STATES.FINALE_PAINTING);
        el.classList.toggle('done', idx < state.stageIndex || gameMachine.getState() === FSM.GAME_STATES.FINALE_PAINTING);
      });

      if (orderDotsEl) {
        if (orderDotsEl.children.length !== 12) {
          orderDotsEl.innerHTML = '';
          for (let i = 0; i < 12; i++) {
            const d = document.createElement('span');
            d.className = 'order-dot';
            orderDotsEl.appendChild(d);
          }
        }
        for (let i = 0; i < 12; i++) {
          const dot = orderDotsEl.children[i];
          dot.className = 'order-dot';
          if (state.orderOutcomes[i] === 'earnest') dot.classList.add('filled-earnest');
          if (state.orderOutcomes[i] === 'wacky') dot.classList.add('filled-wacky');
        }
      }

      const replayWrap = document.getElementById('finale-replay-wrap');
      if (replayWrap) {
        replayWrap.classList.toggle('visible', gameMachine.getState() === FSM.GAME_STATES.FINALE_PAINTING);
      }
    }

    // -----------------------------------------------------------------------
    // 4. Cross-Entity Chain Propagation Engine (3 Multi-Step Chains!)
    // -----------------------------------------------------------------------
    function propagateEnvironmentChains() {
      const prevChains = state.chains;
      const nextChains = FSM.evaluateEditorialChains({
        pinnedCardCount: state.pinnedCards.size,
        activeMessCount: state.activeMessCount,
        flowerCount: state.flowerCount
      });
      state.chains = nextChains;

      // Chain A: 3+ Reaction Cards -> Wacky Crates Supercharged (golden rim + float)
      const supercharged = nextChains.CHAIN_CARD_TO_CRATE_SUPERCHARGE === 'CRATES_SUPERCHARGED';
      env.crates.forEach(function (cr) {
        if (cr.isWacky) {
          cr.superRim.visible = supercharged;
        }
      });

      // Chain B: 10+ Kitchen Mess -> Pot Rainbow Boilover -> Neighbor Plates Spice-Infused!
      const boilover = nextChains.CHAIN_MESS_TO_POT_BOILOVER === 'STOVE_RAINBOW_BOILOVER';
      potGroup.userData.liquidMesh.material = mats.get(boilover ? 'mat_liquid_soup_prism' : 'mat_liquid_soup_gold');
      vessels.forEach(function (v) {
        if (v.utensil === 'plate' && v.activeInStage) {
          v.boiloverInfused = boilover;
          v.spiceRing.visible = boilover;
          // If a dish is already sitting on the plate when boilover erupts, rainbow foam infuses it!
          if (boilover && v.fsm.getState() === FSM.VESSEL_STATES.COOKED_READY && v.cookedDish && v.cookedDish.category === 'EARNEST') {
            v.cookedDish = RT.lookupDish(v.utensil, v.ingredients, true);
            rebuildVesselVisuals(v);
          }
        }
      });
      if (boilover && prevChains.CHAIN_MESS_TO_POT_BOILOVER !== 'STOVE_RAINBOW_BOILOVER') {
        spawnBurstParticles(new THREE.Vector3(potGroup.position.x, 1.5, potGroup.position.z), 10, 'PRISM');
      }

      // Chain C: 6+ Regular Flowers -> Waiting Guests transition to WAITING_CLAPPING_BONUS!
      const floralAura = nextChains.CHAIN_FLOWER_TO_GUEST_HARMONY === 'AMBIENCE_FLORAL_HARMONY';
      state.seats.forEach(function (seat) {
        if (floralAura && seat.fsm.getState() === FSM.SEAT_STATES.WAITING_NORMAL) {
          seat.fsm.dispatch(FSM.SEAT_EVENTS.ACTIVATE_FLORAL_AURA, { flowerCount: state.flowerCount });
          applySeatBubbleTexture(seat);
        }
      });
    }

    function addFlowers(amount) {
      const slots = flowerPlanter.userData.flowerSlots;
      const archTiers = flowerPlanter.userData.archTiers;
      const target = Math.min(12, state.flowerCount + amount);
      for (let i = state.flowerCount; i < target; i++) {
        slots[i].visible = true;
        slots[i].scale.setScalar(1.0);
      }
      state.flowerCount = target;

      // 4 progressive arch stages at 3, 6, 9, 12 flowers
      for (let t = 0; t < 4; t++) {
        archTiers[t].visible = state.flowerCount >= (t + 1) * 3;
      }
      propagateEnvironmentChains();
    }

    function unlockPictureCard(species) {
      if (!species) return;
      const cardEntry = cardBoard.userData.cards[species];
      if (!cardEntry || cardEntry.unlocked) return;

      cardEntry.unlocked = true;
      cardEntry.mesh.material = mats.get('mat_card_' + species + '_unlocked');
      cardEntry.pin.visible = true;
      state.pinnedCards.add(species);
      state.cardBounceTimers[species] = 1.0;
      audio.play('cameraShutter');
      const worldPos = new THREE.Vector3();
      cardEntry.group.getWorldPosition(worldPos);
      spawnBurstParticles(worldPos, 10, 'PRISM');
      propagateEnvironmentChains();
    }

    function spawnKitchenMess(messTypesList) {
      if (!messTypesList || !messTypesList.length) return;
      const nodes = messGroup.userData.nodes;
      messTypesList.forEach(function (mType) {
        // Prefer matching mess type slot, fallback to any inactive slot up to 16
        let chosen = null;
        for (let i = 0; i < nodes.length; i++) {
          if (!nodes[i].userData.active && nodes[i].userData.messType === mType) {
            chosen = nodes[i];
            break;
          }
        }
        if (!chosen) {
          for (let i = 0; i < nodes.length; i++) {
            if (!nodes[i].userData.active) {
              chosen = nodes[i];
              break;
            }
          }
        }
        if (chosen) {
          chosen.userData.active = true;
          chosen.visible = true;
          chosen.scale.setScalar(1.0);
          state.activeMessCount++;
        }
      });

      // Max 16/16 mess overload locks an empty pot in foam bubbles!
      if (state.activeMessCount >= 16 && vessels[0].fsm.getState() === FSM.VESSEL_STATES.EMPTY) {
        vessels[0].fsm.dispatch(FSM.VESSEL_EVENTS.FORCE_BOILOVER_LOCK, { messCount: state.activeMessCount });
        rebuildVesselVisuals(vessels[0]);
      }
      propagateEnvironmentChains();
    }

    function cleanKitchenWithSponge() {
      let cleanedAny = false;
      const nodes = messGroup.userData.nodes;
      let removed = 0;
      for (let i = nodes.length - 1; i >= 0 && removed < 4; i--) {
        if (nodes[i].userData.active) {
          nodes[i].userData.active = false;
          nodes[i].visible = false;
          nodes[i].scale.setScalar(0.01);
          state.activeMessCount = Math.max(0, state.activeMessCount - 1);
          removed++;
          cleanedAny = true;
        }
      }

      vessels.forEach(function (v) {
        if (v.fsm.getState() === FSM.VESSEL_STATES.FOAM_OVERFLOW_LOCKED) {
          v.fsm.dispatch(FSM.VESSEL_EVENTS.CLEAN_FOAM, {});
          v.ingredients = [];
          v.cookedDish = null;
          rebuildVesselVisuals(v);
          cleanedAny = true;
        }
      });

      audio.play('spongeWipe');
      spawnBurstParticles(new THREE.Vector3(env.spongeGroup.position.x, 1.15, env.spongeGroup.position.z), 8, 'BUBBLE');
      propagateEnvironmentChains();
      return cleanedAny;
    }

    // -----------------------------------------------------------------------
    // 5. Vessel Visual Sync & Customer Seat Spawning
    // -----------------------------------------------------------------------
    function clearGroupChildren(grp) {
      while (grp.children.length > 0) {
        grp.remove(grp.children[0]);
      }
    }

    function rebuildVesselVisuals(vessel) {
      clearGroupChildren(vessel.tokenRoot);
      clearGroupChildren(vessel.dishRoot);

      const st = vessel.fsm.getState();
      const foamDome = vessel.group.userData.foamLockGroup;
      if (foamDome) {
        foamDome.visible = (st === FSM.VESSEL_STATES.FOAM_OVERFLOW_LOCKED);
      }

      if (st === FSM.VESSEL_STATES.PREP_1 || st === FSM.VESSEL_STATES.PREP_2 || st === FSM.VESSEL_STATES.PREP_3_MAX) {
        vessel.ingredients.forEach(function (ingId, idx) {
          const tok = MDL.createIngredientMesh(ingId, mats);
          tok.scale.setScalar(0.68);
          const count = vessel.ingredients.length;
          const ox = count === 1 ? 0 : (idx - (count - 1) * 0.5) * 0.19;
          tok.position.set(ox, 0.04 + (idx % 2) * 0.03, 0);
          tok.traverse(function (m) {
            if (m.isMesh) {
              m.userData.interactType = 'VESSEL';
              m.userData.vesselId = vessel.id;
            }
          });
          vessel.tokenRoot.add(tok);
        });
      } else if (st === FSM.VESSEL_STATES.COOKED_READY && vessel.cookedDish) {
        const dishMesh = MDL.createDishMesh(vessel.cookedDish, mats);
        dishMesh.traverse(function (m) {
          if (m.isMesh) {
            m.userData.interactType = 'VESSEL';
            m.userData.vesselId = vessel.id;
          }
        });
        vessel.dishRoot.add(dishMesh);
      }

      // Tint pot simmering liquid based on ingredients or boilover
      if (vessel.utensil === 'pot') {
        const boilover = state.chains.CHAIN_MESS_TO_POT_BOILOVER === 'STOVE_RAINBOW_BOILOVER';
        if (boilover || vessel.ingredients.indexOf('rainbow_shroom') !== -1 || vessel.ingredients.indexOf('marshmallow') !== -1) {
          potGroup.userData.liquidMesh.material = mats.get('mat_liquid_soup_prism');
        } else if (vessel.ingredients.indexOf('tomato') !== -1 || vessel.ingredients.indexOf('chili') !== -1 || vessel.ingredients.indexOf('strawberry') !== -1) {
          potGroup.userData.liquidMesh.material = mats.get('mat_liquid_soup_red');
        } else {
          potGroup.userData.liquidMesh.material = mats.get('mat_liquid_soup_gold');
        }
      }
    }

    function applySeatBubbleTexture(seat) {
      if (!seat.rig || !seat.order) return;
      const isBonus = seat.fsm.getState() === FSM.SEAT_STATES.WAITING_CLAPPING_BONUS;
      const keyBase = seat.order.utensil + '_' + seat.order.ingredients.slice().sort().join('_');
      const matName = 'mat_order_bubble_' + keyBase + (isBonus ? '_bonus' : '_std');
      if (mats.has(matName)) {
        seat.rig.userData.bubblePlaqueMesh.material = mats.get(matName);
      }
    }

    function clearAllSeats() {
      state.seats.forEach(function (s) {
        if (s.rig) scene.remove(s.rig);
        if (s.servedDishMesh) scene.remove(s.servedDishMesh);
      });
      state.seats = [];
    }

    function setupStage(stageIdx) {
      state.stageIndex = stageIdx;
      state.nextOrderCursor = 0;
      state.servedInStage = 0;
      clearAllSeats();

      const cfg = RT.STAGE_CONFIG_TABLE[stageIdx];

      // Toggle stage 3D architectural backdrop, sky dome, ground & fog
      env.stageSets.forEach(function (g, i) {
        g.visible = (i === stageIdx);
      });
      skyMat.map = skyTextures[stageIdx];
      skyMat.needsUpdate = true;
      env.groundMesh.material = mats.get(stageIdx === 2 ? 'mat_ground_royal_hall' : 'mat_ground_courtyard');

      const fogColors = [
        TEX.oklchHex(0.75, 0.08, 170),
        TEX.oklchHex(0.72, 0.10, 68),
        TEX.oklchHex(0.46, 0.12, 315)
      ];
      scene.fog.color.setHex(fogColors[stageIdx]);

      // Configure camera base framing per stage (perspective shift!)
      if (stageIdx === 0) {
        camState.basePos.set(0, 3.50, 5.15);
        camState.baseLook.set(0, 0.96, -0.25);
      } else if (stageIdx === 1) {
        camState.basePos.set(0, 3.75, 5.60);
        camState.baseLook.set(0, 0.96, -0.35);
      } else {
        camState.basePos.set(0, 4.05, 6.05);
        camState.baseLook.set(0, 1.05, -0.55);
      }

      // Plate 2 unlocks in Stage 2 & Stage 3
      plate1Group.visible = cfg.plateSlots >= 2;
      vessels[2].activeInStage = cfg.plateSlots >= 2;
      vessels.forEach(function (v) {
        v.fsm.dispatch(FSM.VESSEL_EVENTS.RESET, {});
        v.ingredients = [];
        v.cookedDish = null;
        rebuildVesselVisuals(v);
      });

      // Create seats for this stage and populate initial customers
      const coords = STAGE_SEAT_COORDS[stageIdx];
      for (let i = 0; i < cfg.seatCount; i++) {
        const seatObj = {
          index: i,
          x: coords[i].x,
          z: coords[i].z,
          fsm: FSM.createMachine(FSM.SEAT_STATES.VACANT, FSM.SEAT_TRANSITION_TABLE, FSM.SEAT_GUARDS),
          order: null,
          rig: null,
          servedDishMesh: null,
          timer: 0,
          activeReaction: null,
          hyperReaction: false
        };
        state.seats.push(seatObj);
        spawnNextCustomerIntoSeat(seatObj);
      }

      propagateEnvironmentChains();
      syncHud();
    }

    function spawnNextCustomerIntoSeat(seat) {
      const cfg = RT.STAGE_CONFIG_TABLE[state.stageIndex];
      if (state.nextOrderCursor >= cfg.orders.length) return false;
      if (seat.fsm.getState() !== FSM.SEAT_STATES.VACANT) return false;

      const orderSpec = cfg.orders[state.nextOrderCursor];
      state.nextOrderCursor++;

      if (seat.rig) scene.remove(seat.rig);
      if (seat.servedDishMesh) {
        scene.remove(seat.servedDishMesh);
        seat.servedDishMesh = null;
      }

      const rig = MDL.createAnimalRig(orderSpec.species, mats, aoMat);
      rig.position.set(seat.x, 0.36, seat.z - 1.4);
      scene.add(rig);

      seat.order = orderSpec;
      seat.rig = rig;
      seat.timer = 0;
      seat.activeReaction = null;
      seat.fsm.dispatch(FSM.SEAT_EVENTS.SPAWN_GUEST, {});
      return true;
    }

    // -----------------------------------------------------------------------
    // 6. Core Cooking & Serving Actions (Strict FSM + Table Lookup)
    // -----------------------------------------------------------------------
    function addIngredientToVessel(vessel, ingredientId) {
      const res = vessel.fsm.dispatch(FSM.VESSEL_EVENTS.ADD_INGREDIENT, { ingredientId: ingredientId });
      if (!res.ok) {
        return res;
      }

      const nextState = vessel.fsm.getState();
      if (nextState === FSM.VESSEL_STATES.FOAM_OVERFLOW_LOCKED) {
        // 4th ingredient overload failure state (NO auto-correction!)
        vessel.cookedDish = null;
        rebuildVesselVisuals(vessel);
        spawnKitchenMess(['SOAP_FOAM', 'SOAP_FOAM']);
        audio.play('foamOverflow');
        spawnBurstParticles(
          new THREE.Vector3(vessel.group.position.x, 1.45, vessel.group.position.z),
          14,
          'BUBBLE'
        );
        state.lastReachedStateId = FSM.REACHED_ACTION_STATES.VESSEL_FAIL_FOAM_OVERFLOW;
        return FSM.Ok({ reachedStateId: state.lastReachedStateId, vesselState: nextState });
      }

      vessel.ingredients.push(ingredientId);
      const isWackyItem = RT.INGREDIENTS[ingredientId] && RT.INGREDIENTS[ingredientId].kind === 'WACKY';
      if (isWackyItem && state.chains.CHAIN_CARD_TO_CRATE_SUPERCHARGE === 'CRATES_SUPERCHARGED') {
        vessel.supercharged = true;
      }
      rebuildVesselVisuals(vessel);
      audio.play('dropVessel');
      spawnBurstParticles(
        new THREE.Vector3(vessel.group.position.x, 1.32, vessel.group.position.z),
        6,
        'FLOWER'
      );
      state.lastReachedStateId = FSM.REACHED_ACTION_STATES.VESSEL_PREP_UPDATED;
      return FSM.Ok({ reachedStateId: state.lastReachedStateId, vesselState: nextState });
    }

    function finishCookingVessel(vessel) {
      const res = vessel.fsm.dispatch(FSM.VESSEL_EVENTS.FINISH_DISH, {});
      if (!res.ok) return res;

      vessel.cookedDish = RT.lookupDish(vessel.utensil, vessel.ingredients, vessel.boiloverInfused);
      rebuildVesselVisuals(vessel);
      audio.play('cookPop');
      spawnBurstParticles(
        new THREE.Vector3(vessel.group.position.x, 1.38, vessel.group.position.z),
        8,
        vessel.cookedDish.category === 'WACKY' ? 'PRISM' : 'FLOWER'
      );
      return FSM.Ok(vessel.cookedDish);
    }

    function findNearestWaitingSeat(worldX, worldZ) {
      let bestSeat = null;
      let bestDist = Infinity;
      state.seats.forEach(function (seat) {
        const st = seat.fsm.getState();
        if (st === FSM.SEAT_STATES.WAITING_NORMAL || st === FSM.SEAT_STATES.WAITING_CLAPPING_BONUS) {
          const d = Math.hypot(worldX - seat.x, worldZ - seat.z);
          if (d < bestDist) {
            bestDist = d;
            bestSeat = seat;
          }
        }
      });
      return { seat: bestSeat, distance: bestDist };
    }

    function evaluateDishDrop(vessel, dropX, dropZ) {
      if (vessel.fsm.getState() !== FSM.VESSEL_STATES.COOKED_READY || !vessel.cookedDish) {
        return FSM.Err('VESSEL_NOT_READY', { vesselState: vessel.fsm.getState() });
      }

      const nearest = findNearestWaitingSeat(dropX, dropZ);
      const distToSeat = nearest.seat ? nearest.distance : 999;
      const distToVessel = Math.hypot(dropX - vessel.group.position.x, dropZ - vessel.group.position.z);

      // Branch A or B: Dropped inside a waiting customer's generous receive zone
      if (nearest.seat && distToSeat <= SEAT_SERVE_RADIUS) {
        const seat = nearest.seat;
        const dish = vessel.cookedDish;
        const outcome = RT.lookupServeReaction(dish, seat.order, seat.order.species);
        const wasFloralBonus = (seat.fsm.getState() === FSM.SEAT_STATES.WAITING_CLAPPING_BONUS);
        const wasSupercharged = vessel.supercharged;

        const vesselEv = outcome.isOrderMatch
          ? FSM.VESSEL_EVENTS.SERVE_EARNEST
          : FSM.VESSEL_EVENTS.SERVE_RUNAWAY;

        const vRes = vessel.fsm.dispatch(vesselEv, {
          distToSeat: distToSeat,
          seatRadius: SEAT_SERVE_RADIUS
        });
        if (!vRes.ok) return vRes;

        const seatEv = outcome.isOrderMatch
          ? FSM.SEAT_EVENTS.RECEIVE_EARNEST_DISH
          : FSM.SEAT_EVENTS.RECEIVE_RUNAWAY_DISH;
        seat.fsm.dispatch(seatEv, {});

        // Clear vessel & place 3D dish on counter in front of guest
        vessel.ingredients = [];
        vessel.cookedDish = null;
        vessel.supercharged = false;
        rebuildVesselVisuals(vessel);

        if (seat.servedDishMesh) scene.remove(seat.servedDishMesh);
        seat.servedDishMesh = MDL.createDishMesh(dish, mats);
        seat.servedDishMesh.position.set(seat.x, 0.95, 0.35);
        scene.add(seat.servedDishMesh);

        // Hide order bubble & trigger declarative reaction from REACTION_TABLE
        seat.rig.userData.bubbleGroup.visible = false;
        seat.activeReaction = outcome.reaction;
        seat.hyperReaction = wasSupercharged && outcome.reaction.isRunaway;
        seat.timer = 0;

        applyAnimalReactionVisuals(seat, outcome.reaction, seat.hyperReaction);
        audio.play(outcome.reaction.sfx);

        if (outcome.reaction.flowerGain > 0) {
          const gain = wasFloralBonus ? 2 : outcome.reaction.flowerGain;
          addFlowers(gain);
          spawnBurstParticles(new THREE.Vector3(seat.x, 1.5, seat.z), 12, 'FLOWER');
        }

        if (outcome.reaction.unlockCardSpecies) {
          unlockPictureCard(outcome.reaction.unlockCardSpecies);
        }

        if (outcome.reaction.messSpawns && outcome.reaction.messSpawns.length > 0) {
          const spawns = seat.hyperReaction
            ? outcome.reaction.messSpawns.concat(['RAINBOW_DUST'])
            : outcome.reaction.messSpawns;
          spawnKitchenMess(spawns);
        }

        if (outcome.reaction.triggersKingAfro) {
          state.kingIsAfro = true;
        }

        const vfxStyle = outcome.profile === 'WACKY_FIRE'
          ? 'FIRE'
          : outcome.profile === 'WACKY_PUFF'
            ? 'BUBBLE'
            : outcome.isOrderMatch ? 'FLOWER' : 'PRISM';
        spawnBurstParticles(new THREE.Vector3(seat.x, 1.6, seat.z), seat.hyperReaction ? 22 : 14, vfxStyle);

        state.orderOutcomes.push(outcome.isOrderMatch ? 'earnest' : 'wacky');
        state.servedInStage++;
        state.totalServedAll++;
        syncHud();

        state.lastReachedStateId = outcome.isOrderMatch
          ? FSM.REACHED_ACTION_STATES.SERVE_SUCCESS_EARNEST
          : FSM.REACHED_ACTION_STATES.SERVE_SUCCESS_RUNAWAY;

        return FSM.Ok({
          reachedStateId: state.lastReachedStateId,
          reactionId: outcome.reaction.id,
          dishId: dish.id
        });
      }

      // Branch C: Dropped outside both seat receive zone AND vessel rest zone -> Un-auto-corrected Spill!
      if (distToSeat > SEAT_SERVE_RADIUS && distToVessel > VESSEL_REST_RADIUS) {
        const spillRes = vessel.fsm.dispatch(FSM.VESSEL_EVENTS.SPILL_ON_COUNTER, {
          distToSeat: distToSeat,
          seatRadius: SEAT_SERVE_RADIUS,
          distToVessel: distToVessel,
          vesselRestRadius: VESSEL_REST_RADIUS
        });
        if (!spillRes.ok) return spillRes;

        const spilledDish = vessel.cookedDish;
        vessel.ingredients = [];
        vessel.cookedDish = null;
        vessel.supercharged = false;
        rebuildVesselVisuals(vessel);

        spawnKitchenMess(
          spilledDish.category === 'WACKY'
            ? ['RAINBOW_DUST', 'SOAP_FOAM']
            : ['SAUCE_SPLASH', 'FLOUR_PUFF']
        );
        audio.play('spillSplat');
        spawnBurstParticles(new THREE.Vector3(dropX, 1.02, dropZ), 10, 'BUBBLE');

        state.lastReachedStateId = FSM.REACHED_ACTION_STATES.SERVE_FAIL_COUNTER_SPILL;
        return FSM.Ok({
          reachedStateId: state.lastReachedStateId,
          spilledAt: { x: dropX, z: dropZ }
        });
      }

      // Nudged gently within its own pot/plate rest zone -> stays ready on vessel
      return FSM.Ok({
        reachedStateId: 'COOKED_RESTING_ON_VESSEL'
      });
    }

    function applyAnimalReactionVisuals(seat, rx, isHyper) {
      const ud = seat.rig.userData;
      const boost = isHyper ? 1.22 : 1.0;
      const m = rx.morph;

      ud.flameGroup.visible = (rx.vfx === 'STAR_FLAME_CONE');
      if (ud.bubbleShell) {
        ud.bubbleShell.visible = Boolean(m.bubbleShell && m.bubbleShell > 0);
        if (m.bubbleShell) ud.bubbleShell.scale.setScalar(m.bubbleShell * boost);
      }
      if (ud.cloudHalo) {
        ud.cloudHalo.visible = Boolean(m.cloudHalo);
      }
      if (m.afroScale && m.afroScale > 0) {
        ud.afroGroup.visible = true;
        ud.afroGroup.scale.setScalar(m.afroScale * boost);
        if (ud.maneGroup) ud.maneGroup.visible = false;
        if (ud.crownGroup) {
          ud.crownGroup.position.y = 0.36 + m.afroScale * 0.36 * boost;
        }
      }
      if (m.rainbowTint) {
        ud.torsoMesh.material = mats.get('mat_hair_rainbow_afro');
        ud.headSphere.material = mats.get('mat_hair_rainbow_afro');
      }
      if (m.cheekPuff) {
        ud.cheekL.scale.setScalar(m.cheekPuff);
        ud.cheekR.scale.setScalar(m.cheekPuff);
      }
    }

    // -----------------------------------------------------------------------
    // 7. Finale Reveal & Full Game Reset
    // -----------------------------------------------------------------------
    function revealFinalePainting() {
      const paintingSpec = RT.lookupFinalePainting(
        state.kingIsAfro,
        state.flowerCount,
        state.pinnedCards.size
      );
      state.activeFinaleId = paintingSpec.id;

      const reliefs = env.grandEasel.userData.reliefs;
      Object.keys(reliefs).forEach(function (k) {
        reliefs[k].visible = (k === paintingSpec.id);
      });

      // Dramatic perspective camera glide up to the Golden Grand Easel!
      camState.basePos.set(0, 2.35, 0.85);
      camState.baseLook.set(0, 1.82, -3.55);
      camState.orbitYaw = 0;
      camState.orbitPitch = 0;

      audio.play('stageFanfare');
      spawnBurstParticles(new THREE.Vector3(-1.2, 2.2, -2.8), 18, 'PRISM');
      spawnBurstParticles(new THREE.Vector3(1.2, 2.2, -2.8), 18, 'FLOWER');
      syncHud();
    }

    function checkStageProgression() {
      const gState = gameMachine.getState();
      const anyActiveGuest = state.seats.some(function (s) {
        return s.fsm.getState() !== FSM.SEAT_STATES.VACANT;
      });
      if (anyActiveGuest) return;

      if (gState === FSM.GAME_STATES.STAGE_1_STALL && state.servedInStage >= 3) {
        if (gameMachine.dispatch(FSM.GAME_EVENTS.COMPLETE_STAGE_1, { servedInStage: state.servedInStage }).ok) {
          audio.play('stageFanfare');
          setupStage(1);
        }
      } else if (gState === FSM.GAME_STATES.STAGE_2_RESTAURANT && state.servedInStage >= 5) {
        if (gameMachine.dispatch(FSM.GAME_EVENTS.COMPLETE_STAGE_2, { servedInStage: state.servedInStage }).ok) {
          audio.play('stageFanfare');
          setupStage(2);
        }
      } else if (gState === FSM.GAME_STATES.STAGE_3_ROYAL_PARTY && state.servedInStage >= 4) {
        if (gameMachine.dispatch(FSM.GAME_EVENTS.COMPLETE_STAGE_3, { servedInStage: state.servedInStage }).ok) {
          revealFinalePainting();
        }
      }
    }

    function resetFullGame() {
      gameMachine.dispatch(FSM.GAME_EVENTS.RESET_GAME, {});
      state.totalServedAll = 0;
      state.orderOutcomes = [];
      state.kingIsAfro = false;
      state.activeFinaleId = null;

      // Reset 6 Picture Cards
      state.pinnedCards.clear();
      Object.keys(cardBoard.userData.cards).forEach(function (sp) {
        const c = cardBoard.userData.cards[sp];
        c.unlocked = false;
        c.mesh.material = mats.get('mat_card_' + sp + '_slot');
        c.pin.visible = false;
      });

      // Reset 16 Mess Nodes
      state.activeMessCount = 0;
      messGroup.userData.nodes.forEach(function (n) {
        n.userData.active = false;
        n.visible = false;
        n.scale.setScalar(0.01);
      });

      // Reset 12 Flowers & 4 Arch Tiers
      state.flowerCount = 0;
      flowerPlanter.userData.flowerSlots.forEach(function (f) {
        f.visible = false;
        f.scale.setScalar(0.01);
      });
      flowerPlanter.userData.archTiers.forEach(function (t) {
        t.visible = false;
      });

      // Hide finale reliefs
      Object.keys(env.grandEasel.userData.reliefs).forEach(function (k) {
        env.grandEasel.userData.reliefs[k].visible = false;
      });

      camState.orbitYaw = 0;
      camState.orbitPitch = 0;
      setupStage(0);
    }

    // -----------------------------------------------------------------------
    // 8. Pointer Raycasting (Tap & Drag Only, Forgiving Hitboxes + 3D Parallax)
    // -----------------------------------------------------------------------
    const raycaster = new THREE.Raycaster();
    const pointerNDC = new THREE.Vector2();
    const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.18);
    const dragHitPoint = new THREE.Vector3();

    const dragSession = {
      active: false,
      mode: null, // 'INGREDIENT' | 'DISH' | 'SPONGE' | 'ORBIT'
      pointerId: null,
      startX: 0,
      startY: 0,
      movedDistPx: 0,
      ingredientId: null,
      sourceVessel: null,
      proxyMesh: null,
      startYaw: 0,
      startPitch: 0
    };

    function updatePointerNDC(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      pointerNDC.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointerNDC.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    }

    function projectToCounterPlane(clientX, clientY, planeY) {
      updatePointerNDC(clientX, clientY);
      raycaster.setFromCamera(pointerNDC, camera);
      dragPlane.constant = -(planeY !== undefined ? planeY : 1.18);
      if (raycaster.ray.intersectPlane(dragPlane, dragHitPoint)) {
        dragHitPoint.x = Math.max(-3.6, Math.min(3.6, dragHitPoint.x));
        dragHitPoint.z = Math.max(-2.4, Math.min(2.6, dragHitPoint.z));
        return dragHitPoint.clone();
      }
      return new THREE.Vector3(0, planeY || 1.18, 0.95);
    }

    function startIngredientDrag(ingId, worldPos) {
      const mesh = MDL.createIngredientMesh(ingId, mats);
      mesh.scale.setScalar(1.22);
      mesh.position.copy(worldPos);
      scene.add(mesh);
      dragSession.mode = 'INGREDIENT';
      dragSession.ingredientId = ingId;
      dragSession.proxyMesh = mesh;
      audio.play('pickup');
    }

    function startDishDrag(vessel, worldPos) {
      if (!vessel.cookedDish) return;
      const mesh = MDL.createDishMesh(vessel.cookedDish, mats);
      mesh.scale.setScalar(1.15);
      mesh.position.copy(worldPos);
      scene.add(mesh);
      vessel.dishRoot.visible = false;
      dragSession.mode = 'DISH';
      dragSession.sourceVessel = vessel;
      dragSession.proxyMesh = mesh;
      audio.play('pickup');
    }

    function onPointerDown(ev) {
      if (ev.target !== canvas) return;
      audio.unlock();

      dragSession.active = true;
      dragSession.pointerId = ev.pointerId;
      dragSession.startX = ev.clientX;
      dragSession.startY = ev.clientY;
      dragSession.movedDistPx = 0;
      dragSession.mode = null;
      dragSession.proxyMesh = null;
      dragSession.sourceVessel = null;

      try { canvas.setPointerCapture(ev.pointerId); } catch (_) {}

      if (gameMachine.getState() === FSM.GAME_STATES.FINALE_PAINTING) {
        dragSession.mode = 'ORBIT';
        dragSession.startYaw = camState.orbitYaw;
        dragSession.startPitch = camState.orbitPitch;
        return;
      }

      updatePointerNDC(ev.clientX, ev.clientY);
      raycaster.setFromCamera(pointerNDC, camera);
      const hits = raycaster.intersectObjects(scene.children, true);

      let pickedAction = null;
      for (let i = 0; i < hits.length; i++) {
        const ud = hits[i].object.userData;
        if (ud && ud.interactType) {
          pickedAction = ud;
          break;
        }
      }

      // Forgiving proximity fallback on 3D planes for 5-year-old fingers!
      const pCrate = projectToCounterPlane(ev.clientX, ev.clientY, 0.58);
      const pCounter = projectToCounterPlane(ev.clientX, ev.clientY, 1.05);

      if (!pickedAction) {
        // Check proximity to sponge
        if (Math.hypot(pCounter.x - env.spongeGroup.position.x, pCounter.z - env.spongeGroup.position.z) <= 0.52) {
          pickedAction = { interactType: 'SPONGE' };
        }
      }
      if (!pickedAction) {
        // Check proximity to active vessels
        for (let v = 0; v < vessels.length; v++) {
          if (!vessels[v].activeInStage) continue;
          const vp = vessels[v].group.position;
          if (Math.hypot(pCounter.x - vp.x, pCounter.z - vp.z) <= 0.62) {
            pickedAction = { interactType: 'VESSEL', vesselId: vessels[v].id };
            break;
          }
        }
      }
      if (!pickedAction) {
        // Check proximity to ingredient crates
        for (let c = 0; c < env.crates.length; c++) {
          const cp = env.crates[c].group.position;
          if (Math.hypot(pCrate.x - cp.x, pCrate.z - cp.z) <= 0.56) {
            pickedAction = { interactType: 'INGREDIENT_CRATE', ingredientId: env.crates[c].id };
            break;
          }
        }
      }

      if (pickedAction && pickedAction.interactType === 'INGREDIENT_CRATE') {
        startIngredientDrag(pickedAction.ingredientId, pCounter);
      } else if (pickedAction && pickedAction.interactType === 'VESSEL') {
        const vessel = vessels.find(function (v) { return v.id === pickedAction.vesselId; });
        if (vessel) {
          const vst = vessel.fsm.getState();
          if (vst === FSM.VESSEL_STATES.FOAM_OVERFLOW_LOCKED) {
            // Tapping the foam dome pops it open!
            vessel.fsm.dispatch(FSM.VESSEL_EVENTS.CLEAN_FOAM, {});
            vessel.ingredients = [];
            vessel.cookedDish = null;
            rebuildVesselVisuals(vessel);
            audio.play('BUBBLE_HICCUP_POP');
            spawnBurstParticles(new THREE.Vector3(vessel.group.position.x, 1.4, vessel.group.position.z), 10, 'BUBBLE');
            dragSession.active = false;
          } else if (vst === FSM.VESSEL_STATES.COOKED_READY) {
            startDishDrag(vessel, pCounter);
          } else if (vst === FSM.VESSEL_STATES.PREP_1 || vst === FSM.VESSEL_STATES.PREP_2 || vst === FSM.VESSEL_STATES.PREP_3_MAX) {
            // Hold vessel reference: a tap finishes cooking in place; a drag finishes & drags straight to guest!
            dragSession.mode = 'VESSEL_PENDING';
            dragSession.sourceVessel = vessel;
          }
        }
      } else if (pickedAction && pickedAction.interactType === 'SPONGE') {
        dragSession.mode = 'SPONGE';
        cleanKitchenWithSponge();
      } else if (pickedAction && pickedAction.interactType === 'CARD_SLOT') {
        const sp = pickedAction.species;
        const entry = cardBoard.userData.cards[sp];
        if (entry && entry.unlocked) {
          state.cardBounceTimers[sp] = 1.0;
          const rx = RT.REACTION_TABLE[sp + ':WACKY_PRISM'];
          audio.play(rx ? rx.sfx : 'cookPop');
          camState.lookOffset.set(-0.65, 0.25, 0.2);
        }
        dragSession.active = false;
      } else {
        dragSession.mode = 'ORBIT';
        dragSession.startYaw = camState.orbitYaw;
        dragSession.startPitch = camState.orbitPitch;
      }
    }

    function onPointerMove(ev) {
      if (!dragSession.active || ev.pointerId !== dragSession.pointerId) return;

      const dx = ev.clientX - dragSession.startX;
      const dy = ev.clientY - dragSession.startY;
      dragSession.movedDistPx = Math.hypot(dx, dy);

      if (dragSession.mode === 'VESSEL_PENDING' && dragSession.movedDistPx > 14) {
        // Player dragged directly from a 1..3 prep vessel toward guests -> auto-finish & start dish drag!
        const vessel = dragSession.sourceVessel;
        if (finishCookingVessel(vessel).ok) {
          const wp = projectToCounterPlane(ev.clientX, ev.clientY, 1.25);
          startDishDrag(vessel, wp);
        }
      }

      if (dragSession.mode === 'INGREDIENT' && dragSession.proxyMesh) {
        const wp = projectToCounterPlane(ev.clientX, ev.clientY, 1.32);
        dragSession.proxyMesh.position.copy(wp);
        // Real 3D camera reach parallax while dragging!
        camState.reachOffset.set(wp.x * 0.22, -0.10, (wp.z - 1.2) * 0.24);
        camState.lookOffset.set(wp.x * 0.18, 0.05, (wp.z - 0.8) * 0.16);
      } else if (dragSession.mode === 'DISH' && dragSession.proxyMesh) {
        const wp = projectToCounterPlane(ev.clientX, ev.clientY, 1.35);
        dragSession.proxyMesh.position.copy(wp);
        // Deeper forward camera dolly as the child carries the dish toward the animals!
        camState.reachOffset.set(wp.x * 0.26, -0.18, Math.max(-1.05, (wp.z - 1.1) * 0.42));
        camState.lookOffset.set(wp.x * 0.24, 0.12, (wp.z - 0.5) * 0.28);
      } else if (dragSession.mode === 'SPONGE') {
        const wp = projectToCounterPlane(ev.clientX, ev.clientY, 1.05);
        env.spongeGroup.position.set(
          Math.max(-2.3, Math.min(2.4, wp.x)),
          1.05,
          Math.max(0.55, Math.min(1.45, wp.z))
        );
      } else if (dragSession.mode === 'ORBIT') {
        camState.orbitYaw = Math.max(-0.55, Math.min(0.55, dragSession.startYaw - dx * 0.0032));
        camState.orbitPitch = Math.max(-0.16, Math.min(0.28, dragSession.startPitch + dy * 0.0024));
      }
    }

    function onPointerUp(ev) {
      if (!dragSession.active || ev.pointerId !== dragSession.pointerId) return;

      if (dragSession.mode === 'VESSEL_PENDING' && dragSession.sourceVessel) {
        // Clean tap on pot or plate -> finish dish right on the vessel!
        finishCookingVessel(dragSession.sourceVessel);
      } else if (dragSession.mode === 'INGREDIENT' && dragSession.proxyMesh) {
        const dropPos = dragSession.proxyMesh.position.clone();
        scene.remove(dragSession.proxyMesh);

        // Check nearest active vessel within generous catch radius
        let bestVessel = null;
        let bestDist = Infinity;
        vessels.forEach(function (v) {
          if (!v.activeInStage) return;
          const d = Math.hypot(dropPos.x - v.group.position.x, dropPos.z - v.group.position.z);
          if (d < bestDist) {
            bestDist = d;
            bestVessel = v;
          }
        });

        if (bestVessel && bestDist <= VESSEL_CATCH_RADIUS) {
          addIngredientToVessel(bestVessel, dragSession.ingredientId);
        }
      } else if (dragSession.mode === 'DISH' && dragSession.proxyMesh && dragSession.sourceVessel) {
        const dropPos = dragSession.proxyMesh.position.clone();
        scene.remove(dragSession.proxyMesh);
        dragSession.sourceVessel.dishRoot.visible = true;

        // If it was just a tap on an already-cooked dish (< 12px movement), keep it on the vessel or gentle bounce
        if (dragSession.movedDistPx >= 12) {
          evaluateDishDrop(dragSession.sourceVessel, dropPos.x, dropPos.z);
        } else {
          audio.play('cookPop');
        }
      } else if (dragSession.mode === 'SPONGE') {
        cleanKitchenWithSponge();
        env.spongeGroup.position.set(2.22, 0.99, 1.24);
      }

      camState.reachOffset.set(0, 0, 0);
      camState.lookOffset.set(0, 0, 0);
      dragSession.active = false;
      dragSession.mode = null;
      dragSession.proxyMesh = null;
      dragSession.sourceVessel = null;
    }

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    // Wire HUD SVG buttons
    const btnSound = document.getElementById('btn-sound');
    if (btnSound) {
      btnSound.addEventListener('click', function () {
        const isMuted = audio.toggleMute();
        btnSound.classList.toggle('muted', isMuted);
      });
    }
    const btnReset = document.getElementById('btn-reset');
    if (btnReset) {
      btnReset.addEventListener('click', function () {
        audio.unlock();
        resetFullGame();
      });
    }
    const btnFinaleReplay = document.getElementById('btn-finale-replay');
    if (btnFinaleReplay) {
      btnFinaleReplay.addEventListener('click', function () {
        audio.unlock();
        resetFullGame();
      });
    }

    window.addEventListener('resize', function () {
      camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // -----------------------------------------------------------------------
    // 9. Animation Loop (60fps Continuous Ambient Motion & Reaction Rigs)
    // -----------------------------------------------------------------------
    let prevTime = performance.now();
    let animFrameId = null;

    function tick(now) {
      animFrameId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - prevTime) * 0.001);
      prevTime = now;
      const elapsed = now * 0.001;

      // Smooth Perspective Camera Tracking (Orbit + Drag Reach Parallax)
      const radiusXZ = Math.hypot(
        camState.basePos.x - camState.baseLook.x,
        camState.basePos.z - camState.baseLook.z
      );
      const orbX = camState.baseLook.x + Math.sin(camState.orbitYaw) * radiusXZ + camState.reachOffset.x;
      const orbZ = camState.baseLook.z + Math.cos(camState.orbitYaw) * radiusXZ + camState.reachOffset.z;
      const orbY = camState.basePos.y + camState.orbitPitch * 2.2 + camState.reachOffset.y;

      const targetPos = new THREE.Vector3(orbX, orbY, orbZ);
      const targetLook = new THREE.Vector3(
        camState.baseLook.x + camState.lookOffset.x,
        camState.baseLook.y + camState.lookOffset.y,
        camState.baseLook.z + camState.lookOffset.z
      );

      camState.currPos.lerp(targetPos, Math.min(1, dt * 6.5));
      camState.currLook.lerp(targetLook, Math.min(1, dt * 7.5));
      camera.position.copy(camState.currPos);
      camera.lookAt(camState.currLook);

      // Simmering Copper Pot Bubbles & Foam Dome Jiggle
      const bubbleRing = potGroup.userData.bubbleRing;
      if (bubbleRing) {
        bubbleRing.rotation.y = elapsed * 1.4;
        bubbleRing.children.forEach(function (b, idx) {
          b.position.y = Math.abs(Math.sin(elapsed * 4.2 + idx * 1.1)) * 0.07;
        });
      }
      vessels.forEach(function (v) {
        const dome = v.group.userData.foamLockGroup;
        if (dome && dome.visible) {
          const pulse = 1.0 + Math.sin(elapsed * 7.5) * 0.08;
          dome.scale.set(pulse, 1.0 + Math.cos(elapsed * 7.5) * 0.09, pulse);
        }
        if (v.spiceRing.visible) {
          v.spiceRing.rotation.z = elapsed * 2.5;
        }
        if (v.dishRoot.children.length > 0 && dragSession.sourceVessel !== v) {
          v.dishRoot.children[0].rotation.y = Math.sin(elapsed * 1.8) * 0.25;
        }
      });

      // Supercharged Wacky Crates shimmer (Chain A)
      env.crates.forEach(function (cr, idx) {
        if (cr.superRim.visible) {
          cr.superRim.position.y = 0.61 + Math.sin(elapsed * 5.0 + idx) * 0.025;
        }
      });

      // Corkboard Picture Card bounce feedback
      Object.keys(state.cardBounceTimers).forEach(function (sp) {
        const t = state.cardBounceTimers[sp];
        if (t > 0) {
          const nextT = Math.max(0, t - dt * 2.2);
          state.cardBounceTimers[sp] = nextT;
          const entry = cardBoard.userData.cards[sp];
          if (entry) {
            const s = 1.0 + Math.sin(nextT * Math.PI) * 0.28;
            entry.group.scale.setScalar(s);
          }
        }
      });

      // Planter Flowers gentle breeze sway
      flowerPlanter.userData.flowerSlots.forEach(function (fl, idx) {
        if (fl.visible) {
          fl.rotation.x = Math.sin(elapsed * 2.2 + idx * 0.7) * 0.07;
        }
      });

      // Update Customer Seat Rigs & FSM Lifecycle
      let seatCompletedThisFrame = false;
      state.seats.forEach(function (seat) {
        if (!seat.rig) return;
        const st = seat.fsm.getState();
        const ud = seat.rig.userData;
        seat.timer += dt;

        if (st === FSM.SEAT_STATES.ENTERING) {
          const p = Math.min(1, seat.timer / 0.65);
          seat.rig.position.z = (seat.z - 1.4) + p * 1.4;
          ud.animPivot.position.y = Math.abs(Math.sin(p * Math.PI * 3)) * 0.14;
          if (p >= 1) {
            seat.rig.position.z = seat.z;
            ud.animPivot.position.y = 0;
            seat.fsm.dispatch(FSM.SEAT_EVENTS.ARRIVE_AT_SEAT, { flowerCount: state.flowerCount });
            applySeatBubbleTexture(seat);
            ud.bubbleGroup.visible = true;
          }
        } else if (st === FSM.SEAT_STATES.WAITING_NORMAL || st === FSM.SEAT_STATES.WAITING_CLAPPING_BONUS) {
          // Cheerful patience sway (zero timer impatience!)
          ud.animPivot.rotation.z = Math.sin(elapsed * 2.3 + seat.index) * 0.055;
          ud.headGroup.rotation.y = Math.sin(elapsed * 1.5 + seat.index * 2) * 0.12;
          ud.bubbleGroup.position.y = 1.56 + Math.sin(elapsed * 3.1 + seat.index) * 0.05;

          if (st === FSM.SEAT_STATES.WAITING_CLAPPING_BONUS) {
            // Clapping arms rhythmically during Floral Harmony!
            const clap = Math.abs(Math.sin(elapsed * 7.5 + seat.index));
            ud.armL.position.x = -0.40 + clap * 0.16;
            ud.armR.position.x = 0.40 - clap * 0.16;
            ud.armL.position.z = 0.10 + clap * 0.18;
            ud.armR.position.z = 0.10 + clap * 0.18;
          }
        } else if (st === FSM.SEAT_STATES.REACTING_EARNEST || st === FSM.SEAT_STATES.REACTING_RUNAWAY) {
          const rx = seat.activeReaction;
          const dur = rx && rx.isRunaway ? 2.35 : 1.65;
          const p = Math.min(1, seat.timer / dur);
          const wave = Math.sin(p * Math.PI);
          const m = rx ? rx.morph : { scaleX: 1.1, scaleY: 1.1, floatY: 0.2 };
          const boost = seat.hyperReaction ? 1.22 : 1.0;

          ud.animPivot.scale.set(
            1 + (m.scaleX - 1) * wave * boost,
            1 + (m.scaleY - 1) * wave * boost,
            1 + (m.scaleX - 1) * wave * boost
          );
          ud.animPivot.position.y = (m.floatY || 0.2) * wave * boost + Math.abs(Math.sin(elapsed * 10)) * 0.08;

          if (m.earSpin) {
            ud.earsPivot.rotation.y += dt * m.earSpin;
          }
          if (m.spinRate) {
            ud.animPivot.rotation.y += dt * m.spinRate;
          } else {
            ud.animPivot.rotation.y = Math.sin(elapsed * 9) * 0.35;
          }
          if (ud.hatGroup && m.hatJump) {
            ud.hatGroup.position.y = 0.31 + Math.abs(Math.sin(p * Math.PI * 3)) * m.hatJump;
          }
          if (ud.flameGroup.visible) {
            ud.flameGroup.scale.setScalar(0.85 + Math.sin(elapsed * 22) * 0.22);
          }

          if (p >= 1) {
            seat.timer = 0;
            seat.fsm.dispatch(FSM.SEAT_EVENTS.FINISH_REACTION, {});
          }
        } else if (st === FSM.SEAT_STATES.LEAVING) {
          const p = Math.min(1, seat.timer / 0.55);
          seat.rig.position.z = seat.z - p * 1.6;
          seat.rig.scale.setScalar(Math.max(0.01, 1 - p * 0.85));
          if (p >= 1) {
            scene.remove(seat.rig);
            seat.rig = null;
            if (seat.servedDishMesh) {
              scene.remove(seat.servedDishMesh);
              seat.servedDishMesh = null;
            }
            seat.fsm.dispatch(FSM.SEAT_EVENTS.EXIT_COMPLETE, {});
            if (!spawnNextCustomerIntoSeat(seat)) {
              seatCompletedThisFrame = true;
            }
          }
        }
      });

      if (seatCompletedThisFrame) {
        checkStageProgression();
      }

      // Update Live 3D Particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i];
        pt.life += dt;
        if (pt.life >= pt.maxLife) {
          scene.remove(pt.mesh);
          particles.splice(i, 1);
        } else {
          pt.vel.y -= 3.8 * dt;
          pt.mesh.position.addScaledVector(pt.vel, dt);
          pt.mesh.rotation.x += dt * 4;
          pt.mesh.rotation.y += dt * 5;
          const fade = 1 - pt.life / pt.maxLife;
          pt.mesh.scale.setScalar(Math.max(0.01, fade));
        }
      }

      renderer.render(scene, camera);
    }

    setupStage(0);
    animFrameId = requestAnimationFrame(tick);

    // -----------------------------------------------------------------------
    // 10. Deterministic Anti-Mock Verification Suite
    //     window.__verifyInteractiveStates()
    // -----------------------------------------------------------------------
    function verifyInteractiveStates() {
      // Snapshot & run 3 distinct input values across the valid domain, then restore clean Stage 1
      resetFullGame();
      // Fast-forward Seat 0 (rabbit ordering plate:strawberry) to WAITING_NORMAL
      const seat0 = state.seats[0];
      seat0.fsm.dispatch(FSM.SEAT_EVENTS.ARRIVE_AT_SEAT, { flowerCount: 0 });
      seat0.rig.position.z = seat0.z;

      // ---- Case 1: Order-matching dish dropped onto Seat 0 coordinates (0.0, -1.25) ----
      addIngredientToVessel(vessels[1], 'strawberry');
      finishCookingVessel(vessels[1]);
      const res1 = evaluateDishDrop(vessels[1], 0.0, -1.25);
      const case1Report = {
        input: { utensil: 'plate', ingredients: ['strawberry'], dropWorldPos: { x: 0.0, z: -1.25 } },
        condition: 'distToSeat (0.00) <= 1.48 && outcome.isOrderMatch === true',
        reachedStateId: res1.ok ? res1.value.reachedStateId : 'ERR',
        structuralChange: {
          flowerCount: state.flowerCount,
          flowerMesh0Visible: flowerPlanter.userData.flowerSlots[0].visible,
          seatState: seat0.fsm.getState()
        }
      };

      // Reset for Case 2
      resetFullGame();
      const seatCase2 = state.seats[0];
      seatCase2.fsm.dispatch(FSM.SEAT_EVENTS.ARRIVE_AT_SEAT, { flowerCount: 0 });

      // ---- Case 2: Wacky combination dropped onto Seat 0 coordinates (0.0, -1.25) ----
      addIngredientToVessel(vessels[1], 'chili');
      addIngredientToVessel(vessels[1], 'rainbow_shroom');
      finishCookingVessel(vessels[1]);
      const res2 = evaluateDishDrop(vessels[1], 0.0, -1.25);
      const case2Report = {
        input: { utensil: 'plate', ingredients: ['chili', 'rainbow_shroom'], dropWorldPos: { x: 0.0, z: -1.25 } },
        condition: 'distToSeat (0.00) <= 1.48 && outcome.isOrderMatch === false',
        reachedStateId: res2.ok ? res2.value.reachedStateId : 'ERR',
        structuralChange: {
          reactionId: res2.ok ? res2.value.reactionId : null,
          pinnedCardsCount: state.pinnedCards.size,
          activeMessCount: state.activeMessCount,
          rabbitAfroVisible: seatCase2.rig.userData.afroGroup.visible,
          seatState: seatCase2.fsm.getState()
        }
      };

      // Reset for Case 3 (Un-auto-corrected Non-Goal Failure States: Counter Spill & 4-Item Foam Lock)
      resetFullGame();
      const seatCase3 = state.seats[0];
      seatCase3.fsm.dispatch(FSM.SEAT_EVENTS.ARRIVE_AT_SEAT, { flowerCount: 0 });

      // 3A: Drop finished dish onto counter edge (2.35, 1.55) outside seat & vessel zones
      addIngredientToVessel(vessels[1], 'strawberry');
      finishCookingVessel(vessels[1]);
      const res3Spill = evaluateDishDrop(vessels[1], 2.35, 1.55);

      // 3B: Cram 4 ingredients into pot_0 -> FOAM_OVERFLOW_LOCKED (blocks further add/cook!)
      addIngredientToVessel(vessels[0], 'tomato');
      addIngredientToVessel(vessels[0], 'cheese');
      addIngredientToVessel(vessels[0], 'chili');
      const res3Foam = addIngredientToVessel(vessels[0], 'marshmallow');
      const blockedFollowup = vessels[0].fsm.dispatch(FSM.VESSEL_EVENTS.FINISH_DISH, {});

      const case3Report = {
        input: {
          spillDropWorldPos: { x: 2.35, z: 1.55 },
          potOverloadIngredients: ['tomato', 'cheese', 'chili', 'marshmallow']
        },
        condition: '(distToSeat (3.65) > 1.48 && distToVessel (1.97) > 0.90) && (prepCount === 3 + ADD_INGREDIENT)',
        reachedStateId: res3Spill.ok ? res3Spill.value.reachedStateId : 'ERR',
        overloadStateId: res3Foam.ok ? res3Foam.value.reachedStateId : 'ERR',
        structuralChange: {
          seatStillWaitingUnserved: seatCase3.fsm.getState() === FSM.SEAT_STATES.WAITING_NORMAL,
          activeMessCountAfterFailures: state.activeMessCount,
          potVesselState: vessels[0].fsm.getState(),
          potFoamDomeVisible: potGroup.userData.foamLockGroup.visible,
          finishDishBlockedWhileLocked: !blockedFollowup.ok
        }
      };

      // Audit PBR map/bumpMap/roughnessMap on every MeshStandardMaterial
      const allMats = mats.getAllMaterials();
      const missingMaps = [];
      Object.keys(allMats).forEach(function (k) {
        const m = allMats[k];
        if (!m.map || !m.bumpMap || !m.roughnessMap) {
          missingMaps.push(k);
        }
      });

      // Restore clean playable Stage 1
      resetFullGame();

      const allPassed = Boolean(
        case1Report.reachedStateId === 'SERVE_SUCCESS_EARNEST' &&
        case2Report.reachedStateId === 'SERVE_SUCCESS_RUNAWAY' &&
        case3Report.reachedStateId === 'SERVE_FAIL_COUNTER_SPILL' &&
        case3Report.overloadStateId === 'VESSEL_FAIL_FOAM_OVERFLOW' &&
        case3Report.structuralChange.seatStillWaitingUnserved &&
        case3Report.structuralChange.finishDishBlockedWhileLocked &&
        Object.keys(RT.REACTION_TABLE).length >= 24 &&
        missingMaps.length === 0
      );

      return {
        passed: allPassed,
        reactionTableEntryCount: Object.keys(RT.REACTION_TABLE).length,
        combinationTableEntryCount: Object.keys(RT.COMBINATION_TO_DISH_TABLE).length,
        pbrMaterialCount: Object.keys(allMats).length,
        materialsMissingMaps: missingMaps,
        cases: [case1Report, case2Report, case3Report]
      };
    }

    root.__verifyInteractiveStates = verifyInteractiveStates;

    return {
      scene: scene,
      camera: camera,
      renderer: renderer,
      mats: mats,
      state: state,
      resetFullGame: resetFullGame,
      verifyInteractiveStates: verifyInteractiveStates,
      dispose: function () {
        if (animFrameId) cancelAnimationFrame(animFrameId);
      }
    };
  }

  window.addEventListener('load', function () {
    appInstance = initGame();
  });
})(typeof window !== 'undefined' ? window : globalThis);

/*
================================================================================
【完了条件1：全マテリアルと使用マップ（map／bumpMap／roughnessMap）の完全対応表】
全主要3Dオブジェクトのマテリアル（計 76 種）すべてに Canvas 2D プロシージャル生成の
material.map / material.bumpMap / material.roughnessMap を割り当て済み（単色主要マテリアル 0 件）。
================================================================================
| No | 素材名 (material.name)                            | 生成関数・解像度                        | map                  | bumpMap              | roughnessMap         | roughness | metalness |
|----|---------------------------------------------------|-----------------------------------------|----------------------|----------------------|----------------------|-----------|-----------|
| 01 | mat_ground_courtyard                              | generateGroundCourtyardMaps(1024x1024)  | mat_ground_courtyard.map (Canvas2D) | mat_ground_courtyard.bumpMap       | mat_ground_courtyard.roughnessMap  | 0.95      | 0.02      |
| 02 | mat_ground_royal_hall                             | generateGroundCourtyardMaps(1024x1024)  | mat_ground_royal_hall.map (Canvas2D) | mat_ground_royal_hall.bumpMap       | mat_ground_royal_hall.roughnessMap  | 0.65      | 0.08      |
| 03 | mat_wood_oak_counter                              | generateWoodGrainMaps(512x512)          | mat_wood_oak_counter.map (Canvas2D) | mat_wood_oak_counter.bumpMap       | mat_wood_oak_counter.roughnessMap  | 0.88      | 0.04      |
| 04 | mat_wood_pine_crate                               | generateWoodGrainMaps(512x512)          | mat_wood_pine_crate.map (Canvas2D) | mat_wood_pine_crate.bumpMap       | mat_wood_pine_crate.roughnessMap  | 0.92      | 0.02      |
| 05 | mat_wood_dark_timber                              | generateWoodGrainMaps(512x512)          | mat_wood_dark_timber.map (Canvas2D) | mat_wood_dark_timber.bumpMap       | mat_wood_dark_timber.roughnessMap  | 0.90      | 0.04      |
| 06 | mat_cork_board                                    | generateOrganicFeltFoodMaps(512x512)    | mat_cork_board.map (Canvas2D) | mat_cork_board.bumpMap       | mat_cork_board.roughnessMap  | 0.95      | 0.01      |
| 07 | mat_brick_terracotta                              | generateBrickMasonryMaps(512x512)       | mat_brick_terracotta.map (Canvas2D) | mat_brick_terracotta.bumpMap       | mat_brick_terracotta.roughnessMap  | 0.95      | 0.02      |
| 08 | mat_stone_castle_pillar                           | generateBrickMasonryMaps(512x512)       | mat_stone_castle_pillar.map (Canvas2D) | mat_stone_castle_pillar.bumpMap       | mat_stone_castle_pillar.roughnessMap  | 0.82      | 0.06      |
| 09 | mat_fabric_awning_stripe                          | generateWovenFabricMaps(512x512)        | mat_fabric_awning_stripe.map (Canvas2D) | mat_fabric_awning_stripe.bumpMap       | mat_fabric_awning_stripe.roughnessMap  | 0.95      | 0.01      |
| 10 | mat_fabric_royal_carpet                           | generateWovenFabricMaps(512x512)        | mat_fabric_royal_carpet.map (Canvas2D) | mat_fabric_royal_carpet.bumpMap       | mat_fabric_royal_carpet.roughnessMap  | 0.92      | 0.03      |
| 11 | mat_fabric_chef_linen                             | generateWovenFabricMaps(512x512)        | mat_fabric_chef_linen.map (Canvas2D) | mat_fabric_chef_linen.bumpMap       | mat_fabric_chef_linen.roughnessMap  | 0.90      | 0.01      |
| 12 | mat_sponge_foam                                   | generateWovenFabricMaps(512x512)        | mat_sponge_foam.map (Canvas2D) | mat_sponge_foam.bumpMap       | mat_sponge_foam.roughnessMap  | 0.96      | 0.01      |
| 13 | mat_metal_copper_pot                              | generateBrushedMetalMaps(512x512)       | mat_metal_copper_pot.map (Canvas2D) | mat_metal_copper_pot.bumpMap       | mat_metal_copper_pot.roughnessMap  | 0.85      | 0.82      |
| 14 | mat_metal_royal_gold                              | generateBrushedMetalMaps(512x512)       | mat_metal_royal_gold.map (Canvas2D) | mat_metal_royal_gold.bumpMap       | mat_metal_royal_gold.roughnessMap  | 0.78      | 0.88      |
| 15 | mat_metal_wrought_iron                            | generateBrushedMetalMaps(512x512)       | mat_metal_wrought_iron.map (Canvas2D) | mat_metal_wrought_iron.bumpMap       | mat_metal_wrought_iron.roughnessMap  | 0.88      | 0.74      |
| 16 | mat_ceramic_plate                                 | generateGlazedCeramicMaps(512x512)      | mat_ceramic_plate.map (Canvas2D) | mat_ceramic_plate.bumpMap       | mat_ceramic_plate.roughnessMap  | 0.72      | 0.08      |
| 17 | mat_ceramic_terracotta_vase                       | generateGlazedCeramicMaps(512x512)      | mat_ceramic_terracotta_vase.map (Canvas2D) | mat_ceramic_terracotta_vase.bumpMap       | mat_ceramic_terracotta_vase.roughnessMap  | 0.86      | 0.05      |
| 18 | mat_glass_jar                                     | generateGlazedCeramicMaps(512x512)      | mat_glass_jar.map (Canvas2D) | mat_glass_jar.bumpMap       | mat_glass_jar.roughnessMap  | 0.35      | 0.18      |
| 19 | mat_liquid_soup_red                               | generateLiquidWaterMaps(512x512)        | mat_liquid_soup_red.map (Canvas2D) | mat_liquid_soup_red.bumpMap       | mat_liquid_soup_red.roughnessMap  | 0.45      | 0.15      |
| 20 | mat_liquid_soup_gold                              | generateLiquidWaterMaps(512x512)        | mat_liquid_soup_gold.map (Canvas2D) | mat_liquid_soup_gold.bumpMap       | mat_liquid_soup_gold.roughnessMap  | 0.48      | 0.14      |
| 21 | mat_liquid_soup_prism                             | generateLiquidWaterMaps(512x512)        | mat_liquid_soup_prism.map (Canvas2D) | mat_liquid_soup_prism.bumpMap       | mat_liquid_soup_prism.roughnessMap  | 0.38      | 0.22      |
| 22 | mat_liquid_soap_bubble                            | generateLiquidWaterMaps(512x512)        | mat_liquid_soap_bubble.map (Canvas2D) | mat_liquid_soap_bubble.bumpMap       | mat_liquid_soap_bubble.roughnessMap  | 0.25      | 0.30      |
| 23 | mat_fur_bear                                      | generateOrganicFeltFoodMaps(512x512)    | mat_fur_bear.map (Canvas2D) | mat_fur_bear.bumpMap       | mat_fur_bear.roughnessMap  | 0.92      | 0.02      |
| 24 | mat_fur_bear_muzzle                               | generateOrganicFeltFoodMaps(512x512)    | mat_fur_bear_muzzle.map (Canvas2D) | mat_fur_bear_muzzle.bumpMap       | mat_fur_bear_muzzle.roughnessMap  | 0.92      | 0.02      |
| 25 | mat_fur_rabbit                                    | generateOrganicFeltFoodMaps(512x512)    | mat_fur_rabbit.map (Canvas2D) | mat_fur_rabbit.bumpMap       | mat_fur_rabbit.roughnessMap  | 0.92      | 0.02      |
| 26 | mat_fur_rabbit_ear                                | generateOrganicFeltFoodMaps(512x512)    | mat_fur_rabbit_ear.map (Canvas2D) | mat_fur_rabbit_ear.bumpMap       | mat_fur_rabbit_ear.roughnessMap  | 0.92      | 0.02      |
| 27 | mat_skin_frog                                     | generateOrganicFeltFoodMaps(512x512)    | mat_skin_frog.map (Canvas2D) | mat_skin_frog.bumpMap       | mat_skin_frog.roughnessMap  | 0.92      | 0.02      |
| 28 | mat_skin_frog_belly                               | generateOrganicFeltFoodMaps(512x512)    | mat_skin_frog_belly.map (Canvas2D) | mat_skin_frog_belly.bumpMap       | mat_skin_frog_belly.roughnessMap  | 0.92      | 0.02      |
| 29 | mat_skin_pig                                      | generateOrganicFeltFoodMaps(512x512)    | mat_skin_pig.map (Canvas2D) | mat_skin_pig.bumpMap       | mat_skin_pig.roughnessMap  | 0.92      | 0.02      |
| 30 | mat_feather_penguin                               | generateOrganicFeltFoodMaps(512x512)    | mat_feather_penguin.map (Canvas2D) | mat_feather_penguin.bumpMap       | mat_feather_penguin.roughnessMap  | 0.92      | 0.02      |
| 31 | mat_beak_orange                                   | generateOrganicFeltFoodMaps(512x512)    | mat_beak_orange.map (Canvas2D) | mat_beak_orange.bumpMap       | mat_beak_orange.roughnessMap  | 0.92      | 0.02      |
| 32 | mat_fur_lion_gold                                 | generateOrganicFeltFoodMaps(512x512)    | mat_fur_lion_gold.map (Canvas2D) | mat_fur_lion_gold.bumpMap       | mat_fur_lion_gold.roughnessMap  | 0.92      | 0.02      |
| 33 | mat_mane_lion_rich                                | generateOrganicFeltFoodMaps(512x512)    | mat_mane_lion_rich.map (Canvas2D) | mat_mane_lion_rich.bumpMap       | mat_mane_lion_rich.roughnessMap  | 0.92      | 0.02      |
| 34 | mat_eye_dark                                      | generateOrganicFeltFoodMaps(512x512)    | mat_eye_dark.map (Canvas2D) | mat_eye_dark.bumpMap       | mat_eye_dark.roughnessMap  | 0.92      | 0.02      |
| 35 | mat_food_tomato                                   | generateOrganicFeltFoodMaps(512x512)    | mat_food_tomato.map (Canvas2D) | mat_food_tomato.bumpMap       | mat_food_tomato.roughnessMap  | 0.92      | 0.02      |
| 36 | mat_food_cheese                                   | generateOrganicFeltFoodMaps(512x512)    | mat_food_cheese.map (Canvas2D) | mat_food_cheese.bumpMap       | mat_food_cheese.roughnessMap  | 0.92      | 0.02      |
| 37 | mat_food_strawberry                               | generateOrganicFeltFoodMaps(512x512)    | mat_food_strawberry.map (Canvas2D) | mat_food_strawberry.bumpMap       | mat_food_strawberry.roughnessMap  | 0.92      | 0.02      |
| 38 | mat_food_chili                                    | generateOrganicFeltFoodMaps(512x512)    | mat_food_chili.map (Canvas2D) | mat_food_chili.bumpMap       | mat_food_chili.roughnessMap  | 0.92      | 0.02      |
| 39 | mat_food_marshmallow                              | generateOrganicFeltFoodMaps(512x512)    | mat_food_marshmallow.map (Canvas2D) | mat_food_marshmallow.bumpMap       | mat_food_marshmallow.roughnessMap  | 0.92      | 0.02      |
| 40 | mat_food_pastry_crust                             | generateOrganicFeltFoodMaps(512x512)    | mat_food_pastry_crust.map (Canvas2D) | mat_food_pastry_crust.bumpMap       | mat_food_pastry_crust.roughnessMap  | 0.92      | 0.02      |
| 41 | mat_foliage_green                                 | generateOrganicFeltFoodMaps(512x512)    | mat_foliage_green.map (Canvas2D) | mat_foliage_green.bumpMap       | mat_foliage_green.roughnessMap  | 0.92      | 0.02      |
| 42 | mat_flower_red                                    | generateOrganicFeltFoodMaps(512x512)    | mat_flower_red.map (Canvas2D) | mat_flower_red.bumpMap       | mat_flower_red.roughnessMap  | 0.92      | 0.02      |
| 43 | mat_flower_yellow                                 | generateOrganicFeltFoodMaps(512x512)    | mat_flower_yellow.map (Canvas2D) | mat_flower_yellow.bumpMap       | mat_flower_yellow.roughnessMap  | 0.92      | 0.02      |
| 44 | mat_flower_pink                                   | generateOrganicFeltFoodMaps(512x512)    | mat_flower_pink.map (Canvas2D) | mat_flower_pink.bumpMap       | mat_flower_pink.roughnessMap  | 0.92      | 0.02      |
| 45 | mat_flower_blue                                   | generateOrganicFeltFoodMaps(512x512)    | mat_flower_blue.map (Canvas2D) | mat_flower_blue.bumpMap       | mat_flower_blue.roughnessMap  | 0.92      | 0.02      |
| 46 | mat_mess_flour_white                              | generateOrganicFeltFoodMaps(512x512)    | mat_mess_flour_white.map (Canvas2D) | mat_mess_flour_white.bumpMap       | mat_mess_flour_white.roughnessMap  | 0.92      | 0.02      |
| 47 | mat_hair_rainbow_afro                             | generateOrganicFeltFoodMaps(512x512)    | mat_hair_rainbow_afro.map (Canvas2D) | mat_hair_rainbow_afro.bumpMap       | mat_hair_rainbow_afro.roughnessMap  | 0.88      | 0.05      |
| 48 | mat_vfx_star_flame                                | generateLiquidWaterMaps(512x512)        | mat_vfx_star_flame.map (Canvas2D) | mat_vfx_star_flame.bumpMap       | mat_vfx_star_flame.roughnessMap  | 0.40      | 0.10      |
| 49 | mat_card_bear_slot                                | generateReactionCardCanvas(512x512)     | mat_card_bear_slot.map (Canvas2D) | mat_card_bear_slot.bumpMap       | mat_card_bear_slot.roughnessMap  | 0.85      | 0.05      |
| 50 | mat_card_bear_unlocked                            | generateReactionCardCanvas(512x512)     | mat_card_bear_unlocked.map (Canvas2D) | mat_card_bear_unlocked.bumpMap       | mat_card_bear_unlocked.roughnessMap  | 0.42      | 0.05      |
| 51 | mat_card_rabbit_slot                              | generateReactionCardCanvas(512x512)     | mat_card_rabbit_slot.map (Canvas2D) | mat_card_rabbit_slot.bumpMap       | mat_card_rabbit_slot.roughnessMap  | 0.85      | 0.05      |
| 52 | mat_card_rabbit_unlocked                          | generateReactionCardCanvas(512x512)     | mat_card_rabbit_unlocked.map (Canvas2D) | mat_card_rabbit_unlocked.bumpMap       | mat_card_rabbit_unlocked.roughnessMap  | 0.42      | 0.05      |
| 53 | mat_card_frog_slot                                | generateReactionCardCanvas(512x512)     | mat_card_frog_slot.map (Canvas2D) | mat_card_frog_slot.bumpMap       | mat_card_frog_slot.roughnessMap  | 0.85      | 0.05      |
| 54 | mat_card_frog_unlocked                            | generateReactionCardCanvas(512x512)     | mat_card_frog_unlocked.map (Canvas2D) | mat_card_frog_unlocked.bumpMap       | mat_card_frog_unlocked.roughnessMap  | 0.42      | 0.05      |
| 55 | mat_card_pig_slot                                 | generateReactionCardCanvas(512x512)     | mat_card_pig_slot.map (Canvas2D) | mat_card_pig_slot.bumpMap       | mat_card_pig_slot.roughnessMap  | 0.85      | 0.05      |
| 56 | mat_card_pig_unlocked                             | generateReactionCardCanvas(512x512)     | mat_card_pig_unlocked.map (Canvas2D) | mat_card_pig_unlocked.bumpMap       | mat_card_pig_unlocked.roughnessMap  | 0.42      | 0.05      |
| 57 | mat_card_penguin_slot                             | generateReactionCardCanvas(512x512)     | mat_card_penguin_slot.map (Canvas2D) | mat_card_penguin_slot.bumpMap       | mat_card_penguin_slot.roughnessMap  | 0.85      | 0.05      |
| 58 | mat_card_penguin_unlocked                         | generateReactionCardCanvas(512x512)     | mat_card_penguin_unlocked.map (Canvas2D) | mat_card_penguin_unlocked.bumpMap       | mat_card_penguin_unlocked.roughnessMap  | 0.42      | 0.05      |
| 59 | mat_card_lion_king_slot                           | generateReactionCardCanvas(512x512)     | mat_card_lion_king_slot.map (Canvas2D) | mat_card_lion_king_slot.bumpMap       | mat_card_lion_king_slot.roughnessMap  | 0.85      | 0.05      |
| 60 | mat_card_lion_king_unlocked                       | generateReactionCardCanvas(512x512)     | mat_card_lion_king_unlocked.map (Canvas2D) | mat_card_lion_king_unlocked.bumpMap       | mat_card_lion_king_unlocked.roughnessMap  | 0.42      | 0.05      |
| 61 | mat_order_bubble_plate_strawberry_std             | generateOrderBubbleCanvas(512x512)      | mat_order_bubble_plate_strawberry_std.map (Canvas2D) | mat_order_bubble_plate_strawberry_std.bumpMap       | mat_order_bubble_plate_strawberry_std.roughnessMap  | 0.55      | 0.04      |
| 62 | mat_order_bubble_plate_strawberry_bonus           | generateOrderBubbleCanvas(512x512)      | mat_order_bubble_plate_strawberry_bonus.map (Canvas2D) | mat_order_bubble_plate_strawberry_bonus.bumpMap       | mat_order_bubble_plate_strawberry_bonus.roughnessMap  | 0.55      | 0.04      |
| 63 | mat_order_bubble_pot_cheese_tomato_std            | generateOrderBubbleCanvas(512x512)      | mat_order_bubble_pot_cheese_tomato_std.map (Canvas2D) | mat_order_bubble_pot_cheese_tomato_std.bumpMap       | mat_order_bubble_pot_cheese_tomato_std.roughnessMap  | 0.55      | 0.04      |
| 64 | mat_order_bubble_pot_cheese_tomato_bonus          | generateOrderBubbleCanvas(512x512)      | mat_order_bubble_pot_cheese_tomato_bonus.map (Canvas2D) | mat_order_bubble_pot_cheese_tomato_bonus.bumpMap       | mat_order_bubble_pot_cheese_tomato_bonus.roughnessMap  | 0.55      | 0.04      |
| 65 | mat_order_bubble_pot_tomato_std                   | generateOrderBubbleCanvas(512x512)      | mat_order_bubble_pot_tomato_std.map (Canvas2D) | mat_order_bubble_pot_tomato_std.bumpMap       | mat_order_bubble_pot_tomato_std.roughnessMap  | 0.55      | 0.04      |
| 66 | mat_order_bubble_pot_tomato_bonus                 | generateOrderBubbleCanvas(512x512)      | mat_order_bubble_pot_tomato_bonus.map (Canvas2D) | mat_order_bubble_pot_tomato_bonus.bumpMap       | mat_order_bubble_pot_tomato_bonus.roughnessMap  | 0.55      | 0.04      |
| 67 | mat_order_bubble_plate_cheese_std                 | generateOrderBubbleCanvas(512x512)      | mat_order_bubble_plate_cheese_std.map (Canvas2D) | mat_order_bubble_plate_cheese_std.bumpMap       | mat_order_bubble_plate_cheese_std.roughnessMap  | 0.55      | 0.04      |
| 68 | mat_order_bubble_plate_cheese_bonus               | generateOrderBubbleCanvas(512x512)      | mat_order_bubble_plate_cheese_bonus.map (Canvas2D) | mat_order_bubble_plate_cheese_bonus.bumpMap       | mat_order_bubble_plate_cheese_bonus.roughnessMap  | 0.55      | 0.04      |
| 69 | mat_order_bubble_plate_cheese_strawberry_std      | generateOrderBubbleCanvas(512x512)      | mat_order_bubble_plate_cheese_strawberry_std.map (Canvas2D) | mat_order_bubble_plate_cheese_strawberry_std.bumpMap       | mat_order_bubble_plate_cheese_strawberry_std.roughnessMap  | 0.55      | 0.04      |
| 70 | mat_order_bubble_plate_cheese_strawberry_bonus    | generateOrderBubbleCanvas(512x512)      | mat_order_bubble_plate_cheese_strawberry_bonus.map (Canvas2D) | mat_order_bubble_plate_cheese_strawberry_bonus.bumpMap       | mat_order_bubble_plate_cheese_strawberry_bonus.roughnessMap  | 0.55      | 0.04      |
| 71 | mat_order_bubble_pot_strawberry_std               | generateOrderBubbleCanvas(512x512)      | mat_order_bubble_pot_strawberry_std.map (Canvas2D) | mat_order_bubble_pot_strawberry_std.bumpMap       | mat_order_bubble_pot_strawberry_std.roughnessMap  | 0.55      | 0.04      |
| 72 | mat_order_bubble_pot_strawberry_bonus             | generateOrderBubbleCanvas(512x512)      | mat_order_bubble_pot_strawberry_bonus.map (Canvas2D) | mat_order_bubble_pot_strawberry_bonus.bumpMap       | mat_order_bubble_pot_strawberry_bonus.roughnessMap  | 0.55      | 0.04      |
| 73 | mat_order_bubble_plate_cheese_tomato_std          | generateOrderBubbleCanvas(512x512)      | mat_order_bubble_plate_cheese_tomato_std.map (Canvas2D) | mat_order_bubble_plate_cheese_tomato_std.bumpMap       | mat_order_bubble_plate_cheese_tomato_std.roughnessMap  | 0.55      | 0.04      |
| 74 | mat_order_bubble_plate_cheese_tomato_bonus        | generateOrderBubbleCanvas(512x512)      | mat_order_bubble_plate_cheese_tomato_bonus.map (Canvas2D) | mat_order_bubble_plate_cheese_tomato_bonus.bumpMap       | mat_order_bubble_plate_cheese_tomato_bonus.roughnessMap  | 0.55      | 0.04      |
| 75 | mat_order_bubble_pot_cheese_std                   | generateOrderBubbleCanvas(512x512)      | mat_order_bubble_pot_cheese_std.map (Canvas2D) | mat_order_bubble_pot_cheese_std.bumpMap       | mat_order_bubble_pot_cheese_std.roughnessMap  | 0.55      | 0.04      |
| 76 | mat_order_bubble_pot_cheese_bonus                 | generateOrderBubbleCanvas(512x512)      | mat_order_bubble_pot_cheese_bonus.map (Canvas2D) | mat_order_bubble_pot_cheese_bonus.bumpMap       | mat_order_bubble_pot_cheese_bonus.roughnessMap  | 0.55      | 0.04      |
（※非ライティング特殊補助2種のみ MeshBasicMaterial：背景天球グラデーション `mat_fx_sky_gradient_dome` [Canvas2D map]、接地放射AO影 `mat_fx_contact_ao` [Canvas2D radial map]）

================================================================================
【完了条件2：インタラクティブ状態分岐3件および2段階以上の状態伝播ルール検証表】
（コンソールにて `window.__verifyInteractiveStates()` を呼び出すと実機アサーション検証が実行されます）
================================================================================
1. 具体的入力値1（注文一致の目標成立入力）：
   - 具体的入力値：`utensil = 'plate'`, `ingredients = ['strawberry']`, ドロップ3D座標 `dropWorldPos = { x: 0.0, z: -1.25 }`（第1段階・ウサギ客席中央）
   - 発火条件式：`distToSeat (0.00) <= 1.48 && outcome.isOrderMatch === true`
   - 到達状態ID：`SERVE_SUCCESS_EARNEST`（目標成立状態A）
   - 発生する構造変化：客席FSMが `WAITING_NORMAL` → `REACTING_EARNEST` へ遷移し、プランターの立体花メッシュが実体化（`flowerCount: 0 → 1`）、器が `EMPTY` へ戻って次客進行が可能になる。

2. 具体的入力値2（へんてこ組み合わせによる暴走成立入力）：
   - 具体的入力値：`utensil = 'plate'`, `ingredients = ['chili', 'rainbow_shroom']`, ドロップ3D座標 `dropWorldPos = { x: 0.0, z: -1.25 }`
   - 発火条件式：`distToSeat (0.00) <= 1.48 && outcome.isOrderMatch === false`
   - 到達状態ID：`SERVE_SUCCESS_RUNAWAY`（目標成立状態B）
   - 発生する構造変化：30通りの反応データ表 `REACTION_TABLE['rabbit:WACKY_PRISM']`（`RX_10_RABBIT_AURORA_RIBBON`）が索引され、ウサギに3D虹色アフロ＆プロペラ耳回転が適用、背面コルクボードに立体絵カードがピン留め（`pinnedCards: 0 → 1`）、台上にカラフルよごれメッシュが2箇所出現（`activeMessCount: 0 → 2`）。

3. 具体的入力値3（自動補正を行わない目標不成立・破綻入力）：
   - 具体的入力値：
     [3A 席外落下こぼれ] 完成料理のドロップ3D座標 `dropWorldPos = { x: 2.35, z: 1.55 }`（客席範囲1.48m外かつ器範囲0.90m外のカウンター端）
     [3B 4個目過負荷破綻] 鍋 `pot_0` に上限3個を超えて4個目の材料 `['tomato', 'cheese', 'chili', 'marshmallow']` を追加投入
   - 発火条件式：
     [3A] `distToSeat (3.65) > 1.48 && distToVessel (1.97) > 0.90`
     [3B] `vessel.state === 'PREP_3_MAX' && event === 'ADD_INGREDIENT'`
   - 到達状態ID：`SERVE_FAIL_COUNTER_SPILL` および `VESSEL_FAIL_FOAM_OVERFLOW`（`FOAM_OVERFLOW_LOCKED`）
   - 発生する構造変化：自動補正による客への配膳は一切行われず客席は `WAITING_NORMAL`（未配膳）のまま維持され、カウンター上の3Dよごれメッシュが増加。過負荷の鍋は巨大な3Dシャボン泡ドームメッシュ（`foamLockGroup.visible = true`）で物理ロックされ、泡タップまたはスポンジ清掃（`CLEAN_FOAM`）を行うまで `ADD_INGREDIENT` / `FINISH_DISH` がすべて `Err('ILLEGAL_TRANSITION')` として拒否される。

4. 2段階以上の状態伝播（連鎖）ルール（3系統）：
   - 連鎖A（絵カード → 木箱強化 → 超暴走）：暴走提供で要素A（絵カード数 `pinnedCards`）が3枚以上に変化 → 要素B（へんてこ食材木箱3基）が `CRATES_SUPERCHARGED`（黄金縁発光）へ遷移 → その材料の料理を食べた要素C（動物客）が `hyperReaction`（1.22倍巨大変形＆追加よごれ飛散）へ遷移。
   - 連鎖B（よごれ蓄積 → 鍋の虹色吹きこぼれ → 隣の皿へのスパイス飛び火）：暴走や落下こぼれで要素A（よごれ数 `activeMessCount`）が10箇所以上に到達 → 要素B（鍋）が `STOVE_RAINBOW_BOILOVER` へ遷移 → 隣接する要素C（盛り付け皿 `plate_0`/`plate_1`）に虹色スパイスリングが伝播（`boiloverInfused = true`）し、まじめ食材でも虹色暴走料理へ変質。
   - 連鎖C（常連の花 → 花アーチ満開 → 待機客の手拍子ボーナス）：注文一致で要素A（花数 `flowerCount`）が6輪以上に成長 → 要素B（プランター）が花アーチ＆芳香状態 `AMBIENCE_FLORAL_HARMONY` を発火 → 待機中の全要素C（動物客）が `WAITING_CLAPPING_BONUS`（手拍子＆吹き出し花飾り状態）へ遷移し、配膳時の花獲得数が2輪に倍増。
================================================================================
*/
