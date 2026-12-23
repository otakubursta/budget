const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const ld = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const CUR = { USD: '$', EUR: '€', CHF: 'CHF ' };
const CURS = Object.keys(CUR);
const TR_CAT = 'Перевод';
let remote = false, demoMode = false, notes = ld('bd_notes', []);
const _s = ld('bd_start', 0);
let tx = [], start = normStart(_s),
  rates = ld('bd_rates', { USD: 1, EUR: 0.92, CHF: 0.8, ts: null }), base = ld('bd_base', 'USD'), lastCur = ld('bd_cur', ld('bd_base', 'USD')),
  cats = ld('bd_cats', { exp: ['Еда', 'Транспорт', 'Жильё', 'Покупки', 'Развлечения', 'Здоровье', 'Подписки', 'Другое'], inc: ['Зарплата', 'Подработка', 'Подарок', 'Другое'] }),
  limits = ld('bd_limits', {}), rec = ld('bd_rec', []), tpl = ld('bd_tpl', []), goal = ld('bd_goal', null), goals = ld('bd_goals', []), cst = ld('bd_cst', {}),
  kind = '-', tab = 'home', editIds = null, hm = new Date(), selCat = null, catTouched = false, amt2Touched = false,
  hf = { q: '', type: '', cat: '', cur: '' }, hs = false, hn = 30, hd = null, opv = ld('bd_opv', 'list'), rp = { m: 'm', off: 0 };

/* ---------- утилиты ---------- */
function normStart(v) { const o = { USD: 0, EUR: 0, CHF: 0 }; if (typeof v === 'number') o.USD = v; else if (v && typeof v === 'object') CURS.forEach(c => { if (Number.isFinite(+v[c])) o[c] = +v[c]; }); return o; }
const pad2 = n => String(n).padStart(2, '0');
const isoOf = d => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const today = () => isoOf(new Date());
const yesterday = () => isoOf(new Date(Date.now() - 864e5));
const okDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (v, s, c = base) => (v < 0 ? '−' : s && v > 0 ? '+' : '') + CUR[c] + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const short = (v, c = base) => CUR[c] + Math.round(v).toLocaleString('en-US');
const cls = v => v > 0 ? 'pos' : v < 0 ? 'neg' : '';
const rate = c => rates[c] || 1;
const conv = (a, c, to = base) => a / rate(c) * rate(to);
const val = t => conv(t.amount, t.cur || 'USD');
const isTr = t => t.type === 'tr';
const isRec = t => t.id >= 1e15;
const ops = (a = tx) => a.filter(t => !isTr(t));
const sum = a => ops(a).reduce((s, t) => s + val(t), 0);
const wal = c => start[c] + tx.filter(t => t.cur === c).reduce((a, t) => a + t.amount, 0);
const totalBal = () => CURS.reduce((s, c) => s + conv(wal(c), c), 0);
const inc = a => sum(ops(a).filter(t => t.amount > 0)), exp = a => 0 - sum(ops(a).filter(t => t.amount < 0));
const ymOf = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1);
const daysIn = ym => new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate();
const nextYm = ym => { const y = +ym.slice(0, 4), m = +ym.slice(5, 7); return m === 12 ? (y + 1) + '-01' : y + '-' + pad2(m + 1); };
const prevYm = ym => { const y = +ym.slice(0, 4), m = +ym.slice(5, 7); return m === 1 ? (y - 1) + '-12' : y + '-' + pad2(m - 1); };
const byCat = a => { const g = {}; ops(a).filter(t => t.amount < 0).forEach(t => g[t.cat] = (g[t.cat] || 0) - val(t)); return Object.entries(g).map(([name, v]) => ({ name, v })).sort((x, y) => y.v - x.v); };
const byId = id => tx.find(t => t.id === id);
let _lid = 0; const uid = () => (_lid = Math.max(Date.now(), _lid + 1));
const ci = s => String(s || '').trim().toLowerCase();

/* Разбор суммы: 1'000.50 · 1 000,50 · 1.000,50 · 12,5 · 1,000.50 */
function parseAmt(s) {
  s = String(s ?? '').trim().replace(/[\s'’\u00a0\u202f]/g, '').replace(/^[+\-−–]/, '').replace(/[$€₣]|chf|usd|eur/gi, '');
  if (!s) return NaN;
  const lc = s.lastIndexOf(','), lp = s.lastIndexOf('.');
  if (lc >= 0 && lp >= 0) { const dec = lc > lp ? ',' : '.'; s = s.split(dec === ',' ? '.' : ',').join('').replace(dec, '.'); }
  else if (lc >= 0) s = s.split(',').length > 2 ? s.split(',').join('') : s.replace(',', '.');
  else if (lp >= 0 && s.split('.').length > 2) s = s.split('.').join('');
  return /^(\d+(\.\d*)?|\.\d+)$/.test(s) ? parseFloat(s) : NaN;
}
const CUR_W = [[/^(usd|\$|дол+\.?|доллар\S*|бакс\S*)$/i, 'USD'], [/^(eur|€|евро)$/i, 'EUR'], [/^(chf|₣|фр\.?|франк\S*)$/i, 'CHF']];
const curWord = w => (CUR_W.find(([r]) => r.test(w)) || [])[1];
/* Строка вида «-12.5 кофе chf», «+2000 зарплата», «€15 обед» */
function smartParse(s) {
  s = String(s || '').trim(); if (!s) return null;
  let cur = null;
  const pre = s.match(/^([+\-−–]?)\s*([$€₣])\s*/); if (pre) { cur = curWord(pre[2]); s = pre[1] + s.slice(pre[0].length); }
  const m = s.match(/^([+\-−–]?)\s*(\d{1,3}(?:[ '’\u00a0]\d{3})+(?:[.,]\d+)?|\d+(?:[.,'’]\d+)*)/);
  if (!m) return null;
  const n = parseAmt(m[2]); if (!(n > 0)) return null;
  const words = s.slice(m[0].length).trim().split(/\s+/).filter(Boolean).filter(w => { const c = curWord(w); if (c && !cur) { cur = c; return false; } return !c; });
  return { sign: m[1] === '+' ? 1 : m[1] ? -1 : 0, n, cur, rest: words.join(' ') };
}

/* ---------- toasts ---------- */
function toast(msg, o = {}) {
  const el = document.createElement('div'); el.className = 'toast' + (o.err ? ' err' : '');
  el.innerHTML = `<span>${esc(msg)}</span>`;
  if (o.act) { const b = document.createElement('button'); b.className = 'link'; b.textContent = o.act[0]; b.onclick = () => { el.remove(); o.act[1](); }; el.append(b); }
  const x = document.createElement('button'); x.className = 'tx'; x.textContent = '×'; x.title = 'Закрыть'; x.onclick = () => el.remove(); el.append(x);
  $('#toasts').append(el); while ($('#toasts').children.length > 3) $('#toasts').firstChild.remove();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, o.ms || (o.err ? 8000 : o.act ? 6000 : 3000));
}
const errMsg = e => e && e.message === 'auth' ? 'Сессия истекла — обновите страницу и войдите заново.' : e && e.message === '400' ? 'Сервер не принял данные.' : 'Нет связи с сервером.';

/* ---------- сохранение ---------- */
const settingsObj = () => ({ start, cats, rates, base, lastCur, notes, limits, rec, tpl, goal, goals, cst });
const copy = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const put_ = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
function saveLocal() {
  if (remote || demoMode) return;
  const ok = Object.entries({ bd_tx: tx, bd_start: start, bd_cats: cats, bd_rates: rates, bd_base: base, bd_cur: lastCur, bd_notes: notes, bd_limits: limits, bd_rec: rec, bd_tpl: tpl, bd_goal: goal, bd_goals: goals, bd_cst: cst }).every(([k, v]) => put_(k, v));
  if (!ok) toast('Не удалось сохранить данные в браузере (переполнено хранилище?)', { err: 1 });
}
async function api(path, method, body) {
  const r = await fetch('/api/' + path, { method, cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (r.status === 401) throw new Error('auth');
  if (!r.ok) throw new Error(String(r.status));
  return r;
}

/* Настройки, какими их последний раз видел сервер. null — ещё не загружены, сохранять нельзя. */
let synced = null, ready = false, readyR; const readyP = new Promise(r => { readyR = r; });
function applySettings(s) {
  start = normStart(s.start ?? start); cats = s.cats || cats; rates = s.rates || rates; base = s.base || base; lastCur = s.lastCur || lastCur;
  notes = s.notes || []; limits = s.limits || {}; rec = s.rec || []; tpl = s.tpl || []; goal = s.goal || null; goals = s.goals || []; cst = s.cst || {};
}
/* Слияние правок с двух устройств: o — что было, a — здесь, b — на сервере. Списки сливаются по элементам. */
function merge3(o, a, b) {
  if (eq(a, o) || eq(a, b)) return b;
  if (eq(b, o)) return a;
  if (Array.isArray(a) && Array.isArray(b)) {
    const id = x => x && typeof x === 'object' ? x.id : x, O = new Map((Array.isArray(o) ? o : []).map(x => [id(x), x])), A = new Map(a.map(x => [id(x), x])), B = new Set(b.map(id));
    return [...b.filter(x => A.has(id(x)) || !O.has(id(x))).map(x => A.has(id(x)) ? merge3(O.get(id(x)), A.get(id(x)), x) : x),
      ...a.filter(x => !B.has(id(x)) && !(O.has(id(x)) && eq(O.get(id(x)), x)))];
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const r = {}; for (const k of new Set([...Object.keys(b), ...Object.keys(a)])) { const v = merge3(o?.[k], a[k], b[k]); if (v !== undefined) r[k] = v; }
    return r;
  }
  return a;
}
let saveQ = Promise.resolve();
function saveSettings() {
  if (demoMode) return Promise.resolve(true);
  if (!remote) { saveLocal(); return Promise.resolve(true); }
  return (saveQ = saveQ.then(pushSettings));
}
async function pushSettings() {
  try {
    if (!synced) throw new Error('offline');
    const theirs = (await (await api('settings', 'GET')).json()).settings || {}, sent = copy(settingsObj()), patch = {}, next = {};
    for (const k of Object.keys(sent)) { next[k] = merge3(synced[k], sent[k], theirs[k] === undefined ? synced[k] : theirs[k]) ?? null; if (!eq(next[k], theirs[k] ?? null)) patch[k] = next[k]; }
    rev++; if (Object.keys(patch).length) { await api('settings', 'PATCH', patch); rev++; }
    const mine = copy(settingsObj()), changed = !eq(next, sent); // пока ждали ответ, здесь могли поменять что-то ещё
    synced = copy(next);
    if (changed) { applySettings(Object.fromEntries(Object.keys(next).map(k => [k, merge3(sent[k], mine[k], next[k])]))); softRender(); }
    cacheState(); return true;
  } catch (e) { toast(errMsg(e) + ' Настройки не сохранены.', { err: 1, act: ['Повторить', saveSettings] }); return false; }
}
const save = saveSettings;

/* Очередь: операции, которые сервер ещё не подтвердил. Живёт в браузере, поэтому не теряется при сбое или закрытии. */
let outbox = ld('bd_outbox', { put: {}, del: {} }), rev = 0, flushing = null, lastSync = 0;
const queued = () => Object.keys(outbox.put).length + Object.keys(outbox.del).length;
const saveOutbox = () => put_('bd_outbox', queued() ? outbox : null);
const withOutbox = a => a.filter(t => !outbox.put[t.id] && !outbox.del[t.id]).concat(Object.values(outbox.put).map(normTx));
const cacheState = () => { if (remote && synced && !demoMode) put_('bd_cache', { tx, settings: synced }); };
function flush() { return flushing || (flushing = sendOutbox().finally(() => { flushing = null; showStatus(); })); }
async function sendOutbox() {
  while (queued()) {
    const P = Object.values(outbox.put).slice(0, 400), D = Object.keys(outbox.del).slice(0, 400);
    if (P.length) await api('tx', 'POST', P);
    if (D.length) await api('tx?ids=' + D.join(','), 'DELETE');
    P.forEach(t => { if (outbox.put[t.id] === t) delete outbox.put[t.id]; }); D.forEach(id => delete outbox.del[id]);
    saveOutbox(); rev++;
  }
}
/* Применить изменения операций: сразу на экране, затем на сервере. Нет связи — остаются в очереди и уходят позже. */
async function commit(put = [], del = [], o = {}) {
  if (!ready) await readyP;
  const ids = new Set([...put.map(t => t.id), ...del]), before = tx.filter(t => ids.has(t.id));
  tx = tx.filter(t => !ids.has(t.id)).concat(put); rev++;
  if (!o.quiet) render();
  if (demoMode) return true;
  if (!remote) { saveLocal(); return true; }
  put.forEach(t => { outbox.put[t.id] = { ...t }; delete outbox.del[t.id]; });
  del.forEach(id => { outbox.del[id] = 1; delete outbox.put[id]; });
  const kept = saveOutbox();
  try { await flush(); if (queued()) await flush(); cacheState(); return true; }
  catch (e) {
    if (e.message !== '400' && kept) { cacheState(); toast(e.message === 'auth' ? 'Запись сохранена на этом устройстве. Войдите заново, и она отправится.' : 'Нет связи. Запись сохранена на этом устройстве и отправится позже.', e.message === 'auth' ? { err: 1, act: ['Войти', () => location.reload()] } : {}); return 'queued'; }
    ids.forEach(id => { delete outbox.put[id]; delete outbox.del[id]; }); saveOutbox();
    tx = tx.filter(t => !ids.has(t.id)).concat(before); rev++; render();
    toast(errMsg(e) + ' Изменение отменено.', { err: 1, act: ['Повторить', () => commit(put, del, o)] });
    return false;
  }
}
const normTx = t => { const o = { ...t, cur: CURS.includes(t.cur) ? t.cur : 'USD' }; ['note', 'type', 'link'].forEach(k => { if (o[k] == null || o[k] === '') delete o[k]; }); return o; };

/* ---------- новая запись ---------- */
const coarse = matchMedia('(pointer:coarse)').matches;
let pad = 'amt', padFresh = false, prevFocus = null;
const catList = k => k === '+' ? cats.inc : cats.exp;
function sortedCats(k) {
  const L = catList(k), cnt = {}, last = {}, from = isoOf(new Date(Date.now() - 120 * 864e5));
  ops().forEach(t => { if ((t.amount < 0) === (k === '-') && t.date >= from) { cnt[t.cat] = (cnt[t.cat] || 0) + 1; if (!last[t.cat] || t.date > last[t.cat]) last[t.cat] = t.date; } });
  return [...L].sort((a, b) => (cnt[b] || 0) - (cnt[a] || 0) || (last[b] || '').localeCompare(last[a] || '') || L.indexOf(a) - L.indexOf(b));
}
function fillCat(v) {
  if (kind === 't') { $('#cats').innerHTML = ''; return; }
  const L = sortedCats(kind);
  if (v !== undefined) selCat = v;
  if (!L.includes(selCat)) selCat = L[0];
  $('#cats').innerHTML = L.map(c => `<button type="button" class="cg${c === selCat ? ' on' : ''}" aria-pressed="${c === selCat}" data-c="${esc(c)}">${chip(c, 23)}<em>${esc(c)}</em></button>`).join('');
}
$('#cats').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  selCat = b.dataset.c; catTouched = true;
  $$('#cats .cg').forEach(x => { const on = x === b; x.classList.toggle('on', on); if (x.dataset.c) x.setAttribute('aria-pressed', on); });
  updHint();
};
function setKind(k, keepCat) {
  kind = k; $$('#kind button').forEach(b => b.classList.toggle('on', b.dataset.k === k));
  const t = k === 't'; $('#place').hidden = t; $('#mkTpl').hidden = t; $('#tpls').hidden = t; $('#trg').hidden = !t; $('#qa').classList.toggle('tr', t);
  if (t && $('#cur2').value === $('#cur').value) $('#cur2').value = CURS.find(c => c !== $('#cur').value);
  if (!keepCat) catTouched = false;
  setPad('amt'); fillCat(); autoAmt2(); updHint();
}
$('#kind').onclick = e => { const k = e.target.closest('button')?.dataset.k; if (k) { setKind(k); if (!coarse) $('#amt').focus(); } };
function setCur(id, c) {
  const o = id === 'cur' ? 'cur2' : 'cur', was = $('#' + id).value;
  if (kind === 't' && $('#' + o).value === c) $('#' + o).value = was;
  $('#' + id).value = c; if (id === 'cur2') amt2Touched = false; autoAmt2(); updHint();
}
$$('.seg.cur').forEach(s => { s.innerHTML = CURS.map(c => `<button type="button" data-c="${c}">${c}</button>`).join(''); s.onclick = e => { const c = e.target.closest('button')?.dataset.c; if (c) setCur(s.dataset.for, c); }; });

function suggest(text) {
  const p = ci(text); if (!p) return null;
  const L = [...ops()].reverse();
  let t = L.find(x => ci(x.place) === p);
  if (t) return { cat: t.cat, kind: t.amount < 0 ? '-' : '+', cur: t.cur };
  const c = cats.exp.find(x => ci(x) === p) ? ['-', cats.exp.find(x => ci(x) === p)] : cats.inc.find(x => ci(x) === p) ? ['+', cats.inc.find(x => ci(x) === p)] : null;
  if (c) return { cat: c[1], kind: c[0] };
  const w = p.split(/\s+/).filter(x => x.length >= 3);
  t = L.find(x => { const q = ci(x.place); return q && w.some(y => q.includes(y) || (q.length >= 3 && y.includes(q))); });
  if (t) return { cat: t.cat, kind: t.amount < 0 ? '-' : '+', cur: t.cur };
  return null;
}
function applySuggest(text, signGiven, curGiven) {
  if (editIds || kind === 't') return;
  const s = suggest(text); if (!s) return;
  if (!catTouched && !signGiven && s.kind !== kind) setKind(s.kind);
  if (!catTouched && catList(kind).includes(s.cat)) { selCat = s.cat; fillCat(); }
  if (!curGiven && s.cur && !$('#amt').value) $('#cur').value = s.cur; // сумму уже ввели — валюту не меняем
}
/* В сумму и в описание можно писать целиком: «12.5 кофе chf», «кофе 4.5 chf» */
const flip = s => { const m = String(s).trim().match(/^(\D*?[^\d\s+\-−–])\s+([+\-−–]?\d[\d.,'’]*)(?:\s+(\S+))?$/); return m && (!m[3] || curWord(m[3])) ? `${m[2]} ${m[1]}${m[3] ? ' ' + m[3] : ''}` : s; };
const smart = s => smartParse(s) || smartParse(flip(s));
function liveParse(field) {
  const v = field.value, p = field.id === 'amt' ? smartParse(v) : $('#amt').value ? null : smart(v);
  if (field.id === 'amt') { const c = v.trim()[0]; if ((c === '+' || c === '-') && kind !== 't' && c !== kind) setKind(c, true); }
  if (!p || (field.id === 'place' && !p.rest && !p.cur)) return;
  if (p.cur) $('#cur').value = p.cur;
  if (p.sign && kind !== 't') { const k = p.sign > 0 ? '+' : '-'; if (k !== kind) setKind(k, true); }
  if (p.rest) applySuggest(p.rest, !!p.sign, !!p.cur);
}
let _sg; $('#amt').oninput = e => { padFresh = false; liveParse(e.target); autoAmt2(); updHint(); };
$('#place').oninput = e => { liveParse(e.target); clearTimeout(_sg); _sg = setTimeout(() => { if ($('#amt').value || !smart(e.target.value)) applySuggest(e.target.value); updHint(); }, 250); updHint(); };
$('#amt2').oninput = e => { padFresh = false; amt2Touched = !!e.target.value.trim(); updHint(); };
function autoAmt2() {
  if (kind !== 't' || amt2Touched) return;
  const n = parseAmt($('#amt').value), c1 = $('#cur').value, c2 = $('#cur2').value;
  $('#amt2').value = n > 0 && c1 !== c2 ? +conv(n, c1, c2).toFixed(2) : '';
}

/* цифры на экране (телефон) */
$('#pad').innerHTML = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '<'].map(k => `<button type="button" data-k="${k}" ${k === '<' ? 'aria-label="Стереть"' : ''}>${k === '<' ? ic('back', 23) : k}</button>`).join('');
function setPad(id) { pad = id; $('#amt').closest('.am').classList.toggle('act', id === 'amt'); $('#trg').classList.toggle('act', id === 'amt2'); }
function press(k) {
  const el = $('#' + pad); let v = padFresh && k !== '<' ? '' : el.value.replace(',', '.'); padFresh = false;
  if (k === '<') v = v.slice(0, -1);
  else if (k === '.') { if (!v.includes('.')) v = (v || '0') + '.'; }
  else if (/\.\d\d$/.test(v) || v.replace(/\D/g, '').length >= 9) return;
  else v = v === '0' ? k : v + k;
  el.value = v; if (pad === 'amt2') amt2Touched = !!v; autoAmt2(); updHint();
}
$('#pad').onclick = e => { const k = e.target.closest('button')?.dataset.k; if (k) press(k); };
if (coarse) ['#amt', '#amt2'].forEach(s => { $(s).readOnly = true; $(s).inputMode = 'none'; });
['amt', 'amt2'].forEach(id => $('#' + id).addEventListener('focus', () => { setPad(id); if (coarse) padFresh = !!$('#' + id).value; }));
/* пока открыта клавиатура телефона, свои цифры убираем */
$('#qa').addEventListener('focusin', e => $('#qa').classList.toggle('typing', coarse && /^(place|note)$/.test(e.target.id)));
$('#qa').addEventListener('focusout', () => setTimeout(() => { if (!/^(place|note)$/.test(document.activeElement?.id)) $('#qa').classList.remove('typing'); }, 120));

/* Что будет записано — разобранная форма */
function formData() {
  const a = $('#amt').value, pl = $('#place').value.trim();
  let p = smartParse(a), place = pl;
  if (p && p.rest) place = place || p.rest;
  if (!p && !a.trim() && smart(pl)) { p = smart(pl); place = p.rest; }
  if (!p) { const n = parseAmt(a); p = n > 0 ? { n, sign: 0, cur: null, rest: '' } : null; }
  return p && { n: p.n, sign: p.sign, cur: p.cur || $('#cur').value, place };
}
function updHint() {
  $$('.seg.cur').forEach(s => { const v = $('#' + s.dataset.for).value; [...s.children].forEach(b => b.classList.toggle('on', b.dataset.c === v)); });
  if (kind !== 't') ['#amt'].forEach(s => { const n = $(s).value.length; $(s).style.fontSize = n > 7 ? Math.max(20, 56 * 7 / n) + 'px' : ''; }); else $('#amt').style.fontSize = '';
  const h = $('#hint');
  if (kind === 't') {
    const n1 = parseAmt($('#amt').value), n2 = parseAmt($('#amt2').value), c1 = $('#cur').value, c2 = $('#cur2').value;
    h.textContent = n1 > 0 && n2 > 0 ? `Курс: 1 ${c1} = ${(n2 / n1).toFixed(4)} ${c2}. В доходы и расходы не попадёт` : 'Обмен между своими счетами: в доходы и расходы не попадёт';
    return;
  }
  const f = formData(), typed = f && (/[^\d.,]/.test($('#amt').value) || !$('#amt').value);
  h.innerHTML = typed ? `Запишется: <span class="mono" style="color:var(--tx)">${money((f.sign || (kind === '+' ? 1 : -1)) * f.n, 1, f.cur)}</span>, ${esc(f.place || 'без описания')}, ${esc(selCat || '')}` : '';
}
$('#dpI').innerHTML = ic('cal', 16); $('#mkTpl').innerHTML = ic('star', 17); $('#qaDel').innerHTML = ic('trash', 20);
function setDate(v) { $('#dt').value = v; markDate(); }
function markDate() {
  const v = $('#dt').value; $('#dpT').textContent = v === today() ? 'Сегодня' : v === yesterday() ? 'Вчера' : okDate(v) ? dm(v, { day: 'numeric', month: 'short', ...(v.slice(0, 4) === today().slice(0, 4) ? {} : { year: 'numeric' }) }).replace('.', '') : 'Дата';
  $('#yst').classList.toggle('on', v === yesterday());
}
$('#yst').onclick = () => setDate($('#dt').value === yesterday() ? today() : yesterday());
$('#dt').onchange = markDate; $('#dt').onclick = e => { if (!coarse) try { e.target.showPicker(); } catch {} };
function flash(el) { if (coarse) document.activeElement?.blur(); flashEl(el); } // на телефоне закрываем клавиатуру, чтобы вернулись свои цифры
/* Форма всегда открывается чистой: сегодня, расход, последняя валюта */
function resetForm() {
  editIds = null; catTouched = false; amt2Touched = false; padFresh = false;
  ['#amt', '#place', '#note', '#amt2'].forEach(s => $(s).value = '');
  $('#cur').value = lastCur; $('#cur2').value = CURS.find(c => c !== lastCur);
  $('#qaT').textContent = 'Новая запись'; $('#sub').textContent = 'Записать'; $('#qaDel').hidden = true; $('#qa').classList.remove('typing');
  setDate(today()); setKind('-');
}
function showAdd() { $$('.toast:not(.err)').forEach(t => t.remove()); renderTpl(); $('#addOv').hidden = false; lock(true); $('#qa .scr').scrollTop = 0; if (!coarse) $('#amt').focus(); }
function openAdd() { checkDay(); resetForm(); showAdd(); }
function closeAdd() { if ($('#addOv').hidden) return; document.activeElement?.blur(); $('#addOv').hidden = true; resetForm(); lock(false); }
$('#qaX').onclick = closeAdd;
$('#addOv').onclick = e => { if (e.target === $('#addOv')) closeAdd(); };
$('#qaDel').onclick = () => { const id = editIds?.[0]; closeAdd(); if (id) del(id); };
$('#qa').onsubmit = async e => {
  e.preventDefault();
  const date = okDate($('#dt').value) ? $('#dt').value : null; if (!date) return flash($('#dp'));
  const note = $('#note').value.trim(), old = editIds || [];
  let put;
  if (kind === 't') {
    const n1 = parseAmt($('#amt').value), n2 = parseAmt($('#amt2').value), c1 = $('#cur').value, c2 = $('#cur2').value;
    if (!(n1 > 0)) return flash($('#amt')); if (!(n2 > 0)) return flash($('#amt2')); if (c1 === c2) return;
    const id1 = old[0] || uid(), id2 = old[1] || uid(), pl = `${c1} → ${c2}`;
    put = [{ id: id1, date, amount: -+n1.toFixed(2), place: pl, cat: TR_CAT, cur: c1, type: 'tr', link: id2 }, { id: id2, date, amount: +n2.toFixed(2), place: pl, cat: TR_CAT, cur: c2, type: 'tr', link: id1 }];
    if (note) put.forEach(t => t.note = note);
  } else {
    const f = formData(); if (!f || !(f.n > 0)) return flash($('#amt'));
    const sg = f.sign || (kind === '+' ? 1 : -1), k = sg > 0 ? '+' : '-';
    if (k !== kind) setKind(k, true); if (!catList(k).includes(selCat)) return flash($('#cats'));
    put = [{ id: old[0] || uid(), date, amount: +(sg * f.n).toFixed(2), place: f.place, cat: selCat, cur: f.cur }];
    if (note) put[0].note = note;
    if (!editIds && f.cur !== lastCur) { lastCur = f.cur; save(); }
  }
  const rm = old.filter(id => !put.some(t => t.id === id)), wasEdit = !!editIds, tr = kind === 't', t0 = put[0];
  closeAdd();
  const ok = await commit(put, rm);
  if (ok === true) toast(wasEdit ? 'Сохранено' : tr ? 'Перевод записан' : `${t0.place || t0.cat} ${money(t0.amount, 1, t0.cur)}${date === today() ? '' : ', ' + dm(date)}${t0.amount < 0 && date.startsWith(today().slice(0, 7)) ? limNote(t0.cat) : ''}`, wasEdit ? {} : { act: ['Отменить', () => commit([], put.map(t => t.id))] });
};
document.addEventListener('keydown', e => {
  const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName) && !document.activeElement.readOnly, open = !$('#addOv').hidden;
  if (e.key === 'Escape') { if (open) closeAdd(); else if (!$('#shOv').hidden) closeSheet(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey || typing) return;
  if (open && kind && (/^[\d.,]$/.test(e.key) || e.key === 'Backspace')) { e.preventDefault(); press(e.key === 'Backspace' ? '<' : e.key.replace(',', '.')); }
  else if (!open && $('#shOv').hidden && e.key === '/') { e.preventDefault(); openAdd(); }
});
const pairOf = t => isTr(t) ? byId(t.link) : null;
const legs = t => { if (!isTr(t)) return [t]; const p = pairOf(t); if (!p) return [t]; return t.amount < 0 ? [t, p] : [p, t]; };
function edit(id) {
  const t = byId(id); if (!t) return;
  const L = legs(t); resetForm();
  if (isTr(t)) {
    setKind('t'); $('#amt').value = Math.abs(L[0].amount); $('#cur').value = L[0].cur;
    if (L[1]) { $('#cur2').value = L[1].cur; $('#amt2').value = L[1].amount; amt2Touched = true; }
  } else {
    const k = t.amount < 0 ? '-' : '+'; setKind(k);
    if (t.cat && !catList(k).includes(t.cat)) cats = { ...cats, [k === '+' ? 'inc' : 'exp']: [...catList(k), t.cat] };
    fillCat(t.cat); catTouched = true;
    $('#amt').value = Math.abs(t.amount); $('#place').value = t.place || ''; $('#cur').value = t.cur || 'USD';
  }
  editIds = L.map(x => x.id); padFresh = true;
  $('#note').value = t.note || ''; setDate(t.date);
  $('#qaT').textContent = isTr(t) ? 'Перевод' : 'Правка записи'; $('#sub').textContent = 'Сохранить'; $('#qaDel').hidden = false;
  updHint(); showAdd();
}
async function del(id) {
  const t = byId(id); if (!t) return;
  const L = legs(t);
  if (await commit([], L.map(x => x.id))) toast('Операция удалена', { act: ['Вернуть', () => commit(L, [])] });
}
async function dup(id) {
  const t = byId(id); if (!t) return;
  const L = legs(t).map(x => ({ ...x, id: uid(), date: today() }));
  if (L.length === 2) { L[0].link = L[1].id; L[1].link = L[0].id; }
  if (await commit(L)) toast('Повторено сегодня: ' + (L[0].place || L[0].cat), { act: ['Отменить', () => commit([], L.map(x => x.id))] });
}

/* ---------- шаблоны ---------- */
const tplKey = t => [t.amount, t.cur, ci(t.place), t.cat].join('|');
$('#mkTpl').onclick = () => {
  const f = formData(); if (!f || !(f.n > 0)) return flash($('#amt'));
  const o = { id: uid(), amount: +((f.sign || (kind === '+' ? 1 : -1)) * f.n).toFixed(2), cur: f.cur, place: f.place, cat: selCat }, note = $('#note').value.trim(); if (note) o.note = note;
  if (tpl.some(x => tplKey(x) === tplKey(o))) return toast('Такой шаблон уже есть');
  tpl = [...tpl, o]; save(); renderTpl(); toast('Шаблон сохранён: ' + (o.place || o.cat));
};
async function useTpl(id) {
  const t = tpl.find(x => x.id === id); if (!t) return;
  const date = okDate($('#dt').value) ? $('#dt').value : today(), o = { id: uid(), date, amount: t.amount, place: t.place, cat: t.cat, cur: t.cur }; if (t.note) o.note = t.note;
  closeAdd();
  if (await commit([o])) toast(`${t.place || t.cat} ${money(t.amount, 1, t.cur)}${date !== today() ? ', ' + dm(date) : ''}`, { act: ['Отменить', () => commit([], [o.id])] });
}
function renderTpl() { $('#tpls').innerHTML = editIds ? '' : tpl.map(t => `<button type="button" class="pill" data-id="${t.id}" title="Записать одним нажатием">${esc(t.place || t.cat)} <b>${money(t.amount, 1, t.cur)}</b></button>`).join('') + `<button type="button" class="pill mu" data-new="1">${ic('plus', 15)}Новая категория</button>`; }
$('#tpls').onclick = e => {
  const b = e.target.closest('button'); if (!b) return; if (!b.dataset.new) return useTpl(+b.dataset.id);
  const n = prompt('Название новой категории')?.trim().slice(0, 40); if (n) { addCat(kind, n); selCat = n; catTouched = true; fillCat(); updHint(); $('#qa .scr').scrollTop = 0; }
};

/* ---------- курсы ---------- */
async function fetchRates(manual) {
  try {
    const d = await (await fetch('https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,CHF')).json();
    if (!d.rates || !d.rates.EUR || !d.rates.CHF) throw 0;
    rates = { USD: 1, EUR: d.rates.EUR, CHF: d.rates.CHF, ts: Date.now() }; save(); softRender();
    if (manual) toast('Курсы обновлены'); return true;
  } catch (e) { if (manual) toast('Не удалось загрузить курсы. Их можно ввести вручную.', { err: 1 }); return false; }
}

/* ---------- категории: значок и цвет ---------- */
const COL = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#8a8a96'];
const CDEF = { 'Еда': ['food', 0], 'Транспорт': ['bus', 1], 'Жильё': ['build', 2], 'Покупки': ['bag', 3], 'Развлечения': ['film', 4], 'Здоровье': ['heart', 5], 'Подписки': ['repeat', 6], 'Другое': ['dots', 7], 'Зарплата': ['cash', 5], 'Подработка': ['brief', 2], 'Подарок': ['gift', 4] };
const CKEY = [[/кафе|кофе|ресторан|обед/, 'coffee'], [/продукт|супермаркет|магазин/, 'cart'], [/авто|машин/, 'car'], [/бенз|топлив/, 'fuel'], [/путеш|отпуск|поезд/, 'plane'], [/связь|телефон|интернет/, 'phone'], [/одежд|обувь/, 'shirt'], [/уч[её]б|курс|книг|образ|школ/, 'book'], [/дет[иях]|реб[её]н/, 'baby'], [/спорт|зал|фитнес/, 'gym'], [/подар/, 'gift'], [/кот|кош|собак|питом|живот/, 'paw'], [/красот|салон|стриж/, 'cut'], [/налог|банк|комисс|кредит/, 'bank'], [/игр/, 'game'], [/музык/, 'music'], [/дом|мебел/, 'sofa'], [/ремонт/, 'wrench'], [/наш|накоп|вклад|процент/, 'piggy']];
function cstyle(c) {
  if (cst[c]) return cst[c]; if (CDEF[c]) return CDEF[c];
  const l = ci(c), k = CKEY.find(([r]) => r.test(l)), i = [...cats.exp, ...cats.inc].indexOf(c);
  return [k ? k[1] : 'tag', i < 0 ? 7 : i % 7];
}
const ccol = c => COL[cstyle(c)[1]] || COL[7];
const chip = (c, s = 19) => `<span class="ci" style="--c:${ccol(c)}">${ic(cstyle(c)[0], s)}</span>`;
const gchip = (i, s = 19) => `<span class="ci" style="--c:#c9c9d3">${ic(i, s)}</span>`;

/* ---------- периоды ---------- */
const MP = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n, a) => a[n % 10 === 1 && n % 100 !== 11 ? 0 : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 1 : 2];
const dm = (d, o = { day: 'numeric', month: 'long' }) => new Date(d + 'T00:00:00Z').toLocaleDateString('ru', { ...o, timeZone: 'UTC' });
const dayAdd = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const m0 = (v, s, c = base) => { const r = Math.round(v); return (r < 0 ? '−' : s && r > 0 ? '+' : '') + short(Math.abs(r), c); };
function per(m, off = 0) {
  if (m === 'all') return { a: '0000-01-01', z: '9999-12-31', name: 'Всё время', inn: 'за всё время' };
  const n = new Date(), y = n.getFullYear(), mo = n.getMonth(), q = Math.floor(mo / 3) + off;
  const a = m === 'm' ? new Date(y, mo + off, 1) : m === 'q' ? new Date(y, q * 3, 1) : new Date(y + off, 0, 1);
  const z = m === 'm' ? new Date(y, mo + off + 1, 0) : m === 'q' ? new Date(y, q * 3 + 3, 0) : new Date(y + off, 11, 31);
  const Y = a.getFullYear(), M = a.getMonth(), k = M / 3 + 1, yy = Y === y ? '' : ' ' + Y;
  return { a: isoOf(a), z: isoOf(z), sh: m === 'm' ? a.toLocaleString('ru', { month: 'short' }).replace('.', '') : m === 'q' ? `${k} кв.` : String(Y),
    name: m === 'm' ? `${cap(a.toLocaleString('ru', { month: 'long' }))} ${Y}` : m === 'q' ? `${k} квартал ${Y}` : `${Y} год`,
    inn: m === 'm' ? `в ${MP[M]}${yy && ' ' + Y}` : m === 'q' ? `в ${k} квартале${yy}` : `в ${Y} году` };
}
const inP = P => ops(tx.filter(t => t.date >= P.a && t.date <= P.z));
/* С чем сравнивать: незаконченный период — с прошлым на то же число, законченный — с прошлым целиком */
function prevP(m, off) {
  if (m === 'all') return null;
  const P = per(m, off), V = per(m, off - 1); if (off < 0) return { ...V, than: V.inn };
  const now = today(), cut = m === 'y' ? V.a.slice(0, 4) + (now.slice(5) === '02-29' ? '-02-28' : now.slice(4)) : dayAdd(V.a, Math.round((Date.parse(now) - Date.parse(P.a)) / 864e5));
  return cut >= V.z ? { ...V, than: V.inn } : { ...V, z: cut, than: `к ${dm(cut)}${cut.slice(0, 4) === now.slice(0, 4) ? '' : ' ' + cut.slice(0, 4)}` };
}
const catMap = a => Object.fromEntries(byCat(a).map(x => [x.name, x.v]));
const delta = d => { const r = Math.round(d); return r ? `<span class="${r > 0 ? 'neg' : 'pos'}">${r > 0 ? '▲' : '▼'} ${short(Math.abs(r))}</span>` : '<span class="mu">= так же</span>'; };
const saved = P => sum(inP(P));

/* ---------- строки операций ---------- */
/* скрываем входящую «ногу» перевода, если исходящая есть в том же списке */
const vis = a => { const ids = new Set(a.map(t => t.id)); return a.filter(t => !(isTr(t) && t.amount > 0 && ids.has(t.link) && byId(t.link)?.amount < 0)); };
const newest = (a, b) => b.date.localeCompare(a.date) || b.id - a.id;
const dayName = d => d === today() ? 'Сегодня' : d === yesterday() ? 'Вчера' : cap(dm(d, { weekday: 'long', day: 'numeric', month: 'long', ...(d.slice(0, 4) === today().slice(0, 4) ? {} : { year: 'numeric' }) }));
function row(t, showDate) {
  const d = showDate ? (t.date === today() ? 'сегодня' : t.date === yesterday() ? 'вчера' : dm(t.date)) : '';
  let ico, name, sub, amt;
  if (isTr(t)) {
    const [a, b] = legs(t); ico = gchip('swap'); name = 'Перевод'; sub = [a.place, d, t.note];
    amt = `<div class="a">${money(a.amount, 1, a.cur)}${b ? `<small>${money(b.amount, 1, b.cur)}</small>` : ''}</div>`;
  } else {
    ico = chip(t.cat); name = t.place || t.cat; sub = [t.place ? t.cat : '', d, isRec(t) ? 'регулярная' : '', t.note];
    amt = `<div class="a ${t.amount > 0 ? 'pos' : ''}">${money(t.amount, 1, t.cur)}${t.cur !== base ? `<small>${money(Math.abs(val(t)))}</small>` : ''}</div>`;
  }
  return `<div class="sw"><button class="op" data-a="edit" data-id="${t.id}">${ico}<div class="m"><b>${esc(name)}</b><span>${esc(sub.filter(Boolean).join(', '))}</span></div>${amt}</button><div class="sa">
    <button data-a="dup" data-id="${t.id}" title="Повторить сегодня">${ic('repeat', 18)}Повтор</button><button data-a="edit" data-id="${t.id}" title="Изменить">${ic('pencil', 18)}Правка</button><button data-a="del" data-id="${t.id}" title="Удалить">${ic('trash', 18)}Удалить</button></div></div>`;
}
const dayBlock = (d, a) => { const s = sum(a.flatMap(legs)); return `<div class="dh"><b>${dayName(d)}</b><span class="mono mu">${a.every(isTr) ? '' : money(s, 1)}</span></div><div class="box">${a.sort((x, z) => z.id - x.id).map(t => row(t)).join('')}</div>`; };

/* ---------- прогноз, лимиты, регулярные ---------- */
function recNext(r) { // следующая дата, которая ещё не создана
  const m = r.last ? nextYm(r.last) : today().slice(0, 7);
  return m + '-' + pad2(Math.min(r.day, daysIn(m)));
}
function forecast() {
  const now = today(), ym = now.slice(0, 7), d = +now.slice(8), D = daysIn(ym), cm = ops(tx.filter(t => t.date.startsWith(ym)));
  /* «фиксированные» траты (регулярные или разовые ежемесячные, как аренда) не экстраполируем по темпу */
  const pm = ops(tx.filter(t => t.date.startsWith(prevYm(ym)))), cnt = (L, pl) => L.filter(t => t.amount < 0 && ci(t.place) === pl).length;
  const fixed = t => isRec(t) || (ci(t.place) && cnt(cm, ci(t.place)) === 1 && cnt(pm, ci(t.place)) === 1 && pm.some(x => x.amount < 0 && ci(x.place) === ci(t.place) && Math.abs(x.amount - t.amount) <= .15 * Math.abs(t.amount)));
  const spent = exp(cm), earned = inc(cm), varSpent = exp(cm.filter(t => !fixed(t))), pace = varSpent / d;
  let upExp = 0, upInc = 0;
  rec.filter(r => r.on !== false).forEach(r => { const nd = recNext(r); if (nd && nd.startsWith(ym) && nd > now) { const v = conv(r.amount, r.cur); if (v < 0) upExp -= v; else upInc += v; } });
  const projExp = spent + pace * (D - d) + upExp, projInc = earned + upInc;
  return { spent, earned, pace, projExp, projInc, upExp, upInc, rate: earned > 0 ? (earned - spent) / earned : null, projRate: projInc > 0 ? (projInc - projExp) / projInc : null, d, D };
}
const pct = v => v == null ? '—' : Math.round(v * 100) + '%';
function catSpent(cat, cur, ym = today().slice(0, 7)) { return -ops(tx).filter(t => t.cat === cat && t.amount < 0 && t.date.startsWith(ym)).reduce((s, t) => s + conv(t.amount, t.cur, cur), 0); }
function limRow(c) {
  const l = limits[c], s = catSpent(c, l.cur), r = s / l.v, st = r >= 1 ? 'o' : r > .8 ? 'w' : '';
  return `<div class="lim">${chip(c)}<div class="f1"><div class="fl sp"><b class="nm">${esc(c)}</b><span class="mono s13">${short(s, l.cur)} <span class="mu">из ${short(l.v, l.cur)}</span></span></div><div class="bar ${st}"><b style="width:${Math.min(100, r * 100).toFixed(1)}%"></b></div><div class="ls ${st}">${st ? ic('alert', 13) : ''}${r >= 1 ? 'больше лимита на ' + short(s - l.v, l.cur) : 'осталось ' + short(l.v - s, l.cur)}</div></div></div>`;
}
const limCats = () => cats.exp.filter(c => limits[c] && limits[c].v > 0);
function limNote(c) { const l = limits[c]; if (!l || !(l.v > 0)) return ''; const s = catSpent(c, l.cur), r = s / l.v; return r >= 1 ? ` · лимит превышен на ${short(s - l.v, l.cur)}` : r > .8 ? ` · до лимита ${short(l.v - s, l.cur)}` : ''; }
async function runRecurring() {
  const now = today(), ym = now.slice(0, 7), put = [], names = [], prev = rec.map(r => r.last);
  let changed = false;
  rec.forEach(r => {
    if (r.on === false) return;
    let m = r.last ? nextYm(r.last) : ym;
    for (let i = 0; i < 24 && m <= ym; i++, m = nextYm(m)) {
      const d = m + '-' + pad2(Math.min(r.day, daysIn(m)));
      if (d > now) break;
      const id = r.id * 1000 + (+m.slice(0, 4) * 12 + +m.slice(5, 7)) % 1000;
      if (!byId(id)) { const o = { id, date: d, amount: r.amount, place: r.place, cat: r.cat, cur: r.cur }; if (r.note) o.note = r.note; put.push(o); names.push(r.place || r.cat); }
      r.last = m; changed = true;
    }
  });
  if (!changed) return;
  if (put.length) {
    if (!(await commit(put))) { rec.forEach((r, i) => r.last = prev[i]); return; }
    toast('Добавлены регулярные: ' + [...new Set(names)].join(', '));
  }
  await save();
}


/* ---------- Главная ---------- */
const goalV = () => goal && goal.v > 0 ? conv(goal.v, goal.cur) : 0;
function ring(f, big, small, sz = 104, w = 10) {
  const r = (sz - w) / 2, C = 2 * Math.PI * r, k = Math.max(0, Math.min(1, f));
  return `<div class="ring" style="width:${sz}px;height:${sz}px"><svg width="${sz}" height="${sz}" aria-hidden="true"><circle cx="${sz / 2}" cy="${sz / 2}" r="${r}" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="${w}"/>${k > 0 ? `<circle cx="${sz / 2}" cy="${sz / 2}" r="${r}" fill="none" stroke="#f4f4f7" stroke-width="${w}" stroke-linecap="round" stroke-dasharray="${C * k} ${C}" style="filter:drop-shadow(0 0 5px rgba(255,255,255,.4))"/>` : ''}</svg><div><b>${big}</b><span>${small}</span></div></div>`;
}
function savingsCard() {
  const P = per('m'), a = inP(P), s = sum(a), i = inc(a), g = goalV(), f = forecast(), pr = f.projInc - f.projExp;
  const fr = g ? s / g : i > 0 ? s / i : 0, p = Math.max(0, Math.min(100, Math.round(fr * 100)));
  const line = !a.length ? 'В этом месяце записей пока нет' : s < 0 ? 'Расходы пока больше доходов' : f.d < f.D ? `К концу месяца выйдет около <span class="${pr < 0 ? 'neg' : 'pos'}" style="white-space:nowrap">${m0(pr, 1)}</span>` : 'Месяц закончен';
  return `<div class="card sav">${ring(fr, p + '%', g ? 'цели' : 'дохода')}<div class="f1"><div class="mu s13">Отложено ${P.inn}</div><div class="big ${s < 0 ? 'neg' : ''}">${m0(s, 1)}</div><p>${line}</p>
    <button class="link" data-a="goal">${g ? `Цель ${short(goal.v, goal.cur)}, изменить` : 'Поставить цель на месяц'}</button></div></div>`;
}
function home() {
  const P = per('m'), V = prevP('m', 0), cm = inP(P), pm = inP(V), cur = byCat(cm), prev = catMap(pm), tot = exp(cm), has = pm.length > 0;
  const order = c => { const i = cats.exp.indexOf(c); return i < 0 ? 99 : i; }, Y = per('y'), warn = limCats().filter(c => catSpent(c, limits[c].cur) / limits[c].v > .8);
  return `<div class="cols"><div>
    <div class="bal"><div class="mu s13">Баланс</div><b>${money(totalBal())}</b><div class="wal">${CURS.map(c => `<span class="pill">${m0(wal(c), 0, c)}</span>`).join('')}<button class="link" data-a="start">изменить</button></div></div>
    ${savingsCard()}
    <div class="g2"><div class="tile"><small>Доходы ${P.inn}</small><b class="pos">${m0(inc(cm), 1)}</b></div><div class="tile"><small>Отложено за ${Y.a.slice(0, 4)} год</small><b class="${saved(Y) < 0 ? 'neg' : ''}">${m0(saved(Y), 1)}</b></div></div>
    ${warn.length ? `<div class="card"><h3>Обратите внимание</h3>${warn.map(limRow).join('')}</div>` : ''}
  </div><div>
    <div class="card"><div class="ch"><h3>Потрачено</h3><b class="mono" style="font-size:18px;font-weight:600">${short(tot)}</b></div>
    ${tot > 0 ? `<div class="sbar" aria-hidden="true">${[...cur].sort((a, b) => order(a.name) - order(b.name)).map(x => `<span style="flex:${x.v / tot} 1 0;background:${ccol(x.name)}" title="${esc(x.name)}: ${short(x.v)}"></span>`).join('')}</div>
    ${cur.map(x => `<button class="cr" data-a="cat" data-c="${esc(x.name)}">${chip(x.name, 16)}<span class="n">${esc(x.name)}</span><span class="v">${short(x.v)}</span>${has ? `<span class="d">${delta(x.v - (prev[x.name] || 0))}</span>` : ''}</button>`).join('')}
    ${has ? `<div class="mu s12 mt8">▲▼ разница: больше или меньше, чем ${V.than}</div>` : ''}` : '<div class="mu empty">В этом месяце трат пока нет.<br>Нажмите «+», чтобы записать первую.</div>'}</div>
  </div></div>
  ${tx.length ? `<div class="card"><div class="ch"><h3>Последние операции</h3><button class="link" data-a="allops">все операции</button></div><div style="margin:0 -2px;overflow:hidden">${vis([...tx]).filter(t => t.date <= today()).sort(newest).slice(0, 5).map(t => row(t, 1)).join('')}</div></div>` : ''}`;
}

/* ---------- Операции: список и календарь ---------- */
const sel_ = (id, opts, v, l) => `<select id="${id}" aria-label="${l}">${opts.map(([k, t]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
const filtered = () => !!(hf.q || hf.type || hf.cat || hf.cur);
function opsView() {
  if (opv === 'cal') return `<div class="cols"><div>${calendar()}</div><div>${dayOps()}</div></div>`;
  const allCats = [...new Set([...cats.exp, ...cats.inc, ...ops().map(t => t.cat)])].filter(Boolean);
  return `<div class="nar">${hs ? `<div class="sf"><input id="hq" type="search" placeholder="Описание, комментарий, сумма" value="${esc(hf.q)}" aria-label="Поиск" enterkeyhint="search">${sel_('hfc', [['', 'Все категории'], ...allCats.map(c => [c, c])], hf.cat, 'Категория')}${sel_('hfu', [['', 'Все валюты'], ...CURS.map(c => [c, c])], hf.cur, 'Валюта')}</div>` : ''}
  <div class="fil">${[['', 'Все'], ['-', 'Расходы'], ['+', 'Доходы'], ['t', 'Переводы']].map(([k, l]) => `<button class="pill ${hf.type === k ? 'on' : ''}" data-a="type" data-c="${k}">${l}</button>`).join('')}</div><div id="hl"></div></div>`;
}
function histMatch(t) {
  if (hf.type === 't' ? !isTr(t) : hf.type ? isTr(t) || (hf.type === '-') !== (t.amount < 0) : false) return false;
  if (hf.cat && t.cat !== hf.cat) return false;
  if (hf.cur && !legs(t).some(x => x.cur === hf.cur)) return false;
  if (hf.q) {
    const q = ci(hf.q), num = parseAmt(hf.q);
    const hay = legs(t).map(x => [x.place, x.cat, x.note, Math.abs(x.amount).toFixed(2), x.cur].join(' ')).join(' ').toLowerCase();
    if (!hay.includes(q) && !(num > 0 && legs(t).some(x => Math.abs(Math.abs(x.amount) - num) < .005))) return false;
  }
  return true;
}
function fillHist() {
  const el = $('#hl'); if (!el) return;
  const L = vis([...tx]).filter(histMatch), by = {}; L.forEach(t => (by[t.date] ||= []).push(t));
  const days = Object.keys(by).sort().reverse(), D = days.slice(0, hn), flat = L.flatMap(legs), i = inc(flat), e = exp(flat);
  el.innerHTML = (filtered() ? `<div class="dh"><span>Найдено: ${L.length}${i ? ` <span class="mono pos">${m0(i, 1)}</span>` : ''}${e ? ` <span class="mono">${m0(-e)}</span>` : ''}</span><button class="link" style="padding:0" data-a="fclear">сбросить</button></div>` : '')
    + D.map(d => dayBlock(d, by[d])).join('')
    + (days.length > hn ? '<button class="pill" style="width:100%;margin-top:14px" data-a="more">Показать ещё</button>' : '')
    || `<div class="mu empty">Операций пока нет. Нажмите «+», чтобы записать первую.</div>`;
  if (filtered() && !L.length) el.insertAdjacentHTML('beforeend', '<div class="mu empty">Ничего не найдено</div>');
}
function bindHist() {
  if (opv === 'cal') return;
  if (hs) {
    $('#hq').oninput = () => { hf.q = $('#hq').value; hn = 30; fillHist(); };
    ['hfc', 'hfu'].forEach(s => $('#' + s).onchange = e => { hf[s === 'hfc' ? 'cat' : 'cur'] = e.target.value; hn = 30; fillHist(); });
  }
  fillHist();
}
function calendar() {
  const y = hm.getFullYear(), m = hm.getMonth(), ym = ymOf(hm), D = daysIn(ym), sp = {}, has = new Set(), now = today();
  tx.forEach(t => { if (t.date.startsWith(ym)) { has.add(t.date); if (!isTr(t) && t.amount < 0) sp[t.date] = (sp[t.date] || 0) - val(t); } });
  const V = Object.values(sp).sort((a, b) => a - b), lev = v => { const r = V.filter(x => x <= v).length / V.length; return r > .85 ? .4 : r > .6 ? .27 : r > .3 ? .17 : .1; };
  const due = new Set(rec.filter(r => r.on !== false && recNext(r).startsWith(ym) && recNext(r) > now).map(recNext));
  if (!hd || !hd.startsWith(ym)) hd = now.startsWith(ym) ? now : [...has].sort().pop() || ym + '-01';
  const cell = i => { const d = ym + '-' + pad2(i), v = sp[d]; return `<button class="${d > now ? 'f' : ''} ${d === hd ? 'on' : ''}" style="--l:${v ? lev(v) : d > now ? 0 : .03}" data-a="day" data-d="${d}" aria-label="${dm(d)}${v ? ', потрачено ' + short(v) : ''}">${i}<small>${v ? (v < 9999.5 ? Math.round(v).toLocaleString('en-US') : Math.round(v / 1e3) + 'k') : due.has(d) ? '<span class="yel">●</span>' : has.has(d) ? '·' : d > now ? '' : '<span class="mu">–</span>'}</small></button>`; };
  return `<div class="card" style="padding-left:12px;padding-right:12px"><div class="pn" style="margin:-6px 0 6px"><button data-a="mon" data-c="-1" aria-label="Предыдущий месяц">${ic('left')}</button><b>${cap(hm.toLocaleString('ru', { month: 'long' }))}${y === new Date().getFullYear() ? '' : ' ' + y}</b><button data-a="mon" data-c="1" aria-label="Следующий месяц">${ic('right')}</button></div>
    <div class="cal">${['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map(d => `<i>${d}</i>`).join('')}${'<span></span>'.repeat((new Date(y, m, 1).getDay() + 6) % 7)}${Array.from({ length: D }, (_, i) => cell(i + 1)).join('')}</div>
    <div class="fl sp mu s12" style="margin:11px 4px 0;gap:4px 14px;flex-wrap:wrap"><span>Траты в ${CUR[base].trim()}: чем светлее, тем больше</span>${due.size ? '<span><span class="yel">●</span> платёж впереди</span>' : ''}</div></div>`;
}
function dayOps() {
  const L = vis(tx.filter(t => t.date === hd)), R = hd > today() ? rec.filter(r => r.on !== false && recNext(r) === hd) : [];
  return (L.length ? dayBlock(hd, L) : `<div class="dh"><b>${dayName(hd)}</b></div>${R.length ? '' : '<div class="box mu" style="padding:18px;text-align:center">Операций нет</div>'}`)
    + (R.length ? `<div class="box" ${L.length ? 'style="margin-top:10px"' : ''}>${R.map(r => recRow(r)).join('')}</div>` : '');
}

/* ---------- Отчёты ---------- */
function report() {
  const m = rp.m, P = per(m, rp.off), V = prevP(m, rp.off), a = inP(P), p = V ? inP(V) : [], has = p.length > 0, e = exp(a), i = inc(a), d = e - exp(p);
  const A = catMap(a), B = has ? catMap(p) : {}, names = [...new Set([...Object.keys(A), ...Object.keys(B)])].sort((x, y) => (A[y] || 0) - (A[x] || 0) || (B[y] || 0) - (B[x] || 0)), mx = Math.max(1, ...Object.values(A), ...Object.values(B));
  const first = tx.length ? tx.reduce((s, t) => t.date < s ? t.date : s, '9999') : today(), cmp = Math.round(d);
  const bar = c => `<button class="rr" data-a="cat" data-c="${esc(c)}">${chip(c, 17)}<div class="f1"><div class="t"><span>${esc(c)}</span><span class="mono">${has ? delta((A[c] || 0) - (B[c] || 0)) : ''}<b>${short(A[c] || 0)}</b></span></div><div class="tr_"><b style="width:${((A[c] || 0) / mx * 100).toFixed(2)}%;background:${ccol(c)}"></b>${has && B[c] ? `<i style="left:calc(${(B[c] / mx * 100).toFixed(2)}% - 2px)"></i>` : ''}</div></div></button>`;
  const months = new Set(a.map(t => t.date.slice(0, 7))).size || 1;
  return `<div class="nar"><div class="seg">${[['m', 'Месяц'], ['q', 'Квартал'], ['y', 'Год'], ['all', 'Всё время']].map(([k, l]) => `<button class="${m === k ? 'on' : ''}" data-a="rper" data-c="${k}">${l}</button>`).join('')}</div>
  ${m === 'all' ? '<div style="height:16px"></div>' : `<div class="pn"><button data-a="roff" data-c="-1" ${P.a <= first ? 'disabled' : ''} aria-label="Раньше">${ic('left')}</button><b>${P.name}</b><button data-a="roff" data-c="1" ${rp.off >= 0 ? 'disabled' : ''} aria-label="Позже">${ic('right')}</button></div>`}
  <div class="tot"><div class="mu s13">Потрачено</div><b>${short(e)}</b>${has ? `<span class="${cmp > 0 ? 'neg' : cmp < 0 ? 'pos' : 'mu'}">${cmp ? `${cmp > 0 ? '▲ на' : '▼ на'} ${short(Math.abs(cmp))} ${cmp > 0 ? 'больше' : 'меньше'}, чем ${V.than}` : `столько же, сколько ${V.than}`}</span>` : m === 'all' ? `<span class="mu">в среднем ${short(e / months)} в месяц</span>` : ''}</div>
  <div class="g2"><div class="tile"><small>Доходы</small><b class="pos">${m0(i, 1)}</b></div><div class="tile"><small>Отложено${i > 0 ? `, ${pct((i - e) / i)} дохода` : ''}</small><b class="${i - e < 0 ? 'neg' : ''}">${m0(i - e, 1)}</b></div></div>
  <div class="card"><div class="ch"><h3>По категориям</h3>${has ? `<span class="fl g8 mu s12"><span class="mk"></span>${m === 'm' ? dm(V.a, { month: 'long' }) : m === 'q' ? 'прошлый квартал' : 'прошлый год'}</span>` : ''}</div>${names.length ? names.map(bar).join('') : '<div class="mu empty">Трат за этот период нет</div>'}</div>
  <div class="card"><h3 style="margin-bottom:14px">Отложено по ${m === 'q' ? 'кварталам' : m === 'm' ? 'месяцам' : 'годам'}, ${CUR[base].trim()}</h3><div class="cht" data-ch="sav"></div></div>
  <div class="card"><h3 style="margin-bottom:14px">Доходы и расходы, ${CUR[base].trim()}</h3><div class="cht" data-ch="ie"></div><div class="lg"><span><i style="background:#5fe0a8"></i>доходы</span><span><i style="background:#ff6b6b"></i>расходы</span></div></div>
  <div class="card"><h3 style="margin-bottom:14px">Баланс, ${CUR[base].trim()}</h3><div class="cht" data-ch="bal"></div></div>
  ${m === 'all' ? '' : perTable(m)}</div>`;
}
/* последние n периодов, заканчивая текущим; пустые в начале отбрасываем */
function series(m, n) {
  const k = m === 'all' ? 'y' : m, L = []; const first = tx.length ? tx.reduce((s, t) => t.date < s ? t.date : s, '9999') : today();
  for (let o = 0; o > -n; o--) { const P = per(k, o); if (P.z < first && L.length) break; const a = inP(P); L.unshift({ off: o, P, i: inc(a), e: exp(a), n: a.length }); }
  return L;
}
function perTable(m) {
  const L = series(m, 120).filter(x => x.n).reverse(); if (L.length < 2) return '';
  return `<div class="card"><h3 style="margin-bottom:8px">Все периоды</h3><table><thead><tr><th>Период</th><th class="r">Доходы</th><th class="r">Расходы</th><th class="r">Отложено</th></tr></thead><tbody>${L.map(x => `<tr class="${x.off === rp.off ? 'cur' : ''}"><td><button data-a="rgo" data-c="${x.off}">${m === 'm' ? `${cap(x.P.sh)} ${x.P.a.slice(0, 4)}` : m === 'q' ? `${x.P.sh} ${x.P.a.slice(0, 4)}` : x.P.sh}</button></td><td class="r">${short(x.i)}</td><td class="r">${short(x.e)}</td><td class="r ${x.i - x.e < 0 ? 'neg' : 'pos'}">${m0(x.i - x.e, 1)}</td></tr>`).join('')}</tbody></table></div>`;
}

/* ---------- графики ---------- */
const kfmt = v => Math.abs(v) >= 1e4 ? (v / 1e3).toFixed(Math.abs(v) >= 1e5 ? 0 : 1).replace(/\.0$/, '') + 'k' : Math.round(v).toLocaleString('en-US');
const nice = mx => { const p = 10 ** Math.floor(Math.log10(mx || 1)), k = mx / p; return (k <= 1 ? 1 : k <= 2 ? 2 : k <= 3 ? 3 : k <= 5 ? 5 : 10) * p; };
const colPath = (x, y0, h, w, up) => { const r = Math.min(4, h, w / 2); return up ? `M${x},${y0}v${-(h - r)}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}v${h - r}z` : `M${x},${y0}v${h - r}q0,${r} ${r},${r}h${w - 2 * r}q${r},0 ${r},${-r}v${-(h - r)}z`; };
function savBars(L, W) {
  if (!L.some(x => x.n)) return '<div class="mu empty">Пока нет данных</div>';
  const H = 130, v = L.map(x => x.i - x.e), up = Math.max(0, ...v), dn = Math.max(0, ...v.map(x => -x)), T = 18, B = dn ? 18 : 0, k = (H - T - B) / (up + dn || 1), y0 = T + up * k, bw = W / L.length, w = Math.min(24, bw * .5);
  return `<svg width="${W}" height="${H + 22}" role="img" aria-label="Отложено по периодам"><line x1="0" x2="${W}" y1="${y0 + .5}" y2="${y0 + .5}" stroke="rgba(255,255,255,.18)"/>${L.map((x, i) => { const c = i * bw + bw / 2, h = Math.max(1, Math.abs(v[i]) * k), pos = v[i] >= 0; return `<g><title>${esc(x.P.name)}: ${m0(v[i], 1)}</title><rect x="${i * bw}" y="0" width="${bw}" height="${H}" fill="transparent"/><path d="${colPath(c - w / 2, y0, h, w, pos)}" fill="${pos ? '#e6e6ee' : '#ff6b6b'}"/><text x="${c}" y="${pos ? y0 - h - 6 : y0 + h + 14}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#f4f4f7" font-family="JetBrains Mono">${v[i] < 0 ? '−' : ''}${kfmt(Math.abs(v[i]))}</text><text x="${c}" y="${H + 18}" text-anchor="middle" font-size="12" fill="#9a9aa6" font-family="Inter">${x.P.sh}</text></g>`; }).join('')}</svg>`;
}
function ieBars(L, W) {
  const H = 132, mx = nice(Math.max(1, ...L.flatMap(x => [x.i, x.e]))), X = 44, bw = (W - X) / L.length, w = Math.min(16, (bw - 6) / 2), y = v => H - v / mx * H;
  return `<svg width="${W}" height="${H + 24}" role="img" aria-label="Доходы и расходы по периодам">${[0, .5, 1].map(k => `<line x1="${X}" x2="${W}" y1="${y(mx * k) + .5}" y2="${y(mx * k) + .5}" stroke="rgba(255,255,255,.1)"/><text x="${X - 8}" y="${y(mx * k) + 4}" text-anchor="end" font-size="10.5" fill="#9a9aa6" font-family="JetBrains Mono">${kfmt(mx * k)}</text>`).join('')}${L.map((x, i) => { const c = X + i * bw + bw / 2, a = x.i / mx * H, b = x.e / mx * H; return `<g><title>${esc(x.P.name)}: доходы ${short(x.i)}, расходы ${short(x.e)}</title><rect x="${X + i * bw}" y="0" width="${bw}" height="${H}" fill="transparent"/>${a > .5 ? `<path d="${colPath(c - w - 1, H, a, w, 1)}" fill="#5fe0a8"/>` : ''}${b > .5 ? `<path d="${colPath(c + 1, H, b, w, 1)}" fill="#ff6b6b"/>` : ''}<text x="${c}" y="${H + 18}" text-anchor="middle" font-size="12" fill="#9a9aa6" font-family="Inter">${x.P.sh}</text></g>`; }).join('')}</svg>`;
}
function balPts(from, to) {
  if (!tx.length) return [];
  const by = {}; tx.forEach(t => by[t.date] = (by[t.date] || 0) + conv(t.amount, t.cur));
  const ds = Object.keys(by).sort(), end = to < today() ? to : today(), p = []; let b = CURS.reduce((a, c) => a + conv(start[c], c), 0);
  for (let d = ds[0]; d <= end; d = dayAdd(d, 1)) { b += by[d] || 0; if (d >= from) p.push({ l: d, v: b }); }
  return p;
}
function balLine(p, W) {
  if (p.length < 2) return '<div class="mu empty">Нужно хотя бы два дня записей</div>';
  const H = 180, L = 46, R = 10, T = 8, B = 26, n = p.length; let lo = Math.min(...p.map(x => x.v)), hi = Math.max(...p.map(x => x.v)); if (hi - lo < 1) { hi++; lo--; }
  const st = nice((hi - lo) / 3), a = Math.floor(lo / st) * st, z = Math.ceil(hi / st) * st, X = i => L + i / (n - 1) * (W - L - R), Y = v => T + (z - v) / (z - a) * (H - T - B), pts = p.map((x, i) => `${X(i).toFixed(1)},${Y(x.v).toFixed(1)}`).join(' ');
  let g = ''; for (let v = a; v <= z + st / 2; v += st) g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="rgba(255,255,255,.1)"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" font-size="10.5" fill="#9a9aa6" font-family="JetBrains Mono">${v < 0 ? '−' : ''}${kfmt(Math.abs(v))}</text>`;
  const k = Math.min(W > 560 ? 5 : 3, n - 1), xl = Array.from({ length: k + 1 }, (_, j) => { const i = Math.round(j * (n - 1) / k); return `<text x="${X(i)}" y="${H - 6}" text-anchor="${j ? j === k ? 'end' : 'middle' : 'start'}" font-size="11.5" fill="#9a9aa6" font-family="Inter">${dm(p[i].l, { day: 'numeric', month: 'short', ...(n > 330 ? { year: '2-digit' } : {}) }).replace(/\.| г/g, '')}</text>`; }).join('');
  return `<svg width="${W}" height="${H}" role="img" aria-label="Динамика баланса" data-line>${g}${xl}<polygon points="${X(0)},${Y(a)} ${pts} ${X(n - 1)},${Y(a)}" fill="rgba(255,255,255,.07)"/><polyline points="${pts}" fill="none" stroke="#f0f0f4" stroke-width="2" stroke-linejoin="round"/><g class="hv"><circle cx="${X(n - 1)}" cy="${Y(p[n - 1].v)}" r="5" fill="#fff" stroke="#17171b" stroke-width="2"/></g></svg><div class="mu s13 lt" style="margin-top:6px">${dm(p[n - 1].l)}: <b class="mono" style="color:var(--tx);font-weight:600">${money(p[n - 1].v)}</b></div>`;
}
function drawCharts() {
  $$('[data-ch]').forEach(el => {
    const W = Math.floor(el.clientWidth) || 320, k = el.dataset.ch, n = rp.m === 'q' ? 4 : W > 520 ? 12 : 6;
    if (k === 'sav') el.innerHTML = savBars(series(rp.m === 'y' ? 'y' : rp.m, n), W);
    if (k === 'ie') el.innerHTML = ieBars(series(rp.m === 'y' ? 'y' : rp.m, n), W);
    if (k === 'bal') {
      const P = per(rp.m, rp.off), p = balPts(P.a, P.z); el.innerHTML = balLine(p, W);
      const s = el.querySelector('[data-line]'); if (!s) return;
      const ys = [...s.querySelector('polyline').points], c = s.querySelector('circle'), l = el.querySelector('.lt');
      s.onpointermove = s.onpointerdown = e => { const x = e.clientX - s.getBoundingClientRect().left, i = Math.max(0, Math.min(p.length - 1, Math.round((x - ys[0].x) / (ys[ys.length - 1].x - ys[0].x) * (p.length - 1)))); c.setAttribute('cx', ys[i].x); c.setAttribute('cy', ys[i].y); l.innerHTML = `${dm(p[i].l)}: <b class="mono" style="color:var(--tx);font-weight:600">${money(p[i].v)}</b>`; };
    }
  });
}
let _rw = innerWidth; addEventListener('resize', () => { if (innerWidth !== _rw) { _rw = innerWidth; drawCharts(); } });

/* ---------- Планы ---------- */
const recRow = r => { const n = recNext(r), days = Math.round((Date.parse(n) - Date.parse(today())) / 864e5); return `<div class="sw"><button class="op" data-a="rec" data-id="${r.id}" ${r.on === false ? 'style="opacity:.5"' : ''}>${chip(r.cat)}<div class="m"><b>${esc(r.place || r.cat)}</b><span>${r.on === false ? 'на паузе' : `${dm(n)}${days > 0 ? `, через ${days} ${plural(days, ['день', 'дня', 'дней'])}` : ''}`}</span></div><div class="a ${r.amount > 0 ? 'pos' : ''}">${money(r.amount, 1, r.cur)}</div></button></div>`; };
const curOpt = v => CURS.map(c => `<option ${c === v ? 'selected' : ''}>${c}</option>`).join('');
function goalRow(g) {
  const f = g.saved / g.target, left = g.target - g.saved, mon = goal && goal.v > 0 ? conv(goal.v, goal.cur, g.cur) : 0, n = mon ? Math.ceil(left / mon) : 0, d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + n);
  return `<div class="card sav">${ring(f, Math.floor(Math.min(1, f) * 100) + '%', '', 84, 9)}<div class="f1"><b style="font-size:16px">${esc(g.name)}</b><div class="mono" style="font-weight:600">${short(g.saved, g.cur)} <span class="mu" style="font-weight:500">из ${short(g.target, g.cur)}</span></div><p>${left <= 0 ? 'Цель собрана' : n && n < 240 ? `По ${short(goal.v, goal.cur)} в месяц соберёте к ${dm(isoOf(d), { month: 'long', year: 'numeric' }).replace(/ г\.?$/, '').replace(/^(\S+)/, w => MD[w] || w)}` : `Осталось ${short(left, g.cur)}`}</p>
    <div class="fl g8 mt8"><button class="pill" data-a="gadd" data-id="${g.id}">Пополнить</button><button class="link" data-a="gedit" data-id="${g.id}">изменить</button></div></div></div>`;
}
const MD = { январь: 'январю', февраль: 'февралю', март: 'марту', апрель: 'апрелю', май: 'маю', июнь: 'июню', июль: 'июлю', август: 'августу', сентябрь: 'сентябрю', октябрь: 'октябрю', ноябрь: 'ноябрю', декабрь: 'декабрю' };
function plans() {
  const R = [...rec].sort((a, b) => (a.on === false) - (b.on === false) || recNext(a).localeCompare(recNext(b))), L = limCats();
  const add = (a, t = 'добавить') => `<button class="link" data-a="${a}">${t}</button>`;
  const note = n => `<div class="op nt_" style="padding:9px 0">${gchip(n.amount ? 'user' : 'pencil')}<div class="m"><b>${esc(n.text)}</b><span>${[n.amount ? (n.amount > 0 ? 'должны вам' : 'должны вы') : 'заметка', n.due ? 'до ' + dm(n.due) : ''].filter(Boolean).join(', ')}</span></div>${n.amount ? `<div class="a ${n.amount > 0 ? 'pos' : ''}">${money(Math.abs(n.amount), 0, n.cur).replace(/\.00$/, '')}</div>` : ''}<button class="pill" data-a="ndel" data-id="${n.id}">${n.amount > 0 ? 'Вернули' : 'Закрыть'}</button></div>`;
  return `<div class="cols"><div>
    <div class="card"><div class="ch" style="margin-bottom:4px"><h3>Откладывать в месяц</h3>${add('goal', goal ? 'изменить' : 'задать')}</div><div class="${goal ? 'mono' : 'mu'}" style="font-size:${goal ? 22 : 13}px;font-weight:${goal ? 600 : 400}">${goal ? short(goal.v, goal.cur) : 'Сумма, с которой главная страница сравнивает отложенное'}</div></div>
    ${goals.map(goalRow).join('')}
    ${goals.length ? `<button class="pill" style="width:100%;margin-bottom:12px" data-a="gedit">${ic('plus', 17)}Новая цель</button>` : `<div class="card"><div class="ch" style="margin-bottom:4px"><h3>Цели</h3>${add('gedit')}</div><div class="mu s13">На что копите: отпуск, техника, подушка безопасности</div></div>`}
    <div class="card"><div class="ch" style="margin-bottom:4px"><h3>Долги и заметки</h3>${add('nadd')}</div>${notes.length ? notes.map(note).join('') : '<div class="mu s13">Кто должен вам или кому должны вы. На баланс не влияет</div>'}</div>
  </div><div>
    <div class="card" style="overflow:hidden"><div class="ch" style="margin-bottom:4px"><h3>Регулярные платежи</h3>${add('rec')}</div>${R.length ? `<div style="padding:0 14px;margin:0 -14px">${R.map(recRow).join('')}</div>` : '<div class="mu s13">Аренда, подписки, зарплата: записываются сами в нужный день</div>'}</div>
    <div class="card"><div class="ch" style="margin-bottom:4px"><h3>Лимиты на месяц</h3>${add('lims', L.length ? 'изменить' : 'задать')}</div>${L.length ? L.map(limRow).join('') : '<div class="mu s13">Предупредим, когда трат в категории станет слишком много</div>'}</div>
    <div class="card"><div class="ch" style="margin-bottom:4px"><h3>Шаблоны</h3></div>${tpl.length ? tpl.map(t => `<div class="op" style="padding:9px 0">${chip(t.cat)}<div class="m"><b>${esc(t.place || t.cat)}</b><span>${esc(t.cat)}</span></div><div class="a ${t.amount > 0 ? 'pos' : ''}">${money(t.amount, 1, t.cur)}</div><button class="ib" data-a="tdel" data-id="${t.id}" aria-label="Удалить шаблон">${ic('trash', 17)}</button></div>`).join('') : '<div class="mu s13">Частую трату можно записывать одним нажатием: заполните новую запись и нажмите звёздочку</div>'}</div>
  </div></div>`;
}

/* ---------- окна ---------- */
let backTo = null;
const lock = on => { $('#app').inert = on; document.body.classList.toggle('lock', on); };
function openSheet(title, html, bind) {
  $('#sh').innerHTML = `<div class="hd"><h2 id="shT">${title}</h2><button type="button" class="link" data-x>Закрыть</button></div>${html}`;
  $('#sh').setAttribute('aria-labelledby', 'shT'); $('#shOv').hidden = false; lock(true); $('#sh').scrollTop = 0; bind?.($('#sh'));
  if (!coarse) $('#sh').querySelector('input:not([type=checkbox]),select')?.focus();
}
function closeSheet() { $('#shOv').hidden = true; $('#sh').innerHTML = ''; lock(false); }
$('#shOv').onclick = e => { if (e.target === $('#shOv') || e.target.closest('[data-x]')) closeSheet(); };
/* окно с формой: submit возвращает false, если надо остаться */
const formSheet = (title, html, ok, bind) => openSheet(title, `<form class="ff" autocomplete="off" novalidate>${html}<button class="btn">Сохранить</button></form>`, r => { r.querySelector('form').onsubmit = e => { e.preventDefault(); if (ok(r) !== false) { closeSheet(); render(); } }; bind?.(r); });
const amtCur = (l, v, c) => `<label>${l}<span class="ac"><input name="v" inputmode="decimal" value="${v ?? ''}" placeholder="0"><select name="c" aria-label="Валюта">${curOpt(c)}</select></span></label>`;
const fv = (r, n) => r.querySelector(`[name=${n}]`);
const getAmt = (r, n = 'v') => { const v = parseAmt(fv(r, n).value); return v > 0 ? +v.toFixed(2) : (flashEl(fv(r, n)), 0); };
function flashEl(el) { el.classList.add('bad'); if (!el.readOnly) el.focus(); setTimeout(() => el.classList.remove('bad'), 900); }

function editGoal() {
  formSheet('Откладывать в месяц', `<div class="mu s13">Отложено — это доходы минус расходы за месяц. Кольцо на главной покажет, сколько от этой суммы уже есть.</div>${amtCur('Сумма', goal?.v, goal?.cur || base)}${goal ? '<button type="button" class="link" id="gx">Убрать цель</button>' : ''}`,
    r => { const v = getAmt(r); if (!v) return false; goal = { v, cur: fv(r, 'c').value }; save(); }, r => { const x = r.querySelector('#gx'); if (x) x.onclick = () => { goal = null; save(); closeSheet(); render(); }; });
}
function editGoalItem(id) {
  const g = goals.find(x => x.id === id);
  formSheet(g ? 'Цель' : 'Новая цель', `<label>На что копите<input name="n" maxlength="60" value="${esc(g?.name || '')}" placeholder="Отпуск"></label>${amtCur('Сколько нужно', g?.target, g?.cur || base)}<label>Уже собрано<input name="s" inputmode="decimal" value="${g?.saved || ''}" placeholder="0"></label>${g ? '<button type="button" class="link" id="gx">Удалить цель</button>' : ''}`,
    r => { const n = fv(r, 'n').value.trim(); if (!n) return flashEl(fv(r, 'n')), false; const v = getAmt(r); if (!v) return false; const raw = fv(r, 's').value.trim(), s = raw ? parseAmt(raw) : 0; if (!(s >= 0)) return flashEl(fv(r, 's')), false;
      const o = { id: g?.id || uid(), name: n, target: v, cur: fv(r, 'c').value, saved: +s.toFixed(2) }; goals = g ? goals.map(x => x.id === g.id ? o : x) : [...goals, o]; save(); },
    r => { const x = r.querySelector('#gx'); if (x) x.onclick = () => { goals = goals.filter(y => y.id !== id); save(); closeSheet(); render(); toast('Цель удалена', { act: ['Вернуть', () => { goals = [...goals, g]; save(); render(); }] }); }; });
}
function addToGoal(id) {
  const g = goals.find(x => x.id === id); if (!g) return;
  formSheet(esc(g.name), `<div class="mu s13">Собрано ${short(g.saved, g.cur)} из ${short(g.target, g.cur)}. Баланс не изменится: деньги остаются на ваших счетах.</div>${amtCur('Сколько добавить', '', g.cur)}`, r => { const v = getAmt(r); if (!v) return false; goals = goals.map(x => x.id === id ? { ...x, saved: +(x.saved + conv(v, fv(r, 'c').value, x.cur)).toFixed(2) } : x); save(); });
}
function addNote() {
  formSheet('Долг или заметка', `<label>Что это<select name="k"><option value="+">Должны мне</option><option value="-">Должен я</option><option value="0">Просто заметка</option></select></label><label>Кто или что<input name="t" maxlength="120" placeholder="Саша"></label><div id="na">${amtCur('Сумма', '', lastCur)}</div><label>До какого числа (необязательно)<input name="d" type="date"></label>`,
    r => { const k = fv(r, 'k').value, t = fv(r, 't').value.trim(); if (!t) return flashEl(fv(r, 't')), false; const v = k === '0' ? 0 : getAmt(r); if (k !== '0' && !v) return false; const n = { id: uid(), text: t, amount: k === '-' ? -v : v, cur: fv(r, 'c').value }; if (okDate(fv(r, 'd').value)) n.due = fv(r, 'd').value; notes = [n, ...notes]; save(); },
    r => { fv(r, 'k').onchange = e => { r.querySelector('#na').hidden = e.target.value === '0'; }; });
}
function editRec(id) {
  const r0 = rec.find(x => x.id === id), k0 = r0 && r0.amount > 0 ? '+' : '-', opt = (k, v) => [...new Set([...catList(k), ...(v ? [v] : [])])].map(c => `<option ${c === v ? 'selected' : ''}>${esc(c)}</option>`).join('');
  formSheet(r0 ? 'Регулярный платёж' : 'Новый регулярный платёж', `<label>Тип<select name="k"><option value="-">Расход</option><option value="+" ${k0 === '+' ? 'selected' : ''}>Доход</option></select></label><label>Название<input name="p" maxlength="200" value="${esc(r0?.place || '')}" placeholder="Аренда"></label>${amtCur('Сумма', r0 ? Math.abs(r0.amount) : '', r0?.cur || lastCur)}<label>Категория<select name="cat">${opt(k0, r0?.cat)}</select></label><label>День месяца<input name="d" type="number" min="1" max="31" inputmode="numeric" value="${r0?.day || ''}" placeholder="1–31"></label>
    ${r0 ? `<div class="fl g8"><button type="button" class="pill f1" id="rp_">${r0.on === false ? 'Включить' : 'Поставить на паузу'}</button><button type="button" class="pill f1 neg" id="rd_">Удалить</button></div>` : '<label style="display:flex;gap:9px;align-items:center;font-size:13.5px"><input type="checkbox" name="now" style="width:18px;height:18px;accent-color:#fff"> Если день уже прошёл, записать и за этот месяц</label>'}`,
    r => {
      const v = getAmt(r); if (!v) return false; const d = Math.trunc(+fv(r, 'd').value); if (!(d >= 1 && d <= 31)) return flashEl(fv(r, 'd')), false;
      const o = { ...(r0 || { id: uid(), on: true }), day: d, amount: fv(r, 'k').value === '+' ? v : -v, cur: fv(r, 'c').value, place: fv(r, 'p').value.trim(), cat: fv(r, 'cat').value };
      if (r0) rec = rec.map(x => x.id === id ? o : x);
      else { const now = today(), ym = now.slice(0, 7); o.last = ym + '-' + pad2(Math.min(d, daysIn(ym))) < now && !fv(r, 'now').checked ? ym : prevYm(ym); rec = [...rec, o]; }
      save(); runRecurring();
    }, r => {
      fv(r, 'k').onchange = e => { fv(r, 'cat').innerHTML = opt(e.target.value); };
      if (!r0) return;
      r.querySelector('#rp_').onclick = () => { toggleRec(id); closeSheet(); };
      r.querySelector('#rd_').onclick = () => { rec = rec.filter(x => x.id !== id); save(); closeSheet(); render(); toast('Платёж удалён, прошлые записи остались', { act: ['Вернуть', () => { rec = [...rec, r0]; save(); render(); }] }); };
    });
}
function toggleRec(id) {
  const ym = prevYm(today().slice(0, 7)); // после паузы не досоздаём пропущенные месяцы
  rec = rec.map(r => r.id !== id ? r : r.on === false ? { ...r, on: true, last: r.last < ym ? ym : r.last } : { ...r, on: false });
  save(); runRecurring(); render();
}
function editLims() {
  formSheet('Лимиты на месяц', `<div class="mu s13">Пустое поле значит без лимита.</div>${cats.exp.map((c, i) => { const s = catSpent(c, limits[c]?.cur || base); return `<label><span class="fl sp"><span style="color:var(--tx)">${esc(c)}</span><span>${s ? 'потрачено ' + short(s, limits[c]?.cur || base) : ''}</span></span><span class="ac"><input name="v${i}" inputmode="decimal" value="${limits[c]?.v || ''}" placeholder="нет"><select name="c${i}" aria-label="Валюта">${curOpt(limits[c]?.cur || base)}</select></span></label>`; }).join('')}`,
    r => { const L = {}; for (const [i, c] of cats.exp.entries()) { const raw = fv(r, 'v' + i).value.trim(); if (!raw || parseAmt(raw) === 0) continue; const v = getAmt(r, 'v' + i); if (!v) return false; L[c] = { v, cur: fv(r, 'c' + i).value }; } limits = L; save(); });
}
function setStart() {
  formSheet('Сколько у вас сейчас', `<div class="mu s13">Впишите настоящий остаток по каждой валюте. Операции не изменятся, пересчитается только стартовая сумма.</div>${CURS.map(c => `<label>${c}<input name="${c}" inputmode="decimal" value="${Math.round(wal(c) * 100) / 100}"></label>`).join('')}`,
    r => { const ns = { ...start }; for (const c of CURS) { const raw = fv(r, c).value.trim(), v = raw === '' ? 0 : (/^[-−–]/.test(raw) ? -1 : 1) * parseAmt(raw); if (!Number.isFinite(v)) return flashEl(fv(r, c)), false; ns[c] = +(start[c] + (v - wal(c))).toFixed(2); } start = ns; save(); toast('Баланс обновлён'); });
}

/* ---------- настройки ---------- */
function settings() {
  const row = (i, l, v, a) => `<button class="set" data-s="${a}">${ic(i, 19)}${l}${v ? `<span class="v">${v}</span>` : ''}</button>`;
  openSheet('Настройки', `<div class="set">${ic('cash', 19)}Итоги показывать в<select id="base" aria-label="Валюта итогов">${curOpt(base)}</select></div>
    ${row('target', 'Откладывать в месяц', goal ? short(goal.v, goal.cur) : 'не задано', 'goal')}${row('bank', 'Остатки на счетах', '', 'start')}${row('tag', 'Категории', cats.exp.length + cats.inc.length, 'cats')}
    ${row('swap', 'Курсы валют', `1 USD = ${rates.EUR.toFixed(3)} EUR, ${rates.CHF.toFixed(3)} CHF`, 'rates')}
    <div class="sec">Данные</div>${row('list', 'Скачать копию', 'JSON', 'exp')}${row('chart', 'Скачать таблицу', 'CSV для Excel', 'csv')}${row('back', 'Восстановить из копии', '', 'imp')}
    ${demoMode ? '' : row('star', 'Посмотреть на демо-данных', '', 'demo')}${remote ? row('user', 'Выйти', '', 'out') : ''}`, r => {
    r.querySelector('#base').onchange = e => { base = e.target.value; save(); render(); settings(); };
    r.onclick = e => { const a = e.target.closest('[data-s]')?.dataset.s; if (!a) return;
      ({ goal: editGoal, start: setStart, cats: editCats, rates: editRates, exp: exp_, csv: expCSV, imp: () => $('#imp').click(), demo: () => { closeSheet(); demo(); }, out: () => { if (queued()) return toast('Сначала дождитесь отправки записей: ' + queued(), { err: 1 }); put_('bd_cache', null); location.href = '/logout'; } })[a](); };
  });
}
function editRates() {
  formSheet('Курсы валют', `<div class="mu s13">${rates.ts ? (rates.man ? 'Введены вручную' : 'Обновлено ' + new Date(rates.ts).toLocaleString('ru', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })) : 'Примерные'}. Все итоги пересчитываются по этому курсу, в том числе за прошлые месяцы.</div><button type="button" class="pill" id="rf_">Загрузить свежие</button><label>EUR за 1 USD<input name="e" inputmode="decimal" value="${rates.EUR}"></label><label>CHF за 1 USD<input name="f" inputmode="decimal" value="${rates.CHF}"></label>`,
    r => { const e = parseAmt(fv(r, 'e').value), f = parseAmt(fv(r, 'f').value); if (!(e > 0)) return flashEl(fv(r, 'e')), false; if (!(f > 0)) return flashEl(fv(r, 'f')), false; if (e !== rates.EUR || f !== rates.CHF) { rates = { USD: 1, EUR: e, CHF: f, ts: Date.now(), man: true }; save(); } },
    r => { r.querySelector('#rf_').onclick = () => fetchRates(true).then(ok => { if (ok && !$('#shOv').hidden) editRates(); }); });
}
/* Категории: имя, значок, цвет, удаление. Переименование меняет и старые записи. */
let pickCat = null;
function editCats() {
  const sect = (k, t) => `<div class="sec">${t}</div>${catList(k).map((c, i) => { const [ico, cl] = cstyle(c), open = pickCat === k + i; return `<div class="ce" data-k="${k}" data-n="${esc(c)}" data-j="${i}"><button type="button" class="ci" style="--c:${ccol(c)}" data-p aria-label="Значок и цвет">${ic(ico, 19)}</button><input value="${esc(c)}" maxlength="40" aria-label="Название категории"><button type="button" class="x" data-del aria-label="Удалить категорию">${ic('trash', 18)}</button>
    ${open ? `<div class="pick">${COL.map((x, j) => `<button type="button" class="dot ${j === cl ? 'on' : ''}" style="--c:${x}" data-col="${j}" aria-label="Цвет ${j + 1}"></button>`).join('')}<hr>${Object.keys(ICONS).slice(0, 30).map(x => `<button type="button" class="${x === ico ? 'on' : ''}" data-ico="${x}" aria-label="Значок">${ic(x, 19)}</button>`).join('')}</div>` : ''}</div>`; }).join('')}<button type="button" class="pill" style="width:100%" data-new="${k}">${ic('plus', 17)}Новая категория</button>`;
  const top = $('#shOv').hidden ? 0 : $('#sh').scrollTop;
  openSheet('Категории', sect('-', 'Расходы') + sect('+', 'Доходы'), r => {
    r.onclick = e => {
      const w = e.target.closest('.ce'), nw = e.target.closest('[data-new]'); if (nw) { const n = prompt('Название новой категории')?.trim().slice(0, 40); if (n) { addCat(nw.dataset.new, n); editCats(); } return; }
      if (!w) return; const { k, n, j } = w.dataset, key = k + j;
      if (e.target.closest('[data-p]')) { pickCat = pickCat === key ? null : key; return editCats(); }
      const c = e.target.closest('[data-col]'), i = e.target.closest('[data-ico]'), s = cstyle(n);
      if (c || i) { cst = { ...cst, [n]: [i ? i.dataset.ico : s[0], c ? +c.dataset.col : s[1]] }; save(); render(); return editCats(); }
      if (e.target.closest('[data-del]')) delCat(k, n);
    };
    r.onchange = e => { const w = e.target.closest('.ce'); if (w) renameCat(w.dataset.k, w.dataset.n, e.target.value.trim()); };
  });
  $('#sh').scrollTop = top; if (document.activeElement?.closest('#sh')) document.activeElement.blur();
}
function addCat(k, n) {
  const L = catList(k); if (L.includes(n)) return;
  const used = cats.exp.map(c => cstyle(c)[1]), free = [0, 1, 2, 3, 4, 5, 6].sort((a, b) => used.filter(x => x === a).length - used.filter(x => x === b).length)[0];
  if (!CDEF[n] && !cst[n]) cst = { ...cst, [n]: [(CKEY.find(([r]) => r.test(ci(n))) || [0, 'tag'])[1], free] };
  cats = { ...cats, [k === '+' ? 'inc' : 'exp']: [...L, n] }; save();
}
const ofKind = (t, k) => !isTr(t) && (t.amount > 0) === (k === '+');
async function renameCat(k, a, b) {
  const f = k === '+' ? 'inc' : 'exp', L = cats[f];
  if (!b || a === b) return editCats(); if (L.includes(b)) { toast('Такая категория уже есть', { err: 1 }); return editCats(); }
  const put = tx.filter(t => t.cat === a && ofKind(t, k)).map(t => ({ ...t, cat: b }));
  cst = { ...cst, [b]: cstyle(a) }; cats = { ...cats, [f]: L.map(c => c === a ? b : c) };
  if (k === '-' && limits[a]) { const { [a]: l, ...rest } = limits; limits = { ...rest, [b]: l }; }
  rec = rec.map(r => r.cat === a && ofKind(r, k) ? { ...r, cat: b } : r); tpl = tpl.map(r => r.cat === a && ofKind(r, k) ? { ...r, cat: b } : r);
  save(); if (put.length) await commit(put); else render(); editCats(); toast('Категория переименована');
}
function delCat(k, n) {
  const f = k === '+' ? 'inc' : 'exp', L = cats[f]; if (L.length < 2) return toast('Нужна хотя бы одна категория', { err: 1 });
  const c = tx.filter(t => t.cat === n && ofKind(t, k)).length;
  if (!confirm(`Удалить категорию «${n}»?${c ? ` Старые записи (${c}) останутся с этим названием.` : ''}`)) return;
  cats = { ...cats, [f]: L.filter(x => x !== n) }; if (k === '-' && limits[n]) { const { [n]: _, ...rest } = limits; limits = rest; }
  pickCat = null; save(); render(); editCats();
}

/* ---------- переходы и нажатия ---------- */
const TITLES = { home: () => cap(new Date().toLocaleString('ru', { month: 'long' })), ops: () => 'Операции', rep: () => 'Отчёты', plan: () => 'Планы' };
function goTab(t) { tab = t; if (t === 'ops') hn = 30; render(); scrollTo(0, 0); }
function render() {
  $('#places').innerHTML = [...new Set(ops().map(t => t.place).filter(Boolean))].map(p => `<option value="${esc(p)}">`).join('');
  $$('#tabs [data-t]').forEach(b => { const on = b.dataset.t === tab; b.classList.toggle('on', on); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); });
  $('#ttl').textContent = TITLES[tab]();
  $('#hbtn').innerHTML = (tab === 'ops' ? `<button class="ib" data-a="opv" title="${opv === 'cal' ? 'Список' : 'Календарь'}" aria-label="${opv === 'cal' ? 'Показать списком' : 'Показать календарём'}">${ic(opv === 'cal' ? 'list' : 'days', 19)}</button><button class="ib ${hs && opv !== 'cal' ? 'on' : ''}" data-a="search" title="Поиск" aria-label="Поиск">${ic('search', 19)}</button>` : '') + `<button class="ib" data-a="set" title="Настройки" aria-label="Настройки">${ic('gear', 19)}</button>`;
  $('#view').innerHTML = tab === 'home' ? home() : tab === 'ops' ? opsView() : tab === 'rep' ? report() : plans();
  if (tab === 'ops') bindHist(); if (tab === 'rep') drawCharts();
}
$('#tabs').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'plus') return openAdd(); goTab(b.dataset.t); };
const ACT = {
  edit: d => edit(+d.id), dup: d => dup(+d.id), del: d => del(+d.id), set: settings, goal: editGoal, start: setStart, allops: () => { hf = { q: '', type: '', cat: '', cur: '' }; opv = 'list'; goTab('ops'); },
  cat: d => { hf = { q: '', type: '-', cat: d.c, cur: '' }; hs = true; opv = 'list'; goTab('ops'); }, type: d => { hf.type = d.c; hn = 30; render(); }, more: () => { hn += 60; fillHist(); }, fclear: () => { hf = { q: '', type: '', cat: '', cur: '' }; render(); },
  opv: () => { opv = opv === 'cal' ? 'list' : 'cal'; put_('bd_opv', opv); render(); }, search: () => { if (opv === 'cal') { opv = 'list'; hs = true; } else { hs = !hs; if (!hs) hf = { ...hf, q: '', cat: '', cur: '' }; } render(); if (hs) $('#hq').focus(); },
  mon: d => { hm = new Date(hm.getFullYear(), hm.getMonth() + +d.c, 1); hd = null; render(); }, day: d => { hd = d.d; render(); },
  rper: d => { rp = { m: d.c, off: 0 }; render(); }, roff: d => { rp.off += +d.c; render(); }, rgo: d => { rp.off = +d.c; render(); scrollTo(0, 0); },
  gadd: d => addToGoal(+d.id), gedit: d => editGoalItem(+d.id), nadd: addNote, rec: d => editRec(+d.id), lims: editLims,
  ndel: d => { const n = notes.find(x => x.id === +d.id); notes = notes.filter(x => x !== n); save(); render(); toast('Убрано: ' + n.text, { act: ['Вернуть', () => { notes = [n, ...notes]; save(); render(); }] }); },
  tdel: d => { const t = tpl.find(x => x.id === +d.id); tpl = tpl.filter(x => x !== t); save(); render(); toast('Шаблон удалён', { act: ['Вернуть', () => { tpl = [...tpl, t]; save(); render(); }] }); }
};
$('#app').addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && ACT[b.dataset.a]) ACT[b.dataset.a](b.dataset); });
/* открыта только одна сдвинутая строка */
addEventListener('pointerdown', e => { const s = e.target.closest?.('.sw'); $$('.sw').forEach(x => { if (x !== s && x.scrollLeft > 0) x.scrollTo({ left: 0, behavior: 'smooth' }); }); });

/* ---------- экспорт / импорт / демо ---------- */
function download(name, data, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function exp_() { download('budget-' + today() + '.json', JSON.stringify({ tx, ...settingsObj(), version: 3 }, null, 1), 'application/json'); }
function expCSV() {
  const q = v => { const s = String(v ?? ''); return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const head = ['Дата', 'Тип', 'Сумма', 'Валюта', 'Описание', 'Категория', 'Комментарий', 'Сумма в ' + base, 'ID'];
  const rows = [...tx].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id).map(t => [t.date, isTr(t) ? 'Перевод' : t.amount < 0 ? 'Расход' : 'Доход', t.amount.toFixed(2), t.cur, t.place, t.cat, t.note, val(t).toFixed(2), t.id].map(q).join(';'));
  download('budget-' + today() + '.csv', '\ufeff' + [head.join(';'), ...rows].join('\r\n'), 'text/csv;charset=utf-8');
}
function validateImport(d) {
  if (!d || !Array.isArray(d.tx)) throw new Error('В файле нет списка операций (tx)');
  const seen = new Set(), good = [], bad = [];
  d.tx.forEach((t, i) => {
    if (!t || typeof t !== 'object') return bad.push(i + 1);
    let amount = typeof t.amount === 'number' ? t.amount : (String(t.amount ?? '').trim()[0] === '-' ? -1 : 1) * parseAmt(t.amount);
    let id = Math.trunc(+t.id); if (!Number.isFinite(id) || id <= 0 || seen.has(id)) id = uid();
    if (!okDate(t.date) || !Number.isFinite(amount)) return bad.push(i + 1);
    seen.add(id);
    const o = { id, date: t.date, amount: +amount.toFixed(2), place: String(t.place ?? '').slice(0, 200), cat: String(t.cat ?? 'Другое').slice(0, 60) || 'Другое', cur: CURS.includes(t.cur) ? t.cur : 'USD' };
    if (t.note) o.note = String(t.note).slice(0, 500);
    if (t.type === 'tr' && Number.isFinite(+t.link)) { o.type = 'tr'; o.link = Math.trunc(+t.link); }
    good.push(o);
  });
  const arr = (v, f) => Array.isArray(v) ? v.filter(f) : [];
  const st = {
    start: normStart(d.start ?? 0),
    cats: d.cats && Array.isArray(d.cats.exp) && Array.isArray(d.cats.inc) ? { exp: d.cats.exp.map(String), inc: d.cats.inc.map(String) } : cats,
    rates: d.rates && CURS.every(c => d.rates[c] > 0) ? d.rates : rates,
    base: CURS.includes(d.base) ? d.base : base,
    notes: arr(d.notes, n => n && n.text), limits: d.limits && typeof d.limits === 'object' ? d.limits : {},
    goal: d.goal && d.goal.v > 0 && CURS.includes(d.goal.cur) ? { v: +d.goal.v, cur: d.goal.cur } : null,
    cst: d.cst && typeof d.cst === 'object' && !Array.isArray(d.cst) ? Object.fromEntries(Object.entries(d.cst).filter(([, s]) => Array.isArray(s) && ICONS[s[0]] && COL[s[1]])) : cst,
    goals: arr(d.goals, g => g && g.id && g.name && g.target > 0 && g.saved >= 0 && CURS.includes(g.cur)),
    rec: arr(d.rec, r => r && r.id && r.day >= 1 && r.day <= 31 && Number.isFinite(+r.amount)), tpl: arr(d.tpl, t => t && t.id && Number.isFinite(+t.amount))
  };
  return { good, bad, st };
}
$('#imp').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  let v;
  try { v = validateImport(JSON.parse(await f.text())); } catch (err) { return toast('Не удалось прочитать файл: ' + (err.message || 'неверный JSON'), { err: 1 }); }
  closeSheet();
  if (!v.good.length && !confirm('В файле нет корректных операций. Всё равно заменить данные (останутся пустыми)?')) return;
  if (!confirm(`Заменить текущие данные импортированными?\nОпераций: ${v.good.length}${v.bad.length ? `\nПропущено с ошибками (строки ${v.bad.slice(0, 10).join(', ')}${v.bad.length > 10 ? '…' : ''}): ${v.bad.length}` : ''}`)) return;
  const snap = { tx, ...settingsObj() };
  tx = v.good; ({ start, cats, rates, base, notes, limits, rec, tpl, goal, goals, cst } = { ...settingsObj(), ...v.st }); rev++;
  render();
  if (demoMode) return;
  if (remote) {
    try { await api('import', 'POST', { tx, settings: settingsObj() }); synced = copy(settingsObj()); outbox = { put: {}, del: {} }; saveOutbox(); cacheState(); showStatus(); }
    catch (err) { ({ tx, start, cats, rates, base, notes, limits, rec, tpl, goal, goals, cst } = snap); rev++; render(); return toast(errMsg(err) + ' Импорт отменён.', { err: 1 }); }
  } else saveLocal();
  toast(`Импортировано операций: ${v.good.length}${v.bad.length ? ', пропущено: ' + v.bad.length : ''}`);
};
function demo() {
  if (demoMode) return;
  if (!confirm('Показать демо-данные? Ваши данные не изменятся: демо работает только на экране, ничего не сохраняется. Выход — кнопка «Выйти из демо» или обновление страницы.')) return;
  demoMode = true; rev++; $('#dm').hidden = false; $('#bn').hidden = true; $('#lost').hidden = true;
  const P = [['Магазин', 'Еда', 8, 30], ['Магазин', 'Еда', 8, 30], ['Кафе', 'Еда', 4, 14], ['Такси', 'Транспорт', 5, 10], ['Одежда', 'Покупки', 20, 60], ['Кино', 'Развлечения', 10, 15], ['Аптека', 'Здоровье', 6, 20]];
  tx = []; start = { USD: 1500, EUR: 1100, CHF: 700 }; let id = 1;
  for (let i = 175; i >= 0; i--) {
    const d = new Date(Date.now() - i * 864e5), ds = isoOf(d);
    if (d.getDate() === 1) tx.push({ id: id++, date: ds, amount: 2400, place: 'Зарплата', cat: 'Зарплата', cur: 'USD' });
    if (d.getDate() === 5) tx.push({ id: id++, date: ds, amount: -650, place: 'Аренда', cat: 'Жильё', cur: 'USD' }); if (d.getDate() === 28) tx.push({ id: id++, date: ds, amount: -12.9, place: 'Spotify', cat: 'Подписки', cur: 'CHF' });
    if (d.getDate() === 10) { tx.push({ id: id, date: ds, amount: -300, place: 'USD → CHF', cat: TR_CAT, cur: 'USD', type: 'tr', link: id + 1 }, { id: id + 1, date: ds, amount: +conv(300, 'USD', 'CHF').toFixed(2), place: 'USD → CHF', cat: TR_CAT, cur: 'CHF', type: 'tr', link: id }); id += 2; }
    for (let j = 0; j < 1 + Math.floor(Math.random() * 3); j++) { const p = P[Math.floor(Math.random() * P.length)]; tx.push({ id: id++, date: ds, amount: -+(p[2] + Math.random() * p[3]).toFixed(2), place: p[0], cat: p[1], cur: ['USD', 'USD', 'EUR', 'CHF'][Math.floor(Math.random() * 4)] }); }
  }
  limits = { 'Еда': { v: 500, cur: base }, 'Транспорт': { v: 150, cur: base }, 'Покупки': { v: 200, cur: base } };
  tpl = [{ id: 11, amount: -4.5, cur: 'CHF', place: 'Кафе', cat: 'Еда' }, { id: 12, amount: -3.6, cur: 'CHF', place: 'Такси', cat: 'Транспорт' }];
  rec = [{ id: 21, day: 28, amount: -12.9, cur: 'CHF', place: 'Spotify', cat: 'Подписки', on: true, last: prevYm(today().slice(0, 7)) }];
  goal = { v: 400, cur: base }; goals = [{ id: 31, name: 'Отпуск', target: 3000, cur: base, saved: 1320 }]; notes = [{ id: 41, text: 'Саша', amount: 50, cur: base, due: dayAdd(today(), 5) }]; cst = {};
  goTab('home');
}

/* ---------- запуск ---------- */
const co = CURS.map(c => `<option>${c}</option>`).join('');
$('#cur').innerHTML = co; $('#cur2').innerHTML = co;
$$('#tabs [data-i]').forEach(b => b.insertAdjacentHTML('afterbegin', ic(b.dataset.i, b.id === 'plus' ? 26 : 21, b.id === 'plus' ? 2.4 : 1.8)));
const softRender = () => { const a = document.activeElement; if (!(a && a.value && $('#view').contains(a))) render(); }; // не стираем то, что человек сейчас вводит
function showStatus() {
  const n = queued(), off = remote && (!synced || n > 0);
  $('#bn').hidden = demoMode || (remote && !off);
  if (!remote) $('#bn').textContent = 'Локальный режим: сервер не подключён, данные хранятся только в этом браузере. Копию можно скачать в настройках.';
  else if (off) $('#bn').textContent = (synced ? '' : 'Нет связи с сервером. ') + (n ? `Ждут отправки: ${n}. Они сохранены на этом устройстве и уйдут сами, когда появится связь.` : 'Показаны последние сохранённые данные. Новые записи не потеряются.');
}
/* Загрузить свежие данные. Возвращает 'ok' | 'local' (сервера нет) | 'auth' | 'down' */
async function pull() {
  let r; const v = rev;
  try { r = await fetch('/api/state', { cache: 'no-store' }); } catch { return ld('bd_remote', 0) ? 'down' : 'local'; }
  if (r.status === 401) return 'auth';
  if (r.status >= 500) return 'down';
  if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) return ld('bd_remote', 0) ? 'down' : 'local';
  let d; try { d = await r.json(); } catch { return 'down'; }
  remote = true; put_('bd_remote', 1); lastSync = Date.now();
  if (v !== rev && synced) return 'ok'; // за время загрузки что-то записали: старый ответ не применяем
  const was = JSON.stringify([tx, settingsObj()]), mine = copy(settingsObj()), first = !synced;
  tx = withOutbox(d.tx.map(normTx));
  if (d.settings) {
    const s = { ...Object.fromEntries(Object.keys(mine).map(k => [k, null])), ...d.settings };
    applySettings(first ? s : Object.fromEntries(Object.keys(mine).map(k => [k, merge3(synced[k], mine[k], s[k])])));
    synced = { ...(first ? copy(settingsObj()) : synced), ...copy(d.settings) };
  } else { synced = {}; saveSettings(); }
  cacheState();
  if (!first && was !== JSON.stringify([tx, settingsObj()])) softRender();
  return 'ok';
}
/* Обмен с сервером: при возврате в приложение, появлении связи и раз в минуту, если что-то не отправлено */
let syncing = false;
async function sync(force) {
  if (demoMode || !remote || syncing || document.hidden || (!force && synced && !queued() && Date.now() - lastSync < 15e3)) return;
  syncing = true;
  try {
    const was = synced;
    if (queued()) await flush();
    const res = await pull();
    if (res === 'auth') askLogin();
    if (res === 'ok' && !was) { render(); offerLost(); }
    if (res === 'ok') await runRecurring();
  } catch (e) { if (e.message === 'auth') askLogin(); }
  finally { syncing = false; showStatus(); }
}
function askLogin() {
  if (Date.now() - (+sessionStorage.bd_login || 0) > 6e4 && !editIds && $('#addOv').hidden && $('#shOv').hidden) { sessionStorage.bd_login = Date.now(); location.reload(); }
  else toast('Сессия истекла. Войдите заново.', { err: 1, act: ['Войти', () => location.reload()] });
}
/* Наступил новый день, а приложение оставалось открытым */
let day = today();
function checkDay() {
  const now = today(); if (now === day) return;
  if ($('#dt').value === day && !editIds) $('#dt').value = now;
  if (ymOf(hm) === day.slice(0, 7)) hm = new Date();
  day = now; markDate(); softRender();
  if (remote) sync(true); else runRecurring();
}
const wake = () => { checkDay(); sync(); };
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
addEventListener('focus', wake); addEventListener('pageshow', e => { if (e.persisted) wake(); });
addEventListener('online', () => sync(true));
setInterval(() => { checkDay(); if (remote && (!synced || queued())) sync(true); }, 6e4);

/* Записи, которые прежняя версия сохранила только в браузере, когда сервер не отвечал */
function offerLost() {
  const lost = ld('bd_tx', []).map(normTx).filter(t => okDate(t.date) && Number.isFinite(t.amount) && !byId(t.id));
  if (!lost.length) return put_('bd_tx', null);
  $('#lost').hidden = false;
  $('#lostT').textContent = `На этом устройстве нашлись записи, которых нет на сервере: ${lost.length}. ${lost.slice(-3).map(t => `${t.place || t.cat} ${money(t.amount, 1, t.cur)}`).join(', ')}${lost.length > 3 ? '…' : ''}`;
  $('#lostY').onclick = async () => { $('#lost').hidden = true; if (await commit(lost)) { put_('bd_tx', null); toast('Возвращено записей: ' + lost.length); } };
  $('#lostN').onclick = () => { if (confirm(`Удалить эти записи с устройства (${lost.length})? Вернуть их будет нельзя.`)) { $('#lost').hidden = true; put_('bd_tx', null); } };
}
async function init() {
  const res = await pull();
  if (res === 'auth') { remote = true; askLogin(); }
  if (res === 'local') tx = ld('bd_tx', []).map(normTx);
  if (res === 'down' || res === 'auth') { // сервер есть, но не отвечает: показываем последнюю копию
    remote = true; const c = ld('bd_cache', null);
    tx = withOutbox((c?.tx || []).map(normTx)); if (c?.settings) applySettings(c.settings);
  }
  ready = true; readyR(); if ($('#addOv').hidden) resetForm(); render(); showStatus();
  if (res === 'ok') { offerLost(); if (queued()) sync(true); }
  if (res === 'ok' || res === 'local') { runRecurring(); if (!rates.man && (!rates.ts || Date.now() - rates.ts > 432e5)) fetchRates(false); }
}
init();
