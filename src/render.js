// Desenha a partida em 3D, com barras e textos numa camada 2D por cima. Lê a simulação, nunca a altera.
(function () {
  const UB = (globalThis.UB = globalThis.UB || {});
  const TAU = Math.PI * 2;
  const INK = '#2a1830';
  const FLAGS = ['#e8472b', '#ffd23f', '#37b98c', '#3fa9f5', '#ee6f9e'];
  const TILE_TOP = 0.16;
  const THEMES = {
    neve: { land: '#cddaf0', spots: ['#f6faff', '#c3d7f5'], edge: '#ffffff', path: ['#c9925f', '#dcab78', '#b57f4e'], tile: ['#e9b872', '#8f5c3a'], fog: '#c4d6f5', sky: [0.5, 0.56, 0.72], low: [0.34, 0.33, 0.44], props: ['pinheiro', 'pinheiro', 'cabana', 'lampiao', 'barril'] },
    lago: { land: '#8fd0dc', spots: ['#b4e6ea', '#6fb6cc'], edge: '#eafcff', path: ['#7f8cc4', '#9aa8dc', '#6b78ae'], tile: ['#d99a6c', '#7d4a3a'], fog: '#6fb4cc', sky: [0.46, 0.58, 0.68], low: [0.28, 0.36, 0.44], props: ['pinheiro', 'pedra', 'lampiao', 'pedra', 'barril'] },
    serra: { land: '#a78cc9', spots: ['#bca4d8', '#9076b6'], edge: '#efdcff', path: ['#c98a7a', '#dfa793', '#b07468'], tile: ['#b3b9de', '#5b5f94'], fog: '#8068ac', sky: [0.52, 0.48, 0.7], low: [0.34, 0.28, 0.42], props: ['cristal', 'pedra', 'cristal', 'lampiao', 'pinheiro'] },
    mata: { land: '#9fd08a', spots: ['#b6dd9c', '#82bb76'], edge: '#fff1cb', path: ['#c9925c', '#ddac76', '#b07c48'], tile: ['#d8b77a', '#7e6038'], fog: '#7fba7c', sky: [0.52, 0.6, 0.56], low: [0.32, 0.36, 0.28], props: ['copa', 'copa', 'cogumelo', 'pedra', 'copa'], air: null },
    sertao: { land: '#eec88a', spots: ['#f8dea8', '#dfb36e'], edge: '#fff2d0', path: ['#b5653c', '#cf8352', '#9a5230'], tile: ['#e6d39c', '#8a6236'], fog: '#f0cf98', sky: [0.58, 0.52, 0.46], low: [0.4, 0.32, 0.26], props: ['cacto', 'cacto', 'pedra', 'casinha', 'cacto'], air: null },
    praia: { land: '#35aebf', spots: ['#55c6d0', '#2898b0'], edge: '#f4ffff', path: ['#ecd096', '#f8e4b6', '#d4b274'], tile: ['#f0d9a0', '#a87848'], fog: '#5cc4d4', sky: [0.5, 0.6, 0.64], low: [0.32, 0.4, 0.42], props: ['coqueiro', 'coqueiro', 'jangada', 'coqueiro', 'pedra'], air: null },
    vulcao: { land: '#69505c', spots: ['#7b606a', '#584250'], edge: '#ff9040', path: ['#a88e8c', '#c4aaa4', '#8c7474'], tile: ['#d4b09c', '#6b4c54'], fog: '#7a444a', sky: [0.6, 0.46, 0.48], low: [0.42, 0.28, 0.28], props: ['rocha', 'rocha', 'vulcao', 'pedra', 'rocha'], air: 'brasa' },
    noite: { land: '#4a68a0', spots: ['#5878b2', '#3f5a90'], edge: '#cfe0ff', path: ['#a58a86', '#c0a49c', '#8c7272'], tile: ['#b9c4ea', '#525c96'], fog: '#33457c', sky: [0.46, 0.5, 0.74], low: [0.3, 0.3, 0.48], props: ['casinha', 'lampiao', 'balao', 'pinheiro', 'lampiao'], air: 'vagalume' },
  };
  const OWNER = { '-1': '#ffd23f', 0: '#35c9ae', 1: '#ff7fb0' };

  function hexPath(g, x, y, r) {
    g.beginPath();
    for (let i = 0; i < 6; i++) g.lineTo(x + Math.cos((i + 0.5) * TAU / 6) * r, y + Math.sin((i + 0.5) * TAU / 6) * r);
    g.closePath();
  }
  function mix(a, b, k) {
    const part = (c, i) => parseInt(c.slice(1 + i * 2, 3 + i * 2), 16);
    return '#' + [0, 1, 2].map((i) => Math.round(part(a, i) * (1 - k) + part(b, i) * k).toString(16).padStart(2, '0')).join('');
  }

  UB.Renderer = class {
    constructor(canvas3d, canvas) {
      this.canvas = canvas;
      this.g = canvas.getContext('2d');
      this.engine = new UB.Engine(canvas3d);
      this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const random = UB.rng(77);
      this.snow = Array.from({ length: 70 }, () => ({ x: random(), y: random(), v: 0.03 + random() * 0.05, r: 1 + random() * 1.8 }));
    }

    setBoard(board, me = 0) {
      this.board = board;
      this.me = me;
      this.key = '';
      this.effects = [];
      this.numbers = [];
      this.casts = [0, 1].map(() => ({ age: 9, wait: 0 }));
      this.attacks = board.slots.map(() => 0);
      this.aims = board.slots.map(() => 0);
      this.born = board.slots.map(() => ({ id: 0, age: 9 }));
      this.shake = 0;
      this.built = false;
    }

    celebrate() {
      for (let i = 0; i < 120; i++) this.effects.push({ type: 'confetti', life: 1.6 + Math.random() * 1.4, age: 0, x: Math.random(), w: Math.random() * 6, v: 0.25 + Math.random() * 0.3, color: FLAGS[i % 5] });
    }

    // ---- Câmera ----
    // O enquadramento é ajustado para o tabuleiro inteiro caber entre os painéis.
    // Em telas altas a câmera gira de lado, para os hexágonos continuarem grandes.
    fit(w, h, ratio) {
      const b = this.board;
      const { mat } = UB;
      this.turn = h > w * 1.1 ? Math.PI / 2 : 0;
      const c = [(b.minX + b.maxX) / 2, 0, (b.minY + b.maxY) / 2];
      const [far, high] = [22, 20.5];
      this.eye = [c[0] + Math.sin(this.turn) * far, high, c[2] + Math.cos(this.turn) * far];
      const base = mat.mul(mat.perspective(0.5, w / h, 5, 90), mat.look(this.eye, c));
      this.view = base;
      this.size = [2, 2];
      const pts = [];
      // Palanques são largos: contam pelas bordas.
    const edges = b.heroes.flatMap((s) => [-0.85, 0.85].flatMap((o) => [{ x: s.x + o, y: s.y }, { x: s.x, y: s.y + o }]));
    for (const s of [...b.slots, ...edges, ...b.heroes, ...b.lanes.flatMap((l) => l.points)]) for (const y of [-0.1, b.heroes.includes(s) ? 2 : 0.85]) pts.push(this.P(s.x, s.y, y));
      const [x0, x1, y0, y1] = [Math.min(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.y))];
      const tall = this.turn > 0;
      const pad = { top: (tall ? 158 : 60) * ratio, bottom: (tall ? 176 : 96) * ratio, left: (tall ? 14 : 24) * ratio, right: (tall ? 14 : w / ratio > 760 ? 222 : 24) * ratio }; // à direita fica o painel da carta
      const [boxW, boxH] = [w - pad.left - pad.right, h - pad.top - pad.bottom];
      const k = Math.min(boxW / ((x1 - x0) / 2 * w), boxH / ((y1 - y0) / 2 * h));
      const midX = pad.left + boxW / 2;
      const midY = pad.top + boxH / 2;
      const dx = (midX / w) * 2 - 1 - ((x0 + x1) / 2 - 1) * k;
      const dy = 1 - (midY / h) * 2 - (1 - (y0 + y1) / 2) * k;
      this.view = mat.mul(new Float32Array([k, 0, 0, 0, 0, k, 0, 0, 0, 0, 1, 0, dx, dy, 0, 1]), base);
      this.size = [w, h];
      this.center = c;
      const [p, q] = [this.P(c[0], c[2]), this.P(c[0] + Math.cos(this.turn), c[2] - Math.sin(this.turn))];
      this.S = Math.hypot(q.x - p.x, q.y - p.y);
      // Do pixel de volta ao chão: inverso da projeção restrita ao plano dos hexágonos.
      const v = this.view;
      const m = [v[0], v[8], v[12] + v[4] * TILE_TOP, v[1], v[9], v[13] + v[5] * TILE_TOP, v[3], v[11], v[15] + v[7] * TILE_TOP];
      const [a, d, e, f, i, j, l, n, o] = m;
      this.back = [i * o - j * n, e * n - d * o, d * j - e * i, j * l - f * o, a * o - e * l, e * f - a * j, f * n - i * l, d * l - a * n, a * i - d * f];
    }
    P(x, y, up = 0) {
      const v = this.view;
      const w = v[3] * x + v[7] * up + v[11] * y + v[15];
      return { x: ((v[0] * x + v[4] * up + v[8] * y + v[12]) / w * 0.5 + 0.5) * this.size[0], y: (0.5 - (v[1] * x + v[5] * up + v[9] * y + v[13]) / w * 0.5) * this.size[1] };
    }
    toBoard(event) {
      const r = this.canvas.getBoundingClientRect();
      const k = this.canvas.width / r.width;
      const [X, Y] = [(event.clientX - r.left) * k, (event.clientY - r.top) * k];
      const [nx, ny] = [(X / this.size[0]) * 2 - 1, 1 - (Y / this.size[1]) * 2];
      const b = this.back;
      const w = b[6] * nx + b[7] * ny + b[8];
      return { x: (b[0] * nx + b[1] * ny + b[2]) / w, y: (b[3] * nx + b[4] * ny + b[5]) / w, X, Y };
    }
    // Aceita clique no hexágono ou no corpo de quem está em cima dele.
    slotAt(p, units) {
      let best = -1;
      let nearest = 0.56;
      this.board.slots.forEach((s, i) => {
        let d = Math.hypot(s.x - p.x, s.y - p.y);
        if (units[i]) {
          const q = this.P(s.x, s.y, 0.45);
          d = Math.min(d, Math.hypot(q.x - p.X, (q.y - p.Y) * 0.8) / this.S + 0.14);
        }
        if (d < nearest) [best, nearest] = [i, d];
      });
      return best;
    }

    // Herói no palanque debaixo do ponteiro, ou -1.
    heroAt(p) {
      return this.board.heroes.findIndex((s) => [0.6, 1, 1.4].some((up) => {
        const q = this.P(s.x, s.y, up);
        return Math.hypot(q.x - p.X, q.y - p.Y) < this.S * 0.62;
      }));
    }

    addEvent(e, sim) {
      this.cheer(e, sim);
      if (e.type === 'hit') return this.number(e);
      if (e.type === 'shot' || e.type === 'income' || e.type === 'trap') this.attacks[e.slot] = 1;
      if (e.type === 'shot') {
        const s = this.board.slots[e.slot];
        this.aims[e.slot] = Math.atan2(e.x - s.x, e.y - s.y);
      }
      // As bombinhas não tremem a tela: tremida forte é só perigo.
      const jolt = { leak: 0.35, phase: 0.22, revive: 0.12 }[e.type] || (e.type === 'kill' && e.boss ? 0.2 : 0);
      if (!this.calm) this.shake = Math.max(this.shake, jolt);
      const at = e.slot !== undefined ? { sx: this.board.slots[e.slot].x, sy: this.board.slots[e.slot].y } : {};
      const life = { shot: e.crit ? 0.6 : 0.26, trap: 0.35, boom: 0.4, kill: e.boss ? 1.1 : 0.5, leak: 0.8, summon: 0.35, merge: 0.6, income: 0.9, freeze: 0.5, phase: 0.8, gift: 0.8, ping: 2.2, twin: 1, revive: 0.8 }[e.type];
      if (life && this.effects.length < 260) this.effects.push({ life, age: 0, ...at, ...e });
    }

    // ---- Números de dano ----
    number(e) {
      // Golpes seguidos no mesmo inimigo somam num número só, que cresce.
      const same = this.numbers.find((n) => n.id === e.id && n.age < 0.16 && !n.crit === !e.crit);
      if (same) {
        same.amount += e.amount;
        same.age = 0.04;
        return;
      }
      if (this.numbers.length >= 48) this.numbers.shift();
      this.numbers.push({ ...e, age: 0, life: e.crit ? 0.8 : 0.5, side: Math.random() - 0.5 });
    }

    // Golpe normal: número pequeno ao lado do inimigo. Só o crítico ganha destaque, e contido.
    drawNumber(n) {
      const { g, S } = this;
      const k = n.age / n.life;
      const punch = !n.crit || this.calm ? 1 : 1 + Math.max(0, 1 - n.age / 0.12) * 0.35;
      const size = Math.max(S * (n.crit ? 0.38 : 0.22), (n.crit ? 14 : 9) * Math.min(devicePixelRatio || 1, 1.75)) * punch;
      const p = this.P(n.x, n.y, 0.55 + k * 0.35);
      const x = p.x + n.side * S * 0.5;
      g.globalAlpha = Math.max(0, Math.min(1, 2.4 - k * 2.4)) * (n.owner === this.me ? 1 : 0.7);
      const value = n.amount >= 10000 ? `${Math.round(n.amount / 1000)}k` : String(Math.round(n.amount));
      this.text(n.crit ? value + '!' : value, x, p.y, size, n.crit ? '#ffd21f' : n.burn ? '#ff9a2e' : n.trap ? '#ffe9a0' : '#ffffff');
      g.globalAlpha = 1;
    }

    // Placa com o dano por segundo que a carta está causando agora.
    meter(sim, ui) {
      const { g, S } = this;
      const size = Math.max(S * 0.25, 10 * Math.min(devicePixelRatio || 1, 1.75));
      sim.units.forEach((u, i) => {
        const dps = u && ui.dps.get(u.id);
        if (!dps || dps < 1) return;
        const s = this.board.slots[i];
        const p = this.P(s.x, s.y + 0.42, TILE_TOP);
        const value = `${dps >= 10000 ? Math.round(dps / 1000) + 'k' : Math.round(dps)}/s`;
        g.font = `900 ${size}px "Arial Rounded MT Bold", "Trebuchet MS", sans-serif`;
        const w = g.measureText(value).width + size * 0.7;
        g.fillStyle = INK;
        g.globalAlpha = 0.85;
        g.beginPath();
        g.roundRect(p.x - w / 2, p.y - size * 0.62, w, size * 1.24, size);
        g.fill();
        g.globalAlpha = 1;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = u.owner === this.me ? '#ffe27a' : '#d9d2ee';
        g.fillText(value, p.x, p.y + size * 0.06);
        g.textBaseline = 'alphabetic';
      });
    }

    // ---- Passiva dos heróis ----
    // O herói comemora quando a ajuda dele acabou de valer, no máximo de tantos em tantos segundos.
    cheer(e, sim) {
      if (!['wave', 'shot', 'income', 'summon', 'kill'].includes(e.type)) return;
      const unit = e.slot !== undefined ? sim.units[e.slot] : null;
      const owner = e.type === 'kill' ? e.owner : unit ? unit.owner : null;
      sim.players.forEach((p, i) => {
        const cast = this.casts[i];
        if (e.type !== 'wave') {
          const { help } = UB.HEROES[p.hero];
          const fits = unit && (!help.tags || help.tags.includes(UB.CARDS[unit.type].tag));
          const used = p.hero === 'tiao' ? e.type === 'summon'
            : p.hero === 'capivara' ? e.type === 'income' || e.type === 'kill'
              : p.hero === 'curupira' ? e.type === 'shot' && e.crit
                : e.type === 'shot' && fits;
          if (owner !== i || !used || cast.wait > 0) return;
        }
        cast.age = 0;
        cast.wait = p.hero === 'tiao' ? 2.5 : 6;
      });
    }

    castFx(sim, s, i, k, t) {
      const e = this.engine;
      const id = sim.players[i].hero;
      const { help } = UB.HEROES[id];
      const cards = sim.units.flatMap((u, n) => (u && u.owner === i && (!help.tags || help.tags.includes(UB.CARDS[u.type].tag)) ? [this.board.slots[n]] : []));
      const fade = 1 - k;
      const orb = (shape, color, x, up, y, size, tall = 1) => e.add(shape, color, [x, up, y], [size, size * tall, size], [0, t * 4, 0], 0.9);
      // Faíscas em arco, do palanque até cada carta ajudada.
      const beam = (shape, colors, size, high = 1.6) => cards.forEach((c, n) => {
        for (let j = 0; j < 4; j++) {
          const q = Math.min(1, Math.max(0, k * 1.7 - j * 0.09 - (n % 3) * 0.04));
          if (q > 0 && q < 1) orb(shape, colors[(n + j) % colors.length], s.x + (c.x - s.x) * q, 1.4 - q * 0.9 + Math.sin(q * Math.PI) * high, s.y + (c.y - s.y) * q, size * (1 - j * 0.18));
          else if (q >= 1 && !j) this.ringAt(c.x, c.y, 0.3 + k * 0.35, colors[0], fade, 0.3, 0.6);
        }
      });
      const around = (count, radius, fn) => { for (let j = 0; j < count; j++) fn(j, (j / count) * TAU, radius); };
      this.ringAt(s.x, s.y, 0.8 + k * 1.1, UB.HEROES[id].color, fade, 0.66, 1.4);
      if (id === 'brasa') {
        around(14, 0.7, (j, w, r) => orb('ball', ['#ff4f24', '#ff8a24', '#ffd23f'][j % 3], s.x + Math.cos(w) * r, 0.6 + ((k * 2 + j / 14) % 1) * 2, s.y + Math.sin(w) * r, 0.3 * fade, 1.6));
        beam('ball', ['#ff6a24', '#ffc23a'], 0.24);
      } else if (id === 'fole') {
        for (let j = 0; j < 3; j++) this.ringAt(s.x, s.y, ((k * 2 + j / 3) % 1) * 2.6, j % 2 ? '#ffffff' : '#35e0a8', fade, 0.7, 0.7);
        beam('gem', ['#35e0a8', '#ffffff', '#ffd23f'], 0.22);
      } else if (id === 'capivara') {
        for (let j = 0; j < 18; j++) {
          const q = (k * 1.6 + j / 18) % 1;
          orb('gem', j % 3 ? '#ffd23f' : '#ff9a2e', s.x + Math.cos(j * 2.4) * q * 1.3, 1.2 + Math.sin(q * Math.PI) * 1.6, s.y + Math.sin(j * 2.4) * q * 1.3, 0.24 * fade + 0.05, 1.3);
        }
      } else if (id === 'guara') {
        this.ringAt(s.x, s.y, k * 9, '#9fe6ff', fade, 0.3, 0.8);
        for (const m of sim.enemies.slice(0, 40)) orb('gem', '#c9f6ff', m.x, 0.9 + Math.sin(t * 8 + m.id) * 0.1, m.y, 0.2 * fade, 1.5);
      } else if (id === 'tiao') {
        for (let j = 0; j < 14; j++) {
          const q = (k * 1.5 + j / 14) % 1;
          orb('gem', j % 2 ? '#ff8a1f' : '#ffe27a', s.x + Math.cos(j * 2.4) * 0.8, 3 - q * 2.4, s.y + Math.sin(j * 2.4) * 0.8, 0.22 * fade + 0.04, 1.3);
        }
      } else if (id === 'luneta') {
        around(8, 0.5 + k, (j, w, r) => orb('gem', '#fff6b0', s.x + Math.cos(w + t * 3) * r, 1.4 + Math.sin(w * 2 + t * 5) * 0.3, s.y + Math.sin(w + t * 3) * r, 0.24 * fade, 1.4));
        for (const c of cards) this.ringAt(c.x, c.y, k * 1.5, '#8fb2ff', fade, 0.3, 0.5);
      } else if (id === 'curupira') {
        for (let j = 0; j < 20; j++) {
          const w = j * 1.3 + t * 9;
          const r = 0.35 + (j / 20) * 0.8;
          e.add('orb', j % 4 ? '#5fd060' : '#ff8a24', [s.x + Math.cos(w) * r, 0.7 + (j / 20) * 2, s.y + Math.sin(w) * r], [0.24 * fade, 0.06, 0.13 * fade], [0, -w, 0.4], 0.6);
        }
        beam('orb', ['#5fd060', '#ffe04a'], 0.2, 1);
      } else if (id === 'jaci') {
        for (let j = -1; j <= 1; j++) e.add('box', j ? '#ffb52e' : '#fff0a0', [s.x + j * 0.4, 2.3 - k * 1.6, s.y + 0.7], [0.12 * fade + 0.02, 1.4 * fade, 0.08], [0, this.turn, 0.6], 1);
        beam('cone', ['#ffb52e', '#2a1830'], 0.26, 0.9);
      } else {
        for (let j = 0; j < 5; j++) this.ringAt(s.x, s.y, 0.9 - j * 0.1, FLAGS[j], fade, 0.8 + ((k + j / 5) % 1) * 2, 0.8);
        beam('orb', FLAGS, 0.24, 2.2);
      }
    }

    // ---- Cenário fixo ----
    build() {
      this.built = true;
      const e = this.engine;
      const b = this.board;
      const T = THEMES[b.theme];
      const random = UB.rng(11);
      const M = 7;
      this.area = [b.minX - M, b.minY - M, b.maxX - b.minX + M * 2, b.maxY - b.minY + M * 2];
      e.layers.floor = null;

      // Chão pintado visto de cima: manchas, trilha com borda e sombra macia sob os hexágonos.
      const paint = document.createElement('canvas');
      paint.width = 2048;
      paint.height = 1536;
      const g = paint.getContext('2d');
      const [kx, ky] = [2048 / this.area[2], 1536 / this.area[3]];
      g.fillStyle = T.land;
      g.fillRect(0, 0, 2048, 1536);
      g.setTransform(kx, 0, 0, ky, -this.area[0] * kx, -this.area[1] * ky);
      g.lineJoin = g.lineCap = 'round';
      for (let i = 0; i < 90; i++) {
        g.globalAlpha = 0.35;
        g.fillStyle = T.spots[i % 2];
        g.beginPath();
        g.ellipse(this.area[0] + random() * this.area[2], this.area[1] + random() * this.area[3], 0.4 + random() * 1.4, 0.3 + random() * 0.8, random() * 3, 0, TAU);
        g.fill();
      }
      g.globalAlpha = 1;
      // Cada cenário tem o seu marco: lago, lava, mata fechada, cristais, casario ou cactos.
      const liquid = { water: ['#eafcff', '#3fa8d0', '#7fd4ea'], lava: ['#3a1c24', '#ff5a1f', '#ffc23a'] }[b.kind];
      for (const [i, layer] of [[0, 0.78], [1, 0.66]]) {
        g.fillStyle = liquid ? liquid[i] : i ? T.spots[1] : T.edge;
        for (const o of b.block) {
          hexPath(g, o.x, o.y, liquid ? layer : layer - 0.1);
          g.fill();
        }
      }
      if (liquid) {
        g.fillStyle = liquid[2];
        for (const o of b.block) for (let i = 0; i < 4; i++) {
          g.beginPath();
          g.ellipse(o.x + (random() - 0.5) * 0.7, o.y + (random() - 0.5) * 0.6, 0.1 + random() * 0.14, 0.04 + random() * 0.04, 0, 0, TAU);
          g.fill();
        }
      }
      const trail = (color, width, dy = 0) => {
        g.strokeStyle = color;
        g.lineWidth = width;
        for (const lane of b.lanes) {
          g.beginPath();
          for (const p of lane.points) g.lineTo(p.x, p.y + dy);
          g.stroke();
        }
      };
      trail(T.edge, 1.14);
      trail(T.path[2], 0.94);
      trail(T.path[0], 0.88, 0.05);
      trail(T.path[1], 0.66, 0.05);
      for (const lane of b.lanes) {
        for (let d = 0.2; d < lane.length; d += 0.16) {
          const p = lane.at(d);
          g.fillStyle = random() < 0.5 ? T.path[0] : T.path[2];
          g.globalAlpha = 0.5;
          g.beginPath();
          g.ellipse(p.x + (random() - 0.5) * 0.7, p.y + (random() - 0.5) * 0.7, 0.04 + random() * 0.07, 0.03 + random() * 0.05, random() * 3, 0, TAU);
          g.fill();
        }
      }
      // Setas discretas mostram de onde cada wave vem e para onde vai.
      g.globalAlpha = 0.5;
      g.lineWidth = 0.09;
      g.strokeStyle = T.edge;
      for (const lane of b.lanes) {
        for (let d = 1.4; d < lane.length - 0.8; d += 2.4) {
          const [p, q] = [lane.at(d), lane.at(d + 0.18)];
          const w = Math.atan2(q.y - p.y, q.x - p.x);
          g.beginPath();
          for (const s of [2.4, 0, -2.4]) g.lineTo(q.x + (s ? Math.cos(w + s) * 0.24 : 0), q.y + (s ? Math.sin(w + s) * 0.24 : 0));
          g.stroke();
        }
      }
      g.globalAlpha = 1;
      e.setPaint(paint);

      e.clear('still');
      e.target('still');
      for (const s of b.slots) {
        // O terreno inteiro leva a cor do dono: verde de um lado, rosa do outro.
        const duo = b.players > 1;
        const [top, side] = duo ? [mix(T.tile[0], OWNER[s.owner], 0.5), mix(T.tile[1], OWNER[s.owner], 0.35)] : T.tile;
        e.add('hex', mix(side, INK, 0.25), [s.x, TILE_TOP / 2 - 0.05, s.y], [1.16, TILE_TOP + 0.02, 1.16], null, 0, 0.1);
        e.add('hex', side, [s.x, TILE_TOP - 0.035, s.y], [1.12, 0.05, 1.12], null, 0, 0.2);
        e.add('hex', top, [s.x, TILE_TOP - 0.02, s.y], [0.96, 0.05, 0.96], null, 0, 0.12);
      }
      // Cerquinha na divisa dos dois lados.
      if (b.players > 1) for (const s of b.slots) for (const o of b.slots) {
        if (s.owner !== 0 || o.owner !== 1 || Math.hypot(s.x - o.x, s.y - o.y) > 1.05) continue;
        e.add('box', '#fff4dc', [(s.x + o.x) / 2, TILE_TOP + 0.07, (s.y + o.y) / 2], [0.09, 0.2, 0.6], [0, -Math.atan2(o.y - s.y, o.x - s.x), 0], 0.15, 0.3);
      }
      // Portais das duas entradas, com a cor de quem defende aquele lado.
      b.lanes.forEach((lane, i) => {
        const [p, q] = [lane.at(0), lane.at(0.4)];
        const w = Math.atan2(q.x - p.x, q.y - p.y);
        e.group([p.x, 0, p.y], [0, w, 0], 1, () => {
          for (const s of [-1, 1]) {
            e.add('cyl', '#6f6a92', [s * 0.52, 0.5, 0], [0.24, 1.0, 0.24], null, 0, 0.1);
            e.add('gem', b.players > 1 ? OWNER[i] : '#8ff0ff', [s * 0.52, 1.18, 0], [0.24, 0.4, 0.24], null, 0.55, 1);
          }
          e.add('box', '#6f6a92', [0, 1.0, 0], [1.3, 0.2, 0.28], null, 0, 0.1);
        });
      });
      for (let i = 0; i < 9; i++) e.add('ball', i % 2 ? '#9a93b0' : '#b3acc6', [b.fire.x + Math.cos(i * TAU / 9) * 0.46, 0.07, b.fire.y + Math.sin(i * TAU / 9) * 0.46], [0.27, 0.2, 0.25], [0, i, 0], 0, 0.1);
      for (let i = 0; i < 3; i++) e.add('cyl', '#7a4a32', [b.fire.x, 0.12, b.fire.y], [0.15, 0.72, 0.15], [Math.PI / 2, i * 1.05, 0], 0, 0.1);
      for (const s of b.heroes) {
        // Palanque: hexágono maior e mais alto que as casas, com degrau e friso dourado.
        e.add('hex', '#6b4a7c', [s.x, 0.1, s.y], [1.76, 0.24, 1.76], null, 0, 0.1);
        e.add('hex', '#8f5c3a', [s.x, 0.34, s.y], [1.52, 0.46, 1.52], null, 0, 0.1);
        e.add('hex', '#ffc83f', [s.x, 0.56, s.y], [1.6, 0.07, 1.6], null, 0.08, 1);
        e.add('hex', b.players > 1 ? OWNER[b.heroes.indexOf(s)] : '#e8472b', [s.x, 0.6, s.y], [1.4, 0.06, 1.4], null, 0, 0.1);
      }
      const deco = { houses: ['cabana', 'casinha'], forest: ['copa', 'pinheiro'], crystal: ['cristal', 'cristal'], cactus: ['cacto', 'pedra'] }[b.kind];
      b.block.forEach((o, i) => {
        // Na água e na lava vai só um marco ou outro, para o líquido aparecer.
        const name = deco ? deco[i % deco.length] : i % 4 ? null : b.theme === 'vulcao' ? 'vulcao' : b.theme === 'praia' ? 'jangada' : 'pedra';
        if (name) e.group([o.x, deco ? 0 : 0.02, o.y], [0, (random() - 0.5) * 0.9, 0], deco ? 0.68 + random() * 0.14 : 0.95, () => UB.model.prop(e, name));
      });
      const busy = [...b.slots, ...b.heroes, b.fire, ...b.block];
      for (const lane of b.lanes) for (let d = 0; d < lane.length; d += 0.4) busy.push(lane.at(d));
      const props = [];
      for (let i = 0; i < 1400 && props.length < 34; i++) {
        const spot = { x: b.minX - 5 + random() * (b.maxX - b.minX + 10), y: b.minY - 5 + random() * (b.maxY - b.minY + 9) };
        // Na frente do tabuleiro sobra mais espaço, para nada tampar as cartas.
        if (busy.some((o) => Math.hypot(o.x - spot.x, (o.y - spot.y) * (o.y < spot.y ? 0.55 : 1)) < 1.6)) continue;
        if (props.some((o) => Math.hypot(o.x - spot.x, o.y - spot.y) < 1.05)) continue;
        props.push({ ...spot, name: T.props[Math.floor(random() * T.props.length)] });
      }
      for (const o of props) e.group([o.x, 0, o.y], [0, (random() - 0.5) * 0.9, 0], 0.85 + random() * 0.5, () => UB.model.prop(e, o.name));
      // Bandeirinhas de arraial atrás do campo.
      const y = b.minY - 3.1;
      for (let x = b.minX; x < b.maxX - 1; x += 4) {
        e.add('cyl', '#7a4a32', [x, 0.8, y], [0.1, 1.6, 0.1]);
        for (let i = 1; i < 9; i++) {
          const k = i / 9;
          e.add('cone', FLAGS[(i + Math.round(x)) % 5 < 0 ? 0 : Math.abs(i + Math.round(x)) % 5], [x + k * 4, 1.5 - Math.sin(k * Math.PI) * 0.35, y], [0.26, 0.28, 0.04], [Math.PI, 0, 0]);
        }
      }
      e.target('live');
    }

    draw(sim, ui, dt) {
      const { canvas, g, engine: e } = this;
      const ratio = Math.min(devicePixelRatio || 1, 1.75);
      const w = Math.round(canvas.clientWidth * ratio);
      const h = Math.round(canvas.clientHeight * ratio);
      if (!w || !h || !this.board) return;
      if (this.key !== `${w}x${h}`) {
        this.key = `${w}x${h}`;
        canvas.width = e.canvas.width = w;
        canvas.height = e.canvas.height = h;
        this.fit(w, h, ratio);
      }
      if (!this.built) this.build();
      const t = ui.clock;
      this.attacks = this.attacks.map((a) => Math.max(0, a - dt * 4.5));
      this.shake = Math.max(0, this.shake - dt * 0.5);
      sim.units.forEach((u, i) => {
        const b = this.born[i];
        if (u && u.id !== b.id) this.born[i] = { id: u.id, age: 0 };
        else b.age += dt;
      });
      this.effects = this.effects.filter((f) => (f.age += dt) < f.life);
      this.numbers = this.numbers.filter((n) => (n.age += dt) < n.life);
      for (const c of this.casts) {
        c.age += dt;
        c.wait -= dt;
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, w, h);
      g.lineJoin = g.lineCap = 'round';

      e.clear('live');
      e.clear('clear');
      e.target('live');
      this.marks(sim, ui, t);
      sim.units.forEach((u, i) => { if (u && !(ui.drag && ui.drag.slot === i)) this.unit(sim, u, i, t); });
      this.board.heroes.forEach((s, i) => this.hero(sim, s, i, t));
      for (const o of sim.traps) this.trap(o, t);
      for (const m of sim.enemies) this.enemy(m, t, sim);
      this.fire(sim, t);
      if (ui.drag && sim.units[ui.drag.slot]) {
        const u = sim.units[ui.drag.slot];
        e.group([ui.drag.x, 0.45, ui.drag.y], [0, this.turn, Math.sin(t * 9) * 0.08], 0.85, () => UB.model.unit(e, u.type, t));
      }
      for (const f of this.effects) this.effect3d(f, f.age / f.life, t);

      const s = this.shake;
      const view = s ? UB.mat.mul(new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, Math.sin(t * 71) * s * 0.04, Math.cos(t * 59) * s * 0.05, 0, 1]), this.view) : this.view;
      const T = THEMES[this.board.theme];
      const f = this.board.fire;
      e.render({
        view, eye: this.eye, center: this.center, reach: (this.board.maxX - this.board.minX) * 0.62, area: this.area,
        fire: [f.x, 0.8, f.y], fireOn: (0.5 + 0.5 * sim.lives / UB.RULES.lives) * (1 + Math.sin(t * 11) * 0.08), sky: T.sky, ground: T.low, fog: UB.rgb(T.fog),
      });

      // ---- Camada 2D ----
      this.meter(sim, ui);
      for (const m of sim.enemies) this.bar(m);
      for (const x of this.effects) this.effect2d(x, x.age / x.life);
      for (const n of this.numbers) this.drawNumber(n);
      this.board.heroes.forEach((s, i) => {
        const c = sim.players[i] && this.casts[i];
        if (!c || c.age >= 1.4) return;
        const p = this.P(s.x, s.y, 2.7 + c.age * 0.25);
        const shout = { brasa: '+Damage!', fole: '+Tempo!', capivara: '+Embers!', guara: 'Slow!', tiao: 'Discount!', luneta: '+Range!', curupira: 'Crits!', jaci: 'Hunt!', aurora: 'Party!' }[sim.players[i].hero];
        g.globalAlpha = Math.min(1, (1.4 - c.age) * 3);
        this.text(shout, p.x, p.y, this.S * (0.46 + Math.max(0, 0.2 - c.age) * 1.5), UB.HEROES[sim.players[i].hero].color);
        g.globalAlpha = 1;
      });
      // O ar de cada mapa: neve cai, fagulhas sobem e vaga-lumes piscam.
      if (T.air !== null) {
        g.fillStyle = { brasa: '#ff9a3acc', vagalume: '#fff08a' }[T.air] || '#ffffffcc';
        for (const o of this.snow) {
          const y = T.air === 'brasa' ? 1 - ((o.y + t * o.v) % 1) : T.air === 'vagalume' ? o.y + Math.sin(t * 0.6 + o.x * 20) * 0.02 : (o.y + t * o.v) % 1;
          if (T.air === 'vagalume') g.globalAlpha = Math.max(0, Math.sin(t * 1.5 + o.x * 40)) * 0.8;
          g.beginPath();
          g.arc(((o.x + Math.sin(t * 0.5 + o.y * 9) * 0.01) % 1) * w, y * h, o.r * ratio, 0, TAU);
          g.fill();
        }
        g.globalAlpha = 1;
      }
    }

    ringAt(x, y, r, color, alpha, up = TILE_TOP + 0.03, thick = 1) {
      const e = this.engine;
      e.target('clear').alpha = alpha;
      e.add('ring', color, [x, up, y], [r * 2, thick, r * 2], null, 0.7);
      e.alpha = 1;
      e.target('live');
    }

    marks(sim, ui, t) {
      const e = this.engine;
      const active = ui.drag ? ui.drag.slot : null;
      const shown = active ?? ui.hover ?? (ui.info && ui.info.slot !== undefined ? ui.info.slot : null);
      const plate = (i, color, alpha) => {
        const s = this.board.slots[i];
        e.target('clear').alpha = alpha;
        e.add('hex', color, [s.x, TILE_TOP + 0.02, s.y], [1.0, 0.03, 1.0], null, 0.8);
        e.alpha = 1;
        e.target('live');
      };
      if (ui.info && ui.info.slot !== undefined && ui.info.slot !== active) plate(ui.info.slot, '#7fdcff', 0.5);
      this.board.slots.forEach((s, i) => {
        if (active !== null && sim.canMerge(this.me, active, i)) plate(i, '#ffffff', 0.7 + Math.sin(t * 6) * 0.15);
        else if (i === active || i === ui.hover) plate(i, sim.canUse(this.me, i) ? '#ffffff' : '#ff5a4a', 0.45);
      });
      for (const o of ui.waiting) plate(o.slot, UB.CARDS[o.card].color, 0.5 + Math.sin(t * 12) * 0.2);
      if (shown === null || !sim.canUse(this.me, shown)) return;
      const p = sim.players[this.me];
      const unit = sim.units[shown] || { type: p.queue[0], level: 1, owner: this.me };
      const s = this.board.slots[shown];
      const range = sim.rangeOf(unit);
      if (range) {
        e.target('clear').alpha = 0.95;
        e.add('aro', '#ffffff', [s.x, 0.2, s.y], [range * 2, range * 2, range * 2], null, 0.8);
        e.target('clear').alpha = 0.12;
        e.add('cyl', UB.CARDS[unit.type].color, [s.x, 0.18, s.y], [range * 2, 0.02, range * 2], null, 0.8);
        e.alpha = 1;
        e.target('live');
      }
      if (!sim.units[shown] && p.coins >= sim.cost(this.me)) {
        e.target('clear').alpha = 0.55;
        e.group([s.x, TILE_TOP, s.y], [0, this.turn, 0], 0.68, () => UB.model.unit(e, unit.type, t));
        e.alpha = 1;
        e.target('live');
      }
    }

    unit(sim, u, i, t) {
      const e = this.engine;
      const s = this.board.slots[i];
      const a = this.attacks[i];
      // A base diz o nível: cinza, verde, azul, roxo, vermelho e amarelo.
      const { color } = UB.LEVELS[u.level];
      e.add('cyl', '#2a1830', [s.x, TILE_TOP + 0.01, s.y], [0.93, 0.05, 0.93]);
      e.add('cyl', color, [s.x, TILE_TOP + 0.03, s.y], [0.85, 0.06, 0.85], null, u.level > 1 ? 0.45 : 0.1);
      if (u.level > 1) this.ringAt(s.x, s.y, 0.47 + Math.sin(t * 3 + i) * 0.015, color, 0.55, TILE_TOP + 0.07, 0.8);
      const k = Math.min(1, this.born[i].age / 0.45);
      const land = k < 1 ? Math.sin(k * Math.PI * 3) * (1 - k) * 0.25 : 0;
      const pop = k < 1 && u.level > 1 ? 0.3 + 0.7 * k + Math.sin(k * Math.PI) * 0.4 : 1;
      const drop = k < 1 && u.level === 1 ? 2.2 * Math.max(0, 1 - k * 2.6) : 0;
      const size = (0.64 + u.level * 0.025) * (1 + sim.growthOf(u) * 0.2) * pop;
      const reach = Math.sin(a * Math.PI) * (['palmo', 'bumba', 'carranca', 'caramelo'].includes(u.type) ? 0.26 : 0.05);
      // Vira para o alvo ao atacar, sem nunca dar as costas para quem joga.
      let yaw = this.aims[i] - this.turn;
      yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
      yaw = Math.max(-1.1, Math.min(1.1, yaw)) * Math.min(1, a * 2.5);
      e.group([s.x + Math.sin(this.aims[i]) * reach, TILE_TOP + drop, s.y + Math.cos(this.aims[i]) * reach], [0, this.turn + yaw + (k < 1 && u.level > 1 ? (1 - k) * 7 : 0), 0], [size * (1 + land), size * (1 - land), size * (1 + land)], () => UB.model.unit(e, u.type, t + i * 1.3, a));
      if (u.level >= 5) for (let n = 0; n < 3; n++) {
        const w = t * 1.8 + n * TAU / 3;
        e.add('orb', color, [s.x + Math.cos(w) * 0.45, 0.4 + Math.sin(t * 3 + n) * 0.12, s.y + Math.sin(w) * 0.45], [0.06, 0.06, 0.06], null, 1);
      }
      if (sim.frozen[i] > 0) {
        e.target('clear').alpha = 0.62;
        e.add('box', '#8fe4ff', [s.x, 0.55, s.y], [0.66, 0.78, 0.62], [0, 0.3, 0.05], 0.2, 1);
        e.alpha = 1;
        e.target('live');
      }
    }

    hero(sim, s, i, t) {
      const e = this.engine;
      const id = sim.players[i].hero;
      const c = this.casts[i];
      const k = Math.min(1, c.age / 1.4);
      const on = k < 1 && !this.calm ? Math.sin(k * Math.PI) : 0;
      // Cada herói se mexe de um jeito: uns pulam, uns giram, uns gingam.
      const hop = on * ({ jaci: 1, tiao: 0.7, capivara: 0.3, brasa: 0.5 }[id] ?? 0.4) * (id === 'capivara' || id === 'tiao' ? Math.abs(Math.sin(k * Math.PI * 4)) : 1);
      const spin = on && ['curupira', 'aurora', 'brasa'].includes(id) ? Math.min(1, k * 1.6) * TAU : 0;
      const sway = id === 'fole' || id === 'guara' ? Math.sin(k * Math.PI * 6) * 0.3 * on : 0;
      const grow = 1.1 + on * 0.4;
      e.group([s.x, 0.63 + hop, s.y], [0, this.turn + spin, sway], [grow * (1 + sway * 0.4), grow, grow], () => UB.model.unit(e, id, t, on));
      if (k < 1) this.castFx(sim, s, i, k, t);
      if (sim.players.length > 1) e.add('gem', OWNER[i], [s.x, 2.15 + Math.sin(t * 3 + i) * 0.05, s.y], [0.2, 0.3, 0.2], [0, t * 2, 0], 0.5, 1);
    }
    trap(o, t) {
      const e = this.engine;
      const k = o.arm > 0 ? 0.7 : 1;
      e.group([o.x, 0.02, o.y], [0, o.x * 9, 0], k, () => {
        [['#e8472b', -0.09, 0], ['#ffd23f', 0.05, 0.07], ['#37b98c', 0.06, -0.08]].forEach(([c, x, z], i) => {
          e.add('cyl', c, [x, 0.13, z], [0.13, 0.27, 0.13]);
          e.add('orb', '#ffb12e', [x, 0.31, z], [0.06, 0.06 + Math.abs(Math.sin(t * 12 + i)) * 0.06, 0.06], null, 1);
        });
      });
    }

    fire(sim, t) {
      const e = this.engine;
      const { x, y } = this.board.fire;
      const life = 0.45 + 0.55 * (sim.lives / UB.RULES.lives);
      for (let i = 0; i < 9; i++) {
        const k = (t * 0.9 + i / 9) % 1;
        const r = 0.2 * (1 - k);
        const s = (1 - k * 0.75) * 0.66 * life;
        e.add('ball', ['#ff4f24', '#ff8a24', '#ffc23a'][i % 3], [x + Math.cos(i * 2.4 + t) * r, 0.2 + k * 1.7 * life, y + Math.sin(i * 2.4 + t) * r], [s, s * 1.35, s], null, 0.9);
      }
      e.add('ball', '#fff0a0', [x, 0.34, y], [0.5 * life, 0.8 * life, 0.5 * life], null, 1);
      for (let i = 0; i < 5; i++) {
        const k = (t * 0.45 + i / 5) % 1;
        e.add('orb', '#ffb12e', [x + Math.sin(t * 2 + i * 2) * 0.4, 0.6 + k * 2.2, y + Math.cos(t * 1.7 + i) * 0.3], [0.06 * (1 - k), 0.06 * (1 - k), 0.06 * (1 - k)], null, 1);
      }
    }

    enemy(m, t, sim) {
      const e = this.engine;
      const def = UB.ENEMIES[m.type];
      const lane = this.board.lanes[m.lane];
      const [p, q] = [lane.at(Math.max(0, m.dist - 0.12)), lane.at(m.dist + 0.12)];
      const walk = m.stunLeft > 0 ? 0 : t + m.id * 0.37;
      const hurt = Math.max(0, 1 - (sim.time - m.struck) / 0.16);
      const rise = 0.35 + 0.65 * Math.min(1, m.dist / 0.8);
      const size = def.size * 1.55 * rise;
      const hop = m.stunLeft > 0 || def.boss ? 0 : Math.abs(Math.sin(walk * 7)) * 0.07;
      // De lado para a câmera na maior parte do tempo, para o rosto não sumir ao subir a trilha.
      let yaw = Math.atan2(q.x - p.x, q.y - p.y) - this.turn;
      yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
      yaw = Math.max(-1.25, Math.min(1.25, yaw));
      // Pequeno desvio na largura da trilha, para o bando não andar em fila perfeita.
      const side = def.boss ? 0 : ((m.id * 7) % 5 - 2) * 0.07;
      const [x, y] = [m.x + side * Math.cos(yaw), m.y + side * 0.8];
      e.group([x, hop, y], [0, this.turn + yaw, Math.sin(walk * 6) * 0.06], [size * (1 + hurt * 0.18), size * (1 - hurt * 0.18), size * (1 + hurt * 0.18)], () => UB.model.monster(e, m.type, walk, m.phase));
      const r = def.size * 0.76;
      const veil = (shape, color, alpha, pos, dim, glow = 0.3, turn = null) => {
        e.target('clear').alpha = alpha;
        e.add(shape, color, pos, dim, turn, glow, 1);
        e.alpha = 1;
        e.target('live');
      };
      if (m.shield > 0) veil('ball', '#9fe6ff', 0.32, [x, r * 1.3, y], [r * 3.6, r * 3.6, r * 3.6]);
      if (m.stunLeft > 0) veil('box', '#9feaff', 0.55, [x, r * 1.1, y], [r * 2.5, r * 2.5, r * 2.3]);
      if (m.slowLeft > 0) veil('cyl', '#ffb52e', 0.8, [x, 0.03, y], [r * 2.6, 0.03, r * 2.6]);
      if (m.markLeft > 0) veil('ring', '#ff4f9a', 0.9, [x, r * 1.1, y], [r * 3, 0.6, r * 3], 0.8, [0.3, t * 2, 0]);
      if (m.crackLeft > 0 && def.armor) veil('ring', '#ffd23f', 0.9, [x, r * 0.5, y], [r * 2.8, 0.5, r * 2.8], 0.8);
      if (m.burnLeft > 0) for (let i = 0; i < 3; i++) {
        const k = (t * 1.8 + i / 3 + m.id * 0.17) % 1;
        e.add('orb', i % 2 ? '#ffd23f' : '#ff7f3f', [x + (i - 1) * r * 0.7, r * 0.8 + k * r * 2, y + r * 0.6], [r * 0.6 * (1 - k), r * 0.8 * (1 - k), r * 0.6 * (1 - k)], null, 1);
      }
      if (m.twinLeft > 0) this.ringAt(x, y, r * 1.2 + (m.twinLeft / UB.ENEMIES.gemeo.twinTime) * 0.9, '#ff5a7a', 0.95, 0.08);
    }

    bar(m) {
      const def = UB.ENEMIES[m.type];
      const big = def.boss || def.twin;
      if (m.hp >= m.maxHp && !big) return;
      const { g, S } = this;
      const p = this.P(m.x, m.y, def.size * ({ inverno: 3.4, maeGeada: 3, coruja: 2.9, guardiao: 2.7, mamute: 2.3 }[m.type] || 2.1));
      const w = (def.boss ? 1.3 : big ? 0.8 : 0.5) * S;
      const h = (def.boss ? 0.14 : 0.09) * S;
      g.fillStyle = INK;
      g.beginPath();
      g.roundRect(p.x - w / 2 - 2, p.y - 2, w + 4, h + 4, h);
      g.fill();
      g.fillStyle = def.boss ? '#ff5a4a' : m.twinLeft > 0 ? '#ff5a7a' : '#7be04a';
      g.beginPath();
      g.roundRect(p.x - w / 2, p.y, Math.max(h * 0.6, (w * Math.max(0, m.hp)) / m.maxHp), h, h);
      g.fill();
      if (m.twinLeft > 0) this.text(`${Math.ceil(m.twinLeft)}s`, p.x, p.y - S * 0.12, S * 0.32, '#ff8aa0');
    }

    text(value, x, y, size, color) {
      const { g } = this;
      g.font = `900 ${size}px "Arial Rounded MT Bold", "Trebuchet MS", sans-serif`;
      g.textAlign = 'center';
      const half = g.measureText(value).width / 2 + size * 0.3;
      const at = Math.max(half, Math.min(this.size[0] - half, x));
      g.lineWidth = size * 0.26;
      g.strokeStyle = INK;
      g.strokeText(value, at, y);
      g.fillStyle = color;
      g.fillText(value, at, y);
    }

    effect2d(f, k) {
      const { g, S } = this;
      g.globalAlpha = Math.max(0, Math.min(1, 2 - k * 2));
      if (f.type === 'confetti') {
        g.save();
        g.translate((f.x + Math.sin(f.age * 4 + f.w) * 0.02) * this.size[0], f.age * f.v * this.size[1]);
        g.rotate(f.age * 5 + f.w);
        g.fillStyle = f.color;
        g.fillRect(-S * 0.09, -S * 0.05, S * 0.18, S * 0.1);
        g.restore();
      } else if (f.type === 'income') {
        const p = this.P(f.sx, f.sy, 1.2 + k * 0.5);
        this.text('+' + f.coins, p.x, p.y, S * 0.34, '#ffc63d');
      } else if (f.type === 'leak') {
        const p = this.P(this.board.fire.x, this.board.fire.y, 1.6 + k * 0.6);
        this.text('-' + f.lost, p.x, p.y, S * 0.6, '#ff5a4a');
      } else if (f.type === 'twin') {
        const p = this.P(f.x, f.y, 1 + k * 0.4);
        this.text('Take down the twin!', p.x, p.y, S * 0.34, '#ff8aa0');
      } else if (f.type === 'revive') {
        const p = this.P(f.x, f.y, 1 + k * 0.4);
        this.text('It’s back!', p.x, p.y, S * 0.36, '#9fe6ff');
      } else if (f.type === 'ping') {
        const p = this.P(f.sx, f.sy, 1.3 + Math.abs(Math.sin(f.age * 5)) * 0.25);
        this.text('Here!', p.x, p.y, S * 0.4, OWNER[f.player]);
      }
      g.globalAlpha = 1;
    }

    effect3d(f, k) {
      const e = this.engine;
      const burst = (x, y, up, count, spread, size, colors) => {
        for (let i = 0; i < count; i++) {
          const w = i * 2.4;
          const d = k * spread;
          const s = size * (1 - k);
          e.add('orb', colors[i % colors.length], [x + Math.cos(w) * d, up + Math.sin(k * Math.PI) * spread * (0.3 + (i % 3) * 0.25), y + Math.sin(w) * d], [s, s, s], null, 0.6);
        }
      };
      if (f.type === 'shot') this.shot(f, k);
      else if (f.type === 'trap') e.add('orb', '#ffd23f', [f.sx + (f.x - f.sx) * k, 0.6 + Math.sin(k * Math.PI) * 0.9 - k * 0.5, f.sy + (f.y - f.sy) * k], [0.2, 0.2, 0.2], null, 0.5);
      else if (f.type === 'boom') {
        // Estalo de festa: estrelinhas coloridas, sem clarão.
        this.ringAt(f.x, f.y, f.radius * (0.3 + k * 0.8), '#ffe04a', 1 - k, 0.15, 0.5);
        burst(f.x, f.y, 0.2, 14, f.radius * 1.3, 0.16, FLAGS);
      } else if (f.type === 'kill') {
        const s = UB.ENEMIES[f.enemy].size * 2 * (1 - k);
        e.group([f.x, Math.sin(k * Math.PI) * (f.boss ? 1.2 : 0.7), f.y], [k * 3, k * 6, 0], Math.max(0.01, s), () => UB.model.monster(e, f.enemy, 0, f.phase));
        burst(f.x, f.y, 0.25, f.boss ? 22 : 7, f.boss ? 2.2 : 0.7, f.boss ? 0.4 : 0.2, ['#ffffff', f.color]);
      } else if (f.type === 'summon' || f.type === 'merge') {
        this.ringAt(f.sx, f.sy, 0.4 + k * (f.type === 'merge' ? 0.7 : 0.35), '#ffe04a', 1 - k);
        if (f.type === 'merge') burst(f.sx, f.sy, 0.4, 10, 0.8, 0.14, ['#ffe04a', '#ffffff']);
      } else if (f.type === 'freeze') burst(f.sx, f.sy, 0.4, 8, 0.7, 0.18, ['#9feaff', '#ffffff']);
      else if (f.type === 'phase') this.ringAt(f.x, f.y, k * 4, '#ffffff', 1 - k, 0.3);
      else if (f.type === 'twin' || f.type === 'revive') this.ringAt(f.x, f.y, 0.3 + k * 1.2, f.type === 'twin' ? '#ff5a7a' : '#9fe6ff', 1 - k, 0.15);
      else if (f.type === 'leak') this.ringAt(this.board.fire.x, this.board.fire.y, 0.5 + k * 1.6, '#7fdcff', 1 - k, 0.2);
      else if (f.type === 'income') burst(f.sx, f.sy + 0.35, 0.25, 7, 0.45, 0.14, ['#8a5a3c', '#ff8a1f', '#6f4630']);
      else if (f.type === 'gift' && this.board.heroes[1]) {
        const [a, b] = [this.board.heroes[f.player], this.board.heroes[1 - f.player]];
        for (let i = 0; i < 4; i++) {
          const q = Math.max(0, Math.min(1, k * 1.5 - i * 0.12));
          e.add('gem', '#ff9a2e', [a.x + (b.x - a.x) * q, 1.4 + Math.sin(q * Math.PI) * 1.1, a.y + (b.y - a.y) * q], [0.2, 0.26, 0.2], [0, q * 6, 0], 0.7);
        }
      } else if (f.type === 'ping') {
        const q = (f.age * 1.4) % 1;
        this.ringAt(f.sx, f.sy, 0.2 + q * 0.7, OWNER[f.player], 1 - q, 0.24, 1.2);
        e.add('cone', OWNER[f.player], [f.sx, 1.2 + Math.abs(Math.sin(f.age * 5)) * 0.25, f.sy], [0.3, 0.4, 0.3], [Math.PI, 0, 0], 0.5);
      }
    }

    // Cada carta tem seu próprio efeito de ataque.
    shot(f, k) {
      const e = this.engine;
      const def = UB.CARDS[f.unit];
      const fly = Math.min(1, k * 1.8);
      const [x0, y0, x1, y1] = [f.sx, f.sy, f.x, f.y];
      const [x, z] = [x0 + (x1 - x0) * fly, y0 + (y1 - y0) * fly];
      const yaw = Math.atan2(x1 - x0, y1 - y0);
      const up = 0.75 - fly * 0.45;
      if (f.unit === 'aroeira') {
        e.add('cyl', '#fff0c0', [x, up, z], [0.05, 0.7, 0.05], [Math.PI / 2, yaw, 0], 0.6);
        e.add('cone', '#8ffbe0', [x + Math.sin(yaw) * 0.38, up, z + Math.cos(yaw) * 0.38], [0.14, 0.2, 0.14], [Math.PI / 2, yaw, 0], 0.8);
      } else if (f.unit === 'palmo') {
        for (let i = 0; i < 9; i++) {
          const w = yaw - 1.4 + (i / 8) * 2.8 * fly;
          const s = 0.16 * (1 - k) * (0.4 + i / 9);
          e.add('orb', f.crit ? '#ffe04a' : '#ffffff', [x1 + Math.sin(w) * 0.5, 0.45, y1 + Math.cos(w) * 0.5], [s * 1.6, s, s * 1.6], null, 1);
        }
      } else if (f.unit === 'boitata') {
        // Jato de fogo que engrossa com o nível.
        for (let i = 0; i < 9; i++) {
          const q = i / 8;
          const s = (0.12 + q * 0.16 + f.level * 0.01) * (1 - k * 0.8);
          e.add('orb', ['#ff5a1f', '#ffb52e', '#fff0a0'][i % 3], [x0 + (x1 - x0) * q + Math.sin(i * 5) * 0.05, 0.85 - q * 0.5 + k * 0.1, y0 + (y1 - y0) * q], [s, s, s], null, 1);
        }
      } else if (f.unit === 'iara') {
        this.ringAt(x0, y0, 0.3 + k * 2, '#8ff5e4', 0.9 - k * 0.8, 0.3, 0.4);
        for (const [a, b] of f.points.slice(0, 12)) e.add('orb', '#a8fff0', [a, 0.4 + k * 0.6, b], [0.14 * (1 - k), 0.2 * (1 - k), 0.14 * (1 - k)], null, 0.9);
      } else if (f.unit === 'mandacaru') {
        for (const [a, b] of f.points) {
          const w = Math.atan2(a - x0, b - y0);
          e.add('cone', '#fff6c0', [x0 + (a - x0) * fly, up, y0 + (b - y0) * fly], [0.09, 0.4, 0.09], [Math.PI / 2, w, 0], 0.7);
        }
      } else if (f.unit === 'redemoinho') {
        for (let i = 0; i < 5; i++) {
          const r = (0.16 + i * 0.09) * (0.6 + k * 0.6);
          e.add('ring', i % 2 ? '#ffffff' : '#bfe0f5', [x + Math.sin(k * 20 + i) * 0.05, 0.1 + i * 0.16, z], [r * 2, 0.6, r * 2], [0.1, k * 12, 0], 0.5);
        }
      } else if (f.unit === 'tarrafa') {
        const r = 0.25 + fly * 0.45;
        for (let i = 1; i <= 3; i++) e.add('ring', '#fff4d8', [x, up + 0.1 + Math.sin(fly * Math.PI) * 0.4 - i * 0.05, z], [r * i * 0.62, 0.3, r * i * 0.62], null, 0.4);
      } else if (f.unit === 'bumba' || f.unit === 'caramelo' || f.unit === 'carranca') {
        for (let i = 0; i < 7; i++) {
          const r = 0.15 + k * 0.45;
          const s = 0.15 * (1 - k);
          e.add('gem', i % 2 ? '#ffd23f' : '#ffffff', [x1 + Math.cos(i * 0.9) * r, 0.4 + (i % 2) * 0.15, y1 + Math.sin(i * 0.9) * r], [s, s * 1.5, s], null, 1);
        }
      } else if (f.unit === 'trovoada') {
        let from = [x0, 1.15, y0];
        for (const [a, b] of f.points) {
          const to = [a, 0.45, b];
          for (let i = 0; i < 6; i++) {
            const q = i / 5;
            const j = Math.sin(i * 9 + a * 7) * 0.13;
            const s = 0.13 * (1 - k * 0.6);
            e.add('orb', i % 2 ? '#fff6b0' : '#ffe04a', [from[0] + (to[0] - from[0]) * q + j, from[1] + (to[1] - from[1]) * q, from[2] + (to[2] - from[2]) * q - j], [s * 1.5, s, s * 1.5], null, 1);
          }
          from = to;
        }
      } else if (f.unit === 'jatoba') {
        for (let i = -1; i <= 1; i++) {
          const w = Math.sin(fly * Math.PI) * 0.3 * i;
          e.add('orb', '#8fd65a', [x + Math.cos(yaw) * w, up, z - Math.sin(yaw) * w], [0.24, 0.06, 0.13], [0, k * 14 + i, 0.3], 0.3);
        }
      } else if (fly < 1) {
        const s = 0.17 + f.level * 0.015;
        e.add('orb', def.color, [x, up + Math.sin(fly * Math.PI) * 0.3, z], [s, s, s], null, 0.8);
        e.add('orb', '#ffffff', [x, up + Math.sin(fly * Math.PI) * 0.3 + 0.02, z], [s * 0.5, s * 0.5, s * 0.5], null, 1);
      } else {
        this.ringAt(x1, y1, (def.splash || 0.28) * (0.5 + k * 0.5), def.color, 1.6 - k * 1.5, 0.12, def.splash ? 1 : 0.6);
        if (f.unit === 'picole') for (let i = 0; i < 5; i++) e.add('gem', '#c9f6ff', [x1 + Math.cos(i * 1.26) * 0.3, 0.2, y1 + Math.sin(i * 1.26) * 0.3], [0.12, 0.34 * (1.4 - k), 0.12], [0, 0, 0], 0.5, 1);
      }
    }
  };

})();
