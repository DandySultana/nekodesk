const fs = require('fs');
const { Tray, Menu, nativeImage } = require('electron');

function loadTrayIcon(iconPath) {
  try {
    if (iconPath && fs.existsSync(iconPath)) {
      const buf = fs.readFileSync(iconPath);
      const img = nativeImage.createFromBuffer(buf);
      if (!img.isEmpty()) return img.resize({ width: 16, height: 16 });
    }
  } catch (err) {
    console.warn('[Tray] Failed loading tray icon file:', err.message);
  }
  return nativeImage.createEmpty();
}

function createAppTray({ iconPath, getSettings, isCatVisible, onToggleVisible, onUpdateSettings, onAction, onQuit }) {
  const tray = new Tray(loadTrayIcon(iconPath));
  tray.setToolTip('NekoDesk — Kucing 3D Desktop Pet');

  function rebuildMenu() {
    const s = getSettings();
    const visible = isCatVisible ? isCatVisible() : true;
    const menu = Menu.buildFromTemplate([
      { label: '🐾 NekoDesk 3D (Windows)', enabled: false },
      { type: 'separator' },
      { label: visible ? '🙈 Sembunyikan Kucing' : '👁️ Tampilkan Kucing', click: onToggleVisible },
      { label: '📣 Panggil Kucing ke Cursor', click: () => onAction('call') },
      { label: '🐟 Beri Makan Ikan', click: () => onAction('fish') },
      { label: '💛 Elus Kucing', click: () => onAction('pet') },
      { label: '💤 Tidur / Bangun', click: () => onAction('toggle-sleep') },
      {
        label: '🎭 Tes Gestur',
        submenu: [
          { label: '👀 Mengamati', click: () => onAction('gesture:observe') },
          { label: '🐾 Menepuk', click: () => onAction('gesture:swat') },
          { label: '➡️ Dorong Kanan', click: () => onAction('gesture:push-right') },
          { label: '⬅️ Tarik Kiri', click: () => onAction('gesture:pull-left') },
          { label: '⬆️ Dorong Atas', click: () => onAction('gesture:push-up') },
          { label: '⬇️ Dorong Bawah', click: () => onAction('gesture:push-down') },
          { label: '🐱 Duduk', click: () => onAction('gesture:sit') },
          { label: '⚡ Zoomies', click: () => onAction('gesture:zoomies') },
          { label: '❗ Kaget', click: () => onAction('gesture:startled') },
          { label: '🌅 Meregang', click: () => onAction('gesture:stretch') },
        ],
      },
      { type: 'separator' },
      {
        label: '🎨 Warna Bulu',
        submenu: [
          { label: 'Hitam (Kuro)', type: 'radio', checked: s.furColor === 'black', click: () => onUpdateSettings({ furColor: 'black' }) },
          { label: 'Oranye (Oyen)', type: 'radio', checked: s.furColor === 'orange', click: () => onUpdateSettings({ furColor: 'orange' }) },
          { label: 'Putih (Salju)', type: 'radio', checked: s.furColor === 'white', click: () => onUpdateSettings({ furColor: 'white' }) },
          { label: 'Abu (Bulu Perak)', type: 'radio', checked: s.furColor === 'gray', click: () => onUpdateSettings({ furColor: 'gray' }) },
          { label: 'Calico (Belang Tiga)', type: 'radio', checked: s.furColor === 'calico', click: () => onUpdateSettings({ furColor: 'calico' }) },
        ],
      },
      {
        label: '📏 Ukuran Kucing',
        submenu: [
          { label: 'Mini (0.45x — seperti video)', type: 'radio', checked: Math.abs(s.size - 0.45) < 0.08, click: () => onUpdateSettings({ size: 0.45 }) },
          { label: 'Kecil (0.70x)', type: 'radio', checked: Math.abs(s.size - 0.70) < 0.08, click: () => onUpdateSettings({ size: 0.70 }) },
          { label: 'Normal (1.0x)', type: 'radio', checked: Math.abs(s.size - 1.0) < 0.08, click: () => onUpdateSettings({ size: 1.0 }) },
          { label: 'Besar (1.30x)', type: 'radio', checked: Math.abs(s.size - 1.30) < 0.08, click: () => onUpdateSettings({ size: 1.30 }) },
          { label: 'Jumbo (1.60x)', type: 'radio', checked: Math.abs(s.size - 1.60) < 0.08, click: () => onUpdateSettings({ size: 1.60 }) },
        ],
      },
      {
        label: '⚡ Kecepatan',
        submenu: [
          { label: 'Santai (0.75x)', type: 'radio', checked: Math.abs(s.speed - 0.75) < 0.05, click: () => onUpdateSettings({ speed: 0.75 }) },
          { label: 'Normal (1.0x)', type: 'radio', checked: Math.abs(s.speed - 1.0) < 0.05, click: () => onUpdateSettings({ speed: 1.0 }) },
          { label: 'Lincah (1.35x)', type: 'radio', checked: Math.abs(s.speed - 1.35) < 0.05, click: () => onUpdateSettings({ speed: 1.35 }) },
        ],
      },
      {
        label: '✨ Kualitas Bulu',
        submenu: [
          { label: 'Auto (Adaptif 60 FPS)', type: 'radio', checked: s.quality === 'auto', click: () => onUpdateSettings({ quality: 'auto' }) },
          { label: 'Tinggi (10 Lapis Bulu)', type: 'radio', checked: s.quality === 'high', click: () => onUpdateSettings({ quality: 'high' }) },
          { label: 'Sedang (5 Lapis Bulu)', type: 'radio', checked: s.quality === 'medium', click: () => onUpdateSettings({ quality: 'medium' }) },
          { label: 'Rendah (Hemat Baterai)', type: 'radio', checked: s.quality === 'low', click: () => onUpdateSettings({ quality: 'low' }) },
        ],
      },
      {
        label: '🔊 Suara Prosedural',
        type: 'checkbox',
        checked: !!s.soundEnabled,
        click: (item) => onUpdateSettings({ soundEnabled: item.checked }),
      },
      {
        label: '📊 Overlay FPS & Debug (F9)',
        type: 'checkbox',
        checked: !!s.showHud,
        click: (item) => onUpdateSettings({ showHud: item.checked }),
      },
      {
        label: '🚀 Jalankan Otomatis saat Windows Start',
        type: 'checkbox',
        checked: !!s.autostart,
        click: (item) => onUpdateSettings({ autostart: item.checked }),
      },
      { type: 'separator' },
      { label: '❌ Keluar NekoDesk', click: onQuit },
    ]);
    tray.setContextMenu(menu);
  }

  tray.on('click', () => onAction('call'));
  rebuildMenu();

  return { tray, rebuildMenu };
}

module.exports = { createAppTray };
