import * as THREE from 'three';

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
  | 'grease';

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

export class PbrTextureLibrary {
  private cache = new Map<ProceduralMaterialKind, PbrTextureSet>();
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
        set = buildBrushedSet(256, this.maxAniso, true);
        break;
      case 'brass_copper':
      case 'brushed_metal':
      default:
        set = buildBrushedSet(size, this.maxAniso, false);
        break;
    }

    this.cache.set(kind, set);
    return set;
  }

  public dispose(): void {
    for (const set of this.cache.values()) {
      set.map.dispose();
      set.roughnessMap.dispose();
      set.bumpMap.dispose();
      set.metalnessMap?.dispose();
    }
    this.cache.clear();
  }
}
