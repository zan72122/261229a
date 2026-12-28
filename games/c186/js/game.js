/* ============================================================================
   js/game.js — メインゲームエンジン・状態遷移・連鎖伝播・透視投影カメラ制御
   ----------------------------------------------------------------------------
   - ACESFilmicToneMapping (exposure = 1.08)、2048×2048 PCFSoftShadowMap、PMREM + RoomEnvironment
   - タップ＆ドラッグ操作による透視投影カメラの遠近ダイナミック変化＋外周ドラッグオービット
   - 4段階進行（霧雨→大雨と虹→かみなり雲で稲妻描画→歓迎のお祭り／巨大扇風機分岐）
   - 3種類の視覚的蓄積（雲の大きさと色／野菜・花畑・水たまり・池とカエル・虹／8窓の住民表情）
   - 動画再生型モック禁止要件を満たす実入力変数評価器と window.__verifyInteractiveStates()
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
      waterLevel: 0.22, // 開始直後から少し霧雨を降らせられ、海にもすぐ近い初期水量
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

    // 要素B群の閾値発火判定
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

    // 要素C：住民8窓が、自分の見渡すスポット状態変数＋虹＋避雷針点灯を参照して感情を遷移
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

      // 洗濯物びしょ濡れ・運動会中断は強いプンプン要因、実り・カエル・虹・点灯は強いニコニコ要因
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

    // 町全体の恵みスコア／迷惑スコア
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

    // 要素D：クライマックス状態（巨大扇風機 vs 歓迎のお祭り）の排他発火と救済逆転ルール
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
      // 巨大扇風機稼働中：自動では決して解除されないが、海で吸水し直して外周から畑や池を潤すか
      // 風車に稲妻を灯して住民の怒りを鎮めると扇風機が片付けられ、お祭りへ逆転可能！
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
  // 3. ユーザー操作入力を直接条件分岐式で評価する状態遷移関数（モック禁止要件の中核）
  // ---------------------------------------------------------------------------
  function evaluateInteractionInput(state, input) {
    const BAKE = Amefuri.TOWN_BAKE;
    const act = input.actionType; // 'move_or_absorb' | 'rain' | 'lightning'
    const wx = Number(input.worldX || 0);
    const wz = Number(input.worldZ || 0);
    const dt = Math.max(0.016, Number(input.durationSec || 0.25));

    // (A) 移動・海での吸水入力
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

    // (B) 第3段階・かみなり雲の稲妻ストローク入力
    if (act === 'lightning') {
      const lut = Amefuri.lookupCloudStage(state.waterLevel);
      if (!lut.canDrawLightning) {
        // 水量不足（第3段階未満）での稲妻要求は自動昇格補正せず不成立
        state.outcomeStateId =
          state.waterLevel < 0.08 ? 'STATE_EMPTY_CLOUD_MISS' : 'STATE_LIGHTNING_LOCKED_LOW_WATER';
        return { stateId: state.outcomeStateId, boltKind: 'NONE' };
      }

      const tx = clamp(Number(input.targetX !== undefined ? input.targetX : wx), -12.5, 11.0);
      const tz = clamp(Number(input.targetZ !== undefined ? input.targetZ : wz), -10.0, 10.0);

      // 安全絶対条件：人・動物の保護半径内を狙った場合は絶対に地上落雷させず安全偏向する
      const safety = checkProtectedLivingClearance(tx, tz);
      const nearestRod = findNearestSafeRod(tx, tz);

      state.waterLevel = clamp(state.waterLevel - 0.05, 0.0, 1.0);

      if (safety.violatedZone !== null) {
        // 人・動物の頭上 → 上空または離れた避雷針へくるんと安全偏向（ダメージ・迷惑ゼロ）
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

      // 保護ゾーン外かつ避雷針（風車・街灯・お祭り櫓）の吸引半径内 → 通電ライトアップ成功！
      if (nearestRod && nearestRod.dist <= nearestRod.target.attractRadius) {
        state.energizedTimers[nearestRod.index] = 10.0;
        // 風車点灯時は洗濯物の乾きを少し助け、住民の怒りを和らげる救済効果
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

      // 空き地・海上空への無害なキラキラ空中稲妻ショー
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
    // 1. 巨大扇風機の強風ブロック域内なら押し返されて降雨不可（自動補正なし）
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
    // 2. 水量空っぽ (< 0.08) の場合は自動吸水補正を行わず「水切れ空振り状態」へ独立遷移
    if (lut.stageNumber === 0 || state.waterLevel < 0.08) {
      state.emptyPuffTimer = 0.75;
      state.activeRainIntensity = 0.0;
      propagateTownChains(state);
      state.outcomeStateId = 'STATE_EMPTY_CLOUD_MISS';
      return { stateId: state.outcomeStateId, rained: false, empty: true };
    }

    // 水量を消費して現在の段階（霧雨／大雨／かみなり大雨）の雨を降らせる
    state.waterLevel = clamp(state.waterLevel - lut.waterCostPerSec * dt, 0.0, 1.0);
    state.activeRainIntensity = lut.stageNumber >= 2 ? 1.0 : 0.55;

    if (lut.canSpawnRainbow && state.cloudX > BAKE.SEA_CONFIG.shorelineX) {
      state.heavyRainSunAccum = clamp(state.heavyRainSunAccum + dt * 0.42, 0, 1.5);
    }

    // 各スポットとの距離重なりを評価（寛容な当たり判定）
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

    // 近傍の水たまり蓄積
    for (let p = 0; p < BAKE.PUDDLE_SLOTS.length; p++) {
      const ps = BAKE.PUDDLE_SLOTS[p];
      const dp = Math.hypot(state.cloudX - ps.x, state.cloudZ - ps.z);
      if (dp <= lut.rainRadius + 1.4) {
        state.puddleLevels[p] = clamp(state.puddleLevels[p] + dt * (lut.stageNumber >= 2 ? 0.52 : 0.22), 0, 1.0);
      }
    }

    // 2段階以上の連鎖伝播を実行
    propagateTownChains(state);

    // 排他的到達状態IDの決定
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
  //    有効入力範囲内の異なる具体的入力値を同一条件式に代入し、4種の排他的到達状態と
  //    2段階以上の状態伝播・構造変化を検証して結果を返す
  // ---------------------------------------------------------------------------
  function verifyInteractiveStates() {
    // ケース1：最小水量域（waterLevel = 0.03 < 0.08）での町上空タップ → 自動吸水補正なしの空振り不成立状態
    const s1 = createInitialGameState();
    s1.waterLevel = 0.03;
    const input1 = { actionType: 'rain', worldX: -1.4, worldZ: -3.9, durationSec: 0.6 };
    const res1 = evaluateInteractionInput(s1, input1);

    // ケース2：恵み座標（畑 (-1.4, -3.9) および池 (-1.1, 4.5)）への大雨投入 → 連鎖伝播でお祭り成立状態
    const s2 = createInitialGameState();
    s2.waterLevel = 0.85;
    evaluateInteractionInput(s2, { actionType: 'rain', worldX: -1.4, worldZ: -3.9, durationSec: 2.2 });
    s2.waterLevel = 0.85;
    const input2 = { actionType: 'rain', worldX: -1.1, worldZ: 4.5, durationSec: 2.2 };
    const res2 = evaluateInteractionInput(s2, input2);

    // ケース3：迷惑座標（洗濯物 (4.7, -4.1) および運動会 (4.9, 4.6)）への大雨投入 → 巨大扇風機追い払い破綻状態
    const s3 = createInitialGameState();
    s3.waterLevel = 0.85;
    evaluateInteractionInput(s3, { actionType: 'rain', worldX: 4.7, worldZ: -4.1, durationSec: 2.2 });
    s3.waterLevel = 0.85;
    const input3 = { actionType: 'rain', worldX: 4.9, worldZ: 4.6, durationSec: 2.2 };
    const res3 = evaluateInteractionInput(s3, input3);
    // 扇風機稼働中に町中央 (2.0, 0.0) で雨を降らせようとしてもロックされることを確認
    const fanLockCheck = evaluateInteractionInput(s3, { actionType: 'rain', worldX: 2.0, worldZ: 0.0, durationSec: 0.5 });

    // ケース4：かみなり雲（waterLevel = 0.90）から運動会の住民座標 (4.9, 4.6) への稲妻ストローク → 人・動物保護偏向状態
    const s4 = createInitialGameState();
    s4.waterLevel = 0.90;
    const input4 = { actionType: 'lightning', worldX: 2.5, worldZ: 3.0, targetX: 4.9, targetZ: 4.6, durationSec: 0.2 };
    const res4 = evaluateInteractionInput(s4, input4);

    // ケース5（対比確認）：同じかみなり雲から風車避雷針 (-4.1, -7.1) への稲妻ストローク → 避雷針通電回転状態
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
          '野菜16株と花畑72株が開花・池にカエル6匹が帰還・立体7色虹アーチと広場のお祭り屋台3棟＋提灯16灯＋輪踊り住民6体＋紙吹雪48枚が出現し、住民窓がニコニコ手振り状態へ遷移する。'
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
    renderer.toneMappingExposure = 1.08; // 必須仕様：1.0〜1.15
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const texLib = Amefuri.buildTextureAndMaterialLibrary(renderer);
    const world = Amefuri.buildWorldScene(renderer, texLib);
    const sound = new Amefuri.ProceduralSoundEngine();
    const BAKE = Amefuri.TOWN_BAKE;
    const OKLCH = Amefuri.OKLCH;

    // 透視投影カメラ（操作・雲移動・段階成長・外周オービットで遠近がダイナミックに変化）
    const camera = new THREE.PerspectiveCamera(
      42,
      global.innerWidth / Math.max(1, global.innerHeight),
      0.5,
      180
    );
    const camLookAt = new THREE.Vector3(-1.2, 0.8, 0.3);
    let orbitYaw = -0.10;
    let orbitPitch = 0.62;
    let targetOrbitYaw = -0.10;
    let targetOrbitPitch = 0.62;

    const state = createInitialGameState();
    propagateTownChains(state);

    // UIボタン（完全非言語SVGミュートボタン＆リセット風そよ風ボタン）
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
        sound.playRainbowFanfare();
      });
    }

    // 非言語ピクトメーター要素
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
    // 立体稲妻メッシュ生成（かみなり雲から対象へジグザグまたはコミカル偏向スパイラルを描く）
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
            // 人・動物を避けてくるんと上空へ弧を描くコミカルなループ軌道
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
    // ポインタ／タッチ操作（タップ＆ドラッグのみ・広い許容判定）
    // -------------------------------------------------------------------------
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.05);
    const skyCrownPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BAKE.SEA_CONFIG.cloudCruiseY);
    const intersectPt = new THREE.Vector3();

    let pointerActive = false;
    let pointerId = null;
    let pointerMode = 'none'; // 'cloud_move' | 'lightning_draw' | 'camera_orbit'
    let downClientX = 0;
    let downClientY = 0;
    let lastClientX = 0;
    let lastClientY = 0;
    let downTimeMs = 0;
    let movedPixels = 0;
    let holdRaining = false;
    let tapRainBurstTimer = 0.0;
    let lightningDragEnd = new THREE.Vector3();

    // ドラッグ中の稲妻プレビュー点線球8個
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

      // 第3段階かみなり雲で雲の上部クラウン付近からドラッグ開始した場合は「稲妻お絵描きモード」
      if (lut.canDrawLightning && distToCloudCrown < 1.85) {
        pointerMode = 'lightning_draw';
        screenToPlane(ev.clientX, ev.clientY, groundPlane, lightningDragEnd);
        spawnTouchRing(ev.clientX, ev.clientY, true);
        return;
      }

      // 画面上端の空領域（かつ地面遠方）をドラッグした場合は「3D視点オービット回転」
      const hitGround = screenToPlane(ev.clientX, ev.clientY, groundPlane, intersectPt);
      const outsidePlayfield =
        !hitGround ||
        normY < 0.14 ||
        ((normX < 0.06 || normX > 0.94) && Math.hypot(intersectPt.x, intersectPt.z) > 15.5);

      if (outsidePlayfield) {
        pointerMode = 'camera_orbit';
        return;
      }

      // 通常：地面・海・雲へのタッチ＆ドラッグ（雲をそこへ誘導し、町の上でホールドすれば雨を降らせる）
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
        targetOrbitPitch = clamp(targetOrbitPitch + dy * 0.0042, 0.38, 0.92);
        return;
      }

      if (pointerMode === 'lightning_draw') {
        if (screenToPlane(ev.clientX, ev.clientY, groundPlane, lightningDragEnd)) {
          const startPos = new THREE.Vector3(state.cloudX, BAKE.SEA_CONFIG.cloudCruiseY - 0.3, state.cloudZ);
          const endPos = new THREE.Vector3(
            clamp(lightningDragEnd.x, -12.5, 11.0),
            0.9,
            clamp(lightningDragEnd.z, -10.0, 10.0)
          );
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
          // ドラッグした軌跡の終点へ稲妻を発射（人・動物保護ルール自動適用）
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
          // かみなり雲自体をちょんとタップした場合は気持ちよく大雨シャワー！
          tapRainBurstTimer = 1.05;
        }
        holdRaining = false;
        pointerMode = 'none';
        return;
      }

      if (isTap && screenToPlane(ev.clientX, ev.clientY, groundPlane, intersectPt)) {
        // 第3段階で安全避雷針（風車・街灯・櫓ポール）を直接タップした場合も気持ちよく稲妻点灯！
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
    // 6. フレーム更新ループ（物理・3D蓄積ビジュアル・カメラ遠近・音響同期）
    // -------------------------------------------------------------------------
    const clock = new THREE.Clock();
    const dummy = new THREE.Object3D();
    const tempCol = new THREE.Color();
    let prevFrogs = 0;
    let prevRainbow = false;
    let prevVegRipe = 0;
    let prevMischiefSoundBucket = 0;

    // 空の色パレット（通常晴天 vs かみなり雲のドラマチック空 vs お祭りの祝祭空）
    const skyClearTop = new THREE.Color(OKLCH.toHex(0.54, 0.135, 246));
    const skyThunderTop = new THREE.Color(OKLCH.toHex(0.39, 0.095, 256));
    const skyFestTop = new THREE.Color(OKLCH.toHex(0.52, 0.145, 238));

    function animate() {
      requestAnimationFrame(animate);
      const dt = Math.min(0.05, clock.getDelta());
      const elapsed = clock.elapsedTime;

      // 1. 雲の滑らかな移動追従と巨大扇風機の強風押し返し物理
      let desiredX = state.targetX;
      let desiredZ = state.targetZ;
      if (state.giantFanActive && isBlockedByGiantFan(state, desiredX, desiredZ)) {
        desiredX = BAKE.CLIMAX_CONFIG.giantFan.windPushMinX - 0.85;
        state.targetX = desiredX;
        state.dizzyTimer = Math.max(state.dizzyTimer, 0.6);
      }

      const nextX = lerp(state.cloudX, desiredX, Math.min(1, dt * 6.5));
      const nextZ = lerp(state.cloudZ, desiredZ, Math.min(1, dt * 6.5));

      // 海の上なら常に優しく水を吸い上げる（「寄せれば必ず少し水を吸う」）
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

      // 降雨処理（長押し中またはタップ降雨バースト中）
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

      // タイマー減衰と連鎖更新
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

      // イベント効果音トリガー（野菜実り・カエル帰還・虹出現・いたずらプンプン）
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
      // 2. 蓄積①：主人公の雲メッシュ（大きさ・OKLCH色濃度・重み揺れ・かみなり発光）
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

      // 扇風機に吹き戻されたときはコミカルにくるくる傾いて目を回す
      if (state.dizzyTimer > 0) {
        world.cloudBodyGroup.rotation.z = Math.sin(elapsed * 18) * 0.28;
        world.cloudBodyGroup.rotation.y = Math.sin(elapsed * 12) * 0.35;
      } else {
        world.cloudBodyGroup.rotation.z = lerp(world.cloudBodyGroup.rotation.z, (desiredX - state.cloudX) * -0.08, 0.15);
        world.cloudBodyGroup.rotation.y = Math.sin(elapsed * 0.8) * 0.08;
      }

      const cloudMat = texLib.materials.mat_cloud_puff;
      cloudMat.color.setHex(OKLCH.toHex(lut.oklchL, lut.oklchC, lut.oklchH));
      const pulseGlow = lut.coreGlow * (0.65 + Math.sin(elapsed * 7.5) * 0.35);
      cloudMat.emissiveIntensity = pulseGlow * 0.42;
      world.thunderLight.intensity = pulseGlow * 2.2;
      world.thunderCrown.visible = lut.canDrawLightning;
      if (lut.canDrawLightning) {
        world.thunderCrown.rotation.y = Math.sin(elapsed * 4.0) * 0.25;
        world.thunderCrown.position.y = 0.86 + Math.sin(elapsed * 6.0) * 0.05;
      }

      // 雲の呼吸ぷるぷる＆瞬き
      const blink = Math.sin(elapsed * 1.7) > 0.96 ? 0.15 : 1.0;
      world.cEyeL.scale.y = blink;
      world.cEyeR.scale.y = blink;
      for (let i = 0; i < world.cloudPuffs.length; i++) {
        const cp = world.cloudPuffs[i];
        const breathe = 1 + Math.sin(elapsed * 2.6 + i * 0.9) * 0.035;
        cp.mesh.scale.set(cp.base.rx * breathe, cp.base.ry * breathe, cp.base.rz * breathe);
      }

      // 雲真下の影＆雨ターゲットリング
      world.cloudGroundShadow.position.set(state.cloudX, 0.02, state.cloudZ);
      world.cloudGroundShadow.scale.set(2.4 * lut.scaleXZ, 1, 2.1 * lut.scaleXZ);
      world.rainTargetRing.position.set(state.cloudX, 0.038, state.cloudZ);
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

      // 立体雨粒 320粒の落下更新（InstancedMesh）
      const activeCount = state.activeRainIntensity > 0.04 ? lut.rainDropCount : 0;
      for (let i = 0; i < world.raindropParticles.length; i++) {
        const rp = world.raindropParticles[i];
        if (i < activeCount) {
          rp.yFrac -= (dt * lut.rainSpeed * rp.speedJitter) / Math.max(1.5, cloudY);
          if (rp.yFrac < 0) {
            rp.yFrac += 1.0;
            rp.angle = Math.random() * Math.PI * 2;
            rp.normR = Math.sqrt(Math.random());
          }
          const rr = rp.normR * lut.rainRadius * 0.85;
          dummy.position.set(
            state.cloudX + Math.cos(rp.angle) * rr,
            0.08 + rp.yFrac * (cloudY - 0.35),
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

      // -----------------------------------------------------------------------
      // 3. 海の波・小舟・誘導リングの常時環境モーション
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
      texLib.materials.mat_sea_water.map.offset.x = (elapsed * 0.018) % 1;
      texLib.materials.mat_sea_water.bumpMap.offset.y = (elapsed * 0.024) % 1;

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

      // -----------------------------------------------------------------------
      // 4. 蓄積②：町の変化（畑の土色・野菜16株・花畑72株・池水位とカエル6匹・水たまり10個・虹）
      // -----------------------------------------------------------------------
      // 畑の土が湿るほど深く艶やかな黒土色に変化
      texLib.materials.mat_farm_soil.color.setHex(
        OKLCH.toHex(lerp(0.78, 0.46, state.farmMoisture), 0.06, 56)
      );

      for (let i = 0; i < world.vegetableActors.length; i++) {
        const va = world.vegetableActors[i];
        const growth = clamp((state.farmMoisture - va.slot.bloomThreshold * 0.5) / 0.42, 0, 1);
        const sproutS = clamp(0.45 + state.farmMoisture * 0.95, 0.45, 1.2);
        va.sproutGroup.scale.setScalar(sproutS);
        const fruitS = growth <= 0.01 ? 0.001 : growth * (1 + Math.sin(elapsed * 3 + i) * 0.03);
        va.fruit.scale.setScalar(fruitS);
      }

      // 花畑 72株の開花更新
      for (let i = 0; i < BAKE.FLOWER_SLOTS.length; i++) {
        const fl = BAKE.FLOWER_SLOTS[i];
        const bloom = clamp((state.farmMoisture - fl.unlockAtFarmLevel + 0.12) / 0.18, 0, 1);
        if (bloom > 0.01) {
          const sway = Math.sin(elapsed * 2.5 + i * 0.6) * 0.08;
          const sc = fl.scale * bloom;
          dummy.position.set(fl.x, 0.13 * sc, fl.z);
          dummy.rotation.set(sway, fl.rotY, -sway);
          dummy.scale.set(sc, sc, sc);
          dummy.updateMatrix();
          world.flowerStemInst.setMatrixAt(i, dummy.matrix);

          dummy.position.set(fl.x + sway * 0.12, 0.27 * sc, fl.z - sway * 0.12);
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

      // 池の水位上昇・蓮の葉・カエル6匹のジャンプ＆鳴き袋ぷっくり合唱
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

      // 洗濯物 12枚（乾いている時はそよ風で軽やかに揺れ、濡れると重く垂れ下がって水滴がポタポタ落ちる）
      for (let i = 0; i < world.garmentActors.length; i++) {
        const ga = world.garmentActors[i];
        const w = state.laundryWetness;
        tempCol.copy(ga.dryColor).lerp(ga.wetColor, w);
        ga.mat.color.copy(tempCol);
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

      // 運動会の走者＆応援 6体（晴天時はトラックを元気よく駆け回り、ぬかるみ中断時は足を止めて頭を抱え湯気を出す）
      for (let i = 0; i < world.buntingFlags.length; i++) {
        world.buntingFlags[i].rotation.x = Math.sin(elapsed * 3.5 + i * 0.5) * 0.22;
      }
      for (let i = 0; i < world.sportsActors.length; i++) {
        const sa = world.sportsActors[i];
        const act = sa.actor;
        if (!state.sportsHalted) {
          act.steam.visible = false;
          if (sa.def.role === 'runner') {
            const spd = sa.def.speedRad * (1 - state.sportsMud * 0.45);
            sa.angle += dt * spd;
            const rx = BAKE.SPOT_REACTION_DEFS.sports.centerX + Math.cos(sa.angle) * sa.def.trackRadiusX;
            const rz = BAKE.SPOT_REACTION_DEFS.sports.centerZ + Math.sin(sa.angle) * sa.def.trackRadiusZ;
            const bounce = Math.abs(Math.sin(elapsed * 9 + i)) * 0.14;
            act.group.position.set(rx, bounce, rz);
            act.group.rotation.y = -sa.angle;
            act.armL.rotation.x = Math.sin(elapsed * 9 + i) * 0.7;
            act.armR.rotation.x = -Math.sin(elapsed * 9 + i) * 0.7;
          } else {
            act.group.position.set(sa.def.anchorX, Math.abs(Math.sin(elapsed * 5 + i)) * 0.10, sa.def.anchorZ);
            act.group.rotation.y = i === 4 ? 0.9 : -0.9;
            act.armL.rotation.z = 2.3 + Math.sin(elapsed * 8) * 0.3;
            act.armR.rotation.z = -2.3 - Math.sin(elapsed * 8) * 0.3;
          }
        } else {
          // ぬかるみ中断・プンプン抗議ポーズ
          if (sa.def.role === 'runner') {
            const rx = BAKE.SPOT_REACTION_DEFS.sports.centerX + Math.cos(sa.angle) * sa.def.trackRadiusX;
            const rz = BAKE.SPOT_REACTION_DEFS.sports.centerZ + Math.sin(sa.angle) * sa.def.trackRadiusZ;
            act.group.position.set(rx, Math.abs(Math.sin(elapsed * 7 + i)) * 0.08, rz);
          }
          act.group.rotation.y = Math.sin(elapsed * 5 + i) * 0.35;
          act.armL.rotation.z = 2.55;
          act.armR.rotation.z = -2.55;
          act.steam.visible = true;
          act.steam.position.y = 1.06 + ((elapsed * 1.4 + i * 0.3) % 0.35);
        }
      }

      // 水たまり10個 ＆ 立体7色虹アーチ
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
          world.rainbowMats[b].opacity = lerp(world.rainbowMats[b].opacity, 0.84, dt * 2.2);
        }
      } else {
        world.rainbowGroup.visible = false;
      }

      // -----------------------------------------------------------------------
      // 5. 蓄積③：家屋8窓から見える住民の顔（ニコニコ笑顔 vs プンプン膨れっ面）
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
          wa.sillFlowers.scale.setScalar(lerp(wa.sillFlowers.scale.x, 1.0, dt * 4));
        } else if (mood === 'ANGRY') {
          wa.resident.position.y = -0.12 + Math.sin(elapsed * 14 + i) * 0.02;
          // ほっぺをぷっくり大きく膨らませてプンプン！
          const puff = 1.48 + Math.sin(elapsed * 9 + i) * 0.18;
          wa.cheekL.scale.setScalar(puff);
          wa.cheekR.scale.setScalar(puff);
          wa.handL.position.y = -0.02;
          wa.handR.position.y = -0.02;
          wa.angrySteam.position.y = 0.44 + ((elapsed * 0.9 + i * 0.2) % 0.22);
          wa.sillFlowers.scale.setScalar(lerp(wa.sillFlowers.scale.x, 0.001, dt * 4));
        } else {
          wa.resident.position.y = -0.14 + Math.sin(elapsed * 1.8 + i) * 0.015;
          wa.cheekL.scale.setScalar(0.95);
          wa.cheekR.scale.setScalar(0.95);
          wa.handL.position.y = 0.02;
          wa.handR.position.y = 0.02;
        }
      }

      // 安全避雷針（風車・街灯・櫓）の通電回転＆発光アニメーション
      let baseWindmillSpeed = state.giantFanActive ? 3.6 : 1.1;
      for (let i = 0; i < world.safeTargetActors.length; i++) {
        const sta = world.safeTargetActors[i];
        const eTimer = state.energizedTimers[i];
        if (i === 0 && sta.rotor) {
          sta.rotor.rotation.z -= dt * (eTimer > 0 ? 7.5 : baseWindmillSpeed);
        }
        if (sta.glowMat) {
          sta.glowMat.emissiveIntensity = eTimer > 0 ? 1.35 + Math.sin(elapsed * 12) * 0.3 : 0.22;
        }
      }

      // 稲妻ボルトのフェードアウト回収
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
      // 6. 第4段階クライマックス演出（歓迎のお祭り vs 巨大扇風機）
      // -----------------------------------------------------------------------
      world.festivalGroup.visible = state.festivalActive;
      if (state.festivalActive) {
        const festCfg = BAKE.CLIMAX_CONFIG.festivalPlaza;
        for (let d = 0; d < world.festivalDancers.length; d++) {
          const fd = world.festivalDancers[d];
          const a = fd.baseAngle + elapsed * 1.15;
          fd.actor.group.position.set(
            festCfg.centerX + Math.cos(a) * 1.42,
            Math.abs(Math.sin(elapsed * 6.5 + d)) * 0.18,
            festCfg.centerZ + Math.sin(a) * 1.28
          );
          fd.actor.group.rotation.y = -a + Math.PI * 0.5;
          fd.actor.armL.rotation.z = 2.4 + Math.sin(elapsed * 7 + d) * 0.35;
          fd.actor.armR.rotation.z = -2.4 - Math.sin(elapsed * 7 + d) * 0.35;
        }
        for (let c = 0; c < world.confettiPieces.length; c++) {
          const cp = world.confettiPieces[c];
          cp.position.y -= dt * 1.15;
          if (cp.position.y < 0.25) cp.position.y = 4.6;
          cp.rotation.x += dt * 4.0;
          cp.rotation.z += dt * 3.2;
        }
      }

      world.giantFanGroup.visible = state.giantFanActive;
      if (state.giantFanActive) {
        world.fanRotor.rotation.x += dt * 22.0;
        world.fanHead.rotation.y = Math.sin(elapsed * 1.9) * 0.26;
        for (let wr = 0; wr < world.windRings.length; wr++) {
          const ring = world.windRings[wr];
          const flow = ((elapsed * 1.8 + wr * 0.2) % 1.0);
          ring.position.x = -0.6 - flow * 11.2;
          ring.scale.setScalar(0.85 + flow * 0.85);
          ring.material.opacity = (1 - flow) * 0.48;
        }
      }

      // 空グラデーションの天候連動
      const targetSkyTop = state.festivalActive
        ? skyFestTop
        : lut.stageNumber === 3
        ? skyThunderTop
        : skyClearTop;
      world.skyUniforms.uTopColor.value.lerp(targetSkyTop, dt * 1.8);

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

      // -----------------------------------------------------------------------
      // 7. 透視投影カメラのダイナミック追従＆遠近変化
      //    雲の移動・水量成長・お祭り／扇風機イベント・オービット操作で視点が滑らかに変化
      // -----------------------------------------------------------------------
      orbitYaw = lerp(orbitYaw, targetOrbitYaw, Math.min(1, dt * 5.0));
      orbitPitch = lerp(orbitPitch, targetOrbitPitch, Math.min(1, dt * 5.0));

      const focusX = lerp(0.5, state.cloudX, 0.42);
      const focusZ = lerp(0.3, state.cloudZ, 0.36);
      const focusY = 0.85 + state.waterLevel * 0.38;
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

      camera.position.lerp(new THREE.Vector3(camX, camY, camZ), Math.min(1, dt * 4.5));
      camera.lookAt(camLookAt);

      renderer.render(world.scene, camera);
    }

    animate();

    // デバッグ・自動検証フック公開
    global.__amefuriDebug = {
      state: state,
      texLib: texLib,
      world: world,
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
   【完了条件1：全PBRマテリアルと使用マップ（map / bumpMap / roughnessMap）の完全対応表】
   すべての主要3Dオブジェクトは以下の51種の MeshStandardMaterial のみで構成され、
   単色のみのマテリアルは0件である。全マテリアルが同一Canvas 2D描画から生成された
   map / bumpMap / roughnessMap の3枚すべてを割り当て済みである。

   | No | マテリアル名 (materialId) | 解像度    | 生成関数 (Canvas 2D)           | map                          | bumpMap                          | roughnessMap                          | roughness / metalness | 主な適用対象 |
   |----|---------------------------|-----------|--------------------------------|------------------------------|----------------------------------|---------------------------------------|-----------------------|--------------|
   | 01 | mat_meadow_ground         | 1024x1024 | generateGrassMeadowTexture     | grass_meadow_1024.map        | grass_meadow_1024.bumpMap        | grass_meadow_1024.roughnessMap        | 0.95 / 0.00           | 町の緑地台地メッシュ |
   | 02 | mat_distant_hill          | 1024x1024 | generateGrassMeadowTexture     | grass_meadow_1024.map        | grass_meadow_1024.bumpMap        | grass_meadow_1024.roughnessMap        | 0.95 / 0.00           | 遠景フォグ内の小島4基 |
   | 03 | mat_coastal_sand          | 1024x1024 | generateCoastalSandTexture     | coastal_sand_1024.map        | coastal_sand_1024.bumpMap        | coastal_sand_1024.roughnessMap        | 0.92 / 0.00           | 砂浜スロープ・海底地形 |
   | 04 | mat_farm_soil             | 1024x1024 | generateFurrowedSoilTexture    | furrowed_soil_1024.map       | furrowed_soil_1024.bumpMap       | furrowed_soil_1024.roughnessMap       | 0.95 / 0.00           | 畑の盛り土台座・畝4本 |
   | 05 | mat_pond_dry_bed          | 1024x1024 | generateFurrowedSoilTexture    | furrowed_soil_1024.map       | furrowed_soil_1024.bumpMap       | furrowed_soil_1024.roughnessMap       | 0.94 / 0.00           | 乾いた池の底土 |
   | 06 | mat_sports_track          | 1024x1024 | generateFurrowedSoilTexture    | furrowed_soil_1024.map       | furrowed_soil_1024.bumpMap       | furrowed_soil_1024.roughnessMap       | 0.92 / 0.00           | 運動会広場の楕円トラック |
   | 07 | mat_sea_water             | 1024x1024 | generateWaterRippleTexture     | water_caustics_1024.map      | water_caustics_1024.bumpMap      | water_caustics_1024.roughnessMap      | 0.42 / 0.14           | 波打つ海面メッシュ |
   | 08 | mat_pond_water            | 1024x1024 | generateWaterRippleTexture     | water_caustics_1024.map      | water_caustics_1024.bumpMap      | water_caustics_1024.roughnessMap      | 0.36 / 0.15           | 池の上昇水面メッシュ |
   | 09 | mat_puddle_water          | 1024x1024 | generateWaterRippleTexture     | water_caustics_1024.map      | water_caustics_1024.bumpMap      | water_caustics_1024.roughnessMap      | 0.25 / 0.20           | 町中に溜まる水たまり10個 |
   | 10 | mat_timber_dark           | 512x512   | generateWoodTimberTexture      | wood_timber_512.map          | wood_timber_512.bumpMap          | wood_timber_512.roughnessMap          | 0.88 / 0.00           | 木々36本の幹・家屋窓枠・玄関・物干し柱・櫓柱 |
   | 11 | mat_timber_warm           | 512x512   | generateWoodTimberTexture      | wood_timber_512.map          | wood_timber_512.bumpMap          | wood_timber_512.roughnessMap          | 0.86 / 0.00           | 風車塔・桟橋・小舟・雨戸・木柵48本・お祭り屋台 |
   | 12 | mat_stone_path            | 512x512   | generateStoneMasonryTexture    | stone_masonry_512.map        | stone_masonry_512.bumpMap        | stone_masonry_512.roughnessMap        | 0.90 / 0.00           | 町の石畳十字路・煙突 |
   | 13 | mat_stone_rim             | 512x512   | generateStoneMasonryTexture    | stone_masonry_512.map        | stone_masonry_512.bumpMap        | stone_masonry_512.roughnessMap        | 0.88 / 0.02           | 池の回転体石縁・家屋基礎・丸石90個 |
   | 14 | mat_plaster_cream         | 512x512   | generatePlasterWallTexture     | plaster_wall_512.map         | plaster_wall_512.bumpMap         | plaster_wall_512.roughnessMap         | 0.94 / 0.00           | 家屋3棟および灯台の漆喰外壁 |
   | 15 | mat_plaster_ochre         | 512x512   | generatePlasterWallTexture     | plaster_wall_512.map         | plaster_wall_512.bumpMap         | plaster_wall_512.roughnessMap         | 0.94 / 0.00           | 東側家屋の黄土漆喰外壁 |
   | 16 | mat_roof_terracotta       | 512x512   | generateCeramicRoofTexture     | ceramic_tile_512.map         | ceramic_tile_512.bumpMap         | ceramic_tile_512.roughnessMap         | 0.58 / 0.04           | 西側家屋・風車・灯台の赤瓦屋根 |
   | 17 | mat_roof_cobalt           | 512x512   | generateCeramicRoofTexture     | ceramic_tile_512.map         | ceramic_tile_512.bumpMap         | ceramic_tile_512.roughnessMap         | 0.56 / 0.05           | 北中央家屋の青瓦屋根 |
   | 18 | mat_roof_moss             | 512x512   | generateCeramicRoofTexture     | ceramic_tile_512.map         | ceramic_tile_512.bumpMap         | ceramic_tile_512.roughnessMap         | 0.58 / 0.04           | 東側家屋の緑瓦屋根 |
   | 19 | mat_roof_ochre            | 512x512   | generateCeramicRoofTexture     | ceramic_tile_512.map         | ceramic_tile_512.bumpMap         | ceramic_tile_512.roughnessMap         | 0.58 / 0.04           | 南東家屋の黄土瓦屋根 |
   | 20 | mat_cloth_white           | 512x512   | generateWovenFabricTexture     | woven_fabric_512.map         | woven_fabric_512.bumpMap         | woven_fabric_512.roughnessMap         | 0.92 / 0.00           | 干してある洗濯物12枚（クローン色変化含む）・白組玉入れカゴ・白線・湯気パフ |
   | 21 | mat_cloth_sky             | 512x512   | generateWovenFabricTexture     | woven_fabric_512.map         | woven_fabric_512.bumpMap         | woven_fabric_512.roughnessMap         | 0.92 / 0.00           | 住民8窓の衣服（クローン色相展開）・万国旗・東屋台屋根・運動会白組服 |
   | 22 | mat_cloth_coral           | 512x512   | generateWovenFabricTexture     | woven_fabric_512.map         | woven_fabric_512.bumpMap         | woven_fabric_512.roughnessMap         | 0.92 / 0.00           | 紅組玉入れカゴ・運動会紅組服・洗濯ばさみ・西屋台屋根・扇風機ノーズ |
   | 23 | mat_cloth_gold            | 512x512   | generateWovenFabricTexture     | woven_fabric_512.map         | woven_fabric_512.bumpMap         | woven_fabric_512.roughnessMap         | 0.92 / 0.00           | 万国旗・北屋台屋根・お祭り踊り衣装・紙吹雪 |
   | 24 | mat_cloth_sail            | 512x512   | generateWovenFabricTexture     | woven_fabric_512.map         | woven_fabric_512.bumpMap         | woven_fabric_512.roughnessMap         | 0.90 / 0.00           | 風車の4枚羽根帆布・小舟の帆 |
   | 25 | mat_metal_copper          | 512x512   | generateBrushedMetalTexture    | brushed_metal_512.map        | brushed_metal_512.bumpMap        | brushed_metal_512.roughnessMap        | 0.34 / 0.86           | 風車ハブおよび避雷針ロッド7基 |
   | 26 | mat_metal_iron            | 512x512   | generateBrushedMetalTexture    | brushed_metal_512.map        | brushed_metal_512.bumpMap        | brushed_metal_512.roughnessMap        | 0.42 / 0.82           | 鋳鉄街灯4基の支柱・傘シェード |
   | 27 | mat_metal_fan_body        | 512x512   | generateBrushedMetalTexture    | brushed_metal_512.map        | brushed_metal_512.bumpMap        | brushed_metal_512.roughnessMap        | 0.30 / 0.76           | 巨大扇風機の回転体ベース台座・モーターカウル |
   | 28 | mat_metal_chrome          | 512x512   | generateBrushedMetalTexture    | brushed_metal_512.map        | brushed_metal_512.bumpMap        | brushed_metal_512.roughnessMap        | 0.22 / 0.90           | 巨大扇風機の支柱・二重保護ガード・4枚プロペラ羽根 |
   | 29 | mat_lantern_glass         | 512x512   | generateBrushedMetalTexture    | brushed_metal_512.map        | brushed_metal_512.bumpMap        | brushed_metal_512.roughnessMap        | 0.18 / 0.15           | 灯台ホヤ・街灯ガラス球・風車フィニアル・かみなり雲の稲妻冠 |
   | 30 | mat_cloud_puff            | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.84 / 0.00           | 主人公の雲（7連高分割パフ球・水量連動OKLCH変色） |
   | 31 | mat_cloud_cheek           | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.75 / 0.00           | 雲と住民のほっぺ・池の蓮の花つぼみ・窓辺プランター花 |
   | 32 | mat_eye_dark              | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.32 / 0.05           | 雲・カエル・住民の瞳・眉・口・窓奥暗がり |
   | 33 | mat_foliage_canopy        | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.86 / 0.00           | 木36本の2段樹冠・草束220株・花茎72本・野菜の双葉 |
   | 34 | mat_lily_pad              | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.68 / 0.00           | 池に浮かぶ蓮の葉5枚 |
   | 35 | mat_frog_green            | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.46 / 0.00           | 池に戻る立体カエル6匹の胴体・脚 |
   | 36 | mat_frog_belly            | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.62 / 0.00           | カエル6匹の膨らむ鳴き袋 |
   | 37 | mat_veg_tomato            | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.34 / 0.00           | 畑第1列のトマト4株 |
   | 38 | mat_veg_carrot            | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.56 / 0.00           | 畑第2列のニンジン4株 |
   | 39 | mat_veg_pumpkin           | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.52 / 0.00           | 畑第3列のカボチャ4株 |
   | 40 | mat_veg_cabbage           | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.64 / 0.00           | 畑第4列のキャベツ4株 |
   | 41 | mat_flower_petal          | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.68 / 0.00           | 花畑72株の5色花弁ヘッド（InstancedMesh） |
   | 42 | mat_resident_skin         | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.74 / 0.00           | 窓の住民8人・運動会6人・お祭り踊り手6人の頭部・手 |
   | 43 | mat_festival_lantern      | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.65 / 0.00           | お祭り屋台提灯6灯・広場提灯16灯・櫓提灯2灯 |
   | 44 | mat_raindrop_3d           | 1024x1024 | generateWaterRippleTexture     | water_caustics_1024.map      | water_caustics_1024.bumpMap      | water_caustics_1024.roughnessMap      | 0.16 / 0.10           | 立体雨粒320粒・海面吸水ビーズ18粒・海上誘導リング3連 |
   | 45 | mat_rainbow_0_red         | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.35 / 0.05           | 立体虹アーチ第1層（赤） |
   | 46 | mat_rainbow_1_orange      | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.35 / 0.05           | 立体虹アーチ第2層（橙） |
   | 47 | mat_rainbow_2_yellow      | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.35 / 0.05           | 立体虹アーチ第3層（黄） |
   | 48 | mat_rainbow_3_green       | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.35 / 0.05           | 立体虹アーチ第4層（緑） |
   | 49 | mat_rainbow_4_cyan        | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.35 / 0.05           | 立体虹アーチ第5層（水） |
   | 50 | mat_rainbow_5_blue        | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.35 / 0.05           | 立体虹アーチ第6層（青） |
   | 51 | mat_rainbow_6_violet      | 512x512   | generateOrganicVelvetTexture   | organic_velvet_512.map       | organic_velvet_512.bumpMap       | organic_velvet_512.roughnessMap       | 0.35 / 0.05           | 立体虹アーチ第7層（紫） |
   （※上記のほか非PBR特殊エフェクト補助デカールとして：空グラデーション用 skyMat [ShaderMaterial]、
    接地AO用 contactAOMat [generateContactAOTexture 256x256]、落下予測輪 rainTargetMat [generateRainTargetRingTexture 256x256]、
    稲妻発光チューブ boltMatCore/Halo、扇風機風輪 windRingMat を使用）

   ============================================================================
   【完了条件2：インタラクティブ入力分岐の検証対応表（window.__verifyInteractiveStates()）】

   1. 具体的入力値①（最小水量域での空振り）：
      - 入力値: { actionType: 'rain', worldX: -1.4, worldZ: -3.9, durationSec: 0.6 }（前提 waterLevel = 0.03）
      - 発火条件式: !isBlockedByGiantFan(state, wx, wz) && (lut.stageNumber === 0 || state.waterLevel < 0.08)
      - 到達状態ID: STATE_EMPTY_CLOUD_MISS（目標不成立状態・自動吸水補正なし）
      - 発生する構造変化: 雨粒メッシュ放出数0のまま雲が空振り収縮アニメーションを行い、町の蓄積変数は変化せず海上の吸水誘導リングが強調脈動する。

   2. 具体的入力値②（恵みスポット選択による大雨照射）：
      - 入力値: { actionType: 'rain', worldX: -1.1, worldZ: 4.5, durationSec: 2.2 }（畑 (-1.4, -3.9) 照射に続く池への照射、waterLevel = 0.85）
      - 発火条件式: blessingScore >= 1.0 && happyWindowCount >= 5 && angryWindowCount < 5 && !giantFanActive
      - 到達状態ID: STATE_FESTIVAL_WELCOME（目標成立状態）
      - 発生する構造変化: 畑の野菜16株と花畑72株が開花し、池の水位上昇でカエル6匹が帰還、立体7色虹アーチと中央広場のお祭り屋台3棟・提灯16灯・輪踊り住民6体・紙吹雪48枚が出現し、住民窓がニコニコ手振り状態へ遷移する。

   3. 具体的入力値③（迷惑スポット選択による過負荷破綻）：
      - 入力値: { actionType: 'rain', worldX: 4.9, worldZ: 4.6, durationSec: 2.2 }（洗濯物 (4.7, -4.1) 照射に続く運動会への照射、waterLevel = 0.85）
      - 発火条件式: mischiefScore >= 1.0 && angryWindowCount >= 5 && angryWindowCount > happyWindowCount
      - 到達状態ID: STATE_GIANT_FAN_REPEL（目標不成立・過負荷破綻状態、時間経過での自動解除なし）
      - 発生する構造変化: 洗濯物12枚が濡れ垂れ下がり運動会がぬかるみ中断して住民窓がプンプン湯気顔へ遷移、東端に3.8m巨大扇風機と風リング5連が出現し、雲を海側(x < -3.4)へ押し返して町中央での降雨操作を物理ロックする。

   4. 具体的入力値④（かみなり雲での人・動物保護域への稲妻ストローク vs 避雷針ストローク）：
      - 入力値: { actionType: 'lightning', worldX: 2.5, worldZ: 3.0, targetX: 4.9, targetZ: 4.6, durationSec: 0.2 }（waterLevel = 0.90）
      - 発火条件式: lut.canDrawLightning && checkProtectedLivingClearance(targetX, targetZ).violatedZone !== null
      - 到達状態ID: STATE_LIGHTNING_SAFE_DEFLECTED（制約違反回避状態；対比として風車 (-4.1, -7.1) 指定時は STATE_LIGHTNING_ROD_POWERED へ分岐）
      - 発生する構造変化: 人・動物への直撃ボルトを生成せず上空／安全避雷針へくるんと逸れるスパイラル偏向アークを生成し、住民やカエルへのダメージ0を保証する。
   ============================================================================ */
