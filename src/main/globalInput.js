// Global OS mouse click / drag-block / scroll hook via uiohook-napi
// Falls back gracefully if native hook cannot initialize on a host machine.

const { screen } = require('electron');

class GlobalInputHook {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.uIOhook = null;
    this.active = false;
  }

  start() {
    if (this.active) return true;
    try {
      const mod = require('uiohook-napi');
      this.uIOhook = mod.uIOhook;
      const UiohookKey = mod.UiohookKey;

      this.uIOhook.on('mousedown', (e) => {
        // Use Electron's DIP cursor coordinates so Windows DPI scaling (125%/150%) is 100% accurate!
        const pt = screen.getCursorScreenPoint();
        const button = e.button === 1 ? 0 : e.button === 2 ? 2 : 1;
        if (this.handlers.onMouseDown) {
          this.handlers.onMouseDown({ x: pt.x, y: pt.y, button });
        }
      });

      this.uIOhook.on('mouseup', (e) => {
        const pt = screen.getCursorScreenPoint();
        const button = e.button === 1 ? 0 : e.button === 2 ? 2 : 1;
        if (this.handlers.onMouseUp) {
          this.handlers.onMouseUp({ x: pt.x, y: pt.y, button });
        }
      });

      this.uIOhook.on('wheel', (e) => {
        // uiohook wheel rotation: positive = down, negative = up
        const deltaY = (e.rotation || 1) * 110 * (e.direction === 3 ? 1 : 1);
        if (this.handlers.onWheel) {
          this.handlers.onWheel({ deltaY });
        }
      });

      this.uIOhook.on('keydown', (e) => {
        if (UiohookKey && e.keycode === UiohookKey.F9) {
          if (this.handlers.onToggleHud) {
            this.handlers.onToggleHud();
          }
        }
      });

      this.uIOhook.start();
      this.active = true;
      console.log('[GlobalInput] uiohook-napi active (global click/block/scroll enabled)');
      return true;
    } catch (err) {
      console.warn('[GlobalInput] uiohook-napi unavailable, running with cursor polling only:', err.message);
      this.active = false;
      return false;
    }
  }

  stop() {
    if (this.active && this.uIOhook) {
      try {
        this.uIOhook.stop();
      } catch (_) {}
      this.active = false;
    }
  }
}

module.exports = { GlobalInputHook };
