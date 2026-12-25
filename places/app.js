/* Places libres – appli : trains sondés, détail (plan, 3D, places), catalogue des rames, réglages et aide.
   Navigation par hash (#/, #/train/<id>, #/voyages, #/voyage/<id>, #/rames, #/rame/<id>, #/reglages, #/aide) avec View Transitions. */
(() => {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const app = $('#app');
  const K = { scans: 'pl_scans', dir: 'pl_dir', theme: 'pl_theme', fiches: 'pl_fiches', form: 'pl_form', cmp: 'pl_cmp', cmpForm: 'pl_cmpform', trips: 'pl_trips' };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let ext = false, view = null, armed = null, lastOpen = null;
  const scroll = {};                       // position de défilement par page

  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v, (kk, vv) => (kk[0] === '_' ? undefined : vv))); } catch (e) { /* stockage indisponible */ } };
  let scans = load(K.scans, []);
  let fiches = load(K.fiches, []);
  let trips = load(K.trips, []);            // futurs voyages enregistrés (n° + date)
  const tbusy = { on: false, msg: '', err: '' };
  const busy = { on: false, msg: '', err: '', fiche: null };
  let compared = load(K.cmp, null);
  const APP = !!window.__PL_APP;
  const srch = Object.assign({ mode: 'route', from: null, to: null, fromTxt: '', toTxt: '', date: '', time: '', cls: '2', no: '' }, load('pl_srch', {}), { list: null, busy: false, msg: '', err: '', sug: null, t0: 0 });
  const cbusy = { on: false, msg: '', err: '' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MATS = () => window.PL_MATERIALS || [];
  function ago(ts) {
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return "à l'instant"; if (m < 60) return 'il y a ' + m + ' min';
    const h = Math.round(m / 60); if (h < 24) return 'il y a ' + h + ' h';
    return 'le ' + new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  }
  const plural = (n, w) => n + ' ' + w + (n > 1 ? 's' : '');

  /* ---------- Thème ---------- */
  function applyTheme() {
    const t = load(K.theme, 'auto');
    if (t === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = t;
  }
  applyTheme();

  /* ---------- Icônes et logo ---------- */
  const I = {
    back: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    chev: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
    out: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    dl: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  };
  const LOGO = '<svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><rect width="30" height="30" rx="7" fill="#00a650"/><path d="M10.5 7.5v9.2a2.3 2.3 0 0 0 2.3 2.3h6l2.2 4.5" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M10.5 19l-1.4 4.5" stroke="#fff" stroke-width="2.8" stroke-linecap="round"/><path d="M14 12.6h5.4" stroke="#fff" stroke-width="2.8" stroke-linecap="round"/></svg>';
  // Illustration de l'accueil vide : voiture de TGV, une place libre en vert
  const EMPTY_ART = (() => {
    let seats = '';
    for (let i = 0; i < 9; i++) for (const y of [34, 46, 70, 82]) {
      const free = (i === 5 && y === 46);
      seats += '<rect x="' + (52 + i * 26) + '" y="' + y + '" width="18" height="9" rx="2.5" fill="' + (free ? '#00a650' : 'var(--pl-bg2)') + '" stroke="' + (free ? '#00a650' : 'var(--pl-line)') + '"/>';
    }
    return '<svg viewBox="0 0 340 120" role="img" aria-label="Plan d\'une voiture avec une place libre"><rect x="30" y="20" width="290" height="84" rx="14" fill="none" stroke="var(--pl-ink)" stroke-width="2"/><path d="M30 60h290" stroke="var(--pl-line)" stroke-dasharray="4 4"/>' + seats +
      '<path d="M182 46h0" /><circle cx="191" cy="29" r="9" fill="#00a650"/><path d="M187 29l3 3 5-6" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M8 114h324" stroke="var(--pl-ink3)" stroke-width="1.5"/><path d="M8 118h324" stroke="var(--pl-line)" stroke-width="1"/></svg>';
  })();

  /* ---------- Extension (relais pwa-bridge.js) ---------- */
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.__plx !== 'scans') return;
    ext = true;
    const byId = new Map(scans.map((s) => [s.id, s]));
    for (const s of e.data.scans || []) byId.set(s.id, Object.assign(byId.get(s.id) || {}, s));
    scans = [...byId.values()].sort((a, b) => b.ts - a.ts).slice(0, 60);
    save(K.scans, scans);
    if (route().name === 'home') render();
  });
  window.postMessage({ __plx: 'req' }, location.origin);

  // Demandes à l'extension (relayées vers un onglet SNCF Connect) : promesse + progression
  const waits = new Map();
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.__plx !== 'ev') return;
    const w = waits.get(e.data.rid); if (!w) return;
    const d = e.data.data || {};
    if (d.type === 'progress') { w.prog(d); return; }
    if (d.type === 'partial') { if (w.part) w.part(d); return; }
    waits.delete(e.data.rid);
    if (d.type === 'error') w.ko(new Error(d.msg || 'Erreur')); else w.ok(d);
  });
  function ask(cmd, req, prog, part) {
    return new Promise((ok, ko) => {
      const rid = Math.random().toString(36).slice(2);
      const to = setTimeout(() => { waits.delete(rid); ko(new Error(APP ? 'SNCF Connect ne répond pas. Vérifie ta connexion internet, puis réessaie.' : 'Pas de réponse de SNCF Connect. Ouvre sncf-connect.com dans Firefox Nightly, puis réessaie.')); }, cmd === 'fast' ? 90000 : cmd === 'compare' ? 120000 : 45000);
      waits.set(rid, { ok: (d) => { clearTimeout(to); ok(d); }, ko: (e) => { clearTimeout(to); ko(e); }, prog: prog || (() => {}), part });
      window.postMessage({ __plx: 'cmd', rid, cmd, req }, location.origin);
    });
  }

  /* ---------- Routeur ---------- */
  function route() {
    const p = (location.hash.replace(/^#\/?/, '') || '').split('/');
    if (p[0] === 'train' && p[1]) return { name: 'train', id: decodeURIComponent(p[1]), tab: 'trains', depth: 1 };
    if (p[0] === 'rames') return { name: 'rames', tab: 'rames', depth: 0 };
    if (p[0] === 'rame' && p[1]) return { name: 'rame', id: decodeURIComponent(p[1]), tab: 'rames', depth: 1 };
    if (p[0] === 'fiche' && p[1]) return { name: 'fiche', id: decodeURIComponent(p[1]), tab: 'rames', depth: 1 };
    if (p[0] === 'voyages') return { name: 'voyages', tab: 'voyages', depth: 0 };
    if (p[0] === 'voyage' && p[1]) return { name: 'voyage', id: decodeURIComponent(p[1]), tab: 'voyages', depth: 1 };
    if (p[0] === 'reglages') return { name: 'reglages', tab: 'reglages', depth: 0 };
    if (p[0] === 'aide') return { name: 'aide', tab: 'reglages', depth: 1 };
    return { name: 'home', tab: 'trains', depth: 0 };
  }
  const key = (r) => r.name + (r.id ? '/' + r.id : '');
  let cur = route();

  function go(hash, kind) { pending = kind; location.hash = hash; }
  let pending = null;
  window.addEventListener('hashchange', () => {
    const next = route(), prev = cur;
    scroll[key(prev)] = scrollY;
    let kind = pending;
    pending = null;
    if (!kind) {                                   // bouton retour du téléphone ou lien direct
      if (next.tab !== prev.tab) kind = null;
      else if (next.depth > prev.depth) kind = next.name === 'train' ? 'open' : 'push';
      else if (next.depth < prev.depth) kind = prev.name === 'train' ? 'close' : 'pop';
    }
    cur = next;
    if (kind === 'close' && document.startViewTransition && !reduce.matches) shared(true);
    transition(kind, () => { render(); restore(kind); });
  });
  function restore(kind) {
    const y = (kind === 'pop' || kind === 'close') ? (scroll[key(cur)] || 0) : 0;
    window.scrollTo(0, y);
  }
  function transition(kind, fn) {
    if (!kind || reduce.matches) { fn(); return; }
    if (document.startViewTransition) {
      document.documentElement.dataset.nav = kind;
      const t = document.startViewTransition(fn);
      t.finished.finally(() => { delete document.documentElement.dataset.nav; clearShared(); });
      return;
    }
    fn();                                          // sans View Transitions : entrée simple de la page
    const from = { push: 'translateX(28px)', open: 'translateY(12px)', pop: 'translateX(-20px)', close: 'none' }[kind];
    if (app.animate) app.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: 'none' }], { duration: kind === 'pop' || kind === 'close' ? 200 : 280, easing: 'cubic-bezier(.23,1,.32,1)' });
  }
  function clearShared() { document.querySelectorAll('[style*="view-transition-name"]').forEach((el) => { el.style.viewTransitionName = ''; }); }
  const back = (fallback) => { if (history.length > 1 && cur.depth > 0 && sessionStorage.getItem('pl_nav')) history.back(); else go(fallback, cur.name === 'train' ? 'close' : 'pop'); };

  /* ---------- Rendu des pages ---------- */
  function topBar(opts) {
    return '<header class="top" id="top">' + (opts.back ? '<button class="back" data-back="' + opts.back + '" aria-label="Retour">' + I.back + '</button><span class="mini">' + esc(opts.mini || '') + '</span>'
      : '<a class="brand" href="#/">' + LOGO + 'Places libres</a><span class="mini" style="margin-left:auto">' + esc(opts.mini || '') + '</span>') + '</header>';
  }

  function render() {
    if (view) { view.destroy(); view = null; }
    armed = null;
    const r = cur;
    document.querySelectorAll('nav.tabs a').forEach((a, i) => { const on = a.dataset.tab === r.tab; a.classList.toggle('on', on); if (on) $('nav.tabs .bar').style.transform = 'translateX(' + (i * 100) + '%)'; if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    const page = { home, train, voyages, voyage, rames, rame, fiche, reglages, aide }[r.name];
    page(r);
    const top = $('#top');
    if (top) top.classList.toggle('scrolled', scrollY > 30);
  }

  // Accueil : tableau des départs sondés
  function searchCard() {
    const date = srch.date && srch.date >= today() ? srch.date : today();
    const seg = (k, l) => '<button type="button" class="' + (srch.mode === k ? 'on' : '') + '" data-smode="' + k + '">' + l + '</button>';
    const cseg = (k, l) => '<button type="button" class="' + (srch.cls === k ? 'on' : '') + '" data-scls="' + k + '">' + l + '</button>';
    const sug = (f) => (srch.sug && srch.sug.f === f && srch.sug.list.length ? '<div class="sug">' + srch.sug.list.map((x, i) => '<button type="button" data-sug="' + f + '|' + i + '">' + esc(x.label) + '</button>').join('') + '</div>' : '');
    return '<form class="find" id="srch" autocomplete="off"><div class="seg2">' + seg('route', 'Trajet') + seg('train', 'N° de train') + '</div>' +
      (srch.mode === 'train' ? '<label class="fld"><span>N° de train</span><input name="no" inputmode="numeric" pattern="[0-9]*" value="' + esc(srch.no) + '" placeholder="8864"></label>' : '') +
      (srch.mode === 'route' ? '<label class="fld"><span>Départ</span><input name="from" data-ac="from" value="' + esc(srch.from ? srch.from.label : srch.fromTxt) + '" placeholder="Nantes"></label>' + sug('from') +
        '<label class="fld"><span>Arrivée</span><input name="to" data-ac="to" value="' + esc(srch.to ? srch.to.label : srch.toTxt) + '" placeholder="Paris"></label>' + sug('to') : '') +
      '<div class="row2"><label class="fld"><span>Date</span><input name="date" type="date" value="' + esc(date) + '"></label>' +
      (srch.mode === 'route' ? '<label class="fld"><span>À partir de</span><input name="time" type="time" value="' + esc(srch.time) + '"></label>' : '<div class="fld"><span>Classe</span><div class="seg2">' + cseg('2', '2de') + cseg('1', '1re') + '</div></div>') + '</div>' +
      (srch.mode === 'route' ? '<div class="fld"><span>Classe</span><div class="seg2">' + cseg('2', '2de') + cseg('1', '1re') + '</div></div>' : '') +
      (srch.busy && !srch.trip ? '<p class="prog"><i></i>' + esc(srch.msg || 'Recherche…') + '</p>' : srch.err && !srch.trip ? errHtml(srch.err) : '') +
      '<button class="btn go block" type="submit"' + (srch.busy || busy.on ? ' disabled' : '') + '>' + (srch.mode === 'route' ? 'Voir les trains' : 'Trouver les places (20 s)') + '</button></form>';
  }
  function trainsHtml() {
    if (!srch.list) return '';
    if (!srch.list.length) return '<div class="sec"><p class="hint">Aucun train direct trouvé à cette date.</p></div>';
    return '<div class="sec"><h2>' + esc(srch.list.from || '') + ' → ' + esc(srch.list.to || '') + '<span>' + (srch.cls === '1' ? '1re' : '2de') + ' · touche un train</span></h2><div class="rule"></div>' + srch.list.map((x, i) => {
      const ok = srch.cls === '1' ? x.c1 : x.c2;
      return '<button class="dep' + (ok ? '' : ' old') + '" data-strain="' + i + '"' + (ok ? '' : ' disabled') + '><span class="t">' + esc(x.dep) + '<small>' + esc(x.arr || '') + '</small></span><span class="w"><b>' + esc(x.label) + ' ' + esc(x.no) + '</b><span>' + (ok ? 'Trouver les places libres (20 s)' : 'Plus de place en ' + (srch.cls === '1' ? '1re' : '2de')) + '</span></span></button>';
    }).join('') + '</div>';
  }
  function home() {
    let h = topBar({ mini: 'Places libres' }) + '<h1 class="title">Trouver une place</h1>' + searchCard() + trainsHtml();
    if (scans.length) {
      h += '<div class="sec"><h2>Mes trains<span>' + scans.length + '</span></h2><div class="rule"></div>';
      h += scans.map((s) => {
        const t = s.train || {}, n = (s.free || []).length, old = Date.now() - s.ts > 30 * 60000;
        return '<button class="dep' + (old ? ' old' : '') + '" data-train="' + esc(s.id) + '">' +
          '<span class="t" data-vt="time">' + esc(t.depTime) + '<small>' + esc(t.date) + '</small></span>' +
          '<span class="w"><b data-vt="route">' + esc(t.arr) + '</b><span>' + esc(t.label) + ' ' + esc(t.number) + ' · depuis ' + esc(t.dep) + '</span><span><em>' + (old ? 'Sondé ' + esc(ago(s.ts)) + ', à refaire' : 'Sondé ' + esc(ago(s.ts))) + '</em></span></span>' +
          '<span class="f"><b>' + n + '</b><small>' + (n > 1 ? 'libres' : 'libre') + '</small></span></button>';
      }).join('') + '</div>';
    }
    h += '<p class="status' + (ext ? ' on' : '') + '"><i></i>' + (APP ? (ext ? 'Connecté à SNCF Connect' : 'Connexion à SNCF Connect…') : ext ? 'Extension connectée sur ce navigateur' : 'Extension non détectée sur ce navigateur · <a href="#/aide">Installer</a>') + '</p>';
    app.innerHTML = h;
    if (lastOpen && document.documentElement.dataset.nav === 'close') shared(false, app.querySelector('[data-train="' + CSS.escape(lastOpen) + '"]'));
  }
  // Erreur affichée ; dans l'appli Android, accès direct à SNCF Connect pour la vérification anti-robot
  function errHtml(msg) {
    const robot = /robot|vérification/i.test(msg), first = /première recherche|activer Places libres/i.test(msg);
    return '<p class="warn">' + esc(robot && APP ? 'SNCF demande une vérification « êtes-vous un robot ».' : first && APP ? 'SNCF Connect n\'est pas encore prêt.' : msg) + '</p>' +
      (APP && (robot || first) ? '<button type="button" class="btn block" data-sncf>' + (robot ? 'Faire la vérification sur SNCF Connect' : 'Ouvrir SNCF Connect') + '</button>' : '');
  }
  const saveSrch = () => save('pl_srch', { mode: srch.mode, from: srch.from, to: srch.to, fromTxt: srch.fromTxt, toTxt: srch.toTxt, date: srch.date, time: srch.time, cls: srch.cls, no: srch.no });
  function readSrch(form) {
    const f = Object.fromEntries(new FormData(form).entries());
    if ('from' in f && (!srch.from || srch.from.label !== f.from)) { srch.from = null; srch.fromTxt = f.from; }
    if ('to' in f && (!srch.to || srch.to.label !== f.to)) { srch.to = null; srch.toTxt = f.to; }
    if ('date' in f) srch.date = f.date; if ('time' in f) srch.time = f.time; if ('no' in f) srch.no = String(f.no || '').replace(/\D/g, '');
    saveSrch();
  }
  async function submitSrch(form) {
    readSrch(form);
    srch.err = ''; srch.sug = null; srch.trip = null;
    const date = srch.date || today();
    if (srch.mode === 'route') {
      const from = srch.from || srch.fromTxt, to = srch.to || srch.toTxt;
      if (!from || !to) { srch.err = 'Indique la gare de départ et la gare d\'arrivée.'; render(); return; }
      srch.busy = true; srch.msg = 'Recherche des trains…'; render();
      try {
        const d = await ask('trains', { from, to, date, time: srch.time || '00:00' });
        srch.list = d.list || []; srch.list.from = (srch.from && srch.from.label) || srch.fromTxt; srch.list.to = (srch.to && srch.to.label) || srch.toTxt;
        srch.busy = false; render();
        const el = $('[data-strain]'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (e) { srch.busy = false; srch.err = e.message; render(); }
    } else {
      if (!srch.no) { srch.err = 'Indique le numéro du train.'; render(); return; }
      srch.busy = true; srch.msg = 'Recherche du train ' + srch.no + '…'; render();
      try {
        const dd = await ask('detail', { no: srch.no, date });
        if (!dd.detail) throw new Error('Train ' + srch.no + ' introuvable le ' + date + '.');
        await runFast({ from: dd.detail.from, to: dd.detail.to, day: date, time: dd.detail.stops[0].time, no: srch.no, cls: srch.cls });
      } catch (e) { srch.busy = false; srch.err = e.message; render(); }
    }
  }
  // Recherche de 20 s, depuis l'accueil
  async function runFast(req, tripId) {
    srch.busy = true; srch.err = ''; srch.trip = tripId || null; srch.t0 = Date.now(); srch.msg = 'Simulations en cours…'; render();
    const tick = setInterval(() => { const el = $('#srch .prog, #tscan .prog'); if (el) el.lastChild.textContent = srch.msg + ' · ' + Math.max(0, 20 - Math.round((Date.now() - srch.t0) / 1000)) + ' s'; }, 500);
    try {
      const d = await ask('fast', req, (p) => { srch.msg = p.msg || srch.msg; });
      clearInterval(tick); srch.busy = false;
      if (d.scan) {
        scans = [d.scan].concat(scans.filter((x) => x.id !== d.scan.id)).slice(0, 60); save(K.scans, scans);
        const tr = tripId && trips.find((x) => x.id === tripId);
        if (tr) { tr.scanId = d.scan.id; tr.last = { n: (d.scan.free || []).length, ts: d.scan.ts || Date.now(), cls: d.scan.cls || req.cls }; save(K.trips, trips); } sessionStorage.setItem('pl_nav', '1'); go('#/train/' + encodeURIComponent(d.scan.id), 'open');
      } else render();
    } catch (e) { clearInterval(tick); srch.busy = false; srch.err = e.message; render(); }
  }
  let acT = null;
  function onAc(inp) {
    const f = inp.dataset.ac; srch[f] = null; srch[f + 'Txt'] = inp.value;
    clearTimeout(acT);
    if (inp.value.trim().length < 2) { if (srch.sug) { srch.sug = null; redrawSug(); } return; }
    acT = setTimeout(async () => {
      try { const d = await ask('places', { q: inp.value.trim() }); srch.sug = { f, list: d.list || [] }; redrawSug(); } catch (e) { /* hors ligne */ }
    }, 280);
  }
  function redrawSug() {
    for (const f of ['from', 'to']) {
      const inp = $('#srch [data-ac="' + f + '"]'); if (!inp) continue;
      const lab = inp.closest('.fld'); let box = lab.nextElementSibling;
      if (box && box.classList.contains('sug')) box.remove();
      if (srch.sug && srch.sug.f === f && srch.sug.list.length) lab.insertAdjacentHTML('afterend', '<div class="sug">' + srch.sug.list.map((x, i) => '<button type="button" data-sug="' + f + '|' + i + '">' + esc(x.label) + '</button>').join('') + '</div>');
    }
  }

  // Détail d'un train
  function train(r) {
    const s = scans.find((x) => x.id === r.id);
    if (!s) { app.innerHTML = topBar({ back: '#/' }) + '<div class="empty"><h3>Train introuvable</h3><p>Ce sondage a été supprimé.</p><a class="btn block" href="#/">Retour à mes trains</a></div>'; return; }
    const dm = load(K.dir, {});
    if (!s.forwardManual && !s.forward && s.train && dm[s.train.number]) { s.forwardManual = dm[s.train.number]; s.forwardSaved = true; }
    const t = s.train || {}, n = (s.free || []).length, old = Date.now() - s.ts > 30 * 60000;
    const cls = /ouigo/i.test(t.label || '') ? 'classe unique' : s.cls === '1' ? '1re classe' : '2de classe';
    app.innerHTML = topBar({ back: '#/', mini: (t.depTime || '') + ' → ' + (t.arr || '') }) +
      '<div class="hd"><div class="k">' + esc(t.date) + ' · ' + esc(t.label) + ' ' + esc(t.number) + '</div>' +
      '<div class="tt" data-vt="time">' + esc(t.depTime) + '<i>→</i>' + esc(t.arrTime) + '</div>' +
      '<div class="rt" data-vt="route">' + esc(t.dep) + ' → ' + esc(t.arr) + '</div>' +
      '<div class="m"><b>' + plural(n, 'place') + ' ' + (n > 1 ? 'libres' : 'libre') + '</b><span>' + cls + '</span><span>' + (s.mode === 'map' ? 'Plan complet' : 'Sondage') + ' ' + esc(ago(s.ts)) + '</span></div>' +
      (s.refining && Date.now() - s.ts < 60000 ? '<p class="prog refine"><i></i><span>Recherche approfondie en cours : <b>' + n + '</b> places trouvées, le plan se complète d\'ici 30 s.</span></p>' : '') +
      (old ? '<p class="warn"><b>Sondage de plus de 30 minutes.</b> Refais-le sur SNCF Connect juste avant de t\'asseoir : des places ont pu être vendues.</p>' : '') +
      (s.notes || []).map((x) => '<p class="note">' + esc(x) + '</p>').join('') + '</div>' +
      '<div id="rv"></div>' +
      '<div class="sec"><button class="btn text" data-del="' + esc(s.id) + '">Supprimer ce sondage</button></div>';
    view = PLR.render($('#rv'), s, { onChange });
    shared(true);
  }
  function onChange(sc) {
    if (sc.forwardManual && sc.train && sc.train.number) { const m = load(K.dir, {}); m[sc.train.number] = sc.forwardManual; save(K.dir, m); }
    save(K.scans, scans);
    window.postMessage({ __plx: 'upd', scan: JSON.parse(JSON.stringify(sc, (k, v) => (k[0] === '_' ? undefined : v))) }, location.origin);
  }

  /* ---------- Futurs voyages : trains enregistrés (n° + date), consultables hors connexion ---------- */
  const cleanSt = (l) => String(l || '').replace(/\s+-\s+Hall.*$/i, '').trim();
  // Tronçon du voyage : gares de montée / descente choisies, sinon tout le parcours
  function legOf(x) {
    const st = (x.detail && x.detail.stops) || [];
    let a = st.findIndex((s) => cleanSt(s.name) === x.from), b = st.findIndex((s) => cleanSt(s.name) === x.to);
    if (a < 0) a = 0; if (b < 0 || b <= a) b = st.length - 1;
    const A = st[a] || {}, B = st[b] || {};
    return { a, b, from: cleanSt(A.name) || x.from || '', to: cleanSt(B.name) || x.to || '', dep: A.time || '', arr: B.time || '', depNew: A.newTime || '', arrNew: B.newTime || '' };
  }
  const tripTitle = (x) => (x.detail && x.detail.title) || ('Train ' + x.q.no);
  const sortTrips = () => trips.sort((p, q) => (p.q.date + legOf(p).dep).localeCompare(q.q.date + legOf(q).dep));
  function tripRow(x) {
    const l = legOf(x), sc = x.scanId && scans.find((s) => s.id === x.scanId), last = x.last;
    const right = last ? '<span class="f"><b>' + last.n + '</b><small>' + (last.n > 1 ? 'libres' : 'libre') + '</small></span>' : '<span class="f"><b>–</b><small>pas sondé</small></span>';
    return '<button class="dep' + (x.q.date < today() ? ' old' : '') + '" data-trip="' + esc(x.id) + '"><span class="t">' + esc(l.dep || '–') + '<small>' + esc(shortDate(x.q.date)) + '</small></span>' +
      '<span class="w"><b>' + esc(l.to || 'Horaires à charger') + '</b><span>' + esc(tripTitle(x)) + (l.from ? ' · depuis ' + esc(l.from) : '') + '</span>' +
      (last ? '<span><em>Sondé ' + esc(ago(last.ts)) + (sc ? '' : ' · plan expiré') + '</em></span>' : '') + '</span>' + right + '</button>';
  }
  function voyages() {
    const t0 = today(), next = sortTrips().filter((x) => x.q.date >= t0), past = trips.filter((x) => x.q.date < t0).reverse();
    const f = load('pl_tripform', {});
    let h = topBar({ mini: 'Futurs voyages' }) + '<h1 class="title">Futurs voyages</h1>' +
      '<form class="find" id="trip" autocomplete="off"><h2>Enregistrer un train</h2><p>Numéro et date : horaires gardés sur le téléphone, places libres en un geste.</p>' +
      '<div class="row2"><label class="fld"><span>N° de train</span><input name="no" inputmode="numeric" pattern="[0-9]*" required value="" placeholder="8864"></label>' +
      '<label class="fld"><span>Date</span><input name="date" type="date" required min="' + t0 + '" value="' + esc(f.date && f.date >= t0 ? f.date : t0) + '"></label></div>' +
      (tbusy.on ? '<p class="prog"><i></i>' + esc(tbusy.msg) + '</p>' : tbusy.err ? errHtml(tbusy.err) : '') +
      '<button class="btn go block" type="submit"' + (tbusy.on ? ' disabled' : '') + '>Enregistrer</button></form>';
    h += next.length ? '<div class="sec"><h2>À venir<span>' + next.length + '</span></h2><div class="rule"></div>' + next.map(tripRow).join('') + '</div>'
      : '<div class="sec"><p class="hint">Aucun voyage à venir. Enregistre ton prochain train ci-dessus.</p></div>';
    if (past.length) h += '<details class="sec more"><summary>Voyages passés (' + past.length + ')</summary>' + past.map(tripRow).join('') + '</details>';
    app.innerHTML = h;
  }
  async function submitTrip(form) {
    const f = Object.fromEntries(new FormData(form).entries());
    const no = String(f.no || '').replace(/\D/g, ''), date = f.date || today();
    save('pl_tripform', { date });
    if (!no) { tbusy.err = 'Indique le numéro du train.'; render(); return; }
    const dup = trips.find((x) => x.q.no === no && x.q.date === date);
    if (dup) { tbusy.err = ''; sessionStorage.setItem('pl_nav', '1'); go('#/voyage/' + encodeURIComponent(dup.id), 'push'); return; }
    tbusy.on = true; tbusy.err = ''; tbusy.msg = 'Recherche du train ' + no + '…'; render();
    try {
      const d = await ask('detail', { no, date });
      if (!d.detail) throw new Error('Train ' + no + ' introuvable à cette date (' + shortDate(date) + '). Vérifie le numéro et la date.');
      const x = { id: 'v' + Date.now().toString(36), q: { no, date }, cls: srch.cls || '2', from: '', to: '', detail: d.detail, ts: Date.now(), scanId: null, last: null };
      trips.push(x); save(K.trips, trips);
      tbusy.on = false; sessionStorage.setItem('pl_nav', '1'); go('#/voyage/' + encodeURIComponent(x.id), 'push');
    } catch (e) { tbusy.on = false; tbusy.err = e.message; render(); }
  }
  function voyage(r) {
    const x = trips.find((v) => v.id === r.id);
    if (!x) { go('#/voyages', 'pop'); return; }
    const l = legOf(x), st = (x.detail && x.detail.stops) || [], sc = x.scanId && scans.find((s) => s.id === x.scanId);
    const t = (v, n) => (n && n !== v ? '<s>' + esc(v) + '</s> ' + esc(n) : esc(v));
    const opt = (i, sel, dis) => '<option value="' + i + '"' + (i === sel ? ' selected' : '') + (dis ? ' disabled' : '') + '>' + esc(st[i].time + ' · ' + cleanSt(st[i].name)) + '</option>';
    const mine = srch.trip === x.id;
    const past = x.q.date < today();
    app.innerHTML = topBar({ back: '#/voyages', mini: tripTitle(x) + ' · ' + shortDate(x.q.date) }) +
      '<div class="hd"><div class="k">' + esc(shortDate(x.q.date)) + ' · ' + esc(tripTitle(x)) + '</div>' +
      '<div class="tt">' + t(l.dep, l.depNew) + '<i>→</i>' + t(l.arr, l.arrNew) + '</div><div class="rt">' + esc(l.from) + ' → ' + esc(l.to) + '</div></div>' +
      (st.length > 2 ? '<div class="sec" id="leg"><h2>Mon trajet</h2><div class="rule"></div><div class="row2">' +
        '<label class="fld"><span>Montée</span><select data-leg="from">' + st.slice(0, -1).map((s, i) => opt(i, l.a, i >= l.b)).join('') + '</select></label>' +
        '<label class="fld"><span>Descente</span><select data-leg="to">' + st.map((s, i) => i > 0 ? opt(i, l.b, i <= l.a) : '').join('') + '</select></label></div></div>' : '') +
      '<div class="sec" id="tscan"><h2>Places disponibles' + (x.last ? '<span>' + (x.last.cls === '1' ? '1re' : '2de') + ' · sondé ' + esc(ago(x.last.ts)) + '</span>' : '') + '</h2><div class="rule"></div>' +
      (x.last ? '<p class="line"><b>' + plural(x.last.n, 'place libre') + '</b> trouvée' + (x.last.n > 1 ? 's' : '') + ' au dernier scan.</p>' + (sc ? '<button class="btn block" data-train="' + esc(sc.id) + '">Voir les places (plan et 3D)</button>' : '<p class="hint">Le plan de ce scan n\'est plus gardé : relance un scan.</p>') : '<p class="hint">Pas encore de scan pour ce voyage.</p>') +
      (past ? '' : '<div class="seg" role="radiogroup" aria-label="Classe" style="margin-top:14px">' + [['2', '2de classe'], ['1', '1re classe']].map(([v, lb]) => '<button type="button" role="radio" aria-checked="' + (x.cls === v) + '" class="' + (x.cls === v ? 'on' : '') + '" data-tcls="' + v + '">' + lb + '</button>').join('') + '<i style="width:calc((100% - 6px) / 2);transform:translateX(' + (x.cls === '1' ? 100 : 0) + '%)"></i></div>' +
        (mine && srch.busy ? '<p class="prog"><i></i>' + esc(srch.msg || 'Simulations…') + '</p>' : mine && srch.err ? errHtml(srch.err) : '') +
        '<button class="btn go block" data-tscan="' + esc(x.id) + '"' + (srch.busy || busy.on || !st.length ? ' disabled' : '') + '>' + (x.last ? 'Nouveau scan (20 s)' : 'Chercher les places libres (20 s)') + '</button><small class="hint">Simule des réservations sans paiement, puis les retire.</small>') + '</div>' +
      '<div id="live">' + liveHtml(x) + '</div><div id="stops">' + stopsHtml(x.detail) + '</div>' +
      '<div class="sec"><button class="btn text" data-deltrip="' + esc(x.id) + '">Supprimer ce voyage</button></div>';
    startLive(x, 'voyage', () => save(K.trips, trips));
  }
  function scanTrip(id) {
    const x = trips.find((v) => v.id === id); if (!x || srch.busy || busy.on) return;
    const l = legOf(x);
    runFast({ from: l.from, to: l.to, day: x.q.date, time: l.dep, no: x.q.no, cls: x.cls || '2' }, x.id);
  }

  // Rames : découvrir un train précis (n° + date) ou parcourir le catalogue des matériels
  function seatsOf(co) { return co.decks.reduce((a, d) => a + PLR.analyzeDeck(d).length, 0); }
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  function findForm() {
    const f = load(K.form, {});
    const date = f.date && f.date >= today() ? f.date : today();
    return '<form class="find" id="find" autocomplete="off"><h2>Découvrir un train</h2><p>Sa rame, ses sièges et ses équipements, sans réserver.</p>' +
      '<div class="row2"><label class="fld"><span>N° de train</span><input name="no" inputmode="numeric" pattern="[0-9]*" required value="' + esc(f.no || '') + '" placeholder="6917"></label>' +
      '<label class="fld"><span>Date</span><input name="date" type="date" required value="' + esc(date) + '"></label></div>' +
      '<details class="more"' + (f.from || f.to ? ' open' : '') + '><summary>Préciser les gares (facultatif)</summary><div class="row2"><label class="fld"><span>Gare de départ</span><input name="from" value="' + esc(f.from || '') + '" placeholder="Paris"></label>' +
      '<label class="fld"><span>Gare d\'arrivée</span><input name="to" value="' + esc(f.to || '') + '" placeholder="Grenoble"></label></div><small class="hint">Ton tronçon : le plan et les places libres seront ceux de ce trajet.</small></details>' +
      (busy.on ? '<p class="prog"><i></i>' + esc(busy.msg || 'Recherche…') + '</p>' : busy.err ? errHtml(busy.err) : '') +
      '<button class="btn go block" type="submit"' + (busy.on ? ' disabled' : '') + '>Voir la rame</button>' +
      (ext || APP ? '' : '<p class="status"><i></i>Extension non détectée · <a href="#/aide">Installer</a></p>') + '</form>';
  }
  function rames() {
    const ms = MATS();
    app.innerHTML = topBar({ mini: 'Rames' }) + '<h1 class="title">Rames</h1>' + findForm() + cmpForm() + cmpHtml() +
      (fiches.length ? '<div class="sec"><h2>Trains consultés<span>' + fiches.length + '</span></h2><div class="rule"></div>' + fiches.map((x) => {
        const t = x.train || {}, e = x.layout ? PLR.equip(x.layout, matOf(x)) : null;
        return '<button class="dep" data-fiche="' + esc(x.id) + '"><span class="t">' + esc(t.dep) + '<small>' + esc(shortDate(x.q.date)) + '</small></span><span class="w"><b>' + esc(t.label) + ' ' + esc(t.no) + '</b><span>' + esc(t.from) + ' → ' + esc(t.to) + '</span></span><span class="f"><b class="ink">' + (e ? e.total : '–') + '</b><small>sièges</small></span></button>';
      }).join('') + '</div>' : '') +
      '<div class="sec"><h2>Catalogue des matériels<span>' + ms.length + '</span></h2><div class="rule"></div>' +
      ms.map((m) => '<button class="mat" data-mat="' + esc(m.id) + '"><span class="r"><b>' + esc(m.name.replace(/ \(\d+ places\)/, '')) + '</b><span class="c">' + m.total + '<small>places</small></span></span>' +
        '<span>' + esc(m.operator) + ' · ' + plural(m.coaches.length, 'voiture') + (m.first ? ' · ' + m.first + ' en 1re' : ' · classe unique') + '</span>' +
        '<span class="ms">' + (PLR.strip ? PLR.strip(m) : '') + '</span></button>').join('') + '</div>';
  }
  /* ---------- Comparer les trains d'un trajet (lecture seule) ---------- */
  function cmpForm() {
    const f = load(K.cmpForm, {});
    const date = f.date && f.date >= today() ? f.date : today();
    return '<form class="find" id="cmp" autocomplete="off"><h2>Comparer les trains d\'un trajet</h2><p>Matériel, sièges, services et places libres quand SNCF publie le plan. Sans réserver.</p>' +
      '<div class="row2"><label class="fld"><span>Départ</span><input name="from" required value="' + esc(f.from || '') + '" placeholder="Nantes"></label>' +
      '<label class="fld"><span>Arrivée</span><input name="to" required value="' + esc(f.to || '') + '" placeholder="Paris"></label></div>' +
      '<div class="row2"><label class="fld"><span>Date</span><input name="date" type="date" required value="' + esc(date) + '"></label>' +
      '<label class="fld"><span>À partir de</span><input name="time" type="time" value="' + esc(f.time || '07:00') + '"></label></div>' +
      (cbusy.on ? '<p class="prog"><i></i>' + esc(cbusy.msg || 'Recherche…') + '</p>' : cbusy.err ? errHtml(cbusy.err) : '') +
      '<button class="btn go block" type="submit"' + (cbusy.on || busy.on ? ' disabled' : '') + '>Comparer (6 trains, ~20 s)</button></form>';
  }
  const svcShort = (l) => { const a = String(l).split(/:\s*/)[0]; if (/wifi/i.test(a)) return 'Wifi'; if (/prise/i.test(a)) return 'Prises'; if (/bar|restaura/i.test(a)) return 'Bar'; if (/v[ée]lo/i.test(a)) return 'Vélo'; if (/clim/i.test(a)) return null; return null; };
  function cmpHtml() {
    if (!compared || !compared.rows) return '';
    const c = compared;
    return '<div class="sec cmp"><h2>' + esc(c.q.from) + ' → ' + esc(c.q.to) + '<span>' + esc(shortDate(c.q.date)) + ' · ' + esc(ago(c.ts)) + '</span></h2><div class="rule"></div>' + c.rows.map((r, i) => {
      const comp = r.detail && r.detail.composition.length ? r.detail.composition.map((l) => l.replace(/^1 train\s*«\s*/, '').replace(/\s*»/, '').replace(/^1 train\s*-\s*/, '')).join(' + ') : '';
      const svc = r.detail ? [...new Set(r.detail.services.map(svcShort).filter(Boolean))] : [];
      const plan = r.plan ? (r.plan.cls === 'u' ? r.plan.free + ' places libres sur ' + r.plan.seats : r.plan.free + ' libres en ' + (r.plan.cls === '1' ? '1re' : '2de') + ' sur ' + r.plan.seats) : '';
      const sale = [r.c2 ? '' : '2de complète', r.c1 || /ouigo/i.test(r.label) ? '' : '1re complète'].filter(Boolean).join(' · ');
      return '<button class="crow" data-cmp-open="' + i + '"><span class="t">' + esc(r.dep) + '<small>' + esc(r.arr) + '</small></span><span class="w"><b>' + esc(r.label) + ' ' + esc(r.no) + '</b>' +
        (comp ? '<span>' + esc(comp) + '</span>' : '<span class="mute">Composition pas encore publiée</span>') +
        (svc.length || plan || sale ? '<span class="tags">' + svc.map((x) => '<i>' + esc(x) + '</i>').join('') + (plan ? '<i class="g">' + esc(plan) + '</i>' : '') + (sale ? '<i class="r">' + esc(sale) + '</i>' : '') + '</span>' : '') +
        (r.err ? '<span class="mute">' + esc(r.err) + '</span>' : '') + '</span></button>';
    }).join('') + '<small class="hint">Places libres : relevées sur le plan SNCF au moment de la comparaison (1re ou OUIGO). Touche un train pour sa fiche complète.</small></div>';
  }
  async function submitCmp(form) {
    const f = Object.fromEntries(new FormData(form).entries());
    save(K.cmpForm, f);
    if (!f.from || !f.to || !f.date) return;
    cbusy.on = true; cbusy.err = ''; cbusy.msg = 'Connexion à SNCF Connect…'; render();
    try {
      const d = await ask('compare', { from: f.from.trim(), to: f.to.trim(), date: f.date, time: f.time || '00:00' }, (p) => { cbusy.msg = p.msg; const el = $('#cmp .prog'); if (el) el.lastChild.textContent = p.msg; });
      compared = d.compare; save(K.cmp, compared);
      cbusy.on = false; render();
      const el = $('.cmp'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) { cbusy.on = false; cbusy.err = e.message; render(); }
  }
  function openCompared(i) {
    const r = compared && compared.rows[+i];
    if (!r || !r.fiche) return;
    const x = Object.assign({ id: r.no + '-' + compared.q.date }, r.fiche);
    x.train = Object.assign({}, x.train, { from: (x.train && x.train.from) || x.q.from, to: (x.train && x.train.to) || x.q.to });
    fiches = [x].concat(fiches.filter((y) => y.id !== x.id)).slice(0, 12); save(K.fiches, fiches);
    sessionStorage.setItem('pl_nav', '1'); go('#/fiche/' + encodeURIComponent(x.id), 'push');
  }

  const shortDate = (d) => { try { return new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }); } catch (e) { return d; } };
  function matOf(x) {
    const id = x.layout && PLR.identify(x.layout);
    if (id) return id.m;
    const lab = ((x.detail && x.detail.composition) || []).join(' ');
    const pick = (i) => MATS().find((m) => m.id === i) || null;
    if (/ouigo/i.test(lab)) return pick(/corail|classique/i.test(lab) ? 'ouigo-classique' : 'ouigo-duplex-644');
    if (/oc[eé]ane/i.test(lab)) return pick(/2n2|euroduplex/i.test(lab) ? 'oceane' : 'duplex-oceane-like');
    if (/atlantique/i.test(lab)) return pick('atlantique');
    if (/r[ée]seau/i.test(lab) && !/duplex/i.test(lab)) return pick('reseau');
    if (/dasye|euroduplex|duplex/i.test(lab) && !/neo/i.test(lab)) return pick('duplex-181');
    return null;
  }

  // Bloc commun aux fiches : chiffres, équipements, plan, voiture par voiture
  function inventory(layout, m) {
    const e = PLR.equip(layout, m);
    const uni = e.ouigo || !(e.cls[1] || e.cls[2]);
    const figs = '<div class="figs"><div><b>' + e.total + '</b><small>sièges</small></div>' +
      (uni ? '<div><b>' + e.total + '</b><small>classe unique</small></div><div><b>–</b><small></small></div>' : '<div><b>' + (e.cls[1] || '–') + '</b><small>en 1re</small></div><div><b>' + (e.cls[2] || '–') + '</b><small>en 2de</small></div>') +
      '<div><b>' + e.coaches.length + '</b><small>voitures</small></div></div>';
    const eq = [
      [e.carre, 'places en carré', 'face à face, avec table'], [e.duo, 'places en duo', 'côte à côte'], [e.isole, 'places isolées', 'seul côté fenêtre ou couloir'],
      [e.tablette, 'places à tablette', 'tablette fixe devant le siège'], [e.pmr, e.pmr > 1 ? 'places fauteuil roulant' : 'place fauteuil roulant', 'emplacement PMR'],
      [e.bar, e.bar > 1 ? 'voitures-bar' : 'voiture-bar', ''], [e.wc, 'toilettes', ''], [e.bike, e.bike > 1 ? 'espaces vélo' : 'espace vélo', ''], [e.nursery, e.nursery > 1 ? 'espaces bébé' : 'espace bébé', 'table à langer'],
      [e.coaches.filter((c) => c.decks.length > 1).length, e.coaches.filter((c) => c.decks.length > 1).length > 1 ? 'voitures à 2 salles' : 'voiture à 2 salles', 'salle basse et salle haute'],
    ].filter((x) => x[0] > 0);
    const eqHtml = '<div class="sec"><h2>Équipements</h2><div class="rule"></div><div class="eq">' + eq.map(([n, l, d]) => '<div><b>' + n + '</b><span>' + esc(l) + (d ? '<small>' + esc(d) + '</small>' : '') + '</span></div>').join('') + '</div>' +
      '<p class="hint">Compté sur le plan des voitures.</p></div>';
    const rows = e.coaches.map((c) => {
      const kinds = Object.keys(c.cls);
      const lab = c.bar ? 'Voiture-bar' : c.nomap ? 'Plan non fourni' : kinds.map((k) => (k === 'u' ? 'Classe unique' : k === '1' ? '1re' : '2de') + (kinds.length > 1 ? ' ' + c.cls[k] : '')).join(' + ') + (c.decks.length > 1 ? ' · basse ' + (c.decks.find((d) => d.t === 'B') || {}).seats + ', haute ' + (c.decks.find((d) => d.t === 'T') || {}).seats : '');
      const n = c.decks.reduce((a, d) => a + d.seats, 0);
      return '<tr><td>' + esc(c.n) + '</td><td>' + esc(lab) + '</td><td class="n">' + (n || '–') + '</td></tr>';
    }).join('');
    return { figs, eqHtml, table: '<div class="sec"><h2>Voiture par voiture</h2><table class="co"><thead><tr><th>Voiture</th><th>Aménagement</th><th class="n">Sièges</th></tr></thead><tbody>' + rows + '</tbody></table></div>' };
  }

  function rame(r) {
    const m = MATS().find((x) => x.id === r.id);
    if (!m) { go('#/rames', 'pop'); return; }
    const pal = window.PL3D && PL3D.PAL[PL3D.PAL_OF[m.id]];
    const inv = inventory({ coaches: m.coaches }, m);
    app.innerHTML = topBar({ back: '#/rames', mini: m.name }) +
      '<h1 class="title" style="font-size:34px">' + esc(m.name.replace(/ \(\d+ places\)/, '')) + '</h1><p class="lead" style="margin-bottom:0">' + esc(m.operator) + (pal ? ' · ' + esc(pal.label) : '') + '</p>' +
      inv.figs + '<div id="rv"></div>' + inv.eqHtml + inv.table;
    view = PLR.render($('#rv'), { id: 'cat-' + m.id, demo: true, ts: Date.now(), cls: '2', mode: 'catalog', material: m.id, layout: null, free: [], notes: [], train: { label: m.name } }, { noHead: true });
  }

  // Fiche d'un train précis (lecture du plan SNCF, aucune simulation)
  function fiche(r) {
    const x = fiches.find((f) => f.id === r.id);
    if (!x) { go('#/rames', 'pop'); return; }
    const t = x.train || {};
    const m = matOf(x);
    const tmpl = !x.layout && m;
    const lay = x.layout || (m ? { coaches: m.coaches } : null);
    const inv = lay ? inventory(lay, m) : null;
    const dt = x.detail || null;
    const rames = dt ? dt.composition.filter((l) => /«/.test(l)).length : 0;
    const extra = (dt && dt.composition.length ? '<div class="sec"><h2>Composition annoncée</h2><div class="rule"></div>' + dt.composition.map((l) => '<p class="line">' + esc(l.replace(/«\s*|\s*»/g, '')) + '</p>').join('') +
        (rames > 1 && lay ? '<p class="hint">' + rames + ' rames accouplées : le plan et les chiffres ci-dessus portent sur une seule rame.</p>' : '') + '</div>' : '') +
      (dt && dt.services.length ? '<div class="sec"><h2>Services à bord</h2><div class="rule"></div><div class="chips">' + dt.services.map((l) => { const [a, b] = l.split(/:\s*/); return '<span' + (/hors service|indisponible/i.test(b || '') ? ' class="off"' : '') + '>' + esc(a) + '</span>'; }).join('') + '</div></div>' : '') +
      '<div id="stops">' + stopsHtml(dt) + '</div>';
    const cls = load(K.form, {}).cls || '2';
    app.innerHTML = topBar({ back: '#/rames', mini: (t.label || '') + ' ' + (t.no || '') }) +
      '<div class="hd"><div class="k">' + esc(shortDate(x.q.date)) + ' · ' + esc(t.label) + ' ' + esc(t.no) + '</div>' +
      '<div class="tt">' + esc(t.dep) + '<i>→</i>' + esc(t.arr) + '</div><div class="rt">' + esc(t.from) + ' → ' + esc(t.to) + '</div>' +
      '<div class="m"><b>' + (m ? esc(m.name.replace(/ \(\d+ places\)/, '')) : 'Matériel non reconnu') + '</b><span>Plan lu ' + esc(ago(x.ts)) + '</span></div>' +
      (x.notes || []).map((n) => '<p class="note">' + esc(n) + '</p>').join('') + '</div>' +
      (tmpl ? '<p class="warn">SNCF ne fournit pas le plan de ce train : plan type du matériel annoncé.</p>' : !lay ? '<p class="warn">SNCF ne fournit pas le plan de ce train et le matériel n\'est pas reconnu.</p>' : '') + (inv ? inv.figs : '') +
      '<div class="sec"><div class="seg" role="radiogroup" aria-label="Classe">' + [['2', '2de classe'], ['1', '1re classe']].map(([v, l]) => '<button type="button" role="radio" aria-checked="' + (cls === v) + '" class="' + (cls === v ? 'on' : '') + '" data-cls="' + v + '">' + l + '</button>').join('') + '<i style="width:calc((100% - 6px) / 2);transform:translateX(' + (cls === '1' ? 100 : 0) + '%)"></i></div>' +
      (busy.on && busy.fiche === x.id ? '<p class="prog"><i></i>' + esc(busy.msg || 'Simulations…') + '</p>' : busy.err && busy.fiche === x.id ? errHtml(busy.err) : '') +
      (t.travelId ? '<button class="btn go block" data-probe="' + esc(x.id) + '"' + (busy.on ? ' disabled' : '') + '>Voir les places libres (20 s)</button><small class="hint">Simule des réservations sans paiement, puis les retire.</small>' : '<small class="hint">Train non vendu sur SNCF Connect pour ce trajet : pas de recherche de places libres.</small>') + '</div>' +
      '<div id="live">' + liveHtml(x) + '</div>' + quaiHtml(x) +
      (lay ? '<div id="rv"></div>' + inv.eqHtml : '') + extra + (lay ? inv.table : '') +
      '<div class="sec"><button class="btn text" data-delfiche="' + esc(x.id) + '">Retirer de la liste</button></div>';
    if (lay) view = PLR.render($('#rv'), { id: 'fiche-' + x.id, ts: x.ts, cls: '2', mode: 'catalog', layout: x.layout || null, material: x.layout ? undefined : m.id, forward: x.forward || fwdFromDetail(dt), free: [], notes: [], train: { label: t.label, number: t.no } }, { noHead: false });
    startLive(x);
  }

  /* ---------- Suivi en direct (fiche horaire SNCF, lecture seule) ---------- */
  const hm = (v) => { const m = /^(\d{1,2}):(\d{2})$/.exec(v || ''); return m ? +m[1] * 60 + +m[2] : null; };
  function delayOf(st) { const a = hm(st.time), b = hm(st.newTime); if (a == null || b == null) return 0; let d = b - a; if (d < -600) d += 1440; return d; }
  function stopsHtml(dt) {
    if (!dt || !dt.stops || !dt.stops.length) return '';
    return '<div class="sec"><h2>Arrêts<span>' + dt.stops.length + '</span></h2><div class="rule"></div><ol class="stops">' + dt.stops.map((st) => {
      const late = st.newTime && st.newTime !== st.time;
      return '<li' + (st.state ? ' class="now"' : '') + '><b>' + (late ? '<s>' + esc(st.time) + '</s><em>' + esc(st.newTime) + '</em>' : esc(st.time)) + '</b><span>' + esc(st.name) +
        ((st.platform || st.stop || st.info) ? '<small>' + esc([st.platform, st.stop, st.info].filter(Boolean).join(' · ')) + '</small>' : '') + '</span></li>';
    }).join('') + '</ol></div>';
  }
  function liveHtml(x) {
    const dt = x.detail;
    if (!dt || !dt.stops || !dt.stops.length || x.q.date < today()) return '';
    const first = dt.stops[0], d0 = Math.max(...dt.stops.map(delayOf));
    const here = (dt.stops.find((s) => s.here) || {}).here || '';
    const plat = dt.departure || first.platform || '';
    const msgs = (dt.messages || []).slice(0, 3);
    return '<div class="sec live"><h2>En direct<span>' + (dt.ts ? 'mis à jour ' + esc(ago(dt.ts)) : '') + '</span></h2><div class="rule"></div>' +
      '<div class="lv"><div><b class="' + (d0 > 0 ? 'late' : 'ok') + '">' + (d0 > 0 ? '+' + d0 + ' min' : 'À l\'heure') + '</b><small>' + (d0 > 0 ? 'retard annoncé' : 'aucun retard annoncé') + '</small></div>' +
      '<div><b>' + esc(plat ? plat.replace(/^Voie\s*/i, '') : '–') + '</b><small>' + (plat ? 'voie de départ · ' + esc(first.name.replace(/\s+-\s+Hall.*$/i, '')) : 'voie pas encore affichée') + '</small></div></div>' +
      (here ? '<p class="line">' + esc(here) + '</p>' : '') +
      msgs.map((m) => '<p class="' + (m.level === 'warn' ? 'warn' : 'note') + '"><b>' + esc(m.title) + '</b> ' + esc(m.text.slice(0, 220)) + '</p>').join('') +
      '<small class="hint">Infos SNCF, actualisées chaque minute tant que cette page est ouverte.</small></div>';
  }
  let liveT = null;
  function startLive(x, page, persist) {
    page = page || 'fiche'; persist = persist || (() => save(K.fiches, fiches));
    clearInterval(liveT);
    if (!ext || !x.detail || x.q.date < today() || x.q.date > tomorrow()) return;
    const tick = async () => {
      if (!cur || cur.name !== page || cur.id !== x.id || document.hidden) return;
      try {
        const d = await ask('detail', { no: x.q.no, date: x.q.date });
        if (!d.detail) return;
        x.detail = Object.assign({}, x.detail, d.detail, { composition: d.detail.composition.length ? d.detail.composition : x.detail.composition, services: d.detail.services.length ? d.detail.services : x.detail.services });
        persist();
        const a = $('#live'), b = $('#stops');
        if (a) a.innerHTML = liveHtml(x);
        if (b) b.innerHTML = stopsHtml(x.detail);
      } catch (e) { /* hors ligne : on réessaie à la minute suivante */ }
    };
    if (!x.detail.ts || Date.now() - x.detail.ts > 30000) tick();
    liveT = setInterval(tick, 60000);
  }
  const tomorrow = () => { const d = new Date(Date.now() + 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

  /* ---------- Sur le quai : position de chaque voiture depuis la tête du train ---------- */
  function carsOf(dt) {
    const out = [];
    for (const rm of (dt && dt.rames) || []) for (const c of rm.cars) out.push(c);
    return out;
  }
  // Sens de la marche au départ : voiture 1 côté tête (W) ou côté queue (E), dans la rame qui la contient
  function fwdFromDetail(dt) {
    for (const rm of (dt && dt.rames) || []) {
      const nums = rm.cars.filter((c) => /^\d+$/.test(c.n));
      if (nums.length < 2) continue;
      const lo = nums.reduce((a, c) => (+c.n < +a.n ? c : a)), hi = nums.reduce((a, c) => (+c.n > +a.n ? c : a));
      if (+lo.n % 10 === 1 || +lo.n === 1) return lo.at < hi.at ? 'W' : 'E';
    }
    return null;
  }
  function quaiHtml(x) {
    const dt = x.detail, cars = carsOf(dt), len = dt && dt.length;
    const nums = cars.filter((c) => c.n);
    if (!nums.length || !len) return '';
    const sel = nums.find((c) => c.n === (quaiSel[x.id] || '')) || nums.find((c) => +c.n === 1) || nums[0];
    const idx = nums.indexOf(sel) + 1;
    const m = Math.round(sel.at / 100);
    const strip = cars.map((c) => {
      const w = c.n ? 1 : 0.7;
      return '<span class="' + (c.n ? (c === sel ? 'car on' : 'car') : 'eng') + '" style="flex:' + w + '"' + (c.n ? ' data-quai="' + esc(c.n) + '"' : '') + '>' + (c.n ? esc(String(+c.n)) : '') + '</span>';
    }).join('');
    const plat = dt.departure || (dt.stops && dt.stops[0] && dt.stops[0].platform) || '';
    return '<div class="sec quai"><h2>Sur le quai</h2><div class="rule"></div>' +
      '<div class="qtrain"><i class="qdir">Tête du train ◀ sens de départ</i><div class="qstrip">' + strip + '</div></div>' +
      '<p class="qtxt"><b>Voiture ' + esc(String(+sel.n)) + '</b> : ' + (idx === 1 ? '1re' : idx + 'e') + ' voiture en partant de la tête, à environ <b>' + m + ' m</b> de l\'avant du train' + (len ? ' (train de ' + Math.round(len / 100) + ' m)' : '') + '.' + (plat ? ' Départ : ' + esc(plat) + '.' : '') + '</p>' +
      '<small class="hint">Touche une voiture pour la situer. SNCF ne fournit pas les repères du quai (A, B, C…) : compte à partir de l\'avant du train, côté où il part.</small></div>';
  }
  const quaiSel = {};

  async function submitFind(form) {
    const f = Object.fromEntries(new FormData(form).entries());
    f.no = String(f.no || '').replace(/\D/g, '');
    save(K.form, Object.assign(load(K.form, {}), f));
    if (!f.no || !f.date) return;
    if ((f.from && !f.to) || (!f.from && f.to)) { busy.err = 'Indique les deux gares, ou aucune.'; render(); return; }
    busy.on = true; busy.err = ''; busy.msg = 'Connexion à SNCF Connect…'; busy.fiche = null; render();
    try {
      const d = await ask('info', { no: f.no, date: f.date, from: (f.from || '').trim() || undefined, to: (f.to || '').trim() || undefined }, (p) => { busy.msg = p.msg; const el = $('.prog'); if (el) el.lastChild.textContent = p.msg; });
      const x = Object.assign({ id: f.no + '-' + f.date }, d.info);
      x.train = Object.assign({}, x.train, { from: x.train.from || x.q.from, to: x.train.to || x.q.to });
      fiches = [x].concat(fiches.filter((y) => y.id !== x.id)).slice(0, 12); save(K.fiches, fiches);
      busy.on = false; sessionStorage.setItem('pl_nav', '1'); go('#/fiche/' + encodeURIComponent(x.id), 'push');
    } catch (e) { busy.on = false; busy.err = e.message; render(); }
  }
  async function probe(id) {
    const x = fiches.find((f) => f.id === id); if (!x) return;
    const cls = load(K.form, {}).cls || '2';
    busy.on = true; busy.err = ''; busy.fiche = id; busy.msg = 'Simulations en cours…'; render();
    try {
      let shown = false;
      const keep = (sc) => { scans = [sc].concat(scans.filter((s) => s.id !== sc.id)).slice(0, 60); save(K.scans, scans); };
      const d = await ask('fast', { from: x.q.from, to: x.q.to, day: x.q.date, time: x.train.dep, travelId: x.train.travelId, no: x.q.no, cls },
        (p) => { busy.msg = p.msg; const el = $('.prog'); if (el) el.lastChild.textContent = p.msg; const rf = $('.refine b'); if (rf && p.found) rf.textContent = p.found; },
        (p) => { if (!p.scan) return; p.scan.refining = true; keep(p.scan); busy.on = false; if (!shown) { shown = true; sessionStorage.setItem('pl_nav', '1'); go('#/train/' + encodeURIComponent(p.scan.id), 'open'); } });
      busy.on = false;
      if (d.scan) {
        keep(d.scan);
        if (shown && cur && cur.name === 'train' && cur.id === d.scan.id) render();
        else { sessionStorage.setItem('pl_nav', '1'); go('#/train/' + encodeURIComponent(d.scan.id), 'open'); }
      }
    } catch (e) { busy.on = false; busy.err = e.message; render(); }
  }

  // Réglages
  function reglages() {
    const th = load(K.theme, 'auto'), dm = load(K.dir, {}), trains = Object.keys(dm);
    const seg = ['auto', 'light', 'dark'].indexOf(th);
    const ver = window.PL_VERSION || '';
    app.innerHTML = topBar({ mini: 'Réglages' }) + '<h1 class="title">Réglages</h1>' +
      '<div class="sec"><h2>Apparence</h2><div class="rule"></div><div class="set"><div><b>Thème</b><small>Automatique suit le réglage du téléphone</small></div>' +
      '<div class="seg" role="radiogroup" aria-label="Thème">' + [['auto', 'Auto'], ['light', 'Clair'], ['dark', 'Sombre']].map(([v, l]) => '<button role="radio" aria-checked="' + (th === v) + '" class="' + (th === v ? 'on' : '') + '" data-theme-set="' + v + '">' + l + '</button>').join('') + '<i style="width:calc((100% - 6px) / 3);transform:translateX(' + (seg * 100) + '%)"></i></div></div></div>' +
      '<div class="sec"><h2>Sens de la marche retenu<span>' + trains.length + '</span></h2><div class="rule"></div>' +
      (trains.length ? trains.map((n) => '<div class="set"><div><b>Train ' + esc(n) + '</b><small>Voiture 1 ' + (dm[n] === 'W' ? 'en tête' : 'en queue') + '</small></div><button class="mini-btn" data-forget="' + esc(n) + '">Oublier</button></div>').join('')
        : '<div class="set"><div><small>Indique le sens une fois sur un train : il est retenu ici pour les sondages suivants.</small></div></div>') + '</div>' +
      '<div class="sec"><h2>Données</h2><div class="rule"></div><div class="set"><div><b>' + plural(scans.length, 'sondage') + ' sur ce téléphone</b><small>Rien n\'est envoyé ailleurs</small></div>' +
      (scans.length ? '<button class="mini-btn danger" data-wipe>Tout effacer</button>' : '') + '</div></div>' +
      (APP ? '<div class="sec"><h2>SNCF Connect</h2><div class="rule"></div><div class="set"><div><b>' + (ext ? 'Connecté' : 'Connexion…') + '</b><small>Appli Android' + (window.PLAndroid && PLAndroid.version ? ' · version ' + esc(PLAndroid.version()) : '') + '</small></div><button class="mini-btn" data-sncf>Ouvrir</button></div>' +
        '<a class="lnk" href="#/aide"><span>Utilisation<small>Ce que fait l\'appli et ses limites</small></span>' + I.chev + '</a></div>' :
      '<div class="sec"><h2>Extension</h2><div class="rule"></div><div class="set"><div><b>' + (ext ? 'Connectée' : 'Non détectée') + '</b><small>Firefox Nightly sur Android' + (ver ? ' · version ' + esc(ver) : '') + '</small></div><a class="arrow" href="places-libres.xpi">' + I.dl + 'Télécharger</a></div>' +
      '<a class="lnk" href="#/aide"><span>Installation et utilisation<small>Les étapes, ce que fait l\'extension et ses limites</small></span>' + I.chev + '</a></div>') +
      '<div class="sec prose"><h2>À propos</h2><div class="rule" style="margin-bottom:12px"></div><p>Places libres est un outil privé. Il lit les plans SNCF Connect et, en 2de INOUI et Intercités, simule quelques réservations sans paiement pour repérer des places libres, puis les retire.</p><p>Plans et 3D relevés sur SNCF Connect et sur des photos d\'intérieur publiques.</p></div>';
  }

  // Aide
  function aide() {
    if (APP) {
      app.innerHTML = topBar({ back: '#/reglages', mini: 'Utilisation' }) + '<h1 class="title">Utilisation</h1><p class="lead">L\'appli interroge SNCF Connect à ta place, sans compte et sans paiement.</p>' +
        '<ol class="steps"><li><b>Cherche ton train</b><small>Un trajet et une date, ou directement le numéro du train.</small></li>' +
        '<li><b>Touche le train</b><small>En 20 secondes, l\'appli relève les places libres et les montre sur le plan, en liste ou en 3D.</small></li>' +
        '<li><b>Filtre</b><small>Fenêtre, couloir, sens de la marche, carré entièrement libre, 2 places côte à côte…</small></li>' +
        '<li><b>Si SNCF demande une vérification « robot »</b><small>Touche « Faire la vérification », réponds-y, puis « Terminé ».</small></li></ol>' +
        '<div class="sec prose"><h2>Ce que ça fait vraiment</h2><div class="rule" style="margin-bottom:12px"></div>' +
        '<p><b>OUIGO et 1re INOUI :</b> plan officiel SNCF, toutes les places libres.</p>' +
        '<p><b>2de INOUI et Intercités :</b> SNCF ne publie pas de plan. L\'appli simule des réservations (panier, sans paiement), relève les places attribuées puis les retire du panier. Elle en trouve une partie, pas forcément toutes.</p>' +
        '<p>Une place libre l\'est au moment de la recherche et pour ton trajet. Appli non officielle, à usage personnel.</p></div>';
      return;
    }
    app.innerHTML = topBar({ back: '#/reglages', mini: 'Installation' }) + '<h1 class="title">Installation</h1><p class="lead">Une fois, sur ton téléphone Android. Compte une dizaine de minutes.</p>' +
      '<ol class="steps"><li><b>Installe Firefox Nightly</b><small>Depuis le Play Store, gratuit. C\'est la version de Firefox qui accepte les extensions personnelles.</small></li>' +
      '<li><b>Autorise l\'extension</b><small>Ouvre <code>about:config</code>, cherche <code>xpinstall.signatures.required</code> et passe-le à false.</small></li>' +
      '<li><b>Télécharge l\'extension depuis Nightly</b><small style="margin:10px 0 8px"><a class="btn go" href="places-libres.xpi">' + I.dl + 'Télécharger l\'extension</a></small><small>Si rien ne se passe : Paramètres, À propos de Firefox Nightly, touche 5 fois le logo, puis Paramètres, « Installer l\'extension depuis un fichier ».</small></li>' +
      '<li><b>Accepte les accès</b><small>À sncf-connect.com et à cette appli, pour y envoyer les sondages.</small></li>' +
      '<li><b>Ajoute l\'appli à l\'écran d\'accueil</b><small>Menu ⋮ de Nightly, « Ajouter à l\'écran d\'accueil ».</small></li></ol>' +
      '<div class="sec"><h2>Utilisation</h2><div class="rule" style="margin-bottom:16px"></div><ol class="steps">' +
      '<li><b>Cherche ton trajet sur SNCF Connect</b><small>Comme d\'habitude, jusqu\'à la liste des trains.</small></li>' +
      '<li><b>Touche le bouton Places, puis ton train</b><small>Le bouton passe au vert quand la recherche est captée.</small></li>' +
      '<li><b>Choisis ce que tu cherches</b><small>Fenêtre, carré, sens de la marche… puis « Trouver les places libres ».</small></li>' +
      '<li><b>Indique le sens de la marche une fois</b><small>Il est retenu pour ce numéro de train.</small></li></ol></div>' +
      '<div class="sec prose"><h2>Ce que ça fait vraiment</h2><div class="rule" style="margin-bottom:12px"></div>' +
      '<p><b>OUIGO et 1re INOUI :</b> plan officiel complet, toutes les places libres.</p>' +
      '<p><b>2de INOUI et Intercités :</b> SNCF ne donne aucun plan. L\'extension simule quelques réservations (panier, sans paiement), relève les places attribuées puis les retire. Jamais plus de 16 places bloquées, quelques secondes.</p>' +
      '<p>Une place libre l\'est au moment du sondage et pour ton trajet. Une place grise n\'est pas forcément occupée : elle n\'a pas été sondée.</p></div>';
  }

  /* ---------- Élément partagé : la ligne du train devient l'en-tête du détail ---------- */
  function shared(onDetail, btn) {
    if (!document.startViewTransition) return;
    const root = onDetail ? app : btn;
    if (!root) return;
    root.querySelectorAll('[data-vt]').forEach((el) => { el.style.viewTransitionName = 'vt-' + el.dataset.vt; });
  }

  /* ---------- Événements ---------- */
  app.addEventListener('click', (e) => {
    const t = e.target.closest('[data-smode],[data-scls],[data-sug],[data-strain],[data-sncf],[data-quai],[data-cmp-go],[data-cmp-open],[data-trip],[data-tscan],[data-tcls],[data-deltrip],[data-train],[data-mat],[data-fiche],[data-probe],[data-delfiche],[data-cls],[data-back],[data-del],[data-theme-set],[data-forget],[data-wipe]');
    if (!t) return;
    const d = t.dataset;
    if (d.train) { sessionStorage.setItem('pl_nav', '1'); lastOpen = d.train; shared(false, t); go('#/train/' + encodeURIComponent(d.train), 'open'); }
    else if (d.trip) { sessionStorage.setItem('pl_nav', '1'); go('#/voyage/' + encodeURIComponent(d.trip), 'push'); }
    else if (d.tscan) scanTrip(d.tscan);
    else if (d.tcls) { const x = trips.find((v) => v.id === cur.id); if (x) { x.cls = d.tcls; save(K.trips, trips); render(); } }
    else if (d.deltrip) {
      if (armed !== 'deltrip') { armed = 'deltrip'; t.textContent = 'Toucher à nouveau pour supprimer'; return; }
      trips = trips.filter((x) => x.id !== d.deltrip); save(K.trips, trips); go('#/voyages', 'pop');
    }
    else if (d.mat) { sessionStorage.setItem('pl_nav', '1'); go('#/rame/' + encodeURIComponent(d.mat), 'push'); }
    else if (d.smode) { const f = $('#srch'); if (f) readSrch(f); srch.mode = d.smode; srch.err = ''; saveSrch(); render(); }
    else if (d.scls) { const f = $('#srch'); if (f) readSrch(f); srch.cls = d.scls; saveSrch(); render(); }
    else if (d.sug) { const [f, i] = d.sug.split('|'); const x = srch.sug && srch.sug.list[+i]; if (x) { srch[f] = x; srch[f + 'Txt'] = x.label; } srch.sug = null; const inp = $('#srch [data-ac="' + f + '"]'); if (inp) inp.value = x ? x.label : inp.value; redrawSug(); saveSrch(); }
    else if (d.strain) { const x = srch.list && srch.list[+d.strain]; if (x && !srch.busy) runFast({ from: srch.from || srch.fromTxt, to: srch.to || srch.toTxt, day: srch.date || today(), time: x.dep, travelId: x.travelId, no: x.no, cls: srch.cls }); }
    else if (d.sncf != null) { try { window.PLAndroid && PLAndroid.showSncf(); } catch (er) { /* */ } }
    else if (d.quai) { if (cur && cur.name === 'fiche') { quaiSel[cur.id] = d.quai; const x = fiches.find((f) => f.id === cur.id); const el = $('.quai'); if (x && el) el.outerHTML = quaiHtml(x); } }
    else if (d.cmpOpen) { openCompared(d.cmpOpen); }
    else if (d.fiche) { busy.err = ''; sessionStorage.setItem('pl_nav', '1'); go('#/fiche/' + encodeURIComponent(d.fiche), 'push'); }
    else if (d.probe) { if (!busy.on) probe(d.probe); }
    else if (d.cls) {
      save(K.form, Object.assign(load(K.form, {}), { cls: d.cls }));
      const seg = t.parentElement, i = [...seg.querySelectorAll('button')].indexOf(t);
      seg.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b === t); b.setAttribute('aria-checked', b === t); });
      seg.querySelector('i').style.transform = 'translateX(' + (i * 100) + '%)';
    }
    else if (d.delfiche) {
      if (armed !== 'delfiche') { armed = 'delfiche'; t.textContent = 'Toucher à nouveau pour retirer'; return; }
      fiches = fiches.filter((x) => x.id !== d.delfiche); save(K.fiches, fiches); go('#/rames', 'pop');
    }
    else if (d.back) back(d.back);
    else if (d.del) {
      if (armed !== 'del') { armed = 'del'; t.textContent = 'Toucher à nouveau pour supprimer'; return; }
      scans = scans.filter((x) => x.id !== d.del); save(K.scans, scans); window.postMessage({ __plx: 'del', id: d.del }, location.origin); go('#/', 'close');
    }
    else if (d.themeSet) {
      save(K.theme, d.themeSet); applyTheme();
      const seg = t.parentElement, i = [...seg.querySelectorAll('button')].indexOf(t);
      seg.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b === t); b.setAttribute('aria-checked', b === t); });
      seg.querySelector('i').style.transform = 'translateX(' + (i * 100) + '%)';
    }
    else if (d.forget) { const m = load(K.dir, {}); delete m[d.forget]; save(K.dir, m); render(); }
    else if ('wipe' in d) {
      if (armed !== 'wipe') { armed = 'wipe'; t.classList.add('armed'); t.textContent = 'Confirmer'; return; }
      for (const s of scans) window.postMessage({ __plx: 'del', id: s.id }, location.origin);
      scans = []; save(K.scans, scans); render();
    }
  });
  app.addEventListener('change', (e) => {
    const sel = e.target.closest && e.target.closest('[data-leg]'); if (!sel || !cur || cur.name !== 'voyage') return;
    const x = trips.find((v) => v.id === cur.id); if (!x || !x.detail) return;
    const name = cleanSt(x.detail.stops[+sel.value].name);
    if (sel.dataset.leg === 'from') x.from = name; else x.to = name;
    x.last = null; x.scanId = null;                 // autre tronçon : l'ancien scan ne vaut plus
    save(K.trips, trips); render();
  });
  app.addEventListener('input', (e) => { if (e.target.dataset && e.target.dataset.ac) onAc(e.target); });
  app.addEventListener('submit', (e) => { if (e.target.id === 'srch') { e.preventDefault(); if (!srch.busy && !busy.on) submitSrch(e.target); return; } if (e.target.id === 'trip') { e.preventDefault(); if (!tbusy.on) submitTrip(e.target); return; }
    if (e.target.id === 'find') { e.preventDefault(); if (!busy.on) submitFind(e.target); } else if (e.target.id === 'cmp') { e.preventDefault(); if (!cbusy.on && !busy.on) submitCmp(e.target); } });
  document.querySelector('nav.tabs').addEventListener('click', (e) => {
    const a = e.target.closest('a'); if (!a) return;
    if (a.getAttribute('href') === location.hash || (a.getAttribute('href') === '#/' && !location.hash)) { e.preventDefault(); window.scrollTo({ top: 0, behavior: reduce.matches ? 'auto' : 'smooth' }); }
  });
  addEventListener('scroll', () => { const top = $('#top'); if (top) top.classList.toggle('scrolled', scrollY > 30); }, { passive: true });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (cur.name === 'train' || cur.name === 'rame' || cur.name === 'fiche') render(); });

  fetch('version.json').then((r) => r.json()).then((v) => { window.PL_VERSION = v.version; }).catch(() => {});
  const st = document.createElement('style'); st.textContent = PLR.CSS; document.head.appendChild(st);
  if (!APP && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  render();
})();
