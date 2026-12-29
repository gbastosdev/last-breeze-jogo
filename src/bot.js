// Jogadores automáticos: medem a dificuldade e fazem o parceiro do co-op de treino.
(function () {
  const UB = (globalThis.UB = globalThis.UB || {});
  const cache = new WeakMap();

  // Quanto da trilha cada casa alcança, por raio.
  function coverage(board, slot, range) {
    if (!cache.has(board)) cache.set(board, new Map());
    const known = cache.get(board);
    const key = slot + ':' + range;
    if (!known.has(key)) {
      const { x, y } = board.slots[slot];
      let n = 0;
      for (const lane of board.lanes) {
        for (let d = 0; d < lane.length; d += 0.25) {
          const p = lane.at(d);
          if (UB.len(p.x - x, p.y - y) <= range) n++;
        }
      }
      known.set(key, n);
    }
    return known.get(key);
  }

  function neighbours(sim, slot) {
    const { x, y } = sim.board.slots[slot];
    return sim.units.filter((u, i) => u && i !== slot && UB.CARDS[u.type].damage &&
      UB.len(sim.board.slots[i].x - x, sim.board.slots[i].y - y) <= UB.CARDS.zabumba.aura).length;
  }

  function score(sim, slot, type) {
    if (type === 'quitanda') return -coverage(sim.board, slot, 2.2);
    if (type === 'zabumba') return neighbours(sim, slot) * 20;
    return coverage(sim.board, slot, UB.CARDS[type].range);
  }

  function pairs(sim, player) {
    const list = [];
    for (let a = 0; a < sim.units.length; a++) {
      for (let b = a + 1; b < sim.units.length; b++) if (sim.canMerge(player, a, b)) list.push([a, b]);
    }
    return list;
  }

  UB.bots = {
    // Posiciona bem, funde cedo e usa a habilidade do herói na hora cheia.
    habil(sim, player) {
      const boss = sim.enemies.some((e) => UB.ENEMIES[e.type].boss);
      const called = sim.players.some((p, i) => i !== player && sim.time - p.skillAt < UB.RULES.duetWindow);
      if (sim.players[player].skillLeft <= 0 && (called || boss || sim.enemies.length >= 6)) sim.command({ player, type: 'skill' });
      const next = sim.players[player].queue[0];
      const mine = sim.units.filter((u) => u && u.owner === player).length;
      const list = pairs(sim, player).sort((p, q) => sim.units[p[0]].level - sim.units[q[0]].level);
      if (list.length && mine >= 8) {
        const [a, b] = list[0];
        const [from, to] = score(sim, a, next) > score(sim, b, next) ? [b, a] : [a, b];
        sim.command({ player, type: 'merge', from, to });
        return;
      }
      if (sim.players[player].coins < sim.cost(player)) return;
      let best = -1;
      sim.units.forEach((u, i) => {
        if (!u && sim.frozen[i] <= 0 && sim.canUse(player, i) && (best < 0 || score(sim, i, next) > score(sim, best, next))) best = i;
      });
      if (best >= 0) sim.command({ player, type: 'summon', slot: best });
    },
    // Coloca em qualquer lugar, só funde com o tabuleiro cheio e esquece do herói.
    iniciante(sim, player, random) {
      const free = sim.units.map((u, i) => i).filter((i) => !sim.units[i] && sim.canUse(player, i));
      const list = pairs(sim, player);
      const mine = sim.units.filter((u) => u && u.owner === player).length;
      if (list.length && mine > 12) {
        const [from, to] = list[Math.floor(random() * list.length)];
        sim.command({ player, type: 'merge', from, to });
      } else if (free.length) sim.command({ player, type: 'summon', slot: free[Math.floor(random() * free.length)] });
    },
  };

  UB.playBot = function (name, setup) {
    const sim = new UB.Sim(setup);
    const random = UB.rng(setup.seed + 999);
    while (sim.status === 'playing' && sim.time < 2400) {
      if (sim.tick % 20 === 0) setup.players.forEach((_, i) => UB.bots[name](sim, i, random));
      sim.step(1 / 30);
      sim.events.length = 0;
    }
    return { status: sim.status, wave: sim.wave, lives: sim.lives, time: sim.time, kills: sim.kills, log: sim.log };
  };
})();
