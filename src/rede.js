// Conexão direta entre dois navegadores; quem os apresenta é a sala (sala.js).
// Os dois rodam a mesma simulação e trocam só jogadas, em pacotes de 1 a 7 bytes.
// O Metered (TURN) entra apenas quando a conexão direta não é possível.
(function () {
  const UB = (globalThis.UB = globalThis.UB || {});
  const VERSION = (UB.NET_VERSION = 11);
  const T = { beat: 0, summon: 1, merge: 2, gift: 3, ping: 4, check: 5, hello: 10, start: 11, leave: 12 };
  const NAMES = ['', 'summon', 'merge', 'gift', 'ping'];

  // ---- Convite: só o que muda de uma conexão para outra. O resto do SDP é sempre igual ----
  const field = (sdp, name) => (sdp.match(new RegExp(`a=${name}:(\\S+)`)) || [])[1];
  UB.packCode = function (kind, sdp) {
    const print = sdp.match(/a=fingerprint:sha-256 (\S+)/i)[1].split(':').map((h) => String.fromCharCode(parseInt(h, 16))).join('');
    const seen = new Set();
    for (const m of sdp.matchAll(/a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ (host|srflx|relay)/gi)) seen.add(`${m[3][0]},${m[1]},${m[2]}`);
    // Poucos endereços bastam; os que atravessam a internet vêm primeiro.
    const order = 'rsh';
    const best = [...seen].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).slice(0, 8);
    return ['UB' + VERSION + kind, field(sdp, 'ice-ufrag'), field(sdp, 'ice-pwd'), btoa(print).replace(/=+$/, ''), ...best].join('~');
  };
  UB.unpackCode = function (code, kind) {
    const [head, ufrag, pwd, print, ...cands] = code.replace(/\s+/g, '').split('~');
    if (head !== 'UB' + VERSION + kind) throw new Error(/^UB\d/.test(head) && head.slice(0, -1) !== 'UB' + VERSION ? 'You are on different versions of the game.' : kind === 'o' ? 'This does not look like an invite.' : 'This does not look like a reply.');
    if (!/^[\w+/]{4,}$/.test(ufrag) || !/^[\w+/]{22,}$/.test(pwd) || !/^[\w+/]{43}$/.test(print)) throw new Error('The code is incomplete. Copy it again.');
    const hex = [...atob(print)].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase()).join(':');
    const rank = { h: [126, 'host'], s: [100, 'srflx'], r: [2, 'relay'] };
    const lines = cands.slice(0, 12).map((c, i) => {
      const [t, ip, port] = c.split(',');
      if (!rank[t] || !/^[\w.:-]+$/.test(ip) || !/^\d{1,5}$/.test(port)) throw new Error('The code is incomplete. Copy it again.');
      const extra = t === 'h' ? '' : ' raddr 0.0.0.0 rport 9';
      return `candidate:${i + 1} 1 udp ${rank[t][0] * 16777216 + (65535 - i) * 256 + 255} ${ip} ${port} typ ${rank[t][1]}${extra}`;
    });
    const sdp = ['v=0', 'o=- 1 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
      `a=ice-ufrag:${ufrag}`, `a=ice-pwd:${pwd}`, `a=fingerprint:sha-256 ${hex}`, `a=setup:${kind === 'o' ? 'actpass' : 'active'}`, 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:1024', ''].join('\r\n');
    return { sdp, candidates: lines };
  };

  function gathered(pc) {
    return new Promise((resolve) => {
      const end = setTimeout(resolve, 5000);
      const check = () => {
        if (pc.iceGatheringState !== 'complete') return;
        clearTimeout(end);
        resolve();
      };
      pc.addEventListener('icegatheringstatechange', check);
      check();
    });
  }

  // ---- Mensagens ----
  const u24 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];
  const r24 = (b, i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  const ids = () => [...UB.CARD_IDS, ...UB.HERO_IDS];
  function packLoadout(p) {
    return [...p.deck.map((id) => UB.CARD_IDS.indexOf(id)), UB.HERO_IDS.indexOf(p.hero), ...ids().map((id) => p.levels[id] || 1)];
  }
  // O que vem da rede é conferido antes de entrar no jogo.
  function readLoadout(b) {
    const deck = b.slice(0, 5).map((i) => UB.CARD_IDS[i]);
    const hero = UB.HERO_IDS[b[5]];
    if (deck.some((d) => !d) || new Set(deck).size !== 5 || !hero) return null;
    const levels = {};
    ids().forEach((id, i) => { levels[id] = Math.max(1, Math.min(UB.RULES.cardMaxLevel, b[6 + i] || 1)); });
    return { deck, hero, levels };
  }

  UB.Link = class {
    constructor(handlers, servers = []) {
      this.on = handlers; // open, hello, start, leave, close
      this.servers = servers;
      this.state = 'new';
      this.relayed = false;
      this.partner = null;
      this.sent = 0;
      this.received = 0;
    }

    make(host) {
      this.host = host;
      this.me = host ? 0 : 1;
      this.pc = new RTCPeerConnection({ iceServers: this.servers, bundlePolicy: 'max-bundle' });
      this.pc.onconnectionstatechange = () => {
        if (['failed', 'closed'].includes(this.pc.connectionState) && this.state === 'open') this.close();
      };
      // Canal negociado de antemão: poupa a abertura dentro da conexão.
      this.channel = this.pc.createDataChannel('b', { negotiated: true, id: 1, ordered: true });
      this.channel.binaryType = 'arraybuffer';
      this.channel.onopen = () => this.opened();
      this.channel.onclose = () => this.close();
      this.channel.onmessage = (e) => this.receive([...new Uint8Array(e.data)]);
    }

    async invite() {
      this.make(true);
      await this.pc.setLocalDescription(await this.pc.createOffer());
      await gathered(this.pc);
      return UB.packCode('o', this.pc.localDescription.sdp);
    }
    async accept(code) {
      const { sdp, candidates } = UB.unpackCode(code, 'o');
      this.make(false);
      await this.pc.setRemoteDescription({ type: 'offer', sdp });
      await this.pc.setLocalDescription(await this.pc.createAnswer());
      await gathered(this.pc);
      this.knock(candidates);
      return UB.packCode('a', this.pc.localDescription.sdp);
    }
    async finish(code) {
      const { sdp, candidates } = UB.unpackCode(code, 'a');
      await this.pc.setRemoteDescription({ type: 'answer', sdp });
      this.knock(candidates);
    }
    // A resposta pode demorar a ser colada. Reapresentar os endereços mantém a tentativa viva.
    knock(candidates) {
      const add = () => {
        if (UB.noDirect) return; // só para testar o repasse
        if (this.state !== 'new' || this.pc.signalingState === 'closed') return clearInterval(this.knocking);
        for (const candidate of candidates) this.pc.addIceCandidate({ candidate, sdpMid: '0', sdpMLineIndex: 0 }).catch(() => {});
      };
      add();
      this.knocking = setInterval(add, 4000);
    }

    async opened() {
      clearInterval(this.knocking);
      this.state = 'open';
      const { relayed, rtt } = await this.route();
      this.relayed = relayed;
      // Direto é de graça: respostas mais rápidas. Pelo Metered, menos pacotes e um pouco mais de espera.
      this.beatEvery = relayed ? 18 : 6;
      this.delay = this.beatEvery + 6 + Math.min(40, Math.ceil(rtt * 30));
      this.on.open(this);
    }
    // Troca o canal direto pelo repasse, sem o resto do jogo perceber.
    useRelay(relay) {
      if (this.state !== 'new') return relay.close();
      clearInterval(this.knocking);
      this.pc.onconnectionstatechange = this.channel.onopen = this.channel.onclose = this.channel.onmessage = null;
      this.pc.close();
      this.relay = this.channel = relay;
      relay.onmessage = (e) => this.receive([...new Uint8Array(e.data)]);
      relay.onclose = () => this.close();
      this.opened();
    }
    async route() {
      if (this.relay) return { relayed: true, rtt: this.relay.rtt, bytes: this.relay.bytes };
      const stats = await this.pc.getStats();
      let pair;
      stats.forEach((s) => { if (s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded') pair = s; });
      if (!pair) return { relayed: false, rtt: 0.1, bytes: 0 };
      const types = [stats.get(pair.localCandidateId), stats.get(pair.remoteCandidateId)].map((c) => c && c.candidateType);
      return { relayed: types.includes('relay'), rtt: pair.currentRoundTripTime || 0.1, bytes: pair.bytesSent + pair.bytesReceived };
    }

    send(...bytes) {
      if (this.state !== 'open' || this.channel.readyState !== 'open') return;
      this.sent++;
      this.channel.send(new Uint8Array(bytes));
    }
    hello(loadout) {
      // Sem baralho quer dizer: voltei ao menu, ainda não estou pronto.
      this.send(T.hello, ...(loadout ? packLoadout(loadout) : []));
    }
    start(setup) {
      const s = setup.seed;
      this.send(T.start, s & 255, (s >> 8) & 255, (s >> 16) & 255, (s >>> 24) & 255, ...packLoadout(setup.players[0]), ...packLoadout(setup.players[1]));
      this.begin();
    }
    leave() {
      this.send(T.leave);
      this.playing = false;
    }
    close() {
      if (this.state === 'closed') return;
      const was = this.state;
      this.state = 'closed';
      clearInterval(this.knocking);
      if (this.pc) this.pc.close();
      if (this.relay) this.relay.close();
      if (was === 'open') this.on.close();
    }

    // ---- Partida em passo travado ----
    // Cada lado promete: "nada meu acontece antes do passo N". O outro pode avançar até N.
    begin() {
      this.playing = true;
      this.orders = new Map();
      this.promised = this.known = this.delay;
      this.known = 0;
      this.checks = new Map();
      this.differs = false;
      this.send(T.beat, ...u24(this.promised));
    }
    order(sim, c) {
      const tick = Math.max(sim.tick + this.delay, this.promised);
      const type = T[c.type];
      const args = c.type === 'merge' ? [c.from, c.to] : c.slot !== undefined ? [c.slot] : [];
      this.promised = tick;
      this.store(tick, { player: this.me, ...c });
      this.send(type, ...u24(tick), ...args);
    }
    store(tick, command) {
      if (!this.orders.has(tick)) this.orders.set(tick, []);
      this.orders.get(tick).push(command);
    }
    canStep(sim) {
      return this.known > sim.tick;
    }
    // Aplica as jogadas deste passo na mesma ordem nos dois computadores e avisa até onde já decidiu.
    before(sim) {
      const list = this.orders.get(sim.tick);
      if (list) {
        for (const player of [0, 1]) for (const c of list) if (c.player === player) sim.command(c);
        this.orders.delete(sim.tick);
      }
      if (sim.tick % 600 === 0 && sim.tick) {
        const sum = sim.checksum();
        this.compare(sim.tick, sum);
        this.send(T.check, ...u24(sim.tick), sum & 255, sum >> 8);
      }
      if (sim.tick + this.delay - this.promised >= this.beatEvery) {
        this.promised = sim.tick + this.delay;
        this.send(T.beat, ...u24(this.promised));
      }
    }
    compare(tick, sum) {
      if (!this.checks.has(tick)) this.checks.set(tick, sum);
      else {
        if (this.checks.get(tick) !== sum) this.differs = true;
        this.checks.delete(tick);
      }
    }

    receive(b) {
      this.received++;
      const type = b[0];
      if (type === T.hello) {
        this.partner = readLoadout(b.slice(1));
        this.on.hello(this);
      } else if (type === T.start && !this.host) {
        const n = 6 + ids().length;
        const players = [readLoadout(b.slice(5, 5 + n)), readLoadout(b.slice(5 + n))];
        if (!players[0] || !players[1]) return;
        this.begin();
        this.on.start({ seed: (b[1] | (b[2] << 8) | (b[3] << 16) | (b[4] << 24)) >>> 0, players });
      } else if (type === T.leave) {
        this.playing = false;
        this.on.leave(this);
      } else if (!this.playing) return;
      else if (type === T.check) this.compare(r24(b, 1), b[4] | (b[5] << 8));
      else if (type <= T.ping) {
        const tick = r24(b, 1);
        if (tick < this.known) return;
        this.known = tick;
        // O dono da jogada é sempre o outro jogador, diga o pacote o que disser.
        const player = 1 - this.me;
        if (type === T.merge) this.store(tick, { player, type: 'merge', from: b[4], to: b[5] });
        else if (type) this.store(tick, { player, type: NAMES[type], ...(b.length > 4 ? { slot: b[4] } : {}) });
      }
    }
  };
})();
