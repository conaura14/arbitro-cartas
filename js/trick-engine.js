// Motor de bazas para guiñote y brisca (modo visión: la cámara no ve las manos).
// Portado de guinote_rules.py (GuinoteEngine) y generalizado por variante.
import { SUITS, suitOf, rankOf, lbl, cardName, SUIT_NAME } from './cards.js';

export const VARIANTS = {
  guinote: {
    id: 'guinote', name: 'Guiñote', hand: 6,
    pts: { 1: 11, 3: 10, 12: 4, 10: 3, 11: 2 },
    order: [1, 3, 12, 10, 11, 7, 6, 5, 4, 2],
    cantes: true, canteRank: 10, swapRank: 7, swapHigh: true,
    last: 10, target: 101, win: 'guinote', vueltas: true, perCoto: 3,
  },
  brisca: {
    id: 'brisca', name: 'Brisca', hand: 3,
    pts: { 1: 11, 3: 10, 12: 4, 11: 3, 10: 2 },
    order: [1, 3, 12, 11, 10, 7, 6, 5, 4, 2],
    cantes: false, swapRank: 2, swapHigh: false,
    last: 0, target: 61, win: 'mayoria', vueltas: false, perCoto: 3,
  },
};

export class RuleError extends Error {}

export class TrickEngine {
  constructor(variant, players) {
    this.v = variant; this.n = players;
    this.undoStack = [];
    this.s = { games: [0, 0], cotos: [0, 0], firstLeader: 0 };
    this._initHand(0, [0, 0], false);
  }

  _initHand(leader, carried, vueltas) {
    Object.assign(this.s, {
      trumpSuit: null, trumpCard: null,
      stock: 40 - this.v.hand * this.n,
      history: [], current: [], played: [],
      leader, firstLeader: leader, lastWinner: null,
      window: false, windowCanteUsed: false, windowPhase: null,
      sung: [], cantes: [], swapped: false, finished: false, claimed: null, vueltas,
      scores: [0, 1].map(t => ({ cards: 0, cantes: 0, bonus: 0, carried: carried[t], tricks: 0 })),
    });
  }

  // ------------------------------------------------------------ estado
  get totalTricks() { return 40 / this.n; }
  get phase() {
    const s = this.s;
    if (s.finished) return 'terminada';
    if (!s.trumpSuit) return 'preparacion';
    return s.stock > 0 ? 'monte' : 'arrastre';
  }
  get nextPlayer() { return (this.s.leader + this.s.current.length) % this.n; }
  get windowOpen() { return this.s.window && !this.s.current.length && !this.s.finished; }
  team(p) { return p % 2; }
  total(t) { const x = this.s.scores[t]; return x.cards + x.cantes + x.bonus + x.carried; }
  points(l) { return this.v.pts[rankOf(l)] || 0; }
  strength(l) { return 10 - this.v.order.indexOf(rankOf(l)); }
  beats(a, b) {
    if (suitOf(a) === suitOf(b)) return this.strength(a) > this.strength(b);
    return suitOf(a) === this.s.trumpSuit;
  }
  winningIndex(cards) {
    let best = 0;
    for (let i = 1; i < cards.length; i++) if (this.beats(cards[i], cards[best])) best = i;
    return best;
  }

  save() { this.undoStack.push(structuredClone(this.s)); if (this.undoStack.length > 200) this.undoStack.shift(); }
  undo() { if (!this.undoStack.length) return false; this.s = this.undoStack.pop(); return true; }

  // ------------------------------------------------------------ mano
  newHand() {
    const s = this.s;
    let carried = [0, 0], vueltas = false;
    if (s.finished && this.handWinner() === null && this.v.vueltas) {
      carried = [this.total(0), this.total(1)]; vueltas = true;
    }
    this.save();
    const leader = s.trumpSuit ? (s.firstLeader + 1) % this.n : s.firstLeader;
    this._initHand(leader, carried, vueltas);
  }

  setTrump(l) {
    this.save();
    this.s.trumpCard = l; this.s.trumpSuit = suitOf(l);
  }

  // Corrige la muestra a mitad de mano y rehace bazas y cantes.
  replaceTrump(l) {
    const s = this.s;
    if (s.finished) throw new RuleError('La mano ya ha terminado.');
    const backup = structuredClone(s);
    const tricks = s.history.map(h => h.plays.map(p => p.card));
    const cantes = s.cantes.map(c => ({ ...c }));
    const first = s.history.length ? s.history[0].plays[0].player : s.leader;
    const carried = [s.scores[0].carried, s.scores[1].carried];
    const stack = this.undoStack;
    try {
      this.undoStack = [];
      this._initHand(first, carried, s.vueltas);
      this.s.games = backup.games; this.s.cotos = backup.cotos;
      this.s.trumpCard = l; this.s.trumpSuit = suitOf(l);
      tricks.forEach((cards, i) => {
        this.registerTrick(cards);
        for (const c of cantes) if (c.after === i + 1 && this.canteAllowed(c.player, c.suit)) this.declareCante(c.player, c.suit);
      });
    } catch (e) {
      this.s = backup; this.undoStack = stack; throw e;
    }
    this.undoStack = stack; this.undoStack.push(backup);
    return tricks.length;
  }

  registerTrick(cards) {
    const s = this.s;
    if (s.finished) throw new RuleError('La mano ha terminado: empieza otra.');
    if (!s.trumpSuit) throw new RuleError('Falta la muestra.');
    if (cards.length !== this.n) throw new RuleError(`Una baza tiene ${this.n} cartas.`);
    if (new Set(cards).size !== cards.length) throw new RuleError('Carta repetida en la baza.');
    for (const c of cards) {
      if (s.played.includes(c)) throw new RuleError(`${cardName(c)} ya se jugó en esta mano.`);
      if (s.stock > 0 && c === s.trumpCard) throw new RuleError(`${cardName(c)} es la muestra y sigue en la mesa.`);
    }
    this.save();
    const plays = cards.map((c, i) => ({ player: (s.leader + i) % this.n, card: c }));
    const wi = this.winningIndex(cards);
    const winner = plays[wi].player, team = this.team(winner);
    const number = s.history.length + 1;
    const phase = this.phase;
    const isLast = number === this.totalTricks;
    const points = cards.reduce((a, c) => a + this.points(c), 0);
    const bonus = isLast ? this.v.last : 0;
    const sc = s.scores[team];
    sc.cards += points; sc.bonus += bonus; sc.tricks += 1;
    const res = { number, plays, winner, team, card: cards[wi], points, bonus, phase };
    s.history.push(res);
    s.played.push(...cards);
    s.current = [];
    s.leader = winner; s.lastWinner = winner;
    if (s.stock > 0) s.stock = Math.max(0, s.stock - this.n);
    s.window = !isLast; s.windowPhase = phase; s.windowCanteUsed = false;
    if (s.vueltas && this.total(team) >= this.v.target) {
      s.claimed = team; s.window = false; this._finish();
    } else if (isLast) this._finish();
    return res;
  }

  _finish() {
    const s = this.s;
    s.finished = true;
    const w = this.handWinner();
    if (w === null) return;
    s.games[w] += 1;
    if (s.games[w] >= this.v.perCoto) { s.cotos[w] += 1; s.games = [0, 0]; }
  }

  _checkWindow(p) {
    const s = this.s;
    if (s.finished) throw new RuleError('La mano ha terminado.');
    if (!this.windowOpen || s.lastWinner === null) throw new RuleError('Sólo justo después de ganar una baza.');
    if (this.team(p) !== this.team(s.lastWinner)) throw new RuleError('Sólo el equipo que ganó la última baza.');
  }

  canteAllowed(p, suit) {
    const s = this.s;
    if (!this.v.cantes) return false;
    try { this._checkWindow(p); } catch { return false; }
    if (s.windowPhase === 'arrastre') return false;
    if (s.windowCanteUsed || s.sung.includes(suit)) return false;
    return ![lbl(12, suit), lbl(this.v.canteRank, suit)].some(c => s.played.includes(c));
  }

  declareCante(p, suit) {
    const s = this.s;
    if (!this.canteAllowed(p, suit)) throw new RuleError(`No se puede cantar en ${SUIT_NAME[suit]} ahora.`);
    this.save();
    const team = this.team(p);
    const points = suit === s.trumpSuit ? 40 : 20;
    s.scores[team].cantes += points;
    s.sung.push(suit); s.windowCanteUsed = true;
    const res = { player: p, team, suit, points, after: s.history.length };
    s.cantes.push(res);
    if (s.vueltas && this.total(team) >= this.v.target) { s.claimed = team; s.window = false; this._finish(); }
    return res;
  }

  swapSeven(p) {
    const s = this.s, v = this.v;
    this._checkWindow(p);
    if (s.stock <= 0) throw new RuleError('Sin monte no se cambia.');
    if (s.swapped) throw new RuleError('Ya se ha cambiado la muestra.');
    const seven = lbl(v.swapRank, s.trumpSuit);
    if (s.trumpCard === seven) throw new RuleError('La muestra ya es esa carta.');
    if (v.swapHigh && s.trumpCard && this.strength(s.trumpCard) <= this.strength(seven))
      throw new RuleError('Sólo se cambia por una muestra superior.');
    if (s.played.includes(seven)) throw new RuleError('Esa carta ya se ha jugado.');
    this.save();
    const old = s.trumpCard;
    s.trumpCard = seven; s.swapped = true;
    return old;
  }

  handWinner() {
    const s = this.s;
    if (s.claimed !== null) return s.claimed;
    if (!s.finished) return null;
    const t0 = this.total(0), t1 = this.total(1);
    if (this.v.win === 'mayoria') return t0 === t1 ? null : (t0 > t1 ? 0 : 1);
    const target = this.v.target;
    const reached = [0, 1].filter(t => this.total(t) >= target);
    if (!reached.length) return null;
    if (reached.length === 1) return reached[0];
    const q = [0, 1].filter(t => s.scores[t].cards + s.scores[t].bonus >= 30);
    if (q.length === 1) return q[0];
    return s.lastWinner !== null ? this.team(s.lastWinner) : null;
  }
}

export { SUITS };
