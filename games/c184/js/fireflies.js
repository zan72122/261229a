/* global THREE, CaveTextures */
/**
 * js/fireflies.js
 * Taichi-inspired Hybrid Eulerian-Flow-Field + Lagrangian Particle Simulation Module
 * - Simulates 360 3D firefly particles (>= 300 mandatory) advected through a 3D curl-noise
 *   Eulerian velocity grid (NX=24, NY=10, NZ=48) with Grid-to-Particle (G2P) trilinear sampling,
 *   distance-attenuated lantern attraction, tangential orbital swirl, and cave wall SDF repulsion.
 * - Also manages up to 36 physical 3D Firefly units (glowing round body + flapping twin leaf-wings)
 *   accumulating inside the explorer's glass lantern jar (2 fireflies per tapped wall crack x 18 cracks = 36).
 */
(function (global) {
  'use strict';

  const PARTICLE_COUNT = 360; // Exceeds minimum 300 requirement
  const JAR_MAX_FIREFLIES = 36; // Exact 核の指示文 count: 18 cracks * 2 = 36

  // Eulerian 3D flow grid dimensions sliding around the active cavern window
  const GX = 20;
  const GY = 8;
  const GZ = 32;
  const CELL_X = 1.1; // covers [-11, +11] in X
  const CELL_Y = 0.85; // covers [0, 6.8] in Y
  const CELL_Z = 1.25; // covers 40m active window around explorer Z

  class FireflySimulation {
    constructor(scene, lanternJarGroup, materials) {
      this.scene = scene;
      this.lanternJarGroup = lanternJarGroup;
      this.materials = materials;

      this.particleCount = PARTICLE_COUNT;
      this.jarMaxCount = JAR_MAX_FIREFLIES;
      this.collectedJarCount = 2; // Starts with 2 initial fireflies in the jar

      // Eulerian velocity grid arrays (ux, uy, uz at each grid node)
      const gridTotal = GX * GY * GZ;
      this.gridUx = new Float32Array(gridTotal);
      this.gridUy = new Float32Array(gridTotal);
      this.gridUz = new Float32Array(gridTotal);
      this.gridOriginZ = -20;

      // Lagrangian particle state SoA (Structure of Arrays, Taichi data-oriented layout)
      this.px = new Float32Array(PARTICLE_COUNT);
      this.py = new Float32Array(PARTICLE_COUNT);
      this.pz = new Float32Array(PARTICLE_COUNT);
      this.vx = new Float32Array(PARTICLE_COUNT);
      this.vy = new Float32Array(PARTICLE_COUNT);
      this.vz = new Float32Array(PARTICLE_COUNT);
      this.phase = new Float32Array(PARTICLE_COUNT);
      // mode: 0 = ambient flow-field drift, 1 = crack-burst homing into jar, 2 = lantern halo orbit
      this.mode = new Uint8Array(PARTICLE_COUNT);
      this.burstTimer = new Float32Array(PARTICLE_COUNT);

      this._initParticles();
      this._buildSwarmInstancedMesh();
      this._buildJarFireflyUnits();
    }

    _initParticles() {
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        // Distribute across the 3 cave stages (Z = +8 down to -106)
        const stageFrac = i / PARTICLE_COUNT;
        this.px[i] = (Math.sin(i * 12.9898) * 0.5) * 14.0;
        this.py[i] = 0.65 + (Math.abs(Math.cos(i * 78.233)) * 3.8);
        this.pz[i] = 7.0 - stageFrac * 112.0;
        this.vx[i] = (Math.sin(i * 3.1) * 0.35);
        this.vy[i] = (Math.cos(i * 5.7) * 0.18);
        this.vz[i] = (Math.sin(i * 7.3) * 0.35);
        this.phase[i] = (i * 0.6180339887) * Math.PI * 2;
        this.mode[i] = i < 24 ? 2 : 0; // 24 start near lantern halo, 336 drift through cavern flow field
        this.burstTimer[i] = 0;
      }
    }

    _buildSwarmInstancedMesh() {
      // Smooth 24-segment rounded firefly droplet (no low-poly raw spheres, zero parasite aesthetic)
      const geo = new THREE.SphereGeometry(0.068, 24, 18);
      this.swarmMesh = new THREE.InstancedMesh(geo, this.materials.fireflyGlow, PARTICLE_COUNT);
      this.swarmMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.swarmMesh.castShadow = false;
      this.swarmMesh.receiveShadow = false;
      this.swarmMesh.frustumCulled = false;

      // Per-instance warm OKLCH color variation (soft honey-gold to warm chartreuse-amber)
      const color = new THREE.Color();
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const hue = 76 + (i % 7) * 3.2;
        const light = 0.76 + (i % 5) * 0.02;
        color.setHex(CaveTextures.oklchToHex(light, 0.155, hue));
        if (this.swarmMesh.setColorAt) {
          this.swarmMesh.setColorAt(i, color);
        }
      }
      if (this.swarmMesh.instanceColor) {
        this.swarmMesh.instanceColor.needsUpdate = true;
      }
      this.scene.add(this.swarmMesh);
    }

    _buildJarFireflyUnits() {
      // 36 cute physical 3D fireflies inside the glass jar, each with round glowing body + 2 tiny leaf wings
      this.jarUnits = [];
      const bodyGeo = new THREE.SphereGeometry(0.026, 24, 16);
      const wingGeo = new THREE.SphereGeometry(0.018, 16, 12);
      wingGeo.scale(1.4, 0.25, 0.75);

      for (let i = 0; i < JAR_MAX_FIREFLIES; i++) {
        const unit = new THREE.Group();
        const body = new THREE.Mesh(bodyGeo, this.materials.fireflyGlow);
        const wingL = new THREE.Mesh(wingGeo, this.materials.fireflyWing);
        const wingR = new THREE.Mesh(wingGeo, this.materials.fireflyWing);
        wingL.position.set(-0.022, 0.012, 0);
        wingR.position.set(0.022, 0.012, 0);
        unit.add(body, wingL, wingR);

        const seed = i * 1.371;
        unit.userData = {
          wingL,
          wingR,
          orbitR: 0.035 + (i % 6) * 0.014,
          orbitY: -0.08 + (i / JAR_MAX_FIREFLIES) * 0.17,
          speed: 1.6 + (i % 5) * 0.35,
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

    // Trigger burst of fireflies from a tapped wall crack flying into the lantern!
    emitCrackBurst(crackPos, count) {
      let spawned = 0;
      for (let i = 0; i < PARTICLE_COUNT && spawned < count; i++) {
        if (this.mode[i] !== 1) {
          this.px[i] = crackPos.x + (Math.random() - 0.5) * 0.35;
          this.py[i] = crackPos.y + (Math.random() - 0.5) * 0.35;
          this.pz[i] = crackPos.z + (Math.random() - 0.5) * 0.35;
          this.vx[i] = (Math.random() - 0.5) * 2.2;
          this.vy[i] = 1.1 + Math.random() * 1.2;
          this.vz[i] = (Math.random() - 0.5) * 2.2;
          this.mode[i] = 1;
          this.burstTimer[i] = 1.15;
          spawned++;
        }
      }
    }

    // Step 1 of Taichi update: Compute divergence-free 3D curl-like flow field on Eulerian grid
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
            // Curl-inspired divergence-free swirl field + gentle wall inward push
            const sx = Math.sin(wx * 0.31 - t2);
            const cx = Math.cos(wx * 0.27 + t1);
            let ux = (cy * sz - sy * cz) * 0.85;
            let uy = (cz * sx - sz * cx) * 0.42;
            let uz = (cx * sy - sx * cy) * 0.85;

            // Boundary wall repulsion encoded into grid nodes
            if (wx > 6.5) ux -= (wx - 6.5) * 0.55;
            if (wx < -6.5) ux -= (wx + 6.5) * 0.55;
            if (wy < 0.7) uy += (0.7 - wy) * 0.9;
            if (wy > 5.0) uy -= (wy - 5.0) * 0.7;

            this.gridUx[idx] = ux;
            this.gridUy[idx] = uy;
            this.gridUz[idx] = uz;
            idx++;
          }
        }
      }
    }

    // Step 2: Grid-to-Particle (G2P) Trilinear Velocity Interpolation
    _sampleGridVelocity(x, y, z, outVel) {
      const originX = -(GX * CELL_X) * 0.5;
      const gx = Math.max(0, Math.min(GX - 1.001, (x - originX) / CELL_X));
      const gy = Math.max(0, Math.min(GY - 1.001, y / CELL_Y));
      const gz = Math.max(0, Math.min(GZ - 1.001, (z - this.gridOriginZ) / CELL_Z));

      const ix = Math.floor(gx);
      const iy = Math.floor(gy);
      const iz = Math.floor(gz);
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

    // Step 3: Lagrangian Per-Particle Velocity & Position Integration + Lantern Distance Attenuation
    update(dt, time, lanternWorldPos, lanternRadius, lanternPower) {
      const clampedDt = Math.min(0.05, Math.max(0.001, dt));
      this._updateFlowGrid(time, lanternWorldPos.z);

      const flowVel = { x: 0, y: 0, z: 0 };
      const dummy = new THREE.Object3D();
      const attractRange = lanternRadius * 1.65;
      const attractRangeSq = attractRange * attractRange;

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
          // Homing burst particle flying from tapped wall crack into the lantern jar!
          this.burstTimer[i] -= clampedDt;
          const pull = 12.5 / (dist * 0.35 + 0.25);
          vx += ((dx / dist) * pull + flowVel.x * 0.6 - vx * 2.4) * clampedDt;
          vy += ((dy / dist) * pull + 0.6 - vy * 2.4) * clampedDt;
          vz += ((dz / dist) * pull + flowVel.z * 0.6 - vz * 2.4) * clampedDt;
          if (dist < 0.35 || this.burstTimer[i] <= 0) {
            this.mode[i] = 2; // Join the swirling lantern halo swarm
          }
        } else {
          // Flow-field coupling (G2P advection)
          const flowFollow = 2.1;
          let ax = (flowVel.x - vx) * flowFollow;
          let ay = (flowVel.y - vy) * flowFollow;
          let az = (flowVel.z - vz) * flowFollow;

          // Distance-attenuated lantern light attraction + gentle orbital swirl
          if (distSq < attractRangeSq || this.mode[i] === 2) {
            const atten = lanternPower / Math.pow(distSq + 0.85, 1.12);
            const pullStrength = this.mode[i] === 2 ? 3.8 : 2.5;
            // Repel softly if right inside explorer body (< 0.85m) so they orbit gracefully around lantern
            const radialSign = dist < 0.92 ? -1.4 : 1.0;
            ax += (dx / dist) * atten * pullStrength * radialSign;
            ay += (dy / dist) * atten * (pullStrength * 0.85) * radialSign;
            az += (dz / dist) * atten * pullStrength * radialSign;

            // Tangential swirl around Y axis of lantern
            const swirl = (1.65 * lanternPower) / (dist + 0.6);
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

        // Soft floor/ceiling/wall SDF clamp
        if (y < 0.42) { y = 0.42; vy = Math.abs(vy) * 0.5; }
        if (y > 5.8) { y = 5.8; vy = -Math.abs(vy) * 0.5; }
        if (x < -8.2) { x = -8.2; vx = Math.abs(vx) * 0.5; }
        if (x > 8.2) { x = 8.2; vx = -Math.abs(vx) * 0.5; }

        // Recycle far-behind ambient particles softly into cavern ahead so 360 particles stay rich
        if (this.mode[i] === 0 && z > lanternWorldPos.z + 24) {
          z = lanternWorldPos.z - 22 - (i % 16);
        } else if (this.mode[i] === 0 && z < -110) {
          z = lanternWorldPos.z + 14;
        }

        this.px[i] = x;
        this.py[i] = y;
        this.pz[i] = z;
        this.vx[i] = vx;
        this.vy[i] = vy;
        this.vz[i] = vz;

        // Pulse scale attenuated by distance to lantern + individual bioluminescent heartbeat
        const pulse = 0.65 + 0.35 * Math.sin(time * 3.8 + this.phase[i]);
        const nearBoost = dist < lanternRadius * 1.3 ? 1.25 : 0.78;
        const burstBoost = this.mode[i] === 1 ? 1.75 : 1.0;
        const s = Math.max(0.35, pulse * nearBoost * burstBoost);

        dummy.position.set(x, y, z);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        this.swarmMesh.setMatrixAt(i, dummy.matrix);
      }
      this.swarmMesh.instanceMatrix.needsUpdate = true;

      // Animate the up-to-36 physical fireflies inside the explorer's glass jar
      for (let i = 0; i < this.collectedJarCount; i++) {
        const u = this.jarUnits[i];
        const d = u.userData;
        const ang = time * d.speed + d.phase;
        u.position.set(
          Math.cos(ang) * d.orbitR,
          d.orbitY + Math.sin(time * 2.7 + d.phase) * 0.022,
          Math.sin(ang) * d.orbitR
        );
        u.rotation.y = -ang + Math.PI * 0.5;
        const flap = Math.sin(time * 22.0 + d.phase) * 0.55;
        d.wingL.rotation.z = flap;
        d.wingR.rotation.z = -flap;
      }
    }
  }

  global.FireflySimulation = FireflySimulation;
})(window);
