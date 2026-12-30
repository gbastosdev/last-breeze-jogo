// Liga a simulação à tela, ao mouse/toque, ao teclado, ao menu e ao parceiro online.
(function () {
  const UB = globalThis.UB;
  const $ = (id) => document.getElementById(id);
  const STEP = 1 / 60;
  const canvas = $('tela');
  const ui = { clock: 0, hover: null, drag: null, waiting: [], ping: false, info: null };
  const choice = { deck: UB.STARTER.deck.slice(), hero: UB.STARTER.hero, mode: 'coop' };
  let renderer;
  try {
    renderer = new UB.Renderer($('cena'), canvas);
  } catch (error) {
    $('painel').hidden = false;
    $('painel').textContent = `The game needs WebGL2. Update your browser or turn on hardware acceleration. (${error.message})`;
    return;
  }
  let sim;
  let me = 0;
  let running = false; // false também no menu e na pausa
  let pending = 0;
  let previous = performance.now();
  let noticeTimer = 0;
  let queueKey = '';
  let waveKey = '';
  let link = null;
  let ready = false;
  let helper = false; // o robô joga no lugar do parceiro
  let waited = 0;
  let room = null;

  const online = () => !!link && link.state === 'open';
  const playing = () => online() && link.playing;

  function setText(id, text) {
    if ($(id).textContent !== text) $(id).textContent = text;
  }
  function notice(text) {
    $('aviso').textContent = text;
    $('aviso').classList.add('visivel');
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => $('aviso').classList.remove('visivel'), 1800);
  }
  function el(tag, className, html = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.innerHTML = html;
    return node;
  }
  function button(label, className, onclick) {
    const b = el('button', className, label);
    b.onclick = onclick;
    return b;
  }

  // ---- Partida ----
  const loadout = () => ({ deck: choice.deck.slice(), hero: choice.hero, levels: UB.progress.levels() });
  function pickPartner() {
    const ids = UB.CARD_IDS.slice();
    const take = (list) => list.splice(Math.floor(Math.random() * list.length), 1)[0];
    return { deck: Array.from({ length: 5 }, () => take(ids)), hero: take(UB.HERO_IDS.slice()), levels: UB.progress.levels() };
  }
  function load(setup, player = 0) {
    me = player;
    sim = new UB.Sim(setup);
    renderer.setBoard(sim.board, me);
    Object.assign(ui, { hover: null, drag: null, waiting: [], ping: false, info: null });
    queueKey = waveKey = '';
    ui.dps = new Map();
    history.length = 0;
    pending = waited = 0;
    const other = sim.players[1 - me];
    $('parceiro').hidden = !other;
    if (other) {
      UB.portrait($('parceiro').querySelector('canvas'), other.hero);
      setText('parceiroEstado', UB.HEROES[other.hero].name);
      $('parceiro').style.setProperty('--cor', me ? '#35c9ae' : '#ff7fb0');
    }
  }
  function begin() {
    UB.audio.unlock();
    running = true;
    ready = false;
    closeDeckFull();
    $('painel').hidden = true;
  }
  async function finish(won) {
    const ended = sim;
    const loot = UB.progress.reward({ wave: sim.wave, won, time: sim.time });
    if (won) {
      notice('Victory!');
      renderer.celebrate();
    }
    let text = won
      ? `You survived all ${UB.WAVES.length} rounds with ${sim.lives} of ${UB.RULES.lives} flames.`
      : `You reached round ${sim.wave} and defeated ${sim.kills} creatures.`;
    const minutes = Math.floor(sim.time / 60);
    text += ` Time: ${minutes}:${String(Math.floor(sim.time % 60)).padStart(2, '0')}.`;
    if (playing()) {
      link.playing = false;
      if (link.relayed) text += ` The connection has used ${Math.round((await link.route()).bytes / 1024)} KB of the relay server so far.`;
    }
    // Deixa a última animação aparecer antes do painel.
    setTimeout(() => { if (sim === ended) showLoot(won ? 'The ember held on' : 'The fire went out', text, loot, ended); }, won ? 1900 : 1100);
  }

  // ---- Sala com o amigo ----
  const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
  let nextSeed = newSeed();
  let invited = UB.cleanCode(new URLSearchParams(location.search).get('sala'));
  function forgetInvite() {
    invited = null;
    if (/[?&]sala=/.test(location.search)) history.replaceState(null, '', location.pathname);
  }
  function takeOver(text) {
    if (sim.players.length > 1 && !helper && sim.status === 'playing') {
      helper = true;
      notice(text);
    }
  }
  function lobby(title, ...content) {
    running = false;
    const panel = $('painel');
    panel.hidden = false;
    panel.className = 'sala';
    panel.replaceChildren(el('h1', '', title), ...content);
  }
  const say = (text) => { if ($('estado')) $('estado').textContent = text; };
  function statusLine(text) {
    const p = el('p', '');
    p.id = 'estado';
    p.setAttribute('aria-live', 'polite');
    p.textContent = text;
    return p;
  }
  const cancelButton = () => button('Back', '', () => {
    if (room) room.cancel();
    room = null;
    ready = false;
    if (online()) link.hello(null);
    menu(...HOME);
  });

  // O jogo começa sozinho quando os dois clicaram em Jogar. Quem abriu a sala dá a largada.
  function tryStart() {
    if (!online() || !link.host || !ready || !link.partner) return;
    const setup = { seed: nextSeed, players: [loadout(), link.partner] };
    nextSeed = newSeed();
    link.start(setup);
    enterGame(setup, 0);
  }
  function enterGame(setup, player) {
    helper = false;
    link.partner = null;
    load(setup, player);
    begin();
    if (document.hidden) document.title = 'Your friend joined! Last Breeze';
  }
  function play() {
    UB.audio.unlock();
    if (choice.mode === 'solo') {
      helper = false;
      load({ seed: newSeed(), players: [loadout()] });
      return begin();
    }
    if (online()) {
      ready = true;
      link.hello(loadout());
      lobby('Almost there', statusLine('Waiting for your friend to press Play...'), cancelButton());
      return tryStart();
    }
    openRoom(invited);
  }
  function playHelper() {
    if (room) room.cancel();
    room = null;
    helper = true;
    load({ seed: nextSeed, players: [loadout(), pickPartner()] });
    nextSeed = newSeed();
    begin();
  }
  const helperButton = () => button('Play with a helper', '', playHelper);

  function openRoom(code) {
    ready = true;
    const mine = !code;
    // O tabuleiro sorteado já aparece atrás enquanto o amigo não chega.
    if (mine) load({ seed: nextSeed, players: [loadout(), pickPartner()] });
    lobby(mine ? 'Creating the room' : `Room ${code}`, statusLine('Talking to the server...'), cancelButton());
    room = UB.openRoom(code, {
      status: say,
      code: showInvite,
      fail: (text) => {
        room = null;
        ready = false;
        lobby('That didn’t work', statusLine(text), button('Try again', 'principal', () => openRoom(code)), helperButton(), cancelButton());
      },
      open: (opened) => {
        link = opened;
        room = null;
        forgetInvite();
        say('Connected! Starting...');
        link.hello(loadout());
        tryStart();
      },
      hello: tryStart,
      start: (setup) => enterGame(setup, 1),
      leave: () => takeOver('Your partner left. A helper took over that side.'),
      close: () => {
        ready = false;
        takeOver('Connection lost. A helper took over.');
        if (!$('painel').hidden && $('painel').className === 'sala') menu('Connection lost', 'Press Play to open another room.');
      },
    });
  }
  function showInvite(code) {
    const address = `${location.origin}${location.pathname}?sala=${code}`;
    const copy = button('Copy link', 'principal', async () => {
      try {
        await navigator.clipboard.writeText(address);
        copy.textContent = 'Copied! Send it to your friend';
      } catch { copy.textContent = 'Could not copy: read the code out'; }
    });
    const line = el('p', 'codigo');
    line.textContent = code;
    const share = navigator.share ? [button('Share', '', () => navigator.share({ title: 'Last Breeze', text: 'Come defend the fire with me!', url: address }).catch(() => {}))] : [];
    lobby('Room code', line, copy, ...share, statusLine('Tell your friend this code: they type it in Room code and press Join. The match starts by itself.'), helperButton(), cancelButton());
  }

  // ---- Menu ----
  const HOME = ['Last Breeze', 'Protect the last campfire for 40 rounds. Merge matching cards: the result levels up but becomes the next type in line.'];
  function saveChoice() {
    try { localStorage.setItem('ultima-brasa-escolha', JSON.stringify(choice)); } catch { /* sem armazenamento */ }
  }
  function loadChoice() {
    try {
      const saved = JSON.parse(localStorage.getItem('ultima-brasa-escolha')) || {};
      if (UB.HEROES[saved.hero] && UB.progress.owned(saved.hero)) choice.hero = saved.hero;
      if (Array.isArray(saved.deck) && saved.deck.length === 5 && new Set(saved.deck).size === 5 && saved.deck.every((id) => UB.CARDS[id] && UB.progress.owned(id))) choice.deck = saved.deck;
    } catch { /* usa o baralho inicial */ }
  }
  // Números da carta no nível atual da coleção, antes do herói e das fusões.
  function cardStats(id) {
    const def = UB.cardAt(id, UB.progress.level(id));
    const power = 1 + UB.RULES.cardLevelPower * (UB.progress.level(id) - 1);
    const n = (v, digits = 2) => v.toLocaleString('en-US', { maximumFractionDigits: digits });
    const pct = (v) => `${n(v * 100, 0)}%`;
    const rows = [];
    if (def.damage) rows.push([def.trap ? 'Bomb damage' : 'Damage', n(def.damage * power, 0)], ['Speed', `${n(1 / def.interval)}/s`]);
    if (def.income) {
      const coins = Math.round(def.income * power);
      rows.push(['Embers/sec', n(coins / def.interval)], [`Every ${n(def.interval)}s`, `+${coins}`]);
    }
    if (def.bless) rows.push(['Ally damage', `+${pct(def.bless * power)}`]);
    if (def.haste) rows.push(['Ally speed', `+${pct(def.haste * power)}`]);
    if (def.burn) rows.push(['Burn', `${n(def.burn * power, 0)}/s · ${n(def.burnTime)}s`]);
    if (def.crit) rows.push(['Crit', `${pct(def.crit)} x${n(def.critPower)}`]);
    if (def.slow) rows.push(['Slow', `${pct(def.slow)} · ${n(def.slowTime)}s`]);
    if (def.stun) rows.push(['Freeze', `${n(def.stun)}s`]);
    if (def.mark) rows.push(['Mark', `+${pct(def.mark)}`]);
    if (def.multi) rows.push(['Targets', n(def.multi)]);
    if (def.nova) rows.push(['Targets', 'all']);
    if (def.jumps) rows.push(['Jumps', n(def.jumps)]);
    if (def.growth) rows.push(['Per round', `+${pct(def.growth)}`], ['Max growth', `+${pct(def.growth * def.growthWaves)}`]);
    if (def.ramp) rows.push(['Max heat', `+${pct(def.ramp * def.rampMax)}`]);
    if (def.pack) rows.push(['Per ally', `+${pct(def.pack)}`]);
    if (def.execute) rows.push(['Execute', `<${pct(def.execute)} HP`]);
    if (def.push) rows.push(['Push', `${n(def.push)} tile`]);
    if (def.crack) rows.push(['Armor break', pct(def.crack)]);
    if (def.bounty) rows.push(['Per kill', `+${Math.round(def.bounty * power)}`]);
    return rows.map(([label, v]) => `<span>${label}</span><i>${v.replace('<', '&lt;')}</i>`).join('');
  }
  // Baralho cheio: mostra as 5 escolhidas; tocar numa delas tira do baralho.
  function closeDeckFull() {
    if ($('cheio')) $('cheio').remove();
  }
  function deckFull(refresh) {
    closeDeckFull();
    const veil = el('div', '', '<div class="caixa"><b>Your deck is full</b><span>Tap a card to remove it, then pick another.</span><div class="cinco"></div></div>');
    veil.id = 'cheio';
    veil.setAttribute('role', 'dialog');
    veil.setAttribute('aria-modal', 'true');
    for (const id of choice.deck) {
      const chip = button(`<canvas></canvas><small>${UB.CARDS[id].name}</small><i aria-hidden="true">✕</i>`, 'ficha-fora', () => {
        choice.deck = choice.deck.filter((d) => d !== id);
        closeDeckFull();
        refresh();
      });
      chip.style.setProperty('--cor', UB.CARDS[id].color);
      chip.setAttribute('aria-label', `Remove ${UB.CARDS[id].name}`);
      UB.portrait(chip.querySelector('canvas'), id);
      veil.querySelector('.cinco').append(chip);
    }
    veil.querySelector('.caixa').append(button('Keep this deck', '', closeDeckFull));
    veil.onclick = (event) => { if (event.target === veil) closeDeckFull(); };
    veil.onkeydown = (event) => { if (event.key === 'Escape') closeDeckFull(); };
    document.body.append(veil);
    veil.querySelector('button').focus();
    UB.audio.unlock();
    UB.audio.play({ type: 'full' });
  }
  // Carta da coleção: clicar escolhe; o botão gasta as cópias e sobe o nível.
  function cardNode(id, def, selected, body, onPick, refresh) {
    const { progress } = UB;
    const owned = progress.owned(id);
    const rarity = UB.rarityOf(id);
    const node = el('div', 'carta' + (selected ? ' escolhida' : '') + (owned ? '' : ' presa'));
    node.style.setProperty('--cor', def.color);
    node.style.setProperty('--raro', rarity.color);
    const pick = el('button', 'marcar', `<span class="retrato"><canvas></canvas></span>${def.tag ? `<span class="classe">${def.tag}</span>` : ''}
      <span class="nivel">${owned ? `Lv ${progress.level(id)}` : 'Not found'}</span><span class="raridade">${rarity.name}</span><b>${def.name}</b><small class="titulo">${def.title}</small>${body}`);
    pick.setAttribute('aria-pressed', selected);
    pick.disabled = !owned;
    pick.onclick = onPick;
    UB.portrait(pick.querySelector('canvas'), id);
    node.append(pick);
    if (!owned) return node;
    const need = progress.need(id);
    const have = progress.copies(id);
    const up = button(need === null ? 'Max level' : progress.ready(id) ? `Level up (${need})` : `${have} of ${need} copies`, 'melhorar', () => {
      if (!progress.upgrade(id)) return;
      UB.audio.unlock();
      UB.audio.play({ type: 'merge', level: 3 });
      refresh();
    });
    up.disabled = !progress.ready(id);
    up.style.setProperty('--v', `${need === null ? 100 : Math.min(100, Math.round((100 * have) / need))}%`);
    node.append(up);
    return node;
  }
  const byRarity = (ids, defs) => ids.slice().sort((a, b) => UB.progress.owned(b) - UB.progress.owned(a) || UB.RARITY_IDS.indexOf(defs[a].rarity) - UB.RARITY_IDS.indexOf(defs[b].rarity));

  // Recompensa da partida: de onde veio e o que saiu.
  // Placar do fim: quanto cada jogador bateu, carta por carta.
  function scoreboard(ended) {
    const box = el('div', 'placar');
    const number = (n) => Math.round(n).toLocaleString('en-US');
    const order = ended.players.map((_, i) => i).sort((a, b) => (a === me ? -1 : b === me ? 1 : 0));
    for (const i of order) {
      const { total, cards } = ended.stats[i];
      const rows = Object.entries(cards).sort((a, b) => b[1] - a[1]);
      const who = i === me ? 'You' : helper ? 'Helper' : 'Partner';
      const table = el('table', '', `<caption>${who} <small>${UB.HEROES[ended.players[i].hero].name}</small></caption><thead><tr><th>Unit</th><th>Damage</th><th>Share</th></tr></thead><tbody>${rows.map(([id, n], r) => `<tr${r ? '' : ' class="topo"'}><td>${UB.CARDS[id].name}${r ? '' : ' <em>top hitter</em>'}</td><td>${number(n)}</td><td>${Math.round((100 * n) / total)}%</td></tr>`).join('') || '<tr><td colspan="3">No damage</td></tr>'}</tbody><tfoot><tr><td>Total</td><td>${number(total)}</td><td></td></tr></tfoot>`);
      if (ended.players.length > 1) table.style.setProperty('--cor', i ? '#ff7fb0' : '#35c9ae');
      box.append(table);
    }
    return box;
  }

  function showLoot(title, text, loot, ended) {
    running = false;
    const panel = $('painel');
    panel.className = 'premio';
    panel.hidden = false;
    const sum = el('div', 'soma', loot.parts.map(([label, n]) => `<span>${label} <b>+${n}</b></span>`).join('') + `<span class="total">${loot.total} cards</span>`);
    const list = el('div', 'achados');
    loot.items.forEach((o, i) => {
      const def = UB.CARDS[o.id] || UB.HEROES[o.id];
      const rarity = UB.rarityOf(o.id);
      const ready = UB.progress.ready(o.id);
      const node = el('div', 'achado', `<span class="retrato"><canvas></canvas></span><em>x${o.count}</em>${o.fresh ? '<strong>New!</strong>' : ''}<b>${def.name}</b><small>${rarity.name}${UB.HEROES[o.id] ? ' · Hero' : ''}</small>${ready ? '<small class="pode">Ready to level up</small>' : ''}`);
      node.style.setProperty('--cor', def.color);
      node.style.setProperty('--raro', rarity.color);
      node.style.animationDelay = `${i * 70}ms`;
      UB.portrait(node.querySelector('canvas'), o.id);
      list.append(node);
    });
    panel.replaceChildren(el('h1', '', title), el('p', '', text), scoreboard(ended), sum, list, button('See my collection', 'principal', () => menu(...HOME)));
    panel.scrollTop = 0;
  }

  function menu(title, text) {
    running = false;
    const panel = $('painel');
    panel.className = '';
    panel.hidden = false;
    const build = () => {
      if (panel.hidden || panel.className) return;
      const scroll = panel.scrollTop;
      const best = UB.progress.best();
      const total = UB.CARD_IDS.length + UB.HERO_IDS.length;
      panel.replaceChildren(el('h1', '', title), el('p', '', text), el('div', 'placa resumo', `<b>${UB.progress.count()}/${total}</b> in your collection${best ? ` <small>Best: round ${best}</small>` : ''}`));
      const options = el('div', 'opcoes');
      for (const [value, label] of [['coop', 'CO-OP'], ['solo', 'Solo']]) {
        const b = button(label, 'escolha', () => { choice.mode = value; build(); });
        b.setAttribute('aria-pressed', choice.mode === value);
        options.append(b);
      }
      panel.append(options);
      const heroes = el('div', 'cartas');
      for (const id of byRarity(UB.HERO_IDS, UB.HEROES)) {
        const def = UB.HEROES[id];
        heroes.append(cardNode(id, def, choice.hero === id, `<span class="traco">${def.passive}</span>`, () => { choice.hero = id; build(); }, build));
      }
      panel.append(el('h2', '', 'Hero <small>stands on the podium and helps your deck</small>'), heroes);
      const full = choice.deck.length >= 5;
      const cards = el('div', 'cartas' + (full ? ' cheio' : ''));
      cards.id = 'baralho';
      for (const id of byRarity(UB.CARD_IDS, UB.CARDS)) {
        const def = UB.CARDS[id];
        cards.append(cardNode(id, def, choice.deck.includes(id), `<span class="traco">${def.trait}</span><span class="numeros">${cardStats(id)}</span>`, () => {
          if (choice.deck.includes(id)) choice.deck = choice.deck.filter((d) => d !== id);
          else if (full) return deckFull(build);
          else choice.deck = [...choice.deck, id];
          build();
        }, build));
      }
      panel.append(el('h2', '', `Deck <small>${choice.deck.length} of 5 cards. Copies won in matches raise their level.</small>`), cards);

      const start = button('Play', 'principal', play);
      if (choice.mode === 'coop' && invited && !online()) start.textContent = `Join room ${invited}`;
      if (choice.deck.length !== 5) {
        start.textContent = `Pick 5 cards (${choice.deck.length} now)`;
        start.disabled = true;
      } else saveChoice();
      panel.append(start);
      if (choice.mode === 'coop' && !invited && !online()) {
        // Para quem recebeu só o código, sem o link.
        const form = el('form', 'entrar', '<input maxlength="4" placeholder="Room code" autocomplete="off" aria-label="Room code"><button>Join</button>');
        form.onsubmit = (event) => {
          event.preventDefault();
          const code = UB.cleanCode(form.elements[0].value);
          if (code && choice.deck.length === 5) { UB.audio.unlock(); openRoom(code); } else form.elements[0].select();
        };
        options.append(form);
      }
      panel.scrollTop = scroll;
    };
    build();
  }

  function togglePause() {
    const panel = $('painel');
    if (sim.status !== 'playing' || (!running && !panel.classList.contains('curto'))) return;
    running = !running;
    ui.drag = null;
    panel.hidden = running;
    if (running) return;
    panel.className = 'curto';
    const quit = button('Leave match', '', () => {
      if (playing()) link.leave();
      menu(...HOME);
    });
    panel.replaceChildren(el('h1', '', 'Paused'), ...(playing() ? [el('p', '', 'Your partner is waiting too.')] : []), button('Resume', 'principal', togglePause), quit);
  }

  // ---- Comandos ----
  // Online, a jogada é marcada para um instante logo à frente, igual nos dois computadores.
  function send(command) {
    if (!running) return false;
    if (!playing()) return sim.command({ player: me, ...command });
    link.order(sim, command);
    return true;
  }
  function gift() {
    if (!sim.players[1 - me]) return;
    if (sim.players[me].coins < UB.RULES.gift) notice('Not enough embers');
    else send({ type: 'gift' });
  }
  function pingMode() {
    if (!sim.players[1 - me]) return;
    if (ui.hover !== null) send({ type: 'ping', slot: ui.hover });
    else ui.ping = !ui.ping;
  }
  function summon(slot) {
    const p = sim.players[me];
    if (!sim.canUse(me, slot) || sim.units[slot] || sim.frozen[slot] > 0) return;
    if (p.coins < sim.cost(me)) return notice('Not enough embers');
    if (ui.waiting.some((o) => o.slot === slot)) return;
    if (playing()) ui.waiting.push({ slot, card: p.queue[0], until: sim.tick + link.delay + 2 });
    send({ type: 'summon', slot });
  }
  function toggleSound() {
    UB.audio.on = !UB.audio.on;
    setText('btSom', UB.audio.on ? 'Sound: on' : 'Sound: off');
  }

  const mine = (slot) => slot !== null && slot >= 0 && sim.units[slot] && sim.units[slot].owner === me;
  let press = null;
  canvas.addEventListener('pointerdown', (event) => {
    if (!running) return;
    const p = renderer.toBoard(event);
    const slot = renderer.slotAt(p, sim.units);
    if (event.button === 2 || ui.ping) {
      ui.ping = false;
      if (slot >= 0 && sim.players.length > 1) send({ type: 'ping', slot });
      return;
    }
    press = { slot, X: p.X, Y: p.Y };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('pointermove', (event) => {
    if (!running) return;
    const p = renderer.toBoard(event);
    const slot = renderer.slotAt(p, sim.units);
    ui.hover = slot >= 0 ? slot : null;
    if (!press || !mine(press.slot)) return;
    if (ui.drag || Math.hypot(p.X - press.X, p.Y - press.Y) > renderer.S * 0.25) ui.drag = { slot: press.slot, x: p.x, y: p.y };
  });
  canvas.addEventListener('pointerup', (event) => {
    if (!press) return;
    const point = renderer.toBoard(event);
    const slot = renderer.slotAt(point, sim.units);
    const from = press.slot;
    const dragged = ui.drag;
    press = ui.drag = null;
    if (event.pointerType === 'touch') ui.hover = null;
    if (!running) return;
    if (!dragged && slot === from) {
      const hero = slot < 0 || !sim.units[slot] ? renderer.heroAt(point) : -1;
      const unit = sim.units[slot];
      // Clicar de novo na mesma carta fecha o painel.
      ui.info = unit ? (ui.info && ui.info.id === unit.id ? null : { slot, id: unit.id }) : slot < 0 && hero >= 0 && hero < sim.players.length ? { hero } : null;
    }
    if (slot < 0) return;
    // Fundir é só arrastando uma carta para cima da outra; tocar apenas mostra os números.
    if (dragged) {
      if (sim.canMerge(me, from, slot)) send({ type: 'merge', from, to: slot });
    } else if (slot === from && !sim.units[slot]) summon(slot);
  });
  canvas.addEventListener('pointercancel', () => { press = ui.drag = null; });
  canvas.addEventListener('pointerleave', () => { ui.hover = null; });
  $('btSom').onclick = toggleSound;
  $('btPausa').onclick = togglePause;
  $('btPresente').onclick = gift;
  $('btAvisar').onclick = () => { ui.hover = null; pingMode(); };
  addEventListener('keydown', (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || /INPUT|TEXTAREA/.test(event.target.tagName)) return;
    const key = event.key.toLowerCase();
    const action = { m: toggleSound, p: togglePause, escape: togglePause, g: () => running && gift(), q: () => running && pingMode() }[key];
    if (action) action();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) document.title = 'Last Breeze';
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && running) togglePause(); });

  // ---- Interface ----
  $('chamas').replaceChildren(...Array.from({ length: UB.RULES.lives }, () => document.createElement('i')));
  function updateHud() {
    const p = sim.players[me];
    [...$('chamas').children].forEach((flame, i) => flame.classList.toggle('viva', i < sim.lives));
    setText('vidasNumero', String(sim.lives));
    setText('wave', `${sim.wave}/${UB.WAVES.length}`);
    setText('moedas', String(p.coins));

    // Quantos ainda faltam cair para a próxima wave sair.
    const left = {};
    for (const e of [...sim.enemies, ...sim.spawns]) left[e.type] = (left[e.type] || 0) + 1;
    const key = JSON.stringify(left);
    if (key !== waveKey) {
      const types = Object.keys(left);
      if (types.join() !== (waveKey ? Object.keys(JSON.parse(waveKey)).join() : null)) {
        $('inimigos').replaceChildren(...types.map((type) => {
          const item = el('span', '', '<canvas></canvas><em></em>');
          item.title = UB.ENEMIES[type].name;
          UB.portrait(item.querySelector('canvas'), type);
          return item;
        }));
      }
      types.forEach((type, i) => { $('inimigos').children[i].querySelector('em').textContent = `x${left[type]}`; });
      waveKey = key;
    }
    $('inimigos').hidden = !Object.keys(left).length;

    const poor = p.coins < sim.cost(me);
    const nextKey = [p.queue, sim.cost(me), poor].join('|');
    if (nextKey !== queueKey) {
      const moved = queueKey.split('|')[1] !== String(sim.cost(me)) || queueKey.split('|')[0] !== String(p.queue);
      queueKey = nextKey;
      $('fila').replaceChildren(...p.queue.map((type, i) => {
        const item = el('div', 'ficha' + (i ? '' : ' primeira') + (!i && moved ? ' nova' : '') + (!i && poor ? ' caro' : ''), `<canvas></canvas>${i ? '' : `<small>${sim.cost(me)}</small>`}`);
        item.title = `${UB.CARDS[type].name}: ${UB.CARDS[type].trait}`;
        item.style.setProperty('--cor', UB.CARDS[type].color);
        UB.portrait(item.querySelector('canvas'), type);
        return item;
      }));
    }

    const other = sim.players[1 - me];
    if (other) {
      setText('parceiroMoedas', String(other.coins));
      $('btAvisar').classList.toggle('ligado', ui.ping);
    }

    const wait = waited > 0.7 && running;
    $('dica').hidden = !ui.ping && !wait;
    if (wait) setText('dica', 'Waiting for your partner...');
    else if (ui.ping) setText('dica', 'Tap a hex to ping your partner.');
    updateCard();
  }

  // Painel da carta (ou do herói) em que se clicou: nível, dano por segundo e recarga.
  let cardKey = '';
  function updateCard() {
    const { info } = ui;
    const unit = info && info.slot !== undefined ? sim.units[info.slot] : null;
    // A carta saiu dali (fundiu): o painel fecha.
    if (info && info.slot !== undefined && (!unit || unit.id !== info.id)) ui.info = null;
    $('ficha').hidden = !ui.info;
    if (!ui.info) return;
    const owner = unit ? unit.owner : info.hero;
    const id = unit ? unit.type : sim.players[owner].hero;
    const def = unit ? UB.CARDS[id] : UB.HEROES[id];
    const key = [id, owner, unit && unit.level].join();
    if (key !== cardKey) {
      cardKey = key;
      UB.portrait($('ficha').querySelector('canvas'), id);
      $('ficha').style.setProperty('--cor', def.color);
      const grade = unit && UB.LEVELS[unit.level];
      $('ficha').style.setProperty('--nivel', grade ? grade.color : '#fff4dc');
      $('ficha').querySelector('.grau').textContent = unit ? `${grade.name} ${unit.level}/${UB.RULES.maxLevel}` : 'Hero';
      $('ficha').querySelector('.classe').textContent = unit ? def.tag : 'Passive';
    }
    const level = sim.players[owner].levels[id] || 1;
    setText('fichaNivel', `Lv. ${level}${owner === me ? '' : ' · partner’s'}`);
    setText('fichaNome', `${def.name}, ${def.title}`);
    $('ficha').querySelector('dl').hidden = !unit;
    if (!unit) return setText('fichaTexto', `${def.passive}.`);
    const s = sim.statsOf(info.slot);
    const number = (n) => n.toLocaleString('en-US', { maximumFractionDigits: n < 100 ? 1 : 0 });
    const [label, value] = s.coins ? ['Embers per second', (s.coins / s.wait).toLocaleString('en-US', { maximumFractionDigits: 2 })] : s.boost ? [def.bless ? 'Neighbor damage' : 'Neighbor speed', `+${Math.round(s.boost * 100)}%`] : ['Damage per second', number(ui.dps.get(unit.id) || 0)];
    $('fichaLinhaTotal').hidden = !!(s.coins || s.boost);
    setText('fichaTotal', number(Math.round(unit.dealt || 0)));
    setText('fichaRotulo', label);
    setText('fichaForca', value);
    $('fichaLinhaTempo').hidden = !s.wait;
    if (s.wait) setText('fichaTempo', `${s.wait.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 })} s`);
    const grown = sim.growthOf(unit) ? ` Now: +${Math.round(sim.growthOf(unit) * 100)}%.` : '';
    const next = owner === me && unit.level < UB.RULES.maxLevel ? ` Merging turns it into ${UB.CARDS[sim.players[me].queue[0]].name}.` : '';
    const each = s.coins ? ` Earns +${s.coins} each time.` : '';
    setText('fichaTexto', `${def.trait}.${each}${grown}${next}`);
  }
  function handleEvents() {
    for (const e of sim.events) {
      renderer.addEvent(e, sim);
      UB.audio.play(e);
      if (e.type === 'leak' && sim.lives > 0) notice('One got through! Last chance');
      if (e.type === 'wave' && e.wave === 1) {
        const now = sim;
        notice(UB.THEMES[sim.board.theme]);
        if (sim.players.length > 1) setTimeout(() => { if (sim === now && running && sim.wave === 1) notice(`Defend the ${me ? 'pink' : 'green'} side`); }, 2000);
      }
      else if (e.type === 'wave') notice(e.title ? `Round ${e.wave}: ${e.title}` : `Round ${e.wave}`);
      if (e.type === 'phase') notice(e.phase === 2 ? 'Winter freezes your cards' : 'Winter hardens');
      if (e.type === 'gift' && e.player !== me) notice(`Your partner sent ${UB.RULES.gift} embers`);
      if (e.type === 'won' || e.type === 'lost') finish(e.type === 'won');
    }
    sim.events.length = 0;
  }

  // Dano por segundo de verdade: o que cada carta causou nos últimos 5 segundos de jogo.
  const history = [];
  function measure() {
    const last = history[history.length - 1];
    if (last && sim.time - last.time < 0.5) return;
    const now = { time: sim.time, dealt: new Map(sim.units.filter(Boolean).map((u) => [u.id, u.dealt || 0])) };
    history.push(now);
    while (history.length > 11) history.shift();
    for (const [id, dealt] of now.dealt) {
      const from = history.find((h) => h.dealt.has(id));
      ui.dps.set(id, (dealt - from.dealt.get(id)) / Math.max(1, now.time - from.time));
    }
  }

  function advance(dt) {
    ui.clock += dt;
    pending += dt;
    while (pending >= STEP) {
      if (playing()) {
        if (!link.canStep(sim)) {
          // O outro lado ainda não confirmou este instante: espera sem acumular atraso.
          pending = STEP;
          waited += dt;
          return;
        }
        waited = 0;
        link.before(sim);
        if (link.differs) {
          link.differs = false;
          notice('The two games went out of sync. Please restart.');
        }
      } else {
        waited = 0;
        if (helper && sim.tick % 45 === 0) UB.bots.habil(sim, 1 - me);
      }
      sim.step(STEP);
      pending -= STEP;
    }
  }
  function frame(now) {
    const dt = Math.min(0.1, (now - previous) / 1000);
    previous = now;
    if (running) advance(dt);
    if (ui.drag && !mine(ui.drag.slot)) ui.drag = null;
    ui.waiting = ui.waiting.filter((o) => !sim.units[o.slot] && sim.tick < o.until);
    handleEvents();
    measure();
    updateHud();
    renderer.draw(sim, ui, running ? dt : 0);
    requestAnimationFrame(frame);
  }

  UB.debug = { get sim() { return sim; }, get link() { return link; }, get room() { return room; }, get me() { return me; }, renderer, ui, choice, play, playHelper, send };
  loadChoice();
  load({ seed: nextSeed, players: [loadout(), pickPartner()] });
  menu(...HOME);
  requestAnimationFrame(frame);
})();
