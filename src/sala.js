// Sala online de 4 caracteres: um servidor só apresenta um jogador ao outro.
// Com a chave em chave.js é o Metered Realtime; sem ela, o servidor público do PeerJS.
// São 3 mensagens por sala (chegada, oferta e resposta); aberta a conexão, o servidor é dispensado.
(function () {
  const UB = (globalThis.UB = globalThis.UB || {});
  const URL_BASE = 'wss://rms.metered.ca/v1?key=';
  const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478', 'stun:stun.relay.metered.ca:80'] }];

  UB.openSocket = (url) => new WebSocket(url);
  UB.roomCode = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), (n) => LETTERS[n % LETTERS.length]).join('');
  UB.cleanCode = (text) => {
    const code = String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return code.length === 4 ? code : null;
  };

  // O Metered manda os endereços de STUN e TURN na saudação, já com senha própria da chave.
  function readServers(list) {
    if (!Array.isArray(list)) return localServers();
    const ok = list.slice(0, 8).filter((s) => s && [].concat(s.urls || []).length && [].concat(s.urls).every((u) => /^(stun|turn)s?:/.test(u)));
    return ok.length ? ok : STUN;
  }
  // Lista opcional colada em chave.js, do jeito que o painel do Metered mostra.
  const localServers = () => (typeof iceServers !== 'undefined' && Array.isArray(iceServers) ? readServers(iceServers) : STUN);
  const onlyStun = (list) => {
    const stun = list.filter((s) => [].concat(s.urls).every((u) => /^stuns?:/.test(u)));
    return stun.length ? stun : STUN;
  };

  UB.Room = class {
    // on: status(texto), code(código), fail(texto), open(link) e os avisos da partida (hello, start, leave, close).
    constructor(code, on) {
      this.host = !code;
      this.code = code || UB.roomCode();
      this.on = on;
      this.link = null;
      this.other = null;
      this.tries = 0;
      this.done = false;
      this.seen = false; // já entrou na sala ao menos uma vez
      this.servers = STUN;
      this.connect();
    }
    get channel() { return 'brasa-' + this.code; }

    connect() {
      const ws = (this.ws = UB.openSocket(URL_BASE + encodeURIComponent(UB.METERED_KEY)));
      ws.onmessage = (e) => {
        if (this.ws !== ws || this.done) return;
        let m;
        try { m = JSON.parse(e.data); } catch { return; }
        this.receive(m);
      };
      ws.onclose = (e) => {
        if (this.ws !== ws || this.done) return;
        if (e.code === 4010) return this.fail('The server is full right now. Try again shortly.');
        if ([4001, 4003, 4012, 4020].includes(e.code)) return this.fail('Metered rejected the game key.');
        if (++this.tries > (this.seen ? 10 : 3)) return this.fail('Could not reach the server. Check your internet and the Metered key.');
        this.retry = setTimeout(() => this.connect(), Math.min(8000, 700 * 2 ** this.tries));
      };
    }
    send(message) {
      if (this.ws.readyState === 1) this.ws.send(JSON.stringify(message));
    }
    say(data) {
      this.send({ type: 'publish', channel: this.channel, data });
    }

    receive(m) {
      if (m.type === 'welcome') {
        this.id = m.peerId;
        this.servers = readServers(m.metadata && m.metadata.iceServers);
        this.fresh = true;
        this.send({ type: 'subscribe', channel: this.channel, requestId: 'entrar' });
      } else if (m.type === 'presence' && m.channel === this.channel) this.presence(m);
      else if (m.type === 'message' && m.channel === this.channel && m.data) this.message(m.from, m.data);
      else if (m.type === 'error') {
        if (m.code === 'over_message_quota') this.fail('This month’s free Metered quota is used up.');
        else if (/not_authorized|not_permitted|invalid_channel/.test(m.code)) this.fail('The Metered key does not allow the game rooms (brasa-*).');
      }
    }
    presence(m) {
      const others = (m.joined || []).filter((p) => p.peerId !== this.id);
      if (this.fresh) {
        this.fresh = false;
        this.tries = 0;
        if (this.host && !this.seen && others.length) {
          // Código já em uso por outra dupla: sorteia outro.
          this.send({ type: 'unsubscribe', channel: this.channel });
          this.code = UB.roomCode();
          this.fresh = true;
          this.send({ type: 'subscribe', channel: this.channel, requestId: 'entrar' });
          return;
        }
        this.seen = true;
        if (this.host) this.on.code(this.code);
        else if (others.length) this.knock();
        else this.on.status('Nobody in this room yet. Check the code or wait for your friend.');
      } else if (!this.host && others.length && !this.link) this.knock();
    }
    knock() {
      this.on.status('Room found. Connecting...');
      this.say({ k: 'oi' });
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.fail('Could not connect. The room may be busy; ask your friend for another.'), 45000);
    }

    async message(from, data) {
      if (this.host) {
        if (data.k === 'oi' && (!this.other || this.other === from)) {
          this.other = from;
          this.call(false);
        } else if (data.k === 'a' && from === this.other && this.link) {
          try { await this.link.finish(String(data.c)); } catch { this.on.status('Invalid reply. Ask your friend to join again.'); }
        }
      } else if (data.k === 'o' && data.to === this.id) {
        const link = this.makeLink(data.r ? this.servers : onlyStun(this.servers));
        try {
          const code = await link.accept(String(data.c));
          if (this.link === link) this.say({ k: 'a', c: code });
        } catch (error) { this.fail(error.message); }
      }
    }
    // Só quem abre a sala reserva o relay. Se falhar, a segunda tentativa usa o relay dos dois lados.
    async call(both) {
      this.on.status('Your friend is here. Connecting...');
      const link = this.makeLink(this.servers);
      clearTimeout(this.timer);
      const code = await link.invite();
      if (this.link !== link || this.done) return;
      this.say({ k: 'o', to: this.other, c: code, ...(both ? { r: 1 } : {}) });
      this.timer = setTimeout(() => {
        if (!both) return this.call(true);
        link.close();
        this.link = this.other = null;
        this.on.status('The connection to your friend failed. Ask them to join again.');
      }, 15000);
    }
    makeLink(servers) {
      if (this.link) this.link.close();
      const link = (this.link = new UB.Link({
        ...this.on,
        open: () => {
          if (this.link !== link) return;
          this.leave();
          this.on.open(link);
        },
      }, servers));
      return link;
    }

    fail(text) {
      this.cancel();
      this.on.fail(text);
    }
    // Sai do servidor e mantém a conexão entre os jogadores.
    leave() {
      this.done = true;
      clearTimeout(this.timer);
      clearTimeout(this.retry);
      this.ws.close();
    }
    cancel() {
      if (this.link && this.link.state !== 'open') this.link.close();
      this.leave();
    }
  };

  // A mesma sala pelo servidor do PeerJS: quem convida se registra com o código e recebe quem chega.
  const PEER_URL = 'wss://0.peerjs.com/peerjs?key=peerjs&version=1.5.4';
  const hidden = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => n.toString(16).padStart(2, '0')).join('');
  UB.PeerRoom = class extends UB.Room {
    get hostId() { return `ultima-brasa-${UB.NET_VERSION}-${this.code}`; }

    connect() {
      this.servers = localServers();
      this.token = this.token || hidden(); // o mesmo ao reconectar, para retomar a sala
      this.guestId = this.guestId || 'ultima-brasa-v-' + hidden();
      this.id = this.host ? this.hostId : this.guestId;
      const ws = (this.ws = UB.openSocket(`${PEER_URL}&id=${this.id}&token=${this.token}`));
      const beat = setInterval(() => this.send({ type: 'HEARTBEAT' }), 5000);
      ws.onmessage = (e) => {
        if (this.ws !== ws || this.done) return;
        let m;
        try { m = JSON.parse(e.data); } catch { return; }
        this.receive(m);
      };
      ws.onclose = () => {
        clearInterval(beat);
        if (this.ws !== ws || this.done) return;
        if (++this.tries > (this.seen ? 10 : 3)) return this.fail('Could not reach the room server. Check your internet and try again.');
        this.retry = setTimeout(() => this.connect(), Math.min(8000, 700 * 2 ** this.tries));
      };
    }
    // Formato do PeerJS: quem entra manda a oferta e quem criou a sala responde.
    say(type, to, link) {
      const { connectionId } = this;
      const extra = type === 'OFFER' ? { label: connectionId, reliable: true, serialization: 'binary' } : {};
      this.send({ type, dst: to, payload: { sdp: { type: type.toLowerCase(), sdp: link.pc.localDescription.sdp }, type: 'data', connectionId, ...extra } });
    }
    receive(m) {
      if (m.type === 'OPEN') {
        this.tries = 0;
        const first = !this.seen;
        this.seen = true;
        if (!this.host) this.knock();
        else if (first) this.on.code(this.code);
      } else if (m.type === 'ID-TAKEN') {
        // Código em uso por outra dupla: sorteia outro. Depois de criada, a sala mantém o código e tenta de novo.
        if (!this.seen) this.code = UB.roomCode();
        this.ws.close();
      } else if (m.type === 'EXPIRE') {
        // Ninguém respondeu neste código. O anfitrião pode estar com o jogo em segundo plano, então insiste.
        if (this.host || this.answered) return;
        this.on.status('Looking for the room... Check the code with your friend.');
        clearTimeout(this.again);
        this.again = setTimeout(() => this.knock(), 1500);
      } else if (m.type === 'OFFER' && this.host) this.welcome(m.src, m.payload);
      else if (m.type === 'ANSWER' && !this.host && m.src === this.hostId && !this.answered) this.finish(m.payload);
    }
    // Quem entra: a mesma oferta serve para todas as tentativas.
    async knock() {
      if (this.answered || this.done) return;
      if (!this.link) {
        this.on.status('Joining the room...');
        this.wait(40000);
        this.connectionId = 'dc_' + hidden();
        const link = this.makeLink(this.servers);
        this.ready = link.invite();
        [link.host, link.me] = [false, 1]; // aqui, quem faz a oferta é o convidado
      }
      await this.ready;
      if (!this.answered && !this.done) this.say('OFFER', this.hostId, this.link);
    }
    async finish(payload) {
      this.answered = true;
      this.on.status('Room found. Connecting...');
      this.wait(35000);
      this.planB(this.link);
      try { await this.link.finish(UB.packCode('a', String(payload.sdp.sdp))); } catch { this.fail('The room replied with an error. Try again.'); }
    }
    async welcome(from, payload) {
      if (!payload || !payload.sdp) return;
      // Pedido repetido: a resposta pode ter se perdido no caminho.
      if (payload.connectionId === this.connectionId) {
        if (this.link && this.link.pc.localDescription) this.say('ANSWER', from, this.link);
        return;
      }
      // Quem recarregou a página volta com outra identidade: vale a chegada mais nova.
      this.connectionId = payload.connectionId;
      this.on.status('Your friend is here. Connecting...');
      const link = this.makeLink(this.servers);
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        link.close();
        this.link = null;
        this.on.status('The connection to your friend failed. Ask them to join again.');
      }, 40000);
      try {
        await link.accept(UB.packCode('o', String(payload.sdp.sdp)));
        [link.host, link.me] = [true, 0];
        if (this.link !== link || this.done) return;
        this.say('ANSWER', from, link);
        this.planB(link);
      } catch { this.on.status('Could not read your friend’s request. Ask them to reload the page.'); }
    }
    // Se a ligação direta não abrir logo, as jogadas passam pelo servidor de repasse (repasse.js).
    planB(link) {
      this.dropPlanB();
      const valid = () => this.link === link && !this.done && link.state === 'new';
      this.soon = setTimeout(() => {
        if (!valid()) return;
        const relay = (this.relay = new UB.Relay(this.connectionId, link.me, () => {
          this.relay = null;
          link.useRelay(relay);
        }));
        if (!link.host) return;
        this.later = setTimeout(() => {
          if (!valid()) return;
          this.on.status('The network blocked a direct link. Connecting through the server...');
          relay.start();
        }, 2500);
      }, 2500);
    }
    dropPlanB() {
      clearTimeout(this.soon);
      clearTimeout(this.later);
      if (this.relay) this.relay.close();
      this.relay = null;
    }
    wait(ms) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.fail(this.answered ? 'Could not connect to your friend. Both reload the page and create a new room.' : 'Room not found. Check the code and both reload the page to get the same version.'), ms);
    }
    leave() {
      clearTimeout(this.again);
      this.dropPlanB();
      super.leave();
    }
  };
  UB.openRoom = (code, on) => new (UB.METERED_KEY ? UB.Room : UB.PeerRoom)(code, on);
})();
