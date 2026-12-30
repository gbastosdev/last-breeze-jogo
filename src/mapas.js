// Gera um tabuleiro a cada semente: escolhe um dos cenários e varia um pouco as curvas.
// Sempre duas entradas em lados opostos, trilhas que se encontram e seguem juntas até uma fogueira só.
// A mesma semente dá o mesmo tabuleiro em qualquer navegador, então pela rede só passa a semente.
(function () {
  const UB = (globalThis.UB = globalThis.UB || {});
  const ROW = Math.sqrt(3) / 2;
  const COLS = 15;
  const ROWS = 9;
  // Cada cenário tem o seu próprio desenho. Só a metade esquerda é descrita (coluna, linha):
  // a direita é o espelho, então os dois lados ficam justos. via: por onde a trilha passa;
  // meet: onde as duas se juntam; fire: a fogueira; block: enfeites grandes onde não dá para pôr carta.
  const MAPS = [
    { id: 'neve', name: 'Snow Village', entry: [0, 7], via: [[4, 7], [2, 4], [4, 2]], meet: [7, 2], fire: [7, 0], pace: 0.72, kind: 'houses', block: [[2, 2], [1, 2], [6, 6], [7, 6]] },
    { id: 'lago', name: 'Frozen Lake', entry: [0, 1], via: [[3, 1], [2, 5], [3, 7]], meet: [7, 6], fire: [7, 8], pace: 0.73, kind: 'water', block: [[5, 2], [6, 2], [7, 2], [4, 3], [5, 3], [6, 3], [5, 4], [6, 4], [7, 4], [6, 1]] },
    { id: 'serra', name: 'Crystal Range', entry: [0, 8], via: [[3, 6], [1, 3], [5, 2]], meet: [7, 2], fire: [7, 0], pace: 0.73, kind: 'crystal', block: [[1, 2], [2, 1], [6, 5], [7, 6]] },
    { id: 'mata', name: 'Deep Woods', entry: [0, 1], via: [[4, 1], [4, 2], [2, 6], [4, 7]], meet: [7, 6], fire: [7, 4], pace: 0.82, kind: 'forest', block: [[1, 3], [2, 3], [1, 4], [6, 1], [7, 0]] },
    { id: 'sertao', name: 'Dry Backlands', entry: [1, 8], via: [[1, 3], [4, 2], [5, 2]], meet: [7, 2], fire: [7, 0], pace: 0.7, kind: 'cactus', block: [[5, 5], [6, 5], [7, 5], [5, 6], [6, 6], [6, 7]] },
    { id: 'praia', name: 'Raft Beach', entry: [0, 4], via: [[1, 1], [3, 1], [2, 6], [4, 6]], meet: [7, 6], fire: [7, 8], pace: 0.74, kind: 'water', block: [[5, 0], [6, 0], [7, 0], [6, 1], [6, 2], [7, 2], [0, 8], [1, 8], [0, 7], [0, 0]] },
    { id: 'vulcao', name: 'Volcano Mouth', entry: [0, 0], via: [[4, 2], [3, 4], [5, 6]], meet: [7, 4], fire: [7, 8], pace: 0.89, kind: 'lava', block: [[7, 0], [7, 1], [6, 1], [7, 2], [1, 6], [2, 6], [1, 7], [2, 7]] },
    { id: 'noite', name: 'Festival Night', entry: [0, 7], via: [[2, 4], [4, 2]], meet: [7, 2], fire: [7, 8], pace: 0.87, kind: 'houses', block: [[4, 5], [4, 6], [3, 7], [2, 0]] },
  ];
  UB.MAPS = MAPS;
  UB.THEMES = Object.fromEntries(MAPS.map((m) => [m.id, m.name]));
  UB.THEME_IDS = MAPS.map((m) => m.id);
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

  // Espelho na grade: linhas ímpares estão meia casa para a direita.
  const flip = ([c, r]) => [COLS - 1 - (r & 1) - c, r];

  function attempt(random, map, wiggle) {
    const int = (a, b) => a + Math.floor(random() * (b - a + 1));
    const cost = new Map(cells.map((k) => [k, 10 + int(0, 3)]));
    const fire = id(...map.fire);
    const meet = id(...map.meet);
    const block = new Set([...map.block, ...map.block.map(flip)].map(([c, r]) => id(c, r)));
    const tail = route(meet, fire, cost, block);
    if (!tail) return null;
    const lanes = [];
    for (const i of [0, 1]) {
      // As curvas balançam uma casa para cada lado, e cada lado balança por conta própria.
      const move = ([c, r]) => id(c + (wiggle ? int(-1, 1) : 0), r + (wiggle ? int(-1, 1) : 0));
      const side = i ? flip : (p) => p;
      // A entrada só sobe ou desce: fica sempre no seu canto.
      const [ec, er] = map.entry;
      const enter = side([ec, er + (wiggle ? int(-1, 1) : 0)]);
      const stops = [id(...enter), ...map.via.map((p) => move(side(p))), meet];
      // A entrada fica na borda do seu lado.
      if (!inside(stops[0])) stops[0] = id(...side(map.entry));
      const taken = new Set([...block, ...tail, ...(lanes[0] || [])]);
      taken.delete(meet);
      let path = [stops[0]];
      for (let n = 1; n < stops.length; n++) {
        if (!inside(stops[n]) || taken.has(stops[n])) return null;
        const part = route(path[path.length - 1], stops[n], cost, new Set([...taken, ...path.slice(0, -1)]));
        if (!part) return null;
        path = [...path, ...part.slice(1)];
      }
      path = tidy(path, stops[0], meet);
      if (!path) return null;
      lanes.push(path);
    }
    const size = lanes.map((l) => l.length + tail.length - 1);
    if (Math.min(...size) < 14 || Math.abs(size[0] - size[1]) > 1 || tail.length < 3) return null;
    // Atrás de cada portal não pode sobrar casa.
    const behind = new Set(lanes.map((l) => { const wheel = around(l[0]); return wheel[(wheel.indexOf(l[1]) + 3) % 6]; }));

    // Palanques dos heróis: maiores que uma casa, então nada pode encostar neles.
    const trail = new Set([...tail, ...lanes[0], ...lanes[1]]);
    const near = [];
    for (let r = -2; r <= ROWS; r++) for (let c = -1; c <= COLS; c++) {
      const n = id(c, r);
      if (far(n, fire) > 3.6 || trail.has(n) || block.has(n) || around(n).some((o) => trail.has(o) || block.has(o))) continue;
      const f = spot(fire);
      // Atrás da fogueira é melhor: na frente, o herói tampa cartas.
      near.push([n, far(n, fire) + (spot(n).y > f.y ? 1.7 : 0) + (inside(n) ? 1.5 : 0)]);
    }
    let heroes = null;
    let least = Infinity;
    for (const [a, x] of near) for (const [b, y] of near) {
      if (x + y < least && spot(a).x <= spot(b).x && a !== b && far(a, b) > 1.9) [heroes, least] = [[a, b], x + y];
    }
    if (!heroes) heroes = [id(5, -2), id(9, -2)]; // fogueira no meio do campo: heróis atrás de tudo
    const taken = new Set(heroes.flatMap((n) => [n, ...around(n)]));
    // Todo o terreno perto das trilhas vira casa, em áreas inteiras. A metade esquerda é de um, a direita do outro.
    const path = [...trail];
    const land = cells.filter((n) => !trail.has(n) && !taken.has(n) && !block.has(n) && !behind.has(n) && far(n, fire) > 0.9).map((n) => ({ n, ...spot(n), near: Math.min(...path.map((o) => far(n, o))) }))
      .filter((o) => o.near < 2.4).sort((a, b) => a.x - b.x || a.y - b.y);
    const half = land.length >> 1;
    if (half < 30) return null;
    // Se sobrar uma, sai a mais longe da trilha entre as da divisa.
    if (land.length % 2) land.splice(half, 1);
    const sides = [land.slice(0, half), land.slice(half)];
    const value = sides.map((s) => s.reduce((sum, o) => sum + path.filter((n) => UB.len(spot(n).x - o.x, spot(n).y - o.y) <= 2.2).length, 0));
    if (Math.min(...value) < Math.max(...value) * 0.88) return null;
    const slots = sides.flatMap((s, i) => s.map((o) => [o.n, i])).sort((a, b) => a[0] - b[0]);
    return { paths: lanes.map((l) => [...l, ...tail.slice(1)]), shared: tail.length, slots, heroes, fire, block: [...block] };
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
    const map = UB.MAPS[Math.floor(random() * UB.MAPS.length)];
    let plan = null;
    // Se o balanço não der um desenho bom, usa o desenho sem balanço.
    for (let n = 0; !plan && n < 400; n++) plan = attempt(random, map, n < 300);
    const lanes = plan.paths.map(lane);
    const slots = plan.slots.map(([n, owner]) => ({ ...spot(n), owner: players > 1 ? owner : 0 }));
    const cover = coverage(slots, lanes);
    const all = [...slots, ...lanes.flatMap((l) => l.points)];
    const board = {
      seed, theme: map.id, form: map.id, kind: map.kind, block: plan.block.map(spot), paths: plan.paths, shared: plan.shared, cover, pace: (UB.PACE[0] + UB.PACE[1] * cover) * (map.pace || 1), slots, lanes, fire: spot(plan.fire), players,
      heroes: plan.heroes.map(spot).slice(0, players),
      minX: Math.min(...all.map((p) => p.x)) - 0.5, maxX: Math.max(...all.map((p) => p.x)) + 0.5,
      minY: Math.min(...all.map((p) => p.y)), maxY: Math.max(...all.map((p) => p.y)),
    };
    if (boards.size > 20) boards.clear();
    boards.set(key, board);
    return board;
  };
})();
