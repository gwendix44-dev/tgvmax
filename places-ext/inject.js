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
    if (PL.onSearch) PL.onSearch();
  }
  const XO = XMLHttpRequest.prototype.open, XS = XMLHttpRequest.prototype.send, XH = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.open = function (m, u) { this.__pl = { m: String(m).toUpperCase(), u: String(u), h: {} }; return XO.apply(this, arguments); };
  XMLHttpRequest.prototype.setRequestHeader = function (k, v) { if (this.__pl) this.__pl.h[k] = v; return XH.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function (b) {
    const r = this.__pl;
    // Les appels de la page à l'API (accueil, suggestions de gares…) portent les mêmes en-têtes de session :
    // on les reprend, ce qui évite d'avoir à faire une première recherche.
    if (r && !this.__plOwn && /\/bff\/api\//.test(r.u) && Object.keys(r.h).some((k) => /x-bff-key/i.test(k))) PL.headers = Object.assign({}, r.h);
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
      if (/\/bff\/api\//.test(u) && !(init && init.__plOwn)) {
        const h = {}; const src = (init && init.headers) || (input && input.headers);
        if (src) { if (typeof src.forEach === 'function') src.forEach((v, k) => { h[k] = v; }); else Object.assign(h, src); }
        if (Object.keys(h).some((k) => /x-bff-key/i.test(k))) PL.headers = h;
      }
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

  // L'interface (panneau) est dans panel.js ; le sondage rapide dans fast.js.
  PL.save = (sc) => { rememberDir(sc); try { window.postMessage({ __pl: 'save', scan: JSON.parse(JSON.stringify(sc, (k, v) => (k[0] === '_' ? undefined : v))) }, location.origin); } catch (e) { /* */ } };
  PL.onSearch = null;
})();
