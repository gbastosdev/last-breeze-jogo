// Sons sintetizados na hora; nenhum arquivo de áudio.
(function () {
  const UB = (globalThis.UB = globalThis.UB || {});
  let ctx = null;
  let master = null;
  const lastPlayed = {};

  function tone(freq, length, { type = 'sine', volume = 0.12, to = freq, delay = 0 } = {}) {
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + length);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(gain).connect(master);
    osc.start(t);
    osc.stop(t + length + 0.02);
  }

  const sounds = {
    summon: () => tone(260, 0.16, { type: 'triangle', to: 390 }),
    merge: (e) => [0, 0.07, 0.14].forEach((d, i) => tone(300 * (1 + 0.12 * e.level) * [1, 1.25, 1.5][i], 0.25, { delay: d })),
    skill: () => [330, 440, 660].forEach((f, i) => tone(f, 0.4, { delay: i * 0.06, type: 'triangle', volume: 0.14 })),
    duet: () => [392, 494, 587, 784, 988].forEach((f, i) => tone(f, 0.6, { delay: i * 0.05, type: 'triangle', volume: 0.13 })),
    gift: () => [660, 880].forEach((f, i) => tone(f, 0.15, { delay: i * 0.08, volume: 0.08 })),
    ping: () => [880, 1175].forEach((f, i) => tone(f, 0.18, { delay: i * 0.1, volume: 0.09 })),
    twin: () => tone(700, 0.5, { type: 'triangle', volume: 0.1, to: 350 }),
    revive: () => tone(200, 0.6, { type: 'sawtooth', volume: 0.09, to: 500 }),
    trap: () => tone(500, 0.12, { type: 'triangle', volume: 0.04, to: 250 }),
    boom: () => tone(140, 0.25, { type: 'sawtooth', volume: 0.07, to: 50 }),
    shot: (e) => tone({ fornalha: 180, palmo: 420, aroeira: 760, picole: 980, trovoada: 880, candeeiro: 300, jatoba: 240 }[e.unit] || 620, 0.05, { type: 'triangle', volume: 0.02, to: 160 }),
    kill: (e) => tone(e.boss ? 160 : 210, e.boss ? 0.7 : 0.09, { type: 'triangle', volume: e.boss ? 0.2 : 0.05, to: 70 }),
    freeze: () => tone(1300, 0.35, { volume: 0.05, to: 700 }),
    leak: () => tone(150, 0.4, { type: 'sawtooth', volume: 0.1, to: 60 }),
    phase: () => tone(90, 0.9, { type: 'sawtooth', volume: 0.12, to: 180 }),
    wave: () => [196, 247].forEach((f, i) => tone(f, 0.35, { delay: i * 0.15, type: 'triangle' })),
    won: () => [262, 330, 392, 523].forEach((f, i) => tone(f, 0.6, { delay: i * 0.16 })),
    lost: () => [220, 185, 147].forEach((f, i) => tone(f, 0.7, { delay: i * 0.25 })),
  };

  UB.audio = {
    on: true,
    // O navegador só libera som depois de um clique.
    unlock() {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!ctx && Context) {
        ctx = new Context();
        master = ctx.createGain();
        master.connect(ctx.destination);
      }
      if (ctx && ctx.state === 'suspended') ctx.resume();
    },
    play(event) {
      if (!this.on || !ctx || !sounds[event.type]) return;
      if (ctx.currentTime - (lastPlayed[event.type] ?? -1) < 0.07) return;
      lastPlayed[event.type] = ctx.currentTime;
      sounds[event.type](event);
    },
  };
})();
