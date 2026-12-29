// Sala online: o Metered Realtime só apresenta um jogador ao outro.
// São 3 mensagens por sala (chegada, oferta e resposta); aberta a conexão, o servidor é dispensado.
(function () {
  const UB = (globalThis.UB = globalThis.UB || {});
  const URL_BASE = 'wss://rms.metered.ca/v1?key=';
  const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const STUN = [{ urls: ['stun:stun.relay.metered.ca:80'] }];

  UB.openSocket = (url) => new WebSocket(url);
  UB.roomCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (n) => LETTERS[n % LETTERS.length]).join('');
  UB.cleanCode = (text) => {
    const code = String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return code.length === 5 ? code : null;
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

  // Os códigos viajam por aplicativos de mensagem, que mexem em símbolos como ~ e *.
  const wrap = (code) => btoa(code).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  UB.readDirect = (text) => {
    const found = String(text || '').match(/VUI[\w-]{60,}/);
    try { return found ? atob(found[0].replace(/-/g, '+').replace(/_/g, '/')) : null; } catch { return null; }
  };

  // Convite direto, sem servidor de salas: o link leva a oferta e o amigo devolve um código de resposta.
  // on: os mesmos avisos de Room, mais invite(código) para quem convida e reply(código) para quem entra.
  UB.DirectRoom = class {
    constructor(offer, on) {
      this.on = on;
      const link = (this.link = new UB.Link({ ...on, open: () => { clearTimeout(this.timer); on.open(link); } }, offer ? onlyStun(localServers()) : localServers()));
      (offer ? link.accept(offer) : link.invite()).then(
        (code) => { if (link.state !== 'closed') (offer ? on.reply : on.invite)(wrap(code)); },
        (error) => { if (link.state !== 'closed') this.fail(error.message); },
      );
    }
    async finish(text) {
      const code = UB.readDirect(text);
      if (!code) throw new Error('Isto não parece a resposta do seu amigo. Copie o código inteiro.');
      await this.link.finish(code);
      this.timer = setTimeout(() => this.fail('As redes de vocês não deixaram a conexão direta passar. Tentem outra rede, como a do celular.'), 30000);
    }
    fail(text) {
      this.cancel();
      this.on.fail(text);
    }
    cancel() {
      clearTimeout(this.timer);
      if (this.link.state !== 'open') this.link.close();
    }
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
        if (e.code === 4010) return this.fail('O servidor está cheio agora. Tente daqui a pouco.');
        if ([4001, 4003, 4012, 4020].includes(e.code)) return this.fail('O Metered recusou a chave do jogo.');
        if (++this.tries > (this.seen ? 10 : 3)) return this.fail('Não consegui falar com o servidor. Confira sua internet e a chave do Metered.');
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
        if (m.code === 'over_message_quota') this.fail('A cota grátis do Metered deste mês acabou.');
        else if (/not_authorized|not_permitted|invalid_channel/.test(m.code)) this.fail('A chave do Metered não permite as salas do jogo (brasa-*).');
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
        else this.on.status('Ninguém nesta sala ainda. Confira o código ou espere seu amigo voltar.');
      } else if (!this.host && others.length && !this.link) this.knock();
    }
    knock() {
      this.on.status('Sala encontrada. Conectando...');
      this.say({ k: 'oi' });
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.fail('Não deu para conectar. A sala pode estar ocupada; peça outra ao seu amigo.'), 45000);
    }

    async message(from, data) {
      if (this.host) {
        if (data.k === 'oi' && (!this.other || this.other === from)) {
          this.other = from;
          this.call(false);
        } else if (data.k === 'a' && from === this.other && this.link) {
          try { await this.link.finish(String(data.c)); } catch { this.on.status('Resposta inválida. Peça para seu amigo entrar de novo.'); }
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
      this.on.status('Seu amigo chegou. Conectando...');
      const link = this.makeLink(this.servers);
      clearTimeout(this.timer);
      const code = await link.invite();
      if (this.link !== link || this.done) return;
      this.say({ k: 'o', to: this.other, c: code, ...(both ? { r: 1 } : {}) });
      this.timer = setTimeout(() => {
        if (!both) return this.call(true);
        link.close();
        this.link = this.other = null;
        this.on.status('A conexão com seu amigo falhou. Peça para ele entrar de novo.');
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
})();
