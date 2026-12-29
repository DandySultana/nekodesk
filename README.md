<div align="center">

<img src="assets/icon.png" alt="NekoDesk Icon" width="110" />

# 🐾 NekoDesk — 3D Desktop Pet Cat for Windows

**Kucing 3D interaktif yang hidup langsung di atas layar desktop Windows Anda** — mengikuti cursor, bereaksi terhadap klik, seleksi teks (*block/unblock*), scroll, dan gestur mouse secara real-time di **60 FPS** tanpa mengganggu pekerjaan Anda.

![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0078D6?style=flat-square&logo=windows)
![Electron](https://img.shields.io/badge/Electron-38.8.6-47848F?style=flat-square&logo=electron)
![Three.js](https://img.shields.io/badge/Three.js-WebGL%2060%20FPS-000000?style=flat-square&logo=threedotjs)
![License](https://img.shields.io/badge/License-MIT-F2AD28?style=flat-square)

</div>

---

## ✨ Fitur Utama

### 🐱 Visual 3D Prosedural & Ringan (60 FPS)
- **Model Kucing 3D Stylized Orisinal** dengan *Instanced Shell Fur Shader* (0–10 lapis bulu real-time, **≤ 28 draw calls**, **~20k triangles**).
- **Custom Eye Shader ekspresif**: iris bergradasi, refleksi kornea ganda, pupil mengikuti arah cursor & melebar saat bersemangat, kedip alami, dan mata menyipit senang (`^ ^`) saat dielus.
- **Ekor bersegmen dengan fisika pegas (*spring-damper*)** + *blob shadow* lembut tanpa beban *shadow map*.
- **5 Varian Warna Bulu**: Hitam (*Kuro*), Oranye (*Oyen* tabby), Putih (*Salju*), Abu (*Perak*), dan *Calico* (belang tiga).
- **4 Tier Kualitas Adaptif**: `Auto` (adaptif menjaga 60 FPS), `Tinggi` (10 lapis bulu), `Sedang` (5 lapis), dan `Rendah` (hemat daya).

### 🎭 Interaksi & Gestur Alami
| Aksi Pengguna | Reaksi Kucing |
| :--- | :--- |
| **Gerakkan cursor** | Berjalan / berlari mengejar cursor (*seek & arrive*), berhenti di jarak aman, lalu mengamati & menatap cursor |
| **Diam lama** | Bosan → duduk (sesekali menjilat kaki) → tidur melingkar dengan partikel `Zzz` (lebih cepat tidur di malam hari) |
| **Seleksi / *Block* teks** | Mendorong mengikuti arah seleksi (4 arah: kanan, kiri, atas, bawah) |
| ***Unblock* / tarik balik** | Animasi menarik lalu kembali bebas |
| **Scroll roda mouse (atas/bawah)** | Reaksi minimalis di tempat (mengangguk/menoleh halus mengikuti arah scroll, telapak depan bergerak lembut, tidak mengganggu layar; tidak membangunkan jika sedang tidur) |
| **Klik di dekat kucing** | *Pounce* — jongkok goyang pinggul lalu melompat menangkap titik klik |
| **Double-click dekat kucing** | Kaget — melompat kecil dengan bulu mengembang (*puff*) |
| **Klik / usap pada tubuh kucing** | Elus — mata menyipit bahagia (`^ ^`), partikel hati `♥`, dan dengkuran |
| **Tahan & seret (*drag*) kucing** | Terangkat dengan kaki menggantung berayun; dilepas akan jatuh dengan gravitasi ke atas taskbar + *squash-stretch* |
| **Goyang mouse cepat bolak-balik** | Mode *Zoomies* berlari memutar penuh semangat |
| **Beri makan ikan** | Melempar ikan 3D ke lantai; kucing berlari menghampiri dan memakannya |
| **Klik kanan pada kucing** | Menu cepat: Elus, Ikan, Tidur/Bangun, Panggil, Slider Ukuran live (`35%–180%`), Kualitas Bulu, Kecepatan, Warna Bulu, Suara, HUD `F9`, dan Keluar |

### 🖥️ Integrasi Desktop Windows Native
- **Overlay transparan fullscreen (`workArea`) & `alwaysOnTop`** tanpa *titlebar* (`focusable: false` / `WS_EX_NOACTIVATE` sehingga tidak mencuri fokus aplikasi lain).
- **Dynamic Click-Through**: semua klik dan ketikan tembus 100% ke aplikasi di belakangnya (VS Code, browser, Office, dll.), dan hanya menangkap mouse saat cursor berada tepat di atas kucing atau menu kucing.
- **Global Input Hook (`uiohook-napi`)**: mendeteksi klik, drag seleksi teks, scroll, dan shortcut `F9` lintas seluruh aplikasi Windows dengan dukungan DPI scaling (100% / 125% / 150%+).
- **System Tray Lengkap**: Sembunyikan/Tampilkan kucing, Panggil ke cursor, Tes Gestur, Ukuran (`Mini 0.45x` – `Jumbo 1.60x`), Warna Bulu, Kecepatan, Kualitas Bulu, Suara Prosedural WebAudio (*mute* default), HUD `F9`, **Autostart saat Windows login**, dan Keluar.
- **Hemat Baterai**: otomatis turun ke 30 FPS saat kucing tidur lama dan berhenti me-render saat layar Windows terkunci (*lock screen*).

---

## 🚀 Instalasi & Cara Pakai

### Opsi 1 — Pasang Langsung via Installer Windows (`.exe`)
1. Unduh file **`NekoDesk-Setup-1.0.0.exe`** dari halaman *Releases* (atau hasil build di folder `dist/`).
2. Jalankan installer dan pilih folder tujuan instalasi (misal `D:\NekoDesk`).
3. Buka **NekoDesk** dari Desktop atau Start Menu.
4. Untuk menutup aplikasi kapan saja: **klik kanan kucing → `❌ Keluar NekoDesk`**, atau lewat ikon kucing di **System Tray** kanan bawah Windows.

### Opsi 2 — Menjalankan dari Source Code (Development)
Pastikan sudah terpasang **Node.js 20+** dan **npm** di Windows.

```bash
# 1. Clone repository
git clone https://github.com/<username>/<repo-name>.git
cd <repo-name>

# 2. Install dependensi
npm install

# 3. Jalankan aplikasi desktop langsung
npm start
```

### Build Installer Windows (`.exe`)
```bash
# Generate ulang ikon .ico & .png (opsional)
npm run icons

# Build installer NSIS (output di folder dist/)
npm run build:win
```

> **Tip:** Jika ingin mempercepat build menggunakan binary Electron lokal tanpa mengunduh ulang:
> ```bash
> npx electron-builder --win nsis --config.electronDist=node_modules/electron/dist
> ```

---

## 🗂️ Struktur Proyek

```text
├── assets/
│   ├── icon.ico              # Ikon multi-resolusi Windows (.exe, installer, shortcut)
│   ├── icon.png              # Ikon resolusi tinggi (256x256)
│   └── tray.png              # Ikon System Tray (32x32)
├── build/
│   └── installer.nsh         # Macro NSIS untuk memasang ikon shortcut Desktop & Start Menu
├── scripts/
│   └── generate-icons.js     # Generator ikon kucing 2x supersampled (.png & .ico)
├── src/
│   ├── core/
│   │   ├── constants.js      # Daftar state FSM, preset warna bulu, tier kualitas
│   │   ├── CatModel.js       # Geometri 3D prosedural, Instanced Shell Fur & Eye Shader
│   │   ├── CatAnimator.js    # Procedural animation + crossfade blending seluruh gestur
│   │   ├── CatFSM.js         # State machine perilaku, steering, fisika & detektor gestur
│   │   ├── ParticleSystem.js # Partikel hati, Zzz, kilau, debu & objek ikan 3D
│   │   ├── SoundEngine.js    # Synthesizer WebAudio prosedural (meong, purr, langkah, makan)
│   │   └── CatApp.js         # Engine Three.js, kualitas adaptif, HUD F9 & hit-testing
│   ├── main/
│   │   ├── main.js           # Electron main process, protokol nekodesk://, click-through, IPC
│   │   ├── preload.js        # ContextBridge IPC yang aman
│   │   ├── globalInput.js    # Hook mouse & scroll global Windows via uiohook-napi
│   │   ├── tray.js           # Menu System Tray Windows lengkap
│   │   └── settingsStore.js  # Penyimpanan pengaturan lokal (settings.json)
│   └── renderer/
│       ├── index.html        # Canvas overlay transparan + menu klik kanan kucing + HUD F9
│       ├── renderer.js       # Integrasi renderer dengan IPC Electron & dynamic click-through
│       └── style.css         # Styling menu kaca gelap & HUD performa
└── package.json
```

---

## 📊 Kontrol & Shortcut

- **`F9`**: Tampilkan / sembunyikan overlay performa (FPS, frame time, state FSM, draw calls, triangles, status click-through).
- **Klik kanan pada kucing**: Buka menu pengaturan cepat (ukuran, kualitas bulu, kecepatan, warna, suara, keluar).
- **Klik kiri ikon System Tray**: Panggil kucing langsung ke posisi cursor.
- **Klik kanan ikon System Tray**: Buka seluruh menu pengaturan, tes gestur, sembunyikan/tampilkan kucing, dan autostart Windows.

---

## 🛠️ Tech Stack

- **[Electron 38](https://www.electronjs.org/)** — Shell desktop overlay transparan Windows (`alwaysOnTop`, *click-through*, System Tray, *power monitor*).
- **[Three.js](https://threejs.org/)** — Rendering WebGL 3D & custom GLSL *Instanced Shell Fur* + *Eye Shader*.
- **[uiohook-napi](https://github.com/SnosMe/uiohook-napi)** — Global mouse click, drag, scroll, dan keyboard hook lintas aplikasi Windows.
- **[electron-builder](https://www.electron.build/)** — Packaging installer NSIS Windows (`.exe`).

---

## 📄 Lisensi

Proyek ini dirilis di bawah lisensi **MIT** — silakan gunakan, modifikasi, dan kembangkan lebih lanjut.
