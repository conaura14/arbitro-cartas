import { LABELS, cardName, cardShort, cardImg, SUITS, SUIT_NAME, suitOf } from './cards.js';
import { VARIANTS, TrickEngine } from './trick-engine.js';
import { TrucEngine, TRUC_LEVELS, envitOf } from './truc-engine.js';
import { Host, Viewer } from './share.js';
import { SPRITES } from './sprites.js';
import { sfx, sound } from './sfx.js';
import { addRecord, load as loadHistory, ranking, clearAll } from './history.js';
import * as V from './vision.js';
import { Stabilizer, TrickTracker, TrucTracker, FreeTracker, VALUE_TABLES } from './trackers.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const GAMES = {
  guinote: { name: 'Guiñote', desc: 'Bazas, cantes, cambio del 7, de vueltas', players: [2, 4] },
  brisca: { name: 'Brisca', desc: '3 cartas, gana quien pasa de 60', players: [2, 4] },
  truc: { name: 'Truc', desc: 'Valenciano: bazas, truc y envit a 12', players: [2, 4] },
  libre: { name: 'Libre', desc: 'Cualquier juego: reconoce y suma', players: [2, 3, 4, 5, 6] },
};

// ------------------------------------------------------------------ ajustes guardados
const store = {
  get() { try { return JSON.parse(localStorage.getItem('arbitro') || '{}'); } catch { return {}; } },
  set(v) { try { localStorage.setItem('arbitro', JSON.stringify(v)); } catch {} },
};
const cfg = Object.assign({ game: 'guinote', n: 2, names: ['Jugador 1', 'Jugador 2', 'Jugador 3', 'Jugador 4', 'Jugador 5', 'Jugador 6'], voice: true, conf: 0.45, valTable: 'guinote', sound: true, autoCantes: true, enhance: 'off', manual: false, viewerName: '' }, store.get());
sound.on = cfg.sound;

// ------------------------------------------------------------------ pantalla de inicio
function renderSetup() {
  $('#gameList').innerHTML = Object.entries(GAMES).map(([id, g]) =>
    `<button class="game" data-g="${id}" aria-pressed="${cfg.game === id}">${SPRITES[id]}<b>${g.name}</b><span>${g.desc}</span></button>`).join('');
  const opts = GAMES[cfg.game].players;
  if (!opts.includes(cfg.n)) cfg.n = opts[0];
  $('#nplayers').innerHTML = opts.map(n => `<button data-n="${n}" aria-pressed="${cfg.n === n}">${n}</button>`).join('');
  $('#names').innerHTML = Array.from({ length: cfg.n }, (_, i) =>
    `<input type="text" data-i="${i}" value="${esc(cfg.names[i] || `Jugador ${i + 1}`)}" aria-label="Jugador ${i + 1}">`).join('');
  $('#teamsNote').textContent = cfg.n === 4 && cfg.game !== 'libre'
    ? `Parejas: ${cfg.names[0]} y ${cfg.names[2]} contra ${cfg.names[1]} y ${cfg.names[3]}.` : '';
  $('#libreField').classList.toggle('hide', cfg.game !== 'libre');
  $('#valTable').innerHTML = Object.entries(VALUE_TABLES).map(([k, v]) => `<option value="${k}" ${k === cfg.valTable ? 'selected' : ''}>${v.name}</option>`).join('');
  $('#voice').checked = cfg.voice;
  $('#sound').checked = cfg.sound; $('#autoC').checked = cfg.autoCantes; $('#manual').checked = cfg.manual;
  $('#autoCField').classList.toggle('hide', cfg.game !== 'guinote');
  $('#btnStart').innerHTML = cfg.manual ? '▶ Empezar sin cámara' : '▶ Empezar partida';
}
$('#gameList').addEventListener('click', e => { const b = e.target.closest('[data-g]'); if (b) { cfg.game = b.dataset.g; store.set(cfg); renderSetup(); } });
$('#nplayers').addEventListener('click', e => { const b = e.target.closest('[data-n]'); if (b) { cfg.n = +b.dataset.n; store.set(cfg); renderSetup(); } });
$('#names').addEventListener('input', e => { cfg.names[+e.target.dataset.i] = e.target.value.trim() || `Jugador ${+e.target.dataset.i + 1}`; store.set(cfg); });
$('#names').addEventListener('change', renderSetup);
$('#valTable').addEventListener('change', e => { cfg.valTable = e.target.value; store.set(cfg); });
$('#voice').addEventListener('change', e => { cfg.voice = e.target.checked; store.set(cfg); });
$('#sound').addEventListener('change', e => { cfg.sound = sound.on = e.target.checked; store.set(cfg); sfx('coin'); });
$('#autoC').addEventListener('change', e => { cfg.autoCantes = e.target.checked; store.set(cfg); });
$('#manual').addEventListener('change', e => { cfg.manual = e.target.checked; store.set(cfg); renderSetup(); });
$('#btnStart').addEventListener('click', () => { sfx('coin'); start(cfg.manual ? 'manual' : 'camera'); });
$('#fileVideo').addEventListener('change', e => { if (e.target.files[0]) start('file', e.target.files[0]); });
$('#btnGame').addEventListener('click', () => { if (viewing) { location.href = location.pathname; return; } if (confirmSheet('¿Cambiar de juego? Se pierde el marcador de esta partida.', () => location.reload())); });
$('#btnCfg').addEventListener('click', openSettings);
renderSetup();
function screen(id) { document.body.classList.toggle('intro', id === 'intro'); for (const x of ['intro', 'join', 'setup']) $('#' + x).classList.toggle('hide', x !== id); scrollTo(0, 0); }
$('#goPlayer').addEventListener('click', () => { sfx('coin'); screen('setup'); });
$('#goRecords').addEventListener('click', () => { sfx('coin'); openRecords(); });
$('#goViewer').addEventListener('click', () => { sfx('coin'); screen('join'); $('#joinCode').focus(); });
document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => screen('intro')));

// ------------------------------------------------------------------ partida
let tracker = null, eng = null;
const stab = new Stabilizer();
const names = () => cfg.names.slice(0, cfg.n);
const logItems = [];

function newGame() {
  const nm = names();
  if (cfg.game === 'truc') { eng = new TrucEngine(cfg.n); tracker = new TrucTracker(eng, nm, onEvent); }
  else if (cfg.game === 'libre') { eng = null; tracker = new FreeTracker(nm, onEvent); tracker.table = cfg.valTable; }
  else { eng = new TrickEngine(VARIANTS[cfg.game], cfg.n); tracker = new TrickTracker(eng, nm, onEvent); tracker.autoCantes = cfg.autoCantes; }
}

const SFX = { baza: 'baza', cante: 'cante', cante_pendiente: 'coin', muestra: 'triunfo', siete: 'apuesta', apuesta: 'apuesta', error: 'error', fin: 'fin' };
function onEvent(kind, text, data = {}) {
  sfx(data.sfx || SFX[kind]);
  if (kind === 'baza' && data.plays) makeReplay(data);
  if (data.record) {
    addRecord({ game: GAMES[cfg.game].name, players: names(), winners: data.winners || [], score: data.score || '', text });
    showGameOver(data.title, data.score, text);
  }
  const d = new Date();
  logItems.unshift({ kind, text, time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` });
  if (logItems.length > 120) logItems.pop();
  toast(text, kind === 'error');
  speak(text);
  if (navigator.vibrate && (kind === 'baza' || kind === 'cante_pendiente' || kind === 'fin')) navigator.vibrate(kind === 'fin' ? [80, 60, 80] : 60);
  renderLog(); render();
  host?.send({ t: 'event', kind, text, over: data.record ? { title: data.title || '', score: data.score || '', text } : null });
}
function speak(text) {
  if (!cfg.voice || !window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'es-ES';
  const v = speechSynthesis.getVoices().find(v => v.lang && v.lang.startsWith('es'));
  if (v) u.voice = v;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}
let toastTimer;
function toast(text, bad) {
  const t = $('#toast'); t.textContent = text; t.style.color = bad ? 'var(--red)' : 'var(--yel)';
  t.classList.remove('hide'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hide'), 3500);
}
function renderLog() {
  $('#log').innerHTML = logItems.map(l => `<li><time>${l.time}</time><span class="${l.kind === 'error' ? 'error' : ''}">${esc(l.text)}</span></li>`).join('')
    || '<li class="muted">Aún no ha pasado nada.</li>';
}

// ------------------------------------------------------------------ cámara + detector
const video = $('#video'), overlay = $('#overlay');
let worker = null;
let lightStats = null;
let ready = false, busy = false, frameId = 0, ep = '', lastMs = 0, fpsAvg = 0, lastStable = [], lastDets = [];

const onWorker = e => {
  const m = e.data;
  if (m.type === 'progress') {
    const pct = m.total ? Math.round(100 * m.got / m.total) : 0;
    $('#loadBar').style.width = pct + '%';
    $('#loadTxt').textContent = `Descargando el modelo… ${(m.got / 1048576).toFixed(1)} de ${(m.total / 1048576 || 36).toFixed(0)} MB`;
  } else if (m.type === 'status') $('#loadTxt').textContent = m.text;
  else if (m.type === 'ready') { ready = true; ep = m.ep; $('#loading').classList.add('hide'); $('#hint').classList.remove('hide'); }
  else if (m.type === 'error') { busy = false; $('#loadTxt').textContent = 'Error: ' + m.text; console.error(m.text); }
  else if (m.type === 'dets') {
    busy = false;
    lastMs = m.ms; fpsAvg = fpsAvg ? 0.8 * fpsAvg + 0.2 * m.ms : m.ms;
    // Con el móvil lento (pocas fotos por segundo) se pide menos confirmación por carta.
    if (fpsAvg > 600) stab.configure(3, 2, 3); else if (fpsAvg > 250) stab.configure(4, 2, 4); else stab.configure(5, 3, 5);
    lastDets = m.dets.map(d => ({ ...d, label: LABELS[d.cls] }));
    lightStats = m.stats; grabReplayFrame();
    const t = performance.now() / 1000;
    lastStable = stab.update(lastDets, t);
    tracker.update(lastStable, t);
    draw(); render();
  }
};

async function start(source, file) {
  newGame();
  $('#setup').classList.add('hide'); $('#join').classList.add('hide'); $('#intro').classList.add('hide'); document.body.classList.remove('intro'); $('#play').classList.remove('hide');
  $('#btnGame').classList.remove('hide'); $('#btnCfg').classList.remove('hide');
  $('#btnGame').textContent = GAMES[cfg.game].name;
  renderLog(); render();
  try { await navigator.wakeLock?.request('screen'); } catch {}
  if (source === 'manual') { manualMode = true; $('#stage').classList.add('hide'); renderManual(); renderShare(); renderGrada(); return; }
  $('#btnLab').classList.remove('hide');
  worker = new Worker('js/worker.js'); worker.onmessage = onWorker;
  worker.postMessage({ type: 'init', url: new URL('model/cartas.onnx', location.href).href, prefer: 'webgpu' });
  try {
    if (source === 'camera') {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      video.srcObject = stream;
    } else if (file.type.startsWith('image/')) {
      const img = new Image(); img.src = URL.createObjectURL(file); await img.decode();
      stillImage = img; $('#stage').style.aspectRatio = `${img.naturalWidth}/${img.naturalHeight}`;
    } else { video.src = URL.createObjectURL(file); video.loop = true; }
    if (!stillImage) await video.play();
  } catch (err) {
    $('#loadTxt').textContent = 'No puedo abrir la cámara: ' + err.message + '. Revisa los permisos o abre la página con https.';
    $('#loading').classList.remove('hide');
  }
  try { await navigator.wakeLock?.request('screen'); } catch {}
  renderShare(); renderGrada();
  loop();
}
let stillImage = null;

// ------------------------------------------------------------------ sala pública (host)
let host = null;
function hostStream() {
  if (video.srcObject) return video.srcObject;
  if (stillImage) { const c = document.createElement('canvas'); c.width = stillImage.naturalWidth; c.height = stillImage.naturalHeight; c.getContext('2d').drawImage(stillImage, 0, 0); return c.captureStream(1); }
  return video.captureStream ? video.captureStream() : null;
}
function renderShare() {
  const el = $('#share'); el.classList.remove('hide');
  if (!host) {
    el.innerHTML = `<div class="row"><div style="flex:1"><b>Abrir sala para el público</b><div class="muted">Tus compañeros ven en su móvil la grabación y el marcador, como en Kahoot.</div></div><button class="gold" id="btnShare">Abrir sala</button></div>`;
    $('#btnShare').onclick = () => {
      host = new Host(hostStream, () => { renderShareInfo(true); draw(); }, e => toast('Sala: ' + (e.type || e.message), true));
      host.full = () => ({ t: 'board', html: lastBoard, title: GAMES[cfg.game].name, log: logItems.slice(0, 30), nocam: manualMode, chat: chatItems.slice(0, 20), replay: lastReplay });
      host.onData = onFanData;
      el.innerHTML = '<b>Abriendo sala…</b>';
      host.start(() => renderShareInfo());
    };
    return;
  }
}
let shareHidden = false;
function renderShareInfo(fromCount) {
  if (!host?.code) return;
  if (fromCount === true && shareHidden) { $('#share b').textContent = `Sala ${host.code} · ${host.conns.size} viendo`; return; }
  shareHidden = false;
  const link = `${location.origin}${location.pathname}?sala=${host.code}`;
  let qr = '';
  try { const q = qrcode(0, 'M'); q.addData(link); q.make(); qr = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } catch {}
  $('#share').innerHTML = `<div class="sharebox">${qr}<div><div class="muted">Código de la partida</div><div class="code">${host.code}</div>
    <div style="margin:4px 0"><b>${host.conns.size}</b> ${host.conns.size === 1 ? 'persona viendo' : 'personas viendo'}</div>
    <a href="${link}" target="_blank" rel="noopener">${link}</a><div class="row" style="margin-top:8px"><button id="btnCopy">Copiar enlace</button><button id="btnHideQr">Ocultar</button></div></div></div>`;
  $('#btnHideQr').onclick = () => { $('#share').innerHTML = `<div class="row"><b style="flex:1">Sala ${host.code} · ${host.conns.size} viendo</b><button id="btnShowQr">Ver código</button></div>`; $('#btnShowQr').onclick = renderShareInfo; shareHidden = true; };
  $('#btnCopy').onclick = async () => { try { await navigator.clipboard.writeText(link); toast('Enlace copiado'); } catch { toast('No se pudo copiar', true); } };
}

// ------------------------------------------------------------------ público (viewer)
let viewer = null;
let viewing = false, viewBoxes = [], viewHint = '', viewTitle = '', viewCode = '', viewConnected = false;
const viewChips = () => `<span class="chip">${viewConnected ? 'En directo' : 'Conectando…'} · sala ${esc(viewCode)}</span>`;
function joinRoom(code) {
  code = String(code || '').replace(/\D/g, '');
  if (code.length !== 6) { toast('El código tiene 6 cifras', true); return; }
  viewing = true; viewCode = code;
  document.body.classList.add('viewer');
  $('#setup').classList.add('hide'); $('#join').classList.add('hide'); $('#intro').classList.add('hide'); document.body.classList.remove('intro'); $('#play').classList.remove('hide');
  $('#btnGame').classList.remove('hide'); $('#btnGame').textContent = 'Salir';
  $('#loadTxt').textContent = 'Conectando con la partida…'; $('#loadBar').parentElement.classList.add('hide');
  renderLog(); paint([], '', viewChips()); renderGrada(); renderFan();
  viewer = new Viewer();
  viewer.join(code, {
    open: () => { viewConnected = true; paint(viewBoxes, viewHint, viewChips()); },
    stream: s => { video.srcObject = s; video.muted = true; video.play().catch(() => { $('#loadTxt').textContent = 'Toca la pantalla para ver el vídeo'; document.addEventListener('click', () => video.play(), { once: true }); }); $('#loading').classList.add('hide'); },
    data: m => {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'board') {
        if (m.html !== lastBoard) { $('#board').innerHTML = m.html; lastBoard = m.html; }
        if (m.title && m.title !== viewTitle) { viewTitle = m.title; document.title = `Guiñotrón 3000 · ${m.title} en directo`; $('#btnGame').textContent = 'Salir'; }
        if (m.log) { logItems.length = 0; logItems.push(...m.log); renderLog(); }
        if (m.nocam) { $('#stage').classList.add('hide'); }
        if (m.chat) { chatItems.length = 0; chatItems.push(...m.chat); renderGrada(); }
        if (m.replay !== undefined) lastReplay = m.replay;
      } else if (m.t === 'frame') {
        viewBoxes = m.boxes; viewHint = m.hint;
        if (m.aspect && $('#stage').style.aspectRatio !== m.aspect) $('#stage').style.aspectRatio = m.aspect;
        paint(viewBoxes, viewHint, viewChips());
      } else if (m.t === 'react') { floatEmoji(m.e); sfx('react'); }
      else if (m.t === 'chat') { addChat(m.name, m.text); }
      else if (m.t === 'replay') { lastReplay = m.replay; }
      else if (m.t === 'event') {
        if (m.over) showGameOver(m.over.title, m.over.score, m.over.text);
        sfx(SFX[m.kind]);
        const d = new Date();
        logItems.unshift({ kind: m.kind, text: m.text, time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` });
        renderLog(); toast(m.text, m.kind === 'error');
      }
    },
    close: () => { viewConnected = false; paint(viewBoxes, 'La partida se ha cerrado', viewChips()); },
    error: msg => { $('#loading').classList.remove('hide'); $('#loadTxt').textContent = msg; },
  });
}
$('#btnJoin').addEventListener('click', () => joinRoom($('#joinCode').value));
$('#joinCode').addEventListener('keydown', e => { if (e.key === 'Enter') joinRoom(e.target.value); });
{ const sala = new URLSearchParams(location.search).get('sala'); if (sala) joinRoom(sala); }

video.addEventListener('loadedmetadata', () => { if (video.videoWidth) $('#stage').style.aspectRatio = `${video.videoWidth}/${video.videoHeight}`; });

async function loop() {
  requestAnimationFrame(loop);
  if (!ready || busy || !tracker) return;
  const src = stillImage || video;
  if (!stillImage && (video.readyState < 2 || !video.videoWidth)) return;
  busy = true;
  try {
    const bmp = await createImageBitmap(src);
    worker.postMessage({ type: 'frame', id: ++frameId, bitmap: bmp, conf: cfg.conf, enhance: cfg.enhance }, [bmp]);
  } catch { busy = false; }
}

function contentRect() {
  const W = overlay.clientWidth, H = overlay.clientHeight;
  const vw = stillImage ? stillImage.naturalWidth : video.videoWidth, vh = stillImage ? stillImage.naturalHeight : video.videoHeight;
  if (stillImage) { overlay.style.background = `center/contain no-repeat url(${stillImage.src})`; }
  const r = Math.min(W / vw, H / vh);
  return { x: (W - vw * r) / 2, y: (H - vh * r) / 2, w: vw * r, h: vh * r, W, H };
}
function hostBoxes() {
  const trick = new Set(tracker.order || []);
  const muestra = eng && eng.s && eng.s.trumpCard;
  const played = new Set(eng?.s?.played || eng?.s?.ronda?.played || []);
  return lastStable.map(tr => [tr.card, ...tr.box.map(v => +v.toFixed(4)), +tr.score.toFixed(2),
    tr.card === muestra ? '#e2b23c' : trick.has(tr.card) ? '#35d07f' : played.has(tr.card) ? '#9a9a9a' : '#ffffff']);
}
function draw() {
  const boxes = hostBoxes();
  const trumpChip = eng?.s?.trumpSuit ? `<span class="chip" style="color:var(--yel);box-shadow:inset 0 0 0 1px var(--yel)">Triunfo ${SUIT_NAME[eng.s.trumpSuit]}</span>` : '';
  const lightChip = lightStats?.applied ? `<span class="chip" style="color:var(--cyan);box-shadow:inset 0 0 0 1px var(--cyan)">Luz corregida γ ${lightStats.gamma}</span>` : '';
  const chips = trumpChip + lightChip + `<span class="chip">${ep === 'webgpu' ? 'GPU' : 'CPU'} · ${Math.round(fpsAvg)} ms</span><span class="chip">${lastStable.length} carta${lastStable.length === 1 ? '' : 's'}</span>${host && host.code ? `<span class="chip">Sala ${host.code} · ${host.conns.size} viendo</span>` : ''}`;
  paint(boxes, tracker.hint || '', chips);
  if (host && host.conns.size) host.send({ t: 'frame', boxes, hint: tracker.hint || '', aspect: $('#stage').style.aspectRatio });
}
function paint(boxes, hint, chips) {
  const dpr = devicePixelRatio || 1, R = contentRect();
  overlay.width = R.W * dpr; overlay.height = R.H * dpr;
  const g = overlay.getContext('2d'); g.scale(dpr, dpr);
  g.lineWidth = 3; g.font = '20px "VT323", monospace';
  for (const [card, x1, y1, x2, y2, score, col] of boxes) {
    const x = R.x + x1 * R.w, y = R.y + y1 * R.h, w = (x2 - x1) * R.w, h = (y2 - y1) * R.h;
    g.strokeStyle = col; g.shadowColor = col; g.shadowBlur = 12; g.strokeRect(x, y, w, h); g.shadowBlur = 0;
    const txt = `${R.w > 500 ? cardName(card) : cardShort(card)} ${Math.round(score * 100)}%`;
    const tw = g.measureText(txt).width + 10;
    g.fillStyle = col; g.fillRect(x, Math.max(0, y - 20), tw, 20); g.shadowBlur = 0;
    g.fillStyle = '#111'; g.fillText(txt, x + 5, Math.max(14, y - 5));
  }
  $('#chips').innerHTML = chips;
  const hEl = $('#hint'); hEl.textContent = hint; hEl.classList.toggle('hide', !hint);
}
addEventListener('resize', () => { if (tracker) draw(); else if (viewing) paint(viewBoxes, viewHint, viewChips()); });

// ------------------------------------------------------------------ marcador
const img = l => `<img src="${cardImg(l)}" alt="${esc(cardName(l))}">`;
const fig = (l, cap) => `<figure>${img(l)}<figcaption>${esc(cap)}</figcaption></figure>`;
let lastBoard = '';
let render = function () {
  if (!tracker) return;
  let html;
  if (cfg.game === 'truc') html = boardTruc();
  else if (cfg.game === 'libre') html = boardLibre();
  else html = boardTrick();
  if (html !== lastBoard) { $('#board').innerHTML = html; lastBoard = html; host?.send({ t: 'board', html, title: GAMES[cfg.game].name }); }
};

function teamName(t) { return cfg.n === 4 ? `${cfg.names[t]} y ${cfg.names[t + 2]}` : cfg.names[t]; }

function boardTrick() {
  const s = eng.s, v = eng.v, tr = tracker;
  const tot = [eng.total(0), eng.total(1)];
  const teams = [0, 1].map(t => {
    const sc = s.scores[t];
    const det = [`${sc.cards} en cartas`, sc.cantes ? `${sc.cantes} de cantes` : '', sc.bonus ? `${sc.bonus} de últimas` : '', sc.carried ? `${sc.carried} de vueltas` : ''].filter(Boolean).join(' · ');
    return `<div class="team ${tot[t] > tot[1 - t] ? 'lead' : ''}"><div class="nm">${esc(teamName(t))}</div><div class="big">${tot[t]}</div>
      <div class="det">${det}</div><div class="det">${sc.tricks} bazas · ${s.games[t]} juego${s.games[t] === 1 ? '' : 's'} · ${s.cotos[t]} coto${s.cotos[t] === 1 ? '' : 's'}</div></div>`;
  }).join('');
  const winner = eng.handWinner();
  const phaseTxt = { preparacion: 'Esperando la muestra', monte: `Monte: quedan ${s.stock}`, arrastre: 'Arrastre: hay que asistir y montar', terminada: winner === null ? (v.vueltas ? 'Mano terminada: de vueltas' : 'Mano terminada: empate') : `Mano para ${teamName(winner)}` }[eng.phase];
  const info = `<div class="info">${s.trumpCard ? `<span>${img(s.trumpCard)} Pinta: <b>${SUIT_NAME[s.trumpSuit]}</b></span>` : ''}
    <span><b>${phaseTxt}</b></span><span>Baza ${Math.min(s.history.length + 1, eng.totalTricks)} de ${eng.totalTricks}</span>
    ${s.vueltas ? '<span><b>De vueltas</b>: gana quien llegue a ' + v.target + '</span>' : ''}</div>`;
  const lastT = s.history[s.history.length - 1];
  const mesa = (tr.order || []).map((c, i) => fig(c, tr.pendingCante ? 'cante' : cfg.names[(s.leader + i) % cfg.n])).join('')
    || (lastT ? `<span class="muted">Última baza: ${esc(cfg.names[lastT.winner])} con ${esc(cardName(lastT.card))} (+${lastT.points + lastT.bonus})</span>` : '<span class="muted">Mesa vacía</span>');
  const prompt = tr.pendingCante ? `<div class="prompt"><p>¿${esc(cfg.names[s.lastWinner])} canta las ${tr.pendingCante === s.trumpSuit ? 40 : 20} en ${SUIT_NAME[tr.pendingCante].toLowerCase()}?</p>
    <div class="row"><button class="pri" data-a="canteSi">Sí, cante</button><button data-a="canteNo">No, es una baza</button></div></div>` : '';
  const fin = s.finished ? `<div class="prompt"><p>${winner === null ? (v.vueltas ? 'Nadie llega: se juega de vueltas' : 'Empate') : `Gana la mano ${esc(teamName(winner))}`}</p><button class="pri" data-a="nueva">Empezar la siguiente mano</button></div>` : '';
  return `<div class="panel"><div class="score">${teams}</div>${info}${prompt}${fin}</div>
    <div class="panel"><h2>En la mesa</h2><div class="mesa">${mesa}</div>
    <div class="actions"><button data-a="undo">Deshacer</button><button data-a="bazaMano">Apuntar baza a mano</button>
      <button data-a="muestra">${s.trumpCard ? 'Corregir muestra' : 'Elegir muestra a mano'}</button>
      ${v.cantes ? '<button data-a="canteMano">Apuntar cante</button>' : ''}<button data-a="replay">Repetición</button><button data-a="nueva">Nueva mano</button></div></div>`;
}

let envitPick = null;
function boardTruc() {
  const s = eng.s, r = s.ronda, tr = tracker;
  const teams = [0, 1].map(t => `<div class="team ${s.scores[t] > s.scores[1 - t] ? 'lead' : ''}"><div class="nm">${esc(teamName(t))}</div>
    <div class="big">${s.scores[t]}</div><div class="det">de ${eng.target} pedres · ${s.cames[t]} cama${s.cames[t] === 1 ? '' : 's'} · ${s.partides[t]} partida${s.partides[t] === 1 ? '' : 's'}</div>
    <div class="row" style="margin-top:6px"><button data-a="tm" data-t="${t}" aria-label="Restar una">−1</button><button data-a="tp" data-t="${t}" aria-label="Sumar una">+1</button></div></div>`).join('');
  const lv = TRUC_LEVELS[r.level];
  const next = TRUC_LEVELS[r.level + 1];
  const bazas = r.bazas.map(b => `<span>Baza ${b.number}: <b>${b.parda ? 'parda' : esc(cfg.names[b.winnerPlayer])}</b></span>`).join('');
  const info = `<div class="info"><span>Mano: <b>${esc(cfg.names[s.mano])}</b></span><span>Ronda vale: <b>${lv.v === 'fora' ? 'el joc' : lv.v}</b>${r.level ? ` (${lv.name})` : ''}</span>${bazas}
    ${r.envit ? `<span>Envit: +${r.envit.pts} ${esc(teamName(r.envit.team))}</span>` : ''}</div>`;
  const mesa = (tr.order || []).map((c, i) => fig(c, r.done ? '' : cfg.names[(r.leader + i) % cfg.n])).join('') || '<span class="muted">Mesa vacía</span>';
  const ev = tr.envitSeen != null ? `<p class="muted" style="margin:8px 0 0">Envit de las cartas que veo: <b>${tr.envitSeen}</b></p>` : '';
  const done = r.done ? `<div class="prompt"><p>Ronda para ${esc(teamName(r.winner))}${r.ended === 'no vol' ? ' (no volgueren)' : ''}</p><button class="pri" data-a="ronda">Siguiente ronda</button></div>` : '';
  const bets = r.done ? '' : [0, 1].map(t => `<div class="trow"><b>${esc(teamName(t))}</b>
      ${next ? `<button class="gold" data-a="raise" data-t="${t}">¡${next.name}!</button>` : '<span></span>'}
      <button data-a="refuse" data-t="${t}" ${r.level ? '' : 'disabled'}>No vull</button></div>`).join('');
  const envit = r.envit ? '' : envitPick
    ? `<div class="prompt"><p>¿Quién gana el ${envitPick === 'novol' ? 'envit (no volgut)' : envitPick}?</p><div class="row">${[0, 1].map(t => `<button class="pri" data-a="envitWin" data-t="${t}">${esc(teamName(t))}</button>`).join('')}<button data-a="envitCancel">Cancelar</button></div></div>`
    : `<div class="row" style="margin-top:10px"><span class="muted">Envit:</span><button data-a="envit" data-k="envit">Envit (2)</button><button data-a="envit" data-k="torne">Torne (4)</button><button data-a="envit" data-k="falta">Falta</button><button data-a="envit" data-k="novol">No vull (1)</button></div>`;
  return `<div class="panel"><div class="score">${teams}</div>${info}${done}</div>
    <div class="panel"><h2>En la mesa</h2><div class="mesa">${mesa}</div>${ev}</div>
    <div class="panel"><h2>Apuestas</h2>${bets}${envit}
    <div class="actions"><button data-a="undo">Deshacer</button><button data-a="bazaMano">Apuntar baza a mano</button><button data-a="replay">Repetición</button><button data-a="ronda">Nueva ronda</button></div></div>`;
}

function boardLibre() {
  const tr = tracker;
  const mesa = (tr.order || []).map(c => fig(c, `${tr.value(c)}`)).join('') || '<span class="muted">Enfoca las cartas</span>';
  const rows = names().map((n, i) => `<div class="prow"><div><b>${esc(n)}</b><div class="big">${tr.scores[i]}</div></div>
    <div class="btns"><button data-a="lp" data-i="${i}" data-v="-1">−1</button><button data-a="lp" data-i="${i}" data-v="1">+1</button><button data-a="lp" data-i="${i}" data-v="5">+5</button>
    <button class="pri" data-a="take" data-i="${i}" ${tr.order.length ? '' : 'disabled'}>Se lleva la mesa (+${tr.sum || 0})</button></div></div>`).join('');
  return `<div class="panel"><h2>En la mesa · suman ${tr.sum || 0}</h2><div class="mesa">${mesa}</div>
    <p class="muted" style="margin:8px 0 0">Valores: ${esc(VALUE_TABLES[tr.table].name)}</p></div>
    <div class="panel"><h2>Marcador</h2><div class="plist">${rows}</div>
    <div class="actions"><button data-a="undo">Deshacer</button><button data-a="reset">Poner a cero</button><button data-a="terminar">Terminar partida</button></div></div>`;
}

$('#board').addEventListener('click', e => {
  const b = e.target.closest('button[data-a]'); if (!b) return;
  const a = b.dataset.a, t = +b.dataset.t;
  const tr = tracker;
  switch (a) {
    case 'undo': tr.undo(); break;
    case 'canteSi': tr.confirmCante(); break;
    case 'canteNo': tr.rejectCante(); break;
    case 'nueva': confirmSheet('¿Empezar una mano nueva?', () => tr.newHand(), !eng.s.history.length || eng.s.finished); break;
    case 'muestra': pickCards(1, eng.s.trumpCard ? 'Elige la muestra correcta' : 'Elige la muestra', c => tr.applyMuestra(c[0])); break;
    case 'bazaMano': pickCards(cfg.n, `Toca las ${cfg.n} cartas en orden de juego (empieza ${cfg.names[cfg.game === 'truc' ? eng.s.ronda.leader : eng.s.leader]})`,
      c => cfg.game === 'truc' ? tr.registerBaza(c) : tr.registerTrick(c)); break;
    case 'canteMano': suitSheet(s => tr.manualCante(s)); break;
    case 'raise': tr.act(() => eng.raise(t), lv => `${teamName(t)}: ¡${lv.name}!`); break;
    case 'refuse': tr.act(() => eng.refuse(t), () => `${teamName(t)}: no vull`); break;
    case 'envit': envitPick = b.dataset.k; break;
    case 'envitCancel': envitPick = null; break;
    case 'envitWin': { const k = envitPick; envitPick = null; tr.act(() => eng.envit(k, t), p => `Envit para ${teamName(t)}: ${p} pedra${p === 1 ? '' : 's'}`); break; }
    case 'tp': tr.act(() => eng.manualPoints(t, 1)); break;
    case 'tm': tr.act(() => eng.manualPoints(t, -1)); break;
    case 'ronda': tr.newRonda(); break;
    case 'lp': tr.add(+b.dataset.i, +b.dataset.v); break;
    case 'take': tr.takeTable(+b.dataset.i); if (manualMode) { manualSel = []; tr.order = []; tr.sum = 0; renderManual(); } break;
    case 'replay': openReplay(); break;
    case 'terminar': confirmSheet('¿Terminar la partida y apuntar al ganador?', () => tracker.finish()); break;
    case 'reset': confirmSheet('¿Poner el marcador a cero?', () => { tr.add(0, 0); tr.scores = tr.scores.map(() => 0); }); break;
  }
  render();
});

// ------------------------------------------------------------------ hojas (selector de cartas, confirmaciones, ajustes)
function openSheet(html) { $('#sheetBox').innerHTML = html; $('#sheet').classList.remove('hide'); }
function closeSheet() { $('#sheet').classList.add('hide'); $('#sheetBox').innerHTML = ''; }
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });

function confirmSheet(text, fn, skip) {
  if (skip) { fn(); render(); return; }
  openSheet(`<h2>${esc(text)}</h2><div class="row"><button class="pri" id="cfYes">Sí</button><button id="cfNo">Cancelar</button></div>`);
  $('#cfYes').onclick = () => { closeSheet(); fn(); render(); };
  $('#cfNo').onclick = closeSheet;
}
function pickCards(n, title, done) {
  const sel = [];
  const paint = () => {
    $('#pickGrid').querySelectorAll('button').forEach(b => {
      const i = sel.indexOf(b.dataset.c);
      b.classList.toggle('sel', i >= 0); if (i >= 0) b.dataset.n = i + 1; else delete b.dataset.n;
    });
    $('#pickOk').disabled = sel.length !== n;
  };
  openSheet(`<h2>${esc(title)}</h2><div class="grid40" id="pickGrid">${LABELS.map(l => `<button data-c="${l}" aria-label="${esc(cardName(l))}">${img(l)}</button>`).join('')}</div>
    <div class="row" style="margin-top:12px"><button class="pri" id="pickOk" disabled>Apuntar</button><button id="pickNo">Cancelar</button></div>`);
  $('#pickGrid').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const c = b.dataset.c, i = sel.indexOf(c);
    if (i >= 0) sel.splice(i, 1); else if (sel.length < n) sel.push(c);
    paint();
  };
  $('#pickOk').onclick = () => { closeSheet(); done(sel); render(); };
  $('#pickNo').onclick = closeSheet;
}
function suitSheet(done) {
  openSheet(`<h2>¿En qué palo es el cante?</h2><div class="row">${SUITS.map(s => `<button data-s="${s}">${SUIT_NAME[s]}</button>`).join('')}<button id="sNo">Cancelar</button></div>`);
  $('#sheetBox').onclick = e => { const b = e.target.closest('[data-s]'); if (b) { closeSheet(); done(b.dataset.s); render(); } };
  $('#sNo').onclick = closeSheet;
}
function openSettings() {
  openSheet(`<h2>Ajustes</h2>
    <div class="field"><label for="sConf">Seguridad mínima para aceptar una carta: <b id="sConfV">${Math.round(cfg.conf * 100)}%</b></label>
      <input type="range" id="sConf" min="0.25" max="0.8" step="0.05" value="${cfg.conf}"></div>
    <div class="field"><label><input type="checkbox" id="sVoice" ${cfg.voice ? 'checked' : ''}> Que hable</label></div>
    <div class="field"><label><input type="checkbox" id="sSound" ${cfg.sound ? 'checked' : ''}> Sonidos arcade</label></div>
    ${cfg.game === 'guinote' ? `<div class="field"><label><input type="checkbox" id="sAuto" ${cfg.autoCantes ? 'checked' : ''}> Cantes automáticos (sin preguntar)</label></div>` : ''}
    <div class="field"><label for="sEnh">Corrección de luz (histograma + gamma)</label><select id="sEnh">
      ${[['off', 'No (la red ya aguanta bien la poca luz)'], ['auto', 'Automática: sólo con poca luz o poco contraste'], ['on', 'Siempre']].map(([k, t]) => `<option value="${k}" ${cfg.enhance === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    <div class="row" style="margin-top:12px"><button data-x="records">Récords e historial</button></div>
    ${cfg.game === 'libre' ? `<div class="field"><label for="sVal">Valor de las cartas</label><select id="sVal">${Object.entries(VALUE_TABLES).map(([k, v]) => `<option value="${k}" ${k === tracker.table ? 'selected' : ''}>${v.name}</option>`).join('')}</select></div>` : ''}
    <p class="muted" style="font-size:14px">Consejo: móvil fijo encima de la mesa, mirando hacia abajo, con buena luz. Cada baza se apunta cuando sus cartas llevan un segundo quietas.</p>
    <div class="row"><button class="pri" id="sOk">Listo</button></div>`);
  $('#sConf').oninput = e => { cfg.conf = +e.target.value; $('#sConfV').textContent = Math.round(cfg.conf * 100) + '%'; store.set(cfg); };
  $('#sVoice').onchange = e => { cfg.voice = e.target.checked; store.set(cfg); };
  $('#sSound').onchange = e => { cfg.sound = sound.on = e.target.checked; store.set(cfg); };
  if ($('#sAuto')) $('#sAuto').onchange = e => { cfg.autoCantes = tracker.autoCantes = e.target.checked; store.set(cfg); };
  $('#sEnh').onchange = e => { cfg.enhance = e.target.value; store.set(cfg); };
  $('[data-x=records]').onclick = () => { closeSheet(); openRecords(); };
  if ($('#sVal')) $('#sVal').onchange = e => { cfg.valTable = tracker.table = e.target.value; store.set(cfg); render(); };
  $('#sOk').onclick = closeSheet;
}


// ================================================================== EXTRAS
// ------------------------------------------------------------------ repetición de la última baza
const replayBuf = []; let lastReplay = null, lastGrab = 0;
const grabCanvas = document.createElement('canvas');
function grabReplayFrame() {
  const now = performance.now(); if (now - lastGrab < 450) return; lastGrab = now;
  const src = stillImage || video, vw = stillImage ? stillImage.naturalWidth : video.videoWidth, vh = stillImage ? stillImage.naturalHeight : video.videoHeight;
  if (!vw) return;
  grabCanvas.width = 240; grabCanvas.height = Math.round(240 * vh / vw);
  const g = grabCanvas.getContext('2d'); g.drawImage(src, 0, 0, grabCanvas.width, grabCanvas.height);
  g.lineWidth = 2;
  for (const tr of lastStable) {
    const [x1, y1, x2, y2] = tr.box; g.strokeStyle = (tracker.order || []).includes(tr.card) ? '#35e07a' : '#ffffff';
    g.strokeRect(x1 * grabCanvas.width, y1 * grabCanvas.height, (x2 - x1) * grabCanvas.width, (y2 - y1) * grabCanvas.height);
  }
  replayBuf.push(grabCanvas.toDataURL('image/jpeg', 0.6)); if (replayBuf.length > 8) replayBuf.shift();
}
function makeReplay(r) {
  const plays = r.plays.map(p => ({ name: cfg.names[p.player], card: p.card }));
  const win = r.winner != null ? (r.winnerPlayer ?? r.winner) : r.winnerPlayer;
  lastReplay = {
    number: r.number, plays, frames: manualMode ? [] : replayBuf.slice(-6),
    winner: r.parda ? null : cfg.names[r.winnerPlayer ?? r.winner], card: r.card || null,
    points: r.points != null ? r.points + (r.bonus || 0) : null,
  };
  host?.send({ t: 'replay', replay: lastReplay });
}
let replayTimer = null;
function openReplay() {
  const r = lastReplay;
  if (!r) { toast('Todavía no hay ninguna baza para repetir'); return; }
  openSheet(`<h2><span class="blink" style="color:var(--red)">●</span> REPLAY · BAZA ${r.number}</h2>
    ${r.frames.length ? `<div class="replay"><img id="rpImg" src="${r.frames[0]}" alt="Repetición"><span class="rptag">REPLAY</span></div>` : ''}
    <div class="mesa" style="margin-top:12px">${r.plays.map((p, i) => `<figure class="${p.name === r.winner && (!r.card || p.card === r.card) ? 'win' : ''}">${img(p.card)}<figcaption>${i + 1}. ${esc(p.name)}</figcaption></figure>`).join('')}</div>
    <p style="font-size:22px;color:var(--yel)">${r.winner ? `Gana ${esc(r.winner)}${r.card ? ` con ${esc(cardName(r.card))}` : ''}${r.points != null ? ` · +${r.points}` : ''}` : 'Baza parda'}</p>
    <div class="row"><button class="pri" id="rpOk">Cerrar</button></div>`);
  let i = 0; clearInterval(replayTimer);
  if (r.frames.length > 1) replayTimer = setInterval(() => { const el = $('#rpImg'); if (!el) return clearInterval(replayTimer); i = (i + 1) % r.frames.length; el.src = r.frames[i]; }, 450);
  $('#rpOk').onclick = () => { clearInterval(replayTimer); closeSheet(); };
}
$('#board').addEventListener('click', e => { if (viewing && e.target.closest('[data-a=replay]')) openReplay(); });

// ------------------------------------------------------------------ GAME OVER
function showGameOver(title, score, text) {
  const el = $('#gameover');
  el.innerHTML = `<div class="go-box"><div class="go-title">GAME OVER</div>
    <div class="go-win">${title ? `WINNER<br><b>${esc(title)}</b>` : 'EMPATE'}</div>
    ${score ? `<div class="go-score">${esc(score)}</div>` : ''}<p>${esc(text)}</p>
    <div class="row" style="justify-content:center"><button class="pri" id="goOk">Continuar</button><button id="goRec">Récords</button></div>
    <div class="blink go-coin">INSERT COIN TO CONTINUE</div></div>`;
  el.classList.remove('hide');
  setTimeout(() => sfx('over'), 1300);
  $('#goOk').onclick = () => el.classList.add('hide');
  $('#goRec').onclick = () => { el.classList.add('hide'); openRecords(); };
}

// ------------------------------------------------------------------ historial y ranking
function openRecords(tab = 'rank') {
  const list = loadHistory(), rk = ranking();
  const fmt = ts => { const d = new Date(ts); return `${d.getDate()}/${d.getMonth() + 1} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const rankHtml = rk.length ? `<ol class="rank">${rk.map((p, i) => `<li><span class="pos">${i + 1}</span><b>${esc(p.name)}</b><span>${p.wins} victoria${p.wins === 1 ? '' : 's'} · ${p.played} jugada${p.played === 1 ? '' : 's'}</span></li>`).join('')}</ol>`
    : '<p class="muted">Todavía no hay récords. ¡A jugar!</p>';
  const histHtml = list.length ? `<ul class="log">${list.slice(0, 60).map(r => `<li><time>${fmt(r.ts)}</time><span><b style="color:var(--yel);font-weight:400">${esc(r.game)}</b> · ${esc(r.text)}${r.score ? ` <span class="muted">(${esc(r.score)})</span>` : ''}</span></li>`).join('')}</ul>`
    : '<p class="muted">Aún no hay partidas guardadas.</p>';
  openSheet(`<h2>HI SCORES</h2><div class="seg" style="margin-bottom:12px"><button data-tab="rank" aria-pressed="${tab === 'rank'}">Ranking</button><button data-tab="hist" aria-pressed="${tab === 'hist'}">Partidas</button></div>
    ${tab === 'rank' ? rankHtml : histHtml}
    <p class="muted" style="font-size:17px">Se guarda sólo en este móvil.</p>
    <div class="row"><button class="pri" id="recOk">Cerrar</button>${list.length ? '<button id="recDel">Borrar todo</button>' : ''}</div>`);
  $('#sheetBox').querySelectorAll('[data-tab]').forEach(b => b.onclick = () => openRecords(b.dataset.tab));
  $('#recOk').onclick = closeSheet;
  if ($('#recDel')) $('#recDel').onclick = () => confirmSheet('¿Borrar todo el historial y el ranking? No se puede deshacer.', () => clearAll());
}

// ------------------------------------------------------------------ público: reacciones y chat
const EMOJIS = ['👏', '🔥', '😂', '😱', '👑', '🃏', '💩', '🎉'];
const chatItems = []; const fanLast = new WeakMap();
function floatEmoji(e) {
  if (!EMOJIS.includes(e)) return;
  const el = document.createElement('span'); el.className = 'floaty'; el.textContent = e;
  el.style.left = (10 + Math.random() * 75) + '%';
  ($('#stage').classList.contains('hide') ? $('#grada') : $('#stage')).appendChild(el);
  setTimeout(() => el.remove(), 2600);
}
function addChat(name, text) {
  name = String(name || 'Anónimo').slice(0, 20); text = String(text || '').slice(0, 120);
  if (!text.trim()) return;
  chatItems.unshift({ name, text }); if (chatItems.length > 40) chatItems.pop();
  renderGrada();
}
function onFanData(conn, m) {
  if (!m || typeof m !== 'object') return;
  const now = Date.now(); if (now - (fanLast.get(conn) || 0) < 600) return; fanLast.set(conn, now);
  const name = String(m.name || 'Anónimo').slice(0, 20);
  if (m.t === 'react' && EMOJIS.includes(m.e)) { floatEmoji(m.e); sfx('react'); host.send({ t: 'react', e: m.e }); }
  else if (m.t === 'chat' && typeof m.text === 'string' && m.text.trim()) { const text = m.text.slice(0, 120); addChat(name, text); host.send({ t: 'chat', name, text }); }
}
function renderGrada() {
  const el = $('#grada'); if (!el) return;
  if (!viewing && !host) { el.classList.add('hide'); return; }
  el.classList.remove('hide');
  $('#gradaList').innerHTML = chatItems.map(c => `<li><b>${esc(c.name)}:</b> ${esc(c.text)}</li>`).join('') || '<li class="muted">Aquí salen los mensajes del público.</li>';
}
function renderFan() {
  const el = $('#fan'); el.classList.remove('hide');
  el.innerHTML = `<div class="emobar">${EMOJIS.map(e => `<button data-e="${e}" aria-label="Reaccionar ${e}">${e}</button>`).join('')}</div>
    <form id="chatForm" class="row" style="margin-top:8px"><input type="text" id="chatTxt" maxlength="120" placeholder="Escribe algo a la mesa…" style="flex:1;width:auto" aria-label="Mensaje">
    <button class="gold" type="submit">Enviar</button></form>
    <div class="row" style="margin-top:6px"><button id="fanReplay">Ver repetición</button></div>`;
  el.querySelector('.emobar').onclick = e => { const b = e.target.closest('[data-e]'); if (!b || !viewer?.send) return; viewer.send({ t: 'react', e: b.dataset.e, name: cfg.viewerName }); };
  $('#chatForm').onsubmit = e => { e.preventDefault(); const t = $('#chatTxt').value.trim(); if (!t || !viewer?.send) return; viewer.send({ t: 'chat', text: t, name: cfg.viewerName || 'Anónimo' }); $('#chatTxt').value = ''; };
  $('#fanReplay').onclick = openReplay;
}
$('#joinName').value = cfg.viewerName || '';
$('#joinName').addEventListener('input', e => { cfg.viewerName = e.target.value.trim().slice(0, 20); store.set(cfg); });

// ------------------------------------------------------------------ modo sin cámara
let manualMode = false, manualSel = [];
function renderManual() {
  const el = $('#manual-panel'); el.classList.remove('hide');
  const played = new Set(eng?.s?.played || eng?.s?.ronda?.played || []);
  const muestra = eng?.s?.trumpCard;
  let title, need;
  if (cfg.game === 'libre') { title = 'Toca las cartas de la mesa y luego «Se lleva la mesa»'; need = 40; }
  else if (cfg.game !== 'truc' && eng.phase === 'preparacion') { title = 'Toca la muestra'; need = 1; }
  else if (cfg.game !== 'truc' && eng.s.finished) { title = 'Mano terminada: pulsa «Nueva mano»'; need = 0; }
  else if (cfg.game === 'truc' && eng.ronda.done) { title = 'Ronda decidida: pulsa «Siguiente ronda»'; need = 0; }
  else { const lead = cfg.game === 'truc' ? eng.ronda.leader : eng.s.leader; title = `Toca las ${cfg.n} cartas de la baza en orden (sale ${cfg.names[lead]})`; need = cfg.n; }
  el.innerHTML = `<h2>Mesa sin cámara</h2><p class="muted" style="margin:-4px 0 10px">${esc(title)}</p>
    <div class="grid40" id="manGrid">${LABELS.map(l => { const i = manualSel.indexOf(l); return `<button data-c="${l}" class="${i >= 0 ? 'sel' : ''} ${played.has(l) || l === muestra ? 'used' : ''}" ${i >= 0 ? `data-n="${i + 1}"` : ''} aria-label="${esc(cardName(l))}">${img(l)}</button>`; }).join('')}</div>
    <div class="row" style="margin-top:10px"><button id="manClear">Borrar selección</button></div>`;
  $('#manGrid').onclick = e => {
    const b = e.target.closest('[data-c]'); if (!b || !need) return;
    const c = b.dataset.c, i = manualSel.indexOf(c);
    if (i >= 0) manualSel.splice(i, 1); else if (manualSel.length < need) manualSel.push(c);
    sfx('react');
    if (cfg.game === 'libre') { tracker.order = [...manualSel]; tracker.sum = manualSel.reduce((a, x) => a + tracker.value(x), 0); }
    else if (need === 1 && manualSel.length === 1) { tracker.applyMuestra(manualSel[0]); manualSel = []; }
    else if (manualSel.length === need) {
      const ok = cfg.game === 'truc' ? tracker.registerBaza(manualSel) : tracker.registerTrick(manualSel);
      if (ok) manualSel = [];
    }
    if (cfg.game !== 'libre' && manualSel.length) tracker.order = [...manualSel];
    else if (cfg.game !== 'libre') tracker.order = [];
    renderManual(); render();
  };
  $('#manClear').onclick = () => { manualSel = []; if (tracker) { tracker.order = []; if (cfg.game === 'libre') tracker.sum = 0; } renderManual(); render(); };
}
const _render = render;
render = function () { _render(); if (manualMode) { if (cfg.game === 'libre' && !manualSel.length) tracker.sum = 0; const key = JSON.stringify([eng?.s?.played?.length, eng?.s?.ronda?.played?.length, eng?.phase, eng?.ronda?.done, eng?.s?.finished]); if (key !== renderManual.k) { renderManual.k = key; renderManual(); } } };


// ------------------------------------------------------------------ modo laboratorio (temario de visión)
let labOn = false, labTimer = null;
const labSrc = document.createElement('canvas');
$('#btnLab').addEventListener('click', () => {
  labOn = !labOn; $('#lab').classList.toggle('hide', !labOn); $('#btnLab').textContent = labOn ? 'Lab ✓' : 'Lab';
  clearInterval(labTimer);
  if (labOn) { buildLab(); runLab(); labTimer = setInterval(runLab, 1600); $('#lab').scrollIntoView({ behavior: 'smooth' }); }
});
const LAB_TILES = [
  ['orig', '1 · Imagen de entrada', 'T1: Imagen → Pre-proceso → Binarización → Segmentación → Análisis'],
  ['gray', '2 · Escala de grises', 'gris = 0,299·R + 0,587·G + 0,114·B'],
  ['hist', '3 · Histograma', 'percentil p = 2 % desde cada extremo (más robusto que mín/máx)'],
  ['enh', '4 · Normalización + gamma', 'y = ((x − lo)/(hi − lo))^γ ; γ = log 0,5 / log(media)'],
  ['sob', '5 · Sobel (paso alto)', 'Gx = [−1 0 1; −2 0 2; −1 0 1] · |G| = √(Gx² + Gy²)'],
  ['can', '6 · Canny', 'Gauss σ = 1,4 → Sobel → no máximos → histéresis'],
  ['bin', '7 · Binarización (Otsu)', 'blancura = mín(R,G,B) · umbral de Otsu · apertura + cierre'],
  ['seg', '8 · Segmentación', 'componentes conexas (vecindad 4) · filtro por área y rectangularidad'],
  ['warp', '9 · Perspectiva: cartas enderezadas', 'homografía de 4 esquinas → 90×140 px, interpolación bilineal'],
];
function buildLab() {
  $('#lab').innerHTML = `<h2>Modo laboratorio</h2><p class="muted" style="margin:-4px 0 10px">El temario de Tratamiento de Imagen aplicado en directo a lo que ve la cámara. Se actualiza cada segundo y medio.</p>
    <div class="lab">${LAB_TILES.map(([id, t, f]) => `<figure>${id === 'warp' ? '<div class="crops" id="lab-warp"></div>' : `<canvas id="lab-${id}"></canvas>`}<figcaption><b>${t}</b><code>${f}</code><span id="lab-${id}-v" class="muted"></span></figcaption></figure>`).join('')}
    <figure><figcaption><b>10 · Comparación con la red YOLO</b><span id="lab-yolo" class="muted"></span></figcaption></figure></div>`;
}
function put(id, imgData) { const c = $('#lab-' + id); if (!c) return; c.width = imgData.width; c.height = imgData.height; c.getContext('2d').putImageData(imgData, 0, 0); return c; }
function runLab() {
  if (!labOn || !$('#lab-orig')) return;
  const src = stillImage || video, vw = stillImage ? stillImage.naturalWidth : video.videoWidth, vh = stillImage ? stillImage.naturalHeight : video.videoHeight;
  if (!vw) return;
  const W = 320, H = Math.round(W * vh / vw);
  labSrc.width = W; labSrc.height = H;
  const sx = labSrc.getContext('2d', { willReadFrequently: true }); sx.drawImage(src, 0, 0, W, H);
  const im = sx.getImageData(0, 0, W, H);
  const t0 = performance.now();
  const g = V.toGray(im), hist = V.histogram(g), { lo, hi } = V.percentiles(hist, 0.02), mean = V.meanOf(g);
  const en = V.autoEnhance(im);
  const sob = V.sobel(V.gaussian(g, W, H, 1), W, H);
  const can = V.canny(V.toGray(en.out), W, H);
  const seg = V.segment(im);
  const warps = seg.cards.slice(0, 10).map(r => V.warpCard(im, r));
  const ms = Math.round(performance.now() - t0);
  // 1 original con los cuadriláteros encontrados
  const oc = put('orig', im), og = oc.getContext('2d'); og.lineWidth = 2; og.strokeStyle = '#ffd23f';
  for (const w of warps) { og.beginPath(); w.quad.forEach(([x, y], i) => i ? og.lineTo(x, y) : og.moveTo(x, y)); og.closePath(); og.stroke(); }
  $('#lab-orig-v').textContent = ` ${W}×${H} px · 3 canales · todo el proceso: ${ms} ms`;
  put('gray', V.grayToImage(g, W, H)); $('#lab-gray-v').textContent = ` media = ${mean.toFixed(0)}`;
  // histograma
  const hc = $('#lab-hist'); hc.width = 256; hc.height = 120; const hg = hc.getContext('2d');
  hg.fillStyle = '#08020f'; hg.fillRect(0, 0, 256, 120);
  let mx = 1; for (const v of hist) mx = Math.max(mx, v);
  hg.fillStyle = '#c38bff'; for (let i = 0; i < 256; i++) { const hh = 110 * hist[i] / mx; hg.fillRect(i, 120 - hh, 1, hh); }
  hg.fillStyle = '#ffd23f'; hg.fillRect(lo, 0, 2, 120); hg.fillRect(hi, 0, 2, 120);
  hg.fillStyle = '#29e7ff'; hg.fillRect(mean, 0, 1, 120);
  $('#lab-hist-v').textContent = ` lo = ${lo} · hi = ${hi} · ${W * H} píxeles (suma del histograma)`;
  put('enh', en.out); $('#lab-enh-v').textContent = ` γ = ${en.gamma.toFixed(2)} ${en.gamma < 1 ? '(aclara sombras)' : en.gamma > 1 ? '(oscurece claros)' : ''} · en la detección: ${cfg.enhance === 'auto' ? (lightStats?.applied ? 'aplicada ahora' : 'no hace falta ahora') : cfg.enhance === 'on' ? 'siempre' : 'desactivada'}`;
  put('sob', V.grayToImage(sob.mag, W, H, 255 / (sob.max || 1) * 2.5));
  put('can', V.grayToImage(can.edges, W, H)); $('#lab-can-v').textContent = ` umbral alto ${can.high.toFixed(0)} · bajo ${can.low.toFixed(0)}`;
  const bin = new Float32Array(W * H); for (let i = 0; i < bin.length; i++) bin[i] = seg.mask[i] * 255;
  put('bin', V.grayToImage(bin, W, H)); $('#lab-bin-v').textContent = ` umbral de Otsu = ${seg.th}`;
  const sc = put('seg', V.labelsToImage(seg, W, H)), sg = sc.getContext('2d'); sg.strokeStyle = '#fff'; sg.lineWidth = 1;
  for (const r of seg.cards) sg.strokeRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
  $('#lab-seg-v').textContent = ` ${seg.regions.length} regiones · ${seg.cards.length} con forma de carta`;
  const wc = $('#lab-warp'); wc.innerHTML = '';
  for (const w of warps) { const c = document.createElement('canvas'); c.width = 90; c.height = 140; c.getContext('2d').putImageData(w.img, 0, 0); wc.appendChild(c); }
  if (!warps.length) wc.innerHTML = '<span class="muted">No he encontrado cartas sueltas sobre un fondo liso.</span>';
  $('#lab-yolo').textContent = ` La segmentación clásica encuentra ${seg.cards.length} objeto${seg.cards.length === 1 ? '' : 's'}; la red YOLO reconoce ${lastStable.length} carta${lastStable.length === 1 ? '' : 's'}${lastStable.length ? ': ' + lastStable.map(t => cardName(t.card)).join(', ') : ''}. Lo clásico sabe dónde hay carta; la red además sabe cuál es (y aguanta cartas solapadas).`;
}

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
window.__arbitro = { get tracker() { return tracker; }, get eng() { return eng; } };
