/* Places libres – panneau sur sncf-connect.com (monde MAIN) : recherche d'un trajet ou d'un numéro de train,
   sondage rapide de 20 s (fast.js), résultat avec plan, estimation et filtres. Reçoit aussi les demandes de l'appli. */
(() => {
  'use strict';
  const PL = window.__PL;
  if (!PL || !PL.fast || PL.panel) return;
  PL.panel = true;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const BUDGET = 20000;    // premier résultat (~18 s)
  const TOTAL = 20000;     // 20 s au total (la recherche prolongée reste possible en augmentant cette valeur)
  let host, shadow, fab, panel, body;
  const st = { view: 'home', mode: 'route', from: null, to: null, date: today(), time: '', no: '', cls: '2', trains: [], req: null, log: '', pct: 0, found: 0, last: null, err: '' };

  /* ---------- Bouclier : la page SNCF ne doit pas intercepter le panneau ----------
     Quand une fenêtre SNCF Connect est ouverte (ex. « Choisissez un tarif »), elle « piège » le focus :
     elle reprend le focus dès qu'un champ extérieur le reçoit et annule le toucher, donc le clavier ne
     s'ouvre pas dans nos champs. Les écouteurs posés sur window en phase de capture passent avant ceux de
     la page (posés sur document) : on y arrête les évènements qui viennent du panneau. Le panneau n'écoute
     que « click » et « input », qui ne sont pas bloqués ; l'action par défaut (focus, saisie) n'est pas annulée. */
  const shield = (e) => { if (host && typeof e.composedPath === 'function' && e.composedPath().includes(host)) e.stopImmediatePropagation(); };
  for (const ev of ['focusin', 'focusout', 'focus', 'blur', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'touchmove', 'wheel', 'keydown', 'keyup', 'keypress']) {
    window.addEventListener(ev, shield, { capture: true, passive: true });
  }

  /* ---------- Interface ---------- */
  function ensureUI() {
    if (window.__PL_APP) return;   // appli Android : SNCF Connect tourne caché, l'interface est celle de l'appli
    if (host || !document.body) return;
    host = document.createElement('div');
    host.id = 'places-libres-ext';
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;inset:auto 0 0 auto';
    if (window.PL_FONTS_CSS && !document.getElementById('pl-fonts')) { const f = document.createElement('style'); f.id = 'pl-fonts'; f.textContent = window.PL_FONTS_CSS; (document.head || document.documentElement).appendChild(f); }
    shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<style>' + (window.PLR ? window.PLR.CSS : '') + `
      :host{--ease:cubic-bezier(.23,1,.32,1);--drawer:cubic-bezier(.32,.72,0,1)}
      .pan,.fab{--pl-bg:#ffffff;--pl-bg2:#f3f5f4;--pl-ink:#0d1110;--pl-ink2:#59615d;--pl-ink3:#8c948f;--pl-line:#e3e7e5;--pl-go:#00a650;--pl-go-ink:#00743a;--pl-go-soft:#e7f6ee}
      @media (prefers-color-scheme:dark){.pan,.fab{--pl-bg:#0b0e0d;--pl-bg2:#151a18;--pl-ink:#eef2f0;--pl-ink2:#a3ada8;--pl-ink3:#6f7974;--pl-line:#222927;--pl-go:#1fbf6c;--pl-go-ink:#4fdc93;--pl-go-soft:#0f2a1c}}
      *{-webkit-tap-highlight-color:transparent;box-sizing:border-box}
      button,label{touch-action:manipulation;user-select:none;-webkit-user-select:none;cursor:pointer}
      .fab{position:fixed;right:14px;bottom:calc(96px + env(safe-area-inset-bottom));width:58px;height:58px;border-radius:16px;border:0;background:#0d1110;color:#fff;font:700 12px "PL Barlow",system-ui,sans-serif;box-shadow:0 1px 2px rgba(0,0,0,.3),0 6px 16px rgba(0,0,0,.22);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;transition:transform 160ms var(--ease),background-color 200ms ease}
      .fab:active{transform:scale(.94)}
      .fab small{font-size:11px;font-weight:600}
      .fab.ready{background:#00a650}
      .scrim{position:fixed;inset:0;background:rgba(5,8,7,.45);opacity:0;pointer-events:none;transition:opacity 220ms ease}
      .scrim.on{opacity:1;pointer-events:auto}
      .pan{position:fixed;left:0;right:0;bottom:0;top:max(28px,env(safe-area-inset-top));background:var(--pl-bg);color:var(--pl-ink);display:flex;flex-direction:column;font:15px/1.4 "PL Barlow",system-ui,sans-serif;font-variant-numeric:tabular-nums;border-radius:18px 18px 0 0;box-shadow:0 -1px 0 var(--pl-line);transform:translateY(100%);visibility:hidden;transition:transform 220ms var(--ease),visibility 0s 220ms}
      .pan.on{transform:none;visibility:visible;transition:transform 340ms var(--drawer),visibility 0s}
      .grab{width:36px;height:5px;border-radius:3px;background:var(--pl-line);margin:8px auto 0}
      .hd{display:flex;align-items:center;gap:8px;padding:6px 12px 8px;border-bottom:1px solid var(--pl-line)}
      .hd b{flex:1;display:flex;align-items:center;justify-content:center;gap:8px;font:700 19px "PL Barlow Condensed","PL Barlow",sans-serif}
      .hd b:before{content:"";width:18px;height:18px;border-radius:5px;background:var(--pl-go)}
      .hd button{width:38px;height:38px;border:0;border-radius:10px;background:none;color:var(--pl-ink);font-size:20px;line-height:1;display:grid;place-items:center;transition:transform 160ms var(--ease),background-color 200ms ease}
      .hd button:active{transform:scale(.92);background:var(--pl-bg2)}
      .bd{flex:1;overflow:auto;overscroll-behavior:contain;padding:14px 20px calc(40px + env(safe-area-inset-bottom))}
      .h{font:800 30px/1.05 "PL Barlow Condensed","PL Barlow",sans-serif;margin:4px 0 6px}
      .rule{border-top:1px solid var(--pl-line)}
      .tr{display:flex;align-items:center;gap:14px;width:100%;text-align:left;border:0;border-bottom:1px solid var(--pl-line);background:none;padding:14px 0;font:inherit;color:inherit;transition:transform 160ms var(--ease)}
      .tr:active:not([disabled]){transform:scale(.985)}
      .tr[disabled]{opacity:.45;cursor:default}
      .tr svg{flex:none;color:var(--pl-ink3)}
      .tm{flex:none;width:62px;font:700 26px/1 "PL Barlow Condensed","PL Barlow",sans-serif}
      .tw{flex:1;min-width:0}
      .tw b{display:block;font-weight:600;font-size:16px}
      .tw b i{font-style:normal;font-weight:500;color:var(--pl-ink3)}
      .tw small{display:block;color:var(--pl-ink2);font-size:14px}
      .st{display:block;font-size:13.5px;color:var(--pl-ink3);margin-top:2px}
      .st b{font-weight:600;color:var(--pl-go-ink)}
      .opt{padding:14px 0;border-bottom:1px solid var(--pl-line)}
      .opt h3{margin:0 0 8px;font-size:15px;font-weight:600;color:var(--pl-ink)}
      .seg{display:flex;flex-wrap:wrap;gap:6px}
      .seg label{border:1px solid var(--pl-line);border-radius:8px;padding:7px 12px;background:var(--pl-bg);font-weight:600;font-size:14px;transition:transform 160ms var(--ease),background-color 200ms ease,color 200ms ease,border-color 200ms ease}
      .seg label:active{transform:scale(.96)}
      .seg input{display:none}
      .seg label:has(input:checked){background:var(--pl-ink);color:var(--pl-bg);border-color:var(--pl-ink)}
      .go{width:100%;border:0;border-radius:12px;background:var(--pl-go);color:#fff;font:600 16px "PL Barlow",system-ui,sans-serif;padding:14px;margin-top:16px;transition:transform 160ms var(--ease)}
      .go:active{transform:scale(.97)}
      .sec{width:100%;border:1px solid var(--pl-line);border-radius:12px;background:var(--pl-bg);color:var(--pl-ink);font:600 15px "PL Barlow",system-ui,sans-serif;padding:12px;margin-top:10px;text-decoration:none;display:block;text-align:center;transition:transform 160ms var(--ease)}
      .sec:active{transform:scale(.97)}
      .log{font-size:14px;color:var(--pl-ink2);white-space:pre-line;line-height:1.55}
      .prog{height:3px;border-radius:2px;background:var(--pl-bg2);overflow:hidden;margin:8px 0 14px}
      .prog i{display:block;width:40%;height:100%;background:var(--pl-go);border-radius:2px;animation:pl-prog 1.1s linear infinite}
      @keyframes pl-prog{from{transform:translateX(-100%)}to{transform:translateX(250%)}}
      .refine{display:flex;align-items:center;gap:10px;font-size:13.5px;color:var(--pl-ink2);margin:12px 0 0}
      .refine i{width:12px;height:12px;flex:none;border-radius:50%;border:2px solid var(--pl-line);border-top-color:var(--pl-go);animation:plsp .7s linear infinite}
      @keyframes plsp{to{transform:rotate(360deg)}}
      .warn{font-size:13.5px;color:var(--pl-ink2);border-left:3px solid #e0a100;padding:1px 0 1px 10px;margin:12px 0 0}
      .ttl{font:800 34px/1 "PL Barlow Condensed","PL Barlow",sans-serif;margin:4px 0 4px}.sub{color:var(--pl-ink2);font-size:14px;margin-bottom:10px}
      .sub b.ok{font-weight:600;color:var(--pl-go-ink)}
      .rv{margin-top:6px}
      @media (prefers-reduced-motion:reduce){.pan,.pan.on{transition:opacity 200ms ease,visibility 0s;transform:none;opacity:0}.pan.on{opacity:1}.fab:active,.tr:active,.go:active,.sec:active,.seg label:active,.hd button:active{transform:none}.prog i{animation:none;width:100%}}

      .form{display:flex;flex-direction:column;gap:12px;margin-top:6px}
      .fld{position:relative}
      .fld label{display:block;font-size:13px;font-weight:600;color:var(--pl-ink2);margin:0 0 5px}
      .fld input{width:100%;font:500 17px "PL Barlow",system-ui,sans-serif;color:var(--pl-ink);background:var(--pl-bg);border:1px solid var(--pl-line);border-radius:10px;padding:12px 12px;outline:none;transition:border-color 160ms ease}
      .fld input:focus{border-color:var(--pl-ink)}
      .row2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
      .sug{position:absolute;left:0;right:0;top:100%;z-index:5;background:var(--pl-bg);border:1px solid var(--pl-line);border-radius:10px;margin-top:4px;box-shadow:0 8px 24px rgba(0,0,0,.12);overflow:hidden}
      .sug button{display:block;width:100%;text-align:left;border:0;border-bottom:1px solid var(--pl-line);background:none;padding:11px 12px;font:500 15px "PL Barlow",system-ui,sans-serif;color:var(--pl-ink)}
      .sug button:last-child{border-bottom:0}
      .seg2{position:relative;display:grid;grid-auto-flow:column;grid-auto-columns:1fr;border:1px solid var(--pl-line);border-radius:10px;padding:3px}
      .seg2 button{border:0;background:none;border-radius:7px;padding:9px 6px;font:600 15px "PL Barlow",system-ui,sans-serif;color:var(--pl-ink2);transition:background-color 200ms ease,color 200ms ease}
      .seg2 button.on{background:var(--pl-ink);color:var(--pl-bg)}
      .ring{display:flex;align-items:center;gap:18px;margin:18px 0 8px}
      .ring svg{flex:none}
      .ring .big{font:800 52px/1 "PL Barlow Condensed","PL Barlow",sans-serif;color:var(--pl-go-ink)}
      .ring small{display:block;color:var(--pl-ink2);font-size:14px}
      .err{color:#c4352b;font-size:14px;margin-top:8px}
      .quick{margin-top:22px}
    </style><button class="fab" title="Places libres" aria-label="Places libres"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v9a2 2 0 0 0 2 2h7l2 5"/><path d="M7 15l-1 5M10 9h6"/></svg><small>Places</small></button>
    <div class="scrim"></div><div class="pan" role="dialog" aria-label="Places libres"><div class="grab"></div><div class="hd"><button data-x="back" aria-label="Retour">‹</button><b>Places libres</b><button data-x="close" aria-label="Fermer">✕</button></div><div class="bd"></div></div>`;
    fab = shadow.querySelector('.fab'); panel = shadow.querySelector('.pan'); body = shadow.querySelector('.bd');
    const scrim = shadow.querySelector('.scrim');
    const close = () => { if (PL.busy) return; panel.classList.remove('on'); scrim.classList.remove('on'); };
    fab.addEventListener('click', () => { panel.classList.add('on'); scrim.classList.add('on'); if (!PL.busy && st.view !== 'result') st.view = 'home'; draw(); });
    shadow.querySelector('[data-x=close]').addEventListener('click', close);
    scrim.addEventListener('click', close);
    shadow.querySelector('[data-x=back]').addEventListener('click', () => { if (PL.busy) return; st.view = st.view === 'result' && st.trains.length ? 'trains' : 'home'; draw(); });
    body.addEventListener('click', onClick);
    body.addEventListener('input', onInput);
    document.documentElement.appendChild(host);
    PL.onSearch = updateFab; updateFab();
  }
  function updateFab() { if (fab) fab.classList.toggle('ready', PL.ready()); if (st.view === 'home' && panel && panel.classList.contains('on')) draw(); }

  function draw() {
    if (!body) return;
    if (st.view === 'home') {
      const ready = PL.ready();
      const seg = (k, l) => '<button data-mode="' + k + '" class="' + (st.mode === k ? 'on' : '') + '">' + l + '</button>';
      const cseg = (k, l) => '<button data-cls="' + k + '" class="' + (st.cls === k ? 'on' : '') + '">' + l + '</button>';
      let h = '<h2 class="h">Trouver des places libres</h2>';
      if (!ready) h += '<p class="warn">Première utilisation : lance une recherche quelconque sur SNCF Connect, puis reviens ici. Places libres réutilise ensuite ta session.</p>';
      h += '<div class="form"><div class="seg2">' + seg('route', 'Trajet') + seg('train', 'N° de train') + '</div>' +
        (st.mode === 'train' ? '<div class="fld"><label>Numéro du train</label><input data-f="no" inputmode="numeric" placeholder="8864" value="' + esc(st.no) + '"></div>' : '') +
        '<div class="fld"><label>Départ</label><input data-f="from" placeholder="Nantes" value="' + esc(st.from ? st.from.label : '') + '" autocomplete="off"><div class="sug" data-sug="from" hidden></div></div>' +
        '<div class="fld"><label>Arrivée</label><input data-f="to" placeholder="Paris" value="' + esc(st.to ? st.to.label : '') + '" autocomplete="off"><div class="sug" data-sug="to" hidden></div></div>' +
        '<div class="row2"><div class="fld"><label>Date</label><input data-f="date" type="date" value="' + esc(st.date) + '"></div>' +
        (st.mode === 'route' ? '<div class="fld"><label>À partir de</label><input data-f="time" type="time" value="' + esc(st.time) + '"></div>' : '<div class="fld"><label>Classe</label><div class="seg2">' + cseg('2', '2de') + cseg('1', '1re') + '</div></div>') + '</div>' +
        (st.mode === 'route' ? '<div class="fld"><label>Classe</label><div class="seg2">' + cseg('2', '2de') + cseg('1', '1re') + '</div></div>' : '') +
        '<button class="go" data-act="' + (st.mode === 'route' ? 'trains' : 'fast') + '"' + (ready ? '' : ' disabled style="opacity:.5"') + '>' + (st.mode === 'route' ? 'Voir les trains' : 'Trouver les places (20 s)') + '</button>' +
        (st.err ? '<div class="err">' + esc(st.err) + '</div>' : '') + '</div>';
      // Raccourci : les trains de la recherche en cours sur SNCF Connect
      if (PL.search && PL.search.resp) {
        const ps = PL.t.proposals(PL.search.resp).filter((p) => PL.t.isDirect(p) && (PL.t.offerFor(p, '2') || PL.t.offerFor(p, '1'))).slice(0, 8);
        if (ps.length) h += '<div class="quick"><div class="opt" style="border:0;padding-bottom:4px"><h3>Depuis ta recherche SNCF Connect</h3></div><div class="rule"></div>' + ps.map((p, i) => trainRow({ travelId: p.travelId, no: PL.t.trainNo(p), label: String(p.transporterDescription || '').replace(/^Direct\s*/i, ''), dep: p.departure && p.departure.timeLabel, arr: p.arrival && p.arrival.timeLabel, to: p.arrival && p.arrival.destinationStationLabel, c2: !!PL.t.offerFor(p, '2'), c1: !!PL.t.offerFor(p, '1') }, 'q' + i)).join('') + '</div>';
      }
      body.innerHTML = h;
      return;
    }
    if (st.view === 'trains') {
      body.innerHTML = '<h2 class="h">' + esc(st.from.label) + ' → ' + esc(st.to.label) + '</h2><p class="sub">' + esc(new Date(st.date + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })) + ' · ' + (st.cls === '1' ? '1re' : '2de') + ' classe · touche un train</p><div class="rule"></div>' +
        (st.trains.length ? st.trains.map((x, i) => trainRow(x, 't' + i)).join('') : '<p class="log">Aucun train direct trouvé à cette date.</p>');
      return;
    }
    if (st.view === 'run') {
      const left = Math.max(0, Math.ceil((BUDGET - 1500 - (Date.now() - st.t0)) / 1000));
      const C = 2 * Math.PI * 34, off = C * (1 - Math.min(1, st.pct));
      body.innerHTML = '<h2 class="h">Recherche des places libres</h2><p class="sub">' + esc(st.req.label || '') + '</p>' +
        '<div class="ring"><svg width="84" height="84" viewBox="0 0 84 84"><circle cx="42" cy="42" r="34" fill="none" stroke="var(--pl-line)" stroke-width="6"/><circle cx="42" cy="42" r="34" fill="none" stroke="var(--pl-go)" stroke-width="6" stroke-linecap="round" stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '" transform="rotate(-90 42 42)"/><text x="42" y="49" text-anchor="middle" font-family="PL Barlow Condensed, sans-serif" font-weight="700" font-size="22" fill="currentColor">' + left + ' s</text></svg>' +
        '<div><div class="big">' + st.found + '</div><small>places libres trouvées</small></div></div><div class="log">' + esc(st.log) + '</div>';
      return;
    }
    if (st.view === 'err') { body.innerHTML = '<h2 class="h">Recherche interrompue</h2><div class="log">' + esc(st.err) + '</div><button class="sec" data-act="home">Retour</button>'; return; }
    if (st.view === 'result') {
      const sc = st.last;
      body.innerHTML = '<div class="ttl">' + esc(sc.train.depTime) + ' → ' + esc(sc.train.arrTime) + '</div><div class="sub">' + esc(sc.train.dep) + ' → ' + esc(sc.train.arr) + ' · ' + esc(sc.train.label) + ' ' + esc(sc.train.number) + ' · ' + (sc.cls === '1' ? '1re' : '2de') + '</div>' +
        (st.refining ? '<div class="refine"><i></i>Recherche approfondie en cours : <b>' + (sc.free || []).length + '</b> places trouvées. Le plan se complète d\'ici 30 s.</div>' : '') +
        sc.notes.map((n) => '<div class="warn">' + esc(n) + '</div>').join('') + '<div class="rv"></div>' +
        '<button class="sec" data-act="again">Relancer (20 s)</button><a class="sec" href="' + PWA_URL + '" target="_blank" rel="noopener">Ouvrir l\'appli (historique)</a>';
      window.PLR.render(body.querySelector('.rv'), sc, { onChange: PL.save });
    }
  }
  const PWA_URL = 'https://gwendix44-dev.github.io/tgvmax/places/';
  function trainRow(x, k) {
    const ok = st.cls === '1' ? x.c1 : x.c2;
    return '<button class="tr" data-tr="' + k + '"' + (ok ? '' : ' disabled') + '><span class="tm">' + esc(x.dep) + '</span><span class="tw"><b>' + esc(x.to || '') + ' <i>' + esc(x.arr) + '</i></b><small>' + esc(x.label) + ' ' + esc(x.no) + '</small>' +
      (ok ? '' : '<span class="st">Plus de place en ' + (st.cls === '1' ? '1re' : '2de') + '</span>') + '</span>' + (ok ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>' : '') + '</button>';
  }

  /* ---------- Saisie (gares avec suggestions) ---------- */
  let sugT = null;
  function onInput(e) {
    const f = e.target.dataset && e.target.dataset.f;
    if (!f) return;
    const v = e.target.value;
    if (f === 'no') st.no = v.replace(/\D/g, '');
    else if (f === 'date') st.date = v;
    else if (f === 'time') st.time = v;
    else if (f === 'from' || f === 'to') {
      st[f] = null;
      clearTimeout(sugT);
      const box = body.querySelector('[data-sug="' + f + '"]');
      if (v.trim().length < 2 || !PL.ready()) { box.hidden = true; return; }
      sugT = setTimeout(async () => {
        try {
          const l = await PL.places(v.trim());
          box.innerHTML = l.slice(0, 5).map((p, i) => '<button data-pick="' + f + '" data-i="' + i + '">' + esc(p.label) + '</button>').join('');
          box._l = l; box.hidden = !l.length;
        } catch (err) { box.hidden = true; }
      }, 300);
    }
  }

  async function onClick(e) {
    const t = e.target.closest('[data-mode],[data-cls],[data-pick],[data-act],[data-tr]');
    if (!t || PL.busy) return;
    const d = t.dataset;
    if (d.mode) { st.mode = d.mode; st.err = ''; draw(); return; }
    if (d.cls) { st.cls = d.cls; draw(); return; }
    if (d.pick) { const box = t.parentElement; st[d.pick] = box._l[+d.i]; box.hidden = true; body.querySelector('[data-f="' + d.pick + '"]').value = st[d.pick].label; return; }
    if (d.act === 'home') { st.view = 'home'; draw(); return; }
    if (d.act === 'again') { run(st.req); return; }
    if (d.act === 'trains') {
      st.err = '';
      if (!st.from || !st.to) { st.err = 'Choisis la gare de départ et d\'arrivée dans les suggestions.'; draw(); return; }
      t.textContent = 'Recherche…';
      try { const r = await PL.trains({ from: st.from, to: st.to, date: st.date, time: st.time || '00:00' }); st.trains = r.list; st.view = 'trains'; }
      catch (err) { st.err = err.message; }
      draw(); return;
    }
    if (d.act === 'fast') {
      st.err = '';
      if (!st.no || !st.from || !st.to) { st.err = 'Indique le numéro du train, et choisis les gares dans les suggestions.'; draw(); return; }
      run({ from: st.from, to: st.to, day: st.date, no: st.no, cls: st.cls, label: 'Train ' + st.no });
      return;
    }
    if (d.tr) {
      const quick = d.tr[0] === 'q';
      if (quick) {
        const p = PL.t.proposals(PL.search.resp).filter((x) => PL.t.isDirect(x) && (PL.t.offerFor(x, '2') || PL.t.offerFor(x, '1')))[+d.tr.slice(1)];
        const mj = PL.search.body.mainJourney;
        run({ from: mj.origin, to: mj.destination, day: String(p.travelId).slice(0, 10), time: p.departure && p.departure.timeLabel, travelId: p.travelId, cls: st.cls, label: (p.departure && p.departure.timeLabel) + ' · ' + String(p.transporterDescription || '').replace(/^Direct\s*/i, '') + ' ' + PL.t.trainNo(p) });
      } else {
        const x = st.trains[+d.tr.slice(1)];
        run({ from: st.from, to: st.to, day: st.date, time: x.dep, travelId: x.travelId, cls: st.cls, label: x.dep + ' · ' + x.label + ' ' + x.no });
      }
    }
  }

  /* ---------- Sondage de 20 s ---------- */
  let tick = null;
  async function run(req, relay) {
    if (PL.busy) throw new Error('Un sondage est déjà en cours.');
    st.req = req; st.view = 'run'; st.t0 = Date.now(); st.pct = 0; st.found = 0; st.log = 'Préparation…';
    PL.busy = true;
    draw();
    clearInterval(tick); tick = setInterval(() => { if (st.view === 'run') draw(); }, 500);
    try {
      const clean = (x) => JSON.parse(JSON.stringify(x, (k, v) => (k[0] === '_' ? undefined : v)));
      const onPartial = (sc) => {
        st.last = sc; st.refining = true; st.view = 'result'; PL.save(sc); clearInterval(tick); draw();
        if (relay) relay({ type: 'partial', scan: clean(sc) });
      };
      const sc = await PL.fast(Object.assign({ budget: BUDGET, total: TOTAL, maxHeld: 80, onPartial }, req), (m, pct) => {
        st.log = m; st.pct = pct; const mm = /(\d+) places? trouvée/.exec(m) || /:\s*(\d+)/.exec(m); if (mm) st.found = +mm[1];
        if (st.refining && shadow) { const b = shadow.querySelector('.refine b'); if (b) b.textContent = st.found; }
        if (relay) relay({ type: 'progress', msg: m, pct, found: st.found });
      });
      st.refining = false;
      st.last = sc; st.view = 'result'; PL.save(sc);
      if (relay) relay({ type: 'done', scan: JSON.parse(JSON.stringify(sc, (k, v) => (k[0] === '_' ? undefined : v))) });
    } catch (err) {
      st.err = err.message; st.view = 'err';
      if (relay) relay({ type: 'error', msg: err.message });
    } finally { PL.busy = false; clearInterval(tick); draw(); }
  }

  /* ---------- Demandes de l'appli (relayées par l'extension) ---------- */
  window.addEventListener('message', async (e) => {
    if (e.source !== window || !e.data || e.data.__pl !== 'cmd') return;
    const { rid, cmd, req } = e.data;
    const relay = (data) => window.postMessage({ __pl: 'ev', rid, data }, location.origin);
    try {
      if (!PL.ready()) throw new Error('Ouvre SNCF Connect et lance une recherche quelconque une première fois pour activer Places libres.');
      if (cmd === 'places') relay({ type: 'done', list: await PL.places(req.q) });
      else if (cmd === 'trains') relay({ type: 'done', list: (await PL.trains(req)).list });
      else if (cmd === 'fast') await run(req, relay);
      else if (cmd === 'info') relay({ type: 'done', info: await PL.info(req, (m) => relay({ type: 'progress', msg: m })) });
      else if (cmd === 'detail') relay({ type: 'done', detail: await PL.detail(req.no, req.date) });
      else if (cmd === 'compare') relay({ type: 'done', compare: await PL.compare(req, (m) => relay({ type: 'progress', msg: m })) });
      else if (cmd === 'ping') relay({ type: 'done', ready: true });
    } catch (err) { relay({ type: 'error', msg: err.message }); }
  });
  const hello = () => window.postMessage({ __pl: 'hello', ready: PL.ready() }, location.origin);
  hello(); let hn = 0; const hi = setInterval(() => { hello(); if (++hn > 5) clearInterval(hi); }, 2500);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ensureUI); else ensureUI();
  setInterval(ensureUI, 2000);
})();
