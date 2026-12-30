// Gera um tabuleiro novo a cada semente: duas entradas em lados opostos,
// trilhas que se encontram e seguem juntas até uma fogueira só.
// A mesma semente dá o mesmo tabuleiro em qualquer navegador, então pela rede só passa a semente.
(function () {
  const UB = (globalThis.UB = globalThis.UB || {});
  const ROW = Math.sqrt(3) / 2;
  const COLS = 15;
  const ROWS = 9;
  UB.THEMES = { neve: 'Vila Nevada', lago: 'Lago Gelado', serra: 'Serra dos Cristais', mata: 'Mata Verde', sertao: 'Sertão', praia: 'Praia da Jangada', vulcao: 'Boca do Vulcão', noite: 'Noite de Festa' };
  UB.THEME_IDS = Object.keys(UB.THEMES);
  // Formatos: quanto do caminho as duas hordas andam juntas, em casas.
  const FORMS = [
    { name: 'Encontro', pace: 1, tail: [4, 7], gap: [2.6, 5.5], rows: [3, 6] },
    { name: 'Duas Frentes', pace: 0.94, tail: [3, 3], gap: [1.7, 2.1], rows: [2, 3] },
    { name: 'Longa Descida', pace: 1, tail: [8, 10], gap: [4, 7.5], rows: [5, 7] },
  ];
  // Quanto a velocidade acompanha a cobertura das casas: trilha mais defendida, inimigo mais rápido.
  UB.PACE = [0.26, 0.087];
  // Math.hypot e ** podem variar entre navegadores; raiz e produto dão sempre o mesmo bit.
  UB.len = (x, y) => Math.sqrt(x * x + y * y);
  UB.pow = (base, n) => { let v = 1; for (let i = 0; i < n; i++) v *= base; return v; };

  // ---- Grade hexagonal: linhas ímpares ficam meia casa para a direita ----
  const id = (c, r) => (r + 2) * 32 + c + 2;
  const cellOf = (k) => [(k % 32) - 2, Math.floor(k / 32) - 2];
  const spot = (k) => { const [c, r] = cellOf(k); return { x: c + (r & 1) * 0.5, y: r * ROW }; };
  const inside = (k) => { const [c, r] = cellOf(k); return r >= 0 && r < ROWS && c >= 0 && c < COLS - (r & 1); };
  // Vizinhos em ordem de roda, começando pela esquerda.
  function around(k) {
    const [c, r] = cellOf(k);
    const o = r & 1 ? 0 : -1;
    return [id(c - 1, r), id(c + o, r - 1), id(c + o + 1, r - 1), id(c + 1, r), id(c + o + 1, r + 1), id(c + o, r + 1)];
  }
  const far = (a, b) => { const [p, q] = [spot(a), spot(b)]; return UB.len(p.x - q.x, p.y - q.y); };
  const cells = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (inside(id(c, r))) cells.push(id(c, r));

  // Caminho mais barato num terreno de custos sorteados: sai sinuoso, mas sem laços.
  function route(from, to, cost, blocked) {
    const total = new Map([[from, 0]]);
    const back = new Map();
    const open = new Set([from]);
    while (open.size) {
      let k = -1;
      for (const o of open) if (k < 0 || total.get(o) < total.get(k)) k = o;
      if (k === to) {
        const path = [k];
        while (back.has(path[0])) path.unshift(back.get(path[0]));
        return path;
      }
      open.delete(k);
      for (const n of around(k)) {
        if (!inside(n) || blocked.has(n)) continue;
        const sum = total.get(k) + cost.get(n);
        if (total.has(n) && total.get(n) <= sum) continue;
        total.set(n, sum);
        back.set(n, k);
        open.add(n);
      }
    }
    return null;
  }
  // Corta os trechos em que a trilha encosta nela mesma.
  function tidy(path, from = path[0], to = path[path.length - 1]) {
    const allowed = new Set(path);
    const out = new Set(cells.filter((k) => !allowed.has(k)));
    return route(from, to, new Map(path.map((k) => [k, 1])), out);
  }

  function attempt(random, form) {
    const int = (a, b) => a + Math.floor(random() * (b - a + 1));
    const cost = new Map(cells.map((k) => [k, int(1, 9)]));
    // Fogueira no alto do centro: os palanques ficam atrás dela e cada metade do campo é de um jogador.
    const fire = id(int(5, 9), int(0, 1));
    const meet = id(int(5, 9), int(...form.rows));
    if (far(fire, meet) < form.gap[0] || far(fire, meet) > form.gap[1]) return null;
    const tail = tidy(route(meet, fire, cost, new Set()));
    if (tail.length < form.tail[0] || tail.length > form.tail[1]) return null;

    // No encontro, os três braços ficam a 120 graus um do outro.
    const ring = around(meet);
    const k = ring.indexOf(tail[1]);
    const arms = [ring[(k + 2) % 6], ring[(k + 4) % 6]];
    if (spot(arms[0]).x > spot(arms[1]).x || (spot(arms[0]).x === spot(arms[1]).x && random() < 0.5)) arms.reverse();
    if (!arms.every(inside)) return null;
    const down = random() < 0.5;
    const high = () => int(0, 3);
    const low = () => int(5, 8);
    const [ra, rb] = down ? [low(), high()] : [high(), low()];
    const entries = [id(0, ra), id(COLS - 1 - (rb & 1), rb)];
    const blocked = new Set();
    const shut = (path) => { for (const p of path) for (const n of [p, ...around(p)]) blocked.add(n); };
    shut(tail);
    const lanes = [];
    for (const i of random() < 0.5 ? [0, 1] : [1, 0]) {
      const block = new Set(blocked);
      if (!lanes[1 - i]) for (const n of [arms[1 - i], ...around(arms[1 - i])]) block.add(n);
      block.delete(arms[i]);
      const via = cells[int(0, cells.length - 1)];
      if (i === (spot(via).x < COLS / 2 ? 1 : 0)) return null; // cada trilha passeia no seu lado
      if (block.has(via) || block.has(entries[i])) return null;
      const one = route(entries[i], via, cost, block);
      const two = one && route(via, arms[i], cost, block);
      if (!two) return null;
      lanes[i] = tidy([...one, ...two], entries[i], arms[i]);
      if (!lanes[i]) return null;
      // A trilha entra de fora para dentro: atrás do portal não pode haver casa.
      const wheel = around(entries[i]);
      if (inside(wheel[(wheel.indexOf(lanes[i][1]) + 3) % 6])) return null;
      shut(lanes[i]);
    }
    const size = lanes.map((l) => l.length + tail.length);
    if (Math.min(...size) < 14 || Math.max(...size) > 23 || Math.abs(size[0] - size[1]) > 1) return null;

    // Palanques dos heróis: maiores que uma casa, então nada pode encostar neles.
    const trail = new Set([...tail, ...lanes[0], ...lanes[1]]);
    const near = [];
    for (let r = -2; r <= ROWS; r++) for (let c = -1; c <= COLS; c++) {
      const n = id(c, r);
      if (far(n, fire) > 3.6 || trail.has(n) || around(n).some((o) => trail.has(o))) continue;
      const f = spot(fire);
      // Atrás da fogueira é melhor: na frente, o herói tampa cartas.
      near.push([n, far(n, fire) + (spot(n).y > f.y ? 1.7 : 0) + (inside(n) ? 1.5 : 0)]);
    }
    let heroes = null;
    let least = Infinity;
    for (const [a, x] of near) for (const [b, y] of near) {
      if (x + y < least && spot(a).x <= spot(b).x && a !== b && far(a, b) > 1.9) [heroes, least] = [[a, b], x + y];
    }
    if (!heroes) return null;
    const taken = new Set(heroes.flatMap((n) => [n, ...around(n)]));
    // Todo o terreno perto das trilhas vira casa, em áreas inteiras. A metade esquerda é de um, a direita do outro.
    const path = [...trail];
    const land = cells.filter((n) => !trail.has(n) && !taken.has(n)).map((n) => ({ n, ...spot(n), near: Math.min(...path.map((o) => far(n, o))) }))
      .filter((o) => o.near < 2.4).sort((a, b) => a.x - b.x || a.y - b.y);
    const half = land.length >> 1;
    if (half < 30) return null;
    // Se sobrar uma, sai a mais longe da trilha entre as da divisa.
    if (land.length % 2) land.splice(half, 1);
    const sides = [land.slice(0, half), land.slice(half)];
    // Trilha de cada um quase toda no próprio lado, e os dois lados igualmente bons para defender.
    const border = (sides[0][half - 1].x + sides[1][0].x) / 2;
    if (lanes.some((l, i) => l.filter((n) => (spot(n).x < border) === (i === 0)).length < l.length * 0.8)) return null;
    const value = sides.map((s) => s.reduce((sum, o) => sum + path.filter((n) => UB.len(spot(n).x - o.x, spot(n).y - o.y) <= 2.2).length, 0));
    if (Math.min(...value) < Math.max(...value) * 0.88) return null;
    const slots = sides.flatMap((s, i) => s.map((o) => [o.n, i])).sort((a, b) => a[0] - b[0]);    return { paths: lanes.map((l) => [...l, ...tail]), shared: tail.length, slots, heroes, fire, form: form.name, theme: UB.THEME_IDS[int(0, UB.THEME_IDS.length - 1)] };
  }

  // Arredonda as curvas cortando os cantos.
  function smooth(points) {
    const out = [points[0]];
    for (let i = 0; i < points.length - 1; i++) {
      const [a, b] = [points[i], points[i + 1]];
      out.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    out.push(points[points.length - 1]);
    return out;
  }

  function lane(path) {
    const p = path.map(spot);
    const entry = { x: p[0].x * 1.7 - p[1].x * 0.7, y: p[0].y * 1.7 - p[1].y * 0.7 };
    const points = smooth(smooth([entry, ...p]));
    const starts = [0];
    for (let i = 1; i < points.length; i++) starts.push(starts[i - 1] + UB.len(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
    return {
      points,
      length: starts[starts.length - 1],
      at(d) {
        let i = 1;
        while (i < points.length - 1 && starts[i] < d) i++;
        const k = Math.max(0, Math.min(1, (d - starts[i - 1]) / (starts[i] - starts[i - 1])));
        return { x: points[i - 1].x + (points[i].x - points[i - 1].x) * k, y: points[i - 1].y + (points[i].y - points[i - 1].y) * k };
      },
    };
  }

  // Quanto de trilha uma casa alcança, em média: diz se o tabuleiro é fácil de defender.
  function coverage(slots, lanes) {
    const reach = slots.map(() => 0);
    for (const l of lanes) {
      for (let d = 0; d < l.length; d += 0.25) {
        const p = l.at(d);
        slots.forEach((s, i) => { if (UB.len(p.x - s.x, p.y - s.y) <= 2.2) reach[i] += 0.25; });
      }
    }
    // Só as melhores casas contam: são as que os jogadores usam.
    return reach.sort((x, y) => y - x).slice(0, 36).reduce((x, y) => x + y, 0) / 36;
  }

  const boards = new Map();
  UB.buildBoard = function (seed, players = 1) {
    const key = `${seed}/${players}`;
    if (boards.has(key)) return boards.get(key);
    const random = UB.rng(seed ^ 0x5bd1e995);
    let plan = null;
    const form = FORMS[Math.floor(random() * FORMS.length)];
    while (!plan) plan = attempt(random, form);
    const lanes = plan.paths.map(lane);
    const slots = plan.slots.map(([n, owner]) => ({ ...spot(n), owner: players > 1 ? owner : 0 }));
    const cover = coverage(slots, lanes);
    const all = [...slots, ...lanes.flatMap((l) => l.points)];
    const board = {
      seed, theme: plan.theme, form: plan.form, paths: plan.paths, shared: plan.shared, cover, pace: (UB.PACE[0] + UB.PACE[1] * cover) * form.pace, slots, lanes, fire: spot(plan.fire), players,
      heroes: plan.heroes.map(spot).slice(0, players),
      minX: Math.min(...all.map((p) => p.x)) - 0.5, maxX: Math.max(...all.map((p) => p.x)) + 0.5,
      minY: Math.min(...all.map((p) => p.y)), maxY: Math.max(...all.map((p) => p.y)),
    };
    if (boards.size > 20) boards.clear();
    boards.set(key, board);
    return board;
  };
})();
