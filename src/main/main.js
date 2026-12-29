const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, ipcMain, screen, powerMonitor, globalShortcut, protocol } = require('electron');
const { SettingsStore } = require('./settingsStore');
const { createAppTray } = require('./tray');
const { GlobalInputHook } = require('./globalInput');

const APP_ROOT = app.getAppPath();

// Determine writable data directory (prefers folder beside .exe when installed on D: or portable,
// falls back safely to %APPDATA%\NekoDesk when installed in Program Files)
function resolveDataDir() {
  if (!app.isPackaged) {
    const devDir = path.join(APP_ROOT, '.nekodesk-data');
    fs.mkdirSync(devDir, { recursive: true });
    return devDir;
  }
  const exeDir = path.dirname(app.getPath('exe'));
  const localData = path.join(exeDir, 'NekoDesk-Data');
  try {
    fs.mkdirSync(localData, { recursive: true });
    const probe = path.join(localData, '.write-test');
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    return localData;
  } catch (_) {
    const appDataDir = path.join(app.getPath('appData'), 'NekoDesk');
    fs.mkdirSync(appDataDir, { recursive: true });
    return appDataDir;
  }
}

const DATA_DIR = resolveDataDir();
app.setPath('userData', DATA_DIR);

// Register secure custom protocol so ES modules & importmaps load cleanly from inside app.asar!
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'nekodesk',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
};

const IS_SELF_TEST = process.argv.includes('--self-test');
const rendererErrors = [];

// Single instance lock so Windows never spawns duplicate cats
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let overlayWin = null;
let trayCtrl = null;
let settingsStore = null;
let globalHook = null;
let cursorTimer = null;
let isIgnoringMouse = true;
let isCatVisible = true;
let activeDisplayBounds = { x: 0, y: 0, width: 1920, height: 1080 };

function quitCleanly() {
  if (cursorTimer) { clearInterval(cursorTimer); cursorTimer = null; }
  if (globalHook) { globalHook.stop(); globalHook = null; }
  if (trayCtrl && trayCtrl.tray) { try { trayCtrl.tray.destroy(); } catch (_) {} trayCtrl = null; }
  try { globalShortcut.unregisterAll(); } catch (_) {}
  app.exit(0);
}

function getActiveDisplayMetrics() {
  const display = screen.getPrimaryDisplay();
  const wa = display.workArea;
  activeDisplayBounds = { x: wa.x, y: wa.y, width: wa.width, height: wa.height };
  return {
    bounds: display.bounds,
    workArea: {
      x: 0,
      y: 0,
      width: wa.width,
      height: wa.height,
    },
    rawWorkArea: wa,
    scaleFactor: display.scaleFactor,
  };
}

function createOverlayWindow() {
  const metrics = getActiveDisplayMetrics();
  // Use workArea (above taskbar, strictly smaller than full monitor bounds)
  // so Windows 10 DWM never misclassifies the overlay as a fullscreen/maximized window.
  const wa = metrics.rawWorkArea;
  const winX = wa.x;
  const winY = wa.y;
  const winW = wa.width;
  const winH = wa.height;

  overlayWin = new BrowserWindow({
    x: winX,
    y: winY,
    width: winW,
    height: winH,
    title: '',
    icon: path.join(APP_ROOT, 'assets', 'icon.ico'),
    show: false,
    transparent: true,
    frame: false,
    thickFrame: false,
    roundedCorners: false,
    hasShadow: false,
    backgroundColor: '#00000000',
    backgroundMaterial: 'none',
    autoHideMenuBar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    // focusable:false (WS_EX_NOACTIVATE) prevents Windows 10 from activating/blurring the overlay
    // and painting a phantom DWM grey titlebar, while mouse clicks/drag/sliders still work natively!
    focusable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  // Strip native menu bar & keep above regular Windows apps and taskbar
  overlayWin.removeMenu();
  overlayWin.setMenuBarVisibility(false);
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  // Start in 100% click-through mode
  isIgnoringMouse = true;
  overlayWin.setIgnoreMouseEvents(true, { forward: true });

  overlayWin.once('ready-to-show', () => {
    if (overlayWin && !overlayWin.isDestroyed()) {
      overlayWin.showInactive();
    }
  });

  overlayWin.loadURL('nekodesk://app/src/renderer/index.html');

  overlayWin.webContents.on('console-message', (event) => {
    const level = event.level;
    if (level === 'error' || level === 'warning') {
      rendererErrors.push({ level, message: event.message, line: event.lineNumber, sourceId: event.sourceId });
      console.error(`[Renderer ${level}] ${event.message} (${event.sourceId}:${event.lineNumber})`);
    }
  });

  overlayWin.webContents.on('did-fail-load', (_e, code, desc) => {
    rendererErrors.push({ level: 'error', message: `did-fail-load ${code}: ${desc}` });
  });

  if (IS_SELF_TEST) {
    overlayWin.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        try {
          overlayWin.focus();
          const winBounds = overlayWin.getBounds();
          const contentBounds = overlayWin.getContentBounds();
          const titlebarHeightPx = winBounds.height - contentBounds.height;
          const domStatus = await overlayWin.webContents.executeJavaScript(`(() => {
            const appInst = window.__nekoApp;
            let scaleAfterMini = null;
            let scaleAfterJumbo = null;
            let scrollState = null;
            let scrollMovedDist = null;
            if (appInst) {
              appInst.applySettings({ size: 0.45 });
              scaleAfterMini = Number(appInst.cat.root.scale.x.toFixed(2));
              appInst.applySettings({ size: 1.5 });
              scaleAfterJumbo = Number(appInst.cat.root.scale.x.toFixed(2));
              appInst.applySettings({ size: 1.0 });

              // Verify scroll triggers minimalist in-place reaction without moving the cat
              const x0 = appInst.fsm.pos.x;
              const y0 = appInst.fsm.pos.y;
              appInst.handleScroll(120);
              appInst.fsm.update(0.1);
              scrollState = appInst.fsm.state;
              scrollMovedDist = Number(Math.hypot(appInst.fsm.pos.x - x0, appInst.fsm.pos.y - y0).toFixed(4));
            }
            return {
              hasCanvas: !!document.getElementById('cat-canvas'),
              canvasW: document.getElementById('cat-canvas')?.width || 0,
              canvasH: document.getElementById('cat-canvas')?.height || 0,
              hasDesktopBridge: !!window.nekoDesktop,
              hasSizeSlider: !!document.getElementById('menu-size-range'),
              hasQualityButtons: document.querySelectorAll('#menu-quality .pill').length,
              scaleAfterMini,
              scaleAfterJumbo,
              scrollState,
              scrollMovedDist,
            };
          })()`);
          const report = {
            ok: rendererErrors.length === 0 && titlebarHeightPx === 0 && domStatus.hasCanvas && domStatus.canvasW > 0 && domStatus.scaleAfterMini === 0.45 && domStatus.scaleAfterJumbo === 1.5 && domStatus.hasQualityButtons === 4 && domStatus.scrollState === 'scroll_react' && domStatus.scrollMovedDist === 0,
            titlebarHeightPx,
            winBounds,
            contentBounds,
            isPackaged: app.isPackaged,
            dataDir: DATA_DIR,
            isIgnoringMouse,
            globalHookActive: !!(globalHook && globalHook.active),
            trayCreated: !!trayCtrl,
            displayMetrics: getActiveDisplayMetrics(),
            domStatus,
            rendererErrors,
          };
          fs.writeFileSync(path.join(DATA_DIR, 'selftest.json'), JSON.stringify(report, null, 2));
        } catch (err) {
          fs.writeFileSync(path.join(DATA_DIR, 'selftest.json'), JSON.stringify({ ok: false, error: err.message }, null, 2));
        } finally {
          quitCleanly();
        }
      }, 2200);
    });
  }

  overlayWin.on('closed', () => {
    overlayWin = null;
  });
}

function applyAutostart(enabled) {
  try {
    app.setLoginItemSettings({
      openAtLogin: !!enabled,
      openAsHidden: true,
    });
  } catch (err) {
    console.warn('[Main] setLoginItemSettings error:', err.message);
  }
}

function broadcastSettings(newSettings) {
  if (overlayWin && !overlayWin.isDestroyed()) {
    overlayWin.webContents.send('neko:settings', newSettings);
  }
  if (trayCtrl) trayCtrl.rebuildMenu();
}

function updateSettings(partial) {
  const updated = settingsStore.update(partial);
  if (Object.prototype.hasOwnProperty.call(partial, 'autostart')) {
    applyAutostart(updated.autostart);
  }
  broadcastSettings(updated);
}

function startCursorPoller() {
  let lastX = -9999;
  let lastY = -9999;
  cursorTimer = setInterval(() => {
    if (!overlayWin || overlayWin.isDestroyed()) return;
    const pt = screen.getCursorScreenPoint();
    const relX = pt.x - activeDisplayBounds.x;
    const relY = pt.y - activeDisplayBounds.y;
    if (relX !== lastX || relY !== lastY) {
      lastX = relX;
      lastY = relY;
      overlayWin.webContents.send('neko:cursor', { x: relX, y: relY });
    }
  }, 16);
}

app.whenReady().then(() => {
  // Serve files directly from APP_ROOT / app.asar via nekodesk://app/...
  protocol.handle('nekodesk', async (req) => {
    try {
      const url = new URL(req.url);
      const relPath = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const fullPath = path.resolve(APP_ROOT, relPath);
      if (!fullPath.startsWith(APP_ROOT)) {
        return new Response('Forbidden', { status: 403 });
      }
      const data = await fs.promises.readFile(fullPath);
      const ext = path.extname(fullPath).toLowerCase();
      return new Response(data, {
        status: 200,
        headers: { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' },
      });
    } catch (err) {
      return new Response('Not found: ' + err.message, { status: 404 });
    }
  });

  settingsStore = new SettingsStore(DATA_DIR);
  createOverlayWindow();

  // System Tray icon & full Windows settings menu
  trayCtrl = createAppTray({
    iconPath: path.join(APP_ROOT, 'assets', 'tray.png'),
    getSettings: () => settingsStore.get(),
    isCatVisible: () => isCatVisible,
    onToggleVisible: () => {
      if (!overlayWin || overlayWin.isDestroyed()) return;
      isCatVisible = !isCatVisible;
      if (isCatVisible) {
        overlayWin.showInactive();
        overlayWin.webContents.send('neko:power-paused', false);
      } else {
        overlayWin.hide();
        overlayWin.webContents.send('neko:power-paused', true);
      }
      if (trayCtrl) trayCtrl.rebuildMenu();
    },
    onUpdateSettings: (partial) => updateSettings(partial),
    onAction: (action) => {
      if (overlayWin && !overlayWin.isDestroyed()) {
        overlayWin.webContents.send('neko:action', action);
      }
    },
    onQuit: () => quitCleanly(),
  });

  // Global Windows mouse click / drag-block / scroll hook
  globalHook = new GlobalInputHook({
    onMouseDown: ({ x, y, button }) => {
      if (!overlayWin || overlayWin.isDestroyed()) return;
      overlayWin.webContents.send('neko:global-mousedown', {
        x: x - activeDisplayBounds.x,
        y: y - activeDisplayBounds.y,
        button,
      });
    },
    onMouseUp: ({ x, y, button }) => {
      if (!overlayWin || overlayWin.isDestroyed()) return;
      overlayWin.webContents.send('neko:global-mouseup', {
        x: x - activeDisplayBounds.x,
        y: y - activeDisplayBounds.y,
        button,
      });
    },
    onWheel: ({ deltaY }) => {
      if (!overlayWin || overlayWin.isDestroyed()) return;
      overlayWin.webContents.send('neko:global-wheel', { deltaY });
    },
    onToggleHud: () => {
      const s = settingsStore.get();
      updateSettings({ showHud: !s.showHud });
    },
  });
  const hookOk = globalHook.start();

  if (!hookOk) {
    try {
      globalShortcut.register('F9', () => {
        const s = settingsStore.get();
        updateSettings({ showHud: !s.showHud });
      });
    } catch (_) {}
  }

  startCursorPoller();

  // Handle Windows resolution / DPI / taskbar changes
  const handleDisplayChange = () => {
    if (!overlayWin || overlayWin.isDestroyed()) return;
    const metrics = getActiveDisplayMetrics();
    const wa = metrics.rawWorkArea;
    overlayWin.setBounds({
      x: wa.x,
      y: wa.y,
      width: wa.width,
      height: wa.height,
    });
    overlayWin.webContents.send('neko:display-metrics', metrics);
  };
  screen.on('display-metrics-changed', handleDisplayChange);
  screen.on('display-added', handleDisplayChange);
  screen.on('display-removed', handleDisplayChange);

  // Pause rendering while Windows screen is locked
  powerMonitor.on('lock-screen', () => {
    if (overlayWin && !overlayWin.isDestroyed()) {
      overlayWin.webContents.send('neko:power-paused', true);
    }
  });
  powerMonitor.on('unlock-screen', () => {
    if (overlayWin && !overlayWin.isDestroyed()) {
      overlayWin.webContents.send('neko:power-paused', false);
    }
  });

  // IPC handlers
  ipcMain.handle('neko:get-initial-state', () => ({
    settings: settingsStore.get(),
    metrics: getActiveDisplayMetrics(),
    globalHookActive: !!(globalHook && globalHook.active),
  }));

  ipcMain.on('neko:set-ignore-mouse', (_e, ignore) => {
    if (!overlayWin || overlayWin.isDestroyed()) return;
    if (isIgnoringMouse !== ignore) {
      isIgnoringMouse = ignore;
      overlayWin.setIgnoreMouseEvents(ignore, { forward: true });
    }
  });

  ipcMain.on('neko:update-settings', (_e, partial) => {
    updateSettings(partial);
  });

  ipcMain.on('neko:quit', () => {
    quitCleanly();
  });
});

app.on('will-quit', () => {
  if (cursorTimer) clearInterval(cursorTimer);
  if (globalHook) globalHook.stop();
  if (trayCtrl && trayCtrl.tray) trayCtrl.tray.destroy();
  globalShortcut.unregisterAll();
  setTimeout(() => process.exit(0), 150);
});

app.on('window-all-closed', () => {
  app.quit();
});
