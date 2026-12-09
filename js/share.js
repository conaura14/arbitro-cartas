// Sala pública tipo Kahoot: el móvil que graba retransmite vídeo + marcador por WebRTC (PeerJS).
// Los espectadores entran con un código de 6 cifras; nadie sube el vídeo a ningún servidor.
const PREFIX = 'arbitro-cartas-sala-';

function peerOpts() {
  const q = new URLSearchParams(location.search);
  const o = {
    debug: 1,
    config: {
      iceServers: [
        { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
        { urls: 'stun:global.stun.twilio.com:3478' },
        // Relé público gratuito para cuando los móviles están en redes distintas (datos móviles).
        { urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turn:openrelay.metered.ca:443?transport=tcp'], username: 'openrelayproject', credential: 'openrelayproject' },
      ],
    },
  };
  if (q.get('peerhost')) Object.assign(o, { host: q.get('peerhost'), port: +q.get('peerport') || 9000, path: '/', secure: false });
  return o;
}

export class Host {
  constructor(getStream, onCount, onError) {
    this.getStream = getStream; this.onCount = onCount; this.onError = onError;
    this.conns = new Set(); this.full = null; this.code = null;
  }
  start(onReady, tries = 0) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const peer = new Peer(PREFIX + code, peerOpts());
    this.peer = peer;
    peer.on('open', () => { this.code = code; onReady(code); });
    peer.on('error', e => {
      if (e.type === 'unavailable-id' && tries < 5) { peer.destroy(); this.start(onReady, tries + 1); }
      else if (e.type !== 'peer-unavailable') this.onError(e);
    });
    peer.on('disconnected', () => { try { peer.reconnect(); } catch {} });
    peer.on('connection', conn => {
      conn.on('open', () => {
        this.conns.add(conn);
        if (this.full) conn.send(this.full());
        const stream = this.getStream();
        if (stream) conn.mediaCall = peer.call(conn.peer, stream);
        this.onCount(this.conns.size);
      });
      conn.on('data', m => { try { this.onData?.(conn, m); } catch {} });
      const bye = () => { if (this.conns.delete(conn)) { try { conn.mediaCall?.close(); } catch {} this.onCount(this.conns.size); } };
      conn.on('close', bye); conn.on('error', bye);
    });
  }
  send(msg) { for (const c of this.conns) if (c.open) { try { c.send(msg); } catch {} } }
  // Si cambia la cámara (p. ej. se reinicia), vuelve a llamar a todos.
  restream() {
    const s = this.getStream(); if (!s) return;
    for (const c of this.conns) { try { c.mediaCall?.close(); } catch {} c.mediaCall = this.peer.call(c.peer, s); }
  }
}

export class Viewer {
  join(code, h) {
    const peer = new Peer(peerOpts());
    this.peer = peer;
    let opened = false;
    peer.on('open', () => {
      const conn = peer.connect(PREFIX + code, { reliable: true });
      this.conn = conn;
      conn.on('open', () => { opened = true; h.open(); });
      conn.on('data', h.data);
      this.send = m => { if (conn.open) conn.send(m); };
      conn.on('close', h.close);
    });
    peer.on('call', call => { call.answer(); call.on('stream', h.stream); });
    peer.on('error', e => h.error(e.type === 'peer-unavailable' ? 'No existe ninguna partida con ese código (o el móvil que graba se ha cerrado).' : `Error de conexión: ${e.type || e.message}`));
    peer.on('disconnected', () => { if (opened) try { peer.reconnect(); } catch {} });
  }
}
