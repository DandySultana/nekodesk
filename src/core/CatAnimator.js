import * as THREE from 'three';
import { CAT_STATES } from './constants.js';

function damp(current, target, lambda, dt) {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export class CatAnimator {
  constructor(catModel) {
    this.cat = catModel;
    this.time = 0;
    this.walkPhase = 0;
    this.stateTime = 0;
    this.currentState = CAT_STATES.IDLE;

    // Blink scheduler
    this.nextBlinkIn = 2.5 + Math.random() * 2.5;
    this.blinkTimer = 0;
    this.isBlinking = false;

    // Ear twitch scheduler
    this.nextEarTwitch = 3.0 + Math.random() * 4.0;
    this.earTwitchTimer = 0;
    this.earTwitchSide = 1;

    // Landing squash-stretch impulse
    this.squashImpulse = 0;

    // Look-at target in cat local space (angles)
    this.headYaw = 0;
    this.headPitch = 0;
    this.targetHeadYaw = 0;
    this.targetHeadPitch = 0;
    this.lookAtEnabled = true;

    // Drag pendulum swing
    this.dragSwingX = 0;
    this.dragSwingZ = 0;

    // Sit paw-lick timer
    this.lickCycle = 0;
  }

  setState(newState) {
    if (this.currentState !== newState) {
      this.currentState = newState;
      this.stateTime = 0;
    }
  }

  triggerLandingSquash(intensity = 1.0) {
    this.squashImpulse = Math.min(1.4, Math.max(this.squashImpulse, intensity));
  }

  setLookTarget(worldCursorPos, catWorldPos, catYaw) {
    // Convert world direction from cat head to cursor into cat-local yaw & pitch
    const dx = worldCursorPos.x - catWorldPos.x;
    const dy = worldCursorPos.y - (catWorldPos.y + 0.65);
    const dz = worldCursorPos.z - catWorldPos.z;

    const cosY = Math.cos(-catYaw);
    const sinY = Math.sin(-catYaw);
    const localX = dx * cosY - dz * sinY;
    const localZ = dx * sinY + dz * cosY;

    const distXZ = Math.max(0.15, Math.hypot(localX, localZ));
    let yaw = Math.atan2(localX, Math.max(0.05, localZ));
    let pitch = -Math.atan2(dy, distXZ);

    // Clamp natural feline neck flexibility
    yaw = THREE.MathUtils.clamp(yaw, -0.95, 0.95);
    pitch = THREE.MathUtils.clamp(pitch, -0.58, 0.52);

    this.targetHeadYaw = yaw;
    this.targetHeadPitch = pitch;

    // Eye pupils look slightly further ahead of neck
    this.cat.eyeTargetLocal.set(
      THREE.MathUtils.clamp(localX / (distXZ + 0.4), -1, 1),
      THREE.MathUtils.clamp(dy / (distXZ + 0.6), -1, 1)
    );
  }

  update(dt, context) {
    const {
      state,
      speed = 0,
      velocity = new THREE.Vector3(),
      jumpHeight = 0,
      dragAccel = new THREE.Vector2(),
      pushDir = new THREE.Vector2(1, 0),
      scrollDir = 1,
      scrollEnergy = 0,
    } = context;

    this.setState(state);
    this.time += dt;
    this.stateTime += dt;

    // Advance gait phase smoothly proportional to speed
    const gaitSpeed = state === CAT_STATES.ZOOMIES ? 16 : state === CAT_STATES.RUN ? 11.5 : 6.8;
    const effectiveSpeed = Math.max(speed, state === CAT_STATES.RUN ? 2.5 : state === CAT_STATES.ZOOMIES ? 4.2 : 0);
    if (state === CAT_STATES.WALK || state === CAT_STATES.RUN || state === CAT_STATES.ZOOMIES) {
      this.walkPhase += dt * (gaitSpeed * (0.45 + 0.25 * Math.min(effectiveSpeed, 6)));
    }

    // Squash-stretch decay
    if (this.squashImpulse > 0.001) {
      this.squashImpulse = damp(this.squashImpulse, 0, 10, dt);
    } else {
      this.squashImpulse = 0;
    }

    // Natural eye blink update
    this._updateBlink(dt, state);
    // Natural ear twitch
    this._updateEarTwitch(dt);

    // Pose target dictionary (blended smoothly every frame!)
    const pose = this._computeTargetPose(state, speed, jumpHeight, dragAccel, pushDir, scrollDir, scrollEnergy, dt);

    // Smoothly blend body, neck, head, ears, legs
    const blend = 11.0;
    const cat = this.cat;

    // Body position & orientation
    cat.bodyPivot.position.y = damp(cat.bodyPivot.position.y, pose.bodyY, blend, dt);
    cat.bodyPivot.position.z = damp(cat.bodyPivot.position.z, pose.bodyZ, blend, dt);
    cat.bodyPivot.rotation.x = damp(cat.bodyPivot.rotation.x, pose.bodyPitch, blend, dt);
    cat.bodyPivot.rotation.y = damp(cat.bodyPivot.rotation.y, pose.bodyYaw, blend, dt);
    cat.bodyPivot.rotation.z = damp(cat.bodyPivot.rotation.z, pose.bodyRoll, blend, dt);

    // Squash-stretch + breathing
    const breath = Math.sin(this.time * (state === CAT_STATES.SLEEP ? 1.5 : 2.8)) * 0.018;
    const sqY = 1.0 - this.squashImpulse * 0.24 + breath;
    const sqXZ = 1.0 + this.squashImpulse * 0.14 - breath * 0.4;
    cat.bodyPivot.scale.x = damp(cat.bodyPivot.scale.x, pose.scaleX * sqXZ, 14, dt);
    cat.bodyPivot.scale.y = damp(cat.bodyPivot.scale.y, pose.scaleY * sqY, 14, dt);
    cat.bodyPivot.scale.z = damp(cat.bodyPivot.scale.z, pose.scaleZ * sqXZ, 14, dt);

    // Neck & Head with look-at blend
    cat.neckPivot.position.y = damp(cat.neckPivot.position.y, pose.neckY, blend, dt);
    cat.neckPivot.position.z = damp(cat.neckPivot.position.z, pose.neckZ, blend, dt);
    cat.neckPivot.rotation.x = damp(cat.neckPivot.rotation.x, pose.neckPitch, blend, dt);
    cat.neckPivot.rotation.y = damp(cat.neckPivot.rotation.y, pose.neckYaw, blend, dt);

    const lookWeight = pose.lookWeight;
    const desiredHeadYaw = pose.headYaw + this.targetHeadYaw * lookWeight;
    const desiredHeadPitch = pose.headPitch + this.targetHeadPitch * lookWeight;
    this.headYaw = damp(this.headYaw, desiredHeadYaw, 10, dt);
    this.headPitch = damp(this.headPitch, desiredHeadPitch, 10, dt);

    cat.headPivot.rotation.y = this.headYaw;
    cat.headPivot.rotation.x = this.headPitch;
    cat.headPivot.rotation.z = damp(cat.headPivot.rotation.z, pose.headRoll, blend, dt);

    // Ears (base pose + subtle twitch)
    const twitchVal = this.earTwitchTimer > 0 ? Math.sin(this.earTwitchTimer * 36) * 0.22 : 0;
    const earLT = this.earTwitchSide > 0 ? twitchVal : 0;
    const earRT = this.earTwitchSide < 0 ? twitchVal : 0;
    cat.earL.rotation.x = damp(cat.earL.rotation.x, pose.earPitch + earLT * 0.5, 14, dt);
    cat.earL.rotation.z = damp(cat.earL.rotation.z, -0.34 - pose.earFlat + earLT, 14, dt);
    cat.earR.rotation.x = damp(cat.earR.rotation.x, pose.earPitch + earRT * 0.5, 14, dt);
    cat.earR.rotation.z = damp(cat.earR.rotation.z, 0.34 + pose.earFlat - earRT, 14, dt);

    // Legs (4 articulated limbs)
    for (const key of ['FL', 'FR', 'BL', 'BR']) {
      const leg = cat.legs[key];
      const lp = pose.legs[key];
      leg.hip.rotation.x = damp(leg.hip.rotation.x, lp.hipX, 15, dt);
      leg.hip.rotation.z = damp(leg.hip.rotation.z, lp.hipZ || 0, 15, dt);
      leg.knee.rotation.x = damp(leg.knee.rotation.x, lp.kneeX, 15, dt);
    }

    // Spring-damper segmented tail physics!
    this._updateTail(dt, pose, velocity);

    // Expressions: happy squint, pupil dilation, fur puff
    cat.happySquint = damp(cat.happySquint, pose.happySquint, 10, dt);
    cat.pupilDilation = damp(cat.pupilDilation, pose.pupilDilation, 8, dt);
    cat.puffAmount = damp(cat.puffAmount, pose.puff, 10, dt);

    cat.updateVisualEffects(dt, velocity, jumpHeight);
  }

  _updateBlink(dt, state) {
    if (state === CAT_STATES.SLEEP) {
      this.cat.blinkAmount = damp(this.cat.blinkAmount, 1.0, 6, dt);
      return;
    }

    if (this.isBlinking) {
      this.blinkTimer += dt;
      const dur = 0.16;
      const p = this.blinkTimer / dur;
      if (p >= 1) {
        this.isBlinking = false;
        this.cat.blinkAmount = 0;
        this.nextBlinkIn = 2.4 + Math.random() * 3.6;
      } else {
        this.cat.blinkAmount = Math.sin(p * Math.PI);
      }
    } else {
      this.nextBlinkIn -= dt;
      if (this.nextBlinkIn <= 0) {
        this.isBlinking = true;
        this.blinkTimer = 0;
      } else {
        this.cat.blinkAmount = damp(this.cat.blinkAmount, 0, 16, dt);
      }
    }
  }

  _updateEarTwitch(dt) {
    if (this.earTwitchTimer > 0) {
      this.earTwitchTimer = Math.max(0, this.earTwitchTimer - dt);
    } else {
      this.nextEarTwitch -= dt;
      if (this.nextEarTwitch <= 0) {
        this.earTwitchTimer = 0.22;
        this.earTwitchSide = Math.random() > 0.5 ? 1 : -1;
        this.nextEarTwitch = 2.8 + Math.random() * 5.0;
      }
    }
  }

  _updateTail(dt, pose, velocity) {
    const segs = this.cat.tailSegments;
    const springs = this.cat.tailSpring;
    const stiffness = 42.0;
    const damping = 7.2;

    for (let i = 0; i < segs.length; i++) {
      const t = i / (segs.length - 1);
      // Desired graceful curve per state
      const targetRx = pose.tailBasePitch + pose.tailCurlX * (0.25 + t * 0.75) +
        Math.sin(this.time * pose.tailFreq - i * 0.55) * pose.tailWaveX * (0.3 + t);
      const targetRy = pose.tailCurlY * (0.35 + t * 0.65) +
        Math.sin(this.time * pose.tailFreq - i * 0.65) * pose.tailWaveY * (0.25 + t * 0.9);

      // Spring integration with slight velocity lag
      const s = springs[i];
      const inertiaY = THREE.MathUtils.clamp(-velocity.x * 0.04, -0.35, 0.35);
      const ax = (targetRx - s.rx) * stiffness - s.vx * damping;
      const ay = (targetRy + inertiaY - s.ry) * stiffness - s.vy * damping;
      s.vx += ax * dt;
      s.vy += ay * dt;
      s.rx += s.vx * dt;
      s.ry += s.vy * dt;

      segs[i].rotation.x = THREE.MathUtils.clamp(s.rx, -1.25, 1.35);
      segs[i].rotation.y = THREE.MathUtils.clamp(s.ry, -1.25, 1.25);
    }
  }

  _computeTargetPose(state, speed, jumpHeight, dragAccel, pushDir, scrollDir, scrollEnergy, dt) {
    const t = this.time;
    const st = this.stateTime;

    // Default neutral standing pose
    const p = {
      bodyY: 0.43,
      bodyZ: 0,
      bodyPitch: 0,
      bodyYaw: 0,
      bodyRoll: 0,
      scaleX: 1,
      scaleY: 1,
      scaleZ: 1,
      neckY: 0.16,
      neckZ: 0.34,
      neckPitch: 0,
      neckYaw: 0,
      headYaw: 0,
      headPitch: 0,
      headRoll: 0,
      lookWeight: 0.85,
      earPitch: 0.08,
      earFlat: 0,
      happySquint: 0,
      pupilDilation: 1.0,
      puff: 0,
      tailBasePitch: 0.42,
      tailCurlX: 0.14,
      tailCurlY: 0,
      tailWaveX: 0.06,
      tailWaveY: 0.14,
      tailFreq: 2.2,
      legs: {
        FL: { hipX: 0, hipZ: 0, kneeX: 0 },
        FR: { hipX: 0, hipZ: 0, kneeX: 0 },
        BL: { hipX: 0, hipZ: 0, kneeX: 0 },
        BR: { hipX: 0, hipZ: 0, kneeX: 0 },
      },
    };

    switch (state) {
      case CAT_STATES.IDLE: {
        p.bodyY = 0.43 + Math.sin(t * 2.4) * 0.008;
        p.headRoll = Math.sin(t * 0.9) * 0.05;
        p.tailBasePitch = 0.45;
        p.tailCurlX = 0.16;
        p.tailWaveY = 0.18;
        p.tailFreq = 2.0;
        break;
      }

      case CAT_STATES.OBSERVE: {
        // Curious attentive stance from reference video ("Mengamati")
        p.bodyY = 0.39;
        p.bodyPitch = 0.12;
        p.neckPitch = -0.10;
        p.headRoll = Math.sin(st * 1.4) * 0.14;
        p.earPitch = 0.24; // perked forward
        p.pupilDilation = 1.28;
        p.lookWeight = 1.0;
        p.tailBasePitch = 0.35;
        p.tailWaveY = 0.34;
        p.tailFreq = 4.6; // curious tip swish
        p.legs.FL = { hipX: -0.22, kneeX: 0.32 };
        p.legs.FR = { hipX: -0.22, kneeX: 0.32 };
        p.legs.BL = { hipX: 0.18, kneeX: -0.28 };
        p.legs.BR = { hipX: 0.18, kneeX: -0.28 };
        break;
      }

      case CAT_STATES.WALK: {
        const w = this.walkPhase;
        p.bodyY = 0.43 + Math.abs(Math.sin(w)) * 0.025;
        p.bodyRoll = Math.sin(w) * 0.045;
        p.bodyPitch = Math.cos(w * 2) * 0.025;
        p.lookWeight = 0.55;
        p.tailBasePitch = 0.32;
        p.tailWaveY = 0.22;
        p.tailFreq = 3.6;

        const stride = 0.52;
        p.legs.FL = { hipX: Math.sin(w) * stride, kneeX: Math.max(0, -Math.cos(w)) * 0.55 };
        p.legs.BR = { hipX: Math.sin(w + 0.4) * stride, kneeX: Math.max(0, Math.cos(w + 0.4)) * 0.45 };
        p.legs.FR = { hipX: Math.sin(w + Math.PI) * stride, kneeX: Math.max(0, -Math.cos(w + Math.PI)) * 0.55 };
        p.legs.BL = { hipX: Math.sin(w + Math.PI + 0.4) * stride, kneeX: Math.max(0, Math.cos(w + Math.PI + 0.4)) * 0.45 };
        break;
      }

      case CAT_STATES.RUN:
      case CAT_STATES.ZOOMIES: {
        const isZoom = state === CAT_STATES.ZOOMIES;
        const w = this.walkPhase;
        const amp = isZoom ? 0.95 : 0.78;
        p.bodyY = 0.45 + Math.sin(w) * (isZoom ? 0.095 : 0.068);
        p.bodyPitch = Math.cos(w) * (isZoom ? 0.24 : 0.16);
        p.bodyRoll = isZoom ? Math.sin(t * 7) * 0.18 : Math.sin(w * 0.5) * 0.06;
        p.neckPitch = -p.bodyPitch * 0.65; // stabilized head while galloping
        p.earFlat = isZoom ? 0.35 : 0.12;
        p.pupilDilation = isZoom ? 1.38 : 1.18;
        p.lookWeight = isZoom ? 0.35 : 0.5;
        p.tailBasePitch = 0.12; // streaming behind
        p.tailCurlX = 0.04;
        p.tailWaveX = 0.16;
        p.tailWaveY = isZoom ? 0.42 : 0.2;
        p.tailFreq = isZoom ? 9.0 : 5.5;

        // Bounding rotary gallop: front pair slightly offset, hind pair opposite
        p.legs.FL = { hipX: Math.sin(w) * amp, kneeX: Math.max(0, -Math.cos(w)) * 0.75 };
        p.legs.FR = { hipX: Math.sin(w + 0.45) * amp, kneeX: Math.max(0, -Math.cos(w + 0.45)) * 0.75 };
        p.legs.BL = { hipX: Math.sin(w + Math.PI) * amp, kneeX: Math.max(0, Math.cos(w + Math.PI)) * 0.7 };
        p.legs.BR = { hipX: Math.sin(w + Math.PI + 0.45) * amp, kneeX: Math.max(0, Math.cos(w + Math.PI + 0.45)) * 0.7 };
        break;
      }

      case CAT_STATES.SIT: {
        // Graceful sitting pose from reference video ("Duduk")
        p.bodyY = 0.37;
        p.bodyPitch = -0.44;
        p.neckY = 0.20;
        p.neckZ = 0.30;
        p.neckPitch = 0.40; // keeps head upright!
        p.lookWeight = 0.95;

        // Occasional cute paw-lick cycle while sitting
        const lickPhase = (st % 8.5);
        const isLicking = lickPhase > 6.4 && lickPhase < 8.0;
        if (isLicking) {
          const lWave = Math.sin((lickPhase - 6.4) * 9.0);
          p.lookWeight = 0.1;
          p.headPitch = 0.42 + lWave * 0.12;
          p.headYaw = 0.26;
          p.happySquint = 0.55;
          p.legs.FL = { hipX: -0.95 + lWave * 0.12, hipZ: -0.18, kneeX: 1.05 };
        } else {
          p.legs.FL = { hipX: 0.38, hipZ: -0.06, kneeX: 0.06 };
        }
        p.legs.FR = { hipX: 0.38, hipZ: 0.06, kneeX: 0.06 };
        p.legs.BL = { hipX: -0.68, hipZ: 0.15, kneeX: 1.25 };
        p.legs.BR = { hipX: -0.68, hipZ: -0.15, kneeX: 1.25 };

        // Tail gracefully curling up/around
        p.tailBasePitch = 0.28;
        p.tailCurlX = 0.18;
        p.tailCurlY = 0.14;
        p.tailWaveY = 0.22;
        p.tailFreq = 1.9;
        break;
      }

      case CAT_STATES.SLEEP: {
        // Curled up cozy donut sleep pose from reference video ("Tidur")
        p.bodyY = 0.23;
        p.bodyPitch = 0.06;
        p.bodyYaw = 0.22;
        p.scaleX = 1.06;
        p.scaleY = 0.88;
        p.scaleZ = 0.94;
        p.neckY = 0.06;
        p.neckZ = 0.33;
        p.neckPitch = 0.22;
        p.neckYaw = -0.32;
        p.headPitch = 0.24;
        p.headYaw = -0.25;
        p.headRoll = 0.22;
        p.lookWeight = 0.0;
        p.earFlat = 0.12;
        p.legs.FL = { hipX: -1.05, hipZ: -0.25, kneeX: 1.45 };
        p.legs.FR = { hipX: -1.05, hipZ: 0.25, kneeX: 1.45 };
        p.legs.BL = { hipX: -1.12, hipZ: 0.22, kneeX: 1.55 };
        p.legs.BR = { hipX: -1.12, hipZ: -0.22, kneeX: 1.55 };
        // Tail wrapped snugly around side
        p.tailBasePitch = -0.08;
        p.tailCurlX = 0.02;
        p.tailCurlY = 0.44;
        p.tailWaveX = 0.01;
        p.tailWaveY = 0.02;
        p.tailFreq = 0.8;
        break;
      }

      case CAT_STATES.PUSH: {
        // Pushing forward with BOTH front paws (Dorong kanan/kiri/atas/bawah from video!)
        const effort = Math.sin(st * 11.0);
        p.bodyY = 0.40 + effort * 0.018;
        p.bodyZ = 0.06 + effort * 0.035;
        p.bodyPitch = 0.24 + effort * 0.05; // leaning forward pushing!
        p.neckPitch = -0.18;
        p.earFlat = 0.22;
        p.lookWeight = 0.4;
        p.pupilDilation = 1.15;
        // Both front paws raised forward pressed against wall/selection
        p.legs.FL = { hipX: -1.28 + effort * 0.12, hipZ: -0.08, kneeX: 0.22 };
        p.legs.FR = { hipX: -1.28 - effort * 0.12, hipZ: 0.08, kneeX: 0.22 };
        // Hind legs braced stepping for traction
        p.legs.BL = { hipX: 0.48 + effort * 0.22, kneeX: -0.25 };
        p.legs.BR = { hipX: 0.48 - effort * 0.22, kneeX: -0.25 };
        p.tailBasePitch = 0.36;
        p.tailWaveY = 0.36;
        p.tailFreq = 6.5;
        break;
      }

      case CAT_STATES.PULL: {
        // Pulling back with hooked paws (Tarik from video!)
        const tug = Math.sin(st * 10.0);
        p.bodyY = 0.37 + Math.abs(tug) * 0.02;
        p.bodyZ = -0.08 - tug * 0.04;
        p.bodyPitch = -0.26 - tug * 0.06; // leaning back pulling!
        p.neckPitch = 0.22;
        p.earFlat = 0.25;
        p.lookWeight = 0.45;
        // Front paws reached forward hooking & tugging
        p.legs.FL = { hipX: -1.05 + tug * 0.18, hipZ: -0.06, kneeX: 0.65 };
        p.legs.FR = { hipX: -1.05 + tug * 0.18, hipZ: 0.06, kneeX: 0.65 };
        // Hind legs dug in
        p.legs.BL = { hipX: -0.35 + tug * 0.18, kneeX: 0.55 };
        p.legs.BR = { hipX: -0.35 - tug * 0.18, kneeX: 0.55 };
        p.tailBasePitch = 0.22;
        p.tailWaveY = 0.32;
        p.tailFreq = 6.0;
        break;
      }

      case CAT_STATES.SWAT: {
        // Playful paw tap / batting ("Menepuk" from reference video!)
        const cycle = (st * 2.8) % 1.0;
        let pawLift = 0;
        let pawSwipe = 0;
        if (cycle < 0.35) {
          // Cute anticipation wind-up
          pawLift = (cycle / 0.35) * -1.45;
          pawSwipe = (cycle / 0.35) * 0.25;
        } else if (cycle < 0.58) {
          // Quick playful bat forward!
          const s = (cycle - 0.35) / 0.23;
          pawLift = THREE.MathUtils.lerp(-1.45, -0.55, s);
          pawSwipe = THREE.MathUtils.lerp(0.25, -0.35, s);
        } else {
          // Recover
          const s = (cycle - 0.58) / 0.42;
          pawLift = THREE.MathUtils.lerp(-0.55, 0.2, s);
          pawSwipe = THREE.MathUtils.lerp(-0.35, 0, s);
        }
        p.bodyY = 0.39;
        p.bodyPitch = -0.34;
        p.bodyRoll = -0.09;
        p.neckPitch = 0.32;
        p.pupilDilation = 1.32;
        p.lookWeight = 0.9;
        p.legs.FL = { hipX: pawLift, hipZ: pawSwipe, kneeX: 0.45 };
        p.legs.FR = { hipX: 0.34, kneeX: 0.08 };
        p.legs.BL = { hipX: -0.55, kneeX: 1.05 };
        p.legs.BR = { hipX: -0.55, kneeX: 1.05 };
        p.tailBasePitch = 0.38;
        p.tailWaveY = 0.38;
        p.tailFreq = 5.2;
        break;
      }

      case CAT_STATES.POUNCE: {
        if (st < 0.28) {
          // Cute butt-wiggle crouch anticipation!
          const wiggle = Math.sin(st * 36) * 0.16;
          p.bodyY = 0.31;
          p.bodyPitch = 0.22;
          p.bodyRoll = wiggle;
          p.scaleY = 0.86;
          p.scaleZ = 1.08;
          p.earFlat = 0.2;
          p.pupilDilation = 1.42;
          p.legs.FL = { hipX: -0.55, kneeX: 0.95 };
          p.legs.FR = { hipX: -0.55, kneeX: 0.95 };
          p.legs.BL = { hipX: 0.45, kneeX: -0.65 };
          p.legs.BR = { hipX: 0.45, kneeX: -0.65 };
          p.tailBasePitch = 0.18;
          p.tailWaveY = 0.55;
          p.tailFreq = 11.0;
        } else {
          // Mid-air pounce arc with front paws reaching to catch cursor!
          p.bodyY = 0.48;
          p.bodyPitch = -0.18 + Math.min(0.45, (st - 0.28) * 1.1);
          p.scaleZ = 1.14;
          p.scaleY = 0.92;
          p.pupilDilation = 1.4;
          p.legs.FL = { hipX: -1.35, hipZ: -0.14, kneeX: 0.2 };
          p.legs.FR = { hipX: -1.35, hipZ: 0.14, kneeX: 0.2 };
          p.legs.BL = { hipX: 0.95, kneeX: -0.2 };
          p.legs.BR = { hipX: 0.95, kneeX: -0.2 };
          p.tailBasePitch = 0.05;
        }
        break;
      }

      case CAT_STATES.JUMP:
      case CAT_STATES.FALL: {
        const isFall = state === CAT_STATES.FALL;
        p.bodyY = 0.45;
        p.bodyPitch = isFall ? 0.24 : -0.28;
        p.scaleY = 1.08;
        p.scaleZ = 0.95;
        p.pupilDilation = 1.25;
        p.legs.FL = { hipX: isFall ? -0.45 : -0.85, kneeX: 0.35 };
        p.legs.FR = { hipX: isFall ? -0.45 : -0.85, kneeX: 0.35 };
        p.legs.BL = { hipX: isFall ? 0.45 : 0.85, kneeX: -0.2 };
        p.legs.BR = { hipX: isFall ? 0.45 : 0.85, kneeX: -0.2 };
        p.tailBasePitch = 0.18;
        p.tailWaveY = 0.35;
        p.tailFreq = 8.0;
        break;
      }

      case CAT_STATES.STARTLED: {
        // Arched-back Halloween cat hop + puffed fur!
        p.bodyY = 0.50;
        p.scaleY = 1.15;
        p.scaleZ = 0.84;
        p.earFlat = 0.58;
        p.pupilDilation = 1.45;
        p.puff = 1.0;
        p.legs.FL = { hipX: -0.18, kneeX: 0.08 };
        p.legs.FR = { hipX: -0.18, kneeX: 0.08 };
        p.legs.BL = { hipX: 0.18, kneeX: -0.08 };
        p.legs.BR = { hipX: 0.18, kneeX: -0.08 };
        p.tailBasePitch = 0.72; // straight vertical bottle-brush tail!
        p.tailCurlX = -0.08;
        p.tailWaveY = 0.15;
        p.tailFreq = 12.0;
        break;
      }

      case CAT_STATES.PET: {
        // Blissful petting — happy crescent eyes, purr vibration, head nuzzle!
        const purr = Math.sin(t * 28.0) * 0.008;
        p.bodyY = 0.38 + purr;
        p.bodyPitch = -0.28;
        p.neckPitch = 0.22;
        p.headPitch = -0.16 + Math.sin(t * 3.2) * 0.08;
        p.headRoll = Math.sin(t * 2.4) * 0.22;
        p.happySquint = 1.0;
        p.lookWeight = 0.35;
        p.earFlat = 0.14;
        p.legs.FL = { hipX: 0.26, kneeX: 0.05 };
        p.legs.FR = { hipX: 0.26, kneeX: 0.05 };
        p.legs.BL = { hipX: -0.55, kneeX: 1.05 };
        p.legs.BR = { hipX: -0.55, kneeX: 1.05 };
        p.tailBasePitch = 0.52;
        p.tailCurlX = 0.22;
        p.tailWaveY = 0.32;
        p.tailFreq = 3.5;
        break;
      }

      case CAT_STATES.DRAG: {
        // Lifted by the scruff! Pendulum swing + dangling legs!
        this.dragSwingX = damp(this.dragSwingX, THREE.MathUtils.clamp(-dragAccel.x * 0.15, -0.55, 0.55), 8, dt);
        this.dragSwingZ = damp(this.dragSwingZ, THREE.MathUtils.clamp(-dragAccel.y * 0.12, -0.4, 0.4), 8, dt);

        p.bodyY = 0.48;
        p.bodyPitch = 0.45 + this.dragSwingZ;
        p.bodyRoll = this.dragSwingX;
        p.scaleY = 1.12;
        p.scaleX = 0.92;
        p.neckPitch = -0.35;
        p.earFlat = 0.32;
        p.pupilDilation = 1.32;
        p.lookWeight = 0.5;
        // Cute dangling & softly kicking legs
        const kick = Math.sin(t * 8.5) * 0.18;
        p.legs.FL = { hipX: 0.55 + kick, hipZ: -0.15, kneeX: 0.25 };
        p.legs.FR = { hipX: 0.55 - kick, hipZ: 0.15, kneeX: 0.25 };
        p.legs.BL = { hipX: 0.65 - kick * 0.8, hipZ: 0.1, kneeX: 0.18 };
        p.legs.BR = { hipX: 0.65 + kick * 0.8, hipZ: -0.1, kneeX: 0.18 };
        p.tailBasePitch = -0.35;
        p.tailWaveY = 0.25;
        p.tailFreq = 4.0;
        break;
      }

      case CAT_STATES.EAT: {
        // Eating a fish treat! Head bobs down munching happily
        const munch = Math.sin(t * 14.0);
        p.bodyY = 0.38;
        p.bodyPitch = 0.26;
        p.neckPitch = 0.34 + munch * 0.12;
        p.headPitch = 0.22 + munch * 0.1;
        p.happySquint = 0.72;
        p.lookWeight = 0.0;
        p.legs.FL = { hipX: -0.25, hipZ: -0.08, kneeX: 0.35 };
        p.legs.FR = { hipX: -0.25, hipZ: 0.08, kneeX: 0.35 };
        p.tailBasePitch = 0.5;
        p.tailWaveY = 0.38;
        p.tailFreq = 5.0;
        break;
      }

      case CAT_STATES.STRETCH: {
        // Morning / wake-up downward-dog stretch!
        p.bodyY = 0.36;
        p.bodyPitch = 0.38; // chest low, rump high!
        p.scaleZ = 1.15;
        p.neckPitch = -0.28;
        p.happySquint = 0.85;
        p.lookWeight = 0.1;
        p.legs.FL = { hipX: -1.18, kneeX: 0.1 };
        p.legs.FR = { hipX: -1.18, kneeX: 0.1 };
        p.legs.BL = { hipX: 0.18, kneeX: -0.1 };
        p.legs.BR = { hipX: 0.18, kneeX: -0.1 };
        p.tailBasePitch = 0.65;
        p.tailCurlX = 0.22;
        break;
      }

      case CAT_STATES.SCROLL_REACT: {
        // Minimalist calm in-place reaction when user scrolls mouse wheel up/down:
        // stays seated quietly in place, nods/glances subtly with scroll direction,
        // gentle alternating tiny paw-tread & soft tail swish (never distracts!).
        const energy = Math.min(1.0, Math.max(0.25, scrollEnergy * 0.45));
        const tread = Math.sin(t * 9.5) * 0.18 * energy;
        const nod = scrollDir * 0.18 * energy; // +1 scroll down -> gentle look down, -1 scroll up -> gentle look up

        p.bodyY = 0.375 + Math.abs(Math.sin(t * 9.5)) * 0.008 * energy;
        p.bodyPitch = -0.40 + nod * 0.18;
        p.neckY = 0.20;
        p.neckZ = 0.30;
        p.neckPitch = 0.36 + nod * 0.35;
        p.headPitch = nod * 0.75;
        p.headRoll = Math.sin(t * 4.2) * 0.06 * energy;
        p.earPitch = scrollDir < 0 ? 0.20 : 0.06;
        p.pupilDilation = 1.08;
        p.lookWeight = 0.65;

        // Subtle rhythmic alternating paw knead in place while seated
        p.legs.FL = { hipX: 0.34 - Math.max(0, tread), hipZ: -0.05, kneeX: 0.1 + Math.max(0, tread) * 0.5 };
        p.legs.FR = { hipX: 0.34 - Math.max(0, -tread), hipZ: 0.05, kneeX: 0.1 + Math.max(0, -tread) * 0.5 };
        p.legs.BL = { hipX: -0.68, hipZ: 0.15, kneeX: 1.25 };
        p.legs.BR = { hipX: -0.68, hipZ: -0.15, kneeX: 1.25 };

        p.tailBasePitch = 0.34;
        p.tailCurlX = 0.16;
        p.tailWaveY = 0.26 * energy + 0.08;
        p.tailFreq = 3.8;
        break;
      }
    }

    return p;
  }
}
