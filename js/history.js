// Historial de partidas y ranking, guardados solo en este móvil (localStorage).
const KEY = 'arbitro-historial';
export function load() { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } }
function save(list) { try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 300))); } catch {} }
export function addRecord(r) { const l = load(); l.unshift({ ts: Date.now(), ...r }); save(l); }
export function clearAll() { save([]); }
export function ranking() {
  const m = new Map();
  for (const r of load()) {
    for (const p of r.players || []) { const k = p.trim(); if (!k) continue; const e = m.get(k) || { name: k, played: 0, wins: 0 }; e.played++; m.set(k, e); }
    for (const p of r.winners || []) { const e = m.get(p.trim()); if (e) e.wins++; }
  }
  return [...m.values()].sort((a, b) => b.wins - a.wins || (b.wins / b.played) - (a.wins / a.played) || a.name.localeCompare(b.name));
}
