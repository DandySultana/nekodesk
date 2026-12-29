const fs = require('fs');
const path = require('path');

const DEFAULT_SETTINGS = {
  furColor: 'black',
  size: 1.0,
  speed: 1.0,
  quality: 'auto',
  soundEnabled: false,
  autostart: false,
  showHud: false,
};

class SettingsStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.filePath = path.join(dataDir, 'settings.json');
    this.data = { ...DEFAULT_SETTINGS };
    this.load();
  }

  load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw);
        this.data = { ...DEFAULT_SETTINGS, ...parsed };
      }
    } catch (err) {
      console.warn('[SettingsStore] Failed to load settings, using defaults:', err.message);
      this.data = { ...DEFAULT_SETTINGS };
    }
    return this.data;
  }

  save() {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), 'utf-8');
    } catch (err) {
      console.warn('[SettingsStore] Failed to save settings:', err.message);
    }
  }

  get() {
    return { ...this.data };
  }

  update(partial) {
    this.data = { ...this.data, ...partial };
    this.save();
    return this.get();
  }
}

module.exports = { SettingsStore, DEFAULT_SETTINGS };
