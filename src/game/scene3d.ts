import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import {
  computeCutsceneCameraRig,
  CutsceneCameraRig,
  CutsceneTargetPart,
  PRESTIGE_CUTSCENE_DURATION_SEC,
  PrestigeCutsceneInfo,
  sampleCutscenePose,
  samplePrestigeCutscenePose,
  Vec3Tuple,
} from './cutscene';
import { resolveGraphicsConfig } from './graphicsConfig';
import { PbrTextureLibrary } from './pbrTextures';
import {
  BearingKinematics,
  computeBearingKinematics,
  computeSwipeStrength,
} from './physics';
import { buildUniqueSpinnerModel, MotionBlurHandles } from './spinnerModelBuilder';
import {
  CameraPreset,
  EffectiveStats,
  GraphicsSettings,
  PhysicsState,
  RendererTelemetry,
  ResolvedGraphicsConfig,
} from './types';

// Pre-allocated scratch math helpers (zero GC in render loop)
const _v3A = new THREE.Vector3();
const _v3B = new THREE.Vector3();
const _ballYAxis = new THREE.Vector3(0, 1, 0);
const _ballPos = new THREE.Vector3();
const _ballQuat = new THREE.Quaternion();
const _ballScale = new THREE.Vector3(1, 1, 1);
const _ballMat4 = new THREE.Matrix4();

const VignetteShader = {
  uniforms: {
    tDiffuse: { value: null },
    offset: { value: 1.05 },
    darkness: { value: 0.72 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float offset;
    uniform float darkness;
    varying vec2 vUv;
    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec2 uv = (vUv - vec2(0.5)) * vec2(offset);
      gl_FragColor = vec4(mix(texel.rgb, texel.rgb * (1.0 - darkness), clamp(dot(uv, uv), 0.0, 1.0)), texel.a);
    }
  `,
};

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  studio: { pos: [0, 3.85, 5.45], target: [0, 0.14, 0] },
  top: { pos: [0, 6.9, 0.35], target: [0, 0.1, 0] },
  macro: { pos: [1.95, 1.75, 2.45], target: [0, 0.36, 0] },
  side: { pos: [5.6, 1.15, 0.6], target: [0, 0.32, 0] },
};

function detectSoftwareGl(): { isSoftware: boolean; rendererName: string } {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return { isSoftware: true, rendererName: 'No WebGL' };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? 'Unknown GPU');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const isSoftware = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return { isSoftware, rendererName: gpu };
  } catch {
    return { isSoftware: true, rendererName: 'Fallback' };
  }
}

function createBrushedBumpTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    const v = 112 + Math.floor((Math.sin(y * 0.7) * 0.5 + 0.5) * 18 + Math.random() * 24);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, size, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

interface DialPbrSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  metalnessMap: THREE.CanvasTexture;
}

function seededRand(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createDialTextureSet(maxAniso: number): DialPbrSet {
  const size = 1024;
  const makeC = (): [HTMLCanvasElement, CanvasRenderingContext2D] => {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    return [c, c.getContext('2d')!];
  };

  const [aC, aCtx] = makeC();
  const [rC, rCtx] = makeC();
  const [bC, bCtx] = makeC();
  const [mC, mCtx] = makeC();
  const cx = size / 2;
  const cy = size / 2;
  const rand = seededRand(4242);

  // Anodized gunmetal slate radial base
  const aGrad = aCtx.createRadialGradient(cx, cy, 48, cx, cy, cx);
  aGrad.addColorStop(0, '#272c36');
  aGrad.addColorStop(0.28, '#1e232c');
  aGrad.addColorStop(0.68, '#161a21');
  aGrad.addColorStop(0.95, '#12151b');
  aGrad.addColorStop(1, '#0e1116');
  aCtx.fillStyle = aGrad;
  aCtx.fillRect(0, 0, size, size);

  // Satin anodized aluminum roughness & semi-metallic baseline
  const rGrad = rCtx.createRadialGradient(cx, cy, 48, cx, cy, cx);
  rGrad.addColorStop(0, '#6e6e6e');
  rGrad.addColorStop(0.55, '#828282');
  rGrad.addColorStop(1, '#989898');
  rCtx.fillStyle = rGrad;
  rCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  mCtx.fillStyle = '#686868';
  mCtx.fillRect(0, 0, size, size);

  // Fine concentric CNC lathe-turning grooves across albedo, roughness, and bump
  for (let rad = 38; rad < cx - 8; rad += 2.2) {
    const wave = Math.sin(rad * 0.48) * 0.5 + 0.5;
    const n = rand();
    const isBand = Math.abs(rad % 44) < 1.2;

    if (isBand) {
      aCtx.strokeStyle = 'rgba(217,155,67,0.13)';
      aCtx.lineWidth = 1.6;
      rCtx.strokeStyle = 'rgba(72,72,72,0.55)';
      rCtx.lineWidth = 1.8;
      bCtx.strokeStyle = 'rgba(92,92,92,0.85)';
      bCtx.lineWidth = 1.8;
      mCtx.strokeStyle = 'rgba(220,220,220,0.45)';
      mCtx.lineWidth = 1.8;
    } else {
      const alpha = 0.018 + wave * 0.022 + n * 0.014;
      aCtx.strokeStyle = n > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha * 1.4})`;
      aCtx.lineWidth = 1.0;

      const rv = Math.round(108 + wave * 28 + (n - 0.5) * 26);
      rCtx.strokeStyle = `rgba(${rv},${rv},${rv},0.38)`;
      rCtx.lineWidth = 1.1;

      const bv = Math.round(112 + wave * 22 + (n - 0.5) * 24);
      bCtx.strokeStyle = `rgba(${bv},${bv},${bv},0.55)`;
      bCtx.lineWidth = 1.1;

      const mv = Math.round(92 + wave * 34);
      mCtx.strokeStyle = `rgba(${mv},${mv},${mv},0.22)`;
      mCtx.lineWidth = 1.0;
    }

    for (const ctx of [aCtx, rCtx, bCtx, mCtx]) {
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Subtle brushed radial satin sheen rays (anisotropic reflection feel)
  for (let i = 0; i < 420; i++) {
    const ang = (i / 420) * Math.PI * 2;
    const lobe = Math.cos(ang * 2 + 0.55);
    const bright = 0.5 + 0.5 * lobe;
    aCtx.strokeStyle = `rgba(255,255,255,${0.014 * bright})`;
    aCtx.lineWidth = 3.2;
    aCtx.beginPath();
    aCtx.moveTo(cx + Math.cos(ang) * 86, cy + Math.sin(ang) * 86);
    aCtx.lineTo(cx + Math.cos(ang) * (cx - 10), cy + Math.sin(ang) * (cx - 10));
    aCtx.stroke();
  }

  // Recessed machined outer groove & inner reference track
  const ringSpecs = [
    { r: cx - 18, w: 6, a: 'rgba(10,12,16,0.75)', b: '#404040', m: '#303030' },
    { r: cx - 80, w: 3, a: 'rgba(217,155,67,0.34)', b: '#505050', m: '#e8e8e8' },
    { r: cx - 134, w: 2, a: 'rgba(217,155,67,0.22)', b: '#5a5a5a', m: '#d4d4d4' },
    { r: 162, w: 2.5, a: 'rgba(217,155,67,0.28)', b: '#555555', m: '#e0e0e0' },
    { r: 112, w: 4, a: 'rgba(8,10,14,0.68)', b: '#383838', m: '#282828' },
  ];
  for (const rs of ringSpecs) {
    aCtx.strokeStyle = rs.a;
    aCtx.lineWidth = rs.w;
    aCtx.beginPath();
    aCtx.arc(cx, cy, rs.r, 0, Math.PI * 2);
    aCtx.stroke();

    bCtx.strokeStyle = rs.b;
    bCtx.lineWidth = rs.w + 1;
    bCtx.beginPath();
    bCtx.arc(cx, cy, rs.r, 0, Math.PI * 2);
    bCtx.stroke();

    mCtx.strokeStyle = rs.m;
    mCtx.lineWidth = rs.w;
    mCtx.beginPath();
    mCtx.arc(cx, cy, rs.r, 0, Math.PI * 2);
    mCtx.stroke();
  }

  // Fine crosshair axes extending between inner ring and outer degree track
  for (let i = 0; i < 4; i++) {
    const rad = (i * Math.PI) / 2;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    aCtx.strokeStyle = 'rgba(217,155,67,0.20)';
    aCtx.lineWidth = 1.6;
    aCtx.beginPath();
    aCtx.moveTo(cx + c * 116, cy + s * 116);
    aCtx.lineTo(cx + c * (cx - 122), cy + s * (cx - 122));
    aCtx.stroke();

    bCtx.strokeStyle = '#5e5e5e';
    bCtx.lineWidth = 2;
    bCtx.beginPath();
    bCtx.moveTo(cx + c * 116, cy + s * 116);
    bCtx.lineTo(cx + c * (cx - 122), cy + s * (cx - 122));
    bCtx.stroke();
  }

  // Crisp laser-etched brass degree graduation ticks (1°, 5°, 15°, 30°, and bold 90° numerals)
  for (let deg = 0; deg < 360; deg += 1) {
    const rad = (deg * Math.PI) / 180;
    const isMajor = deg % 30 === 0;
    const isMid = deg % 15 === 0;
    const isFive = deg % 5 === 0;
    const r0 = isMajor ? cx - 72 : isMid ? cx - 56 : isFive ? cx - 44 : cx - 34;
    const r1 = cx - 22;

    const x0 = cx + Math.cos(rad) * r0;
    const y0 = cy + Math.sin(rad) * r0;
    const x1 = cx + Math.cos(rad) * r1;
    const y1 = cy + Math.sin(rad) * r1;

    aCtx.strokeStyle = isMajor
      ? 'rgba(232,175,84,0.88)'
      : isMid
        ? 'rgba(217,155,67,0.62)'
        : isFive
          ? 'rgba(195,206,220,0.44)'
          : 'rgba(165,178,194,0.18)';
    aCtx.lineWidth = isMajor ? 3.2 : isMid ? 2.1 : isFive ? 1.5 : 0.9;
    aCtx.beginPath();
    aCtx.moveTo(x0, y0);
    aCtx.lineTo(x1, y1);
    aCtx.stroke();

    if (isFive) {
      // Etched recessed channel in bump, bare bright metal in metalness & roughness
      bCtx.strokeStyle = isMajor ? '#303030' : '#4a4a4a';
      bCtx.lineWidth = isMajor ? 3.6 : 2.0;
      bCtx.beginPath();
      bCtx.moveTo(x0, y0);
      bCtx.lineTo(x1, y1);
      bCtx.stroke();

      rCtx.strokeStyle = isMajor ? '#383838' : '#4c4c4c';
      rCtx.lineWidth = isMajor ? 3.2 : 1.8;
      rCtx.beginPath();
      rCtx.moveTo(x0, y0);
      rCtx.lineTo(x1, y1);
      rCtx.stroke();

      mCtx.strokeStyle = isMajor ? '#f4f4f4' : '#d8d8d8';
      mCtx.lineWidth = isMajor ? 3.2 : 1.8;
      mCtx.beginPath();
      mCtx.moveTo(x0, y0);
      mCtx.lineTo(x1, y1);
      mCtx.stroke();
    }

    if (deg % 30 === 0) {
      const labelR = cx - 104;
      const isCardinal = deg % 90 === 0;
      const font = isCardinal ? '700 28px monospace' : '600 17px monospace';
      for (const [ctx, style] of [
        [aCtx, isCardinal ? 'rgba(235,180,88,0.92)' : 'rgba(186,198,214,0.48)'],
        [rCtx, isCardinal ? '#343434' : '#585858'],
        [bCtx, isCardinal ? '#303030' : '#4e4e4e'],
        [mCtx, isCardinal ? '#f8f8f8' : '#d8d8d8'],
      ] as const) {
        ctx.save();
        ctx.translate(cx + Math.cos(rad) * labelR, cy + Math.sin(rad) * labelR);
        ctx.rotate(rad + Math.PI / 2);
        ctx.fillStyle = style;
        ctx.font = font;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${deg}°`, 0, 0);
        ctx.restore();
      }
    }
  }

  // Subtle radial micro-scratches / patina so the anodized surface feels real up close
  for (let i = 0; i < 120; i++) {
    const a = rand() * Math.PI * 2;
    const rad = 120 + rand() * (cx - 160);
    const sx = cx + Math.cos(a) * rad;
    const sy = cy + Math.sin(a) * rad;
    const dir = a + Math.PI / 2 + (rand() - 0.5) * 0.45;
    const len = 10 + rand() * 34;
    aCtx.strokeStyle = `rgba(210,220,235,${0.03 + rand() * 0.04})`;
    aCtx.lineWidth = 0.8;
    aCtx.beginPath();
    aCtx.moveTo(sx, sy);
    aCtx.lineTo(sx + Math.cos(dir) * len, sy + Math.sin(dir) * len);
    aCtx.stroke();

    rCtx.strokeStyle = 'rgba(62,62,62,0.45)';
    rCtx.lineWidth = 0.9;
    rCtx.beginPath();
    rCtx.moveTo(sx, sy);
    rCtx.lineTo(sx + Math.cos(dir) * len, sy + Math.sin(dir) * len);
    rCtx.stroke();
  }

  const wrap = (canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture => {
    const t = new THREE.CanvasTexture(canvas);
    t.anisotropy = Math.min(8, maxAniso);
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };

  return {
    map: wrap(aC, true),
    roughnessMap: wrap(rC, false),
    bumpMap: wrap(bC, false),
    metalnessMap: wrap(mC, false),
  };
}

function applyBenchCylUvs(geo: THREE.BufferGeometry, radius: number, height: number, uvScale: number): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  if (!pos || !norm || !uv) return geo;
  const uTiles = Math.max(1, Math.round(2 * Math.PI * radius * uvScale));
  const vScale = height * uvScale;
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(norm.getY(i)) > 0.7) {
      uv.setXY(i, pos.getX(i) * uvScale + 0.5, pos.getZ(i) * uvScale + 0.5);
    } else {
      uv.setXY(i, uv.getX(i) * uTiles, (uv.getY(i) - 0.5) * vScale + 0.5);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

function applyBenchTorusUvs(geo: THREE.BufferGeometry, majorR: number, minorR: number, uvScale: number): THREE.BufferGeometry {
  const uv = geo.attributes.uv;
  if (!uv) return geo;
  const uTiles = Math.max(1, Math.round(2 * Math.PI * majorR * uvScale));
  const vTiles = Math.max(1, Math.round(2 * Math.PI * minorR * uvScale));
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * uTiles, uv.getY(i) * vTiles);
  }
  uv.needsUpdate = true;
  return geo;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
  grad.addColorStop(0, 'rgba(0,0,0,0.82)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.34)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface SceneCallbacks {
  onManualFlick: (strength: number, direction: 1 | -1) => void;
  onManualDrag?: (deltaAngle: number) => void;
  onTelemetry?: (telemetry: RendererTelemetry) => void;
}

export class SpinnerScene3D {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private pmrem: THREE.PMREMGenerator;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;

  private isSoftwareGl: boolean;
  private rendererName: string;
  private callbacks: SceneCallbacks;

  // Lights
  private keyLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private rimLight!: THREE.DirectionalLight;
  private softboxLeft: THREE.RectAreaLight | null = null;
  private softboxRight: THREE.RectAreaLight | null = null;
  private cutsceneLight: THREE.PointLight | null = null;

  // Shared procedural textures
  private brushedBump: THREE.CanvasTexture;
  private dialTexSet: DialPbrSet;
  private shadowTex: THREE.CanvasTexture;
  private pbrLib: PbrTextureLibrary;

  // Scene hierarchy
  private benchGroup = new THREE.Group();
  private spinnerRoot = new THREE.Group();
  private rotorGroup = new THREE.Group();
  private cageGroup = new THREE.Group();
  private hubCapGroup = new THREE.Group();
  private evolutionGroup = new THREE.Group();
  private motionBlurGroup = new THREE.Group();
  private particlePoints: THREE.Points | null = null;
  private bearingBallsMesh: THREE.InstancedMesh | null = null;
  private bearingBallCount = 0;
  private bearingPitchR = 0.386;
  private bearingKinematics: BearingKinematics = computeBearingKinematics();
  private lastBallCageAngle = Number.NaN;
  private haloMesh: THREE.Mesh | null = null;
  private coreGlowRing: THREE.Mesh | null = null;
  private counterRing: THREE.Object3D | null = null;
  private motionBlur: MotionBlurHandles | null = null;
  private proxyHitDisc: THREE.Mesh;

  // State tracking for minimal rebuilds
  private lastBuildKey = '';
  private lastBenchQuality = '';
  private graphicsSettings: GraphicsSettings;
  private resolvedConfig: ResolvedGraphicsConfig;
  private cameraGoalPos = new THREE.Vector3(...CAMERA_PRESETS.studio.pos);
  private cameraGoalTarget = new THREE.Vector3(...CAMERA_PRESETS.studio.target);
  private cameraTransitioning = false;
  private contextLost = false;

  // Asset-gated install cutscene state
  private cutscenePhase: 'idle' | 'loading' | 'playing' = 'idle';
  private cutsceneWaitFrames = 0;
  private cutsceneElapsed = 0;
  private cutsceneRig: CutsceneCameraRig | null = null;
  private cutsceneStartCam: Vec3Tuple = [...CAMERA_PRESETS.studio.pos];
  private cutsceneStartTarget: Vec3Tuple = [...CAMERA_PRESETS.studio.target];
  private cutsceneOnComplete: (() => void) | null = null;
  private cutsceneCreepAngle = 0;

  // Godlike Prestige Ascension cutscene state & lazy 3D VFX rig
  private prestigeActive = false;
  private prestigeElapsed = 0;
  private prestigeVisualAngle = 0;
  private prestigeSwapped = false;
  private prestigeStartCam: Vec3Tuple = [...CAMERA_PRESETS.studio.pos];
  private prestigeStartTarget: Vec3Tuple = [...CAMERA_PRESETS.studio.target];
  private prestigeInfo: PrestigeCutsceneInfo | null = null;
  private prestigeOnClimaxSwap: (() => void) | null = null;
  private prestigeOnComplete: (() => void) | null = null;
  private prestigeOnUiUpdate: ((ui: {
    active: boolean;
    flashOpacity: number;
    titleOpacity: number;
    info: PrestigeCutsceneInfo | null;
  }) => void) | null = null;
  private prestigeGroup: THREE.Group | null = null;
  private prestigeRings: THREE.Group[] = [];
  private prestigeRingMats: THREE.MeshBasicMaterial[] = [];
  private prestigeBeamMesh: THREE.Mesh | null = null;
  private prestigeCoreBeamMesh: THREE.Mesh | null = null;
  private prestigeBeamUniforms: { uOpacity: { value: number }; uTime: { value: number } } | null = null;
  private prestigeSigilMesh: THREE.Mesh | null = null;
  private prestigeSigilUniforms: { uOpacity: { value: number }; uTime: { value: number } } | null = null;
  private prestigeShockMesh: THREE.Mesh | null = null;
  private prestigeShockUniforms: { uProgress: { value: number } } | null = null;
  private prestigeParticles: THREE.Points | null = null;
  private prestigeParticleTex: THREE.CanvasTexture | null = null;
  private prestigeParticleData: Array<{
    baseR: number;
    baseAng: number;
    baseY: number;
    speed: number;
    burstDirX: number;
    burstDirY: number;
    burstDirZ: number;
  }> = [];
  private prestigeLight: THREE.PointLight | null = null;
  private prestigeSavedBg = new THREE.Color(0x07090e);
  private prestigeSavedFogColor = new THREE.Color(0x07090e);
  private prestigeCosmicBg = new THREE.Color(0x03050d);
  private cutsceneMaterialSwaps: Array<{ mesh: THREE.Mesh; orig: THREE.Material | THREE.Material[] }> = [];
  private cutsceneTempClones: THREE.Material[] = [];
  private cutsceneHighlightMats: Array<{
    mat: THREE.Material;
    origColor: THREE.Color | null;
    origEmissive: THREE.Color | null;
    origEmissiveIntensity: number;
  }> = [];
  private cutsceneDimMats: Array<{
    mat: THREE.Material;
    origColor: THREE.Color | null;
    origEmissive: THREE.Color | null;
    origEmissiveIntensity: number;
  }> = [];

  // Compressed-air blower VFX & subtle thermal glow
  private airJetActive = false;
  private airJetDir: 1 | -1 = 1;
  private airJetIntensity = 0;
  private airJetElapsed = 0;
  private airJetGroup: THREE.Group | null = null;
  private airJetConeUniforms: { uOpacity: { value: number }; uTime: { value: number } } | null = null;
  private airJetStreaks: THREE.Points | null = null;
  private airJetParticleTex: THREE.CanvasTexture | null = null;
  private airJetStreakData: Array<{ u: number; rad: number; ang: number; speed: number }> = [];
  private bearingThermalMats: Array<{
    mat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
    origEmissive: THREE.Color;
    origEmissiveIntensity: number;
    weight: number;
  }> = [];

  // Pointer swipe interaction
  private raycaster = new THREE.Raycaster();
  private pointerDown = false;
  private pointerOnSpinner = false;
  private pointerLastX = 0;
  private pointerLastY = 0;
  private pointerLastTime = 0;
  private pointerTotalDist = 0;
  private spinnerCenterScreenX = 0;
  private spinnerCenterScreenY = 0;
  private swipeSamples: Array<{ t: number; angle: number }> = [];
  private swipeNetAngle = 0;

  // Scheduling & FPS measurement
  private frameId = 0;
  private disposed = false;
  private lastRenderTime = 0;
  private lastSimTime = 0;
  private fpsSamples: number[] = [];
  private currentFps = 0;
  private telemetryTimer = 0;
  private adaptiveScale = 1.0;
  private idleSuspended = false;
  private wakeFlag = true;
  private titleMode = true;
  private titleOrbitAngle = 0;

  // External hooks
  private getSimSnapshot: () => { physics: PhysicsState; stats: EffectiveStats };
  private stepSim: (dt: number) => void;

  constructor(
    container: HTMLElement,
    initialGraphics: GraphicsSettings,
    callbacks: SceneCallbacks,
    getSimSnapshot: () => { physics: PhysicsState; stats: EffectiveStats },
    stepSim: (dt: number) => void,
  ) {
    this.container = container;
    this.graphicsSettings = { ...initialGraphics };
    this.callbacks = callbacks;
    this.getSimSnapshot = getSimSnapshot;
    this.stepSim = stepSim;

    const gpu = detectSoftwareGl();
    this.isSoftwareGl = gpu.isSoftware;
    this.rendererName = gpu.rendererName;

    this.resolvedConfig = resolveGraphicsConfig(
      this.graphicsSettings,
      window.devicePixelRatio || 1,
      this.isSoftwareGl,
      this.adaptiveScale,
    );

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = this.resolvedConfig.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setPixelRatio(this.resolvedConfig.pixelRatio);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.domElement.setAttribute('aria-label', 'Interactive 3D fidget spinner viewport');
    this.renderer.domElement.dataset.testid = 'spinner-canvas';
    container.appendChild(this.renderer.domElement);

    // WebGL context safety
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x07090e);
    this.scene.fog = new THREE.FogExp2(0x07090e, 0.042);

    // Procedural studio environment map on EVERY device
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.72;

    const initFov = w / h < 0.85 ? 58 : 40;
    this.camera = new THREE.PerspectiveCamera(initFov, w / h, 0.1, 80);
    this.camera.position.set(...CAMERA_PRESETS.studio.pos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(...CAMERA_PRESETS.studio.target);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 2.6;
    this.controls.maxDistance = 12.0;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.addEventListener('start', () => {
      this.cameraTransitioning = false;
      this.wake();
    });
    this.controls.addEventListener('change', () => this.wake());

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.brushedBump = createBrushedBumpTexture();
    this.dialTexSet = createDialTextureSet(maxAniso);
    this.shadowTex = createContactShadowTexture();
    this.pbrLib = new PbrTextureLibrary(maxAniso);

    this.setupLighting();
    this.buildBench();

    // Invisible simplified hit disc for fast drag-to-spin raycasting
    this.proxyHitDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(2.55, 2.55, 0.65, 16),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    this.proxyHitDisc.position.y = 0.42;
    this.scene.add(this.proxyHitDisc);

    this.spinnerRoot.position.set(0, 0.42, 0);
    this.spinnerRoot.add(this.rotorGroup);
    this.spinnerRoot.add(this.cageGroup);
    this.spinnerRoot.add(this.hubCapGroup);
    this.spinnerRoot.add(this.evolutionGroup);
    this.spinnerRoot.add(this.motionBlurGroup);
    this.scene.add(this.spinnerRoot);

    this.setupComposer();
    this.applyParticles();
    this.rebuildSpinnerIfNeeded(this.getSimSnapshot().stats, true);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind pointer & resize listeners
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerCancel);
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    const now = performance.now();
    this.lastSimTime = now;
    this.lastRenderTime = now;
    // Draw frame 1 immediately so Title Screen and gameplay never flash blank
    this.renderer.render(this.scene, this.camera);
    this.scheduleNext();
  }

  public setTitleMode(enabled: boolean): void {
    this.titleMode = enabled;
    if (!enabled) {
      this.setCameraPreset(this.graphicsSettings.cameraPreset);
    }
    this.wake();
  }

  public wake(): void {
    this.wakeFlag = true;
    this.idleSuspended = false;
  }

  public updateGraphics(next: GraphicsSettings): void {
    this.graphicsSettings = { ...next };
    this.resolvedConfig = resolveGraphicsConfig(
      next,
      window.devicePixelRatio || 1,
      this.isSoftwareGl,
      this.adaptiveScale,
    );
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setPixelRatio(this.resolvedConfig.pixelRatio);
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = this.resolvedConfig.shadowsEnabled;
    if (this.keyLight) {
      this.keyLight.castShadow = this.resolvedConfig.shadowsEnabled;
      this.keyLight.shadow.mapSize.set(this.resolvedConfig.shadowMapSize, this.resolvedConfig.shadowMapSize);
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
    }
    if (this.softboxLeft && this.softboxRight) {
      this.softboxLeft.visible = this.resolvedConfig.softboxesEnabled;
      this.softboxRight.visible = this.resolvedConfig.softboxesEnabled;
    }
    if (this.composer) {
      this.composer.setSize(w, h);
      this.composer.setPixelRatio(this.resolvedConfig.pixelRatio);
    }
    if (this.bloomPass) {
      const useBloom = this.resolvedConfig.bloomEnabled && this.resolvedConfig.bloomStrength > 0;
      this.bloomPass.enabled = useBloom;
      this.bloomPass.strength = useBloom ? this.resolvedConfig.bloomStrength : 0;
    }
    this.applyParticles();
    this.rebuildBenchIfNeeded();
    this.rebuildSpinnerIfNeeded(this.getSimSnapshot().stats, true);
    this.wake();
  }

  public setCameraPreset(preset: CameraPreset): void {
    const spec = CAMERA_PRESETS[preset] ?? CAMERA_PRESETS.studio;
    this.cameraGoalPos.set(...spec.pos);
    this.cameraGoalTarget.set(...spec.target);
    this.cameraTransitioning = true;
    this.wake();
  }

  public isCutsceneActive(): boolean {
    return this.cutscenePhase !== 'idle' || this.prestigeActive;
  }

  private ensureAirJetVfx(): void {
    if (this.airJetGroup) return;
    const g = new THREE.Group();
    g.visible = false;

    // Sleek machined aluminum & brass blowgun nozzle body + collar (positioned safely outside outer rim)
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x3b4454,
      metalness: 0.85,
      roughness: 0.32,
    });
    const tipMat = new THREE.MeshStandardMaterial({
      color: 0xd9a048,
      metalness: 0.92,
      roughness: 0.24,
    });
    const nozzleAssembly = new THREE.Group();
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.085, 0.95, 18), bodyMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0, 0.68);
    nozzleAssembly.add(barrel);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.16, 18), tipMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0, 0.34);
    nozzleAssembly.add(collar);

    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.058, 0.28, 18), tipMat);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(0, 0, 0.12);
    nozzleAssembly.add(tip);

    // Subtle mounting base post angled back toward the edge
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.075, 0.65, 14), bodyMat);
    grip.position.set(0.18, -0.18, 0.92);
    grip.rotation.z = 0.58;
    nozzleAssembly.add(grip);
    g.add(nozzleAssembly);

    // Additive feathered compressed-air jet cone extending tangentially across the spinner arm tips
    this.airJetConeUniforms = {
      uOpacity: { value: 0 },
      uTime: { value: 0 },
    };
    const coneMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: this.airJetConeUniforms,
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          vNormalView = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        uniform float uOpacity;
        uniform float uTime;
        void main() {
          vec3 vd = normalize(vViewPos);
          float fres = pow(abs(dot(vNormalView, vd)), 1.15);
          // vUv.y = 1 near nozzle tip, 0 at far end of jet
          float along = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.9, vUv.y);
          float bands = 0.72 + 0.28 * sin(vUv.y * 28.0 + uTime * 34.0);
          float streak = 0.78 + 0.22 * sin(vUv.x * 25.13 + uTime * 16.0);
          vec3 col = mix(vec3(0.55, 0.85, 1.0), vec3(0.92, 0.97, 1.0), vUv.y);
          float a = uOpacity * fres * along * bands * streak * 0.48;
          if (a < 0.004) discard;
          gl_FragColor = vec4(col, a);
        }
      `,
    });
    // Cylinder tip (top, radius 0.03) at nozzle z=0 -> expands toward z=-2.45 (bottom, radius 0.38)
    const coneGeo = new THREE.CylinderGeometry(0.032, 0.38, 2.45, 24, 1, true);
    const coneMesh = new THREE.Mesh(coneGeo, coneMat);
    coneMesh.rotation.x = Math.PI / 2;
    coneMesh.position.set(0, 0, -1.24);
    g.add(coneMesh);

    // Fast-moving air micro-streaks inside the cone
    const count = 48;
    const pos = new Float32Array(count * 3);
    this.airJetStreakData = [];
    for (let i = 0; i < count; i++) {
      const u = Math.random();
      const rad = Math.random();
      const ang = Math.random() * Math.PI * 2;
      const speed = 1.65 + Math.random() * 1.45;
      this.airJetStreakData.push({ u, rad, ang, speed });
      const r = (0.03 + u * 0.34) * rad;
      pos[i * 3] = Math.cos(ang) * r;
      pos[i * 3 + 1] = Math.sin(ang) * r;
      pos[i * 3 + 2] = -u * 2.45;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const tc = document.createElement('canvas');
    tc.width = 64;
    tc.height = 64;
    const tCtx = tc.getContext('2d')!;
    const tGrad = tCtx.createRadialGradient(32, 32, 0, 32, 32, 32);
    tGrad.addColorStop(0, 'rgba(235, 250, 255, 1.0)');
    tGrad.addColorStop(0.35, 'rgba(180, 232, 255, 0.7)');
    tGrad.addColorStop(0.7, 'rgba(120, 205, 255, 0.18)');
    tGrad.addColorStop(1, 'rgba(120, 205, 255, 0.0)');
    tCtx.fillStyle = tGrad;
    tCtx.fillRect(0, 0, 64, 64);
    this.airJetParticleTex = new THREE.CanvasTexture(tc);
    const pMat = new THREE.PointsMaterial({
      color: 0xc8eeff,
      map: this.airJetParticleTex,
      size: 0.16,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.airJetStreaks = new THREE.Points(pGeo, pMat);
    g.add(this.airJetStreaks);

    // Position nozzle on +X side aimed tangentially along -Z (for CCW +Y spin)
    g.position.set(1.76, 0.44, 1.32);
    g.rotation.y = 0.28;
    this.scene.add(g);
    this.airJetGroup = g;
  }

  public setAirJetActive(active: boolean, direction: 1 | -1 = 1): void {
    this.airJetActive = active;
    this.airJetDir = direction;
    if (active) {
      this.ensureAirJetVfx();
      this.wake();
    }
  }

  private isPartTagHighlighted(tag: CutsceneTargetPart | undefined, target: CutsceneTargetPart): boolean {
    if (!tag) return false;
    if (tag === target) return true;
    if (target === 'bearingCore') {
      return tag === 'balls' || tag === 'raceway' || tag === 'cage' || tag === 'seals' || tag === 'lubricant';
    }
    return false;
  }

  private getObjectPartTag(obj: THREE.Object3D): CutsceneTargetPart | undefined {
    let cur: THREE.Object3D | null = obj;
    while (cur && cur !== this.spinnerRoot) {
      const tag = cur.userData?.partTag as CutsceneTargetPart | undefined;
      if (tag) return tag;
      cur = cur.parent;
    }
    return undefined;
  }

  private recordMatEntry(mat: THREE.Material) {
    const anyMat = mat as THREE.MeshStandardMaterial & THREE.MeshBasicMaterial;
    return {
      mat,
      origColor: anyMat.color instanceof THREE.Color ? anyMat.color.clone() : null,
      origEmissive: anyMat.emissive instanceof THREE.Color ? anyMat.emissive.clone() : null,
      origEmissiveIntensity: typeof anyMat.emissiveIntensity === 'number' ? anyMat.emissiveIntensity : 0,
    };
  }

  private applyCutsceneHighlights(target: CutsceneTargetPart): void {
    this.restoreCutsceneHighlights();
    for (const entry of this.bearingThermalMats) {
      entry.mat.emissive.copy(entry.origEmissive);
      entry.mat.emissiveIntensity = entry.origEmissiveIntensity;
    }
    const groups = [this.rotorGroup, this.cageGroup, this.hubCapGroup, this.evolutionGroup];
    const hiClones = new Map<THREE.Material, THREE.Material>();
    const dimClones = new Map<THREE.Material, THREE.Material>();

    const getClone = (mat: THREE.Material, isMatch: boolean): THREE.Material => {
      const map = isMatch ? hiClones : dimClones;
      const existing = map.get(mat);
      if (existing) return existing;
      const cloned = mat.clone();
      map.set(mat, cloned);
      this.cutsceneTempClones.push(cloned);
      const entry = this.recordMatEntry(cloned);
      if (isMatch) {
        this.cutsceneHighlightMats.push(entry);
      } else {
        this.cutsceneDimMats.push(entry);
      }
      return cloned;
    };

    for (const grp of groups) {
      grp.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh && !(obj as THREE.InstancedMesh).isInstancedMesh) return;
        const tag = this.getObjectPartTag(obj);
        const isMatch = this.isPartTagHighlighted(tag, target);
        const orig = mesh.material;
        this.cutsceneMaterialSwaps.push({ mesh, orig });
        if (Array.isArray(orig)) {
          mesh.material = orig.map((mt) => getClone(mt, isMatch));
        } else if (orig) {
          mesh.material = getClone(orig, isMatch);
        }
      });
    }

    // Apply clear initial contrast immediately so frame 1 already highlights the upgraded part
    this.updateCutsceneHighlights(0.45);
  }

  private updateCutsceneHighlights(intensity01: number): void {
    const t = Math.max(0, Math.min(1, intensity01));
    const useBloom = this.resolvedConfig.bloomEnabled && this.resolvedConfig.bloomStrength > 0;
    const peakEmissive = useBloom ? 0.64 : 0.94;
    const hiColorTint = 0xffc857;
    const dimFactor = 1 - 0.56 * t;
    const tmpCol = new THREE.Color(hiColorTint);

    for (const entry of this.cutsceneHighlightMats) {
      const mat = entry.mat as THREE.MeshStandardMaterial & THREE.MeshBasicMaterial;
      if (entry.origEmissive && mat.emissive) {
        mat.emissive.copy(entry.origEmissive).lerp(tmpCol, 0.78 * t);
        mat.emissiveIntensity = Math.max(entry.origEmissiveIntensity, peakEmissive * t);
      } else if (entry.origColor && mat.color) {
        mat.color.copy(entry.origColor).lerp(tmpCol, 0.42 * t);
      }
      if (entry.origColor && mat.color && entry.origEmissive) {
        mat.color.copy(entry.origColor).multiplyScalar(1 + 0.14 * t);
      }
    }

    for (const entry of this.cutsceneDimMats) {
      const mat = entry.mat as THREE.MeshStandardMaterial & THREE.MeshBasicMaterial;
      if (entry.origColor && mat.color) {
        mat.color.copy(entry.origColor).multiplyScalar(dimFactor);
      }
      if (entry.origEmissive && mat.emissive) {
        mat.emissiveIntensity = entry.origEmissiveIntensity * (1 - 0.72 * t);
      }
    }
  }

  private restoreCutsceneHighlights(): void {
    for (const swap of this.cutsceneMaterialSwaps) {
      swap.mesh.material = swap.orig;
    }
    this.cutsceneMaterialSwaps = [];
    for (const mat of this.cutsceneTempClones) {
      mat.dispose();
    }
    this.cutsceneTempClones = [];
    this.cutsceneHighlightMats = [];
    this.cutsceneDimMats = [];
  }

  public playInstallCutscene(
    part: CutsceneTargetPart,
    stats: EffectiveStats,
    onComplete?: () => void,
  ): void {
    // Finish any prior cutscene cleanly before starting a new one
    if (this.cutscenePhase !== 'idle') {
      const prevCb = this.cutsceneOnComplete;
      this.cutsceneOnComplete = null;
      this.cutscenePhase = 'idle';
      this.cutsceneRig = null;
      this.restoreCutsceneHighlights();
      if (this.cutsceneLight) this.cutsceneLight.intensity = 0;
      this.controls.enabled = true;
      prevCb?.();
    }

    this.cutsceneStartCam = [this.camera.position.x, this.camera.position.y, this.camera.position.z];
    this.cutsceneStartTarget = [this.controls.target.x, this.controls.target.y, this.controls.target.z];
    this.cameraTransitioning = false;

    // Synchronously rebuild spinner assets & wait for GPU compile + settled frames before camera moves
    this.rebuildSpinnerIfNeeded(stats, true);
    this.applyCutsceneHighlights(part);
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.cutsceneRig = computeCutsceneCameraRig(part, stats, this.rotorGroup.rotation.y);
    this.cutsceneElapsed = 0;
    this.cutsceneCreepAngle = 0;
    this.cutsceneWaitFrames = this.isSoftwareGl ? 1 : 2;
    this.cutsceneOnComplete = onComplete ?? null;
    this.cutscenePhase = 'loading';
    this.controls.enabled = false;
    this.wake();
  }

  private ensurePrestigeVfx(): void {
    if (this.prestigeGroup) return;
    const g = new THREE.Group();
    g.visible = false;

    // 1. Three sculptural counter-rotating astrolabe gyro rings with luminous orbital nodes
    const ringSpecs = [
      { r: 2.08, tube: 0.032, color: 0xffc85e, tiltX: 0.42, tiltZ: 0.18, nodes: 6 },
      { r: 2.58, tube: 0.025, color: 0x6cd0ff, tiltX: -0.68, tiltZ: 0.52, nodes: 8 },
      { r: 3.05, tube: 0.020, color: 0xfff0c8, tiltX: 1.05, tiltZ: -0.35, nodes: 4 },
    ];
    this.prestigeRings = [];
    this.prestigeRingMats = [];
    for (const spec of ringSpecs) {
      const rg = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({
        color: spec.color,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mainRing = new THREE.Mesh(new THREE.TorusGeometry(spec.r, spec.tube, 12, 96), mat);
      rg.add(mainRing);

      const innerRing = new THREE.Mesh(
        new THREE.TorusGeometry(spec.r - 0.14, spec.tube * 0.42, 8, 72),
        mat,
      );
      rg.add(innerRing);

      const nodeGeo = new THREE.OctahedronGeometry(0.085, 0);
      for (let n = 0; n < spec.nodes; n++) {
        const a = (n / spec.nodes) * Math.PI * 2;
        const node = new THREE.Mesh(nodeGeo, mat);
        node.position.set(Math.cos(a) * spec.r, Math.sin(a) * spec.r, 0);
        rg.add(node);
      }
      rg.rotation.set(spec.tiltX, 0, spec.tiltZ);
      g.add(rg);
      this.prestigeRings.push(rg);
      this.prestigeRingMats.push(mat);
    }

    // 2. Soft volumetric vertical Ascension energy pillar + sharp inner gold core shaft
    this.prestigeBeamUniforms = {
      uOpacity: { value: 0 },
      uTime: { value: 0 },
    };
    const beamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: this.prestigeBeamUniforms,
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          vNormalView = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        uniform float uOpacity;
        uniform float uTime;
        void main() {
          vec3 vd = normalize(vViewPos);
          float fres = pow(abs(dot(vNormalView, vd)), 1.45);
          float vFade = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.62, 1.0, vUv.y));
          float pulse = 0.88 + 0.12 * sin(vUv.y * 22.0 - uTime * 6.0);
          float spiral = 0.85 + 0.15 * sin(vUv.x * 37.699 + vUv.y * 12.0 - uTime * 3.8);
          vec3 col = mix(vec3(1.0, 0.76, 0.34), vec3(0.42, 0.82, 1.0), smoothstep(0.12, 0.78, vUv.y));
          float a = uOpacity * fres * vFade * pulse * spiral * 0.40;
          if (a < 0.004) discard;
          gl_FragColor = vec4(col, a);
        }
      `,
    });
    const beamGeo = new THREE.CylinderGeometry(1.18, 1.78, 12.5, 42, 1, true);
    this.prestigeBeamMesh = new THREE.Mesh(beamGeo, beamMat);
    this.prestigeBeamMesh.position.y = 5.9;
    g.add(this.prestigeBeamMesh);

    const coreBeamGeo = new THREE.CylinderGeometry(0.28, 0.62, 11.5, 28, 1, true);
    this.prestigeCoreBeamMesh = new THREE.Mesh(coreBeamGeo, beamMat);
    this.prestigeCoreBeamMesh.position.y = 5.4;
    g.add(this.prestigeCoreBeamMesh);

    // 2b. Glowing turntable Ascension sigil / portal disc directly beneath the levitating spinner
    this.prestigeSigilUniforms = {
      uOpacity: { value: 0 },
      uTime: { value: 0 },
    };
    const sigilMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: this.prestigeSigilUniforms,
      vertexShader: `
        varying vec2 vLocal;
        void main() {
          vLocal = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vLocal;
        uniform float uOpacity;
        uniform float uTime;
        void main() {
          if (uOpacity <= 0.002) discard;
          float r = length(vLocal) / 3.25;
          if (r > 1.0) discard;
          float ang = atan(vLocal.y, vLocal.x);
          float core = exp(-r * r * 10.0) * 0.85;
          float ring1 = exp(-pow((r - 0.34) / 0.018, 2.0));
          float ring2 = exp(-pow((r - 0.62) / 0.014, 2.0));
          float ring3 = exp(-pow((r - 0.88) / 0.020, 2.0));
          float arc1 = smoothstep(0.15, 0.55, sin(ang * 3.0 + uTime * 2.1));
          float arc2 = smoothstep(0.35, 0.72, cos(ang * 6.0 - uTime * 1.4));
          float ticks = smoothstep(0.86, 0.96, abs(sin(ang * 12.0 + uTime * 0.8))) * smoothstep(0.66, 0.70, r) * (1.0 - smoothstep(0.82, 0.86, r));
          float energy = core + ring1 * (0.45 + 0.55 * arc1) + ring2 * (0.35 + 0.65 * arc2) + ring3 * 0.72 + ticks * 0.8;
          vec3 col = mix(vec3(1.0, 0.79, 0.36), vec3(0.45, 0.84, 1.0), smoothstep(0.18, 0.85, r));
          float a = clamp(energy, 0.0, 1.0) * uOpacity * (1.0 - smoothstep(0.92, 1.0, r));
          if (a < 0.004) discard;
          gl_FragColor = vec4(col, a * 0.88);
        }
      `,
    });
    this.prestigeSigilMesh = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 6.8), sigilMat);
    this.prestigeSigilMesh.rotation.x = -Math.PI / 2;
    this.prestigeSigilMesh.position.y = 0.068;
    g.add(this.prestigeSigilMesh);

    // 3. Expanding radial Singularity shockwave ring across the turntable
    this.prestigeShockUniforms = { uProgress: { value: 0 } };
    const shockMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: this.prestigeShockUniforms,
      vertexShader: `
        varying vec2 vLocal;
        void main() {
          vLocal = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vLocal;
        uniform float uProgress;
        void main() {
          if (uProgress <= 0.0 || uProgress >= 1.0) discard;
          float r = length(vLocal) / 9.5;
          float front = 0.06 + uProgress * 0.90;
          float band = exp(-pow((r - front) / (0.045 + uProgress * 0.03), 2.0));
          float innerGlow = smoothstep(front, front - 0.14, r) * 0.28;
          float fade = (1.0 - smoothstep(0.35, 1.0, uProgress));
          vec3 col = mix(vec3(0.45, 0.82, 1.0), vec3(1.0, 0.82, 0.42), smoothstep(front - 0.05, front, r));
          float a = (band * 0.88 + innerGlow) * fade;
          if (a < 0.005) discard;
          gl_FragColor = vec4(col, a);
        }
      `,
    });
    this.prestigeShockMesh = new THREE.Mesh(new THREE.PlaneGeometry(19, 19), shockMat);
    this.prestigeShockMesh.rotation.x = -Math.PI / 2;
    this.prestigeShockMesh.position.y = 0.072;
    g.add(this.prestigeShockMesh);

    // 4. 180 swirling soft starlight embers (zero blocky squares)
    if (!this.prestigeParticleTex) {
      const pCanvas = document.createElement('canvas');
      pCanvas.width = 64;
      pCanvas.height = 64;
      const pCtx = pCanvas.getContext('2d');
      if (pCtx) {
        const grad = pCtx.createRadialGradient(32, 32, 0, 32, 32, 32);
        grad.addColorStop(0, 'rgba(255,255,255,1.0)');
        grad.addColorStop(0.22, 'rgba(255,244,214,0.92)');
        grad.addColorStop(0.5, 'rgba(255,214,142,0.34)');
        grad.addColorStop(1, 'rgba(255,214,142,0.0)');
        pCtx.fillStyle = grad;
        pCtx.fillRect(0, 0, 64, 64);
      }
      this.prestigeParticleTex = new THREE.CanvasTexture(pCanvas);
      this.prestigeParticleTex.needsUpdate = true;
    }

    const count = 180;
    const posArr = new Float32Array(count * 3);
    const colArr = new Float32Array(count * 3);
    this.prestigeParticleData = [];
    const goldC = new THREE.Color(0xffcf6e);
    const cyanC = new THREE.Color(0x6fd4ff);
    const whiteC = new THREE.Color(0xfff4db);
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 * 5 + Math.random() * 0.4;
      const baseR = 2.0 + Math.random() * 3.8;
      const baseY = 0.35 + Math.random() * 3.6;
      const speed = 1.6 + Math.random() * 2.4;
      const burstPhi = Math.random() * Math.PI * 2;
      const burstEl = (Math.random() - 0.32) * 1.1;
      const bSpeed = 4.2 + Math.random() * 5.2;
      this.prestigeParticleData.push({
        baseR,
        baseAng: ang,
        baseY,
        speed,
        burstDirX: Math.cos(burstPhi) * Math.cos(burstEl) * bSpeed,
        burstDirY: Math.sin(burstEl) * bSpeed + 1.1,
        burstDirZ: Math.sin(burstPhi) * Math.cos(burstEl) * bSpeed,
      });
      const c = i % 3 === 0 ? goldC : i % 3 === 1 ? cyanC : whiteC;
      colArr[i * 3] = c.r;
      colArr[i * 3 + 1] = c.g;
      colArr[i * 3 + 2] = c.b;
      posArr[i * 3] = Math.cos(ang) * baseR;
      posArr[i * 3 + 1] = baseY;
      posArr[i * 3 + 2] = Math.sin(ang) * baseR;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    const pMat = new THREE.PointsMaterial({
      size: 0.24,
      map: this.prestigeParticleTex,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.prestigeParticles = new THREE.Points(pGeo, pMat);
    g.add(this.prestigeParticles);

    // 5. Dedicated Ascension crown point light
    this.prestigeLight = new THREE.PointLight(0xffd785, 0, 11.0, 1.6);
    this.prestigeLight.position.set(0, 2.2, 0);
    g.add(this.prestigeLight);

    this.prestigeGroup = g;
    this.scene.add(g);
  }

  public playPrestigeCutscene(
    info: PrestigeCutsceneInfo,
    onClimaxSwap: () => void,
    onComplete?: () => void,
    onUiUpdate?: (ui: {
      active: boolean;
      flashOpacity: number;
      titleOpacity: number;
      info: PrestigeCutsceneInfo | null;
    }) => void,
  ): void {
    if (this.cutscenePhase !== 'idle') {
      this.finishCutscene();
    }
    if (this.prestigeActive) {
      this.finishPrestigeCutscene();
    }

    this.ensurePrestigeVfx();
    this.prestigeStartCam = [this.camera.position.x, this.camera.position.y, this.camera.position.z];
    this.prestigeStartTarget = [this.controls.target.x, this.controls.target.y, this.controls.target.z];
    this.prestigeSavedBg.copy(this.scene.background as THREE.Color);
    if (this.scene.fog) {
      this.prestigeSavedFogColor.copy((this.scene.fog as THREE.FogExp2).color);
    }

    this.prestigeInfo = info;
    this.prestigeOnClimaxSwap = onClimaxSwap;
    this.prestigeOnComplete = onComplete ?? null;
    this.prestigeOnUiUpdate = onUiUpdate ?? null;
    this.prestigeElapsed = 0;
    this.prestigeVisualAngle = this.rotorGroup.rotation.y;
    this.prestigeSwapped = false;
    this.prestigeActive = true;
    this.cameraTransitioning = false;
    this.controls.enabled = false;
    if (this.prestigeGroup) this.prestigeGroup.visible = true;
    this.prestigeOnUiUpdate?.({ active: true, flashOpacity: 0, titleOpacity: 0, info });
    this.wake();
  }

  private finishPrestigeCutscene(): void {
    if (!this.prestigeActive) return;
    if (!this.prestigeSwapped) {
      this.prestigeSwapped = true;
      this.prestigeOnClimaxSwap?.();
      this.rebuildSpinnerIfNeeded(this.getSimSnapshot().stats, true);
    }
    this.prestigeActive = false;
    if (this.prestigeGroup) this.prestigeGroup.visible = false;
    if (this.prestigeLight) this.prestigeLight.intensity = 0;
    if (this.prestigeBeamUniforms) this.prestigeBeamUniforms.uOpacity.value = 0;
    if (this.prestigeSigilUniforms) this.prestigeSigilUniforms.uOpacity.value = 0;
    if (this.prestigeShockUniforms) this.prestigeShockUniforms.uProgress.value = 0;
    this.spinnerRoot.position.set(0, 0.42, 0);
    this.spinnerRoot.rotation.set(0, 0, 0);
    this.scene.background = this.prestigeSavedBg.clone();
    if (this.scene.fog) (this.scene.fog as THREE.FogExp2).color.copy(this.prestigeSavedFogColor);
    this.hemiLight.intensity = 0.55;
    this.keyLight.intensity = 2.5;
    this.rimLight.intensity = 1.45;
    if (this.softboxLeft) this.softboxLeft.intensity = 2.4;
    if (this.softboxRight) this.softboxRight.intensity = 2.1;

    this.camera.position.set(...CAMERA_PRESETS.studio.pos);
    this.controls.target.set(...CAMERA_PRESETS.studio.target);
    this.controls.enabled = true;
    this.controls.update();

    const uiCb = this.prestigeOnUiUpdate;
    const doneCb = this.prestigeOnComplete;
    this.prestigeOnUiUpdate = null;
    this.prestigeOnComplete = null;
    this.prestigeOnClimaxSwap = null;
    this.prestigeInfo = null;
    uiCb?.({ active: false, flashOpacity: 0, titleOpacity: 0, info: null });
    this.wake();
    doneCb?.();
  }

  public skipCutscene(): void {
    if (this.prestigeActive) {
      this.finishPrestigeCutscene();
      return;
    }
    if (this.cutscenePhase === 'idle') return;
    this.finishCutscene();
  }

  private finishCutscene(): void {
    this.restoreCutsceneHighlights();
    this.camera.position.set(...this.cutsceneStartCam);
    this.controls.target.set(...this.cutsceneStartTarget);
    this.controls.enabled = true;
    this.controls.update();
    if (this.cutsceneLight) this.cutsceneLight.intensity = 0;
    const cb = this.cutsceneOnComplete;
    this.cutsceneOnComplete = null;
    this.cutsceneRig = null;
    this.cutscenePhase = 'idle';
    this.wake();
    cb?.();
  }

  private setupLighting(): void {
    this.hemiLight = new THREE.HemisphereLight(0x88b0d8, 0x0e1118, 0.55);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffeed4, 2.5);
    this.keyLight.position.set(4.5, 7.2, 4.8);
    this.keyLight.castShadow = this.resolvedConfig.shadowsEnabled;
    this.keyLight.shadow.mapSize.set(this.resolvedConfig.shadowMapSize, this.resolvedConfig.shadowMapSize);
    this.keyLight.shadow.camera.left = -4.2;
    this.keyLight.shadow.camera.right = 4.2;
    this.keyLight.shadow.camera.top = 4.2;
    this.keyLight.shadow.camera.bottom = -4.2;
    this.keyLight.shadow.camera.near = 1;
    this.keyLight.shadow.camera.far = 18;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;

    this.cutsceneLight = new THREE.PointLight(0xffdfb0, 0, 5.2, 2);
    this.cutsceneLight.position.set(0, 1.5, 0);
    this.scene.add(this.cutsceneLight);
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0x63a6d4, 1.45);
    this.rimLight.position.set(-5.2, 3.6, -4.5);
    this.scene.add(this.rimLight);

    if (!this.isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      this.softboxLeft = new THREE.RectAreaLight(0xffe9cc, 2.4, 4.0, 1.8);
      this.softboxLeft.position.set(-4.5, 3.0, 2.2);
      this.softboxLeft.lookAt(0, 0.4, 0);
      this.softboxLeft.visible = this.resolvedConfig.softboxesEnabled;
      this.scene.add(this.softboxLeft);

      this.softboxRight = new THREE.RectAreaLight(0xaad2f0, 2.1, 4.0, 1.8);
      this.softboxRight.position.set(4.5, 2.8, -2.0);
      this.softboxRight.lookAt(0, 0.4, 0);
      this.softboxRight.visible = this.resolvedConfig.softboxesEnabled;
      this.scene.add(this.softboxRight);
    }
  }

  private rebuildBenchIfNeeded(): void {
    const key = `${this.resolvedConfig.modelQuality}|${this.resolvedConfig.flatShading}|${this.resolvedConfig.envMapIntensity}`;
    if (key === this.lastBenchQuality) return;
    this.clearGroup(this.benchGroup);
    this.buildBench();
  }

  private buildBench(): void {
    const isLowPoly = this.resolvedConfig.modelQuality === 'lowpoly';
    const isStandard = this.resolvedConfig.modelQuality === 'standard';
    const flat = this.resolvedConfig.flatShading;
    this.lastBenchQuality = `${this.resolvedConfig.modelQuality}|${this.resolvedConfig.flatShading}|${this.resolvedConfig.envMapIntensity}`;

    const knurlSet = this.pbrLib.get('knurled');
    const brushedSet = this.pbrLib.get('brushed_metal');
    const brassSet = this.pbrLib.get('brass_copper');
    const slateSet = this.pbrLib.get('lab_slate');

    const tableSegs = isLowPoly ? 16 : isStandard ? 32 : 48;
    const baseSegs = isLowPoly ? 20 : isStandard ? 64 : 128;
    const dialSegs = isLowPoly ? 24 : isStandard ? 64 : 128;
    const bezelTubSegs = isLowPoly ? 8 : isStandard ? 16 : 24;
    const bezelRadSegs = isLowPoly ? 20 : isStandard ? 64 : 128;
    const spindleSegs = isLowPoly ? 12 : isStandard ? 32 : 64;
    const shadowSegs = isLowPoly ? 16 : 48;

    // Matte dark laboratory optical table plane with full lab_slate PBR (breadboard grid + mineral grain)
    const tableGeo = applyBenchCylUvs(new THREE.CylinderGeometry(18, 18, 0.2, tableSegs), 18, 0.2, 0.28);
    const tableMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: slateSet.map,
      roughness: 1.0,
      roughnessMap: slateSet.roughnessMap,
      metalness: 1.0,
      metalnessMap: slateSet.metalnessMap,
      bumpMap: isLowPoly ? null : slateSet.bumpMap,
      bumpScale: 0.016,
      flatShading: flat,
      envMapIntensity: this.resolvedConfig.envMapIntensity * 0.85,
    });
    const table = new THREE.Mesh(tableGeo, tableMat);
    table.position.y = -0.26;
    table.receiveShadow = true;
    this.benchGroup.add(table);

    // Anodized precision turntable base with seamless 1:1 diamond-knurled grip skirt
    const baseRim = new THREE.Mesh(
      applyBenchCylUvs(new THREE.CylinderGeometry(3.25, 3.45, 0.22, baseSegs), 3.35, 0.22, 1.35),
      new THREE.MeshStandardMaterial({
        color: 0x262c36,
        roughness: isLowPoly ? 0.62 : 1.0,
        roughnessMap: isLowPoly ? null : knurlSet.roughnessMap,
        metalness: 0.84,
        bumpMap: isLowPoly ? null : knurlSet.bumpMap,
        bumpScale: 0.028,
        flatShading: flat,
        envMapIntensity: this.resolvedConfig.envMapIntensity,
      }),
    );
    baseRim.position.y = -0.09;
    baseRim.receiveShadow = true;
    this.benchGroup.add(baseRim);

    // High-resolution 1024x1024 laser-etched metrology dial plate (full PBR)
    const dialDisc = new THREE.Mesh(
      new THREE.CircleGeometry(3.16, dialSegs),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.dialTexSet.map,
        roughness: 1.0,
        roughnessMap: this.dialTexSet.roughnessMap,
        metalness: 1.0,
        metalnessMap: this.dialTexSet.metalnessMap,
        bumpMap: isLowPoly ? null : this.dialTexSet.bumpMap,
        bumpScale: 0.018,
        flatShading: flat,
        envMapIntensity: this.resolvedConfig.envMapIntensity,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    dialDisc.rotation.x = -Math.PI / 2;
    dialDisc.position.y = 0.022;
    dialDisc.receiveShadow = true;
    this.benchGroup.add(dialDisc);

    // Satin turned-brass precision bezel ring with dedicated brass_copper PBR & balanced torus UVs
    const bezel = new THREE.Mesh(
      applyBenchTorusUvs(new THREE.TorusGeometry(3.18, 0.036, bezelTubSegs, bezelRadSegs), 3.18, 0.036, 0.88),
      new THREE.MeshStandardMaterial({
        color: 0xd4a04a,
        map: brassSet.map,
        roughness: 0.28,
        roughnessMap: brassSet.roughnessMap,
        metalness: 0.96,
        bumpMap: isLowPoly ? null : brassSet.bumpMap,
        bumpScale: 0.008,
        flatShading: flat,
        envMapIntensity: this.resolvedConfig.envMapIntensity,
      }),
    );
    bezel.rotation.x = Math.PI / 2;
    bezel.position.y = 0.014;
    this.benchGroup.add(bezel);

    // Central raised brushed-steel pedestal spindle beneath the hub
    const spindle = new THREE.Mesh(
      applyBenchCylUvs(new THREE.CylinderGeometry(0.46, 0.62, 0.28, spindleSegs), 0.54, 0.28, 0.95),
      new THREE.MeshStandardMaterial({
        color: 0x38404d,
        roughness: isLowPoly ? 0.42 : 0.85,
        roughnessMap: isLowPoly ? null : brushedSet.roughnessMap,
        metalness: 0.92,
        bumpMap: isLowPoly ? null : brushedSet.bumpMap,
        bumpScale: 0.01,
        flatShading: flat,
        envMapIntensity: this.resolvedConfig.envMapIntensity,
      }),
    );
    spindle.position.y = 0.14;
    spindle.castShadow = true;
    spindle.receiveShadow = true;
    this.benchGroup.add(spindle);

    // Soft radial contact shadow beneath the spinner arms
    const shadowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(2.65, shadowSegs),
      new THREE.MeshBasicMaterial({
        map: this.shadowTex,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      }),
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.025;
    this.benchGroup.add(shadowDisc);

    if (!this.benchGroup.parent) {
      this.scene.add(this.benchGroup);
    }
  }

  private setupComposer(): void {
    if (this.isSoftwareGl) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.composer = new EffectComposer(this.renderer);
    this.composer.setSize(w, h);
    this.composer.setPixelRatio(this.resolvedConfig.pixelRatio);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    const useBloom = this.resolvedConfig.bloomEnabled && this.resolvedConfig.bloomStrength > 0;
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(w, h),
      useBloom ? this.resolvedConfig.bloomStrength : 0,
      0.45,
      0.82,
    );
    this.bloomPass.enabled = useBloom;
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new ShaderPass(VignetteShader));
  }

  private applyParticles(): void {
    if (this.particlePoints) {
      this.scene.remove(this.particlePoints);
      this.particlePoints.geometry.dispose();
      (this.particlePoints.material as THREE.Material).dispose();
      this.particlePoints = null;
    }
    if (!this.resolvedConfig.particlesEnabled || this.resolvedConfig.particleCount <= 0) return;

    const count = this.resolvedConfig.particleCount;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 2.8 + Math.random() * 5.2;
      const a = Math.random() * Math.PI * 2;
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = 0.4 + Math.random() * 3.8;
      positions[i * 3 + 2] = Math.sin(a) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xd9c3a0,
      size: 0.045,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.particlePoints = new THREE.Points(geo, mat);
    this.scene.add(this.particlePoints);
  }

  private clearGroup(group: THREE.Group, seenGeos?: Set<THREE.BufferGeometry>, seenMats?: Set<THREE.Material>): void {
    const geos = seenGeos ?? new Set<THREE.BufferGeometry>();
    const mats = seenMats ?? new Set<THREE.Material>();
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.InstancedMesh).isInstancedMesh) {
          const m = obj as THREE.Mesh;
          if (m.geometry && !geos.has(m.geometry)) {
            geos.add(m.geometry);
            m.geometry.dispose();
          }
          if (Array.isArray(m.material)) {
            m.material.forEach((mt) => {
              if (!mats.has(mt)) {
                mats.add(mt);
                mt.dispose();
              }
            });
          } else if (m.material && !mats.has(m.material)) {
            mats.add(m.material);
            m.material.dispose();
          }
        }
      });
    }
  }

  private clearAllSpinnerGroups(): void {
    this.restoreCutsceneHighlights();
    this.bearingThermalMats = [];
    const seenGeos = new Set<THREE.BufferGeometry>();
    const seenMats = new Set<THREE.Material>();
    this.clearGroup(this.rotorGroup, seenGeos, seenMats);
    this.clearGroup(this.cageGroup, seenGeos, seenMats);
    this.clearGroup(this.hubCapGroup, seenGeos, seenMats);
    this.clearGroup(this.evolutionGroup, seenGeos, seenMats);
    this.clearGroup(this.motionBlurGroup, seenGeos, seenMats);
  }

  private cacheBearingThermalMaterials(): void {
    this.bearingThermalMats = [];
    const bearingTags = new Set<CutsceneTargetPart>(['balls', 'raceway', 'cage', 'seals', 'lubricant']);
    const bearingMatWeights = new Map<THREE.Material, number>();
    const nonBearingMats = new Set<THREE.Material>();

    const tagWeight = (tag: CutsceneTargetPart): number => {
      if (tag === 'balls' || tag === 'raceway') return 1.0;
      if (tag === 'cage') return 0.72;
      return 0.36; // seals & lubricant stay cooler/subtler so bearing geometry stays crisp
    };

    const visit = (obj: THREE.Object3D) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh && !(obj as THREE.InstancedMesh).isInstancedMesh) return;
      const tag = this.getObjectPartTag(obj);
      const isBearing = tag ? bearingTags.has(tag) : false;
      const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const m of mats) {
        if (isBearing && tag) {
          const prev = bearingMatWeights.get(m) ?? 0;
          bearingMatWeights.set(m, Math.max(prev, tagWeight(tag)));
        } else {
          nonBearingMats.add(m);
        }
      }
    };

    this.rotorGroup.traverse(visit);
    this.cageGroup.traverse(visit);
    this.hubCapGroup.traverse(visit);
    this.evolutionGroup.traverse(visit);

    for (const [mat, weight] of bearingMatWeights.entries()) {
      // Never tint any material shared with the center cap, body, or accessories
      if (nonBearingMats.has(mat)) continue;
      const m = mat as THREE.MeshStandardMaterial & THREE.MeshLambertMaterial;
      if (!(m.emissive instanceof THREE.Color)) continue;
      this.bearingThermalMats.push({
        mat: m,
        origEmissive: m.emissive.clone(),
        origEmissiveIntensity: typeof m.emissiveIntensity === 'number' ? m.emissiveIntensity : 0,
        weight,
      });
    }
  }

  private rebuildSpinnerIfNeeded(stats: EffectiveStats, force = false): void {
    const traits = Array.from(stats.visualTraits).sort().join(',');
    const key = [
      stats.bodyMaterial.id,
      stats.equippedBearingId,
      stats.equippedBodyId,
      stats.equippedArmWeightId,
      stats.equippedHubId,
      stats.equippedOuterWeightId,
      stats.equippedLubricantId,
      stats.equippedCoatingId,
      stats.equippedBalanceId,
      stats.equippedStabilizerId,
      stats.equippedAccessoryId,
      stats.subComponents.ballTier,
      stats.subComponents.ballFinishTier,
      stats.subComponents.raceTier,
      stats.subComponents.cageTier,
      stats.subComponents.lubeTier,
      stats.subComponents.sealTier,
      stats.subComponents.collarTier,
      stats.subComponents.capTier,
      stats.subComponents.bodyFinishTier,
      stats.subComponents.outerWeightTier,
      stats.subComponents.alloyTier,
      stats.accentHex,
      stats.bearingColorHex,
      stats.visualGlowHex,
      traits,
      this.resolvedConfig.geometrySegments,
      this.resolvedConfig.ballCount,
      this.resolvedConfig.materialTier,
      this.resolvedConfig.modelQuality,
      this.resolvedConfig.flatShading,
      this.resolvedConfig.microDetailsEnabled,
    ].join('|');

    if (!force && key === this.lastBuildKey) return;
    this.lastBuildKey = key;

    this.clearAllSpinnerGroups();
    this.bearingBallsMesh = null;
    this.bearingBallCount = 0;
    this.haloMesh = null;
    this.coreGlowRing = null;
    this.counterRing = null;
    this.motionBlur = null;

    const handles = buildUniqueSpinnerModel(
      {
        rotorGroup: this.rotorGroup,
        cageGroup: this.cageGroup,
        hubCapGroup: this.hubCapGroup,
        evolutionGroup: this.evolutionGroup,
        motionBlurGroup: this.motionBlurGroup,
      },
      stats,
      this.resolvedConfig,
      this.pbrLib,
    );
    this.bearingBallsMesh = handles.bearingBallsMesh;
    this.bearingBallCount = handles.bearingBallCount;
    this.bearingPitchR = handles.bearingPitchR;
    this.bearingKinematics = computeBearingKinematics(handles.bearingPitchR, handles.bearingBallR);
    this.lastBallCageAngle = Number.NaN;
    this.syncBearingBallSpin(this.cageGroup.rotation.y);
    this.haloMesh = handles.haloMesh;
    this.coreGlowRing = handles.coreGlowRing;
    this.counterRing = handles.counterRing;
    this.motionBlur = handles.motionBlur;
    this.cacheBearingThermalMaterials();
  }

  private syncBearingBallSpin(cageAngle: number): void {
    const balls = this.bearingBallsMesh;
    const count = this.bearingBallCount;
    if (!balls || count <= 0) return;
    if (Math.abs(cageAngle - this.lastBallCageAngle) < 1e-6) return;
    this.lastBallCageAngle = cageAngle;

    // Exact pure-rolling ball spin relative to the cage frame (no slip against inner or outer race)
    const localBallSpin = cageAngle * this.bearingKinematics.ballSpinPerCageRatio;
    const orbitR = this.bearingPitchR;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      _ballPos.set(Math.cos(a) * orbitR, 0, Math.sin(a) * orbitR);
      _ballQuat.setFromAxisAngle(_ballYAxis, localBallSpin + i * 1.13);
      _ballMat4.compose(_ballPos, _ballQuat, _ballScale);
      balls.setMatrixAt(i, _ballMat4);
    }
    balls.instanceMatrix.needsUpdate = true;
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (this.titleMode || this.cutscenePhase !== 'idle') return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    _v3A.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
      0.5,
    );
    this.raycaster.setFromCamera(new THREE.Vector2(_v3A.x, _v3A.y), this.camera);
    const hits = this.raycaster.intersectObject(this.proxyHitDisc, false);
    this.pointerDown = true;
    this.pointerOnSpinner = hits.length > 0 && !e.shiftKey && e.button === 0;
    const now = performance.now();
    this.pointerLastX = e.clientX;
    this.pointerLastY = e.clientY;
    this.pointerLastTime = now;
    this.pointerTotalDist = 0;
    this.swipeNetAngle = 0;
    this.swipeSamples = [{ t: now, angle: 0 }];

    if (this.pointerOnSpinner) {
      // Project spinner center to viewport CSS pixels for tangential swipe torque
      _v3B.copy(this.spinnerRoot.position).project(this.camera);
      this.spinnerCenterScreenX = rect.left + (_v3B.x * 0.5 + 0.5) * rect.width;
      this.spinnerCenterScreenY = rect.top + (-_v3B.y * 0.5 + 0.5) * rect.height;
      this.controls.enabled = false;
      this.renderer.domElement.style.cursor = 'grabbing';
    }
    this.wake();
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.pointerDown || !this.pointerOnSpinner) return;
    const now = performance.now();
    const dx = e.clientX - this.pointerLastX;
    const dy = e.clientY - this.pointerLastY;
    const segDist = Math.hypot(dx, dy);
    if (segDist < 0.2) return;

    const midX = (e.clientX + this.pointerLastX) * 0.5;
    const midY = (e.clientY + this.pointerLastY) * 0.5;
    const rx = midX - this.spinnerCenterScreenX;
    const ry = midY - this.spinnerCenterScreenY;
    const r = Math.hypot(rx, ry);

    // 2D cross product matching rotorGroup.rotation.y (+ = CCW on screen, - = CW on screen)
    const tangentialPx = r >= 10 ? (ry * dx - rx * dy) / r : 0;
    const deltaAngle = r >= 10 ? tangentialPx / Math.max(48, r * 0.85) : 0;

    this.pointerTotalDist += segDist;
    this.swipeNetAngle += deltaAngle;
    this.swipeSamples.push({ t: now, angle: this.swipeNetAngle });
    // Keep a short rolling window (~110ms) for smooth, burst-resistant release speed
    const cutoff = now - 110;
    while (this.swipeSamples.length > 2 && this.swipeSamples[0].t < cutoff) {
      this.swipeSamples.shift();
    }
    this.pointerLastX = e.clientX;
    this.pointerLastY = e.clientY;
    this.pointerLastTime = now;

    if (this.pointerTotalDist >= 10 && Math.abs(deltaAngle) > 0.0005) {
      this.callbacks.onManualDrag?.(deltaAngle);
      this.wake();
    }
  };

  private onPointerCancel = (): void => {
    this.pointerDown = false;
    this.pointerOnSpinner = false;
    this.swipeSamples = [];
    this.controls.enabled = true;
    this.renderer.domElement.style.cursor = '';
  };

  private onPointerUp = (): void => {
    if (!this.pointerDown) return;
    const wasOnSpinner = this.pointerOnSpinner;
    const totalDist = this.pointerTotalDist;
    const netAngle = this.swipeNetAngle;
    const samples = this.swipeSamples;
    const now = performance.now();
    const staleMs = Math.max(0, now - this.pointerLastTime);

    this.pointerDown = false;
    this.pointerOnSpinner = false;
    this.swipeSamples = [];
    this.controls.enabled = true;
    this.renderer.domElement.style.cursor = '';

    // Swipe-only launch: stationary clicks and tiny taps never spin the spinner
    if (wasOnSpinner && totalDist >= 18 && Math.abs(netAngle) >= 0.06 && samples.length >= 2) {
      const first = samples[0];
      const last = samples[samples.length - 1];
      const windowDt = Math.max(0.012, (last.t - first.t) / 1000);
      const decay = staleMs > 120 ? Math.max(0.08, Math.exp(-(staleMs - 120) / 140)) : 1;
      const measuredAngVel = ((last.angle - first.angle) / windowDt) * decay;
      const absVel = Math.abs(measuredAngVel);
      const strength = computeSwipeStrength(absVel);
      if (strength > 0) {
        const dirSignal = absVel > 0.25 ? measuredAngVel : netAngle;
        const direction: 1 | -1 = dirSignal >= 0 ? 1 : -1;
        this.callbacks.onManualFlick(strength, direction);
        this.wake();
      }
    }
  };

  private onResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 0.85 ? 58 : 40;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer?.setSize(w, h);
    this.wake();
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.lastSimTime = performance.now();
    } else {
      this.lastSimTime = performance.now();
      this.lastRenderTime = performance.now();
      this.wake();
    }
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.rebuildSpinnerIfNeeded(this.getSimSnapshot().stats, true);
    this.wake();
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 6);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 75);
      }
    };
    this.frameId = window.setTimeout(poll, 6);
  }

  private scheduleNext(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const rawSimDt = (now - this.lastSimTime) / 1000;
    this.lastSimTime = now;
    const clampedSimDt = Math.max(0, Math.min(rawSimDt, 0.08));

    // Simulation ALWAYS advances accurately using real elapsed time regardless of FPS cap or Power Saving Mode!
    if (!this.titleMode && clampedSimDt > 0) {
      this.stepSim(clampedSimDt);
    }

    const { physics, stats } = this.getSimSnapshot();
    this.rebuildSpinnerIfNeeded(stats);

    // Handle 30 FPS hard cap in Power Saving Mode (rendering only!)
    const cap = this.resolvedConfig.fpsCap;
    if (cap > 0 && !this.isSoftwareGl) {
      const minIntervalMs = 1000 / cap;
      if (now - this.lastRenderTime < minIntervalMs - 2) {
        this.frameId = requestAnimationFrame(this.tick);
        return;
      }
    }

    const renderDt = Math.min(0.1, Math.max(0.001, (now - this.lastRenderTime) / 1000));

    // Idle rendering check: save power when spinner is stopped and camera settled
    const isMoving =
      this.titleMode ||
      this.prestigeActive ||
      this.cutscenePhase !== 'idle' ||
      this.airJetActive ||
      this.airJetIntensity > 0.01 ||
      physics.isSpinning ||
      physics.temperatureC > 50.5 ||
      this.cameraTransitioning ||
      this.pointerDown ||
      this.wakeFlag ||
      this.resolvedConfig.particlesEnabled;

    if (!isMoving && !this.isSoftwareGl) {
      this.idleSuspended = true;
      this.telemetryTimer += renderDt;
      if (this.telemetryTimer >= 0.4) {
        this.telemetryTimer = 0;
        this.emitTelemetry();
      }
      this.frameId = requestAnimationFrame(this.tick);
      return;
    }

    this.idleSuspended = false;
    this.wakeFlag = false;

    // Gentle turntable presentation on Title Screen
    if (this.titleMode) {
      this.titleOrbitAngle += renderDt * 0.24;
      this.rotorGroup.rotation.y += renderDt * 1.45;
      this.cageGroup.rotation.y = this.rotorGroup.rotation.y * this.bearingKinematics.cageRatio;
      this.syncBearingBallSpin(this.cageGroup.rotation.y);
      const radius = 5.65;
      this.camera.position.set(
        Math.sin(this.titleOrbitAngle) * radius,
        3.65,
        Math.cos(this.titleOrbitAngle) * radius,
      );
      this.camera.lookAt(0, 0.36, 0);
    } else if (this.prestigeActive) {
      this.prestigeElapsed += renderDt;
      const p = Math.min(1, this.prestigeElapsed / PRESTIGE_CUTSCENE_DURATION_SEC);
      const pose = samplePrestigeCutscenePose(this.prestigeStartCam, this.prestigeStartTarget, p);

      // Swap spinner state atomically at peak Singularity burst
      if (pose.shouldCommitSwap && !this.prestigeSwapped) {
        this.prestigeSwapped = true;
        this.prestigeOnClimaxSwap?.();
        this.rebuildSpinnerIfNeeded(this.getSimSnapshot().stats, true);
      }

      // Levitation, gyroscopic tilt, and visual hyper-spin (earns 0 real revolutions)
      this.spinnerRoot.position.set(0, 0.42 + pose.spinnerLiftY, 0);
      this.spinnerRoot.rotation.set(pose.spinnerTiltX, 0, pose.spinnerTiltZ);
      this.prestigeVisualAngle += pose.spinSpeedRadPerSec * renderDt;
      this.rotorGroup.rotation.y = this.prestigeVisualAngle;
      this.cageGroup.rotation.y = this.prestigeVisualAngle * this.bearingKinematics.cageRatio;
      this.syncBearingBallSpin(this.cageGroup.rotation.y);

      // Camera sweep
      this.camera.position.set(...pose.camPos);
      this.controls.target.set(...pose.target);
      this.camera.lookAt(...pose.target);

      // Cosmic sky/lighting dim into celestial deep indigo
      const bg = this.scene.background as THREE.Color;
      bg.copy(this.prestigeSavedBg).lerp(this.prestigeCosmicBg, pose.cosmicDim);
      if (this.scene.fog) {
        (this.scene.fog as THREE.FogExp2).color.copy(bg);
      }
      this.hemiLight.intensity = THREE.MathUtils.lerp(0.55, 0.16, pose.cosmicDim);
      this.keyLight.intensity = THREE.MathUtils.lerp(2.5, 0.85, pose.cosmicDim);
      this.rimLight.intensity = THREE.MathUtils.lerp(1.45, 2.35, pose.cosmicDim);
      if (this.softboxLeft) this.softboxLeft.intensity = THREE.MathUtils.lerp(2.4, 0.5, pose.cosmicDim);
      if (this.softboxRight) this.softboxRight.intensity = THREE.MathUtils.lerp(2.1, 0.5, pose.cosmicDim);

      // Animate astrolabe gyro rings
      for (let i = 0; i < this.prestigeRings.length; i++) {
        const rg = this.prestigeRings[i];
        rg.position.set(0, 0.42 + pose.spinnerLiftY, 0);
        rg.scale.setScalar(pose.ringScale);
        const dir = i % 2 === 0 ? 1 : -1;
        rg.rotation.y += renderDt * (1.2 + i * 0.65 + (pose.spinSpeedRadPerSec * 0.035)) * dir;
        rg.rotation.x += renderDt * (0.45 + i * 0.28) * dir;
        this.prestigeRingMats[i].opacity = pose.ringIntensity * (i === 2 ? 0.68 : 0.88);
      }

      // Animate vertical Ascension beam, turntable sigil & shockwave
      if (this.prestigeBeamUniforms) {
        this.prestigeBeamUniforms.uOpacity.value = pose.beamOpacity;
        this.prestigeBeamUniforms.uTime.value = this.prestigeElapsed;
      }
      if (this.prestigeSigilUniforms) {
        this.prestigeSigilUniforms.uOpacity.value = Math.max(pose.ringIntensity, pose.beamOpacity);
        this.prestigeSigilUniforms.uTime.value = this.prestigeElapsed;
      }
      if (this.prestigeShockUniforms) {
        this.prestigeShockUniforms.uProgress.value = pose.shockwaveProgress;
      }
      if (this.prestigeLight) {
        this.prestigeLight.position.set(0, 0.42 + pose.spinnerLiftY + 0.35, 0);
        const burstBoost = pose.flashOpacity > 0 ? pose.flashOpacity * 7.5 : 0;
        this.prestigeLight.intensity = Math.max(pose.ringIntensity, pose.beamOpacity) * 4.4 + burstBoost;
      }

      // Animate spiral inward -> outward supernova particles
      if (this.prestigeParticles) {
        const pGeo = this.prestigeParticles.geometry;
        const posAttr = pGeo.attributes.position as THREE.BufferAttribute;
        const pMat = this.prestigeParticles.material as THREE.PointsMaterial;
        const centerY = 0.42 + pose.spinnerLiftY;
        const phase = pose.particlePhase;
        for (let i = 0; i < this.prestigeParticleData.length; i++) {
          const d = this.prestigeParticleData[i];
          if (phase <= 0) {
            const c = -phase;
            const r = THREE.MathUtils.lerp(d.baseR, 0.42, c * c);
            const ang = d.baseAng + this.prestigeElapsed * d.speed * (0.5 + c * 2.0);
            const y = THREE.MathUtils.lerp(d.baseY, centerY, c * 0.75);
            posAttr.setXYZ(i, Math.cos(ang) * r, y, Math.sin(ang) * r);
          } else {
            posAttr.setXYZ(
              i,
              d.burstDirX * phase,
              centerY + d.burstDirY * phase - phase * phase * 0.85,
              d.burstDirZ * phase,
            );
          }
        }
        posAttr.needsUpdate = true;
        pMat.opacity = phase <= 0 ? Math.min(0.95, -phase * 1.65) : Math.max(0, (1 - phase) * 0.95);
      }

      this.prestigeOnUiUpdate?.({
        active: true,
        flashOpacity: pose.flashOpacity,
        titleOpacity: pose.titleCardOpacity,
        info: this.prestigeInfo,
      });

      if (p >= 1) {
        this.finishPrestigeCutscene();
      }
    } else if (this.cutscenePhase !== 'idle' && this.cutsceneRig) {
      this.rotorGroup.rotation.y = physics.angle;
      const cageAngle = physics.angle * this.bearingKinematics.cageRatio;
      if (this.cutscenePhase === 'loading') {
        this.cageGroup.rotation.y = cageAngle;
        this.syncBearingBallSpin(cageAngle);
        this.cutsceneWaitFrames -= 1;
        if (this.cutsceneWaitFrames <= 0) {
          this.cutscenePhase = 'playing';
          this.cutsceneElapsed = 0;
        }
      } else {
        this.cutsceneElapsed += renderDt;
        const p = Math.min(1, this.cutsceneElapsed / this.cutsceneRig.durationSec);
        const pose = sampleCutscenePose(
          this.cutsceneRig,
          this.cutsceneStartCam,
          this.cutsceneStartTarget,
          p,
        );
        this.camera.position.set(...pose.camPos);
        this.controls.target.set(...pose.target);
        this.camera.lookAt(...pose.target);

        if (this.cutsceneRig.creepingCage && !physics.isSpinning) {
          this.cutsceneCreepAngle += renderDt * 0.85;
          this.cageGroup.rotation.y = cageAngle + this.cutsceneCreepAngle;
        } else {
          this.cageGroup.rotation.y = cageAngle;
        }
        this.syncBearingBallSpin(this.cageGroup.rotation.y);

        if (this.cutsceneLight) {
          this.cutsceneLight.position.set(
            (pose.camPos[0] + pose.target[0]) * 0.5,
            pose.target[1] + 0.92,
            (pose.camPos[2] + pose.target[2]) * 0.5,
          );
          // Subtle non-HDR specular graze so Cinematic bloom never washes the part out
          this.cutsceneLight.intensity = pose.highlightIntensity * 1.45;
        }
        this.updateCutsceneHighlights(pose.highlightIntensity);

        if (p >= 1) {
          this.finishCutscene();
        }
      }
    } else {
      // Actual physics-driven rotation
      this.rotorGroup.rotation.y = physics.angle;
      // Exact outer-race-rotating epicyclic kinematics (FTF ≈ 0.614×, BSF ≈ 2.08× relative to cage)
      this.cageGroup.rotation.y = physics.angle * this.bearingKinematics.cageRatio;
      this.syncBearingBallSpin(this.cageGroup.rotation.y);

      // Subtle mechanical wobble/precession scaled directly by physics vibration & imbalance
      if (physics.isSpinning && this.resolvedConfig.decorativeAnimations) {
        const wobbleAmp = (physics.vibration * 0.00055) + (stats.imbalance * 0.012 * Math.min(1, physics.rpm / 1200));
        this.spinnerRoot.rotation.x = Math.sin(physics.angle * 0.5) * wobbleAmp;
        this.spinnerRoot.rotation.z = Math.cos(physics.angle * 0.5) * wobbleAmp;
      } else {
        this.spinnerRoot.rotation.x = THREE.MathUtils.damp(this.spinnerRoot.rotation.x, 0, 8, renderDt);
        this.spinnerRoot.rotation.z = THREE.MathUtils.damp(this.spinnerRoot.rotation.z, 0, 8, renderDt);
      }

      if (this.cameraTransitioning) {
        this.camera.position.lerp(this.cameraGoalPos, 1 - Math.exp(-7 * renderDt));
        this.controls.target.lerp(this.cameraGoalTarget, 1 - Math.exp(-7 * renderDt));
        if (_v3B.copy(this.camera.position).distanceTo(this.cameraGoalPos) < 0.02) {
          this.cameraTransitioning = false;
        }
      }
      this.controls.update();
    }

    // Evolution halo shimmer (skipped in Power Saving Mode)
    if (this.haloMesh && this.resolvedConfig.decorativeAnimations) {
      this.haloMesh.rotation.z += renderDt * (physics.isSpinning ? 1.5 : 0.2);
    }
    if (this.coreGlowRing) {
      const matGlow = this.coreGlowRing.material as THREE.MeshBasicMaterial;
      matGlow.opacity = physics.isSpinning ? 0.55 + Math.min(0.4, physics.rpm / 6000) : 0.35;
    }
    if (this.counterRing && this.resolvedConfig.decorativeAnimations) {
      this.counterRing.rotation.z -= renderDt * (physics.isSpinning ? 2.4 : 0.35);
    }

    // Dual-layer rotational motion blur (ghost silhouettes + GLSL shutter streaks)
    if (this.motionBlur) {
      const absRpm = this.titleMode ? 0 : Math.abs(physics.rpm);
      const blurOn = Boolean(this.graphicsSettings.motionBlurEnabled) && absRpm >= 25;
      if (!blurOn) {
        for (const gm of this.motionBlur.ghostMeshes) gm.visible = false;
        for (const sm of this.motionBlur.shutterMeshes) sm.visible = false;
      } else {
        const dir = physics.direction >= 0 ? 1 : -1;
        // Subtle photographic shutter curve: understated ghosts at mid RPM, silky faint ring at high RPM
        const t = THREE.MathUtils.clamp((absRpm - 35) / 680, 0, 1);
        const smoothT = t * t * (3 - 2 * t);
        const maxArc = (Math.PI / this.motionBlur.arms) * 0.56;
        const trailArc = maxArc * (0.28 + 0.72 * Math.min(1, absRpm / 600));
        const ghostOpacities = [0.16, 0.10, 0.055, 0.025];
        const ghostFade = Math.min(1, t * 1.1) * (1.0 - 0.58 * THREE.MathUtils.clamp((absRpm - 850) / 1100, 0, 1));

        for (let g = 0; g < this.motionBlur.ghostMeshes.length; g++) {
          const gm = this.motionBlur.ghostMeshes[g];
          gm.visible = ghostFade > 0.02;
          gm.rotation.y = physics.angle - dir * trailArc * ((g + 1) / this.motionBlur.ghostMeshes.length);
          const gMat = gm.material as THREE.MeshStandardMaterial;
          gMat.opacity = ghostOpacities[g] * ghostFade;
        }

        const u = this.motionBlur.shutterUniforms;
        u.uPhase.value = physics.angle;
        u.uDir.value = dir;
        u.uTrailSpan.value = 0.28 + smoothT * 4.8;
        u.uOpacity.value = Math.min(0.19, 0.04 + smoothT * 0.15);
        for (const sm of this.motionBlur.shutterMeshes) sm.visible = true;
      }
    }

    // Compressed-air nozzle jet animation & subtle bearing heat glow
    const jetTarget = this.airJetActive && !this.titleMode && !this.isCutsceneActive() ? 1 : 0;
    this.airJetIntensity = THREE.MathUtils.damp(this.airJetIntensity, jetTarget, jetTarget > 0 ? 16 : 9, renderDt);
    if (this.airJetGroup) {
      const showJet = this.airJetIntensity > 0.015;
      this.airJetGroup.visible = showJet;
      if (showJet) {
        this.airJetElapsed += renderDt;
        const dirSign = this.airJetDir >= 0 ? 1 : -1;
        this.airJetGroup.position.set(1.76, 0.44, dirSign * 1.32);
        this.airJetGroup.rotation.y = dirSign >= 0 ? 0.28 : Math.PI - 0.28;
        if (this.airJetConeUniforms) {
          this.airJetConeUniforms.uOpacity.value = this.airJetIntensity;
          this.airJetConeUniforms.uTime.value = this.airJetElapsed;
        }
        if (this.airJetStreaks) {
          const pGeo = this.airJetStreaks.geometry;
          const posAttr = pGeo.attributes.position as THREE.BufferAttribute;
          const pMat = this.airJetStreaks.material as THREE.PointsMaterial;
          for (let i = 0; i < this.airJetStreakData.length; i++) {
            const d = this.airJetStreakData[i];
            d.u = (d.u + renderDt * d.speed) % 1;
            const r = (0.03 + d.u * 0.36) * d.rad;
            const spinAng = d.ang + this.airJetElapsed * 3.0;
            posAttr.setXYZ(i, Math.cos(spinAng) * r, Math.sin(spinAng) * r, -d.u * 2.48);
          }
          posAttr.needsUpdate = true;
          pMat.opacity = this.airJetIntensity * 0.85;
        }
      }
    }

    // View-independent blackbody emissive glow strictly on bearing components (never on the center cap)
    if (this.bearingThermalMats.length > 0 && !this.isCutsceneActive()) {
      const heatNorm = THREE.MathUtils.clamp((physics.temperatureC - 50) / 190, 0, 1);
      const heatEase = Math.pow(heatNorm, 1.35);
      const peakIntensity = this.resolvedConfig.bloomEnabled ? 0.68 : 0.78;
      const glowColorHex =
        physics.temperatureC >= 180 ? 0xff6b14
          : physics.temperatureC >= 105 ? 0xff2a04
            : 0xe64508;
      const glowCol = _v3A.set(
        ((glowColorHex >> 16) & 255) / 255,
        ((glowColorHex >> 8) & 255) / 255,
        (glowColorHex & 255) / 255,
      );
      for (const entry of this.bearingThermalMats) {
        if (heatEase <= 0.001) {
          entry.mat.emissive.copy(entry.origEmissive);
          entry.mat.emissiveIntensity = entry.origEmissiveIntensity;
        } else {
          const blend = Math.min(0.95, Math.sqrt(heatNorm) * 0.92 * entry.weight);
          entry.mat.emissive.setRGB(
            THREE.MathUtils.lerp(entry.origEmissive.r, glowCol.x, blend),
            THREE.MathUtils.lerp(entry.origEmissive.g, glowCol.y, blend),
            THREE.MathUtils.lerp(entry.origEmissive.b, glowCol.z, blend),
          );
          entry.mat.emissiveIntensity = Math.max(
            entry.origEmissiveIntensity,
            heatEase * peakIntensity * entry.weight,
          );
        }
      }
    }

    // Ambient lab dust drift (disabled in Low / Balanced / Power Saving)
    if (this.particlePoints && this.resolvedConfig.particlesEnabled) {
      this.particlePoints.rotation.y += renderDt * (0.04 + Math.min(0.18, physics.rpm / 18000));
    }

    if (!this.contextLost) {
      if (this.resolvedConfig.postProcessingEnabled && this.composer) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    }

    // Track real rendered FPS
    const dtMs = now - this.lastRenderTime;
    this.lastRenderTime = now;
    if (dtMs > 0) {
      this.fpsSamples.push(1000 / dtMs);
      if (this.fpsSamples.length > 20) this.fpsSamples.shift();
      let sum = 0;
      for (let i = 0; i < this.fpsSamples.length; i++) sum += this.fpsSamples[i];
      this.currentFps = Math.round(sum / this.fpsSamples.length);
    }

    // Optional adaptive quality controller
    if (this.graphicsSettings.adaptiveQuality && !this.resolvedConfig.powerSavingMode && !this.isSoftwareGl) {
      if (this.currentFps > 0 && this.currentFps < 36 && this.adaptiveScale > 0.65) {
        this.adaptiveScale = Math.max(0.65, this.adaptiveScale - 0.08);
        this.updateGraphics(this.graphicsSettings);
      } else if (this.currentFps > 56 && this.adaptiveScale < 1.0) {
        this.adaptiveScale = Math.min(1.0, this.adaptiveScale + 0.05);
        this.updateGraphics(this.graphicsSettings);
      }
    }

    this.telemetryTimer += renderDt;
    if (this.telemetryTimer >= 0.35) {
      this.telemetryTimer = 0;
      this.emitTelemetry();
    }

    this.scheduleNext();
  };

  private emitTelemetry(): void {
    this.callbacks.onTelemetry?.({
      rendererName: this.rendererName,
      isSoftwareGl: this.isSoftwareGl,
      fps: this.idleSuspended ? 0 : this.currentFps,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      activePixelRatio: this.renderer.getPixelRatio(),
      idleSuspended: this.idleSuspended,
      effectiveFpsCap: this.resolvedConfig.fpsCap,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);

    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerCancel);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.clearAllSpinnerGroups();
    this.clearGroup(this.benchGroup);
    if (this.prestigeGroup) {
      this.clearGroup(this.prestigeGroup);
      this.scene.remove(this.prestigeGroup);
      this.prestigeGroup = null;
    }
    if (this.prestigeParticleTex) {
      this.prestigeParticleTex.dispose();
      this.prestigeParticleTex = null;
    }
    if (this.airJetGroup) {
      this.clearGroup(this.airJetGroup);
      this.scene.remove(this.airJetGroup);
      this.airJetGroup = null;
    }
    if (this.airJetParticleTex) {
      this.airJetParticleTex.dispose();
      this.airJetParticleTex = null;
    }
    this.brushedBump.dispose();
    this.dialTexSet.map.dispose();
    this.dialTexSet.roughnessMap.dispose();
    this.dialTexSet.bumpMap.dispose();
    this.dialTexSet.metalnessMap.dispose();
    this.shadowTex.dispose();
    this.pbrLib.dispose();
    this.pmrem.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
