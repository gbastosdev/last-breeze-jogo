// Níveis permanentes de cartas e heróis, guardados neste navegador.
(function () {
  const UB = (globalThis.UB = globalThis.UB || {});
  const KEY = 'ultima-brasa-progresso';
  const BEST = 'ultima-brasa-recorde';
  let data = { lenha: 0, levels: {} };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && saved.levels) data = { lenha: Number(saved.lenha) || 0, levels: saved.levels };
  } catch { /* começa do zero */ }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* sem armazenamento */ }
  }

  UB.progress = {
    best() {
      try { return Number(localStorage.getItem(BEST)) || 0; } catch { return 0; }
    },
    get lenha() { return data.lenha; },
    level: (id) => Math.max(1, Math.min(UB.RULES.cardMaxLevel, data.levels[id] || 1)),
    levels: () => ({ ...data.levels }),
    cost(id) {
      const level = this.level(id);
      return level >= UB.RULES.cardMaxLevel ? null : 25 * level;
    },
    upgrade(id) {
      const cost = this.cost(id);
      if (cost === null || data.lenha < cost) return false;
      data.lenha -= cost;
      data.levels[id] = this.level(id) + 1;
      save();
      return true;
    },
    // Recompensa ao fim da partida, mesmo na derrota.
    reward(wave, won) {
      const lenha = wave * 2 + (won ? 60 : 0);
      data.lenha += lenha;
      try { if (wave > this.best()) localStorage.setItem(BEST, wave); } catch { /* sem recorde */ }
      save();
      return lenha;
    },
  };
})();
