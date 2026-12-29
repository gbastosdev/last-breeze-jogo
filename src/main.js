// Liga a simulação à tela, ao mouse/toque, ao teclado, ao menu e ao parceiro online.
(function () {
  const UB = globalThis.UB;
  const $ = (id) => document.getElementById(id);
  const STEP = 1 / 60;
  const canvas = $('tela');
  const ui = { clock: 0, hover: null, selected: null, drag: null, waiting: [], ping: false };
  const choice = { deck: ['pipoca', 'aroeira', 'bumba', 'zabumba', 'quitanda'], hero: 'brasa', mode: 'coop' };
  let renderer;
  try {
    renderer = new UB.Renderer($('cena'), canvas);
  } catch (error) {
    $('painel').hidden = false;
    $('painel').textContent = `O jogo precisa de WebGL2. Atualize o navegador ou ligue a aceleração de vídeo. (${error.message})`;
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
    Object.assign(ui, { hover: null, selected: null, drag: null, waiting: [], ping: false });
    queueKey = waveKey = '';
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
    $('painel').hidden = true;
  }
  async function finish(won) {
    const ended = sim;
    const lenha = UB.progress.reward(sim.wave, won);
    if (won) {
      notice('Vitória!');
      renderer.celebrate();
    }
    let text = won
      ? `Vocês venceram os ${UB.WAVES.length} rounds com ${sim.lives} de ${UB.RULES.lives} chamas.`
      : `Vocês chegaram ao round ${sim.wave} e derrotaram ${sim.kills} criaturas.`;
    if (sim.players.length < 2) text = text.replace('Vocês venceram', 'Você venceu').replace('Vocês chegaram', 'Você chegou').replace('derrotaram', 'derrotou');
    text += ` Ganhou ${lenha} de lenha para melhorar cartas e heróis.`;
    if (playing()) {
      link.playing = false;
      if (link.relayed) text += ` A conexão usou ${Math.round((await link.route()).bytes / 1024)} KB do Metered até agora.`;
    }
    // Deixa a última animação aparecer antes do painel.
    setTimeout(() => { if (sim === ended) menu(won ? 'A brasa resistiu' : 'A fogueira se apagou', text); }, won ? 1900 : 1100);
  }

  // ---- Sala com o amigo ----
  const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
  let nextSeed = newSeed();
  let invited = UB.cleanCode(new URLSearchParams(location.search).get('sala'));
  // Convite direto: a oferta vem depois do #, que o navegador não manda ao servidor da página.
  let offer = UB.readDirect(location.hash);
  function forgetInvite() {
    invited = offer = null;
    if (/[?&]sala=/.test(location.search) || location.hash) history.replaceState(null, '', location.pathname);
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
  const cancelButton = () => button('Voltar', '', () => {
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
    if (document.hidden) document.title = 'Seu amigo entrou! Última Brasa';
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
      lobby('Quase lá', statusLine('Esperando seu amigo clicar em Jogar...'), cancelButton());
      return tryStart();
    }
    if (offer || !UB.METERED_KEY) openDirect(offer);
    else openRoom(invited);
  }
  function playHelper() {
    if (room) room.cancel();
    room = null;
    helper = true;
    load({ seed: nextSeed, players: [loadout(), pickPartner()] });
    nextSeed = newSeed();
    begin();
  }
  const helperButton = () => button('Jogar com um ajudante', '', playHelper);

  function openRoom(code) {
    prepare(!code, code ? `Sala ${code}` : 'Criando a sala', 'Falando com o servidor...');
    room = new UB.Room(code, { ...roomEvents(() => openRoom(code)), code: showInvite });
  }
  function openDirect(from) {
    prepare(!from, from ? 'Entrando na partida' : 'Criando o convite', 'Preparando a conexão...');
    room = new UB.DirectRoom(from, { ...roomEvents(() => openDirect(from)), invite: showDirectInvite, reply: showReply });
  }
  function prepare(mine, title, text) {
    ready = true;
    // O tabuleiro sorteado já aparece atrás enquanto o amigo não chega.
    if (mine) load({ seed: nextSeed, players: [loadout(), pickPartner()] });
    lobby(title, statusLine(text), cancelButton());
  }
  function roomEvents(again) {
    return {
      status: say,
      fail: (text) => {
        room = null;
        ready = false;
        lobby('Não deu certo', statusLine(text), button('Tentar de novo', 'principal', again), helperButton(), cancelButton());
      },
      open: (opened) => {
        link = opened;
        room = null;
        forgetInvite();
        say('Conectado! Começando...');
        link.hello(loadout());
        tryStart();
      },
      hello: tryStart,
      start: (setup) => enterGame(setup, 1),
      leave: () => takeOver('Seu parceiro saiu. Um ajudante assumiu o lado dele.'),
      close: () => {
        ready = false;
        takeOver('A conexão caiu. Um ajudante assumiu.');
        if (!$('painel').hidden && $('painel').className === 'sala') menu('A conexão caiu', 'Clique em Jogar para abrir outra sala.');
      },
    };
  }
  // Linha para copiar, com os botões de copiar e compartilhar.
  function shareLine(text, label, message) {
    const line = el('p', 'endereco' + (text.length > 90 ? ' longo' : ''));
    line.textContent = text;
    const copy = button(label, 'principal', async () => {
      try {
        await navigator.clipboard.writeText(text);
        copy.textContent = 'Copiado! Mande ao seu amigo';
      } catch { getSelection().selectAllChildren(line); }
    });
    const share = navigator.share ? [button('Compartilhar', '', () => navigator.share({ title: 'Última Brasa', ...message }).catch(() => {}))] : [];
    return [line, copy, ...share];
  }
  function showDirectInvite(code) {
    const address = `${location.origin}${location.pathname}#convite=${code}`;
    const form = el('form', 'entrar resposta', '<input placeholder="Cole aqui a resposta do seu amigo" autocomplete="off" aria-label="Resposta do seu amigo"><button>Conectar</button>');
    const field = form.elements[0];
    form.onsubmit = async (event) => {
      event.preventDefault();
      UB.audio.unlock();
      if (form.elements[1].disabled) return;
      form.elements[1].disabled = true;
      say('Conectando...');
      try { await room.finish(field.value); } catch (error) {
        say(error.message);
        form.elements[1].disabled = false;
        field.select();
      }
    };
    field.oninput = () => { if (UB.readDirect(field.value)) form.requestSubmit(); };
    lobby('Chame seu amigo', statusLine('1. Mande o link. 2. Ele devolve um código de resposta. 3. Cole o código aqui. Não feche esta página.'), ...shareLine(address, 'Copiar link', { text: 'Vem defender a fogueira comigo!', url: address }), form, helperButton(), cancelButton());
  }
  function showReply(code) {
    lobby('Falta um passo', statusLine('Mande este código de volta ao seu amigo e deixe esta página aberta. A partida começa quando ele colar.'), ...shareLine(code, 'Copiar resposta', { text: code }), cancelButton());
  }
  function showInvite(code) {
    const address = `${location.origin}${location.pathname}?sala=${code}`;
    lobby(`Sala ${code}`, ...shareLine(address, 'Copiar link', { text: 'Vem defender a fogueira comigo!', url: address }), statusLine('Esperando seu amigo abrir o link. A partida começa sozinha.'), helperButton(), cancelButton());
  }

  // ---- Menu ----
  const HOME = ['Última Brasa', 'Protejam a última fogueira por 40 rounds. Funda cartas iguais: o resultado sobe de nível, mas vira o próximo tipo da fila.'];
  function saveChoice() {
    try { localStorage.setItem('ultima-brasa-escolha', JSON.stringify(choice)); } catch { /* sem armazenamento */ }
  }
  function loadChoice() {
    try {
      const saved = JSON.parse(localStorage.getItem('ultima-brasa-escolha')) || {};
      if (UB.HEROES[saved.hero]) choice.hero = saved.hero;
      if (Array.isArray(saved.deck) && saved.deck.length === 5 && new Set(saved.deck).size === 5 && saved.deck.every((id) => UB.CARDS[id])) choice.deck = saved.deck;
    } catch { /* usa o baralho inicial */ }
  }
  function statBars(id) {
    const def = UB.CARDS[id];
    const rows = def.damage
      ? [['Dano', def.damage / 82], ['Veloc.', 0.5 / def.interval], ['Alcance', def.range / 3.7]]
      : def.haste ? [['Aceleração', 0.8], ['Alcance', def.aura / 3.7]] : [['Renda', 0.8]];
    return rows.map(([label, v]) => `<span>${label}</span><i style="--v:${Math.round(Math.max(0.1, Math.min(1, v)) * 100)}%"></i>`).join('');
  }
  function cardNode(id, def, selected, body, onPick, refresh) {
    const node = el('div', 'carta' + (selected ? ' escolhida' : ''));
    node.style.setProperty('--cor', def.color);
    const pick = el('button', 'marcar', `<span class="retrato"><canvas></canvas></span>${def.tag ? `<span class="classe">${def.tag}</span>` : ''}
      <span class="nivel">Nv ${UB.progress.level(id)}</span><b>${def.name}</b><small class="titulo">${def.title}</small>${body}`);
    pick.setAttribute('aria-pressed', selected);
    pick.onclick = onPick;
    UB.portrait(pick.querySelector('canvas'), id);
    const cost = UB.progress.cost(id);
    const up = button(cost === null ? 'Nível máximo' : `Melhorar: ${cost} lenha`, 'melhorar', () => { if (UB.progress.upgrade(id)) refresh(); });
    up.disabled = cost === null || UB.progress.lenha < cost;
    node.append(pick, up);
    return node;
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
      panel.replaceChildren(el('h1', '', title), el('p', '', text), el('div', 'placa lenha', `<b>${UB.progress.lenha}</b> de lenha${best ? ` <small>Recorde: round ${best}</small>` : ''}`));
      const options = (list, key) => {
        const box = el('div', 'opcoes');
        list.forEach(([value, label]) => {
          const b = button(label, 'escolha', () => { choice[key] = value; build(); });
          b.setAttribute('aria-pressed', choice[key] === value);
          box.append(b);
        });
        return box;
      };
      panel.append(options([['coop', 'COOP'], ['solo', 'Sozinho']], 'mode'));      const heroes = el('div', 'cartas');
      for (const id of UB.HERO_IDS) {
        const def = UB.HEROES[id];
        heroes.append(cardNode(id, def, choice.hero === id, `<span class="traco">${def.passive}</span>`, () => { choice.hero = id; build(); }, build));
      }
      panel.append(el('h2', '', 'Herói <small>fica no palanque e ajuda as cartas do baralho</small>'), heroes);
      const cards = el('div', 'cartas');
      for (const id of UB.CARD_IDS) {
        const def = UB.CARDS[id];
        cards.append(cardNode(id, def, choice.deck.includes(id), `<span class="traco">${def.trait}</span><span class="barras">${statBars(id)}</span>`, () => {
          choice.deck = choice.deck.includes(id) ? choice.deck.filter((d) => d !== id) : [...choice.deck, id];
          build();
        }, build));
      }
      panel.append(el('h2', '', `Baralho <small>${choice.deck.length} de 5 cartas</small>`), cards);

      const start = button('Jogar', 'principal', play);
      if (choice.mode === 'coop' && !online()) {
        if (offer) start.textContent = 'Entrar na partida do seu amigo';
        else if (invited && UB.METERED_KEY) start.textContent = `Entrar na sala ${invited}`;
      }
      if (choice.deck.length !== 5) {
        start.textContent = `Escolha 5 cartas (${choice.deck.length} agora)`;
        start.disabled = true;
      } else saveChoice();
      panel.append(start);
      if (choice.mode === 'coop' && UB.METERED_KEY && !invited && !offer && !online()) {
        // Para quem recebeu só o código, sem o link.
        const form = el('form', 'entrar', '<input maxlength="7" placeholder="Código da sala" autocomplete="off" aria-label="Código da sala"><button>Entrar</button>');
        form.onsubmit = (event) => {
          event.preventDefault();
          const code = UB.cleanCode(form.elements[0].value);
          if (code && choice.deck.length === 5) { UB.audio.unlock(); openRoom(code); } else form.elements[0].select();
        };
        panel.querySelector('.opcoes').append(form);
      }      panel.scrollTop = scroll;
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
    const quit = button('Sair da partida', '', () => {
      if (playing()) link.leave();
      menu(...HOME);
    });
    panel.replaceChildren(el('h1', '', 'Pausado'), ...(playing() ? [el('p', '', 'Seu parceiro também fica esperando.')] : []), button('Continuar', 'principal', togglePause), quit);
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
    if (sim.players[me].coins < UB.RULES.gift) notice('Faltam brasas');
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
    if (p.coins < sim.cost(me)) return notice('Faltam brasas');
    if (ui.waiting.some((o) => o.slot === slot)) return;
    if (playing()) ui.waiting.push({ slot, card: p.queue[0], until: sim.tick + link.delay + 2 });
    send({ type: 'summon', slot });
  }
  function toggleSound() {
    UB.audio.on = !UB.audio.on;
    setText('btSom', UB.audio.on ? 'Som: sim' : 'Som: não');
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
    const slot = renderer.slotAt(renderer.toBoard(event), sim.units);
    const from = press.slot;
    const dragged = ui.drag;
    const selected = ui.selected;
    press = ui.drag = null;
    ui.selected = null;
    if (event.pointerType === 'touch') ui.hover = null;
    if (!running || slot < 0) return;
    if (dragged) {
      if (sim.canMerge(me, from, slot)) send({ type: 'merge', from, to: slot });
    } else if (slot !== from) return;
    else if (!sim.units[slot]) summon(slot);
    else if (selected !== null && sim.canMerge(me, selected, slot)) send({ type: 'merge', from: selected, to: slot });
    else if (mine(slot) && selected !== slot) ui.selected = slot;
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
  // Convite aberto numa aba onde o jogo já estava.
  addEventListener('hashchange', () => { if (!running && !online() && UB.readDirect(location.hash)) location.reload(); });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) document.title = 'Última Brasa';
  });
  // Convite aberto numa aba onde o jogo já estava.
  addEventListener('hashchange', () => { if (!running && !online() && UB.readDirect(location.hash)) location.reload(); });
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

    const shown = ui.selected ?? ui.hover;
    const unit = shown !== null ? sim.units[shown] : null;
    const wait = waited > 0.7 && running;
    $('dica').hidden = !unit && !ui.ping && !wait;
    if (wait) setText('dica', 'Esperando seu parceiro...');
    else if (ui.ping) setText('dica', 'Toque num hexágono para avisar seu parceiro.');
    else if (unit) {
      const card = UB.CARDS[unit.type];
      const help = ['damage', 'haste'].map((key) => sim.heroHelp(unit, key)).find((v) => v > 0);
      const aid = help ? ` ${UB.HEROES[sim.players[unit.owner].hero].name}: +${Math.round(help * 100)}% de ${sim.heroHelp(unit, 'damage') ? 'dano' : 'velocidade'}.` : '';
      const grown = sim.growthOf(unit) ? ` (agora +${Math.round(sim.growthOf(unit) * 100)}%)` : '';
      setText('dica', unit.owner === me
        ? `${card.name}, ${unit.level}★. ${card.trait}${grown}.${aid} Ao fundir vira ${UB.CARDS[p.queue[0]].name}.`
        : `${card.name}, ${unit.level}★, do seu parceiro.`);
    }
  }

  function handleEvents() {
    for (const e of sim.events) {
      renderer.addEvent(e);
      UB.audio.play(e);
      if (e.type === 'wave' && e.wave === 1 && sim.players.length > 1) notice(me ? 'Defenda o lado rosa' : 'Defenda o lado verde');
      else if (e.type === 'wave') notice(e.title ? `Round ${e.wave}: ${e.title}` : `Round ${e.wave}`);
      if (e.type === 'phase') notice(e.phase === 2 ? 'O Inverno congela suas cartas' : 'O Inverno endurece');
      if (e.type === 'gift' && e.player !== me) notice(`Seu parceiro mandou ${UB.RULES.gift} brasas`);
      if (e.type === 'won' || e.type === 'lost') finish(e.type === 'won');
    }
    sim.events.length = 0;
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
          notice('As partidas ficaram diferentes. Recomecem, por favor.');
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
    if (ui.selected !== null && !mine(ui.selected)) ui.selected = null;
    if (ui.drag && !mine(ui.drag.slot)) ui.drag = null;
    ui.waiting = ui.waiting.filter((o) => !sim.units[o.slot] && sim.tick < o.until);
    handleEvents();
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
