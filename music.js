// «Билесиңби?» музыкасы — браузерде өзү ойнолот (Web Audio), интернет жана файл керек эмес.
// Обондор оригиналдуу, кыргыз пентатоникасында, комуз сымал чертме үн менен.
// Колдонуу: Music.play('lobby' | 'question' | 'board' | null), Music.setUrgent(true), Music.sfx('reveal'), Music.toggle()
(function (global) {
  'use strict';
  const KEY = 'peremena.music';
  const VOL = 0.55;
  const hz = n => 440 * Math.pow(2, (n - 69) / 12);

  let ctx = null, master = null, noise = null;
  let on = true;
  try { on = localStorage.getItem(KEY) !== 'off'; } catch {}
  let mode = null, step = 0, nextT = 0, urgent = false;

  function init() {
    if (ctx) return;
    const AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    master = ctx.createGain();
    master.gain.value = on ? VOL : 0;
    master.connect(comp); comp.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  // браузерлер үндү колдонуучу баскандан кийин гана уруксат кылат
  function unlock() {
    init();
    if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
  }
  ['pointerdown', 'keydown', 'touchstart'].forEach(ev => global.addEventListener(ev, unlock, { capture: true, passive: true }));

  // ---------- аспаптар ----------
  function env(g, t, peak, attack, decay) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }
  // комуз сымал чертме
  function pluck(n, t, vol = 0.22, decay = 0.45) {
    const f = hz(n);
    const g = ctx.createGain(), lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.Q.value = 2;
    lp.frequency.setValueAtTime(Math.min(9000, f * 9), t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(300, f * 1.5), t + decay);
    const a = ctx.createOscillator(), b = ctx.createOscillator();
    a.type = 'triangle'; b.type = 'sawtooth';
    a.frequency.value = f; b.frequency.value = f; b.detune.value = 6;
    const bg = ctx.createGain(); bg.gain.value = 0.35;
    a.connect(lp); b.connect(bg); bg.connect(lp); lp.connect(g); g.connect(master);
    env(g, t, vol, 0.004, decay);
    a.start(t); b.start(t); a.stop(t + decay + 0.05); b.stop(t + decay + 0.05);
  }
  function bass(n, t, len, vol = 0.32) {
    const o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
    o.type = 'sawtooth'; o.frequency.value = hz(n);
    lp.type = 'lowpass'; lp.frequency.value = 420;
    o.connect(lp); lp.connect(g); g.connect(master);
    env(g, t, vol, 0.008, len);
    o.start(t); o.stop(t + len + 0.05);
  }
  function kick(t, vol = 0.7) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    o.connect(g); g.connect(master);
    env(g, t, vol, 0.003, 0.26);
    o.start(t); o.stop(t + 0.3);
  }
  function hat(t, vol = 0.07, len = 0.035) {
    const s = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise; hp.type = 'highpass'; hp.frequency.value = 7000;
    s.connect(hp); hp.connect(g); g.connect(master);
    env(g, t, vol, 0.002, len);
    s.start(t, Math.random() * 0.5); s.stop(t + len + 0.02);
  }
  // добулбас сымал жумшак урма
  function drum(t, vol = 0.25) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(110, t + 0.08);
    o.connect(g); g.connect(master);
    env(g, t, vol, 0.002, 0.12);
    o.start(t); o.stop(t + 0.15);
  }
  function pad(notes, t, len, vol = 0.05) {
    const g = ctx.createGain(), lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 1400;
    lp.connect(g); g.connect(master);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + len * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    for (const n of notes) for (const dt of [-7, 7]) {
      const o = ctx.createOscillator();
      o.type = 'sine'; o.frequency.value = hz(n); o.detune.value = dt;
      o.connect(lp); o.start(t); o.stop(t + len + 0.05);
    }
  }
  function blip(n, t, vol = 0.12, len = 0.06, type = 'square') {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = hz(n);
    o.connect(g); g.connect(master);
    env(g, t, vol, 0.002, len);
    o.start(t); o.stop(t + len + 0.03);
  }

  // ---------- обондор (16-бөлүк, 4 такт = 64 кадам) ----------
  // аккорддор: Am – F – C – G
  const ROOTS = [45, 41, 48, 43];
  const CHORDS = [[57, 60, 64], [57, 60, 65], [55, 60, 64], [55, 59, 62]];
  const MELODY = [
    69, 0, 72, 0, 76, 0, 74, 72, 69, 0, 0, 0, 67, 0, 69, 0,
    72, 0, 69, 0, 72, 0, 74, 0, 76, 0, 74, 0, 72, 0, 0, 0,
    76, 0, 79, 0, 76, 0, 74, 0, 72, 0, 74, 0, 76, 0, 0, 0,
    74, 0, 72, 0, 69, 0, 67, 0, 69, 0, 0, 0, 64, 0, 67, 0,
  ];
  // экинчи айлампада обон октава жогору жана башкача
  const MELODY_B = [
    81, 0, 79, 76, 0, 0, 76, 79, 81, 0, 79, 0, 76, 0, 74, 0,
    72, 0, 74, 76, 0, 0, 72, 0, 69, 0, 72, 0, 74, 0, 0, 0,
    76, 79, 81, 0, 79, 0, 76, 0, 74, 0, 76, 0, 79, 0, 0, 0,
    81, 0, 79, 0, 76, 0, 74, 0, 72, 0, 74, 0, 69, 0, 0, 0,
  ];
  const BASS_STEPS = [0, 3, 6, 8, 10, 14];

  let loop = 0;
  const TRACKS = {
    // күтүү залы: жай, жумшак
    lobby: {
      bpm: 92,
      play(s, t, d) {
        const bar = s >> 4, i = s & 15, ch = CHORDS[bar];
        if (i === 0) { pad(ch, t, d * 16, 0.045); bass(ROOTS[bar], t, d * 6, 0.22); }
        if (i === 8) bass(ROOTS[bar] + 12, t, d * 4, 0.14);
        if (i % 2 === 0) pluck(ch[(i >> 1) % 3] + (i >= 8 ? 12 : 0), t, 0.1, 0.6);
        if (i % 4 === 2) hat(t, 0.035);
      },
    },
    // суроо учурунда: шайыр, ыргактуу
    question: {
      bpm: 126, urgentBpm: 152,
      play(s, t, d) {
        const bar = s >> 4, i = s & 15;
        if (s === 0) loop++;
        if (i % 4 === 0) kick(t, 0.55);
        if (i % 4 === 2) hat(t, 0.08);
        if (urgent && i % 2 === 1) hat(t, 0.05);
        if (i === 4 || i === 12) drum(t, 0.18);
        if (BASS_STEPS.includes(i)) bass(ROOTS[bar] + (i === 6 || i === 14 ? 12 : 0), t, d * 1.6);
        const m = (loop % 2 ? MELODY_B : MELODY)[s];
        if (m) pluck(m, t, 0.2, 0.4);
        if (urgent && i % 4 === 0) blip(96, t, 0.06, 0.03);
      },
    },
    // лидерлер таблицасы: орто темп
    board: {
      bpm: 108,
      play(s, t, d) {
        const bar = s >> 4, i = s & 15, ch = CHORDS[bar];
        if (i === 0 || i === 8) kick(t, 0.35);
        if (i % 4 === 2) hat(t, 0.05);
        if (i === 0) { pad(ch, t, d * 16, 0.04); bass(ROOTS[bar], t, d * 3); }
        if (i === 10) bass(ROOTS[bar] + 12, t, d * 2);
        if (i % 2 === 0) pluck(ch[(i >> 1) % 3] + 12, t, 0.09, 0.35);
      },
    },
  };

  setInterval(() => {
    if (!ctx || !mode || ctx.state !== 'running') return;
    const tr = TRACKS[mode];
    const d = 60 / (urgent && tr.urgentBpm ? tr.urgentBpm : tr.bpm) / 4;
    if (nextT < ctx.currentTime - 0.2) nextT = ctx.currentTime + 0.05; // өтмөк жашырылып турса
    while (nextT < ctx.currentTime + 0.12) {
      tr.play(step, nextT, d);
      step = (step + 1) % 64; nextT += d;
    }
  }, 25);

  // ---------- бир жолку үндөр ----------
  const SFX = {
    join(t) { blip(84, t, 0.08, 0.05, 'triangle'); blip(91, t + 0.06, 0.08, 0.08, 'triangle'); },
    reveal(t) { [69, 72, 76, 81].forEach((n, k) => pluck(n, t + k * 0.07, 0.22, 0.7)); pad([57, 60, 64, 69], t, 1.6, 0.06); },
    final(t) {
      kick(t, 0.6);
      [[69, 0], [72, 0.15], [76, 0.3], [81, 0.45], [79, 0.75], [81, 0.9]].forEach(([n, dt]) => pluck(n, t + dt, 0.24, 0.6));
      pad([57, 64, 69, 72], t + 0.9, 2.4, 0.07);
      [0.9, 1.05, 1.2].forEach(dt => drum(t + dt, 0.2));
    },
    start(t) { [64, 69, 72, 76].forEach((n, k) => blip(n + 12, t + k * 0.06, 0.07, 0.07, 'triangle')); },
  };

  const Music = {
    play(m) {
      if (m === mode) return;
      mode = TRACKS[m] ? m : null; step = 0; urgent = false; loop = 0;
      if (ctx) nextT = ctx.currentTime + 0.08;
    },
    setUrgent(v) { urgent = !!v; },
    sfx(name) {
      if (!ctx || ctx.state !== 'running' || !on || !SFX[name]) return;
      SFX[name](ctx.currentTime + 0.02);
    },
    toggle() {
      on = !on;
      try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch {}
      unlock();
      if (master) master.gain.setTargetAtTime(on ? VOL : 0, ctx.currentTime, 0.08);
      return on;
    },
    get on() { return on; },
  };
  global.Music = Music;
})(window);
