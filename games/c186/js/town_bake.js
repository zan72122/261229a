/* ============================================================================
   js/town_bake.js — Zig comptime法の考え方に基づく初期化時確定データ生成モジュール
   ----------------------------------------------------------------------------
   【設計原則（Zig comptime法の移植）】
   1. 町の地形・海・建物4棟・住民窓8か所・畑（野菜16株＋花畑72株）・乾いた池（蓮5枚＋カエル6匹）・
      洗濯物（物干し3基12枚）・運動会広場（走者/応援6体＋玉入れ2基＋万国旗16枚）・安全避雷針7基・
      お祭り屋台3棟＆提灯16灯・巨大扇風機・木36本・石90個・草220株・柵48本・水たまり10個の全配置と、
      各場所の「雨および稲妻への反応ルール」を、ゲーム開始前の初期化フェーズ（comptime相当）で
      決定論的シードPRNGにより一括手続き生成し、deepFreezeで完全不変データとして確定させる。
      実行フレーム中に配置やルールを再計算しない。
   2. 雲の水量（0.00〜1.00）に応じた段階（乾燥・第1段階：霧雨・第2段階：大雨と虹・第3段階：かみなり雲）
      および1%刻み101要素の O(1) ルックアップテーブル（WATER_STAGE_LUT）を初期化時に確定・凍結する。
   ============================================================================ */

(function (global) {
  'use strict';

  const Amefuri = (global.Amefuri = global.Amefuri || {});

  // 決定論的PRNG (Mulberry32) — 実行のたびに寸分違わぬ固定ワールドレイアウトをcomptime生成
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

  // 再帰的 Object.freeze — comptime確定データの実行時書き換えを言語レベルで禁止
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

    // 0%〜100% の各整数パーセントに対する連続補間済みパラメータを comptime で完全焼き込み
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
      // スケールと明度は水量に対して滑らかに連続増加させる（視覚的蓄積①）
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
    // 2. 海エリアと吸水判定ルール（寄せれば必ず少し吸う寛容な境界）
    // -------------------------------------------------------------------------
    const SEA_CONFIG = {
      centerX: -11.6,
      centerZ: 0.0,
      width: 14.5,
      depth: 28.0,
      shorelineX: -4.9,
      // 海岸線の少し手前（x <= -3.3）に雲を寄せるだけで海面から水滴が飛び上がって吸水開始
      forgivingAbsorbX: -3.3,
      absorbRateBasePerSec: 0.34,
      absorbRateDeepBonus: 0.22,
      cloudCruiseY: 4.35,
      lighthousePos: { x: -5.5, y: 0.0, z: -8.2 },
      pierPos: { x: -5.9, y: 0.08, z: 1.6 },
      boatAnchor: { x: -9.6, y: -0.04, z: 4.2 }
    };

    // -------------------------------------------------------------------------
    // 3. 家屋4棟と「窓から見える住民の顔（ニコニコ／プンプン）」全8窓の固定配置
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
        wallTint: 'cream'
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
        wallTint: 'warm_ivory'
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
        wallTint: 'ochre_cream'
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
        wallTint: 'cream'
      }
    ];

    // 各家屋の正面に2窓ずつ＝計8窓の住民スロットをcomptime計算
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
          worldY: 1.24,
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
    // -------------------------------------------------------------------------
    // (A) 畑（野菜16株＋周囲の花畑72株）
    const VEGETABLE_SLOTS = [];
    const vegTypes = ['tomato', 'carrot', 'pumpkin', 'cabbage'];
    const farmCenter = { x: -1.4, z: -3.9 };
    for (let row = 0; row < 4; row++) {
      const rz = +(farmCenter.z - 1.32 + row * 0.88).toFixed(3);
      const vType = vegTypes[row];
      for (let col = 0; col < 4; col++) {
        const rx = +(farmCenter.x - 1.56 + col * 1.04).toFixed(3);
        VEGETABLE_SLOTS.push({
          index: row * 4 + col,
          row: row,
          col: col,
          vegType: vType,
          x: rx,
          y: 0.16,
          z: rz,
          bloomThreshold: +((row * 4 + col) / 18 * 0.72 + 0.08).toFixed(3),
          rotY: +(rng() * TAU).toFixed(3)
        });
      }
    }

    // 花畑72株（畑の周囲から中央広場縁にかけて広がる蓄積②）
    const FLOWER_SLOTS = [];
    const flowerPalettes = [
      { l: 0.68, c: 0.19, h: 18 },   // コーラルレッド
      { l: 0.78, c: 0.17, h: 82 },   // マリーゴールド黄
      { l: 0.66, c: 0.18, h: 325 },  // コスモスピンク
      { l: 0.68, c: 0.15, h: 265 },  // ラベンダー青紫
      { l: 0.86, c: 0.08, h: 95 }    // デイジー白黄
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

    // (B) 乾いた池（蓮の葉5枚＋カエル6匹）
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

    // (C) 干してある洗濯物（物干し3基×4枚＝12枚）
    const laundryCenter = { x: 4.7, z: -4.1 };
    const LAUNDRY_RACKS = [];
    const LAUNDRY_GARMENTS = [];
    const garmentColors = [
      { l: 0.90, c: 0.02, h: 90 },   // 真っ白シャツ
      { l: 0.76, c: 0.13, h: 225 },  // 水色シャツ
      { l: 0.78, c: 0.14, h: 355 },  // ピンクワンピース
      { l: 0.84, c: 0.14, h: 88 }    // 黄色タオル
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

    // (D) 運動会の広場（トラック、玉入れ2基、万国旗16枚、走者・応援6体）
    const sportsCenter = { x: 4.9, z: 4.6 };
    const SPORTS_RUNNERS = [];
    const teamColors = [
      { l: 0.62, c: 0.20, h: 26 },   // 紅組
      { l: 0.88, c: 0.03, h: 245 }   // 白組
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
        anchorZ: +(sportsCenter.z + (i === 4 ? -1.45 : -1.45)).toFixed(3),
        teamOKLCH: teamColors[i % 2]
      });
    }

    // 各スポットの「雨・稲妻への反応ルール」comptime定義テーブル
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

    // -------------------------------------------------------------------------
    // 5. 安全な稲妻ターゲット7基と「人・動物には絶対に落とさない」保護境界
    // -------------------------------------------------------------------------
    const SAFE_LIGHTNING_TARGETS = [
      { id: 'windmill_rod', kind: 'windmill', x: -4.1, topY: 4.55, z: -7.1, attractRadius: 3.8 },
      { id: 'lamp_nw', kind: 'streetlamp', x: 0.3, topY: 2.55, z: -1.55, attractRadius: 2.9 },
      { id: 'lamp_ne', kind: 'streetlamp', x: 3.1, topY: 2.55, z: -1.55, attractRadius: 2.9 },
      { id: 'lamp_sw', kind: 'streetlamp', x: 0.3, topY: 2.55, z: 1.65, attractRadius: 2.9 },
      { id: 'lamp_se', kind: 'streetlamp', x: 3.1, topY: 2.55, z: 1.65, attractRadius: 2.9 },
      { id: 'yagura_north', kind: 'festival_pole', x: 1.7, topY: 3.25, z: -2.35, attractRadius: 3.1 },
      { id: 'yagura_south', kind: 'festival_pole', x: 1.7, topY: 3.25, z: 2.35, attractRadius: 3.1 }
    ];

    // 人や動物（運動会の住民・カエルの池・家の窓辺）の落雷絶対禁止ゾーン
    const PROTECTED_LIVING_ZONES = [
      { id: 'protect_sports_people', x: sportsCenter.x, z: sportsCenter.z, safeRadius: 3.45 },
      { id: 'protect_pond_frogs', x: pondCenter.x, z: pondCenter.z, safeRadius: 2.95 },
      { id: 'protect_house_0', x: HOUSES[0].x, z: HOUSES[0].z + 1.1, safeRadius: 2.45 },
      { id: 'protect_house_1', x: HOUSES[1].x, z: HOUSES[1].z + 1.1, safeRadius: 2.45 },
      { id: 'protect_house_2', x: HOUSES[2].x - 0.8, z: HOUSES[2].z + 0.6, safeRadius: 2.45 },
      { id: 'protect_house_3', x: HOUSES[3].x - 0.9, z: HOUSES[3].z + 0.3, safeRadius: 2.45 }
    ];

    // -------------------------------------------------------------------------
    // 6. 第4段階クライマックス設備（お祭り広場 ＆ 巨大扇風機 ＆ 虹アーチ ＆ 水たまり10個）
    // -------------------------------------------------------------------------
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
        rotY: Math.PI * 0.5, // 西（海方向）へ向けて強風を吹き出す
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
      { x: 1.65, z: -0.15, rx: 0.85, rz: 0.62, rotY: 0.3, zone: 'any' },
      { x: 0.45, z: 1.05, rx: 0.65, rz: 0.48, rotY: 1.1, zone: 'pond' },
      { x: 2.85, z: -1.15, rx: 0.72, rz: 0.52, rotY: 2.2, zone: 'laundry' },
      { x: -0.15, z: -1.95, rx: 0.68, rz: 0.50, rotY: 0.8, zone: 'farm' },
      { x: 4.35, z: -3.15, rx: 0.82, rz: 0.58, rotY: 1.7, zone: 'laundry' },
      { x: 5.45, z: -4.95, rx: 0.74, rz: 0.52, rotY: 2.8, zone: 'laundry' },
      { x: 4.25, z: 3.75, rx: 0.92, rz: 0.64, rotY: 0.5, zone: 'sports' },
      { x: 5.85, z: 5.25, rx: 0.88, rz: 0.60, rotY: 1.9, zone: 'sports' },
      { x: -2.85, z: 2.15, rx: 0.66, rz: 0.46, rotY: 2.5, zone: 'pond' },
      { x: 2.35, z: 2.65, rx: 0.70, rz: 0.50, rotY: 1.4, zone: 'sports' }
    ];

    // -------------------------------------------------------------------------
    // 7. InstancedMesh 用の高密度環境プロップ（木36・丸石90・草束220・木柵48・遠景島4）
    // -------------------------------------------------------------------------
    function isInsideBusySpot(x, z, pad) {
      if (x < SEA_CONFIG.shorelineX + 0.8) return true;
      // 畑・池・洗濯物・運動会・中央広場の主要動線を避ける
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

    // 木々 36本（町の外周丘陵と家屋裏を豊かに囲む）
    const TREE_INSTANCES = [];
    const treeRingAngles = 36;
    for (let i = 0; i < treeRingAngles; i++) {
      const t = i / treeRingAngles;
      // 東・北・南のU字外周に配置し、海側（西）の視界とカメラ手前を開ける
      const ang = -Math.PI * 0.74 + t * (Math.PI * 1.48);
      const rad = 10.6 + (i % 3) * 1.55 + (rng() - 0.5) * 0.8;
      const tx = +(2.4 + Math.cos(ang) * rad).toFixed(3);
      const tz = +(Math.sin(ang) * (rad * 0.88)).toFixed(3);
      const scale = +(0.82 + rng() * 0.52).toFixed(3);
      TREE_INSTANCES.push({
        x: tx,
        z: tz,
        scale: scale,
        rotY: +(rng() * TAU).toFixed(3),
        hueShift: +((rng() - 0.5) * 18).toFixed(2)
      });
    }

    // 丸石 90個（池の縁、海岸線、小道脇）
    const STONE_INSTANCES = [];
    for (let i = 0; i < 90; i++) {
      let sx = 0;
      let sz = 0;
      if (i < 28) {
        // 池の石縁リング
        const a = (i / 28) * TAU;
        const r = 2.48 + (rng() - 0.5) * 0.24;
        sx = pondCenter.x + Math.cos(a) * r;
        sz = pondCenter.z + Math.sin(a) * r;
      } else if (i < 58) {
        // 海岸の岩・小石
        sx = SEA_CONFIG.shorelineX + (rng() - 0.45) * 0.95;
        sz = -10.5 + ((i - 28) / 30) * 21.0 + (rng() - 0.5) * 0.4;
      } else {
        // 町外周と畑脇の自然石
        const a = rng() * TAU;
        const r = 7.5 + rng() * 4.5;
        sx = 2.2 + Math.cos(a) * r;
        sz = Math.sin(a) * r * 0.85;
        if (sx < SEA_CONFIG.shorelineX + 0.5) sx = SEA_CONFIG.shorelineX + 0.9 + rng() * 1.5;
      }
      STONE_INSTANCES.push({
        x: +sx.toFixed(3),
        z: +sz.toFixed(3),
        sx: +(0.22 + rng() * 0.26).toFixed(3),
        sy: +(0.14 + rng() * 0.16).toFixed(3),
        sz: +(0.20 + rng() * 0.24).toFixed(3),
        rotY: +(rng() * TAU).toFixed(3)
      });
    }

    // 草束タフト 220株
    const GRASS_INSTANCES = [];
    let guard = 0;
    while (GRASS_INSTANCES.length < 220 && guard < 1500) {
      guard++;
      const gx = -4.2 + rng() * 16.5;
      const gz = -10.2 + rng() * 20.4;
      if (Math.hypot(gx - 2.2, gz) > 12.6) continue;
      if (isInsideBusySpot(gx, gz, -0.35)) continue;
      GRASS_INSTANCES.push({
        x: +gx.toFixed(3),
        z: +gz.toFixed(3),
        scale: +(0.72 + rng() * 0.65).toFixed(3),
        rotY: +(rng() * TAU).toFixed(3)
      });
    }

    // 木柵ポスト 48本（畑の北西縁と海岸プロムナード沿い）
    const FENCE_POSTS = [];
    for (let i = 0; i < 16; i++) {
      // 畑の北側＆西側木柵
      const isNorth = i < 9;
      const fx = isNorth ? farmCenter.x - 2.4 + i * 0.6 : farmCenter.x - 2.4;
      const fz = isNorth ? farmCenter.z - 2.15 : farmCenter.z - 2.15 + (i - 8) * 0.58;
      FENCE_POSTS.push({ x: +fx.toFixed(3), z: +fz.toFixed(3), rotY: isNorth ? 0 : Math.PI * 0.5 });
    }
    for (let i = 0; i < 32; i++) {
      // 町の外周牧場柵
      const t = i / 32;
      const ang = -Math.PI * 0.58 + t * (Math.PI * 1.16);
      const fx = 2.5 + Math.cos(ang) * 9.85;
      const fz = Math.sin(ang) * 8.95;
      FENCE_POSTS.push({ x: +fx.toFixed(3), z: +fz.toFixed(3), rotY: +(ang + Math.PI * 0.5).toFixed(3) });
    }

    // 遠景フォグの中に浮かぶ小島 4基
    const DISTANT_ISLANDS = [
      { x: -24.0, z: -18.0, rx: 6.5, ry: 2.6, rz: 5.2 },
      { x: -27.5, z: 12.5, rx: 7.2, ry: 3.1, rz: 5.8 },
      { x: 6.0, z: -26.0, rx: 11.5, ry: 3.8, rz: 6.4 },
      { x: 24.5, z: -14.0, rx: 8.4, ry: 3.4, rz: 7.0 }
    ];

    return deepFreeze({
      bakedAtPhase: 'COMPTIME_INIT',
      seed: 20261229,
      CLOUD_STAGE_TABLE: CLOUD_STAGE_TABLE,
      WATER_STAGE_LUT: WATER_STAGE_LUT,
      SEA_CONFIG: SEA_CONFIG,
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
      DISTANT_ISLANDS: DISTANT_ISLANDS
    });
  }

  // ゲーム開始前のモジュール読込時点（comptime相当）で1回だけ生成・凍結
  const TOWN_BAKE = bakeComptimeWorld();

  // O(1) 水量段階ルックアップ関数（実行時再計算ゼロ）
  function lookupCloudStage(waterLevel) {
    const clamped = waterLevel < 0 ? 0 : waterLevel > 1 ? 1 : waterLevel;
    const idx = Math.round(clamped * 100);
    return TOWN_BAKE.WATER_STAGE_LUT[idx];
  }

  Amefuri.TOWN_BAKE = TOWN_BAKE;
  Amefuri.lookupCloudStage = lookupCloudStage;
})(typeof window !== 'undefined' ? window : globalThis);
