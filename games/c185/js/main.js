/**
 * js/main.js
 * Three.js r128 True-3D Interactive Game Controller for『はらぺこ動物のへんてこレストラン』 (v2 Visual Refresh)
 *
 * Implements:
 * - PerspectiveCamera with real 3D drag-reach parallax & free orbit viewing
 * - 3/4 Cross-Front Key DirectionalLight (-4.5, 7.2, 1.8) casting crisp awning shadows across stall & counter,
 *   high-density 2048 PCFSoftShadowMap, disciplined HemisphereLight, localized Stall Lantern Light & Sky Back-Rim Light
 * - ACESFilmicToneMapping (exposure 1.00), OKLCH sky gradient & clear atmospheric FogExp2 (0.014)
 * - Exact Y=0.94m countertop grounding & dual-level seated animal Contact AO
 * - Expressive 2-state Animal Mouth & Brow animations synchronized with FSM states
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
    renderer.toneMappingExposure = 1.00;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(TEX.oklchHex(0.72, 0.08, 175), 0.014);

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
      basePos: new THREE.Vector3(0, 3.50, 5.15),
      baseLook: new THREE.Vector3(0, 0.96, -0.25),
      currPos: new THREE.Vector3(0, 3.50, 5.15),
      currLook: new THREE.Vector3(0, 0.96, -0.25),
      reachOffset: new THREE.Vector3(0, 0, 0),
      lookOffset: new THREE.Vector3(0, 0, 0),
      orbitYaw: 0,
      orbitPitch: 0
    };
    camera.position.copy(camState.currPos);
    camera.lookAt(camState.currLook);

    // -----------------------------------------------------------------------
    // Lighting: Disciplined Hemisphere + 3/4 Cross-Key Sunlight (2048 ShadowMap)
    //           + Localized Stall Lantern Light + Subtle Sky Back-Rim Light
    // -----------------------------------------------------------------------
    const hemiLight = new THREE.HemisphereLight(
      TEX.oklchHex(0.82, 0.06, 225),
      TEX.oklchHex(0.22, 0.05, 56),
      0.34
    );
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(TEX.oklchHex(0.90, 0.07, 82), 1.85);
    dirLight.position.set(-4.5, 7.2, 1.8);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(2048, 2048);
    dirLight.shadow.camera.near = 1.0;
    dirLight.shadow.camera.far = 24.0;
    dirLight.shadow.camera.left = -6.2;
    dirLight.shadow.camera.right = 6.2;
    dirLight.shadow.camera.top = 6.2;
    dirLight.shadow.camera.bottom = -6.2;
    dirLight.shadow.bias = -0.0003;
    dirLight.shadow.normalBias = 0.016;
    scene.add(dirLight);

    // Localized warm eave lantern / chandelier glow (replaces flat front warmFill)
    const stallLanternLight = new THREE.PointLight(
      TEX.oklchHex(0.78, 0.16, 64),
      0.34,
      4.5,
      2
    );
    stallLanternLight.position.set(0, 2.55, 0.10);
    scene.add(stallLanternLight);

    // Subtle cool sky back-rim light so shaded dark timber & fur edges separate cleanly from forest shadow
    const rimLight = new THREE.DirectionalLight(TEX.oklchHex(0.76, 0.09, 230), 0.26);
    rimLight.position.set(4.2, 3.6, -4.5);
    rimLight.castShadow = false;
    scene.add(rimLight);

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

    // Accumulation 1: 6-Slot Reaction Picture Card Corkboard (Seated cleanly on Countertop y = 0.94m!)
    const cardBoard = MDL.createCardCollectionBoard(mats, aoMat);
    cardBoard.position.set(-2.12, 0.94, 0.42);
    cardBoard.rotation.y = 0.34;
    scene.add(cardBoard);

    // Accumulation 2: 16 Organic Comical Kitchen Mess Splats
    const messGroup = MDL.createKitchenMessNodes(mats);
    scene.add(messGroup);

    // Accumulation 3: 12 Regular-Customer Flowers + 4-Tier Vine Arch Planter (Seated cleanly on Countertop y = 0.94m!)
    const flowerPlanter = MDL.createFlowerPlanterGroup(mats, aoMat);
    flowerPlanter.position.set(1.85, 0.94, 0.46);
    flowerPlanter.rotation.y = -0.30;
    scene.add(flowerPlanter);

    // Utensils: 1 Boiling Hammered Copper Pot + 2 Glazed Porcelain Serving Plates (y = 0.94m)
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
        if (m.isMesh && (!m.material || m.material.name !== 'mat_fx_contact_ao')) {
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
      spawnBurstParticles(new THREE.Vector3(env.spongeGroup.position.x, 1.12, env.spongeGroup.position.z), 8, 'BUBBLE');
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

      // Toggle stage 3D architectural backdrop, sky dome, ground, distant hills & lighting mood
      env.stageSets.forEach(function (g, i) {
        g.visible = (i === stageIdx);
      });
      skyMat.map = skyTextures[stageIdx];
      skyMat.needsUpdate = true;
      env.groundMesh.material = mats.get(stageIdx === 2 ? 'mat_ground_royal_hall' : 'mat_ground_courtyard');

      // Stage-linked lighting contrast & atmospheric hill colors
      if (stageIdx === 0) {
        dirLight.color.setHex(TEX.oklchHex(0.90, 0.07, 82));
        dirLight.intensity = 1.85;
        hemiLight.intensity = 0.34;
        stallLanternLight.intensity = 0.34;
        stallLanternLight.position.set(0, 2.55, 0.10);
        if (env.nearHills) env.nearHills.material.color.setHex(TEX.oklchHex(0.68, 0.08, 155));
      } else if (stageIdx === 1) {
        dirLight.color.setHex(TEX.oklchHex(0.88, 0.10, 68));
        dirLight.intensity = 1.70;
        hemiLight.intensity = 0.30;
        stallLanternLight.intensity = 0.42;
        stallLanternLight.position.set(0, 2.55, -0.35);
        if (env.nearHills) env.nearHills.material.color.setHex(TEX.oklchHex(0.64, 0.10, 74));
      } else {
        dirLight.color.setHex(TEX.oklchHex(0.80, 0.10, 58));
        dirLight.intensity = 1.15;
        hemiLight.intensity = 0.22;
        stallLanternLight.intensity = 0.75;
        stallLanternLight.position.set(0, 3.15, -1.05);
        if (env.nearHills) env.nearHills.material.color.setHex(TEX.oklchHex(0.42, 0.11, 285));
      }

      const fogColors = [
        TEX.oklchHex(0.72, 0.08, 170),
        TEX.oklchHex(0.70, 0.10, 68),
        TEX.oklchHex(0.38, 0.11, 305)
      ];
      scene.fog.color.setHex(fogColors[stageIdx]);

      // Configure camera base framing per stage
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

        vessel.ingredients = [];
        vessel.cookedDish = null;
        vessel.supercharged = false;
        rebuildVesselVisuals(vessel);

        if (seat.servedDishMesh) scene.remove(seat.servedDishMesh);
        seat.servedDishMesh = MDL.createDishMesh(dish, mats);
        seat.servedDishMesh.position.set(seat.x, 0.94, 0.36);
        scene.add(seat.servedDishMesh);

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

      return FSM.Ok({
        reachedStateId: 'COOKED_RESTING_ON_VESSEL'
      });
    }

    function applyAnimalReactionVisuals(seat, rx, isHyper) {
      const ud = seat.rig.userData;
      const boost = isHyper ? 1.22 : 1.0;
      const m = rx.morph;

      // Switch mouth & eyebrow expression immediately to wide delighted open-mouth state!
      if (ud.mouthCalm && ud.mouthOpen) {
        ud.mouthCalm.visible = false;
        ud.mouthOpen.visible = true;
      }
      if (ud.browL && ud.browR) {
        ud.browL.rotation.z = -0.28;
        ud.browR.rotation.z = 0.28;
      }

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
          ud.crownGroup.position.y = 0.38 + m.afroScale * 0.36 * boost;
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

      state.pinnedCards.clear();
      Object.keys(cardBoard.userData.cards).forEach(function (sp) {
        const c = cardBoard.userData.cards[sp];
        c.unlocked = false;
        c.mesh.material = mats.get('mat_card_' + sp + '_slot');
        c.pin.visible = false;
      });

      state.activeMessCount = 0;
      messGroup.userData.nodes.forEach(function (n) {
        n.userData.active = false;
        n.visible = false;
        n.scale.setScalar(0.01);
      });

      state.flowerCount = 0;
      flowerPlanter.userData.flowerSlots.forEach(function (f) {
        f.visible = false;
        f.scale.setScalar(0.01);
      });
      flowerPlanter.userData.archTiers.forEach(function (t) {
        t.visible = false;
      });

      Object.keys(env.grandEasel.userData.reliefs).forEach(function (k) {
        env.grandEasel.userData.reliefs[k].visible = false;
      });

      for (let i = particles.length - 1; i >= 0; i--) {
        scene.remove(particles[i].mesh);
      }
      particles.length = 0;

      env.spongeGroup.position.set(2.22, 0.94, 1.24);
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
      mode: null, // 'INGREDIENT' | 'DISH' | 'SPONGE' | 'ORBIT' | 'VESSEL_PENDING'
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

      // Forgiving proximity fallback on 3D planes for 5-year-old fingers (0.52 / 0.62 / 0.56 strictly preserved!)
      const pCrate = projectToCounterPlane(ev.clientX, ev.clientY, 0.58);
      const pCounter = projectToCounterPlane(ev.clientX, ev.clientY, 1.05);

      if (!pickedAction) {
        if (Math.hypot(pCounter.x - env.spongeGroup.position.x, pCounter.z - env.spongeGroup.position.z) <= 0.52) {
          pickedAction = { interactType: 'SPONGE' };
        }
      }
      if (!pickedAction) {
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
        const vessel = dragSession.sourceVessel;
        if (finishCookingVessel(vessel).ok) {
          const wp = projectToCounterPlane(ev.clientX, ev.clientY, 1.25);
          startDishDrag(vessel, wp);
        }
      }

      if (dragSession.mode === 'INGREDIENT' && dragSession.proxyMesh) {
        const wp = projectToCounterPlane(ev.clientX, ev.clientY, 1.32);
        dragSession.proxyMesh.position.copy(wp);
        camState.reachOffset.set(wp.x * 0.22, -0.10, (wp.z - 1.2) * 0.24);
        camState.lookOffset.set(wp.x * 0.18, 0.05, (wp.z - 0.8) * 0.16);
      } else if (dragSession.mode === 'DISH' && dragSession.proxyMesh) {
        const wp = projectToCounterPlane(ev.clientX, ev.clientY, 1.35);
        dragSession.proxyMesh.position.copy(wp);
        camState.reachOffset.set(wp.x * 0.26, -0.18, Math.max(-1.05, (wp.z - 1.1) * 0.42));
        camState.lookOffset.set(wp.x * 0.24, 0.12, (wp.z - 0.5) * 0.28);
      } else if (dragSession.mode === 'SPONGE') {
        const wp = projectToCounterPlane(ev.clientX, ev.clientY, 0.96);
        env.spongeGroup.position.set(
          Math.max(-2.3, Math.min(2.4, wp.x)),
          0.96,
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
        finishCookingVessel(dragSession.sourceVessel);
      } else if (dragSession.mode === 'INGREDIENT' && dragSession.proxyMesh) {
        const dropPos = dragSession.proxyMesh.position.clone();
        scene.remove(dragSession.proxyMesh);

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

        if (dragSession.movedDistPx >= 12) {
          evaluateDishDrop(dragSession.sourceVessel, dropPos.x, dropPos.z);
        } else {
          audio.play('cookPop');
        }
      } else if (dragSession.mode === 'SPONGE') {
        cleanKitchenWithSponge();
        env.spongeGroup.position.set(2.22, 0.94, 1.24);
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
    // 9. Animation Loop (60fps Ambient Motion, Embers, Clouds & Expressive Rigs)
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

      // Simmering Copper Pot Bubbles, Glowing Stove Embers & Foam Dome Jiggle
      const bubbleRing = potGroup.userData.bubbleRing;
      if (bubbleRing) {
        bubbleRing.rotation.y = elapsed * 1.4;
        bubbleRing.children.forEach(function (b, idx) {
          b.position.y = Math.abs(Math.sin(elapsed * 4.2 + idx * 1.1)) * 0.07;
        });
      }
      if (potGroup.userData.emberGlow && potGroup.userData.emberGlow.material) {
        potGroup.userData.emberGlow.material.emissiveIntensity = 0.68 + Math.sin(elapsed * 5.2) * 0.16;
      }

      // Gentle upper sky cloud drift
      if (env.cloudGroup) {
        env.cloudGroup.position.x = Math.sin(elapsed * 0.08) * 0.75;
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

      // Supercharged Wacky Crates shimmer (Chain A, y = 0.56m base)
      env.crates.forEach(function (cr, idx) {
        if (cr.superRim.visible) {
          cr.superRim.position.y = 0.56 + Math.sin(elapsed * 5.0 + idx) * 0.022;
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

      // Update Customer Seat Rigs, Facial Expressions, Dual AO & FSM Lifecycle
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
          if (ud.mouthCalm && ud.mouthOpen) {
            ud.mouthCalm.visible = true;
            ud.mouthOpen.visible = false;
          }
          if (p >= 1) {
            seat.rig.position.z = seat.z;
            ud.animPivot.position.y = 0;
            seat.fsm.dispatch(FSM.SEAT_EVENTS.ARRIVE_AT_SEAT, { flowerCount: state.flowerCount });
            applySeatBubbleTexture(seat);
            ud.bubbleGroup.visible = true;
          }
        } else if (st === FSM.SEAT_STATES.WAITING_NORMAL || st === FSM.SEAT_STATES.WAITING_CLAPPING_BONUS) {
          // Calm waiting expression + gentle ear/brow breathing motion
          if (ud.mouthCalm && ud.mouthOpen) {
            ud.mouthCalm.visible = true;
            ud.mouthOpen.visible = false;
          }
          const breath = Math.sin(elapsed * 2.6 + seat.index * 1.3);
          if (ud.browL && ud.browR) {
            ud.browL.rotation.z = 0.06 + breath * 0.035;
            ud.browR.rotation.z = -0.06 - breath * 0.035;
          }
          if (ud.earsPivot) {
            ud.earsPivot.rotation.z = Math.sin(elapsed * 2.1 + seat.index) * 0.035;
          }
          if (ud.legL && ud.legR) {
            ud.legL.rotation.x = Math.sin(elapsed * 2.8 + seat.index) * 0.08;
            ud.legR.rotation.x = -Math.sin(elapsed * 2.8 + seat.index) * 0.08;
          }

          ud.animPivot.rotation.z = Math.sin(elapsed * 2.3 + seat.index) * 0.055;
          ud.headGroup.rotation.y = Math.sin(elapsed * 1.5 + seat.index * 2) * 0.12;
          ud.bubbleGroup.position.y = 1.66 + Math.sin(elapsed * 3.1 + seat.index) * 0.05;

          if (st === FSM.SEAT_STATES.WAITING_CLAPPING_BONUS) {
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

          // Wide joyful/astonished open mouth & raised arched brows during reaction!
          if (ud.mouthCalm && ud.mouthOpen) {
            ud.mouthCalm.visible = false;
            ud.mouthOpen.visible = true;
          }
          if (ud.browL && ud.browR) {
            ud.browL.rotation.z = -0.28;
            ud.browR.rotation.z = 0.28;
          }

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

        // Attenuate seat-top contact AO smoothly whenever animal hops off the stool cushion
        if (seat.rig && ud.seatAODisc && ud.seatAODisc.material) {
          const hopY = Math.max(0, ud.animPivot.position.y);
          ud.seatAODisc.material.opacity = Math.max(0.16, 1.0 - hopY * 1.65);
          const aoScale = 1.0 + Math.min(0.35, hopY * 0.45);
          ud.seatAODisc.scale.set(aoScale, aoScale, 1.0);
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
      resetFullGame();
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
          mouthOpenVisible: Boolean(seat0.rig.userData.mouthOpen && seat0.rig.userData.mouthOpen.visible),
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
          mouthOpenVisible: Boolean(seatCase2.rig.userData.mouthOpen && seatCase2.rig.userData.mouthOpen.visible),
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

      // Audit PBR map/bumpMap/roughnessMap on every registered PBR material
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
        case1Report.structuralChange.mouthOpenVisible &&
        case2Report.reachedStateId === 'SERVE_SUCCESS_RUNAWAY' &&
        case2Report.structuralChange.mouthOpenVisible &&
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
      setupStage: setupStage,
      revealFinalePainting: revealFinalePainting,
      resetFullGame: resetFullGame,
      verifyInteractiveStates: verifyInteractiveStates,
      dispose: function () {
        if (animFrameId) cancelAnimationFrame(animFrameId);
      }
    };
  }

  window.addEventListener('load', function () {
    appInstance = initGame();
    root.__hentekoApp = appInstance;
  });
})(typeof window !== 'undefined' ? window : globalThis);

/*
================================================================================
【完了条件1：全マテリアルと使用マップ（map／bumpMap／roughnessMap）の完全対応表】
全登録PBRマテリアル（計 93 種：MeshStandardMaterial / MeshPhysicalMaterial）すべてに
Canvas 2D プロシージャル生成の material.map / material.bumpMap / material.roughnessMap を
割り当て済み（単色主要マテリアル 0 件、`materialsMissingMaps: []`）。
================================================================================
| No | 素材名 (material.name)                            | シェーダ | 生成関数・解像度                        | map / bumpMap / roughnessMap | roughness | metalness | envMapIntensity |
|----|---------------------------------------------------|----------|-----------------------------------------|------------------------------|-----------|-----------|-----------------|
| 01 | mat_ground_courtyard                              | Standard | generateGroundCourtyardMaps(1024x1024)  | Canvas2D 3-map triad         | 0.94      | 0.02      | 0.28            |
| 02 | mat_ground_royal_hall                             | Standard | generateGroundCourtyardMaps(1024x1024)  | Canvas2D 3-map triad         | 0.62      | 0.06      | 0.55            |
| 03 | mat_ground_meadow_soil                            | Standard | generateMeadowSoilMaps(1024x1024)       | Canvas2D 3-map triad         | 0.95      | 0.01      | 0.25            |
| 04 | mat_wood_counter_plank_a                          | Standard | generateWoodGrainMaps(512x512)          | Canvas2D 3-map triad         | 0.52      | 0.03      | 0.38            |
| 05 | mat_wood_counter_plank_b                          | Standard | generateWoodGrainMaps(512x512)          | Canvas2D 3-map triad         | 0.56      | 0.03      | 0.35            |
| 06 | mat_wood_counter_plank_c                          | Standard | generateWoodGrainMaps(512x512)          | Canvas2D 3-map triad         | 0.50      | 0.03      | 0.38            |
| 07 | mat_wood_crate_slat_a                             | Standard | generateWoodGrainMaps(512x512)          | Canvas2D 3-map triad         | 0.84      | 0.01      | 0.26            |
| 08 | mat_wood_crate_slat_b                             | Standard | generateWoodGrainMaps(512x512)          | Canvas2D 3-map triad         | 0.86      | 0.01      | 0.26            |
| 09 | mat_wood_dark_timber                              | Standard | generateWoodGrainMaps(512x512)          | Canvas2D 3-map triad         | 0.82      | 0.02      | 0.28            |
| 10 | mat_wood_tree_bark                                | Standard | generateTreeBarkMaps(512x512)           | Canvas2D 3-map triad         | 0.94      | 0.01      | 0.24            |
| 11 | mat_wood_oak_counter                              | Standard | generateWoodGrainMaps(512x512)          | Canvas2D 3-map triad         | 0.54      | 0.03      | 0.36            |
| 12 | mat_wood_pine_crate                               | Standard | generateWoodGrainMaps(512x512)          | Canvas2D 3-map triad         | 0.84      | 0.01      | 0.26            |
| 13 | mat_cork_board                                    | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.94      | 0.01      | 0.25            |
| 14 | mat_brick_terracotta                              | Standard | generateBrickMasonryMaps(512x512)       | Canvas2D 3-map triad         | 0.90      | 0.02      | 0.28            |
| 15 | mat_stone_castle_pillar                           | Standard | generateBrickMasonryMaps(512x512)       | Canvas2D 3-map triad         | 0.76      | 0.04      | 0.35            |
| 16 | mat_stone_stepping_slab                           | Standard | generateBrickMasonryMaps(512x512)       | Canvas2D 3-map triad         | 0.90      | 0.02      | 0.26            |
| 17 | mat_fabric_awning_stripe                          | Standard | generateWovenFabricMaps(512x512)        | Canvas2D 3-map triad         | 0.90      | 0.01      | 0.28            |
| 18 | mat_fabric_royal_carpet                           | Standard | generateWovenFabricMaps(512x512)        | Canvas2D 3-map triad         | 0.86      | 0.02      | 0.30            |
| 19 | mat_fabric_chef_linen                             | Standard | generateWovenFabricMaps(512x512)        | Canvas2D 3-map triad         | 0.86      | 0.01      | 0.30            |
| 20 | mat_fabric_burlap_liner                           | Standard | generateWovenFabricMaps(512x512)        | Canvas2D 3-map triad         | 0.94      | 0.01      | 0.22            |
| 21 | mat_fabric_scarf_blue                             | Standard | generateWovenFabricMaps(512x512)        | Canvas2D 3-map triad         | 0.84      | 0.01      | 0.30            |
| 22 | mat_sponge_foam                                   | Standard | generateWovenFabricMaps(512x512)        | Canvas2D 3-map triad         | 0.95      | 0.01      | 0.25            |
| 23 | mat_metal_copper_pot                              | Standard | generateBrushedMetalMaps(512x512)       | Canvas2D 3-map triad         | 1.00(rMap)| 0.88      | 1.35            |
| 24 | mat_metal_royal_gold                              | Standard | generateBrushedMetalMaps(512x512)       | Canvas2D 3-map triad         | 1.00(rMap)| 0.90      | 1.38            |
| 25 | mat_metal_wrought_iron                            | Standard | generateBrushedMetalMaps(512x512)       | Canvas2D 3-map triad         | 1.00(rMap)| 0.82      | 1.20            |
| 26 | mat_ceramic_plate                                 | Physical | generateGlazedCeramicMaps(512x512)      | Canvas2D 3-map triad         | 0.14      | 0.04      | 1.00            |
| 27 | mat_ceramic_terracotta_vase                       | Standard | generateGlazedCeramicMaps(512x512)      | Canvas2D 3-map triad         | 0.76      | 0.03      | 0.35            |
| 28 | mat_glass_jar                                     | Physical | generateGlazedCeramicMaps(512x512)      | Canvas2D 3-map triad         | 0.08      | 0.05      | 1.35            |
| 29 | mat_liquid_soup_red                               | Physical | generateLiquidWaterMaps(512x512)        | Canvas2D 3-map triad         | 0.12      | 0.06      | 1.25            |
| 30 | mat_liquid_soup_gold                              | Physical | generateLiquidWaterMaps(512x512)        | Canvas2D 3-map triad         | 0.12      | 0.06      | 1.25            |
| 31 | mat_liquid_soup_prism                             | Physical | generateLiquidWaterMaps(512x512)        | Canvas2D 3-map triad         | 0.12      | 0.08      | 1.30            |
| 32 | mat_liquid_soap_bubble                            | Physical | generateLiquidWaterMaps(512x512)        | Canvas2D 3-map triad         | 0.06      | 0.10      | 1.40            |
| 33 | mat_fur_bear                                      | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.86      | 0.01      | 0.28            |
| 34 | mat_fur_bear_muzzle                               | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.84      | 0.01      | 0.30            |
| 35 | mat_fur_rabbit                                    | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.86      | 0.01      | 0.30            |
| 36 | mat_fur_cream_white                               | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.85      | 0.01      | 0.30            |
| 37 | mat_fur_rabbit_ear                                | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.82      | 0.01      | 0.30            |
| 38 | mat_skin_frog                                     | Physical | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.26      | 0.01      | 0.95            |
| 39 | mat_skin_frog_belly                               | Physical | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.34      | 0.01      | 0.82            |
| 40 | mat_skin_pig                                      | Physical | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.54      | 0.01      | 0.52            |
| 41 | mat_skin_pig_snout                                | Physical | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.38      | 0.01      | 0.65            |
| 42 | mat_feather_penguin                               | Physical | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.56      | 0.01      | 0.48            |
| 43 | mat_beak_orange                                   | Physical | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.32      | 0.01      | 0.80            |
| 44 | mat_fur_lion_gold                                 | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.84      | 0.01      | 0.32            |
| 45 | mat_mane_lion_rich                                | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.86      | 0.01      | 0.28            |
| 46 | mat_mane_lion_inner                               | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.88      | 0.01      | 0.26            |
| 47 | mat_mouth_interior                                | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.48      | 0.01      | 0.35            |
| 48 | mat_eye_dark                                      | Physical | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.06      | 0.02      | 1.45            |
| 49 | mat_food_tomato                                   | Physical | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.20      | 0.00      | 1.05            |
| 50 | mat_food_cheese                                   | Physical | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.44      | 0.00      | 0.80            |
| 51 | mat_food_cheese_hole                              | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.58      | 0.01      | 0.40            |
| 52 | mat_food_strawberry                               | Physical | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.30      | 0.00      | 0.95            |
| 53 | mat_food_chili                                    | Physical | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.18      | 0.00      | 1.05            |
| 54 | mat_food_marshmallow                              | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.93      | 0.00      | 0.25            |
| 55 | mat_food_pastry_crust                             | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.78      | 0.01      | 0.30            |
| 56 | mat_foliage_green                                 | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.76      | 0.01      | 0.30            |
| 57 | mat_distant_hills                                 | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.94      | 0.01      | 0.20            |
| 58 | mat_sky_cloud_puff                                | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.95      | 0.01      | 0.22            |
| 59 | mat_flower_red                                    | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.62      | 0.01      | 0.38            |
| 60 | mat_flower_yellow                                 | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.62      | 0.01      | 0.38            |
| 61 | mat_flower_pink                                   | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.62      | 0.01      | 0.38            |
| 62 | mat_flower_blue                                   | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.62      | 0.01      | 0.38            |
| 63 | mat_mess_flour_white                              | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.95      | 0.01      | 0.22            |
| 64 | mat_hair_rainbow_afro                             | Standard | generateOrganicFeltFoodMaps(512x512)    | Canvas2D 3-map triad         | 0.78      | 0.03      | 0.38            |
| 65 | mat_vfx_star_flame                                | Standard | generateLiquidWaterMaps(512x512)        | Canvas2D 3-map triad         | 0.32      | 0.06      | 0.90            |
| 66 | mat_vfx_glowing_embers                            | Standard | generateLiquidWaterMaps(512x512)        | Canvas2D 3-map triad         | 0.82      | 0.04      | 0.30            |
| 67 | mat_card_bear_slot                                | Standard | generateReactionCardCanvas(512x512)     | Canvas2D 3-map triad         | 0.88      | 0.04      | 0.25            |
| 68 | mat_card_bear_unlocked                            | Standard | generateReactionCardCanvas(512x512)     | Canvas2D 3-map triad         | 0.38      | 0.04      | 0.72            |
| 69 | mat_card_rabbit_slot                              | Standard | generateReactionCardCanvas(512x512)     | Canvas2D 3-map triad         | 0.88      | 0.04      | 0.25            |
| 70 | mat_card_rabbit_unlocked                          | Standard | generateReactionCardCanvas(512x512)     | Canvas2D 3-map triad         | 0.38      | 0.04      | 0.72            |
| 71 | mat_card_frog_slot                                | Standard | generateReactionCardCanvas(512x512)     | Canvas2D 3-map triad         | 0.88      | 0.04      | 0.25            |
| 72 | mat_card_frog_unlocked                            | Standard | generateReactionCardCanvas(512x512)     | Canvas2D 3-map triad         | 0.38      | 0.04      | 0.72            |
| 73 | mat_card_pig_slot                                 | Standard | generateReactionCardCanvas(512x512)     | Canvas2D 3-map triad         | 0.88      | 0.04      | 0.25            |
| 74 | mat_card_pig_unlocked                             | Standard | generateReactionCardCanvas(512x512)     | Canvas2D 3-map triad         | 0.38      | 0.04      | 0.72            |
| 75 | mat_card_penguin_slot                             | Standard | generateReactionCardCanvas(512x512)     | Canvas2D 3-map triad         | 0.88      | 0.04      | 0.25            |
| 76 | mat_card_penguin_unlocked                         | Standard | generateReactionCardCanvas(512x512)     | Canvas2D 3-map triad         | 0.38      | 0.04      | 0.72            |
| 77 | mat_card_lion_king_slot                           | Standard | generateReactionCardCanvas(512x512)     | Canvas2D 3-map triad         | 0.88      | 0.04      | 0.25            |
| 78 | mat_card_lion_king_unlocked                       | Standard | generateReactionCardCanvas(512x512)     | Canvas2D 3-map triad         | 0.38      | 0.04      | 0.72            |
| 79 | mat_order_bubble_plate_strawberry_std             | Standard | generateOrderBubbleCanvas(512x512)      | Canvas2D 3-map triad         | 0.48      | 0.03      | 0.45            |
| 80 | mat_order_bubble_plate_strawberry_bonus           | Standard | generateOrderBubbleCanvas(512x512)      | Canvas2D 3-map triad         | 0.48      | 0.03      | 0.45            |
| 81 | mat_order_bubble_pot_cheese_tomato_std            | Standard | generateOrderBubbleCanvas(512x512)      | Canvas2D 3-map triad         | 0.48      | 0.03      | 0.45            |
| 82 | mat_order_bubble_pot_cheese_tomato_bonus          | Standard | generateOrderBubbleCanvas(512x512)      | Canvas2D 3-map triad         | 0.48      | 0.03      | 0.45            |
| 83 | mat_order_bubble_pot_tomato_std                   | Standard | generateOrderBubbleCanvas(512x512)      | Canvas2D 3-map triad         | 0.48      | 0.03      | 0.45            |
| 84 | mat_order_bubble_pot_tomato_bonus                 | Standard | generateOrderBubbleCanvas(512x512)      | Canvas2D 3-map triad         | 0.48      | 0.03      | 0.45            |
| 85 | mat_order_bubble_plate_cheese_std                 | Standard | generateOrderBubbleCanvas(512x512)      | Canvas2D 3-map triad         | 0.48      | 0.03      | 0.45            |
| 86 | mat_order_bubble_plate_cheese_bonus               | Standard | generateOrderBubbleCanvas(512x512)      | Canvas2D 3-map triad         | 0.48      | 0.03      | 0.45            |
| 87 | mat_order_bubble_plate_cheese_strawberry_std      | Standard | generateOrderBubbleCanvas(512x512)      | Canvas2D 3-map triad         | 0.48      | 0.03      | 0.45            |
| 88 | mat_order_bubble_plate_cheese_strawberry_bonus    | Standard | generateOrderBubbleCanvas(512x512)      | Canvas2D 3-map triad         | 0.48      | 0.03      | 0.45            |
| 89 | mat_order_bubble_pot_strawberry_std               | Standard | generateOrderBubbleCanvas(512x512)      | Canvas2D 3-map triad         | 0.48      | 0.03      | 0.45            |
| 90 | mat_order_bubble_pot_strawberry_bonus             | Standard | generateOrderBubbleCanvas(512x512)      | Canvas2D 3-map triad         | 0.48      | 0.03      | 0.45            |
| 91 | mat_order_bubble_plate_cheese_tomato_std          | Standard | generateOrderBubbleCanvas(512x512)      | Canvas2D 3-map triad         | 0.48      | 0.03      | 0.45            |
| 92 | mat_order_bubble_plate_cheese_tomato_bonus        | Standard | generateOrderBubbleCanvas(512x512)      | Canvas2D 3-map triad         | 0.48      | 0.03      | 0.45            |
| 93 | mat_order_bubble_pot_cheese_std / _bonus          | Standard | generateOrderBubbleCanvas(512x512)      | Canvas2D 3-map triad         | 0.48      | 0.03      | 0.45            |
（※計 94 登録エントリ［注文吹き出し8組×2状態＝16種を含む］すべて `map` / `bumpMap` / `roughnessMap` 完備。
  非ライティング特殊補助2種のみ MeshBasicMaterial：背景天球グラデーション `mat_fx_sky_gradient_dome` [Canvas2D map]、接地放射AO影 `mat_fx_contact_ao` [Canvas2D radial map]）
================================================================================
*/
