/* global THREE, CaveTextures */
/**
 * js/fireflies.js
 * v3 Visual Overhaul — Genji-Firefly Bioluminescent Swarm, Midground Cluster Guidance & Motion Trails
 * - 360 3D firefly particles advected through a divergence-free 3D curl-noise Eulerian flow grid
 *   (G2P trilinear velocity sampling + wingbeat micro-flutter + lantern phase resonance).
 * - Multi-scale depth & size hierarchy (baseSize 0.55..1.60), yellow-green bioluminescent hues
 *   (OKLCH 124°..138° chartreuse-emerald, 114°..124° warm resonance), and Genji-botaru asymmetric
 *   breathing waveform (slow rise -> lingering glow -> dark resting ember).
 * - Midground-to-far-midground spatial guidance: perspective halo distance compensation (12..28m+)
 *   and `getForwardBandClusters(explorerZ, outBands)` driving 3 real-time forward swarm PointLights.
 * - 36 physical 3D fireflies inside the glass lantern jar, each with thorax, glowing abdomen,
 *   flapping twin wings, and an 0.088m additive yellow-green inner halo.
 */
(function (global) {
  'use strict';

  const PARTICLE_COUNT = 360;
  const JAR_MAX_FIREFLIES = 36;
  const HIST_K = 5;           // 5-point ring buffer -> 4 trail segments per firefly
  const TRAIL_SEGS = HIST_K - 1;
  const TRAIL_SAMPLE_DT = 0.035;

  const GX = 20;
  const GY = 8;
  const GZ = 32;
  const CELL_X = 1.1;
  const CELL_Y = 0.85;
  const CELL_Z = 1.25;

  class FireflySimulation {
    constructor(scene, lanternJarGroup, materials) {
      this.scene = scene;
      this.lanternJarGroup = lanternJarGroup;
      this.materials = materials;

      this.particleCount = PARTICLE_COUNT;
      this.jarMaxCount = JAR_MAX_FIREFLIES;
      this.collectedJarCount = 2;

      const gridTotal = GX * GY * GZ;
      this.gridUx = new Float32Array(gridTotal);
      this.gridUy = new Float32Array(gridTotal);
      this.gridUz = new Float32Array(gridTotal);
      this.gridOriginZ = -20;

      // SoA particle state
      this.px = new Float32Array(PARTICLE_COUNT);
      this.py = new Float32Array(PARTICLE_COUNT);
      this.pz = new Float32Array(PARTICLE_COUNT);
      this.renderY = new Float32Array(PARTICLE_COUNT);
      this.vx = new Float32Array(PARTICLE_COUNT);
      this.vy = new Float32Array(PARTICLE_COUNT);
      this.vz = new Float32Array(PARTICLE_COUNT);

      this.phase = new Float32Array(PARTICLE_COUNT);     // normalized [0..1) cycle offset
      this.period = new Float32Array(PARTICLE_COUNT);    // 2.4s .. 4.6s
      this.baseSize = new Float32Array(PARTICLE_COUNT);  // 0.55 .. 1.60
      this.hue = new Float32Array(PARTICLE_COUNT);       // OKLCH 114° .. 138°
      this.flapFreq = new Float32Array(PARTICLE_COUNT);  // 5.5 .. 7.5 Hz
      this.lum = new Float32Array(PARTICLE_COUNT);       // current brightness [0.06..1.0]

      // Precomputed base linear/sRGB tint RGB [0..1] per particle
      this.colR = new Float32Array(PARTICLE_COUNT);
      this.colG = new Float32Array(PARTICLE_COUNT);
      this.colB = new Float32Array(PARTICLE_COUNT);

      // mode: 0 = ambient flow-field drift, 1 = crack-burst homing into jar, 2 = lantern halo orbit
      this.mode = new Uint8Array(PARTICLE_COUNT);
      this.burstTimer = new Float32Array(PARTICLE_COUNT);

      // K=5 ring buffer history for smooth yellow-green motion trails
      this.histX = new Float32Array(PARTICLE_COUNT * HIST_K);
      this.histY = new Float32Array(PARTICLE_COUNT * HIST_K);
      this.histZ = new Float32Array(PARTICLE_COUNT * HIST_K);
      this.histHead = 0;
      this._trailAccum = 0;

      this._initParticles();
      this._buildSwarmMeshes();
      this._buildJarFireflyUnits();
    }

    _resetParticleHistory(i, x, y, z) {
      const base = i * HIST_K;
      for (let k = 0; k < HIST_K; k++) {
        this.histX[base + k] = x;
        this.histY[base + k] = y;
        this.histZ[base + k] = z;
      }
    }

    _initParticles() {
      const cTmp = new THREE.Color();
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const stageFrac = i / PARTICLE_COUNT;
        const h1 = Math.abs(Math.sin(i * 12.9898 + 1.7));
        const h2 = Math.abs(Math.cos(i * 78.233 + 0.9));
        const h3 = Math.abs(Math.sin(i * 43.123 + 2.4));

        // Concentrate particles inside cavern corridor & forward sightlines
        const x = (Math.sin(i * 12.9898) * 0.5) * 9.8;
        const y = 0.58 + h2 * 3.45;
        // Dense forward midground population right from game start (Z = +7.2 .. -24.0) + full 3-stage span
        const z = i < 96
          ? (7.2 - (i / 96) * 33.0)
          : (6.5 - stageFrac * 112.5);

        this.px[i] = x;
        this.py[i] = y;
        this.pz[i] = z;
        this.renderY[i] = y;
        this.vx[i] = Math.sin(i * 3.1) * 0.36;
        this.vy[i] = Math.cos(i * 5.7) * 0.16;
        this.vz[i] = Math.sin(i * 7.3) * 0.36;

        this.phase[i] = (i * 0.6180339887) % 1.0;
        this.period[i] = 2.4 + h1 * 2.2;

        if (i % 5 === 0) {
          this.baseSize[i] = 1.26 + h3 * 0.34;
        } else if (i % 3 === 0) {
          this.baseSize[i] = 0.55 + h3 * 0.22;
        } else {
          this.baseSize[i] = 0.86 + h3 * 0.28;
        }

        const isResonance = i < 28 || i % 11 === 0;
        this.mode[i] = i < 24 ? 2 : 0;
        this.hue[i] = isResonance ? (114 + h2 * 10) : (124 + h1 * 14);
        this.flapFreq[i] = 5.5 + h3 * 2.0;
        this.burstTimer[i] = 0;
        this.lum[i] = 0.5;

        cTmp.setHex(CaveTextures.oklchToHex(0.89, 0.22, this.hue[i]));
        this.colR[i] = cTmp.r;
        this.colG[i] = cTmp.g;
        this.colB[i] = cTmp.b;

        this._resetParticleHistory(i, x, y, z);
      }
    }

    _buildSwarmMeshes() {
      const initCol = new THREE.Color();

      // 1. Compact yellow-green bioluminescent core sphere (r = 0.036m, non-clipping)
      const coreGeo = new THREE.SphereGeometry(0.036, 16, 12);
      this.swarmMesh = new THREE.InstancedMesh(coreGeo, this.materials.fireflyCore, PARTICLE_COUNT);
      this.swarmMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.swarmMesh.castShadow = false;
      this.swarmMesh.receiveShadow = false;
      this.swarmMesh.frustumCulled = false;

      // 2. Camera-facing additive radial yellow-green halo
      const haloGeo = new THREE.PlaneGeometry(1.0, 1.0);
      this.haloMesh = new THREE.InstancedMesh(haloGeo, this.materials.fireflyHalo, PARTICLE_COUNT);
      this.haloMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.haloMesh.castShadow = false;
      this.haloMesh.receiveShadow = false;
      this.haloMesh.frustumCulled = false;
      this.haloMesh.renderOrder = 5;

      for (let i = 0; i < PARTICLE_COUNT; i++) {
        initCol.setRGB(this.colR[i], this.colG[i], this.colB[i]);
        this.swarmMesh.setColorAt(i, initCol);
        this.haloMesh.setColorAt(i, initCol);
      }
      if (this.swarmMesh.instanceColor) {
        this.swarmMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
        this.swarmMesh.instanceColor.needsUpdate = true;
      }
      if (this.haloMesh.instanceColor) {
        this.haloMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
        this.haloMesh.instanceColor.needsUpdate = true;
      }

      // 3. Soft additive motion-trail ribbon segments (360 * 4 = 1,440 instances)
      const totalTrails = PARTICLE_COUNT * TRAIL_SEGS;
      const trailGeo = new THREE.PlaneGeometry(1.0, 1.0);
      this.trailMesh = new THREE.InstancedMesh(trailGeo, this.materials.fireflyTrail, totalTrails);
      this.trailMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.trailMesh.castShadow = false;
      this.trailMesh.receiveShadow = false;
      this.trailMesh.frustumCulled = false;
      this.trailMesh.renderOrder = 4;

      const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
      for (let t = 0; t < totalTrails; t++) {
        const pIdx = (t / TRAIL_SEGS) | 0;
        initCol.setRGB(this.colR[pIdx] * 0.4, this.colG[pIdx] * 0.4, this.colB[pIdx] * 0.4);
        this.trailMesh.setColorAt(t, initCol);
        this.trailMesh.setMatrixAt(t, zeroMat);
      }
      if (this.trailMesh.instanceColor) {
        this.trailMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
        this.trailMesh.instanceColor.needsUpdate = true;
      }

      this.scene.add(this.trailMesh);
      this.scene.add(this.swarmMesh);
      this.scene.add(this.haloMesh);
    }

    _buildJarFireflyUnits() {
      this.jarUnits = [];
      const abdomenGeo = new THREE.SphereGeometry(0.021, 16, 12);
      abdomenGeo.scale(0.92, 0.92, 1.25);
      const thoraxGeo = new THREE.SphereGeometry(0.013, 12, 10);
      const wingGeo = new THREE.SphereGeometry(0.016, 14, 10);
      wingGeo.scale(1.45, 0.22, 0.72);
      const jarHaloGeo = new THREE.PlaneGeometry(0.088, 0.088);

      for (let i = 0; i < JAR_MAX_FIREFLIES; i++) {
        const unit = new THREE.Group();
        const hue = 114 + (i % 7) * 3.4;
        const coreMat = new THREE.MeshBasicMaterial({
          color: CaveTextures.oklchToHex(0.88, 0.21, hue),
          toneMapped: false
        });
        const abdomen = new THREE.Mesh(abdomenGeo, coreMat);
        abdomen.position.z = -0.008;

        const thorax = new THREE.Mesh(thoraxGeo, this.materials.explorerLeather);
        thorax.position.set(0, 0.003, 0.014);

        const wingL = new THREE.Mesh(wingGeo, this.materials.fireflyWing);
        const wingR = new THREE.Mesh(wingGeo, this.materials.fireflyWing);
        wingL.position.set(-0.019, 0.011, 0.002);
        wingR.position.set(0.019, 0.011, 0.002);

        const haloMat = this.materials.fireflyHalo.clone();
        haloMat.opacity = 0.78;
        const innerHaloA = new THREE.Mesh(jarHaloGeo, haloMat);
        const innerHaloB = new THREE.Mesh(jarHaloGeo, haloMat);
        innerHaloB.rotation.y = Math.PI * 0.5;
        innerHaloA.renderOrder = innerHaloB.renderOrder = 5;

        unit.add(abdomen, thorax, wingL, wingR, innerHaloA, innerHaloB);

        const seed = i * 1.371;
        unit.userData = {
          wingL,
          wingR,
          haloMat,
          innerHaloA,
          innerHaloB,
          orbitR: 0.028 + (i % 6) * 0.011,
          orbitY: -0.082 + (i / JAR_MAX_FIREFLIES) * 0.165,
          speed: 1.55 + (i % 5) * 0.34,
          period: 1.9 + (i % 6) * 0.38,
          phase: seed
        };
        unit.visible = i < this.collectedJarCount;
        this.lanternJarGroup.add(unit);
        this.jarUnits.push(unit);
      }
    }

    setCollectedJarCount(count) {
      this.collectedJarCount = Math.max(2, Math.min(JAR_MAX_FIREFLIES, count));
      for (let i = 0; i < JAR_MAX_FIREFLIES; i++) {
        this.jarUnits[i].visible = i < this.collectedJarCount;
      }
    }

    emitCrackBurst(crackPos, count) {
      let spawned = 0;
      for (let i = 0; i < PARTICLE_COUNT && spawned < count; i++) {
        if (this.mode[i] !== 1) {
          const sx = crackPos.x + (Math.random() - 0.5) * 0.32;
          const sy = crackPos.y + (Math.random() - 0.5) * 0.32;
          const sz = crackPos.z + (Math.random() - 0.5) * 0.32;
          this.px[i] = sx;
          this.py[i] = sy;
          this.pz[i] = sz;
          this.renderY[i] = sy;
          this.vx[i] = (Math.random() - 0.5) * 2.5;
          this.vy[i] = 1.2 + Math.random() * 1.4;
          this.vz[i] = (Math.random() - 0.5) * 2.5;
          this.mode[i] = 1;
          this.burstTimer[i] = 1.25;
          this._resetParticleHistory(i, sx, sy, sz);
          spawned++;
        }
      }
    }

    // Query brightest nearby firefly for real-time puddle reflection shimmer
    getBrightSwarmSample(wx, wz, maxRadius, outSample) {
      const rSq = maxRadius * maxRadius;
      let bestScore = 0.0;
      let bestIdx = -1;
      for (let i = 0; i < PARTICLE_COUNT; i += 3) {
        const lum = this.lum[i];
        if (lum < 0.18) continue;
        const dx = this.px[i] - wx;
        const dz = this.pz[i] - wz;
        const dSq = dx * dx + dz * dz;
        if (dSq < rSq) {
          const score = lum * this.baseSize[i] * (1.0 - dSq / rSq);
          if (score > bestScore) {
            bestScore = score;
            bestIdx = i;
          }
        }
      }
      if (bestIdx < 0) return false;
      outSample.x = this.px[bestIdx];
      outSample.y = this.renderY[bestIdx];
      outSample.z = this.pz[bestIdx];
      outSample.strength = Math.min(1.0, bestScore * 1.35);
      outSample.r = this.colR[bestIdx];
      outSample.g = this.colG[bestIdx];
      outSample.b = this.colB[bestIdx];
      return true;
    }

    /**
     * Single-pass luminance-weighted centroid & activity sampler across 3 forward midground Z bands:
     *   Band 0 (near-midground): [explorerZ - 10.5, explorerZ - 4.5]
     *   Band 1 (midground):      [explorerZ - 18.5, explorerZ - 10.5]
     *   Band 2 (far-midground):  [explorerZ - 28.5, explorerZ - 18.5]
     */
    getForwardBandClusters(explorerZ, outBands) {
      const z0Max = explorerZ - 4.5;
      const z0Min = explorerZ - 10.5;
      const z1Min = explorerZ - 18.5;
      const z2Min = explorerZ - 28.5;

      let sx0 = 0, sy0 = 0, sz0 = 0, sw0 = 0;
      let sx1 = 0, sy1 = 0, sz1 = 0, sw1 = 0;
      let sx2 = 0, sy2 = 0, sz2 = 0, sw2 = 0;

      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const z = this.pz[i];
        if (z > z0Max || z < z2Min) continue;
        const lum = this.lum[i];
        if (lum < 0.08) continue;
        const x = this.px[i];
        if (Math.abs(x) > 5.4) continue;
        const w = lum * this.baseSize[i];
        const y = this.renderY[i];

        if (z >= z0Min) {
          sx0 += x * w;
          sy0 += y * w;
          sz0 += z * w;
          sw0 += w;
        } else if (z >= z1Min) {
          sx1 += x * w;
          sy1 += y * w;
          sz1 += z * w;
          sw1 += w;
        } else {
          sx2 += x * w;
          sy2 += y * w;
          sz2 += z * w;
          sw2 += w;
        }
      }

      const writeBand = (slot, sx, sy, sz, sw, midZ) => {
        const b = outBands[slot];
        if (sw > 0.25) {
          b.x = sx / sw;
          b.y = sy / sw;
          b.z = sz / sw;
          b.activity = Math.min(1.0, sw / 4.5);
        } else {
          b.x = 0.0;
          b.y = 1.8;
          b.z = Math.max(-108.0, midZ);
          b.activity = 0.25;
        }
      };

      writeBand(0, sx0, sy0, sz0, sw0, explorerZ - 7.5);
      writeBand(1, sx1, sy1, sz1, sw1, explorerZ - 14.5);
      writeBand(2, sx2, sy2, sz2, sw2, explorerZ - 23.5);
      return outBands;
    }

    _updateFlowGrid(time, centerZ) {
      this.gridOriginZ = centerZ - (GZ * CELL_Z) * 0.5;
      const originX = -(GX * CELL_X) * 0.5;
      let idx = 0;
      const t1 = time * 0.55;
      const t2 = time * 0.37;

      for (let iz = 0; iz < GZ; iz++) {
        const wz = this.gridOriginZ + iz * CELL_Z;
        const sz = Math.sin(wz * 0.22 + t2);
        const cz = Math.cos(wz * 0.18 - t1);
        for (let iy = 0; iy < GY; iy++) {
          const wy = iy * CELL_Y;
          const sy = Math.sin(wy * 0.65 + t1);
          const cy = Math.cos(wy * 0.52 + wz * 0.11);
          for (let ix = 0; ix < GX; ix++) {
            const wx = originX + ix * CELL_X;
            const sx = Math.sin(wx * 0.31 - t2);
            const cx = Math.cos(wx * 0.27 + t1);
            let ux = (cy * sz - sy * cz) * 0.88;
            let uy = (cz * sx - sz * cx) * 0.42;
            let uz = (cx * sy - sx * cy) * 0.88;

            if (wx > 5.8) ux -= (wx - 5.8) * 0.65;
            if (wx < -5.8) ux -= (wx + 5.8) * 0.65;
            if (wy < 0.68) uy += (0.68 - wy) * 0.95;
            if (wy > 4.8) uy -= (wy - 4.8) * 0.75;

            this.gridUx[idx] = ux;
            this.gridUy[idx] = uy;
            this.gridUz[idx] = uz;
            idx++;
          }
        }
      }
    }

    _sampleGridVelocity(x, y, z, outVel) {
      const originX = -(GX * CELL_X) * 0.5;
      const gx = Math.max(0, Math.min(GX - 1.001, (x - originX) / CELL_X));
      const gy = Math.max(0, Math.min(GY - 1.001, y / CELL_Y));
      const gz = Math.max(0, Math.min(GZ - 1.001, (z - this.gridOriginZ) / CELL_Z));

      const ix = gx | 0;
      const iy = gy | 0;
      const iz = gz | 0;
      const fx = gx - ix;
      const fy = gy - iy;
      const fz = gz - iz;

      const strideY = GX;
      const strideZ = GX * GY;
      const base = iz * strideZ + iy * strideY + ix;

      const i000 = base;
      const i100 = base + 1;
      const i010 = base + strideY;
      const i110 = base + strideY + 1;
      const i001 = base + strideZ;
      const i101 = base + strideZ + 1;
      const i011 = base + strideZ + strideY;
      const i111 = base + strideZ + strideY + 1;

      const w000 = (1 - fx) * (1 - fy) * (1 - fz);
      const w100 = fx * (1 - fy) * (1 - fz);
      const w010 = (1 - fx) * fy * (1 - fz);
      const w110 = fx * fy * (1 - fz);
      const w001 = (1 - fx) * (1 - fy) * fz;
      const w101 = fx * (1 - fy) * fz;
      const w011 = (1 - fx) * fy * fz;
      const w111 = fx * fy * fz;

      outVel.x =
        this.gridUx[i000] * w000 + this.gridUx[i100] * w100 +
        this.gridUx[i010] * w010 + this.gridUx[i110] * w110 +
        this.gridUx[i001] * w001 + this.gridUx[i101] * w101 +
        this.gridUx[i011] * w011 + this.gridUx[i111] * w111;
      outVel.y =
        this.gridUy[i000] * w000 + this.gridUy[i100] * w100 +
        this.gridUy[i010] * w010 + this.gridUy[i110] * w110 +
        this.gridUy[i001] * w001 + this.gridUy[i101] * w101 +
        this.gridUy[i011] * w011 + this.gridUy[i111] * w111;
      outVel.z =
        this.gridUz[i000] * w000 + this.gridUz[i100] * w100 +
        this.gridUz[i010] * w010 + this.gridUz[i110] * w110 +
        this.gridUz[i001] * w001 + this.gridUz[i101] * w101 +
        this.gridUz[i011] * w011 + this.gridUz[i111] * w111;
    }

    update(dt, time, lanternWorldPos, lanternRadius, lanternPower, camera) {
      const clampedDt = Math.min(0.05, Math.max(0.001, dt));
      this._updateFlowGrid(time, lanternWorldPos.z);

      this._trailAccum += clampedDt;
      let recordHistorySnap = false;
      if (this._trailAccum >= TRAIL_SAMPLE_DT) {
        this._trailAccum %= TRAIL_SAMPLE_DT;
        this.histHead = (this.histHead + 1) % HIST_K;
        recordHistorySnap = true;
      }

      const camPosX = camera ? camera.position.x : 0;
      const camPosY = camera ? camera.position.y : 4.2;
      const camPosZ = camera ? camera.position.z : (lanternWorldPos.z + 6.3);
      const camQuat = camera ? camera.quaternion : null;

      const flowVel = { x: 0, y: 0, z: 0 };
      const dummyCore = new THREE.Object3D();
      const dummyHalo = new THREE.Object3D();
      if (camQuat) {
        dummyHalo.quaternion.copy(camQuat);
      }

      const coreMatArr = this.swarmMesh.instanceMatrix.array;
      const haloMatArr = this.haloMesh.instanceMatrix.array;
      const trailMatArr = this.trailMesh.instanceMatrix.array;
      const coreColArr = this.swarmMesh.instanceColor ? this.swarmMesh.instanceColor.array : null;
      const haloColArr = this.haloMesh.instanceColor ? this.haloMesh.instanceColor.array : null;
      const trailColArr = this.trailMesh.instanceColor ? this.trailMesh.instanceColor.array : null;

      const attractRange = lanternRadius * 1.65;
      const attractRangeSq = attractRange * attractRange;
      const sharedResonanceCycle = (time / 3.1) % 1.0;

      for (let i = 0; i < PARTICLE_COUNT; i++) {
        let x = this.px[i];
        let y = this.py[i];
        let z = this.pz[i];
        let vx = this.vx[i];
        let vy = this.vy[i];
        let vz = this.vz[i];

        const dx = lanternWorldPos.x - x;
        const dy = (lanternWorldPos.y + 0.15) - y;
        const dz = lanternWorldPos.z - z;
        const distSq = dx * dx + dy * dy + dz * dz;
        const dist = Math.sqrt(distSq) + 0.0001;

        this._sampleGridVelocity(x, y, z, flowVel);

        if (this.mode[i] === 1) {
          this.burstTimer[i] -= clampedDt;
          const pull = 13.0 / (dist * 0.34 + 0.24);
          const arcSwirl = 2.8 / (dist + 0.4);
          vx += ((dx / dist) * pull + (-dz / dist) * arcSwirl + flowVel.x * 0.5 - vx * 2.3) * clampedDt;
          vy += ((dy / dist) * pull + 0.75 - vy * 2.3) * clampedDt;
          vz += ((dz / dist) * pull + (dx / dist) * arcSwirl + flowVel.z * 0.5 - vz * 2.3) * clampedDt;
          if (dist < 0.34 || this.burstTimer[i] <= 0) {
            this.mode[i] = 2;
          }
        } else {
          const flowFollow = 2.15;
          let ax = (flowVel.x - vx) * flowFollow;
          let ay = (flowVel.y - vy) * flowFollow;
          let az = (flowVel.z - vz) * flowFollow;

          if (distSq < attractRangeSq || this.mode[i] === 2) {
            const atten = lanternPower / Math.pow(distSq + 0.85, 1.12);
            const pullStrength = this.mode[i] === 2 ? 3.8 : 2.5;
            const radialSign = dist < 0.94 ? -1.4 : 1.0;
            ax += (dx / dist) * atten * pullStrength * radialSign;
            ay += (dy / dist) * atten * (pullStrength * 0.85) * radialSign;
            az += (dz / dist) * atten * pullStrength * radialSign;

            const swirl = (1.72 * lanternPower) / (dist + 0.6);
            ax += (-dz / dist) * swirl;
            az += (dx / dist) * swirl;
          }

          vx = (vx + ax * clampedDt) * 0.985;
          vy = (vy + ay * clampedDt) * 0.985;
          vz = (vz + az * clampedDt) * 0.985;
        }

        x += vx * clampedDt;
        y += vy * clampedDt;
        z += vz * clampedDt;

        if (y < 0.38) { y = 0.38; vy = Math.abs(vy) * 0.5; }
        if (y > 5.4) { y = 5.4; vy = -Math.abs(vy) * 0.5; }
        if (x < -7.2) { x = -7.2; vx = Math.abs(vx) * 0.5; }
        if (x > 7.2) { x = 7.2; vx = -Math.abs(vx) * 0.5; }

        // Extended forward recycle range (-30 .. -48m ahead) so midground/far-midground always stay populated
        let recycled = false;
        if (this.mode[i] === 0 && z > lanternWorldPos.z + 18) {
          z = lanternWorldPos.z - 30 - (i % 18);
          recycled = true;
        } else if (this.mode[i] === 0 && z < -111) {
          z = lanternWorldPos.z + 12;
          recycled = true;
        }

        this.px[i] = x;
        this.py[i] = y;
        this.pz[i] = z;
        this.vx[i] = vx;
        this.vy[i] = vy;
        this.vz[i] = vz;

        const flutterY = Math.sin(time * this.flapFreq[i] * Math.PI * 2 + i * 1.73) * 0.035;
        const ry = y + flutterY;
        this.renderY[i] = ry;

        if (recycled) {
          this._resetParticleHistory(i, x, ry, z);
        } else if (recordHistorySnap) {
          const slot = i * HIST_K + this.histHead;
          this.histX[slot] = x;
          this.histY[slot] = ry;
          this.histZ[slot] = z;
        }

        if (dist < lanternRadius && this.mode[i] !== 1) {
          const localCycle = ((time / this.period[i]) + this.phase[i]) % 1.0;
          const phaseDiff = Math.sin((sharedResonanceCycle - localCycle) * Math.PI * 2);
          this.phase[i] = (this.phase[i] + phaseDiff * 0.075 * clampedDt + 1.0) % 1.0;
        }

        const u = (((time / this.period[i]) + this.phase[i]) % 1.0 + 1.0) % 1.0;
        let lum;
        let burstMult = 1.0;
        if (this.mode[i] === 1) {
          lum = 1.0;
          burstMult = 1.45;
        } else if (u < 0.62) {
          lum = 0.06 + 0.94 * Math.pow(Math.sin((u / 0.62) * Math.PI), 1.75);
        } else {
          lum = 0.06;
        }
        this.lum[i] = lum;

        const bSize = this.baseSize[i];
        const nearBoost = dist < lanternRadius * 1.35 ? 1.12 : 0.94;

        // Core sphere matrix
        const coreScale = bSize * (0.45 + 0.68 * lum) * (this.mode[i] === 1 ? 1.3 : 1.0);
        dummyCore.position.set(x, ry, z);
        dummyCore.scale.setScalar(coreScale);
        dummyCore.updateMatrix();
        dummyCore.matrix.toArray(coreMatArr, i * 16);

        // Billboard halo matrix with midground/far-midground distance visibility compensation (12m..28m+, cap 1.05m)
        const camDist = Math.hypot(x - camPosX, ry - camPosY, z - camPosZ);
        const distVisScale = 1.0 + Math.min(0.65, Math.max(0.0, camDist - 12.0) * 0.032);
        const sizeNorm = Math.max(0, Math.min(1, (bSize - 0.55) / 1.05));
        const ambientDiam = 0.22 + 0.50 * (0.42 * sizeNorm + 0.58 * lum) * (nearBoost > 1.0 ? 1.0 : 0.92);
        const haloDiam = Math.min(1.05, Math.min(0.72, Math.max(0.22, ambientDiam)) * distVisScale * burstMult);
        dummyHalo.position.set(x, ry, z);
        dummyHalo.scale.set(haloDiam, haloDiam, 1.0);
        dummyHalo.updateMatrix();
        dummyHalo.matrix.toArray(haloMatArr, i * 16);

        const cOff = i * 3;
        const coreBright = 0.22 + 0.88 * lum;
        const haloBright = lum * (this.mode[i] === 1 ? 1.25 : 0.96);
        if (coreColArr) {
          coreColArr[cOff] = Math.min(1.0, this.colR[i] * coreBright + lum * 0.14);
          coreColArr[cOff + 1] = Math.min(1.0, this.colG[i] * coreBright + lum * 0.16);
          coreColArr[cOff + 2] = Math.min(1.0, this.colB[i] * coreBright + lum * 0.06);
        }
        if (haloColArr) {
          haloColArr[cOff] = this.colR[i] * haloBright;
          haloColArr[cOff + 1] = this.colG[i] * haloBright;
          haloColArr[cOff + 2] = this.colB[i] * haloBright;
        }

        // Build 4 camera-facing motion-trail ribbon segments
        const hBase = i * HIST_K;
        let ax0 = x;
        let ay0 = ry;
        let az0 = z;

        for (let s = 0; s < TRAIL_SEGS; s++) {
          const tInst = i * TRAIL_SEGS + s;
          const mOff = tInst * 16;
          const hSlot = hBase + ((this.histHead - s + HIST_K) % HIST_K);
          const bx1 = this.histX[hSlot];
          const by1 = this.histY[hSlot];
          const bz1 = this.histZ[hSlot];

          const sdx = ax0 - bx1;
          const sdy = ay0 - by1;
          const sdz = az0 - bz1;
          const segLenSq = sdx * sdx + sdy * sdy + sdz * sdz;

          if (lum < 0.09 || segLenSq < 0.000025 || segLenSq > 9.0) {
            for (let zIdx = 0; zIdx < 15; zIdx++) trailMatArr[mOff + zIdx] = 0;
            trailMatArr[mOff + 15] = 1;
          } else {
            const segLen = Math.sqrt(segLenSq);
            const invSeg = 1.0 / segLen;
            const ux = sdx * invSeg;
            const uy = sdy * invSeg;
            const uz = sdz * invSeg;

            const mx = 0.5 * (ax0 + bx1);
            const my = 0.5 * (ay0 + by1);
            const mz = 0.5 * (az0 + bz1);

            const vxCam = camPosX - mx;
            const vyCam = camPosY - my;
            const vzCam = camPosZ - mz;

            let rx = uy * vzCam - uz * vyCam;
            let ryVec = uz * vxCam - ux * vzCam;
            let rz = ux * vyCam - uy * vxCam;
            const rLen = Math.sqrt(rx * rx + ryVec * ryVec + rz * rz) || 0.0001;
            rx /= rLen;
            ryVec /= rLen;
            rz /= rLen;

            const nx = ryVec * uz - rz * uy;
            const ny = rz * ux - rx * uz;
            const nz = rx * uy - ryVec * ux;

            const segFrac = s / TRAIL_SEGS;
            const width = (0.072 - segFrac * 0.054) * bSize * (this.mode[i] === 1 ? 1.45 : 1.0);
            const length = segLen * 1.38 + 0.032;

            trailMatArr[mOff + 0] = rx * width;
            trailMatArr[mOff + 1] = ryVec * width;
            trailMatArr[mOff + 2] = rz * width;
            trailMatArr[mOff + 3] = 0;

            trailMatArr[mOff + 4] = ux * length;
            trailMatArr[mOff + 5] = uy * length;
            trailMatArr[mOff + 6] = uz * length;
            trailMatArr[mOff + 7] = 0;

            trailMatArr[mOff + 8] = nx;
            trailMatArr[mOff + 9] = ny;
            trailMatArr[mOff + 10] = nz;
            trailMatArr[mOff + 11] = 0;

            trailMatArr[mOff + 12] = mx;
            trailMatArr[mOff + 13] = my;
            trailMatArr[mOff + 14] = mz;
            trailMatArr[mOff + 15] = 1;

            if (trailColArr) {
              const tcOff = tInst * 3;
              const fade = lum * (0.56 * (1.0 - segFrac * 0.82)) * (this.mode[i] === 1 ? 1.35 : 1.0);
              trailColArr[tcOff] = this.colR[i] * fade;
              trailColArr[tcOff + 1] = this.colG[i] * fade;
              trailColArr[tcOff + 2] = this.colB[i] * fade;
            }
          }

          ax0 = bx1;
          ay0 = by1;
          az0 = bz1;
        }
      }

      this.swarmMesh.instanceMatrix.needsUpdate = true;
      this.haloMesh.instanceMatrix.needsUpdate = true;
      this.trailMesh.instanceMatrix.needsUpdate = true;
      if (this.swarmMesh.instanceColor) this.swarmMesh.instanceColor.needsUpdate = true;
      if (this.haloMesh.instanceColor) this.haloMesh.instanceColor.needsUpdate = true;
      if (this.trailMesh.instanceColor) this.trailMesh.instanceColor.needsUpdate = true;

      // Animate up to 36 physical fireflies inside the glass lantern jar
      for (let i = 0; i < this.collectedJarCount; i++) {
        const u = this.jarUnits[i];
        const d = u.userData;
        const ang = time * d.speed + d.phase;
        u.position.set(
          Math.cos(ang) * d.orbitR,
          d.orbitY + Math.sin(time * 2.9 + d.phase) * 0.022,
          Math.sin(ang) * d.orbitR
        );
        u.rotation.y = -ang + Math.PI * 0.5;
        const flap = Math.sin(time * 23.0 + d.phase) * 0.56;
        d.wingL.rotation.z = flap;
        d.wingR.rotation.z = -flap;

        const ju = (((time / d.period) + d.phase * 0.25) % 1.0 + 1.0) % 1.0;
        const jPulse = 0.42 + 0.58 * Math.pow(0.5 + 0.5 * Math.sin(ju * Math.PI * 2), 1.4);
        d.haloMat.opacity = 0.35 + 0.52 * jPulse;
        const hs = 0.78 + 0.36 * jPulse;
        d.innerHaloA.scale.setScalar(hs);
        d.innerHaloB.scale.setScalar(hs);
      }
    }
  }

  global.FireflySimulation = FireflySimulation;
})(window);
