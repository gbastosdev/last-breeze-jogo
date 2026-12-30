// Todos os números de balanceamento ficam aqui. Distâncias em células, tempos em segundos.
(function () {
  const UB = (globalThis.UB = globalThis.UB || {});

  UB.RULES = {
    lives: 10,
    startCoins: 80,
    baseCost: 10,
    costStep: 2,
    maxLevel: 6,
    levelPower: 2.25,
    queueSize: 5,
    maxRepeat: 3,
    firstDelay: 4,
    waveDelay: 1.6,
    hpBase: 180,
    hpGrowth: 1.08,
    // Vida extra por round: [round, vezes]. Entre dois pontos, a passagem é gradual.
    hpCurve: [[1, 1.05], [6, 1.5], [12, 2], [22, 2.25], [32, 1.9], [38, 1.4], [39, 1.15], [40, 1.05]],
    coopHp: 1.38,
    soloHp: 0.63,
    gift: 20,
    coinGrowth: 0.06, // brasas a mais por round
    bossHp: 0.65,
    speed: 0.8,
    hasteCap: 1.1,
    blessCap: 0.9,
    waveBonus: 18,
    waveBonusStep: 6,
    cardMaxLevel: 10,
    cardLevelPower: 0.05,
    heroLevelPower: 0.08,
  };

  // Cor de cada nível em campo, do 1 ao 6.
  UB.LEVELS = [null, { name: 'Cinza', color: '#aeb4c4' }, { name: 'Verde', color: '#3fcf5c' }, { name: 'Azul', color: '#2f8dff' }, { name: 'Roxo', color: '#a94bff' }, { name: 'Vermelho', color: '#ff3b30' }, { name: 'Amarelo', color: '#ffd400' }];

  // ---- Coleção ----
  // odds: chance de sair no sorteio. copies: cópias para ir do nível 1 ao 2.
  UB.RARITIES = {
    comum: { name: 'Comum', color: '#aeb4c4', odds: 56, copies: 5 },
    incomum: { name: 'Incomum', color: '#53c86a', odds: 25, copies: 4 },
    raro: { name: 'Rara', color: '#4a9dff', odds: 12, copies: 3 },
    epico: { name: 'Épica', color: '#b765ff', odds: 5.5, copies: 2 },
    lendario: { name: 'Lendária', color: '#ff9d2e', odds: 1.5, copies: 1 },
  };
  UB.RARITY_IDS = Object.keys(UB.RARITIES);
  // Quanto o preço em cópias cresce do nível 1 ao 10.
  UB.COPY_STEPS = [1, 2, 3.5, 6, 9, 13, 18, 24, 32];
  UB.STARTER = { deck: ['pipoca', 'bumba', 'tatu', 'melado', 'quitanda'], hero: 'brasa' };
  // Cartas ganhas no fim da partida. speed: [minutos, cartas a mais], do mais rápido ao mais lento.
  UB.LOOT = { base: 3, everyRounds: 3, win: 8, speed: [[15, 9], [17, 6], [19, 3]] };

  // O herói é sempre passivo: fica no palanque e ajuda as cartas do baralho.
  // help vale só para as classes em tags (ou para todas, sem tags); coins e slow valem para a partida.
  UB.HEROES = {
    brasa: { rarity: 'comum', name: 'Dona Brasa', title: 'Guardiã do Fogo', color: '#ff7a35', passive: 'Cartas de Ataque e de Área causam mais dano', help: { tags: ['Ataque', 'Área'], damage: 0.4 } },
    fole: { rarity: 'incomum', name: 'Mestre Fole', title: 'Sanfoneiro', color: '#35b38a', passive: 'Todas as cartas recarregam mais rápido', help: { haste: 0.15 } },
    capivara: { rarity: 'raro', name: 'Comadre Capi', title: 'Dona do Caldeirão', color: '#d98a4a', passive: 'Cartas de Renda cavam muito mais rápido e inimigos rendem mais brasas', help: { tags: ['Renda'], haste: 0.5 }, coins: 0.16 },
    guara: { rarity: 'epico', name: 'Guará', title: 'Vigia da Mata', color: '#d9562f', passive: 'Cartas de Controle e Armadilha recarregam mais rápido e inimigos andam mais devagar', help: { tags: ['Controle', 'Armadilha'], haste: 0.3 }, slow: 0.08 },
    tiao: { rarity: 'comum', name: 'Tião Tropeiro', title: 'Dono da Tropa', color: '#c9964b', passive: 'Você começa com mais brasas e invocar custa menos', help: {}, start: 60, discount: 0.18 },
    luneta: { rarity: 'incomum', name: 'Nina Luneta', title: 'Astrônoma', color: '#4d6fe0', passive: 'Todas as cartas alcançam mais longe', help: { range: 0.5 } },
    curupira: { rarity: 'raro', name: 'Curupira', title: 'Pés Virados', color: '#3fa84e', passive: 'Todas as cartas podem acertar golpes críticos', help: { crit: 0.28 } },
    jaci: { rarity: 'epico', name: 'Jaci', title: 'a Onça-Pintada', color: '#f0a52e', passive: 'Todas as cartas causam mais dano, e muito mais em chefes', help: { damage: 0.14, boss: 0.45 } },
    aurora: { rarity: 'lendario', name: 'Rainha Aurora', title: 'Estrela do Arraial', color: '#c86bff', passive: 'Todas as cartas causam mais dano e recarregam mais rápido', help: { damage: 0.18, haste: 0.13 } },
  };
  UB.HERO_IDS = Object.keys(UB.HEROES);

  // tag: classe mostrada na carta. trait: a particularidade de cada carta.
  UB.CARDS = {
    pipoca: { rarity: 'comum', name: 'Pipoca', title: 'o Rojão', tag: 'Ataque', trait: 'Ataque mais rápido de todos', color: '#ffb22e', damage: 17, interval: 0.5, range: 2.3, target: 'first' },
    aroeira: { rarity: 'incomum', name: 'Aroeira', title: 'a Arqueira', tag: 'Ataque', trait: 'Maior alcance, ignora armadura', color: '#2fb59a', damage: 36, interval: 1.7, range: 3.7, target: 'strongest', pierce: true },
    palmo: { rarity: 'lendario', name: 'Sete-Palmos', title: 'o Ninja', tag: 'Ataque', trait: 'Adaga gigante: dano enorme e crítico', color: '#5a59c9', damage: 104, interval: 2.1, range: 1.7, target: 'strongest', pierce: true, crit: 0.25, critPower: 2.5 },
    bumba: { rarity: 'comum', name: 'Bumbá', title: 'o Boi Valente', tag: 'Ataque', trait: 'Só pancada: o ataque básico mais forte', color: '#c23b4e', damage: 41, interval: 0.95, range: 1.8, target: 'first' },
    tatu: { rarity: 'comum', name: 'Tatu Busca-Pé', title: 'o Fogueteiro', tag: 'Armadilha', trait: 'Deixa bombinhas na trilha', color: '#8f7bd6', damage: 82, interval: 2, range: 2.3, trap: 0.85, trapLimit: 3, trapLife: 14 },
    fornalha: { rarity: 'incomum', name: 'Fornalha', title: 'a Ferreira', tag: 'Área', trait: 'Martelada em área que racha armaduras', color: '#e2553d', damage: 29, interval: 1.5, range: 2.0, target: 'first', splash: 0.95, crack: 0.6, crackTime: 3 },
    candeeiro: { rarity: 'raro', name: 'Candeeiro', title: 'o Encantado', tag: 'Área', trait: 'Fogo que queima e ignora armadura', color: '#ff7f3f', damage: 8, interval: 1.2, range: 2.3, target: 'unburnt', splash: 0.55, burn: 13, burnTime: 3 },
    jatoba: { rarity: 'epico', name: 'Jatobá', title: 'o Brotinho', tag: 'Ataque', trait: 'Cresce: mais forte a cada round em campo', color: '#5fae3c', damage: 34, interval: 1.2, range: 2.0, target: 'first', growth: 0.15, growthWaves: 6 },
    trovoada: { rarity: 'epico', name: 'Trovoada', title: 'a Empinadora', tag: 'Área', trait: 'Raio que salta entre inimigos', color: '#3fa9f5', damage: 26, interval: 1.15, range: 2.4, target: 'first', jumps: 2, jumpRange: 1.5, jumpFalloff: 0.8 },
    melado: { rarity: 'comum', name: 'Melado', title: 'o Apicultor', tag: 'Controle', trait: 'Mel que deixa todos lentos', color: '#f2c230', damage: 22, interval: 1.1, range: 2.1, target: 'fastest', splash: 0.8, slow: 0.26, slowPerLevel: 0.05, slowTime: 1.8 },
    picole: { rarity: 'raro', name: 'Picolé', title: 'a Sorveteira', tag: 'Controle', trait: 'Congela o alvo por um instante', color: '#6fd8ea', damage: 50, interval: 1.6, range: 2.3, target: 'unstunned', stun: 0.8, stunPerLevel: 0.15, stunGuard: 1.6 },
    cordel: { rarity: 'raro', name: 'Cordel', title: 'a Contadora', tag: 'Apoio', trait: 'Marca o alvo: ele sofre mais dano', color: '#c25b9b', damage: 14, interval: 1.3, range: 3.0, target: 'strongest', mark: 0.25, markPerLevel: 0.05, markTime: 3 },
    zabumba: { rarity: 'incomum', name: 'Zabumba', title: 'o Batuqueiro', tag: 'Apoio', trait: 'Acelera o ataque dos vizinhos', color: '#a868e8', aura: 1.9, haste: 0.4, hastePerLevel: 0.15 },
    caramelo: { rarity: 'comum', name: 'Caramelo', title: 'o Vira-Lata', tag: 'Ataque', trait: 'Fica mais forte a cada carta encostada nele', color: '#e0a05a', damage: 26, interval: 0.75, range: 1.9, target: 'first', pack: 0.1 },
    tarrafa: { rarity: 'comum', name: 'Tarrafa', title: 'o Pescador', tag: 'Renda', trait: 'Pega vários na rede e ganha brasas quando derruba', color: '#3f8fb0', damage: 23, interval: 1.3, range: 2.2, target: 'first', splash: 0.65, bounty: 2 },
    mandacaru: { rarity: 'incomum', name: 'Mandacaru', title: 'o Espinhento', tag: 'Ataque', trait: 'Atira espinhos em 3 inimigos de uma vez', color: '#4fae6a', damage: 24, interval: 1, range: 2.4, target: 'first', multi: 3 },
    carranca: { rarity: 'incomum', name: 'Carranca', title: 'a Guardiã do Rio', tag: 'Ataque', trait: 'Engole inimigos quase sem vida', color: '#c8453a', damage: 45, interval: 1.25, range: 1.9, target: 'first', execute: 0.16 },
    redemoinho: { rarity: 'raro', name: 'Redemoinho', title: 'o Saci', tag: 'Controle', trait: 'Vento que empurra os inimigos para trás', color: '#e0483c', damage: 40, interval: 1.9, range: 2.2, target: 'unpushed', splash: 0.7, push: 0.6, pushPerLevel: 0.1, pushGuard: 3 },
    arruda: { rarity: 'raro', name: 'Arruda', title: 'a Benzedeira', tag: 'Apoio', trait: 'Vizinhos causam mais dano e não congelam', color: '#7fae4a', aura: 1.9, bless: 0.25, blessPerLevel: 0.09 },
    iara: { rarity: 'epico', name: 'Iara', title: 'a Voz do Rio', tag: 'Área', trait: 'O canto atinge todos ao alcance de uma vez', color: '#2fb8b0', damage: 25, interval: 1.35, range: 2.1, target: 'first', nova: true, slow: 0.15, slowPerLevel: 0.03, slowTime: 1.2 },
    boitata: { rarity: 'lendario', name: 'Boitatá', title: 'a Cobra de Fogo', tag: 'Ataque', trait: 'O jato esquenta: dói mais a cada golpe no mesmo alvo', color: '#ff6a1f', damage: 25, interval: 0.5, range: 2.5, target: 'strongest', pierce: true, ramp: 0.16, rampMax: 10 },
    quitanda: { rarity: 'comum', name: 'Cavuca', title: 'a Garimpeira', tag: 'Renda', trait: 'Cava o chão e acha brasas', color: '#ee6f9e', income: 4, interval: 7.5 },
  };
  UB.CARD_IDS = Object.keys(UB.CARDS);

  UB.ENEMIES = {
    comum: { name: 'Geadinho', hp: 1, speed: 1.25, coins: 7, leak: 1, size: 0.24, color: '#a9c7dc' },
    veloz: { name: 'Rajada', hp: 0.62, speed: 1.95, coins: 7, leak: 1, size: 0.2, color: '#d7f3ff' },
    enxame: { name: 'Granizo', hp: 0.36, speed: 1.45, coins: 3, leak: 1, size: 0.15, color: '#8eb4e8' },
    blindado: { name: 'Casca de Gelo', hp: 1.7, speed: 0.95, coins: 13, leak: 1, size: 0.29, color: '#6f8fb0', armor: 0.45 },
    curandeiro: { name: 'Sopro Azul', hp: 1.3, speed: 1.1, coins: 13, leak: 1, size: 0.25, color: '#7be0d0', heal: 0.04, healRange: 1.5 },
    divisor: { name: 'Nevasco', hp: 1.6, speed: 1.05, coins: 8, leak: 1, size: 0.31, color: '#b9b6ea', splitInto: 'enxame', splitCount: 3 },
    gemeo: { name: 'Gêmeo de Gelo', hp: 4.5, speed: 0.95, coins: 24, leak: 2, size: 0.33, color: '#7fb6f0', twin: true, twinTime: 6, revives: 2 },
    mamute: { name: 'Mamute de Neve', hp: 9, speed: 0.5, coins: 60, leak: 3, size: 0.4, color: '#b9d3ea', boss: true, mini: true },
    guardiao: { name: 'Portão Partido', hp: 22, speed: 0.75, coins: 120, leak: 5, size: 0.42, color: '#5f7fb8', boss: true, shield: 0.35, shieldDelay: 3 },
    maeGeada: { name: 'Mãe-Geada', hp: 30, speed: 0.65, coins: 200, leak: 6, size: 0.52, color: '#cfe9ff', boss: true, freezeEvery: 7, freezeCount: 2, freezeTime: 4 },
    coruja: { name: 'Coruja da Nevasca', hp: 34, speed: 0.6, coins: 280, leak: 8, size: 0.52, color: '#c9c4f5', boss: true, dashEvery: 6, dashTime: 1.1, dash: 3 },
    inverno: { name: 'O Longo Inverno', hp: 42, speed: 0.6, coins: 0, leak: 99, size: 0.6, color: '#eef6ff', boss: true, freezeEvery: 8, freezeCount: 3, freezeTime: 4, phases: true },
  };

  // 40 rounds. Cada lado recebe a sua horda; mini chefes (5, 15, 25, 35) vêm no meio dela
  // e chefes (10, 20, 30, 40) vêm sozinhos, um de cada lado.
  // Grupos: [tipo, quantidade, intervalo entre eles, atraso inicial]
  UB.WAVES = [
    { groups: [['comum', 7, 1.3, 0]] },
    { groups: [['comum', 10, 1.1, 0]] },
    { groups: [['comum', 7, 1.2, 0], ['veloz', 4, 1, 7]] },
    { groups: [['veloz', 9, 0.9, 0], ['comum', 6, 1, 6]] },
    { title: 'Mini chefe', groups: [['comum', 9, 1.1, 0], ['mamute', 1, 1, 3]] },
    { title: 'Granizo', groups: [['enxame', 28, 0.32, 0]] },
    { groups: [['blindado', 6, 1.8, 0], ['comum', 7, 1, 4]] },
    { title: 'Gêmeos de Gelo', groups: [['gemeo', 1, 1, 0], ['enxame', 14, 0.4, 3], ['veloz', 7, 0.9, 7]] },
    { groups: [['blindado', 8, 1.4, 0], ['enxame', 16, 0.4, 7]] },
    { title: 'Chefe: Portão Partido', groups: [['guardiao', 1, 1, 0]] },

    { title: 'Ventania', groups: [['veloz', 22, 0.45, 0]] },
    { groups: [['curandeiro', 3, 3, 1], ['comum', 14, 0.8, 0]] },
    { groups: [['divisor', 9, 1.4, 0]] },
    { title: 'Gêmeos de Gelo', groups: [['gemeo', 1, 1, 0], ['blindado', 7, 1.2, 2], ['curandeiro', 2, 2.4, 3.5]] },
    { title: 'Mini chefe', groups: [['blindado', 7, 1.3, 0], ['mamute', 1, 1, 3], ['curandeiro', 2, 3, 4]] },
    { title: 'Granizo', groups: [['enxame', 34, 0.28, 0], ['blindado', 5, 1.5, 3]] },
    { groups: [['veloz', 16, 0.5, 0], ['divisor', 5, 1.4, 3]] },
    { title: 'Gêmeos de Gelo', groups: [['gemeo', 1, 1, 0], ['divisor', 6, 1.3, 2], ['veloz', 8, 0.7, 5]] },
    { groups: [['blindado', 11, 0.9, 0], ['curandeiro', 3, 2, 2]] },
    { title: 'Chefe: Mãe-Geada', groups: [['maeGeada', 1, 1, 0]] },

    { groups: [['comum', 26, 0.42, 0]] },
    { title: 'Ventania', groups: [['veloz', 30, 0.32, 0]] },
    { groups: [['divisor', 10, 1.1, 0], ['curandeiro', 3, 2.5, 2]] },
    { title: 'Gêmeos de Gelo', groups: [['gemeo', 1, 1, 0], ['blindado', 9, 1, 2], ['enxame', 18, 0.35, 5]] },
    { title: 'Mini chefe', groups: [['comum', 10, 0.8, 0], ['mamute', 1, 1, 3], ['veloz', 12, 0.6, 5]] },
    { title: 'Granizo', groups: [['enxame', 58, 0.17, 0]] },
    { groups: [['blindado', 13, 0.8, 0], ['curandeiro', 4, 2, 2]] },
    { title: 'Gêmeos de Gelo', groups: [['gemeo', 1, 1, 0], ['divisor', 7, 1.1, 2], ['veloz', 12, 0.6, 5]] },
    { groups: [['divisor', 9, 1, 0], ['blindado', 7, 1.2, 4]] },
    { title: 'Chefe: Coruja da Nevasca', groups: [['coruja', 1, 1, 0]] },

    { title: 'Ventania', groups: [['veloz', 38, 0.26, 0]] },
    { groups: [['comum', 16, 0.6, 0], ['blindado', 8, 1.1, 3], ['curandeiro', 3, 2.4, 2]] },
    { title: 'Granizo', groups: [['enxame', 40, 0.24, 0], ['divisor', 6, 1.2, 4]] },
    { title: 'Gêmeos de Gelo', groups: [['gemeo', 1, 1, 0], ['blindado', 11, 0.9, 2], ['curandeiro', 4, 2, 3]] },
    { title: 'Mini chefe', groups: [['divisor', 8, 1.1, 0], ['mamute', 1, 1, 3], ['curandeiro', 3, 2.5, 4]] },
    { groups: [['veloz', 24, 0.36, 0], ['enxame', 34, 0.24, 4]] },
    { groups: [['blindado', 16, 0.7, 0], ['curandeiro', 4, 2, 2]] },
    { title: 'Gêmeos de Gelo', groups: [['gemeo', 1, 1, 0], ['veloz', 16, 0.5, 2], ['divisor', 7, 1.1, 5]] },
    { title: 'A última horda', groups: [['divisor', 8, 1.1, 0], ['blindado', 9, 1, 3], ['veloz', 12, 0.6, 6], ['curandeiro', 4, 2, 4]] },
    { title: 'Chefe final: O Longo Inverno', groups: [['inverno', 1, 1, 0]] },
  ];})();
