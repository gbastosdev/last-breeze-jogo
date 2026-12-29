// Coleção do jogador, guardada neste navegador: quais cartas e heróis ele tem, em que nível e com quantas cópias.
(function () {
  const UB = (globalThis.UB = globalThis.UB || {});
  const KEY = 'ultima-brasa-progresso';
  const BEST = 'ultima-brasa-recorde';
  const all = () => [...UB.CARD_IDS, ...UB.HERO_IDS];
  const defOf = (id) => UB.CARDS[id] || UB.HEROES[id];
  UB.rarityOf = (id) => UB.RARITIES[defOf(id).rarity];

  const store = {
    get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* sem armazenamento */ } },
  };
  // levels: nível de cada carta que o jogador tem. copies: cópias guardadas para o próximo nível.
  const data = { levels: {}, copies: {} };
  const saved = store.get(KEY);
  if (saved && saved.levels) {
    for (const id of all()) {
      const level = Math.floor(Number(saved.levels[id])) || 0;
      if (level > 0) data.levels[id] = Math.min(UB.RULES.cardMaxLevel, level);
      const spare = Math.floor(Number(saved.copies && saved.copies[id])) || 0;
      if (spare > 0) data.copies[id] = spare;
    }
  }
  for (const id of [...UB.STARTER.deck, UB.STARTER.hero]) data.levels[id] = data.levels[id] || 1;
  const save = () => store.set(KEY, data);

  const chance = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
  function pull(rarities) {
    const total = rarities.reduce((s, r) => s + UB.RARITIES[r].odds, 0);
    let n = chance() * total;
    const rarity = rarities.find((r) => (n -= UB.RARITIES[r].odds) < 0) || rarities[0];
    const list = all().filter((id) => defOf(id).rarity === rarity);
    return list[Math.floor(chance() * list.length)];
  }

  // A primeira cópia libera a carta; as outras contam para o próximo nível.
  function give(id) {
    if (!data.levels[id]) data.levels[id] = 1;
    else data.copies[id] = (data.copies[id] || 0) + 1;
  }
  // Quem juntou lenha na versão antiga recebe o equivalente em cartas, uma vez só.
  if (saved && saved.lenha > 0) {
    for (let i = Math.min(80, Math.floor(saved.lenha / 5)); i > 0; i--) give(pull(UB.RARITY_IDS));
    save();
  }

  UB.progress = {
    best: () => Number(store.get(BEST)) || 0,
    owned: (id) => !!data.levels[id],
    level: (id) => data.levels[id] || 1,
    levels: () => ({ ...data.levels }),
    copies: (id) => data.copies[id] || 0,
    count: () => all().filter((id) => data.levels[id]).length,
    // Cópias para o próximo nível: começa pelo preço da raridade e cresce a cada nível.
    need(id) {
      const level = this.level(id);
      return level >= UB.RULES.cardMaxLevel ? null : Math.ceil(UB.rarityOf(id).copies * UB.COPY_STEPS[level - 1]);
    },
    ready(id) { return this.owned(id) && this.need(id) !== null && this.copies(id) >= this.need(id); },
    upgrade(id) {
      if (!this.ready(id)) return false;
      data.copies[id] -= this.need(id);
      data.levels[id]++;
      save();
      return true;
    },

    // Quantas cartas a partida rende. A derrota também paga, pelos rounds alcançados.
    prize({ wave, won, time }) {
      const { base, everyRounds, win, speed } = UB.LOOT;
      const parts = [[`Round ${wave}`, base + Math.floor(wave / everyRounds)]];
      if (won) {
        parts.push(['Vitória', win]);
        const fast = speed.find(([minutes]) => time <= minutes * 60);
        if (fast) parts.push([`Venceu em menos de ${fast[0]} min`, fast[1]]);
      }
      return parts;
    },
    // Sorteia e guarda as recompensas. Toda vitória garante uma carta épica ou lendária.
    reward(match) {
      const parts = this.prize(match);
      const total = parts.reduce((s, [, n]) => s + n, 0);
      const got = new Map();
      for (let i = 0; i < total; i++) {
        const id = pull(match.won && i === 0 ? ['epico', 'lendario'] : UB.RARITY_IDS);
        const item = got.get(id) || { id, count: 0, fresh: !data.levels[id] };
        item.count++;
        got.set(id, item);
        give(id);
      }
      if (match.wave > this.best()) store.set(BEST, match.wave);
      save();
      const rank = (o) => UB.RARITY_IDS.indexOf(defOf(o.id).rarity);
      return { parts, total, items: [...got.values()].sort((a, b) => rank(b) - rank(a) || b.count - a.count) };
    },
  };
})();
