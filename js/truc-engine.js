// Truc valenciano: 3 cartas por jugador, 3 bazas por ronda, 2 o 4 jugadores (parejas).
import { suitOf, rankOf, cardName } from './cards.js';
import { RuleError } from './trick-engine.js';

// Jerarquía de mayor a menor. Las cartas del mismo grupo empatan (parda).
const GROUPS = [
  ['espadas_1'], ['bastos_1'], ['espadas_7'], ['oros_7'],
  ['oros_3', 'copas_3', 'espadas_3', 'bastos_3'],
  ['oros_2', 'copas_2', 'espadas_2', 'bastos_2'],
  ['oros_1', 'copas_1'],
  ['oros_12', 'copas_12', 'espadas_12', 'bastos_12'],
  ['oros_11', 'copas_11', 'espadas_11', 'bastos_11'],
  ['oros_10', 'copas_10', 'espadas_10', 'bastos_10'],
  ['copas_7', 'bastos_7'],
  ['oros_6', 'copas_6', 'espadas_6', 'bastos_6'],
  ['oros_5', 'copas_5', 'espadas_5', 'bastos_5'],
  ['oros_4', 'copas_4', 'espadas_4', 'bastos_4'],
];
const STR = {};
GROUPS.forEach((g, i) => g.forEach(l => { STR[l] = GROUPS.length - i; }));
export const trucStrength = l => STR[l] || 0;

export const TRUC_LEVELS = [
  { v: 1, name: 'Sin truc' }, { v: 2, name: 'Truc' }, { v: 3, name: 'Retruc' },
  { v: 4, name: 'Quatre val' }, { v: 'fora', name: 'Joc fora' },
];

// Envit: dos cartas del mismo palo = 20 + sus valores (figuras valen 0); si no, la más alta.
export function envitOf(cards) {
  const val = l => (rankOf(l) >= 10 ? 0 : rankOf(l));
  let best = 0;
  const by = {};
  for (const c of cards) (by[suitOf(c)] ||= []).push(val(c));
  for (const vs of Object.values(by)) {
    vs.sort((a, b) => b - a);
    best = Math.max(best, vs.length >= 2 ? 20 + vs[0] + vs[1] : vs[0]);
  }
  return best;
}

export class TrucEngine {
  constructor(players, target = 12, camesToWin = 2) {
    this.n = players; this.target = target; this.camesToWin = camesToWin;
    this.undoStack = [];
    this.s = { scores: [0, 0], cames: [0, 0], partides: [0, 0], mano: 0, ronda: null, log: [] };
    this._newRonda(0);
  }
  team(p) { return p % 2; }
  save() { this.undoStack.push(structuredClone(this.s)); if (this.undoStack.length > 200) this.undoStack.shift(); }
  undo() { if (!this.undoStack.length) return false; this.s = this.undoStack.pop(); return true; }

  _newRonda(mano) {
    this.s.mano = mano;
    this.s.ronda = { bazas: [], leader: mano, played: [], level: 0, levelBy: null, envit: null, winner: null, done: false, ended: null };
  }
  get ronda() { return this.s.ronda; }
  get nextPlayer() { return this.ronda.leader; }

  newRonda() { this.save(); this._newRonda((this.s.mano + 1) % this.n); }

  // ------------------------------------------------------------ bazas
  registerBaza(cards) {
    const r = this.ronda;
    if (r.done) throw new RuleError('La ronda ya está decidida.');
    if (cards.length !== this.n) throw new RuleError(`Una baza tiene ${this.n} cartas.`);
    for (const c of cards) if (r.played.includes(c)) throw new RuleError(`${cardName(c)} ya se jugó en esta ronda.`);
    this.save();
    const plays = cards.map((c, i) => ({ player: (r.leader + i) % this.n, card: c }));
    const top = Math.max(...cards.map(trucStrength));
    const tops = plays.filter(p => trucStrength(p.card) === top);
    const teams = new Set(tops.map(p => this.team(p.player)));
    const parda = teams.size > 1;
    const winnerPlayer = parda ? null : tops[0].player;
    const baza = { number: r.bazas.length + 1, plays, parda, winner: parda ? null : this.team(winnerPlayer), winnerPlayer };
    r.bazas.push(baza);
    r.played.push(...cards);
    if (!parda) r.leader = winnerPlayer;
    const w = this._rondaWinner();
    if (w !== null) this._closeRonda(w, 'bazas');
    return baza;
  }

  _rondaWinner() {
    const b = this.ronda.bazas.map(x => x.winner); // 0, 1 o null (parda)
    const manoTeam = this.team(this.s.mano);
    if (b.length < 2) return null;
    const [b1, b2, b3] = b;
    if (b1 !== null) {
      if (b2 === b1 || b2 === null) return b1;
      if (b.length < 3) return null;
      return b3 === null ? b1 : b3;
    }
    if (b2 !== null) return b2;
    if (b.length < 3) return null;
    return b3 !== null ? b3 : manoTeam;
  }

  get trucValue() {
    const lv = TRUC_LEVELS[this.ronda.level].v;
    return lv;
  }

  _closeRonda(team, how) {
    const r = this.ronda;
    r.done = true; r.winner = team; r.ended = how;
    const v = this.trucValue;
    r.awarded = v === 'fora' ? 'fora' : v;
    if (v === 'fora') this._winCama(team);
    else this._add(team, v);
  }

  // ------------------------------------------------------------ apuestas
  raise(team) {
    const r = this.ronda;
    if (r.done) throw new RuleError('La ronda ya está decidida.');
    if (r.level >= TRUC_LEVELS.length - 1) throw new RuleError('Ya está en joc fora.');
    this.save();
    r.level += 1; r.levelBy = team;
    return TRUC_LEVELS[r.level];
  }
  // "No vull": el equipo que no acepta pierde lo que valía antes de la subida.
  refuse(refusingTeam) {
    const r = this.ronda;
    if (r.done) throw new RuleError('La ronda ya está decidida.');
    if (r.level === 0) throw new RuleError('No hay ningún truc que rechazar.');
    this.save();
    const prev = TRUC_LEVELS[r.level - 1].v;
    const team = 1 - refusingTeam;
    r.done = true; r.winner = team; r.ended = 'no vol'; r.awarded = prev;
    this._add(team, prev);
  }
  // Envit resuelto: puntos para el equipo ganador. kind: envit | torne | falta | novol
  envit(kind, team) {
    const r = this.ronda;
    if (r.envit) throw new RuleError('El envit de esta ronda ya está apuntado.');
    this.save();
    const lead = Math.max(...this.s.scores);
    const pts = { envit: 2, torne: 4, novol: 1, falta: this.target - lead }[kind];
    r.envit = { kind, team, pts };
    this._add(team, pts);
    return pts;
  }
  manualPoints(team, pts) { this.save(); this._add(team, pts); }

  _add(team, pts) {
    const s = this.s;
    s.scores[team] = Math.max(0, s.scores[team] + pts);
    if (s.scores[team] >= this.target) this._winCama(team);
  }
  _winCama(team) {
    const s = this.s;
    s.cames[team] += 1; s.lastCama = team;
    s.scores = [0, 0];
    if (s.cames[team] >= this.camesToWin) { s.partides[team] += 1; s.cames = [0, 0]; s.lastPartida = team; }
  }
}
