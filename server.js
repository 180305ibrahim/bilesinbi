'use strict';
// «Билесиңби?» — сабак үчүн жандуу викториналар. Көз карандылыксыз: node server.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const games = new Map();
const clouds = new Map(); // сөз булуту сессиялары
const tickets = new Map(); // чыгуу билеттери

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json',
};

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces()))
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  return out;
}
function newPin() { let p; do { p = String(crypto.randomInt(100000, 1000000)); } while (games.has(p) || clouds.has(p) || tickets.has(p)); return p; }
const newId = () => crypto.randomBytes(9).toString('base64url');

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let d = '';
    req.setEncoding('utf8');
    req.on('data', c => { d += c; if (d.length > 2e6) { reject(new Error('Суроо өтө чоң')); req.destroy(); } });
    req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch { reject(new Error('JSON туура эмес')); } });
    req.on('error', reject);
  });
}

// суроо түрлөрү: quiz — тест (2–5 вариант), tf — туура/туура эмес, text — жоопту жазуу, poll — сурамжылоо (туура жооп жок)
const TYPES = ['quiz', 'tf', 'text', 'poll'];
// командалар
// окуучунун аватары — ушул тизмеден гана
const AVATARS = ['🦊','🐼','🐯','🦁','🐸','🐵','🐨','🐰','🐻','🐱','🐶','🦄','🐧','🦉','🐢','🐙','🦋','🐝','🐬','🦖','🐲','🦅','🐎','🐑','🚀','⚽','🎸','🌟','🍉','🤖'];
const TEAMS = [
  { name: 'Шумкар', color: '#FFC83D' },
  { name: 'Барс', color: '#FCFAFF' },
  { name: 'Тулпар', color: '#FF8F6B' },
  { name: 'Бугу', color: '#5EE6B0' },
];
const MIN_OPT = 2, MAX_OPT = 5;
// жазылган жоопту салыштыруу үчүн: чоң-кичине тамга, боштук, тыныш белгилер эсепке алынбайт
const norm = s => String(s ?? '').toLowerCase().replace(/ё/g, 'е').replace(/[.,!?;:"'«»()]/g, ' ').replace(/\s+/g, ' ').trim();
const isRight = (q, a) => !!a && (q.type === 'text' ? q.accept.some(x => norm(x) === norm(a.text)) : a.choice === q.correct);
const answerText = (q, a) => !a ? null : q.type === 'text' ? a.text : q.options[a.choice];
const rightText = q => q.type === 'text' ? q.accept.join(' / ') : q.type === 'poll' ? '—' : q.options[q.correct];

function cleanQuiz(q) {
  if (!q || typeof q !== 'object') throw new Error('Викторина жок');
  const title = String(q.title || '').trim().slice(0, 120) || 'Викторина';
  if (!Array.isArray(q.questions) || !q.questions.length) throw new Error('Жок дегенде бир суроо кошуңуз');
  if (q.questions.length > 100) throw new Error('100 суроодон ашпашы керек');
  const questions = q.questions.map((x, i) => {
    const n = i + 1;
    const type = TYPES.includes(x.type) ? x.type : 'quiz';
    const text = String(x.text || '').trim().slice(0, 300);
    if (!text) throw new Error(`${n}-суроо: текст жок`);
    const time = Math.min(120, Math.max(5, Math.round(Number(x.time) || 20)));
    const explain = String(x.explain || '').trim().slice(0, 400);
    const out = cleanQuestion(x, type, text, time, n);
    if (explain) out.explain = explain;
    return out;
  });
  return { title, questions };
}

function cleanQuestion(x, type, text, time, n) {
    if (type === 'tf') {
      const correct = Number(x.correct) === 1 ? 1 : 0;
      return { type, text, options: ['Туура', 'Туура эмес'], correct, time };
    }
    if (type === 'text') {
      const accept = [...new Set((Array.isArray(x.accept) ? x.accept : [])
        .map(a => String(a ?? '').trim().slice(0, 80)).filter(Boolean))];
      if (!accept.length) throw new Error(`${n}-суроо: туура жоопту жазыңыз`);
      if (accept.length > 5) throw new Error(`${n}-суроо: 5тен ашык туура жооп болбойт`);
      return { type, text, options: [], accept, correct: -1, time };
    }
    const kept = []; let correct = -1;
    (Array.isArray(x.options) ? x.options : []).forEach((o, j) => {
      o = String(o ?? '').trim().slice(0, 120);
      if (o) { if (j === Number(x.correct)) correct = kept.length; kept.push(o); }
    });
    if (kept.length < MIN_OPT || kept.length > MAX_OPT) throw new Error(`${n}-суроо: ${MIN_OPT}ден ${MAX_OPT}ке чейин вариант керек`);
    if (type === 'poll') return { type, text, options: kept, correct: -1, time };
    if (correct < 0) throw new Error(`${n}-суроо: туура жоопту белгилеңиз (бош болбосун)`);
    return { type, text, options: kept, correct, time };
}

// ---------- представления состояния ----------
const ranking = g => [...g.players.values()].sort((a, b) => b.score - a.score || a.joined - b.joined);

// ---------- командалар ----------
function assignTeam(g, p) {
  if (!g.teams) { p.team = -1; return; }
  const sizes = new Array(g.teams).fill(0);
  for (const x of g.players.values()) if (x !== p && x.team >= 0 && x.team < g.teams) sizes[x.team]++;
  p.team = sizes.indexOf(Math.min(...sizes));
}
function setTeams(g, n, shuffle) {
  g.teams = n;
  const list = [...g.players.values()].sort((a, b) => a.joined - b.joined);
  if (shuffle) for (let i = list.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [list[i], list[j]] = [list[j], list[i]]; }
  list.forEach((p, i) => { p.team = n ? i % n : -1; });
}
// команданын упайы — мүчөлөрүнүн орточо упайы (кичине команда утулуп калбашы үчүн)
function teamStats(g) {
  if (!g.teams) return null;
  return TEAMS.slice(0, g.teams).map((t, i) => {
    const m = [...g.players.values()].filter(p => p.team === i);
    const total = m.reduce((a, p) => a + p.score, 0);
    return { i, name: t.name, color: t.color, size: m.length, score: m.length ? Math.round(total / m.length) : 0 };
  }).sort((a, b) => b.score - a.score || a.i - b.i);
}

function hostView(g) {
  const q = g.quiz.questions[g.qIndex];
  const v = {
    role: 'host', phase: g.phase, pin: g.pin, title: g.quiz.title, total: g.quiz.questions.length,
    qIndex: g.qIndex, port: PORT, lan: lanAddresses(),
    players: ranking(g).map(p => ({ id: p.id, name: p.name, avatar: p.avatar, score: p.score, last: p.last, team: p.team })),
    teamCount: g.teams || 0, teams: teamStats(g), teamDefs: TEAMS,
  };
  if (q && (g.phase === 'question' || g.phase === 'reveal')) {
    v.question = { type: q.type, text: q.text, options: q.options, time: q.time };
    v.answered = g.answers.size;
    if (g.phase === 'question') v.remaining = Math.max(0, g.endsAt - Date.now());
    else {
      v.question.correct = q.correct;
      if (q.explain) v.question.explain = q.explain;
      const ans = [...g.answers.values()];
      if (q.type === 'text') {
        v.question.accept = q.accept;
        // окуучулардын жооптору топтолуп, эң көп жазылгандары биринчи
        const groups = new Map();
        for (const a of ans) {
          const k = norm(a.text);
          const gr = groups.get(k) || { text: a.text, n: 0, correct: isRight(q, a) };
          gr.n++; groups.set(k, gr);
        }
        v.textCounts = [...groups.values()].sort((a, b) => b.correct - a.correct || b.n - a.n).slice(0, 12);
      } else v.counts = q.options.map((_, i) => ans.filter(a => a.choice === i).length);
    }
  }
  if (g.phase === 'final') {
    v.results = {
      questions: g.quiz.questions.map(x => ({ text: x.text, type: x.type, correct: rightText(x) })),
      players: ranking(g).map(p => ({ name: p.name, avatar: p.avatar, score: p.score, history: p.history, team: p.team })),
    };
  }
  return v;
}

function playerView(g, p) {
  const v = {
    role: 'player', phase: g.phase, name: p.name, avatar: p.avatar, score: p.score, rank: ranking(g).indexOf(p) + 1,
    count: g.players.size, qIndex: g.qIndex, total: g.quiz.questions.length, title: g.quiz.title,
  };
  if (g.teams && p.team >= 0) {
    const ts = teamStats(g);
    v.team = { ...TEAMS[p.team], rank: ts.findIndex(t => t.i === p.team) + 1, of: g.teams, score: ts.find(t => t.i === p.team).score };
  }
  const q = g.quiz.questions[g.qIndex];
  if (q && g.phase === 'question') {
    const a = g.answers.get(p.id);
    v.question = { type: q.type, text: q.text, options: q.options, time: q.time };
    v.remaining = Math.max(0, g.endsAt - Date.now());
    v.done = !!a;
  }
  if (q && g.phase === 'reveal') { v.last = p.last; v.correctText = rightText(q); v.qType = q.type; v.explain = q.explain || ''; }
  return v;
}

const sse = (res, payload) => res.write(`data: ${JSON.stringify(payload)}\n\n`);
function broadcast(g) {
  g.touched = Date.now();
  const hv = hostView(g);
  for (const r of g.hosts) sse(r, hv);
  for (const p of g.players.values()) {
    if (!p.clients.size) continue;
    const pv = playerView(g, p);
    for (const r of p.clients) sse(r, pv);
  }
}

// ---------- ход игры ----------
function startQuestion(g, i) {
  clearTimeout(g.timer);
  const q = g.quiz.questions[i];
  g.phase = 'question'; g.qIndex = i; g.answers = new Map();
  g.qStart = Date.now(); g.endsAt = g.qStart + q.time * 1000;
  g.timer = setTimeout(() => reveal(g), q.time * 1000 + 250);
  broadcast(g);
}

function reveal(g) {
  if (g.phase !== 'question') return;
  clearTimeout(g.timer);
  const q = g.quiz.questions[g.qIndex];
  const ms = q.time * 1000;
  for (const p of g.players.values()) {
    const a = g.answers.get(p.id);
    if (q.type === 'poll') {
      // сурамжылоо: упай жок, катар үзүлбөйт
      p.last = { answered: !!a, correct: null, poll: true, gain: 0, streak: p.streak, mine: answerText(q, a) };
      p.history[g.qIndex] = { answer: answerText(q, a), correct: null, gain: 0 };
      continue;
    }
    const correct = isRight(q, a);
    // 500–1000 баллов за верный ответ: чем быстрее, тем больше; +100 за серию от 3 подряд
    let gain = correct ? Math.round(500 + 500 * Math.max(0, 1 - a.t / ms)) : 0;
    p.streak = correct ? p.streak + 1 : 0;
    if (correct && p.streak >= 3) gain += 100;
    p.score += gain;
    p.last = { answered: !!a, correct, gain, streak: p.streak };
    p.last.mine = answerText(q, a);
    p.history[g.qIndex] = { answer: answerText(q, a), correct, gain };
  }
  g.phase = 'reveal';
  broadcast(g);
}

function finish(g) { clearTimeout(g.timer); g.phase = 'final'; broadcast(g); }

// ---------- API ----------
// ---------- сөз булуту ----------
// жазылган сөздү салыштыруу үчүн: кичине тамга, тыныш белгисиз, боштуктар бирдей
const cloudKey = s => s.toLowerCase().replace(/ё/g, 'е').replace(/[.,!?;:"'«»()\[\]{}<>]/g, '').replace(/\s+/g, ' ').trim();
function cloudHostView(c) {
  const all = [...c.words.values()];
  const words = all.filter(w => !w.hidden).map(w => ({ k: w.k, text: w.text, n: w.n }));
  return {
    role: 'host', pin: c.pin, question: c.question, open: c.open, maxPer: c.maxPer, port: PORT, lan: lanAddresses(),
    people: c.people.size, total: words.reduce((a, w) => a + w.n, 0), words,
    hidden: all.filter(w => w.hidden).map(w => ({ k: w.k, text: w.text, n: w.n })),
  };
}
function cloudStudentView(c, cid) {
  return { role: 'student', question: c.question, open: c.open, maxPer: c.maxPer, mine: c.people.get(cid) || [], round: c.round };
}
function cloudBroadcast(c) {
  c.touched = Date.now();
  const hv = cloudHostView(c);
  for (const r of c.hosts) sse(r, hv);
  for (const [r, cid] of c.students) sse(r, cloudStudentView(c, cid));
}
function cloudReset(c) { c.words = new Map(); c.people = new Map(); c.round++; }

async function cloudApi(req, res, url, p) {
  if (req.method === 'GET' && p === '/api/cloud/events') {
    const c = clouds.get(url.searchParams.get('pin'));
    if (!c) return json(res, 404, { error: 'Сөз булуту табылган жок' });
    const host = url.searchParams.get('host'), cid = String(url.searchParams.get('cid') || '').slice(0, 40);
    if (host && host !== c.hostKey) return json(res, 403, { error: 'Уруксат жок' });
    if (!host && !cid) return json(res, 400, { error: 'cid жок' });
    // прокси агымды өткөрбөсө, бет ушул жол менен секунд сайын сурайт
    if (url.searchParams.get('once')) return json(res, 200, host ? cloudHostView(c) : cloudStudentView(c, cid));
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 2000\n\n');
    if (host) c.hosts.add(res); else c.students.set(res, cid);
    sse(res, host ? cloudHostView(c) : cloudStudentView(c, cid));
    const ka = setInterval(() => res.write(': ping\n\n'), 15000);
    req.on('close', () => { clearInterval(ka); c.hosts.delete(res); c.students.delete(res); });
    return;
  }
  if (req.method !== 'POST') return json(res, 404, { error: 'Табылган жок' });
  const b = await readBody(req);

  if (p === '/api/cloud/new') {
    if (clouds.size >= 300) return json(res, 503, { error: 'Серверде сессиялар өтө көп' });
    const c = {
      pin: newPin(), hostKey: newId(), question: String(b.question || '').trim().slice(0, 160) || 'Бир сөз менен жооп бер',
      maxPer: [1, 2, 3, 5].includes(Number(b.maxPer)) ? Number(b.maxPer) : 3, open: true, round: 0,
      words: new Map(), people: new Map(), hosts: new Set(), students: new Map(), touched: Date.now(),
    };
    clouds.set(c.pin, c);
    return json(res, 200, { pin: c.pin, hostKey: c.hostKey });
  }
  if (p === '/api/cloud/send') {
    const c = clouds.get(String(b.pin || '').replace(/\D/g, ''));
    if (!c) return json(res, 404, { error: 'Мындай PIN менен сөз булуту жок' });
    if (!c.open) return json(res, 409, { error: 'Мугалим жоопторду кабыл алууну токтотту' });
    const cid = String(b.cid || '').slice(0, 40);
    if (!cid) return json(res, 400, { error: 'Ката: бетти кайра ачып көр' });
    const text = String(b.text || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    const k = cloudKey(text);
    if (!k) return json(res, 400, { error: 'Сөз жаз' });
    if (k.split(' ').length > 3) return json(res, 400, { error: 'Үч сөздөн ашпасын' });
    const mine = c.people.get(cid) || [];
    if (mine.length >= c.maxPer) return json(res, 409, { error: c.maxPer === 1 ? 'Сен жообуңду жөнөттүң' : `Сен ${c.maxPer} жооп жөнөттүң — бул чек` });
    if (mine.some(m => cloudKey(m) === k)) return json(res, 409, { error: 'Бул сөздү жөнөткөнсүң — башкасын жаз' });
    if (!c.people.has(cid) && c.people.size >= 400) return json(res, 409, { error: 'Катышуучулар өтө көп' });
    mine.push(text); c.people.set(cid, mine);
    const w = c.words.get(k) || { k, text, n: 0, hidden: false };
    w.n++; c.words.set(k, w);
    cloudBroadcast(c);
    return json(res, 200, { ok: true, mine });
  }
  if (p === '/api/cloud/host') {
    const c = clouds.get(String(b.pin));
    if (!c || b.hostKey !== c.hostKey) return json(res, 403, { error: 'Уруксат жок' });
    switch (b.action) {
      case 'open': c.open = true; break;
      case 'close': c.open = false; break;
      case 'clear': cloudReset(c); c.open = true; break;
      case 'question':
        c.question = String(b.question || '').trim().slice(0, 160) || c.question;
        if ([1, 2, 3, 5].includes(Number(b.maxPer))) c.maxPer = Number(b.maxPer);
        cloudReset(c); c.open = true; break;
      case 'hide': case 'show': { const w = c.words.get(String(b.k)); if (w) w.hidden = b.action === 'hide'; break; }
      case 'end':
        for (const [r] of c.students) { sse(r, { role: 'student', ended: true }); r.end(); }
        for (const r of c.hosts) r.end();
        clouds.delete(c.pin);
        return json(res, 200, { ok: true });
      default: return json(res, 400, { error: 'Белгисиз аракет' });
    }
    cloudBroadcast(c);
    return json(res, 200, { ok: true });
  }
  return json(res, 404, { error: 'Табылган жок' });
}

// ---------- чыгуу билети ----------
// сабактын аягында: өзүн баалоо (0–3) + 1–3 ачык суроо
const RATING_LEVELS = 4;
function ticketHostView(t) {
  const list = [...t.answers.entries()].map(([cid, a]) => ({ id: a.id, name: a.name, rating: a.rating, answers: a.answers, at: a.at }))
    .sort((a, b) => a.at - b.at);
  const dist = Array(RATING_LEVELS).fill(0);
  for (const a of list) if (a.rating !== null) dist[a.rating]++;
  return {
    role: 'host', pin: t.pin, title: t.title, rating: t.rating, questions: t.questions, anon: t.anon, open: t.open,
    port: PORT, lan: lanAddresses(), count: list.length, dist, list,
  };
}
function ticketStudentView(t, cid) {
  const a = t.answers.get(cid);
  return {
    role: 'student', title: t.title, rating: t.rating, questions: t.questions, anon: t.anon, open: t.open,
    mine: a ? { name: a.name, rating: a.rating, answers: a.answers } : null,
  };
}
function ticketBroadcast(t) {
  t.touched = Date.now();
  const hv = ticketHostView(t);
  for (const r of t.hosts) sse(r, hv);
  for (const [r, cid] of t.students) sse(r, ticketStudentView(t, cid));
}
async function ticketApi(req, res, url, p) {
  if (req.method === 'GET' && p === '/api/ticket/events') {
    const t = tickets.get(url.searchParams.get('pin'));
    if (!t) return json(res, 404, { error: 'Чыгуу билети табылган жок' });
    const host = url.searchParams.get('host'), cid = String(url.searchParams.get('cid') || '').slice(0, 40);
    if (host && host !== t.hostKey) return json(res, 403, { error: 'Уруксат жок' });
    if (!host && !cid) return json(res, 400, { error: 'cid жок' });
    if (url.searchParams.get('once')) return json(res, 200, host ? ticketHostView(t) : ticketStudentView(t, cid));
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 2000\n\n');
    if (host) t.hosts.add(res); else t.students.set(res, cid);
    sse(res, host ? ticketHostView(t) : ticketStudentView(t, cid));
    const ka = setInterval(() => res.write(': ping\n\n'), 15000);
    req.on('close', () => { clearInterval(ka); t.hosts.delete(res); t.students.delete(res); });
    return;
  }
  if (req.method !== 'POST') return json(res, 404, { error: 'Табылган жок' });
  const b = await readBody(req);

  if (p === '/api/ticket/new') {
    if (tickets.size >= 300) return json(res, 503, { error: 'Серверде сессиялар өтө көп' });
    const questions = (Array.isArray(b.questions) ? b.questions : []).map(q => String(q || '').replace(/\s+/g, ' ').trim().slice(0, 160)).filter(Boolean).slice(0, 3);
    const rating = b.rating !== false;
    if (!rating && !questions.length) return json(res, 400, { error: 'Кеминде бир суроо жазыңыз же өзүн баалоону күйгүзүңүз' });
    const t = {
      pin: newPin(), hostKey: newId(), title: String(b.title || '').replace(/\s+/g, ' ').trim().slice(0, 80),
      rating, questions, anon: !!b.anon, open: true, seq: 0,
      answers: new Map(), hosts: new Set(), students: new Map(), touched: Date.now(),
    };
    tickets.set(t.pin, t);
    return json(res, 200, { pin: t.pin, hostKey: t.hostKey });
  }
  if (p === '/api/ticket/send') {
    const t = tickets.get(String(b.pin || '').replace(/\D/g, ''));
    if (!t) return json(res, 404, { error: 'Мындай PIN менен чыгуу билети жок' });
    if (!t.open) return json(res, 409, { error: 'Мугалим жоопторду кабыл алууну токтотту' });
    const cid = String(b.cid || '').slice(0, 40);
    if (!cid) return json(res, 400, { error: 'Ката: бетти кайра ачып көр' });
    const name = t.anon ? '' : String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    if (!t.anon && !name) return json(res, 400, { error: 'Атыңды жаз' });
    let rating = null;
    if (t.rating) {
      rating = Number(b.rating);
      if (!Number.isInteger(rating) || rating < 0 || rating >= RATING_LEVELS) return json(res, 400, { error: 'Канчалык түшүнгөнүңдү белгиле' });
    }
    const answers = t.questions.map((_, i) => String((Array.isArray(b.answers) && b.answers[i]) || '').trim().slice(0, 400));
    if (!t.rating && answers.every(a => !a)) return json(res, 400, { error: 'Жок дегенде бир суроого жооп жаз' });
    const prev = t.answers.get(cid);
    if (!prev && t.answers.size >= 400) return json(res, 409, { error: 'Катышуучулар өтө көп' });
    t.answers.set(cid, { id: prev ? prev.id : ++t.seq, name, rating, answers, at: prev ? prev.at : Date.now(), edited: !!prev });
    ticketBroadcast(t);
    return json(res, 200, { ok: true, mine: { name, rating, answers } });
  }
  if (p === '/api/ticket/host') {
    const t = tickets.get(String(b.pin));
    if (!t || b.hostKey !== t.hostKey) return json(res, 403, { error: 'Уруксат жок' });
    switch (b.action) {
      case 'open': t.open = true; break;
      case 'close': t.open = false; break;
      case 'remove': for (const [cid, a] of t.answers) if (a.id === Number(b.id)) t.answers.delete(cid); break;
      case 'end':
        for (const [r] of t.students) { sse(r, { role: 'student', ended: true }); r.end(); }
        for (const r of t.hosts) r.end();
        tickets.delete(t.pin);
        return json(res, 200, { ok: true });
      default: return json(res, 400, { error: 'Белгисиз аракет' });
    }
    ticketBroadcast(t);
    return json(res, 200, { ok: true });
  }
  return json(res, 404, { error: 'Табылган жок' });
}

async function api(req, res, url) {
  const p = url.pathname;

  if (req.method === 'GET' && p === '/api/events') {
    const g = games.get(url.searchParams.get('pin'));
    if (!g) return json(res, 404, { error: 'Оюн табылган жок' });
    let set, view;
    const hostKey = url.searchParams.get('host');
    if (hostKey) {
      if (hostKey !== g.hostKey) return json(res, 403, { error: 'Уруксат жок' });
      set = g.hosts; view = () => hostView(g);
    } else {
      const pl = g.players.get(url.searchParams.get('pid'));
      if (!pl) return json(res, 404, { error: 'Оюнчу табылган жок' });
      set = pl.clients; view = () => playerView(g, pl);
    }
    if (url.searchParams.get('once')) return json(res, 200, view());
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 2000\n\n');
    set.add(res);
    sse(res, view());
    const ka = setInterval(() => res.write(': ping\n\n'), 15000);
    req.on('close', () => { clearInterval(ka); set.delete(res); });
    return;
  }

  if (p.startsWith('/api/cloud/')) return cloudApi(req, res, url, p);
  if (p.startsWith('/api/ticket/')) return ticketApi(req, res, url, p);
  // PIN кайсы куралга таандык: викторина, сөз булуту же чыгуу билети
  if (req.method === 'GET' && p === '/api/kind') {
    const pin = String(url.searchParams.get('pin') || '').replace(/\D/g, '');
    return json(res, 200, { kind: games.has(pin) ? 'quiz' : clouds.has(pin) ? 'cloud' : tickets.has(pin) ? 'ticket' : null });
  }
  if (req.method !== 'POST') return json(res, 404, { error: 'Табылган жок' });
  const b = await readBody(req);

  if (p === '/api/games') {
    if (games.size >= 500) return json(res, 503, { error: 'Серверде оюндар өтө көп' });
    const quiz = cleanQuiz(b.quiz);
    const g = {
      pin: newPin(), hostKey: newId(), quiz, players: new Map(), hosts: new Set(),
      phase: 'lobby', qIndex: -1, answers: new Map(), touched: Date.now(), seq: 0, timer: null, teams: 0,
    };
    games.set(g.pin, g);
    return json(res, 200, { pin: g.pin, hostKey: g.hostKey });
  }

  if (p === '/api/join') {
    const g = games.get(String(b.pin || '').replace(/\D/g, ''));
    const cpin = String(b.pin || '').replace(/\D/g, '');
    if (!g && clouds.has(cpin)) return json(res, 409, { error: 'Бул — сөз булуту', redirect: '/word?pin=' + cpin });
    if (!g && tickets.has(cpin)) return json(res, 409, { error: 'Бул — чыгуу билети', redirect: '/ticket?pin=' + cpin });
    if (!g) return json(res, 404, { error: 'Мындай PIN коду менен оюн табылган жок' });
    if (g.phase === 'final') return json(res, 409, { error: 'Бул оюн бүтүп калган' });
    const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 20);
    if (!name) return json(res, 400, { error: 'Атыңды жаз' });
    if ([...g.players.values()].some(x => x.name.toLowerCase() === name.toLowerCase()))
      return json(res, 409, { error: 'Бул ат бош эмес — фамилияңды же бир тамга кош' });
    if (g.players.size >= 300) return json(res, 409, { error: 'Оюнда 300 катышуучу бар, орун калган жок' });
    const avatar = AVATARS.includes(b.avatar) ? b.avatar : AVATARS[crypto.randomInt(AVATARS.length)];
    const pl = { id: newId(), name, avatar, score: 0, streak: 0, history: [], last: null, clients: new Set(), joined: g.seq++, team: -1 };
    g.players.set(pl.id, pl);
    assignTeam(g, pl);
    broadcast(g);
    return json(res, 200, { pid: pl.id, pin: g.pin, name, avatar });
  }

  if (p === '/api/answer') {
    const g = games.get(String(b.pin));
    const pl = g && g.players.get(b.pid);
    if (!pl) return json(res, 404, { error: 'Оюнчу табылган жок' });
    if (g.phase !== 'question' || Date.now() > g.endsAt) return json(res, 409, { error: 'Убакыт бүттү' });
    if (g.answers.has(pl.id)) return json(res, 409, { error: 'Жооп кабыл алынган' });
    const q = g.quiz.questions[g.qIndex];
    if (q.type === 'text') {
      const text = String(b.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!text) return json(res, 400, { error: 'Жообуңду жаз' });
      g.answers.set(pl.id, { text, t: Date.now() - g.qStart });
    } else {
      const c = Number(b.choice);
      if (!Number.isInteger(c) || c < 0 || c >= q.options.length)
        return json(res, 400, { error: 'Мындай вариант жок' });
      g.answers.set(pl.id, { choice: c, t: Date.now() - g.qStart });
    }
    if (g.answers.size >= g.players.size) reveal(g); else broadcast(g);
    return json(res, 200, { ok: true });
  }

  if (p === '/api/host') {
    const g = games.get(String(b.pin));
    if (!g || b.hostKey !== g.hostKey) return json(res, 403, { error: 'Уруксат жок' });
    switch (b.action) {
      case 'start': if (g.phase === 'lobby' && g.players.size) startQuestion(g, 0); break;
      case 'reveal': reveal(g); break;
      case 'next':
        if (g.phase === 'reveal') { g.phase = 'board'; broadcast(g); }
        else if (g.phase === 'board') {
          if (g.qIndex + 1 < g.quiz.questions.length) startQuestion(g, g.qIndex + 1); else finish(g);
        }
        break;
      case 'end': finish(g); break;
      case 'teams': {
        const n = Number(b.n);
        if (g.phase !== 'lobby' || ![0, 2, 3, 4].includes(n)) return json(res, 400, { error: 'Командаларды оюн башталганга чейин гана тандоого болот' });
        setTeams(g, n, false); broadcast(g); break;
      }
      case 'shuffle': if (g.phase === 'lobby' && g.teams) { setTeams(g, g.teams, true); broadcast(g); } break;
      case 'kick': {
        const pl = g.players.get(b.pid);
        if (pl) {
          for (const r of pl.clients) { sse(r, { role: 'player', phase: 'kicked' }); r.end(); }
          g.players.delete(pl.id); g.answers.delete(pl.id);
          if (g.phase === 'question' && g.players.size && g.answers.size >= g.players.size) reveal(g);
          else broadcast(g);
        }
        break;
      }
      default: return json(res, 400, { error: 'Белгисиз аракет' });
    }
    return json(res, 200, { ok: true });
  }

  return json(res, 404, { error: 'Табылган жок' });
}

function serveStatic(pathname, res) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { res.writeHead(400); return res.end(); }
  if (rel === '/') rel = '/index.html';
  if (rel === '/host' || rel === '/teacher') rel = '/host.html';
  if (rel === '/play' || rel === '/join') rel = '/play.html';
  if (['/timer', '/picker', '/groups', '/noise', '/cloud', '/board', '/exit'].includes(rel)) rel = '/tools' + rel + '.html';
  if (rel === '/word') rel = '/word.html';
  if (rel === '/ticket') rel = '/ticket.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Табылган жок'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) await api(req, res, url);
    else serveStatic(url.pathname, res);
  } catch (e) {
    if (!res.headersSent) json(res, 400, { error: e.message || 'Ката' });
  }
});

// удаляем игры, которые простаивают больше 6 часов
setInterval(() => {
  const old = Date.now() - 6 * 3600e3;
  for (const [pin, g] of games) if (g.touched < old) {
    clearTimeout(g.timer);
    for (const r of g.hosts) r.end();
    for (const p of g.players.values()) for (const r of p.clients) r.end();
    games.delete(pin);
  }
  for (const [pin, c] of clouds) if (c.touched < old) {
    for (const r of c.hosts) r.end();
    for (const [r] of c.students) r.end();
    clouds.delete(pin);
  }
  for (const [pin, t] of tickets) if (t.touched < old) {
    for (const r of t.hosts) r.end();
    for (const [r] of t.students) r.end();
    tickets.delete(pin);
  }
}, 10 * 60e3).unref();

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n  «Билесиңби?» иштеп жатат\n');
  console.log(`  Мугалим (ушул компьютерде):   http://localhost:${PORT}/host.html`);
  const lan = lanAddresses();
  if (lan.length) lan.forEach(ip => console.log(`  Окуучулар (ошол эле Wi-Fi):    http://${ip}:${PORT}`));
  else console.log('  Тармак табылган жок — компьютер Wi-Fi тармагына туташканда окуучулар кире алышат.');
  console.log('');
});
