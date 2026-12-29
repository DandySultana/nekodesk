import { CatApp } from '../core/CatApp.js';
import { CAT_STATES } from '../core/constants.js';

const GESTURE_ACTIONS = {
  'gesture:observe': [CAT_STATES.OBSERVE, 3.0, 0],
  'gesture:swat': [CAT_STATES.SWAT, 2.5, 0],
  'gesture:push-right': [CAT_STATES.PUSH, 3.0, Math.PI / 2],
  'gesture:pull-left': [CAT_STATES.PULL, 3.0, Math.PI / 2],
  'gesture:push-up': [CAT_STATES.PUSH, 3.0, Math.PI],
  'gesture:push-down': [CAT_STATES.PUSH, 3.0, 0],
  'gesture:sit': [CAT_STATES.SIT, 4.0, 0],
  'gesture:zoomies': [CAT_STATES.ZOOMIES, 3.0, null],
  'gesture:startled': [CAT_STATES.STARTLED, 1.4, 0],
  'gesture:stretch': [CAT_STATES.STRETCH, 2.2, 0.45],
};

const api = window.nekoDesktop;
const canvas = document.getElementById('cat-canvas');
const hudEl = document.getElementById('hud');
const hudBody = document.getElementById('hud-body');
const catMenu = document.getElementById('cat-menu');
const menuSoundBtn = document.getElementById('menu-sound');
const menuSizeRange = document.getElementById('menu-size-range');
const menuSizeVal = document.getElementById('menu-size-val');
const btnSizeDown = document.getElementById('btn-size-down');
const btnSizeUp = document.getElementById('btn-size-up');

let app = null;
let currentSettings = {};
let globalHookActive = false;
let menuOpen = false;
let lastCursor = { x: 0, y: 0 };
let lastMoveTime = performance.now();
let currentClickThrough = true;

function isPointInMenu(x, y) {
  if (!menuOpen) return false;
  const r = catMenu.getBoundingClientRect();
  return x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 4 && y <= r.bottom + 4;
}

function updateClickThrough(cursorX, cursorY) {
  if (!app) return;
  const overCat = app.isPointOnCat(cursorX, cursorY, 12);
  const dragging = app.fsm.isDraggingCat;
  const overMenu = isPointInMenu(cursorX, cursorY);

  // Only capture mouse events when interacting with the cat or open cat menu!
  const shouldIgnore = !(overCat || dragging || overMenu);
  if (shouldIgnore !== currentClickThrough) {
    currentClickThrough = shouldIgnore;
    api.setIgnoreMouseEvents(shouldIgnore);
  }
}

function closeMenu() {
  if (!menuOpen) return;
  menuOpen = false;
  catMenu.classList.remove('visible');
  updateClickThrough(lastCursor.x, lastCursor.y);
}

function openMenuAt(x, y) {
  menuOpen = true;
  catMenu.classList.add('visible');
  const rect = catMenu.getBoundingClientRect();
  const left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 10));
  const top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 10));
  catMenu.style.left = `${left}px`;
  catMenu.style.top = `${top}px`;
  updateClickThrough(x, y);
}

function syncSettingsUI(settings) {
  currentSettings = { ...settings };
  hudEl.classList.toggle('visible', !!settings.showHud);
  menuSoundBtn.textContent = settings.soundEnabled ? '🔊 Suara: Aktif' : '🔇 Suara: Mati';
  const sz = Math.max(0.35, Math.min(1.8, Number(settings.size) || 1.0));
  menuSizeRange.value = String(sz);
  menuSizeVal.textContent = `${Math.round(sz * 100)}%`;

  document.querySelectorAll('#menu-quality .pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.quality === (settings.quality || 'auto'));
  });
  const spd = Number(settings.speed) || 1.0;
  document.querySelectorAll('#menu-speed .pill').forEach((btn) => {
    btn.classList.toggle('active', Math.abs(parseFloat(btn.dataset.speed) - spd) < 0.08);
  });
  document.querySelectorAll('#menu-colors .swatch').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.color === (settings.furColor || 'black'));
  });
}

async function init() {
  const initial = await api.requestInitialState();
  globalHookActive = !!initial.globalHookActive;
  syncSettingsUI(initial.settings);

  app = new CatApp(canvas, {
    isDesktop: true,
    settings: initial.settings,
    onHudUpdate(info) {
      if (!currentSettings.showHud) return;
      hudBody.innerHTML = [
        `FPS        : <b>${info.fps}</b> (${info.frameMs} ms)`,
        `State      : <b>${info.state}</b>`,
        `Quality    : ${info.quality} (${info.shells} shells)`,
        `DrawCalls  : ${info.drawCalls} | Tris: ${info.triangles}`,
        `ClickThru  : <b>${currentClickThrough ? 'PASS-THROUGH' : 'ACTIVE (CAT)'}</b>`,
        `GlobalHook : ${globalHookActive ? 'ON (uiohook)' : 'Cursor Only'}`,
        `PowerMode  : ${info.powerSave ? '30 FPS Sleep' : '60 FPS Active'}`,
      ].join('<br>');
    },
  });

  if (initial.metrics && initial.metrics.workArea) {
    app.setWorkArea(initial.metrics.workArea);
  }
  app.resize(window.innerWidth, window.innerHeight);
  app.start();
  window.__nekoApp = app;

  // --- Electron IPC listeners ---

  api.onCursorMove(({ x, y }) => {
    const now = performance.now();
    const dt = (now - lastMoveTime) / 1000;
    lastMoveTime = now;
    lastCursor.x = x;
    lastCursor.y = y;

    app.handleCursorMove(x, y, dt);
    updateClickThrough(x, y);
  });

  api.onGlobalMouseDown(({ x, y, button }) => {
    // If clicking outside the open cat menu, close it
    if (menuOpen && !isPointInMenu(x, y)) {
      closeMenu();
    }
    // Only handle non-cat clicks here (cat clicks are handled by DOM when click-through is OFF)
    if (button === 0 && !app.isPointOnCat(x, y, 12) && !isPointInMenu(x, y)) {
      app.handlePointerDown(x, y, 0);
    }
  });

  api.onGlobalMouseUp(({ x, y }) => {
    if (!app.fsm.isDraggingCat) {
      app.handlePointerUp(x, y);
    }
  });

  api.onGlobalWheel(({ deltaY }) => {
    app.handleScroll(deltaY);
  });

  api.onSettingsChanged((settings) => {
    syncSettingsUI(settings);
    app.applySettings(settings);
  });

  api.onAction((action) => {
    if (action === 'call') app.callCat();
    else if (action === 'fish') app.feedFish();
    else if (action === 'pet') app.petCat();
    else if (action === 'toggle-sleep') app.toggleSleep();
    else if (GESTURE_ACTIONS[action]) {
      const [st, dur, yaw] = GESTURE_ACTIONS[action];
      app.forceGesture(st, dur, yaw);
    }
  });

  api.onDisplayMetrics((metrics) => {
    if (metrics && metrics.workArea) {
      app.setWorkArea(metrics.workArea);
    }
    app.resize(window.innerWidth, window.innerHeight);
  });

  api.onPowerPaused((paused) => {
    app.setPaused(paused);
  });

  // --- Local DOM events (ONLY active when cursor is directly on cat or menu!) ---

  window.addEventListener('pointerdown', (e) => {
    if (menuOpen && !catMenu.contains(e.target)) {
      closeMenu();
    }
    if (e.button === 0 && !catMenu.contains(e.target)) {
      if (app.isPointOnCat(e.clientX, e.clientY, 12)) {
        app.handlePointerDown(e.clientX, e.clientY, 0);
        updateClickThrough(e.clientX, e.clientY);
      }
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (app.fsm.isDraggingCat) {
      app.handlePointerUp(e.clientX, e.clientY);
      updateClickThrough(e.clientX, e.clientY);
    }
  });

  window.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (app.isPointOnCat(e.clientX, e.clientY, 16)) {
      openMenuAt(e.clientX, e.clientY);
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'F9') {
      e.preventDefault();
      api.updateSettings({ showHud: !currentSettings.showHud });
    } else if (e.key === 'Escape') {
      closeMenu();
    }
  });

  window.addEventListener('resize', () => {
    app.resize(window.innerWidth, window.innerHeight);
  });

  // Live size slider & +/- buttons inside cat right-click menu
  function applyLiveSize(nextSize) {
    const clamped = Math.round(Math.max(0.35, Math.min(1.8, nextSize)) * 100) / 100;
    currentSettings.size = clamped;
    menuSizeRange.value = String(clamped);
    menuSizeVal.textContent = `${Math.round(clamped * 100)}%`;
    app.applySettings({ size: clamped });
    api.updateSettings({ size: clamped });
  }

  menuSizeRange.addEventListener('input', (e) => {
    applyLiveSize(parseFloat(e.target.value));
  });
  btnSizeDown.addEventListener('click', (e) => {
    e.stopPropagation();
    applyLiveSize((Number(currentSettings.size) || 1.0) - 0.1);
  });
  btnSizeUp.addEventListener('click', (e) => {
    e.stopPropagation();
    applyLiveSize((Number(currentSettings.size) || 1.0) + 0.1);
  });

  // Mini menu clicks
  catMenu.addEventListener('click', (e) => {
    if (e.target.closest('.menu-size')) return;
    const qualityBtn = e.target.closest('button[data-quality]');
    if (qualityBtn) {
      const q = qualityBtn.dataset.quality;
      app.applySettings({ quality: q });
      api.updateSettings({ quality: q });
      syncSettingsUI({ ...currentSettings, quality: q });
      return;
    }
    const speedBtn = e.target.closest('button[data-speed]');
    if (speedBtn) {
      const sp = parseFloat(speedBtn.dataset.speed);
      app.applySettings({ speed: sp });
      api.updateSettings({ speed: sp });
      syncSettingsUI({ ...currentSettings, speed: sp });
      return;
    }
    const colorBtn = e.target.closest('button[data-color]');
    if (colorBtn) {
      const c = colorBtn.dataset.color;
      app.applySettings({ furColor: c });
      api.updateSettings({ furColor: c });
      syncSettingsUI({ ...currentSettings, furColor: c });
      return;
    }
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const act = btn.dataset.action;
    closeMenu();
    if (act === 'pet') app.petCat();
    if (act === 'fish') app.feedFish();
    if (act === 'sleep') app.toggleSleep();
    if (act === 'call') app.callCat();
    if (act === 'sound') api.updateSettings({ soundEnabled: !currentSettings.soundEnabled });
    if (act === 'hud') api.updateSettings({ showHud: !currentSettings.showHud });
    if (act === 'quit') api.quitApp();
  });
}

init();
