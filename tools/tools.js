// «Билесиңби?» куралдары үчүн жалпы код: класс тизмелери, үндөр, толук экран, кичине жардамчылар.
(function (global) {
  'use strict';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (sel, root = document) => root.querySelector(sel);

  // ---------- класс тизмелери (кокус окуучу жана топторго бөлүү бирдей колдонот) ----------
  const CKEY = 'bilesinbi.classes', CUR = 'bilesinbi.class';
  const SAMPLE = [{ id: 'sample', name: '5-А класс (мисал)', students: [
    'Айгерим', 'Бектур', 'Нурай', 'Эмир', 'Санжар', 'Айпери', 'Адилет', 'Жибек',
    'Тилек', 'Мээрим', 'Нурсултан', 'Асель', 'Темирлан', 'Камила', 'Байел', 'Элина'] }];
  let classes;
  try { classes = JSON.parse(localStorage.getItem(CKEY)); } catch {}
  if (!Array.isArray(classes) || !classes.length) classes = SAMPLE.map(c => ({ ...c, students: [...c.students] }));
  const saveClasses = () => { try { localStorage.setItem(CKEY, JSON.stringify(classes)); } catch {} };
  let currentId;
  try { currentId = localStorage.getItem(CUR); } catch {}
  if (!classes.some(c => c.id === currentId)) currentId = classes[0].id;
  const current = () => classes.find(c => c.id === currentId) || classes[0];
  const parseNames = text => [...new Set(String(text).split(/[\n,;]+/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean))].slice(0, 200);

  // класс тандоо панели: <div id="classbar"></div> → Tools.classBar('#classbar', onChange)
  function classBar(sel, onChange) {
    const box = typeof sel === 'string' ? $(sel) : sel;
    box.classList.add('classbar');
    const draw = () => {
      box.innerHTML = `<label class="cb-label">Класс
          <select data-cb="pick">${classes.map(c => `<option value="${esc(c.id)}" ${c.id === currentId ? 'selected' : ''}>${esc(c.name)} · ${c.students.length}</option>`).join('')}</select></label>
        <button class="ghost small" data-cb="edit">✎ Тизмени өзгөртүү</button>
        <button class="ghost small" data-cb="new">+ Жаңы класс</button>`;
    };
    box.addEventListener('change', e => {
      if (e.target.dataset.cb !== 'pick') return;
      currentId = e.target.value;
      try { localStorage.setItem(CUR, currentId); } catch {}
      onChange(current());
    });
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-cb]'); if (!b) return;
      if (b.dataset.cb === 'edit') editor(current());
      if (b.dataset.cb === 'new') editor(null);
    });
    function editor(cls) {
      const dlg = document.createElement('div');
      dlg.className = 'modal';
      dlg.innerHTML = `<form class="modal-card" novalidate>
          <h2>${cls ? 'Класстын тизмеси' : 'Жаңы класс'}</h2>
          <label>Аталышы<input data-m="name" maxlength="40" value="${esc(cls ? cls.name : '')}" placeholder="Мисалы: 7-Б класс"></label>
          <label>Окуучулар <span class="muted small">— ар бир сапка бир аты</span>
            <textarea data-m="list" rows="12" placeholder="Айгерим&#10;Бектур&#10;Нурай">${esc(cls ? cls.students.join('\n') : '')}</textarea></label>
          <div class="err" data-m="err"></div>
          <div class="modal-row">
            ${cls && classes.length > 1 ? '<button type="button" class="ghost danger" data-m="del">Классты өчүрүү</button>' : ''}
            <div class="grow"></div>
            <button type="button" class="ghost" data-m="cancel">Жокко чыгаруу</button>
            <button class="primary">Сактоо</button></div>
        </form>`;
      document.body.append(dlg);
      const close = () => dlg.remove();
      $('[data-m=name]', dlg).focus();
      dlg.addEventListener('click', e => {
        if (e.target === dlg || e.target.closest('[data-m=cancel]')) close();
        if (e.target.closest('[data-m=del]') && confirm(`«${cls.name}» өчүрүлсүнбү?`)) {
          classes = classes.filter(c => c !== cls); currentId = classes[0].id; saveClasses(); close(); draw(); onChange(current());
        }
      });
      dlg.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
      dlg.querySelector('form').addEventListener('submit', e => {
        e.preventDefault();
        const name = $('[data-m=name]', dlg).value.trim().slice(0, 40);
        const students = parseNames($('[data-m=list]', dlg).value);
        if (!name) { $('[data-m=err]', dlg).textContent = 'Класстын аталышын жазыңыз'; return; }
        if (students.length < 2) { $('[data-m=err]', dlg).textContent = 'Кеминде 2 окуучу жазыңыз'; return; }
        if (cls) { cls.name = name; cls.students = students; }
        else { const c = { id: Math.random().toString(36).slice(2, 10), name, students }; classes.push(c); currentId = c.id; }
        try { localStorage.setItem(CUR, currentId); } catch {}
        saveClasses(); close(); draw(); onChange(current());
      });
    }
    draw();
    return { current, redraw: draw };
  }

  // ---------- үндөр (Web Audio, файлсыз) ----------
  let ac = null;
  const audio = () => {
    if (!ac) { const AC = global.AudioContext || global.webkitAudioContext; if (AC) ac = new AC(); }
    if (ac && ac.state !== 'running') ac.resume().catch(() => {});
    return ac;
  };
  ['pointerdown', 'keydown'].forEach(ev => global.addEventListener(ev, audio, { capture: true, passive: true }));
  function tone(freq, t, len, vol = 0.2, type = 'triangle') {
    const c = audio(); if (!c) return;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = freq;
    o.connect(g); g.connect(c.destination);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.start(t); o.stop(t + len + 0.03);
  }
  const SOUNDS = {
    tick: t => tone(1800, t, 0.025, 0.06, 'square'),
    pip: t => tone(880, t, 0.12, 0.16),
    // аяктады: үч жолу жагымдуу коңгуроо
    alarm: t => { for (let k = 0; k < 3; k++) [880, 1109, 1319].forEach((f, j) => tone(f, t + k * 0.55 + j * 0.09, 0.5, 0.18)); },
    win: t => [523, 659, 784, 1047].forEach((f, j) => tone(f, t + j * 0.09, 0.45, 0.2)),
    shuffle: t => { for (let k = 0; k < 8; k++) tone(400 + Math.random() * 600, t + k * 0.05, 0.05, 0.07, 'square'); },
    warn: t => { tone(330, t, 0.25, 0.22, 'sawtooth'); tone(262, t + 0.28, 0.35, 0.22, 'sawtooth'); },
  };
  let soundOn = true;
  try { soundOn = localStorage.getItem('bilesinbi.sound') !== 'off'; } catch {}
  function play(name) { if (!soundOn) return; const c = audio(); if (c && SOUNDS[name]) SOUNDS[name](c.currentTime + 0.01); }
  function soundToggle(btn) {
    const draw = () => { btn.textContent = soundOn ? '🔊 Үн' : '🔇 Үнсүз'; btn.classList.toggle('off', !soundOn); };
    btn.addEventListener('click', () => { soundOn = !soundOn; try { localStorage.setItem('bilesinbi.sound', soundOn ? 'on' : 'off'); } catch {} draw(); });
    draw();
  }

  // ---------- толук экран ----------
  function fullscreenButton(btn) {
    const draw = () => { btn.textContent = document.fullscreenElement ? '⤡ Кичирейтүү' : '⤢ Толук экран'; };
    btn.addEventListener('click', () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen?.().catch(() => {});
    });
    document.addEventListener('fullscreenchange', draw);
    draw();
  }

  const shuffle = arr => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // шапкадагы баскычтар автоматтык түрдө
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-fullscreen]').forEach(fullscreenButton);
    document.querySelectorAll('[data-sound]').forEach(soundToggle);
  });

  global.Tools = { esc, $, classBar, play, shuffle, parseNames };
})(window);
