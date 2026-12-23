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
      // Les voitures que SNCF ne détaille pas (autre classe complète, Intercités…) arrivent sans grille : on les garde sans plan.
      const withGrid = (c.decks || []).filter((dk) => dk.deckGrid && Array.isArray(dk.deckGrid.deckCells));
      coaches.push({ n: String(c.number), cls: String(c.travelClass || ''), nomap: withGrid.length < (c.decks || []).length && !withGrid.length ? 1 : undefined, decks: withGrid.map((dk) => ({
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
    // D'abord la place que SNCF donnerait à un voyageur sans préférence (cas le plus courant).
    const plan = [{ pax: 1, choices: opts.deck && codes.decks.includes(opts.deck) ? [opts.deck] : [], ff: !!opts.forward }];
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
    // Places restantes sous le plafond : une réservation de groupe (jusqu'à 9) découvre d'un coup plusieurs places libres.
    const used = plan.reduce((a, x) => a + x.pax, 0), room = Math.min(9, MAX_HELD - used);
    if (room >= 2) plan.push({ pax: room, choices: opts.deck && codes.decks.includes(opts.deck) ? [opts.deck] : [], ff: false });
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

  async function runPlan(plan, c) {
    const { result, itId, travelId, number, opts, held, progress } = c;
    const seen = new Set();
    let probeOffer = c.off, curPax = 1;
    for (let i = 0; i < plan.length; i++) {
      const st = plan[i];
      if (held.length + st.pax > MAX_HELD) break;
      if (st.pax !== curPax) {
        progress((c.label || 'Recherche') + ' pour ' + st.pax + ' voyageurs' + (st.choices.includes('CLUB_QUATRE') ? ' (carré)' : '') + '…');
        const s4 = await searchWith(st.pax);
        const p4 = proposals(s4.resp).find((x) => x.travelId === travelId);
        probeOffer = p4 && offerFor(p4, opts.cls);
        curPax = probeOffer ? st.pax : -1;
        if (!probeOffer) { result.notes.push('Pas de ' + st.pax + ' places libres ensemble.'); continue; }
      }
      progress('Simulation ' + (i + 1) + '/' + plan.length + ' (' + (st.pax > 1 ? st.pax + ' voyageurs, ' : '') + (st.choices.join(' + ') || 'indifférent').toLowerCase() + (st.ff ? ', sens de la marche' : '') + ')…');
      try {
        const r = await simulate(itId, probeOffer, st.choices, st.ff, number, seen);
        held.push(...r.ids);
        pendingSet(pendingGet().concat(r.ids));
        for (const s of r.seats) if (!result.free.some((f) => f.coach === s.coach && normN(f.num) === normN(s.num))) result.free.push(Object.assign({ src: c.src }, s));
      } catch (e) {
        // « dernières places vendues » = aucune place ne correspond à CETTE préférence : on passe à la suivante.
        const none = /derni[eè]res places|plus de place|complet|aucune place/i.test(e.message);
        if (c.src === 'probe' && !none) result.notes.push('Simulation ' + (i + 1) + ' refusée : ' + e.message);
        if (none && !/robot/i.test(e.message)) { c.refused = (c.refused || 0) + 1; continue; }
        break;
      }
      await sleep(PAUSE_MS);
    }
  }
  const normN = (n) => String(n).replace(/^0+/, '');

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
        const nMap = result.free.length;
        if (opts.complete !== false && nMap) {
          // Essais réels (OUIGO) : ces places sortent surtout sur des demandes de groupe avec une préférence de salle ou de côté.
          const cc = choiceCodes(off);
          // OUIGO n'annonce pas ses préférences mais les accepte : on les déduit du plan (salles haute et basse).
          const duplex = layout.coaches.some((co) => co.decks.some((d) => d.t === 'T'));
          const prefs = cc.has ? ['BAS', 'HAUT'].filter((c) => cc.decks.includes(c)).concat(['COULOIR', 'FENETRE'].filter((c) => cc.seats.includes(c)))
            : (duplex ? ['BAS', 'HAUT'] : []).concat(['COULOIR', 'FENETRE']);
          const xplan = (prefs.length ? prefs : ['']).slice(0, 4).map((c) => ({ pax: 4, choices: c ? [c] : [], ff: false }));
          await runPlan(xplan, { result, itId, travelId, off, number, opts, held, progress, src: 'extra', label: 'Recherche de places hors plan' });
        }
        const extra = result.free.length - nMap;
        applyDir(result, hint);
        result.notes.push('Plan officiel : ' + nMap + ' place(s) au choix sur le plan.' + (extra ? ' ' + extra + ' autre(s) place(s) libre(s) trouvée(s) en simulant des réservations : SNCF les attribue automatiquement sans les proposer au choix.' : ''));
        return result;
      }
      // Sinon : sondage par simulations de réservation.
      result.mode = 'probe';
      const codes = choiceCodes(off);
      await runPlan(buildPlan(opts, codes), { result, itId, travelId, off, number, opts, held, progress, src: 'probe' });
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
  // Accès pour les essais automatiques (aucun effet sur l'interface).
  PL.t = { api, searchWith, getLayout, simulate, removeFromCart, pendingGet, pendingSet, proposals, offerFor, segsOf, hasMap, trainNo, isDirect, choiceCodes, buildPlan };

  /* ---------- 3. Interface (bouton flottant + panneau) ---------- */
  let host, shadow, fab, panel, body, state = { view: 'list', sel: null, last: null };
  const save = (sc) => { rememberDir(sc); try { window.postMessage({ __pl: 'save', scan: JSON.parse(JSON.stringify(sc, (k, v) => (k[0] === '_' ? undefined : v))) }, location.origin); } catch (e) { /* */ } };

  function ensureUI() {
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
      .warn{font-size:13.5px;color:var(--pl-ink2);border-left:3px solid #e0a100;padding:1px 0 1px 10px;margin:12px 0 0}
      .ttl{font:800 34px/1 "PL Barlow Condensed","PL Barlow",sans-serif;margin:4px 0 4px}.sub{color:var(--pl-ink2);font-size:14px;margin-bottom:10px}
      .sub b.ok{font-weight:600;color:var(--pl-go-ink)}
      .rv{margin-top:6px}
      @media (prefers-reduced-motion:reduce){.pan,.pan.on{transition:opacity 200ms ease,visibility 0s;transform:none;opacity:0}.pan.on{opacity:1}.fab:active,.tr:active,.go:active,.sec:active,.seg label:active,.hd button:active{transform:none}.prog i{animation:none;width:100%}}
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
      if (!PL.search) { body.innerHTML = '<h2 class="h">Aucune recherche captée</h2><div class="log">Fais une recherche de trajet sur SNCF Connect (gare de départ, arrivée, date), attends les résultats, puis touche à nouveau le bouton Places.</div>'; return; }
      const ps = proposals(PL.search.resp);
      body.innerHTML = '<h2 class="h">Trains de ta recherche</h2><p class="sub">Touche un train pour trouver ses places libres.</p><div class="rule"></div>' + ps.map((p, i) => {
        const o2 = offerFor(p, '2'), o1 = offerFor(p, '1');
        const badges = '<span class="st">' + [hasMap(o2) ? '<b>2de : plan complet</b>' : o2 ? '2de : sondage' : '2de complète', o1 ? (hasMap(o1) ? '<b>1re : plan complet</b>' : '1re') : ''].filter(Boolean).join(' · ') + '</span>';
        const direct = isDirect(p), sold = !(o1 || o2);
        const ok = direct && !sold;
        const why = !direct ? 'correspondance : pas encore gérée' : ((p.status && p.status.label) || 'Complet') + ' : plus aucune place à la vente';
        return '<button class="tr" data-i="' + i + '"' + (ok ? '' : ' disabled') + '><span class="tm">' + esc(p.departure && p.departure.timeLabel) + '</span><span class="tw"><b>' + esc(p.arrival && p.arrival.destinationStationLabel || '') + ' <i>' + esc(p.arrival && p.arrival.timeLabel) + '</i></b><small>' + esc(p.transporterDescription || '') + ' ' + esc(trainNo(p)) + '</small>' + (ok ? badges : '<span class="st">' + esc(why) + '</span>') + '</span>' + (ok ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>' : '') + '</button>';
      }).join('');
      return;
    }
    if (state.view === 'opts') {
      const p = state.sel;
      const o2 = offerFor(p, '2'), o1 = offerFor(p, '1');
      const r = (n, v, l, c) => '<label><input type="radio" name="' + n + '" value="' + v + '"' + (c ? ' checked' : '') + '>' + l + '</label>';
      body.innerHTML = '<div class="ttl">' + esc(p.departure.timeLabel) + ' → ' + esc(p.arrival.timeLabel) + '</div><div class="sub">' + esc(p.departure.originStationLabel) + ' → ' + esc(p.arrival.destinationStationLabel) + ' · ' + esc(p.transporterDescription || '') + ' ' + esc(trainNo(p)) + '</div>' +
        '<div class="opt"><h3>Classe</h3><div class="seg">' + (o2 ? r('cls', '2', '2de', true) : '') + (o1 ? r('cls', '1', '1re', !o2) : '') + '</div></div>' +
        '<div class="opt"><h3>Ce que tu cherches</h3><div class="seg">' + r('side', '', 'Fenêtre ou couloir', true) + r('side', 'FENETRE', 'Fenêtre') + r('side', 'COULOIR', 'Couloir') + '</div><div class="seg" style="margin-top:6px">' + r('deck', '', 'Salle indifférente', true) + r('deck', 'HAUT', 'Salle haute') + r('deck', 'BAS', 'Salle basse') + '</div>' +
        '<div class="seg" style="margin-top:6px"><label><input type="checkbox" name="fwd" checked>Sens de la marche</label><label><input type="checkbox" name="sq">Carré (4 places)</label></div></div>' +
        '<div class="opt"><h3>Sondage</h3><div class="seg">' + r('depth', '6', 'Rapide (~15 s)', true) + r('depth', '12', 'Approfondi (~30 s)') + '</div>' +
        '<div class="warn">En 2de sur TGV INOUI / Intercités, SNCF ne montre pas le plan : l\'extension simule quelques réservations (panier, sans paiement), note les places attribuées, puis les retire du panier. Les places trouvées sont libres à l\'instant du sondage.</div></div>' +
        '<button class="go" data-go="1">Trouver les places libres</button>';
      return;
    }
    if (state.view === 'run' || state.view === 'err') { body.innerHTML = '<h2 class="h">' + (state.view === 'run' ? 'Sondage en cours' : 'Sondage interrompu') + '</h2>' + (state.view === 'run' ? '<div class="prog"><i></i></div>' : '') + '<div class="log">' + esc(state.log.join('\n')) + '</div>' + (state.view === 'err' ? '<button class="sec" data-back="1">Retour</button>' : ''); return; }
    if (state.view === 'result') {
      const sc = state.last;
      body.innerHTML = '<div class="ttl">' + esc(sc.train.depTime) + ' → ' + esc(sc.train.arrTime) + '</div><div class="sub">' + esc(sc.train.label) + ' ' + esc(sc.train.number) + ' · ' + (sc.cls === '1' ? '1re classe' : '2de classe') + ' · <b class="ok">' + esc(window.PLR.summary(sc)) + '</b></div>' +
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
