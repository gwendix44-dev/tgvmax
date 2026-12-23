/* Places libres – script de page sur sncf-connect.com (monde MAIN).
   1) observe les recherches faites par l'utilisateur (en-têtes + réponse) ;
   2) sur demande, récupère le plan du train et sonde les places libres en simulant des réservations
      (ajout au panier SANS paiement), puis retire aussitôt ces simulations du panier. */
(() => {
  'use strict';
  if (window.__PL_LOADED) return;
  window.__PL_LOADED = true;

  const PWA_URL = 'https://gwendix44-dev.github.io/tgvmax/places/';
  const MAX_HELD = 16;          // jamais plus de 16 places bloquées en même temps
  const PAUSE_MS = 700;         // pause entre deux simulations
  const PL = (window.__PL = { headers: null, search: null, busy: false });

  /* ---------- 1. Observation des recherches ---------- */
  const isSearch = (m, u) => m === 'POST' && /\/bff\/api\/v1\/itineraries(\?|$)/.test(u);
  function onSearch(h, body, text) {
    let b, r;
    try { b = JSON.parse(body); r = JSON.parse(text); } catch { return; }
    if (!b || !b.mainJourney || !r || !r.longDistance) return;
    PL.headers = h; PL.search = { body: b, resp: r, ts: Date.now() };
    cleanupPending();
    updateFab();
  }
  const XO = XMLHttpRequest.prototype.open, XS = XMLHttpRequest.prototype.send, XH = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.open = function (m, u) { this.__pl = { m: String(m).toUpperCase(), u: String(u), h: {} }; return XO.apply(this, arguments); };
  XMLHttpRequest.prototype.setRequestHeader = function (k, v) { if (this.__pl) this.__pl.h[k] = v; return XH.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function (b) {
    const r = this.__pl;
    if (r && !this.__plOwn && isSearch(r.m, r.u) && typeof b === 'string') {
      this.addEventListener('load', () => { if (this.status === 200) onSearch(Object.assign({}, r.h), b, this.responseText); });
    }
    return XS.apply(this, arguments);
  };
  const FO = window.fetch;
  window.fetch = function (input, init) {
    const p = FO.apply(this, arguments);
    try {
      const u = typeof input === 'string' ? input : (input && input.url) || '';
      const m = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      const body = init && init.body;
      if (isSearch(m, u) && typeof body === 'string') {
        const h = {}; const src = (init && init.headers) || (input && input.headers);
        if (src) { if (typeof src.forEach === 'function') src.forEach((v, k) => { h[k] = v; }); else Object.assign(h, src); }
        p.then((res) => { if (res.ok) res.clone().text().then((t) => onSearch(h, body, t)); }).catch(() => {});
      }
    } catch (e) { /* ignore */ }
    return p;
  };

  /* ---------- 2. Appels à l'API de SNCF Connect (session de l'utilisateur) ---------- */
  function api(method, url, body) {
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.__plOwn = true;
      x.open(method, url);
      const h = PL.headers || {};
      for (const k in h) { try { x.setRequestHeader(k, h[k]); } catch (e) { /* en-tête interdit */ } }
      if (body != null && !Object.keys(h).some((k) => k.toLowerCase() === 'content-type')) x.setRequestHeader('Content-Type', 'application/json');
      x.timeout = 30000;
      x.onload = () => {
        let j = null; try { j = JSON.parse(x.responseText); } catch (e) { /* */ }
        // Vérification anti-robot (DataDome) : on s'arrête net, l'utilisateur doit y répondre lui-même.
        if (x.status === 403 && (/captcha-delivery|datadome/i.test(x.responseText) || (j && j.url && /captcha/i.test(j.url)))) {
          PL.blocked = Date.now();
          return reject(new Error('SNCF demande une vérification « êtes-vous un robot ». Recharge la page SNCF Connect, réponds à la vérification, puis relance dans quelques minutes.'));
        }
        resolve({ st: x.status, j });
      };
      x.onerror = () => reject(new Error('Erreur réseau'));
      x.ontimeout = () => reject(new Error('Délai dépassé'));
      x.send(body != null ? JSON.stringify(body) : null);
    });
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  const errMsg = (r) => (r && r.j && (r.j.details || (r.j.description && r.j.description.message))) || ('erreur ' + (r && r.st));

  const proposals = (resp) => (resp && resp.longDistance && resp.longDistance.proposals && resp.longDistance.proposals.proposals) || [];
  const offerFor = (p, cls) => { const g = cls === '1' ? p.firstComfortClassOffers : p.secondComfortClassOffers; return (g && g.offers && g.offers[0]) || null; };
  const segsOf = (o) => (o && o.segmentPlacements && o.segmentPlacements.segments) || [];
  const hasMap = (o) => !!(segsOf(o)[0] && segsOf(o)[0].seatMapPlacementMode);
  const trainNo = (p) => String(p.travelId || '').split('_')[1] || '';
  const isDirect = (p) => !String(p.travelId || '').includes(',') && !/correspondance/i.test(String(p.transporterDescription || ''));

  // Recherche identique à celle de l'utilisateur, avec n voyageurs « simples » (sans carte : ne touche pas au MAX).
  async function searchWith(n) {
    const b = JSON.parse(JSON.stringify(PL.search.body));
    const p0 = Object.assign({}, b.passengers[0]);
    b.passengers = Array.from({ length: n }, () => Object.assign({}, p0, { id: uuid(), discountCards: [] }));
    // Itinéraire séparé : la recherche affichée par SNCF Connect reste valable pour l'utilisateur.
    b.itineraryId = PL.ownItId || (PL.ownItId = uuid());
    const r = await api('POST', '/bff/api/v1/itineraries', b);
    if (r.st !== 200) throw new Error('Recherche refusée (' + errMsg(r) + ')');
    return { body: b, resp: r.j };
  }

  function compactLayout(seatMapData) {
    const d = typeof seatMapData === 'string' ? JSON.parse(seatMapData) : seatMapData;
    const coaches = [];
    let dir = null;
    for (const car of d.carriages || []) for (const c of car.coaches || []) {
      if (c.coachDirection && c.coachDirection !== 'UNKNOWN' && !dir) dir = c.coachDirection;
      coaches.push({ n: String(c.number), cls: String(c.travelClass || ''), decks: (c.decks || []).map((dk) => ({
        t: String(dk.deckType || 'B')[0], R: dk.deckGrid.rowSize, C: dk.deckGrid.columnSize,
        cells: (dk.deckGrid.deckCells || []).map((x) => [x.rowRank, x.columnRank, x.rowStretch, x.columnStretch, x.type, String(x.orientationAngle || 'E')[0],
          x.seat ? [x.seat.seatNumber, x.seat.available ? 1 : 0, String(x.seat.position || '')[0] || '', String(x.seat.type || '')[0] || '', (x.seat.ancillaryServices || []).map((a) => a.type).join('+')].join(',') : ''].join(',')).join(';'),
      })) });
    }
    return { layout: { coaches }, dirHint: dir && /EAST|WEST/.test(dir) ? dir[0] : null };
  }

  async function getLayout(itId, offer) {
    const seg = segsOf(offer)[0];
    const segId = seg.segmentInfo.segmentId;
    const r = await api('GET', '/bff/api/v1/itineraries/' + itId + '/offers/' + encodeURIComponent(offer.id) + '/segments/' + segId + '/seatmap', null);
    if (r.st !== 200 || !r.j || !r.j.seatMapData) throw new Error('Plan indisponible (' + errMsg(r) + ')');
    return compactLayout(r.j.seatMapData);
  }

  /* Simulations : la liste des ajouts au panier créés par l'extension est gardée en sessionStorage
     pour pouvoir les retirer même si la page est rechargée en cours de route. */
  const PKEY = '__pl_pending';
  const pendingGet = () => { try { return JSON.parse(sessionStorage.getItem(PKEY) || '[]'); } catch (e) { return []; } };
  const pendingSet = (a) => { try { sessionStorage.setItem(PKEY, JSON.stringify(a)); } catch (e) { /* */ } };
  async function removeFromCart(ids) {
    const left = [];
    for (const id of ids) {
      let ok = false;
      for (let i = 0; i < 2 && !ok; i++) { try { const r = await api('DELETE', '/bff/api/v1/carts/travels/' + id, null); ok = r.st === 200 || r.st === 404; } catch (e) { /* */ } }
      if (!ok) left.push(id);
    }
    pendingSet(left);
    return left;
  }
  async function cleanupPending() { const p = pendingGet(); if (p.length && PL.headers && !PL.busy) await removeFromCart(p); }

  async function simulate(itId, offer, choices, facingForward, number, seen) {
    const segs = segsOf(offer);
    const body = {
      itineraryId: itId, selectedTravelId: offer.id, discountCardPushSelected: false,
      selectedPlacements: { inwardSelectedPlacement: [], outwardSelectedPlacement: segs.map((s) => ({
        selectedPreferencesPlacementMode: { berthLevelChoices: [], placementChoices: choices, facingForward: !!facingForward },
        segmentId: s.segmentInfo.segmentId })) },
      segmentSelectedAdditionalServices: [],
    };
    const r = await api('POST', '/bff/api/v1/book', body);
    if (r.st !== 200 || !r.j || !r.j.items) throw new Error(errMsg(r));
    const mine = r.j.items.filter((it) => !seen.has(it.id) && it.trip && it.trip.outwardJourney &&
      (it.trip.outwardJourney.transportersSeatAssignments || []).some((t) => String(t.transporter && t.transporter.number) === number));
    for (const it of r.j.items) seen.add(it.id);
    const seats = [];
    for (const it of mine) for (const t of it.trip.outwardJourney.transportersSeatAssignments || []) for (const a of t.seatAssignments || []) for (const s of a.seats || []) {
      seats.push({ coach: String((a.coach && a.coach.number) || '').replace(/\D/g, ''), num: String(s.number || '').replace(/\D/g, ''), desc: s.description || '', deck: (a.deck && a.deck.position) || '', ff: !!facingForward, pref: choices.join('+') || 'indifférent' });
    }
    return { ids: mine.map((it) => it.id), seats };
  }

  function choiceCodes(offer) {
    const pm = segsOf(offer)[0] && segsOf(offer)[0].preferencesPlacementMode;
    const ok = (g) => ((g && g.choices) || []).filter((c) => !c.disabled).map((c) => c.code);
    return { decks: ok(pm && pm.deckChoices), seats: ok(pm && pm.seatChoices), has: !!pm };
  }

  function buildPlan(opts, codes) {
    const plan = [];
    const sides = (opts.side ? [opts.side] : ['FENETRE', 'COULOIR']).filter((c) => codes.seats.includes(c));
    const decks = (opts.deck ? [opts.deck] : ['HAUT', 'BAS']).filter((c) => codes.decks.includes(c));
    const S = sides.length ? sides : [null], D = decks.length ? decks : [null];
    for (let i = 0; i < opts.depth; i++) {
      const ch = [S[i % S.length], D[Math.floor(i / S.length) % D.length]].filter(Boolean);
      plan.push({ pax: 1, choices: ch, ff: !!opts.forward });
    }
    if (opts.square && codes.seats.includes('CLUB_QUATRE')) {
      for (let i = 0; i < (opts.depth > 6 ? 2 : 1); i++) plan.push({ pax: 4, choices: ['CLUB_QUATRE'].concat(opts.deck && codes.decks.includes(opts.deck) ? [opts.deck] : []), ff: false });
    }
    return plan;
  }

  // SNCF ne donne pas le sens de circulation : on réutilise celui indiqué par l'utilisateur pour ce numéro de train.
  const DKEY = '__pl_dir';
  const dirMem = () => { try { return JSON.parse(localStorage.getItem(DKEY) || '{}'); } catch (e) { return {}; } };
  function rememberDir(sc) { if (!sc || !sc.train || !sc.forwardManual) return; const m = dirMem(); m[sc.train.number] = sc.forwardManual; try { localStorage.setItem(DKEY, JSON.stringify(m)); } catch (e) { /* */ } }
  function applyDir(sc, hint) {
    if (hint) { sc.forward = hint; return; }
    const d = dirMem()[sc.train.number];
    if (d) { sc.forwardManual = d; sc.forwardSaved = true; }
  }

  async function scan(travelId, opts, progress) {
    if (!PL.search) throw new Error('Fais d\'abord une recherche de trajet sur SNCF Connect.');
    if (PL.blocked && Date.now() - PL.blocked < 5 * 60000) throw new Error('SNCF a demandé une vérification anti-robot il y a peu : attends quelques minutes avant de relancer.');
    PL.busy = true;
    const held = [];
    try {
      progress('Recherche du train…');
      const s1 = await searchWith(1);
      const itId = s1.body.itineraryId;
      const p = proposals(s1.resp).find((x) => x.travelId === travelId);
      if (!p) throw new Error('Train introuvable dans la nouvelle recherche (complet ou parti ?).');
      const number = trainNo(p);
      const off = offerFor(p, opts.cls);
      if (!off) throw new Error('Plus aucune place vendue en ' + (opts.cls === '1' ? '1re' : '2de') + ' classe sur ce train.');
      const train = {
        travelId, number, label: p.transporterDescription || '', dep: p.departure && p.departure.originStationLabel, arr: p.arrival && p.arrival.destinationStationLabel,
        depTime: p.departure && p.departure.timeLabel, arrTime: p.arrival && p.arrival.timeLabel, date: (p.departure && p.departure.dateLabel || '').replace(/^Aller\s*:\s*/, ''), day: String(travelId).slice(0, 10),
      };
      // Plan : celui de la classe demandée s'il existe, sinon celui de l'autre classe (même rame, géométrie complète).
      let layout = null, hint = null;
      const mapOffer = [off, offerFor(p, '1'), offerFor(p, '2')].find((o) => o && hasMap(o));
      if (mapOffer) {
        progress('Récupération du plan du train…');
        try { const L = await getLayout(itId, mapOffer); layout = L.layout; hint = L.dirHint; } catch (e) { progress('Plan indisponible : ' + e.message); }
      }
      const result = { v: 1, id: uuid(), ts: Date.now(), cls: opts.cls, train, layout, free: [], forward: null, notes: [] };
      if (mapOffer === off && layout) {
        result.mode = 'map';
        for (const co of layout.coaches) for (const d of co.decks) for (const s of d.cells.split(';')) {
          const x = s.split(',');
          if (x[4] === 'SEAT' && x[6] && x[7] === '1') result.free.push({ coach: co.n, num: x[6], desc: '', src: 'map' });
        }
        applyDir(result, hint);
        result.notes.push('Plan officiel : toutes les places vendables de la classe sont affichées.');
        return result;
      }
      // Sinon : sondage par simulations de réservation.
      result.mode = 'probe';
      const codes = choiceCodes(off);
      const plan = buildPlan(opts, codes);
      const seen = new Set();
      let probeOffer = off, curPax = 1;
      for (let i = 0; i < plan.length; i++) {
        const st = plan[i];
        if (held.length + st.pax > MAX_HELD) break;
        if (st.pax !== curPax) {
          progress('Recherche pour ' + st.pax + ' voyageurs (carré)…');
          const s4 = await searchWith(st.pax);
          const p4 = proposals(s4.resp).find((x) => x.travelId === travelId);
          probeOffer = p4 && offerFor(p4, opts.cls);
          curPax = st.pax;
          if (!probeOffer) { result.notes.push('Pas de ' + st.pax + ' places côte à côte disponibles.'); break; }
        }
        progress('Simulation ' + (i + 1) + '/' + plan.length + ' (' + (st.choices.join(' + ') || 'indifférent').toLowerCase() + (st.ff ? ', sens de la marche' : '') + ')…');
        try {
          const r = await simulate(itId, probeOffer, st.choices, st.ff, number, seen);
          held.push(...r.ids);
          pendingSet(pendingGet().concat(r.ids));
          for (const s of r.seats) if (!result.free.some((f) => f.coach === s.coach && f.num === s.num)) result.free.push(Object.assign({ src: 'probe' }, s));
        } catch (e) {
          result.notes.push('Simulation ' + (i + 1) + ' refusée : ' + e.message);
          break;
        }
        await sleep(PAUSE_MS);
      }
      applyDir(result, hint);
      result.notes.push('Sondage : ' + result.free.length + ' place(s) confirmée(s) libre(s) à ' + new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) + '. Les autres places ne sont pas forcément occupées.');
      if (!layout) result.notes.push('SNCF ne fournit pas le plan de ce train : affichage en liste.');
      return result;
    } finally {
      if (held.length) {
        progress('Retrait des simulations du panier…');
        const left = await removeFromCart(pendingGet());
        if (left.length) progress('⚠ ' + left.length + ' simulation(s) encore au panier : retire-les dans « Panier ».');
      }
      PL.busy = false;
    }
  }
  PL.scan = scan; PL.compactLayout = compactLayout; PL.cleanup = cleanupPending;

  /* ---------- 3. Interface (bouton flottant + panneau) ---------- */
  let host, shadow, fab, panel, body, state = { view: 'list', sel: null, last: null };
  const save = (sc) => { rememberDir(sc); try { window.postMessage({ __pl: 'save', scan: JSON.parse(JSON.stringify(sc, (k, v) => (k[0] === '_' ? undefined : v))) }, location.origin); } catch (e) { /* */ } };

  function ensureUI() {
    if (host || !document.body) return;
    host = document.createElement('div');
    host.id = 'places-libres-ext';
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;inset:auto 0 0 auto';
    shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<style>' + (window.PLR ? window.PLR.CSS : '') + `
      :host{--ease:cubic-bezier(.23,1,.32,1);--drawer:cubic-bezier(.32,.72,0,1)}
      *{-webkit-tap-highlight-color:transparent;box-sizing:border-box}
      button,label{touch-action:manipulation;user-select:none;-webkit-user-select:none;cursor:pointer}
      .fab{position:fixed;right:14px;bottom:calc(96px + env(safe-area-inset-bottom));width:60px;height:60px;border-radius:20px;border:0;background:#0b3d91;color:#fff;font:700 12px system-ui;box-shadow:0 6px 20px rgba(11,61,145,.35),0 1px 3px rgba(0,0,0,.2);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;transition:transform 160ms var(--ease),background-color 200ms ease}
      .fab:active{transform:scale(.94)}
      .fab small{font-size:10px;font-weight:650;opacity:.95}
      .fab.ready{background:#16a05d;box-shadow:0 6px 20px rgba(22,160,93,.38),0 1px 3px rgba(0,0,0,.2)}
      .scrim{position:fixed;inset:0;background:rgba(10,20,35,.42);opacity:0;pointer-events:none;transition:opacity 220ms ease}
      .scrim.on{opacity:1;pointer-events:auto}
      .pan{position:fixed;left:0;right:0;bottom:0;top:max(28px,env(safe-area-inset-top));background:#f4f5f8;display:flex;flex-direction:column;font:14px/1.4 system-ui,-apple-system,Roboto,sans-serif;color:#0f1b2d;border-radius:20px 20px 0 0;box-shadow:0 -10px 40px rgba(10,20,35,.18);transform:translateY(100%);visibility:hidden;transition:transform 220ms var(--ease),visibility 0s 220ms}
      .pan.on{transform:none;visibility:visible;transition:transform 320ms var(--drawer),visibility 0s}
      .grab{width:38px;height:5px;border-radius:3px;background:#cfd5de;margin:8px auto 0}
      .hd{display:flex;align-items:center;gap:8px;padding:8px 12px 10px;border-bottom:1px solid #e3e7ee}
      .hd b{flex:1;font-size:16px;letter-spacing:-.01em;text-align:center}
      .hd button{width:36px;height:36px;border:0;border-radius:12px;background:#e9edf3;color:#0f1b2d;font-size:18px;line-height:1;display:grid;place-items:center;transition:transform 160ms var(--ease)}
      .hd button:active{transform:scale(.92)}
      .bd{flex:1;overflow:auto;overscroll-behavior:contain;padding:14px 14px calc(40px + env(safe-area-inset-bottom))}
      .tr{display:block;width:100%;text-align:left;border:1px solid #e3e7ee;background:#fff;border-radius:16px;padding:12px 14px;margin-bottom:10px;font:inherit;color:inherit;box-shadow:0 1px 2px rgba(15,27,45,.04);transition:transform 160ms var(--ease)}
      .tr:active:not([disabled]){transform:scale(.98)}
      .tr b{font-size:17px;font-variant-numeric:tabular-nums}.tr small{color:#5b6779}
      .bad{display:inline-block;font-size:11.5px;font-weight:600;border-radius:999px;padding:2px 8px;margin:6px 4px 0 0;background:#eef1f5;color:#5b6779}
      .bad.g{background:#e3f6ec;color:#0b6e3f}
      .opt{background:#fff;border:1px solid #e3e7ee;border-radius:16px;padding:12px 14px;margin-bottom:10px}
      .opt h3{margin:0 0 8px;font-size:12px;color:#5b6779;text-transform:uppercase;letter-spacing:.05em}
      .seg{display:flex;flex-wrap:wrap;gap:6px}
      .seg label{border:1px solid #e3e7ee;border-radius:999px;padding:7px 12px;background:#fff;font-weight:600;font-size:13.5px;transition:transform 160ms var(--ease),background-color 200ms ease,color 200ms ease}
      .seg label:active{transform:scale(.96)}
      .seg input{display:none}
      .seg label:has(input:checked){background:#0b3d91;color:#fff;border-color:#0b3d91}
      .go{width:100%;border:0;border-radius:14px;background:#16a05d;color:#fff;font:700 16px system-ui;padding:14px;margin-top:4px;box-shadow:0 4px 14px rgba(22,160,93,.3);transition:transform 160ms var(--ease)}
      .go:active{transform:scale(.97)}
      .sec{width:100%;border:1px solid #e3e7ee;border-radius:14px;background:#fff;color:#0b3d91;font:600 14px system-ui;padding:12px;margin-top:8px;text-decoration:none;display:block;text-align:center;transition:transform 160ms var(--ease)}
      .sec:active{transform:scale(.97)}
      .log{font-size:14px;color:#0f1b2d;background:#fff;border-radius:16px;padding:12px 14px;border:1px solid #e3e7ee;white-space:pre-line}
      .warn{font-size:13px;color:#8a5200;background:#fff3dc;border-radius:12px;padding:10px 12px;margin:8px 0}
      .ttl{font-size:17px;font-weight:750;margin:2px 0 2px;font-variant-numeric:tabular-nums}.sub{color:#5b6779;font-size:13px;margin-bottom:10px}
      @media (prefers-reduced-motion:reduce){.pan,.pan.on{transition:opacity 200ms ease,visibility 0s;transform:none;opacity:0}.pan.on{opacity:1}.fab:active,.tr:active,.go:active,.sec:active,.seg label:active,.hd button:active{transform:none}}
    </style><button class="fab" title="Places libres" aria-label="Places libres"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v9a2 2 0 0 0 2 2h7l2 5"/><path d="M7 15l-1 5M10 9h6"/></svg><small>Places</small></button>
    <div class="scrim"></div><div class="pan" role="dialog" aria-label="Places libres"><div class="grab"></div><div class="hd"><button data-x="back" aria-label="Retour">‹</button><b>Places libres</b><button data-x="close" aria-label="Fermer">✕</button></div><div class="bd"></div></div>`;
    fab = shadow.querySelector('.fab'); panel = shadow.querySelector('.pan'); body = shadow.querySelector('.bd');
    const scrim = shadow.querySelector('.scrim');
    const close = () => { if (PL.busy) return; panel.classList.remove('on'); scrim.classList.remove('on'); };
    fab.addEventListener('click', () => { panel.classList.add('on'); scrim.classList.add('on'); if (!PL.busy && state.view !== 'result') state.view = 'list'; draw(); });
    shadow.querySelector('[data-x=close]').addEventListener('click', close);
    scrim.addEventListener('click', close);
    shadow.querySelector('[data-x=back]').addEventListener('click', () => { if (PL.busy) return; state.view = (state.view === 'result' || state.view === 'err') ? 'opts' : 'list'; draw(); });
    body.addEventListener('click', onClick);
    document.documentElement.appendChild(host);
    updateFab();
  }
  function updateFab() { if (fab) fab.classList.toggle('ready', !!PL.search); }
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function draw() {
    if (state.view === 'list') {
      if (!PL.search) { body.innerHTML = '<div class="log">Fais une recherche de trajet sur SNCF Connect (gare de départ, arrivée, date), attends les résultats, puis touche à nouveau le bouton Places.</div>'; return; }
      const ps = proposals(PL.search.resp);
      body.innerHTML = '<div class="sub">Trains de ta recherche · touche un train</div>' + ps.map((p, i) => {
        const o2 = offerFor(p, '2'), o1 = offerFor(p, '1');
        const badges = (hasMap(o2) ? '<span class="bad g">plan complet 2de</span>' : o2 ? '<span class="bad">2de : sondage</span>' : '<span class="bad">2de complète à la vente</span>') + (o1 ? (hasMap(o1) ? '<span class="bad g">plan 1re</span>' : '<span class="bad">1re</span>') : '');
        const direct = isDirect(p), sold = !(o1 || o2);
        const ok = direct && !sold;
        const why = !direct ? 'correspondance : pas encore gérée' : ((p.status && p.status.label) || 'Complet') + ' : plus aucune place à la vente';
        return '<button class="tr" data-i="' + i + '"' + (ok ? '' : ' disabled style="opacity:.5"') + '><b>' + esc(p.departure && p.departure.timeLabel) + ' → ' + esc(p.arrival && p.arrival.timeLabel) + '</b> <small>' + esc(p.transporterDescription || '') + ' ' + esc(trainNo(p)) + '</small><br>' + (ok ? badges : '<small>' + esc(why) + '</small>') + '</button>';
      }).join('');
      return;
    }
    if (state.view === 'opts') {
      const p = state.sel;
      const o2 = offerFor(p, '2'), o1 = offerFor(p, '1');
      const r = (n, v, l, c) => '<label><input type="radio" name="' + n + '" value="' + v + '"' + (c ? ' checked' : '') + '>' + l + '</label>';
      body.innerHTML = '<div class="ttl">' + esc(p.departure.timeLabel) + ' → ' + esc(p.arrival.timeLabel) + ' · ' + esc(p.transporterDescription || '') + ' ' + esc(trainNo(p)) + '</div><div class="sub">' + esc(p.departure.originStationLabel) + ' → ' + esc(p.arrival.destinationStationLabel) + '</div>' +
        '<div class="opt"><h3>Classe</h3><div class="seg">' + (o2 ? r('cls', '2', '2de', true) : '') + (o1 ? r('cls', '1', '1re', !o2) : '') + '</div></div>' +
        '<div class="opt"><h3>Ce que tu cherches</h3><div class="seg">' + r('side', '', 'Fenêtre ou couloir', true) + r('side', 'FENETRE', 'Fenêtre') + r('side', 'COULOIR', 'Couloir') + '</div><div class="seg" style="margin-top:6px">' + r('deck', '', 'Salle indifférente', true) + r('deck', 'HAUT', 'Salle haute') + r('deck', 'BAS', 'Salle basse') + '</div>' +
        '<div class="seg" style="margin-top:6px"><label><input type="checkbox" name="fwd" checked>Sens de la marche</label><label><input type="checkbox" name="sq">Carré (4 places)</label></div></div>' +
        '<div class="opt"><h3>Sondage</h3><div class="seg">' + r('depth', '6', 'Rapide (~15 s)', true) + r('depth', '12', 'Approfondi (~30 s)') + '</div>' +
        '<div class="warn">En 2de sur TGV INOUI / Intercités, SNCF ne montre pas le plan : l\'extension simule quelques réservations (panier, sans paiement), note les places attribuées, puis les retire du panier. Les places trouvées sont libres à l\'instant du sondage.</div></div>' +
        '<button class="go" data-go="1">Trouver les places libres</button>';
      return;
    }
    if (state.view === 'run' || state.view === 'err') { body.innerHTML = '<div class="log">' + esc(state.log.join('\n')) + '</div>' + (state.view === 'err' ? '<button class="sec" data-back="1">Retour</button>' : ''); return; }
    if (state.view === 'result') {
      const sc = state.last;
      body.innerHTML = '<div class="ttl">' + esc(sc.train.depTime) + ' → ' + esc(sc.train.arrTime) + ' · ' + esc(sc.train.label) + ' ' + esc(sc.train.number) + ' · ' + (sc.cls === '1' ? '1re' : '2de') + '</div><div class="sub">' + esc(window.PLR.summary(sc)) + '</div>' +
        sc.notes.map((n) => '<div class="warn">' + esc(n) + '</div>').join('') + '<div class="rv"></div>' +
        '<button class="sec" data-go="1">Relancer un sondage</button><a class="sec" href="' + PWA_URL + '" target="_blank" rel="noopener">Ouvrir l\'appli (historique)</a>';
      window.PLR.render(body.querySelector('.rv'), sc, { onChange: save });
    }
  }

  async function onClick(e) {
    const t = e.target.closest('[data-i],[data-go],[data-back]');
    if (!t || PL.busy) return;
    if (t.dataset.back) { state.view = 'opts'; draw(); return; }
    if (t.dataset.i != null) { state.sel = proposals(PL.search.resp)[+t.dataset.i]; state.view = 'opts'; draw(); return; }
    if (t.dataset.go) {
      if (state.view === 'result') { state.view = 'opts'; draw(); return; }
      const v = (n) => { const x = body.querySelector('input[name=' + n + ']:checked'); return x ? x.value : ''; };
      const opts = { cls: v('cls') || '2', side: v('side') || null, deck: v('deck') || null, forward: !!body.querySelector('input[name=fwd]:checked'), square: !!body.querySelector('input[name=sq]:checked'), depth: +v('depth') || 6 };
      state.view = 'run'; state.log = []; draw();
      try {
        const sc = await scan(state.sel.travelId, opts, (m) => { state.log.push(m); draw(); });
        state.last = sc; state.view = 'result'; save(sc); draw();
      } catch (err) {
        state.log.push('✖ ' + err.message); state.view = 'err'; draw();
      }
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ensureUI); else ensureUI();
  setInterval(ensureUI, 2000);
})();
