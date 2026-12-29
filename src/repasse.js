// Plano B da conexão: quando a rede não deixa os navegadores se falarem direto,
// as jogadas passam por servidores públicos de mensagens (MQTT por WebSocket).
// Cada mensagem é numerada e reenviada até o outro lado confirmar, então nada se perde nem chega em dobro.
(function () {
  const UB = (globalThis.UB = globalThis.UB || {});
  UB.RELAYS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
  const HI = 0;
  const YES = 1;
  const DATA = 2;
  const BYE = 3;
  const SILENCE = 90000; // sem notícias por tanto tempo, o outro lado caiu

  // ---- O mínimo do protocolo MQTT 3.1.1: entrar, assinar um canal, publicar e manter vivo ----
  const text = (s) => { const b = new TextEncoder().encode(s); return [b.length >> 8, b.length & 255, ...b]; };
  function packet(head, body) {
    const size = [];
    let n = body.length;
    do { size.push((n & 127) | (n > 127 ? 128 : 0)); n >>= 7; } while (n);
    return new Uint8Array([head, ...size, ...body]);
  }
  function broker(url, topic, onframe, onready) {
    let ws;
    let ready = false;
    let over = false;
    let tries = 0;
    let buffer = [];
    let retry;
    const beat = setInterval(() => { if (ready) ws.send(packet(0xc0, [])); }, 25000);
    const read = () => {
      while (buffer.length > 1) {
        let [size, shift, at] = [0, 0, 1];
        for (;;) {
          if (at >= buffer.length) return;
          const b = buffer[at++];
          size |= (b & 127) << shift;
          shift += 7;
          if (!(b & 128)) break;
          if (shift > 21) return ws.close();
        }
        if (buffer.length < at + size) return;
        const kind = buffer[0] >> 4;
        const body = buffer.slice(at, at + size);
        buffer = buffer.slice(at + size);
        if (kind === 2) {
          if (body[1]) return ws.close();
          ws.send(packet(0x82, [0, 1, ...text(topic), 0]));
        } else if (kind === 9) { ready = true; tries = 0; onready(); }
        else if (kind === 3) onframe(body.slice(2 + (body[0] << 8) + body[1]));
      }
    };
    const connect = () => {
      buffer = [];
      try { ws = new WebSocket(url, 'mqtt'); } catch { return; }
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => ws.send(packet(0x10, [...text('MQTT'), 4, 2, 0, 60, ...text('ub' + Math.random().toString(36).slice(2, 14))]));
      ws.onmessage = (e) => { for (const b of new Uint8Array(e.data)) buffer.push(b); read(); };
      ws.onclose = () => {
        ready = false;
        if (!over) retry = setTimeout(connect, Math.min(8000, 500 * 2 ** tries++));
      };
    };
    connect();
    return {
      get ready() { return ready; },
      publish(to, frame) {
        const p = packet(0x30, [...text(to), ...frame]);
        ws.send(p);
        return p.length;
      },
      close() {
        over = true;
        clearInterval(beat);
        clearTimeout(retry);
        if (ws) ws.close();
      },
    };
  }

  const u24 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];
  const r24 = (b, i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);

  // Tem a mesma cara de um canal WebRTC (readyState, send, close, onmessage, onclose).
  UB.Relay = class {
    // id: segredo que só os dois conhecem. me: 0 quem criou a sala, 1 quem entrou.
    constructor(id, me, onopen) {
      this.readyState = 'connecting';
      this.me = me;
      this.onopen = onopen;
      this.rtt = 0.3;
      this.bytes = 0;
      this.out = []; // ainda não confirmadas
      this.first = 0; // número da primeira de out
      this.next = 0; // próxima que espero receber
      this.owe = false; // devo uma confirmação
      this.wanted = false;
      this.lastSent = 0;
      this.heard = Date.now();
      this.turn = 0;
      this.to = `ultima-brasa/${id}/${1 - me}`;
      this.nets = UB.RELAYS.map((url) => broker(url, `ultima-brasa/${id}/${me}`, (f) => this.receive(f), () => this.wanted && this.greet()));
      this.timer = setInterval(() => this.tick(), 300);
      this.bye = () => this.frame([BYE]);
      addEventListener('pagehide', this.bye);
    }
    // Só quem criou a sala decide trocar para o repasse; o outro lado acompanha.
    start() {
      this.wanted = true;
      this.greet();
    }
    greet() {
      if (this.readyState !== 'connecting') return;
      this.greeted = Date.now();
      // Aqui vai pelos dois servidores: o amigo pode ter alcançado só um deles.
      for (const n of this.nets) if (n.ready) this.bytes += n.publish(this.to, [HI]);
    }
    frame(bytes, all) {
      const ready = this.nets.filter((n) => n.ready);
      if (!ready.length) return;
      this.lastSent = Date.now();
      for (const n of all ? ready : [ready[this.turn % ready.length]]) this.bytes += n.publish(this.to, bytes);
    }
    flush() {
      this.owe = false;
      const list = this.out.slice(0, 40);
      this.frame([DATA, ...u24(this.next), ...u24(this.first), ...list.flatMap((m) => [m.length, ...m])]);
    }
    send(bytes) {
      this.out.push([...bytes]);
      if (this.readyState === 'open') this.flush();
    }
    tick() {
      const now = Date.now();
      if (this.readyState === 'connecting') {
        if (this.wanted && now - this.greeted > 900) this.greet();
        return;
      }
      if (now - this.heard > SILENCE) return this.finish();
      const quiet = now - this.lastSent;
      if (this.out.length && quiet > 900) {
        this.turn++; // sem confirmação: tenta pelo outro servidor
        this.flush();
      } else if (this.owe || quiet > 5000) this.flush();
    }
    receive(b) {
      if (this.readyState === 'closed') return;
      this.heard = Date.now();
      this.bytes += b.length;
      if (b[0] === HI && this.me === 1) {
        this.frame([YES], true);
        this.open();
      } else if (b[0] === YES && this.me === 0 && this.wanted) {
        if (this.readyState === 'connecting') this.rtt = Math.min(1, (Date.now() - this.greeted) / 1000);
        this.open();
      } else if (b[0] === BYE) this.finish();
      else if (b[0] === DATA && this.readyState === 'open') {
        const ack = r24(b, 1);
        if (ack > this.first) {
          this.out.splice(0, ack - this.first);
          this.first = ack;
        }
        let n = r24(b, 4);
        for (let i = 7; i < b.length; n++) {
          const m = b.slice(i + 1, i + 1 + b[i]);
          i += 1 + b[i];
          if (n !== this.next) continue; // repetida, ou depois de um buraco que ainda será reenviado
          this.next++;
          this.owe = true;
          this.onmessage({ data: new Uint8Array(m).buffer });
          if (this.readyState !== 'open') return;
        }
        if (b.length > 7) this.owe = true;
      }
    }
    open() {
      if (this.readyState !== 'connecting') return;
      this.readyState = 'open';
      this.onopen(this);
      if (this.out.length) this.flush();
    }
    // O outro lado foi embora.
    finish() {
      if (this.readyState === 'closed') return;
      this.stop();
      if (this.onclose) this.onclose();
    }
    close() {
      if (this.readyState === 'closed') return;
      if (this.readyState === 'open') this.frame([BYE], true);
      this.stop();
    }
    stop() {
      this.readyState = 'closed';
      clearInterval(this.timer);
      removeEventListener('pagehide', this.bye);
      for (const n of this.nets) n.close();
    }
  };
})();
