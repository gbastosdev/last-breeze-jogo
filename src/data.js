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
    hpBase: 164,
    hpGrowth: 1.13,
    coopHp: 1.32,
    soloHp: 0.8,
    duetWindow: 4,
    duetStun: 1.6,
    duetDamage: 0.18,
    duetBoss: 0.05,
    gift: 20,
    speed: 0.8,
    hasteCap: 1.1,
    waveBonus: 18,
    waveBonusStep: 6,
    cardMaxLevel: 10,
    cardLevelPower: 0.07,
    heroLevelPower: 0.1,
  };

  // O herói lidera o baralho: um bônus constante para todas as cartas e uma habilidade ativa.
  UB.HEROES = {
    brasa: { name: 'Dona Brasa', title: 'Guardiã do Fogo', color: '#ff7a35', passive: 'Todas as cartas causam mais dano', damage: 0.12, skill: 'Fagulhada', skillText: 'Queima todos os inimigos em campo', cooldown: 35, blast: 0.22, blastBoss: 0.05 },
    fole: { name: 'Mestre Fole', title: 'Sanfoneiro', color: '#35b38a', passive: 'Todas as cartas atacam mais rápido', haste: 0.14, skill: 'Arrasta-pé', skillText: 'Acelera muito as cartas por 6 s', cooldown: 35, rush: 0.7, rushTime: 6 },
    capivara: { name: 'Comadre Capi', title: 'Dona do Caldeirão', color: '#d98a4a', passive: 'Inimigos derrotados rendem mais brasas', coins: 0.15, skill: 'Caldo Quente', skillText: 'Entrega um punhado de brasas', cooldown: 40, gift: 30, giftPerWave: 8 },
    guara: { name: 'Guará', title: 'Vigia da Mata', color: '#d9562f', passive: 'Todos os inimigos andam mais devagar', slow: 0.12, skill: 'Uivo Gelado', skillText: 'Paralisa todos os inimigos', cooldown: 35, howl: 2.5, howlBoss: 1.4 },
  };
  UB.HERO_IDS = Object.keys(UB.HEROES);

  // tag: classe mostrada na carta. trait: a particularidade de cada carta.
  UB.CARDS = {
    pipoca: { name: 'Pipoca', title: 'o Rojão', tag: 'Ataque', trait: 'Ataque mais rápido de todos', color: '#ffb22e', damage: 17, interval: 0.5, range: 2.3, target: 'first' },
    aroeira: { name: 'Aroeira', title: 'a Arqueira', tag: 'Ataque', trait: 'Maior alcance, ignora armadura', color: '#2fb59a', damage: 36, interval: 1.7, range: 3.7, target: 'strongest', pierce: true },
    palmo: { name: 'Sete-Palmos', title: 'o Ninja', tag: 'Ataque', trait: 'Adaga gigante: dano enorme e crítico', color: '#5a59c9', damage: 74, interval: 2.1, range: 1.7, target: 'strongest', pierce: true, crit: 0.25, critPower: 2.5 },
    bumba: { name: 'Bumbá', title: 'o Boi Valente', tag: 'Ataque', trait: 'Só pancada: o ataque básico mais forte', color: '#c23b4e', damage: 41, interval: 0.95, range: 1.8, target: 'first' },
    tatu: { name: 'Tatu Busca-Pé', title: 'o Fogueteiro', tag: 'Armadilha', trait: 'Deixa bombinhas na trilha', color: '#8f7bd6', damage: 82, interval: 2, range: 2.3, trap: 0.85, trapLimit: 3, trapLife: 14 },
    fornalha: { name: 'Fornalha', title: 'a Ferreira', tag: 'Área', trait: 'Martelada em área que racha armaduras', color: '#e2553d', damage: 29, interval: 1.5, range: 2.0, target: 'first', splash: 0.95, crack: 0.6, crackTime: 3 },
    candeeiro: { name: 'Candeeiro', title: 'o Encantado', tag: 'Área', trait: 'Fogo que queima e ignora armadura', color: '#ff7f3f', damage: 8, interval: 1.2, range: 2.3, target: 'unburnt', splash: 0.55, burn: 13, burnTime: 3 },
    jatoba: { name: 'Jatobá', title: 'o Brotinho', tag: 'Ataque', trait: 'Cresce: mais forte a cada wave em campo', color: '#5fae3c', damage: 34, interval: 1.2, range: 2.0, target: 'first', growth: 0.15, growthWaves: 6 },
    trovoada: { name: 'Trovoada', title: 'a Empinadora', tag: 'Área', trait: 'Raio que salta entre inimigos', color: '#3fa9f5', damage: 26, interval: 1.15, range: 2.4, target: 'first', jumps: 2, jumpRange: 1.5, jumpFalloff: 0.8 },
    melado: { name: 'Melado', title: 'o Apicultor', tag: 'Controle', trait: 'Mel que deixa todos lentos', color: '#f2c230', damage: 22, interval: 1.1, range: 2.1, target: 'fastest', splash: 0.8, slow: 0.26, slowPerLevel: 0.05, slowTime: 1.8 },
    picole: { name: 'Picolé', title: 'a Sorveteira', tag: 'Controle', trait: 'Congela o alvo por um instante', color: '#6fd8ea', damage: 50, interval: 1.6, range: 2.3, target: 'unstunned', stun: 0.8, stunPerLevel: 0.15, stunGuard: 1.6 },
    cordel: { name: 'Cordel', title: 'a Contadora', tag: 'Apoio', trait: 'Marca o alvo: ele sofre mais dano', color: '#c25b9b', damage: 14, interval: 1.3, range: 3.0, target: 'strongest', mark: 0.25, markPerLevel: 0.05, markTime: 3 },
    zabumba: { name: 'Zabumba', title: 'o Batuqueiro', tag: 'Apoio', trait: 'Acelera o ataque dos vizinhos', color: '#a868e8', aura: 1.9, haste: 0.4, hastePerLevel: 0.15 },
    quitanda: { name: 'Quitanda', title: 'a Feirante', tag: 'Renda', trait: 'Gera brasas para invocar', color: '#ee6f9e', income: 4, interval: 7.5 },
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
    guardiao: { name: 'Portão Partido', hp: 9, speed: 0.8, coins: 63, leak: 3, size: 0.42, color: '#5f7fb8', boss: true, shield: 0.35, shieldDelay: 3 },
    maeGeada: { name: 'Mãe-Geada', hp: 24, speed: 0.62, coins: 154, leak: 5, size: 0.52, color: '#cfe9ff', boss: true, freezeEvery: 7, freezeCount: 2, freezeTime: 4 },
    inverno: { name: 'O Longo Inverno', hp: 32, speed: 0.55, coins: 0, leak: 99, size: 0.6, color: '#eef6ff', boss: true, freezeEvery: 8, freezeCount: 3, freezeTime: 4, phases: true },
  };

  // Grupos: [tipo, quantidade, intervalo entre eles, atraso inicial]
  UB.WAVES = [
    { groups: [['comum', 7, 1.3, 0]] },
    { groups: [['comum', 10, 1.1, 0]] },
    { groups: [['comum', 7, 1.2, 0], ['veloz', 4, 1, 7]] },
    { groups: [['veloz', 9, 0.9, 0], ['comum', 6, 1, 6]] },
    { title: 'Miniboss', groups: [['guardiao', 1, 1, 0], ['comum', 8, 1.3, 3]] },
    { groups: [['enxame', 22, 0.4, 0]] },
    { groups: [['blindado', 6, 1.8, 0], ['comum', 7, 1, 4]] },
    { title: 'Gêmeos de Gelo', groups: [['gemeo', 1, 1, 0], ['enxame', 14, 0.4, 3], ['veloz', 7, 0.9, 7]] },
    { groups: [['blindado', 8, 1.4, 0], ['enxame', 16, 0.4, 7]] },
    { title: 'Boss', groups: [['maeGeada', 1, 1, 0], ['comum', 12, 1.8, 5]] },
    { groups: [['curandeiro', 3, 3, 1], ['comum', 14, 0.8, 0]] },
    { groups: [['divisor', 9, 1.5, 0]] },
    { title: 'Gêmeos de Gelo', groups: [['gemeo', 1, 1, 0], ['blindado', 8, 1.2, 2], ['curandeiro', 3, 2.4, 3.5]] },
    { groups: [['divisor', 7, 1.4, 0], ['veloz', 9, 0.9, 5]] },
    { title: 'Miniboss duplo', groups: [['guardiao', 2, 5, 0], ['curandeiro', 3, 3, 2]] },
    { groups: [['enxame', 36, 0.28, 0], ['blindado', 7, 1.5, 3]] },
    { groups: [['veloz', 20, 0.5, 0], ['divisor', 7, 1.4, 4]] },
    { title: 'Gêmeos de Gelo', groups: [['gemeo', 1, 1, 0], ['blindado', 11, 0.9, 2], ['curandeiro', 4, 2, 3]] },
    { groups: [['divisor', 9, 1.2, 0], ['veloz', 10, 0.8, 5], ['curandeiro', 3, 3, 2]] },
    { title: 'Boss final', groups: [['inverno', 1, 1, 0], ['comum', 14, 2, 6], ['blindado', 6, 4, 12]] },
  ];
})();
