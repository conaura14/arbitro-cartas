// Estabilizador temporal + "árbitros" que traducen lo que se ve en la mesa en jugadas.
// Portado de main_detector.py (TemporalStabilizer y GameTracker).
import { suitOf, rankOf, lbl, cardName, SUIT_NAME } from './cards.js';
import { RuleError } from './trick-engine.js';
import { envitOf } from './truc-engine.js';

export class Stabilizer {
  constructor() { this.tracks = new Map(); this.configure(5, 3, 5); }
  configure(window, onHits, offMisses) { Object.assign(this, { window, onHits, offMisses }); }
  update(dets, t) {
    const seen = new Map();
    for (const d of dets) if (!seen.has(d.label) || d.score > seen.get(d.label).score) seen.set(d.label, d);
    for (const [l, d] of seen) {
      const tr = this.tracks.get(l);
      if (!tr) this.tracks.set(l, { card: l, box: d.box, score: d.score, hist: [], misses: 0, stable: false, since: null });
      else { tr.box = tr.box.map((a, i) => 0.5 * a + 0.5 * d.box[i]); tr.score = d.score; }
    }
    for (const [l, tr] of this.tracks) {
      const hit = seen.has(l);
      tr.hist.push(hit); if (tr.hist.length > this.window) tr.hist.shift();
      tr.misses = hit ? 0 : tr.misses + 1;
      const hits = tr.hist.filter(Boolean).length;
      if (!tr.stable && hits >= this.onHits) { tr.stable = true; tr.since = t; }
      else if (tr.stable && tr.misses >= this.offMisses) { tr.stable = false; tr.since = null; }
      if (!tr.stable && tr.misses >= this.window) this.tracks.delete(l);
    }
    return [...this.tracks.values()].filter(tr => tr.stable);
  }
  reset() { this.tracks.clear(); }
}

const since = (tr, d) => (tr.since == null ? d : tr.since);

class BaseTracker {
  constructor(names, emit) {
    this.names = names; this.emit = emit; this.t = 0;
    this.frozen = new Set(); this.visible = new Set(); this.order = [];
    this.hint = '';
    this.cfg = { muestraHold: 1.5, settle: 1.0, canteTogether: 0.8 };
  }
  name(p) { return p == null ? '?' : this.names[p]; }
  freezeVisible() { for (const c of this.visible) this.frozen.add(c); }
  _visible(stable, t) {
    this.t = t;
    this.visible = new Set(stable.map(s => s.card));
    for (const c of [...this.frozen]) if (!this.visible.has(c)) this.frozen.delete(c);
  }
}

// ------------------------------------------------------------------ guiñote / brisca
export class TrickTracker extends BaseTracker {
  constructor(engine, names, emit) {
    super(names, emit);
    this.eng = engine;
    this.shown = new Set(); this.notCante = new Set();
    this.pendingCante = null; this.pendingPair = [];
    this.errorKey = null; this.warnedExtra = false;
    this.muestraActive = false; this.relearn = false;
    this.autoCantes = true; this.prevPhase = null;
  }
  teamNames(t) { return this.names.filter((_, i) => i % 2 === t); }
  teamLabel(t) {
    if (this.eng.n === 2) return this.names[t];
    return `${this.names[t]} y ${this.names[t + 2]}`;
  }

  update(stable, t) {
    this._visible(stable, t);
    const e = this.eng, s = e.s;
    for (const c of [...this.shown]) if (!this.visible.has(c)) this.shown.delete(c);
    for (const c of [...this.notCante]) if (!this.visible.has(c)) this.notCante.delete(c);
    this.order = [];
    this._phaseWatch();
    if (s.finished) { this.hint = 'Mano terminada. Pulsa «Nueva mano» para seguir.'; return; }

    // Corregir muestra
    if (this.relearn) {
      const c = stable.filter(tr => !this.frozen.has(tr.card) && !s.played.includes(tr.card));
      this.hint = 'Deja sola en la mesa la carta de la muestra…';
      if (c.length === 1 && t - since(c[0], t) >= this.cfg.muestraHold) this.applyMuestra(c[0].card);
      return;
    }
    // 1) Muestra
    if (e.phase === 'preparacion') {
      const c = stable.filter(tr => !this.frozen.has(tr.card));
      this.hint = 'Pon la muestra sola delante de la cámara.';
      if (c.length === 1 && t - since(c[0], t) >= this.cfg.muestraHold) {
        e.setTrump(c[0].card);
        this.muestraActive = true;
        this.emit('muestra', `Triunfo: ${SUIT_NAME[suitOf(c[0].card)].toLowerCase()}. Pinta en ${SUIT_NAME[suitOf(c[0].card)].toLowerCase()}`, { card: c[0].card });
      }
      return;
    }
    let muestra = s.trumpCard;
    if (this.muestraActive && s.stock === 0 && !this.visible.has(muestra)) this.muestraActive = false;

    // 2) Cambio del 7 (o del 2 en la brisca)
    if (this.muestraActive && s.stock > 0 && muestra && e.windowOpen) {
      const seven = lbl(e.v.swapRank, suitOf(muestra));
      if (!this.visible.has(muestra) && this.visible.has(seven) && seven !== muestra &&
          !s.played.includes(seven) && !this.frozen.has(seven)) {
        const w = s.lastWinner;
        try {
          e.swapSeven(w);
          this.emit('siete', `${this.name(w)} cambia el ${e.v.swapRank === 7 ? 'siete' : 'dos'} por la muestra`, { player: w, card: muestra });
        } catch (err) { this.frozen.add(seven); this.emit('error', `Cambio no válido: ${err.message}`); }
        muestra = s.trumpCard;
      }
    }

    const ignore = new Set([...this.frozen, ...this.shown, ...s.played]);
    if (this.muestraActive && muestra) ignore.add(muestra);
    const fresh = stable.filter(tr => !ignore.has(tr.card)).sort((a, b) => since(a, 0) - since(b, 0));
    this.order = fresh.map(tr => tr.card);

    // 3) Cantes
    if (this._cante(fresh)) return;

    // 4) Bazas
    const n = e.n;
    this.hint = fresh.length ? `Baza en curso: ${fresh.length} de ${n} cartas` : `Sale ${this.name(e.nextPlayer)}`;
    if (fresh.length > n) {
      this.hint = `Hay ${fresh.length} cartas nuevas y la baza es de ${n}: retira las que sobran`;
      if (!this.warnedExtra) { this.warnedExtra = true; this.emit('aviso', this.hint); }
      return;
    }
    this.warnedExtra = false;
    if (fresh.length === n && t - since(fresh[n - 1], t) >= this.cfg.settle) {
      const cards = fresh.map(tr => tr.card);
      const key = [...cards].sort().join();
      if (key === this.errorKey) return;
      this.registerTrick(cards, key);
    }
  }

  _phaseWatch() {
    const ph = this.eng.phase;
    if (ph === 'arrastre' && this.prevPhase === 'monte')
      this.emit('aviso', `¡Arrastre! Se acabó el monte: hay que asistir y montar. Triunfo ${SUIT_NAME[this.eng.s.trumpSuit].toLowerCase()}`, { sfx: 'triunfo' });
    this.prevPhase = ph;
  }
  registerTrick(cards, key = null) {
    const e = this.eng;
    try {
      const r = e.registerTrick(cards);
      this._phaseWatch();
      this.errorKey = null;
      const tot = r.points + r.bonus;
      let txt = `Baza para ${this.name(r.winner)}, ${tot} tanto${tot === 1 ? '' : 's'}`;
      if (r.bonus) txt += ', con las diez de últimas';
      this.emit('baza', txt, r);
      if (e.s.finished) this._announceEnd();
      return true;
    } catch (err) {
      if (!(err instanceof RuleError)) throw err;
      this.errorKey = key;
      this.emit('error', `Baza no válida: ${err.message}`);
      return false;
    }
  }

  _cante(fresh) {
    const e = this.eng;
    if (!e.v.cantes) return false;
    const freshSet = new Set(fresh.map(f => f.card));
    if (this.pendingCante) {
      if (!this.pendingPair.every(c => freshSet.has(c))) { this.pendingCante = null; this.pendingPair = []; return false; }
      this.hint = '¿Es un cante? Confírmalo abajo.';
      return true;
    }
    if (fresh.length !== 2 || !e.windowOpen) return false;
    const [a, b] = fresh;
    const ranks = new Set([rankOf(a.card), rankOf(b.card)]);
    if (suitOf(a.card) !== suitOf(b.card) || !ranks.has(12) || !ranks.has(e.v.canteRank)) return false;
    if (this.notCante.has(a.card) && this.notCante.has(b.card)) return false;
    if (Math.abs(since(a, 0) - since(b, 0)) > this.cfg.canteTogether) return false;
    const w = e.s.lastWinner;
    if (w == null || !e.canteAllowed(w, suitOf(a.card))) return false;
    this.pendingCante = suitOf(a.card); this.pendingPair = [a.card, b.card];
    const pts = this.pendingCante === e.s.trumpSuit ? 40 : 20;
    if (this.autoCantes) { this.confirmCante(); return true; }
    this.emit('cante_pendiente', `¿Las ${pts} en ${SUIT_NAME[this.pendingCante].toLowerCase()}?`, { pts });
    return true;
  }
  confirmCante() {
    if (!this.pendingCante) return;
    const e = this.eng, w = e.s.lastWinner;
    try {
      const r = e.declareCante(w, this.pendingCante);
      this.emit('cante', `${this.name(w)} canta las ${r.points} en ${SUIT_NAME[r.suit].toLowerCase()}`, r);
      if (e.s.finished) this._announceEnd();
    } catch (err) { this.emit('error', `Cante no válido: ${err.message}`); }
    this.pendingPair.forEach(c => this.shown.add(c));
    this.pendingCante = null; this.pendingPair = [];
  }
  rejectCante() {
    if (!this.pendingCante) return;
    this.pendingPair.forEach(c => this.notCante.add(c));
    this.pendingCante = null; this.pendingPair = [];
    this.emit('aviso', 'Vale, se cuenta como baza');
  }
  manualCante(suit) {
    const e = this.eng, w = e.s.lastWinner;
    try {
      const r = e.declareCante(w, suit);
      this.emit('cante', `${this.name(w)} canta las ${r.points} en ${SUIT_NAME[r.suit].toLowerCase()}`, r);
      if (e.s.finished) this._announceEnd();
    } catch (err) { this.emit('error', err.message); }
  }
  applyMuestra(card) {
    const e = this.eng;
    try {
      if (e.phase === 'preparacion') e.setTrump(card);
      else { const before = e.s.cantes.length; const n = e.replaceTrump(card);
        if (e.s.cantes.length < before) this.emit('aviso', 'Algún cante ya no vale con el nuevo triunfo');
        this.emit('aviso', `Rehechas ${n} bazas con el nuevo triunfo`); }
      this.muestraActive = true;
      this.emit('muestra', `Pinta en ${SUIT_NAME[suitOf(card)].toLowerCase()}`, { card });
    } catch (err) { this.emit('error', `No se puede usar ${cardName(card)} como muestra: ${err.message}`); }
    this.relearn = false;
    for (const c of this.visible) if (c !== card) this.frozen.add(c);
  }
  _announceEnd() {
    const e = this.eng, w = e.handWinner(), a = e.total(0), b = e.total(1);
    if (w === null) {
      if (e.v.vueltas) this.emit('fin', `Nadie llega a ${e.v.target}: ${a} a ${b}. Se juega de vueltas`, { winner: null });
      else this.emit('fin', `Empate a ${a}`, { winner: null, record: true, score: `${a} - ${b}`, winners: [] });
    } else this.emit('fin', `Gana la mano ${this.teamLabel(w)}, ${a} a ${b}`, { winner: w, record: true, score: `${a} - ${b}`, winners: this.teamNames(w), title: this.teamLabel(w) });
  }
  newHand() {
    this.eng.newHand(); this.muestraActive = false; this.pendingCante = null; this.pendingPair = [];
    this.errorKey = null; this.freezeVisible();
    this.emit('aviso', 'Nueva mano: pon la muestra sola delante de la cámara');
  }
  undo() {
    if (this.eng.undo()) { this.freezeVisible(); this.errorKey = null; this.muestraActive = !!this.eng.s.trumpCard && this.eng.s.stock > 0; this.emit('aviso', 'Deshecho'); }
  }
}

// ------------------------------------------------------------------ truc
export class TrucTracker extends BaseTracker {
  constructor(engine, names, emit) {
    super(names, emit);
    this.eng = engine; this.errorKey = null; this.clearSince = null; this.envitSeen = null;
  }
  teamLabel(t) { return this.eng.n === 2 ? this.names[t] : `${this.names[t]} y ${this.names[t + 2]}`; }
  teamNames(t) { return this.names.filter((_, i) => i % 2 === t); }
  update(stable, t) {
    this._visible(stable, t);
    const e = this.eng, r = e.ronda, n = e.n;
    const fresh = stable.filter(tr => !this.frozen.has(tr.card) && !r.played.includes(tr.card))
      .sort((a, b) => since(a, 0) - since(b, 0));
    this.order = fresh.map(tr => tr.card);
    this.envitSeen = fresh.length >= 2 && fresh.length <= 3 ? envitOf(this.order) : null;
    if (r.done) {
      // Se pasa a la siguiente ronda cuando se recogen las cartas de la mesa.
      const onTable = r.played.some(c => this.visible.has(c)) || fresh.length > 0;
      this.hint = 'Ronda decidida. Recoged las cartas para la siguiente.';
      if (!onTable) {
        if (this.clearSince == null) this.clearSince = t;
        else if (t - this.clearSince > 1.5) { this.newRonda(); }
      } else this.clearSince = null;
      return;
    }
    this.clearSince = null;
    this.hint = fresh.length ? `Baza ${r.bazas.length + 1}: ${fresh.length} de ${n} cartas` : `Sale ${this.name(r.leader)}`;
    if (fresh.length > n) { this.hint = `Hay ${fresh.length} cartas nuevas: la baza es de ${n}`; return; }
    if (fresh.length === n && t - since(fresh[n - 1], t) >= this.cfg.settle) {
      const cards = fresh.map(tr => tr.card), key = [...cards].sort().join();
      if (key !== this.errorKey) this.registerBaza(cards, key);
    }
  }
  registerBaza(cards, key = null) {
    const e = this.eng;
    const before = [...e.s.cames], beforeP = [...e.s.partides];
    try {
      const b = e.registerBaza(cards);
      this.errorKey = null;
      if (b.parda) this.emit('baza', `Baza ${b.number}: parda`, b);
      else this.emit('baza', `Baza ${b.number} para ${this.name(b.winnerPlayer)}`, b);
      if (e.ronda.done) this._rondaEnd(before, beforeP);
      return true;
    } catch (err) {
      if (!(err instanceof RuleError)) throw err;
      this.errorKey = key; this.emit('error', `Baza no válida: ${err.message}`); return false;
    }
  }
  _rondaEnd(before, beforeP) {
    const e = this.eng, r = e.ronda;
    const pts = r.awarded === 'fora' ? 'el joc' : `${r.awarded} pedra${r.awarded === 1 ? '' : 's'}`;
    this.emit('fin', `Ronda para ${this.teamLabel(r.winner)}: ${pts}`, { winner: r.winner });
    this._camaCheck(before, beforeP);
  }
  _camaCheck(before, beforeP) {
    const s = this.eng.s;
    for (const t of [0, 1]) {
      if (s.partides[t] > beforeP[t]) this.emit('fin', `¡${this.teamLabel(t)} gana la partida!`, { winner: t, record: true, winners: this.teamNames(t), title: this.teamLabel(t), score: 'Partida: 2 cames' });
      else if (s.cames[t] > before[t]) this.emit('fin', `${this.teamLabel(t)} gana la cama`, { winner: t, record: true, winners: this.teamNames(t), title: this.teamLabel(t), score: `Cama ${s.cames[0]} - ${s.cames[1]}` });
    }
  }
  act(fn, ok) {
    const s = this.eng.s, before = [...s.cames], beforeP = [...s.partides];
    try { const res = fn(); if (ok) this.emit('apuesta', ok(res)); }
    catch (err) { this.emit('error', err.message); return; }
    if (this.eng.ronda.done && this.eng.ronda.ended === 'no vol') this._rondaEnd(before, beforeP);
    else this._camaCheck(before, beforeP);
  }
  newRonda() { this.eng.newRonda(); this.freezeVisible(); this.clearSince = null; this.emit('aviso', `Nueva ronda: es mano ${this.name(this.eng.s.mano)}`); }
  undo() { if (this.eng.undo()) { this.freezeVisible(); this.errorKey = null; this.emit('aviso', 'Deshecho'); } }
}

// ------------------------------------------------------------------ modo libre
export const VALUE_TABLES = {
  guinote: { name: 'Guiñote', pts: { 1: 11, 3: 10, 12: 4, 10: 3, 11: 2 } },
  tute: { name: 'Tute / Brisca', pts: { 1: 11, 3: 10, 12: 4, 11: 3, 10: 2 } },
  cara: { name: 'Valor de la carta', pts: { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 10: 10, 11: 11, 12: 12 } },
  siete: { name: 'Siete y media', pts: { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 10: 0.5, 11: 0.5, 12: 0.5 } },
  escoba: { name: 'Escoba (sota 8, caballo 9, rey 10)', pts: { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 10: 8, 11: 9, 12: 10 } },
};
export class FreeTracker extends BaseTracker {
  constructor(names, emit) {
    super(names, emit);
    this.scores = names.map(() => 0); this.table = 'guinote'; this.undoStack = [];
  }
  value(l) { return VALUE_TABLES[this.table].pts[rankOf(l)] || 0; }
  update(stable, t) {
    this._visible(stable, t);
    this.order = stable.filter(tr => !this.frozen.has(tr.card)).sort((a, b) => since(a, 0) - since(b, 0)).map(tr => tr.card);
    const sum = this.order.reduce((a, c) => a + this.value(c), 0);
    this.sum = sum;
    this.hint = this.order.length ? `En la mesa: ${this.order.length} carta${this.order.length > 1 ? 's' : ''}, valen ${sum}` : 'Enfoca las cartas que quieras contar';
  }
  add(p, pts) { this.undoStack.push([...this.scores]); this.scores[p] += pts; }
  takeTable(p) {
    if (!this.order.length) return;
    this.add(p, this.sum);
    this.emit('baza', `${this.names[p]} se lleva ${this.sum}`, {});
    for (const c of this.order) this.frozen.add(c);
  }
  undo() { if (this.undoStack.length) { this.scores = this.undoStack.pop(); this.emit('aviso', 'Deshecho'); } }
  finish() {
    const max = Math.max(...this.scores);
    const winners = this.names.filter((_, i) => this.scores[i] === max);
    this.emit('fin', `Gana ${winners.join(' y ')} con ${max}`, { record: true, winners, title: winners.join(' y '), score: this.scores.join(' - ') });
    this.undoStack.push([...this.scores]); this.scores = this.scores.map(() => 0);
  }
}
