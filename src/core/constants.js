// Core constants, states, fur color presets, quality tiers, and default settings
// Original Desktop Pet: NekoDesk (default cat name: Kuro)

export const CAT_STATES = {
  IDLE: 'idle',
  OBSERVE: 'observe',
  WALK: 'walk',
  RUN: 'run',
  SIT: 'sit',
  SLEEP: 'sleep',
  PUSH: 'push',
  PULL: 'pull',
  SWAT: 'swat',       // Menepuk (playful paw tap from reference video)
  POUNCE: 'pounce',
  JUMP: 'jump',
  FALL: 'fall',
  STARTLED: 'startled',
  PET: 'pet',
  ZOOMIES: 'zoomies',
  DRAG: 'drag',
  EAT: 'eat',
  STRETCH: 'stretch',
  SCROLL_REACT: 'scroll_react',
};

export const FUR_PRESETS = {
  black: {
    id: 'black',
    label: 'Hitam (Kuro)',
    baseColor: 0x1b1c22,
    tipColor: 0x2c2e38,
    rimColor: 0x5c637a,
    bellyColor: 0x22242c,
    earInner: 0x4b333a,
    noseColor: 0x3b2a30,
    eyeIris: 0xf2ad28,
    eyeIrisInner: 0xffdc70,
    pattern: 0, // solid
  },
  orange: {
    id: 'orange',
    label: 'Oranye (Oyen)',
    baseColor: 0xd97324,
    tipColor: 0xf09341,
    rimColor: 0xffc278,
    bellyColor: 0xf5d6b0,
    earInner: 0xd98982,
    noseColor: 0xd47a72,
    eyeIris: 0x7bc244,
    eyeIrisInner: 0xbef078,
    pattern: 1, // tabby stripes
  },
  white: {
    id: 'white',
    label: 'Putih (Salju)',
    baseColor: 0xe6e7ec,
    tipColor: 0xffffff,
    rimColor: 0xc9d7f0,
    bellyColor: 0xf7f7fa,
    earInner: 0xe5a2ab,
    noseColor: 0xe695a0,
    eyeIris: 0x4fa8e8,
    eyeIrisInner: 0x9ce0ff,
    pattern: 0,
  },
  gray: {
    id: 'gray',
    label: 'Abu (Bulu Perak)',
    baseColor: 0x5e6573,
    tipColor: 0x7b8494,
    rimColor: 0xaab4c7,
    bellyColor: 0x8790a0,
    earInner: 0x7a5b65,
    noseColor: 0x484b54,
    eyeIris: 0xd9a834,
    eyeIrisInner: 0xffe07d,
    pattern: 0,
  },
  calico: {
    id: 'calico',
    label: 'Calico (Belang Tiga)',
    baseColor: 0xeee8df,
    tipColor: 0xfaf6f0,
    rimColor: 0xffe3bd,
    bellyColor: 0xfaf7f2,
    earInner: 0xdc9398,
    noseColor: 0xd4858a,
    eyeIris: 0xd99b26,
    eyeIrisInner: 0xffd66e,
    pattern: 2, // calico patches
    patchColorA: 0xd96b20,
    patchColorB: 0x202229,
  },
};

export const QUALITY_TIERS = {
  auto: {
    id: 'auto',
    label: 'Auto',
    shellLayers: 8,
    maxPixelRatio: 1.5,
    segments: 20,
  },
  low: {
    id: 'low',
    label: 'Rendah (Hemat)',
    shellLayers: 0,
    maxPixelRatio: 1.0,
    segments: 14,
  },
  medium: {
    id: 'medium',
    label: 'Sedang',
    shellLayers: 5,
    maxPixelRatio: 1.25,
    segments: 18,
  },
  high: {
    id: 'high',
    label: 'Tinggi (Bulu Halus)',
    shellLayers: 10,
    maxPixelRatio: 2.0,
    segments: 24,
  },
};

export const DEFAULT_SETTINGS = {
  furColor: 'black',
  size: 1.0,           // 0.65 .. 1.6
  speed: 1.0,          // 0.6 .. 1.6
  quality: 'auto',     // auto | low | medium | high
  soundEnabled: false, // mute default per design doc
  autostart: false,
  showHud: false,      // toggleable with F9
  paused: false,
};
