/* Places libres – appli (historique des sondages faits par l'extension, consultable hors ligne). */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const main = $('#main');
  const LKEY = 'pl_scans', DKEY = 'pl_dir';
  let tab = 'scans', open = null, ext = false, demo = null;
  let scans = load();

  function load() { try { return JSON.parse(localStorage.getItem(LKEY) || '[]'); } catch (e) { return []; } }
  function store() { try { localStorage.setItem(LKEY, JSON.stringify(scans, (k, v) => (k[0] === '_' ? undefined : v))); } catch (e) { /* */ } }
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function ago(ts) {
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return "à l'instant"; if (m < 60) return 'il y a ' + m + ' min';
    const h = Math.round(m / 60); if (h < 24) return 'il y a ' + h + ' h';
    return new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  }
  const dirMem = () => { try { return JSON.parse(localStorage.getItem(DKEY) || '{}'); } catch (e) { return {}; } };

  // Données venant de l'extension (relais pwa-bridge.js)
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.__plx !== 'scans') return;
    ext = true;
    const byId = new Map(scans.map((s) => [s.id, s]));
    for (const s of e.data.scans || []) byId.set(s.id, Object.assign(byId.get(s.id) || {}, s));
    scans = [...byId.values()].sort((a, b) => b.ts - a.ts).slice(0, 60);
    store();
    if (!open) draw();
  });
  window.postMessage({ __plx: 'req' }, location.origin);

  function onChange(sc) {
    if (sc.forwardManual && sc.train && sc.train.number && !sc.demo) {
      const m = dirMem(); m[sc.train.number] = sc.forwardManual;
      try { localStorage.setItem(DKEY, JSON.stringify(m)); } catch (e) { /* */ }
    }
    if (!sc.demo) { store(); window.postMessage({ __plx: 'upd', scan: JSON.parse(JSON.stringify(sc, (k, v) => (k[0] === '_' ? undefined : v))) }, location.origin); }
  }

  function scanCard(s) {
    const age = Date.now() - s.ts;
    const fresh = age < 30 * 60000;
    const t = s.train || {};
    return '<button class="card scan" data-id="' + esc(s.id) + '"><div class="row"><b>' + esc(t.depTime) + ' → ' + esc(t.arrTime) + '</b><span class="muted">' + esc(ago(s.ts)) + '</span></div>' +
      '<div class="muted">' + esc(t.date) + ' · ' + esc(t.label) + ' ' + esc(t.number) + ' · ' + (s.cls === '1' ? '1re' : '2de') + '</div>' +
      '<div class="muted">' + esc(t.dep) + ' → ' + esc(t.arr) + '</div>' +
      '<div style="margin-top:4px"><span class="pill g">' + esc(PLR.summary(s)) + '</span>' + (fresh || s.demo ? '' : '<span class="pill o">à refaire avant de t\'asseoir</span>') + '</div></button>';
  }

  function showScan(s) {
    open = s;
    if (!s.forwardManual && !s.forward && s.train && dirMem()[s.train.number]) { s.forwardManual = dirMem()[s.train.number]; s.forwardSaved = true; }
    const t = s.train || {};
    if (s.mode === 'catalog') {
      main.innerHTML = '<button class="btn back" id="back">‹ Retour</button><div id="rv"></div>';
      PLR.render($('#rv'), s, { onChange });
      $('#back').onclick = () => { open = null; draw(); };
      window.scrollTo(0, 0);
      return;
    }
    main.innerHTML = '<button class="btn back" id="back">‹ Retour</button>' +
      '<h2>' + esc(t.depTime) + ' → ' + esc(t.arrTime) + ' · ' + esc(t.label) + ' ' + esc(t.number) + ' · ' + (s.cls === '1' ? '1re' : '2de') + '</h2>' +
      '<div class="muted">' + esc(t.date) + ' · ' + esc(t.dep) + ' → ' + esc(t.arr) + ' · sondé ' + esc(ago(s.ts)) + '</div>' +
      (s.notes || []).map((n) => '<div class="warn">' + esc(n) + '</div>').join('') +
      (Date.now() - s.ts > 30 * 60000 && !s.demo ? '<div class="warn"><b>Sondage ancien :</b> refais-le sur SNCF Connect juste avant de t\'asseoir, des places ont pu être vendues.</div>' : '') +
      '<div id="rv"></div>' + (s.demo ? '' : '<p><button class="btn" id="del">Supprimer ce sondage</button></p>');
    PLR.render($('#rv'), s, { onChange });
    $('#back').onclick = () => { open = null; draw(); };
    const d = $('#del');
    if (d) d.onclick = () => { scans = scans.filter((x) => x.id !== s.id); store(); window.postMessage({ __plx: 'del', id: s.id }, location.origin); open = null; draw(); };
    window.scrollTo(0, 0);
  }

  async function draw() {
    document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    if (tab === 'scans') {
      let h = '';
      if (!ext) h += '<div class="warn">Extension non détectée sur ce navigateur. Les sondages se font sur SNCF Connect avec l\'extension (onglet <b>Installer</b>). Ceux déjà reçus restent consultables ici hors ligne.</div>';
      if (!scans.length) h += '<div class="card"><b>Aucun sondage pour l\'instant.</b><p class="muted">Sur SNCF Connect (dans Firefox Nightly) : fais ta recherche, touche le bouton 🪑 Places, choisis ton train. Le résultat arrive ici automatiquement.</p><a class="btn p" href="https://www.sncf-connect.com/" target="_blank" rel="noopener">Ouvrir SNCF Connect</a></div>';
      h += scans.map(scanCard).join('');
      main.innerHTML = h;
    } else if (tab === 'demo') {
      const ms = window.PL_MATERIALS || [];
      main.innerHTML = '<p class="muted">Plans relevés sur SNCF Connect (numérotation actuelle à 3 chiffres). Ils servent aussi de plan de secours quand SNCF n\'en fournit pas.</p>' +
        ms.map((m) => '<button class="card scan" data-mat="' + esc(m.id) + '"><div class="row"><b>' + esc(m.name) + '</b><span class="pill">' + m.total + ' pl.</span></div>' +
          '<div class="muted">' + esc(m.operator) + ' · ' + m.coaches.length + ' voitures' + (m.first ? ' · ' + m.first + ' en 1re, ' + m.second + ' en 2de' : ' · classe unique') + '</div>' +
          '<div class="muted">' + esc(m.note) + '</div></button>').join('');
    } else {
      main.innerHTML = `<div class="card"><h2>Installer (Android, une seule fois)</h2><ol>
<li>Installe <b>Firefox Nightly</b> depuis le Play Store (gratuit).</li>
<li>Dans Nightly, tape <code>about:config</code> dans la barre d'adresse, cherche <code>xpinstall.signatures.required</code> et passe-le à <b>false</b>.</li>
<li>Toujours dans Nightly, ouvre cette page et touche : <a class="btn p" href="places-libres.xpi">Télécharger l'extension</a><br><span class="muted">Si l'installation ne se propose pas : Paramètres → À propos de Firefox Nightly → touche 5 fois le logo → reviens dans Paramètres → « Installer l'extension depuis un fichier » → choisis <code>places-libres.xpi</code> dans Téléchargements.</span></li>
<li>Accepte l'accès à <b>sncf-connect.com</b> et à cette appli.</li>
<li>Option : menu ⋮ → « Ajouter à l'écran d'accueil » sur cette page pour retrouver l'historique.</li></ol></div>
<div class="card"><h2>Utilisation</h2><ol>
<li>Sur <b>sncf-connect.com</b> (dans Nightly), lance ta recherche de trajet comme d'habitude (pas besoin de te connecter).</li>
<li>Touche le bouton rond <b>🪑 Places</b> (il devient vert quand une recherche est captée), puis ton train.</li>
<li>Choisis la classe et ce que tu cherches (fenêtre, salle haute, carré…), puis <b>Trouver les places libres</b>.</li>
<li>Indique une fois si la <b>voiture 1 est en tête ou en queue</b> : c'est retenu pour ce numéro de train.</li></ol></div>
<div class="card"><h2>Ce que ça fait vraiment</h2>
<p class="muted"><b>OUIGO</b> : plan officiel complet, toutes les places libres. <b>1re INOUI</b> : idem. <b>2de INOUI / Intercités</b> : SNCF ne donne aucun plan ; l'extension simule quelques réservations (ajout au panier sans paiement), relève les places attribuées puis les retire du panier. Elle ne bloque jamais plus de 16 places, quelques secondes.</p>
<p class="muted">Une place « libre » l'est au moment du sondage et pour ton trajet (gare A → B). Elle peut être vendue ensuite : refais le sondage juste avant de t'asseoir. Les places grises ne sont pas forcément occupées : elles n'ont simplement pas été sondées.</p>
<p class="muted">Le sens de la marche n'est pas fourni par SNCF : tu l'indiques une fois par train (voiture 1 en tête ou en queue).</p></div>`;
    }
  }

  document.querySelector('nav').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (!b) return; tab = b.dataset.tab; open = null; draw(); });
  main.addEventListener('click', (e) => {
    const mt = e.target.closest('.scan[data-mat]');
    if (mt) {
      const m = (window.PL_MATERIALS || []).find((x) => x.id === mt.dataset.mat);
      if (m) showScan({ id: 'cat-' + m.id, demo: true, ts: Date.now(), cls: '2', mode: 'catalog', material: m.id, layout: null, free: [], notes: [], train: { label: m.name, number: '', depTime: '', arrTime: '', date: 'Plan type', dep: m.operator, arr: m.total + ' places' } });
      return;
    }
    const c = e.target.closest('.scan[data-id]');
    if (!c) return;
    const s = scans.find((x) => x.id === c.dataset.id) || (demo || []).find((x) => x.id === c.dataset.id);
    if (s) showScan(s);
  });
  const st = document.createElement('style'); st.textContent = PLR.CSS; document.head.appendChild(st);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  draw();
})();
