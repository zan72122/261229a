/* global THREE, CaveTextures, FireflySimulation, CaveAudio, CaveWorld */
/**
 * js/main.js
 * Core True-3D Engine, Interactive State Machine, Cross-Entity Propagation & Verification Suite
 */
(function (global) {
  'use strict';

  // Exact 6-tier lantern brightness & light radius progression from 核の指示文 (max 36 fireflies)
  const LANTERN_TIERS = [
    { minFireflies: 2,  radius: 1.8, lightDist: 9.2,  intensity: 6.2 },
    { minFireflies: 8,  radius: 2.8, lightDist: 12.5, intensity: 7.8 },
    { minFireflies: 16, radius: 4.0, lightDist: 16.0, intensity: 9.5 },
    { minFireflies: 24, radius: 5.4, lightDist: 19.8, intensity: 11.2 },
    { minFireflies: 30, radius: 6.8, lightDist: 23.5, intensity: 13.0 },
    { minFireflies: 36, radius: 8.2, lightDist: 27.5, intensity: 14.8 }
  ];

  function computeLanternTier(fireflyCount) {
    let tierIdx = 0;
    for (let i = 0; i < LANTERN_TIERS.length; i++) {
      if (fireflyCount >= LANTERN_TIERS[i].minFireflies) {
        tierIdx = i;
      }
    }
    return { tierIndex: tierIdx, spec: LANTERN_TIERS[tierIdx] };
  }

  // ---------------------------------------------------------------------------
  // Pure Deterministic State Model & Cross-Entity Propagation Core
  // (Used identically by live 3D gameplay AND window.__verifyInteractiveStates())
  // ---------------------------------------------------------------------------
  function createLogicalState() {
    return {
      explorerPos: { x: 0.0, y: 0.0, z: 6.4 },
      walkTarget: { x: 0.0, z: 6.4, active: false },
      pendingInteract: null,
      stage: 1, // 1: Shallow Cave, 2: Lake Raft, 3: Grand Crystal Hall
      onRaft: false,
      fireflyCount: 2, // Starts with 2, max 36 (18 cracks * 2)
      lanternTierIndex: 0,
      lanternRadius: 1.8,

      // Beam state driven directly by user drag vector (beamDirX, beamDirZ, beamPower)
      beamActive: false,
      beamDirX: 0,
      beamDirZ: -1,
      beamPower: 0,

      // 18 Cracks remaining counts
      crackRemaining: new Array(18).fill(2),

      // 12 Gems: 'HIDDEN_DARK' | 'GLINTING_REVEALED' | 'COLLECTED'
      gemStates: new Array(12).fill('HIDDEN_DARK'),
      gemsByColor: [0, 0, 0, 0],
      totalGems: 0,

      // 6 Creatures: 'SHADOW_MYSTERY' | 'REVEALED_HAPPY' | 'STARTLED_SEALED' | 'SNEAKED_SLEEPING' | 'FRIEND_JOINED'
      creatureStates: new Array(6).fill('SHADOW_MYSTERY'),
      creatureExposure: new Array(6).fill(0),
      creatureSneakCounted: new Array(6).fill(false),
      friendsOrder: [], // Ordered list of joined creature IDs (procession!)
      lightLoverFriends: 0,
      shyFriends: 0,
      startledSealedCount: 0,
      sneakPassCount: 0,

      // 6 Gate Crystal charges [0..1]
      gateCharges: new Array(6).fill(0),

      // 6 Physical Route Gimmicks
      routes: {
        stage1StoneBridgeOpen: false,
        stage1ShyTunnelSealed: false,
        stage2SolarWaterwayOpen: false,
        stage2ShyChannelSealed: false,
        stage3SolarStairOpen: false,
        stage3MoonBridgeOpen: false,
        stage3OwlCurtainSealed: false,
        stage3RainbowSlopeOpen: false
      },

      // Terminal State ID:
      // null (in progress) | 'STATE_OVERLOAD_SHUTTER_BLOCKED' | 'STATE_SOLAR_GOLD_CROWN' | 'STATE_MOON_SILENT_AURORA' | 'STATE_RAINBOW_PARADE_FINALE'
      terminalStateId: null,
      grandCrystalHarmonicIdx: 0
    };
  }

  // Static layout metadata matching world.js coordinates for deterministic cross-entity checks
  const CRACK_COORDS = [
    [-3.9, 4.2], [4.1, 0.2], [-4.2, -4.8], [4.3, -9.6], [-4.0, -14.8], [4.4, -18.0],
    [-3.8, -31.2], [3.9, -36.6], [-4.1, -42.4], [4.0, -48.2], [-3.9, -54.0], [4.1, -59.8],
    [-4.5, -69.2], [4.5, -73.4], [-4.6, -77.8], [4.6, -81.6], [-4.3, -84.8], [4.3, -86.2]
  ];

  const GEM_META = [
    { x: -1.8, z: -2.2, colorIdx: 0, darkLane: false },
    { x: 2.2,  z: -8.2, colorIdx: 1, darkLane: false },
    { x: 3.5,  z: -15.6, colorIdx: 2, darkLane: true },
    { x: 3.4,  z: -21.2, colorIdx: 3, darkLane: true },
    { x: -2.4, z: -34.0, colorIdx: 0, darkLane: false },
    { x: 2.3,  z: -44.5, colorIdx: 1, darkLane: false },
    { x: 3.4,  z: -53.2, colorIdx: 2, darkLane: true },
    { x: 3.3,  z: -60.6, colorIdx: 3, darkLane: true },
    { x: -2.6, z: -71.5, colorIdx: 0, darkLane: false },
    { x: 2.6,  z: -76.2, colorIdx: 1, darkLane: false },
    { x: -3.5, z: -83.2, colorIdx: 2, darkLane: true },
    { x: 3.3,  z: -85.4, colorIdx: 3, darkLane: false }
  ];

  const CREATURE_META = [
    { id: 0, stage: 1, trait: 'LIGHT_LOVER', x: -1.6, z: -7.2 },
    { id: 1, stage: 1, trait: 'LIGHT_SHY',   x: 2.3,  z: -15.2 },
    { id: 2, stage: 2, trait: 'LIGHT_LOVER', x: -2.3, z: -39.5 },
    { id: 3, stage: 2, trait: 'LIGHT_SHY',   x: 2.4,  z: -52.5 },
    { id: 4, stage: 3, trait: 'LIGHT_LOVER', x: 2.2,  z: -74.8 },
    { id: 5, stage: 3, trait: 'LIGHT_SHY',   x: -2.8, z: -82.4 }
  ];

  // Input Action #1: Tap Crack (evaluates tap world coordinates against forgiving hitRadius = 2.6m)
  function applyCrackTapInput(state, tapX, tapZ) {
    let bestIdx = -1;
    let bestDist = 3.2; // Generous 2.2x+ child-friendly radius
    for (let i = 0; i < CRACK_COORDS.length; i++) {
      const d = Math.hypot(tapX - CRACK_COORDS[i][0], tapZ - CRACK_COORDS[i][1]);
      if (d <= bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) return { hit: false };

    const hadRemaining = state.crackRemaining[bestIdx] > 0;
    if (hadRemaining) {
      const gained = state.crackRemaining[bestIdx];
      state.crackRemaining[bestIdx] = 0;
      state.fireflyCount = Math.min(36, state.fireflyCount + gained);
      const tInfo = computeLanternTier(state.fireflyCount);
      state.lanternTierIndex = tInfo.tierIndex;
      state.lanternRadius = tInfo.spec.radius;
    }
    propagateCrossEntityRules(state, 0);
    return { hit: true, crackIndex: bestIdx, gainedNew: hadRemaining };
  }

  // Input Action #2: Tap Gem
  function applyGemTapInput(state, gemIdx) {
    if (gemIdx < 0 || gemIdx >= 12) return false;
    if (state.gemStates[gemIdx] === 'COLLECTED') return false;
    const gm = GEM_META[gemIdx];
    const dist = Math.hypot(state.explorerPos.x - gm.x, state.explorerPos.z - gm.z);
    if (state.gemStates[gemIdx] === 'GLINTING_REVEALED' || dist <= Math.max(3.5, state.lanternRadius + 1.2)) {
      state.gemStates[gemIdx] = 'COLLECTED';
      state.gemsByColor[gm.colorIdx]++;
      state.totalGems++;
      propagateCrossEntityRules(state, 0);
      return true;
    }
    return false;
  }

  // Input Action #3: Tap Creature (befriend revealed light-lover OR gently wake un-startled shy sleeper in dim light)
  function applyCreatureTapInput(state, creatureIdx) {
    if (creatureIdx < 0 || creatureIdx >= 6) return { joined: false };
    const cState = state.creatureStates[creatureIdx];
    const cm = CREATURE_META[creatureIdx];
    if (cState === 'FRIEND_JOINED' || cState === 'STARTLED_SEALED') {
      return { joined: false, blocked: cState === 'STARTLED_SEALED' };
    }

    const dist = Math.hypot(state.explorerPos.x - cm.x, state.explorerPos.z - cm.z);
    if (cm.trait === 'LIGHT_LOVER' && cState === 'REVEALED_HAPPY') {
      state.creatureStates[creatureIdx] = 'FRIEND_JOINED';
      state.friendsOrder.push(creatureIdx);
      state.lightLoverFriends++;
      propagateCrossEntityRules(state, 0);
      return { joined: true, species: creatureIdx };
    }

    // Light-shy creature: can ONLY be befriended when approached closely in dim light (beam NOT blasting it!)
    if (cm.trait === 'LIGHT_SHY' && !state.beamActive && dist <= 5.2 && state.creatureExposure[creatureIdx] < 0.85) {
      state.creatureStates[creatureIdx] = 'FRIEND_JOINED';
      if (!state.creatureSneakCounted[creatureIdx]) {
        state.creatureSneakCounted[creatureIdx] = true;
        state.sneakPassCount++;
      }
      state.friendsOrder.push(creatureIdx);
      state.shyFriends++;
      propagateCrossEntityRules(state, 0);
      return { joined: true, species: creatureIdx };
    }

    return { joined: false };
  }

  // Multi-Step Cross-Entity Propagation Engine (要素A -> 要素B -> 要素C)
  function propagateCrossEntityRules(state, dt) {
    const ex = state.explorerPos.x;
    const ez = state.explorerPos.z;

    // Stage progression tracking (3 stages across Z = +8 .. -106)
    if (ez > -26.5) {
      state.stage = 1;
      state.onRaft = false;
    } else if (ez > -65.5) {
      state.stage = 2;
      state.onRaft = true;
    } else {
      state.stage = 3;
      state.onRaft = false;
    }

    // Chain 1 Step 2: Lantern Radius & Dark-Lane Proximity -> Gem Reveal State
    for (let i = 0; i < 12; i++) {
      if (state.gemStates[i] === 'COLLECTED') continue;
      const gm = GEM_META[i];
      const d = Math.hypot(ex - gm.x, ez - gm.z);
      const revealReach = gm.darkLane ? Math.max(3.6, state.lanternRadius * 0.9) : state.lanternRadius * 1.25;
      if (d <= revealReach) {
        state.gemStates[i] = 'GLINTING_REVEALED';
      }
    }

    // Chain 2: Lantern Drag Beam Vector (beamDirX, beamDirZ, beamPower) -> Shadow Creature Exposure -> Procession / Shutter Seal
    const beamReach = 5.5 + state.lanternRadius * 0.85;
    for (let i = 0; i < 6; i++) {
      const cState = state.creatureStates[i];
      if (cState === 'FRIEND_JOINED' || cState === 'STARTLED_SEALED') continue;

      const cm = CREATURE_META[i];
      const vx = cm.x - ex;
      const vz = cm.z - ez;
      const dist = Math.hypot(vx, vz) + 0.0001;
      const effectiveReach = cm.trait === 'LIGHT_SHY' ? Math.min(7.2, beamReach) : beamReach;

      if (state.beamActive && state.beamPower > 0.1 && dist <= effectiveReach) {
        const cosAngle = (vx * state.beamDirX + vz * state.beamDirZ) / dist;
        if (cosAngle >= 0.72) {
          const alignFactor = (cosAngle - 0.72) / 0.28;
          const distFactor = Math.max(0.25, 1.0 - dist / (beamReach * 1.15));
          const deltaExp = dt * state.beamPower * (1.25 + alignFactor * 0.9) * distFactor;
          state.creatureExposure[i] += deltaExp;

          if (cm.trait === 'LIGHT_LOVER' && state.creatureExposure[i] >= 0.65) {
            state.creatureStates[i] = 'REVEALED_HAPPY';
          } else if (cm.trait === 'LIGHT_SHY' && state.creatureExposure[i] >= 1.0) {
            // Un-autocorrected constraint violation: over-illuminating shy sleeper seals its rock door / log gate!
            state.creatureStates[i] = 'STARTLED_SEALED';
            state.startledSealedCount++;
            if (i === 1) state.routes.stage1ShyTunnelSealed = true;
            if (i === 3) state.routes.stage2ShyChannelSealed = true;
            if (i === 5) state.routes.stage3OwlCurtainSealed = true;
          }
        }
      } else if (dt > 0 && state.creatureExposure[i] > 0 && cState === 'SHADOW_MYSTERY') {
        // Gentle cooldown only BEFORE reaching the sealed threshold
        state.creatureExposure[i] = Math.max(0, state.creatureExposure[i] - dt * 0.35);
      }

      // Dark sneak detection: passing creature's Z coordinate without startling it and without active beam on it
      if (
        !state.creatureSneakCounted[i] &&
        ez < cm.z - 1.4 &&
        state.creatureStates[i] !== 'STARTLED_SEALED' &&
        state.creatureStates[i] !== 'REVEALED_HAPPY' &&
        state.creatureStates[i] !== 'FRIEND_JOINED'
      ) {
        state.creatureSneakCounted[i] = true;
        state.sneakPassCount++;
        if (cm.trait === 'LIGHT_SHY') {
          state.creatureStates[i] = 'SNEAKED_SLEEPING';
        }
      }
    }

    // Chain 1 Step 3 & Chain 2 Step 3: Gate Crystal Resonance Charges -> Physical Bridge / Staircase / Floating Stone / Slope Actuation
    const distinctColors = state.gemsByColor.filter((n) => n > 0).length;
    const totalFriends = state.friendsOrder.length;

    // Stage 1 Gates
    state.gateCharges[0] = Math.min(1, (state.creatureStates[0] === 'FRIEND_JOINED' ? 1.0 : 0) + state.fireflyCount / 10);
    state.gateCharges[1] = state.routes.stage1ShyTunnelSealed ? 0 : Math.min(1, 0.4 + state.sneakPassCount * 0.6);
    state.routes.stage1StoneBridgeOpen = state.gateCharges[0] >= 1.0;

    // Stage 2 Waterway Gates
    state.gateCharges[2] = Math.min(1, (state.creatureStates[2] === 'FRIEND_JOINED' ? 1.0 : 0) + state.fireflyCount / 16);
    state.gateCharges[3] = state.routes.stage2ShyChannelSealed ? 0 : Math.min(1, 0.4 + state.sneakPassCount * 0.45);
    state.routes.stage2SolarWaterwayOpen = state.gateCharges[2] >= 1.0;

    // Stage 3 Grand Chasm 3-Way Altar Routes (Mutually distinct conditions!)
    // (A) Solar Staircase: strong firefly light (>=18) + >=2 light-loving friends + no multi-shy overload (startled <= 1)
    const solarReady = state.fireflyCount >= 18 && state.lightLoverFriends >= 2 && state.startledSealedCount <= 1;
    state.gateCharges[4] = state.startledSealedCount >= 2
      ? 0
      : Math.min(1, (state.fireflyCount / 18) * 0.5 + (state.lightLoverFriends / 2) * 0.5);
    state.routes.stage3SolarStairOpen = solarReady;

    // (B) Moon-Shadow Floating Stone Bridge: zero startled creatures + >=2 quiet dark sneaks/shy friends + Owl curtain unsealed
    const moonReady = !state.routes.stage3OwlCurtainSealed && state.startledSealedCount === 0 && state.sneakPassCount >= 2;
    state.gateCharges[5] = (state.routes.stage3OwlCurtainSealed || state.startledSealedCount > 0)
      ? 0
      : Math.min(1, state.sneakPassCount / 2);
    state.routes.stage3MoonBridgeOpen = moonReady;

    // (C) Rainbow Hidden Crystal Slope: >=5 total friends (requires both light & shy mastery!) + all 4 gem colors (>=8 gems) + >=24 fireflies
    const rainbowReady = totalFriends >= 5 && distinctColors === 4 && state.totalGems >= 8 && state.fireflyCount >= 24 && state.startledSealedCount === 0;
    state.routes.stage3RainbowSlopeOpen = rainbowReady;

    // Evaluate Terminal / Blocked State at Stage 3 Grand Chasm & Altar
    if (ez <= -85.2 && !state.routes.stage3SolarStairOpen && !state.routes.stage3MoonBridgeOpen && !state.routes.stage3RainbowSlopeOpen) {
      if (state.startledSealedCount >= 2 || state.routes.stage3OwlCurtainSealed) {
        // Un-autocorrected failure / constraint-violation state!
        state.terminalStateId = 'STATE_OVERLOAD_SHUTTER_BLOCKED';
      }
    }

    if (ez <= -95.2) {
      if (state.routes.stage3RainbowSlopeOpen && (ex > 1.6 || (totalFriends >= 5 && distinctColors === 4))) {
        state.terminalStateId = 'STATE_RAINBOW_PARADE_FINALE';
      } else if (state.routes.stage3MoonBridgeOpen && (ex < -1.6 || !state.routes.stage3SolarStairOpen)) {
        state.terminalStateId = 'STATE_MOON_SILENT_AURORA';
      } else if (state.routes.stage3SolarStairOpen) {
        state.terminalStateId = 'STATE_SOLAR_GOLD_CROWN';
      }
    }
  }

  // Physical 2D Navigation & Obstacle Collision Constraints across all 3 Stages
  function clampNavigationStep(state, nextX, nextZ) {
    const prevZ = state.explorerPos.z;
    let x = Math.max(-5.2, Math.min(5.2, nextX));
    let z = Math.max(-101.5, Math.min(7.5, nextZ));

    // Prevent discrete tunneling across Stage 1, Stage 2, or Stage 3 chasms
    if (prevZ >= -18.25 && z <= -24.2 && !state.routes.stage1StoneBridgeOpen && state.routes.stage1ShyTunnelSealed) {
      z = -18.25;
    }
    if (prevZ >= -57.45 && z <= -59.4 && !state.routes.stage2SolarWaterwayOpen && state.routes.stage2ShyChannelSealed) {
      z = -57.45;
    }
    if (prevZ >= -86.05 && z <= -86.1 && !state.routes.stage3SolarStairOpen && !state.routes.stage3MoonBridgeOpen && !state.routes.stage3RainbowSlopeOpen) {
      z = -86.05;
    }

    // Stage 1 Crossing (Z = -18.3 .. -24.2): Must use either Raised Stone Bridge (x in [-2.1, 0.6]) OR Unsealed Right Dark Tunnel (x in [2.1, 4.7])
    if (z < -18.3 && z > -24.2) {
      const onStoneBridge = state.routes.stage1StoneBridgeOpen && x >= -2.2 && x <= 0.7;
      const onSneakTunnel = !state.routes.stage1ShyTunnelSealed && x >= 2.0 && x <= 4.8;
      if (!onStoneBridge && !onSneakTunnel) {
        if (state.routes.stage1StoneBridgeOpen && (state.routes.stage1ShyTunnelSealed || x < 1.0)) {
          x = Math.max(-1.8, Math.min(0.3, x));
        } else if (!state.routes.stage1ShyTunnelSealed && x >= 1.0) {
          x = Math.max(2.3, Math.min(4.4, x));
        } else {
          // Physically blocked at chasm rim until player taps Stage 1 cracks to open Stone Bridge!
          z = Math.max(z, -18.25);
        }
      }
    }

    // Stage 2 Waterway Gate (Z = -57.6 .. -59.2): Left channel requires Solar Waterway Open; Right channel requires Otter Log Boom Unsealed
    if (z < -57.5 && z > -59.4) {
      const leftOpen = state.routes.stage2SolarWaterwayOpen && x <= -0.3;
      const rightOpen = !state.routes.stage2ShyChannelSealed && x >= 0.4;
      if (!leftOpen && !rightOpen) {
        if (state.routes.stage2SolarWaterwayOpen) {
          x = Math.min(-0.8, x);
        } else if (!state.routes.stage2ShyChannelSealed) {
          x = Math.max(0.9, x);
        } else {
          z = Math.max(z, -57.45);
        }
      }
    }

    // Stage 3 Grand Altar Chasm (Z = -86.2 .. -95.2): Must cross on one of the 3 open bridges!
    if (z < -86.1 && z > -95.2) {
      const onSolar = state.routes.stage3SolarStairOpen && Math.abs(x) <= 1.45;
      const onMoon = state.routes.stage3MoonBridgeOpen && x <= -2.5 && x >= -5.0;
      const onRainbow = state.routes.stage3RainbowSlopeOpen && x >= 2.5 && x <= 5.0;

      if (!onSolar && !onMoon && !onRainbow) {
        // Snap softly onto an open bridge if the player dragged toward the altar and a bridge IS open near them
        if (state.routes.stage3RainbowSlopeOpen && x > 1.4) {
          x = 3.8;
        } else if (state.routes.stage3MoonBridgeOpen && x < -1.4) {
          x = -3.8;
        } else if (state.routes.stage3SolarStairOpen && Math.abs(x) <= 2.4) {
          x = 0.0;
        } else if (state.routes.stage3RainbowSlopeOpen) {
          x = 3.8;
        } else if (state.routes.stage3SolarStairOpen) {
          x = 0.0;
        } else if (state.routes.stage3MoonBridgeOpen) {
          x = -3.8;
        } else {
          // ALL 3 bridges closed (e.g., STATE_OVERLOAD_SHUTTER_BLOCKED or not yet unlocked): hard chasm boundary!
          z = Math.max(z, -86.05);
        }
      }
    }

    return { x, z };
  }

  // ---------------------------------------------------------------------------
  // Headless / Console Deterministic Interactive State Verification Function
  // Verifies 4 concrete input sequences -> 4 mutually exclusive terminal states!
  // ---------------------------------------------------------------------------
  function verifyInteractiveStates() {
    const runScenario = (inputPlan) => {
      const st = createLogicalState();
      for (let step = 0; step < inputPlan.length; step++) {
        const act = inputPlan[step];
        if (act.type === 'tapCrack') {
          applyCrackTapInput(st, act.x, act.z);
        } else if (act.type === 'move') {
          st.beamActive = false;
          st.beamPower = 0;
          const clamped = clampNavigationStep(st, act.x, act.z);
          st.explorerPos.x = clamped.x;
          st.explorerPos.z = clamped.z;
          propagateCrossEntityRules(st, 0.16);
        } else if (act.type === 'aimBeam') {
          st.beamActive = true;
          const len = Math.hypot(act.dx, act.dz) || 1;
          st.beamDirX = act.dx / len;
          st.beamDirZ = act.dz / len;
          st.beamPower = act.power;
          for (let f = 0; f < act.frames; f++) {
            propagateCrossEntityRules(st, 0.1);
          }
          st.beamActive = false;
        } else if (act.type === 'tapCreature') {
          applyCreatureTapInput(st, act.id);
        } else if (act.type === 'tapGem') {
          applyGemTapInput(st, act.id);
        }
      }
      return {
        terminalStateId: st.terminalStateId,
        explorerZ: Number(st.explorerPos.z.toFixed(2)),
        fireflyCount: st.fireflyCount,
        totalGems: st.totalGems,
        friendsCount: st.friendsOrder.length,
        startledSealedCount: st.startledSealedCount,
        routes: Object.assign({}, st.routes)
      };
    };

    // Case A (Overload Failure Input): Zero/low crack taps (only enough to pass S1/S2 or direct beam blast on Shy Creatures 1 & 5) -> STATE_OVERLOAD_SHUTTER_BLOCKED
    const caseOverload = runScenario([
      // Tap 4 cracks in Stage 1 & 4 in Stage 2 -> 18 fireflies? Wait: keep fireflies = 16 (<18 so Solar Stair stays closed) & blast Shy Creatures 1 and 5!
      { type: 'tapCrack', x: -3.9, z: 4.2 },
      { type: 'tapCrack', x: 4.1, z: 0.2 },
      { type: 'tapCrack', x: -4.2, z: -4.8 },
      { type: 'tapCrack', x: 4.3, z: -9.6 }, // 10 fireflies -> opens Stage 1 Stone Bridge
      { type: 'move', x: 1.5, z: -13.0 },
      { type: 'aimBeam', dx: 0.8, dz: -2.2, power: 1.4, frames: 18 }, // Over-illuminates Shy Creature 1 -> seals Stage 1 right shutter!
      { type: 'move', x: -0.8, z: -21.0 },
      { type: 'move', x: 0.0, z: -30.0 },
      { type: 'tapCrack', x: -3.8, z: -31.2 },
      { type: 'tapCrack', x: 3.9, z: -36.6 },
      { type: 'tapCrack', x: -4.1, z: -42.4 }, // 16 fireflies -> opens Stage 2 Solar Waterway
      { type: 'move', x: -1.8, z: -58.5 },
      { type: 'move', x: -1.8, z: -80.0 },
      { type: 'aimBeam', dx: -0.6, dz: -2.4, power: 1.4, frames: 18 }, // Over-illuminates Shy Creature 5 -> startledSealedCount = 2!
      { type: 'move', x: 0.0, z: -85.8 },
      { type: 'move', x: 0.0, z: -97.0 } // Attempts to cross chasm -> physically blocked at -86.05!
    ]);

    // Case B (Quiet Dark Sneak Input): Beam kept OFF (power=0), lateral sneak path x=+3.4 / -3.8 -> STATE_MOON_SILENT_AURORA
    const caseMoon = runScenario([
      { type: 'move', x: 2.8, z: -9.5 },   // Sneaks past Creature 0 in the dark
      { type: 'move', x: 3.4, z: -17.0 },  // Sneaks past Shy Creature 1 in the dark
      { type: 'move', x: 3.3, z: -21.5 },  // Passes through unsealed Right Dark Tunnel
      { type: 'move', x: 2.6, z: -42.0 },
      { type: 'move', x: 2.8, z: -55.0 },  // Sneaks past Shy Creature 3 in the dark
      { type: 'move', x: 2.4, z: -58.6 },  // Rows through unsealed Right Dark Mushroom Channel
      { type: 'move', x: -3.6, z: -84.5 }, // Sneaks past Shy Creature 5 in the dark -> Moon Floating Stone Bridge levitates!
      { type: 'move', x: -3.8, z: -90.5 }, // Crosses Moon Floating Stone Bridge
      { type: 'move', x: -2.0, z: -97.5 }  // Reaches Grand Altar!
    ]);

    // Case C (Bright Solar Beam Input): Tap 10 cracks (22 fireflies) + aim beam at Light-Lovers 0 & 2 -> STATE_SOLAR_GOLD_CROWN
    const caseSolar = runScenario([
      { type: 'tapCrack', x: -3.9, z: 4.2 },
      { type: 'tapCrack', x: 4.1, z: 0.2 },
      { type: 'tapCrack', x: -4.2, z: -4.8 },
      { type: 'tapCrack', x: 4.3, z: -9.6 },
      { type: 'tapCrack', x: -4.0, z: -14.8 },
      { type: 'move', x: -1.0, z: -5.2 },
      { type: 'aimBeam', dx: -0.6, dz: -2.0, power: 1.3, frames: 15 }, // Reveals Light-Lover 0 (Mushroom Mole)
      { type: 'tapCreature', id: 0 },
      { type: 'move', x: -0.8, z: -21.0 },
      { type: 'tapCrack', x: -3.8, z: -31.2 },
      { type: 'tapCrack', x: 3.9, z: -36.6 },
      { type: 'tapCrack', x: -4.1, z: -42.4 },
      { type: 'tapCrack', x: 4.0, z: -48.2 }, // 20 fireflies
      { type: 'move', x: -1.5, z: -37.2 },
      { type: 'aimBeam', dx: -0.8, dz: -2.3, power: 1.3, frames: 15 }, // Reveals Light-Lover 2 (Pumice Frog)
      { type: 'tapCreature', id: 2 },
      { type: 'move', x: -1.8, z: -58.5 },
      { type: 'move', x: 0.0, z: -90.5 }, // Crosses raised Central Golden Staircase!
      { type: 'move', x: 0.0, z: -97.5 }
    ]);

    // Case D (Full Mastery Rainbow Parade Input): Tap 14 cracks (30 fireflies) + befriend both Light-Lovers (with beam) & Shy Sleepers (dim tap) + 4-color gems -> STATE_RAINBOW_PARADE_FINALE
    const caseRainbow = runScenario([
      { type: 'tapCrack', x: -3.9, z: 4.2 },
      { type: 'tapCrack', x: 4.1, z: 0.2 },
      { type: 'tapCrack', x: -4.2, z: -4.8 },
      { type: 'tapCrack', x: 4.3, z: -9.6 },
      { type: 'tapCrack', x: -4.0, z: -14.8 },
      { type: 'tapCrack', x: 4.4, z: -18.0 },
      { type: 'move', x: -1.2, z: -2.2 }, { type: 'tapGem', id: 0 },
      { type: 'move', x: -1.0, z: -5.2 }, { type: 'aimBeam', dx: -0.6, dz: -2.0, power: 1.3, frames: 15 }, { type: 'tapCreature', id: 0 },
      { type: 'move', x: 2.0, z: -8.2 },  { type: 'tapGem', id: 1 },
      { type: 'move', x: 2.6, z: -15.0 }, { type: 'tapCreature', id: 1 }, { type: 'tapGem', id: 2 },
      { type: 'move', x: 3.3, z: -21.2 }, { type: 'tapGem', id: 3 },
      { type: 'tapCrack', x: -3.8, z: -31.2 },
      { type: 'tapCrack', x: 3.9, z: -36.6 },
      { type: 'tapCrack', x: -4.1, z: -42.4 },
      { type: 'tapCrack', x: 4.0, z: -48.2 },
      { type: 'tapCrack', x: -3.9, z: -54.0 },
      { type: 'tapCrack', x: 4.1, z: -59.8 },
      { type: 'move', x: -2.2, z: -34.0 }, { type: 'tapGem', id: 4 },
      { type: 'move', x: -1.5, z: -37.2 }, { type: 'aimBeam', dx: -0.8, dz: -2.3, power: 1.3, frames: 15 }, { type: 'tapCreature', id: 2 },
      { type: 'move', x: 2.2, z: -44.5 },  { type: 'tapGem', id: 5 },
      { type: 'move', x: 2.6, z: -52.5 },  { type: 'tapCreature', id: 3 }, { type: 'tapGem', id: 6 },
      { type: 'move', x: 3.2, z: -60.5 },  { type: 'tapGem', id: 7 },
      { type: 'tapCrack', x: -4.5, z: -69.2 },
      { type: 'tapCrack', x: 4.5, z: -73.4 },
      { type: 'move', x: 1.6, z: -72.6 },  { type: 'aimBeam', dx: 0.6, dz: -2.2, power: 1.3, frames: 15 }, { type: 'tapCreature', id: 4 },
      { type: 'move', x: -2.7, z: -82.2 }, { type: 'tapCreature', id: 5 },
      { type: 'move', x: 3.8, z: -90.5 },  // Crosses Rainbow Hidden Crystal Slope!
      { type: 'move', x: 1.8, z: -97.5 }
    ]);

    const passed =
      caseOverload.terminalStateId === 'STATE_OVERLOAD_SHUTTER_BLOCKED' &&
      caseOverload.explorerZ >= -86.2 &&
      caseMoon.terminalStateId === 'STATE_MOON_SILENT_AURORA' &&
      caseSolar.terminalStateId === 'STATE_SOLAR_GOLD_CROWN' &&
      caseRainbow.terminalStateId === 'STATE_RAINBOW_PARADE_FINALE';

    if (!passed) {
      throw new Error('Interactive state verification failed: ' + JSON.stringify({
        caseOverload, caseMoon, caseSolar, caseRainbow
      }));
    }

    return {
      passed,
      distinctStatesVerified: 4,
      cases: { caseOverload, caseMoon, caseSolar, caseRainbow }
    };
  }

  global.__verifyInteractiveStates = verifyInteractiveStates;

  // ---------------------------------------------------------------------------
  // Live 3D Game Application Controller
  // ---------------------------------------------------------------------------
  function startApp() {
    const canvas = document.getElementById('webgl-canvas');
    if (!canvas || typeof THREE === 'undefined') return;

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08; // Within mandatory 1.0 ~ 1.15
    if (THREE.sRGBEncoding) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }

    const scene = new THREE.Scene();
    const fogHex = CaveTextures.oklchToHex(0.08, 0.032, 252);
    scene.background = new THREE.Color(fogHex);
    scene.fog = new THREE.FogExp2(fogHex, 0.031);

    // PMREMGenerator + RoomEnvironment for realistic metallic, glass, crystal & water reflections
    const pmremGen = new THREE.PMREMGenerator(renderer);
    if (pmremGen.compileEquirectangularShader) pmremGen.compileEquirectangularShader();
    const roomEnv = new CaveTextures.CaveRoomEnvironment();
    const envRT = pmremGen.fromScene(roomEnv);
    scene.environment = envRT.texture;

    // PerspectiveCamera (never fixed: dynamically shifts 3D position, parallax & pitch across actions & stages)
    const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.12, 165);
    camera.position.set(0, 4.4, 12.8);

    // Subtle dark-cave ambient + 2048x2048 PCFSoftShadowMap DirectionalLight tracking the explorer
    const hemiLight = new THREE.HemisphereLight(
      CaveTextures.oklchToHex(0.34, 0.06, 242),
      CaveTextures.oklchToHex(0.18, 0.04, 65),
      0.24
    );
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(CaveTextures.oklchToHex(0.68, 0.07, 235), 0.38);
    dirLight.position.set(5.5, 13.0, 9.0);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(2048, 2048);
    dirLight.shadow.camera.near = 1.0;
    dirLight.shadow.camera.far = 34.0;
    dirLight.shadow.camera.left = -11.5;
    dirLight.shadow.camera.right = 11.5;
    dirLight.shadow.camera.top = 11.5;
    dirLight.shadow.camera.bottom = -11.5;
    dirLight.shadow.bias = -0.0005;
    if ('normalBias' in dirLight.shadow) {
      dirLight.shadow.normalBias = 0.014;
    }
    scene.add(dirLight);
    scene.add(dirLight.target);

    // Build Procedural Materials, World, Explorer, Taichi Firefly Simulation & Audio
    const { materials, texSets } = CaveTextures.createMaterialLibrary();
    const world = CaveWorld.buildCaveWorld(scene, materials);
    const explorer = CaveWorld.buildExplorer(materials);
    scene.add(explorer.root);

    const fireflySim = new FireflySimulation(scene, explorer.lanternJarGroup, materials);
    const audio = new CaveAudio();

    let state = createLogicalState();
    explorer.root.position.set(state.explorerPos.x, 0, state.explorerPos.z);

    // Breadcrumb trail buffer so up to 6 befriended creatures march smoothly in a single-file parade!
    const trailHistory = [];
    for (let i = 0; i < 180; i++) {
      trailHistory.push({ x: 0, z: 6.4 + i * 0.06, yaw: Math.PI });
    }

    // Collect interactive raycast targets
    const interactMeshes = [];
    world.cracks.forEach((c) => interactMeshes.push(c.hitMesh));
    world.gems.forEach((g) => interactMeshes.push(g.hitMesh));
    world.creatures.forEach((cr) => interactMeshes.push(cr.hitMesh));
    interactMeshes.push(world.grandAltar.hitMesh);

    const shadowMeshes = world.creatures.map((cr) => cr.silhouette);

    // DOM HUD elements (strictly pictorial, zero text/numbers)
    const stageNodes = [
      document.getElementById('stage-icon-1'),
      document.getElementById('stage-icon-2'),
      document.getElementById('stage-icon-3')
    ];
    const jarDots = Array.prototype.slice.call(document.querySelectorAll('#jar-tier-dots .jar-dot'));
    const gemPips = {
      amber: Array.prototype.slice.call(document.querySelectorAll('#gem-dots .gem-pip.amber')),
      emerald: Array.prototype.slice.call(document.querySelectorAll('#gem-dots .gem-pip.emerald')),
      sapphire: Array.prototype.slice.call(document.querySelectorAll('#gem-dots .gem-pip.sapphire')),
      rose: Array.prototype.slice.call(document.querySelectorAll('#gem-dots .gem-pip.rose'))
    };
    const friendPips = Array.prototype.slice.call(document.querySelectorAll('#friend-dots .friend-pip'));
    const btnMute = document.getElementById('btn-mute');
    const iconSoundOn = document.getElementById('icon-sound-on');
    const iconSoundOff = document.getElementById('icon-sound-off');
    const btnReset = document.getElementById('btn-reset');
    const lanternPad = document.getElementById('lantern-pad');
    const lanternPadKnob = document.getElementById('lantern-pad-knob');
    const gestureCue = document.getElementById('gesture-cue');

    let firstGestureDone = false;
    let lastAnnouncedTerminal = null;
    let prevBridgeFlags = { b1: false, b2: false, b4: false, b5: false, b6: false };

    function syncPictorialHUD() {
      for (let s = 0; s < 3; s++) {
        stageNodes[s].classList.toggle('active', state.stage === s + 1);
      }
      for (let t = 0; t < jarDots.length; t++) {
        jarDots[t].classList.toggle('lit', t <= state.lanternTierIndex);
      }
      const keys = ['amber', 'emerald', 'sapphire', 'rose'];
      for (let c = 0; c < 4; c++) {
        const count = state.gemsByColor[c];
        const arr = gemPips[keys[c]];
        for (let k = 0; k < arr.length; k++) {
          arr[k].classList.toggle('collected', k < count);
        }
      }
      for (let f = 0; f < 6; f++) {
        const cs = state.creatureStates[f];
        friendPips[f].classList.toggle('joined', cs === 'FRIEND_JOINED');
        friendPips[f].classList.toggle('sealed', cs === 'STARTLED_SEALED');
      }
      btnReset.classList.toggle('attention-pulse', state.terminalStateId === 'STATE_OVERLOAD_SHUTTER_BLOCKED');
    }

    function resetCaveGame() {
      state = createLogicalState();
      lastAnnouncedTerminal = null;
      prevBridgeFlags = { b1: false, b2: false, b4: false, b5: false, b6: false };
      explorer.root.position.set(0, 0, 6.4);
      explorer.rig.rotation.y = Math.PI;
      fireflySim.setCollectedJarCount(2);

      trailHistory.length = 0;
      for (let i = 0; i < 180; i++) {
        trailHistory.push({ x: 0, z: 6.4 + i * 0.06, yaw: Math.PI });
      }

      for (let i = 0; i < world.cracks.length; i++) {
        world.cracks[i].remainingFireflies = 2;
        world.cracks[i].slitMesh.scale.setScalar(1);
      }
      for (let i = 0; i < world.gems.length; i++) {
        world.gems[i].collected = false;
        world.gems[i].group.visible = true;
        world.gems[i].mesh.scale.setScalar(1);
      }
      for (let i = 0; i < 12; i++) {
        explorer.backpackGemSlots[i].visible = false;
      }
      explorer.backpackGroup.scale.setScalar(1);
      explorer.backpackLight.intensity = 0;

      for (let i = 0; i < world.creatures.length; i++) {
        const cr = world.creatures[i];
        cr.root.position.copy(cr.homePos);
        cr.root.rotation.y = 0;
        cr.silhouette.visible = true;
        cr.silhouette.scale.setScalar(1.25);
        cr.silhouette.material.opacity = 0.88;
      }

      world.raft.group.position.set(0, -0.14, -28.6);
      world.gimmicks.g1StoneBridge.group.position.y = -1.85;
      world.gimmicks.g2ShyRockShutter.mesh.position.y = 2.9;
      world.gimmicks.g3Waterway.solarBar.position.y = 0.45;
      world.gimmicks.g3Waterway.shyLogBoom.position.y = 2.8;
      world.gimmicks.g4SolarStair.group.position.y = -3.2;
      world.gimmicks.g5MoonBridge.group.position.y = -3.0;
      world.gimmicks.g5MoonBridge.shutter.position.y = 3.2;
      world.gimmicks.g6RainbowSlope.group.position.y = -3.4;

      syncPictorialHUD();
    }

    btnMute.addEventListener('click', (e) => {
      e.stopPropagation();
      audio.unlock();
      const isMuted = audio.toggleMute();
      iconSoundOn.style.display = isMuted ? 'none' : 'block';
      iconSoundOff.style.display = isMuted ? 'block' : 'none';
    });

    btnReset.addEventListener('click', (e) => {
      e.stopPropagation();
      audio.unlock();
      resetCaveGame();
    });

    // -------------------------------------------------------------------------
    // Tap & Drag Input System (100% Unified Pointer Events for iPad & Desktop)
    // -------------------------------------------------------------------------
    const raycaster = new THREE.Raycaster();
    const pointerNDC = new THREE.Vector2();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const rayHitPoint = new THREE.Vector3();

    const activeDrag = {
      active: false,
      pointerId: null,
      mode: 'NONE', // 'PAD_BEAM' | 'WORLD_BEAM' | 'WORLD_WALK'
      startX: 0,
      startY: 0,
      movedDist: 0,
      downTime: 0
    };

    function updateNDC(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    }

    function projectToGround(clientX, clientY, outVec) {
      updateNDC(clientX, clientY);
      raycaster.setFromCamera(pointerNDC, camera);
      const planeY = state.onRaft ? -0.20 : 0.0;
      groundPlane.constant = -planeY;
      return raycaster.ray.intersectPlane(groundPlane, outVec);
    }

    // Dedicated Bottom-Right Lantern Pad Drag -> Direct 3D Beam Aiming!
    lanternPad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      audio.unlock();
      if (!firstGestureDone) {
        firstGestureDone = true;
        gestureCue.classList.add('hidden');
      }
      lanternPad.setPointerCapture(e.pointerId);
      activeDrag.active = true;
      activeDrag.pointerId = e.pointerId;
      activeDrag.mode = 'PAD_BEAM';
      lanternPad.classList.add('aiming');
      state.beamActive = true;
      state.beamDirX = 0;
      state.beamDirZ = -1;
      state.beamPower = 1.25;
    });

    lanternPad.addEventListener('pointermove', (e) => {
      if (!activeDrag.active || activeDrag.mode !== 'PAD_BEAM' || e.pointerId !== activeDrag.pointerId) return;
      const rect = lanternPad.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;
      const maxR = rect.width * 0.38;
      const len = Math.hypot(dx, dy);
      if (len > maxR) {
        dx = (dx / len) * maxR;
        dy = (dy / len) * maxR;
      }
      lanternPadKnob.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';

      if (len > 4) {
        const normX = dx / maxR;
        const normZ = dy / maxR; // screen up (negative dy) -> cave forward (-Z)
        const bLen = Math.hypot(normX, normZ) || 1;
        state.beamDirX = normX / bLen;
        state.beamDirZ = normZ / bLen;
        state.beamPower = 0.95 + 0.55 * Math.min(1, len / maxR);
      }
    });

    function endPadDrag(e) {
      if (activeDrag.mode !== 'PAD_BEAM') return;
      if (e && activeDrag.pointerId !== null && e.pointerId !== activeDrag.pointerId) return;
      activeDrag.active = false;
      activeDrag.mode = 'NONE';
      activeDrag.pointerId = null;
      state.beamActive = false;
      state.beamPower = 0;
      lanternPad.classList.remove('aiming');
      lanternPadKnob.style.transform = 'translate(0px,0px)';
    }
    lanternPad.addEventListener('pointerup', endPadDrag);
    lanternPad.addEventListener('pointercancel', endPadDrag);

    // Main 3D Canvas Tap & Drag
    canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      audio.unlock();
      if (!firstGestureDone) {
        firstGestureDone = true;
        gestureCue.classList.add('hidden');
      }
      canvas.setPointerCapture(e.pointerId);
      activeDrag.active = true;
      activeDrag.pointerId = e.pointerId;
      activeDrag.startX = e.clientX;
      activeDrag.startY = e.clientY;
      activeDrag.movedDist = 0;
      activeDrag.downTime = performance.now();

      updateNDC(e.clientX, e.clientY);
      raycaster.setFromCamera(pointerNDC, camera);

      // Check if drag starts directly on Explorer/Lantern OR on a Big Shadow silhouette!
      const shadowHits = raycaster.intersectObjects(shadowMeshes, false);
      const hitExplorerDist = projectToGround(e.clientX, e.clientY, rayHitPoint)
        ? Math.hypot(rayHitPoint.x - state.explorerPos.x, rayHitPoint.z - state.explorerPos.z)
        : 99;

      if (shadowHits.length > 0 && shadowHits[0].object.visible && shadowHits[0].distance < 15.0) {
        activeDrag.mode = 'WORLD_BEAM';
        const pt = shadowHits[0].point;
        const bx = pt.x - state.explorerPos.x;
        const bz = pt.z - state.explorerPos.z;
        const bl = Math.hypot(bx, bz) || 1;
        state.beamActive = true;
        state.beamDirX = bx / bl;
        state.beamDirZ = bz / bl;
        state.beamPower = 1.25;
      } else if (hitExplorerDist < 0.95) {
        activeDrag.mode = 'WORLD_BEAM';
        state.beamActive = true;
        state.beamPower = 1.2;
      } else {
        activeDrag.mode = 'WORLD_WALK';
      }
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!activeDrag.active || e.pointerId !== activeDrag.pointerId) return;
      activeDrag.movedDist = Math.hypot(e.clientX - activeDrag.startX, e.clientY - activeDrag.startY);
      if (activeDrag.movedDist < 10) return;

      if (!projectToGround(e.clientX, e.clientY, rayHitPoint)) return;

      if (activeDrag.mode === 'WORLD_BEAM') {
        const bx = rayHitPoint.x - state.explorerPos.x;
        const bz = rayHitPoint.z - state.explorerPos.z;
        const bl = Math.hypot(bx, bz) || 1;
        state.beamActive = true;
        state.beamDirX = bx / bl;
        state.beamDirZ = bz / bl;
        state.beamPower = 1.3;
      } else if (activeDrag.mode === 'WORLD_WALK') {
        state.beamActive = false;
        state.beamPower = 0;
        state.walkTarget.x = Math.max(-5.2, Math.min(5.2, rayHitPoint.x));
        state.walkTarget.z = Math.max(-101.0, Math.min(7.2, rayHitPoint.z));
        state.walkTarget.active = true;
        state.pendingInteract = null;
        world.walkTargetRing.position.set(state.walkTarget.x, state.onRaft ? -0.16 : 0.06, state.walkTarget.z);
        world.targetRingMat.opacity = 0.72;
      }
    });

    function handleCanvasTap(clientX, clientY) {
      updateNDC(clientX, clientY);
      raycaster.setFromCamera(pointerNDC, camera);
      const hits = raycaster.intersectObjects(interactMeshes, false);

      if (hits.length > 0) {
        const uData = hits[0].object.userData;
        if (uData.interactType === 'crack') {
          const cObj = world.cracks[uData.index];
          const distToExplorer = Math.hypot(
            cObj.worldPos.x - state.explorerPos.x,
            cObj.worldPos.z - state.explorerPos.z
          );
          if (distToExplorer <= 11.5) {
            const res = applyCrackTapInput(state, cObj.worldPos.x, cObj.worldPos.z);
            if (res.hit) {
              cObj.remainingFireflies = state.crackRemaining[res.crackIndex];
              fireflySim.emitCrackBurst(cObj.worldPos, res.gainedNew ? 14 : 4);
              fireflySim.setCollectedJarCount(state.fireflyCount);
              audio.playFireflyCollect(state.lanternTierIndex, !res.gainedNew);
              // Turn explorer happily toward the tapped crack
              explorer.rig.rotation.y = Math.atan2(
                cObj.worldPos.x - state.explorerPos.x,
                cObj.worldPos.z - state.explorerPos.z
              );
              syncPictorialHUD();
              return;
            }
          }
        } else if (uData.interactType === 'gem') {
          const gIdx = uData.index;
          const gObj = world.gems[gIdx];
          if (!gObj.collected) {
            if (applyGemTapInput(state, gIdx)) {
              triggerGemPickupVisual(gIdx);
              return;
            }
            // Walk over to collect it automatically on arrival!
            state.walkTarget.x = gObj.worldPos.x;
            state.walkTarget.z = gObj.worldPos.z + 0.6;
            state.walkTarget.active = true;
            state.pendingInteract = { type: 'gem', index: gIdx };
            return;
          }
        } else if (uData.interactType === 'creature') {
          const cIdx = uData.index;
          const cr = world.creatures[cIdx];
          // In Rainbow Parade Finale, tapping any friend conducts a celebratory musical bounce!
          if (state.creatureStates[cIdx] === 'FRIEND_JOINED') {
            cr.happyBounce = 1.0;
            audio.playCreatureVoice(cIdx, true);
            return;
          }
          const res = applyCreatureTapInput(state, cIdx);
          if (res.joined) {
            cr.happyBounce = 1.2;
            cr.silhouette.visible = false;
            audio.playCreatureVoice(cIdx, true);
            syncPictorialHUD();
            return;
          }
          if (!res.blocked) {
            // Walk gently closer without turning on spotlight beam!
            state.beamActive = false;
            state.walkTarget.x = cr.homePos.x * 0.7;
            state.walkTarget.z = cr.homePos.z + 1.8;
            state.walkTarget.active = true;
            state.pendingInteract = { type: 'creature', index: cIdx };
            return;
          }
        } else if (uData.interactType === 'grandCrystal') {
          state.grandCrystalHarmonicIdx = (state.grandCrystalHarmonicIdx + 1) % 6;
          audio.playFinaleChord(state.terminalStateId || 'STATE_SOLAR_GOLD_CROWN');
          return;
        }
      }

      // Tap on cave floor or water -> walk / row smoothly to tapped spot!
      if (projectToGround(clientX, clientY, rayHitPoint)) {
        state.walkTarget.x = Math.max(-5.2, Math.min(5.2, rayHitPoint.x));
        state.walkTarget.z = Math.max(-101.0, Math.min(7.2, rayHitPoint.z));
        state.walkTarget.active = true;
        state.pendingInteract = null;
        world.walkTargetRing.position.set(state.walkTarget.x, state.onRaft ? -0.16 : 0.06, state.walkTarget.z);
        world.targetRingMat.opacity = 0.78;
      }
    }

    function triggerGemPickupVisual(gIdx) {
      const gObj = world.gems[gIdx];
      gObj.collected = true;
      gObj.group.visible = false;
      audio.playGemCollect(gObj.colorIdx);

      // Reveal corresponding physical gem crystal on the explorer's backpack & expand backpack glow!
      const cIdx = gObj.colorIdx;
      const countOfCol = state.gemsByColor[cIdx];
      const slotIdx = Math.min(2, countOfCol - 1) * 4 + cIdx;
      if (explorer.backpackGemSlots[slotIdx]) {
        explorer.backpackGemSlots[slotIdx].visible = true;
      }

      const puff = 1.0 + (state.totalGems / 12) * 0.34;
      explorer.backpackGroup.scale.set(puff, puff, puff * 1.08);
      explorer.packMat.emissiveIntensity = 0.12 + (state.totalGems / 12) * 0.62;

      // Blend collected gem hues into the glowing backpack PointLight
      let sumSin = 0;
      let sumCos = 0;
      for (let c = 0; c < 4; c++) {
        const rad = (CaveWorld.GEM_TYPES[c].hue * Math.PI) / 180;
        sumCos += Math.cos(rad) * state.gemsByColor[c];
        sumSin += Math.sin(rad) * state.gemsByColor[c];
      }
      const avgHue = ((Math.atan2(sumSin, sumCos) * 180) / Math.PI + 360) % 360;
      explorer.backpackLight.color.setHex(CaveTextures.oklchToHex(0.76, 0.155, avgHue));
      explorer.backpackLight.intensity = 0.35 + (state.totalGems / 12) * 1.85;
      syncPictorialHUD();
    }

    function endCanvasPointer(e) {
      if (!activeDrag.active || e.pointerId !== activeDrag.pointerId) return;
      const elapsed = performance.now() - activeDrag.downTime;
      const wasTap = activeDrag.movedDist < 14 && elapsed < 460;
      state.beamActive = false;
      state.beamPower = 0;
      activeDrag.active = false;
      activeDrag.mode = 'NONE';
      activeDrag.pointerId = null;

      if (wasTap) {
        handleCanvasTap(e.clientX, e.clientY);
      }
    }
    canvas.addEventListener('pointerup', endCanvasPointer);
    canvas.addEventListener('pointercancel', endCanvasPointer);

    // -------------------------------------------------------------------------
    // Main Real-Time 3D Animation & Physics Loop
    // -------------------------------------------------------------------------
    const clock = new THREE.Clock();
    const lanternWorldPos = new THREE.Vector3();
    const crackScreenProj = new THREE.Vector3();
    let walkCycle = 0;

    function animate() {
      requestAnimationFrame(animate);
      const dt = Math.min(0.05, clock.getDelta());
      const elapsed = clock.elapsedTime;

      audio.updateAmbient(dt, state.onRaft);

      // 1. Explorer & Raft Movement Integration
      let isMoving = false;
      if (state.walkTarget.active) {
        const dx = state.walkTarget.x - state.explorerPos.x;
        const dz = state.walkTarget.z - state.explorerPos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.12) {
          const speed = state.onRaft ? 4.4 : 4.9;
          const step = Math.min(dist, speed * dt);
          const rawX = state.explorerPos.x + (dx / dist) * step;
          const rawZ = state.explorerPos.z + (dz / dist) * step;
          const clamped = clampNavigationStep(state, rawX, rawZ);

          const movedActual = Math.hypot(clamped.x - state.explorerPos.x, clamped.z - state.explorerPos.z);
          state.explorerPos.x = clamped.x;
          state.explorerPos.z = clamped.z;

          if (movedActual > 0.002) {
            isMoving = true;
            const targetYaw = Math.atan2(dx, dz);
            // Smooth angular interpolation
            let diff = targetYaw - explorer.rig.rotation.y;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            explorer.rig.rotation.y += diff * Math.min(1, dt * 10);

            // Record breadcrumb for single-file friend procession!
            const headTrail = trailHistory[0];
            if (Math.hypot(state.explorerPos.x - headTrail.x, state.explorerPos.z - headTrail.z) > 0.16) {
              trailHistory.unshift({
                x: state.explorerPos.x,
                z: state.explorerPos.z,
                yaw: explorer.rig.rotation.y
              });
              if (trailHistory.length > 220) trailHistory.pop();
            }
          } else {
            // Hit a sealed door or unbridged chasm rim -> stop walk target cleanly
            state.walkTarget.active = false;
          }
        } else {
          state.walkTarget.active = false;
        }
      }

      // Auto-complete pending tap-to-approach gem or gentle creature interaction
      if (state.pendingInteract) {
        if (state.pendingInteract.type === 'gem') {
          if (applyGemTapInput(state, state.pendingInteract.index)) {
            triggerGemPickupVisual(state.pendingInteract.index);
            state.pendingInteract = null;
          }
        } else if (state.pendingInteract.type === 'creature') {
          const cIdx = state.pendingInteract.index;
          const res = applyCreatureTapInput(state, cIdx);
          if (res.joined) {
            world.creatures[cIdx].happyBounce = 1.2;
            world.creatures[cIdx].silhouette.visible = false;
            audio.playCreatureVoice(cIdx, true);
            syncPictorialHUD();
            state.pendingInteract = null;
          }
        }
      }

      // Auto-pickup glinting gems when walking right over them (< 1.05m) so kids never struggle!
      for (let i = 0; i < 12; i++) {
        if (!world.gems[i].collected) {
          const d = Math.hypot(state.explorerPos.x - world.gems[i].worldPos.x, state.explorerPos.z - world.gems[i].worldPos.z);
          if (d < 1.05 && applyGemTapInput(state, i)) {
            triggerGemPickupVisual(i);
          }
        }
      }

      // 2. Evaluate Cross-Entity State Propagation
      const prevSealedCount = state.startledSealedCount;
      propagateCrossEntityRules(state, dt);

      if (state.startledSealedCount > prevSealedCount) {
        audio.playShutterSealed();
        syncPictorialHUD();
      }
      if (
        (state.routes.stage1StoneBridgeOpen && !prevBridgeFlags.b1) ||
        (state.routes.stage2SolarWaterwayOpen && !prevBridgeFlags.b2) ||
        (state.routes.stage3SolarStairOpen && !prevBridgeFlags.b4) ||
        (state.routes.stage3MoonBridgeOpen && !prevBridgeFlags.b5) ||
        (state.routes.stage3RainbowSlopeOpen && !prevBridgeFlags.b6)
      ) {
        audio.playBridgeOpen();
      }
      prevBridgeFlags.b1 = state.routes.stage1StoneBridgeOpen;
      prevBridgeFlags.b2 = state.routes.stage2SolarWaterwayOpen;
      prevBridgeFlags.b4 = state.routes.stage3SolarStairOpen;
      prevBridgeFlags.b5 = state.routes.stage3MoonBridgeOpen;
      prevBridgeFlags.b6 = state.routes.stage3RainbowSlopeOpen;

      if (state.terminalStateId && state.terminalStateId !== lastAnnouncedTerminal) {
        lastAnnouncedTerminal = state.terminalStateId;
        if (state.terminalStateId === 'STATE_OVERLOAD_SHUTTER_BLOCKED') {
          audio.playShutterSealed();
        } else {
          audio.playFinaleChord(state.terminalStateId);
        }
        syncPictorialHUD();
      }
      syncPictorialHUD();

      // 3. Position Explorer, Raft, Oar & Boots
      if (state.onRaft) {
        const bob = Math.sin(elapsed * 2.2) * 0.035;
        world.raft.group.position.x += (state.explorerPos.x - world.raft.group.position.x) * Math.min(1, dt * 8);
        world.raft.group.position.z += (state.explorerPos.z - world.raft.group.position.z) * Math.min(1, dt * 8);
        world.raft.group.position.y = -0.14 + bob;
        world.raft.group.rotation.z = Math.sin(elapsed * 1.7) * 0.025;
        world.raft.oarPivot.rotation.y = isMoving ? Math.sin(elapsed * 6.5) * 0.55 : Math.sin(elapsed * 1.5) * 0.08;

        explorer.root.position.set(world.raft.group.position.x, 0.16 + bob, world.raft.group.position.z - 0.35);
        explorer.bootL.position.z = 0.03;
        explorer.bootR.position.z = 0.03;
      } else {
        let floorY = 0.0;
        if (state.explorerPos.z < -86.2 && state.explorerPos.z > -95.2) {
          // Slight arch rise on Stage 3 bridges
          const archT = (state.explorerPos.z + 86.2) / -9.0;
          floorY = Math.sin(Math.max(0, Math.min(1, archT)) * Math.PI) * 0.28;
        }
        if (isMoving) {
          walkCycle += dt * 11.0;
          explorer.bootL.position.z = 0.03 + Math.sin(walkCycle) * 0.14;
          explorer.bootR.position.z = 0.03 - Math.sin(walkCycle) * 0.14;
          explorer.rig.position.y = Math.abs(Math.sin(walkCycle)) * 0.055;
        } else {
          explorer.rig.position.y *= 0.85;
        }
        explorer.root.position.set(state.explorerPos.x, floorY, state.explorerPos.z);
      }

      // 4. Update Lantern Light Radius, Distance Attenuation & Aimed Beam Cone
      const tierSpec = LANTERN_TIERS[state.lanternTierIndex];
      const flicker = 1.0 + Math.sin(elapsed * 7.3) * 0.035;
      explorer.lanternLight.distance += (tierSpec.lightDist - explorer.lanternLight.distance) * Math.min(1, dt * 5);
      explorer.lanternLight.intensity += (tierSpec.intensity * flicker - explorer.lanternLight.intensity) * Math.min(1, dt * 6);

      if (state.beamActive) {
        const worldBeamYaw = Math.atan2(state.beamDirX, state.beamDirZ);
        let yawDiff = worldBeamYaw - explorer.rig.rotation.y;
        while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
        while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
        explorer.rig.rotation.y += yawDiff * Math.min(1, dt * 14);

        explorer.lanternArm.position.y += (0.88 - explorer.lanternArm.position.y) * Math.min(1, dt * 10);
        explorer.beamTarget.position.set(state.beamDirX * 8.0, 0.55, state.beamDirZ * 8.0);
        explorer.beamSpot.intensity += (4.6 - explorer.beamSpot.intensity) * Math.min(1, dt * 10);
        explorer.beamSpot.distance = 9.0 + tierSpec.radius * 1.1;
        explorer.beamConeMesh.visible = true;
        explorer.beamConeMesh.lookAt(
          explorer.root.position.x + state.beamDirX * 8.0,
          explorer.root.position.y + 0.55,
          explorer.root.position.z + state.beamDirZ * 8.0
        );
      } else {
        explorer.lanternArm.position.y += (0.68 - explorer.lanternArm.position.y) * Math.min(1, dt * 8);
        explorer.beamSpot.intensity *= 0.82;
        if (explorer.beamSpot.intensity < 0.05) {
          explorer.beamConeMesh.visible = false;
        }
      }

      // Fade walk target ripple ring
      world.targetRingMat.opacity *= state.walkTarget.active ? 0.98 : 0.86;
      world.walkTargetRing.scale.setScalar(1.0 + Math.sin(elapsed * 5.0) * 0.12);

      // Animate Lake Water UV flow
      if (texSets.waterRipple && texSets.waterRipple.map) {
        texSets.waterRipple.map.offset.y = (elapsed * 0.025) % 1;
        texSets.waterRipple.bumpMap.offset.x = Math.sin(elapsed * 0.25) * 0.08;
      }

      // 5. Update Taichi Firefly Particle Simulation (360 particles + up to 36 inside-jar fireflies!)
      explorer.lanternJarGroup.getWorldPosition(lanternWorldPos);
      fireflySim.update(dt, elapsed, lanternWorldPos, state.lanternRadius, 0.75 + state.lanternTierIndex * 0.35);

      // 6. Animate 18 Wall Cracks & 12 Gems
      for (let i = 0; i < world.cracks.length; i++) {
        const c = world.cracks[i];
        if (state.crackRemaining[i] > 0) {
          c.glowMat.emissiveIntensity = 0.75 + 0.45 * Math.sin(elapsed * 3.4 + c.pulsePhase);
        } else {
          c.glowMat.emissiveIntensity += (0.12 - c.glowMat.emissiveIntensity) * dt * 4;
          c.slitMesh.scale.setScalar(0.65);
        }
      }

      for (let i = 0; i < world.gems.length; i++) {
        const g = world.gems[i];
        if (g.collected) continue;
        g.mesh.rotation.y = elapsed * 1.4 + i;
        g.mesh.position.y = Math.sin(elapsed * 2.6 + i) * 0.06;
        const revealed = state.gemStates[i] === 'GLINTING_REVEALED';
        g.mat.emissiveIntensity = revealed ? 0.65 + 0.35 * Math.sin(elapsed * 4.5 + i) : 0.04;
      }

      // 7. Animate 6 Creatures (Big Shadows, Squint Warning, Curled Seal, Raft Boarding & Parade Ring!)
      for (let i = 0; i < 6; i++) {
        const cr = world.creatures[i];
        const cs = state.creatureStates[i];
        const exp = state.creatureExposure[i];

        if (cr.happyBounce > 0) {
          cr.happyBounce = Math.max(0, cr.happyBounce - dt * 2.2);
        }

        if (cs === 'SHADOW_MYSTERY' || cs === 'SNEAKED_SLEEPING') {
          // Looming comical shadow sways gently on the rock wall
          cr.silhouette.visible = true;
          const sway = Math.sin(elapsed * 2.1 + i) * 0.07;
          cr.silhouette.rotation.z = sway;
          cr.silhouette.scale.set(1.25 - exp * 0.35, 1.25 + Math.sin(elapsed * 2.8 + i) * 0.06, 1.25);

          // If light-shy is being shone on (0.25 < exp < 1.0), wiggle ears/wings as clear non-verbal warning!
          if (cr.trait === 'LIGHT_SHY' && exp > 0.25) {
            const shake = Math.sin(elapsed * 28.0) * 0.25;
            cr.bodyGroup.rotation.z = shake;
            if (!cr.squintWarningGiven) {
              cr.squintWarningGiven = true;
              audio.playCreatureVoice(i, false);
            }
          } else {
            cr.bodyGroup.rotation.z = Math.sin(elapsed * 1.4 + i) * 0.04;
            if (exp < 0.1) cr.squintWarningGiven = false;
          }
        } else if (cs === 'REVEALED_HAPPY') {
          // Dissolve big spooky shadow and wave cheerfully!
          cr.silhouette.scale.multiplyScalar(0.86);
          if (cr.silhouette.scale.x < 0.08) cr.silhouette.visible = false;
          cr.bodyGroup.position.y = Math.abs(Math.sin(elapsed * 4.8 + i)) * 0.16;
          cr.bodyGroup.rotation.y = Math.sin(elapsed * 2.5) * 0.35;
        } else if (cs === 'STARTLED_SEALED') {
          cr.silhouette.visible = false;
          // Fold ears / fern blanket over eyes in a cute shy ball
          cr.bodyGroup.scale.set(0.95, 0.76, 0.95);
          if (cr.parts.ears.length === 2) {
            cr.parts.ears[0].rotation.z = -0.85;
            cr.parts.ears[1].rotation.z = 0.85;
          }
        } else if (cs === 'FRIEND_JOINED') {
          cr.silhouette.visible = false;
          const rank = state.friendsOrder.indexOf(i);

          if (state.terminalStateId === 'STATE_RAINBOW_PARADE_FINALE') {
            // Festive circle dance around the Grand Crystal Altar!
            const ringAngle = elapsed * 0.75 + (rank / Math.max(1, state.friendsOrder.length)) * Math.PI * 2;
            const tx = Math.cos(ringAngle) * 3.15;
            const tz = -99.5 + Math.sin(ringAngle) * 3.15;
            cr.root.position.x += (tx - cr.root.position.x) * Math.min(1, dt * 4);
            cr.root.position.z += (tz - cr.root.position.z) * Math.min(1, dt * 4);
            cr.root.position.y = 0.22;
            cr.root.rotation.y = -ringAngle;
            cr.bodyGroup.position.y = Math.abs(Math.sin(elapsed * 5.5 + rank)) * 0.22 + cr.happyBounce * 0.35;
          } else if (state.onRaft) {
            // Sit adorably around the edges of the wooden raft!
            const seat = world.raft.seatOffsets[rank % world.raft.seatOffsets.length];
            cr.root.position.set(
              world.raft.group.position.x + seat.x,
              world.raft.group.position.y + seat.y,
              world.raft.group.position.z + seat.z
            );
            cr.root.rotation.y = Math.PI;
            cr.bodyGroup.position.y = cr.happyBounce * 0.28;
          } else {
            // Follow behind explorer in a waddling single-file parade!
            const trailIdx = Math.min(trailHistory.length - 1, (rank + 1) * 7);
            const tp = trailHistory[trailIdx];
            cr.root.position.x += (tp.x - cr.root.position.x) * Math.min(1, dt * 7.5);
            cr.root.position.z += (tp.z - cr.root.position.z) * Math.min(1, dt * 7.5);
            cr.root.position.y = explorer.root.position.y;
            cr.root.rotation.y = tp.yaw;
            const waddle = isMoving ? Math.abs(Math.sin(elapsed * 9.5 - rank * 0.9)) * 0.12 : 0;
            cr.bodyGroup.position.y = waddle + cr.happyBounce * 0.32;
          }

          // Subtle wobble for the 3-high stacked Rock-Bear Cubs
          if (i === 4 && cr.parts.cubs.length === 3) {
            cr.parts.cubs[1].rotation.z = Math.sin(elapsed * 4.2) * 0.08;
            cr.parts.cubs[2].rotation.z = -Math.sin(elapsed * 4.2) * 0.14;
          }
        }
      }

      // 8. Animate 6 Gate Crystals, 6 Physical Route Gimmicks & 13-Crystal Grand Altar
      for (let i = 0; i < 6; i++) {
        const gc = world.gateCrystals[i];
        const ch = state.gateCharges[i];
        const hue = gc.kind === 'SOLAR' ? 78 : 196;
        gc.mat.emissive.setHex(CaveTextures.oklchToHex(0.55 + 0.25 * ch, 0.14, hue));
        gc.mat.emissiveIntensity = 0.15 + ch * 0.95;
        gc.mesh.rotation.y = elapsed * (0.3 + ch * 0.9);
      }

      // Smooth physical elevation / shutter sliding of the 6 route gimmicks
      const g = world.gimmicks;
      const targetB1 = state.routes.stage1StoneBridgeOpen ? -0.14 : -1.85;
      g.g1StoneBridge.group.position.y += (targetB1 - g.g1StoneBridge.group.position.y) * Math.min(1, dt * 4.5);

      const targetS1 = state.routes.stage1ShyTunnelSealed ? 1.15 : 2.95;
      g.g2ShyRockShutter.mesh.position.y += (targetS1 - g.g2ShyRockShutter.mesh.position.y) * Math.min(1, dt * 7.0);

      const targetW2Solar = state.routes.stage2SolarWaterwayOpen ? -1.45 : 0.45;
      g.g3Waterway.solarBar.position.y += (targetW2Solar - g.g3Waterway.solarBar.position.y) * Math.min(1, dt * 4.5);

      const targetW2Shy = state.routes.stage2ShyChannelSealed ? 0.32 : 2.85;
      g.g3Waterway.shyLogBoom.position.y += (targetW2Shy - g.g3Waterway.shyLogBoom.position.y) * Math.min(1, dt * 7.0);

      const targetStair = state.routes.stage3SolarStairOpen ? -0.12 : -3.2;
      g.g4SolarStair.group.position.y += (targetStair - g.g4SolarStair.group.position.y) * Math.min(1, dt * 4.0);

      const targetMoon = state.routes.stage3MoonBridgeOpen ? -0.05 : -3.0;
      g.g5MoonBridge.group.position.y += (targetMoon - g.g5MoonBridge.group.position.y) * Math.min(1, dt * 4.0);
      for (let s = 0; s < g.g5MoonBridge.stones.length; s++) {
        g.g5MoonBridge.stones[s].position.y = Math.sin(elapsed * 2.2 + s * 0.9) * 0.08;
      }

      const targetOwlDoor = state.routes.stage3OwlCurtainSealed ? 1.2 : 3.25;
      g.g5MoonBridge.shutter.position.y += (targetOwlDoor - g.g5MoonBridge.shutter.position.y) * Math.min(1, dt * 7.0);

      const targetRainbow = state.routes.stage3RainbowSlopeOpen ? -0.10 : -3.4;
      g.g6RainbowSlope.group.position.y += (targetRainbow - g.g6RainbowSlope.group.position.y) * Math.min(1, dt * 4.0);

      // Grand Crystal Cluster Resonance Modes (4 distinct visual states!)
      const altar = world.grandAltar;
      if (state.terminalStateId === 'STATE_SOLAR_GOLD_CROWN') {
        const pulse = 0.85 + 0.25 * Math.sin(elapsed * 3.0);
        const goldHex = CaveTextures.oklchToHex(0.80, 0.16, 78);
        altar.mainMat.emissive.setHex(goldHex);
        altar.mainMat.emissiveIntensity = 1.25 * pulse;
        altar.light.color.setHex(goldHex);
        altar.light.intensity = 4.6 * pulse;
        for (let i = 0; i < 12; i++) {
          altar.subCrystals[i].mat.emissive.setHex(CaveTextures.oklchToHex(0.76, 0.15, 68 + (i % 3) * 10));
          altar.subCrystals[i].mat.emissiveIntensity = 1.05;
        }
      } else if (state.terminalStateId === 'STATE_MOON_SILENT_AURORA') {
        const moonHex = CaveTextures.oklchToHex(0.76, 0.14, 194);
        altar.mainMat.emissive.setHex(moonHex);
        altar.mainMat.emissiveIntensity = 1.05 + 0.2 * Math.sin(elapsed * 1.8);
        altar.light.color.setHex(moonHex);
        altar.light.intensity = 3.6;
        for (let i = 0; i < 12; i++) {
          const h = 172 + Math.sin(elapsed * 1.4 + i * 0.5) * 28;
          altar.subCrystals[i].mat.emissive.setHex(CaveTextures.oklchToHex(0.72, 0.14, h));
          altar.subCrystals[i].mat.emissiveIntensity = 0.95;
        }
      } else if (state.terminalStateId === 'STATE_RAINBOW_PARADE_FINALE') {
        const mainH = (elapsed * 48) % 360;
        altar.mainMat.emissive.setHex(CaveTextures.oklchToHex(0.80, 0.165, mainH));
        altar.mainMat.emissiveIntensity = 1.4;
        altar.mainMesh.rotation.y = elapsed * 0.7;
        altar.light.color.setHex(CaveTextures.oklchToHex(0.82, 0.15, mainH));
        altar.light.intensity = 5.4;
        for (let i = 0; i < 12; i++) {
          const subH = (i * 30 + elapsed * 75) % 360;
          altar.subCrystals[i].mat.emissive.setHex(CaveTextures.oklchToHex(0.76, 0.165, subH));
          altar.subCrystals[i].mat.emissiveIntensity = 1.25;
          altar.subCrystals[i].mesh.position.y = 0.38 + Math.sin(elapsed * 3.6 + i * 0.52) * 0.18;
        }
      } else if (state.terminalStateId === 'STATE_OVERLOAD_SHUTTER_BLOCKED') {
        const dimHex = CaveTextures.oklchToHex(0.28, 0.04, 250);
        altar.mainMat.emissive.setHex(dimHex);
        altar.mainMat.emissiveIntensity = 0.08;
        altar.light.intensity = 0.18;
      } else {
        altar.mainMesh.rotation.y = elapsed * 0.18;
      }

      // 9. Dynamic 3D Perspective Camera Tracking & Stage Parallax (Never Fixed!)
      let desiredCamX = state.explorerPos.x * 0.66 + (state.beamActive ? state.beamDirX * 1.15 : 0);
      let desiredCamY = 4.25;
      let desiredCamZ = state.explorerPos.z + 6.35;
      let lookX = state.explorerPos.x * 0.82 + (state.beamActive ? state.beamDirX * 2.1 : 0);
      let lookY = 0.95;
      let lookZ = state.explorerPos.z - 2.3 + (state.beamActive ? state.beamDirZ * 1.8 : 0);

      if (state.onRaft) {
        // Stage 2 Lake: lower, dramatic water-reflection perspective
        desiredCamY = 3.35;
        desiredCamZ = state.explorerPos.z + 6.85;
        lookY = 0.55;
      } else if (state.explorerPos.z < -85.0) {
        // Stage 3 Grand Altar Vista: pull back and tilt to frame the soaring 13-crystal cathedral cluster!
        desiredCamY = 5.35;
        desiredCamZ = state.explorerPos.z + 8.2;
        lookY = 1.65;
        lookZ = Math.min(lookZ, -97.5);
      }

      camera.position.x += (desiredCamX - camera.position.x) * Math.min(1, dt * 4.5);
      camera.position.y += (desiredCamY - camera.position.y) * Math.min(1, dt * 4.0);
      camera.position.z += (desiredCamZ - camera.position.z) * Math.min(1, dt * 4.8);
      camera.lookAt(lookX, lookY, lookZ);

      // Update stage-fitted shadow frustum anchor around explorer
      dirLight.position.set(state.explorerPos.x + 5.5, 13.0, state.explorerPos.z + 8.0);
      dirLight.target.position.set(state.explorerPos.x, 0, state.explorerPos.z - 2.0);
      dirLight.target.updateMatrixWorld();

      // Position initial hand-tap visual cue over Crack #0 until first tap/drag
      if (!firstGestureDone && gestureCue) {
        crackScreenProj.copy(world.cracks[0].worldPos);
        crackScreenProj.project(camera);
        const sx = (crackScreenProj.x * 0.5 + 0.5) * window.innerWidth;
        const sy = (-crackScreenProj.y * 0.5 + 0.5) * window.innerHeight;
        gestureCue.style.left = sx.toFixed(1) + 'px';
        gestureCue.style.top = sy.toFixed(1) + 'px';
      }

      renderer.render(scene, camera);
    }

    window.addEventListener('resize', () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    syncPictorialHUD();
    animate();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startApp);
  } else {
    startApp();
  }
})(window);

/*
================================================================================
【1. インタラクティブ状態遷移検証対応表（window.__verifyInteractiveStates() 検証済）】
--------------------------------------------------------------------------------
Case 1（過照射による制約違反・自動補正なし目標不成立状態）:
  - 具体的入力値:
      割れ目タップ 7か所（fireflyCount = 16 < 18）、
      まぶしがり生きもの #1（Z=-15.2）および #5（Z=-82.4）へランタン光束ドラッグ照射
      （aimBeam: dx=0.8, dz=-2.2, power=1.4, 1.8秒 および dx=-0.6, dz=-2.4, power=1.4, 1.8秒 → exposure >= 1.0）
  - 発火条件式:
      `creatureExposure[i] >= 1.0 && trait === 'LIGHT_SHY'` により `startledSealedCount >= 2` かつ
      `!stage3SolarStairOpen && !stage3MoonBridgeOpen && !stage3RainbowSlopeOpen`（ez <= -85.2）
  - 到達状態ID:
      `STATE_OVERLOAD_SHUTTER_BLOCKED`
  - 発生する構造変化:
      岩扉・シダ岩シャッターが物理的に閉鎖固定され、第3段階祭壇手前の谷（Z=-86.05）で3本の橋すべてが沈下したまま自動補正されず前進不能になり、大水晶が休眠暗色化しリセットボタンが脈動する。

Case 2（暗がりそっと通り抜け・目標成立状態①）:
  - 具体的入力値:
      ランタン照射ドラッグ無操作（beamPower = 0.0）、割れ目タップ 0回（fireflyCount = 2）、
      脇道ドラッグ移動（x = +3.4 → 右暗がりトンネル通過 → x = +2.4 右夜光キノコ水路通過 → x = -3.8 左浮石橋移動）
  - 発火条件式:
      `!stage3OwlCurtainSealed && startledSealedCount === 0 && sneakPassCount >= 2` により
      `stage3MoonBridgeOpen === true` となり `ez <= -95.2` 到達
  - 到達状態ID:
      `STATE_MOON_SILENT_AURORA`
  - 発生する構造変化:
      左ルートの「月影の浮石橋（5基の夜光浮石）」のみが物理的に浮上して開通し（中央階段・右結晶坂は沈下維持）、13本の大水晶群が青緑〜月白色の静寂オーロラ発光へ遷移する。

Case 3（明かり照射突破・目標成立状態②）:
  - 具体的入力値:
      割れ目タップ 9か所（fireflyCount = 20 >= 18）、
      明かり好き生きもの #0（モグラ）と #2（大ガエル）へランタン光束ドラッグ照射（power=1.3 → exposure >= 0.65）＋タップで仲間化（lightLoverFriends = 2, startledSealedCount = 0）→ 中央座標 x = 0.0 を前進
  - 発火条件式:
      `fireflyCount >= 18 && lightLoverFriends >= 2 && startledSealedCount <= 1` により
      `stage3SolarStairOpen === true`（かつ `!stage3RainbowSlopeOpen`）となり `ez <= -95.2` 到達
  - 到達状態ID:
      `STATE_SOLAR_GOLD_CROWN`
  - 発生する構造変化:
      中央の「黄金の正面大階段（6段）」がせり上がって開通し、13本の大水晶群と広間全体が琥珀〜黄金色の太陽共鳴光で脈動する。

Case 4（明暗使い分け＆4色宝石・大行列コンプリート目標成立状態③）:
  - 具体的入力値:
      割れ目タップ 14か所（fireflyCount = 30 >= 24）、明かり好き3体を照射仲間化＋まぶしがり3体を薄明かり近接タップで仲間化（friends = 6 >= 5）、4色すべての宝石計8個以上タップ回収 → 右座標 x = +3.8 を前進
  - 発火条件式:
      `friendsOrder.length >= 5 && distinctColors === 4 && totalGems >= 8 && fireflyCount >= 24 && startledSealedCount === 0`
      により `stage3RainbowSlopeOpen === true` となり `ez <= -95.2` 到達
  - 到達状態ID:
      `STATE_RAINBOW_PARADE_FINALE`
  - 発生する構造変化:
      右ルートの「虹色の隠し結晶坂」が出現して開通し、1列行列だった仲間たちが大水晶の周囲半径3.15mの円陣ダンス隊形へ再配置され、13本の大水晶が七色プリズム回転発光し各仲間タップで合奏が鳴る。

================================================================================
【2. 全マテリアル素材名・使用マップ（map／bumpMap／roughnessMap）対応表】
--------------------------------------------------------------------------------
素材名 (Material Key)    | 対象オブジェクト                         | map (解像度)              | bumpMap        | roughnessMap
------------------------|------------------------------------------|---------------------------|----------------|---------------
caveGround              | 3段階連続洞窟地面メッシュ                | caveGround.map (1024x1024)| 同一生成(1024) | 同一生成(1024)
caveRock                | 洞窟岩壁・柱・鍾乳石65個・岩扉・割れ目枠 | caveRock.map (512x512)    | 同一生成(512)  | 同一生成(512)
bridgeStone             | せり上がる石橋・黄金階段・祭壇台座・浮輪 | caveArchStone.map (512)   | 同一生成(512)  | 同一生成(512)
raftWood                | 木組みのいかだ・可動オール・桟橋・丸太門 | woodPlank.map (512x512)   | 同一生成(512)  | 同一生成(512)
lanternBrass            | ランタン真鍮蓋・底枠・取っ手リング       | agedBrass.map (512x512)   | 同一生成(512)  | 同一生成(512)
lanternGlass            | ランタンガラス瓶（Physical・環境反射）   | glassCrystal.map (512)    | 同一生成(512)  | 同一生成(512)
lakeWater               | 地底湖反射水面メッシュ（Physical）       | waterRipple.map (512x512) | 同一生成(512)  | 同一生成(512)
backpackCloth           | 光る膨張リュック本体（布織り＋内部発光） | backpackCloth.map (512)   | 同一生成(512)  | 同一生成(512)
explorerCloak           | 探検家のマント服（Lathe回転体）          | cloakCloth.map (512x512)  | 同一生成(512)  | 同一生成(512)
explorerHat             | 探検家の丸つば帽子・リュック蓋・くちばし | hatCloth.map (512x512)    | 同一生成(512)  | 同一生成(512)
explorerSkin            | 探検家の顔・手・モグラ鼻先               | explorerSkin.map (512)    | 同一生成(512)  | 同一生成(512)
eyeDark                 | 探検家と生きもの6種の瞳                  | caveRock.map (512x512)    | 同一生成(512)  | 同一生成(512)
gemAmber                | 琥珀トパーズ宝石3個・リュック装着石・坂  | gemAmber.map (512x512)    | 同一生成(512)  | 同一生成(512)
gemEmerald              | 翠エメラルド宝石3個・リュック装着石・坂  | gemEmerald.map (512x512)  | 同一生成(512)  | 同一生成(512)
gemSapphire             | 蒼サファイア宝石3個・リュック装着石・坂  | gemSapphire.map (512x512) | 同一生成(512)  | 同一生成(512)
gemRose                 | 桃クォーツ宝石3個・リュック装着石・坂    | gemRose.map (512x512)     | 同一生成(512)  | 同一生成(512)
gateCrystalBase         | 分岐ゲート水晶6基＋大水晶群13本（計19本）| crystalNeutral.map (512)  | 同一生成(512)  | 同一生成(512)
mushroomCapRed          | ぽっちゃりモグラの丸傘キノコ帽子         | mushroomCap.map (512x512) | 同一生成(512)  | 同一生成(512)
nightMushroomBiolum     | 夜光丸傘キノコ18株・月影の浮石橋5基      | nightMushroom.map (512)   | 同一生成(512)  | 同一生成(512)
glowMoss                | 発光苔18株・カワウソ水草髪・シダ葉毛布   | glowMoss.map (512x512)    | 同一生成(512)  | 同一生成(512)
creatureMole            | 生きもの① ぽっちゃりモグラ本体          | moleFur.map (512x512)     | 同一生成(512)  | 同一生成(512)
creatureRabbitLizard    | 生きもの② 垂れ耳ウサギトカゲ本体・耳・尾| rabbitLizard.map (512)    | 同一生成(512)  | 同一生成(512)
creatureFrog            | 生きもの③ 軽石浮き輪の大ガエル本体      | frogSkin.map (512x512)    | 同一生成(512)  | 同一生成(512)
creatureOtter           | 生きもの④ 水草カツラのカワウソ本体      | otterFur.map (512x512)    | 同一生成(512)  | 同一生成(512)
creatureRockBear        | 生きもの⑤ 3匹肩車の小グマ岩精霊トリオ   | rockBear.map (512x512)    | 同一生成(512)  | 同一生成(512)
creatureOwlSquirrel     | 生きもの⑥ シダ葉毛布のフクロウモモンガ  | owlSquirrel.map (512x512) | 同一生成(512)  | 同一生成(512)
fireflyGlow             | Taichi粒子ほたる360個体＋ビン内ほたる36匹| gemAmber.map (512x512)    | 同一生成(512)  | 同一生成(512)
fireflyWing             | ビン内ほたる36匹の双葉羽メッシュ         | glassCrystal.map (512)    | 同一生成(512)  | 同一生成(512)
crackGlow               | 壁・岩柱の割れ目18か所の内部発光スリット | gemAmber.map (512x512)    | 同一生成(512)  | 同一生成(512)
shadowSilhouette        | 大きな影6体の投影シルエットメッシュ      | caveRock.map (512x512)    | 同一生成(512)  | 同一生成(512)
--------------------------------------------------------------------------------
（補助エフェクト用非PBR透過デカール：contactShadow＝接地部放射グラデーション接触影AO、
  lanternBeamCone＝照射光束ボリュームコーン、skyVault＝遠景天球OKLCH縦グラデーション）
================================================================================
*/
