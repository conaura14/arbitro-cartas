// Sonidos de recreativa generados al vuelo con WebAudio (sin ficheros).
let ctx = null;
export const sound = { on: true };
function tone(f, t0, d, type = 'square', vol = 0.07) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t0);
  g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
  o.connect(g).connect(ctx.destination); o.start(t0); o.stop(t0 + d + 0.02);
}
const SEQ = {
  coin: [[988, 0, .07], [1319, .07, .35]],
  baza: [[660, 0, .08], [880, .08, .14]],
  cante: [[523, 0, .1], [659, .1, .1], [784, .2, .1], [1047, .3, .3]],
  triunfo: [[392, 0, .1], [523, .1, .1], [659, .2, .25]],
  error: [[180, 0, .3, 'sawtooth', .06]],
  apuesta: [[440, 0, .06], [554, .06, .06], [659, .12, .12]],
  react: [[1400, 0, .05, 'triangle', .04]],
  fin: [[523, 0, .14], [523, .15, .14], [523, .3, .14], [415, .45, .3], [466, .8, .14], [523, .95, .55]],
  over: [[392, 0, .2], [370, .22, .2], [349, .44, .2], [330, .66, .6, 'triangle']],
};
export function sfx(kind) {
  if (!sound.on || !SEQ[kind]) return;
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    const t = ctx.currentTime + 0.01;
    for (const [f, o, d, ty, v] of SEQ[kind]) tone(f, t + o, d, ty, v);
  } catch {}
}
