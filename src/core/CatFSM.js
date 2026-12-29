import * as THREE from 'three';
import { CAT_STATES } from './constants.js';

function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function lerpAngle(current, target, t) {
  const diff = normalizeAngle(target - current);
  return current + diff * t;
}

export class CatFSM {
  constructor(catModel, animator, particles, sound) {
    this.cat = catModel;
    this.animator = animator;
    this.particles = particles;
    this.sound = sound;

    // Position in screen-mapped world space (x = horizontal, y = vertical up)
    this.pos = new THREE.Vector2(0, -1.5);
    this.vel = new THREE.Vector2(0, 0);
    this.yaw = 0; // 0 = facing viewer, +PI/2 = right, -PI/2 = left, PI = up/away
    this.targetYaw = 0;

    // Jump / arc / fall vertical offset & velocity
    this.jumpOffset = 0;
    this.jumpVel = 0;

    // World bounds (set by CatApp on resize & taskbar updates)
    this.bounds = {
      left: -6,
      right: 6,
      top: 3.5,
      bottom: -3.2, // taskbar top / floor
    };

    // Cursor tracking
    this.cursorWorld = new THREE.Vector2(0, 0);
    this.prevCursorWorld = new THREE.Vector2(0, 0);
    this.cursorSpeed = 0;
    this.cursorIdleTime = 0;

    // Speed & size multipliers from settings
    this.speedMult = 1.0;
    this.catScale = 1.0;

    // Current FSM state
    this.state = CAT_STATES.IDLE;
    this.stateTimer = 0;
    this.stateDuration = 0;

    // Gesture & interaction state
    this.isDraggingCat = false;
    this.dragAccel = new THREE.Vector2(0, 0);
    this.lastDragPos = new THREE.Vector2(0, 0);

    // Block (drag-select) = PUSH, Unblock (reverse drag / release) = PULL
    this.isGlobalDragSelecting = false;
    this.blockOrigin = new THREE.Vector2(0, 0);
    this.blockMaxDist = 0;
    this.pushDir = new THREE.Vector2(1, 0);

    // Scroll gesture accumulator
    this.scrollEnergy = 0;
    this.scrollDir = 1;

    // Fast mouse shake detector -> Zoomies
    this.shakeReversals = 0;
    this.lastMoveSignX = 0;
    this.shakeDecayTimer = 0;
    this.zoomiesAngle = 0;

    // Pounce target
    this.pounceTarget = new THREE.Vector2(0, 0);
    this.pounceLaunched = false;

    // Pet / rub over cat detector
    this.petRubEnergy = 0;
    this.lastClickTime = 0;

    // Manual preview override (for gesture showcase lab)
    this.overrideTimer = 0;
    this.overrideYaw = null;

    // Particle emission timers
    this.zzzTimer = 0;
    this.heartTimer = 0;
    this.dustTimer = 0;
    this.stepSoundTimer = 0;

    // Edge push timer
    this.edgePushTimer = 0;
  }

  setBounds(left, right, top, bottom) {
    this.bounds.left = left;
    this.bounds.right = right;
    this.bounds.top = top;
    this.bounds.bottom = bottom;
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, left + 0.6, right - 0.6);
    this.pos.y = THREE.MathUtils.clamp(this.pos.y, bottom, top - 0.9);
  }

  setSpeedMultiplier(mult) {
    this.speedMult = THREE.MathUtils.clamp(mult, 0.5, 2.0);
  }

  setCatScale(scale) {
    this.catScale = THREE.MathUtils.clamp(scale, 0.35, 1.8);
  }

  _enterState(nextState, duration = 0) {
    if (this.state === nextState && duration === 0) return;
    this.state = nextState;
    this.stateTimer = 0;
    this.stateDuration = duration;
    this.animator.setState(nextState);
  }

  // Called from tray / menu / web lab
  callToCursor() {
    this.overrideTimer = 0;
    this.cursorIdleTime = 0;
    this.sound.playMeow(1.05);
    this.particles.spawnSparkle(this.pos.x, this.pos.y);
    this._enterState(CAT_STATES.RUN);
  }

  toggleSleep() {
    this.overrideTimer = 0;
    if (this.state === CAT_STATES.SLEEP) {
      this._enterState(CAT_STATES.STRETCH, 1.4);
      this.sound.playMeow(0.92);
    } else {
      this.vel.set(0, 0);
      this._enterState(CAT_STATES.SLEEP);
    }
  }

  triggerPet() {
    this.overrideTimer = 0;
    this.vel.set(0, 0);
    this._enterState(CAT_STATES.PET, 2.4);
    this.particles.spawnHeart(this.pos.x, this.pos.y);
    this.sound.playPurr();
  }

  feedFish(targetX = null) {
    this.overrideTimer = 0;
    const fx = targetX !== null
      ? THREE.MathUtils.clamp(targetX, this.bounds.left + 1.0, this.bounds.right - 1.0)
      : THREE.MathUtils.clamp(this.pos.x + (Math.random() > 0.5 ? 2.2 : -2.2), this.bounds.left + 1.0, this.bounds.right - 1.0);
    const startY = Math.min(this.bounds.top - 0.5, this.bounds.bottom + 3.2);
    this.particles.spawnFish(fx, startY, this.bounds.bottom);
    this.sound.playMeow(1.18);
    if (this.state === CAT_STATES.SLEEP) {
      this._enterState(CAT_STATES.RUN);
    }
  }

  forceGesture(state, duration = 3.2, yawOverride = null) {
    this.overrideTimer = duration;
    this.overrideYaw = yawOverride;
    this.vel.set(0, 0);
    this._enterState(state, duration);
    if (state === CAT_STATES.PET) this.particles.spawnHeart(this.pos.x, this.pos.y);
    if (state === CAT_STATES.STARTLED) {
      this.jumpVel = 6.5;
      this.particles.spawnSparkle(this.pos.x, this.pos.y);
    }
    if (state === CAT_STATES.SLEEP) this.particles.spawnZzz(this.pos.x, this.pos.y);
  }

  // --- Input Hooks ---

  onCursorMove(worldX, worldY, dt = 0.016) {
    const dx = worldX - this.cursorWorld.x;
    const dy = worldY - this.cursorWorld.y;
    const moveDist = Math.hypot(dx, dy);

    this.prevCursorWorld.copy(this.cursorWorld);
    this.cursorWorld.set(worldX, worldY);

    if (moveDist > 0.015) {
      this.cursorSpeed = moveDist / Math.max(dt, 0.008);
      this.cursorIdleTime = 0;

      // Wake up from sleep if cursor moves near or briskly
      if (this.state === CAT_STATES.SLEEP && this.overrideTimer <= 0) {
        const distToCat = this.pos.distanceTo(this.cursorWorld);
        if (distToCat < 2.4 || moveDist > 0.35) {
          const hour = new Date().getHours();
          if (hour >= 5 && hour <= 10 && this.stateTimer > 6) {
            this._enterState(CAT_STATES.STRETCH, 1.35);
          } else {
            this._enterState(CAT_STATES.OBSERVE, 0.7);
          }
          this.sound.playMeow(0.95);
        }
      }

      // Fast back-and-forth mouse shake detector -> Zoomies!
      if (Math.abs(dx) > 0.28) {
        const signX = Math.sign(dx);
        if (this.lastMoveSignX !== 0 && signX !== this.lastMoveSignX) {
          this.shakeReversals++;
          this.shakeDecayTimer = 0.55;
          if (this.shakeReversals >= 4 && !this.isDraggingCat && this.overrideTimer <= 0) {
            this.shakeReversals = 0;
            this._enterState(CAT_STATES.ZOOMIES, 3.0);
            this.sound.playMeow(1.25);
            this.particles.spawnSparkle(this.pos.x, this.pos.y);
          }
        }
        this.lastMoveSignX = signX;
      }

      // Petting by gently rubbing cursor across cat
      const distToCat = this.pos.distanceTo(this.cursorWorld);
      if (distToCat < 0.85 && !this.isDraggingCat && !this.isGlobalDragSelecting && this.overrideTimer <= 0) {
        this.petRubEnergy += moveDist;
        if (this.petRubEnergy > 1.25) {
          this.petRubEnergy = 0;
          this._enterState(CAT_STATES.PET, 1.8);
          this.particles.spawnHeart(this.pos.x, this.pos.y);
          this.sound.playPurr();
        }
      }
    }

    // Handle active cat drag
    if (this.isDraggingCat) {
      const dragDx = worldX - this.lastDragPos.x;
      const dragDy = worldY - this.lastDragPos.y;
      this.dragAccel.set(dragDx / Math.max(dt, 0.01), dragDy / Math.max(dt, 0.01));
      this.lastDragPos.set(worldX, worldY);
      this.pos.set(
        THREE.MathUtils.clamp(worldX, this.bounds.left + 0.5, this.bounds.right - 0.5),
        THREE.MathUtils.clamp(worldY - 0.45, this.bounds.bottom, this.bounds.top - 0.7)
      );
      this.vel.set(0, 0);
      return;
    }

    // Handle global drag-selection (BLOCK = PUSH, UNBLOCK = PULL) just like reference video!
    if (this.isGlobalDragSelecting && this.overrideTimer <= 0) {
      const dragVecX = worldX - this.blockOrigin.x;
      const dragVecY = worldY - this.blockOrigin.y;
      const dragDist = Math.hypot(dragVecX, dragVecY);

      if (dragDist > 0.32) {
        if (dragDist >= this.blockMaxDist - 0.06) {
          // Expanding selection (nge-block!) -> PUSH in the direction of selection!
          this.blockMaxDist = dragDist;
          this.pushDir.set(dragVecX, dragVecY).normalize();
          this._enterState(CAT_STATES.PUSH, 0.45);
          // Position cat right behind cursor pushing it along!
          const targetX = worldX - this.pushDir.x * 0.78;
          const targetY = worldY - this.pushDir.y * 0.65;
          this.pos.x = THREE.MathUtils.lerp(this.pos.x, THREE.MathUtils.clamp(targetX, this.bounds.left + 0.5, this.bounds.right - 0.5), 0.25);
          this.pos.y = THREE.MathUtils.lerp(this.pos.y, THREE.MathUtils.clamp(targetY, this.bounds.bottom, this.bounds.top - 0.8), 0.25);
          this.targetYaw = this._dirToYaw(this.pushDir.x, this.pushDir.y);
        } else if (dragDist < this.blockMaxDist - 0.14) {
          // Shrinking / reversing selection (unblock!) -> PULL!
          this.blockMaxDist = dragDist;
          this._enterState(CAT_STATES.PULL, 0.55);
          this.targetYaw = this._dirToYaw(this.pushDir.x, this.pushDir.y);
        }
      }
    }
  }

  onPointerDown(worldX, worldY, button = 0, isOnCat = false) {
    this.cursorWorld.set(worldX, worldY);
    this.cursorIdleTime = 0;
    this.overrideTimer = 0;

    if (button !== 0) return; // right click handled by context menu

    const now = performance.now();
    const isDoubleClick = (now - this.lastClickTime) < 300;
    this.lastClickTime = now;

    if (isOnCat) {
      // Begin potential drag or pet click
      this.isDraggingCat = true;
      this.lastDragPos.set(worldX, worldY);
      this.dragStartPos = new THREE.Vector2(worldX, worldY);
      this.dragMoved = false;
      this.dragAccel.set(0, 0);
      this._enterState(CAT_STATES.DRAG);
      this.sound.playMeow(1.12);
    } else {
      // Global click outside cat: start tracking potential text-block drag
      this.isGlobalDragSelecting = true;
      this.blockOrigin.set(worldX, worldY);
      this.blockMaxDist = 0;

      const dist = this.pos.distanceTo(this.cursorWorld);
      if (isDoubleClick && dist < 2.2) {
        // Sudden double click near cat -> Startled hop + puffed fur!
        this._enterState(CAT_STATES.STARTLED, 0.95);
        this.jumpVel = 6.8;
        this.vel.set((this.pos.x - worldX) * 1.4, 0);
        this.particles.spawnSparkle(this.pos.x, this.pos.y);
        this.sound.playMeow(1.35);
      } else if (dist < 4.5 && dist > 0.75 && this.state !== CAT_STATES.PUSH && this.state !== CAT_STATES.PULL) {
        // Single click near cat -> Pounce!
        this.pounceTarget.set(worldX, worldY);
        this.pounceLaunched = false;
        this.targetYaw = this._dirToYaw(worldX - this.pos.x, worldY - this.pos.y);
        this._enterState(CAT_STATES.POUNCE, 0.88);
      }
    }
  }

  onPointerUp(worldX, worldY) {
    if (this.isDraggingCat) {
      this.isDraggingCat = false;
      const movedDist = this.dragStartPos ? Math.hypot(worldX - this.dragStartPos.x, worldY - this.dragStartPos.y) : 1;

      if (movedDist < 0.18) {
        // Was a click on the cat, not a drag -> ELUS (PET)!
        this.triggerPet();
      } else if (this.pos.y > this.bounds.bottom + 0.15) {
        // Released in the air -> FALL with gravity to taskbar/floor!
        this.vel.set(THREE.MathUtils.clamp(this.dragAccel.x * 0.2, -3.5, 3.5), -0.5);
        this._enterState(CAT_STATES.FALL);
      } else {
        this.animator.triggerLandingSquash(0.7);
        this._enterState(CAT_STATES.IDLE);
      }
      return;
    }

    if (this.isGlobalDragSelecting) {
      const hadBlock = this.blockMaxDist > 0.35;
      this.isGlobalDragSelecting = false;
      if (hadBlock && this.state === CAT_STATES.PUSH) {
        // Unblock release -> short cute PULL reaction then free!
        this._enterState(CAT_STATES.PULL, 0.52);
      }
      this.blockMaxDist = 0;
    }
  }

  onScroll(deltaY) {
    if (this.isDraggingCat || this.overrideTimer > 0) return;
    // Do not rudely wake a sleeping cat or interrupt pushing/eating when user just scrolls a document
    if (this.state === CAT_STATES.SLEEP || this.state === CAT_STATES.PUSH || this.state === CAT_STATES.EAT) {
      return;
    }
    const mag = Math.min(2.0, Math.abs(deltaY) / 110);
    this.scrollEnergy = Math.min(2.4, this.scrollEnergy + mag * 0.85);
    this.scrollDir = deltaY >= 0 ? 1 : -1;

    // Calm minimalist in-place animation (no running across the screen!)
    if (this.state !== CAT_STATES.SCROLL_REACT) {
      this._enterState(CAT_STATES.SCROLL_REACT, 0.55);
    } else {
      this.stateDuration = Math.max(this.stateDuration, this.stateTimer + 0.45);
    }
  }

  _dirToYaw(dx, dy) {
    // Screen X -> right (+PI/2), left (-PI/2); Screen Y -> up (PI), down (0)
    // Note: subtle front bias so cat face remains pleasantly visible!
    return Math.atan2(dx, -dy);
  }

  update(dt) {
    this.stateTimer += dt;
    this.cursorIdleTime += dt;
    this.scrollEnergy = Math.max(0, this.scrollEnergy - dt * 2.2);
    this.petRubEnergy = Math.max(0, this.petRubEnergy - dt * 0.9);

    if (this.shakeDecayTimer > 0) {
      this.shakeDecayTimer -= dt;
      if (this.shakeDecayTimer <= 0) this.shakeReversals = 0;
    }

    // Handle jump vertical arc (for pounce & startled hop)
    if (this.jumpOffset > 0 || this.jumpVel > 0) {
      this.jumpVel -= 22.0 * dt;
      this.jumpOffset += this.jumpVel * dt;
      if (this.jumpOffset <= 0) {
        this.jumpOffset = 0;
        if (Math.abs(this.jumpVel) > 2.5) {
          this.animator.triggerLandingSquash(0.85);
          this.particles.spawnDust(this.pos.x, this.pos.y, 4);
          this.sound.playLand();
        }
        this.jumpVel = 0;
      }
    }

    // Preview override mode (e.g. from Gesture Lab)
    if (this.overrideTimer > 0) {
      this.overrideTimer -= dt;
      if (this.overrideYaw !== null) {
        this.targetYaw = this.overrideYaw;
      }
      this._updateParticlesForState(dt);
      if (this.overrideTimer <= 0) {
        this.overrideYaw = null;
        this._enterState(CAT_STATES.IDLE);
      }
      this._syncTransform(dt);
      return;
    }

    // State Machine logic
    this._stepFSM(dt);

    // Clamp to screen/taskbar bounds (except during custom gravity fall checks)
    this._applyBoundsAndEdgeBehavior(dt);

    // Particles & sound for active state
    this._updateParticlesForState(dt);

    // Apply transform & drive procedural animator
    this._syncTransform(dt);
  }

  _stepFSM(dt) {
    const fishActive = this.particles.fishState.active;

    // Priority 1: Dragging
    if (this.state === CAT_STATES.DRAG) {
      this.targetYaw = 0;
      return;
    }

    // Priority 2: Gravity Fall after being dropped
    if (this.state === CAT_STATES.FALL) {
      this.vel.y -= 18.0 * dt; // Gravity!
      this.pos.x += this.vel.x * dt;
      this.pos.y += this.vel.y * dt;
      this.vel.x *= Math.pow(0.95, dt * 60);
      this.targetYaw = 0;

      if (this.pos.y <= this.bounds.bottom) {
        this.pos.y = this.bounds.bottom;
        this.vel.set(0, 0);
        this.animator.triggerLandingSquash(1.2);
        this.particles.spawnDust(this.pos.x, this.pos.y, 6);
        this.sound.playLand();
        this._enterState(CAT_STATES.IDLE);
      }
      return;
    }

    // Priority 3: Timed expressive states (Startled, Stretch, Pet, Swat, Push, Pull, Pounce)
    if (this.state === CAT_STATES.STARTLED) {
      this.pos.x += this.vel.x * dt;
      this.vel.multiplyScalar(Math.pow(0.88, dt * 60));
      if (this.stateTimer >= this.stateDuration && this.jumpOffset <= 0.01) {
        this._enterState(CAT_STATES.OBSERVE, 1.0);
      }
      return;
    }

    if (this.state === CAT_STATES.STRETCH || this.state === CAT_STATES.PET || this.state === CAT_STATES.SWAT) {
      this.vel.multiplyScalar(Math.pow(0.8, dt * 60));
      this.targetYaw = THREE.MathUtils.clamp(this._dirToYaw(this.cursorWorld.x - this.pos.x, -1.5), -0.7, 0.7);
      if (this.stateTimer >= this.stateDuration) {
        this._enterState(CAT_STATES.SIT);
      }
      return;
    }

    if (this.state === CAT_STATES.PUSH || this.state === CAT_STATES.PULL) {
      this.vel.multiplyScalar(Math.pow(0.8, dt * 60));
      if (!this.isGlobalDragSelecting && this.stateTimer >= this.stateDuration) {
        this._enterState(CAT_STATES.IDLE);
      }
      return;
    }

    if (this.state === CAT_STATES.POUNCE) {
      if (this.stateTimer >= 0.28 && !this.pounceLaunched) {
        this.pounceLaunched = true;
        this.jumpVel = 7.4;
        const toTarget = this.pounceTarget.clone().sub(this.pos);
        const dist = toTarget.length();
        const leapSpeed = Math.min(8.5, Math.max(3.5, dist * 2.2)) * this.speedMult;
        if (dist > 0.05) {
          this.vel.copy(toTarget.normalize().multiplyScalar(leapSpeed));
        }
        this.particles.spawnDust(this.pos.x, this.pos.y, 4);
      }
      if (this.pounceLaunched) {
        this.pos.addScaledVector(this.vel, dt);
        this.vel.multiplyScalar(Math.pow(0.93, dt * 60));
      }
      if (this.stateTimer >= this.stateDuration && this.jumpOffset <= 0.01) {
        this.vel.set(0, 0);
        this._enterState(CAT_STATES.OBSERVE, 0.85);
      }
      return;
    }

    // Priority 4: Zoomies!
    if (this.state === CAT_STATES.ZOOMIES) {
      this.zoomiesAngle += dt * 5.2 * this.scrollDir * this.speedMult;
      const rx = Math.min(3.5, (this.bounds.right - this.bounds.left) * 0.32);
      const ry = Math.min(1.8, (this.bounds.top - this.bounds.bottom) * 0.28);
      const cx = (this.bounds.left + this.bounds.right) * 0.5;
      const cy = (this.bounds.top + this.bounds.bottom) * 0.45;
      const targetX = cx + Math.cos(this.zoomiesAngle) * rx;
      const targetY = cy + Math.sin(this.zoomiesAngle * 2) * ry; // Figure-8 zoomies!

      this._steerArrive(targetX, targetY, 8.2 * this.speedMult, 0.2, dt);
      if (this.stateTimer >= this.stateDuration && this.scrollEnergy < 0.4) {
        this._enterState(CAT_STATES.SIT);
      }
      return;
    }

    // Priority 5: Fish treat! (Run over & eat!)
    if (fishActive) {
      const f = this.particles.fishState;
      const distFish = Math.hypot(f.x - this.pos.x, f.y - this.pos.y);
      if (distFish > 0.65) {
        this._enterState(CAT_STATES.RUN);
        this._steerArrive(f.x, f.y, 5.8 * this.speedMult, 0.35, dt);
      } else {
        this.vel.multiplyScalar(0.8);
        this.targetYaw = this._dirToYaw(f.x - this.pos.x, f.y - this.pos.y);
        this._enterState(CAT_STATES.EAT);
        if (Math.random() < dt * 3.5) this.sound.playEat();
        if (this.particles.consumeFish(dt)) {
          this.particles.spawnHeart(this.pos.x, this.pos.y);
          this.particles.spawnHeart(this.pos.x + 0.2, this.pos.y + 0.15);
          this.sound.playPurr();
          this._enterState(CAT_STATES.PET, 1.5);
        }
      }
      return;
    }

    // Priority 6: Minimalist in-place scroll reaction (stays right where it is!)
    if (this.state === CAT_STATES.SCROLL_REACT) {
      this.vel.multiplyScalar(Math.pow(0.75, dt * 60));
      const dxLook = this.cursorWorld.x - this.pos.x;
      this.targetYaw = THREE.MathUtils.clamp(Math.atan2(dxLook, 2.2), -0.75, 0.75);
      if (this.stateTimer >= this.stateDuration && this.scrollEnergy < 0.2) {
        this._enterState(CAT_STATES.SIT);
      }
      return;
    }

    // Priority 7: Sleep state
    if (this.state === CAT_STATES.SLEEP) {
      this.vel.multiplyScalar(0.85);
      this.targetYaw = 0.25;
      return;
    }

    // Priority 8: Chase / Seek-Arrive toward cursor!
    const dx = this.cursorWorld.x - this.pos.x;
    const dy = this.cursorWorld.y - this.pos.y;
    const dist = Math.hypot(dx, dy);

    const arriveRadius = 0.55 + 0.60 * this.catScale;
    const runThreshold = 1.6 + 1.0 * this.catScale;

    if (dist > arriveRadius && this.cursorIdleTime < 6.0) {
      const shouldRun = dist > runThreshold || this.cursorSpeed > 4.5;
      const maxSpeed = (shouldRun ? 5.6 : 2.9) * this.speedMult;
      this._steerArrive(this.cursorWorld.x, this.cursorWorld.y, maxSpeed, arriveRadius, dt);
      this._enterState(shouldRun ? CAT_STATES.RUN : CAT_STATES.WALK);
    } else {
      // Arrived near cursor! Decelerate & pick charming idle/observe/swat/sit/sleep behavior
      this.vel.multiplyScalar(Math.pow(0.82, dt * 60));

      // Gently turn toward viewer/cursor so cat looks super cute sitting & staring
      const faceYaw = THREE.MathUtils.clamp(Math.atan2(dx, 2.2), -0.85, 0.85);
      this.targetYaw = faceYaw;

      const hour = new Date().getHours();
      const sleepThreshold = (hour >= 21 || hour < 5) ? 11.0 : 19.0;

      if (this.cursorIdleTime > sleepThreshold) {
        this._enterState(CAT_STATES.SLEEP);
      } else if (this.cursorIdleTime > 5.5) {
        this._enterState(CAT_STATES.SIT);
      } else if (this.state === CAT_STATES.RUN || this.state === CAT_STATES.WALK) {
        // Just arrived! Observe cursor intently
        this._enterState(CAT_STATES.OBSERVE, 2.2);
      } else if (this.state === CAT_STATES.OBSERVE && this.stateTimer > 1.8) {
        // Playful occasional paw swat ("Menepuk") if cursor is right in reach!
        if (dist < 1.35 && Math.random() < 0.38) {
          this._enterState(CAT_STATES.SWAT, 1.15);
        } else {
          this._enterState(CAT_STATES.SIT);
        }
      } else if (this.state === CAT_STATES.IDLE && this.stateTimer > 2.8) {
        this._enterState(CAT_STATES.SIT);
      }
    }
  }

  _steerArrive(targetX, targetY, maxSpeed, slowRadius, dt) {
    const dx = targetX - this.pos.x;
    const dy = targetY - this.pos.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.01) return;

    const desiredSpeed = dist < slowRadius ? maxSpeed * (dist / slowRadius) : maxSpeed;
    const desiredVx = (dx / dist) * desiredSpeed;
    const desiredVy = (dy / dist) * desiredSpeed;

    const accel = 11.0;
    this.vel.x = THREE.MathUtils.lerp(this.vel.x, desiredVx, Math.min(1, dt * accel));
    this.vel.y = THREE.MathUtils.lerp(this.vel.y, desiredVy, Math.min(1, dt * accel));

    this.pos.addScaledVector(this.vel, dt);

    if (this.vel.lengthSq() > 0.08) {
      this.targetYaw = this._dirToYaw(this.vel.x, this.vel.y);
    }
  }

  _applyBoundsAndEdgeBehavior(dt) {
    const marginX = Math.max(0.26, 0.58 * this.catScale);
    const marginTop = Math.max(0.38, 0.85 * this.catScale);
    let hitEdge = false;
    let edgeDirX = 0;

    if (this.pos.x < this.bounds.left + marginX) {
      this.pos.x = this.bounds.left + marginX;
      if (this.vel.x < -0.5) {
        hitEdge = true;
        edgeDirX = -1;
      }
      if (this.state === CAT_STATES.ZOOMIES) {
        this.scrollDir = 1;
        this.vel.x = Math.abs(this.vel.x) * 0.6;
      } else {
        this.vel.x = 0;
      }
    } else if (this.pos.x > this.bounds.right - marginX) {
      this.pos.x = this.bounds.right - marginX;
      if (this.vel.x > 0.5) {
        hitEdge = true;
        edgeDirX = 1;
      }
      if (this.state === CAT_STATES.ZOOMIES) {
        this.scrollDir = -1;
        this.vel.x = -Math.abs(this.vel.x) * 0.6;
      } else {
        this.vel.x = 0;
      }
    }

    if (this.pos.y < this.bounds.bottom) {
      this.pos.y = this.bounds.bottom;
      this.vel.y = 0;
    } else if (this.pos.y > this.bounds.top - marginTop) {
      this.pos.y = this.bounds.top - marginTop;
      this.vel.y = 0;
    }

    // If running into screen edge while cursor is near the edge -> playful edge PUSH!
    if (hitEdge && (this.state === CAT_STATES.WALK || this.state === CAT_STATES.RUN)) {
      this.edgePushTimer += dt;
      if (this.edgePushTimer > 0.25) {
        this.edgePushTimer = 0;
        this.pushDir.set(edgeDirX, 0);
        this.targetYaw = edgeDirX > 0 ? Math.PI / 2 : -Math.PI / 2;
        this._enterState(CAT_STATES.PUSH, 0.85);
      }
    } else {
      this.edgePushTimer = Math.max(0, this.edgePushTimer - dt);
    }
  }

  _updateParticlesForState(dt) {
    if (this.state === CAT_STATES.SLEEP) {
      this.zzzTimer += dt;
      if (this.zzzTimer > 1.35) {
        this.zzzTimer = 0;
        this.particles.spawnZzz(this.pos.x, this.pos.y);
      }
    }

    if (this.state === CAT_STATES.PET) {
      this.heartTimer += dt;
      if (this.heartTimer > 0.52) {
        this.heartTimer = 0;
        this.particles.spawnHeart(this.pos.x, this.pos.y);
        this.sound.playPurr();
      }
    }

    if (this.state === CAT_STATES.RUN || this.state === CAT_STATES.ZOOMIES) {
      this.dustTimer += dt;
      this.stepSoundTimer += dt;
      const dustInterval = this.state === CAT_STATES.ZOOMIES ? 0.12 : 0.26;
      if (this.dustTimer > dustInterval) {
        this.dustTimer = 0;
        this.particles.spawnDust(this.pos.x, this.pos.y, 1);
      }
      if (this.stepSoundTimer > (this.state === CAT_STATES.ZOOMIES ? 0.14 : 0.22)) {
        this.stepSoundTimer = 0;
        this.sound.playStep();
      }
    }
  }

  _syncTransform(dt) {
    this.yaw = lerpAngle(this.yaw, this.targetYaw, Math.min(1, dt * 10.5));

    this.cat.root.position.set(this.pos.x, this.pos.y + this.jumpOffset, 0);
    this.cat.root.rotation.y = this.yaw;

    // Look-at target in 3D space (cursor sits slightly in front of cat plane at z = 1.6)
    const lookWorld = new THREE.Vector3(this.cursorWorld.x, this.cursorWorld.y, 1.8);
    const catPos3 = new THREE.Vector3(this.pos.x, this.pos.y + this.jumpOffset, 0);
    this.animator.setLookTarget(lookWorld, catPos3, this.yaw);

    const speed = this.vel.length();
    this.animator.update(dt, {
      state: this.state,
      speed,
      velocity: new THREE.Vector3(this.vel.x, this.vel.y, 0),
      jumpHeight: this.jumpOffset + (this.state === CAT_STATES.DRAG ? 1.0 : 0),
      dragAccel: this.dragAccel,
      pushDir: this.pushDir,
      scrollDir: this.scrollDir,
      scrollEnergy: this.scrollEnergy,
    });
  }
}
