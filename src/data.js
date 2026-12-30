// Todos os números de balanceamento ficam aqui. Distâncias em células, tempos em segundos.
(function () {
  const UB = (globalThis.UB = globalThis.UB || {});

  UB.RULES = {
    lives: 2,
    startCoins: 80,
    baseCost: 10,
    costStep: 2,
    maxLevel: 6,
    levelPower: 2.25,
    queueSize: 5,
    firstDelay: 4,
    waveDelay: 1.6,
    hpBase: 188,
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
    cardLevelPower: 0.05, // dano, cura de brasas e bônus de apoio
    cardLevelStats: 0.03, // velocidade de ataque e efeitos
    heroLevelPower: 0.08,
  };

  // Cor de cada nível em campo, do 1 ao 6.
  UB.LEVELS = [null, { name: 'Gray', color: '#aeb4c4' }, { name: 'Green', color: '#3fcf5c' }, { name: 'Blue', color: '#2f8dff' }, { name: 'Purple', color: '#a94bff' }, { name: 'Red', color: '#ff3b30' }, { name: 'Yellow', color: '#ffd400' }];

  // ---- Coleção ----
  // odds: chance de sair no sorteio. copies: cópias para ir do nível 1 ao 2.
  UB.RARITIES = {
    comum: { name: 'Common', color: '#aeb4c4', odds: 56, copies: 5 },
    incomum: { name: 'Uncommon', color: '#53c86a', odds: 25, copies: 4 },
    raro: { name: 'Rare', color: '#4a9dff', odds: 12, copies: 3 },
    epico: { name: 'Epic', color: '#b765ff', odds: 5.5, copies: 2 },
    lendario: { name: 'Legendary', color: '#ff9d2e', odds: 1.5, copies: 1 },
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
    brasa: { rarity: 'comum', name: 'Lady Ember', title: 'Keeper of the Fire', color: '#ff7a35', passive: 'Attack and Area cards deal more damage', help: { tags: ['Attack', 'Area'], damage: 0.4 } },
    fole: { rarity: 'incomum', name: 'Maestro Bellows', title: 'Accordion Player', color: '#35b38a', passive: 'All cards reload faster', help: { haste: 0.15 } },
    capivara: { rarity: 'raro', name: 'Auntie Capy', title: 'Cauldron Owner', color: '#d98a4a', passive: 'Income cards dig much faster and enemies drop more embers', help: { tags: ['Income'], haste: 0.5 }, coins: 0.16 },
    guara: { rarity: 'epico', name: 'Maned Wolf', title: 'Forest Watcher', color: '#d9562f', passive: 'Control and Trap cards reload faster and enemies walk slower', help: { tags: ['Control', 'Trap'], haste: 0.3 }, slow: 0.08 },
    tiao: { rarity: 'comum', name: 'Drover Tom', title: 'Boss of the Herd', color: '#c9964b', passive: 'You start with more embers and summoning costs less', help: {}, start: 60, discount: 0.18 },
    luneta: { rarity: 'incomum', name: 'Nina Spyglass', title: 'Astronomer', color: '#4d6fe0', passive: 'All cards reach farther', help: { range: 0.5 } },
    curupira: { rarity: 'raro', name: 'Curupira', title: 'Backward Feet', color: '#3fa84e', passive: 'All cards can land critical hits', help: { crit: 0.28 } },
    jaci: { rarity: 'epico', name: 'Jaci', title: 'the Jaguar', color: '#f0a52e', passive: 'All cards deal more damage, much more to bosses', help: { damage: 0.14, boss: 0.45 } },
    aurora: { rarity: 'lendario', name: 'Queen Aurora', title: 'Star of the Party', color: '#c86bff', passive: 'All cards deal more damage and reload faster', help: { damage: 0.18, haste: 0.13 } },
  };
  UB.HERO_IDS = Object.keys(UB.HEROES);

  // tag: classe mostrada na carta. trait: a particularidade de cada carta.
  UB.CARDS = {
    pipoca: { rarity: 'comum', name: 'Popcorn', title: 'the Firecracker', tag: 'Attack', trait: 'Fastest attack of all', color: '#ffb22e', damage: 17, interval: 0.5, range: 2.3, target: 'first' },
    aroeira: { rarity: 'incomum', name: 'Rowan', title: 'the Archer', tag: 'Attack', trait: 'Longest range, ignores armor', color: '#2fb59a', damage: 36, interval: 1.7, range: 3.7, target: 'strongest', pierce: true },
    palmo: { rarity: 'lendario', name: 'Longblade', title: 'the Ninja', tag: 'Attack', trait: 'Giant dagger: huge damage and crits', color: '#5a59c9', damage: 104, interval: 2.1, range: 1.7, target: 'strongest', pierce: true, crit: 0.25, critPower: 2.5 },
    bumba: { rarity: 'comum', name: 'Bumba', title: 'the Brave Bull', tag: 'Attack', trait: 'Pure punch: the strongest basic attack', color: '#c23b4e', damage: 41, interval: 0.95, range: 1.8, target: 'first' },
    tatu: { rarity: 'comum', name: 'Rocket Armadillo', title: 'the Pyrotechnist', tag: 'Trap', trait: 'Leaves little bombs on the trail', color: '#8f7bd6', damage: 82, interval: 2, range: 2.3, trap: 0.85, trapLimit: 3, trapLife: 14 },
    fornalha: { rarity: 'incomum', name: 'Forge', title: 'the Blacksmith', tag: 'Area', trait: 'Area hammer that cracks armor', color: '#e2553d', damage: 29, interval: 1.5, range: 2.0, target: 'first', splash: 0.95, crack: 0.6, crackTime: 3 },
    candeeiro: { rarity: 'raro', name: 'Lantern', title: 'the Enchanted', tag: 'Area', trait: 'Fire that burns and ignores armor', color: '#ff7f3f', damage: 8, interval: 1.2, range: 2.3, target: 'unburnt', splash: 0.55, burn: 13, burnTime: 3 },
    jatoba: { rarity: 'epico', name: 'Sprout', title: 'the Little Tree', tag: 'Attack', trait: 'Grows: stronger every round on the field', color: '#5fae3c', damage: 34, interval: 1.2, range: 2.0, target: 'first', growth: 0.15, growthWaves: 6 },
    trovoada: { rarity: 'epico', name: 'Thunder', title: 'the Kite Flyer', tag: 'Area', trait: 'Lightning that jumps between enemies', color: '#3fa9f5', damage: 26, interval: 1.15, range: 2.4, target: 'first', jumps: 2, jumpRange: 1.5, jumpFalloff: 0.8 },
    melado: { rarity: 'comum', name: 'Honey', title: 'the Beekeeper', tag: 'Control', trait: 'Honey that slows everyone down', color: '#f2c230', damage: 22, interval: 1.1, range: 2.1, target: 'fastest', splash: 0.8, slow: 0.26, slowPerLevel: 0.05, slowTime: 1.8 },
    picole: { rarity: 'raro', name: 'Popsicle', title: 'the Ice Cream Maker', tag: 'Control', trait: 'Freezes the target for a moment', color: '#6fd8ea', damage: 50, interval: 1.6, range: 2.3, target: 'unstunned', stun: 0.8, stunPerLevel: 0.15, stunGuard: 1.6 },
    cordel: { rarity: 'raro', name: 'Ballad', title: 'the Storyteller', tag: 'Support', trait: 'Marks the target: it takes more damage', color: '#c25b9b', damage: 14, interval: 1.3, range: 3.0, target: 'strongest', mark: 0.25, markPerLevel: 0.05, markTime: 3 },
    zabumba: { rarity: 'incomum', name: 'Drummer', title: 'the Beat Maker', tag: 'Support', trait: 'Speeds up neighbors’ attacks', color: '#a868e8', aura: 1.9, haste: 0.4, hastePerLevel: 0.15 },
    caramelo: { rarity: 'comum', name: 'Caramel', title: 'the Stray Dog', tag: 'Attack', trait: 'Stronger for every card touching it', color: '#e0a05a', damage: 26, interval: 0.75, range: 1.9, target: 'first', pack: 0.1 },
    tarrafa: { rarity: 'comum', name: 'Netter', title: 'the Fisher', tag: 'Income', trait: 'Nets several and earns embers on takedowns', color: '#3f8fb0', damage: 23, interval: 1.3, range: 2.2, target: 'first', splash: 0.65, bounty: 2 },
    mandacaru: { rarity: 'incomum', name: 'Cactus', title: 'the Prickly', tag: 'Attack', trait: 'Shoots spines at 3 enemies at once', color: '#4fae6a', damage: 24, interval: 1, range: 2.4, target: 'first', multi: 3 },
    carranca: { rarity: 'incomum', name: 'Figurehead', title: 'the River Guardian', tag: 'Attack', trait: 'Swallows nearly dead enemies', color: '#c8453a', damage: 45, interval: 1.25, range: 1.9, target: 'first', execute: 0.16 },
    redemoinho: { rarity: 'raro', name: 'Whirlwind', title: 'the Saci', tag: 'Control', trait: 'Wind that pushes enemies back', color: '#e0483c', damage: 40, interval: 1.9, range: 2.2, target: 'unpushed', splash: 0.7, push: 0.6, pushPerLevel: 0.1, pushGuard: 3 },
    arruda: { rarity: 'raro', name: 'Rue', title: 'the Healer', tag: 'Support', trait: 'Neighbors deal more damage and can’t freeze', color: '#7fae4a', aura: 1.9, bless: 0.25, blessPerLevel: 0.09 },
    iara: { rarity: 'epico', name: 'Iara', title: 'the River Voice', tag: 'Area', trait: 'Her song hits everything in range at once', color: '#2fb8b0', damage: 25, interval: 1.35, range: 2.1, target: 'first', nova: true, slow: 0.15, slowPerLevel: 0.03, slowTime: 1.2 },
    boitata: { rarity: 'lendario', name: 'Boitata', title: 'the Fire Snake', tag: 'Attack', trait: 'Heats up: hits harder on the same target', color: '#ff6a1f', damage: 25, interval: 0.5, range: 2.5, target: 'strongest', pierce: true, ramp: 0.16, rampMax: 10 },
    quitanda: { rarity: 'comum', name: 'Digger', title: 'the Prospector', tag: 'Income', trait: 'Digs the ground and finds embers', color: '#ee6f9e', income: 4, interval: 7.5 },
  };
  UB.CARD_IDS = Object.keys(UB.CARDS);

  // A carta no nível dela na coleção: subir de nível melhora tudo, não só o dano.
  // Dano, renda e bônus de apoio são multiplicados na simulação (cardLevelPower).
  const leveled = new Map();
  UB.cardAt = function (id, level = 1) {
    const base = UB.CARDS[id];
    if (level <= 1) return base;
    const key = `${id}/${level}/${UB.RULES.cardLevelStats}`;
    if (leveled.has(key)) return leveled.get(key);
    const up = 1 + UB.RULES.cardLevelStats * (level - 1);
    const reach = 1 + 0.01 * (level - 1);
    const def = { ...base };
    if (def.interval) def.interval /= up;
    for (const k of ['slow', 'slowTime', 'stun', 'mark', 'markTime', 'burnTime', 'push', 'execute', 'growth', 'ramp', 'pack', 'crit', 'critPower', 'crack', 'crackTime', 'trapLife']) if (def[k]) def[k] *= up;
    if (def.crack) def.crack = Math.min(0.9, def.crack);
    for (const k of ['range', 'splash', 'trap', 'jumpRange']) if (def[k]) def[k] *= reach;
    leveled.set(key, def);
    return def;
  };

  UB.ENEMIES = {
    comum: { name: 'Frostling', hp: 1, speed: 1.25, coins: 7, size: 0.24, color: '#a9c7dc' },
    veloz: { name: 'Gust', hp: 0.62, speed: 1.95, coins: 7, size: 0.2, color: '#d7f3ff' },
    enxame: { name: 'Hail', hp: 0.36, speed: 1.45, coins: 3, size: 0.15, color: '#8eb4e8' },
    blindado: { name: 'Ice Shell', hp: 1.7, speed: 0.95, coins: 13, size: 0.29, color: '#6f8fb0', armor: 0.45 },
    curandeiro: { name: 'Blue Breath', hp: 1.3, speed: 1.1, coins: 13, size: 0.25, color: '#7be0d0', heal: 0.04, healRange: 1.5 },
    divisor: { name: 'Snowburst', hp: 1.6, speed: 1.05, coins: 8, size: 0.31, color: '#b9b6ea', splitInto: 'enxame', splitCount: 3 },
    gemeo: { name: 'Ice Twin', hp: 4.5, speed: 0.95, coins: 24, size: 0.33, color: '#7fb6f0', twin: true, twinTime: 6, revives: 2 },
    mamute: { name: 'Snow Mammoth', hp: 9, speed: 0.5, coins: 60, size: 0.4, color: '#b9d3ea', boss: true, mini: true },
    guardiao: { name: 'Broken Gate', hp: 22, speed: 0.75, coins: 120, size: 0.42, color: '#5f7fb8', boss: true, final: true, shield: 0.35, shieldDelay: 3 },
    maeGeada: { name: 'Mother Frost', hp: 30, speed: 0.65, coins: 200, size: 0.52, color: '#cfe9ff', boss: true, final: true, freezeEvery: 7, freezeCount: 2, freezeTime: 4 },
    coruja: { name: 'Storm Owl', hp: 34, speed: 0.6, coins: 280, size: 0.52, color: '#c9c4f5', boss: true, final: true, dashEvery: 6, dashTime: 1.1, dash: 3 },
    inverno: { name: 'The Long Winter', hp: 46, speed: 0.6, coins: 0, size: 0.6, color: '#eef6ff', boss: true, final: true, freezeEvery: 8, freezeCount: 3, freezeTime: 4, phases: true },
  };

  // 40 rounds. Cada lado recebe a sua horda; mini chefes (5, 15, 25, 35) vêm no meio dela
  // e chefes (10, 20, 30, 40) vêm sozinhos, um de cada lado.
  // Grupos: [tipo, quantidade, intervalo entre eles, atraso inicial]
  UB.WAVES = [
    { groups: [['comum', 7, 1.3, 0]] },
    { groups: [['comum', 10, 1.1, 0]] },
    { groups: [['comum', 7, 1.2, 0], ['veloz', 4, 1, 7]] },
    { groups: [['veloz', 9, 0.9, 0], ['comum', 6, 1, 6]] },
    { title: 'Mini boss', groups: [['comum', 9, 1.1, 0], ['mamute', 1, 1, 3]] },
    { title: 'Hail', groups: [['enxame', 28, 0.32, 0]] },
    { groups: [['blindado', 6, 1.8, 0], ['comum', 7, 1, 4]] },
    { title: 'Ice Twins', groups: [['gemeo', 1, 1, 0], ['enxame', 14, 0.4, 3], ['veloz', 7, 0.9, 7]] },
    { groups: [['blindado', 8, 1.4, 0], ['enxame', 16, 0.4, 7]] },
    { title: 'Boss: Broken Gate', groups: [['guardiao', 1, 1, 0]] },

    { title: 'Windstorm', groups: [['veloz', 22, 0.45, 0]] },
    { groups: [['curandeiro', 3, 3, 1], ['comum', 14, 0.8, 0]] },
    { groups: [['divisor', 9, 1.4, 0]] },
    { title: 'Ice Twins', groups: [['gemeo', 1, 1, 0], ['blindado', 7, 1.2, 2], ['curandeiro', 2, 2.4, 3.5]] },
    { title: 'Mini boss', groups: [['blindado', 7, 1.3, 0], ['mamute', 1, 1, 3], ['curandeiro', 2, 3, 4]] },
    { title: 'Hail', groups: [['enxame', 34, 0.28, 0], ['blindado', 5, 1.5, 3]] },
    { groups: [['veloz', 16, 0.5, 0], ['divisor', 5, 1.4, 3]] },
    { title: 'Ice Twins', groups: [['gemeo', 1, 1, 0], ['divisor', 6, 1.3, 2], ['veloz', 8, 0.7, 5]] },
    { groups: [['blindado', 11, 0.9, 0], ['curandeiro', 3, 2, 2]] },
    { title: 'Boss: Mother Frost', groups: [['maeGeada', 1, 1, 0]] },

    { groups: [['comum', 26, 0.42, 0]] },
    { title: 'Windstorm', groups: [['veloz', 30, 0.32, 0]] },
    { groups: [['divisor', 10, 1.1, 0], ['curandeiro', 3, 2.5, 2]] },
    { title: 'Ice Twins', groups: [['gemeo', 1, 1, 0], ['blindado', 9, 1, 2], ['enxame', 18, 0.35, 5]] },
    { title: 'Mini boss', groups: [['comum', 10, 0.8, 0], ['mamute', 1, 1, 3], ['veloz', 12, 0.6, 5]] },
    { title: 'Hail', groups: [['enxame', 58, 0.17, 0]] },
    { groups: [['blindado', 13, 0.8, 0], ['curandeiro', 4, 2, 2]] },
    { title: 'Ice Twins', groups: [['gemeo', 1, 1, 0], ['divisor', 7, 1.1, 2], ['veloz', 12, 0.6, 5]] },
    { groups: [['divisor', 9, 1, 0], ['blindado', 7, 1.2, 4]] },
    { title: 'Boss: Storm Owl', groups: [['coruja', 1, 1, 0]] },

    { title: 'Windstorm', groups: [['veloz', 38, 0.26, 0]] },
    { groups: [['comum', 16, 0.6, 0], ['blindado', 8, 1.1, 3], ['curandeiro', 3, 2.4, 2]] },
    { title: 'Hail', groups: [['enxame', 40, 0.24, 0], ['divisor', 6, 1.2, 4]] },
    { title: 'Ice Twins', groups: [['gemeo', 1, 1, 0], ['blindado', 11, 0.9, 2], ['curandeiro', 4, 2, 3]] },
    { title: 'Mini boss', groups: [['divisor', 8, 1.1, 0], ['mamute', 1, 1, 3], ['curandeiro', 3, 2.5, 4]] },
    { groups: [['veloz', 24, 0.36, 0], ['enxame', 34, 0.24, 4]] },
    { groups: [['blindado', 16, 0.7, 0], ['curandeiro', 4, 2, 2]] },
    { title: 'Ice Twins', groups: [['gemeo', 1, 1, 0], ['veloz', 16, 0.5, 2], ['divisor', 7, 1.1, 5]] },
    { title: 'The last horde', groups: [['divisor', 8, 1.1, 0], ['blindado', 9, 1, 3], ['veloz', 12, 0.6, 6], ['curandeiro', 4, 2, 4]] },
    { title: 'Final boss: The Long Winter', groups: [['inverno', 1, 1, 0]] },
  ];})();
