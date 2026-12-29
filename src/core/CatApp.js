import * as THREE from 'three';
import { CAT_STATES, DEFAULT_SETTINGS, QUALITY_TIERS } from './constants.js';
import { CatModel } from './CatModel.js';
import { CatAnimator } from './CatAnimator.js';
import { ParticleSystem } from './ParticleSystem.js';
import { SoundEngine } from './SoundEngine.js';
import { CatFSM } from './CatFSM.js';

export class CatApp {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.settings = { ...DEFAULT_SETTINGS, ...(options.settings || {}) };
    this.isDesktop = !!options.isDesktop;
    this.onStateChange = options.onStateChange || null;
    this.onHudUpdate = options.onHudUpdate || null;
    this.onHoverCatChange = options.onHoverCatChange || null;

    // Pixels per world unit (scales with cat size!)
    this.basePixelsPerUnit = 105;

    // Renderer (transparent WebGL, 60 FPS, capped pixelRatio)
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
      premultipliedAlpha: false,
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    // Scene & Orthographic Camera (zero edge distortion, exact 1:1 pixel mapping!)
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-5, 5, 3, -3, -20, 40);
    this.camera.position.set(0, 0, 14);
    this.camera.lookAt(0, 0, 0);

    // Soft 2-directional studio lighting + hemisphere ambient (no heavy shadow maps!)
    const hemi = new THREE.HemisphereLight(0xfff4e6, 0x3b4259, 1.05);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.35);
    keyLight.position.set(5, 8, 7);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x9cbcff, 0.72);
    rimLight.position.set(-6, 4, -5);
    this.scene.add(rimLight);

    // Core subsystems
    const tier = QUALITY_TIERS[this.settings.quality] || QUALITY_TIERS.auto;
    this.currentShellLayers = tier.shellLayers;
    this.cat = new CatModel(this.settings.furColor, this.currentShellLayers);
    this.cat.root.rotation.order = 'XYZ';
    this.cat.root.rotation.x = 0.25; // Adorable ~14 deg elevated 3/4 view!
    this.scene.add(this.cat.root);

    this.animator = new CatAnimator(this.cat);
    this.particles = new ParticleSystem(this.scene);
    this.sound = new SoundEngine();
    this.sound.setEnabled(this.settings.soundEnabled);

    this.fsm = new CatFSM(this.cat, this.animator, this.particles, this.sound);
    this.fsm.setSpeedMultiplier(this.settings.speed);

    // Viewport & taskbar metrics (in CSS pixels)
    this.viewport = {
      width: window.innerWidth,
      height: window.innerHeight,
      workTop: 0,
      workBottom: window.innerHeight,
      workLeft: 0,
      workRight: window.innerWidth,
    };

    // Performance & adaptive quality tracking
    this.rafId = null;
    this.running = false;
    this.lastFrameTime = performance.now();
    this.lastRenderTime = performance.now();
    this.elapsed = 0;
    this.fpsAccum = 0;
    this.fpsFrames = 0;
    this.fps = 60;
    this.frameMs = 16.6;
    this.lowFpsStreak = 0;
    this.highFpsStreak = 0;
    this.lastReportedState = null;

    // Hover state for desktop click-through toggling
    this.isPointerOverCat = false;

    this.applySettings(this.settings);
    this.resize(window.innerWidth, window.innerHeight);

    // Start cat perched neatly on the floor / taskbar center-right
    this.fsm.pos.set(0, this.fsm.bounds.bottom);
    this.fsm.cursorWorld.set(0, this.fsm.bounds.bottom + 0.8);
  }

  getPixelsPerUnit() {
    return this.basePixelsPerUnit;
  }

  getCatScale() {
    return THREE.MathUtils.clamp(this.settings.size || 1.0, 0.35, 1.8);
  }

  screenToWorld(screenX, screenY) {
    const ppu = this.getPixelsPerUnit();
    const wx = (screenX - this.viewport.width * 0.5) / ppu;
    const wy = (this.viewport.height * 0.5 - screenY) / ppu;
    return { x: wx, y: wy };
  }

  worldToScreen(worldX, worldY) {
    const ppu = this.getPixelsPerUnit();
    const sx = worldX * ppu + this.viewport.width * 0.5;
    const sy = this.viewport.height * 0.5 - worldY * ppu;
    return { x: sx, y: sy };
  }

  // Exact bounding-circle hit test in CSS screen pixels for click-through!
  isPointOnCat(screenX, screenY, padPx = 14) {
    const s = this.getCatScale();
    const catCenter = this.worldToScreen(this.fsm.pos.x, this.fsm.pos.y + this.fsm.jumpOffset + 0.44 * s);
    const radius = Math.max(28, 0.68 * this.getPixelsPerUnit() * s) + padPx;
    const dx = screenX - catCenter.x;
    const dy = screenY - catCenter.y;
    return (dx * dx + dy * dy) <= (radius * radius);
  }

  getCatScreenPosition() {
    const s = this.getCatScale();
    return this.worldToScreen(this.fsm.pos.x, this.fsm.pos.y + this.fsm.jumpOffset + 0.48 * s);
  }

  setWorkArea(workArea) {
    if (!workArea) return;
    this.viewport.workLeft = workArea.x ?? 0;
    this.viewport.workTop = workArea.y ?? 0;
    this.viewport.workRight = (workArea.x ?? 0) + (workArea.width ?? this.viewport.width);
    this.viewport.workBottom = (workArea.y ?? 0) + (workArea.height ?? this.viewport.height);
    this._updateCameraAndBounds();
  }

  resize(width, height) {
    this.viewport.width = Math.max(1, width);
    this.viewport.height = Math.max(1, height);
    if (!this.isDesktop) {
      this.viewport.workLeft = 0;
      this.viewport.workTop = 0;
      this.viewport.workRight = width;
      this.viewport.workBottom = height - 8;
    }

    const tier = QUALITY_TIERS[this.settings.quality] || QUALITY_TIERS.auto;
    const dpr = Math.min(window.devicePixelRatio || 1, tier.maxPixelRatio);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this._updateCameraAndBounds();
  }

  _updateCameraAndBounds() {
    const ppu = this.getPixelsPerUnit();
    const halfW = (this.viewport.width * 0.5) / ppu;
    const halfH = (this.viewport.height * 0.5) / ppu;

    this.camera.left = -halfW;
    this.camera.right = halfW;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.camera.updateProjectionMatrix();

    const tl = this.screenToWorld(this.viewport.workLeft, this.viewport.workTop);
    const br = this.screenToWorld(this.viewport.workRight, this.viewport.workBottom);
    this.fsm.setBounds(tl.x, br.x, tl.y, br.y + 0.08);
  }

  applySettings(partial) {
    this.settings = { ...this.settings, ...partial };
    const scale = this.getCatScale();
    this.cat.root.scale.setScalar(scale);
    if (this.fsm.setCatScale) this.fsm.setCatScale(scale);

    this.cat.setFurPreset(this.settings.furColor);
    this.fsm.setSpeedMultiplier(this.settings.speed);
    this.sound.setEnabled(this.settings.soundEnabled);

    const tier = QUALITY_TIERS[this.settings.quality] || QUALITY_TIERS.auto;
    this.currentShellLayers = tier.shellLayers;
    this.cat.setShellLayers(this.currentShellLayers);

    const dpr = Math.min(window.devicePixelRatio || 1, tier.maxPixelRatio);
    this.renderer.setPixelRatio(dpr);
    this._updateCameraAndBounds();
  }

  setPaused(paused) {
    this.settings.paused = !!paused;
    if (!this.settings.paused && this.running) {
      this.lastFrameTime = performance.now();
    }
  }

  // --- Input Bridge ---

  handleCursorMove(screenX, screenY, dt = 0.016) {
    const w = this.screenToWorld(screenX, screenY);
    this.fsm.onCursorMove(w.x, w.y, dt);

    const over = this.isPointOnCat(screenX, screenY);
    if (over !== this.isPointerOverCat) {
      this.isPointerOverCat = over;
      if (this.onHoverCatChange) this.onHoverCatChange(over);
    }
  }

  handlePointerDown(screenX, screenY, button = 0) {
    const w = this.screenToWorld(screenX, screenY);
    const onCat = this.isPointOnCat(screenX, screenY);
    this.fsm.onPointerDown(w.x, w.y, button, onCat);
    return onCat;
  }

  handlePointerUp(screenX, screenY) {
    const w = this.screenToWorld(screenX, screenY);
    this.fsm.onPointerUp(w.x, w.y);
  }

  handleScroll(deltaY) {
    this.fsm.onScroll(deltaY);
  }

  // --- Actions ---

  callCat() { this.fsm.callToCursor(); }
  toggleSleep() { this.fsm.toggleSleep(); }
  petCat() { this.fsm.triggerPet(); }
  feedFish(screenX = null) {
    const wx = screenX !== null ? this.screenToWorld(screenX, 0).x : null;
    this.fsm.feedFish(wx);
  }
  forceGesture(state, duration = 3.2, yawOverride = null) {
    this.fsm.forceGesture(state, duration, yawOverride);
  }

  // --- Main Loop ---

  start() {
    if (this.running) return;
    this.running = true;
    this.lastFrameTime = performance.now();
    this.lastRenderTime = performance.now();
    const tick = (now) => {
      if (!this.running) return;
      this.rafId = requestAnimationFrame(tick);

      if (this.settings.paused) return;

      // Battery saver: throttle to ~30 FPS when deep asleep for > 5 seconds
      const isDeepSleep = this.fsm.state === CAT_STATES.SLEEP && this.fsm.stateTimer > 5.0;
      const minInterval = isDeepSleep ? 32 : 0;
      if (minInterval > 0 && (now - this.lastRenderTime) < minInterval) {
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
      this.lastFrameTime = now;
      this.lastRenderTime = now;
      this.elapsed += dt;

      const t0 = performance.now();
      this.fsm.update(dt);
      this.particles.update(dt, this.elapsed);
      this.renderer.render(this.scene, this.camera);
      const t1 = performance.now();

      // Update rolling FPS & adaptive Auto quality tier
      this.fpsAccum += dt;
      this.fpsFrames++;
      this.frameMs = THREE.MathUtils.lerp(this.frameMs, (t1 - t0), 0.15);

      if (this.fsm.state !== this.lastReportedState) {
        this.lastReportedState = this.fsm.state;
        if (this.onStateChange) this.onStateChange(this.fsm.state);
      }

      if (this.fpsAccum >= 0.5) {
        this.fps = Math.round(this.fpsFrames / this.fpsAccum);
        this.fpsAccum = 0;
        this.fpsFrames = 0;

        this._adaptQuality(isDeepSleep);

        if (this.onHudUpdate) {
          this.onHudUpdate({
            fps: this.fps,
            frameMs: this.frameMs.toFixed(1),
            state: this.fsm.state,
            quality: this.settings.quality,
            shells: this.currentShellLayers,
            drawCalls: this.renderer.info.render.calls,
            triangles: this.renderer.info.render.triangles,
            powerSave: isDeepSleep,
            hoverCat: this.isPointerOverCat,
          });
        }
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  _adaptQuality(isDeepSleep) {
    if (this.settings.quality !== 'auto' || isDeepSleep) return;

    if (this.fps < 45) {
      this.lowFpsStreak++;
      this.highFpsStreak = 0;
      if (this.lowFpsStreak >= 3 && this.currentShellLayers > 0) {
        this.currentShellLayers = Math.max(0, this.currentShellLayers - 2);
        this.cat.setShellLayers(this.currentShellLayers);
        this.lowFpsStreak = 0;
      }
    } else if (this.fps >= 57) {
      this.highFpsStreak++;
      this.lowFpsStreak = 0;
      if (this.highFpsStreak >= 6 && this.currentShellLayers < 8) {
        this.currentShellLayers = Math.min(8, this.currentShellLayers + 2);
        this.cat.setShellLayers(this.currentShellLayers);
        this.highFpsStreak = 0;
      }
    }
  }

  stop() {
    this.running = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
  }
}
