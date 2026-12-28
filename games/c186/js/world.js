/* ============================================================================
   js/world.js — Three.js 真の3Dワールド構築モジュール
   ----------------------------------------------------------------------------
   【形状・光・密度仕様】
   - 素の BoxGeometry や低分割球を主役に使わず、RoundedBoxGeometry、ベベル付き ExtrudeGeometry、
     LatheGeometry（32分割回転体）、24〜32分割の滑らかな球・円柱・トーラスで全主要物を造形。
   - 木36本・丸石90個・草束220株・花畑72株・木柵48本・立体雨粒320粒を InstancedMesh で高密度描画。
   - すべての接地物の足元に放射グラデーション接触影（AOデカール）を配置。
   ============================================================================ */

(function (global) {
  'use strict';

  const Amefuri = (global.Amefuri = global.Amefuri || {});

  // ExtrudeGeometry 用のワールドボックスUV正規化（ベベル面のテクスチャ引き伸ばし防止）
  function normalizeBoxUVs(geometry, uvScale) {
    const scale = uvScale || 0.5;
    const pos = geometry.attributes.position;
    const norm = geometry.attributes.normal;
    if (!pos || !norm) return geometry;
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const nx = Math.abs(norm.getX(i));
      const ny = Math.abs(norm.getY(i));
      const nz = Math.abs(norm.getZ(i));
      if (ny >= nx && ny >= nz) {
        uvs[i * 2] = x * scale;
        uvs[i * 2 + 1] = z * scale;
      } else if (nx >= ny && nx >= nz) {
        uvs[i * 2] = z * scale;
        uvs[i * 2 + 1] = y * scale;
      } else {
        uvs[i * 2] = x * scale;
        uvs[i * 2 + 1] = y * scale;
      }
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    return geometry;
  }

  // LatheGeometry ヘルパー（極半径 r >= 0.004 を保証して法線破綻を防止）
  function createSafeLathe(points2D, segments) {
    const pts = points2D.map((p) => new THREE.Vector2(Math.max(0.004, p[0]), p[1]));
    const geo = new THREE.LatheGeometry(pts, segments || 30);
    geo.computeVertexNormals();
    return geo;
  }

  function buildWorldScene(renderer, texLib) {
    const BAKE = Amefuri.TOWN_BAKE;
    const M = texLib.materials;
    const OKLCH = Amefuri.OKLCH;

    const scene = new THREE.Scene();
    const horizonHex = OKLCH.toHex(0.83, 0.055, 226);
    scene.background = new THREE.Color(horizonHex);
    scene.fog = new THREE.FogExp2(horizonHex, 0.0102);

    // PMREMGenerator + RoomEnvironment による物理環境反射マップ
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    pmremGenerator.compileEquirectangularShader();
    const roomEnv = new THREE.RoomEnvironment();
    const envRT = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;

    // -------------------------------------------------------------------------
    // 1. 空のグラデーションドーム & 照明（2048×2048 PCFSoftShadowMap）
    // -------------------------------------------------------------------------
    const skyUniforms = {
      uTopColor: { value: new THREE.Color(OKLCH.toHex(0.54, 0.135, 246)) },
      uMidColor: { value: new THREE.Color(OKLCH.toHex(0.71, 0.095, 234)) },
      uHorizonColor: { value: new THREE.Color(horizonHex) }
    };
    const skyGeo = new THREE.SphereGeometry(92, 32, 24);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader: [
        'varying vec3 vWorldPos;',
        'void main() {',
        '  vec4 wp = modelMatrix * vec4(position, 1.0);',
        '  vWorldPos = wp.xyz;',
        '  gl_Position = projectionMatrix * viewMatrix * wp;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uTopColor;',
        'uniform vec3 uMidColor;',
        'uniform vec3 uHorizonColor;',
        'varying vec3 vWorldPos;',
        'void main() {',
        '  float h = clamp(normalize(vWorldPos).y, 0.0, 1.0);',
        '  vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, h));',
        '  col = mix(col, uTopColor, smoothstep(0.24, 0.82, h));',
        '  gl_FragColor = vec4(col, 1.0);',
        '}'
      ].join('\n')
    });
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    scene.add(skyDome);

    const hemiLight = new THREE.HemisphereLight(
      OKLCH.toHex(0.88, 0.05, 232),
      OKLCH.toHex(0.46, 0.08, 138),
      0.66
    );
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(OKLCH.toHex(0.96, 0.035, 86), 1.38);
    sunLight.position.set(-13.5, 21.0, 11.5);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 2.0;
    sunLight.shadow.camera.far = 54.0;
    sunLight.shadow.camera.left = -19.0;
    sunLight.shadow.camera.right = 19.0;
    sunLight.shadow.camera.top = 18.0;
    sunLight.shadow.camera.bottom = -18.0;
    sunLight.shadow.bias = -0.00045;
    sunLight.shadow.normalBias = 0.024;
    scene.add(sunLight);

    const fillLight = new THREE.DirectionalLight(OKLCH.toHex(0.82, 0.07, 224), 0.34);
    fillLight.position.set(14.0, 9.0, -10.0);
    scene.add(fillLight);

    // 接触影（AOデカール）共通マテリアル＆配置ヘルパー
    const contactAOMat = new THREE.MeshBasicMaterial({
      map: texLib.contactAOTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    });
    const aoPlaneGeo = new THREE.PlaneGeometry(1, 1);
    aoPlaneGeo.rotateX(-Math.PI * 0.5);

    const aoGroup = new THREE.Group();
    scene.add(aoGroup);

    function addContactAO(x, y, z, diamX, diamZ, opacityScale, targetParent) {
      const mat = opacityScale !== undefined && opacityScale !== 1.0
        ? contactAOMat.clone()
        : contactAOMat;
      if (opacityScale !== undefined && opacityScale !== 1.0) {
        mat.opacity = 0.72 * opacityScale;
      }
      const m = new THREE.Mesh(aoPlaneGeo, mat);
      m.position.set(x, y + 0.008, z);
      m.scale.set(diamX, 1, diamZ);
      m.renderOrder = 1;
      (targetParent || aoGroup).add(m);
      return m;
    }

    // -------------------------------------------------------------------------
    // 2. 町の立体台地・砂浜斜面・波打つ海面・遠景小島
    // -------------------------------------------------------------------------
    // 町のメイン緑地プレート（面取りされた立体島ジオラマ）
    const islandShape = new THREE.Shape();
    islandShape.moveTo(-4.7, -11.6);
    islandShape.quadraticCurveTo(3.5, -13.2, 12.2, -10.6);
    islandShape.quadraticCurveTo(15.2, 0.0, 12.0, 10.6);
    islandShape.quadraticCurveTo(3.5, 13.0, -4.6, 11.4);
    islandShape.quadraticCurveTo(-5.3, 0.0, -4.7, -11.6);

    const islandGeo = normalizeBoxUVs(
      new THREE.ExtrudeGeometry(islandShape, {
        depth: 0.75,
        bevelEnabled: true,
        bevelThickness: 0.22,
        bevelSize: 0.28,
        bevelSegments: 5,
        curveSegments: 24
      }),
      0.16
    );
    islandGeo.rotateX(Math.PI * 0.5);
    const islandMesh = new THREE.Mesh(islandGeo, M.mat_meadow_ground);
    islandMesh.position.y = -0.22;
    islandMesh.receiveShadow = true;
    scene.add(islandMesh);

    // 海岸の緩やかな砂浜スロープ & 海底
    const beachGeo = new THREE.RoundedBoxGeometry(3.4, 0.55, 24.4, 4, 0.24);
    const beachMesh = new THREE.Mesh(beachGeo, M.mat_coastal_sand);
    beachMesh.position.set(-5.35, -0.25, 0.0);
    beachMesh.rotation.z = 0.14;
    beachMesh.receiveShadow = true;
    scene.add(beachMesh);

    const seaBedGeo = new THREE.PlaneGeometry(56, 56);
    seaBedGeo.rotateX(-Math.PI * 0.5);
    const seaBed = new THREE.Mesh(seaBedGeo, M.mat_coastal_sand);
    seaBed.position.set(-14.0, -0.68, 0.0);
    seaBed.receiveShadow = true;
    scene.add(seaBed);

    // 波打つ3D海面メッシュ（高分割頂点アニメーション対応）
    const seaGeo = new THREE.PlaneGeometry(34, 48, 56, 64);
    seaGeo.rotateX(-Math.PI * 0.5);
    const seaBaseY = new Float32Array(seaGeo.attributes.position.count);
    for (let i = 0; i < seaBaseY.length; i++) {
      seaBaseY[i] = seaGeo.attributes.position.getY(i);
    }
    const seaMesh = new THREE.Mesh(seaGeo, M.mat_sea_water);
    seaMesh.position.set(-21.2, -0.09, 0.0);
    seaMesh.receiveShadow = true;
    scene.add(seaMesh);

    // 海の上の「ここで水を吸えるよ」を示すきらめき誘導リング3連（非言語アフォーダンス）
    const seaHintRings = [];
    const seaRingGeo = new THREE.TorusGeometry(0.95, 0.055, 16, 36);
    seaRingGeo.rotateX(Math.PI * 0.5);
    for (let i = 0; i < 3; i++) {
      const rm = new THREE.Mesh(seaRingGeo, M.mat_raindrop_3d);
      rm.position.set(-8.2 - i * 1.1, -0.03, -1.6 + i * 1.7);
      scene.add(rm);
      seaHintRings.push(rm);
    }

    // 海岸の小さな灯台（LatheGeometry 回転体）＆木製桟橋＆ぷかぷか小舟
    const lighthouseGroup = new THREE.Group();
    lighthouseGroup.position.set(BAKE.SEA_CONFIG.lighthousePos.x, 0.0, BAKE.SEA_CONFIG.lighthousePos.z);
    const lhTower = new THREE.Mesh(
      createSafeLathe([[0.01, 0], [0.58, 0], [0.52, 0.4], [0.38, 2.2], [0.44, 2.35], [0.01, 2.38]], 28),
      M.mat_plaster_cream
    );
    lhTower.castShadow = true;
    lhTower.receiveShadow = true;
    const lhBand = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.49, 0.52, 28), M.mat_roof_terracotta);
    lhBand.position.y = 1.25;
    lhBand.castShadow = true;
    const lhLantern = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.42, 24), M.mat_lantern_glass);
    lhLantern.position.y = 2.55;
    const lhCap = new THREE.Mesh(
      createSafeLathe([[0.01, 0.45], [0.44, 0.05], [0.46, 0.0], [0.01, 0.0]], 28),
      M.mat_roof_terracotta
    );
    lhCap.position.y = 2.74;
    lhCap.castShadow = true;
    lighthouseGroup.add(lhTower, lhBand, lhLantern, lhCap);
    scene.add(lighthouseGroup);
    addContactAO(lighthouseGroup.position.x, 0.0, lighthouseGroup.position.z, 1.55, 1.55, 1.0);

    // 木製桟橋
    const pierGroup = new THREE.Group();
    pierGroup.position.set(BAKE.SEA_CONFIG.pierPos.x, 0.0, BAKE.SEA_CONFIG.pierPos.z);
    for (let p = 0; p < 6; p++) {
      const plank = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.42, 0.10, 1.45, 2, 0.03), M.mat_timber_warm);
      plank.position.set(-p * 0.48, 0.24, 0);
      plank.castShadow = true;
      plank.receiveShadow = true;
      pierGroup.add(plank);
    }
    for (let p = 0; p < 4; p++) {
      const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.85, 20), M.mat_timber_dark);
      postL.position.set(-p * 0.82, -0.05, -0.58);
      const postR = postL.clone();
      postR.position.z = 0.58;
      pierGroup.add(postL, postR);
    }
    scene.add(pierGroup);

    // 海に浮かぶ小さな木舟（常時ゆらゆら揺れる環境アニメーション）
    const boatGroup = new THREE.Group();
    boatGroup.position.set(BAKE.SEA_CONFIG.boatAnchor.x, -0.04, BAKE.SEA_CONFIG.boatAnchor.z);
    const hullShape = new THREE.Shape();
    hullShape.moveTo(-0.95, 0);
    hullShape.quadraticCurveTo(0, 0.52, 1.05, 0);
    hullShape.quadraticCurveTo(0, -0.52, -0.95, 0);
    const hullGeo = normalizeBoxUVs(
      new THREE.ExtrudeGeometry(hullShape, {
        depth: 0.34,
        bevelEnabled: true,
        bevelThickness: 0.10,
        bevelSize: 0.10,
        bevelSegments: 4
      }),
      0.8
    );
    hullGeo.rotateX(Math.PI * 0.5);
    const boatHull = new THREE.Mesh(hullGeo, M.mat_timber_warm);
    boatHull.position.y = 0.24;
    boatHull.castShadow = true;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.45, 20), M.mat_timber_dark);
    mast.position.set(0.05, 0.88, 0);
    const sailShape = new THREE.Shape();
    sailShape.moveTo(0, 0);
    sailShape.quadraticCurveTo(0.68, 0.35, 0.05, 1.08);
    sailShape.lineTo(0, 0);
    const sailGeo = normalizeBoxUVs(
      new THREE.ExtrudeGeometry(sailShape, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2 }),
      1.0
    );
    const boatSail = new THREE.Mesh(sailGeo, M.mat_cloth_sail);
    boatSail.position.set(0.07, 0.35, -0.02);
    boatSail.castShadow = true;
    boatGroup.add(boatHull, mast, boatSail);
    scene.add(boatGroup);

    // 遠景フォグに溶け込む立体小島 4基
    BAKE.DISTANT_ISLANDS.forEach((isl) => {
      const g = new THREE.SphereGeometry(1, 28, 20);
      const m = new THREE.Mesh(g, M.mat_distant_hill);
      m.position.set(isl.x, -0.45, isl.z);
      m.scale.set(isl.rx, isl.ry, isl.rz);
      scene.add(m);
    });

    // 町の十字石畳プロムナード（RoundedBox 石畳スラブ）
    const pathDefs = [
      { x: 1.7, z: 0.05, w: 4.2, d: 3.4 },
      { x: -1.8, z: 0.05, w: 4.6, d: 1.45 },
      { x: 5.2, z: 0.05, w: 4.2, d: 1.45 },
      { x: 1.7, z: -3.4, w: 1.55, d: 4.6 },
      { x: 1.7, z: 3.4, w: 1.55, d: 4.6 }
    ];
    pathDefs.forEach((p) => {
      const pm = new THREE.Mesh(new THREE.RoundedBoxGeometry(p.w, 0.08, p.d, 3, 0.035), M.mat_stone_path);
      pm.position.set(p.x, 0.005, p.z);
      pm.receiveShadow = true;
      scene.add(pm);
    });

    // -------------------------------------------------------------------------
    // 3. 畑エリア（畝4本＋回転体野菜16株＋風車1基）
    // -------------------------------------------------------------------------
    const farmDef = BAKE.SPOT_REACTION_DEFS.farm;
    const farmGroup = new THREE.Group();
    scene.add(farmGroup);

    // 木枠付きの盛り土ベッド
    const farmSoilBase = new THREE.Mesh(
      new THREE.RoundedBoxGeometry(4.9, 0.16, 3.9, 3, 0.07),
      M.mat_farm_soil
    );
    farmSoilBase.position.set(farmDef.centerX, 0.06, farmDef.centerZ);
    farmSoilBase.receiveShadow = true;
    farmGroup.add(farmSoilBase);
    addContactAO(farmDef.centerX, 0.0, farmDef.centerZ, 5.4, 4.4, 0.85);

    // 4本の立体畝（丸みのあるシリンダー畝）
    for (let r = 0; r < 4; r++) {
      const rz = +(farmDef.centerZ - 1.32 + r * 0.88).toFixed(3);
      const ridgeGeo = new THREE.CylinderGeometry(0.28, 0.34, 4.3, 24);
      ridgeGeo.rotateZ(Math.PI * 0.5);
      const ridge = new THREE.Mesh(ridgeGeo, M.mat_farm_soil);
      ridge.position.set(farmDef.centerX, 0.11, rz);
      ridge.scale.set(1, 0.55, 1);
      ridge.castShadow = true;
      ridge.receiveShadow = true;
      farmGroup.add(ridge);
    }

    // 野菜16株（トマト・ニンジン・カボチャ・キャベツ：すべて LatheGeometry 回転体＋双葉芽）
    const tomatoGeo = createSafeLathe([
      [0.01, 0.0], [0.18, 0.02], [0.28, 0.14], [0.29, 0.28], [0.21, 0.40], [0.06, 0.43], [0.01, 0.41]
    ], 26);
    const carrotGeo = createSafeLathe([
      [0.01, 0.0], [0.08, 0.06], [0.17, 0.22], [0.20, 0.36], [0.14, 0.44], [0.01, 0.45]
    ], 26);
    const pumpkinGeo = createSafeLathe([
      [0.01, 0.0], [0.22, 0.02], [0.33, 0.15], [0.34, 0.30], [0.23, 0.42], [0.05, 0.44], [0.01, 0.42]
    ], 28);
    const cabbageGeo = createSafeLathe([
      [0.01, 0.0], [0.20, 0.03], [0.30, 0.18], [0.28, 0.34], [0.16, 0.44], [0.01, 0.46]
    ], 26);
    const sproutLeafGeo = new THREE.SphereGeometry(0.11, 20, 16);

    const vegetableActors = BAKE.VEGETABLE_SLOTS.map((slot) => {
      const root = new THREE.Group();
      root.position.set(slot.x, slot.y, slot.z);
      root.rotation.y = slot.rotY;

      // 初期から少し覗く可愛い双葉
      const sproutGroup = new THREE.Group();
      for (let lf = 0; lf < 3; lf++) {
        const leaf = new THREE.Mesh(sproutLeafGeo, M.mat_foliage_canopy);
        const a = (lf / 3) * Math.PI * 2;
        leaf.position.set(Math.cos(a) * 0.08, 0.06, Math.sin(a) * 0.08);
        leaf.scale.set(1.2, 0.45, 0.72);
        leaf.rotation.y = -a;
        leaf.rotation.z = 0.32;
        sproutGroup.add(leaf);
      }

      let bodyGeo = tomatoGeo;
      let bodyMat = M.mat_veg_tomato;
      if (slot.vegType === 'carrot') {
        bodyGeo = carrotGeo;
        bodyMat = M.mat_veg_carrot;
      } else if (slot.vegType === 'pumpkin') {
        bodyGeo = pumpkinGeo;
        bodyMat = M.mat_veg_pumpkin;
      } else if (slot.vegType === 'cabbage') {
        bodyGeo = cabbageGeo;
        bodyMat = M.mat_veg_cabbage;
      }

      const fruit = new THREE.Mesh(bodyGeo, bodyMat);
      fruit.castShadow = true;
      fruit.receiveShadow = true;
      fruit.scale.setScalar(0.001);

      const crown = sproutGroup.clone();
      crown.position.y = 0.38;
      fruit.add(crown);

      root.add(sproutGroup, fruit);
      farmGroup.add(root);
      return { slot: slot, root: root, sproutGroup: sproutGroup, fruit: fruit };
    });

    // 畑の北西に立つ木製風車（安全な稲妻ターゲット #0）
    const wmTarget = BAKE.SAFE_LIGHTNING_TARGETS[0];
    const windmillGroup = new THREE.Group();
    windmillGroup.position.set(wmTarget.x, 0.0, wmTarget.z);
    const wmTower = new THREE.Mesh(
      createSafeLathe([[0.01, 0], [0.92, 0], [0.85, 0.45], [0.56, 3.0], [0.60, 3.15], [0.01, 3.2]], 28),
      M.mat_timber_warm
    );
    wmTower.castShadow = true;
    wmTower.receiveShadow = true;
    const wmRoof = new THREE.Mesh(
      createSafeLathe([[0.01, 1.05], [0.74, 0.06], [0.76, 0.0], [0.01, 0.0]], 28),
      M.mat_roof_terracotta
    );
    wmRoof.position.y = 3.12;
    wmRoof.castShadow = true;
    // 避雷針の銅製フィニアル球＆ロッド
    const wmRod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.55, 20), M.mat_metal_copper);
    wmRod.position.y = 4.35;
    const wmFinial = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 20), M.mat_lantern_glass.clone());
    wmFinial.position.y = 4.62;

    // 回転する4枚羽根セイル
    const wmRotor = new THREE.Group();
    wmRotor.position.set(0, 2.75, 0.64);
    const wmHub = new THREE.Mesh(new THREE.SphereGeometry(0.20, 24, 20), M.mat_metal_copper);
    wmRotor.add(wmHub);
    for (let b = 0; b < 4; b++) {
      const arm = new THREE.Group();
      arm.rotation.z = (b * Math.PI) * 0.5;
      const spar = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.11, 1.75, 0.08, 2, 0.025), M.mat_timber_dark);
      spar.position.y = 0.92;
      spar.castShadow = true;
      const cloth = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.42, 1.38, 0.03, 2, 0.012), M.mat_cloth_sail);
      cloth.position.set(0.20, 1.02, 0.02);
      cloth.castShadow = true;
      arm.add(spar, cloth);
      wmRotor.add(arm);
    }
    windmillGroup.add(wmTower, wmRoof, wmRod, wmFinial, wmRotor);
    scene.add(windmillGroup);
    addContactAO(wmTarget.x, 0.0, wmTarget.z, 2.25, 2.25, 1.0);

    // -------------------------------------------------------------------------
    // 4. 乾いた池エリア（LatheGeometry 石縁すり鉢＋上昇水面＋蓮5枚＋立体カエル6匹）
    // -------------------------------------------------------------------------
    const pondDef = BAKE.SPOT_REACTION_DEFS.pond;
    const pondGroup = new THREE.Group();
    scene.add(pondGroup);

    // 池の石積みすり鉢リム（LatheGeometry 36分割）
    const pondBasinGeo = createSafeLathe([
      [0.01, 0.02],
      [2.05, 0.02],
      [2.32, 0.34],
      [2.64, 0.36],
      [2.74, 0.0],
      [0.01, 0.0]
    ], 36);
    const pondBasin = new THREE.Mesh(pondBasinGeo, M.mat_stone_rim);
    pondBasin.position.set(pondDef.centerX, 0.0, pondDef.centerZ);
    pondBasin.receiveShadow = true;
    pondBasin.castShadow = true;
    pondGroup.add(pondBasin);
    addContactAO(pondDef.centerX, 0.0, pondDef.centerZ, 5.8, 5.8, 0.9);

    // 乾いた池底の土ディスク
    const pondDryFloor = new THREE.Mesh(new THREE.CylinderGeometry(2.12, 2.12, 0.06, 32), M.mat_pond_dry_bed);
    pondDryFloor.position.set(pondDef.centerX, 0.02, pondDef.centerZ);
    pondDryFloor.receiveShadow = true;
    pondGroup.add(pondDryFloor);

    // 雨が溜まるにつれてせり上がる池の反射水面
    const pondWaterMesh = new THREE.Mesh(new THREE.CylinderGeometry(2.22, 2.05, 0.08, 36), M.mat_pond_water);
    pondWaterMesh.position.set(pondDef.centerX, 0.01, pondDef.centerZ);
    pondWaterMesh.scale.set(0.15, 1, 0.15);
    pondWaterMesh.visible = false;
    pondWaterMesh.receiveShadow = true;
    pondGroup.add(pondWaterMesh);

    // 蓮の葉 5枚（切れ込み入りのベベル ExtrudeGeometry）
    const lilyPadActors = BAKE.LILY_PADS.map((lp) => {
      const shape = new THREE.Shape();
      const notch = 0.24;
      shape.moveTo(0, 0);
      shape.absarc(0, 0, lp.r, notch, Math.PI * 2 - notch, false);
      shape.closePath();
      const geo = normalizeBoxUVs(
        new THREE.ExtrudeGeometry(shape, {
          depth: 0.035,
          bevelEnabled: true,
          bevelThickness: 0.015,
          bevelSize: 0.015,
          bevelSegments: 3,
          curveSegments: 24
        }),
        1.2
      );
      geo.rotateX(Math.PI * 0.5);
      const padGroup = new THREE.Group();
      padGroup.position.set(lp.x, 0.06, lp.z);
      padGroup.rotation.y = lp.rotY;
      const padMesh = new THREE.Mesh(geo, M.mat_lily_pad);
      padMesh.castShadow = true;
      padMesh.receiveShadow = true;
      padGroup.add(padMesh);

      if (lp.hasLotus) {
        const lotus = new THREE.Mesh(
          createSafeLathe([[0.01, 0], [0.10, 0.03], [0.14, 0.12], [0.06, 0.22], [0.01, 0.24]], 24),
          M.mat_cloud_cheek
        );
        lotus.position.set(lp.r * 0.25, 0.02, 0);
        padGroup.add(lotus);
      }
      padGroup.scale.setScalar(0.001);
      padGroup.visible = false;
      pondGroup.add(padGroup);
      return { def: lp, group: padGroup };
    });

    // コミカルな立体カエル 6匹（LatheGeometry ぷっくり胴体＋大きな目玉＋ぷっくり鳴き袋）
    const frogBodyGeo = createSafeLathe([
      [0.01, 0.0], [0.19, 0.02], [0.25, 0.13], [0.23, 0.27], [0.15, 0.36], [0.01, 0.38]
    ], 26);
    const frogEyeWhiteGeo = new THREE.SphereGeometry(0.075, 24, 18);
    const frogPupilGeo = new THREE.SphereGeometry(0.042, 20, 16);
    const frogThroatGeo = new THREE.SphereGeometry(0.11, 24, 18);

    const frogActors = BAKE.FROG_PERCHES.map((fp) => {
      const fg = new THREE.Group();
      fg.position.set(fp.x, 0.10, fp.z);
      fg.rotation.y = fp.rotY;

      const body = new THREE.Mesh(frogBodyGeo, M.mat_frog_green);
      body.castShadow = true;
      body.receiveShadow = true;

      const throat = new THREE.Mesh(frogThroatGeo, M.mat_frog_belly);
      throat.position.set(0, 0.17, 0.18);

      [-0.10, 0.10].forEach((ex) => {
        const ew = new THREE.Mesh(frogEyeWhiteGeo, M.mat_cloth_white);
        ew.position.set(ex, 0.36, 0.10);
        const ep = new THREE.Mesh(frogPupilGeo, M.mat_eye_dark);
        ep.position.set(ex, 0.37, 0.155);
        fg.add(ew, ep);
      });

      // 後ろ脚
      [-0.18, 0.18].forEach((lx) => {
        const leg = new THREE.Mesh(new THREE.SphereGeometry(0.10, 22, 16), M.mat_frog_green);
        leg.position.set(lx, 0.08, -0.04);
        leg.scale.set(0.8, 0.75, 1.35);
        fg.add(leg);
      });

      fg.add(body, throat);
      fg.scale.setScalar(0.001);
      fg.visible = false;
      pondGroup.add(fg);
      return { def: fp, group: fg, throat: throat, returned: false, hopPhase: fp.index * 1.1 };
    });

    // -------------------------------------------------------------------------
    // 5. 干してある洗濯物エリア（物干し3基＋立体布シルエット12枚＋滴る水滴）
    // -------------------------------------------------------------------------
    const laundryGroup = new THREE.Group();
    scene.add(laundryGroup);

    const rackTransforms = BAKE.LAUNDRY_RACKS.map((rk) => {
      const rg = new THREE.Group();
      rg.position.set(rk.x, 0.0, rk.z);
      rg.rotation.y = rk.rotY;

      [-rk.spanWidth * 0.5, rk.spanWidth * 0.5].forEach((px) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.08, 1.62, 24), M.mat_timber_dark);
        post.position.set(px, 0.80, 0);
        post.castShadow = true;
        const foot = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.32, 0.10, 0.48, 2, 0.03), M.mat_stone_rim);
        foot.position.set(px, 0.05, 0);
        foot.receiveShadow = true;
        rg.add(post, foot);
        addContactAO(rk.x + px * Math.cos(rk.rotY), 0.0, rk.z - px * Math.sin(rk.rotY), 0.65, 0.65, 0.75);
      });

      const barGeo = new THREE.CylinderGeometry(0.035, 0.035, rk.spanWidth + 0.35, 22);
      barGeo.rotateZ(Math.PI * 0.5);
      const bar = new THREE.Mesh(barGeo, M.mat_timber_warm);
      bar.position.y = rk.barY;
      bar.castShadow = true;
      rg.add(bar);

      laundryGroup.add(rg);
      return rg;
    });

    // シャツ・ワンピース・タオルのベベル付き立体布ジオメトリ
    function makeGarmentGeo(kind) {
      const s = new THREE.Shape();
      if (kind === 'shirt') {
        s.moveTo(-0.22, 0.0);
        s.lineTo(-0.34, -0.18);
        s.lineTo(-0.24, -0.28);
        s.lineTo(-0.17, -0.20);
        s.lineTo(-0.17, -0.64);
        s.lineTo(0.17, -0.64);
        s.lineTo(0.17, -0.20);
        s.lineTo(0.24, -0.28);
        s.lineTo(0.34, -0.18);
        s.lineTo(0.22, 0.0);
        s.quadraticCurveTo(0, -0.07, -0.22, 0.0);
      } else if (kind === 'dress') {
        s.moveTo(-0.16, 0.0);
        s.lineTo(-0.28, -0.76);
        s.quadraticCurveTo(0, -0.83, 0.28, -0.76);
        s.lineTo(0.16, 0.0);
        s.closePath();
      } else {
        s.moveTo(-0.19, 0.0);
        s.lineTo(-0.19, -0.68);
        s.lineTo(0.19, -0.68);
        s.lineTo(0.19, 0.0);
        s.closePath();
      }
      return normalizeBoxUVs(
        new THREE.ExtrudeGeometry(s, {
          depth: 0.032,
          bevelEnabled: true,
          bevelThickness: 0.014,
          bevelSize: 0.014,
          bevelSegments: 3
        }),
        1.6
      );
    }

    const shirtGeo = makeGarmentGeo('shirt');
    const dressGeo = makeGarmentGeo('dress');
    const towelGeo = makeGarmentGeo('towel');

    const garmentActors = BAKE.LAUNDRY_GARMENTS.map((gm) => {
      const parentRack = rackTransforms[gm.rackIndex];
      const pivot = new THREE.Group();
      pivot.position.set(gm.localX, gm.barY, 0);

      // 個別に濡れ色を変化させるため cloth マテリアルをクローン（テクスチャ3枚は共有）
      const mat = M.mat_cloth_white.clone();
      const dryHex = OKLCH.toHex(gm.dryColorOKLCH.l, gm.dryColorOKLCH.c, gm.dryColorOKLCH.h);
      const wetHex = OKLCH.toHex(gm.dryColorOKLCH.l * 0.62, gm.dryColorOKLCH.c * 0.85, gm.dryColorOKLCH.h + 8);
      mat.color.setHex(dryHex);

      const geo = gm.kind === 'shirt' ? shirtGeo : gm.kind === 'dress' ? dressGeo : towelGeo;
      const clothMesh = new THREE.Mesh(geo, mat);
      clothMesh.position.z = -0.016;
      clothMesh.castShadow = true;
      clothMesh.receiveShadow = true;

      // 洗濯ばさみ2個
      [-0.11, 0.11].forEach((cx) => {
        const pin = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.035, 0.08, 0.05, 2, 0.01), M.mat_cloth_coral);
        pin.position.set(cx, 0.02, 0);
        pivot.add(pin);
      });

      // びしょ濡れ時に裾から落ちる水滴
      const drip = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 14), M.mat_raindrop_3d);
      drip.position.set(0, -0.72, 0);
      drip.visible = false;

      pivot.add(clothMesh, drip);
      parentRack.add(pivot);
      return {
        def: gm,
        pivot: pivot,
        mesh: clothMesh,
        mat: mat,
        drip: drip,
        dryColor: new THREE.Color(dryHex),
        wetColor: new THREE.Color(wetHex)
      };
    });

    // -------------------------------------------------------------------------
    // 6. 運動会の広場エリア（トラック・玉入れカゴ2基・万国旗16枚・走者/応援6体）
    // -------------------------------------------------------------------------
    const sportsDef = BAKE.SPOT_REACTION_DEFS.sports;
    const sportsGroup = new THREE.Group();
    scene.add(sportsGroup);

    // 楕円トラック土台＆白線リング
    const trackDisk = new THREE.Mesh(new THREE.CylinderGeometry(3.25, 3.35, 0.07, 36), M.mat_sports_track);
    trackDisk.position.set(sportsDef.centerX, 0.01, sportsDef.centerZ);
    trackDisk.scale.set(1.05, 1, 0.80);
    trackDisk.receiveShadow = true;
    sportsGroup.add(trackDisk);

    const whiteLine = new THREE.Mesh(new THREE.TorusGeometry(2.25, 0.045, 14, 42), M.mat_cloth_white);
    whiteLine.rotation.x = Math.PI * 0.5;
    whiteLine.position.set(sportsDef.centerX, 0.048, sportsDef.centerZ);
    whiteLine.scale.set(1.0, 0.74, 1.0);
    sportsGroup.add(whiteLine);

    // 玉入れカゴポール 2基（紅白）
    const basketGeo = createSafeLathe([
      [0.04, 0.0], [0.24, 0.08], [0.34, 0.36], [0.36, 0.42], [0.31, 0.42], [0.20, 0.12], [0.04, 0.04]
    ], 26);
    const poleCoords = [
      { x: sportsDef.centerX - 0.95, z: sportsDef.centerZ, mat: M.mat_cloth_coral },
      { x: sportsDef.centerX + 0.95, z: sportsDef.centerZ, mat: M.mat_cloth_white }
    ];
    poleCoords.forEach((pc) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 2.25, 22), M.mat_timber_warm);
      pole.position.set(pc.x, 1.12, pc.z);
      pole.castShadow = true;
      const basket = new THREE.Mesh(basketGeo, pc.mat);
      basket.position.set(pc.x, 2.08, pc.z);
      basket.castShadow = true;
      sportsGroup.add(pole, basket);
      addContactAO(pc.x, 0.0, pc.z, 0.85, 0.85, 0.8);
    });

    // 万国旗 16枚（2本のポールと外周ポストを結ぶカラフルな三角旗）
    const flagShape = new THREE.Shape();
    flagShape.moveTo(-0.14, 0);
    flagShape.lineTo(0.14, 0);
    flagShape.lineTo(0, -0.28);
    flagShape.closePath();
    const flagGeo = normalizeBoxUVs(
      new THREE.ExtrudeGeometry(flagShape, { depth: 0.018, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2 }),
      2.0
    );
    const flagMats = [M.mat_cloth_coral, M.mat_cloth_gold, M.mat_cloth_sky, M.mat_cloth_white];
    const buntingFlags = [];
    for (let f = 0; f < 16; f++) {
      const t = f / 15;
      const fx = sportsDef.centerX - 2.6 + t * 5.2;
      const fz = sportsDef.centerZ - 1.55 + Math.sin(t * Math.PI) * 0.45;
      const fy = 2.28 - Math.sin(t * Math.PI) * 0.32;
      const fm = new THREE.Mesh(flagGeo, flagMats[f % flagMats.length]);
      fm.position.set(fx, fy, fz);
      fm.castShadow = true;
      sportsGroup.add(fm);
      buntingFlags.push(fm);
    }

    // 運動会の走者＆応援キッズ 6体（丸みのある立体チビ住民）
    function createChibiPerson(shirtMat, hatMat) {
      const g = new THREE.Group();
      const torso = new THREE.Mesh(
        createSafeLathe([[0.01, 0], [0.20, 0.02], [0.22, 0.24], [0.15, 0.46], [0.01, 0.48]], 24),
        shirtMat
      );
      torso.position.y = 0.14;
      torso.castShadow = true;

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.185, 26, 20), M.mat_resident_skin);
      head.position.y = 0.76;
      head.castShadow = true;

      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(0.192, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.52),
        hatMat
      );
      cap.position.y = 0.78;
      cap.castShadow = true;

      [-0.065, 0.065].forEach((ex) => {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 16, 14), M.mat_eye_dark);
        eye.position.set(ex, 0.76, 0.168);
        g.add(eye);
      });

      const armL = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.038, 0.28, 18), shirtMat);
      armL.position.set(-0.22, 0.50, 0.04);
      armL.rotation.z = 0.45;
      const armR = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.038, 0.28, 18), shirtMat);
      armR.position.set(0.22, 0.50, 0.04);
      armR.rotation.z = -0.45;

      // プンプン怒り時の頭上湯気パフ
      const steam = new THREE.Mesh(new THREE.SphereGeometry(0.09, 18, 14), M.mat_cloth_white);
      steam.position.set(0, 1.08, 0);
      steam.visible = false;

      g.add(torso, head, cap, armL, armR, steam);
      return { group: g, armL: armL, armR: armR, head: head, steam: steam };
    }

    const sportsActors = BAKE.SPORTS_RUNNERS.map((sr, idx) => {
      const isRed = idx % 2 === 0;
      const actor = createChibiPerson(
        isRed ? M.mat_cloth_coral : M.mat_cloth_sky,
        isRed ? M.mat_cloth_coral : M.mat_cloth_white
      );
      const ao = addContactAO(0, 0.02, 0, 0.62, 0.62, 0.75, actor.group);
      sportsGroup.add(actor.group);
      return {
        def: sr,
        actor: actor,
        ao: ao,
        angle: sr.baseAngle
      };
    });

    // -------------------------------------------------------------------------
    // 7. 家屋4棟と「窓から見える住民の顔（ニコニコ／プンプン）」全8窓
    // -------------------------------------------------------------------------
    const housesGroup = new THREE.Group();
    scene.add(housesGroup);

    function getRoofMaterial(style) {
      if (style === 'cobalt') return M.mat_roof_cobalt;
      if (style === 'moss_slate') return M.mat_roof_moss;
      if (style === 'ochre_tile') return M.mat_roof_ochre;
      return M.mat_roof_terracotta;
    }

    const houseGroups = BAKE.HOUSES.map((hd) => {
      const hg = new THREE.Group();
      hg.position.set(hd.x, 0.0, hd.z);
      hg.rotation.y = hd.rotY;

      const wallMat = hd.wallTint === 'ochre_cream' ? M.mat_plaster_ochre : M.mat_plaster_cream;
      const body = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(hd.width, hd.height, hd.depth, 3, 0.12),
        wallMat
      );
      body.position.y = hd.height * 0.5;
      body.castShadow = true;
      body.receiveShadow = true;
      hg.add(body);

      // 石積み基礎台座
      const plinth = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(hd.width + 0.18, 0.28, hd.depth + 0.18, 2, 0.06),
        M.mat_stone_rim
      );
      plinth.position.y = 0.14;
      plinth.receiveShadow = true;
      hg.add(plinth);

      // ベベル付き切妻屋根（ExtrudeGeometry）
      const rw = hd.width * 0.58;
      const rh = 1.28;
      const roofShape = new THREE.Shape();
      roofShape.moveTo(-rw, 0);
      roofShape.lineTo(0, rh);
      roofShape.lineTo(rw, 0);
      roofShape.lineTo(-rw, 0);
      const roofGeo = normalizeBoxUVs(
        new THREE.ExtrudeGeometry(roofShape, {
          depth: hd.depth + 0.44,
          bevelEnabled: true,
          bevelThickness: 0.08,
          bevelSize: 0.08,
          bevelSegments: 3
        }),
        0.55
      );
      const roof = new THREE.Mesh(roofGeo, getRoofMaterial(hd.roofStyle));
      roof.position.set(0, hd.height - 0.06, -(hd.depth + 0.44) * 0.5);
      roof.castShadow = true;
      roof.receiveShadow = true;
      hg.add(roof);

      // 煙突
      const chimney = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.42, 0.95, 0.42, 2, 0.05), M.mat_stone_path);
      chimney.position.set(hd.width * 0.26, hd.height + 0.72, -0.35);
      chimney.castShadow = true;
      hg.add(chimney);

      // 正面玄関ドア
      const door = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.56, 1.06, 0.12, 2, 0.05), M.mat_timber_dark);
      door.position.set(0, 0.62, hd.depth * 0.5 + 0.02);
      hg.add(door);

      housesGroup.add(hg);
      addContactAO(hd.x, 0.0, hd.z, hd.width + 1.1, hd.depth + 1.1, 1.0);
      return hg;
    });

    // 全8窓と立体住民の顔（蓄積③：ニコニコ笑顔・穏やか・プンプン膨れっ面）
    const windowActors = BAKE.RESIDENT_WINDOWS.map((wd) => {
      const parentHouse = houseGroups[wd.houseIndex];
      const wg = new THREE.Group();
      wg.position.set(wd.localX, wd.localY, wd.localZ);

      // 木枠と奥行きのある室内暗がりボックス
      const frame = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.92, 0.96, 0.14, 2, 0.04), M.mat_timber_dark);
      frame.castShadow = true;
      const interior = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.74, 0.78, 0.10, 2, 0.02), M.mat_eye_dark);
      interior.position.z = 0.03;

      // 左右に開いた可愛い木製雨戸
      [-0.56, 0.56].forEach((sx) => {
        const shutter = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.24, 0.86, 0.06, 2, 0.02), M.mat_timber_warm);
        shutter.position.set(sx, 0, 0.06);
        shutter.rotation.y = sx < 0 ? -0.28 : 0.28;
        wg.add(shutter);
      });

      // 窓台プランター（ニコニコ時に花が咲く）
      const sill = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.98, 0.14, 0.26, 2, 0.03), M.mat_timber_warm);
      sill.position.set(0, -0.50, 0.11);
      const sillFlowers = new THREE.Group();
      sillFlowers.position.set(0, -0.39, 0.14);
      for (let sf = -1; sf <= 1; sf++) {
        const fl = new THREE.Mesh(new THREE.SphereGeometry(0.085, 18, 14), sf === 0 ? M.mat_cloth_gold : M.mat_cloud_cheek);
        fl.position.x = sf * 0.24;
        sillFlowers.add(fl);
      }
      sillFlowers.scale.setScalar(0.001);

      // 窓から身を乗り出す立体住民キャラクター
      const resident = new THREE.Group();
      resident.position.set(0, -0.14, 0.14);

      const shirtMat = M.mat_cloth_sky.clone();
      shirtMat.color.setHex(OKLCH.toHex(0.66, 0.15, wd.shirtHue));
      const shoulders = new THREE.Mesh(new THREE.SphereGeometry(0.22, 24, 18), shirtMat);
      shoulders.position.set(0, -0.12, 0);
      shoulders.scale.set(1.15, 0.78, 0.85);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 28, 22), M.mat_resident_skin);
      head.position.set(0, 0.16, 0.03);
      head.castShadow = true;

      // ほっぺ（プンプン時にぷっくり大きく赤く膨らむ！）
      const cheekL = new THREE.Mesh(new THREE.SphereGeometry(0.062, 18, 14), M.mat_cloud_cheek);
      cheekL.position.set(-0.14, 0.12, 0.18);
      const cheekR = cheekL.clone();
      cheekR.position.x = 0.14;

      // 穏やか時の丸目
      const neutralEyes = new THREE.Group();
      [-0.08, 0.08].forEach((ex) => {
        const e = new THREE.Mesh(new THREE.SphereGeometry(0.032, 16, 14), M.mat_eye_dark);
        e.position.set(ex, 0.18, 0.22);
        neutralEyes.add(e);
      });

      // ニコニコ時の上向き三日月目＆笑顔口
      const happyFace = new THREE.Group();
      const smileArcGeo = new THREE.TorusGeometry(0.048, 0.014, 12, 20, Math.PI);
      [-0.085, 0.085].forEach((ex) => {
        const he = new THREE.Mesh(smileArcGeo, M.mat_eye_dark);
        he.position.set(ex, 0.17, 0.215);
        happyFace.add(he);
      });
      const happyMouth = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.016, 12, 20, Math.PI), M.mat_cloth_coral);
      happyMouth.rotation.z = Math.PI;
      happyMouth.position.set(0, 0.11, 0.22);
      happyFace.add(happyMouth);
      happyFace.visible = false;

      // プンプン時の吊り上がり眉・怒り目・への字口・湯気パフ
      const angryFace = new THREE.Group();
      [-1, 1].forEach((dir) => {
        const brow = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.095, 0.024, 0.024, 2, 0.008), M.mat_eye_dark);
        brow.position.set(dir * 0.085, 0.235, 0.225);
        brow.rotation.z = -dir * 0.42;
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.028, 14, 12), M.mat_eye_dark);
        eye.position.set(dir * 0.08, 0.18, 0.22);
        angryFace.add(brow, eye);
      });
      const poutMouth = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.015, 12, 18, Math.PI), M.mat_eye_dark);
      poutMouth.position.set(0, 0.065, 0.225);
      angryFace.add(poutMouth);

      const angrySteam = new THREE.Group();
      angrySteam.position.set(0, 0.46, 0.08);
      [-0.09, 0.09].forEach((sx, si) => {
        const sp = new THREE.Mesh(new THREE.SphereGeometry(0.07 - si * 0.01, 18, 14), M.mat_cloth_white);
        sp.position.set(sx, si * 0.06, 0);
        angrySteam.add(sp);
      });
      angryFace.add(angrySteam);
      angryFace.visible = false;

      // 手振りアーム
      const handL = new THREE.Mesh(new THREE.SphereGeometry(0.058, 18, 14), M.mat_resident_skin);
      handL.position.set(-0.24, 0.02, 0.15);
      const handR = handL.clone();
      handR.position.x = 0.24;

      resident.add(shoulders, head, cheekL, cheekR, neutralEyes, happyFace, angryFace, handL, handR);
      wg.add(frame, interior, sill, sillFlowers, resident);
      parentHouse.add(wg);

      return {
        def: wd,
        group: wg,
        resident: resident,
        head: head,
        cheekL: cheekL,
        cheekR: cheekR,
        neutralEyes: neutralEyes,
        happyFace: happyFace,
        angryFace: angryFace,
        angrySteam: angrySteam,
        handL: handL,
        handR: handR,
        sillFlowers: sillFlowers,
        mood: 'NEUTRAL',
        moodScore: 0.0
      };
    });

    // -------------------------------------------------------------------------
    // 8. 街灯4基＋お祭り櫓ポール2基（安全な稲妻ターゲット #1〜#6）
    // -------------------------------------------------------------------------
    const safeTargetActors = [];
    // #0 は風車
    safeTargetActors.push({
      def: BAKE.SAFE_LIGHTNING_TARGETS[0],
      glowMat: wmFinial.material,
      energizedTimer: 0,
      rotor: wmRotor
    });

    const lampShadeGeo = createSafeLathe([
      [0.04, 0.34], [0.24, 0.18], [0.26, 0.14], [0.05, 0.14]
    ], 26);

    for (let i = 1; i < BAKE.SAFE_LIGHTNING_TARGETS.length; i++) {
      const st = BAKE.SAFE_LIGHTNING_TARGETS[i];
      const sg = new THREE.Group();
      sg.position.set(st.x, 0.0, st.z);

      const isPole = st.kind === 'festival_pole';
      const postH = st.topY - 0.35;
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.09, postH, 24),
        isPole ? M.mat_timber_dark : M.mat_metal_iron
      );
      post.position.y = postH * 0.5;
      post.castShadow = true;

      const glowMat = (isPole ? M.mat_festival_lantern : M.mat_lantern_glass).clone();
      glowMat.emissiveIntensity = 0.22;
      const bulb = new THREE.Mesh(
        createSafeLathe([[0.01, 0], [0.16, 0.06], [0.19, 0.22], [0.12, 0.36], [0.01, 0.38]], 24),
        glowMat
      );
      bulb.position.y = postH;

      const cap = new THREE.Mesh(lampShadeGeo, isPole ? M.mat_metal_copper : M.mat_metal_iron);
      cap.position.y = postH + 0.16;
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.03, 0.28, 16), M.mat_metal_copper);
      tip.position.y = postH + 0.54;

      sg.add(post, bulb, cap, tip);
      scene.add(sg);
      addContactAO(st.x, 0.0, st.z, 0.82, 0.82, 0.85);

      safeTargetActors.push({
        def: st,
        group: sg,
        glowMat: glowMat,
        energizedTimer: 0,
        rotor: null
      });
    }

    // -------------------------------------------------------------------------
    // 9. 水たまり10個 ＋ 立体7色虹アーチ ＋ お祭り広場 ＋ 巨大扇風機
    // -------------------------------------------------------------------------
    const puddleActors = BAKE.PUDDLE_SLOTS.map((ps) => {
      const geo = new THREE.CylinderGeometry(1, 1, 0.024, 28);
      const mesh = new THREE.Mesh(geo, M.mat_puddle_water);
      mesh.position.set(ps.x, 0.042, ps.z);
      mesh.rotation.y = ps.rotY;
      mesh.scale.set(0.001, 1, 0.001);
      mesh.visible = false;
      scene.add(mesh);
      return { def: ps, mesh: mesh, wetness: 0 };
    });

    // 立体7色虹アーチ（町全体を大きく跨ぐ7本の高分割Torus半円チューブ）
    const rainbowGroup = new THREE.Group();
    const rbCfg = BAKE.CLIMAX_CONFIG.rainbow;
    rainbowGroup.position.set(rbCfg.centerX, 0.1, rbCfg.centerZ);
    rainbowGroup.rotation.y = rbCfg.rotY;
    const rainbowMats = [
      M.mat_rainbow_0_red,
      M.mat_rainbow_1_orange,
      M.mat_rainbow_2_yellow,
      M.mat_rainbow_3_green,
      M.mat_rainbow_4_cyan,
      M.mat_rainbow_5_blue,
      M.mat_rainbow_6_violet
    ];
    for (let b = 0; b < 7; b++) {
      const archR = rbCfg.archRadius - b * 0.27;
      const archGeo = new THREE.TorusGeometry(archR, rbCfg.tubeRadius, 20, 64, Math.PI);
      const archMesh = new THREE.Mesh(archGeo, rainbowMats[b]);
      rainbowGroup.add(archMesh);
    }
    rainbowGroup.visible = false;
    scene.add(rainbowGroup);

    // 第4段階A：歓迎のお祭りグループ（屋台3棟＋提灯アーチ16灯＋踊る住民6体＋立体紙吹雪48枚）
    const festivalGroup = new THREE.Group();
    const festCfg = BAKE.CLIMAX_CONFIG.festivalPlaza;
    const lanternGeo = createSafeLathe([
      [0.02, 0.0], [0.15, 0.05], [0.19, 0.18], [0.15, 0.31], [0.02, 0.35]
    ], 24);

    festCfg.stalls.forEach((st, sIdx) => {
      const stall = new THREE.Group();
      stall.position.set(st.x, 0.0, st.z);
      stall.rotation.y = st.rotY;

      const counter = new THREE.Mesh(new THREE.RoundedBoxGeometry(1.55, 0.78, 0.92, 3, 0.06), M.mat_timber_warm);
      counter.position.y = 0.39;
      counter.castShadow = true;

      const awningMat = sIdx === 0 ? M.mat_cloth_coral : sIdx === 1 ? M.mat_cloth_sky : M.mat_cloth_gold;
      const roof = new THREE.Mesh(new THREE.RoundedBoxGeometry(1.78, 0.16, 1.18, 3, 0.05), awningMat);
      roof.position.y = 1.62;
      roof.rotation.x = 0.12;
      roof.castShadow = true;

      [-0.68, 0.68].forEach((px) => {
        [-0.36, 0.36].forEach((pz) => {
          const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 1.6, 18), M.mat_timber_dark);
          p.position.set(px, 0.80, pz);
          stall.add(p);
        });
      });

      // 屋台正面の提灯2個
      [-0.52, 0.52].forEach((lx) => {
        const lan = new THREE.Mesh(lanternGeo, M.mat_festival_lantern);
        lan.position.set(lx, 1.24, 0.52);
        stall.add(lan);
      });

      addContactAO(0, 0.03, 0, 1.95, 1.35, 0.85, stall);
      festivalGroup.add(stall);
    });

    // 広場を囲む16灯の空中提灯リング
    const festivalLanterns = [];
    for (let l = 0; l < festCfg.lanternCount; l++) {
      const a = (l / festCfg.lanternCount) * Math.PI * 2;
      const lx = festCfg.centerX + Math.cos(a) * 2.55;
      const lz = festCfg.centerZ + Math.sin(a) * 2.35;
      const ly = 2.45 + Math.sin(a * 4) * 0.18;
      const lan = new THREE.Mesh(lanternGeo, M.mat_festival_lantern);
      lan.position.set(lx, ly, lz);
      festivalGroup.add(lan);
      festivalLanterns.push(lan);
    }

    // お祭りの輪踊り住民 6体
    const festivalDancers = [];
    for (let d = 0; d < festCfg.dancersCount; d++) {
      const dancer = createChibiPerson(
        d % 2 === 0 ? M.mat_cloth_gold : M.mat_cloth_coral,
        M.mat_cloth_white
      );
      festivalGroup.add(dancer.group);
      festivalDancers.push({ actor: dancer, baseAngle: (d / festCfg.dancersCount) * Math.PI * 2 });
    }

    // 立体紙吹雪 48枚
    const confettiPieces = [];
    const confettiGeo = new THREE.RoundedBoxGeometry(0.11, 0.02, 0.08, 2, 0.008);
    const confettiMats = [M.mat_cloth_coral, M.mat_cloth_gold, M.mat_cloth_sky, M.mat_cloth_white];
    for (let c = 0; c < 48; c++) {
      const cm = new THREE.Mesh(confettiGeo, confettiMats[c % 4]);
      cm.position.set(
        festCfg.centerX + (Math.cos(c * 2.1) * 2.8),
        1.2 + (c % 8) * 0.45,
        festCfg.centerZ + (Math.sin(c * 1.7) * 2.6)
      );
      festivalGroup.add(cm);
      confettiPieces.push(cm);
    }
    festivalGroup.visible = false;
    scene.add(festivalGroup);

    // 第4段階B：コミカルな「巨大扇風機」グループ（東端から西の海側へ強風を送る）
    const fanCfg = BAKE.CLIMAX_CONFIG.giantFan;
    const giantFanGroup = new THREE.Group();
    giantFanGroup.position.set(fanCfg.baseX, 0.0, fanCfg.baseZ);
    // ローカル -X 方向（ワールド西＝海方向）へ向けて送風する構造
    const fanBase = new THREE.Mesh(
      createSafeLathe([[0.01, 0], [1.05, 0], [1.08, 0.16], [0.82, 0.34], [0.32, 0.45], [0.01, 0.46]], 32),
      M.mat_metal_fan_body
    );
    fanBase.castShadow = true;
    fanBase.receiveShadow = true;

    const fanStand = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.28, 2.25, 26), M.mat_metal_chrome);
    fanStand.position.y = 1.45;
    fanStand.castShadow = true;

    const fanHead = new THREE.Group();
    fanHead.position.set(0, 2.65, 0);

    // モーターハウジング（LatheGeometry 流線型カウル）
    const cowlingGeo = createSafeLathe([
      [0.01, 0.0], [0.42, 0.06], [0.58, 0.35], [0.56, 0.82], [0.32, 1.04], [0.01, 1.08]
    ], 30);
    cowlingGeo.rotateZ(Math.PI * 0.5);
    const cowling = new THREE.Mesh(cowlingGeo, M.mat_metal_fan_body);
    cowling.position.x = 0.35;
    cowling.castShadow = true;

    // 金属保護ガードリング（二重トーラス）
    const guardOuter = new THREE.Mesh(new THREE.TorusGeometry(1.38, 0.055, 18, 42), M.mat_metal_chrome);
    guardOuter.rotation.y = Math.PI * 0.5;
    guardOuter.position.x = -0.26;
    guardOuter.castShadow = true;
    const guardInner = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.035, 16, 36), M.mat_metal_chrome);
    guardInner.rotation.y = Math.PI * 0.5;
    guardInner.position.x = -0.29;

    // 4枚プロペラ羽根ローター
    const fanRotor = new THREE.Group();
    fanRotor.position.x = -0.22;
    const fanNose = new THREE.Mesh(new THREE.SphereGeometry(0.26, 26, 20), M.mat_cloth_coral);
    fanRotor.add(fanNose);

    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(0, 0.12);
    bladeShape.quadraticCurveTo(0.42, 0.55, 0.32, 1.18);
    bladeShape.quadraticCurveTo(0.0, 1.30, -0.24, 1.08);
    bladeShape.quadraticCurveTo(-0.22, 0.48, 0, 0.12);
    const bladeGeo = normalizeBoxUVs(
      new THREE.ExtrudeGeometry(bladeShape, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 3 }),
      1.2
    );
    for (let b = 0; b < 4; b++) {
      const bladeHolder = new THREE.Group();
      bladeHolder.rotation.x = (b * Math.PI) * 0.5;
      const blade = new THREE.Mesh(bladeGeo, M.mat_metal_chrome);
      blade.rotation.y = Math.PI * 0.5 + 0.32;
      blade.castShadow = true;
      bladeHolder.add(blade);
      fanRotor.add(bladeHolder);
    }

    // 吹き出す立体風ストリームリング 5連
    const windRings = [];
    const windRingMat = new THREE.MeshBasicMaterial({
      color: OKLCH.toHex(0.92, 0.05, 222),
      transparent: true,
      opacity: 0.45,
      depthWrite: false
    });
    for (let wr = 0; wr < 5; wr++) {
      const rg = new THREE.Mesh(new THREE.TorusGeometry(1.15 + wr * 0.25, 0.035, 14, 36), windRingMat.clone());
      rg.rotation.y = Math.PI * 0.5;
      rg.position.set(-0.8 - wr * 2.1, 2.75, 0);
      giantFanGroup.add(rg);
      windRings.push(rg);
    }

    fanHead.add(cowling, guardOuter, guardInner, fanRotor);
    addContactAO(0, 0.01, 0, 2.35, 2.35, 0.95, giantFanGroup);
    giantFanGroup.add(fanBase, fanStand, fanHead);
    giantFanGroup.visible = false;
    scene.add(giantFanGroup);

    // -------------------------------------------------------------------------
    // 10. InstancedMesh 群（木36・丸石90・草220・花畑72・木柵48・立体雨粒320）
    // -------------------------------------------------------------------------
    const dummy = new THREE.Object3D();

    // (a) 木々 36本（幹＋2段丸樹冠）
    const trunkInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.14, 0.22, 1.25, 24),
      M.mat_timber_dark,
      BAKE.TREE_INSTANCES.length
    );
    const crownLowInst = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.82, 26, 20),
      M.mat_foliage_canopy,
      BAKE.TREE_INSTANCES.length
    );
    const crownTopInst = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.58, 24, 18),
      M.mat_foliage_canopy,
      BAKE.TREE_INSTANCES.length
    );
    trunkInst.castShadow = true;
    crownLowInst.castShadow = true;
    crownTopInst.castShadow = true;
    crownLowInst.receiveShadow = true;

    const cCol = new THREE.Color();
    BAKE.TREE_INSTANCES.forEach((tr, i) => {
      const s = tr.scale;
      dummy.position.set(tr.x, 0.58 * s, tr.z);
      dummy.rotation.set(0, tr.rotY, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tr.x, 1.42 * s, tr.z);
      dummy.scale.set(s * 1.08, s * 0.92, s * 1.08);
      dummy.updateMatrix();
      crownLowInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tr.x + 0.08 * s, 2.02 * s, tr.z - 0.06 * s);
      dummy.scale.set(s, s * 0.95, s);
      dummy.updateMatrix();
      crownTopInst.setMatrixAt(i, dummy.matrix);

      cCol.setHex(OKLCH.toHex(0.56 + (i % 3) * 0.04, 0.145, 138 + tr.hueShift));
      crownLowInst.setColorAt(i, cCol);
      cCol.setHex(OKLCH.toHex(0.62 + (i % 3) * 0.03, 0.15, 136 + tr.hueShift));
      crownTopInst.setColorAt(i, cCol);

      addContactAO(tr.x, 0.0, tr.z, 1.65 * s, 1.65 * s, 0.72);
    });
    scene.add(trunkInst, crownLowInst, crownTopInst);

    // (b) 丸石 90個
    const stoneInst = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 24, 18),
      M.mat_stone_rim,
      BAKE.STONE_INSTANCES.length
    );
    stoneInst.castShadow = true;
    stoneInst.receiveShadow = true;
    BAKE.STONE_INSTANCES.forEach((st, i) => {
      const baseY = st.x < BAKE.SEA_CONFIG.shorelineX + 0.6 ? -0.06 : 0.04;
      dummy.position.set(st.x, baseY, st.z);
      dummy.rotation.set(0.12, st.rotY, -0.08);
      dummy.scale.set(st.sx, st.sy, st.sz);
      dummy.updateMatrix();
      stoneInst.setMatrixAt(i, dummy.matrix);
    });
    scene.add(stoneInst);

    // (c) 草束タフト 220株
    const grassShape = new THREE.ConeGeometry(0.11, 0.32, 12);
    grassShape.translate(0, 0.15, 0);
    const grassInst = new THREE.InstancedMesh(grassShape, M.mat_foliage_canopy, BAKE.GRASS_INSTANCES.length);
    BAKE.GRASS_INSTANCES.forEach((gr, i) => {
      dummy.position.set(gr.x, 0.0, gr.z);
      dummy.rotation.set(0.08, gr.rotY, -0.06);
      dummy.scale.set(gr.scale, gr.scale, gr.scale);
      dummy.updateMatrix();
      grassInst.setMatrixAt(i, dummy.matrix);
      cCol.setHex(OKLCH.toHex(0.55 + (i % 4) * 0.03, 0.15, 136 + (i % 5) * 3));
      grassInst.setColorAt(i, cCol);
    });
    scene.add(grassInst);

    // (d) 花畑 72株（畑の潤いに応じて0→1へ開花する蓄積② InstancedMesh）
    const flowerStemInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.022, 0.028, 0.28, 12),
      M.mat_foliage_canopy,
      BAKE.FLOWER_SLOTS.length
    );
    const petalHeadGeo = createSafeLathe([
      [0.01, 0.0], [0.06, 0.04], [0.18, 0.08], [0.19, 0.11], [0.05, 0.09], [0.01, 0.12]
    ], 20);
    const flowerHeadInst = new THREE.InstancedMesh(
      petalHeadGeo,
      M.mat_flower_petal,
      BAKE.FLOWER_SLOTS.length
    );
    flowerHeadInst.castShadow = true;
    BAKE.FLOWER_SLOTS.forEach((fl, i) => {
      dummy.position.set(fl.x, -1, fl.z);
      dummy.scale.setScalar(0.001);
      dummy.updateMatrix();
      flowerStemInst.setMatrixAt(i, dummy.matrix);
      flowerHeadInst.setMatrixAt(i, dummy.matrix);
      cCol.setHex(OKLCH.toHex(fl.colorOKLCH.l, fl.colorOKLCH.c, fl.colorOKLCH.h));
      flowerHeadInst.setColorAt(i, cCol);
    });
    scene.add(flowerStemInst, flowerHeadInst);

    // (e) 木柵ポスト 48本
    const fencePostInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.065, 0.075, 0.66, 20),
      M.mat_timber_warm,
      BAKE.FENCE_POSTS.length
    );
    fencePostInst.castShadow = true;
    BAKE.FENCE_POSTS.forEach((fp, i) => {
      dummy.position.set(fp.x, 0.32, fp.z);
      dummy.rotation.set(0, fp.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      fencePostInst.setMatrixAt(i, dummy.matrix);
    });
    scene.add(fencePostInst);

    // (f) 立体雨粒 320粒（LatheGeometry 涙滴回転体の InstancedMesh）
    const MAX_RAINDROPS = 320;
    const teardropGeo = createSafeLathe([
      [0.005, -0.14], [0.042, -0.09], [0.046, -0.03], [0.024, 0.06], [0.005, 0.16]
    ], 18);
    const raindropInst = new THREE.InstancedMesh(teardropGeo, M.mat_raindrop_3d, MAX_RAINDROPS);
    const raindropParticles = [];
    for (let i = 0; i < MAX_RAINDROPS; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random());
      raindropParticles.push({
        normR: r,
        angle: a,
        yFrac: Math.random(),
        speedJitter: 0.85 + Math.random() * 0.32
      });
      dummy.position.set(0, -20, 0);
      dummy.scale.setScalar(0.001);
      dummy.updateMatrix();
      raindropInst.setMatrixAt(i, dummy.matrix);
    }
    scene.add(raindropInst);

    // -------------------------------------------------------------------------
    // 11. 主役の「小さな雲（あめふり雲）」立体キャラクター＋吸水粒＋稲妻ボルト
    // -------------------------------------------------------------------------
    const cloudGroup = new THREE.Group();
    cloudGroup.position.set(-7.6, BAKE.SEA_CONFIG.cloudCruiseY, 0.4);
    scene.add(cloudGroup);

    const cloudBodyGroup = new THREE.Group();
    cloudGroup.add(cloudBodyGroup);

    // 7連の高分割（32×24）滑らかパフ球で愛嬌のある立体雲を構成
    const puffSpecs = [
      { x: 0.0, y: 0.12, z: 0.0, rx: 0.86, ry: 0.72, rz: 0.76 },
      { x: -0.68, y: -0.04, z: 0.06, rx: 0.62, ry: 0.54, rz: 0.60 },
      { x: 0.68, y: -0.02, z: 0.05, rx: 0.64, ry: 0.56, rz: 0.60 },
      { x: -0.34, y: 0.38, z: -0.06, rx: 0.56, ry: 0.52, rz: 0.52 },
      { x: 0.36, y: 0.36, z: -0.04, rx: 0.54, ry: 0.50, rz: 0.52 },
      { x: 0.0, y: -0.08, z: 0.42, rx: 0.62, ry: 0.48, rz: 0.48 },
      { x: 0.0, y: 0.04, z: -0.44, rx: 0.60, ry: 0.48, rz: 0.46 }
    ];
    const puffGeo = new THREE.SphereGeometry(1, 32, 24);
    const cloudPuffs = puffSpecs.map((ps) => {
      const m = new THREE.Mesh(puffGeo, M.mat_cloud_puff);
      m.position.set(ps.x, ps.y, ps.z);
      m.scale.set(ps.rx, ps.ry, ps.rz);
      m.castShadow = true;
      m.receiveShadow = true;
      cloudBodyGroup.add(m);
      return { mesh: m, base: ps };
    });

    // 雲の可愛い立体顔（正面 +Z 側）
    const cloudFace = new THREE.Group();
    cloudFace.position.set(0, 0.04, 0.83);
    const cEyeL = new THREE.Mesh(new THREE.SphereGeometry(0.082, 24, 18), M.mat_eye_dark);
    cEyeL.position.set(-0.26, 0.10, 0.04);
    const cEyeR = cEyeL.clone();
    cEyeR.position.x = 0.26;

    // 瞳のキラリ白ハイライト
    [-0.23, 0.29].forEach((hx) => {
      const hi = new THREE.Mesh(new THREE.SphereGeometry(0.026, 14, 12), M.mat_cloth_white);
      hi.position.set(hx, 0.13, 0.105);
      cloudFace.add(hi);
    });

    const cCheekL = new THREE.Mesh(new THREE.SphereGeometry(0.11, 22, 16), M.mat_cloud_cheek);
    cCheekL.position.set(-0.42, -0.03, 0.0);
    cCheekL.scale.set(1.2, 0.82, 0.7);
    const cCheekR = cCheekL.clone();
    cCheekR.position.x = 0.42;

    const cSmile = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.026, 14, 24, Math.PI), M.mat_eye_dark);
    cSmile.rotation.z = Math.PI;
    cSmile.position.set(0, -0.01, 0.05);

    // かみなり雲（第3段階）の頭上にちょこんと現れる小さな金色の稲妻つの飾り（稲妻描画可能の非言語サイン）
    const crownBoltShape = new THREE.Shape();
    crownBoltShape.moveTo(0.0, 0.44);
    crownBoltShape.lineTo(-0.16, 0.14);
    crownBoltShape.lineTo(-0.02, 0.14);
    crownBoltShape.lineTo(-0.10, -0.16);
    crownBoltShape.lineTo(0.18, 0.18);
    crownBoltShape.lineTo(0.03, 0.18);
    crownBoltShape.closePath();
    const crownBoltGeo = normalizeBoxUVs(
      new THREE.ExtrudeGeometry(crownBoltShape, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 3 }),
      2.0
    );
    const thunderCrown = new THREE.Mesh(crownBoltGeo, M.mat_lantern_glass);
    thunderCrown.position.set(0, 0.86, -0.035);
    thunderCrown.visible = false;

    cloudFace.add(cEyeL, cEyeR, cCheekL, cCheekR, cSmile);
    cloudBodyGroup.add(cloudFace, thunderCrown);

    // かみなり雲の内部金色ポイントライト
    const thunderLight = new THREE.PointLight(0xffdf6b, 0.0, 14.0, 2);
    cloudGroup.add(thunderLight);

    // 雲の真下の地面に落ちる「雨の落下予測リング」＆ソフト雲影
    const cloudGroundShadow = addContactAO(-7.6, 0.02, 0.4, 3.2, 2.8, 0.75);
    const rainTargetMat = new THREE.MeshBasicMaterial({
      map: texLib.rainTargetRingTex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    const rainTargetRing = new THREE.Mesh(aoPlaneGeo, rainTargetMat);
    rainTargetRing.position.set(-7.6, 0.035, 0.4);
    rainTargetRing.scale.set(3.4, 1, 3.4);
    rainTargetRing.renderOrder = 2;
    scene.add(rainTargetRing);

    // 海から雲へと吸い上げられる水滴ビーズ 18個
    const absorbDrops = [];
    for (let i = 0; i < 18; i++) {
      const dm = new THREE.Mesh(teardropGeo, M.mat_raindrop_3d);
      dm.visible = false;
      dm.scale.setScalar(2.1);
      scene.add(dm);
      absorbDrops.push({ mesh: dm, active: false, t: i / 18, startX: 0, startZ: 0 });
    }

    // 描いた稲妻を表示する立体ボルトメッシュコンテナ
    const lightningGroup = new THREE.Group();
    scene.add(lightningGroup);

    return {
      scene: scene,
      skyUniforms: skyUniforms,
      sunLight: sunLight,
      hemiLight: hemiLight,
      seaMesh: seaMesh,
      seaBaseY: seaBaseY,
      seaHintRings: seaHintRings,
      boatGroup: boatGroup,
      farmSoilBase: farmSoilBase,
      vegetableActors: vegetableActors,
      windmillRotor: wmRotor,
      pondWaterMesh: pondWaterMesh,
      lilyPadActors: lilyPadActors,
      frogActors: frogActors,
      garmentActors: garmentActors,
      buntingFlags: buntingFlags,
      sportsActors: sportsActors,
      windowActors: windowActors,
      safeTargetActors: safeTargetActors,
      puddleActors: puddleActors,
      rainbowGroup: rainbowGroup,
      rainbowMats: rainbowMats,
      festivalGroup: festivalGroup,
      festivalLanterns: festivalLanterns,
      festivalDancers: festivalDancers,
      confettiPieces: confettiPieces,
      giantFanGroup: giantFanGroup,
      fanRotor: fanRotor,
      fanHead: fanHead,
      windRings: windRings,
      flowerStemInst: flowerStemInst,
      flowerHeadInst: flowerHeadInst,
      raindropInst: raindropInst,
      raindropParticles: raindropParticles,
      cloudGroup: cloudGroup,
      cloudBodyGroup: cloudBodyGroup,
      cloudPuffs: cloudPuffs,
      cloudFace: cloudFace,
      cEyeL: cEyeL,
      cEyeR: cEyeR,
      cCheekL: cCheekL,
      cCheekR: cCheekR,
      cSmile: cSmile,
      thunderCrown: thunderCrown,
      thunderLight: thunderLight,
      cloudGroundShadow: cloudGroundShadow,
      rainTargetRing: rainTargetRing,
      absorbDrops: absorbDrops,
      lightningGroup: lightningGroup
    };
  }

  Amefuri.buildWorldScene = buildWorldScene;
})(typeof window !== 'undefined' ? window : globalThis);
