/* Inferencia del detector de cartas (YOLO26s exportado a ONNX) en un Web Worker.
   Entrada: ImageBitmap del fotograma. Salida: detecciones en coordenadas 0..1. */
const ORT_VER = '1.31.1';
importScripts(`https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VER}/dist/ort.all.min.js`);
ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VER}/dist/`;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;

const S = 640;           // tamaño de entrada del modelo
const NC = 40;           // clases
let session = null, ep = 'wasm', modelBuf = null;
const canvas = new OffscreenCanvas(S, S);
const ctx = canvas.getContext('2d', { willReadFrequently: true });
const input = new Float32Array(3 * S * S);

async function fetchModel(url) {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`No se pudo descargar el modelo (${resp.status})`);
  const total = +resp.headers.get('content-length') || 0;
  const reader = resp.body.getReader();
  const chunks = []; let got = 0, lastPost = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length;
    const now = performance.now();
    if (now - lastPost > 150) { postMessage({ type: 'progress', got, total }); lastPost = now; }
  }
  postMessage({ type: 'progress', got, total: total || got });
  const buf = new Uint8Array(got); let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.length; }
  return buf;
}

async function createSession(prefer) {
  const opts = { graphOptimizationLevel: 'all' };
  if (prefer === 'webgpu' && self.navigator.gpu) {
    try {
      const s = await ort.InferenceSession.create(modelBuf, { ...opts, executionProviders: ['webgpu'] });
      await warm(s); ep = 'webgpu'; return s;
    } catch (e) { console.warn('WebGPU no disponible, uso WASM', e); }
  }
  const s = await ort.InferenceSession.create(modelBuf, { ...opts, executionProviders: ['wasm'] });
  await warm(s); ep = 'wasm'; return s;
}

async function warm(s) {
  const t = new ort.Tensor('float32', new Float32Array(3 * S * S), [1, 3, S, S]);
  await s.run({ [s.inputNames[0]]: t });
}

function iou(a, b) {
  const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[2], b[2]), y2 = Math.min(a[3], b[3]);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const ua = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter;
  return ua > 0 ? inter / ua : 0;
}

// Pre-proceso del temario (T2): normalización min-max por percentil 2 % + gamma para llevar la media a 0,5.
// En "auto" sólo se aplica si la imagen está oscura o con poco contraste (poca luz).
function enhance(d, px, py, nw, nh, mode) {
  if (mode === 'off') return null;
  const hist = new Uint32Array(256); let n = 0, sum = 0;
  for (let y = Math.ceil(py); y < py + nh - 1; y += 2) for (let x = Math.ceil(px); x < px + nw - 1; x += 2) {
    const j = (y * S + x) * 4, v = (0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]) | 0; hist[v]++; n++; sum += v;
  }
  const lim = n * 0.02; let lo = 0, hi = 255, acc = 0;
  for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= lim) { lo = i; break; } }
  acc = 0; for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc >= lim) { hi = i; break; } }
  hi = Math.max(hi, lo + 1);
  const mean = sum / Math.max(1, n);
  const dark = mean < 85, flat = hi - lo < 150;
  const stats = { mean: Math.round(mean), lo, hi, gamma: 1, applied: false };
  if (mode === 'auto' && !dark && !flat) return stats;
  const mN = Math.max(0.02, Math.min(0.98, (mean - lo) / (hi - lo)));
  const gamma = Math.max(0.45, Math.min(1.6, Math.log(0.5) / Math.log(mN)));
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = 255 * Math.pow(Math.max(0, Math.min(1, (v - lo) / (hi - lo))), gamma);
  for (let y = Math.ceil(py); y < py + nh; y++) for (let x = Math.ceil(px); x < px + nw; x++) {
    const j = (y * S + x) * 4; d[j] = lut[d[j]]; d[j + 1] = lut[d[j + 1]]; d[j + 2] = lut[d[j + 2]];
  }
  return Object.assign(stats, { gamma: +gamma.toFixed(2), applied: true });
}

let lastStats = null;
async function detect(bitmap, conf, mode) {
  const w = bitmap.width, h = bitmap.height;
  const r = Math.min(S / w, S / h);
  const nw = Math.round(w * r), nh = Math.round(h * r);
  const px = (S - nw) / 2, py = (S - nh) / 2;
  ctx.fillStyle = 'rgb(114,114,114)';
  ctx.fillRect(0, 0, S, S);
  ctx.drawImage(bitmap, px, py, nw, nh);
  bitmap.close();
  const d = ctx.getImageData(0, 0, S, S).data;
  lastStats = enhance(d, px, py, nw, nh, mode || 'auto');
  const A = S * S;
  for (let i = 0, j = 0; i < A; i++, j += 4) {
    input[i] = d[j] / 255; input[i + A] = d[j + 1] / 255; input[i + 2 * A] = d[j + 2] / 255;
  }
  const t = new ort.Tensor('float32', input, [1, 3, S, S]);
  const out = await session.run({ [session.inputNames[0]]: t });
  const o = out[session.outputNames[0]];
  const data = o.data, dims = o.dims; // [1, 44, 8400]
  const N = dims[2];
  const cand = [];
  for (let i = 0; i < N; i++) {
    let best = 0, cls = -1;
    for (let c = 0; c < NC; c++) { const v = data[(4 + c) * N + i]; if (v > best) { best = v; cls = c; } }
    if (best < conf) continue;
    const cx = data[i], cy = data[N + i], bw = data[2 * N + i], bh = data[3 * N + i];
    cand.push({ cls, score: best, box: [cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2] });
  }
  cand.sort((a, b) => b.score - a.score);
  const keep = [];
  for (const c of cand) {
    if (keep.some(k => k.cls === c.cls && iou(k.box, c.box) > 0.5)) continue;
    keep.push(c);
    if (keep.length >= 60) break;
  }
  return keep.map(k => ({
    cls: k.cls, score: k.score,
    box: [(k.box[0] - px) / r / w, (k.box[1] - py) / r / h, (k.box[2] - px) / r / w, (k.box[3] - py) / r / h],
  }));
}

onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') {
      modelBuf = await fetchModel(m.url);
      postMessage({ type: 'status', text: 'Preparando el modelo…' });
      session = await createSession(m.prefer || 'webgpu');
      postMessage({ type: 'ready', ep });
    } else if (m.type === 'frame') {
      const t0 = performance.now();
      let dets;
      try { dets = await detect(m.bitmap, m.conf, m.enhance); }
      catch (err) {
        if (ep === 'webgpu') { session = await createSession('wasm'); postMessage({ type: 'ready', ep }); dets = []; }
        else throw err;
      }
      postMessage({ type: 'dets', id: m.id, dets, ms: performance.now() - t0, stats: lastStats });
    }
  } catch (err) {
    postMessage({ type: 'error', text: String(err && err.message || err), id: m.id });
  }
};
