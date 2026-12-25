'use strict';
{
// Ochrona przed osadzeniem aplikacji na cudzej stronie
if (top !== self) { document.body.textContent = 'Otwórz aplikację bezpośrednio.'; throw new Error('ramka'); }
const $ = id => document.getElementById(id);
const KEY = 'oplaty-v1', META = 'oplaty-meta-v1', GONE = 'oplaty-gone-v1';
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

// ---------- Kontrola danych ----------
// Każda opłata z pamięci, kopii zapasowej i GitHuba musi przejść ten test. Nic innego nie trafia na ekran.
const FREQ = { once:'jednorazowo', w1:'co tydzień', w2:'co 2 tygodnie', w4:'co 4 tygodnie', m1:'co miesiąc', m2:'co 2 miesiące', m3:'co kwartał', m6:'co pół roku', m12:'co rok' };
const isId = x => typeof x === 'string' && /^[a-z0-9]{1,40}$/.test(x) && !(x in {});
const isText = (x, max) => typeof x === 'string' && x.length <= max;
const isNum = x => typeof x === 'number' && x > 0 && x <= 1e8;
const isDate = x => {
  if (typeof x !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(x)) return false;
  const [y, m, d] = x.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};
const isIcon = i => i == null || (typeof i === 'object' && (i.t === 'l'
  || (i.t === 'b' && typeof i.k === 'string' && i.k.length < 40) || (i.t === 'g' && typeof i.k === 'string' && i.k.length < 40)
  || (i.t === 'i' && isText(i.d, 60000) && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(i.d))));
const isMap = (o, k, v) => o == null || (typeof o === 'object' && !Array.isArray(o) && Object.entries(o).length <= 5000 && Object.entries(o).every(([a, b]) => k(a) && v(b)));
const isTime = x => typeof x === 'number' && x >= 0 && x < 1e14;
const valid = p => !!p && typeof p === 'object' && isId(p.id) && isText(p.name, 60) && isNum(p.amount) && ['PLN', 'EUR', 'USD', 'GBP'].includes(p.cur)
  && typeof p.freq === 'string' && Object.hasOwn(FREQ, p.freq) && isDate(p.start) && (!p.end || isDate(p.end)) && (p.note == null || isText(p.note, 200)) && isIcon(p.icon)
  && (p.steps == null || (Array.isArray(p.steps) && p.steps.length <= 500 && p.steps.every(s => s && isDate(s.from) && isNum(s.amount)))) && isMap(p.over, isDate, isNum) && (p.u == null || isTime(p.u));
const validAll = d => !!d && Array.isArray(d.items) && d.items.length <= 2000 && d.items.every(valid) && new Set(d.items.map(p => p.id)).size === d.items.length && isMap(d.gone, isId, isTime);

// ---------- Zapis w telefonie ----------
let items = [], broken = false;
const load = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
{
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch {}
  const v = load(KEY);
  if (Array.isArray(v) && validAll({ items: v })) items = v; else if (raw) broken = true;
}
let meta = load(META) || {}, gone = load(GONE) || {};
if (!isMap(gone, isId, isTime)) gone = {};
function persist(nextItems, nextGone) {
  try { localStorage.setItem(KEY, JSON.stringify(nextItems)); localStorage.setItem(GONE, JSON.stringify(nextGone)); }
  catch { return false; }
  items = nextItems; gone = nextGone; broken = false;
  return true;
}
// Każda zmiana dostaje znacznik czasu, a usunięcie ślad. Dzięki temu telefon i komputer wiedzą, co jest nowsze.
function store(next) {
  const old = new Map(items.map(p => [p.id, p])), g = { ...gone }, now = Date.now(), ids = new Set(next.map(p => p.id));
  const body = p => JSON.stringify({ ...p, u: 0 });
  next = next.map(p => {
    const o = old.get(p.id);
    if (o && body(o) === body(p)) return o;
    const u = Math.max(now, (o?.u || 0) + 1, (g[p.id] || 0) + 1); delete g[p.id];
    return { ...p, u };
  });
  for (const p of items) if (!ids.has(p.id)) g[p.id] = Math.max(now, (p.u || 0) + 1);
  if (!persist(next, g)) return false;
  meta.dirty = true; saveMeta();
  navigator.storage?.persist?.().catch(() => {});
  Sync.soon();
  return true;
}
const saveMeta = () => { try { localStorage.setItem(META, JSON.stringify(meta)); } catch {} };

// ---------- Daty (zawsze lokalne, tekst RRRR-MM-DD) ----------
const pad = n => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parts = s => { const [y, m, d] = s.split('-').map(Number); return [y, m - 1, d]; };
const todayIso = () => { const t = new Date(); return iso(t.getFullYear(), t.getMonth(), t.getDate()); };
const dim = (y, m) => new Date(y, m + 1, 0).getDate();
const dayNo = s => { const [y, m, d] = parts(s); return Math.round(Date.UTC(y, m, d) / 864e5); };
const fromNo = n => new Date(n * 864e5).toISOString().slice(0, 10); // liczone w UTC z obu stron
const long = s => { const [y, m, d] = parts(s); return new Date(y, m, d).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' }); };
const MON = ['styczeń','luty','marzec','kwiecień','maj','czerwiec','lipiec','sierpień','wrzesień','październik','listopad','grudzień'];
const LOC = ['styczniu','lutym','marcu','kwietniu','maju','czerwcu','lipcu','sierpniu','wrześniu','październiku','listopadzie','grudniu'];
const day = s => { const [y, m, d] = parts(s); return new Date(y, m, d).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', weekday: 'long' }); };

// Terminy opłaty w danym miesiącu. 31. dzień w krótszym miesiącu wypada ostatniego dnia.
function dates(p, y, m) {
  const [sy, sm, sd] = parts(p.start), out = [], n = +p.freq.slice(1);
  if (p.freq === 'once') { if (sy === y && sm === m) out.push(p.start); }
  else if (p.freq[0] === 'm') {
    const diff = (y - sy) * 12 + m - sm;
    if (diff >= 0 && diff % n === 0) out.push(iso(y, m, Math.min(sd, dim(y, m))));
  } else {
    const step = 7 * n, s = dayNo(p.start), a = dayNo(iso(y, m, 1)), b = dayNo(iso(y, m, dim(y, m)));
    for (let k = a <= s ? s : s + Math.ceil((a - s) / step) * step; k <= b; k += step) out.push(fromNo(k));
  }
  return out.filter(d => !p.end || d <= p.end);
}
function amountAt(p, d) {
  if (p.over && d in p.over) return p.over[d];
  let a = p.amount;
  for (const s of p.steps || []) if (s.from <= d) a = s.amount;
  return a;
}
function nextDate(p, from) {
  let [y, m] = parts(from);
  if (p.start > from) [y, m] = parts(p.start);
  for (let i = 0; i < 13; i++) {
    const d = dates(p, y, m).find(x => x >= from);
    if (d) return d;
    if (++m > 11) { m = 0; y++; }
  }
  return null;
}
const inMonth = (y, m) => items.flatMap(p => dates(p, y, m).map(d => ({ p, d, a: amountAt(p, d) })))
  .sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : a.p.name.localeCompare(b.p.name, 'pl'));

// ---------- Kwoty ----------
const money = (a, c) => a.toLocaleString('pl-PL', { style: 'currency', currency: c, currencyDisplay: 'narrowSymbol', useGrouping: 'always' });
function sumText(rows) { // rows: [kwota, waluta]; walut nie przeliczamy
  const t = {};
  for (const [a, c] of rows) t[c] = (t[c] || 0) + Math.round(a * 100);
  const k = Object.keys(t).sort((a, b) => (b === 'PLN') - (a === 'PLN'));
  return k.length ? k.map(c => money(t[c] / 100, c)).join(' + ') : money(0, 'PLN');
}
function parseAmount(s) {
  s = s.replace(/[\s\u00a0]|zł/g, '');
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  return /^\d+(\.\d{1,2})?$/.test(s) ? +s : NaN;
}

// ---------- Ikony ----------
const HUES = ['#7c3aed','#0f766e','#b4235a','#1d4ed8','#a14a06','#4d6b0a','#9333a8','#0b6a8f'];
const lum = h => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); return (r * 299 + g * 587 + b * 114) / 1000; };
function look(icon, name) {
  let c, k, body, cls = 'ic';
  if (icon?.t === 'b' && Object.hasOwn(BRANDS, icon.k)) {
    const b = BRANDS[icon.k]; c = b[1]; k = lum(c) > 165 ? '#111' : '#fff'; cls += ' b';
    body = `<svg viewBox="0 0 24 24"><path d="${b[2]}"/></svg>`;
  } else if (icon?.t === 'g' && Object.hasOwn(GLYPHS, icon.k)) {
    c = HUES[Object.keys(GLYPHS).indexOf(icon.k) % HUES.length]; k = '#fff';
    body = `<svg viewBox="0 0 24 24">${GLYPHS[icon.k][1]}</svg>`;
  } else if (icon?.t === 'i' && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(icon.d)) {
    c = '#8b7fa0'; k = '#111'; body = `<img alt="" src="${icon.d}">`;
  } else {
    const n = (name || '?').trim() || '?'; let h = 0;
    for (const ch of n) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    c = HUES[h % HUES.length]; k = '#fff'; body = esc([...n][0].toUpperCase());
  }
  return { c, k, body, cls };
}
const iconHtml = (icon, name, size) => { const { c, k, body, cls } = look(icon, name); return `<span class="${cls}" style="--s:${size}px;--c:${c};--k:${k}">${body}</span>`; };
const plain = s => s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const WORDS = { dom:'czynsz mieszkanie najem wynajem wspolnota', prad:'prad energia tauron pge enea energa', gaz:'gaz pgnig', woda:'woda wodociagi scieki', net:'internet swiatlowod inea netia', tel:'telefon play plus mobile abonament', tv:'telewizja canal polsat disney prime skyshowtime', silka:'silownia multisport medicover fitness karnet', auto:'auto samochod leasing parking', paliwo:'paliwo orlen', bilet:'bilet mpk ztm pkp transport', ubezp:'ubezpieczenie oc ac pzu warta polisa', kredyt:'kredyt rata raty pozyczka hipoteka', karta:'karta bank', oszcz:'oszczednosci inwestycje xtb ike ikze', zdrowie:'zdrowie lekarz luxmed dentysta', nauka:'studia szkola kurs czesne', gry:'xbox nintendo gry', chmura:'chmura onedrive', domena:'domena hosting', zakupy:'zakupy', jedzenie:'jedzenie obiady catering dieta', prezent:'prezent', zwierze:'pies kot weterynarz' };
const ALIAS = { hbo:'hbomax', max:'hbomax', 'apple music':'applemusic', 'youtube music':'youtubemusic', 'google one':'google', 'epic games':'epicgames', psn:'playstation' };
function guess(name) {
  const n = plain(name); if (n.length < 2) return null;
  const has = w => ` ${n} `.includes(` ${w} `);
  for (const a in ALIAS) if (has(a)) return { t: 'b', k: ALIAS[a] };
  const hit = Object.keys(BRANDS).filter(k => k !== 'x' && (has(plain(BRANDS[k][0])) || has(k))).sort((a, b) => b.length - a.length)[0];
  if (hit) return { t: 'b', k: hit };
  for (const g in WORDS) if (WORDS[g].split(' ').some(has)) return { t: 'g', k: g };
  return null;
}

// ---------- Widok ----------
let [Y, M] = parts(todayIso()), shownToday = todayIso();
const wide = matchMedia('(min-width:900px)');
const plural = n => n === 1 ? 'opłata' : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? 'opłaty' : 'opłat';
function render() {
  const now = todayIso(), rows = inMonth(Y, M), cur = now.startsWith(`${Y}-${pad(M + 1)}`);
  shownToday = now;
  $('title').innerHTML = `${MON[M]} <span>${Y}</span>`;
  $('today').hidden = cur;
  const all = sumText(rows.map(r => [r.a, r.p.cur])), left = rows.filter(r => r.d >= now);
  $('total').textContent = cur && rows.length ? sumText(left.map(r => [r.a, r.p.cur])) : all;
  $('totalSub').textContent = !rows.length ? `razem w ${LOC[M]}` : cur ? `zostało do zapłaty z ${all} w ${LOC[M]}` : `razem w ${LOC[M]}, ${rows.length} ${plural(rows.length)}`;
  // Pasek: udział każdej opłaty w miesiącu, w kolorze jej ikony. Walut nie mieszamy.
  const curs = [...new Set(rows.map(r => r.p.cur))], main = curs.includes('PLN') ? 'PLN' : curs[0], seg = rows.filter(r => r.p.cur === main);
  $('bar').innerHTML = seg.length > 1 ? seg.map(r => `<span class="${r.d < now ? 'past' : ''}" title="${esc(`${r.p.name}: ${money(r.a, main)}`)}" style="--f:${r.a};--c:${look(r.p.icon, r.p.name).c}"></span>`).join('') : '';
  $('barNote').textContent = seg.length > 1 && curs.length > 1 ? `Pasek pokazuje tylko opłaty w ${{ PLN: 'złotych', EUR: 'euro', USD: 'dolarach', GBP: 'funtach' }[main]}.` : '';

  const lead = (new Date(Y, M, 1).getDay() + 6) % 7;
  let h = '<span class="day out"></span>'.repeat(lead);
  for (let d = 1; d <= dim(Y, M); d++) {
    const s = iso(Y, M, d), r = rows.filter(x => x.d === s), n = r.length, max = wide.matches ? 6 : 4;
    const size = n < 2 ? 36 : 20, show = n > max ? max - 1 : n;
    const label = `${long(s)}, ` + (n ? r.map(x => `${x.p.name} ${money(x.a, x.p.cur)}`).join(', ') : 'brak opłat, dodaj');
    const top = n && look(...(({ p }) => [p.icon, p.name])(r.reduce((a, b) => b.a > a.a ? b : a)));
    h += `<button class="day${n ? ' has' : ''}${n && n < 3 ? ' few' : ''}${s === now ? ' now' : ''}${s < now ? ' past' : ''}" ${n ? `style="--c:${top.c}"` : ''} data-d="${s}" aria-label="${esc(label)}"><span class="n">${d}</span>` +
      (n ? `<span class="ics">${r.slice(0, show).map(x => `<span class="pi">${iconHtml(x.p.icon, x.p.name, size)}<span class="pn">${esc(x.p.name)}</span></span>`).join('')}${n > show ? `<span class="more">+${n - show}</span>` : ''}</span>` : '') + '</button>';
  }
  $('grid').innerHTML = h;

  if (!items.length) {
    const q = ['Netflix', 'Spotify', 'YouTube', 'Claude', 'iCloud', 'Czynsz', 'Prąd', 'Internet', 'Telefon', 'Siłownia'];
    $('list').innerHTML = `<div class="empty"><h2>${broken ? 'Nie udało się odczytać zapisanych opłat' : 'Dodaj pierwszą opłatę'}</h2><p>${broken ? 'Wczytaj ostatnią kopię zapasową w Ustawieniach. Dodanie nowej opłaty zastąpi uszkodzone dane.' : 'Dotknij dnia w kalendarzu albo wybierz coś z listy i wpisz kwotę.'}</p><div class="quick">${q.map(n => `<button data-q="${n}">${iconHtml(guess(n), n, 30)}${n}</button>`).join('')}</div></div>`;
  } else {
    $('list').innerHTML = `<h2>Opłaty w ${LOC[M]}</h2>` + (rows.length ? rows.map(r => rowHtml(r, now)).join('') : '<p class="note">W tym miesiącu nic nie płacisz.</p>');
  }
  const act = items.filter(p => p.freq !== 'once').map(p => [p, nextDate(p, now)]).filter(x => x[1]);
  const per = f => act.map(([p, d]) => { const n = +p.freq.slice(1); return [amountAt(p, d) * (p.freq[0] === 'm' ? 12 / n : 365.25 / 7 / n) * f, p.cur]; });
  $('avg').innerHTML = act.length ? `Stałe opłaty kosztują Cię średnio <b>${esc(sumText(per(1 / 12)))}</b> miesięcznie, czyli około <b>${esc(sumText(per(1)))}</b> rocznie.` : '';
}
function renderSettings() {
  const on = Sync.on(), st = Sync.state();
  $('dot').hidden = !on; $('dot').className = st.err ? 'bad' : '';
  $('syncOn').hidden = !on; $('syncSetup').hidden = on;
  if (on) $('syncInfo').textContent = `${Sync.where()}. ` + (st.err || (st.busy ? 'Trwa synchronizacja...' : st.at ? `Ostatnio o ${new Date(st.at).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}.` : 'Czeka na połączenie.'));
  $('syncNow').disabled = st.busy;
  $('backupInfo').textContent = (on ? 'Plik na wypadek utraty konta GitHub. ' : 'Opłaty są zapisane tylko w tym urządzeniu. ') + (meta.at ? `Ostatnia kopia: ${long(meta.at)}${meta.dirty ? ', od tego czasu były zmiany.' : '.'}` : 'Nie masz jeszcze żadnej kopii.');
  $('export').disabled = !items.length;
}
const rowHtml = (r, now) => `<button class="item${r.d < now ? ' past' : ''}" data-id="${esc(r.p.id)}" data-d="${r.d}">${iconHtml(r.p.icon, r.p.name, 40)}<span class="t">${esc(r.p.name)}<small>${day(r.d)}</small></span><b>${esc(money(r.a, r.p.cur))}</b></button>`;
function go(n) { M += n; if (M < 0) { M = 11; Y--; } if (M > 11) { M = 0; Y++; } render(); }

// ---------- Szczegóły ----------
const X = '<button type="button" class="round x" aria-label="Zamknij"><svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg></button>';
const open = d => { if (!d.open) d.showModal(); d.scrollTop = 0; };
function showDay(d) {
  const r = inMonth(...parts(d)).filter(x => x.d === d);
  if (!r.length) return openForm(null, d);
  if (r.length === 1) return showItem(r[0].p.id, d);
  $('sheetBody').innerHTML = `<div class="top"><h2 id="sheetTitle">${long(d)}</h2>${X}</div><div class="big">${esc(sumText(r.map(x => [x.a, x.p.cur])))}</div><div>${r.map(x => rowHtml(x, '')).join('')}</div><button class="soft" data-new="${d}">Dodaj opłatę tego dnia</button>`;
  open($('sheet'));
}
function showItem(id, d) {
  const p = items.find(x => x.id === id); if (!p) return;
  const nx = nextDate(p, todayIso()), rec = p.freq !== 'once';
  const info = [['Termin', long(d)], ['Powtarzanie', FREQ[p.freq]]];
  if (rec && nx && nx !== d) info.push(['Najbliższa płatność', long(nx)]);
  if (p.end) info.push(['Ostatni dzień', long(p.end)]);
  if (p.note) info.push(['Notatka', p.note]);
  $('sheetBody').innerHTML = `<div class="top">${iconHtml(p.icon, p.name, 52)}<h2 id="sheetTitle">${esc(p.name)}</h2>${X}</div><div class="big">${esc(money(amountAt(p, d), p.cur))}</div><dl>${info.map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl>
  <div class="acts"><button class="main" data-edit="${esc(id)}" data-d="${d}">Edytuj</button><button class="soft" data-new="${d}">Dodaj inną opłatę tego dnia</button><button class="del" data-del="${esc(id)}" data-d="${d}">Usuń</button></div>`;
  open($('sheet'));
}
function askDelete(id, d) {
  const p = items.find(x => x.id === id); if (!p) return;
  const later = p.freq !== 'once' && d > p.start;
  $('sheetBody').innerHTML = `<div class="top"><h2 id="sheetTitle">Usunąć ${esc(p.name)}?</h2>${X}</div><div class="acts">${later ? `<button class="main" data-stop="${esc(id)}" data-d="${d}">Zakończ od ${long(d)}, historia zostaje</button>` : ''}<button class="del" data-kill="${esc(id)}">Usuń ze wszystkich miesięcy</button></div>`;
}
const change = (id, fn) => store(items.map(p => p.id === id ? fn(structuredClone(p)) : p));

// ---------- Formularz ----------
let ed = null; // {id, d, icon, manual, was}
function openForm(id, d, name = '') {
  const p = id && items.find(x => x.id === id);
  $('sheet').close();
  ed = { id: p ? id : null, d, icon: p ? p.icon : guess(name), manual: !!p, was: p ? amountAt(p, d) : null };
  $('formTitle').textContent = p ? 'Edytuj opłatę' : 'Nowa opłata';
  $('name').value = p ? p.name : name;
  $('amount').value = p ? ed.was.toFixed(2).replace('.', ',') : '';
  $('cur').value = p ? p.cur : 'PLN';
  $('freq').value = p ? p.freq : 'm1';
  $('start').value = p ? p.start : d;
  $('end').value = p?.end || '';
  $('note').value = p?.note || '';
  $('scope').value = 'fwd'; $('err').textContent = ''; $('iconSearch').value = '';
  $('picker').hidden = true; $('iconBtn').setAttribute('aria-expanded', false);
  sync(); open($('form'));
  if (!p) (name ? $('amount') : $('name')).focus();
}
function sync() {
  const once = $('freq').value === 'once';
  $('iconBtn').innerHTML = iconHtml(ed.icon, $('name').value, 48);
  $('endBox').hidden = once;
  $('startLabel').textContent = once ? 'Data płatności' : 'Pierwsza płatność';
  const p = ed.id && items.find(x => x.id === ed.id), a = parseAmount($('amount').value);
  $('scopeBox').hidden = !p || once || p.freq === 'once' || a === ed.was || isNaN(a);
}
function drawIcons() {
  const q = plain($('iconSearch').value);
  const all = [...Object.keys(BRANDS).map(k => ['b', k, BRANDS[k][0], '']), ...Object.keys(GLYPHS).map(k => ['g', k, GLYPHS[k][0], WORDS[k] || ''])];
  const hit = all.filter(([, k, n, w]) => !q || `${k} ${plain(n)} ${w}`.includes(q));
  $('icons').innerHTML = hit.map(([t, k, n]) => `<button type="button" data-t="${t}" data-k="${k}" aria-label="${esc(n)}" title="${esc(n)}">${iconHtml({ t, k }, n, 44)}</button>`).join('') || '<p>Nie ma takiej ikony. Wgraj własny obrazek, np. zrzut ekranu logo.</p>';
}
function save(e) {
  e.preventDefault();
  const v = id => $(id).value.trim(), a = parseAmount(v('amount')), freq = v('freq'), fail = (m, id) => { $('err').textContent = m; $(id).focus(); };
  if (!v('name')) return fail('Wpisz nazwę opłaty.', 'name');
  if (!(a > 0)) return fail('Wpisz kwotę większą od zera, np. 49,99.', 'amount');
  if (!v('start')) return fail('Wybierz datę płatności.', 'start');
  const end = freq === 'once' ? '' : v('end');
  if (end && end < v('start')) return fail('Koniec wypada przed pierwszą płatnością.', 'end');
  if (!isDate(v('start')) || (end && !isDate(end))) return fail('Data musi być z lat 2000-2099.', 'start');
  if (!isNum(a)) return fail('Ta kwota jest za duża.', 'amount');
  const base = { name: v('name'), cur: v('cur'), freq, start: v('start'), end, note: v('note'), icon: ed.icon };
  let ok;
  if (!ed.id) ok = store([...items, { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), ...base, amount: a }]);
  else ok = change(ed.id, p => {
    const scope = $('scopeBox').hidden ? (a === ed.was ? 'keep' : 'all') : v('scope');
    Object.assign(p, base);
    if (scope === 'all' || freq === 'once') { p.amount = a; p.steps = []; p.over = {}; }
    else if (scope === 'one') p.over = { ...p.over, [ed.d]: a };
    else if (scope === 'fwd') {
      p.steps = [...(p.steps || []).filter(s => s.from < ed.d), { from: ed.d, amount: a }];
      p.over = Object.fromEntries(Object.entries(p.over || {}).filter(([d]) => d < ed.d));
    }
    return p;
  });
  if (!ok) return fail('Nie udało się zapisać w pamięci urządzenia. Sprawdź, czy przeglądarka nie działa w trybie prywatnym.', 'name');
  if (!ed.id) [Y, M] = parts(base.start);
  $('form').close(); render(); toast('Zapisano');
}
let tt; function toast(m) { $('toast').textContent = m; clearTimeout(tt); tt = setTimeout(() => $('toast').textContent = '', 3000); }

// ---------- Kopia zapasowa ----------
async function exportData() {
  const now = todayIso(), f = new File([JSON.stringify({ app: 'oplaty', v: 1, items }, null, 1)], `oplaty-${now}.json`, { type: 'application/json' });
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [f] })) {
    try { await navigator.share({ files: [f] }); } catch (e) { if (e.name !== 'AbortError') toast('Nie udało się zapisać kopii'); return; }
  } else {
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  meta = { at: now, dirty: false }; saveMeta(); renderSettings();
}
let pending = null;
async function importData(file) {
  let v = null; try { if (file.size < 5e6) v = JSON.parse(await file.text()).items; } catch {}
  if (!validAll({ items: v })) return toast('To nie jest kopia z tej aplikacji');
  pending = v;
  $('sheetBody').innerHTML = `<div class="top"><h2 id="sheetTitle">Wczytać kopię?</h2>${X}</div><p>Liczba opłat w kopii: ${v.length}. Zastąpią one obecne opłaty (teraz: ${items.length})${Sync.on() ? ', także na pozostałych urządzeniach' : ''}.</p><div class="acts"><button class="main" data-load="1">Wczytaj i zastąp</button></div>`;
  $('set').close(); open($('sheet'));
}

// ---------- Zdarzenia ----------
$('prev').onclick = () => go(-1); $('next').onclick = () => go(1);
$('today').onclick = () => { [Y, M] = parts(todayIso()); render(); };
$('add').onclick = () => { const t = todayIso(); openForm(null, t.startsWith(`${Y}-${pad(M + 1)}`) ? t : iso(Y, M, 1)); };
$('grid').onclick = e => { const b = e.target.closest('[data-d]'); if (b) showDay(b.dataset.d); };
$('list').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.q) $('add').onclick(), openQuick(b.dataset.q); else showItem(b.dataset.id, b.dataset.d); };
function openQuick(n) { $('name').value = n; ed.icon = guess(n); sync(); $('amount').focus(); }
$('sheet').onclick = e => {
  const b = e.target.closest('button'); if (!b) { if (e.target === $('sheet')) $('sheet').close(); return; }
  const { edit, del, kill, stop, id, d } = b.dataset;
  if (b.classList.contains('x')) $('sheet').close();
  else if (b.dataset.new) openForm(null, b.dataset.new);
  else if (b.dataset.wipe) wipe();
  else if (edit) openForm(edit, d);
  else if (id) showItem(id, d);
  else if (del) askDelete(del, d);
  else {
    const ok = kill ? store(items.filter(p => p.id !== kill)) : stop ? change(stop, p => (p.end = fromNo(dayNo(d) - 1), p)) : store(pending);
    $('sheet').close(); render(); toast(!ok ? 'Nie udało się zapisać' : kill ? 'Usunięto' : stop ? 'Opłata zakończona' : 'Wczytano kopię');
  }
};
$('form').onclick = e => { if (e.target === $('form')) return; if (e.target.closest('.x')) $('form').close(); };
$('f').onsubmit = save;
$('name').oninput = () => { if (!ed.manual) ed.icon = guess($('name').value); sync(); };
$('amount').oninput = sync; $('freq').onchange = sync;
$('iconBtn').onclick = () => { const h = $('picker').hidden = !$('picker').hidden; $('iconBtn').setAttribute('aria-expanded', !h); if (!h) drawIcons(); };
$('iconSearch').oninput = drawIcons;
$('iconSearch').onkeydown = e => { if (e.key === 'Enter') e.preventDefault(); };
const pick = i => { ed.icon = i; ed.manual = true; $('picker').hidden = true; $('iconBtn').setAttribute('aria-expanded', false); sync(); };
$('icons').onclick = e => { const b = e.target.closest('button'); if (b) pick({ t: b.dataset.t, k: b.dataset.k }); };
$('letterIcon').onclick = () => pick({ t: 'l' });
$('ownIcon').onclick = () => $('iconFile').click();
$('iconFile').onchange = e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const img = new Image(), u = URL.createObjectURL(f);
  img.onload = () => {
    const c = document.createElement('canvas'), s = Math.min(img.width, img.height), x = c.getContext('2d'); c.width = c.height = 96;
    x.fillStyle = '#fff'; x.fillRect(0, 0, 96, 96);
    x.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 96, 96);
    URL.revokeObjectURL(u); pick({ t: 'i', d: c.toDataURL('image/jpeg', .88) });
  };
  img.onerror = () => { URL.revokeObjectURL(u); $('err').textContent = 'Nie udało się odczytać tego obrazka.'; };
  img.src = u;
};
$('export').onclick = exportData;
$('import').onclick = () => $('importFile').click();
$('importFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) importData(f); };
let sx, sy;
$('cal').addEventListener('touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
$('cal').addEventListener('touchend', e => { const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy; if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) go(dx < 0 ? 1 : -1); }, { passive: true });
// ---------- Synchronizacja ----------
Sync.init({
  local: () => ({ items, gone }), valid: validAll,
  apply: (i, g) => { if (!persist(i, g)) return false; render(); return true; },
  status: renderSettings
});
$('gear').onclick = () => {
  renderSettings();
  if (!$('ghUser').value && location.hostname.endsWith('.github.io')) $('ghUser').value = location.hostname.split('.')[0];
  open($('set'));
};
$('set').onclick = e => { if (e.target === $('set') || e.target.closest('.x')) $('set').close(); };
$('syncForm').onsubmit = async e => {
  e.preventDefault(); $('syncErr').textContent = ''; $('syncGo').disabled = true; $('syncGo').textContent = 'Łączę...';
  const err = await Sync.connect($('ghUser').value.trim(), $('ghRepo').value.trim(), $('ghToken').value.trim());
  $('syncGo').disabled = false; $('syncGo').textContent = 'Połącz';
  if (err) $('syncErr').textContent = err; else { $('ghToken').value = ''; toast('Połączono'); }
};
$('syncNow').onclick = () => Sync.run();
$('syncOff').onclick = () => { Sync.off(); toast('Odłączono. Usuń jeszcze token na GitHubie'); };
$('wipe').onclick = () => {
  $('set').close();
  $('sheetBody').innerHTML = `<div class="top"><h2 id="sheetTitle">Usunąć dane z tego urządzenia?</h2>${X}</div><p>Znikną stąd opłaty i token. ${Sync.on() ? 'Dane na GitHubie i innych urządzeniach zostaną.' : 'Nie masz włączonej synchronizacji, więc bez kopii zapasowej stracisz je na zawsze.'}</p><div class="acts"><button class="del" data-wipe="1">Usuń dane z urządzenia</button></div>`;
  open($('sheet'));
};
function wipe() {
  Sync.off(); // najpierw odłączenie, żeby usunięcie nie poszło na inne urządzenia
  for (const k of [KEY, GONE, META]) try { localStorage.removeItem(k); } catch {}
  items = []; gone = {}; meta = {}; broken = false;
  $('sheet').close(); render(); renderSettings(); toast('Dane usunięte z urządzenia');
}

// ---------- Klawiatura i odświeżanie ----------
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
  const f = { ArrowLeft: () => go(-1), ArrowRight: () => go(1), t: () => $('today').click(), n: () => { e.preventDefault(); $('add').click(); } }[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  f?.();
});
wide.addEventListener('change', render);
document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (shownToday !== todayIso()) render(); Sync.run(); });
addEventListener('storage', e => { if (e.key === GONE) { const g = load(GONE) || {}; if (isMap(g, isId, isTime)) gone = g; } if (e.key === KEY) { const v = load(KEY); if (validAll({ items: v })) { items = v; render(); } } });
render(); renderSettings(); Sync.run();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
