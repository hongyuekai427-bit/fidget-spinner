import * as THREE from 'three';
import {
  BEARING_TEXTURE_RECIPES,
  MATERIAL_TEXTURE_RECIPES,
  MaterialTextureRecipe,
} from './metalTextures';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  metalnessMap?: THREE.CanvasTexture;
}

export type ProceduralMaterialKind =
  | 'rusty'
  | 'plastic_molded'
  | 'cast_zinc'
  | 'brushed_metal'
  | 'brass_copper'
  | 'carbon_weave'
  | 'ceramic_glass'
  | 'metaglass'
  | 'chronos_lattice'
  | 'knurled'
  | 'radial_lathe'
  | 'grease'
  | 'lapped_mirror'
  | 'elastomer_rubber'
  | 'anodized_metal'
  | 'polymer_matte'
  | 'oil_film'
  | 'lab_slate';

// Deterministic fast PRNG (Mulberry32) so textures look crisp & authored every load
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Smooth tileable 2D value noise via bilinear interpolation + FBM
function makeTileableNoise(gridSize: number, seed: number) {
  const rand = mulberry32(seed);
  const grid = new Float32Array(gridSize * gridSize);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();

  const sample = (x: number, y: number): number => {
    const gx = ((x % gridSize) + gridSize) % gridSize;
    const gy = ((y % gridSize) + gridSize) % gridSize;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const x1 = (x0 + 1) % gridSize;
    const y1 = (y0 + 1) % gridSize;
    const fx = gx - x0;
    const fy = gy - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const n00 = grid[y0 * gridSize + x0];
    const n10 = grid[y0 * gridSize + x1];
    const n01 = grid[y1 * gridSize + x0];
    const n11 = grid[y1 * gridSize + x1];
    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    return nx0 + (nx1 - nx0) * sy;
  };

  return (u: number, v: number, octaves = 4): number => {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * sample(u * gridSize * freq, v * gridSize * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  };
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  maxAniso: number,
  repeat = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = Math.min(8, maxAniso);
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return [c, c.getContext('2d')!];
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function buildRustySet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [bumpC, bCtx] = makeCanvas(size);
  const [metalC, mCtx] = makeCanvas(size);

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const mImg = mCtx.createImageData(size, size);

  const nMacro = makeTileableNoise(8, 101);
  const nMid = makeTileableNoise(16, 202);
  const nFine = makeTileableNoise(40, 303);
  const nPit = makeTileableNoise(64, 404);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      const macro = nMacro(u, v, 4);
      const mid = nMid(u, v, 4);
      const fine = nFine(u, v, 3);
      const pit = nPit(u, v, 2);

      // Rust mask: high values = heavy flaking oxide; low = worn dark steel peeking through
      const rustMask = Math.max(0, Math.min(1, macro * 0.62 + mid * 0.34 + fine * 0.16 - 0.12));
      const flake = rustMask > 0.56 ? (rustMask - 0.56) / 0.44 : 0;
      const deepCrust = Math.max(0, Math.min(1, (pit - 0.62) * 3.0)) * rustMask;

      // Base oxidized steel (#5c5754) -> dark rust brown (#4f2917) -> bright flaky iron oxide (#b35421)
      let r: number;
      let g: number;
      let b: number;
      if (rustMask < 0.34) {
        const t = rustMask / 0.34;
        r = lerp(112, 82, t);
        g = lerp(108, 66, t);
        b = lerp(104, 52, t);
      } else if (rustMask < 0.66) {
        const t = (rustMask - 0.34) / 0.32;
        r = lerp(82, 138, t);
        g = lerp(66, 56, t);
        b = lerp(52, 24, t);
      } else {
        const t = (rustMask - 0.66) / 0.34;
        r = lerp(138, 192, t);
        g = lerp(56, 94, t);
        b = lerp(24, 34, t);
      }

      // Darken deep pitted rust crevices
      const pitShade = 1 - deepCrust * 0.55 - (1 - fine) * 0.14;
      aImg.data[idx] = clampByte(r * pitShade);
      aImg.data[idx + 1] = clampByte(g * pitShade);
      aImg.data[idx + 2] = clampByte(b * pitShade);
      aImg.data[idx + 3] = 255;

      // Roughness: bare steel patches glossy (~0.32), heavy rust chalky matte (~0.94)
      const roughVal = lerp(0.32, 0.94, Math.min(1, rustMask * 1.05 + fine * 0.12));
      const rByte = clampByte(roughVal * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      // Bump: flaking rust raised, pits recessed sharply
      const bumpH = 0.52 + flake * 0.32 - deepCrust * 0.45 + (fine - 0.5) * 0.25;
      const bByte = clampByte(bumpH * 255);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      // Metalness: exposed metal patches shiny metallic, rust oxide dielectric (near 0)
      const metalVal = rustMask < 0.38 ? lerp(0.88, 0.22, rustMask / 0.38) : lerp(0.18, 0.02, (rustMask - 0.38) / 0.62);
      const mByte = clampByte(metalVal * 255);
      mImg.data[idx] = mByte;
      mImg.data[idx + 1] = mByte;
      mImg.data[idx + 2] = mByte;
      mImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  mCtx.putImageData(mImg, 0, 0);

  // Add subtle seamless scratches wrapping across tile edges
  const rand = mulberry32(999);
  for (let i = 0; i < 42; i++) {
    const sx = rand() * size;
    const sy = rand() * size;
    const ang = rand() * Math.PI * 2;
    const len = 18 + rand() * 58;
    const ex = sx + Math.cos(ang) * len;
    const ey = sy + Math.sin(ang) * len;
    const alpha = 0.18 + rand() * 0.24;
    const lw = 0.8 + rand() * 1.1;

    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const dx = ox * size;
        const dy = oy * size;
        aCtx.strokeStyle = `rgba(175,172,168,${alpha})`;
        aCtx.lineWidth = lw;
        aCtx.beginPath();
        aCtx.moveTo(sx + dx, sy + dy);
        aCtx.lineTo(ex + dx, ey + dy);
        aCtx.stroke();

        rCtx.strokeStyle = 'rgba(70,70,70,0.45)';
        rCtx.lineWidth = 1.2;
        rCtx.beginPath();
        rCtx.moveTo(sx + dx, sy + dy);
        rCtx.lineTo(ex + dx, ey + dy);
        rCtx.stroke();

        mCtx.strokeStyle = 'rgba(235,235,235,0.65)';
        mCtx.lineWidth = 1.1;
        mCtx.beginPath();
        mCtx.moveTo(sx + dx, sy + dy);
        mCtx.lineTo(ex + dx, ey + dy);
        mCtx.stroke();
      }
    }
  }

  return {
    map: configureTexture(albedoC, true, maxAniso, 1),
    roughnessMap: configureTexture(roughC, false, maxAniso, 1),
    bumpMap: configureTexture(bumpC, false, maxAniso, 1),
    metalnessMap: configureTexture(metalC, false, maxAniso, 1),
  };
}

function buildPlasticSet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [bumpC, bCtx] = makeCanvas(size);

  const nGrain = makeTileableNoise(64, 505);
  const nMacro = makeTileableNoise(8, 606);

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;
      const grain = nGrain(u, v, 2);
      const macro = nMacro(u, v, 3);
      const shade = 218 + (macro - 0.5) * 26 + (grain - 0.5) * 18;
      aImg.data[idx] = clampByte(shade);
      aImg.data[idx + 1] = clampByte(shade);
      aImg.data[idx + 2] = clampByte(shade + 4);
      aImg.data[idx + 3] = 255;

      const rv = clampByte(lerp(130, 178, grain * 0.7 + macro * 0.3));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      const bv = clampByte(115 + grain * 42);
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    map: configureTexture(albedoC, true, maxAniso, 1),
    roughnessMap: configureTexture(roughC, false, maxAniso, 1),
    bumpMap: configureTexture(bumpC, false, maxAniso, 1),
  };
}

function buildBrushedSet(size: number, maxAniso: number, radial = false): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [bumpC, bCtx] = makeCanvas(size);
  const rand = mulberry32(radial ? 707 : 808);

  if (radial) {
    const cx = size / 2;
    const cy = size / 2;
    aCtx.fillStyle = '#dcdcdc';
    aCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#555555';
    rCtx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, size, size);

    for (let rad = 2; rad < size * 0.72; rad += 1.5) {
      const shade = 200 + Math.floor((Math.sin(rad * 0.9) * 0.5 + 0.5) * 28 + (rand() - 0.5) * 24);
      aCtx.strokeStyle = `rgb(${shade},${shade},${shade})`;
      aCtx.lineWidth = 1.1;
      aCtx.beginPath();
      aCtx.arc(cx, cy, rad, 0, Math.PI * 2);
      aCtx.stroke();

      const rv = clampByte(70 + rand() * 55);
      rCtx.strokeStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.beginPath();
      rCtx.arc(cx, cy, rad, 0, Math.PI * 2);
      rCtx.stroke();

      const bv = clampByte(100 + rand() * 55);
      bCtx.strokeStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.beginPath();
      bCtx.arc(cx, cy, rad, 0, Math.PI * 2);
      bCtx.stroke();
    }
  } else {
    for (let y = 0; y < size; y++) {
      const base = 212 + Math.floor(Math.sin(y * 0.55) * 14 + (rand() - 0.5) * 28);
      aCtx.fillStyle = `rgb(${base},${base},${base})`;
      aCtx.fillRect(0, y, size, 1);

      const rv = clampByte(62 + Math.sin(y * 0.75) * 16 + rand() * 44);
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.fillRect(0, y, size, 1);

      const bv = clampByte(108 + Math.sin(y * 0.65) * 18 + rand() * 34);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(0, y, size, 1);
    }
    // Fine seamless horizontal micro-streaks wrapping modulo tile width
    for (let i = 0; i < 650; i++) {
      const sy = rand() * size;
      const sx = rand() * size;
      const w = 24 + rand() * 140;
      const light = rand() > 0.5 ? 245 : 175;
      aCtx.fillStyle = `rgba(${light},${light},${light},0.16)`;
      aCtx.fillRect(sx, sy, w, 1);
      if (sx + w > size) aCtx.fillRect(sx - size, sy, w, 1);
    }
  }

  return {
    map: configureTexture(albedoC, true, maxAniso, 1),
    roughnessMap: configureTexture(roughC, false, maxAniso, 1),
    bumpMap: configureTexture(bumpC, false, maxAniso, 1),
  };
}

function buildCarbonWeaveSet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [bumpC, bCtx] = makeCanvas(size);

  // Seamless isotropic 2x2 twill carbon fiber (exact integer cell count dividing size)
  const cells = 16;
  const cell = size / cells;
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      // Classic 2/2 twill diagonal shift
      const horiz = (cx + cy) % 4 < 2;
      const x = cx * cell;
      const y = cy * cell;

      const grad = horiz
        ? aCtx.createLinearGradient(x, y, x, y + cell)
        : aCtx.createLinearGradient(x, y, x + cell, y);
      grad.addColorStop(0, '#13161b');
      grad.addColorStop(0.5, horiz ? '#464e5b' : '#313742');
      grad.addColorStop(1, '#111418');
      aCtx.fillStyle = grad;
      aCtx.fillRect(x, y, cell, cell);

      // Subtle perpendicular fiber sheen contrast
      rCtx.fillStyle = horiz ? '#444444' : '#8e8e8e';
      rCtx.fillRect(x, y, cell, cell);

      const bGrad = horiz
        ? bCtx.createLinearGradient(x, y, x, y + cell)
        : bCtx.createLinearGradient(x, y, x + cell, y);
      bGrad.addColorStop(0, '#3a3a3a');
      bGrad.addColorStop(0.5, '#eaeaea');
      bGrad.addColorStop(1, '#3a3a3a');
      bCtx.fillStyle = bGrad;
      bCtx.fillRect(x, y, cell, cell);
    }
  }

  return {
    map: configureTexture(albedoC, true, maxAniso, 1),
    roughnessMap: configureTexture(roughC, false, maxAniso, 1),
    bumpMap: configureTexture(bumpC, false, maxAniso, 1),
  };
}

function buildKnurledSet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [bumpC, bCtx] = makeCanvas(size);

  // Seamless 45° diamond knurl: step divides size evenly (16 periods per tile)
  const step = size / 16;
  const imgA = aCtx.createImageData(size, size);
  const imgR = rCtx.createImageData(size, size);
  const imgB = bCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const d1 = ((x + y) % step) / step;
      const d2 = ((x - y + size * 2) % step) / step;
      // Triangular pyramid height for crisp diamond knurling
      const p1 = 1 - Math.abs(d1 * 2 - 1);
      const p2 = 1 - Math.abs(d2 * 2 - 1);
      const diamond = Math.min(p1, p2);
      const crest = Math.pow(diamond, 0.72);

      const ab = clampByte(lerp(130, 248, crest));
      imgA.data[idx] = ab;
      imgA.data[idx + 1] = ab;
      imgA.data[idx + 2] = ab;
      imgA.data[idx + 3] = 255;

      const rb = clampByte(lerp(148, 52, crest));
      imgR.data[idx] = rb;
      imgR.data[idx + 1] = rb;
      imgR.data[idx + 2] = rb;
      imgR.data[idx + 3] = 255;

      const bb = clampByte(lerp(32, 244, crest));
      imgB.data[idx] = bb;
      imgB.data[idx + 1] = bb;
      imgB.data[idx + 2] = bb;
      imgB.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(imgA, 0, 0);
  rCtx.putImageData(imgR, 0, 0);
  bCtx.putImageData(imgB, 0, 0);

  return {
    map: configureTexture(albedoC, true, maxAniso, 1),
    roughnessMap: configureTexture(roughC, false, maxAniso, 1),
    bumpMap: configureTexture(bumpC, false, maxAniso, 1),
  };
}

function buildCastZincSet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [bumpC, bCtx] = makeCanvas(size);
  const n1 = makeTileableNoise(14, 121);
  const n2 = makeTileableNoise(48, 242);

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;
      const m = n1(u, v, 4);
      const p = n2(u, v, 3);
      const pore = p < 0.25 ? 0.65 : 1.0;
      const shade = clampByte((195 + (m - 0.5) * 48) * pore);
      aImg.data[idx] = shade;
      aImg.data[idx + 1] = shade;
      aImg.data[idx + 2] = clampByte(shade * 1.03);
      aImg.data[idx + 3] = 255;

      const rv = clampByte(lerp(95, 190, m * 0.6 + (1 - pore) * 0.6));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      const bv = clampByte((120 + (p - 0.5) * 90) * pore);
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    map: configureTexture(albedoC, true, maxAniso, 1),
    roughnessMap: configureTexture(roughC, false, maxAniso, 1),
    bumpMap: configureTexture(bumpC, false, maxAniso, 1),
  };
}

function buildChronosLatticeSet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [bumpC, bCtx] = makeCanvas(size);

  aCtx.fillStyle = '#202630';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#303030';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#606060';
  bCtx.fillRect(0, 0, size, size);

  // Even column count guarantees exact wrap-around stagger parity; 14:12 ≈ 1.167 (true hex √3/1.5 = 1.155)
  const cols = 14;
  const rows = 12;
  const dx = size / cols;
  const dy = size / rows;
  const rx = dx / 1.5;
  const ry = dy / Math.sqrt(3);

  const drawHex = (ctx: CanvasRenderingContext2D, cx: number, cy: number) => {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const px = cx + Math.cos(a) * rx * 0.94;
      const py = cy + Math.sin(a) * ry * 0.94;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  };

  for (let row = -1; row <= rows + 1; row++) {
    for (let col = -1; col <= cols + 1; col++) {
      const cx = col * dx;
      const cy = row * dy + (((col % 2) + 2) % 2 === 0 ? 0 : dy / 2);

      aCtx.strokeStyle = '#d99b43';
      aCtx.lineWidth = 2.4;
      drawHex(aCtx, cx, cy);

      rCtx.strokeStyle = '#181818';
      rCtx.lineWidth = 2.6;
      drawHex(rCtx, cx, cy);

      bCtx.strokeStyle = '#e8e8e8';
      bCtx.lineWidth = 2.6;
      drawHex(bCtx, cx, cy);
    }
  }

  return {
    map: configureTexture(albedoC, true, maxAniso, 1),
    roughnessMap: configureTexture(roughC, false, maxAniso, 1),
    bumpMap: configureTexture(bumpC, false, maxAniso, 1),
  };
}

function buildGreaseSet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [bumpC, bCtx] = makeCanvas(size);
  const n = makeTileableNoise(12, 333);

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const v = n(x / size, y / size, 4);
      aImg.data[idx] = clampByte(lerp(56, 108, v));
      aImg.data[idx + 1] = clampByte(lerp(36, 62, v));
      aImg.data[idx + 2] = clampByte(lerp(18, 28, v));
      aImg.data[idx + 3] = 255;

      const rv = clampByte(lerp(35, 130, v));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      const bv = clampByte(lerp(90, 175, v));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    map: configureTexture(albedoC, true, maxAniso, 1),
    roughnessMap: configureTexture(roughC, false, maxAniso, 1),
    bumpMap: configureTexture(bumpC, false, maxAniso, 1),
  };
}

function buildMetaGlassSet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [bumpC, bCtx] = makeCanvas(size);
  const n = makeTileableNoise(8, 777);

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;
      const wave = 0.5 + 0.5 * Math.sin((u * 3 + n(u, v, 3) * 1.4) * Math.PI * 2);
      aImg.data[idx] = clampByte(lerp(130, 195, wave));
      aImg.data[idx + 1] = clampByte(lerp(155, 220, wave));
      aImg.data[idx + 2] = clampByte(lerp(180, 245, wave));
      aImg.data[idx + 3] = 255;

      const rv = clampByte(lerp(18, 48, wave));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      const bv = clampByte(lerp(110, 148, wave));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    map: configureTexture(albedoC, true, maxAniso, 1),
    roughnessMap: configureTexture(roughC, false, maxAniso, 1),
    bumpMap: configureTexture(bumpC, false, maxAniso, 1),
  };
}

// Fine warm satin brass/copper brushing with subtle tonal grain & micro-patina variation.
// roughnessMap encodes relative factor [0.58..1.0] so makeMat preserves exact target roughness.
function buildBrassCopperSet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [bumpC, bCtx] = makeCanvas(size);
  const rand = mulberry32(1101);
  const nPatina = makeTileableNoise(12, 1102);

  for (let y = 0; y < size; y++) {
    const wave = Math.sin(y * 0.85) * 0.5 + 0.5;
    const base = 224 + Math.floor((wave - 0.5) * 14 + (rand() - 0.5) * 18);
    aCtx.fillStyle = `rgb(${clampByte(base + 4)},${clampByte(base)},${clampByte(base - 6)})`;
    aCtx.fillRect(0, y, size, 1);

    const rv = clampByte(156 + wave * 34 + rand() * 44);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(0, y, size, 1);

    const bv = clampByte(112 + wave * 18 + rand() * 24);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(0, y, size, 1);
  }

  // Blend soft seamless oxidation mottling across roughness & albedo
  const aImg = aCtx.getImageData(0, 0, size, size);
  const rImg = rCtx.getImageData(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;
      const p = nPatina(u, v, 3);
      const tone = 0.92 + p * 0.14;
      aImg.data[idx] = clampByte(aImg.data[idx] * tone);
      aImg.data[idx + 1] = clampByte(aImg.data[idx + 1] * (tone * 0.99));
      aImg.data[idx + 2] = clampByte(aImg.data[idx + 2] * (tone * 0.97));
      rImg.data[idx] = clampByte(lerp(rImg.data[idx], 255, (p - 0.5) * 0.35 + 0.12));
      rImg.data[idx + 1] = rImg.data[idx];
      rImg.data[idx + 2] = rImg.data[idx];
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Fine seamless satin polishing streaks
  for (let i = 0; i < 420; i++) {
    const sy = rand() * size;
    const sx = rand() * size;
    const w = 30 + rand() * 110;
    const alpha = 0.08 + rand() * 0.08;
    const light = rand() > 0.45 ? 250 : 185;
    aCtx.fillStyle = `rgba(${light},${light},${light},${alpha})`;
    aCtx.fillRect(sx, sy, w, 1);
    if (sx + w > size) aCtx.fillRect(sx - size, sy, w, 1);
  }

  return {
    map: configureTexture(albedoC, true, maxAniso, 1),
    roughnessMap: configureTexture(roughC, false, maxAniso, 1),
    bumpMap: configureTexture(bumpC, false, maxAniso, 1),
  };
}

// Isotropic optical sintered ceramic micro-polish (no directional lathe lines).
// roughnessMap encodes relative factor [0.68..1.0].
function buildCeramicGlassSet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [bumpC, bCtx] = makeCanvas(size);
  const nMacro = makeTileableNoise(10, 1201);
  const nMicro = makeTileableNoise(48, 1202);

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;
      const m = nMacro(u, v, 3);
      const f = nMicro(u, v, 2);

      const ab = clampByte(242 + (m - 0.5) * 14 + (f - 0.5) * 8);
      aImg.data[idx] = ab;
      aImg.data[idx + 1] = ab;
      aImg.data[idx + 2] = clampByte(ab + 2);
      aImg.data[idx + 3] = 255;

      const rv = clampByte(lerp(174, 255, m * 0.45 + f * 0.55));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      const bv = clampByte(120 + (m - 0.5) * 10 + (f - 0.5) * 18);
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    map: configureTexture(albedoC, true, maxAniso, 1),
    roughnessMap: configureTexture(roughC, false, maxAniso, 1),
    bumpMap: configureTexture(bumpC, false, maxAniso, 1),
  };
}

// Ultra-fine isotropic lapping micro-grain for precision chrome/carbide/diamond bearing balls.
// roughnessMap encodes relative factor [0.72..1.0].
function buildLappedMirrorSet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [bumpC, bCtx] = makeCanvas(size);
  const nFine = makeTileableNoise(44, 1301);
  const nSwirl = makeTileableNoise(16, 1302);

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;
      const f = nFine(u, v, 2);
      const s = nSwirl(u, v, 3);
      const micro = f * 0.65 + s * 0.35;

      const ab = clampByte(242 + (micro - 0.5) * 14);
      aImg.data[idx] = ab;
      aImg.data[idx + 1] = ab;
      aImg.data[idx + 2] = ab;
      aImg.data[idx + 3] = 255;

      const rv = clampByte(lerp(184, 255, micro));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      const bv = clampByte(124 + (f - 0.5) * 18);
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  // Whisper-subtle seamless micro-lapping scratches
  const rand = mulberry32(1303);
  for (let i = 0; i < 65; i++) {
    const sx = rand() * size;
    const sy = rand() * size;
    const ang = rand() * Math.PI * 2;
    const len = 10 + rand() * 32;
    const ex = sx + Math.cos(ang) * len;
    const ey = sy + Math.sin(ang) * len;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        rCtx.strokeStyle = 'rgba(255,255,255,0.22)';
        rCtx.lineWidth = 0.7;
        rCtx.beginPath();
        rCtx.moveTo(sx + ox * size, sy + oy * size);
        rCtx.lineTo(ex + ox * size, ey + oy * size);
        rCtx.stroke();

        bCtx.strokeStyle = 'rgba(105,105,105,0.22)';
        bCtx.lineWidth = 0.6;
        bCtx.beginPath();
        bCtx.moveTo(sx + ox * size, sy + oy * size);
        bCtx.lineTo(ex + ox * size, ey + oy * size);
        bCtx.stroke();
      }
    }
  }

  return {
    map: configureTexture(albedoC, true, maxAniso, 1),
    roughnessMap: configureTexture(roughC, false, maxAniso, 1),
    bumpMap: configureTexture(bumpC, false, maxAniso, 1),
  };
}

// Matte pebbled molded elastomer for rubber O-rings and bearing lip seals.
// roughnessMap encodes direct matte roughness [0.78..0.95].
function buildElastomerRubberSet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [bumpC, bCtx] = makeCanvas(size);
  const nPebble = makeTileableNoise(48, 1401);
  const nMacro = makeTileableNoise(10, 1402);

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;
      const peb = nPebble(u, v, 3);
      const mac = nMacro(u, v, 3);

      const ab = clampByte(lerp(186, 232, peb * 0.6 + mac * 0.4));
      aImg.data[idx] = ab;
      aImg.data[idx + 1] = ab;
      aImg.data[idx + 2] = ab;
      aImg.data[idx + 3] = 255;

      const rv = clampByte(lerp(199, 242, (1 - peb) * 0.55 + mac * 0.45));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      const bv = clampByte(lerp(72, 186, peb));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    map: configureTexture(albedoC, true, maxAniso, 1),
    roughnessMap: configureTexture(roughC, false, maxAniso, 1),
    bumpMap: configureTexture(bumpC, false, maxAniso, 1),
  };
}

// Bead-blasted satin anodized aluminum/titanium micro-frost (isotropic, distinct from brushed steel).
// roughnessMap encodes relative factor [0.68..1.0].
function buildAnodizedMetalSet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [bumpC, bCtx] = makeCanvas(size);
  const nBead = makeTileableNoise(64, 1501);
  const nCloud = makeTileableNoise(12, 1502);
  const rand = mulberry32(1503);

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;
      const bead = nBead(u, v, 2);
      const cloud = nCloud(u, v, 3);
      const spark = (rand() - 0.5) * 14;

      const ab = clampByte(224 + (cloud - 0.5) * 18 + (bead - 0.5) * 16 + spark);
      aImg.data[idx] = ab;
      aImg.data[idx + 1] = ab;
      aImg.data[idx + 2] = ab;
      aImg.data[idx + 3] = 255;

      const rv = clampByte(lerp(174, 255, bead * 0.6 + cloud * 0.4));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      const bv = clampByte(128 + (bead - 0.5) * 58 + spark * 0.7);
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    map: configureTexture(albedoC, true, maxAniso, 1),
    roughnessMap: configureTexture(roughC, false, maxAniso, 1),
    bumpMap: configureTexture(bumpC, false, maxAniso, 1),
  };
}

// Smooth engineered polymer (PTFE / PEEK / Nylon retainer) with fine satin micro-grain.
// roughnessMap encodes relative factor [0.72..1.0].
function buildPolymerMatteSet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [bumpC, bCtx] = makeCanvas(size);
  const nGrain = makeTileableNoise(36, 1601);
  const nTone = makeTileableNoise(8, 1602);

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;
      const g = nGrain(u, v, 3);
      const t = nTone(u, v, 2);

      const ab = clampByte(228 + (t - 0.5) * 18 + (g - 0.5) * 14);
      aImg.data[idx] = ab;
      aImg.data[idx + 1] = ab;
      aImg.data[idx + 2] = ab;
      aImg.data[idx + 3] = 255;

      const rv = clampByte(lerp(184, 255, g * 0.65 + t * 0.35));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      const bv = clampByte(116 + g * 28);
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    map: configureTexture(albedoC, true, maxAniso, 1),
    roughnessMap: configureTexture(roughC, false, maxAniso, 1),
    bumpMap: configureTexture(bumpC, false, maxAniso, 1),
  };
}

// Concentric capillary sheen for wet oil / PTFE / graphene / cryo raceway lubricant films.
// roughnessMap encodes relative factor [0.45..1.0].
function buildOilFilmSet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [bumpC, bCtx] = makeCanvas(size);
  const nFlow = makeTileableNoise(12, 1701);

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const dy = v - 0.5;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const dx = u - 0.5;
      const idx = (y * size + x) * 4;
      const rad = Math.hypot(dx, dy) * 2;
      const ang = Math.atan2(dy, dx);
      const flow = nFlow(u, v, 3);
      const ripple = 0.5 + 0.5 * Math.sin(rad * 22 + flow * 4.5 + Math.sin(ang * 3) * 0.6);

      const ab = clampByte(lerp(206, 255, ripple * 0.65 + flow * 0.35));
      aImg.data[idx] = ab;
      aImg.data[idx + 1] = ab;
      aImg.data[idx + 2] = ab;
      aImg.data[idx + 3] = 255;

      const rv = clampByte(lerp(116, 255, (1 - ripple) * 0.7 + flow * 0.3));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      const bv = clampByte(lerp(106, 152, ripple * 0.7 + flow * 0.3));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    map: configureTexture(albedoC, true, maxAniso, 1),
    roughnessMap: configureTexture(roughC, false, maxAniso, 1),
    bumpMap: configureTexture(bumpC, false, maxAniso, 1),
  };
}

// Dark bead-blasted optical workbench slate/composite with faint precision breadboard grid & micro-grain.
// roughnessMap encodes direct matte-satin roughness [0.68..0.93]; metalnessMap keeps dielectric base realistic.
function buildLabSlateSet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [bumpC, bCtx] = makeCanvas(size);
  const [metalC, mCtx] = makeCanvas(size);

  const nMacro = makeTileableNoise(8, 1801);
  const nMid = makeTileableNoise(24, 1802);
  const nFine = makeTileableNoise(64, 1803);

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const mImg = mCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;
      const m = nMacro(u, v, 3);
      const d = nMid(u, v, 3);
      const f = nFine(u, v, 2);

      // Subtle cool dark charcoal slate (#0e1218 -> #1e242f)
      const shade = m * 0.45 + d * 0.35 + f * 0.2;
      aImg.data[idx] = clampByte(lerp(13, 31, shade));
      aImg.data[idx + 1] = clampByte(lerp(16, 36, shade));
      aImg.data[idx + 2] = clampByte(lerp(22, 46, shade));
      aImg.data[idx + 3] = 255;

      // Matte mineral slate with faint satin wipe patches
      const rv = clampByte(lerp(174, 238, d * 0.55 + f * 0.3 + (1 - m) * 0.15));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      const bv = clampByte(lerp(96, 162, f * 0.65 + d * 0.35));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;

      // Slight metallic sheen from anodized finish flecks
      const mv = clampByte(lerp(18, 62, f * 0.55 + m * 0.45));
      mImg.data[idx] = mv;
      mImg.data[idx + 1] = mv;
      mImg.data[idx + 2] = mv;
      mImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  mCtx.putImageData(mImg, 0, 0);

  // Subtle precision optical-bench hairline grid (exact integer tile divisions)
  const cells = 4;
  const step = size / cells;
  aCtx.strokeStyle = 'rgba(70,82,102,0.18)';
  aCtx.lineWidth = 1;
  rCtx.strokeStyle = 'rgba(140,140,140,0.28)';
  rCtx.lineWidth = 1;
  bCtx.strokeStyle = 'rgba(65,65,65,0.45)';
  bCtx.lineWidth = 1.2;
  for (let i = 0; i < cells; i++) {
    const p = i * step + 0.5;
    for (const ctx of [aCtx, rCtx, bCtx]) {
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }
  }

  // Softly recessed precision mounting dimples at optical breadboard intersections
  for (let gy = 0; gy < cells; gy++) {
    for (let gx = 0; gx < cells; gx++) {
      const cx = (gx + 0.5) * step;
      const cy = (gy + 0.5) * step;
      aCtx.fillStyle = 'rgba(6,8,11,0.55)';
      aCtx.beginPath();
      aCtx.arc(cx, cy, 4.2, 0, Math.PI * 2);
      aCtx.fill();

      aCtx.strokeStyle = 'rgba(85,98,120,0.22)';
      aCtx.lineWidth = 1;
      aCtx.beginPath();
      aCtx.arc(cx, cy, 5.2, 0, Math.PI * 2);
      aCtx.stroke();

      rCtx.fillStyle = 'rgba(225,225,225,0.6)';
      rCtx.beginPath();
      rCtx.arc(cx, cy, 4.2, 0, Math.PI * 2);
      rCtx.fill();

      bCtx.fillStyle = 'rgba(30,30,30,0.85)';
      bCtx.beginPath();
      bCtx.arc(cx, cy, 4.2, 0, Math.PI * 2);
      bCtx.fill();

      mCtx.fillStyle = 'rgba(130,130,130,0.45)';
      mCtx.beginPath();
      mCtx.arc(cx, cy, 5.2, 0, Math.PI * 2);
      mCtx.fill();
    }
  }

  return {
    map: configureTexture(albedoC, true, maxAniso, 1),
    roughnessMap: configureTexture(roughC, false, maxAniso, 1),
    bumpMap: configureTexture(bumpC, false, maxAniso, 1),
    metalnessMap: configureTexture(metalC, false, maxAniso, 1),
  };
}

function hexToRgbTuple(hex: number): [number, number, number] {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

function buildRecipeTextureSet(
  recipe: MaterialTextureRecipe,
  size: number,
  maxAniso: number,
): PbrTextureSet {
  if (recipe.pattern === 'rust_oxide') return buildRustySet(size, maxAniso);
  if (recipe.pattern === 'carbon_weave') return buildCarbonWeaveSet(size, maxAniso);
  if (recipe.pattern === 'chronos_lattice') return buildChronosLatticeSet(size, maxAniso);
  if (recipe.pattern === 'metaglass_flow') return buildMetaGlassSet(size, maxAniso);

  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [bumpC, bCtx] = makeCanvas(size);
  const [metalC, mCtx] = makeCanvas(size);

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const mImg = mCtx.createImageData(size, size);

  const s = recipe.seed;
  const nMacro = makeTileableNoise(6, s + 11);
  const nMid = makeTileableNoise(14, s + 29);
  const nFine = makeTileableNoise(36, s + 53);
  const nMicro = makeTileableNoise(64, s + 79);

  // Precompute deterministic Voronoi-like cell centers for crystalline/sintered patterns
  const useCells =
    recipe.pattern === 'crystal_facet' ||
    recipe.pattern === 'sintered_pebble' ||
    recipe.pattern === 'graphite_flake';
  const cellCount = recipe.pattern === 'crystal_facet' ? 68 : recipe.pattern === 'sintered_pebble' ? 84 : 112;
  const cellPts: Array<{ x: number; y: number; shade: number }> = [];
  if (useCells) {
    const rand = mulberry32(s + 131);
    for (let i = 0; i < cellCount; i++) {
      cellPts.push({ x: rand(), y: rand(), shade: rand() });
    }
  }

  const [baseR, baseG, baseB] = hexToRgbTuple(recipe.baseHex);
  const [accR, accG, accB] = hexToRgbTuple(recipe.accentHex);
  const [secR, secG, secB] = hexToRgbTuple(recipe.secondaryHex);

  const freqStreak = Math.max(4, Math.round(recipe.streakDensity * 16));
  const gs = recipe.grainStrength;
  const pits = recipe.pitDensity;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      const macro = nMacro(u, v, 3);
      const mid = nMid(u, v, 3);
      const fine = nFine(u, v, 2);
      const micro = nMicro(u, v, 2);

      let tone = 0.5; // 0 = secondaryHex, 0.5 = baseHex, 1 = accentHex
      let height = 0.5;
      let roughNorm = 0.5;
      let metalNorm = 0.65;

      switch (recipe.pattern) {
        case 'linear_brush':
        case 'radial_lathe': {
          const streak = nFine(u * 0.25, v * freqStreak * 0.25, 2);
          const band = 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * Math.max(6, Math.round(freqStreak * 0.6)) + macro * 2.1);
          const hairline = nMicro(u * 0.35, v * freqStreak * 0.55, 2);
          tone = 0.2 + (streak * 0.45 + hairline * 0.3 + band * 0.15) * (0.6 + gs * 0.55);
          height = 0.35 + streak * 0.35 + hairline * 0.3;
          roughNorm = 1 - (streak * 0.55 + hairline * 0.45);
          metalNorm = 0.55 + band * 0.3 + streak * 0.15;
          break;
        }
        case 'mill_rolled': {
          const roll = nMid(u * 0.5, v * freqStreak * 0.35, 3);
          const scale = micro > 0.78 && macro > 0.45 ? (micro - 0.78) * 3.0 * pits : 0;
          tone = 0.25 + roll * 0.55 + (fine - 0.5) * 0.25 - scale * 0.5;
          height = 0.45 + (roll - 0.5) * 0.4 - scale * 0.45;
          roughNorm = 0.35 + (1 - roll) * 0.35 + scale * 0.45;
          metalNorm = 0.75 - scale * 0.55;
          break;
        }
        case 'cnc_toolpath': {
          const arcA = Math.sin((u * 3.0 + v * 0.5) * Math.PI * 2 + Math.sin(v * Math.PI * 2 * 2) * 0.45);
          const arcB = Math.sin(Math.hypot(((u * 2) % 1) - 0.5, ((v * 2) % 1) - 0.5) * Math.PI * 2 * freqStreak * 0.42);
          const ridge = 0.5 + 0.5 * (arcA * 0.35 + arcB * 0.65);
          const microBrush = nFine(u * 0.5, v * freqStreak * 0.3, 2);
          tone = 0.25 + ridge * 0.52 + microBrush * 0.2;
          height = 0.28 + ridge * 0.54 + microBrush * 0.18;
          roughNorm = 0.2 + (1 - ridge) * 0.55;
          metalNorm = 0.68 + ridge * 0.32;
          break;
        }
        case 'satined_alloy': {
          const satinU = nFine(u * 0.35, v * freqStreak * 0.22, 3);
          const satinV = nFine(u * freqStreak * 0.22, v * 0.35, 3);
          const cross = satinU * 0.62 + satinV * 0.38;
          tone = 0.2 + cross * 0.68 + (macro - 0.5) * 0.22;
          height = 0.35 + cross * 0.45 + (fine - 0.5) * 0.2;
          roughNorm = 0.25 + (1 - cross) * 0.6;
          metalNorm = 0.58 + cross * 0.36;
          break;
        }
        case 'pewter_swirl':
        case 'turbine_swirl': {
          const ang = (macro * 1.8 + mid * 1.4) * Math.PI * 2;
          const swU = u + Math.cos(ang) * 0.045;
          const swV = v + Math.sin(ang) * 0.045;
          const flow = nFine(swU * 1.2, swV * 1.2, 3);
          const sheen = 0.5 + 0.5 * Math.sin(ang * 2.0 + flow * 4.5);
          tone = 0.18 + flow * 0.48 + sheen * 0.32;
          height = 0.32 + flow * 0.42 + sheen * 0.24;
          roughNorm = 0.2 + (1 - sheen) * 0.5 + (1 - flow) * 0.22;
          metalNorm = 0.52 + sheen * 0.42;
          break;
        }
        case 'mirror_wave': {
          const wave = 0.5 + 0.5 * Math.sin((u * 1.0 + v * 1.0) * Math.PI * 2 * 2 + macro * 2.8);
          const shimmer = nMid(u, v, 3);
          const microLine = nMicro(u * 0.25, v * 2.5, 2);
          tone = 0.34 + wave * 0.36 + shimmer * 0.2 + microLine * 0.12;
          height = 0.44 + wave * 0.18 + microLine * 0.12;
          roughNorm = 0.1 + (1 - wave) * 0.35 + (1 - shimmer) * 0.2;
          metalNorm = 0.8 + wave * 0.2;
          break;
        }
        case 'porcelain_glaze': {
          const cloud = nMacro(u, v, 3) * 0.6 + nMid(u, v, 2) * 0.4;
          const speck = micro > 0.94 ? 0.18 : 0;
          tone = 0.38 + cloud * 0.55 - speck;
          height = 0.46 + cloud * 0.14 - speck * 0.4;
          roughNorm = 0.12 + (1 - cloud) * 0.32 + speck * 1.2;
          metalNorm = 0.25 + cloud * 0.45;
          break;
        }
        case 'mold_stipple':
        case 'bead_blasted': {
          const grit = micro * 0.6 + fine * 0.4;
          const pit = micro < 0.22 * pits ? 0.32 : 0;
          tone = 0.22 + macro * 0.18 + grit * 0.55 - pit;
          height = 0.25 + grit * 0.65 - pit * 0.6;
          roughNorm = 0.35 + (1 - grit) * 0.55 + pit * 0.4;
          metalNorm = 0.5 + grit * 0.35 - pit * 0.3;
          break;
        }
        case 'die_cast':
        case 'lead_matte':
        case 'carbide_speckle': {
          const pore = micro < 0.28 * pits ? (0.28 * pits - micro) / Math.max(0.01, 0.28 * pits) : 0;
          const bright = recipe.pattern === 'carbide_speckle' && fine > 0.72 ? (fine - 0.72) * 2.5 : 0;
          tone = 0.26 + mid * 0.42 + (macro - 0.5) * 0.22 - pore * 0.6 + bright * 0.5;
          height = 0.42 + mid * 0.28 - pore * 0.65 + bright * 0.38;
          roughNorm = 0.32 + (1 - mid) * 0.38 + pore * 0.55 - bright * 0.35;
          metalNorm = 0.68 - pore * 0.55 + bright * 0.3;
          break;
        }
        case 'crystal_facet':
        case 'sintered_pebble':
        case 'graphite_flake':
        default: {
          let d1 = 99;
          let d2 = 99;
          let shade = 0.5;
          for (let i = 0; i < cellPts.length; i++) {
            const p = cellPts[i];
            let dx = Math.abs(u - p.x);
            let dy = Math.abs(v - p.y);
            if (dx > 0.5) dx = 1 - dx;
            if (dy > 0.5) dy = 1 - dy;
            const d = dx * dx + dy * dy;
            if (d < d1) {
              d2 = d1;
              d1 = d;
              shade = p.shade;
            } else if (d < d2) {
              d2 = d;
            }
          }
          const edge = Math.min(1, Math.sqrt(d2) - Math.sqrt(d1));
          const border = edge < 0.012 ? 1 - edge / 0.012 : 0;
          if (recipe.pattern === 'graphite_flake') {
            const flake = shade > 0.62 && edge < 0.028 ? 0.5 : 0;
            tone = 0.36 + mid * 0.24 + fine * 0.22 + micro * 0.14 - flake * 0.42 - border * 0.14;
            height = 0.48 + (fine - 0.5) * 0.3 + (micro - 0.5) * 0.25 - flake * 0.38 - border * 0.16;
            roughNorm = 0.38 + flake * 0.42 + border * 0.18 + (1 - fine) * 0.22;
            metalNorm = 0.72 - flake * 0.48;
          } else if (recipe.pattern === 'sintered_pebble') {
            tone = 0.28 + shade * 0.42 + (fine - 0.5) * 0.22 - border * 0.24;
            height = 0.36 + shade * 0.34 - border * 0.32;
            roughNorm = 0.28 + (1 - shade) * 0.34 + border * 0.3;
            metalNorm = 0.7 + shade * 0.22 - border * 0.25;
          } else {
            // crystal_facet: fine metallic grain facets (cobalt-chrome/tantalum/iridium/osmium)
            tone = 0.28 + shade * 0.52 + (fine - 0.5) * 0.18 - border * 0.1;
            height = 0.42 + shade * 0.24 - border * 0.16;
            roughNorm = 0.18 + (1 - shade) * 0.44 + border * 0.16;
            metalNorm = 0.76 + shade * 0.22;
          }
          break;
        }
      }

      // Apply recipe grainStrength centered around neutral 0.5
      const t = Math.max(0, Math.min(1, 0.5 + (tone - 0.5) * (0.65 + gs * 0.75)));
      let r: number;
      let g: number;
      let b: number;
      if (t < 0.5) {
        const k = t * 2;
        r = lerp(secR, baseR, k);
        g = lerp(secG, baseG, k);
        b = lerp(secB, baseB, k);
      } else {
        const k = (t - 0.5) * 2;
        r = lerp(baseR, accR, k);
        g = lerp(baseG, accG, k);
        b = lerp(baseB, accB, k);
      }

      aImg.data[idx] = clampByte(r);
      aImg.data[idx + 1] = clampByte(g);
      aImg.data[idx + 2] = clampByte(b);
      aImg.data[idx + 3] = 255;

      const roughByte = clampByte(lerp(recipe.roughMin, recipe.roughMax, Math.max(0, Math.min(1, roughNorm))) * 255);
      rImg.data[idx] = roughByte;
      rImg.data[idx + 1] = roughByte;
      rImg.data[idx + 2] = roughByte;
      rImg.data[idx + 3] = 255;

      const bumpCentered = 0.5 + (Math.max(0, Math.min(1, height)) - 0.5) * recipe.bumpContrast;
      const bumpByte = clampByte(bumpCentered * 255);
      bImg.data[idx] = bumpByte;
      bImg.data[idx + 1] = bumpByte;
      bImg.data[idx + 2] = bumpByte;
      bImg.data[idx + 3] = 255;

      const metalByte = clampByte(lerp(recipe.metalMin, recipe.metalMax, Math.max(0, Math.min(1, metalNorm))) * 255);
      mImg.data[idx] = metalByte;
      mImg.data[idx + 1] = metalByte;
      mImg.data[idx + 2] = metalByte;
      mImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  mCtx.putImageData(mImg, 0, 0);

  return {
    map: configureTexture(albedoC, true, maxAniso, 1),
    roughnessMap: configureTexture(roughC, false, maxAniso, 1),
    bumpMap: configureTexture(bumpC, false, maxAniso, 1),
    metalnessMap: configureTexture(metalC, false, maxAniso, 1),
  };
}

export class PbrTextureLibrary {
  private cache = new Map<ProceduralMaterialKind, PbrTextureSet>();
  private materialCache = new Map<string, PbrTextureSet>();
  private bearingCache = new Map<string, PbrTextureSet>();
  private maxAniso: number;

  constructor(maxAniso: number) {
    this.maxAniso = maxAniso;
  }

  public get(kind: ProceduralMaterialKind): PbrTextureSet {
    const existing = this.cache.get(kind);
    if (existing) return existing;

    const size = 512;
    let set: PbrTextureSet;
    switch (kind) {
      case 'rusty':
        set = buildRustySet(size, this.maxAniso);
        break;
      case 'plastic_molded':
        set = buildPlasticSet(size, this.maxAniso);
        break;
      case 'cast_zinc':
        set = buildCastZincSet(size, this.maxAniso);
        break;
      case 'carbon_weave':
        set = buildCarbonWeaveSet(size, this.maxAniso);
        break;
      case 'knurled':
        set = buildKnurledSet(size, this.maxAniso);
        break;
      case 'radial_lathe':
        set = buildBrushedSet(size, this.maxAniso, true);
        break;
      case 'chronos_lattice':
        set = buildChronosLatticeSet(size, this.maxAniso);
        break;
      case 'metaglass':
        set = buildMetaGlassSet(size, this.maxAniso);
        break;
      case 'grease':
        set = buildGreaseSet(256, this.maxAniso);
        break;
      case 'ceramic_glass':
        set = buildCeramicGlassSet(256, this.maxAniso);
        break;
      case 'brass_copper':
        set = buildBrassCopperSet(size, this.maxAniso);
        break;
      case 'lapped_mirror':
        set = buildLappedMirrorSet(256, this.maxAniso);
        break;
      case 'elastomer_rubber':
        set = buildElastomerRubberSet(256, this.maxAniso);
        break;
      case 'anodized_metal':
        set = buildAnodizedMetalSet(256, this.maxAniso);
        break;
      case 'polymer_matte':
        set = buildPolymerMatteSet(256, this.maxAniso);
        break;
      case 'oil_film':
        set = buildOilFilmSet(256, this.maxAniso);
        break;
      case 'lab_slate':
        set = buildLabSlateSet(size, this.maxAniso);
        break;
      case 'brushed_metal':
      default:
        set = buildBrushedSet(size, this.maxAniso, false);
        break;
    }

    this.cache.set(kind, set);
    return set;
  }

  /**
   * Returns a dedicated, uniquely seeded texture set for a specific body material ID.
   * Works identically on Physical, Standard, and Lambert materials (with albedo map always authored).
   */
  public getMaterialTexture(materialId: string): PbrTextureSet {
    const existing = this.materialCache.get(materialId);
    if (existing) return existing;

    const recipe = MATERIAL_TEXTURE_RECIPES[materialId];
    const set = recipe
      ? buildRecipeTextureSet(recipe, 256, this.maxAniso)
      : this.get('brushed_metal');

    this.materialCache.set(materialId, set);
    return set;
  }

  /**
   * Returns a dedicated, uniquely seeded texture set for a specific bearing core ID.
   * Works identically on Physical, Standard, and Lambert materials (with albedo map always authored).
   */
  public getBearingTexture(bearingId: string): PbrTextureSet {
    const existing = this.bearingCache.get(bearingId);
    if (existing) return existing;

    const recipe = BEARING_TEXTURE_RECIPES[bearingId];
    const set = recipe
      ? buildRecipeTextureSet(recipe, 256, this.maxAniso)
      : this.get('radial_lathe');

    this.bearingCache.set(bearingId, set);
    return set;
  }

  public dispose(): void {
    const disposeMap = (m: Map<string, PbrTextureSet>) => {
      for (const set of m.values()) {
        set.map.dispose();
        set.roughnessMap.dispose();
        set.bumpMap.dispose();
        set.metalnessMap?.dispose();
      }
      m.clear();
    };
    disposeMap(this.cache as Map<string, PbrTextureSet>);
    disposeMap(this.materialCache);
    disposeMap(this.bearingCache);
  }
}
