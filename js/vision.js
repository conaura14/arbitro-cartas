// Temario de Tratamiento de Imagen aplicado a las cartas (T1–T4 + práctica de segmentación).
// Todo en JavaScript puro sobre ImageData, sin librerías, para poder enseñarlo paso a paso.

// ---------------------------------------------------------------- T1 · imagen y gris
export function toGray(img) {
  const { width: w, height: h, data: d } = img, g = new Float32Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
  return g;
}

// ---------------------------------------------------------------- T2 · histograma, normalización, gamma
export function histogram(g) {
  const h = new Uint32Array(256);
  for (let i = 0; i < g.length; i++) h[Math.max(0, Math.min(255, g[i] | 0))]++;
  return h;
}
// Percentil p desde los extremos del histograma (más robusto que mín/máx, T2 pág. 19 y 23).
export function percentiles(hist, p = 0.02) {
  let n = 0; for (const v of hist) n += v;
  const lim = n * p; let lo = 0, hi = 255, acc = 0;
  for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= lim) { lo = i; break; } }
  acc = 0;
  for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc >= lim) { hi = i; break; } }
  return { lo, hi: Math.max(hi, lo + 1) };
}
export function meanOf(g) { let s = 0; for (let i = 0; i < g.length; i++) s += g[i]; return s / g.length; }
// LUT de 256 valores: min-max por percentil y luego gamma para llevar la media a 0,5.
export function enhanceLUT(lo, hi, meanNorm) {
  const gamma = Math.max(0.45, Math.min(1.6, Math.log(0.5) / Math.log(Math.max(0.02, Math.min(0.98, meanNorm)))));
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) { const y = Math.max(0, Math.min(1, (v - lo) / (hi - lo))); lut[v] = 255 * Math.pow(y, gamma); }
  return { lut, gamma };
}
export function applyLUT(img, lut) {
  const out = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), d = out.data;
  for (let j = 0; j < d.length; j += 4) { d[j] = lut[d[j]]; d[j + 1] = lut[d[j + 1]]; d[j + 2] = lut[d[j + 2]]; }
  return out;
}
export function autoEnhance(img) {
  const g = toGray(img), hist = histogram(g), { lo, hi } = percentiles(hist, 0.02);
  const mean = meanOf(g);
  const meanNorm = Math.max(0, Math.min(1, (mean - lo) / (hi - lo)));
  const { lut, gamma } = enhanceLUT(lo, hi, meanNorm);
  return { lo, hi, mean, gamma, hist, out: applyLUT(img, lut), lut };
}

// ---------------------------------------------------------------- T3 · convolución, Sobel, Canny
export function gaussian(g, w, h, sigma = 1.4) {
  const r = Math.ceil(3 * sigma), k = [];
  let s = 0; for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(v); s += v; }
  for (let i = 0; i < k.length; i++) k[i] /= s; // suma de pesos = 1 → conserva la media
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 0; for (let i = -r; i <= r; i++) a += k[i + r] * g[y * w + Math.min(w - 1, Math.max(0, x + i))]; tmp[y * w + x] = a;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 0; for (let i = -r; i <= r; i++) a += k[i + r] * tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x]; out[y * w + x] = a;
  }
  return out;
}
export function sobel(g, w, h) {
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h), mag = new Float32Array(w * h);
  let max = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const a = g[i - w - 1], b = g[i - w], c = g[i - w + 1], d = g[i - 1], f = g[i + 1], p = g[i + w - 1], q = g[i + w], r = g[i + w + 1];
    const X = (c + 2 * f + r) - (a + 2 * d + p), Y = (p + 2 * q + r) - (a + 2 * b + c);
    gx[i] = X; gy[i] = Y; const m = Math.hypot(X, Y); mag[i] = m; if (m > max) max = m;
  }
  return { gx, gy, mag, max };
}
export function canny(g, w, h) {
  const { gx, gy, mag } = sobel(gaussian(g, w, h, 1.4), w, h);
  // supresión de no máximos según la dirección del gradiente
  const nms = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, m = mag[i]; if (!m) continue;
    let ang = Math.atan2(gy[i], gx[i]) * 180 / Math.PI; if (ang < 0) ang += 180;
    let a, b;
    if (ang < 22.5 || ang >= 157.5) { a = mag[i - 1]; b = mag[i + 1]; }
    else if (ang < 67.5) { a = mag[i - w + 1]; b = mag[i + w - 1]; }
    else if (ang < 112.5) { a = mag[i - w]; b = mag[i + w]; }
    else { a = mag[i - w - 1]; b = mag[i + w + 1]; }
    if (m >= a && m >= b) nms[i] = m;
  }
  // umbrales por histéresis: alto = percentil 90 de los bordes, bajo = la mitad
  const vals = []; for (let i = 0; i < nms.length; i += 3) if (nms[i] > 0) vals.push(nms[i]);
  vals.sort((p, q) => p - q);
  const high = vals.length ? vals[Math.floor(vals.length * 0.9)] : 1, low = high * 0.5;
  const e = new Uint8Array(w * h), st = [];
  for (let i = 0; i < nms.length; i++) if (nms[i] >= high) { e[i] = 255; st.push(i); }
  while (st.length) {
    const i = st.pop();
    for (const o of [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1]) { const j = i + o; if (j > 0 && j < e.length && !e[j] && nms[j] >= low) { e[j] = 255; st.push(j); } }
  }
  return { edges: e, high, low };
}

// ---------------------------------------------------------------- T1/práctica 6 · binarización y segmentación
// "Blancura" = mín(R,G,B): alta en el papel blanco de la carta, baja en el tapete de color o la madera.
export function whiteness(img) {
  const { width: w, height: h, data: d } = img, g = new Float32Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = Math.min(d[j], d[j + 1], d[j + 2]);
  return g;
}
export function otsu(hist) {
  let n = 0, sum = 0; for (let i = 0; i < 256; i++) { n += hist[i]; sum += i * hist[i]; }
  let sB = 0, wB = 0, best = 0, th = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue; const wF = n - wB; if (!wF) break;
    sB += t * hist[t]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2;
    if (v > best) { best = v; th = t; }
  }
  return th;
}
function morph(m, w, h, erode) {
  const o = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; let v = erode ? 1 : 0;
    for (const k of [i - w - 1, i - w, i - w + 1, i - 1, i, i + 1, i + w - 1, i + w, i + w + 1]) { if (erode) v &= m[k]; else v |= m[k]; }
    o[i] = v;
  }
  return o;
}
export function segment(img) {
  const w = img.width, h = img.height;
  const wh = whiteness(img), hist = histogram(wh), th = otsu(hist);
  let mask = new Uint8Array(w * h); for (let i = 0; i < mask.length; i++) mask[i] = wh[i] > th ? 1 : 0;
  mask = morph(morph(mask, w, h, true), w, h, false);   // apertura: quita puntitos
  mask = morph(morph(mask, w, h, false), w, h, true);   // cierre: tapa agujeros
  // etiquetado de componentes conexas (vecindad 4)
  const lab = new Int32Array(w * h), regions = [];
  const minArea = w * h * 0.004;
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || lab[s]) continue;
    const id = regions.length + 1, st = [s]; lab[s] = id;
    const r = { id, area: 0, x0: w, y0: h, x1: 0, y1: 0, tl: [0, 0, 1e9], br: [0, 0, -1e9], tr: [0, 0, -1e9], bl: [0, 0, 1e9] };
    while (st.length) {
      const i = st.pop(), x = i % w, y = (i / w) | 0;
      r.area++; if (x < r.x0) r.x0 = x; if (x > r.x1) r.x1 = x; if (y < r.y0) r.y0 = y; if (y > r.y1) r.y1 = y;
      if (x + y < r.tl[2]) r.tl = [x, y, x + y]; if (x + y > r.br[2]) r.br = [x, y, x + y];
      if (x - y > r.tr[2]) r.tr = [x, y, x - y]; if (x - y < r.bl[2]) r.bl = [x, y, x - y];
      for (const j of [i - 1, i + 1, i - w, i + w]) if (j >= 0 && j < mask.length && mask[j] && !lab[j] && Math.abs((j % w) - x) <= 1) { lab[j] = id; st.push(j); }
    }
    regions.push(r);
  }
  const cards = regions.filter(r => r.area > minArea && r.area < w * h * 0.6 && r.area / ((r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1)) > 0.45);
  return { mask, lab, regions, cards, th, hist };
}

// ---------------------------------------------------------------- T4 · tamaño y perspectiva
// Homografía de 4 puntos (8 incógnitas) resuelta por eliminación gaussiana.
export function homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; }
  }
  return [...b.map((v, i) => v / A[i][i]), 1];
}
// Endereza una carta: del cuadrilátero de la imagen a un rectángulo de W×H (interpolación bilineal).
export function warpCard(img, r, W = 90, H = 140) {
  let q = [[r.tl[0], r.tl[1]], [r.tr[0], r.tr[1]], [r.br[0], r.br[1]], [r.bl[0], r.bl[1]]];
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (d(q[0], q[1]) > d(q[0], q[3])) q = [q[3], q[0], q[1], q[2]]; // tumbada → la ponemos de pie
  const Hm = homography([[0, 0], [W, 0], [W, H], [0, H]], q);
  const out = new ImageData(W, H), s = img.data, o = out.data, iw = img.width, ih = img.height;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const z = Hm[6] * x + Hm[7] * y + Hm[8], u = (Hm[0] * x + Hm[1] * y + Hm[2]) / z, v = (Hm[3] * x + Hm[4] * y + Hm[5]) / z;
    const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0, k = (y * W + x) * 4;
    if (x0 < 0 || y0 < 0 || x0 >= iw - 1 || y0 >= ih - 1) { o[k + 3] = 255; continue; }
    for (let c = 0; c < 3; c++) {
      const p = (yy, xx) => s[(yy * iw + xx) * 4 + c];
      o[k + c] = (1 - fy) * ((1 - fx) * p(y0, x0) + fx * p(y0, x0 + 1)) + fy * ((1 - fx) * p(y0 + 1, x0) + fx * p(y0 + 1, x0 + 1));
    }
    o[k + 3] = 255;
  }
  return { img: out, quad: q };
}

// ---------------------------------------------------------------- ayudas de dibujo
export function grayToImage(g, w, h, scale = 1) {
  const out = new ImageData(w, h), d = out.data;
  for (let i = 0, j = 0; i < g.length; i++, j += 4) { const v = g[i] * scale; d[j] = d[j + 1] = d[j + 2] = v; d[j + 3] = 255; }
  return out;
}
const PAL = [[255, 62, 201], [41, 231, 255], [255, 210, 63], [53, 224, 122], [255, 122, 26], [195, 139, 255], [255, 46, 77], [120, 200, 255]];
export function labelsToImage(seg, w, h) {
  const out = new ImageData(w, h), d = out.data, keep = new Map(seg.cards.map((r, i) => [r.id, PAL[i % PAL.length]]));
  for (let i = 0, j = 0; i < seg.lab.length; i++, j += 4) {
    const c = keep.get(seg.lab[i]);
    if (c) { d[j] = c[0]; d[j + 1] = c[1]; d[j + 2] = c[2]; } else if (seg.mask[i]) { d[j] = d[j + 1] = d[j + 2] = 70; }
    d[j + 3] = 255;
  }
  return out;
}
