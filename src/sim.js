// Regras do jogo, sem tela nem som.
// Toda jogada entra por command(). A mesma semente e as mesmas jogadas dão a mesma partida,
// então o co-op online só troca jogadas, nunca o estado do jogo.
(function () {
  const UB = (globalThis.UB = globalThis.UB || {});

  UB.rng = function (seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  UB.Sim = class {
    // players: [{ deck: [5 ids], hero: id, levels: { id: nível } }]
    constructor({ seed, players }) {
      const R = UB.RULES;
      this.setup = { seed, players };
      this.board = UB.buildBoard(seed, players.length);
      this.random = UB.rng(seed);
      this.lives = R.lives;
      this.wave = 0;
      this.time = 0;
      this.tick = 0;
      this.status = 'playing';
      this.units = this.board.slots.map(() => null);
      this.frozen = this.board.slots.map(() => 0);
      this.enemies = [];
      this.spawns = [];
      this.traps = [];
      this.events = [];
      this.log = [];
      this.nextId = 1;
      this.kills = 0;
      // Dano de verdade causado por jogador e por carta, para o placar do fim.
      this.stats = players.map(() => ({ total: 0, cards: {} }));
      this.players = players.map((p) => ({
        deck: p.deck.slice(), hero: p.hero, levels: p.levels || {}, coins: R.startCoins,
        summons: 0, queue: [], last: null, streak: 0,
      }));
      this.players.forEach((p, i) => { p.coins += Math.round(this.heroBonus(i, 'start')); });
      for (const p of this.players) while (p.queue.length < R.queueSize) p.queue.push(this.draw(p));
    }

    emit(type, data) {
      this.events.push({ type, ...data });
    }

    cost(player = 0) {
      const full = UB.RULES.baseCost + this.players[player].summons * UB.RULES.costStep;
      return Math.ceil(full * (1 - Math.min(0.3, this.heroBonus(player, 'discount'))));
    }

    draw(p) {
      const options = p.streak >= UB.RULES.maxRepeat ? p.deck.filter((d) => d !== p.last) : p.deck;
      const type = options[Math.floor(this.random() * options.length)];
      p.streak = type === p.last ? p.streak + 1 : 1;
      p.last = type;
      return type;
    }

    takeNext(player) {
      const p = this.players[player];
      p.queue.push(this.draw(p));
      return p.queue.shift();
    }

    place(slot, type, level, owner = 0) {
      this.units[slot] = { id: this.nextId++, type, level, owner, cooldown: 0.25, born: this.wave };
    }

    // ---- Jogadas ----
    command(c) {
      if (this.status !== 'playing' || !this.players[c.player]) return false;
      const run = { summon: () => this.summon(c.player, c.slot), merge: () => this.merge(c.player, c.from, c.to), gift: () => this.gift(c.player), ping: () => this.ping(c.player, c.slot) }[c.type];
      const done = run ? run() : false;
      if (done) this.log.push({ tick: this.tick, ...c });
      return done;
    }

    canUse(player, slot) {
      const s = this.board.slots[slot];
      return !!s && (s.owner === player || s.owner === -1);
    }

    summon(player, slot) {
      const p = this.players[player];
      if (!this.canUse(player, slot) || this.units[slot] || this.frozen[slot] > 0 || p.coins < this.cost(player)) return false;
      p.coins -= this.cost(player);
      p.summons++;
      this.place(slot, this.takeNext(player), 1, player);
      this.emit('summon', { slot });
      return true;
    }

    canMerge(player, from, to) {
      const a = this.units[from];
      const b = this.units[to];
      return !!(from !== to && a && b && a.owner === player && b.owner === player && a.type === b.type && a.level === b.level &&
        a.level < UB.RULES.maxLevel && this.frozen[from] <= 0 && this.frozen[to] <= 0);
    }

    // O tipo do resultado vem da frente da fila; o nível sobe um.
    merge(player, from, to) {
      if (!this.canMerge(player, from, to)) return false;
      const level = this.units[to].level + 1;
      this.units[from] = null;
      this.place(to, this.takeNext(player), level, player);
      this.emit('merge', { slot: to, level });
      return true;
    }

    gift(player) {
      const to = this.players[1 - player];
      const p = this.players[player];
      if (!to || p.coins < UB.RULES.gift) return false;
      p.coins -= UB.RULES.gift;
      to.coins += UB.RULES.gift;
      this.emit('gift', { player });
      return true;
    }

    ping(player, slot) {
      if (!this.board.slots[slot]) return false;
      this.emit('ping', { player, slot });
      return true;
    }

    // ---- Bônus ----
    heroPower(p) {
      return 1 + UB.RULES.heroLevelPower * ((p.levels[p.hero] || 1) - 1);
    }
    // Efeitos do herói que valem para a partida: brasas e lentidão.
    heroBonus(player, key) {
      const p = this.players[player];
      return (UB.HEROES[p.hero][key] || 0) * this.heroPower(p);
    }
    // Ajuda do herói a uma carta do próprio dono, conforme a classe dela.
    heroHelp(unit, key) {
      const p = this.players[unit.owner];
      const { help } = UB.HEROES[p.hero];
      const fits = !help.tags || help.tags.includes(UB.CARDS[unit.type].tag);
      return fits ? (help[key] || 0) * this.heroPower(p) : 0;
    }
    cardPower(unit) {
      return 1 + UB.RULES.cardLevelPower * ((this.players[unit.owner].levels[unit.type] || 1) - 1);
    }
    // Força extra de quem cresce a cada wave que passa em campo.
    growthOf(unit) {
      const def = UB.CARDS[unit.type];
      return def.growth ? def.growth * Math.min(def.growthWaves, this.wave - unit.born) : 0;
    }
    powerOf(unit) {
      return UB.pow(UB.RULES.levelPower, unit.level - 1) * (1 + this.growthOf(unit)) * this.cardPower(unit) * (1 + this.heroHelp(unit, 'damage'));
    }
    // Soma da ajuda dos vizinhos de apoio: 'haste' acelera, 'bless' aumenta o dano.
    auraAt(slot, key) {
      const { x, y } = this.board.slots[slot];
      let sum = 0;
      this.units.forEach((u, i) => {
        if (!u || i === slot || !UB.CARDS[u.type][key] || this.frozen[i] > 0) return;
        const o = this.board.slots[i];
        if (UB.len(o.x - x, o.y - y) <= UB.CARDS[u.type].aura) sum += this.auraOf(u, key);
      });
      return Math.min(sum, UB.RULES[key + 'Cap']);
    }
    auraOf(unit, key) {
      const def = UB.CARDS[unit.type];
      return (def[key] + def[key + 'PerLevel'] * (unit.level - 1)) * this.cardPower(unit);
    }
    hasteAt(slot) {
      return this.auraAt(slot, 'haste') + this.heroHelp(this.units[slot], 'haste');
    }
    // Força no lugar onde a carta está: conta a benção e, para quem anda em bando, os vizinhos encostados.
    powerAt(slot) {
      const unit = this.units[slot];
      const { pack } = UB.CARDS[unit.type];
      let power = this.powerOf(unit) * (1 + this.auraAt(slot, 'bless'));
      if (pack) {
        const { x, y } = this.board.slots[slot];
        const near = this.units.filter((u, i) => u && i !== slot && UB.len(this.board.slots[i].x - x, this.board.slots[i].y - y) < 1.1).length;
        power *= 1 + pack * near;
      }
      return power;
    }
    critOf(unit) {
      const def = UB.CARDS[unit.type];
      return { chance: (def.crit || 0) + this.heroHelp(unit, 'crit'), times: def.critPower || 2 };
    }
    // Números mostrados no painel: já contam nível, herói, vizinhos e crescimento.
    statsOf(slot) {
      const unit = this.units[slot];
      const def = UB.CARDS[unit.type];
      const power = this.powerAt(slot);
      const crit = this.critOf(unit);
      const wait = def.interval ? def.interval / (1 + this.hasteAt(slot)) : 0;
      const hit = (def.damage || 0) * power * (def.trap ? 1 : 1 + crit.chance * (crit.times - 1)) * (1 + (def.ramp || 0) * (unit.heat || 0));
      return {
        wait,
        dps: wait ? hit / wait + (def.burn || 0) * power : 0,
        coins: def.income ? this.incomeOf(unit) : 0,
        boost: def.aura ? this.auraOf(unit, def.bless ? 'bless' : 'haste') : 0,
      };
    }
    incomeOf(unit) {
      return Math.round(UB.CARDS[unit.type].income * UB.pow(2.1, unit.level - 1) * this.cardPower(unit));
    }
    rangeOf(unit) {
      const def = UB.CARDS[unit.type];
      return def.aura || (def.range ? def.range + 0.1 * (unit.level - 1) + this.heroHelp(unit, 'range') : 0);
    }

    // ---- Waves e inimigos ----
    startWave() {
      const def = UB.WAVES[this.wave];
      const wait = this.wave ? UB.RULES.waveDelay : UB.RULES.firstDelay;
      if (this.wave) for (const p of this.players) p.coins += UB.RULES.waveBonus + UB.RULES.waveBonusStep * this.wave;
      this.wave++;
      this.board.lanes.forEach((_, lane) => {
        for (const [type, count, gap, delay] of def.groups) {
          // Sozinho, a horda se divide entre as entradas; no co-op cada lado recebe a horda inteira.
          // Chefes e gêmeos são sempre um de cada lado.
          const { boss, twin } = UB.ENEMIES[type];
          for (let i = 0; i < count; i++) if (this.players.length > 1 || boss || twin || i % 2 === (lane + this.wave) % 2) this.spawns.push({ type, lane, at: this.time + wait + delay + i * gap });
        }
      });
      this.spawns.sort((a, b) => a.at - b.at);
      this.emit('wave', { wave: this.wave, title: def.title });
    }

    hpAt(wave) {
      const { hpBase, hpGrowth, hpCurve } = UB.RULES;
      const next = hpCurve.findIndex(([n]) => n >= wave);
      const [b, y] = hpCurve[next < 0 ? hpCurve.length - 1 : next];
      const [a, x] = hpCurve[Math.max(0, (next < 0 ? hpCurve.length : next) - 1)];
      return hpBase * UB.pow(hpGrowth, wave - 1) * (b > a ? x + ((y - x) * (wave - a)) / (b - a) : y);
    }

    spawnEnemy(type, wave, dist, lane = 0) {
      const def = UB.ENEMIES[type];
      const hp = this.hpAt(wave) * def.hp * (def.boss && !def.mini ? UB.RULES.bossHp : 1) * (this.players.length > 1 ? UB.RULES.coopHp : UB.RULES.soloHp);
      const enemy = {
        id: this.nextId++, type, wave, lane, dist, hp, maxHp: hp, shield: def.shield ? hp * def.shield : 0, sinceHit: 0,
        slow: 0, slowLeft: 0, stunLeft: 0, stunGuard: 0, pushGuard: 0, mark: 0, markLeft: 0, burn: 0, burnLeft: 0, crackLeft: 0,
        struck: -1, revived: 0, twinLeft: 0, ability: def.freezeEvery || 0, dashIn: def.dashEvery || 0, phase: 1, dead: false, ...this.board.lanes[lane].at(dist),
      };
      this.enemies.push(enemy);
      return enemy;
    }

    armorOf(enemy) {
      const armor = enemy.type === 'inverno' && enemy.phase === 3 ? 0.4 : UB.ENEMIES[enemy.type].armor || 0;
      return enemy.crackLeft > 0 ? armor * (1 - UB.CARDS.fornalha.crack) : armor;
    }

    // Só conta o que saiu da vida ou do escudo: golpe maior que o inimigo não vale mais.
    tally(unit, amount) {
      if (!unit || !(amount > 0)) return;
      unit.dealt = (unit.dealt || 0) + amount;
      const s = this.stats[unit.owner];
      s.total += amount;
      s.cards[unit.type] = (s.cards[unit.type] || 0) + amount;
    }

    // Número que salta na tela. Não muda nada no jogo.
    pop(enemy, amount, unit, extra) {
      if (unit && amount >= 1) this.emit('hit', { id: enemy.id, x: enemy.x, y: enemy.y, amount, owner: unit.owner, boss: !!UB.ENEMIES[enemy.type].boss, ...extra });
    }

    hit(enemy, damage, pierce, unit, extra) {
      if (enemy.dead) return 0;
      let left = (pierce ? damage : damage * (1 - this.armorOf(enemy))) * (enemy.markLeft > 0 ? 1 + enemy.mark : 1);
      const dealt = Math.min(left, enemy.hp + enemy.shield);
      this.tally(unit, dealt);
      enemy.sinceHit = 0;
      if (enemy.shield > 0) {
        const absorbed = Math.min(enemy.shield, left);
        enemy.shield -= absorbed;
        left -= absorbed;
      }
      enemy.hp -= left;
      if (enemy.hp <= 0) this.kill(enemy);
      else if (UB.ENEMIES[enemy.type].phases) this.updatePhase(enemy);
      if (extra !== false) this.pop(enemy, dealt, unit, extra);
      return dealt;
    }

    updatePhase(enemy) {
      const ratio = enemy.hp / enemy.maxHp;
      const phase = ratio > 0.66 ? 1 : ratio > 0.33 ? 2 : 3;
      if (phase <= enemy.phase) return;
      enemy.phase = phase;
      this.freezeSlots(UB.ENEMIES[enemy.type].freezeCount, UB.ENEMIES[enemy.type].freezeTime);
      this.emit('phase', { x: enemy.x, y: enemy.y, phase });
    }

    kill(enemy) {
      const def = UB.ENEMIES[enemy.type];
      enemy.dead = true;
      if (def.twin) {
        // O gêmeo que sobra tem poucos segundos de vida solitária antes de trazer o irmão de volta.
        const other = this.enemies.find((e) => e !== enemy && !e.dead && e.type === enemy.type);
        if (other && enemy.revived < def.revives) {
          other.twinLeft = def.twinTime;
          other.fallen = { lane: enemy.lane, dist: enemy.dist, wave: enemy.wave, revived: enemy.revived + 1 };
          this.emit('twin', { x: enemy.x, y: enemy.y });
          return;
        }
      }
      this.kills++;
      // No co-op, cada jogador recebe pelo seu lado da trilha.
      const owner = enemy.lane % this.players.length;
      this.players[owner].coins += Math.round(def.coins * (1 + UB.RULES.coinGrowth * (enemy.wave - 1)) * (1 + this.heroBonus(owner, 'coins')));
      this.emit('kill', { owner, x: enemy.x, y: enemy.y, enemy: enemy.type, phase: enemy.phase, color: def.color, boss: !!def.boss });
      for (let i = 0; i < (def.splitCount || 0); i++) this.spawnEnemy(def.splitInto, enemy.wave, Math.max(0, enemy.dist - 0.35 * i), enemy.lane);
    }

    // ---- Cartas em ação ----
    // Até count alvos ao alcance, do melhor para o pior.
    pickTargets(slot, unit, count) {
      const def = UB.CARDS[unit.type];
      const { x, y } = this.board.slots[slot];
      const range = this.rangeOf(unit);
      const list = [];
      for (const e of this.enemies) {
        if (e.dead || UB.len(e.x - x, e.y - y) > range) continue;
        let score = e.dist;
        if (def.target === 'strongest') score = e.hp + e.shield + this.armorOf(e) * e.maxHp;
        if (def.target === 'fastest') score = (e.slowLeft > 0 ? 0 : 100) + e.dist;
        if (def.target === 'unburnt') score = (e.burnLeft > 0.4 ? 0 : 100) + e.dist;
        if (def.target === 'unstunned') score = (e.stunGuard > 0 ? 0 : 100) + e.dist;
        if (def.target === 'unpushed') score = (e.pushGuard > 0 ? 0 : 100) + e.dist;
        // Quem esquenta o jato não larga o alvo.
        if (def.ramp && e.id === unit.focus) score = Infinity;
        list.push([score, e]);
      }
      return list.sort((a, b) => (a[0] === b[0] ? a[1].id - b[1].id : b[0] - a[0])).slice(0, count).map((o) => o[1]);
    }

    applyEffects(e, def, unit, power) {
      if (def.burn && !(e.burnLeft > 0 && e.burn > def.burn * power)) e.burnBy = unit;
      const up = unit.level - 1;
      const { boss } = UB.ENEMIES[e.type];
      e.struck = this.time;
      if (def.slow) {
        const slow = Math.min(0.55, def.slow + def.slowPerLevel * up);
        e.slow = Math.max(e.slowLeft > 0 ? e.slow : 0, boss ? slow / 2 : slow);
        e.slowLeft = def.slowTime;
      }
      // Depois de congelado, o inimigo resiste por um tempo: ninguém fica preso para sempre.
      if (def.stun && e.stunGuard <= 0) {
        e.stunLeft = (def.stun + def.stunPerLevel * up) * (boss ? 0.35 : 1);
        e.stunGuard = e.stunLeft + def.stunGuard;
      }
      if (def.push && e.pushGuard <= 0) {
        e.dist = Math.max(0, e.dist - (def.push + def.pushPerLevel * up) * (boss ? 0.25 : 1));
        e.pushGuard = def.pushGuard;
      }
      if (def.mark) {
        e.mark = Math.max(e.markLeft > 0 ? e.mark : 0, def.mark + def.markPerLevel * up);
        e.markLeft = def.markTime;
      }
      if (def.burn) {
        e.burn = Math.max(e.burnLeft > 0 ? e.burn : 0, def.burn * power);
        e.burnLeft = def.burnTime;
      }
    }

    act(slot, unit) {
      const def = UB.CARDS[unit.type];
      const power = this.powerAt(slot);
      if (def.income) {
        const coins = this.incomeOf(unit);
        this.players[unit.owner].coins += coins;
        this.emit('income', { slot, coins });
        return true;
      }
      if (def.trap) return this.layTrap(slot, unit, power);
      const targets = this.pickTargets(slot, unit, def.nova ? 99 : def.multi || 1);
      const [target] = targets;
      if (!target) return false;
      const { x, y } = target;
      const { chance, times } = this.critOf(unit);
      const crit = chance > 0 && this.random() < chance;
      let damage = def.damage * power * (crit ? times : 1);
      if (def.ramp) {
        unit.heat = unit.focus === target.id ? Math.min(def.rampMax, unit.heat + 1) : 0;
        unit.focus = target.id;
        damage *= 1 + def.ramp * unit.heat;
      }
      let hits = targets;
      if (def.splash) hits = this.enemies.filter((e) => !e.dead && UB.len(e.x - x, e.y - y) <= def.splash);
      if (def.jumps) hits = this.chainFrom(target, def.jumps + Math.floor((unit.level - 1) / 2), def.jumpRange);
      const points = def.jumps || def.multi || def.nova ? hits.map((e) => [e.x, e.y]) : [[x, y]];
      const bossUp = 1 + this.heroHelp(unit, 'boss');
      for (const e of hits) {
        const { boss, twin } = UB.ENEMIES[e.type];
        const extra = boss ? bossUp : 1;
        this.applyEffects(e, def, unit, power * extra);
        this.hit(e, damage * extra, def.pierce, unit, { crit });
        if (def.execute && !e.dead && !boss && !twin && e.hp < e.maxHp * def.execute) {
          this.tally(unit, e.hp + e.shield);
          this.pop(e, e.hp + e.shield, unit, { crit: true });
          this.kill(e);
        }
        if (def.bounty && e.dead) {
          const coins = Math.round(def.bounty * unit.level * this.cardPower(unit));
          this.players[unit.owner].coins += coins;
          this.emit('income', { slot, coins });
        }
        if (def.crack) e.crackLeft = def.crackTime;
        if (def.jumps) damage *= def.jumpFalloff;
      }
      this.emit('shot', { slot, unit: unit.type, level: unit.level, x, y, points, crit });
      return true;
    }

    layTrap(slot, unit, power) {
      const def = UB.CARDS[unit.type];
      const { x, y } = this.board.slots[slot];
      const range = this.rangeOf(unit);
      if (this.traps.filter((t) => t.unit === unit.id).length >= def.trapLimit) return false;
      const spots = [];
      for (const lane of this.board.lanes) {
        for (let d = 0.8; d < lane.length - 0.4; d += 0.4) {
          const p = lane.at(d);
          if (UB.len(p.x - x, p.y - y) <= range && !this.traps.some((t) => UB.len(t.x - p.x, t.y - p.y) < 0.35)) spots.push(p);
        }
      }
      if (!spots.length) return false;
      const spot = spots[Math.floor(this.random() * spots.length)];
      this.traps.push({ ...spot, by: unit, unit: unit.id, level: unit.level, damage: def.damage * power, bossUp: 1 + this.heroHelp(unit, 'boss'), radius: def.trap, left: def.trapLife, arm: 0.35 });
      this.emit('trap', { slot, x: spot.x, y: spot.y });
      return true;
    }

    stepTraps(dt) {
      for (const t of this.traps) {
        t.left -= dt;
        t.arm -= dt;
        if (t.arm > 0 || !this.enemies.some((e) => !e.dead && UB.len(e.x - t.x, e.y - t.y) < 0.35)) continue;
        for (const e of this.enemies.filter((o) => !o.dead && UB.len(o.x - t.x, o.y - t.y) <= t.radius)) {
          e.struck = this.time;
          this.hit(e, t.damage * (UB.ENEMIES[e.type].boss ? t.bossUp : 1), false, t.by, { trap: true });
        }
        t.left = 0;
        this.emit('boom', { x: t.x, y: t.y, radius: t.radius });
      }
      this.traps = this.traps.filter((t) => t.left > 0);
    }

    // Alvo inicial e os próximos, sempre saltando para o inimigo mais perto do último.
    chainFrom(target, jumps, range) {
      const hits = [target];
      while (hits.length <= jumps) {
        const from = hits[hits.length - 1];
        let next = null;
        let nearest = range;
        for (const e of this.enemies) {
          const d = UB.len(e.x - from.x, e.y - from.y);
          if (!e.dead && !hits.includes(e) && d <= nearest) [next, nearest] = [e, d];
        }
        if (!next) break;
        hits.push(next);
      }
      return hits;
    }

    freezeSlots(count, time) {
      const free = this.units.map((u, i) => i).filter((i) => this.units[i] && this.frozen[i] <= 0 && !this.auraAt(i, 'bless'));
      for (let n = 0; n < count && free.length; n++) {
        const [slot] = free.splice(Math.floor(this.random() * free.length), 1);
        this.frozen[slot] = time;
        this.emit('freeze', { slot });
      }
    }

    moveEnemies(dt) {
      const drag = 1 - Math.min(0.3, this.players.reduce((s, _, i) => s + this.heroBonus(i, 'slow'), 0));
      const pace = this.board.pace * UB.RULES.speed * drag;
      for (const e of this.enemies) {
        if (e.dead) continue;
        const def = UB.ENEMIES[e.type];
        // O fogo ignora armadura.
        // Os números da queimadura saem juntos, de meio em meio segundo.
        if (e.burnLeft > 0) {
          e.burnSum = (e.burnSum || 0) + this.hit(e, e.burn * Math.min(dt, e.burnLeft), true, e.burnBy, false);
          e.burnTime = (e.burnTime || 0) + dt;
          if (e.dead || e.burnTime >= 0.5 || e.burnLeft <= dt) {
            this.pop(e, e.burnSum, e.burnBy, { burn: true });
            e.burnSum = e.burnTime = 0;
          }
        }
        if (e.dead) continue;
        for (const key of ['slowLeft', 'stunLeft', 'stunGuard', 'pushGuard', 'markLeft', 'burnLeft', 'crackLeft']) e[key] = Math.max(0, e[key] - dt);
        let speed = e.stunLeft > 0 ? 0 : def.speed * pace * (e.slowLeft > 0 ? 1 - e.slow : 1);
        if (def.phases) speed *= [1, 1.15, 1.35][e.phase - 1];
        // Rasante: de tempos em tempos dispara por um instante.
        if (def.dashEvery) {
          e.dashIn -= dt;
          if (e.dashIn <= 0) speed *= def.dash;
          if (e.dashIn <= -def.dashTime) e.dashIn = def.dashEvery;
        }
        e.dist += speed * dt;
        Object.assign(e, this.board.lanes[e.lane].at(e.dist));
        e.sinceHit += dt;
        if (e.twinLeft > 0) {
          e.twinLeft = Math.max(0, e.twinLeft - dt);
          if (!e.twinLeft) {
            const f = e.fallen;
            const back = this.spawnEnemy(e.type, f.wave, f.dist, f.lane);
            back.hp = back.maxHp * 0.5;
            back.revived = f.revived;
            this.emit('revive', { x: back.x, y: back.y });
          }
        }
        if (def.shield && e.sinceHit > def.shieldDelay) e.shield = Math.min(e.maxHp * def.shield, e.shield + e.maxHp * 0.08 * dt);
        if (def.heal) {
          for (const o of this.enemies) {
            if (o !== e && !o.dead && !UB.ENEMIES[o.type].boss && UB.len(o.x - e.x, o.y - e.y) <= def.healRange) o.hp = Math.min(o.maxHp, o.hp + o.maxHp * def.heal * dt);
          }
        }
        if (def.freezeEvery) {
          e.ability -= dt;
          if (e.ability <= 0) {
            e.ability = def.freezeEvery;
            this.freezeSlots(def.freezeCount, def.freezeTime);
          }
        }
        if (e.dist >= this.board.lanes[e.lane].length) {
          e.dead = true;
          // Qualquer um que passa gasta uma chance; o chefe final gasta todas.
          const lost = def.final ? this.lives : Math.min(1, this.lives);
          this.lives -= lost;
          this.emit('leak', { lost });
        }
      }
    }

    // Resumo curto do estado, para conferir se os dois computadores seguem iguais.
    checksum() {
      let h = this.lives + this.kills * 31 + this.wave * 977 + this.nextId * 7;
      for (const p of this.players) h = (h * 33 + p.coins) >>> 0;
      for (const e of this.enemies) h = (h * 33 + Math.round(e.hp * 8) + Math.round(e.dist * 1000)) >>> 0;
      return h & 0xffff;
    }

    step(dt) {
      if (this.status !== 'playing') return;
      this.time += dt;
      this.tick++;
      // A próxima wave só sai quando o último inimigo da anterior cai.
      if (!this.spawns.length && !this.enemies.length) {
        if (this.wave === UB.WAVES.length) {
          this.status = 'won';
          this.emit('won', {});
          return;
        }
        this.startWave();
      }
      while (this.spawns.length && this.spawns[0].at <= this.time) {
        const s = this.spawns.shift();
        this.spawnEnemy(s.type, this.wave, 0, s.lane);
      }
      this.moveEnemies(dt);
      this.stepTraps(dt);
      this.units.forEach((unit, slot) => {
        if (this.frozen[slot] > 0) {
          this.frozen[slot] = Math.max(0, this.frozen[slot] - dt);
          return;
        }
        if (!unit || UB.CARDS[unit.type].aura) return;
        unit.cooldown -= dt * (1 + this.hasteAt(slot));
        if (unit.cooldown <= 0) unit.cooldown = this.act(slot, unit) ? UB.CARDS[unit.type].interval : 0;
      });
      this.enemies = this.enemies.filter((e) => !e.dead);
      if (this.lives <= 0) {
        this.status = 'lost';
        this.emit('lost', {});
      }
    }
  };
})();
