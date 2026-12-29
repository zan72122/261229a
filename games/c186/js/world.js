/* ============================================================================
   js/world.js — 実在風景基準の3Dワールド構築モジュール（光・造形・空間3層刷新版）
   ----------------------------------------------------------------------------
   【改善実装ハイライト】
   1. 3点照明＆2048シャドウ精密化：低めの太陽高度 (-16, 17.5, 12.5)・強度 1.68 と引き締まった
      地面バウンス・フォグ (0.0072) で、くっきりした落ち影と軒裏・樹冠下の深い暗部を確立。
   2. getSurfaceHeightAt(x, z) による実地表標高管理：北側段丘テラス (+0.32m)・3段石階段・畑 (+0.14m)・
      石畳十字路 (+0.045m)・運動場 (+0.045m)・池水位を統合し、全接地AO・雲影・走者影の埋没を根治。
   3. 主役の「あめふり雲」：3階層19パフ非対称カリフラワー造形（暗い水平雲底・中間ローブ・純白主峰）
      ＋頂点複合変位＋俯瞰カメラ向け上向き立体フェイス。
   4. 脱プリミティブ＆脱クローン造形：
      - 家屋4棟：深い軒・垂木5本・破風板・棟瓦＆鬼瓦・四隅石積みクオイン・玄関小庇＆石段に加え、
        木造納屋＆樽・三角ドーマー＆高煙突・サンシェードパーゴラ＆柳カゴ・八角風見鶏小塔＆観戦ベンチで4棟差別化。
      - 木々36本：広葉樹20（根張り幹＋二股枝＋明暗3房凹凸樹冠）・海岸糸杉10（3段テーパー深緑）・花果樹6（果実房付き）。
      - 木柵48本：上下2段の横桟レール連結。万国旗16枚＆提灯16灯：支持柱とカテナリー吊りロープ実装。
      - 草束220株（5枚反り葉統合メッシュ）・自然割石90個（平面カット岩2種）・有機水たまり10個＋雨粒着水波紋。
   5. 空間3層構造：手前フレーミング岩礁＆花低木＋旋回カモメ3羽（前景）、岩盤断崖＆波打ち際フォーム＆
      傾斜海底＆北段丘（中景）、複合造形島嶼6基＋大気遠近2重外周連山＋水平線遠景積雲7群（背景）。
   ============================================================================ */

(function (global) {
  'use strict';

  const Amefuri = (global.Amefuri = global.Amefuri || {});

  // ワールドボックスUV正規化（ExtrudeGeometry や変形岩メッシュのテクスチャ引き伸ばし防止）
  function normalizeBoxUVs(geometry, uvScale) {
    const scale = uvScale || 0.5;
    geometry.computeVertexNormals();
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

  // 真球の硬さを消す3軸サイン複合変位パフ／樹冠ジオメトリ（シームレス法線再計算付き）
  function createOrganicLumpGeometry(radius, wSeg, hSeg, amp, phase) {
    const geo = new THREE.SphereGeometry(radius, wSeg || 32, hSeg || 24);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const len = Math.hypot(x, y, z) || 1;
      const nx = x / len;
      const ny = y / len;
      const nz = z / len;
      const disp =
        1.0 +
        amp *
          (0.46 * Math.sin(nx * 3.1 + phase) * Math.cos(ny * 2.8 - phase * 0.6) +
           0.34 * Math.cos(nz * 3.3 + phase * 1.2) * Math.sin(nx * 2.3 + ny * 2.1) +
           0.20 * Math.sin(nx * 6.2 + nz * 5.8 + phase) * Math.cos(ny * 5.4));
      pos.setXYZ(i, x * disp, y * disp, z * disp);
    }
    geo.computeVertexNormals();
    return geo;
  }

  // 平面カット＆節理リッジ変位を入れたゴツゴツした自然割石ジオメトリ
  function createCraggyRockGeometry(seedOffset) {
    const geo = new THREE.IcosahedronGeometry(1.0, 2);
    const pos = geo.attributes.position;
    const planes = [
      { nx: 0.72, ny: 0.56, nz: 0.41, d: 0.80 },
      { nx: -0.68, ny: 0.52, nz: 0.51, d: 0.82 },
      { nx: 0.25, ny: 0.84, nz: -0.48, d: 0.78 },
      { nx: -0.42, ny: 0.65, nz: -0.63, d: 0.81 },
      { nx: 0.86, ny: -0.18, nz: -0.47, d: 0.85 },
      { nx: -0.81, ny: -0.22, nz: 0.54, d: 0.84 },
      { nx: 0.12, ny: -0.96, nz: 0.25, d: 0.62 }
    ];

    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);

      // 節理ノイズ変位
      const n =
        1.0 +
        0.13 * Math.sin(x * 3.7 + seedOffset) * Math.cos(z * 3.3 - seedOffset) +
        0.08 * Math.cos(y * 4.5 + seedOffset * 1.7);
      x *= n;
      y *= n;
      z *= n;

      // 割れ面（ファセット平面）でのスライス圧縮
      for (let p = 0; p < planes.length; p++) {
        const pl = planes[p];
        const rotAng = seedOffset * 0.7 + p * 0.45;
        const pnx = pl.nx * Math.cos(rotAng) - pl.nz * Math.sin(rotAng);
        const pnz = pl.nx * Math.sin(rotAng) + pl.nz * Math.cos(rotAng);
        const dot = x * pnx + y * pl.ny + z * pnz;
        if (dot > pl.d) {
          const excess = (dot - pl.d) * 0.78;
          x -= pnx * excess;
          y -= pl.ny * excess;
          z -= pnz * excess;
        }
      }
      if (y < -0.56) y = -0.56 + (y + 0.56) * 0.25;
      pos.setXYZ(i, x, y, z);
    }
    return normalizeBoxUVs(geo, 0.85);
  }

  // 外側にゆるく反り返る5枚の細長い草葉ブレードを1つに統合した立体草株ジオメトリ
  function createGrassTuftGeometry() {
    const bladeCount = 5;
    const segsY = 4;
    const positions = [];
    const uvs = [];
    const indices = [];
    let vertOffset = 0;

    for (let b = 0; b < bladeCount; b++) {
      const azim = (b / bladeCount) * Math.PI * 2 + (b % 2) * 0.28;
      const cosA = Math.cos(azim);
      const sinA = Math.sin(azim);
      const perpX = -sinA;
      const perpZ = cosA;

      const bladeH = 0.27 + (b % 3) * 0.065;
      const bend = 0.095 + ((b + 1) % 3) * 0.038;
      const baseW = 0.034;
      const baseOffset = 0.025;

      for (let s = 0; s <= segsY; s++) {
        const t = s / segsY;
        const halfW = baseW * (1.0 - t * 0.90);
        const rOut = baseOffset + t * t * bend;
        const py = t * bladeH * (1.0 - t * t * 0.10);
        const cx = cosA * rOut;
        const cz = sinA * rOut;

        // 左右2頂点（わずかにV字断面をつけて立体陰影を出す）
        const cup = halfW * 0.22;
        positions.push(
          cx - perpX * halfW - cosA * cup, py, cz - perpZ * halfW - sinA * cup,
          cx + perpX * halfW - cosA * cup, py, cz + perpZ * halfW - sinA * cup
        );
        uvs.push(0, t, 1, t);
      }

      for (let s = 0; s < segsY; s++) {
        const r0 = vertOffset + s * 2;
        const r1 = r0 + 2;
        indices.push(r0, r0 + 1, r1, r0 + 1, r1 + 1, r1);
      }
      vertOffset += (segsY + 1) * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  // 有機的な8制御点スプライン水たまりジオメトリ
  function createOrganicPuddleGeometry(variant) {
    const radiiSets = [
      [1.02, 0.78, 1.12, 0.86, 0.98, 0.72, 1.08, 0.84],
      [0.84, 1.10, 0.76, 1.04, 0.88, 1.14, 0.74, 0.96],
      [1.08, 0.88, 0.74, 1.12, 0.82, 0.96, 1.06, 0.78]
    ];
    const rList = radiiSets[variant % radiiSets.length];
    const pts = [];
    for (let i = 0; i < rList.length; i++) {
      const a = (i / rList.length) * Math.PI * 2;
      pts.push(new THREE.Vector2(Math.cos(a) * rList[i], Math.sin(a) * rList[i]));
    }
    const curve = new THREE.SplineCurve(pts);
    const sampled = curve.getPoints(40);
    const shape = new THREE.Shape(sampled);
    shape.closePath();

    const geo = normalizeBoxUVs(
      new THREE.ExtrudeGeometry(shape, {
        depth: 0.012,
        bevelEnabled: true,
        bevelThickness: 0.005,
        bevelSize: 0.035,
        bevelSegments: 2,
        curveSegments: 24
      }),
      0.85
    );
    geo.rotateX(Math.PI * 0.5);
    return geo;
  }

  // 遠景の大気遠近3D連山尾根リボンメッシュ生成（太陽光の陰影を受ける多面山岳ジオメトリ）
  function createMountainRangeGeometry(opts) {
    const segs = opts.segments || 96;
    const angStart = opts.angStart;
    const angEnd = opts.angEnd;
    const centerX = opts.centerX || 1.5;
    const centerZ = opts.centerZ || 0.0;
    const baseDist = opts.baseDist;
    const thickness = opts.thickness || 11.0;
    const heightFn = opts.heightFn;

    const positions = [];
    const indices = [];

    // 断面4列: [0]手前裾野 -> [1]中腹支尾根 -> [2]主稜線ピーク -> [3]奥側裾野
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const ang = angStart + t * (angEnd - angStart);
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);

      // 両端が自然に海面へ沈むフェードエンベロープ
      const edgeFade = Math.sin(Math.min(1, t * 7.5) * Math.PI * 0.5) *
                       Math.sin(Math.min(1, (1 - t) * 7.5) * Math.PI * 0.5);
      const peakH = Math.max(0.15, heightFn(ang, t) * edgeFade);
      const distJitter = Math.sin(ang * 5.0 + opts.phase) * 2.2;
      const rCrest = baseDist + distJitter;
      const rInner = rCrest - thickness * 0.52;
      const rMid = rCrest - thickness * 0.22 + Math.sin(ang * 11.0) * 0.9;
      const rOuter = rCrest + thickness * 0.48;

      const midH = peakH * (0.48 + 0.14 * Math.sin(ang * 9.0 + 1.1));
      const lateralShift = Math.sin(ang * 7.0 + opts.phase) * 1.1;

      positions.push(
        centerX + cosA * rInner, -1.35, centerZ + sinA * rInner,
        centerX + cosA * rMid - sinA * lateralShift * 0.5, midH, centerZ + sinA * rMid + cosA * lateralShift * 0.5,
        centerX + cosA * rCrest - sinA * lateralShift, peakH, centerZ + sinA * rCrest + cosA * lateralShift,
        centerX + cosA * rOuter, -1.5, centerZ + sinA * rOuter
      );
    }

    for (let i = 0; i < segs; i++) {
      const b0 = i * 4;
      const b1 = (i + 1) * 4;
      for (let col = 0; col < 3; col++) {
        const v00 = b0 + col;
        const v01 = b0 + col + 1;
        const v10 = b1 + col;
        const v11 = b1 + col + 1;
        indices.push(v00, v10, v01, v01, v10, v11);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    return normalizeBoxUVs(geo, 0.08);
  }

  // サブツリー一括シャドウ有効化ヘルパー
  function enableShadows(root, cast, receive) {
    const doCast = cast !== undefined ? cast : true;
    const doRecv = receive !== undefined ? receive : true;
    root.traverse((node) => {
      if (node.isMesh && !node.userData.noShadow) {
        node.castShadow = doCast;
        node.receiveShadow = doRecv;
      }
    });
  }

  function buildWorldScene(renderer, texLib) {
    const BAKE = Amefuri.TOWN_BAKE;
    const M = texLib.materials;
    const OKLCH = Amefuri.OKLCH;

    const scene = new THREE.Scene();
    const horizonHex = OKLCH.toHex(0.73, 0.075, 230);
    scene.background = new THREE.Color(horizonHex);
    scene.fog = new THREE.FogExp2(horizonHex, 0.0072);

    // 屋外スカイ＆アース環境ドームから PMREM 環境反射マップを生成
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    pmremGenerator.compileEquirectangularShader();
    const roomEnv = new THREE.RoomEnvironment();
    const envRT = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;

    // -------------------------------------------------------------------------
    // 1. 空のグラデーションドーム & 高コントラスト3点照明（2048×2048 PCFSoftShadowMap）
    // -------------------------------------------------------------------------
    const skyUniforms = {
      uTopColor: { value: new THREE.Color(OKLCH.toHex(0.45, 0.145, 248)) },
      uMidColor: { value: new THREE.Color(OKLCH.toHex(0.62, 0.105, 236)) },
      uHorizonColor: { value: new THREE.Color(horizonHex) }
    };
    const skyGeo = new THREE.SphereGeometry(96, 32, 24);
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
        '  vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.26, h));',
        '  col = mix(col, uTopColor, smoothstep(0.22, 0.78, h));',
        '  gl_FragColor = vec4(col, 1.0);',
        '}'
      ].join('\n')
    });
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    scene.add(skyDome);

    // 地面バウンスを暗く引き締めた半球光 (強度 0.34)
    const hemiLight = new THREE.HemisphereLight(
      OKLCH.toHex(0.76, 0.065, 234),
      OKLCH.toHex(0.24, 0.050, 142),
      0.34
    );
    scene.add(hemiLight);

    // 太陽主光源（やや低い太陽高度で立体的な落ち影を伸ばす、強度 1.68）
    const sunLight = new THREE.DirectionalLight(OKLCH.toHex(0.97, 0.042, 84), 1.68);
    sunLight.position.set(-16.0, 17.5, 12.5);
    sunLight.target.position.set(1.2, 0.0, 0.0);
    scene.add(sunLight.target);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 2.0;
    sunLight.shadow.camera.far = 52.0;
    sunLight.shadow.camera.left = -16.5;
    sunLight.shadow.camera.right = 16.5;
    sunLight.shadow.camera.top = 15.5;
    sunLight.shadow.camera.bottom = -15.5;
    sunLight.shadow.bias = -0.00025;
    sunLight.shadow.normalBias = 0.012;
    scene.add(sunLight);

    // 影面の暗さを潰さない控えめな補助フィル光 (強度 0.12)
    const fillLight = new THREE.DirectionalLight(OKLCH.toHex(0.68, 0.075, 232), 0.12);
    fillLight.position.set(14.0, 9.0, -10.0);
    scene.add(fillLight);

    // -------------------------------------------------------------------------
    // 2. 実地表高さ関数 getSurfaceHeightAt(x, z, pondWaterLevel) ＆ 接地AOシステム
    // -------------------------------------------------------------------------
    const TCFG = BAKE.TERRACE_CONFIG;
    const farmDef = BAKE.SPOT_REACTION_DEFS.farm;
    const pondDef = BAKE.SPOT_REACTION_DEFS.pond;
    const sportsDef = BAKE.SPOT_REACTION_DEFS.sports;

    // 十字石畳プロムナード定義（北側通路が段丘石階段へ直結）
    const pathDefs = [
      { x: 1.7, z: 0.05, w: 4.2, d: 3.4 },
      { x: -1.8, z: 0.05, w: 4.6, d: 1.45 },
      { x: 5.2, z: 0.05, w: 4.2, d: 1.45 },
      { x: 1.7, z: -3.35, w: 1.55, d: 4.55 },
      { x: 1.7, z: 3.4, w: 1.55, d: 4.6 }
    ];

    function getSurfaceHeightAt(x, z, pondWaterLevel) {
      // 1. 北側住宅段丘テラス (+0.32m) と3段石階段スロープ
      if (x >= TCFG.minX && x <= TCFG.maxX && z >= TCFG.minZ && z <= TCFG.maxZ) {
        return TCFG.elevationY;
      }
      if (
        Math.abs(x - TCFG.stairCenterX) <= TCFG.stairHalfWidth &&
        z > TCFG.maxZ &&
        z <= TCFG.stairSouthZ
      ) {
        const t = (TCFG.stairSouthZ - z) / (TCFG.stairSouthZ - TCFG.maxZ);
        return 0.045 + Math.max(0, Math.min(1, t)) * (TCFG.elevationY - 0.045);
      }

      // 2. 畑の盛り土台座 (+0.14m)
      if (
        Math.abs(x - farmDef.centerX) <= 2.45 &&
        Math.abs(z - farmDef.centerZ) <= 1.95
      ) {
        return 0.14;
      }

      // 3. 池の石積みリム＆水面／乾いた池底
      const rPond = Math.hypot(x - pondDef.centerX, z - pondDef.centerZ);
      if (rPond <= 2.08) {
        const wLv = pondWaterLevel !== undefined ? pondWaterLevel : 0.0;
        if (wLv > 0.03) {
          return 0.08 + wLv * 0.27;
        }
        return 0.05;
      }
      if (rPond <= 2.70) {
        if (rPond <= 2.52) return 0.35;
        return Math.max(0.0, 0.35 * (1.0 - (rPond - 2.52) / 0.18));
      }

      // 4. 石畳十字プロムナード (+0.045m)
      for (let i = 0; i < pathDefs.length; i++) {
        const p = pathDefs[i];
        if (Math.abs(x - p.x) <= p.w * 0.5 && Math.abs(z - p.z) <= p.d * 0.5) {
          return 0.045;
        }
      }

      // 5. 運動場楕円トラック (+0.045m)
      const sdx = (x - sportsDef.centerX) / (3.32 * 1.05);
      const sdz = (z - sportsDef.centerZ) / (3.32 * 0.80);
      if (sdx * sdx + sdz * sdz <= 1.0) {
        return 0.045;
      }

      // 6. 海岸砂浜スロープ〜海面 (-0.09m)
      if (x < -4.55) {
        if (x >= -5.75 && Math.abs(z) <= 11.8) {
          const t = (-4.55 - x) / 1.20;
          return -(Math.max(0, Math.min(1, t)) * 0.09);
        }
        return -0.09;
      }

      // 島の外縁外は海面
      if (x > 13.6 || Math.abs(z) > 12.2) {
        return -0.09;
      }

      // 7. 通常草地上面 (0.000m)
      return 0.0;
    }

    const contactAOMat = new THREE.MeshBasicMaterial({
      map: texLib.contactAOTex,
      transparent: true,
      opacity: 0.78,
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
      const mat =
        opacityScale !== undefined && opacityScale !== 1.0
          ? contactAOMat.clone()
          : contactAOMat;
      if (opacityScale !== undefined && opacityScale !== 1.0) {
        mat.opacity = 0.78 * opacityScale;
      }
      const m = new THREE.Mesh(aoPlaneGeo, mat);
      m.userData.noShadow = true;
      m.position.set(x, y + 0.008, z);
      m.scale.set(diamX, 1, diamZ);
      m.renderOrder = 1;
      (targetParent || aoGroup).add(m);
      return m;
    }

    // -------------------------------------------------------------------------
    // 3. 中景地形：草地オーバーハングプレート＋岩盤断崖ボディ＋北側段丘＆石階段＋傾斜海底＋波打ち際泡
    // -------------------------------------------------------------------------
    const islandShape = new THREE.Shape();
    islandShape.moveTo(-4.7, -11.6);
    islandShape.quadraticCurveTo(3.5, -13.2, 12.2, -10.6);
    islandShape.quadraticCurveTo(15.2, 0.0, 12.0, 10.6);
    islandShape.quadraticCurveTo(3.5, 13.0, -4.6, 11.4);
    islandShape.quadraticCurveTo(-5.3, 0.0, -4.7, -11.6);

    // 上部の草地トッププレート（厚み 0.24m、下の岩盤断崖の上にオーバーハングして影を落とす）
    const islandGeo = normalizeBoxUVs(
      new THREE.ExtrudeGeometry(islandShape, {
        depth: 0.12,
        bevelEnabled: true,
        bevelThickness: 0.10,
        bevelSize: 0.26,
        bevelSegments: 4,
        curveSegments: 28
      }),
      0.16
    );
    islandGeo.rotateX(Math.PI * 0.5);
    const islandMesh = new THREE.Mesh(islandGeo, M.mat_meadow_ground);
    islandMesh.position.y = -0.10;
    islandMesh.castShadow = true;
    islandMesh.receiveShadow = true;
    scene.add(islandMesh);

    // 草地プレートの下に彫り込まれたゴツゴツした岩盤断崖ボディ（深さ 1.45m、mat_cliff_rock）
    const cliffShape = new THREE.Shape();
    cliffShape.moveTo(-4.52, -11.35);
    cliffShape.quadraticCurveTo(3.5, -12.92, 11.95, -10.35);
    cliffShape.quadraticCurveTo(14.88, 0.0, 11.75, 10.35);
    cliffShape.quadraticCurveTo(3.5, 12.72, -4.45, 11.15);
    cliffShape.quadraticCurveTo(-5.05, 0.0, -4.52, -11.35);

    const cliffGeo = new THREE.ExtrudeGeometry(cliffShape, {
      depth: 1.45,
      bevelEnabled: true,
      bevelThickness: 0.12,
      bevelSize: 0.14,
      bevelSegments: 3,
      curveSegments: 32
    });
    cliffGeo.rotateX(Math.PI * 0.5);
    const cliffPos = cliffGeo.attributes.position;
    for (let i = 0; i < cliffPos.count; i++) {
      const vx = cliffPos.getX(i);
      const vy = cliffPos.getY(i);
      const vz = cliffPos.getZ(i);
      if (vy < -0.05) {
        const crag =
          Math.sin(vx * 1.9 + vz * 1.7) * 0.16 +
          Math.cos(vy * 4.5 + vz * 2.6) * 0.10;
        const flare = Math.max(0, (-vy) * 0.14);
        const ang = Math.atan2(vz, vx - 3.0);
        cliffPos.setXYZ(
          i,
          vx + Math.cos(ang) * (crag + flare),
          vy,
          vz + Math.sin(ang) * (crag + flare)
        );
      }
    }
    normalizeBoxUVs(cliffGeo, 0.24);
    const cliffBodyMesh = new THREE.Mesh(cliffGeo, M.mat_cliff_rock);
    cliffBodyMesh.position.y = -0.20;
    cliffBodyMesh.castShadow = true;
    cliffBodyMesh.receiveShadow = true;
    scene.add(cliffBodyMesh);

    // 北側丘陵段丘テラス (+0.32m：西・北中央の家屋2棟と風車が載る高台)
    const terraceGroup = new THREE.Group();
    const terraceWidth = TCFG.maxX - TCFG.minX;
    const terraceDepth = TCFG.maxZ - TCFG.minZ;
    const terraceCX = (TCFG.minX + TCFG.maxX) * 0.5;
    const terraceCZ = (TCFG.minZ + TCFG.maxZ) * 0.5;

    const terraceCliffBase = new THREE.Mesh(
      new THREE.RoundedBoxGeometry(terraceWidth + 0.26, 0.44, terraceDepth + 0.26, 3, 0.12),
      M.mat_stone_rim
    );
    terraceCliffBase.position.set(terraceCX, 0.08, terraceCZ);
    terraceCliffBase.castShadow = true;
    terraceCliffBase.receiveShadow = true;
    terraceGroup.add(terraceCliffBase);

    const terraceTopGrass = new THREE.Mesh(
      new THREE.RoundedBoxGeometry(terraceWidth, 0.14, terraceDepth, 3, 0.06),
      M.mat_meadow_ground
    );
    terraceTopGrass.position.set(terraceCX, TCFG.elevationY - 0.07, terraceCZ);
    terraceTopGrass.castShadow = true;
    terraceTopGrass.receiveShadow = true;
    terraceGroup.add(terraceTopGrass);

    // 段丘南縁の石垣縁石（階段開口部の左右）
    const retainLeftW = (TCFG.stairCenterX - TCFG.stairHalfWidth) - TCFG.minX;
    const retainRightW = TCFG.maxX - (TCFG.stairCenterX + TCFG.stairHalfWidth);
    const retainLeft = new THREE.Mesh(
      new THREE.RoundedBoxGeometry(retainLeftW, 0.36, 0.28, 2, 0.06),
      M.mat_stone_rim
    );
    retainLeft.position.set(TCFG.minX + retainLeftW * 0.5, 0.17, TCFG.maxZ + 0.04);
    const retainRight = new THREE.Mesh(
      new THREE.RoundedBoxGeometry(retainRightW, 0.36, 0.28, 2, 0.06),
      M.mat_stone_rim
    );
    retainRight.position.set(TCFG.maxX - retainRightW * 0.5, 0.17, TCFG.maxZ + 0.04);
    terraceGroup.add(retainLeft, retainRight);

    // 中央通路から北側段丘へ登る3段の石階段＋段丘上アプローチ石畳
    for (let st = 0; st < 3; st++) {
      const stepH = 0.095 + st * 0.085;
      const stepZ = TCFG.stairSouthZ - 0.14 - st * 0.28;
      const stepMesh = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(TCFG.stairHalfWidth * 1.9, stepH, 0.34, 2, 0.03),
        M.mat_stone_path
      );
      stepMesh.position.set(TCFG.stairCenterX, stepH * 0.5, stepZ);
      terraceGroup.add(stepMesh);
    }
    // 階段両脇の低い石親柱
    [-TCFG.stairHalfWidth - 0.08, TCFG.stairHalfWidth + 0.08].forEach((sx) => {
      const cheekWall = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(0.22, 0.36, 0.96, 2, 0.04),
        M.mat_stone_rim
      );
      cheekWall.position.set(TCFG.stairCenterX + sx, 0.18, (TCFG.maxZ + TCFG.stairSouthZ) * 0.5);
      terraceGroup.add(cheekWall);
    });
    // 段丘上の家屋玄関前を結ぶ石畳小径
    const upperWalk = new THREE.Mesh(
      new THREE.RoundedBoxGeometry(6.4, 0.05, 1.05, 2, 0.02),
      M.mat_stone_path
    );
    upperWalk.position.set(0.85, TCFG.elevationY + 0.005, -6.92);
    terraceGroup.add(upperWalk);

    enableShadows(terraceGroup, true, true);
    scene.add(terraceGroup);
    addContactAO(TCFG.minX + retainLeftW * 0.5, 0.0, TCFG.maxZ + 0.22, retainLeftW + 0.4, 0.9, 0.72);
    addContactAO(TCFG.maxX - retainRightW * 0.5, 0.0, TCFG.maxZ + 0.22, retainRightW + 0.4, 0.9, 0.72);

    // 海岸の有機的な入江砂浜スロープ＆南北の岩岬（直線定規板の排除）
    const beachShape = new THREE.Shape();
    beachShape.moveTo(-4.1, -9.8);
    beachShape.quadraticCurveTo(-5.85, -7.2, -6.35, -3.4);
    beachShape.quadraticCurveTo(-6.95, 0.6, -6.25, 4.8);
    beachShape.quadraticCurveTo(-5.75, 8.2, -4.1, 10.2);
    beachShape.lineTo(-3.4, 9.6);
    beachShape.lineTo(-3.4, -9.2);
    beachShape.closePath();
    const beachGeo = normalizeBoxUVs(
      new THREE.ExtrudeGeometry(beachShape, {
        depth: 0.36,
        bevelEnabled: true,
        bevelThickness: 0.16,
        bevelSize: 0.45,
        bevelSegments: 5,
        curveSegments: 32
      }),
      0.24
    );
    beachGeo.rotateX(Math.PI * 0.5);
    const beachMesh = new THREE.Mesh(beachGeo, M.mat_coastal_sand);
    beachMesh.position.set(0.0, -0.20, 0.0);
    beachMesh.rotation.z = 0.06;
    beachMesh.receiveShadow = true;
    scene.add(beachMesh);

    // 砂浜南北端を抱く海食岩岬ヘッドランド
    [
      { x: -5.35, y: -0.32, z: -9.9, sx: 1.45, sy: 0.62, sz: 1.35, r: 0.5 },
      { x: -5.15, y: -0.34, z: 9.6, sx: 1.35, sy: 0.56, sz: 1.25, r: -0.7 }
    ].forEach((hl, hi) => {
      const hm = new THREE.Mesh(createCraggyRockGeometry(hi * 2.3 + 0.4), M.mat_cliff_rock);
      hm.position.set(hl.x, hl.y, hl.z);
      hm.scale.set(hl.sx, hl.sy, hl.sz);
      hm.rotation.y = hl.r;
      hm.castShadow = true;
      hm.receiveShadow = true;
      scene.add(hm);
    });

    // 島全周の浅瀬から沖合へ深く傾く傾斜海底（島東端・南東崖下まで全域カバー）
    const seaBedGeo = new THREE.PlaneGeometry(88, 84, 32, 28);
    seaBedGeo.rotateX(-Math.PI * 0.5);
    const sbPos = seaBedGeo.attributes.position;
    for (let i = 0; i < sbPos.count; i++) {
      const worldX = sbPos.getX(i) - 10.0;
      const worldZ = sbPos.getZ(i);
      const distFromIsland = Math.max(0, Math.max(-4.8 - worldX, Math.hypot((worldX - 3.5) * 0.85, worldZ) - 12.2));
      const depthT = Math.max(0, Math.min(1, distFromIsland / 22.0));
      const bedY = -0.26 - Math.pow(depthT, 0.86) * 2.35;
      sbPos.setY(i, bedY);
    }
    seaBedGeo.computeVertexNormals();
    const seaBed = new THREE.Mesh(seaBedGeo, M.mat_coastal_sand);
    seaBed.position.set(-10.0, 0.0, 0.0);
    seaBed.receiveShadow = true;
    scene.add(seaBed);

    // 島全周を包む波打つ3D海面メッシュ（南東・北東の断崖下まで隙間なく海面が広がる）
    const seaGeo = new THREE.PlaneGeometry(84, 80, 56, 56);
    seaGeo.rotateX(-Math.PI * 0.5);
    const seaBaseY = new Float32Array(seaGeo.attributes.position.count);
    for (let i = 0; i < seaBaseY.length; i++) {
      seaBaseY[i] = seaGeo.attributes.position.getY(i);
    }
    const seaMesh = new THREE.Mesh(seaGeo, M.mat_sea_water);
    seaMesh.position.set(-10.0, -0.09, 0.0);
    seaMesh.receiveShadow = true;
    scene.add(seaMesh);

    // 波打ち際フォーム（砕け波の白い泡ライン2層：波と同期して前後・明滅し板交差感を消す）
    function createShoreFoamRibbonGeo(widthX, lengthZ, segZ, ampX, freq) {
      const g = new THREE.PlaneGeometry(widthX, lengthZ, 4, segZ);
      g.rotateX(-Math.PI * 0.5);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const vx = p.getX(i);
        const vz = p.getZ(i);
        const zNorm = Math.max(-1, Math.min(1, vz / 9.8));
        // 入江砂浜の湾曲輪郭に沿う砕け波カーブ
        const coveCurve = -1.45 * (1.0 - zNorm * zNorm);
        const scalloping = Math.sin(vz * freq) * ampX + Math.cos(vz * (freq * 1.7)) * (ampX * 0.55);
        const taper = Math.max(0.08, 1.0 - Math.pow(Math.abs(zNorm), 2.6));
        p.setX(i, vx * taper + coveCurve + scalloping);
      }
      g.computeVertexNormals();
      return g;
    }

    const shoreFoamPrimary = new THREE.Mesh(
      createShoreFoamRibbonGeo(0.68, 19.8, 72, 0.18, 1.55),
      M.mat_sea_foam.clone()
    );
    shoreFoamPrimary.position.set(-5.05, -0.052, 0.2);
    shoreFoamPrimary.renderOrder = 2;
    shoreFoamPrimary.userData.noShadow = true;

    const shoreFoamSecondary = new THREE.Mesh(
      createShoreFoamRibbonGeo(0.42, 19.2, 64, 0.22, 2.2),
      M.mat_sea_foam.clone()
    );
    shoreFoamSecondary.position.set(-5.55, -0.060, 0.2);
    shoreFoamSecondary.renderOrder = 2;
    shoreFoamSecondary.userData.noShadow = true;
    scene.add(shoreFoamPrimary, shoreFoamSecondary);
    const shoreFoamBands = [shoreFoamPrimary, shoreFoamSecondary];

    // 海上の非言語吸水誘導リング3連
    const seaHintRings = [];
    const seaRingGeo = new THREE.TorusGeometry(0.95, 0.052, 16, 36);
    seaRingGeo.rotateX(Math.PI * 0.5);
    for (let i = 0; i < 3; i++) {
      const rm = new THREE.Mesh(seaRingGeo, M.mat_raindrop_3d);
      rm.position.set(-8.2 - i * 1.1, -0.03, -1.6 + i * 1.7);
      scene.add(rm);
      seaHintRings.push(rm);
    }

    // 岩礁台座付きの海岸灯台・木製桟橋・小舟
    const rockGeoA = createCraggyRockGeometry(1.1);
    const rockGeoB = createCraggyRockGeometry(3.7);

    const lighthouseGroup = new THREE.Group();
    lighthouseGroup.position.set(BAKE.SEA_CONFIG.lighthousePos.x, 0.0, BAKE.SEA_CONFIG.lighthousePos.z);
    const lhRockPlinth = new THREE.Mesh(rockGeoA, M.mat_cliff_rock);
    lhRockPlinth.position.set(0, -0.22, 0);
    lhRockPlinth.scale.set(1.15, 0.55, 1.15);
    const lhTower = new THREE.Mesh(
      createSafeLathe([[0.01, 0], [0.60, 0], [0.53, 0.4], [0.38, 2.2], [0.45, 2.35], [0.01, 2.38]], 28),
      M.mat_plaster_cream
    );
    const lhGalleryRail = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.025, 10, 28), M.mat_metal_iron);
    lhGalleryRail.rotation.x = Math.PI * 0.5;
    lhGalleryRail.position.y = 2.42;
    const lhBand = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.49, 0.52, 28), M.mat_roof_terracotta);
    lhBand.position.y = 1.25;
    const lhLantern = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.42, 24), M.mat_lantern_glass);
    lhLantern.position.y = 2.55;
    const lhCap = new THREE.Mesh(
      createSafeLathe([[0.01, 0.48], [0.44, 0.06], [0.47, 0.0], [0.01, 0.0]], 28),
      M.mat_roof_terracotta
    );
    lhCap.position.y = 2.74;
    lighthouseGroup.add(lhRockPlinth, lhTower, lhGalleryRail, lhBand, lhLantern, lhCap);
    enableShadows(lighthouseGroup, true, true);
    scene.add(lighthouseGroup);
    addContactAO(lighthouseGroup.position.x, 0.02, lighthouseGroup.position.z, 1.7, 1.7, 1.0);

    // 木製桟橋（横梁・係留ボラード付き、全支柱シャドウ有効）
    const pierGroup = new THREE.Group();
    pierGroup.position.set(BAKE.SEA_CONFIG.pierPos.x, 0.0, BAKE.SEA_CONFIG.pierPos.z);
    for (let p = 0; p < 6; p++) {
      const plank = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.42, 0.10, 1.48, 2, 0.03), M.mat_timber_warm);
      plank.position.set(-p * 0.48, 0.24, 0);
      pierGroup.add(plank);
    }
    [-0.56, 0.56].forEach((bz) => {
      const stringer = new THREE.Mesh(new THREE.RoundedBoxGeometry(2.85, 0.09, 0.10, 2, 0.02), M.mat_timber_dark);
      stringer.position.set(-1.2, 0.16, bz);
      pierGroup.add(stringer);
    });
    for (let p = 0; p < 4; p++) {
      const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.095, 0.96, 20), M.mat_timber_dark);
      postL.position.set(-p * 0.82, -0.06, -0.58);
      const postR = postL.clone();
      postR.position.z = 0.58;
      pierGroup.add(postL, postR);
    }
    enableShadows(pierGroup, true, true);
    scene.add(pierGroup);

    // 海に浮かぶ木舟（船体・竜骨縁・マスト・帆すべてシャドウ有効）
    const boatGroup = new THREE.Group();
    boatGroup.position.set(BAKE.SEA_CONFIG.boatAnchor.x, -0.04, BAKE.SEA_CONFIG.boatAnchor.z);
    const hullShape = new THREE.Shape();
    hullShape.moveTo(-0.98, 0);
    hullShape.quadraticCurveTo(0, 0.54, 1.08, 0);
    hullShape.quadraticCurveTo(0, -0.54, -0.98, 0);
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
    const boatTrim = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.45, 0.08, 0.82, 2, 0.02), M.mat_timber_dark);
    boatTrim.position.set(-0.15, 0.34, 0);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 1.50, 20), M.mat_timber_dark);
    mast.position.set(0.05, 0.90, 0);
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.78, 14), M.mat_timber_dark);
    boom.rotation.z = Math.PI * 0.5;
    boom.position.set(0.40, 0.38, 0);
    const sailShape = new THREE.Shape();
    sailShape.moveTo(0, 0);
    sailShape.quadraticCurveTo(0.72, 0.36, 0.05, 1.12);
    sailShape.lineTo(0, 0);
    const sailGeo = normalizeBoxUVs(
      new THREE.ExtrudeGeometry(sailShape, {
        depth: 0.03,
        bevelEnabled: true,
        bevelThickness: 0.01,
        bevelSize: 0.01,
        bevelSegments: 2
      }),
      1.0
    );
    const boatSail = new THREE.Mesh(sailGeo, M.mat_cloth_sail);
    boatSail.position.set(0.07, 0.38, -0.015);
    boatGroup.add(boatHull, boatTrim, mast, boom, boatSail);
    enableShadows(boatGroup, true, true);
    scene.add(boatGroup);

    // 町の十字石畳プロムナード
    pathDefs.forEach((p) => {
      const pm = new THREE.Mesh(new THREE.RoundedBoxGeometry(p.w, 0.08, p.d, 3, 0.035), M.mat_stone_path);
      pm.position.set(p.x, 0.005, p.z);
      pm.receiveShadow = true;
      scene.add(pm);
    });

    // -------------------------------------------------------------------------
    // 4. 背景レイヤー：複合造形された遠景島嶼6基＋2重外周連山＋水平線の遠景積雲7群
    // -------------------------------------------------------------------------
    const distantCrownGeo = createOrganicLumpGeometry(0.65, 16, 12, 0.14, 2.2);
    const distantCypressGeo = createSafeLathe([
      [0.02, 0.0], [0.34, 0.18], [0.28, 0.58], [0.16, 1.02], [0.02, 1.32]
    ], 14);

    BAKE.DISTANT_ISLANDS.forEach((isl, idx) => {
      const ig = new THREE.Group();
      ig.position.set(isl.x, -0.10, isl.z);
      ig.rotation.y = isl.rotY;

      // ① 砂浜の裾野リング
      const beachSkirt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.88, 1.06, 0.36, 28),
        M.mat_coastal_sand
      );
      beachSkirt.position.y = 0.06;
      beachSkirt.scale.set(isl.rx * 1.04, 1.0, isl.rz * 1.04);

      // ② ゴツゴツした岩崖段丘ボディ
      const cliffTerrace = new THREE.Mesh(idx % 2 === 0 ? rockGeoA : rockGeoB, M.mat_cliff_rock);
      cliffTerrace.position.y = isl.ry * 0.28;
      cliffTerrace.scale.set(isl.rx * 0.92, isl.ry * 0.72, isl.rz * 0.92);

      // ③ 緑の丘陵頂上部（非対称凹凸）
      const greenCap = new THREE.Mesh(
        createOrganicLumpGeometry(1.0, 24, 18, 0.12, idx * 1.7 + 0.5),
        M.mat_distant_hill
      );
      greenCap.position.set(isl.rx * 0.05, isl.ry * 0.52, -isl.rz * 0.04);
      greenCap.scale.set(isl.rx * 0.76, isl.ry * 0.62, isl.rz * 0.74);

      ig.add(beachSkirt, cliffTerrace, greenCap);

      // ④ 小さな遠景木立シルエット
      for (let t = 0; t < isl.treeCount; t++) {
        const ta = (t / isl.treeCount) * Math.PI * 2 + idx;
        const tr = 0.22 + (t % 2) * 0.20;
        const tx = Math.cos(ta) * isl.rx * tr;
        const tz = Math.sin(ta) * isl.rz * tr;
        const ty = isl.ry * (0.92 - tr * 0.45);
        const miniTree = new THREE.Mesh(
          t % 2 === 0 ? distantCypressGeo : distantCrownGeo,
          t % 2 === 0 ? M.mat_foliage_cypress : M.mat_distant_hill
        );
        miniTree.position.set(tx, ty, tz);
        miniTree.scale.setScalar(0.85 + (t % 3) * 0.22);
        ig.add(miniTree);
      }

      // ⑤ 岬のミニ灯台シルエット
      if (isl.hasBeacon) {
        const miniLH = new THREE.Group();
        miniLH.position.set(isl.rx * 0.42, isl.ry * 0.72, isl.rz * 0.18);
        const mBody = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.26, 1.35, 14), M.mat_plaster_cream);
        mBody.position.y = 0.65;
        const mTop = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.36, 14), M.mat_roof_terracotta);
        mTop.position.y = 1.48;
        miniLH.add(mBody, mTop);
        ig.add(miniLH);
      }

      enableShadows(ig, false, true);
      scene.add(ig);
    });

    // 大気遠近の2重外周連山・半島リッジ（距離 44〜78m、無地の虚空を根絶）
    // 第1稜線（距離 46〜54m、青緑の山並みと谷の起伏）
    const nearMountainGeo = createMountainRangeGeometry({
      segments: 108,
      angStart: -Math.PI * 1.20,
      angEnd: Math.PI * 0.48,
      centerX: 1.5,
      centerZ: 0.0,
      baseDist: 49.0,
      thickness: 12.5,
      phase: 0.6,
      heightFn: (ang) =>
        4.1 +
        Math.sin(ang * 3.0 + 0.5) * 1.45 +
        Math.cos(ang * 7.0 - 0.8) * 0.95 +
        Math.sin(ang * 13.0 + 1.4) * 0.45
    });
    const nearMountainMesh = new THREE.Mesh(nearMountainGeo, M.mat_distant_mountain_near);
    scene.add(nearMountainMesh);

    // 第2稜線（距離 64〜78m、第1稜線の背後に聳える蒼い遠山ピーク＋上空の青空＆遠景雲帯を残す）
    const farMountainGeo = createMountainRangeGeometry({
      segments: 120,
      angStart: -Math.PI * 1.36,
      angEnd: Math.PI * 0.66,
      centerX: 1.0,
      centerZ: 0.0,
      baseDist: 69.5,
      thickness: 17.0,
      phase: 2.1,
      heightFn: (ang) =>
        6.8 +
        Math.cos(ang * 2.5 - 0.4) * 1.95 +
        Math.sin(ang * 6.0 + 1.2) * 1.15 +
        Math.cos(ang * 11.0 - 0.7) * 0.55
    });
    const farMountainMesh = new THREE.Mesh(farMountainGeo, M.mat_distant_mountain_far);
    scene.add(farMountainMesh);

    // 水平線に浮かぶ遠景の綿雲バンド（7群、距離 70〜78m、操作対象外）
    const distantCloudPuffGeo = createOrganicLumpGeometry(1.0, 18, 14, 0.08, 1.3);
    const distantCloudActors = BAKE.DISTANT_CLOUDS.map((dc) => {
      const dg = new THREE.Group();
      const puffs = [
        { x: 0.0, y: 0.22, z: 0.0, sx: 1.15, sy: 0.78, sz: 0.72 },
        { x: -0.88, y: 0.02, z: 0.05, sx: 0.85, sy: 0.56, sz: 0.60 },
        { x: 0.92, y: 0.06, z: -0.04, sx: 0.88, sy: 0.60, sz: 0.62 },
        { x: -0.35, y: 0.52, z: -0.05, sx: 0.72, sy: 0.62, sz: 0.58 },
        { x: 0.42, y: 0.44, z: 0.04, sx: 0.66, sy: 0.55, sz: 0.55 }
      ];
      puffs.forEach((pf) => {
        const pm = new THREE.Mesh(distantCloudPuffGeo, M.mat_distant_cloud);
        pm.position.set(pf.x, pf.y, pf.z);
        pm.scale.set(pf.sx, pf.sy, pf.sz);
        pm.userData.noShadow = true;
        dg.add(pm);
      });
      dg.scale.setScalar(dc.scale);
      dg.position.set(Math.cos(dc.angle) * dc.dist, dc.y, Math.sin(dc.angle) * dc.dist);
      dg.lookAt(0, dc.y * 0.7, 0);
      scene.add(dg);
      return { def: dc, group: dg, angle: dc.angle };
    });

    // -------------------------------------------------------------------------
    // 5. 前景フレーミング要素（左手前浅瀬の海食岩礁＆水鳥・右手前の花低木）＆ 海上旋回カモメ3羽
    // -------------------------------------------------------------------------
    const foregroundGroup = new THREE.Group();
    scene.add(foregroundGroup);

    // (a) 左手前浅瀬 (x ≈ -8.9, z ≈ +10.7) の海食岩礁・泡リング・揺れる海草・白い水鳥
    const fgReefGroup = new THREE.Group();
    fgReefGroup.position.set(-9.4, -0.09, 10.4);
    const reefMain = new THREE.Mesh(rockGeoA, M.mat_cliff_rock);
    reefMain.position.set(0, 0.24, 0);
    reefMain.scale.set(1.08, 0.68, 0.92);
    const reefSub1 = new THREE.Mesh(rockGeoB, M.mat_cliff_rock);
    reefSub1.position.set(1.05, 0.12, -0.55);
    reefSub1.scale.set(0.78, 0.52, 0.72);
    const reefSub2 = new THREE.Mesh(rockGeoA, M.mat_stone_rim);
    reefSub2.position.set(-0.88, 0.08, 0.62);
    reefSub2.scale.set(0.68, 0.44, 0.64);

    const reefFoam = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.14, 8, 28), M.mat_sea_foam);
    reefFoam.rotation.x = Math.PI * 0.5;
    reefFoam.scale.set(1.15, 0.95, 0.25);
    reefFoam.position.y = 0.03;
    reefFoam.userData.noShadow = true;

    // 岩礁脇で揺れる海草ブレード
    const fgKelpBlades = [];
    const kelpGeo = createGrassTuftGeometry();
    for (let k = 0; k < 3; k++) {
      const km = new THREE.Mesh(kelpGeo, M.mat_foliage_cypress);
      km.position.set(0.75 + k * 0.34, 0.02, 0.42 - k * 0.26);
      km.scale.set(1.6, 2.2, 1.6);
      fgReefGroup.add(km);
      fgKelpBlades.push(km);
    }

    // 岩礁頂部に佇む小さな白い海鳥
    const perchedBird = new THREE.Group();
    perchedBird.position.set(-0.10, 0.68, 0.06);
    perchedBird.rotation.y = 0.65;
    const pbBody = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), M.mat_cloth_white);
    pbBody.scale.set(0.85, 0.82, 1.35);
    const pbHead = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 12), M.mat_cloth_white);
    pbHead.position.set(0, 0.12, 0.12);
    const pbBeak = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.10, 10), M.mat_cloth_gold);
    pbBeak.rotation.x = Math.PI * 0.5;
    pbBeak.position.set(0, 0.11, 0.23);
    perchedBird.add(pbBody, pbHead, pbBeak);

    fgReefGroup.add(reefMain, reefSub1, reefSub2, reefFoam, perchedBird);
    enableShadows(fgReefGroup, true, true);
    foregroundGroup.add(fgReefGroup);

    // (b) 右手前草地外縁 (x ≈ +9.7, z ≈ +10.2) の花咲く低木＆木柵コーナー＆苔岩
    const fgMeadowCorner = new THREE.Group();
    fgMeadowCorner.position.set(9.7, getSurfaceHeightAt(9.7, 10.2), 10.2);
    const bushGeo = createOrganicLumpGeometry(0.68, 20, 16, 0.14, 0.9);
    const fgBush1 = new THREE.Mesh(bushGeo, M.mat_foliage_canopy);
    fgBush1.position.set(0, 0.42, 0);
    fgBush1.scale.set(1.25, 0.85, 1.10);
    const fgBush2 = new THREE.Mesh(bushGeo, M.mat_foliage_cypress);
    fgBush2.position.set(-0.82, 0.32, 0.38);
    fgBush2.scale.set(0.92, 0.68, 0.88);
    fgMeadowCorner.add(fgBush1, fgBush2);

    // 低木を彩る小さな花粒
    const blossomMats = [M.mat_cloth_coral, M.mat_cloth_gold, M.mat_cloud_cheek];
    for (let bf = 0; bf < 9; bf++) {
      const ba = (bf / 9) * Math.PI * 2;
      const fl = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 10), blossomMats[bf % 3]);
      fl.position.set(
        Math.cos(ba) * 0.58 - (bf % 2) * 0.25,
        0.52 + (bf % 3) * 0.12,
        Math.sin(ba) * 0.50
      );
      fgMeadowCorner.add(fl);
    }
    const fgBoulder = new THREE.Mesh(rockGeoB, M.mat_stone_rim);
    fgBoulder.position.set(0.85, 0.18, -0.25);
    fgBoulder.scale.set(0.54, 0.36, 0.48);
    fgMeadowCorner.add(fgBoulder);
    enableShadows(fgMeadowCorner, true, true);
    foregroundGroup.add(fgMeadowCorner);
    addContactAO(9.7, 0.0, 10.2, 2.3, 1.9, 0.80);

    // (c) 海上空をゆったり旋回する立体カモメ 3羽（V字羽ばたき翼）
    const seagullWingGeo = new THREE.RoundedBoxGeometry(0.46, 0.025, 0.16, 2, 0.01);
    seagullWingGeo.translate(0.22, 0, 0);
    const seagullActors = BAKE.SEAGULL_ORBITS.map((sgDef) => {
      const bird = new THREE.Group();
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), M.mat_cloth_white);
      body.scale.set(0.65, 0.62, 1.75);
      const wingR = new THREE.Group();
      const wingRMesh = new THREE.Mesh(seagullWingGeo, M.mat_cloth_white);
      wingRMesh.rotation.y = -0.14;
      wingR.add(wingRMesh);

      const wingL = new THREE.Group();
      const wingLMesh = new THREE.Mesh(seagullWingGeo, M.mat_cloth_white);
      wingLMesh.scale.x = -1;
      wingLMesh.rotation.y = 0.14;
      wingL.add(wingLMesh);

      bird.add(body, wingL, wingR);
      enableShadows(bird, true, false);
      scene.add(bird);
      return { def: sgDef, group: bird, wingL: wingL, wingR: wingR };
    });

    // -------------------------------------------------------------------------
    // 6. 畑エリア（盛り土ベッド＋畝4本＋回転体野菜16株＋北段丘上の木製風車1基）
    // -------------------------------------------------------------------------
    const farmGroup = new THREE.Group();
    scene.add(farmGroup);

    const farmSoilBase = new THREE.Mesh(
      new THREE.RoundedBoxGeometry(4.9, 0.16, 3.9, 3, 0.07),
      M.mat_farm_soil
    );
    farmSoilBase.position.set(farmDef.centerX, 0.06, farmDef.centerZ);
    farmSoilBase.castShadow = true;
    farmSoilBase.receiveShadow = true;
    farmGroup.add(farmSoilBase);

    // 畑を囲む低い丸太縁木（境界の締まりと立体感）
    [
      { x: farmDef.centerX, z: farmDef.centerZ - 1.96, w: 5.0, d: 0.14 },
      { x: farmDef.centerX, z: farmDef.centerZ + 1.96, w: 5.0, d: 0.14 },
      { x: farmDef.centerX - 2.46, z: farmDef.centerZ, w: 0.14, d: 3.9 },
      { x: farmDef.centerX + 2.46, z: farmDef.centerZ, w: 0.14, d: 3.9 }
    ].forEach((b) => {
      const borderLog = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(b.w, 0.15, b.d, 2, 0.04),
        M.mat_timber_dark
      );
      borderLog.position.set(b.x, 0.075, b.z);
      borderLog.castShadow = true;
      borderLog.receiveShadow = true;
      farmGroup.add(borderLog);
    });
    addContactAO(farmDef.centerX, 0.0, farmDef.centerZ, 5.45, 4.45, 0.88);

    for (let r = 0; r < 4; r++) {
      const rz = +(farmDef.centerZ - 1.32 + r * 0.88).toFixed(3);
      const ridgeGeo = new THREE.CylinderGeometry(0.28, 0.34, 4.3, 24);
      ridgeGeo.rotateZ(Math.PI * 0.5);
      const ridge = new THREE.Mesh(ridgeGeo, M.mat_farm_soil);
      ridge.position.set(farmDef.centerX, 0.12, rz);
      ridge.scale.set(1, 0.55, 1);
      ridge.castShadow = true;
      ridge.receiveShadow = true;
      farmGroup.add(ridge);
    }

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
      root.position.set(slot.x, slot.y + 0.01, slot.z);
      root.rotation.y = slot.rotY;

      const sproutGroup = new THREE.Group();
      for (let lf = 0; lf < 3; lf++) {
        const leaf = new THREE.Mesh(sproutLeafGeo, M.mat_foliage_canopy);
        const a = (lf / 3) * Math.PI * 2;
        leaf.position.set(Math.cos(a) * 0.08, 0.06, Math.sin(a) * 0.08);
        leaf.scale.set(1.2, 0.45, 0.72);
        leaf.rotation.y = -a;
        leaf.rotation.z = 0.32;
        leaf.castShadow = true;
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

    // 北側段丘の西端に立つ木製風車（安全な稲妻ターゲット #0）
    const wmTarget = BAKE.SAFE_LIGHTNING_TARGETS[0];
    const wmBaseY = getSurfaceHeightAt(wmTarget.x, wmTarget.z);
    const windmillGroup = new THREE.Group();
    windmillGroup.position.set(wmTarget.x, wmBaseY, wmTarget.z);

    const wmStonePlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.94, 1.02, 0.26, 24), M.mat_stone_rim);
    wmStonePlinth.position.y = 0.13;
    const wmTower = new THREE.Mesh(
      createSafeLathe([[0.01, 0.2], [0.90, 0.2], [0.84, 0.55], [0.56, 3.0], [0.61, 3.16], [0.01, 3.2]], 28),
      M.mat_timber_warm
    );
    const wmRoof = new THREE.Mesh(
      createSafeLathe([[0.01, 1.06], [0.76, 0.08], [0.80, 0.0], [0.01, 0.0]], 28),
      M.mat_roof_terracotta
    );
    wmRoof.position.y = 3.12;
    const wmDoor = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.46, 0.86, 0.12, 2, 0.04), M.mat_timber_dark);
    wmDoor.position.set(0, 0.62, 0.84);

    const wmRod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.55, 20), M.mat_metal_copper);
    wmRod.position.y = 4.35;
    const wmFinial = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 20), M.mat_lantern_glass.clone());
    wmFinial.position.y = 4.62;

    const wmRotor = new THREE.Group();
    wmRotor.position.set(0, 2.75, 0.65);
    const wmHub = new THREE.Mesh(new THREE.SphereGeometry(0.20, 24, 20), M.mat_metal_copper);
    wmRotor.add(wmHub);
    for (let b = 0; b < 4; b++) {
      const arm = new THREE.Group();
      arm.rotation.z = (b * Math.PI) * 0.5;
      const spar = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.11, 1.78, 0.08, 2, 0.025), M.mat_timber_dark);
      spar.position.y = 0.92;
      const crossLattice = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.46, 1.38, 0.035, 2, 0.012), M.mat_cloth_sail);
      crossLattice.position.set(0.21, 1.02, 0.025);
      arm.add(spar, crossLattice);
      wmRotor.add(arm);
    }
    windmillGroup.add(wmStonePlinth, wmTower, wmRoof, wmDoor, wmRod, wmFinial, wmRotor);
    enableShadows(windmillGroup, true, true);
    scene.add(windmillGroup);
    addContactAO(wmTarget.x, wmBaseY, wmTarget.z, 2.35, 2.35, 1.0);

    // -------------------------------------------------------------------------
    // 7. 乾いた池エリア（石積みすり鉢＋滑らかな高反射水面＋葉脈蓮5枚＋艶肌カエル6匹）
    // -------------------------------------------------------------------------
    const pondGroup = new THREE.Group();
    scene.add(pondGroup);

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
    addContactAO(pondDef.centerX, 0.0, pondDef.centerZ, 5.85, 5.85, 0.92);

    const pondDryFloor = new THREE.Mesh(new THREE.CylinderGeometry(2.12, 2.12, 0.06, 32), M.mat_pond_dry_bed);
    pondDryFloor.position.set(pondDef.centerX, 0.02, pondDef.centerZ);
    pondDryFloor.receiveShadow = true;
    pondGroup.add(pondDryFloor);

    const pondWaterMesh = new THREE.Mesh(new THREE.CylinderGeometry(2.22, 2.05, 0.08, 36), M.mat_pond_water);
    pondWaterMesh.position.set(pondDef.centerX, 0.01, pondDef.centerZ);
    pondWaterMesh.scale.set(0.15, 1, 0.15);
    pondWaterMesh.visible = false;
    pondWaterMesh.receiveShadow = true;
    pondGroup.add(pondWaterMesh);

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
      padGroup.add(padMesh);

      if (lp.hasLotus) {
        const lotus = new THREE.Mesh(
          createSafeLathe([[0.01, 0], [0.10, 0.03], [0.15, 0.12], [0.07, 0.23], [0.01, 0.25]], 24),
          M.mat_cloud_cheek
        );
        lotus.position.set(lp.r * 0.25, 0.02, 0);
        padGroup.add(lotus);
      }
      enableShadows(padGroup, true, true);
      padGroup.scale.setScalar(0.001);
      padGroup.visible = false;
      pondGroup.add(padGroup);
      return { def: lp, group: padGroup };
    });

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
      const throat = new THREE.Mesh(frogThroatGeo, M.mat_frog_belly);
      throat.position.set(0, 0.17, 0.18);

      [-0.10, 0.10].forEach((ex) => {
        const ew = new THREE.Mesh(frogEyeWhiteGeo, M.mat_cloth_white);
        ew.position.set(ex, 0.36, 0.10);
        const ep = new THREE.Mesh(frogPupilGeo, M.mat_eye_dark);
        ep.position.set(ex, 0.37, 0.155);
        fg.add(ew, ep);
      });

      [-0.18, 0.18].forEach((lx) => {
        const leg = new THREE.Mesh(new THREE.SphereGeometry(0.10, 22, 16), M.mat_frog_green);
        leg.position.set(lx, 0.08, -0.04);
        leg.scale.set(0.8, 0.75, 1.35);
        fg.add(leg);
      });

      fg.add(body, throat);
      enableShadows(fg, true, true);
      fg.scale.setScalar(0.001);
      fg.visible = false;
      pondGroup.add(fg);
      return { def: fp, group: fg, throat: throat, returned: false, hopPhase: fp.index * 1.1 };
    });

    // -------------------------------------------------------------------------
    // 8. 干してある洗濯物エリア（物干し3基＋立体布12枚＋滴る水滴）
    // -------------------------------------------------------------------------
    const laundryGroup = new THREE.Group();
    scene.add(laundryGroup);

    const rackTransforms = BAKE.LAUNDRY_RACKS.map((rk) => {
      const baseY = getSurfaceHeightAt(rk.x, rk.z);
      const rg = new THREE.Group();
      rg.position.set(rk.x, baseY, rk.z);
      rg.rotation.y = rk.rotY;

      [-rk.spanWidth * 0.5, rk.spanWidth * 0.5].forEach((px) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.082, 1.62, 24), M.mat_timber_dark);
        post.position.set(px, 0.80, 0);
        // 支柱の控え斜材ブレース
        const brace = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.05, 0.38, 0.05, 2, 0.01), M.mat_timber_dark);
        brace.position.set(px - Math.sign(px) * 0.12, 1.34, 0);
        brace.rotation.z = Math.sign(px) * 0.68;
        const foot = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.34, 0.12, 0.50, 2, 0.03), M.mat_stone_rim);
        foot.position.set(px, 0.06, 0);
        rg.add(post, brace, foot);

        const wx = rk.x + px * Math.cos(rk.rotY);
        const wz = rk.z - px * Math.sin(rk.rotY);
        addContactAO(wx, getSurfaceHeightAt(wx, wz), wz, 0.72, 0.72, 0.82);
      });

      const barGeo = new THREE.CylinderGeometry(0.036, 0.036, rk.spanWidth + 0.38, 22);
      barGeo.rotateZ(Math.PI * 0.5);
      const bar = new THREE.Mesh(barGeo, M.mat_timber_warm);
      bar.position.y = rk.barY;
      rg.add(bar);

      enableShadows(rg, true, true);
      laundryGroup.add(rg);
      return rg;
    });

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

      const mat = M.mat_cloth_white.clone();
      const dryHex = OKLCH.toHex(gm.dryColorOKLCH.l, gm.dryColorOKLCH.c, gm.dryColorOKLCH.h);
      const wetHex = OKLCH.toHex(gm.dryColorOKLCH.l * 0.56, gm.dryColorOKLCH.c * 0.88, gm.dryColorOKLCH.h + 8);
      mat.color.setHex(dryHex);

      const geo = gm.kind === 'shirt' ? shirtGeo : gm.kind === 'dress' ? dressGeo : towelGeo;
      const clothMesh = new THREE.Mesh(geo, mat);
      clothMesh.position.z = -0.016;
      clothMesh.castShadow = true;
      clothMesh.receiveShadow = true;

      [-0.11, 0.11].forEach((cx) => {
        const pin = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.035, 0.085, 0.05, 2, 0.01), M.mat_cloth_coral);
        pin.position.set(cx, 0.02, 0);
        pin.castShadow = true;
        pivot.add(pin);
      });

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
    // 9. 運動会の広場（トラック・玉入れ2基・支柱＆カテナリー麻縄付き万国旗16枚・接地影分離走者6体）
    // -------------------------------------------------------------------------
    const sportsGroup = new THREE.Group();
    scene.add(sportsGroup);

    const trackDisk = new THREE.Mesh(new THREE.CylinderGeometry(3.25, 3.35, 0.07, 40), M.mat_sports_track);
    trackDisk.position.set(sportsDef.centerX, 0.01, sportsDef.centerZ);
    trackDisk.scale.set(1.05, 1, 0.80);
    trackDisk.receiveShadow = true;
    sportsGroup.add(trackDisk);

    // トラック内側の芝インフィールド（単調な茶色円盤感を消し本物の運動場トラックに）
    const trackInfield = new THREE.Mesh(new THREE.CylinderGeometry(1.62, 1.66, 0.076, 36), M.mat_meadow_ground);
    trackInfield.position.set(sportsDef.centerX, 0.012, sportsDef.centerZ);
    trackInfield.scale.set(1.0, 1, 0.74);
    trackInfield.receiveShadow = true;
    sportsGroup.add(trackInfield);

    const whiteLine = new THREE.Mesh(new THREE.TorusGeometry(2.25, 0.042, 14, 48), M.mat_cloth_white);
    whiteLine.rotation.x = Math.PI * 0.5;
    whiteLine.position.set(sportsDef.centerX, 0.048, sportsDef.centerZ);
    whiteLine.scale.set(1.0, 0.74, 1.0);
    whiteLine.receiveShadow = true;
    sportsGroup.add(whiteLine);

    // 玉入れカゴポール 2基（実地表 +0.045m に接地影を配置）
    const basketGeo = createSafeLathe([
      [0.04, 0.0], [0.24, 0.08], [0.34, 0.36], [0.36, 0.42], [0.31, 0.42], [0.20, 0.12], [0.04, 0.04]
    ], 26);
    const poleCoords = [
      { x: sportsDef.centerX - 0.95, z: sportsDef.centerZ, mat: M.mat_cloth_coral },
      { x: sportsDef.centerX + 0.95, z: sportsDef.centerZ, mat: M.mat_cloth_white }
    ];
    poleCoords.forEach((pc) => {
      const pBaseY = getSurfaceHeightAt(pc.x, pc.z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 2.25, 22), M.mat_timber_warm);
      pole.position.set(pc.x, pBaseY + 1.10, pc.z);
      pole.castShadow = true;
      pole.receiveShadow = true;
      const basket = new THREE.Mesh(basketGeo, pc.mat);
      basket.position.set(pc.x, pBaseY + 2.06, pc.z);
      basket.castShadow = true;
      basket.receiveShadow = true;
      sportsGroup.add(pole, basket);
      addContactAO(pc.x, pBaseY, pc.z, 0.88, 0.88, 0.88);
    });

    // 万国旗の左右木製支持ポール2本（高さ 2.48m）＋ カテナリー麻縄 TubeGeometry ＋ 三角旗16枚
    const buntingLeftX = sportsDef.centerX - 2.86;
    const buntingRightX = sportsDef.centerX + 2.86;
    const buntingPoleZ = sportsDef.centerZ - 1.62;
    [buntingLeftX, buntingRightX].forEach((bx) => {
      const by = getSurfaceHeightAt(bx, buntingPoleZ);
      const bPole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 2.48, 20), M.mat_timber_dark);
      bPole.position.set(bx, by + 1.24, buntingPoleZ);
      bPole.castShadow = true;
      bPole.receiveShadow = true;
      const bFinial = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), M.mat_metal_copper);
      bFinial.position.set(bx, by + 2.50, buntingPoleZ);
      bFinial.castShadow = true;
      sportsGroup.add(bPole, bFinial);
      addContactAO(bx, by, buntingPoleZ, 0.72, 0.72, 0.85);
    });

    const ropeControlPts = [];
    for (let rp = 0; rp <= 8; rp++) {
      const t = rp / 8;
      const rx = buntingLeftX + t * (buntingRightX - buntingLeftX);
      const sag = Math.sin(t * Math.PI);
      const rz = buntingPoleZ + sag * 0.42;
      const ry = 2.44 - sag * 0.36;
      ropeControlPts.push(new THREE.Vector3(rx, ry, rz));
    }
    const buntingCurve = new THREE.CatmullRomCurve3(ropeControlPts);
    const buntingRopeGeo = new THREE.TubeGeometry(buntingCurve, 36, 0.017, 8, false);
    const buntingRope = new THREE.Mesh(buntingRopeGeo, M.mat_timber_warm);
    buntingRope.castShadow = true;
    sportsGroup.add(buntingRope);

    const flagShape = new THREE.Shape();
    flagShape.moveTo(-0.14, 0);
    flagShape.lineTo(0.14, 0);
    flagShape.lineTo(0, -0.28);
    flagShape.closePath();
    const flagGeo = normalizeBoxUVs(
      new THREE.ExtrudeGeometry(flagShape, {
        depth: 0.018,
        bevelEnabled: true,
        bevelThickness: 0.006,
        bevelSize: 0.006,
        bevelSegments: 2
      }),
      2.0
    );
    const flagMats = [M.mat_cloth_coral, M.mat_cloth_gold, M.mat_cloth_sky, M.mat_cloth_white];
    const buntingFlags = [];
    for (let f = 0; f < 16; f++) {
      const u = (f + 0.5) / 16;
      const pt = buntingCurve.getPointAt(u);
      const tan = buntingCurve.getTangentAt(u);
      const fm = new THREE.Mesh(flagGeo, flagMats[f % flagMats.length]);
      fm.position.set(pt.x, pt.y - 0.01, pt.z - 0.009);
      fm.rotation.z = Math.atan2(tan.y, tan.x);
      fm.castShadow = true;
      fm.receiveShadow = true;
      sportsGroup.add(fm);
      buntingFlags.push(fm);
    }

    // チビ住民キャラクター生成（全パーツ castShadow / receiveShadow 有効）
    function createChibiPerson(shirtMat, hatMat) {
      const g = new THREE.Group();
      const torso = new THREE.Mesh(
        createSafeLathe([[0.01, 0], [0.20, 0.02], [0.22, 0.24], [0.15, 0.46], [0.01, 0.48]], 24),
        shirtMat
      );
      torso.position.y = 0.14;

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.185, 26, 20), M.mat_resident_skin);
      head.position.y = 0.76;

      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(0.194, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.52),
        hatMat
      );
      cap.position.y = 0.78;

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

      const steam = new THREE.Mesh(new THREE.SphereGeometry(0.09, 18, 14), M.mat_cloth_white);
      steam.position.set(0, 1.08, 0);
      steam.visible = false;

      g.add(torso, head, cap, armL, armR, steam);
      enableShadows(g, true, true);
      return { group: g, armL: armL, armR: armR, head: head, steam: steam };
    }

    // 運動会走者の接地影は actor.group から切り離して sportsGroup 直下に配置（ジャンプ時の影浮きバグ根治）
    const sportsActors = BAKE.SPORTS_RUNNERS.map((sr, idx) => {
      const isRed = idx % 2 === 0;
      const actor = createChibiPerson(
        isRed ? M.mat_cloth_coral : M.mat_cloth_sky,
        isRed ? M.mat_cloth_coral : M.mat_cloth_white
      );
      const ao = addContactAO(sportsDef.centerX, 0.045, sportsDef.centerZ, 0.64, 0.64, 1.0, sportsGroup);
      // 個別に不透明度をバウンス連動するためマテリアルを個別クローン
      ao.material = contactAOMat.clone();
      sportsGroup.add(actor.group);
      return {
        def: sr,
        actor: actor,
        ao: ao,
        angle: sr.baseAngle
      };
    });

    // -------------------------------------------------------------------------
    // 10. 家屋4棟の建築ディテール（軒・垂木・破風・棟瓦・隅石・玄関庇）＆ 4棟別シルエット差別化
    // -------------------------------------------------------------------------
    const housesGroup = new THREE.Group();
    scene.add(housesGroup);

    function getRoofMaterial(style) {
      if (style === 'cobalt') return M.mat_roof_cobalt;
      if (style === 'moss_slate') return M.mat_roof_moss;
      if (style === 'ochre_tile') return M.mat_roof_ochre;
      return M.mat_roof_terracotta;
    }

    const barrelGeo = createSafeLathe([
      [0.01, 0.0], [0.22, 0.0], [0.27, 0.24], [0.27, 0.42], [0.22, 0.64], [0.01, 0.64]
    ], 22);
    const basketPropGeo = createSafeLathe([
      [0.01, 0.0], [0.20, 0.0], [0.28, 0.34], [0.25, 0.35], [0.18, 0.05], [0.01, 0.05]
    ], 22);
    const flowerPotGeo = createSafeLathe([
      [0.01, 0.0], [0.13, 0.0], [0.19, 0.26], [0.21, 0.30], [0.16, 0.30], [0.01, 0.22]
    ], 18);

    const houseGroups = BAKE.HOUSES.map((hd) => {
      const hBaseY = getSurfaceHeightAt(hd.x, hd.z);
      const hg = new THREE.Group();
      hg.position.set(hd.x, hBaseY, hd.z);
      hg.rotation.y = hd.rotY;

      const wallMat = hd.wallTint === 'ochre_cream' ? M.mat_plaster_ochre : M.mat_plaster_cream;
      const roofMat = getRoofMaterial(hd.roofStyle);

      // 外壁メインボディ
      const body = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(hd.width, hd.height, hd.depth, 3, 0.10),
        wallMat
      );
      body.position.y = hd.height * 0.5;
      hg.add(body);

      // 石積み基礎台座（plinth）
      const plinth = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(hd.width + 0.20, 0.30, hd.depth + 0.20, 2, 0.05),
        M.mat_stone_rim
      );
      plinth.position.y = 0.15;
      hg.add(plinth);

      // ① 四隅の石積みコーナー隅石（クオイン：交互に長短の石ブロックを積む）
      const qCorners = [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1]
      ];
      qCorners.forEach(([sx, sz]) => {
        for (let q = 0; q < 5; q++) {
          const longX = q % 2 === 0;
          const qw = longX ? 0.30 : 0.20;
          const qd = longX ? 0.20 : 0.30;
          const quoin = new THREE.Mesh(
            new THREE.RoundedBoxGeometry(qw, 0.30, qd, 2, 0.025),
            M.mat_stone_rim
          );
          quoin.position.set(
            sx * (hd.width * 0.5 - qw * 0.42),
            0.46 + q * 0.38,
            sz * (hd.depth * 0.5 - qd * 0.42)
          );
          hg.add(quoin);
        }
      });

      // ② 深い軒の出（オーバーハング 0.28m）を持つ釉薬瓦切妻屋根
      const overhangX = 0.34;
      const overhangZ = 0.28;
      const rw = hd.width * 0.5 + overhangX;
      const rh = 1.34;
      const roofLenZ = hd.depth + overhangZ * 2;
      const roofShape = new THREE.Shape();
      roofShape.moveTo(-rw, 0);
      roofShape.lineTo(0, rh);
      roofShape.lineTo(rw, 0);
      roofShape.lineTo(-rw, 0);
      const roofGeo = normalizeBoxUVs(
        new THREE.ExtrudeGeometry(roofShape, {
          depth: roofLenZ,
          bevelEnabled: true,
          bevelThickness: 0.07,
          bevelSize: 0.07,
          bevelSegments: 3
        }),
        0.55
      );
      const roofBaseY = hd.height - 0.06;
      const roof = new THREE.Mesh(roofGeo, roofMat);
      roof.position.set(0, roofBaseY, -roofLenZ * 0.5);
      hg.add(roof);

      // ③ 屋根頂部の棟瓦（リッジキャップ円柱）＋ 前後両端の鬼瓦キャップ
      const ridgeCapGeo = new THREE.CylinderGeometry(0.11, 0.11, roofLenZ + 0.18, 18);
      ridgeCapGeo.rotateX(Math.PI * 0.5);
      const ridgeCap = new THREE.Mesh(ridgeCapGeo, roofMat);
      ridgeCap.position.set(0, roofBaseY + rh + 0.05, 0);
      hg.add(ridgeCap);

      [-1, 1].forEach((endDir) => {
        const endZ = endDir * (roofLenZ * 0.5 + 0.08);
        const oniCap = new THREE.Mesh(
          new THREE.CylinderGeometry(0.16, 0.14, 0.10, 16),
          M.mat_stone_rim
        );
        oniCap.rotation.x = Math.PI * 0.5;
        oniCap.position.set(0, roofBaseY + rh + 0.08, endZ);
        hg.add(oniCap);

        // ④ 前後妻側の濃茶木・破風板（バージボード左右）＋ 妻飾り横梁
        const slopeLen = Math.hypot(rw + 0.08, rh + 0.06);
        const slopeAng = Math.atan2(rh, rw);
        [-1, 1].forEach((sideSign) => {
          const barge = new THREE.Mesh(
            new THREE.RoundedBoxGeometry(slopeLen, 0.13, 0.09, 2, 0.02),
            M.mat_timber_dark
          );
          barge.position.set(
            sideSign * rw * 0.5,
            roofBaseY + rh * 0.5 - 0.02,
            endDir * (roofLenZ * 0.5 + 0.04)
          );
          barge.rotation.z = -sideSign * slopeAng;
          hg.add(barge);
        });

        const collarTie = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(rw * 0.92, 0.10, 0.08, 2, 0.02),
          M.mat_timber_dark
        );
        collarTie.position.set(0, roofBaseY + rh * 0.46, endDir * (roofLenZ * 0.5 + 0.03));
        hg.add(collarTie);
      });

      // ⑤ 軒裏の濃い影を引き締める垂木（ラフター左右各5本）
      for (let rf = 0; rf < 5; rf++) {
        const rz = -hd.depth * 0.42 + (rf / 4) * (hd.depth * 0.84);
        [-1, 1].forEach((sideSign) => {
          const rafter = new THREE.Mesh(
            new THREE.RoundedBoxGeometry(0.42, 0.08, 0.08, 2, 0.015),
            M.mat_timber_dark
          );
          rafter.position.set(sideSign * (hd.width * 0.5 + 0.14), roofBaseY - 0.04, rz);
          rafter.rotation.z = -sideSign * 0.45;
          hg.add(rafter);
        });
      }

      // ⑥ 正面玄関ドア ＋ 玄関小庇（キャノピー＆腕木2本）＋ 石の2段踏み段
      const frontZ = hd.depth * 0.5;
      const doorFrame = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(0.72, 1.18, 0.12, 2, 0.03),
        M.mat_stone_rim
      );
      doorFrame.position.set(0, 0.72, frontZ + 0.02);
      const door = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(0.56, 1.08, 0.12, 2, 0.04),
        M.mat_timber_dark
      );
      door.position.set(0, 0.68, frontZ + 0.04);
      const doorKnob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 10), M.mat_metal_copper);
      doorKnob.position.set(0.18, 0.66, frontZ + 0.11);

      const porchCanopy = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(1.06, 0.10, 0.54, 2, 0.03),
        roofMat
      );
      porchCanopy.position.set(0, 1.40, frontZ + 0.24);
      porchCanopy.rotation.x = 0.22;
      [-0.40, 0.40].forEach((bx) => {
        const bracket = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(0.07, 0.34, 0.34, 2, 0.015),
          M.mat_timber_dark
        );
        bracket.position.set(bx, 1.24, frontZ + 0.14);
        bracket.rotation.x = 0.45;
        hg.add(bracket);
      });

      const step1 = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(0.96, 0.14, 0.46, 2, 0.03),
        M.mat_stone_path
      );
      step1.position.set(0, 0.07, frontZ + 0.28);
      const step2 = new THREE.Mesh(
        new THREE.RoundedBoxGeometry(0.80, 0.14, 0.30, 2, 0.03),
        M.mat_stone_path
      );
      step2.position.set(0, 0.17, frontZ + 0.18);

      hg.add(doorFrame, door, doorKnob, porchCanopy, step1, step2);

      // ⑦ 4棟それぞれの固有建築シルエット＆生活プロップ（クローン並び完全解消）
      if (hd.variant === 'barn_wing') {
        // 西・畑裏の家：左脇に片流れ屋根の木造納屋ウィング＋木樽2個＋干し草ロール
        const wingW = 1.38;
        const wingH = 1.66;
        const wingD = 2.15;
        const wingX = -(hd.width * 0.5 + wingW * 0.5 - 0.08);
        const barnBody = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(wingW, wingH, wingD, 2, 0.06),
          M.mat_timber_warm
        );
        barnBody.position.set(wingX, wingH * 0.5 + 0.10, -0.10);
        const barnRoof = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(wingW + 0.32, 0.11, wingD + 0.36, 2, 0.03),
          roofMat
        );
        barnRoof.position.set(wingX - 0.05, wingH + 0.22, -0.10);
        barnRoof.rotation.z = 0.26;
        hg.add(barnBody, barnRoof);

        // 軒下の木樽2個と黄金干し草ロール
        [0.0, 0.56].forEach((bz, bi) => {
          const barrel = new THREE.Mesh(barrelGeo, M.mat_timber_dark);
          barrel.position.set(wingX - 0.12 + bi * 0.44, 0.02, wingD * 0.5 + 0.22 - bz * 0.3);
          hg.add(barrel);
        });
        const hayRoll = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.30, 0.52, 20), M.mat_cloth_gold);
        hayRoll.rotation.z = Math.PI * 0.5;
        hayRoll.position.set(wingX - 0.45, 0.30, 0.65);
        hg.add(hayRoll);

        const chimney = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.42, 0.88, 0.42, 2, 0.05), M.mat_stone_path);
        chimney.position.set(hd.width * 0.26, hd.height + 0.68, -0.38);
        hg.add(chimney);
      } else if (hd.variant === 'dormer_chimney') {
        // 北中央の家：屋根正面の三角屋根ドーマー小窓 ＋ 背の高い段付き石積み暖炉煙突 ＋ 玄関花鉢2個
        const dormerBox = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(0.92, 0.72, 0.95, 2, 0.04),
          wallMat
        );
        dormerBox.position.set(0, roofBaseY + 0.56, 0.52);
        const dShape = new THREE.Shape();
        dShape.moveTo(-0.58, 0);
        dShape.lineTo(0, 0.44);
        dShape.lineTo(0.58, 0);
        dShape.closePath();
        const dormerRoof = new THREE.Mesh(
          normalizeBoxUVs(
            new THREE.ExtrudeGeometry(dShape, { depth: 1.12, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2 }),
            1.0
          ),
          roofMat
        );
        dormerRoof.position.set(0, roofBaseY + 0.88, 0.02);
        const dormerWinFrame = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(0.48, 0.44, 0.08, 2, 0.02),
          M.mat_timber_dark
        );
        dormerWinFrame.position.set(0, roofBaseY + 0.58, 1.00);
        const dormerGlass = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(0.34, 0.32, 0.06, 2, 0.01),
          M.mat_lantern_glass
        );
        dormerGlass.position.set(0, roofBaseY + 0.58, 1.03);
        hg.add(dormerBox, dormerRoof, dormerWinFrame, dormerGlass);

        // 右妻壁外付けの背の高い石積み暖炉煙突
        const tallChimBase = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(0.58, hd.height + 0.4, 0.78, 2, 0.05),
          M.mat_stone_rim
        );
        tallChimBase.position.set(hd.width * 0.5 + 0.22, (hd.height + 0.4) * 0.5, -0.15);
        const tallChimFlue = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(0.44, 1.55, 0.48, 2, 0.04),
          M.mat_stone_path
        );
        tallChimFlue.position.set(hd.width * 0.5 + 0.18, hd.height + 1.05, -0.15);
        const chimPot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.32, 16), M.mat_roof_terracotta);
        chimPot.position.set(hd.width * 0.5 + 0.18, hd.height + 1.92, -0.15);
        hg.add(tallChimBase, tallChimFlue, chimPot);

        // 玄関脇の花鉢2個
        [-0.64, 0.64].forEach((px, pi) => {
          const pot = new THREE.Mesh(flowerPotGeo, M.mat_roof_terracotta);
          pot.position.set(px, 0.02, frontZ + 0.34);
          const bloom = new THREE.Mesh(
            new THREE.SphereGeometry(0.16, 14, 12),
            pi === 0 ? M.mat_cloth_coral : M.mat_cloth_gold
          );
          bloom.position.set(px, 0.36, frontZ + 0.34);
          hg.add(pot, bloom);
        });
      } else if (hd.variant === 'pergola_laundry') {
        // 東・洗濯場脇の家：側面サンシェードパーゴラ庇 ＋ 編み柳の洗濯カゴ2個
        const pergX = -(hd.width * 0.5 + 0.68);
        const pergBeam = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(1.36, 0.09, 2.15, 2, 0.02),
          M.mat_timber_dark
        );
        pergBeam.position.set(pergX, 1.78, 0.05);
        pergBeam.rotation.z = 0.12;
        const pergShade = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(1.24, 0.04, 1.92, 2, 0.015),
          M.mat_cloth_sail
        );
        pergShade.position.set(pergX, 1.84, 0.05);
        pergShade.rotation.z = 0.12;
        hg.add(pergBeam, pergShade);

        [-0.86, 0.86].forEach((pz) => {
          const pPost = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.75, 18), M.mat_timber_dark);
          pPost.position.set(pergX - 0.52, 0.86, 0.05 + pz);
          hg.add(pPost);
        });

        // 編み柳の洗濯カゴ2個（畳んだ布入り）
        [-0.36, 0.34].forEach((bz, bi) => {
          const basket = new THREE.Mesh(basketPropGeo, M.mat_timber_warm);
          basket.position.set(pergX - 0.18 + bi * 0.18, 0.02, bz);
          const foldedCloth = new THREE.Mesh(
            new THREE.SphereGeometry(0.20, 16, 12),
            bi === 0 ? M.mat_cloth_white : M.mat_cloth_sky
          );
          foldedCloth.scale.set(1.0, 0.55, 0.9);
          foldedCloth.position.set(pergX - 0.18 + bi * 0.18, 0.32, bz);
          hg.add(basket, foldedCloth);
        });

        const chimney = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.40, 0.92, 0.40, 2, 0.05), M.mat_stone_path);
        chimney.position.set(hd.width * 0.25, hd.height + 0.70, -0.35);
        hg.add(chimney);
      } else {
        // 南東・運動場脇の家：屋根中央の八角風見鶏小塔（キューポラ）＋ 玄関脇の木製観戦ベンチ
        const cupolaBase = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.48, 0.52, 8), wallMat);
        cupolaBase.position.set(0, roofBaseY + rh + 0.14, 0.0);
        const cupolaLouver = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.34, 8), M.mat_timber_dark);
        cupolaLouver.position.set(0, roofBaseY + rh + 0.48, 0.0);
        const cupolaCap = new THREE.Mesh(new THREE.ConeGeometry(0.54, 0.56, 8), roofMat);
        cupolaCap.position.set(0, roofBaseY + rh + 0.90, 0.0);
        const vaneMast = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.48, 12), M.mat_metal_copper);
        vaneMast.position.set(0, roofBaseY + rh + 1.32, 0.0);
        const vaneArrow = new THREE.Mesh(
          new THREE.RoundedBoxGeometry(0.48, 0.09, 0.03, 2, 0.01),
          M.mat_metal_copper
        );
        vaneArrow.position.set(0, roofBaseY + rh + 1.48, 0.0);
        vaneArrow.rotation.y = 0.4;
        hg.add(cupolaBase, cupolaLouver, cupolaCap, vaneMast, vaneArrow);

        // 木製観戦ベンチ
        const bench = new THREE.Group();
        bench.position.set(1.08, 0.0, frontZ + 0.42);
        const seat = new THREE.Mesh(new THREE.RoundedBoxGeometry(1.12, 0.07, 0.38, 2, 0.02), M.mat_timber_warm);
        seat.position.y = 0.34;
        const back = new THREE.Mesh(new THREE.RoundedBoxGeometry(1.12, 0.32, 0.06, 2, 0.02), M.mat_timber_warm);
        back.position.set(0, 0.54, -0.16);
        back.rotation.x = -0.14;
        [-0.44, 0.44].forEach((lx) => {
          const leg = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.08, 0.34, 0.34, 2, 0.015), M.mat_timber_dark);
          leg.position.set(lx, 0.17, 0);
          bench.add(leg);
        });
        bench.add(seat, back);
        hg.add(bench);
      }

      enableShadows(hg, true, true);
      housesGroup.add(hg);
      addContactAO(hd.x, hBaseY, hd.z, hd.width + 1.35, hd.depth + 1.35, 1.0);
      return hg;
    });

    // 全8窓と立体住民の顔（木枠・雨戸・窓台すべてシャドウ有効）
    const windowActors = BAKE.RESIDENT_WINDOWS.map((wd) => {
      const parentHouse = houseGroups[wd.houseIndex];
      const wg = new THREE.Group();
      wg.position.set(wd.localX, wd.localY, wd.localZ);

      const frame = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.92, 0.96, 0.14, 2, 0.04), M.mat_timber_dark);
      const interior = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.74, 0.78, 0.10, 2, 0.02), M.mat_eye_dark);
      interior.position.z = 0.03;

      [-0.56, 0.56].forEach((sx) => {
        const shutter = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.24, 0.86, 0.06, 2, 0.02), M.mat_timber_warm);
        shutter.position.set(sx, 0, 0.06);
        shutter.rotation.y = sx < 0 ? -0.28 : 0.28;
        wg.add(shutter);
      });

      const sill = new THREE.Mesh(new THREE.RoundedBoxGeometry(0.98, 0.14, 0.26, 2, 0.03), M.mat_timber_warm);
      sill.position.set(0, -0.50, 0.11);
      const sillFlowers = new THREE.Group();
      sillFlowers.position.set(0, -0.39, 0.14);
      for (let sf = -1; sf <= 1; sf++) {
        const fl = new THREE.Mesh(
          new THREE.SphereGeometry(0.085, 18, 14),
          sf === 0 ? M.mat_cloth_gold : M.mat_cloud_cheek
        );
        fl.position.x = sf * 0.24;
        sillFlowers.add(fl);
      }
      sillFlowers.scale.setScalar(0.001);

      const resident = new THREE.Group();
      resident.position.set(0, -0.14, 0.14);

      const shirtMat = M.mat_cloth_sky.clone();
      shirtMat.color.setHex(OKLCH.toHex(0.62, 0.16, wd.shirtHue));
      const shoulders = new THREE.Mesh(new THREE.SphereGeometry(0.22, 24, 18), shirtMat);
      shoulders.position.set(0, -0.12, 0);
      shoulders.scale.set(1.15, 0.78, 0.85);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 28, 22), M.mat_resident_skin);
      head.position.set(0, 0.16, 0.03);

      const cheekL = new THREE.Mesh(new THREE.SphereGeometry(0.062, 18, 14), M.mat_cloud_cheek);
      cheekL.position.set(-0.14, 0.12, 0.18);
      const cheekR = cheekL.clone();
      cheekR.position.x = 0.14;

      const neutralEyes = new THREE.Group();
      [-0.08, 0.08].forEach((ex) => {
        const e = new THREE.Mesh(new THREE.SphereGeometry(0.032, 16, 14), M.mat_eye_dark);
        e.position.set(ex, 0.18, 0.22);
        neutralEyes.add(e);
      });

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

      const handL = new THREE.Mesh(new THREE.SphereGeometry(0.058, 18, 14), M.mat_resident_skin);
      handL.position.set(-0.24, 0.02, 0.15);
      const handR = handL.clone();
      handR.position.x = 0.24;

      resident.add(shoulders, head, cheekL, cheekR, neutralEyes, happyFace, angryFace, handL, handR);
      wg.add(frame, interior, sill, sillFlowers, resident);
      enableShadows(wg, true, true);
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
    // 11. 街灯4基＋お祭り櫓ポール2基（安全な稲妻ターゲット #1〜#6、実地表接地）
    // -------------------------------------------------------------------------
    const safeTargetActors = [];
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
      const baseY = getSurfaceHeightAt(st.x, st.z);
      const sg = new THREE.Group();
      sg.position.set(st.x, baseY, st.z);

      const isPole = st.kind === 'festival_pole';
      const postH = st.topY - baseY - 0.35;
      const baseCollar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.18, 0.18, 20),
        isPole ? M.mat_stone_rim : M.mat_metal_iron
      );
      baseCollar.position.y = 0.09;

      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.09, postH, 24),
        isPole ? M.mat_timber_dark : M.mat_metal_iron
      );
      post.position.y = postH * 0.5;

      const glowMat = (isPole ? M.mat_festival_lantern : M.mat_lantern_glass).clone();
      glowMat.emissiveIntensity = 0.26;
      const bulb = new THREE.Mesh(
        createSafeLathe([[0.01, 0], [0.16, 0.06], [0.19, 0.22], [0.12, 0.36], [0.01, 0.38]], 24),
        glowMat
      );
      bulb.position.y = postH;

      const cap = new THREE.Mesh(lampShadeGeo, isPole ? M.mat_metal_copper : M.mat_metal_iron);
      cap.position.y = postH + 0.16;
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.03, 0.28, 16), M.mat_metal_copper);
      tip.position.y = postH + 0.54;

      sg.add(baseCollar, post, bulb, cap, tip);
      enableShadows(sg, true, true);
      scene.add(sg);
      addContactAO(st.x, baseY, st.z, 0.88, 0.88, 0.90);

      safeTargetActors.push({
        def: st,
        group: sg,
        glowMat: glowMat,
        energizedTimer: 0,
        rotor: null
      });
    }

    // -------------------------------------------------------------------------
    // 12. 有機形状水たまり10個 ＋ 雨粒着水リング波紋 ＋ 7色虹 ＋ 提灯コード付きお祭り広場 ＋ 巨大扇風機
    // -------------------------------------------------------------------------
    const puddleGeos = [
      createOrganicPuddleGeometry(0),
      createOrganicPuddleGeometry(1),
      createOrganicPuddleGeometry(2)
    ];

    const puddleActors = BAKE.PUDDLE_SLOTS.map((ps, idx) => {
      const baseY = getSurfaceHeightAt(ps.x, ps.z);
      const mesh = new THREE.Mesh(puddleGeos[idx % 3], M.mat_puddle_water);
      mesh.position.set(ps.x, baseY + 0.016, ps.z);
      mesh.rotation.y = ps.rotY;
      mesh.scale.set(0.001, 1, 0.001);
      mesh.receiveShadow = true;
      mesh.visible = false;
      scene.add(mesh);
      return { def: ps, mesh: mesh, baseY: baseY, wetness: 0 };
    });

    // 降雨中に池や水たまりの水面に広がって消える雨粒着水リング波紋 8個
    const splashRippleGeo = new THREE.TorusGeometry(0.32, 0.014, 8, 28);
    splashRippleGeo.rotateX(Math.PI * 0.5);
    const splashRippleBaseMat = new THREE.MeshBasicMaterial({
      color: OKLCH.toHex(0.90, 0.04, 224),
      transparent: true,
      opacity: 0.0,
      depthWrite: false
    });
    const splashRipples = [];
    for (let sr = 0; sr < 8; sr++) {
      const rm = new THREE.Mesh(splashRippleGeo, splashRippleBaseMat.clone());
      rm.visible = false;
      rm.userData.noShadow = true;
      rm.renderOrder = 3;
      scene.add(rm);
      splashRipples.push({ mesh: rm, phase: sr / 8, x: 0, y: 0.1, z: 0 });
    }

    // 立体7色虹アーチ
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

    // 第4段階A：歓迎のお祭りグループ（和紙提灯の口輪キャップ＆カテナリー吊り黒コード付き）
    const festivalGroup = new THREE.Group();
    const festCfg = BAKE.CLIMAX_CONFIG.festivalPlaza;
    const lanternBodyGeo = createSafeLathe([
      [0.04, 0.02], [0.16, 0.06], [0.20, 0.18], [0.16, 0.30], [0.04, 0.34]
    ], 24);
    const lanternRimGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.035, 18);

    function createWashiChochin(hangerLen) {
      const lg = new THREE.Group();
      const body = new THREE.Mesh(lanternBodyGeo, M.mat_festival_lantern);
      const botRim = new THREE.Mesh(lanternRimGeo, M.mat_metal_iron);
      botRim.position.y = 0.018;
      const topRim = new THREE.Mesh(lanternRimGeo, M.mat_metal_iron);
      topRim.position.y = 0.345;
      lg.add(body, botRim, topRim);
      if (hangerLen && hangerLen > 0) {
        const cord = new THREE.Mesh(
          new THREE.CylinderGeometry(0.010, 0.010, hangerLen, 8),
          M.mat_metal_iron
        );
        cord.position.y = 0.35 + hangerLen * 0.5;
        lg.add(cord);
      }
      enableShadows(lg, true, true);
      return lg;
    }

    festCfg.stalls.forEach((st, sIdx) => {
      const stBaseY = getSurfaceHeightAt(st.x, st.z);
      const stall = new THREE.Group();
      stall.position.set(st.x, stBaseY, st.z);
      stall.rotation.y = st.rotY;

      const counter = new THREE.Mesh(new THREE.RoundedBoxGeometry(1.55, 0.78, 0.92, 3, 0.06), M.mat_timber_warm);
      counter.position.y = 0.39;

      const awningMat = sIdx === 0 ? M.mat_cloth_coral : sIdx === 1 ? M.mat_cloth_sky : M.mat_cloth_gold;
      const roof = new THREE.Mesh(new THREE.RoundedBoxGeometry(1.78, 0.16, 1.18, 3, 0.05), awningMat);
      roof.position.y = 1.62;
      roof.rotation.x = 0.12;

      [-0.68, 0.68].forEach((px) => {
        [-0.36, 0.36].forEach((pz) => {
          const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 1.6, 18), M.mat_timber_dark);
          p.position.set(px, 0.80, pz);
          stall.add(p);
        });
      });

      [-0.52, 0.52].forEach((lx) => {
        const lan = createWashiChochin(0.18);
        lan.position.set(lx, 1.18, 0.52);
        stall.add(lan);
      });

      stall.add(counter, roof);
      enableShadows(stall, true, true);
      addContactAO(0, 0.0, 0, 1.98, 1.38, 0.90, stall);
      festivalGroup.add(stall);
    });

    // 広場外周の4本の木製提灯支柱と、それらを繋ぐカテナリー黒吊りコード（空中提灯が宙に浮かない実構造）
    const lanternAnchorAngles = [0, Math.PI * 0.25, Math.PI * 0.5, Math.PI * 0.75, Math.PI, Math.PI * 1.25, Math.PI * 1.5, Math.PI * 1.75];
    const cordRingPts = [];
    for (let k = 0; k < lanternAnchorAngles.length; k++) {
      const a = lanternAnchorAngles[k];
      const ax = festCfg.centerX + Math.cos(a) * 2.58;
      const az = festCfg.centerZ + Math.sin(a) * 2.38;
      const isSupportPost = k % 2 === 1; // 対角4か所に木製提灯柱を建立（南北は既存の櫓ポール位置と調和）
      if (isSupportPost) {
        const py = getSurfaceHeightAt(ax, az);
        const lPost = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 2.86, 16), M.mat_timber_dark);
        lPost.position.set(ax, py + 1.43, az);
        lPost.castShadow = true;
        lPost.receiveShadow = true;
        festivalGroup.add(lPost);
        addContactAO(ax, py, az, 0.65, 0.65, 0.80, festivalGroup);
      }
      cordRingPts.push(new THREE.Vector3(ax, isSupportPost || k % 4 === 2 ? 2.84 : 2.66, az));
    }

    // 閉じたカテナリー提灯吊りコード曲線
    const detailedCordPts = [];
    for (let seg = 0; seg < cordRingPts.length; seg++) {
      const p0 = cordRingPts[seg];
      const p1 = cordRingPts[(seg + 1) % cordRingPts.length];
      detailedCordPts.push(p0);
      const mid = new THREE.Vector3().lerpVectors(p0, p1, 0.5);
      mid.y -= 0.16; // カテナリーたるみ
      detailedCordPts.push(mid);
    }
    const lanternCordCurve = new THREE.CatmullRomCurve3(detailedCordPts, true);
    const lanternCordMesh = new THREE.Mesh(
      new THREE.TubeGeometry(lanternCordCurve, 72, 0.015, 8, true),
      M.mat_metal_iron
    );
    lanternCordMesh.castShadow = true;
    festivalGroup.add(lanternCordMesh);

    const festivalLanterns = [];
    for (let l = 0; l < festCfg.lanternCount; l++) {
      const u = l / festCfg.lanternCount;
      const cordPt = lanternCordCurve.getPointAt(u);
      const lan = createWashiChochin(0.16);
      lan.position.set(cordPt.x, cordPt.y - 0.50, cordPt.z);
      festivalGroup.add(lan);
      festivalLanterns.push(lan);
    }

    // お祭りの輪踊り住民 6体（接地影分離）
    const festivalDancers = [];
    for (let d = 0; d < festCfg.dancersCount; d++) {
      const dancer = createChibiPerson(
        d % 2 === 0 ? M.mat_cloth_gold : M.mat_cloth_coral,
        M.mat_cloth_white
      );
      const dAO = addContactAO(festCfg.centerX, 0.045, festCfg.centerZ, 0.62, 0.62, 0.90, festivalGroup);
      dAO.material = contactAOMat.clone();
      festivalGroup.add(dancer.group);
      festivalDancers.push({ actor: dancer, ao: dAO, baseAngle: (d / festCfg.dancersCount) * Math.PI * 2 });
    }

    // 立体紙吹雪 48枚
    const confettiPieces = [];
    const confettiGeo = new THREE.RoundedBoxGeometry(0.11, 0.02, 0.08, 2, 0.008);
    const confettiMats = [M.mat_cloth_coral, M.mat_cloth_gold, M.mat_cloth_sky, M.mat_cloth_white];
    for (let c = 0; c < 48; c++) {
      const cm = new THREE.Mesh(confettiGeo, confettiMats[c % 4]);
      cm.position.set(
        festCfg.centerX + Math.cos(c * 2.1) * 2.8,
        1.2 + (c % 8) * 0.45,
        festCfg.centerZ + Math.sin(c * 1.7) * 2.6
      );
      cm.castShadow = true;
      festivalGroup.add(cm);
      confettiPieces.push(cm);
    }
    festivalGroup.visible = false;
    scene.add(festivalGroup);

    // 第4段階B：巨大扇風機グループ
    const fanCfg = BAKE.CLIMAX_CONFIG.giantFan;
    const fanBaseY = getSurfaceHeightAt(fanCfg.baseX, fanCfg.baseZ);
    const giantFanGroup = new THREE.Group();
    giantFanGroup.position.set(fanCfg.baseX, fanBaseY, fanCfg.baseZ);

    const fanBase = new THREE.Mesh(
      createSafeLathe([[0.01, 0], [1.05, 0], [1.08, 0.16], [0.82, 0.34], [0.32, 0.45], [0.01, 0.46]], 32),
      M.mat_metal_fan_body
    );
    const fanStand = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.28, 2.25, 26), M.mat_metal_chrome);
    fanStand.position.y = 1.45;

    const fanHead = new THREE.Group();
    fanHead.position.set(0, 2.65, 0);

    const cowlingGeo = createSafeLathe([
      [0.01, 0.0], [0.42, 0.06], [0.58, 0.35], [0.56, 0.82], [0.32, 1.04], [0.01, 1.08]
    ], 30);
    cowlingGeo.rotateZ(Math.PI * 0.5);
    const cowling = new THREE.Mesh(cowlingGeo, M.mat_metal_fan_body);
    cowling.position.x = 0.35;

    const guardOuter = new THREE.Mesh(new THREE.TorusGeometry(1.38, 0.055, 18, 42), M.mat_metal_chrome);
    guardOuter.rotation.y = Math.PI * 0.5;
    guardOuter.position.x = -0.26;
    const guardInner = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.035, 16, 36), M.mat_metal_chrome);
    guardInner.rotation.y = Math.PI * 0.5;
    guardInner.position.x = -0.29;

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
      new THREE.ExtrudeGeometry(bladeShape, {
        depth: 0.04,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.015,
        bevelSegments: 3
      }),
      1.2
    );
    for (let b = 0; b < 4; b++) {
      const bladeHolder = new THREE.Group();
      bladeHolder.rotation.x = (b * Math.PI) * 0.5;
      const blade = new THREE.Mesh(bladeGeo, M.mat_metal_chrome);
      blade.rotation.y = Math.PI * 0.5 + 0.32;
      bladeHolder.add(blade);
      fanRotor.add(bladeHolder);
    }

    fanHead.add(cowling, guardOuter, guardInner, fanRotor);
    giantFanGroup.add(fanBase, fanStand, fanHead);
    enableShadows(giantFanGroup, true, true);

    const windRings = [];
    const windRingMat = new THREE.MeshBasicMaterial({
      color: OKLCH.toHex(0.90, 0.05, 222),
      transparent: true,
      opacity: 0.45,
      depthWrite: false
    });
    for (let wr = 0; wr < 5; wr++) {
      const rg = new THREE.Mesh(new THREE.TorusGeometry(1.15 + wr * 0.25, 0.035, 14, 36), windRingMat.clone());
      rg.rotation.y = Math.PI * 0.5;
      rg.position.set(-0.8 - wr * 2.1, 2.75, 0);
      rg.userData.noShadow = true;
      giantFanGroup.add(rg);
      windRings.push(rg);
    }

    addContactAO(0, 0.0, 0, 2.45, 2.45, 1.0, giantFanGroup);
    giantFanGroup.visible = false;
    scene.add(giantFanGroup);

    // -------------------------------------------------------------------------
    // 13. InstancedMesh 群（3樹種36本・自然割石90個・5枚葉草束220株・花畑72株・横桟付き木柵48本・立体雨粒320）
    // -------------------------------------------------------------------------
    const dummy = new THREE.Object3D();
    const cCol = new THREE.Color();

    // (a) 木々36本の3樹種多様化（広葉樹20・海岸糸杉10・花果樹6）
    const broadleafList = BAKE.TREE_INSTANCES.filter((t) => t.species === 'broadleaf');
    const cypressList = BAKE.TREE_INSTANCES.filter((t) => t.species === 'cypress');
    const fruitTreeList = BAKE.TREE_INSTANCES.filter((t) => t.species === 'fruit');

    // 根張りテーパー幹（LatheGeometry）
    const flaredTrunkGeo = createSafeLathe([
      [0.01, 0.0], [0.34, 0.0], [0.23, 0.22], [0.17, 0.65], [0.14, 1.25], [0.11, 1.48], [0.01, 1.50]
    ], 18);
    const branchLimbGeo = new THREE.CylinderGeometry(0.055, 0.095, 0.68, 12);
    const organicCrownGeoA = createOrganicLumpGeometry(0.84, 26, 20, 0.19, 0.8);
    const organicCrownGeoB = createOrganicLumpGeometry(0.68, 24, 18, 0.21, 2.4);

    // --- 樹種A：広葉樹 20本（根張り幹＋二股枝＋明暗3房凹凸樹冠） ---
    const trunkBroadInst = new THREE.InstancedMesh(flaredTrunkGeo, M.mat_timber_dark, broadleafList.length);
    const branchBroadInst = new THREE.InstancedMesh(branchLimbGeo, M.mat_timber_dark, broadleafList.length * 2);
    const crownBroadBaseInst = new THREE.InstancedMesh(organicCrownGeoA, M.mat_foliage_canopy, broadleafList.length);
    const crownBroadSideInst = new THREE.InstancedMesh(organicCrownGeoB, M.mat_foliage_canopy, broadleafList.length);
    const crownBroadTopInst = new THREE.InstancedMesh(organicCrownGeoB, M.mat_foliage_canopy, broadleafList.length);
    [trunkBroadInst, branchBroadInst, crownBroadBaseInst, crownBroadSideInst, crownBroadTopInst].forEach((im) => {
      im.castShadow = true;
      im.receiveShadow = true;
      scene.add(im);
    });

    broadleafList.forEach((tr, i) => {
      const s = tr.scale;
      const baseY = getSurfaceHeightAt(tr.x, tr.z);
      const cosR = Math.cos(tr.rotY);
      const sinR = Math.sin(tr.rotY);

      dummy.position.set(tr.x, baseY, tr.z);
      dummy.rotation.set(0, tr.rotY, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunkBroadInst.setMatrixAt(i, dummy.matrix);

      // 二股に分かれる枝2本
      [-1, 1].forEach((dir, bi) => {
        dummy.position.set(
          tr.x + cosR * dir * 0.16 * s,
          baseY + 1.24 * s,
          tr.z - sinR * dir * 0.16 * s
        );
        dummy.rotation.set(0.15 * dir, tr.rotY, -dir * 0.52);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        branchBroadInst.setMatrixAt(i * 2 + bi, dummy.matrix);
      });

      // 下房（重みのある暗緑 L=0.35 で樹冠下部の自己陰影を作る）
      dummy.position.set(tr.x - cosR * 0.12 * s, baseY + 1.44 * s, tr.z + sinR * 0.12 * s);
      dummy.rotation.set(0.08, tr.rotY, -0.06);
      dummy.scale.set(s * 1.12, s * 0.78, s * 1.06);
      dummy.updateMatrix();
      crownBroadBaseInst.setMatrixAt(i, dummy.matrix);
      cCol.setHex(OKLCH.toHex(0.72, 0.04, 144 + tr.hueShift));
      crownBroadBaseInst.setColorAt(i, cCol);

      // 脇張り出し中房（中間明度）
      dummy.position.set(tr.x + cosR * 0.36 * s, baseY + 1.66 * s, tr.z - sinR * 0.36 * s);
      dummy.rotation.set(-0.1, tr.rotY + 1.1, 0.12);
      dummy.scale.set(s * 0.96, s * 0.86, s * 0.94);
      dummy.updateMatrix();
      crownBroadSideInst.setMatrixAt(i, dummy.matrix);
      cCol.setHex(OKLCH.toHex(0.88, 0.04, 140 + tr.hueShift));
      crownBroadSideInst.setColorAt(i, cCol);

      // 陽を受ける頂上房（明るい若葉ハイライト）
      dummy.position.set(tr.x - cosR * 0.08 * s, baseY + 2.08 * s, tr.z + sinR * 0.08 * s);
      dummy.rotation.set(0.05, tr.rotY + 2.2, -0.05);
      dummy.scale.set(s * 0.90, s * 0.88, s * 0.90);
      dummy.updateMatrix();
      crownBroadTopInst.setMatrixAt(i, dummy.matrix);
      cCol.setHex(OKLCH.toHex(1.06 > 0.98 ? 0.98 : 0.98, 0.04, 134 + tr.hueShift));
      crownBroadTopInst.setColorAt(i, cCol);

      addContactAO(tr.x, baseY, tr.z, 1.85 * s, 1.85 * s, 0.86);
    });

    // --- 樹種B：海岸糸杉／針葉樹 10本（縦長の3段重ね丸みテーパー深緑樹冠） ---
    const cypressTierGeo = createSafeLathe([
      [0.02, 0.0], [0.54, 0.14], [0.48, 0.56], [0.30, 1.14], [0.10, 1.56], [0.01, 1.68]
    ], 20);
    const trunkCypressInst = new THREE.InstancedMesh(flaredTrunkGeo, M.mat_timber_dark, cypressList.length);
    const cypressLowInst = new THREE.InstancedMesh(cypressTierGeo, M.mat_foliage_cypress, cypressList.length);
    const cypressMidInst = new THREE.InstancedMesh(cypressTierGeo, M.mat_foliage_cypress, cypressList.length);
    const cypressTopInst = new THREE.InstancedMesh(cypressTierGeo, M.mat_foliage_cypress, cypressList.length);
    [trunkCypressInst, cypressLowInst, cypressMidInst, cypressTopInst].forEach((im) => {
      im.castShadow = true;
      im.receiveShadow = true;
      scene.add(im);
    });

    cypressList.forEach((tr, i) => {
      const s = tr.scale;
      const baseY = getSurfaceHeightAt(tr.x, tr.z);
      dummy.position.set(tr.x, baseY, tr.z);
      dummy.rotation.set(0, tr.rotY, 0);
      dummy.scale.set(s * 0.76, s * 0.95, s * 0.76);
      dummy.updateMatrix();
      trunkCypressInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tr.x, baseY + 0.72 * s, tr.z);
      dummy.scale.set(s * 1.05, s * 1.05, s * 1.05);
      dummy.updateMatrix();
      cypressLowInst.setMatrixAt(i, dummy.matrix);
      cCol.setHex(OKLCH.toHex(0.76, 0.03, 154 + tr.hueShift * 0.5));
      cypressLowInst.setColorAt(i, cCol);

      dummy.position.set(tr.x, baseY + 1.48 * s, tr.z);
      dummy.rotation.set(0.02, tr.rotY + 1.0, -0.02);
      dummy.scale.set(s * 0.84, s * 0.98, s * 0.84);
      dummy.updateMatrix();
      cypressMidInst.setMatrixAt(i, dummy.matrix);
      cCol.setHex(OKLCH.toHex(0.88, 0.03, 152 + tr.hueShift * 0.5));
      cypressMidInst.setColorAt(i, cCol);

      dummy.position.set(tr.x, baseY + 2.18 * s, tr.z);
      dummy.rotation.set(-0.02, tr.rotY + 2.0, 0.02);
      dummy.scale.set(s * 0.62, s * 0.92, s * 0.62);
      dummy.updateMatrix();
      cypressTopInst.setMatrixAt(i, dummy.matrix);
      cCol.setHex(OKLCH.toHex(0.97, 0.03, 148 + tr.hueShift * 0.5));
      cypressTopInst.setColorAt(i, cCol);

      addContactAO(tr.x, baseY, tr.z, 1.45 * s, 1.45 * s, 0.88);
    });

    // --- 樹種C：花果樹 6本（低めの丸樹冠＋ツヤのあるオレンジ／赤の果実アクセント36粒） ---
    const trunkFruitInst = new THREE.InstancedMesh(flaredTrunkGeo, M.mat_timber_warm, fruitTreeList.length);
    const crownFruitLowInst = new THREE.InstancedMesh(organicCrownGeoA, M.mat_foliage_canopy, fruitTreeList.length);
    const crownFruitTopInst = new THREE.InstancedMesh(organicCrownGeoB, M.mat_foliage_canopy, fruitTreeList.length);
    const orchardFruitInst = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.095, 16, 12),
      M.mat_veg_carrot,
      fruitTreeList.length * 6
    );
    [trunkFruitInst, crownFruitLowInst, crownFruitTopInst, orchardFruitInst].forEach((im) => {
      im.castShadow = true;
      im.receiveShadow = true;
      scene.add(im);
    });

    fruitTreeList.forEach((tr, i) => {
      const s = tr.scale;
      const baseY = getSurfaceHeightAt(tr.x, tr.z);
      dummy.position.set(tr.x, baseY, tr.z);
      dummy.rotation.set(0, tr.rotY, 0);
      dummy.scale.set(s * 0.85, s * 0.82, s * 0.85);
      dummy.updateMatrix();
      trunkFruitInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tr.x, baseY + 1.24 * s, tr.z);
      dummy.scale.set(s * 1.02, s * 0.82, s * 1.02);
      dummy.updateMatrix();
      crownFruitLowInst.setMatrixAt(i, dummy.matrix);
      cCol.setHex(OKLCH.toHex(0.84, 0.04, 136));
      crownFruitLowInst.setColorAt(i, cCol);

      dummy.position.set(tr.x + 0.08 * s, baseY + 1.72 * s, tr.z - 0.06 * s);
      dummy.scale.set(s * 0.84, s * 0.78, s * 0.84);
      dummy.updateMatrix();
      crownFruitTopInst.setMatrixAt(i, dummy.matrix);
      cCol.setHex(OKLCH.toHex(0.96, 0.04, 132));
      crownFruitTopInst.setColorAt(i, cCol);

      for (let f = 0; f < 6; f++) {
        const fa = tr.rotY + (f / 6) * Math.PI * 2;
        const fr = (f % 2 === 0 ? 0.68 : 0.52) * s;
        const fy = baseY + (f % 2 === 0 ? 1.22 : 1.62) * s;
        dummy.position.set(tr.x + Math.cos(fa) * fr, fy, tr.z + Math.sin(fa) * fr);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        const fIdx = i * 6 + f;
        orchardFruitInst.setMatrixAt(fIdx, dummy.matrix);
        cCol.setHex(i % 2 === 0 ? OKLCH.toHex(0.88, 0.16, 52) : OKLCH.toHex(0.78, 0.19, 24));
        orchardFruitInst.setColorAt(fIdx, cCol);
      }

      addContactAO(tr.x, baseY, tr.z, 1.55 * s, 1.55 * s, 0.84);
    });

    // (b) 自然割石 90個（2形状の平面カット割石 InstancedMesh、実地表密着）
    const stonesVarA = BAKE.STONE_INSTANCES.filter((s) => s.variant === 0);
    const stonesVarB = BAKE.STONE_INSTANCES.filter((s) => s.variant !== 0);
    const stoneInstA = new THREE.InstancedMesh(rockGeoA, M.mat_cliff_rock, stonesVarA.length);
    const stoneInstB = new THREE.InstancedMesh(rockGeoB, M.mat_stone_rim, stonesVarB.length);
    [stoneInstA, stoneInstB].forEach((im) => {
      im.castShadow = true;
      im.receiveShadow = true;
      scene.add(im);
    });

    function populateStoneBatch(list, instMesh) {
      list.forEach((st, i) => {
        const surfY = getSurfaceHeightAt(st.x, st.z);
        dummy.position.set(st.x, surfY + st.sy * 0.36, st.z);
        dummy.rotation.set(st.rotX || 0.1, st.rotY, st.rotZ || -0.08);
        dummy.scale.set(st.sx, st.sy, st.sz);
        dummy.updateMatrix();
        instMesh.setMatrixAt(i, dummy.matrix);
      });
    }
    populateStoneBatch(stonesVarA, stoneInstA);
    populateStoneBatch(stonesVarB, stoneInstB);

    // (c) 立体草束タフト 220株（5枚反り葉ブレード統合ジオメトリ、シャドウ有効）
    const grassTuftGeo = createGrassTuftGeometry();
    const grassInst = new THREE.InstancedMesh(grassTuftGeo, M.mat_foliage_canopy, BAKE.GRASS_INSTANCES.length);
    grassInst.castShadow = true;
    grassInst.receiveShadow = true;
    BAKE.GRASS_INSTANCES.forEach((gr, i) => {
      const surfY = getSurfaceHeightAt(gr.x, gr.z);
      dummy.position.set(gr.x, surfY - 0.01, gr.z);
      dummy.rotation.set(0.05, gr.rotY, -0.04);
      dummy.scale.set(gr.scale, gr.scale, gr.scale);
      dummy.updateMatrix();
      grassInst.setMatrixAt(i, dummy.matrix);
      cCol.setHex(OKLCH.toHex(0.78 + (i % 4) * 0.05, 0.05, 134 + (i % 5) * 4));
      grassInst.setColorAt(i, cCol);
    });
    scene.add(grassInst);

    // (d) 花畑 72株（各株の実地表高さをキャッシュして game.js へ公開）
    const flowerBaseHeights = BAKE.FLOWER_SLOTS.map((fl) => getSurfaceHeightAt(fl.x, fl.z));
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
    flowerStemInst.castShadow = true;
    flowerHeadInst.castShadow = true;
    flowerHeadInst.receiveShadow = true;
    BAKE.FLOWER_SLOTS.forEach((fl, i) => {
      dummy.position.set(fl.x, -5, fl.z);
      dummy.scale.setScalar(0.001);
      dummy.updateMatrix();
      flowerStemInst.setMatrixAt(i, dummy.matrix);
      flowerHeadInst.setMatrixAt(i, dummy.matrix);
      cCol.setHex(OKLCH.toHex(fl.colorOKLCH.l, fl.colorOKLCH.c, fl.colorOKLCH.h));
      flowerHeadInst.setColorAt(i, cCol);
    });
    scene.add(flowerStemInst, flowerHeadInst);

    // (e) 木柵ポスト 48本 ＋ 上下2段の横桟レール連結（y = +0.24m と +0.48m）
    const fencePostGeo = createSafeLathe([
      [0.01, 0.0], [0.078, 0.0], [0.070, 0.60], [0.082, 0.64], [0.048, 0.70], [0.01, 0.71]
    ], 16);
    const fencePostInst = new THREE.InstancedMesh(
      fencePostGeo,
      M.mat_timber_warm,
      BAKE.FENCE_POSTS.length
    );
    fencePostInst.castShadow = true;
    fencePostInst.receiveShadow = true;

    const postWorldPositions = BAKE.FENCE_POSTS.map((fp, i) => {
      const py = getSurfaceHeightAt(fp.x, fp.z);
      dummy.position.set(fp.x, py - 0.02, fp.z);
      dummy.rotation.set(0, fp.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      fencePostInst.setMatrixAt(i, dummy.matrix);
      addContactAO(fp.x, py, fp.z, 0.34, 0.34, 0.65);
      return new THREE.Vector3(fp.x, py, fp.z);
    });
    scene.add(fencePostInst);

    // 隣接ポスト間を連結する上下2段の横木レール
    const railUnitGeo = new THREE.RoundedBoxGeometry(1.0, 0.068, 0.046, 2, 0.014);
    const fenceRailInst = new THREE.InstancedMesh(
      railUnitGeo,
      M.mat_timber_warm,
      BAKE.FENCE_RAILS.length * 2
    );
    fenceRailInst.castShadow = true;
    fenceRailInst.receiveShadow = true;

    const railXAxis = new THREE.Vector3(1, 0, 0);
    const railDir = new THREE.Vector3();
    const railQuat = new THREE.Quaternion();

    BAKE.FENCE_RAILS.forEach((seg, sIdx) => {
      const pA = postWorldPositions[seg.a];
      const pB = postWorldPositions[seg.b];
      railDir.subVectors(pB, pA);
      const spanLen = railDir.length();
      railDir.normalize();
      railQuat.setFromUnitVectors(railXAxis, railDir);

      [0.24, 0.48].forEach((railH, tierIdx) => {
        dummy.position.set(
          (pA.x + pB.x) * 0.5,
          (pA.y + pB.y) * 0.5 + railH,
          (pA.z + pB.z) * 0.5
        );
        dummy.quaternion.copy(railQuat);
        dummy.scale.set(spanLen + 0.05, 1, 1);
        dummy.updateMatrix();
        fenceRailInst.setMatrixAt(sIdx * 2 + tierIdx, dummy.matrix);
      });
    });
    dummy.rotation.set(0, 0, 0);
    scene.add(fenceRailInst);

    // (f) 立体雨粒 320粒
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
    // 14. 主役の「あめふり雲」：3階層19パフ非対称カリフラワー造形＋上向きフェイス
    // -------------------------------------------------------------------------
    const cloudGroup = new THREE.Group();
    cloudGroup.position.set(-7.6, BAKE.SEA_CONFIG.cloudCruiseY, 0.4);
    scene.add(cloudGroup);

    const cloudBodyGroup = new THREE.Group();
    cloudGroup.add(cloudBodyGroup);

    // 3種の緩やかな3軸サイン複合変位（±6%）パフジオメトリ
    const cloudPuffGeos = [
      createOrganicLumpGeometry(1.0, 32, 24, 0.058, 0.4),
      createOrganicLumpGeometry(1.0, 32, 24, 0.058, 2.1),
      createOrganicLumpGeometry(1.0, 32, 24, 0.058, 4.0)
    ];

    // 3階層・計19パフの非対称ボリューム仕様
    // tier: 'base' (7パフ・暗い水平雲底) / 'mid' (7パフ・張り出しボディ) / 'crown' (5パフ・純白カリフラワー頂)
    const puffSpecs = [
      // 下層：フラット＆ワイドな雲底ベース（7パフ、mat_cloud_base）
      { tier: 'base', x: 0.02, y: -0.16, z: 0.04, rx: 0.78, ry: 0.36, rz: 0.72 },
      { tier: 'base', x: -0.66, y: -0.15, z: 0.08, rx: 0.64, ry: 0.35, rz: 0.58 },
      { tier: 'base', x: 0.68, y: -0.14, z: 0.06, rx: 0.62, ry: 0.36, rz: 0.56 },
      { tier: 'base', x: -0.36, y: -0.16, z: 0.42, rx: 0.54, ry: 0.34, rz: 0.48 },
      { tier: 'base', x: 0.34, y: -0.15, z: 0.40, rx: 0.52, ry: 0.34, rz: 0.46 },
      { tier: 'base', x: -0.34, y: -0.15, z: -0.44, rx: 0.58, ry: 0.36, rz: 0.50 },
      { tier: 'base', x: 0.38, y: -0.14, z: -0.40, rx: 0.56, ry: 0.35, rz: 0.48 },

      // 中層：非対称張り出しボディ＆サイドローブ（7パフ、mat_cloud_mid）
      { tier: 'mid', x: 0.00, y: 0.12, z: 0.24, rx: 0.74, ry: 0.56, rz: 0.64 },
      { tier: 'mid', x: -0.76, y: 0.06, z: 0.04, rx: 0.58, ry: 0.48, rz: 0.54 },
      { tier: 'mid', x: 0.74, y: 0.10, z: 0.12, rx: 0.56, ry: 0.50, rz: 0.52 },
      { tier: 'mid', x: -0.48, y: 0.22, z: -0.26, rx: 0.60, ry: 0.52, rz: 0.54 },
      { tier: 'mid', x: 0.46, y: 0.18, z: -0.30, rx: 0.58, ry: 0.50, rz: 0.52 },
      { tier: 'mid', x: -0.98, y: -0.02, z: -0.06, rx: 0.44, ry: 0.38, rz: 0.42 },
      { tier: 'mid', x: 0.92, y: 0.02, z: -0.08, rx: 0.42, ry: 0.38, rz: 0.42 },

      // 上層：盛り上がるカリフラワートップ（5パフ、mat_cloud_crown）
      { tier: 'crown', x: -0.16, y: 0.56, z: -0.04, rx: 0.58, ry: 0.56, rz: 0.56 }, // 主峰（やや左寄り）
      { tier: 'crown', x: 0.34, y: 0.44, z: -0.10, rx: 0.48, ry: 0.46, rz: 0.48 },  // 副峰（右奥）
      { tier: 'crown', x: -0.50, y: 0.36, z: 0.18, rx: 0.40, ry: 0.38, rz: 0.38 },  // 左前小こぶ
      { tier: 'crown', x: 0.44, y: 0.34, z: 0.20, rx: 0.38, ry: 0.35, rz: 0.36 },   // 右前小こぶ
      { tier: 'crown', x: 0.06, y: 0.46, z: -0.34, rx: 0.43, ry: 0.41, rz: 0.41 }   // 背面の盛り上がり
    ];

    const cloudPuffs = puffSpecs.map((ps, idx) => {
      const mat =
        ps.tier === 'crown'
          ? M.mat_cloud_crown
          : ps.tier === 'mid'
          ? M.mat_cloud_mid
          : M.mat_cloud_base;
      const m = new THREE.Mesh(cloudPuffGeos[idx % 3], mat);
      m.position.set(ps.x, ps.y, ps.z);
      m.scale.set(ps.rx, ps.ry, ps.rz);
      m.rotation.y = (idx * 0.85) % (Math.PI * 2);
      m.castShadow = true;
      m.receiveShadow = true;
      cloudBodyGroup.add(m);
      return { mesh: m, base: ps };
    });

    // 俯瞰カメラに向けた愛嬌ある立体顔（やや上向き -0.22 rad に傾け、パフへの埋没を防止）
    const cloudFace = new THREE.Group();
    cloudFace.position.set(0, 0.08, 0.88);
    cloudFace.rotation.x = -0.22;

    const cEyeL = new THREE.Mesh(new THREE.SphereGeometry(0.086, 24, 18), M.mat_eye_dark);
    cEyeL.position.set(-0.26, 0.10, 0.055);
    const cEyeR = cEyeL.clone();
    cEyeR.position.x = 0.26;

    [-0.23, 0.29].forEach((hx) => {
      const hi = new THREE.Mesh(new THREE.SphereGeometry(0.028, 14, 12), M.mat_cloth_white);
      hi.position.set(hx, 0.132, 0.125);
      cloudFace.add(hi);
    });

    const cCheekL = new THREE.Mesh(new THREE.SphereGeometry(0.115, 22, 16), M.mat_cloud_cheek);
    cCheekL.position.set(-0.43, -0.02, 0.02);
    cCheekL.scale.set(1.22, 0.82, 0.72);
    const cCheekR = cCheekL.clone();
    cCheekR.position.x = 0.43;

    const cSmile = new THREE.Mesh(new THREE.TorusGeometry(0.108, 0.027, 14, 24, Math.PI), M.mat_eye_dark);
    cSmile.rotation.z = Math.PI;
    cSmile.position.set(0, -0.01, 0.065);

    // 第3段階かみなり雲の稲妻クラウン（主峰の上に配置）
    const crownBoltShape = new THREE.Shape();
    crownBoltShape.moveTo(0.0, 0.44);
    crownBoltShape.lineTo(-0.16, 0.14);
    crownBoltShape.lineTo(-0.02, 0.14);
    crownBoltShape.lineTo(-0.10, -0.16);
    crownBoltShape.lineTo(0.18, 0.18);
    crownBoltShape.lineTo(0.03, 0.18);
    crownBoltShape.closePath();
    const crownBoltGeo = normalizeBoxUVs(
      new THREE.ExtrudeGeometry(crownBoltShape, {
        depth: 0.07,
        bevelEnabled: true,
        bevelThickness: 0.02,
        bevelSize: 0.02,
        bevelSegments: 3
      }),
      2.0
    );
    const thunderCrown = new THREE.Mesh(crownBoltGeo, M.mat_lantern_glass);
    thunderCrown.position.set(-0.10, 1.06, -0.04);
    thunderCrown.castShadow = true;
    thunderCrown.visible = false;

    cloudFace.add(cEyeL, cEyeR, cCheekL, cCheekR, cSmile);
    cloudBodyGroup.add(cloudFace, thunderCrown);

    const thunderLight = new THREE.PointLight(0xffdf6b, 0.0, 14.0, 2);
    cloudGroup.add(thunderLight);

    // 雲真下の地面影（個別マテリアルで水量連動 0.42 → 0.82 へ濃くなる）＆雨ターゲットリング
    const cloudGroundShadow = addContactAO(-7.6, -0.09, 0.4, 3.2, 2.8, 1.0);
    cloudGroundShadow.material = contactAOMat.clone();
    cloudGroundShadow.material.opacity = 0.50;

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
    rainTargetRing.userData.noShadow = true;
    rainTargetRing.position.set(-7.6, -0.066, 0.4);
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

    const lightningGroup = new THREE.Group();
    scene.add(lightningGroup);

    return {
      scene: scene,
      skyUniforms: skyUniforms,
      sunLight: sunLight,
      hemiLight: hemiLight,
      fillLight: fillLight,
      getSurfaceHeightAt: getSurfaceHeightAt,
      seaMesh: seaMesh,
      seaBaseY: seaBaseY,
      shoreFoamBands: shoreFoamBands,
      seaHintRings: seaHintRings,
      boatGroup: boatGroup,
      distantCloudActors: distantCloudActors,
      fgKelpBlades: fgKelpBlades,
      seagullActors: seagullActors,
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
      splashRipples: splashRipples,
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
      flowerBaseHeights: flowerBaseHeights,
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
