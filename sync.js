'use strict';
// Synchronizacja przez prywatne repozytorium GitHub. Dane leżą tam w jednym pliku: oplaty.json.
const Sync = (() => {
  const CFG = 'oplaty-sync-v1', FILE = 'oplaty.json';
  let cfg = null, app, busy = false, again = false, timer, at = 0, err = '';
  try { cfg = JSON.parse(localStorage.getItem(CFG)); } catch {}

  const enc = s => { let b = ''; for (const c of new TextEncoder().encode(s)) b += String.fromCharCode(c); return btoa(b); };
  const dec = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));
  const api = (c, path, body) => fetch(`https://api.github.com/repos/${encodeURIComponent(c.user)}/${encodeURIComponent(c.repo)}${path}`, {
    method: body ? 'PUT' : 'GET', cache: 'no-store', body: body && JSON.stringify(body),
    headers: { Authorization: `Bearer ${c.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
  });
  const why = s => s === 401 ? 'Token jest błędny albo wygasł. Utwórz nowy i połącz ponownie.'
    : s === 403 ? 'GitHub odmówił dostępu. Sprawdź, czy token ma Contents: Read and write.'
    : s === 404 ? 'Nie znaleziono repozytorium. Sprawdź login, nazwę i czy token je obejmuje.'
    : `GitHub zwrócił błąd ${s}. Spróbuj później.`;

  // Dla każdej opłaty wygrywa nowsza zmiana. Przy remisie wersja z GitHuba.
  function merge(a, b) {
    const gone = { ...a.gone }, by = new Map();
    for (const id in b.gone) gone[id] = Math.max(gone[id] || 0, b.gone[id]);
    for (const p of [...b.items, ...a.items]) { const o = by.get(p.id); if (!o || (p.u || 0) > (o.u || 0)) by.set(p.id, p); }
    const items = [...by.values()].filter(p => !((gone[p.id] || 0) >= (p.u || 0) && gone[p.id]));
    for (const p of items) delete gone[p.id];
    return { items, gone };
  }
  const flat = d => JSON.stringify([[...d.items].sort((x, y) => x.id < y.id ? -1 : 1), Object.entries(d.gone).sort()]);

  // Przed każdym zapisem sprawdzamy, czy repozytorium nadal jest prywatne.
  async function check(c) {
    const r = await api(c, '');
    if (!r.ok) throw why(r.status);
    if ((await r.json()).private !== true) throw 'To repozytorium jest publiczne, więc każdy zobaczyłby Twoje opłaty. Zmień je na prywatne. Nic nie zostało wysłane.';
  }
  async function once() {
    const start = cfg; await check(start); if (cfg !== start) return;
    for (let i = 0; i < 4; i++) {
      const c = cfg, r = await api(c, `/contents/${FILE}`);
      let remote = { items: [], gone: {} }, sha;
      if (r.ok) {
        const j = await r.json(); sha = j.sha;
        if (j.encoding !== 'base64') throw 'Plik z opłatami jest za duży. Usuń część własnych obrazków.';
        try { remote = JSON.parse(dec(j.content)); } catch { remote = null; }
        if (!app.valid(remote)) throw 'Plik oplaty.json na GitHubie jest uszkodzony. Nic nie zostało nadpisane.';
        remote.gone ??= {};
      } else if (r.status !== 404) throw why(r.status);
      if (cfg !== c) return;
      const local = app.local(), m = merge(local, remote);
      if (flat(m) !== flat(local) && !app.apply(m.items, m.gone)) throw 'Brak miejsca w pamięci urządzenia.';
      if (sha && flat(m) === flat(remote)) return;
      const w = await api(c, `/contents/${FILE}`, { message: 'Aktualizacja opłat', content: enc(JSON.stringify({ app: 'oplaty', v: 2, ...m }, null, 1)), sha });
      if (w.ok) return;
      if (w.status !== 409 && w.status !== 422) throw why(w.status);
      await new Promise(f => setTimeout(f, 400 + Math.random() * 600)); // drugie urządzenie było szybsze
    }
    throw 'Nie udało się zapisać zmian. Spróbuj ponownie.';
  }
  async function run() {
    clearTimeout(timer);
    if (!cfg) return;
    if (busy) { again = true; return; }
    busy = true; app.status();
    try { do { again = false; await once(); } while (again && cfg); err = ''; at = Date.now(); }
    catch (e) { err = typeof e === 'string' ? e : 'Brak połączenia. Zmiany czekają w tym urządzeniu.'; }
    busy = false; app.status();
  }
  return {
    init(a) { app = a; addEventListener('online', run); },
    run, soon() { if (cfg) { clearTimeout(timer); timer = setTimeout(run, 1200); } },
    on: () => !!cfg, state: () => ({ busy, at, err }), where: () => `Repozytorium ${cfg.user}/${cfg.repo}`,
    async connect(user, repo, token) {
      if (!user || !repo || !token) return 'Uzupełnij login, repozytorium i token.';
      if (!/^[A-Za-z0-9-]{1,39}$/.test(user) || !/^(?!\.+$)[A-Za-z0-9._-]{1,100}$/.test(repo)) return 'Login lub nazwa repozytorium ma niedozwolone znaki.';
      const c = { user, repo, token };
      try { await check(c); localStorage.setItem(CFG, JSON.stringify(c)); }
      catch (e) { return typeof e === 'string' ? e : 'Brak połączenia z GitHubem. Spróbuj ponownie.'; }
      cfg = c; await run();
      if (err) { const e = err; this.off(); return e; }
      return '';
    },
    off() { cfg = null; err = ''; at = 0; try { localStorage.removeItem(CFG); } catch {} app.status(); }
  };
})();
