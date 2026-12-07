// Baraja española de 40 cartas. El orden de LABELS es el class_id del modelo: no cambiarlo.
export const SUITS = ['oros', 'copas', 'espadas', 'bastos'];
export const RANKS = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];
export const LABELS = SUITS.flatMap(s => RANKS.map(r => `${s}_${r}`));

const RANK_NAME = { 1: 'As', 2: 'Dos', 3: 'Tres', 4: 'Cuatro', 5: 'Cinco', 6: 'Seis', 7: 'Siete', 10: 'Sota', 11: 'Caballo', 12: 'Rey' };
const RANK_SHORT = { 1: 'A', 10: 'S', 11: 'C', 12: 'R' };
export const SUIT_NAME = { oros: 'Oros', copas: 'Copas', espadas: 'Espadas', bastos: 'Bastos' };

export const suitOf = l => l.split('_')[0];
export const rankOf = l => +l.split('_')[1];
export const lbl = (r, s) => `${s}_${r}`;
export const cardName = l => `${RANK_NAME[rankOf(l)]} de ${SUIT_NAME[suitOf(l)]}`;
export const cardShort = l => `${RANK_SHORT[rankOf(l)] || rankOf(l)} ${SUIT_NAME[suitOf(l)].slice(0, 2)}`;
export const cardImg = l => `cards/${l}.jpg`;
