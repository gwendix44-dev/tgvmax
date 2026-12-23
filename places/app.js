/* Places libres – appli : trains sondés, détail (plan, 3D, places), catalogue des rames, réglages et aide.
   Navigation par hash (#/, #/train/<id>, #/rames, #/rame/<id>, #/reglages, #/aide) avec View Transitions. */
(() => {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const app = $('#app');
  const K = { scans: 'pl_scans', dir: 'pl_dir', theme: 'pl_theme' };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let ext = false, view = null, armed = null, lastOpen = null;
  const scroll = {};                       // position de défilement par page

  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v, (kk, vv) => (kk[0] === '_' ? undefined : vv))); } catch (e) { /* stockage indisponible */ } };
  let scans = load(K.scans, []);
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

  /* ---------- Routeur ---------- */
  function route() {
    const p = (location.hash.replace(/^#\/?/, '') || '').split('/');
    if (p[0] === 'train' && p[1]) return { name: 'train', id: decodeURIComponent(p[1]), tab: 'trains', depth: 1 };
    if (p[0] === 'rames') return { name: 'rames', tab: 'rames', depth: 0 };
    if (p[0] === 'rame' && p[1]) return { name: 'rame', id: decodeURIComponent(p[1]), tab: 'rames', depth: 1 };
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
    const page = { home, train, rames, rame, reglages, aide }[r.name];
    page(r);
    const top = $('#top');
    if (top) top.classList.toggle('scrolled', scrollY > 30);
  }

  // Accueil : tableau des départs sondés
  function home() {
    let h = topBar({ mini: 'Mes trains' }) + '<h1 class="title">Mes trains</h1>';
    if (!scans.length) {
      h += '<div class="empty">' + EMPTY_ART + '<h3>Aucun train sondé</h3><p>Sur SNCF Connect, lance ta recherche, touche le bouton Places puis ton train. Les places libres arrivent ici et restent consultables hors ligne.</p>' +
        '<a class="btn go block" href="https://www.sncf-connect.com/" target="_blank" rel="noopener">Ouvrir SNCF Connect ' + I.out + '</a></div>';
    } else {
      h += '<p class="lead">Places libres relevées sur SNCF Connect, de la plus récente à la plus ancienne.</p><div class="rule"></div>';
      h += scans.map((s) => {
        const t = s.train || {}, n = (s.free || []).length, old = Date.now() - s.ts > 30 * 60000;
        return '<button class="dep' + (old ? ' old' : '') + '" data-train="' + esc(s.id) + '">' +
          '<span class="t" data-vt="time">' + esc(t.depTime) + '<small>' + esc(t.date) + '</small></span>' +
          '<span class="w"><b data-vt="route">' + esc(t.arr) + '</b><span>' + esc(t.label) + ' ' + esc(t.number) + ' · depuis ' + esc(t.dep) + '</span><span><em>' + (old ? 'Sondé ' + esc(ago(s.ts)) + ', à refaire' : 'Sondé ' + esc(ago(s.ts))) + '</em></span></span>' +
          '<span class="f"><b>' + n + '</b><small>' + (n > 1 ? 'libres' : 'libre') + '</small></span></button>';
      }).join('');
    }
    h += '<p class="status' + (ext ? ' on' : '') + '"><i></i>' + (ext ? 'Extension connectée sur ce navigateur' : 'Extension non détectée sur ce navigateur · <a href="#/aide">Installer</a>') + '</p>';
    app.innerHTML = h;
    if (lastOpen && document.documentElement.dataset.nav === 'close') shared(false, app.querySelector('[data-train="' + CSS.escape(lastOpen) + '"]'));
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

  // Catalogue des rames
  function seatsOf(co) { return co.decks.reduce((a, d) => a + PLR.analyzeDeck(d).length, 0); }
  function rames() {
    const ms = MATS();
    app.innerHTML = topBar({ mini: 'Rames' }) + '<h1 class="title">Rames</h1><p class="lead">Les plans relevés voiture par voiture sur SNCF Connect. Ils servent aussi de plan de secours quand SNCF n\'en fournit pas.</p><div class="rule"></div>' +
      ms.map((m) => '<button class="mat" data-mat="' + esc(m.id) + '"><span class="r"><b>' + esc(m.name.replace(/ \(\d+ places\)/, '')) + '</b><span class="c">' + m.total + '<small>places</small></span></span>' +
        '<span>' + esc(m.operator) + ' · ' + plural(m.coaches.length, 'voiture') + (m.first ? ' · ' + m.first + ' en 1re' : ' · classe unique') + '</span>' +
        '<span class="ms">' + (PLR.strip ? PLR.strip(m) : '') + '</span></button>').join('');
  }
  function rame(r) {
    const m = MATS().find((x) => x.id === r.id);
    if (!m) { go('#/rames', 'pop'); return; }
    const pal = window.PL3D && PL3D.PAL[PL3D.PAL_OF[m.id]];
    const rows = m.coaches.map((c) => '<tr><td>' + esc(c.n) + '</td><td>' + (c.decks.length ? (/OUIGO/.test(m.operator) ? 'Classe unique' : String(c.cls) === '1' ? '1re classe' : '2de classe') + (c.decks.length > 1 ? ' · 2 salles' : '') : 'Voiture-bar') + '</td><td class="n">' + (c.decks.length ? seatsOf(c) : '–') + '</td></tr>').join('');
    app.innerHTML = topBar({ back: '#/rames', mini: m.name }) +
      '<h1 class="title" style="font-size:34px">' + esc(m.name.replace(/ \(\d+ places\)/, '')) + '</h1><p class="lead" style="margin-bottom:0">' + esc(m.operator) + (pal ? ' · ' + esc(pal.label) : '') + '</p>' +
      '<div class="figs"><div><b>' + m.total + '</b><small>places</small></div><div><b>' + (m.first || '–') + '</b><small>en 1re</small></div><div><b>' + (m.total - (m.first || 0)) + '</b><small>' + (m.first ? 'en 2de' : 'classe unique') + '</small></div><div><b>' + m.coaches.length + '</b><small>voitures</small></div></div>' +
      '<div id="rv"></div>' +
      '<div class="sec"><h2>Voiture par voiture</h2><table class="co"><thead><tr><th>Voiture</th><th>Aménagement</th><th class="n">Places</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    view = PLR.render($('#rv'), { id: 'cat-' + m.id, demo: true, ts: Date.now(), cls: '2', mode: 'catalog', material: m.id, layout: null, free: [], notes: [], train: { label: m.name } }, { noHead: true });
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
      '<div class="sec"><h2>Extension</h2><div class="rule"></div><div class="set"><div><b>' + (ext ? 'Connectée' : 'Non détectée') + '</b><small>Firefox Nightly sur Android' + (ver ? ' · version ' + esc(ver) : '') + '</small></div><a class="arrow" href="places-libres.xpi">' + I.dl + 'Télécharger</a></div>' +
      '<a class="lnk" href="#/aide"><span>Installation et utilisation<small>Les étapes, ce que fait l\'extension et ses limites</small></span>' + I.chev + '</a></div>' +
      '<div class="sec prose"><h2>À propos</h2><div class="rule" style="margin-bottom:12px"></div><p>Places libres est un outil privé. Il lit les plans SNCF Connect et, en 2de INOUI et Intercités, simule quelques réservations sans paiement pour repérer des places libres, puis les retire.</p><p>Plans et 3D relevés sur SNCF Connect et sur des photos d\'intérieur publiques.</p></div>';
  }

  // Aide
  function aide() {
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
    const t = e.target.closest('[data-train],[data-mat],[data-back],[data-del],[data-theme-set],[data-forget],[data-wipe]');
    if (!t) return;
    const d = t.dataset;
    if (d.train) { sessionStorage.setItem('pl_nav', '1'); lastOpen = d.train; shared(false, t); go('#/train/' + encodeURIComponent(d.train), 'open'); }
    else if (d.mat) { sessionStorage.setItem('pl_nav', '1'); go('#/rame/' + encodeURIComponent(d.mat), 'push'); }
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
  document.querySelector('nav.tabs').addEventListener('click', (e) => {
    const a = e.target.closest('a'); if (!a) return;
    if (a.getAttribute('href') === location.hash || (a.getAttribute('href') === '#/' && !location.hash)) { e.preventDefault(); window.scrollTo({ top: 0, behavior: reduce.matches ? 'auto' : 'smooth' }); }
  });
  addEventListener('scroll', () => { const top = $('#top'); if (top) top.classList.toggle('scrolled', scrollY > 30); }, { passive: true });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (cur.name === 'train' || cur.name === 'rame') render(); });

  fetch('version.json').then((r) => r.json()).then((v) => { window.PL_VERSION = v.version; }).catch(() => {});
  const st = document.createElement('style'); st.textContent = PLR.CSS; document.head.appendChild(st);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  render();
})();
