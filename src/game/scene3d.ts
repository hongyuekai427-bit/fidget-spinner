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
  sampleCutscenePose,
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
  studio: { pos: [0, 4.45, 5.85], target: [0, 0.12, 0] },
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
    return this.cutscenePhase !== 'idle';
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
      if (this.cutsceneLight) this.cutsceneLight.intensity = 0;
      this.controls.enabled = true;
      prevCb?.();
    }

    this.cutsceneStartCam = [this.camera.position.x, this.camera.position.y, this.camera.position.z];
    this.cutsceneStartTarget = [this.controls.target.x, this.controls.target.y, this.controls.target.z];
    this.cameraTransitioning = false;

    // Synchronously rebuild spinner assets & wait for GPU compile + settled frames before camera moves
    this.rebuildSpinnerIfNeeded(stats, true);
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

  public skipCutscene(): void {
    if (this.cutscenePhase === 'idle') return;
    this.finishCutscene();
  }

  private finishCutscene(): void {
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

  private buildBench(): void {
    const knurlSet = this.pbrLib.get('knurled');
    const brushedSet = this.pbrLib.get('brushed_metal');
    const brassSet = this.pbrLib.get('brass_copper');
    const slateSet = this.pbrLib.get('lab_slate');

    // Matte dark laboratory optical table plane with full lab_slate PBR (breadboard grid + mineral grain)
    const tableGeo = applyBenchCylUvs(new THREE.CylinderGeometry(18, 18, 0.2, 48), 18, 0.2, 0.28);
    const tableMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: slateSet.map,
      roughness: 1.0,
      roughnessMap: slateSet.roughnessMap,
      metalness: 1.0,
      metalnessMap: slateSet.metalnessMap,
      bumpMap: slateSet.bumpMap,
      bumpScale: 0.016,
      envMapIntensity: this.resolvedConfig.envMapIntensity * 0.85,
    });
    const table = new THREE.Mesh(tableGeo, tableMat);
    table.position.y = -0.26;
    table.receiveShadow = true;
    this.benchGroup.add(table);

    // Anodized precision turntable base with seamless 1:1 diamond-knurled grip skirt
    const baseRim = new THREE.Mesh(
      applyBenchCylUvs(new THREE.CylinderGeometry(3.25, 3.45, 0.22, 128), 3.35, 0.22, 1.35),
      new THREE.MeshStandardMaterial({
        color: 0x262c36,
        roughness: 1.0,
        roughnessMap: knurlSet.roughnessMap,
        metalness: 0.84,
        bumpMap: knurlSet.bumpMap,
        bumpScale: 0.028,
        envMapIntensity: this.resolvedConfig.envMapIntensity,
      }),
    );
    baseRim.position.y = -0.09;
    baseRim.receiveShadow = true;
    this.benchGroup.add(baseRim);

    // High-resolution 1024x1024 laser-etched metrology dial plate (full PBR)
    const dialDisc = new THREE.Mesh(
      new THREE.CircleGeometry(3.16, 128),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.dialTexSet.map,
        roughness: 1.0,
        roughnessMap: this.dialTexSet.roughnessMap,
        metalness: 1.0,
        metalnessMap: this.dialTexSet.metalnessMap,
        bumpMap: this.dialTexSet.bumpMap,
        bumpScale: 0.018,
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
      applyBenchTorusUvs(new THREE.TorusGeometry(3.18, 0.036, 24, 128), 3.18, 0.036, 0.88),
      new THREE.MeshStandardMaterial({
        color: 0xd4a04a,
        map: brassSet.map,
        roughness: 0.28,
        roughnessMap: brassSet.roughnessMap,
        metalness: 0.96,
        bumpMap: brassSet.bumpMap,
        bumpScale: 0.008,
        envMapIntensity: this.resolvedConfig.envMapIntensity,
      }),
    );
    bezel.rotation.x = Math.PI / 2;
    bezel.position.y = 0.014;
    this.benchGroup.add(bezel);

    // Central raised brushed-steel pedestal spindle beneath the hub
    const spindle = new THREE.Mesh(
      applyBenchCylUvs(new THREE.CylinderGeometry(0.46, 0.62, 0.28, 64), 0.54, 0.28, 0.95),
      new THREE.MeshStandardMaterial({
        color: 0x38404d,
        roughness: 0.85,
        roughnessMap: brushedSet.roughnessMap,
        metalness: 0.92,
        bumpMap: brushedSet.bumpMap,
        bumpScale: 0.01,
        envMapIntensity: this.resolvedConfig.envMapIntensity,
      }),
    );
    spindle.position.y = 0.14;
    spindle.castShadow = true;
    spindle.receiveShadow = true;
    this.benchGroup.add(spindle);

    // Soft radial contact shadow beneath the spinner arms
    const shadowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(2.65, 48),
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

    this.scene.add(this.benchGroup);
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
    const seenGeos = new Set<THREE.BufferGeometry>();
    const seenMats = new Set<THREE.Material>();
    this.clearGroup(this.rotorGroup, seenGeos, seenMats);
    this.clearGroup(this.cageGroup, seenGeos, seenMats);
    this.clearGroup(this.hubCapGroup, seenGeos, seenMats);
    this.clearGroup(this.evolutionGroup, seenGeos, seenMats);
    this.clearGroup(this.motionBlurGroup, seenGeos, seenMats);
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
      this.cutscenePhase !== 'idle' ||
      physics.isSpinning ||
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
