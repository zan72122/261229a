/* ============================================================================
   js/game.js — メインゲームエンジン・状態遷移・連鎖伝播・動的ウェット質感・カメラ制御
   ----------------------------------------------------------------------------
   - ACESFilmicToneMapping (exposure = 0.94)、2048×2048 PCFSoftShadowMap、屋外スカイ＆アースPMREM
   - 「雲だけが白い」3層19パフ積雲の明度勾配＆水量連動シェーディング
   - getSurfaceHeightAt(x, z) による雲影・雨予測リング・走者接地影・花畑の実地表完全追従
   - 降雨による畑黒土・運動場ぬかるみ・石畳の動的ウェット光沢（roughness / envMapIntensity 連続補間）
   - 天候・お祭り連動の太陽光・半球光・空色ダイナミクス＆波打ち際・着水波紋・カモメ環境アニメーション
   - ゲームの核・操作体系・完全非言語UI・時間制限なし・window.__verifyInteractiveStates() 完全維持
   ============================================================================ */

(function (global) {
  'use strict';

  const Amefuri = (global.Amefuri = global.Amefuri || {});

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  // ---------------------------------------------------------------------------
  // 1. 純粋データとしてのゲーム状態ファクトリ（実プレイと検証関数の双方で同一利用）
  // ---------------------------------------------------------------------------
  function createInitialGameState() {
    const BAKE = Amefuri.TOWN_BAKE;
    return {
      cloudX: -7.6,
      cloudZ: 0.4,
      targetX: -7.6,
      targetZ: 0.4,
      waterLevel: 0.22,
      stageId: 'STAGE_1_MIST',
      stageNumber: 1,

      // 4スポットの物理蓄積変数
      farmMoisture: 0.0,
      pondWater: 0.0,
      laundryWetness: 0.0,
      sportsMud: 0.0,
      heavyRainSunAccum: 0.0,
      puddleLevels: BAKE.PUDDLE_SLOTS.map(() => 0.0),

      // 派生ステータス（状態伝播ルールで更新）
      frogsReturnedCount: 0,
      bloomedFlowersCount: 0,
      ripeVegetablesCount: 0,
      laundrySoaked: false,
      sportsHalted: false,
      rainbowActive: false,

      // 住民8窓の個別感情スコア (-1.0 プンプン 〜 +1.0 ニコニコ)
      windowScores: BAKE.RESIDENT_WINDOWS.map(() => 0.0),
      windowMoods: BAKE.RESIDENT_WINDOWS.map(() => 'NEUTRAL'),
      happyWindowCount: 0,
      angryWindowCount: 0,

      // 安全避雷針7基の通電タイマー
      energizedTimers: BAKE.SAFE_LIGHTNING_TARGETS.map(() => 0.0),
      energizedCount: 0,

      // 総合蓄積と排他的クライマックス状態
      blessingScore: 0.0,
      mischiefScore: 0.0,
      festivalActive: false,
      giantFanActive: false,
      recoveryBlessingWhileFan: 0.0,

      // 直近入力評価による到達状態IDと稲妻結果
      outcomeStateId: 'STATE_EXPLORING_STAGE_1',
      lastLightningResult: null,
      emptyPuffTimer: 0.0,
      dizzyTimer: 0.0,
      activeRainIntensity: 0.0
    };
  }

  // 巨大扇風機稼働中の町中央風圧ブロック判定
  function isBlockedByGiantFan(state, x, z) {
    if (!state.giantFanActive) return false;
    const fanCfg = Amefuri.TOWN_BAKE.CLIMAX_CONFIG.giantFan;
    return x > fanCfg.windPushMinX && Math.abs(z - fanCfg.baseZ) < fanCfg.windPushMaxZ;
  }

  // 人・動物保護ゾーンまでの最短クリアランス計算（負値なら保護半径内＝落雷絶対禁止）
  function checkProtectedLivingClearance(x, z) {
    const zones = Amefuri.TOWN_BAKE.PROTECTED_LIVING_ZONES;
    let minMargin = Infinity;
    let hitZone = null;
    for (let i = 0; i < zones.length; i++) {
      const zn = zones[i];
      const d = Math.hypot(x - zn.x, z - zn.z);
      const margin = d - zn.safeRadius;
      if (margin < minMargin) {
        minMargin = margin;
        if (margin < 0) hitZone = zn;
      }
    }
    return { margin: minMargin, violatedZone: hitZone };
  }

  // 最寄りの安全避雷針ターゲット検索
  function findNearestSafeRod(x, z) {
    const targets = Amefuri.TOWN_BAKE.SAFE_LIGHTNING_TARGETS;
    let best = null;
    let bestDist = Infinity;
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      const d = Math.hypot(x - t.x, z - t.z);
      if (d < bestDist) {
        bestDist = d;
        best = { index: i, target: t, dist: d };
      }
    }
    return best;
  }

  // ---------------------------------------------------------------------------
  // 2. 連鎖と状態伝播エンジン（要素A → 要素B → 要素C → クライマックス分岐）
  // ---------------------------------------------------------------------------
  function propagateTownChains(state) {
    const BAKE = Amefuri.TOWN_BAKE;
    const lut = Amefuri.lookupCloudStage(state.waterLevel);
    state.stageId = lut.stageId;
    state.stageNumber = lut.stageNumber;

    let ripeCount = 0;
    for (let i = 0; i < BAKE.VEGETABLE_SLOTS.length; i++) {
      if (state.farmMoisture >= BAKE.VEGETABLE_SLOTS[i].bloomThreshold) ripeCount++;
    }
    state.ripeVegetablesCount = ripeCount;

    let flowerCount = 0;
    for (let i = 0; i < BAKE.FLOWER_SLOTS.length; i++) {
      if (state.farmMoisture >= BAKE.FLOWER_SLOTS[i].unlockAtFarmLevel) flowerCount++;
    }
    state.bloomedFlowersCount = flowerCount;

    let frogs = 0;
    for (let i = 0; i < BAKE.FROG_PERCHES.length; i++) {
      if (state.pondWater >= BAKE.FROG_PERCHES[i].returnThreshold) frogs++;
    }
    state.frogsReturnedCount = frogs;

    state.laundrySoaked = state.laundryWetness >= BAKE.SPOT_REACTION_DEFS.laundry.soakedThreshold;
    state.sportsHalted = state.sportsMud >= BAKE.SPOT_REACTION_DEFS.sports.haltedThreshold;

    if (state.heavyRainSunAccum >= BAKE.CLIMAX_CONFIG.rainbow.heavyRainNeeded) {
      state.rainbowActive = true;
    }

    let energized = 0;
    for (let i = 0; i < state.energizedTimers.length; i++) {
      if (state.energizedTimers[i] > 0.05) energized++;
    }
    state.energizedCount = energized;

    const spotLevels = {
      farm: state.farmMoisture,
      pond: state.pondWater,
      laundry: state.laundryWetness,
      sports: state.sportsMud
    };

    let happyCount = 0;
    let angryCount = 0;
    const rainbowBonus = state.rainbowActive ? 0.22 : 0.0;
    const lightBonus = Math.min(0.24, state.energizedCount * 0.08);

    for (let w = 0; w < BAKE.RESIDENT_WINDOWS.length; w++) {
      const wd = BAKE.RESIDENT_WINDOWS[w];
      let posSum = 0;
      for (let b = 0; b < wd.blessingZones.length; b++) {
        posSum += spotLevels[wd.blessingZones[b]] || 0;
      }
      const posAvg = posSum / Math.max(1, wd.blessingZones.length);

      let negSum = 0;
      for (let m = 0; m < wd.mischiefZones.length; m++) {
        negSum += spotLevels[wd.mischiefZones[m]] || 0;
      }
      const negAvg = negSum / Math.max(1, wd.mischiefZones.length);

      const soakedPenalty =
        (wd.mischiefZones.indexOf('laundry') >= 0 && state.laundrySoaked ? 0.28 : 0) +
        (wd.mischiefZones.indexOf('sports') >= 0 && state.sportsHalted ? 0.28 : 0);

      const net = clamp(
        posAvg * 1.15 + rainbowBonus + lightBonus - (negAvg * 1.22 + soakedPenalty),
        -1.0,
        1.0
      );
      state.windowScores[w] = +net.toFixed(4);

      if (net >= 0.36) {
        state.windowMoods[w] = 'HAPPY';
        happyCount++;
      } else if (net <= -0.36) {
        state.windowMoods[w] = 'ANGRY';
        angryCount++;
      } else {
        state.windowMoods[w] = 'NEUTRAL';
      }
    }

    state.happyWindowCount = happyCount;
    state.angryWindowCount = angryCount;

    state.blessingScore = +clamp(
      state.farmMoisture * 0.48 +
      state.pondWater * 0.44 +
      (state.rainbowActive ? 0.18 : 0) +
      Math.min(0.12, state.energizedCount * 0.04),
      0,
      1.5
    ).toFixed(4);

    state.mischiefScore = +clamp(
      state.laundryWetness * 0.56 +
      state.sportsMud * 0.56 +
      (state.laundrySoaked ? 0.14 : 0) +
      (state.sportsHalted ? 0.14 : 0),
      0,
      1.5
    ).toFixed(4);

    const festCfg = BAKE.CLIMAX_CONFIG.festivalPlaza;
    const fanCfg = BAKE.CLIMAX_CONFIG.giantFan;

    if (!state.giantFanActive) {
      if (
        state.mischiefScore >= fanCfg.mischiefScoreThreshold &&
        state.angryWindowCount >= fanCfg.minAngryWindows &&
        state.angryWindowCount > state.happyWindowCount
      ) {
        state.giantFanActive = true;
        state.festivalActive = false;
        state.recoveryBlessingWhileFan = 0.0;
      } else if (
        state.blessingScore >= festCfg.blessingScoreThreshold &&
        state.happyWindowCount >= festCfg.minHappyWindows &&
        state.angryWindowCount < fanCfg.minAngryWindows
      ) {
        state.festivalActive = true;
      }
    } else {
      if (
        state.recoveryBlessingWhileFan >= fanCfg.calmDownBlessingNeeded &&
        state.happyWindowCount >= state.angryWindowCount
      ) {
        state.giantFanActive = false;
        if (
          state.blessingScore >= festCfg.blessingScoreThreshold &&
          state.happyWindowCount >= festCfg.minHappyWindows
        ) {
          state.festivalActive = true;
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 3. ユーザー操作入力評価関数（v1操作・状態遷移完全互換）
  // ---------------------------------------------------------------------------
  function evaluateInteractionInput(state, input) {
    const BAKE = Amefuri.TOWN_BAKE;
    const act = input.actionType;
    const wx = Number(input.worldX || 0);
    const wz = Number(input.worldZ || 0);
    const dt = Math.max(0.016, Number(input.durationSec || 0.25));

    if (act === 'move_or_absorb') {
      if (isBlockedByGiantFan(state, wx, wz)) {
        state.cloudX = BAKE.CLIMAX_CONFIG.giantFan.windPushMinX - 0.6;
        state.cloudZ = clamp(wz, -9.8, 9.8);
        state.dizzyTimer = 1.2;
        propagateTownChains(state);
        state.outcomeStateId = 'STATE_GIANT_FAN_REPEL';
        return { stateId: state.outcomeStateId, blockedByFan: true };
      }

      state.cloudX = clamp(wx, -13.5, 10.5);
      state.cloudZ = clamp(wz, -9.8, 9.8);
      state.targetX = state.cloudX;
      state.targetZ = state.cloudZ;

      let absorbed = 0;
      if (state.cloudX <= BAKE.SEA_CONFIG.forgivingAbsorbX) {
        const depthIntoSea = clamp((-3.3 - state.cloudX) / 5.5, 0.15, 1.0);
        const rate =
          BAKE.SEA_CONFIG.absorbRateBasePerSec +
          depthIntoSea * BAKE.SEA_CONFIG.absorbRateDeepBonus;
        const prevW = state.waterLevel;
        state.waterLevel = clamp(state.waterLevel + rate * dt, 0.0, 1.0);
        absorbed = state.waterLevel - prevW;
      }

      propagateTownChains(state);
      state.outcomeStateId =
        absorbed > 0
          ? 'STATE_SEA_ABSORBING_STAGE_' + state.stageNumber
          : state.festivalActive
          ? 'STATE_FESTIVAL_WELCOME'
          : state.giantFanActive
          ? 'STATE_GIANT_FAN_REPEL'
          : 'STATE_EXPLORING_STAGE_' + state.stageNumber;
      return { stateId: state.outcomeStateId, absorbed: absorbed };
    }

    if (act === 'lightning') {
      const lut = Amefuri.lookupCloudStage(state.waterLevel);
      if (!lut.canDrawLightning) {
        state.outcomeStateId =
          state.waterLevel < 0.08 ? 'STATE_EMPTY_CLOUD_MISS' : 'STATE_LIGHTNING_LOCKED_LOW_WATER';
        return { stateId: state.outcomeStateId, boltKind: 'NONE' };
      }

      const tx = clamp(Number(input.targetX !== undefined ? input.targetX : wx), -12.5, 11.0);
      const tz = clamp(Number(input.targetZ !== undefined ? input.targetZ : wz), -10.0, 10.0);

      const safety = checkProtectedLivingClearance(tx, tz);
      const nearestRod = findNearestSafeRod(tx, tz);

      state.waterLevel = clamp(state.waterLevel - 0.05, 0.0, 1.0);

      if (safety.violatedZone !== null) {
        const deflectToRod = nearestRod && nearestRod.dist < 5.4;
        const safeEnd = deflectToRod
          ? { x: nearestRod.target.x, y: nearestRod.target.topY, z: nearestRod.target.z }
          : { x: tx - 1.8, y: 3.45, z: tz - 1.8 };

        if (deflectToRod) {
          state.energizedTimers[nearestRod.index] = 9.0;
        }
        state.lastLightningResult = {
          boltKind: 'SAFE_DEFLECTED_ARC',
          violatedZoneId: safety.violatedZone.id,
          endPos: safeEnd
        };
        propagateTownChains(state);
        state.outcomeStateId = 'STATE_LIGHTNING_SAFE_DEFLECTED';
        return {
          stateId: state.outcomeStateId,
          boltKind: 'SAFE_DEFLECTED_ARC',
          protectedZone: safety.violatedZone.id,
          endPos: safeEnd
        };
      }

      if (nearestRod && nearestRod.dist <= nearestRod.target.attractRadius) {
        state.energizedTimers[nearestRod.index] = 10.0;
        if (nearestRod.target.kind === 'windmill') {
          state.laundryWetness = clamp(state.laundryWetness - 0.16, 0, 1);
          if (state.giantFanActive) {
            state.recoveryBlessingWhileFan += 0.20;
          }
        }
        const endPos = {
          x: nearestRod.target.x,
          y: nearestRod.target.topY,
          z: nearestRod.target.z
        };
        state.lastLightningResult = {
          boltKind: 'ENERGIZED_SAFE_ROD',
          rodId: nearestRod.target.id,
          endPos: endPos
        };
        propagateTownChains(state);
        state.outcomeStateId = state.festivalActive
          ? 'STATE_FESTIVAL_WELCOME'
          : 'STATE_LIGHTNING_ROD_POWERED';
        return {
          stateId: state.outcomeStateId,
          boltKind: 'ENERGIZED_SAFE_ROD',
          rodId: nearestRod.target.id,
          endPos: endPos
        };
      }

      const skyEnd = { x: tx, y: 2.35, z: tz };
      state.lastLightningResult = {
        boltKind: 'SKY_SPARKLE_BOLT',
        endPos: skyEnd
      };
      propagateTownChains(state);
      state.outcomeStateId = 'STATE_LIGHTNING_SKY_SHOW';
      return { stateId: state.outcomeStateId, boltKind: 'SKY_SPARKLE_BOLT', endPos: skyEnd };
    }

    // (C) 降雨入力 ('rain')
    if (isBlockedByGiantFan(state, wx, wz)) {
      state.cloudX = BAKE.CLIMAX_CONFIG.giantFan.windPushMinX - 0.55;
      state.dizzyTimer = 1.4;
      state.activeRainIntensity = 0.0;
      propagateTownChains(state);
      state.outcomeStateId = 'STATE_GIANT_FAN_REPEL';
      return { stateId: state.outcomeStateId, rained: false, blockedByFan: true };
    }

    state.cloudX = clamp(wx, -13.5, 10.5);
    state.cloudZ = clamp(wz, -9.8, 9.8);
    state.targetX = state.cloudX;
    state.targetZ = state.cloudZ;

    const lut = Amefuri.lookupCloudStage(state.waterLevel);
    if (lut.stageNumber === 0 || state.waterLevel < 0.08) {
      state.emptyPuffTimer = 0.75;
      state.activeRainIntensity = 0.0;
      propagateTownChains(state);
      state.outcomeStateId = 'STATE_EMPTY_CLOUD_MISS';
      return { stateId: state.outcomeStateId, rained: false, empty: true };
    }

    state.waterLevel = clamp(state.waterLevel - lut.waterCostPerSec * dt, 0.0, 1.0);
    state.activeRainIntensity = lut.stageNumber >= 2 ? 1.0 : 0.55;

    if (lut.canSpawnRainbow && state.cloudX > BAKE.SEA_CONFIG.shorelineX) {
      state.heavyRainSunAccum = clamp(state.heavyRainSunAccum + dt * 0.42, 0, 1.5);
    }

    const spots = BAKE.SPOT_REACTION_DEFS;
    let hitBlessing = false;
    let hitMischief = false;

    const dFarm = Math.hypot(state.cloudX - spots.farm.centerX, state.cloudZ - spots.farm.centerZ);
    if (dFarm <= spots.farm.hitRadius + lut.rainRadius * 0.45) {
      const falloff = clamp(1.18 - dFarm / (spots.farm.hitRadius + lut.rainRadius * 0.45), 0.35, 1.0);
      const gain = lut.blessingRatePerSec * spots.farm.moistureGainScale * falloff * dt;
      state.farmMoisture = clamp(state.farmMoisture + gain, 0, 1.0);
      if (state.giantFanActive) state.recoveryBlessingWhileFan += gain;
      hitBlessing = true;
    }

    const dPond = Math.hypot(state.cloudX - spots.pond.centerX, state.cloudZ - spots.pond.centerZ);
    if (dPond <= spots.pond.hitRadius + lut.rainRadius * 0.45) {
      const falloff = clamp(1.18 - dPond / (spots.pond.hitRadius + lut.rainRadius * 0.45), 0.35, 1.0);
      const gain = lut.blessingRatePerSec * spots.pond.moistureGainScale * falloff * dt;
      state.pondWater = clamp(state.pondWater + gain, 0, 1.0);
      if (state.giantFanActive) state.recoveryBlessingWhileFan += gain;
      hitBlessing = true;
    }

    const dLaundry = Math.hypot(state.cloudX - spots.laundry.centerX, state.cloudZ - spots.laundry.centerZ);
    if (dLaundry <= spots.laundry.hitRadius + lut.rainRadius * 0.35) {
      const falloff = clamp(1.15 - dLaundry / (spots.laundry.hitRadius + lut.rainRadius * 0.35), 0.35, 1.0);
      const gain = lut.mischiefRatePerSec * spots.laundry.wetnessGainScale * falloff * dt;
      state.laundryWetness = clamp(state.laundryWetness + gain, 0, 1.0);
      hitMischief = true;
    }

    const dSports = Math.hypot(state.cloudX - spots.sports.centerX, state.cloudZ - spots.sports.centerZ);
    if (dSports <= spots.sports.hitRadius + lut.rainRadius * 0.35) {
      const falloff = clamp(1.15 - dSports / (spots.sports.hitRadius + lut.rainRadius * 0.35), 0.35, 1.0);
      const gain = lut.mischiefRatePerSec * spots.sports.wetnessGainScale * falloff * dt;
      state.sportsMud = clamp(state.sportsMud + gain, 0, 1.0);
      hitMischief = true;
    }

    for (let p = 0; p < BAKE.PUDDLE_SLOTS.length; p++) {
      const ps = BAKE.PUDDLE_SLOTS[p];
      const dp = Math.hypot(state.cloudX - ps.x, state.cloudZ - ps.z);
      if (dp <= lut.rainRadius + 1.4) {
        state.puddleLevels[p] = clamp(state.puddleLevels[p] + dt * (lut.stageNumber >= 2 ? 0.52 : 0.22), 0, 1.0);
      }
    }

    propagateTownChains(state);

    if (state.giantFanActive) {
      state.outcomeStateId = 'STATE_GIANT_FAN_REPEL';
    } else if (state.festivalActive) {
      state.outcomeStateId = 'STATE_FESTIVAL_WELCOME';
    } else if (hitMischief) {
      state.outcomeStateId = 'STATE_MISCHIEF_RAINING';
    } else if (hitBlessing) {
      state.outcomeStateId = 'STATE_BLESSING_RAINING';
    } else {
      state.outcomeStateId = 'STATE_NEUTRAL_SHOWER';
    }

    return {
      stateId: state.outcomeStateId,
      rained: true,
      hitBlessing: hitBlessing,
      hitMischief: hitMischief
    };
  }

  // ---------------------------------------------------------------------------
  // 4. インタラクティブ完了条件の自動検証アサーション関数
  // ---------------------------------------------------------------------------
  function verifyInteractiveStates() {
    const s1 = createInitialGameState();
    s1.waterLevel = 0.03;
    const input1 = { actionType: 'rain', worldX: -1.4, worldZ: -3.9, durationSec: 0.6 };
    const res1 = evaluateInteractionInput(s1, input1);

    const s2 = createInitialGameState();
    s2.waterLevel = 0.85;
    evaluateInteractionInput(s2, { actionType: 'rain', worldX: -1.4, worldZ: -3.9, durationSec: 2.2 });
    s2.waterLevel = 0.85;
    const input2 = { actionType: 'rain', worldX: -1.1, worldZ: 4.5, durationSec: 2.2 };
    const res2 = evaluateInteractionInput(s2, input2);

    const s3 = createInitialGameState();
    s3.waterLevel = 0.85;
    evaluateInteractionInput(s3, { actionType: 'rain', worldX: 4.7, worldZ: -4.1, durationSec: 2.2 });
    s3.waterLevel = 0.85;
    const input3 = { actionType: 'rain', worldX: 4.9, worldZ: 4.6, durationSec: 2.2 };
    const res3 = evaluateInteractionInput(s3, input3);
    const fanLockCheck = evaluateInteractionInput(s3, { actionType: 'rain', worldX: 2.0, worldZ: 0.0, durationSec: 0.5 });

    const s4 = createInitialGameState();
    s4.waterLevel = 0.90;
    const input4 = { actionType: 'lightning', worldX: 2.5, worldZ: 3.0, targetX: 4.9, targetZ: 4.6, durationSec: 0.2 };
    const res4 = evaluateInteractionInput(s4, input4);

    const s5 = createInitialGameState();
    s5.waterLevel = 0.90;
    const input5 = { actionType: 'lightning', worldX: -2.5, worldZ: -5.5, targetX: -4.1, targetZ: -7.1, durationSec: 0.2 };
    const res5 = evaluateInteractionInput(s5, input5);

    const cases = [
      {
        caseNumber: 1,
        concreteInput: input1,
        precondition: 'waterLevel = 0.03 (< 0.08)',
        firingConditionExpr: '!isBlockedByGiantFan(state, wx, wz) && (lut.stageNumber === 0 || state.waterLevel < 0.08)',
        reachedStateId: res1.stateId,
        expectedStateId: 'STATE_EMPTY_CLOUD_MISS',
        passed:
          res1.stateId === 'STATE_EMPTY_CLOUD_MISS' &&
          s1.farmMoisture === 0 &&
          s1.activeRainIntensity === 0,
        structuralChange:
          '自動吸水補正を行わず雨粒メッシュ放出数0のまま雲が空振り収縮（emptyPuffTimer = 0.75）し、畑・池・住民窓の蓄積は不変で海上ガイドリングが脈動する。'
      },
      {
        caseNumber: 2,
        concreteInput: input2,
        precondition: '畑(-1.4, -3.9)と池(-1.1, 4.5)を選択して大雨照射（waterLevel = 0.85）',
        firingConditionExpr:
          'blessingScore >= 1.0 && happyWindowCount >= 5 && angryWindowCount < 5 && !giantFanActive',
        reachedStateId: res2.stateId,
        expectedStateId: 'STATE_FESTIVAL_WELCOME',
        passed:
          res2.stateId === 'STATE_FESTIVAL_WELCOME' &&
          s2.festivalActive === true &&
          s2.giantFanActive === false &&
          s2.rainbowActive === true &&
          s2.frogsReturnedCount === 6 &&
          s2.happyWindowCount >= 5,
        structuralChange:
          '野菜16株と花畑72株が開花・池にカエル6匹が帰還・立体7色虹アーチと広場のお祭り屋台3棟＋和紙提灯16灯＋輪踊り住民6体＋紙吹雪48枚が出現し、住民窓がニコニコ手振り状態へ遷移する。'
      },
      {
        caseNumber: 3,
        concreteInput: input3,
        precondition: '洗濯物(4.7, -4.1)と運動会(4.9, 4.6)に大雨照射（waterLevel = 0.85）',
        firingConditionExpr:
          'mischiefScore >= 1.0 && angryWindowCount >= 5 && angryWindowCount > happyWindowCount',
        reachedStateId: res3.stateId,
        expectedStateId: 'STATE_GIANT_FAN_REPEL',
        passed:
          res3.stateId === 'STATE_GIANT_FAN_REPEL' &&
          s3.giantFanActive === true &&
          s3.festivalActive === false &&
          s3.laundrySoaked === true &&
          s3.sportsHalted === true &&
          fanLockCheck.blockedByFan === true,
        structuralChange:
          '洗濯物12枚が濡れ垂れ下がり・運動会がぬかるみ中断して住民窓がプンプン湯気顔へ遷移、東端に3.8m巨大扇風機と強風リング5連が出現し時間経過では自動解除されず雲を海側(x < -3.4)へ押し返して町中央での降雨操作をロックする。'
      },
      {
        caseNumber: 4,
        concreteInput: input4,
        precondition: '第3段階かみなり雲(waterLevel = 0.90)で運動会住民保護域(4.9, 4.6)へ稲妻ドラッグ',
        firingConditionExpr:
          'lut.canDrawLightning && checkProtectedLivingClearance(targetX, targetZ).violatedZone !== null',
        reachedStateId: res4.stateId,
        expectedStateId: 'STATE_LIGHTNING_SAFE_DEFLECTED',
        passed:
          res4.stateId === 'STATE_LIGHTNING_SAFE_DEFLECTED' &&
          res4.boltKind === 'SAFE_DEFLECTED_ARC' &&
          res5.stateId === 'STATE_LIGHTNING_ROD_POWERED',
        structuralChange:
          '人・動物への地上落雷を禁止して上空／安全避雷針へスパイラル偏向アークを生成し、住民・カエルへのダメージ0を保証する（風車(-4.1,-7.1)指定時は STATE_LIGHTNING_ROD_POWERED へ分岐して風車高速回転と街灯発光が発火）。'
      }
    ];

    const allPassed = cases.every((c) => c.passed);
    return {
      allPassed: allPassed,
      distinctReachedStates: cases.map((c) => c.reachedStateId),
      comptimeFrozen: Object.isFrozen(Amefuri.TOWN_BAKE) && Object.isFrozen(Amefuri.TOWN_BAKE.WATER_STAGE_LUT),
      cases: cases
    };
  }

  // ---------------------------------------------------------------------------
  // 5. メインブラウザ3Dアプリケーション起動
  // ---------------------------------------------------------------------------
  function bootGame() {
    const canvas = document.getElementById('webgl-canvas');
    if (!canvas || typeof THREE === 'undefined') return;

    const renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
    renderer.setSize(global.innerWidth, global.innerHeight);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.94; // ハイライト余裕を確保し屋根・草・海の色濃度と純白雲を分離
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const texLib = Amefuri.buildTextureAndMaterialLibrary(renderer);
    const world = Amefuri.buildWorldScene(renderer, texLib);
    const sound = new Amefuri.ProceduralSoundEngine();
    const BAKE = Amefuri.TOWN_BAKE;
    const OKLCH = Amefuri.OKLCH;

    const camera = new THREE.PerspectiveCamera(
      45,
      global.innerWidth / Math.max(1, global.innerHeight),
      0.5,
      190
    );
    const camLookAt = new THREE.Vector3(-0.9, 1.15, 0.2);
    let orbitYaw = -0.10;
    let orbitPitch = 0.40;
    let targetOrbitYaw = -0.10;
    let targetOrbitPitch = 0.40;

    const state = createInitialGameState();
    propagateTownChains(state);

    let prevFrogs = 0;
    let prevRainbow = false;
    let prevVegRipe = 0;
    let prevMischiefSoundBucket = 0;

    const muteBtn = document.getElementById('btn-mute');
    const iconSoundOn = document.getElementById('icon-sound-on');
    const iconSoundOff = document.getElementById('icon-sound-off');
    if (muteBtn) {
      muteBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const muted = sound.toggleMute();
        muteBtn.classList.toggle('is-muted', muted);
        if (iconSoundOn && iconSoundOff) {
          iconSoundOn.style.display = muted ? 'none' : 'block';
          iconSoundOff.style.display = muted ? 'block' : 'none';
        }
      });
    }

    const resetBtn = document.getElementById('btn-reset');
    if (resetBtn) {
      resetBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        sound.unlock();
        const fresh = createInitialGameState();
        Object.assign(state, fresh);
        propagateTownChains(state);
        prevFrogs = 0;
        prevRainbow = false;
        prevVegRipe = 0;
        prevMischiefSoundBucket = 0;
        for (let b = 0; b < world.rainbowMats.length; b++) {
          world.rainbowMats[b].opacity = 0.0;
        }
        sound.playRainbowFanfare();
      });
    }

    const dropPips = [
      document.getElementById('drop-pip-0'),
      document.getElementById('drop-pip-1'),
      document.getElementById('drop-pip-2')
    ];
    const happyPip = document.getElementById('face-pip-happy');
    const angryPip = document.getElementById('face-pip-angry');
    const rippleLayer = document.getElementById('touch-ripple-layer');

    function spawnTouchRing(clientX, clientY, isLightning) {
      if (!rippleLayer) return;
      const el = document.createElement('div');
      el.className = isLightning ? 'touch-ring lightning-ring' : 'touch-ring';
      el.style.left = clientX + 'px';
      el.style.top = clientY + 'px';
      rippleLayer.appendChild(el);
      setTimeout(() => {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 580);
    }

    // -------------------------------------------------------------------------
    // 立体稲妻メッシュ生成
    // -------------------------------------------------------------------------
    const activeBolts = [];
    const boltMatCore = new THREE.MeshBasicMaterial({ color: 0xfff8b8 });
    const boltMatHalo = new THREE.MeshBasicMaterial({
      color: 0xffc938,
      transparent: true,
      opacity: 0.55
    });

    function spawn3DLightningBolt(startVec, endVec, isDeflectedArc) {
      const pts = [];
      const steps = 11;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const p = new THREE.Vector3().lerpVectors(startVec, endVec, t);
        if (i > 0 && i < steps) {
          if (isDeflectedArc) {
            p.y += Math.sin(t * Math.PI) * 2.35;
            p.x += Math.cos(t * Math.PI * 2.5) * 0.65;
            p.z += Math.sin(t * Math.PI * 2.5) * 0.65;
          } else {
            const jitter = Math.sin(t * Math.PI) * 0.42;
            p.x += (Math.random() - 0.5) * jitter * 2.2;
            p.z += (Math.random() - 0.5) * jitter * 2.2;
          }
        }
        pts.push(p);
      }

      const curve = new THREE.CatmullRomCurve3(pts);
      const coreGeo = new THREE.TubeGeometry(curve, 28, 0.085, 10, false);
      const haloGeo = new THREE.TubeGeometry(curve, 28, 0.20, 10, false);

      const group = new THREE.Group();
      const coreMesh = new THREE.Mesh(coreGeo, boltMatCore);
      const haloMesh = new THREE.Mesh(haloGeo, boltMatHalo.clone());
      const tipStar = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 1), boltMatCore);
      tipStar.position.copy(endVec);

      group.add(coreMesh, haloMesh, tipStar);
      world.lightningGroup.add(group);
      activeBolts.push({ group: group, coreGeo: coreGeo, haloGeo: haloGeo, haloMat: haloMesh.material, life: 0.52 });
    }

    // -------------------------------------------------------------------------
    // ポインタ／タッチ操作（v1操作体系を100%維持）
    // -------------------------------------------------------------------------
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.05);
    const skyCrownPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BAKE.SEA_CONFIG.cloudCruiseY);
    const intersectPt = new THREE.Vector3();

    let pointerActive = false;
    let pointerId = null;
    let pointerMode = 'none';
    let downClientX = 0;
    let downClientY = 0;
    let lastClientX = 0;
    let lastClientY = 0;
    let downTimeMs = 0;
    let movedPixels = 0;
    let holdRaining = false;
    let tapRainBurstTimer = 0.0;
    let lightningDragEnd = new THREE.Vector3();

    const previewDots = [];
    for (let i = 0; i < 8; i++) {
      const dm = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 12), boltMatCore);
      dm.visible = false;
      world.scene.add(dm);
      previewDots.push(dm);
    }

    function screenToPlane(clientX, clientY, plane, outVec) {
      const rect = canvas.getBoundingClientRect();
      ndc.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      ndc.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      const hit = raycaster.ray.intersectPlane(plane, outVec);
      return !!hit;
    }

    function onPointerDown(ev) {
      if (pointerActive) return;
      sound.unlock();
      pointerActive = true;
      pointerId = ev.pointerId;
      downClientX = lastClientX = ev.clientX;
      downClientY = lastClientY = ev.clientY;
      downTimeMs = performance.now();
      movedPixels = 0;
      canvas.classList.add('is-dragging');
      try {
        canvas.setPointerCapture(ev.pointerId);
      } catch (_) {}

      const rect = canvas.getBoundingClientRect();
      const normY = (ev.clientY - rect.top) / Math.max(1, rect.height);
      const normX = (ev.clientX - rect.left) / Math.max(1, rect.width);

      const lut = Amefuri.lookupCloudStage(state.waterLevel);
      const hitSkyPlane = screenToPlane(ev.clientX, ev.clientY, skyCrownPlane, intersectPt);
      const distToCloudCrown = hitSkyPlane
        ? Math.hypot(intersectPt.x - state.cloudX, intersectPt.z - state.cloudZ)
        : 999;

      if (lut.canDrawLightning && distToCloudCrown < 1.85) {
        pointerMode = 'lightning_draw';
        screenToPlane(ev.clientX, ev.clientY, groundPlane, lightningDragEnd);
        spawnTouchRing(ev.clientX, ev.clientY, true);
        return;
      }

      const hitGround = screenToPlane(ev.clientX, ev.clientY, groundPlane, intersectPt);
      const outsidePlayfield =
        !hitGround ||
        normY < 0.14 ||
        ((normX < 0.06 || normX > 0.94) && Math.hypot(intersectPt.x, intersectPt.z) > 15.5);

      if (outsidePlayfield) {
        pointerMode = 'camera_orbit';
        return;
      }

      pointerMode = 'cloud_move';
      spawnTouchRing(ev.clientX, ev.clientY, false);
      evaluateInteractionInput(state, {
        actionType: 'move_or_absorb',
        worldX: intersectPt.x,
        worldZ: intersectPt.z,
        durationSec: 0.05
      });
      holdRaining = intersectPt.x > BAKE.SEA_CONFIG.forgivingAbsorbX;
    }

    function onPointerMove(ev) {
      if (!pointerActive || ev.pointerId !== pointerId) return;
      const dx = ev.clientX - lastClientX;
      const dy = ev.clientY - lastClientY;
      movedPixels += Math.hypot(dx, dy);
      lastClientX = ev.clientX;
      lastClientY = ev.clientY;

      if (pointerMode === 'camera_orbit') {
        targetOrbitYaw = clamp(targetOrbitYaw - dx * 0.0055, -0.78, 0.78);
        targetOrbitPitch = clamp(targetOrbitPitch + dy * 0.0042, 0.30, 0.88);
        return;
      }

      if (pointerMode === 'lightning_draw') {
        if (screenToPlane(ev.clientX, ev.clientY, groundPlane, lightningDragEnd)) {
          const startPos = new THREE.Vector3(state.cloudX, BAKE.SEA_CONFIG.cloudCruiseY - 0.3, state.cloudZ);
          const endX = clamp(lightningDragEnd.x, -12.5, 11.0);
          const endZ = clamp(lightningDragEnd.z, -10.0, 10.0);
          const endPos = new THREE.Vector3(endX, world.getSurfaceHeightAt(endX, endZ) + 0.85, endZ);
          for (let i = 0; i < previewDots.length; i++) {
            const t = (i + 1) / previewDots.length;
            previewDots[i].position.lerpVectors(startPos, endPos, t);
            previewDots[i].visible = true;
          }
        }
        return;
      }

      if (pointerMode === 'cloud_move') {
        if (screenToPlane(ev.clientX, ev.clientY, groundPlane, intersectPt)) {
          state.targetX = clamp(intersectPt.x, -13.5, 10.5);
          state.targetZ = clamp(intersectPt.z, -9.8, 9.8);
          holdRaining = state.targetX > BAKE.SEA_CONFIG.forgivingAbsorbX;
        }
      }
    }

    function onPointerUp(ev) {
      if (!pointerActive || ev.pointerId !== pointerId) return;
      pointerActive = false;
      pointerId = null;
      canvas.classList.remove('is-dragging');
      for (let i = 0; i < previewDots.length; i++) {
        previewDots[i].visible = false;
      }

      const elapsedMs = performance.now() - downTimeMs;
      const isTap = movedPixels < 18 && elapsedMs < 360;
      const lut = Amefuri.lookupCloudStage(state.waterLevel);

      if (pointerMode === 'lightning_draw') {
        if (movedPixels >= 18) {
          const res = evaluateInteractionInput(state, {
            actionType: 'lightning',
            worldX: state.cloudX,
            worldZ: state.cloudZ,
            targetX: lightningDragEnd.x,
            targetZ: lightningDragEnd.z,
            durationSec: 0.15
          });
          if (res.endPos) {
            spawn3DLightningBolt(
              new THREE.Vector3(state.cloudX, BAKE.SEA_CONFIG.cloudCruiseY - 0.35, state.cloudZ),
              new THREE.Vector3(res.endPos.x, res.endPos.y, res.endPos.z),
              res.boltKind === 'SAFE_DEFLECTED_ARC'
            );
            sound.playComicalLightning(res.boltKind === 'ENERGIZED_SAFE_ROD');
          }
        } else {
          tapRainBurstTimer = 1.05;
        }
        holdRaining = false;
        pointerMode = 'none';
        return;
      }

      if (isTap && screenToPlane(ev.clientX, ev.clientY, groundPlane, intersectPt)) {
        const nearRod = findNearestSafeRod(intersectPt.x, intersectPt.z);
        if (lut.canDrawLightning && nearRod && nearRod.dist < 1.75) {
          const res = evaluateInteractionInput(state, {
            actionType: 'lightning',
            worldX: state.cloudX,
            worldZ: state.cloudZ,
            targetX: nearRod.target.x,
            targetZ: nearRod.target.z,
            durationSec: 0.15
          });
          if (res.endPos) {
            spawn3DLightningBolt(
              new THREE.Vector3(state.cloudX, BAKE.SEA_CONFIG.cloudCruiseY - 0.35, state.cloudZ),
              new THREE.Vector3(res.endPos.x, res.endPos.y, res.endPos.z),
              false
            );
            sound.playComicalLightning(true);
            spawnTouchRing(ev.clientX, ev.clientY, true);
          }
        } else {
          state.targetX = clamp(intersectPt.x, -13.5, 10.5);
          state.targetZ = clamp(intersectPt.z, -9.8, 9.8);
          if (state.targetX > BAKE.SEA_CONFIG.forgivingAbsorbX) {
            tapRainBurstTimer = 1.10;
          }
        }
      }

      holdRaining = false;
      pointerMode = 'none';
    }

    canvas.addEventListener('pointerdown', onPointerDown);
    global.addEventListener('pointermove', onPointerMove);
    global.addEventListener('pointerup', onPointerUp);
    global.addEventListener('pointercancel', onPointerUp);

    global.addEventListener('resize', () => {
      const w = global.innerWidth;
      const h = Math.max(1, global.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });

    // -------------------------------------------------------------------------
    // 6. フレーム更新ループ（3層積雲・実地表接地影・雨濡れ光沢・天候ライティング・環境動態）
    // -------------------------------------------------------------------------
    const clock = new THREE.Clock();
    const dummy = new THREE.Object3D();
    const tempCol = new THREE.Color();
    const desiredCamPos = new THREE.Vector3();

    // 天候連動カラーターゲット（晴天・大雨・かみなり雲・歓迎のお祭り）
    const skyClearTop = new THREE.Color(OKLCH.toHex(0.45, 0.145, 248));
    const skyClearMid = new THREE.Color(OKLCH.toHex(0.62, 0.105, 236));
    const skyHeavyTop = new THREE.Color(OKLCH.toHex(0.39, 0.110, 252));
    const skyHeavyMid = new THREE.Color(OKLCH.toHex(0.55, 0.092, 240));
    const skyThunderTop = new THREE.Color(OKLCH.toHex(0.34, 0.085, 256));
    const skyThunderMid = new THREE.Color(OKLCH.toHex(0.48, 0.080, 246));
    const skyFestTop = new THREE.Color(OKLCH.toHex(0.46, 0.148, 242));
    const skyFestMid = new THREE.Color(OKLCH.toHex(0.64, 0.105, 230));

    const sunClearColor = new THREE.Color(OKLCH.toHex(0.97, 0.042, 84));
    const sunThunderColor = new THREE.Color(OKLCH.toHex(0.90, 0.032, 225));
    const sunFestivalColor = new THREE.Color(OKLCH.toHex(0.96, 0.058, 78));

    function updateSceneForStep(dt, elapsed) {
      // 1. 雲の移動追従と巨大扇風機の押し返し
      let desiredX = state.targetX;
      let desiredZ = state.targetZ;
      if (state.giantFanActive && isBlockedByGiantFan(state, desiredX, desiredZ)) {
        desiredX = BAKE.CLIMAX_CONFIG.giantFan.windPushMinX - 0.85;
        state.targetX = desiredX;
        state.dizzyTimer = Math.max(state.dizzyTimer, 0.6);
      }

      const nextX = lerp(state.cloudX, desiredX, Math.min(1, dt * 6.5));
      const nextZ = lerp(state.cloudZ, desiredZ, Math.min(1, dt * 6.5));

      if (nextX <= BAKE.SEA_CONFIG.forgivingAbsorbX) {
        const res = evaluateInteractionInput(state, {
          actionType: 'move_or_absorb',
          worldX: nextX,
          worldZ: nextZ,
          durationSec: dt
        });
        if (res.absorbed > 0.0005) {
          sound.playAbsorbDroplet(state.waterLevel);
        }
      } else {
        state.cloudX = nextX;
        state.cloudZ = nextZ;
      }

      let currentlyRaining = false;
      if (tapRainBurstTimer > 0) {
        tapRainBurstTimer = Math.max(0, tapRainBurstTimer - dt);
        currentlyRaining = true;
      }
      if (holdRaining && state.cloudX > BAKE.SEA_CONFIG.forgivingAbsorbX) {
        currentlyRaining = true;
      }

      if (currentlyRaining) {
        const prevEmpty = state.emptyPuffTimer;
        const rRes = evaluateInteractionInput(state, {
          actionType: 'rain',
          worldX: state.cloudX,
          worldZ: state.cloudZ,
          durationSec: dt
        });
        if (rRes.empty && prevEmpty <= 0.05) {
          sound.playEmptyCloudPuff();
          tapRainBurstTimer = 0;
        }
      } else {
        state.activeRainIntensity = lerp(state.activeRainIntensity, 0, Math.min(1, dt * 8));
      }

      if (state.emptyPuffTimer > 0) state.emptyPuffTimer = Math.max(0, state.emptyPuffTimer - dt);
      if (state.dizzyTimer > 0) state.dizzyTimer = Math.max(0, state.dizzyTimer - dt);
      let needRepropagate = false;
      for (let i = 0; i < state.energizedTimers.length; i++) {
        if (state.energizedTimers[i] > 0) {
          state.energizedTimers[i] = Math.max(0, state.energizedTimers[i] - dt);
          if (state.energizedTimers[i] === 0) needRepropagate = true;
        }
      }
      if (needRepropagate) propagateTownChains(state);

      if (state.ripeVegetablesCount > prevVegRipe) {
        sound.playBlessingSprout(state.farmMoisture);
        prevVegRipe = state.ripeVegetablesCount;
      }
      if (state.frogsReturnedCount > prevFrogs) {
        const perch = BAKE.FROG_PERCHES[Math.min(5, state.frogsReturnedCount - 1)];
        sound.playFrogCroak(perch ? perch.pitchHz : 360);
        prevFrogs = state.frogsReturnedCount;
      }
      if (state.rainbowActive && !prevRainbow) {
        sound.playRainbowFanfare();
        prevRainbow = true;
      }
      const mischiefBucket = Math.floor((state.laundryWetness + state.sportsMud) * 5);
      if (mischiefBucket > prevMischiefSoundBucket) {
        sound.playMischiefPunPun();
      }
      prevMischiefSoundBucket = mischiefBucket;

      const lut = Amefuri.lookupCloudStage(state.waterLevel);
      sound.updateContinuousAudio(
        state.activeRainIntensity,
        lut.stageNumber >= 2,
        state.giantFanActive,
        state.festivalActive,
        elapsed
      );

      // -----------------------------------------------------------------------
      // 2. 主役の積雲：3層（純白クラウン・中間ローブ・暗い青灰雲底）の水量連動シェーディング
      // -----------------------------------------------------------------------
      const bobAmp = 0.14 - state.waterLevel * 0.05;
      const bobY = Math.sin(elapsed * 2.1) * bobAmp;
      const cloudY = BAKE.SEA_CONFIG.cloudCruiseY + bobY - state.waterLevel * 0.24;
      world.cloudGroup.position.set(state.cloudX, cloudY, state.cloudZ);

      const emptySquash = state.emptyPuffTimer > 0 ? Math.sin(state.emptyPuffTimer * 24) * 0.14 : 0;
      world.cloudBodyGroup.scale.set(
        lut.scaleXZ * (1 + emptySquash),
        lut.scaleY * (1 - emptySquash * 0.8),
        lut.scaleXZ * (1 + emptySquash)
      );

      if (state.dizzyTimer > 0) {
        world.cloudBodyGroup.rotation.z = Math.sin(elapsed * 18) * 0.28;
        world.cloudBodyGroup.rotation.y = Math.sin(elapsed * 12) * 0.35;
      } else {
        world.cloudBodyGroup.rotation.z = lerp(
          world.cloudBodyGroup.rotation.z,
          (desiredX - state.cloudX) * -0.08,
          0.15
        );
        world.cloudBodyGroup.rotation.y = Math.sin(elapsed * 0.8) * 0.08;
      }

      // 「雲だけが白い」：晴天〜霧雨域 (water <= 0.36) では太陽を受ける純白カリフラワークラウン (L=0.98) を保ち、
      // 大雨〜雷雲域で重厚な雨雲トーンへ滑らかに遷移しつつ3層の立体明度差を維持
      const wCloud = state.waterLevel;
      const stormT = clamp((wCloud - 0.34) / 0.66, 0.0, 1.0);
      const lCrown = wCloud <= 0.34
        ? lerp(0.98, 0.96, wCloud / 0.34)
        : lerp(0.96, 0.52, Math.pow(stormT, 0.92));
      const cCrown = wCloud <= 0.34 ? 0.008 : lerp(0.012, 0.044, stormT);
      const hCrown = wCloud <= 0.34 ? 90 : lut.oklchH;

      const lMid = wCloud <= 0.34
        ? lerp(0.90, 0.85, wCloud / 0.34)
        : lerp(0.85, 0.33, Math.pow(stormT, 0.90));
      const cMid = wCloud <= 0.34 ? 0.020 : lut.oklchC + 0.014;
      const hMid = lut.oklchH;

      const lBase = wCloud <= 0.34
        ? lerp(0.65, 0.59, wCloud / 0.34)
        : lerp(0.59, 0.19, Math.pow(stormT, 0.88));
      const cBase = lut.oklchC + 0.028;
      const hBase = lut.oklchH + 6;

      const M = texLib.materials;
      M.mat_cloud_crown.color.setHex(OKLCH.toHex(lCrown, cCrown, hCrown));
      M.mat_cloud_mid.color.setHex(OKLCH.toHex(lMid, cMid, hMid));
      M.mat_cloud_base.color.setHex(OKLCH.toHex(lBase, cBase, hBase));

      const pulseGlow = lut.coreGlow * (0.65 + Math.sin(elapsed * 7.5) * 0.35);
      // 晴天〜霧雨時は雲頂の太陽光前方散乱で純白の輝きを補助し、雷雲時は金色稲妻コア発光へ切替
      const sunnyScatter = (1.0 - clamp(wCloud / 0.48, 0.0, 1.0)) * 0.14;
      if (lut.coreGlow > 0.01) {
        M.mat_cloud_crown.emissive.setHex(0xffdf72);
        M.mat_cloud_crown.emissiveIntensity = pulseGlow * 0.16;
      } else {
        M.mat_cloud_crown.emissive.setHex(0xffffff);
        M.mat_cloud_crown.emissiveIntensity = sunnyScatter;
      }
      M.mat_cloud_mid.emissiveIntensity = pulseGlow * 0.36;
      M.mat_cloud_base.emissiveIntensity = pulseGlow * 0.58;

      world.thunderLight.intensity = pulseGlow * 2.4;
      world.thunderCrown.visible = lut.canDrawLightning;
      if (lut.canDrawLightning) {
        world.thunderCrown.rotation.y = Math.sin(elapsed * 4.0) * 0.25;
        world.thunderCrown.position.y = 1.06 + Math.sin(elapsed * 6.0) * 0.05;
      }

      const blink = Math.sin(elapsed * 1.7) > 0.96 ? 0.15 : 1.0;
      world.cEyeL.scale.y = blink;
      world.cEyeR.scale.y = blink;
      for (let i = 0; i < world.cloudPuffs.length; i++) {
        const cp = world.cloudPuffs[i];
        const breathe = 1 + Math.sin(elapsed * 2.5 + i * 0.7) * 0.032;
        cp.mesh.scale.set(cp.base.rx * breathe, cp.base.ry * breathe, cp.base.rz * breathe);
      }

      // 実地表高さ getSurfaceHeightAt に完全追従する雲地面影（水量増加で 0.42 → 0.82 へ濃くなる）＆予測リング
      const groundY = world.getSurfaceHeightAt(state.cloudX, state.cloudZ, state.pondWater);
      world.cloudGroundShadow.position.set(state.cloudX, groundY + 0.014, state.cloudZ);
      world.cloudGroundShadow.scale.set(2.55 * lut.scaleXZ, 1, 2.22 * lut.scaleXZ);
      world.cloudGroundShadow.material.opacity = lerp(0.42, 0.82, state.waterLevel);

      world.rainTargetRing.position.set(state.cloudX, groundY + 0.024, state.cloudZ);
      const ringDiam = lut.rainRadius * 2.0 * (0.96 + Math.sin(elapsed * 4.0) * 0.04);
      world.rainTargetRing.scale.set(ringDiam, 1, ringDiam);

      // 海からの水滴吸い上げアニメーション
      const isAbsorbingSea = state.cloudX <= BAKE.SEA_CONFIG.forgivingAbsorbX && state.waterLevel < 0.995;
      for (let i = 0; i < world.absorbDrops.length; i++) {
        const ad = world.absorbDrops[i];
        if (isAbsorbingSea) {
          ad.mesh.visible = true;
          ad.t = (ad.t + dt * 1.35) % 1.0;
          const swirlA = elapsed * 2.4 + i * 0.7;
          const rad = (1 - ad.t) * 1.35;
          ad.mesh.position.set(
            state.cloudX + Math.cos(swirlA) * rad,
            -0.05 + ad.t * (cloudY - 0.1),
            state.cloudZ + Math.sin(swirlA) * rad
          );
          ad.mesh.scale.setScalar(1.4 + Math.sin(ad.t * Math.PI) * 1.2);
        } else {
          ad.mesh.visible = false;
        }
      }

      // 立体雨粒 320粒の落下更新（実地表より下へ突き抜けない）
      const activeCount = state.activeRainIntensity > 0.04 ? lut.rainDropCount : 0;
      const minRainBaseY = Math.max(0.08, groundY + 0.08);
      for (let i = 0; i < world.raindropParticles.length; i++) {
        const rp = world.raindropParticles[i];
        if (i < activeCount) {
          rp.yFrac -= (dt * lut.rainSpeed * rp.speedJitter) / Math.max(1.5, cloudY - minRainBaseY);
          if (rp.yFrac < 0) {
            rp.yFrac += 1.0;
            rp.angle = Math.random() * Math.PI * 2;
            rp.normR = Math.sqrt(Math.random());
          }
          const rr = rp.normR * lut.rainRadius * 0.85;
          dummy.position.set(
            state.cloudX + Math.cos(rp.angle) * rr,
            minRainBaseY + rp.yFrac * Math.max(0.8, cloudY - minRainBaseY - 0.35),
            state.cloudZ + Math.sin(rp.angle) * rr
          );
          dummy.rotation.set(0, 0, state.giantFanActive ? -0.25 : 0);
          const th = lut.dropThickness;
          dummy.scale.set(th, th * 1.35, th);
        } else {
          dummy.position.set(0, -30, 0);
          dummy.scale.setScalar(0.001);
        }
        dummy.updateMatrix();
        world.raindropInst.setMatrixAt(i, dummy.matrix);
      }
      world.raindropInst.instanceMatrix.needsUpdate = true;

      // 降雨中の水面・水たまり着水リング波紋アニメーション
      for (let i = 0; i < world.splashRipples.length; i++) {
        const sr = world.splashRipples[i];
        if (state.activeRainIntensity > 0.06 && state.cloudX > BAKE.SEA_CONFIG.shorelineX) {
          const prevPhase = sr.phase;
          sr.phase = (sr.phase + dt * (1.45 + (i % 3) * 0.28)) % 1.0;
          if (sr.phase < prevPhase || !sr.mesh.visible) {
            const ang = (i * 2.399) + elapsed * 1.7;
            const rad = ((i + 1) / world.splashRipples.length) * lut.rainRadius * 0.78;
            sr.x = state.cloudX + Math.cos(ang) * rad;
            sr.z = state.cloudZ + Math.sin(ang) * rad;
            sr.y = world.getSurfaceHeightAt(sr.x, sr.z, state.pondWater) + 0.025;
          }
          sr.mesh.visible = true;
          sr.mesh.position.set(sr.x, sr.y, sr.z);
          const sc = 0.22 + sr.phase * 1.25;
          sr.mesh.scale.set(sc, 1, sc);
          sr.mesh.material.opacity = (1.0 - sr.phase) * 0.56 * state.activeRainIntensity;
        } else {
          sr.mesh.visible = false;
        }
      }

      // -----------------------------------------------------------------------
      // 3. 海の波・波打ち際フォーム・小舟・遠景雲・海草・旋回カモメ3羽の常時環境モーション
      // -----------------------------------------------------------------------
      const seaPos = world.seaMesh.geometry.attributes.position;
      for (let i = 0; i < seaPos.count; i++) {
        const sx = seaPos.getX(i);
        const sz = seaPos.getZ(i);
        const wave =
          Math.sin(sx * 0.55 + elapsed * 1.9) * 0.075 +
          Math.cos(sz * 0.48 + elapsed * 1.5) * 0.055;
        seaPos.setY(i, world.seaBaseY[i] + wave);
      }
      seaPos.needsUpdate = true;
      M.mat_sea_water.map.offset.x = (elapsed * 0.018) % 1;
      M.mat_sea_water.bumpMap.offset.y = (elapsed * 0.024) % 1;

      // 波打ち際フォームの寄せ引き＆明滅アニメーション
      if (world.shoreFoamBands && world.shoreFoamBands.length >= 2) {
        const surge0 = Math.sin(elapsed * 1.9);
        const surge1 = Math.sin(elapsed * 1.9 - 1.15);
        world.shoreFoamBands[0].position.x = -5.05 + surge0 * 0.18;
        world.shoreFoamBands[0].material.opacity = 0.52 + (surge0 * 0.5 + 0.5) * 0.32;
        world.shoreFoamBands[1].position.x = -5.55 + surge1 * 0.22;
        world.shoreFoamBands[1].material.opacity = 0.34 + (surge1 * 0.5 + 0.5) * 0.28;
      }

      world.boatGroup.position.y = -0.04 + Math.sin(elapsed * 1.8) * 0.06;
      world.boatGroup.rotation.z = Math.sin(elapsed * 1.5) * 0.07;
      world.boatGroup.rotation.x = Math.cos(elapsed * 1.2) * 0.05;

      const needWaterHint = state.waterLevel < 0.22;
      for (let i = 0; i < world.seaHintRings.length; i++) {
        const sr = world.seaHintRings[i];
        const pulse = 1 + Math.sin(elapsed * 3.2 - i * 0.9) * (needWaterHint ? 0.24 : 0.08);
        sr.scale.set(pulse, pulse, 1);
        sr.position.y = -0.02 + Math.sin(elapsed * 2.2 + i) * 0.03;
      }

      // 遠景水平線積雲のゆったりした漂い
      for (let i = 0; i < world.distantCloudActors.length; i++) {
        const dc = world.distantCloudActors[i];
        dc.angle += dt * dc.def.speed;
        dc.group.position.x = Math.cos(dc.angle) * dc.def.dist;
        dc.group.position.z = Math.sin(dc.angle) * dc.def.dist;
        dc.group.lookAt(0, dc.def.y * 0.7, 0);
      }

      // 前景の浅瀬海草の揺れ
      for (let i = 0; i < world.fgKelpBlades.length; i++) {
        world.fgKelpBlades[i].rotation.z = Math.sin(elapsed * 2.0 + i * 1.1) * 0.14;
      }

      // 海上空を旋回するカモメ 3羽
      for (let i = 0; i < world.seagullActors.length; i++) {
        const sg = world.seagullActors[i];
        const d = sg.def;
        const t = elapsed * d.speed + d.phase;
        const bx = d.centerX + Math.cos(t) * d.radiusX;
        const bz = d.centerZ + Math.sin(t) * d.radiusZ;
        const by = d.baseY + Math.sin(t * 2.0) * 0.34;
        const nextT = t + 0.05;
        const nx = d.centerX + Math.cos(nextT) * d.radiusX;
        const nz = d.centerZ + Math.sin(nextT) * d.radiusZ;
        sg.group.position.set(bx, by, bz);
        sg.group.lookAt(nx, by, nz);
        sg.group.rotation.z = -0.22; // 旋回バンク角
        const flap = Math.sin(elapsed * 6.2 + i * 2.1) * 0.38;
        sg.wingR.rotation.z = 0.14 + flap;
        sg.wingL.rotation.z = -0.14 - flap;
      }

      // -----------------------------------------------------------------------
      // 4. 動的ウェットシェーディング（雨濡れ光沢と暗色化）＆ 町の蓄積変化
      // -----------------------------------------------------------------------
      // (a) 畑の土：乾いたふかふか土 (L=0.64, rough=0.94) → 水を吸って黒く濡れ光る黒土 (L=0.32, rough=0.24)
      M.mat_farm_soil.color.setHex(
        OKLCH.toHex(
          lerp(0.64, 0.32, state.farmMoisture),
          lerp(0.065, 0.050, state.farmMoisture),
          lerp(55, 48, state.farmMoisture)
        )
      );
      M.mat_farm_soil.roughness = lerp(0.94, 0.24, state.farmMoisture);
      M.mat_farm_soil.envMapIntensity = lerp(0.28, 0.95, state.farmMoisture);

      // (b) 運動場トラック：乾いた赤土 (L=0.70, rough=0.90) → ぬかるみ水膜反射 (L=0.42, rough=0.22)
      M.mat_sports_track.color.setHex(
        OKLCH.toHex(
          lerp(0.70, 0.42, state.sportsMud),
          lerp(0.072, 0.065, state.sportsMud),
          lerp(64, 56, state.sportsMud)
        )
      );
      M.mat_sports_track.roughness = lerp(0.90, 0.22, state.sportsMud);
      M.mat_sports_track.envMapIntensity = lerp(0.30, 0.95, state.sportsMud);

      // (c) 石畳プロムナード：水たまり蓄積に応じた雨濡れ石畳光沢 (rough: 0.82 → 0.28, L: 0.64 → 0.48)
      let puddleSum = 0;
      for (let i = 0; i < state.puddleLevels.length; i++) {
        puddleSum += state.puddleLevels[i];
      }
      const avgPuddle = puddleSum / Math.max(1, state.puddleLevels.length);
      const stoneWetness = clamp(avgPuddle * 1.45, 0, 1);
      M.mat_stone_path.color.setHex(
        OKLCH.toHex(lerp(0.64, 0.48, stoneWetness), 0.028, 75)
      );
      M.mat_stone_path.roughness = lerp(0.82, 0.28, stoneWetness);
      M.mat_stone_path.envMapIntensity = lerp(0.40, 0.92, stoneWetness);

      // 野菜16株の成長
      for (let i = 0; i < world.vegetableActors.length; i++) {
        const va = world.vegetableActors[i];
        const growth = clamp((state.farmMoisture - va.slot.bloomThreshold * 0.5) / 0.42, 0, 1);
        const sproutS = clamp(0.45 + state.farmMoisture * 0.95, 0.45, 1.2);
        va.sproutGroup.scale.setScalar(sproutS);
        const fruitS = growth <= 0.01 ? 0.001 : growth * (1 + Math.sin(elapsed * 3 + i) * 0.03);
        va.fruit.scale.setScalar(fruitS);
      }

      // 花畑 72株の開花更新（各株の実地表高さ flowerBaseHeights に密着）
      for (let i = 0; i < BAKE.FLOWER_SLOTS.length; i++) {
        const fl = BAKE.FLOWER_SLOTS[i];
        const bloom = clamp((state.farmMoisture - fl.unlockAtFarmLevel + 0.12) / 0.18, 0, 1);
        if (bloom > 0.01) {
          const sway = Math.sin(elapsed * 2.5 + i * 0.6) * 0.08;
          const sc = fl.scale * bloom;
          const fBaseY = world.flowerBaseHeights[i];
          dummy.position.set(fl.x, fBaseY + 0.13 * sc, fl.z);
          dummy.rotation.set(sway, fl.rotY, -sway);
          dummy.scale.set(sc, sc, sc);
          dummy.updateMatrix();
          world.flowerStemInst.setMatrixAt(i, dummy.matrix);

          dummy.position.set(fl.x + sway * 0.12, fBaseY + 0.27 * sc, fl.z - sway * 0.12);
          dummy.updateMatrix();
          world.flowerHeadInst.setMatrixAt(i, dummy.matrix);
        } else {
          dummy.position.set(fl.x, -5, fl.z);
          dummy.scale.setScalar(0.001);
          dummy.updateMatrix();
          world.flowerStemInst.setMatrixAt(i, dummy.matrix);
          world.flowerHeadInst.setMatrixAt(i, dummy.matrix);
        }
      }
      world.flowerStemInst.instanceMatrix.needsUpdate = true;
      world.flowerHeadInst.instanceMatrix.needsUpdate = true;

      // 池の水位上昇・蓮の葉・カエル6匹
      if (state.pondWater > 0.03) {
        world.pondWaterMesh.visible = true;
        const wScale = clamp(0.32 + state.pondWater * 0.68, 0.32, 1.0);
        const waterY = lerp(0.04, 0.31, state.pondWater);
        world.pondWaterMesh.position.y = waterY;
        world.pondWaterMesh.scale.set(wScale, 1, wScale);

        for (let i = 0; i < world.lilyPadActors.length; i++) {
          const lp = world.lilyPadActors[i];
          const padS = clamp((state.pondWater - 0.10 - i * 0.07) / 0.22, 0, 1);
          lp.group.visible = padS > 0.02;
          lp.group.scale.setScalar(Math.max(0.001, padS));
          lp.group.position.y = waterY + 0.035 + Math.sin(elapsed * 2 + i) * 0.01;
        }

        for (let i = 0; i < world.frogActors.length; i++) {
          const fa = world.frogActors[i];
          const active = state.pondWater >= fa.def.returnThreshold;
          fa.group.visible = active;
          if (active) {
            const hop = Math.max(0, Math.sin(elapsed * 4.2 + fa.hopPhase)) * 0.22;
            const basePerchY = fa.def.onPad >= 0 ? waterY + 0.06 : 0.34;
            fa.group.position.y = basePerchY + hop;
            fa.group.scale.setScalar(1.0);
            const croakPuff = 0.85 + Math.max(0, Math.sin(elapsed * 6.5 + i * 1.3)) * 0.65;
            fa.throat.scale.setScalar(croakPuff);
          }
        }
      } else {
        world.pondWaterMesh.visible = false;
      }

      // 洗濯物 12枚
      for (let i = 0; i < world.garmentActors.length; i++) {
        const ga = world.garmentActors[i];
        const w = state.laundryWetness;
        tempCol.copy(ga.dryColor).lerp(ga.wetColor, w);
        ga.mat.color.copy(tempCol);
        ga.mat.roughness = lerp(0.92, 0.45, w);
        const breeze = Math.sin(elapsed * (state.giantFanActive ? 9.0 : 2.6) + ga.def.phaseOffset);
        ga.pivot.rotation.x = breeze * (0.24 - w * 0.17);
        ga.mesh.scale.set(1 - w * 0.10, 1 + w * 0.22, 1);
        if (w > 0.35) {
          ga.drip.visible = true;
          const dripT = (elapsed * 1.8 + i * 0.27) % 1.0;
          ga.drip.position.y = -0.72 - dripT * 0.65;
          ga.drip.scale.setScalar(1 - dripT * 0.6);
        } else {
          ga.drip.visible = false;
        }
      }

      // 運動会の走者＆応援 6体（接地影が地上に留まり、ジャンプ時はスケールと不透明度が物理変化）
      for (let i = 0; i < world.buntingFlags.length; i++) {
        world.buntingFlags[i].rotation.x = Math.sin(elapsed * 3.5 + i * 0.5) * 0.22;
      }
      for (let i = 0; i < world.sportsActors.length; i++) {
        const sa = world.sportsActors[i];
        const act = sa.actor;
        let rx = sa.def.anchorX;
        let rz = sa.def.anchorZ;
        let bounce = 0;

        if (!state.sportsHalted) {
          act.steam.visible = false;
          if (sa.def.role === 'runner') {
            const spd = sa.def.speedRad * (1 - state.sportsMud * 0.45);
            sa.angle += dt * spd;
            rx = BAKE.SPOT_REACTION_DEFS.sports.centerX + Math.cos(sa.angle) * sa.def.trackRadiusX;
            rz = BAKE.SPOT_REACTION_DEFS.sports.centerZ + Math.sin(sa.angle) * sa.def.trackRadiusZ;
            bounce = Math.abs(Math.sin(elapsed * 9 + i)) * 0.14;
            act.group.rotation.y = -sa.angle;
            act.armL.rotation.x = Math.sin(elapsed * 9 + i) * 0.7;
            act.armR.rotation.x = -Math.sin(elapsed * 9 + i) * 0.7;
          } else {
            bounce = Math.abs(Math.sin(elapsed * 5 + i)) * 0.10;
            act.group.rotation.y = i === 4 ? 0.9 : -0.9;
            act.armL.rotation.z = 2.3 + Math.sin(elapsed * 8) * 0.3;
            act.armR.rotation.z = -2.3 - Math.sin(elapsed * 8) * 0.3;
          }
        } else {
          if (sa.def.role === 'runner') {
            rx = BAKE.SPOT_REACTION_DEFS.sports.centerX + Math.cos(sa.angle) * sa.def.trackRadiusX;
            rz = BAKE.SPOT_REACTION_DEFS.sports.centerZ + Math.sin(sa.angle) * sa.def.trackRadiusZ;
          }
          bounce = Math.abs(Math.sin(elapsed * 7 + i)) * 0.08;
          act.group.rotation.y = Math.sin(elapsed * 5 + i) * 0.35;
          act.armL.rotation.z = 2.55;
          act.armR.rotation.z = -2.55;
          act.steam.visible = true;
          act.steam.position.y = 1.06 + ((elapsed * 1.4 + i * 0.3) % 0.35);
        }

        const surfY = world.getSurfaceHeightAt(rx, rz);
        act.group.position.set(rx, surfY + bounce, rz);
        sa.ao.position.set(rx, surfY + 0.008, rz);
        const aoScale = 0.64 * Math.max(0.42, 1.0 - bounce * 1.1);
        sa.ao.scale.set(aoScale, 1, aoScale);
        sa.ao.material.opacity = clamp(0.78 - bounce * 1.5, 0.20, 0.78);
      }

      // 有機水たまり10個 ＆ 立体7色虹アーチ
      for (let i = 0; i < world.puddleActors.length; i++) {
        const pa = world.puddleActors[i];
        const lv = state.puddleLevels[i];
        pa.mesh.visible = lv > 0.03;
        if (pa.mesh.visible) {
          pa.mesh.scale.set(pa.def.rx * lv, 1, pa.def.rz * lv);
        }
      }

      if (state.rainbowActive) {
        world.rainbowGroup.visible = true;
        for (let b = 0; b < world.rainbowMats.length; b++) {
          world.rainbowMats[b].opacity = lerp(world.rainbowMats[b].opacity, 0.86, Math.min(1, dt * 2.4));
        }
      } else {
        world.rainbowGroup.visible = false;
      }

      // -----------------------------------------------------------------------
      // 5. 家屋8窓から見える住民の顔
      // -----------------------------------------------------------------------
      for (let i = 0; i < world.windowActors.length; i++) {
        const wa = world.windowActors[i];
        const mood = state.windowMoods[i];
        wa.neutralEyes.visible = mood === 'NEUTRAL';
        wa.happyFace.visible = mood === 'HAPPY';
        wa.angryFace.visible = mood === 'ANGRY';

        if (mood === 'HAPPY') {
          wa.resident.position.y = -0.10 + Math.abs(Math.sin(elapsed * 5.2 + i)) * 0.06;
          wa.handL.position.y = 0.16 + Math.sin(elapsed * 7 + i) * 0.09;
          wa.handR.position.y = 0.16 + Math.cos(elapsed * 7 + i) * 0.09;
          wa.cheekL.scale.setScalar(1.05);
          wa.cheekR.scale.setScalar(1.05);
          wa.sillFlowers.scale.setScalar(lerp(wa.sillFlowers.scale.x, 1.0, Math.min(1, dt * 4)));
        } else if (mood === 'ANGRY') {
          wa.resident.position.y = -0.12 + Math.sin(elapsed * 14 + i) * 0.02;
          const puff = 1.48 + Math.sin(elapsed * 9 + i) * 0.18;
          wa.cheekL.scale.setScalar(puff);
          wa.cheekR.scale.setScalar(puff);
          wa.handL.position.y = -0.02;
          wa.handR.position.y = -0.02;
          wa.angrySteam.position.y = 0.44 + ((elapsed * 0.9 + i * 0.2) % 0.22);
          wa.sillFlowers.scale.setScalar(lerp(wa.sillFlowers.scale.x, 0.001, Math.min(1, dt * 4)));
        } else {
          wa.resident.position.y = -0.14 + Math.sin(elapsed * 1.8 + i) * 0.015;
          wa.cheekL.scale.setScalar(0.95);
          wa.cheekR.scale.setScalar(0.95);
          wa.handL.position.y = 0.02;
          wa.handR.position.y = 0.02;
        }
      }

      // 安全避雷針7基の通電回転＆発光アニメーション
      const baseWindmillSpeed = state.giantFanActive ? 3.6 : 1.1;
      for (let i = 0; i < world.safeTargetActors.length; i++) {
        const sta = world.safeTargetActors[i];
        const eTimer = state.energizedTimers[i];
        if (i === 0 && sta.rotor) {
          sta.rotor.rotation.z -= dt * (eTimer > 0 ? 7.5 : baseWindmillSpeed);
        }
        if (sta.glowMat) {
          sta.glowMat.emissiveIntensity = eTimer > 0 ? 1.45 + Math.sin(elapsed * 12) * 0.32 : 0.26;
        }
      }

      for (let i = activeBolts.length - 1; i >= 0; i--) {
        const b = activeBolts[i];
        b.life -= dt;
        b.haloMat.opacity = Math.max(0, (b.life / 0.52) * 0.65);
        if (b.life <= 0) {
          world.lightningGroup.remove(b.group);
          b.coreGeo.dispose();
          b.haloGeo.dispose();
          activeBolts.splice(i, 1);
        }
      }

      // -----------------------------------------------------------------------
      // 6. クライマックス演出（歓迎のお祭り vs 巨大扇風機）＆ 天候連動ライティング
      // -----------------------------------------------------------------------
      world.festivalGroup.visible = state.festivalActive;
      if (state.festivalActive) {
        const festCfg = BAKE.CLIMAX_CONFIG.festivalPlaza;
        M.mat_festival_lantern.emissiveIntensity = 0.68 + Math.sin(elapsed * 4.5) * 0.10;
        for (let l = 0; l < world.festivalLanterns.length; l++) {
          world.festivalLanterns[l].rotation.z = Math.sin(elapsed * 2.4 + l * 0.6) * 0.08;
        }
        for (let d = 0; d < world.festivalDancers.length; d++) {
          const fd = world.festivalDancers[d];
          const a = fd.baseAngle + elapsed * 1.15;
          const dx = festCfg.centerX + Math.cos(a) * 1.42;
          const dz = festCfg.centerZ + Math.sin(a) * 1.28;
          const dSurfY = world.getSurfaceHeightAt(dx, dz);
          const dBounce = Math.abs(Math.sin(elapsed * 6.5 + d)) * 0.18;

          fd.actor.group.position.set(dx, dSurfY + dBounce, dz);
          fd.actor.group.rotation.y = -a + Math.PI * 0.5;
          fd.actor.armL.rotation.z = 2.4 + Math.sin(elapsed * 7 + d) * 0.35;
          fd.actor.armR.rotation.z = -2.4 - Math.sin(elapsed * 7 + d) * 0.35;

          fd.ao.position.set(dx, dSurfY + 0.008, dz);
          const dAoS = 0.62 * Math.max(0.42, 1.0 - dBounce * 1.1);
          fd.ao.scale.set(dAoS, 1, dAoS);
          fd.ao.material.opacity = clamp(0.78 - dBounce * 1.5, 0.20, 0.78);
        }
        for (let c = 0; c < world.confettiPieces.length; c++) {
          const cp = world.confettiPieces[c];
          cp.position.y -= dt * 1.15;
          if (cp.position.y < 0.25) cp.position.y = 4.6;
          cp.rotation.x += dt * 4.0;
          cp.rotation.z += dt * 3.2;
        }
      } else {
        M.mat_festival_lantern.emissiveIntensity = 0.58;
      }

      world.giantFanGroup.visible = state.giantFanActive;
      if (state.giantFanActive) {
        world.fanRotor.rotation.x += dt * 22.0;
        world.fanHead.rotation.y = Math.sin(elapsed * 1.9) * 0.26;
        for (let wr = 0; wr < world.windRings.length; wr++) {
          const ring = world.windRings[wr];
          const flow = (elapsed * 1.8 + wr * 0.2) % 1.0;
          ring.position.x = -0.6 - flow * 11.2;
          ring.scale.setScalar(0.85 + flow * 0.85);
          ring.material.opacity = (1 - flow) * 0.48;
        }
      }

      // 天候・クライマックス連動の空色・太陽光・半球光ダイナミクス
      let targetSkyTop = skyClearTop;
      let targetSkyMid = skyClearMid;
      let targetSunCol = sunClearColor;
      let targetSunInt = 1.68;
      let targetHemiInt = 0.34;

      if (state.festivalActive) {
        targetSkyTop = skyFestTop;
        targetSkyMid = skyFestMid;
        targetSunCol = sunFestivalColor;
        targetSunInt = 1.72;
        targetHemiInt = 0.35;
      } else if (lut.stageNumber === 3) {
        targetSkyTop = skyThunderTop;
        targetSkyMid = skyThunderMid;
        targetSunCol = sunThunderColor;
        targetSunInt = 1.44;
        targetHemiInt = 0.26;
      } else if (lut.stageNumber === 2) {
        targetSkyTop = skyHeavyTop;
        targetSkyMid = skyHeavyMid;
        targetSunInt = 1.56;
        targetHemiInt = 0.30;
      }

      const envLerp = Math.min(1, dt * 2.2);
      world.skyUniforms.uTopColor.value.lerp(targetSkyTop, envLerp);
      world.skyUniforms.uMidColor.value.lerp(targetSkyMid, envLerp);
      world.sunLight.color.lerp(targetSunCol, envLerp);
      world.sunLight.intensity = lerp(world.sunLight.intensity, targetSunInt, envLerp);
      world.hemiLight.intensity = lerp(world.hemiLight.intensity, targetHemiInt, envLerp);

      // 非言語ピクトメーター同期
      for (let p = 0; p < 3; p++) {
        if (dropPips[p]) {
          dropPips[p].classList.toggle('filled', lut.stageNumber >= p + 1);
          dropPips[p].classList.toggle('thunder', lut.stageNumber === 3 && p === 2);
        }
      }
      if (happyPip) {
        happyPip.style.opacity = String(0.35 + Math.min(0.65, state.happyWindowCount * 0.11));
        happyPip.classList.toggle('pulse', state.festivalActive);
      }
      if (angryPip) {
        angryPip.style.opacity = String(0.35 + Math.min(0.65, state.angryWindowCount * 0.11));
        angryPip.classList.toggle('pulse', state.giantFanActive);
      }

      // 7. 透視投影カメラ追従
      orbitYaw = lerp(orbitYaw, targetOrbitYaw, Math.min(1, dt * 5.0));
      orbitPitch = lerp(orbitPitch, targetOrbitPitch, Math.min(1, dt * 5.0));

      const focusX = lerp(0.5, state.cloudX, 0.42);
      const focusZ = lerp(0.3, state.cloudZ, 0.36);
      const focusY = 1.12 + state.waterLevel * 0.32;
      camLookAt.x = lerp(camLookAt.x, focusX, Math.min(1, dt * 4.2));
      camLookAt.y = lerp(camLookAt.y, focusY, Math.min(1, dt * 4.2));
      camLookAt.z = lerp(camLookAt.z, focusZ, Math.min(1, dt * 4.2));

      const baseDist =
        21.2 +
        state.waterLevel * 2.4 +
        (state.festivalActive || state.giantFanActive ? 1.8 : 0.0);
      const camX = camLookAt.x + Math.sin(orbitYaw) * Math.cos(orbitPitch) * baseDist;
      const camY = camLookAt.y + Math.sin(orbitPitch) * baseDist;
      const camZ = camLookAt.z + Math.cos(orbitYaw) * Math.cos(orbitPitch) * baseDist;

      desiredCamPos.set(camX, camY, camZ);
      camera.position.lerp(desiredCamPos, Math.min(1, dt * 4.5));
      camera.lookAt(camLookAt);
    }

    // 初回フレームでカメラ位置を確定させてからレンダーループ開始
    {
      const initFocusX = lerp(0.5, state.cloudX, 0.42);
      const initFocusZ = lerp(0.3, state.cloudZ, 0.36);
      const initFocusY = 0.85 + state.waterLevel * 0.38;
      camLookAt.set(initFocusX, initFocusY, initFocusZ);
      const initDist = 21.2 + state.waterLevel * 2.4;
      camera.position.set(
        camLookAt.x + Math.sin(orbitYaw) * Math.cos(orbitPitch) * initDist,
        camLookAt.y + Math.sin(orbitPitch) * initDist,
        camLookAt.z + Math.cos(orbitYaw) * Math.cos(orbitPitch) * initDist
      );
      camera.lookAt(camLookAt);
    }

    function animate() {
      requestAnimationFrame(animate);
      const dt = Math.min(0.05, clock.getDelta());
      const elapsed = clock.elapsedTime;
      updateSceneForStep(dt, elapsed);
      renderer.render(world.scene, camera);
    }

    animate();

    // デバッグ・自動検証フック公開
    global.__amefuriDebug = {
      state: state,
      texLib: texLib,
      world: world,
      camera: camera,
      renderer: renderer,
      stepVisuals: (dtSec) => {
        updateSceneForStep(dtSec || 0.033, clock.elapsedTime);
        renderer.render(world.scene, camera);
      },
      spawnBoltPreview: spawn3DLightningBolt,
      setOrbit: (yaw, pitch) => {
        orbitYaw = targetOrbitYaw = yaw;
        orbitPitch = targetOrbitPitch = pitch;
      },
      evaluateInteractionInput: (inp) => evaluateInteractionInput(state, inp)
    };
  }

  Amefuri.createInitialGameState = createInitialGameState;
  Amefuri.evaluateInteractionInput = evaluateInteractionInput;
  Amefuri.verifyInteractiveStates = verifyInteractiveStates;
  global.__verifyInteractiveStates = verifyInteractiveStates;

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bootGame);
    } else {
      bootGame();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);

/* ============================================================================
   【完了条件1：全PBRマテリアル（全59種）と使用マップ（map / bumpMap / roughnessMap）の完全対応表】
   すべての主要3Dオブジェクトは以下59種の MeshStandardMaterial（materialRegistry全登録済み）で構成され、
   単色ベタ塗りマテリアルは0件である。全16種の専用Canvas 2D生成関数から同一描画データに基づき
   map / bumpMap / roughnessMap の3枚すべてを導出・割り当て済みである。

   | No | マテリアル名 (materialId)   | 解像度    | 生成関数 (Canvas 2D)           | テクスチャセット (3マップ) | roughness / metalness / envMap | 主な適用対象 |
   |----|-----------------------------|-----------|--------------------------------|----------------------------|--------------------------------|--------------|
   | 01 | mat_cloud_crown             | 512x512   | generateCumulusCloudTexture    | cumulus_puff_512           | 0.86 / 0.00 / 0.42             | 主役積雲の上層カリフラワー頂パフ5個（画面内最高明度 L=0.96） |
   | 02 | mat_cloud_mid               | 512x512   | generateCumulusCloudTexture    | cumulus_puff_512           | 0.90 / 0.00 / 0.38             | 主役積雲の中層非対称張り出しローブ7個（L=0.85） |
   | 03 | mat_cloud_base              | 512x512   | generateCumulusCloudTexture    | cumulus_puff_512           | 0.94 / 0.00 / 0.30             | 主役積雲の下層フラット雲底7個（重みのある青灰暗部 L=0.63→0.18） |
   | 04 | mat_distant_cloud           | 512x512   | generateCumulusCloudTexture    | cumulus_puff_512           | 0.94 / 0.00 / 0.28             | 水平線遠景の綿雲バンド7群 |
   | 05 | mat_meadow_ground           | 1024x1024 | generateGrassMeadowTexture     | grass_meadow_1024          | 0.92 / 0.00 / 0.32             | 町の緑地トッププレート・北側丘陵段丘テラス上面 |
   | 06 | mat_cliff_rock              | 1024x1024 | generateCliffRockTexture       | cliff_rock_1024            | 0.88 / 0.02 / 0.35             | 島の層状岩盤断崖ボディ・灯台岩礁・前景海食岩礁・遠景岩崖・割石A |
   | 07 | mat_distant_hill            | 1024x1024 | generateGrassMeadowTexture     | grass_meadow_1024          | 0.94 / 0.00 / 0.28             | 遠景島嶼6基の丘陵頂上部・遠景広葉樹 |
   | 08 | mat_distant_mountain_near   | 1024x1024 | generateCliffRockTexture       | cliff_rock_1024            | 0.94 / 0.00 / 0.24             | 大気遠近外周連山・第1稜線（距離45〜54m） |
   | 09 | mat_distant_mountain_far    | 1024x1024 | generateCliffRockTexture       | cliff_rock_1024            | 0.96 / 0.00 / 0.20             | 大気遠近外周連山・第2稜線（距離63〜77m） |
   | 10 | mat_coastal_sand            | 1024x1024 | generateCoastalSandTexture     | coastal_sand_1024          | 0.86 / 0.00 / 0.35             | 海岸砂浜スロープ・傾斜海底・遠景島嶼の砂浜裾野リング |
   | 11 | mat_farm_soil               | 1024x1024 | generateFurrowedSoilTexture    | furrowed_soil_1024         | 0.94→0.24 / 0.00 / 0.28→0.95   | 畑の盛り土ベッド・畝4本（降雨で黒土光沢へ動的遷移） |
   | 12 | mat_pond_dry_bed            | 1024x1024 | generateFurrowedSoilTexture    | furrowed_soil_1024         | 0.92 / 0.00 / 0.28             | 乾いた池の底土 |
   | 13 | mat_sports_track            | 1024x1024 | generateFurrowedSoilTexture    | furrowed_soil_1024         | 0.90→0.22 / 0.00 / 0.30→0.95   | 運動会楕円トラック（降雨でぬかるみ水膜光沢へ動的遷移） |
   | 14 | mat_sea_water               | 1024x1024 | generateWaterRippleTexture     | water_caustics_1024        | 0.08 / 0.08 / 1.25             | 太陽鏡面反射と水深透過を持つ深いマリンブルー海面 |
   | 15 | mat_sea_foam                | 1024x1024 | generateWaterRippleTexture     | water_caustics_1024        | 0.42 / 0.02 / 0.48             | 海岸線の2層砕け波フォーム帯・前景岩礁の波泡リング |
   | 16 | mat_pond_water              | 1024x1024 | generateWaterRippleTexture     | water_caustics_1024        | 0.06 / 0.10 / 1.35             | 池の高反射上昇水面メッシュ |
   | 17 | mat_puddle_water            | 1024x1024 | generateWaterRippleTexture     | water_caustics_1024        | 0.06 / 0.10 / 1.35             | 有機曲線形状の水たまり10個 |
   | 18 | mat_raindrop_3d             | 1024x1024 | generateWaterRippleTexture     | water_caustics_1024        | 0.10 / 0.08 / 1.35             | 立体雨粒320粒・海面吸水ビーズ18粒・海上誘導リング3連 |
   | 19 | mat_timber_dark             | 512x512   | generateWoodTimberTexture      | wood_timber_512            | 0.80 / 0.00 / 0.34             | 広葉樹・糸杉の根張り幹・二股枝・家屋の破風板・垂木・玄関・窓枠・物干し柱・万国旗支柱・提灯柱 |
   | 20 | mat_timber_warm             | 512x512   | generateWoodTimberTexture      | wood_timber_512            | 0.80 / 0.00 / 0.34             | 風車塔・桟橋・木舟・納屋ウィング・雨戸・横桟付き木柵・万国旗麻縄・柳カゴ・観戦ベンチ・お祭り屋台 |
   | 21 | mat_stone_path              | 512x512   | generateStoneMasonryTexture    | stone_masonry_512          | 0.82→0.28 / 0.02 / 0.40→0.92   | 石畳十字路・北段丘3段石階段・玄関踏み段・煙突（降雨で濡れ光沢変化） |
   | 22 | mat_stone_rim               | 512x512   | generateStoneMasonryTexture    | stone_masonry_512          | 0.82 / 0.02 / 0.40             | 北段丘石垣・家屋基礎＆四隅クオイン・鬼瓦・池の石縁・割石B |
   | 23 | mat_plaster_cream           | 512x512   | generatePlasterWallTexture     | plaster_wall_512           | 0.93 / 0.00 / 0.28             | 家屋3棟・ドーマー・八角小塔・灯台の完全マット砂漆喰壁 |
   | 24 | mat_plaster_ochre           | 512x512   | generatePlasterWallTexture     | plaster_wall_512           | 0.93 / 0.00 / 0.28             | 東側家屋の黄土マット砂漆喰壁 |
   | 25 | mat_roof_terracotta         | 512x512   | generateCeramicRoofTexture     | ceramic_tile_512           | 0.26 / 0.06 / 0.95             | 西家屋・納屋・玄関庇・風車・灯台・花鉢の赤釉薬陶器瓦 |
   | 26 | mat_roof_cobalt             | 512x512   | generateCeramicRoofTexture     | ceramic_tile_512           | 0.26 / 0.06 / 0.95             | 北中央家屋・ドーマー・玄関庇の青釉薬陶器瓦 |
   | 27 | mat_roof_moss               | 512x512   | generateCeramicRoofTexture     | ceramic_tile_512           | 0.26 / 0.06 / 0.95             | 東家屋・玄関庇の緑釉薬陶器瓦 |
   | 28 | mat_roof_ochre              | 512x512   | generateCeramicRoofTexture     | ceramic_tile_512           | 0.26 / 0.06 / 0.95             | 南東家屋・八角小塔・玄関庇の黄土釉薬陶器瓦 |
   | 29 | mat_cloth_white             | 512x512   | generateWovenFabricTexture     | woven_fabric_512           | 0.92 / 0.00 / 0.30             | 洗濯物12枚・白組カゴ・白線・湯気・旋回カモメ3羽＆前景海鳥 |
   | 30 | mat_cloth_sky               | 512x512   | generateWovenFabricTexture     | woven_fabric_512           | 0.92 / 0.00 / 0.30             | 住民衣服・万国旗・東屋台屋根・運動会白組服・洗濯カゴ布 |
   | 31 | mat_cloth_coral             | 512x512   | generateWovenFabricTexture     | woven_fabric_512           | 0.92 / 0.00 / 0.30             | 紅組カゴ・紅組服・洗濯ばさみ・西屋台屋根・扇風機ノーズ・前景花 |
   | 32 | mat_cloth_gold              | 512x512   | generateWovenFabricTexture     | woven_fabric_512           | 0.92 / 0.00 / 0.30             | 万国旗・北屋台屋根・お祭り衣装・干し草ロール・海鳥くちばし |
   | 33 | mat_cloth_sail              | 512x512   | generateWovenFabricTexture     | woven_fabric_512           | 0.90 / 0.00 / 0.30             | 風車4枚帆布・木舟の帆・東家屋サンシェードパーゴラ布 |
   | 34 | mat_metal_iron              | 512x512   | generateBrushedMetalTexture    | brushed_metal_512          | 0.38 / 0.88 / 1.35             | 街灯4基の鍛鉄支柱＆傘・和紙提灯の黒漆上下口輪＆カテナリー吊り黒コード |
   | 35 | mat_metal_copper            | 512x512   | generateBrushedMetalTexture    | brushed_metal_512          | 0.24 / 0.88 / 1.35             | 避雷針ロッド7基・風車ハブ・万国旗ポール擬宝珠・玄関ノブ・風見鶏 |
   | 36 | mat_metal_chrome            | 512x512   | generateBrushedMetalTexture    | brushed_metal_512          | 0.14 / 0.88 / 1.35             | 巨大扇風機の支柱・二重保護ガード・4枚プロペラ羽根 |
   | 37 | mat_metal_fan_body          | 512x512   | generateBrushedMetalTexture    | brushed_metal_512          | 0.26 / 0.84 / 1.35             | 巨大扇風機のベース台座・モーターハウジング |
   | 38 | mat_lantern_glass           | 512x512   | generateBrushedMetalTexture    | brushed_metal_512          | 0.16 / 0.14 / 1.35             | 灯台ホヤ・街灯ガラス球・風車フィニアル・ドーマー窓・雷クラウン |
   | 39 | mat_foliage_canopy          | 512x512   | generateLeafVenationTexture    | foliage_leaf_512           | 0.48 / 0.00 / 0.52             | 広葉樹20本の明暗3房樹冠・花果樹6本・5枚葉草束220株・花茎・双葉・前景低木 |
   | 40 | mat_foliage_cypress         | 512x512   | generateLeafVenationTexture    | foliage_leaf_512           | 0.52 / 0.00 / 0.48             | 海岸糸杉10本の3段テーパー樹冠・遠景糸杉・前景海草 |
   | 41 | mat_lily_pad                | 512x512   | generateLeafVenationTexture    | foliage_leaf_512           | 0.48 / 0.00 / 0.52             | 池に浮かぶ葉脈付き蓮の葉5枚 |
   | 42 | mat_veg_cabbage             | 512x512   | generateLeafVenationTexture    | foliage_leaf_512           | 0.46 / 0.00 / 0.55             | 畑第4列の葉脈キャベツ4株 |
   | 43 | mat_flower_petal            | 512x512   | generateLeafVenationTexture    | foliage_leaf_512           | 0.50 / 0.00 / 0.45             | 花畑72株の5色花弁ヘッド |
   | 44 | mat_frog_green              | 512x512   | generateGlossySkinTexture      | glossy_organic_512         | 0.16 / 0.02 / 1.15             | 池に戻る立体カエル6匹の濡れ光沢表皮 |
   | 45 | mat_frog_belly              | 512x512   | generateGlossySkinTexture      | glossy_organic_512         | 0.28 / 0.00 / 0.75             | カエル6匹の膨らむ鳴き袋 |
   | 46 | mat_veg_tomato              | 512x512   | generateGlossySkinTexture      | glossy_organic_512         | 0.16 / 0.02 / 1.15             | 畑第1列のみずみずしい高光沢トマト4株 |
   | 47 | mat_veg_carrot              | 512x512   | generateGlossySkinTexture      | glossy_organic_512         | 0.24 / 0.02 / 0.90             | 畑第2列のニンジン4株・花果樹6本の果実アクセント36粒 |
   | 48 | mat_veg_pumpkin             | 512x512   | generateGlossySkinTexture      | glossy_organic_512         | 0.26 / 0.02 / 0.88             | 畑第3列のカボチャ4株 |
   | 49 | mat_eye_dark                | 512x512   | generateGlossySkinTexture      | glossy_organic_512         | 0.14 / 0.05 / 1.25             | 雲・カエル・住民の濡れ艶の瞳・眉・口・窓奥暗がり |
   | 50 | mat_festival_lantern        | 512x512   | generateWashiLanternTexture    | washi_lantern_512          | 0.72 / 0.00 / 0.35             | 黒竹横ひごリブ8本と和紙透過光を持つお祭り提灯22灯＋櫓提灯2灯 |
   | 51 | mat_resident_skin           | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512         | 0.74 / 0.00 / 0.34             | 窓の住民8人・運動会6人・お祭り踊り手6人の肌 |
   | 52 | mat_cloud_cheek             | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512         | 0.68 / 0.00 / 0.36             | 雲と住民のほっぺ・池の蓮の花・窓辺プランター花 |
   | 53 | mat_rainbow_0_red           | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512         | 0.32 / 0.04 / 0.65             | 立体虹アーチ第1層（赤） |
   | 54 | mat_rainbow_1_orange        | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512         | 0.32 / 0.04 / 0.65             | 立体虹アーチ第2層（橙） |
   | 55 | mat_rainbow_2_yellow        | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512         | 0.32 / 0.04 / 0.65             | 立体虹アーチ第3層（黄） |
   | 56 | mat_rainbow_3_green         | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512         | 0.32 / 0.04 / 0.65             | 立体虹アーチ第4層（緑） |
   | 57 | mat_rainbow_4_cyan          | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512         | 0.32 / 0.04 / 0.65             | 立体虹アーチ第5層（水） |
   | 58 | mat_rainbow_5_blue          | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512         | 0.32 / 0.04 / 0.65             | 立体虹アーチ第6層（青） |
   | 59 | mat_rainbow_6_violet        | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512         | 0.32 / 0.04 / 0.65             | 立体虹アーチ第7層（紫） |
   ============================================================================ */
