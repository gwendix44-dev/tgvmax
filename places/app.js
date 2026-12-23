/* Places libres – appli (historique des sondages faits par l'extension, consultable hors ligne, plans des rames). */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const main = $('#main');
  const LKEY = 'pl_scans', DKEY = 'pl_dir';
  const TABS = ['scans', 'demo', 'install'];
  let tab = 'scans', open = null, ext = false, view = null;
  let scans = load();
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const EASE = 'cubic-bezier(.23,1,.32,1)';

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
  const ICON = {
    back: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    info: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
    warn: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l9.5 16.5h-19z"/><path d="M12 10v4M12 17h.01"/></svg>',
    ext: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    dl: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12M6 11l6 6 6-6M5 20h14"/></svg>',
  };
  const callout = (kind, html) => '<div class="callout ' + kind + '">' + ICON[kind === 'warn' ? 'warn' : 'info'] + '<div>' + html + '</div></div>';

  /* Transition de vue : seulement pour « ouvrir » / « revenir » (occasionnel). Les onglets changent sans animation. */
  function swap(html, dir) {
    main.innerHTML = html;
    if (!dir || !main.animate) return;
    const enter = dir === 'push';
    main.animate(reduce.matches || !enter
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
    { duration: enter ? 220 : 160, easing: EASE });
  }

  // Données venant de l'extension (relais pwa-bridge.js)
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.__plx !== 'scans') return;
    ext = true;
    const byId = new Map(scans.map((s) => [s.id, s]));
    for (const s of e.data.scans || []) byId.set(s.id, Object.assign(byId.get(s.id) || {}, s));
    scans = [...byId.values()].sort((a, b) => b.ts - a.ts).slice(0, 60);
    store();
    if (!open && tab === 'scans') draw();
  });
  window.postMessage({ __plx: 'req' }, location.origin);

  function onChange(sc) {
    if (sc.forwardManual && sc.train && sc.train.number && !sc.demo) {
      const m = dirMem(); m[sc.train.number] = sc.forwardManual;
      try { localStorage.setItem(DKEY, JSON.stringify(m)); } catch (e) { /* */ }
    }
    if (!sc.demo) { store(); window.postMessage({ __plx: 'upd', scan: JSON.parse(JSON.stringify(sc, (k, v) => (k[0] === '_' ? undefined : v))) }, location.origin); }
  }

  const clsLabel = (s) => (/ouigo/i.test((s.train && s.train.label) || '') ? 'OUIGO' : s.cls === '1' ? '1re' : '2de');

  function scanCard(s) {
    const fresh = Date.now() - s.ts < 30 * 60000;
    const t = s.train || {};
    const n = (s.free || []).length;
    return '<button class="card press scan" data-id="' + esc(s.id) + '">' +
      '<div class="row"><div class="time num">' + esc(t.depTime) + '<i>→</i>' + esc(t.arrTime) + '</div><span class="age">' + esc(ago(s.ts)) + '</span></div>' +
      '<div class="meta">' + esc(t.date) + ' · ' + esc(t.label) + ' <span class="num">' + esc(t.number) + '</span></div>' +
      '<div class="route"><span class="dot"></span>' + esc(t.dep) + '<span class="ln"></span><span class="dot" style="background:var(--brand)"></span>' + esc(t.arr) + '</div>' +
      '<div class="foot"><span class="pill g num">' + n + ' libre' + (n > 1 ? 's' : '') + '</span><span class="pill b">' + clsLabel(s) + '</span>' +
      (s.mode === 'map' ? '<span class="pill">plan complet</span>' : '<span class="pill">sondage</span>') +
      (fresh ? '' : '<span class="pill o">à refaire avant de t\'asseoir</span>') + '</div></button>';
  }

  function showScan(s, dir) {
    open = s;
    if (!s.forwardManual && !s.forward && s.train && dirMem()[s.train.number]) { s.forwardManual = dirMem()[s.train.number]; s.forwardSaved = true; }
    const t = s.train || {};
    const back = '<button class="iconbtn" id="back" aria-label="Retour">' + ICON.back + '</button>';
    if (view) { view.destroy(); view = null; }
    if (s.mode === 'catalog') {
      swap('<div class="bar">' + back + '<div><h2>' + esc(t.label) + '</h2><div class="meta">Plan type · ' + esc(t.arr) + '</div></div></div><div id="rv"></div>', dir);
    } else {
      swap('<div class="bar">' + back + '<div><h2 class="num">' + esc(t.depTime) + ' → ' + esc(t.arrTime) + ' · ' + esc(t.label) + ' ' + esc(t.number) + '</h2>' +
        '<div class="meta">' + esc(t.date) + ' · ' + esc(t.dep) + ' → ' + esc(t.arr) + ' · ' + clsLabel(s) + ' · sondé ' + esc(ago(s.ts)) + '</div></div></div>' +
        (Date.now() - s.ts > 30 * 60000 && !s.demo ? callout('warn', '<b>Sondage ancien.</b> Refais-le sur SNCF Connect juste avant de t\'asseoir : des places ont pu être vendues.') : '') +
        (s.notes || []).map((n) => callout('info', esc(n))).join('') +
        '<div id="rv"></div>' + (s.demo ? '' : '<p style="margin-top:18px"><button class="btn block danger" id="del">Supprimer ce sondage</button></p>'), dir);
    }
    view = PLR.render($('#rv'), s, { onChange });
    $('#back').onclick = () => { open = null; draw('back'); };
    const d = $('#del');
    if (d) d.onclick = () => { scans = scans.filter((x) => x.id !== s.id); store(); window.postMessage({ __plx: 'del', id: s.id }, location.origin); open = null; draw('back'); };
    window.scrollTo(0, 0);
  }

  function draw(dir) {
    if (view) { view.destroy(); view = null; }
    document.querySelectorAll('.seg button').forEach((b) => { b.classList.toggle('on', b.dataset.tab === tab); b.setAttribute('aria-selected', b.dataset.tab === tab); });
    $('.seg .thumb').style.transform = 'translateX(' + (TABS.indexOf(tab) * 100) + '%)';
    let h = '';
    if (tab === 'scans') {
      if (!ext && scans.length) h += callout('info', 'Extension non détectée sur ce navigateur. Les sondages déjà reçus restent consultables hors ligne.');
      if (!scans.length) {
        h += '<div class="card empty"><svg width="64" height="64" viewBox="0 0 64 64" fill="none"><rect x="8" y="10" width="48" height="44" rx="12" fill="#e8eefa"/><path d="M24 20v15a3 3 0 0 0 3 3h11l3 8" stroke="#0b3d91" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M24 38l-2 8M29 28h9" stroke="#0b3d91" stroke-width="3.5" stroke-linecap="round"/><circle cx="46" cy="44" r="8" fill="#16a05d"/><path d="M42.5 44l2.5 2.5 4.5-5" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
          '<h3>Aucun sondage pour l\'instant</h3><p>Sur SNCF Connect, fais ta recherche, touche le bouton <b>Places</b> puis ton train. Le résultat arrive ici, même hors ligne.</p>' +
          '<a class="btn p" href="https://www.sncf-connect.com/" target="_blank" rel="noopener">Ouvrir SNCF Connect ' + ICON.ext + '</a></div>';
      } else {
        h += '<div class="sec"><h2>Derniers sondages</h2><span class="num">' + scans.length + '</span></div>' + scans.map(scanCard).join('');
      }
    } else if (tab === 'demo') {
      const ms = window.PL_MATERIALS || [];
      h += '<div class="sec"><h2>Plans des rames</h2><span class="num">' + ms.length + '</span></div>' +
        callout('info', 'Relevés sur SNCF Connect, numérotation à 3 chiffres. Ils servent aussi de plan de secours quand SNCF n\'en fournit pas.') +
        ms.map((m) => '<button class="card press scan" data-mat="' + esc(m.id) + '"><div class="row"><div><b style="font-size:16px">' + esc(m.name) + '</b>' +
          '<div class="meta">' + esc(m.operator) + ' · ' + m.coaches.length + ' voitures' + (m.first ? ' · <span class="num">' + m.first + '</span> en 1re' : ' · classe unique') + '</div></div>' +
          '<div class="cap num">' + m.total + '<small>places</small></div></div>' +
          '<div class="ministrip">' + (PLR.strip ? PLR.strip(m) : '') + '</div></button>').join('');
    } else {
      h += `<div class="card"><h3>Installer sur Android</h3><ol class="steps">
<li>Installe <b>Firefox Nightly</b> depuis le Play Store.<span class="sub">Gratuit, c'est la version de Firefox qui accepte les extensions personnelles.</span></li>
<li>Ouvre <code>about:config</code>, cherche <code>xpinstall.signatures.required</code> et passe-le à <b>false</b>.</li>
<li>Télécharge l'extension depuis Nightly.<span class="sub" style="margin-top:8px"><a class="btn p block" href="places-libres.xpi">${ICON.dl} Télécharger l'extension</a></span><span class="sub">Si rien ne se passe : Paramètres → À propos de Firefox Nightly → touche 5 fois le logo → Paramètres → « Installer l'extension depuis un fichier ».</span></li>
<li>Accepte l'accès à <b>sncf-connect.com</b> et à cette appli.</li>
<li>Ajoute cette page à l'écran d'accueil (menu ⋮) pour retrouver tes sondages.</li></ol></div>
<div class="card"><h3>Utilisation</h3><ol class="steps">
<li>Sur <b>sncf-connect.com</b>, lance ta recherche comme d'habitude.</li>
<li>Touche le bouton rond <b>Places</b> (il passe au vert), puis ton train.</li>
<li>Choisis la classe et ce que tu cherches, puis <b>Trouver les places libres</b>.</li>
<li>Indique une fois si la voiture 1 est en tête ou en queue : c'est retenu pour ce train.</li></ol></div>
<div class="card"><h3>Ce que ça fait vraiment</h3>
<p><b>OUIGO et 1re INOUI</b> : plan officiel complet, toutes les places libres.</p>
<p><b>2de INOUI et Intercités</b> : SNCF ne donne aucun plan. L'extension simule quelques réservations (panier, sans paiement), relève les places attribuées puis les retire. Jamais plus de 16 places bloquées, quelques secondes.</p>
<p>Une place libre l'est au moment du sondage et pour ton trajet. Les places grises ne sont pas forcément occupées : elles n'ont pas été sondées.</p></div>`;
    }
    swap(h, dir);
  }

  document.querySelector('.seg').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (!b || (b.dataset.tab === tab && !open)) return; tab = b.dataset.tab; open = null; draw(); window.scrollTo(0, 0); });
  main.addEventListener('click', (e) => {
    const mt = e.target.closest('.scan[data-mat]');
    if (mt) {
      const m = (window.PL_MATERIALS || []).find((x) => x.id === mt.dataset.mat);
      if (m) showScan({ id: 'cat-' + m.id, demo: true, ts: Date.now(), cls: '2', mode: 'catalog', material: m.id, layout: null, free: [], notes: [], train: { label: m.name, number: '', depTime: '', arrTime: '', date: 'Plan type', dep: m.operator, arr: m.total + ' places' } }, 'push');
      return;
    }
    const c = e.target.closest('.scan[data-id]');
    if (!c) return;
    const s = scans.find((x) => x.id === c.dataset.id);
    if (s) showScan(s, 'push');
  });
  const hdr = $('#hdr');
  addEventListener('scroll', () => hdr.classList.toggle('scrolled', scrollY > 4), { passive: true });
  const st = document.createElement('style'); st.textContent = PLR.CSS; document.head.appendChild(st);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  draw();
})();
