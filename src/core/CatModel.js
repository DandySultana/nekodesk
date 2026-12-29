import * as THREE from 'three';
import { FUR_PRESETS } from './constants.js';

// Base skin shader (undercoat with soft side lighting, rim glow, fur patterns, and ear inner tint)
const BASE_FUR_VERT = /* glsl */ `
  varying vec3 vNormalWorld;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vLocalPos = position;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const BASE_FUR_FRAG = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform vec3 uTipColor;
  uniform vec3 uRimColor;
  uniform vec3 uBellyColor;
  uniform vec3 uEarInnerColor;
  uniform vec3 uPatchColorA;
  uniform vec3 uPatchColorB;
  uniform int uPattern;
  uniform int uIsEar;
  uniform vec3 uLightDir;
  uniform float uRimStrength;

  varying vec3 vNormalWorld;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;
  varying vec2 vUv;

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i + vec3(0,0,0));
    float n100 = hash31(i + vec3(1,0,0));
    float n010 = hash31(i + vec3(0,1,0));
    float n110 = hash31(i + vec3(1,1,0));
    float n001 = hash31(i + vec3(0,0,1));
    float n101 = hash31(i + vec3(1,0,1));
    float n011 = hash31(i + vec3(0,1,1));
    float n111 = hash31(i + vec3(1,1,1));
    return mix(
      mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
      mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
      f.z
    );
  }

  vec3 computeFurAlbedo(vec3 pos, vec3 baseCol) {
    vec3 col = baseCol;
    float bellyMask = smoothstep(-0.08, -0.35, pos.y);
    col = mix(col, uBellyColor, bellyMask * 0.55);

    if (uPattern == 1) {
      float stripe = sin(pos.z * 16.0 + noise3(pos * 5.0) * 2.4) * 0.5 + 0.5;
      float stripeMask = smoothstep(0.55, 0.85, stripe) * (1.0 - bellyMask * 0.7);
      col = mix(col, col * 0.58, stripeMask * 0.65);
    } else if (uPattern == 2) {
      float nA = noise3(pos * 3.1 + vec3(1.7, 0.5, 2.3));
      float nB = noise3(pos * 3.4 + vec3(8.2, 4.1, 1.1));
      if (nA > 0.58) col = mix(col, uPatchColorA, smoothstep(0.58, 0.66, nA));
      if (nB > 0.62) col = mix(col, uPatchColorB, smoothstep(0.62, 0.70, nB));
    }

    if (uIsEar == 1) {
      // Soft pink concave inner ear on the front face
      float innerMask = smoothstep(0.012, 0.045, pos.z) *
                        smoothstep(0.10, 0.03, abs(pos.x)) *
                        smoothstep(0.11, -0.02, pos.y) *
                        smoothstep(-0.14, -0.07, pos.y);
      col = mix(col, uEarInnerColor, innerMask * 0.92);
    }
    return col;
  }

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(vViewPos);
    vec3 L = normalize(uLightDir);

    float wrapDiff = clamp((dot(N, L) + 0.55) / 1.55, 0.0, 1.0);
    float fillDiff = clamp(dot(N, normalize(vec3(-0.6, 0.4, -0.5))) * 0.5 + 0.5, 0.0, 1.0);
    float grain = noise3(vLocalPos * 42.0) * 0.08 - 0.04;
    vec3 albedo = computeFurAlbedo(vLocalPos, uBaseColor) + grain;

    float fresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.6);
    vec3 color = albedo * (0.48 + 0.56 * wrapDiff + 0.16 * fillDiff);
    color += uRimColor * fresnel * uRimStrength;

    gl_FragColor = vec4(color, 1.0);
  }
`;

// Instanced Shell Fur shader (1 draw call for up to 10 real-time fluffy fur layers!)
const SHELL_FUR_VERT = /* glsl */ `
  uniform float uShellCount;
  uniform float uFurLength;
  uniform vec3 uFurGravity;

  varying float vLayer;
  varying vec3 vNormalWorld;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;

  void main() {
    float idx = float(gl_InstanceID) + 1.0;
    float h = idx / max(uShellCount, 1.0);
    vLayer = h;
    vLocalPos = position;

    vec3 displaced = position + normal * (h * uFurLength);
    displaced += uFurGravity * (h * h * uFurLength * 0.45);

    vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
    vViewPos = -mvPos.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const SHELL_FUR_FRAG = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform vec3 uTipColor;
  uniform vec3 uRimColor;
  uniform vec3 uBellyColor;
  uniform vec3 uPatchColorA;
  uniform vec3 uPatchColorB;
  uniform int uPattern;
  uniform int uIsEar;
  uniform vec3 uLightDir;
  uniform float uFurDensity;
  uniform float uRimStrength;

  varying float vLayer;
  varying vec3 vNormalWorld;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i + vec3(0,0,0));
    float n100 = hash31(i + vec3(1,0,0));
    float n010 = hash31(i + vec3(0,1,0));
    float n110 = hash31(i + vec3(1,1,0));
    float n001 = hash31(i + vec3(0,0,1));
    float n101 = hash31(i + vec3(1,0,1));
    float n011 = hash31(i + vec3(0,1,1));
    float n111 = hash31(i + vec3(1,1,1));
    return mix(
      mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
      mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
      f.z
    );
  }

  vec3 computeFurAlbedo(vec3 pos, vec3 baseCol) {
    vec3 col = baseCol;
    float bellyMask = smoothstep(-0.08, -0.35, pos.y);
    col = mix(col, uBellyColor, bellyMask * 0.55);

    if (uPattern == 1) {
      float stripe = sin(pos.z * 16.0 + noise3(pos * 5.0) * 2.4) * 0.5 + 0.5;
      float stripeMask = smoothstep(0.55, 0.85, stripe) * (1.0 - bellyMask * 0.7);
      col = mix(col, col * 0.58, stripeMask * 0.65);
    } else if (uPattern == 2) {
      float nA = noise3(pos * 3.1 + vec3(1.7, 0.5, 2.3));
      float nB = noise3(pos * 3.4 + vec3(8.2, 4.1, 1.1));
      if (nA > 0.58) col = mix(col, uPatchColorA, smoothstep(0.58, 0.66, nA));
      if (nB > 0.62) col = mix(col, uPatchColorB, smoothstep(0.62, 0.70, nB));
    }
    return col;
  }

  void main() {
    // Keep front inner ear cleanly bald so pink concavity shows crisply!
    if (uIsEar == 1 && vLocalPos.z > 0.018 && abs(vLocalPos.x) < 0.075 && vLocalPos.y < 0.08 && vLocalPos.y > -0.11) {
      discard;
    }

    vec3 strandCoord = vLocalPos * uFurDensity;
    vec3 cell = floor(strandCoord);
    vec3 localCell = fract(strandCoord) - 0.5;

    float strandHeight = hash31(cell);
    float clump = noise3(vLocalPos * 12.0) * 0.25;
    float maxH = clamp(strandHeight * 0.85 + 0.25 + clump, 0.15, 1.0);

    float distFromCenter = length(localCell);
    float radius = mix(0.52, 0.08, vLayer);

    if (vLayer > maxH || distFromCenter > radius) {
      discard;
    }

    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(vViewPos);
    vec3 L = normalize(uLightDir);

    float wrapDiff = clamp((dot(N, L) + 0.6) / 1.6, 0.0, 1.0);
    float ao = mix(0.55, 1.08, vLayer);

    vec3 rootCol = computeFurAlbedo(vLocalPos, uBaseColor);
    vec3 tipCol = computeFurAlbedo(vLocalPos, uTipColor);
    vec3 albedo = mix(rootCol, tipCol, vLayer);

    float fresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.2);
    vec3 color = albedo * ao * (0.48 + 0.58 * wrapDiff);
    color += uRimColor * fresnel * uRimStrength * (0.65 + 0.6 * vLayer);

    float alpha = smoothstep(1.0, 0.55, vLayer) * 0.92;
    gl_FragColor = vec4(color, alpha);
  }
`;

// Expressive single-draw-call Cat Eye Shader (glowing amber iris, cursor-tracking pupil,
// dual corneal glints, smooth blinking & cute ^ ^ happy squint eyelids!)
const CAT_EYE_VERT = /* glsl */ `
  varying vec3 vLocalNorm;
  varying vec3 vNormalWorld;
  varying vec3 vViewPos;

  void main() {
    vLocalNorm = normalize(position);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const CAT_EYE_FRAG = /* glsl */ `
  uniform vec3 uIrisOuter;
  uniform vec3 uIrisInner;
  uniform vec3 uLidColor;
  uniform vec3 uRimColor;
  uniform vec2 uPupilOffset;
  uniform float uPupilDilation;
  uniform float uBlink;
  uniform float uSquint;
  uniform float uSide;

  varying vec3 vLocalNorm;
  varying vec3 vNormalWorld;
  varying vec3 vViewPos;

  void main() {
    vec2 p = vLocalNorm.xy; // front face of eye sphere

    // Eyelid closing / blinking / happy crescent (^ ^)
    float arch = -0.18 * p.x * p.x;
    float upperEdge = mix(0.88, -0.04, uBlink) + arch;
    float lowerEdge = mix(-0.88, -0.04, uBlink * 0.52) - arch * 0.5;

    // Happy squint (^ ^): curved lower lid pushes upward into a smiling arc!
    float happyArc = 0.28 - 0.85 * p.x * p.x;
    float squintLower = mix(-0.92, happyArc, uSquint);
    float squintUpper = mix(0.92, happyArc + 0.14, uSquint);

    float finalUpper = min(upperEdge, squintUpper);
    float finalLower = max(lowerEdge, squintLower);

    float isLid = step(finalUpper, p.y) + step(p.y, finalLower);

    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(vViewPos);
    vec3 L = normalize(vec3(0.55, 0.78, 0.65));

    if (isLid > 0.5 || vLocalNorm.z < 0.0) {
      // Soft furred eyelid with subtle lash crease
      float wrap = clamp((dot(N, L) + 0.55) / 1.55, 0.0, 1.0);
      float fresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.5);
      vec3 lidCol = uLidColor * (0.48 + 0.54 * wrap) + uRimColor * fresnel * 0.35;

      // Dark cute lash line along closed seam
      float seamDist = min(abs(p.y - finalUpper), abs(p.y - finalLower));
      lidCol *= mix(0.45, 1.0, smoothstep(0.0, 0.075, seamDist));
      gl_FragColor = vec4(lidCol, 1.0);
      return;
    }

    // Iris radial melanin gradient
    vec2 eyeCoord = p - uPupilOffset * 0.28;
    float r = length(eyeCoord);
    float angle = atan(eyeCoord.y, eyeCoord.x);
    float fiber = sin(angle * 28.0) * 0.035 + sin(angle * 13.0) * 0.025;

    vec3 irisCol = mix(uIrisInner, uIrisOuter, smoothstep(0.18, 0.72, r + fiber));
    // Dark limbal ring around outer edge of iris
    irisCol = mix(irisCol, uIrisOuter * 0.22, smoothstep(0.68, 0.90, length(p)));

    // Subtle upper eyelid ambient shadow cast onto top of iris
    float topShadow = smoothstep(finalUpper - 0.16, finalUpper, p.y);
    irisCol *= (1.0 - topShadow * 0.38);

    // Vertical-oval cat pupil (dilates wider when excited/pouncing!)
    float pupilW = 0.27 * uPupilDilation;
    float pupilH = 0.38 * min(1.22, uPupilDilation);
    vec2 pupilP = vec2(eyeCoord.x / pupilW, eyeCoord.y / pupilH);
    float pupilMask = 1.0 - smoothstep(0.86, 1.02, length(pupilP));
    vec3 col = mix(irisCol, vec3(0.03, 0.03, 0.045), pupilMask);

    // Glossy corneal specular highlights (vivid alive look like reference video!)
    vec2 g1Pos = vec2(0.24 * uSide + 0.08, 0.30);
    float glint1 = 1.0 - smoothstep(0.10, 0.16, length(p - g1Pos));
    vec2 g2Pos = vec2(-0.22 * uSide - 0.05, -0.24);
    float glint2 = (1.0 - smoothstep(0.04, 0.09, length(p - g2Pos))) * 0.65;

    // Soft glass Fresnel sheen
    float corneaFresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0) * 0.28;
    col += vec3(1.0, 0.99, 0.96) * clamp(glint1 + glint2 + corneaFresnel, 0.0, 1.0);

    gl_FragColor = vec4(col, 1.0);
  }
`;

function createBlobShadowTexture() {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(10, 12, 18, 0.44)');
  grad.addColorStop(0.55, 'rgba(10, 12, 18, 0.18)');
  grad.addColorStop(1.0, 'rgba(10, 12, 18, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

// Sculpt a single smooth organic torso (fuller chest + rounded rump in 1 mesh!)
function createSculptedTorsoGeometry() {
  const geo = new THREE.SphereGeometry(0.36, 16, 12);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i) * 0.88;
    let y = pos.getY(i) * 0.84;
    let z = pos.getZ(i) * 1.36;
    // Slight chest puff at front (+z) and haunch fullness at rear (-z)
    if (z > 0.12) {
      const t = (z - 0.12) / 0.38;
      y += t * 0.03;
      x *= 1.0 + t * 0.06;
    } else if (z < -0.1) {
      const t = (-z - 0.1) / 0.4;
      x *= 1.0 + t * 0.08;
      y -= t * 0.015;
    }
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

// Sculpt a single smooth adorable chunky cat head (subtle cheeks & muzzle in 1 mesh!)
function createSculptedHeadGeometry() {
  const geo = new THREE.SphereGeometry(0.345, 18, 14);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i) * 1.15;
    let y = pos.getY(i) * 0.96;
    let z = pos.getZ(i) * 1.01;

    // Puffed cheeks on lower sides
    if (y < 0.02 && y > -0.22 && z > -0.05) {
      const cheekFactor = Math.sin(Math.min(1, Math.abs(x) / 0.36) * Math.PI) *
                          (1.0 - Math.abs(y + 0.09) / 0.16);
      if (cheekFactor > 0) {
        x += Math.sign(x) * cheekFactor * 0.048;
        z += cheekFactor * 0.022;
      }
    }
    // Gentle muzzle bump at front-bottom center
    if (z > 0.18 && y < 0.02 && y > -0.22 && Math.abs(x) < 0.18) {
      const m = (1.0 - Math.abs(x) / 0.18) * (1.0 - Math.abs(y + 0.09) / 0.13);
      if (m > 0) z += m * 0.065;
    }
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createEarGeometry() {
  const geo = new THREE.ConeGeometry(0.145, 0.29, 10, 3);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i) * 0.62;
    if (y > 0.1) {
      const t = (y - 0.1) / 0.045;
      y -= t * t * 0.018;
    }
    if (z > 0) z *= 0.72;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

// Merge multiple non-indexed or indexed geometries with per-part vertex colors into 1 draw call!
function mergeColoredGeometries(items) {
  const positions = [];
  const normals = [];
  const colors = [];

  for (const { geo, color, matrix } of items) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    g.computeVertexNormals();
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const col = new THREE.Color(color);
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      normals.push(norm.getX(i), norm.getY(i), norm.getZ(i));
      colors.push(col.r, col.g, col.b);
    }
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return merged;
}

function createLowerLegWithPawGeometry() {
  const lower = new THREE.CapsuleGeometry(0.064, 0.14, 4, 8);
  const paw = new THREE.SphereGeometry(0.080, 10, 8);
  const mLower = new THREE.Matrix4().makeTranslation(0, -0.09, 0.01);
  const mPaw = new THREE.Matrix4().compose(
    new THREE.Vector3(0, -0.17, 0.042),
    new THREE.Quaternion(),
    new THREE.Vector3(1.0, 0.68, 1.28)
  );
  const items = [
    { geo: lower, color: 0xffffff, matrix: mLower },
    { geo: paw, color: 0xffffff, matrix: mPaw },
  ];
  const merged = mergeColoredGeometries(items);
  lower.dispose();
  paw.dispose();
  return merged;
}

export class CatModel {
  constructor(initialPreset = 'black', shellLayers = 8) {
    this.root = new THREE.Group();
    this.root.name = 'NekoDeskCatRoot';

    this.shellLayers = shellLayers;
    this.maxShellLayers = 10;
    this.shellMeshes = [];
    this.preset = FUR_PRESETS[initialPreset] || FUR_PRESETS.black;

    // Shared uniforms for fast dynamic color / puff / quality updates
    this.furUniforms = {
      uBaseColor: { value: new THREE.Color(this.preset.baseColor) },
      uTipColor: { value: new THREE.Color(this.preset.tipColor) },
      uRimColor: { value: new THREE.Color(this.preset.rimColor) },
      uBellyColor: { value: new THREE.Color(this.preset.bellyColor) },
      uEarInnerColor: { value: new THREE.Color(this.preset.earInner) },
      uPatchColorA: { value: new THREE.Color(this.preset.patchColorA || 0xd96b20) },
      uPatchColorB: { value: new THREE.Color(this.preset.patchColorB || 0x202229) },
      uPattern: { value: this.preset.pattern || 0 },
      uIsEar: { value: 0 },
      uLightDir: { value: new THREE.Vector3(0.55, 0.78, 0.65).normalize() },
      uRimStrength: { value: 0.44 },
      uShellCount: { value: Math.max(shellLayers, 1) },
      uFurLength: { value: 0.036 },
      uFurDensity: { value: 52.0 },
      uFurGravity: { value: new THREE.Vector3(0, -0.35, -0.15) },
    };

    this.baseFurMat = new THREE.ShaderMaterial({
      uniforms: this.furUniforms,
      vertexShader: BASE_FUR_VERT,
      fragmentShader: BASE_FUR_FRAG,
    });

    this.shellFurMat = new THREE.ShaderMaterial({
      uniforms: this.furUniforms,
      vertexShader: SHELL_FUR_VERT,
      fragmentShader: SHELL_FUR_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
    });

    // Dedicated ear uniforms sharing exact references except uIsEar = 1
    const earUniforms = { ...this.furUniforms, uIsEar: { value: 1 } };
    this.earBaseMat = new THREE.ShaderMaterial({
      uniforms: earUniforms,
      vertexShader: BASE_FUR_VERT,
      fragmentShader: BASE_FUR_FRAG,
    });
    this.earShellMat = new THREE.ShaderMaterial({
      uniforms: earUniforms,
      vertexShader: SHELL_FUR_VERT,
      fragmentShader: SHELL_FUR_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
    });

    // Shared eye uniforms
    this.eyeUniformsBase = {
      uIrisOuter: { value: new THREE.Color(this.preset.eyeIris) },
      uIrisInner: { value: new THREE.Color(this.preset.eyeIrisInner) },
      uLidColor: { value: new THREE.Color(this.preset.baseColor) },
      uRimColor: { value: new THREE.Color(this.preset.rimColor) },
      uPupilOffset: { value: new THREE.Vector2(0, 0) },
      uPupilDilation: { value: 1.0 },
      uBlink: { value: 0.0 },
      uSquint: { value: 0.0 },
    };

    this.faceDetailsMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.52,
      metalness: 0.05,
    });

    // Build all parts (strictly <= 28 draw calls, ~16k tris at 8 shells!)
    this._buildShadow();
    this._buildBody();
    this._buildHead();
    this._buildLegs();
    this._buildTail();

    // Spring physics state for tail segments
    this.tailSpring = this.tailSegments.map(() => ({
      rx: 0,
      ry: 0,
      vx: 0,
      vy: 0,
    }));

    // Expression states
    this.blinkAmount = 0;
    this.happySquint = 0;
    this.pupilDilation = 1.0;
    this.puffAmount = 0;
    this.eyeTargetLocal = new THREE.Vector2(0, 0);

    this.setShellLayers(shellLayers);
  }

  _createFurredPart(geometry, { withShell = true, isEar = false } = {}) {
    const group = new THREE.Group();
    const base = new THREE.Mesh(geometry, isEar ? this.earBaseMat : this.baseFurMat);
    group.add(base);

    if (withShell) {
      const shell = new THREE.InstancedMesh(
        geometry,
        isEar ? this.earShellMat : this.shellFurMat,
        this.maxShellLayers
      );
      shell.frustumCulled = false;
      const identity = new THREE.Matrix4();
      for (let i = 0; i < this.maxShellLayers; i++) {
        shell.setMatrixAt(i, identity);
      }
      shell.instanceMatrix.needsUpdate = true;
      shell.count = this.shellLayers;
      shell.visible = this.shellLayers > 0;
      group.add(shell);
      this.shellMeshes.push(shell);
    }
    return group;
  }

  _buildShadow() {
    const shadowGeo = new THREE.PlaneGeometry(1.25, 1.45);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: createBlobShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    });
    this.blobShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.blobShadow.rotation.x = -Math.PI / 2;
    this.blobShadow.position.set(0, 0.005, 0.02);
    this.root.add(this.blobShadow);
  }

  _buildBody() {
    this.bodyPivot = new THREE.Group();
    this.bodyPivot.position.set(0, 0.43, 0);
    this.root.add(this.bodyPivot);

    const torsoGeo = createSculptedTorsoGeometry();
    this.torso = this._createFurredPart(torsoGeo, { withShell: true });
    this.torso.position.set(0, 0.0, -0.02);
    this.bodyPivot.add(this.torso);
  }

  _buildHead() {
    this.neckPivot = new THREE.Group();
    this.neckPivot.position.set(0, 0.16, 0.34);
    this.bodyPivot.add(this.neckPivot);

    this.headPivot = new THREE.Group();
    this.headPivot.position.set(0, 0.14, 0.09);
    this.neckPivot.add(this.headPivot);

    // Sculpted single-mesh chunky head (base + shell = 2 draw calls)
    const headGeo = createSculptedHeadGeometry();
    this.headMesh = this._createFurredPart(headGeo, { withShell: true });
    this.headPivot.add(this.headMesh);

    // Ears (2 base + 2 shells = 4 draw calls, inner pink painted in shader!)
    const earGeo = createEarGeometry();

    this.earL = new THREE.Group();
    this.earL.position.set(0.22, 0.27, -0.02);
    this.earL.rotation.set(0.08, 0.14, -0.34);
    this.earL.add(this._createFurredPart(earGeo, { withShell: true, isEar: true }));
    this.headPivot.add(this.earL);

    this.earR = new THREE.Group();
    this.earR.position.set(-0.22, 0.27, -0.02);
    this.earR.rotation.set(0.08, -0.14, 0.34);
    this.earR.add(this._createFurredPart(earGeo, { withShell: true, isEar: true }));
    this.headPivot.add(this.earR);

    // Eyes (1 draw call per eye using custom expressive Cat Eye Shader!)
    // Tucked snugly into face contour so outer rim never pokes out at steep 3/4 angles
    const eyeGeo = new THREE.SphereGeometry(0.104, 16, 12);

    const eyeMatL = new THREE.ShaderMaterial({
      uniforms: { ...this.eyeUniformsBase, uSide: { value: 1.0 } },
      vertexShader: CAT_EYE_VERT,
      fragmentShader: CAT_EYE_FRAG,
    });
    const eyeMatR = new THREE.ShaderMaterial({
      uniforms: { ...this.eyeUniformsBase, uSide: { value: -1.0 } },
      vertexShader: CAT_EYE_VERT,
      fragmentShader: CAT_EYE_FRAG,
    });

    this.eyeL = new THREE.Mesh(eyeGeo, eyeMatL);
    this.eyeL.scale.set(1.04, 1.02, 0.65);
    this.eyeL.position.set(0.144, 0.025, 0.258);
    this.eyeL.rotation.y = 0.22;
    this.headPivot.add(this.eyeL);

    this.eyeR = new THREE.Mesh(eyeGeo, eyeMatR);
    this.eyeR.scale.set(1.04, 1.02, 0.65);
    this.eyeR.position.set(-0.144, 0.025, 0.258);
    this.eyeR.rotation.y = -0.22;
    this.headPivot.add(this.eyeR);

    // Merged face details (cute nose + ":3" mouth + 6 delicate whiskers = 1 draw call!)
    this._rebuildFaceDetails();
  }

  _rebuildFaceDetails() {
    if (this.faceDetailsMesh) {
      this.headPivot.remove(this.faceDetailsMesh);
      this.faceDetailsMesh.geometry.dispose();
    }

    const items = [];
    // Nose
    const noseGeo = new THREE.SphereGeometry(0.036, 8, 6);
    const mNose = new THREE.Matrix4().compose(
      new THREE.Vector3(0, -0.068, 0.368),
      new THREE.Quaternion(),
      new THREE.Vector3(1.25, 0.82, 0.78)
    );
    items.push({ geo: noseGeo, color: this.preset.noseColor, matrix: mNose });

    // Mouth arcs
    const mouthGeo = new THREE.TorusGeometry(0.034, 0.0055, 5, 10, Math.PI * 0.85);
    const mMouthL = new THREE.Matrix4().compose(
      new THREE.Vector3(0.031, -0.103, 0.354),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI * 1.1)),
      new THREE.Vector3(1, 1, 1)
    );
    const mMouthR = new THREE.Matrix4().compose(
      new THREE.Vector3(-0.031, -0.103, 0.354),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI * 1.05)),
      new THREE.Vector3(1, 1, 1)
    );
    items.push({ geo: mouthGeo, color: 0x100c12, matrix: mMouthL });
    items.push({ geo: mouthGeo, color: 0x100c12, matrix: mMouthR });

    // 6 Whiskers
    const whiskerGeo = new THREE.CylinderGeometry(0.0022, 0.001, 0.24, 4);
    whiskerGeo.rotateZ(Math.PI / 2);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const mW = new THREE.Matrix4().compose(
          new THREE.Vector3(side * 0.285, -0.075 - i * 0.028, 0.262 - i * 0.012),
          new THREE.Quaternion().setFromEuler(
            new THREE.Euler(0, side * (-0.28 + i * 0.05), side * (0.14 - i * 0.16))
          ),
          new THREE.Vector3(1, 1, 1)
        );
        items.push({ geo: whiskerGeo, color: 0xb8becb, matrix: mW });
      }
    }

    const mergedGeo = mergeColoredGeometries(items);
    noseGeo.dispose();
    mouthGeo.dispose();
    whiskerGeo.dispose();

    this.faceDetailsMesh = new THREE.Mesh(mergedGeo, this.faceDetailsMat);
    this.headPivot.add(this.faceDetailsMesh);
  }

  _buildLegs() {
    this.legs = {};
    const configs = [
      { key: 'FL', pos: [0.165, -0.08, 0.25], isFront: true },
      { key: 'FR', pos: [-0.165, -0.08, 0.25], isFront: true },
      { key: 'BL', pos: [0.175, -0.06, -0.24], isFront: false },
      { key: 'BR', pos: [-0.175, -0.06, -0.24], isFront: false },
    ];

    const upperGeo = new THREE.CapsuleGeometry(0.080, 0.15, 4, 8);
    const lowerPawGeo = createLowerLegWithPawGeometry();

    for (const cfg of configs) {
      const hip = new THREE.Group();
      hip.position.set(...cfg.pos);
      this.bodyPivot.add(hip);

      const upper = this._createFurredPart(upperGeo, { withShell: false });
      upper.position.set(0, -0.10, 0);
      hip.add(upper);

      const knee = new THREE.Group();
      knee.position.set(0, -0.18, 0);
      hip.add(knee);

      const lowerPaw = this._createFurredPart(lowerPawGeo, { withShell: false });
      knee.add(lowerPaw);

      this.legs[cfg.key] = { hip, knee, isFront: cfg.isFront };
    }
  }

  _buildTail() {
    this.tailRoot = new THREE.Group();
    this.tailRoot.position.set(0, 0.05, -0.43);
    this.bodyPivot.add(this.tailRoot);

    this.tailSegments = [];
    let parent = this.tailRoot;
    const segCount = 5;

    for (let i = 0; i < segCount; i++) {
      const t = i / (segCount - 1);
      const radius = THREE.MathUtils.lerp(0.072, 0.050, t);
      const segLen = 0.18;

      const pivot = new THREE.Group();
      if (i > 0) {
        pivot.position.set(0, 0, -segLen);
      }
      parent.add(pivot);

      const segGeo = new THREE.CapsuleGeometry(radius, segLen * 0.72, 4, 8);
      segGeo.rotateX(Math.PI / 2);
      // Add fluffy shell fur on the upper/tip tail segments (keeps draw calls <= 28!)
      const mesh = this._createFurredPart(segGeo, { withShell: i >= 2 });
      mesh.position.set(0, 0, -segLen * 0.5);
      pivot.add(mesh);

      this.tailSegments.push(pivot);
      parent = pivot;
    }
  }

  setFurPreset(presetId) {
    const preset = FUR_PRESETS[presetId] || FUR_PRESETS.black;
    this.preset = preset;

    this.furUniforms.uBaseColor.value.setHex(preset.baseColor);
    this.furUniforms.uTipColor.value.setHex(preset.tipColor);
    this.furUniforms.uRimColor.value.setHex(preset.rimColor);
    this.furUniforms.uBellyColor.value.setHex(preset.bellyColor);
    this.furUniforms.uEarInnerColor.value.setHex(preset.earInner);
    this.furUniforms.uPattern.value = preset.pattern || 0;
    if (preset.patchColorA) this.furUniforms.uPatchColorA.value.setHex(preset.patchColorA);
    if (preset.patchColorB) this.furUniforms.uPatchColorB.value.setHex(preset.patchColorB);

    this.eyeUniformsBase.uIrisOuter.value.setHex(preset.eyeIris);
    this.eyeUniformsBase.uIrisInner.value.setHex(preset.eyeIrisInner);
    this.eyeUniformsBase.uLidColor.value.setHex(preset.baseColor);
    this.eyeUniformsBase.uRimColor.value.setHex(preset.rimColor);

    this._rebuildFaceDetails();
  }

  setShellLayers(layers) {
    const clamped = Math.max(0, Math.min(this.maxShellLayers, Math.round(layers)));
    this.shellLayers = clamped;
    this.furUniforms.uShellCount.value = Math.max(clamped, 1);

    for (const mesh of this.shellMeshes) {
      mesh.count = clamped;
      mesh.visible = clamped > 0;
    }
  }

  updateVisualEffects(dt, velocityWorld, jumpHeight) {
    const targetFurLen = THREE.MathUtils.lerp(0.036, 0.088, this.puffAmount);
    this.furUniforms.uFurLength.value = THREE.MathUtils.lerp(
      this.furUniforms.uFurLength.value,
      targetFurLen,
      Math.min(1, dt * 10)
    );

    const sagX = THREE.MathUtils.clamp(-velocityWorld.x * 0.08, -0.5, 0.5);
    const sagZ = THREE.MathUtils.clamp(-velocityWorld.z * 0.08 - 0.15, -0.6, 0.4);
    this.furUniforms.uFurGravity.value.set(sagX, -0.32, sagZ);

    const heightScale = Math.max(0.45, 1.0 - jumpHeight * 0.18);
    this.blobShadow.scale.set(heightScale, heightScale, 1);
    this.blobShadow.material.opacity = Math.max(0.12, 0.85 - jumpHeight * 0.28);

    // Smoothly update expressive eye shader uniforms
    this.eyeUniformsBase.uBlink.value = THREE.MathUtils.clamp(this.blinkAmount, 0, 1);
    this.eyeUniformsBase.uSquint.value = THREE.MathUtils.clamp(this.happySquint, 0, 1);
    this.eyeUniformsBase.uPupilDilation.value = this.pupilDilation;
    this.eyeUniformsBase.uPupilOffset.value.lerp(this.eyeTargetLocal, Math.min(1, dt * 14));
  }
}
