/* ============================================================================
   js/town_bake.js — Zig comptime法の考え方に基づく初期化時確定データ生成モジュール（v3）
   ----------------------------------------------------------------------------
   【設計原則（Zig comptime法の移植）】
   1. 町の地形（北側丘陵段丘テラス含む）・海・個性化建物4棟・住民窓8か所・畑（個体ゆらぎ付き野菜16株＋
      花畑72株）・乾いた池（蓮5枚＋カエル6匹）・洗濯物（物干し3基12枚）・運動会広場（走者/応援6体＋
      玉入れ2基＋万国旗16枚）・安全避雷針7基・お祭り屋台3棟＆提灯16灯・巨大扇風機・色相明度多様化
      3樹種クラスター木立36本・自然割石群生90個・立体草束220株・横桟連結木柵48本・有機水たまり10個・
      複合遠景島嶼6基・3層独立山塊群・遠景積雲バンド7群・前景フレーミング＆沿岸中高度旋回カモメ3羽の
      全配置と、各場所の「雨および稲妻への反応ルール」を、ゲーム開始前の初期化フェーズ（comptime相当）で
      決定論的シードPRNGにより一括手続き生成し、deepFreezeで完全不変データとして確定させる。
   2. 雲の水量（0.00〜1.00）に応じた段階（乾燥・第1段階：霧雨・第2段階：大雨と虹・第3段階：かみなり雲）
      および1%刻み101要素の O(1) ルックアップテーブル（WATER_STAGE_LUT）を初期化時に確定・凍結する。
   ============================================================================ */

(function (global) {
  'use strict';

  const Amefuri = (global.Amefuri = global.Amefuri || {});

  function createSeededRNG(seed) {
    let a = seed >>> 0;
    return function nextRand() {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function deepFreeze(obj) {
    if (obj === null || typeof obj !== 'object' || Object.isFrozen(obj)) {
      return obj;
    }
    Object.freeze(obj);
    const keys = Object.keys(obj);
    for (let i = 0; i < keys.length; i++) {
      deepFreeze(obj[keys[i]]);
    }
    return obj;
  }

  function bakeComptimeWorld() {
    const rng = createSeededRNG(20261229);
    const TAU = Math.PI * 2;

    // -------------------------------------------------------------------------
    // 1. 雲の水量→雨・雷段階テーブル & 101要素 O(1) LUT の comptime 確定
    // -------------------------------------------------------------------------
    const CLOUD_STAGE_TABLE = [
      {
        id: 'STAGE_0_DRY',
        stageNumber: 0,
        minWater: 0.0,
        maxWater: 0.08,
        cloudScaleXZ: 0.92,
        cloudScaleY: 0.88,
        oklchL: 0.93,
        oklchC: 0.014,
        oklchH: 238,
        coreGlow: 0.0,
        rainDropCount: 0,
        rainSpeed: 0.0,
        rainRadius: 1.7,
        dropThickness: 0.0,
        blessingRatePerSec: 0.0,
        mischiefRatePerSec: 0.0,
        waterCostPerSec: 0.0,
        canSpawnRainbow: false,
        canDrawLightning: false
      },
      {
        id: 'STAGE_1_MIST',
        stageNumber: 1,
        minWater: 0.08,
        maxWater: 0.38,
        cloudScaleXZ: 1.18,
        cloudScaleY: 1.08,
        oklchL: 0.84,
        oklchC: 0.024,
        oklchH: 242,
        coreGlow: 0.0,
        rainDropCount: 96,
        rainSpeed: 5.8,
        rainRadius: 2.35,
        dropThickness: 0.72,
        blessingRatePerSec: 0.28,
        mischiefRatePerSec: 0.22,
        waterCostPerSec: 0.075,
        canSpawnRainbow: false,
        canDrawLightning: false
      },
      {
        id: 'STAGE_2_HEAVY_RAIN',
        stageNumber: 2,
        minWater: 0.38,
        maxWater: 0.76,
        cloudScaleXZ: 1.62,
        cloudScaleY: 1.44,
        oklchL: 0.62,
        oklchC: 0.042,
        oklchH: 250,
        coreGlow: 0.06,
        rainDropCount: 230,
        rainSpeed: 12.2,
        rainRadius: 3.35,
        dropThickness: 1.15,
        blessingRatePerSec: 0.66,
        mischiefRatePerSec: 0.64,
        waterCostPerSec: 0.115,
        canSpawnRainbow: true,
        canDrawLightning: false
      },
      {
        id: 'STAGE_3_THUNDER',
        stageNumber: 3,
        minWater: 0.76,
        maxWater: 1.01,
        cloudScaleXZ: 2.04,
        cloudScaleY: 1.76,
        oklchL: 0.44,
        oklchC: 0.056,
        oklchH: 258,
        coreGlow: 0.85,
        rainDropCount: 320,
        rainSpeed: 15.0,
        rainRadius: 3.85,
        dropThickness: 1.38,
        blessingRatePerSec: 0.88,
        mischiefRatePerSec: 0.86,
        waterCostPerSec: 0.135,
        canSpawnRainbow: true,
        canDrawLightning: true
      }
    ];

    const WATER_STAGE_LUT = new Array(101);
    for (let pct = 0; pct <= 100; pct++) {
      const w = pct / 100;
      let stage = CLOUD_STAGE_TABLE[0];
      for (let s = 0; s < CLOUD_STAGE_TABLE.length; s++) {
        if (w >= CLOUD_STAGE_TABLE[s].minWater && w < CLOUD_STAGE_TABLE[s].maxWater) {
          stage = CLOUD_STAGE_TABLE[s];
          break;
        }
      }
      const smoothScaleXZ = +(0.92 + Math.pow(w, 0.86) * 1.16).toFixed(4);
      const smoothScaleY = +(0.88 + Math.pow(w, 0.88) * 0.90).toFixed(4);
      const smoothL = +(0.93 - Math.pow(w, 0.92) * 0.50).toFixed(4);
      const smoothC = +(0.014 + w * 0.044).toFixed(4);
      const smoothH = +(238 + w * 20).toFixed(2);
      const coreGlow = w >= 0.72 ? +(((w - 0.72) / 0.28) * 0.92).toFixed(4) : 0;

      WATER_STAGE_LUT[pct] = {
        percent: pct,
        water: w,
        stageId: stage.id,
        stageNumber: stage.stageNumber,
        scaleXZ: smoothScaleXZ,
        scaleY: smoothScaleY,
        oklchL: smoothL,
        oklchC: smoothC,
        oklchH: smoothH,
        coreGlow: coreGlow,
        rainDropCount: stage.rainDropCount,
        rainSpeed: stage.rainSpeed,
        rainRadius: stage.rainRadius,
        dropThickness: stage.dropThickness,
        blessingRatePerSec: stage.blessingRatePerSec,
        mischiefRatePerSec: stage.mischiefRatePerSec,
        waterCostPerSec: stage.waterCostPerSec,
        canSpawnRainbow: stage.canSpawnRainbow,
        canDrawLightning: stage.canDrawLightning
      };
    }

    // -------------------------------------------------------------------------
    // 2. 海エリアと北側段丘テラス仕様
    // -------------------------------------------------------------------------
    const SEA_CONFIG = {
      centerX: -11.6,
      centerZ: 0.0,
      width: 14.5,
      depth: 28.0,
      shorelineX: -4.9,
      forgivingAbsorbX: -3.3,
      absorbRateBasePerSec: 0.34,
      absorbRateDeepBonus: 0.22,
      cloudCruiseY: 4.35,
      lighthousePos: { x: -5.5, y: 0.0, z: -8.2 },
      pierPos: { x: -5.9, y: 0.08, z: 1.6 },
      boatAnchor: { x: -9.6, y: -0.04, z: 4.2 }
    };

    const TERRACE_CONFIG = {
      minX: -4.55,
      maxX: 6.45,
      minZ: -11.2,
      maxZ: -6.42,
      elevationY: 0.32,
      stairCenterX: 1.7,
      stairHalfWidth: 0.92,
      stairSouthZ: -5.56
    };

    // -------------------------------------------------------------------------
    // 3. 家屋4棟と「窓から見える住民の顔（ニコニコ／プンプン）」全8窓
    // -------------------------------------------------------------------------
    const HOUSES = [
      {
        id: 'house_farm_west',
        x: -1.6,
        z: -8.3,
        rotY: 0.14,
        width: 3.5,
        height: 2.35,
        depth: 2.7,
        roofStyle: 'terracotta',
        wallTint: 'cream',
        variant: 'barn_wing'
      },
      {
        id: 'house_north_mid',
        x: 3.1,
        z: -8.5,
        rotY: -0.08,
        width: 3.7,
        height: 2.45,
        depth: 2.75,
        roofStyle: 'cobalt',
        wallTint: 'warm_ivory',
        variant: 'dormer_chimney'
      },
      {
        id: 'house_east_laundry',
        x: 8.6,
        z: -5.4,
        rotY: -0.62,
        width: 3.6,
        height: 2.4,
        depth: 2.7,
        roofStyle: 'moss_slate',
        wallTint: 'ochre_cream',
        variant: 'pergola_laundry'
      },
      {
        id: 'house_southeast_sports',
        x: 9.1,
        z: 1.1,
        rotY: -1.05,
        width: 3.6,
        height: 2.35,
        depth: 2.7,
        roofStyle: 'ochre_tile',
        wallTint: 'cream',
        variant: 'cupola_bench'
      }
    ];

    const RESIDENT_WINDOWS = [];
    const windowLinkDefs = [
      { blessingZones: ['farm'], mischiefZones: ['laundry'], hatHue: 28 },
      { blessingZones: ['farm', 'pond'], mischiefZones: ['laundry'], hatHue: 145 },
      { blessingZones: ['farm'], mischiefZones: ['laundry'], hatHue: 250 },
      { blessingZones: ['farm', 'pond'], mischiefZones: ['laundry', 'sports'], hatHue: 65 },
      { blessingZones: ['pond'], mischiefZones: ['laundry'], hatHue: 345 },
      { blessingZones: ['farm', 'pond'], mischiefZones: ['laundry', 'sports'], hatHue: 195 },
      { blessingZones: ['pond'], mischiefZones: ['sports'], hatHue: 42 },
      { blessingZones: ['pond', 'farm'], mischiefZones: ['sports'], hatHue: 295 }
    ];

    for (let hIdx = 0; hIdx < HOUSES.length; hIdx++) {
      const h = HOUSES[hIdx];
      const cosR = Math.cos(h.rotY);
      const sinR = Math.sin(h.rotY);
      const localZ = h.depth * 0.5 + 0.08;
      const baseElev = hIdx < 2 ? TERRACE_CONFIG.elevationY : 0.0;
      for (let slot = 0; slot < 2; slot++) {
        const wIdx = hIdx * 2 + slot;
        const localX = slot === 0 ? -0.88 : 0.88;
        const wx = +(h.x + localX * cosR + localZ * sinR).toFixed(3);
        const wz = +(h.z - localX * sinR + localZ * cosR).toFixed(3);
        const link = windowLinkDefs[wIdx];
        RESIDENT_WINDOWS.push({
          index: wIdx,
          id: 'window_' + wIdx,
          houseId: h.id,
          houseIndex: hIdx,
          localX: localX,
          localY: 1.24,
          localZ: localZ,
          worldX: wx,
          worldY: +(1.24 + baseElev).toFixed(3),
          worldZ: wz,
          rotY: h.rotY,
          blessingZones: link.blessingZones,
          mischiefZones: link.mischiefZones,
          shirtHue: link.hatHue
        });
      }
    }

    // -------------------------------------------------------------------------
    // 4. 4大スポットの配置と「雨への反応」comptime定義
    //    野菜16株に ±0.08m の植え付けゆらぎ・成熟スケール差 (0.85〜1.16)・傾き差 (±0.08 rad) を付与
    // -------------------------------------------------------------------------
    const VEGETABLE_SLOTS = [];
    const vegTypes = ['tomato', 'carrot', 'pumpkin', 'cabbage'];
    const farmCenter = { x: -1.4, z: -3.9 };
    for (let row = 0; row < 4; row++) {
      const baseRz = farmCenter.z - 1.32 + row * 0.88;
      const vType = vegTypes[row];
      for (let col = 0; col < 4; col++) {
        const baseRx = farmCenter.x - 1.56 + col * 1.04;
        const jx = (rng() - 0.5) * 0.16;
        const jz = (rng() - 0.5) * 0.16;
        VEGETABLE_SLOTS.push({
          index: row * 4 + col,
          row: row,
          col: col,
          vegType: vType,
          x: +(baseRx + jx).toFixed(3),
          y: 0.16,
          z: +(baseRz + jz).toFixed(3),
          bloomThreshold: +((row * 4 + col) / 18 * 0.72 + 0.08).toFixed(3),
          rotY: +(rng() * TAU).toFixed(3),
          matureScale: +(0.85 + rng() * 0.31).toFixed(3),
          tiltX: +((rng() - 0.5) * 0.16).toFixed(3),
          tiltZ: +((rng() - 0.5) * 0.16).toFixed(3)
        });
      }
    }

    const FLOWER_SLOTS = [];
    const flowerPalettes = [
      { l: 0.66, c: 0.21, h: 18 },
      { l: 0.76, c: 0.18, h: 82 },
      { l: 0.64, c: 0.19, h: 325 },
      { l: 0.64, c: 0.16, h: 265 },
      { l: 0.84, c: 0.10, h: 92 }
    ];
    for (let i = 0; i < 72; i++) {
      const ring = i < 40 ? 0 : 1;
      const angle = (i / (ring === 0 ? 40 : 32)) * TAU + rng() * 0.22;
      const radX = (ring === 0 ? 2.75 : 3.65) + (rng() - 0.5) * 0.75;
      const radZ = (ring === 0 ? 2.15 : 2.95) + (rng() - 0.5) * 0.65;
      const fx = +(farmCenter.x + Math.cos(angle) * radX).toFixed(3);
      const fz = +(farmCenter.z + Math.sin(angle) * radZ).toFixed(3);
      const pal = flowerPalettes[i % flowerPalettes.length];
      FLOWER_SLOTS.push({
        index: i,
        x: fx,
        z: fz,
        rotY: +(rng() * TAU).toFixed(3),
        scale: +(0.82 + rng() * 0.42).toFixed(3),
        unlockAtFarmLevel: +(0.22 + (i / 72) * 0.76).toFixed(3),
        colorOKLCH: pal
      });
    }

    const pondCenter = { x: -1.1, z: 4.5 };
    const LILY_PADS = [
      { x: pondCenter.x - 0.72, z: pondCenter.z - 0.45, r: 0.44, rotY: 0.5, hasLotus: true },
      { x: pondCenter.x + 0.68, z: pondCenter.z - 0.52, r: 0.40, rotY: 1.9, hasLotus: false },
      { x: pondCenter.x - 0.15, z: pondCenter.z + 0.62, r: 0.48, rotY: 3.4, hasLotus: true },
      { x: pondCenter.x + 0.85, z: pondCenter.z + 0.38, r: 0.38, rotY: 4.7, hasLotus: false },
      { x: pondCenter.x - 0.92, z: pondCenter.z + 0.35, r: 0.39, rotY: 2.6, hasLotus: true }
    ];

    const FROG_PERCHES = [
      { index: 0, x: LILY_PADS[0].x, z: LILY_PADS[0].z, onPad: 0, rotY: 0.4, returnThreshold: 0.18, pitchHz: 290 },
      { index: 1, x: LILY_PADS[2].x, z: LILY_PADS[2].z, onPad: 2, rotY: -0.3, returnThreshold: 0.33, pitchHz: 340 },
      { index: 2, x: LILY_PADS[1].x, z: LILY_PADS[1].z, onPad: 1, rotY: 0.8, returnThreshold: 0.48, pitchHz: 385 },
      { index: 3, x: pondCenter.x - 1.78, z: pondCenter.z + 1.15, onPad: -1, rotY: 0.65, returnThreshold: 0.63, pitchHz: 432 },
      { index: 4, x: LILY_PADS[3].x, z: LILY_PADS[3].z, onPad: 3, rotY: -0.75, returnThreshold: 0.78, pitchHz: 488 },
      { index: 5, x: pondCenter.x + 1.72, z: pondCenter.z + 1.22, onPad: -1, rotY: -0.55, returnThreshold: 0.92, pitchHz: 545 }
    ];

    const laundryCenter = { x: 4.7, z: -4.1 };
    const LAUNDRY_RACKS = [];
    const LAUNDRY_GARMENTS = [];
    const garmentColors = [
      { l: 0.84, c: 0.022, h: 88 },
      { l: 0.70, c: 0.145, h: 226 },
      { l: 0.72, c: 0.155, h: 352 },
      { l: 0.78, c: 0.155, h: 86 }
    ];
    for (let r = 0; r < 3; r++) {
      const rx = +(laundryCenter.x - 0.35 + (r % 2) * 0.85).toFixed(3);
      const rz = +(laundryCenter.z - 1.25 + r * 1.25).toFixed(3);
      const rotY = r === 1 ? 0.12 : -0.08;
      LAUNDRY_RACKS.push({
        index: r,
        x: rx,
        z: rz,
        rotY: rotY,
        spanWidth: 2.55,
        barY: 1.48
      });
      for (let g = 0; g < 4; g++) {
        const localX = -0.87 + g * 0.58;
        const kind = g % 3 === 0 ? 'shirt' : g % 3 === 1 ? 'towel' : 'dress';
        LAUNDRY_GARMENTS.push({
          index: r * 4 + g,
          rackIndex: r,
          localX: +localX.toFixed(3),
          barY: 1.45,
          kind: kind,
          dryColorOKLCH: garmentColors[(r + g) % garmentColors.length],
          phaseOffset: +(rng() * TAU).toFixed(3)
        });
      }
    }

    const sportsCenter = { x: 4.9, z: 4.6 };
    const SPORTS_RUNNERS = [];
    const teamColors = [
      { l: 0.58, c: 0.21, h: 26 },
      { l: 0.84, c: 0.03, h: 245 }
    ];
    for (let i = 0; i < 6; i++) {
      const isRunner = i < 4;
      const baseAngle = (i / (isRunner ? 4 : 2)) * TAU;
      SPORTS_RUNNERS.push({
        index: i,
        role: isRunner ? 'runner' : 'cheerer',
        baseAngle: +baseAngle.toFixed(3),
        trackRadiusX: isRunner ? 2.25 : 3.05,
        trackRadiusZ: isRunner ? 1.65 : 2.25,
        speedRad: isRunner ? +(1.28 + (i % 2) * 0.18).toFixed(3) : 0,
        anchorX: +(sportsCenter.x + (i === 4 ? -2.95 : 2.95)).toFixed(3),
        anchorZ: +(sportsCenter.z - 1.45).toFixed(3),
        teamOKLCH: teamColors[i % 2]
      });
    }

    const SPOT_REACTION_DEFS = {
      farm: {
        id: 'farm',
        reactionType: 'BLESSING',
        centerX: farmCenter.x,
        centerZ: farmCenter.z,
        hitRadius: 3.55,
        moistureGainScale: 1.0,
        stageThresholds: [0.15, 0.42, 0.72, 0.96],
        linkedWindows: [0, 1, 2, 3, 5],
        happyWeight: 0.56
      },
      pond: {
        id: 'pond',
        reactionType: 'BLESSING',
        centerX: pondCenter.x,
        centerZ: pondCenter.z,
        hitRadius: 3.35,
        moistureGainScale: 1.05,
        stageThresholds: [0.18, 0.48, 0.78, 0.95],
        linkedWindows: [1, 3, 4, 6, 7],
        happyWeight: 0.54
      },
      laundry: {
        id: 'laundry',
        reactionType: 'MISCHIEF',
        centerX: laundryCenter.x,
        centerZ: laundryCenter.z,
        hitRadius: 3.35,
        wetnessGainScale: 1.05,
        soakedThreshold: 0.55,
        linkedWindows: [2, 3, 4, 5],
        angryWeight: 0.62
      },
      sports: {
        id: 'sports',
        reactionType: 'MISCHIEF',
        centerX: sportsCenter.x,
        centerZ: sportsCenter.z,
        hitRadius: 3.65,
        wetnessGainScale: 1.05,
        haltedThreshold: 0.55,
        linkedWindows: [3, 5, 6, 7],
        angryWeight: 0.62
      }
    };

    const SAFE_LIGHTNING_TARGETS = [
      { id: 'windmill_rod', kind: 'windmill', x: -4.1, topY: 4.87, z: -7.1, attractRadius: 3.8 },
      { id: 'lamp_nw', kind: 'streetlamp', x: 0.3, topY: 2.55, z: -1.55, attractRadius: 2.9 },
      { id: 'lamp_ne', kind: 'streetlamp', x: 3.1, topY: 2.55, z: -1.55, attractRadius: 2.9 },
      { id: 'lamp_sw', kind: 'streetlamp', x: 0.3, topY: 2.55, z: 1.65, attractRadius: 2.9 },
      { id: 'lamp_se', kind: 'streetlamp', x: 3.1, topY: 2.55, z: 1.65, attractRadius: 2.9 },
      { id: 'yagura_north', kind: 'festival_pole', x: 1.7, topY: 3.25, z: -2.35, attractRadius: 3.1 },
      { id: 'yagura_south', kind: 'festival_pole', x: 1.7, topY: 3.25, z: 2.35, attractRadius: 3.1 }
    ];

    const PROTECTED_LIVING_ZONES = [
      { id: 'protect_sports_people', x: sportsCenter.x, z: sportsCenter.z, safeRadius: 3.45 },
      { id: 'protect_pond_frogs', x: pondCenter.x, z: pondCenter.z, safeRadius: 2.95 },
      { id: 'protect_house_0', x: HOUSES[0].x, z: HOUSES[0].z + 1.1, safeRadius: 2.45 },
      { id: 'protect_house_1', x: HOUSES[1].x, z: HOUSES[1].z + 1.1, safeRadius: 2.45 },
      { id: 'protect_house_2', x: HOUSES[2].x - 0.8, z: HOUSES[2].z + 0.6, safeRadius: 2.45 },
      { id: 'protect_house_3', x: HOUSES[3].x - 0.9, z: HOUSES[3].z + 0.3, safeRadius: 2.45 }
    ];

    const CLIMAX_CONFIG = {
      festivalPlaza: {
        centerX: 1.7,
        centerZ: 0.05,
        blessingScoreThreshold: 1.0,
        minHappyWindows: 5,
        stalls: [
          { id: 'stall_west', x: 0.25, z: -0.05, rotY: 0.35, awningHue: 25 },
          { id: 'stall_east', x: 3.15, z: -0.05, rotY: -0.35, awningHue: 215 },
          { id: 'stall_north', x: 1.70, z: -1.35, rotY: 0.0, awningHue: 345 }
        ],
        dancersCount: 6,
        lanternCount: 16
      },
      giantFan: {
        baseX: 8.15,
        baseY: 0.0,
        baseZ: -1.85,
        rotY: Math.PI * 0.5,
        mischiefScoreThreshold: 1.0,
        minAngryWindows: 5,
        windPushMinX: -3.4,
        windPushMaxZ: 5.4,
        windForcePerSec: 8.8,
        calmDownBlessingNeeded: 0.45
      },
      rainbow: {
        centerX: 2.1,
        centerZ: -0.2,
        archRadius: 8.8,
        tubeRadius: 0.16,
        rotY: -0.38,
        heavyRainNeeded: 0.85
      }
    };

    const PUDDLE_SLOTS = [
      { x: 1.65, z: -0.15, rx: 0.85, rz: 0.62, rotY: 0.3, shapeVariant: 0, zone: 'any' },
      { x: 0.45, z: 1.05, rx: 0.65, rz: 0.48, rotY: 1.1, shapeVariant: 1, zone: 'pond' },
      { x: 2.85, z: -1.15, rx: 0.72, rz: 0.52, rotY: 2.2, shapeVariant: 2, zone: 'laundry' },
      { x: -0.15, z: -1.95, rx: 0.68, rz: 0.50, rotY: 0.8, shapeVariant: 0, zone: 'farm' },
      { x: 4.35, z: -3.15, rx: 0.82, rz: 0.58, rotY: 1.7, shapeVariant: 1, zone: 'laundry' },
      { x: 5.45, z: -4.95, rx: 0.74, rz: 0.52, rotY: 2.8, shapeVariant: 2, zone: 'laundry' },
      { x: 4.25, z: 3.75, rx: 0.92, rz: 0.64, rotY: 0.5, shapeVariant: 0, zone: 'sports' },
      { x: 5.85, z: 5.25, rx: 0.88, rz: 0.60, rotY: 1.9, shapeVariant: 1, zone: 'sports' },
      { x: -2.85, z: 2.15, rx: 0.66, rz: 0.46, rotY: 2.5, shapeVariant: 2, zone: 'pond' },
      { x: 2.35, z: 2.65, rx: 0.70, rz: 0.50, rotY: 1.4, shapeVariant: 0, zone: 'sports' }
    ];

    function isInsideBusySpot(x, z, pad) {
      if (x < SEA_CONFIG.shorelineX + 0.8) return true;
      if (Math.hypot(x - farmCenter.x, z - farmCenter.z) < 3.1 + pad) return true;
      if (Math.hypot(x - pondCenter.x, z - pondCenter.z) < 2.9 + pad) return true;
      if (Math.hypot(x - laundryCenter.x, z - laundryCenter.z) < 2.5 + pad) return true;
      if (Math.hypot(x - sportsCenter.x, z - sportsCenter.z) < 3.45 + pad) return true;
      if (Math.hypot(x - 1.7, z - 0.05) < 2.35 + pad) return true;
      for (let i = 0; i < HOUSES.length; i++) {
        if (Math.hypot(x - HOUSES[i].x, z - HOUSES[i].z) < 2.55 + pad) return true;
      }
      return false;
    }

    // 木々36本（広葉樹20＋海岸糸杉10＋花果樹6）：色相幅 -20°〜+22°・明度差・樹冠広がり差を付与
    const rawTreeSpecs = [
      // 花果樹 6本（家屋脇・畑近くの彩り果樹）
      { x: 0.68, z: -7.75, scale: 0.86, species: 'fruit' },
      { x: 5.55, z: -7.85, scale: 0.90, species: 'fruit' },
      { x: -4.10, z: -1.55, scale: 0.84, species: 'fruit' },
      { x: 7.05, z: -2.95, scale: 0.88, species: 'fruit' },
      { x: 7.45, z: 3.55, scale: 0.85, species: 'fruit' },
      { x: 1.55, z: 7.65, scale: 0.86, species: 'fruit' },

      // 北西岬・風車裏クラスター（広葉樹3＋糸杉2）
      { x: -4.28, z: -10.15, scale: 1.10, species: 'cypress' },
      { x: -3.35, z: -10.85, scale: 1.24, species: 'broadleaf' },
      { x: -2.20, z: -11.25, scale: 1.16, species: 'cypress' },
      { x: -1.05, z: -11.05, scale: 0.96, species: 'broadleaf' },
      { x: -4.15, z: -9.05, scale: 0.92, species: 'broadleaf' },

      // 北中央段丘背後クラスター（広葉樹3＋糸杉2）
      { x: 1.75, z: -11.35, scale: 1.22, species: 'broadleaf' },
      { x: 2.95, z: -11.55, scale: 1.20, species: 'cypress' },
      { x: 4.15, z: -11.25, scale: 1.06, species: 'broadleaf' },
      { x: 5.25, z: -10.95, scale: 0.94, species: 'broadleaf' },
      { x: 6.15, z: -10.45, scale: 1.12, species: 'cypress' },

      // 北東〜東丘陵クラスターA（広葉樹4＋糸杉2）
      { x: 8.15, z: -9.45, scale: 1.16, species: 'cypress' },
      { x: 9.25, z: -8.95, scale: 1.28, species: 'broadleaf' },
      { x: 10.45, z: -8.15, scale: 1.06, species: 'broadleaf' },
      { x: 11.35, z: -6.95, scale: 1.22, species: 'cypress' },
      { x: 11.75, z: -5.65, scale: 0.98, species: 'broadleaf' },
      { x: 10.75, z: -6.45, scale: 0.92, species: 'broadleaf' },

      // 東外周クラスターB（広葉樹5＋糸杉1）
      { x: 12.15, z: -3.35, scale: 1.28, species: 'broadleaf' },
      { x: 12.55, z: -2.05, scale: 1.16, species: 'cypress' },
      { x: 12.35, z: -0.75, scale: 1.06, species: 'broadleaf' },
      { x: 11.85, z: 0.45, scale: 0.92, species: 'broadleaf' },
      { x: 12.35, z: 2.15, scale: 1.22, species: 'broadleaf' },
      { x: 11.55, z: -1.45, scale: 0.95, species: 'broadleaf' },

      // 南東丘陵クラスターC（広葉樹3＋糸杉2）
      { x: 11.75, z: 4.25, scale: 1.24, species: 'cypress' },
      { x: 11.05, z: 5.65, scale: 1.15, species: 'broadleaf' },
      { x: 10.05, z: 7.05, scale: 1.26, species: 'broadleaf' },
      { x: 8.95, z: 8.15, scale: 1.10, species: 'cypress' },
      { x: 7.85, z: 8.85, scale: 0.94, species: 'broadleaf' },

      // 南西海岸岬の小木立クラスターD（広葉樹2＋糸杉1）
      { x: -3.55, z: 8.85, scale: 1.08, species: 'broadleaf' },
      { x: -4.15, z: 7.85, scale: 1.14, species: 'cypress' },
      { x: -2.65, z: 9.35, scale: 0.92, species: 'broadleaf' }
    ];

    const TREE_INSTANCES = rawTreeSpecs.map((ts, idx) => ({
      index: idx,
      x: ts.x,
      z: ts.z,
      scale: ts.scale,
      species: ts.species,
      rotY: +((idx * 1.93 + rng() * 1.2) % TAU).toFixed(3),
      hueShift: +(-20 + rng() * 42).toFixed(2),
      lightnessShift: +((rng() - 0.5) * 0.14).toFixed(3),
      crownSpread: +(0.88 + rng() * 0.28).toFixed(3)
    }));

    // 自然割石 90個
    const STONE_INSTANCES = [];
    const pondRockClusterAngles = [0.18, 0.76, 1.48, 2.05, 2.82, 3.46, 4.18, 5.02, 5.68];
    for (let i = 0; i < 28; i++) {
      const cIdx = i % pondRockClusterAngles.length;
      const memberIdx = Math.floor(i / pondRockClusterAngles.length);
      const baseA = pondRockClusterAngles[cIdx];
      const a = baseA + (memberIdx - 1) * 0.11 + (rng() - 0.5) * 0.08;
      const r = 2.48 + (memberIdx % 2) * 0.22 + (rng() - 0.5) * 0.18;
      const isHeroRock = memberIdx === 0;
      const sBase = isHeroRock ? 0.34 + rng() * 0.18 : 0.18 + rng() * 0.16;
      STONE_INSTANCES.push({
        x: +(pondCenter.x + Math.cos(a) * r).toFixed(3),
        z: +(pondCenter.z + Math.sin(a) * r).toFixed(3),
        sx: +(sBase * (0.95 + rng() * 0.35)).toFixed(3),
        sy: +(sBase * (0.58 + rng() * 0.32)).toFixed(3),
        sz: +(sBase * (0.85 + rng() * 0.35)).toFixed(3),
        rotX: +((rng() - 0.5) * 0.38).toFixed(3),
        rotY: +(rng() * TAU).toFixed(3),
        rotZ: +((rng() - 0.5) * 0.38).toFixed(3),
        variant: i % 2
      });
    }
    const coastClusterZ = [-9.8, -7.4, -4.6, -1.8, 0.8, 3.5, 6.6, 9.6];
    for (let i = 0; i < 32; i++) {
      const cz = coastClusterZ[i % coastClusterZ.length] + (rng() - 0.5) * 1.15;
      const cx = SEA_CONFIG.shorelineX - 0.35 + (rng() - 0.35) * 1.25;
      const big = i % 4 === 0;
      const sBase = big ? 0.44 + rng() * 0.26 : 0.20 + rng() * 0.18;
      STONE_INSTANCES.push({
        x: +cx.toFixed(3),
        z: +cz.toFixed(3),
        sx: +(sBase * (1.0 + rng() * 0.35)).toFixed(3),
        sy: +(sBase * (0.55 + rng() * 0.38)).toFixed(3),
        sz: +(sBase * (0.88 + rng() * 0.32)).toFixed(3),
        rotX: +((rng() - 0.5) * 0.45).toFixed(3),
        rotY: +(rng() * TAU).toFixed(3),
        rotZ: +((rng() - 0.5) * 0.45).toFixed(3),
        variant: (i + 1) % 2
      });
    }
    const inlandRockAnchors = [
      { x: -3.6, z: -6.25 },
      { x: -0.4, z: -6.22 },
      { x: 3.4, z: -6.22 },
      { x: 5.9, z: -6.28 },
      { x: -4.2, z: -3.8 },
      { x: 6.9, z: -1.1 },
      { x: 8.8, z: 4.6 },
      { x: 0.8, z: 9.2 },
      { x: 5.6, z: 8.8 },
      { x: 10.6, z: -2.8 }
    ];
    for (let i = 0; i < 30; i++) {
      const anc = inlandRockAnchors[i % inlandRockAnchors.length];
      const sx = anc.x + (rng() - 0.5) * 1.1;
      const sz = anc.z + (rng() - 0.5) * 0.85;
      const sBase = (i % 3 === 0 ? 0.32 : 0.19) + rng() * 0.15;
      STONE_INSTANCES.push({
        x: +sx.toFixed(3),
        z: +sz.toFixed(3),
        sx: +(sBase * (0.95 + rng() * 0.32)).toFixed(3),
        sy: +(sBase * (0.56 + rng() * 0.30)).toFixed(3),
        sz: +(sBase * (0.88 + rng() * 0.30)).toFixed(3),
        rotX: +((rng() - 0.5) * 0.35).toFixed(3),
        rotY: +(rng() * TAU).toFixed(3),
        rotZ: +((rng() - 0.5) * 0.35).toFixed(3),
        variant: i % 2
      });
    }

    // 草束タフト 220株
    const GRASS_INSTANCES = [];
    let guard = 0;
    while (GRASS_INSTANCES.length < 220 && guard < 1800) {
      guard++;
      const gx = -4.2 + rng() * 16.5;
      const gz = -10.4 + rng() * 20.8;
      if (Math.hypot(gx - 2.2, gz) > 12.6) continue;
      if (isInsideBusySpot(gx, gz, -0.35)) continue;
      if (Math.abs(gx - 1.7) < 0.82 && Math.abs(gz) < 5.75) continue;
      if (Math.abs(gz - 0.05) < 0.76 && gx > -4.1 && gx < 7.3) continue;
      GRASS_INSTANCES.push({
        x: +gx.toFixed(3),
        z: +gz.toFixed(3),
        scale: +(0.76 + rng() * 0.68).toFixed(3),
        rotY: +(rng() * TAU).toFixed(3)
      });
    }

    // 木柵ポスト 48本 ＆ 上下2段の横桟レール連結
    const FENCE_POSTS = [];
    const FENCE_RAILS = [];
    for (let i = 0; i < 9; i++) {
      const fx = +(farmCenter.x - 2.4 + i * 0.6).toFixed(3);
      const fz = +(farmCenter.z - 2.15).toFixed(3);
      FENCE_POSTS.push({ x: fx, z: fz, rotY: 0 });
      if (i > 0) FENCE_RAILS.push({ a: i - 1, b: i });
    }
    for (let i = 1; i <= 7; i++) {
      const fx = +(farmCenter.x - 2.4).toFixed(3);
      const fz = +(farmCenter.z - 2.15 + i * 0.58).toFixed(3);
      const curIdx = FENCE_POSTS.length;
      FENCE_POSTS.push({ x: fx, z: fz, rotY: +(Math.PI * 0.5).toFixed(3) });
      FENCE_RAILS.push({ a: i === 1 ? 0 : curIdx - 1, b: curIdx });
    }
    const pastureRuns = [
      { count: 11, angStart: -Math.PI * 0.56, angEnd: -Math.PI * 0.24, radX: 9.75, radZ: 9.05 },
      { count: 10, angStart: -Math.PI * 0.14, angEnd: Math.PI * 0.16, radX: 10.25, radZ: 8.85 },
      { count: 11, angStart: Math.PI * 0.25, angEnd: Math.PI * 0.58, radX: 9.65, radZ: 8.95 }
    ];
    for (let rIdx = 0; rIdx < pastureRuns.length; rIdx++) {
      const run = pastureRuns[rIdx];
      const startPostIdx = FENCE_POSTS.length;
      for (let k = 0; k < run.count; k++) {
        const t = k / Math.max(1, run.count - 1);
        const ang = run.angStart + t * (run.angEnd - run.angStart);
        const fx = +(2.45 + Math.cos(ang) * run.radX).toFixed(3);
        const fz = +(Math.sin(ang) * run.radZ).toFixed(3);
        const curIdx = FENCE_POSTS.length;
        FENCE_POSTS.push({
          x: fx,
          z: fz,
          rotY: +(ang + Math.PI * 0.5).toFixed(3)
        });
        if (curIdx > startPostIdx) FENCE_RAILS.push({ a: curIdx - 1, b: curIdx });
      }
    }

    // -------------------------------------------------------------------------
    // 8. 空間3層レイヤー（複合遠景島嶼6基・遠景積雲バンド7群・沿岸中高度旋回カモメ3羽）
    // -------------------------------------------------------------------------
    const DISTANT_ISLANDS = [
      { x: -25.5, z: -18.5, rx: 6.2, ry: 2.6, rz: 4.8, rotY: 0.4, treeCount: 4, hasBeacon: true },
      { x: -31.5, z: -3.0, rx: 5.0, ry: 2.2, rz: 4.2, rotY: 1.2, treeCount: 3, hasBeacon: false },
      { x: -27.5, z: 14.5, rx: 7.2, ry: 3.0, rz: 5.4, rotY: -0.6, treeCount: 5, hasBeacon: false },
      { x: -6.5, z: -28.5, rx: 8.6, ry: 3.4, rz: 5.2, rotY: 0.15, treeCount: 5, hasBeacon: false },
      { x: 14.0, z: -27.5, rx: 9.2, ry: 3.6, rz: 5.6, rotY: -0.25, treeCount: 6, hasBeacon: true },
      { x: 26.5, z: -14.5, rx: 8.2, ry: 3.2, rz: 6.4, rotY: 0.85, treeCount: 4, hasBeacon: false }
    ];

    const DISTANT_CLOUDS = [
      { angle: -2.22, dist: 68, y: 6.8, scale: 2.8, speed: 0.0045 },
      { angle: -1.84, dist: 72, y: 7.8, scale: 3.4, speed: 0.0038 },
      { angle: -1.48, dist: 67, y: 6.6, scale: 2.7, speed: 0.0050 },
      { angle: -1.12, dist: 73, y: 8.2, scale: 3.6, speed: 0.0035 },
      { angle: -0.76, dist: 70, y: 7.1, scale: 3.0, speed: 0.0042 },
      { angle: -0.34, dist: 72, y: 7.5, scale: 2.9, speed: 0.0040 },
      { angle: 2.55, dist: 69, y: 6.9, scale: 2.8, speed: 0.0048 }
    ];

    // 左上隅密集を解消し、灯台・桟橋・沖合岩礁の上をゆったり大きく巡る沿岸中高度軌道
    const SEAGULL_ORBITS = [
      { centerX: -8.8, centerZ: -5.4, radiusX: 4.8, radiusZ: 3.4, baseY: 3.35, speed: 0.36, phase: 0.0 },
      { centerX: -10.6, centerZ: 3.8, radiusX: 4.4, radiusZ: 4.0, baseY: 2.85, speed: 0.31, phase: 2.2 },
      { centerX: -14.8, centerZ: -0.6, radiusX: 5.6, radiusZ: 4.5, baseY: 4.25, speed: 0.27, phase: 4.3 }
    ];

    return deepFreeze({
      bakedAtPhase: 'COMPTIME_INIT',
      seed: 20261229,
      CLOUD_STAGE_TABLE: CLOUD_STAGE_TABLE,
      WATER_STAGE_LUT: WATER_STAGE_LUT,
      SEA_CONFIG: SEA_CONFIG,
      TERRACE_CONFIG: TERRACE_CONFIG,
      HOUSES: HOUSES,
      RESIDENT_WINDOWS: RESIDENT_WINDOWS,
      VEGETABLE_SLOTS: VEGETABLE_SLOTS,
      FLOWER_SLOTS: FLOWER_SLOTS,
      LILY_PADS: LILY_PADS,
      FROG_PERCHES: FROG_PERCHES,
      LAUNDRY_RACKS: LAUNDRY_RACKS,
      LAUNDRY_GARMENTS: LAUNDRY_GARMENTS,
      SPORTS_RUNNERS: SPORTS_RUNNERS,
      SPOT_REACTION_DEFS: SPOT_REACTION_DEFS,
      SAFE_LIGHTNING_TARGETS: SAFE_LIGHTNING_TARGETS,
      PROTECTED_LIVING_ZONES: PROTECTED_LIVING_ZONES,
      CLIMAX_CONFIG: CLIMAX_CONFIG,
      PUDDLE_SLOTS: PUDDLE_SLOTS,
      TREE_INSTANCES: TREE_INSTANCES,
      STONE_INSTANCES: STONE_INSTANCES,
      GRASS_INSTANCES: GRASS_INSTANCES,
      FENCE_POSTS: FENCE_POSTS,
      FENCE_RAILS: FENCE_RAILS,
      DISTANT_ISLANDS: DISTANT_ISLANDS,
      DISTANT_CLOUDS: DISTANT_CLOUDS,
      SEAGULL_ORBITS: SEAGULL_ORBITS
    });
  }

  const TOWN_BAKE = bakeComptimeWorld();

  function lookupCloudStage(waterLevel) {
    const clamped = waterLevel < 0 ? 0 : waterLevel > 1 ? 1 : waterLevel;
    const idx = Math.round(clamped * 100);
    return TOWN_BAKE.WATER_STAGE_LUT[idx];
  }

  Amefuri.TOWN_BAKE = TOWN_BAKE;
  Amefuri.lookupCloudStage = lookupCloudStage;
})(typeof window !== 'undefined' ? window : globalThis);
