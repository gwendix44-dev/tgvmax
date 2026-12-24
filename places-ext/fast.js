/* Places libres – sondage rapide (monde MAIN, après inject.js).
   En 20 secondes au plus : retrouve le train, lit le plan s'il existe, puis lance des dizaines de simulations de réservation
   en parallèle (sans paiement), surtout « à côté d'un proche » pour viser chaque zone de chaque voiture. Toutes les simulations
   sont retirées du panier à la fin. Rend la liste des places confirmées libres et une estimation du nombre total. */
(() => {
  'use strict';
  const P = window.__PL;
  if (!P || !P.t || P.fast) return;
  const t = P.t;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const uuid = () => crypto.randomUUID();
  const normN = (n) => String(n || '').replace(/\D/g, '').replace(/^0+/, '');
  const HKEY = '__pl_h', TKEY = '__pl_tpl';

  /* ---------- Session : en-têtes et modèle de recherche gardés d'une visite à l'autre ---------- */
  const load = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  function remember() {
    try {
      if (P.headers) localStorage.setItem(HKEY, JSON.stringify(P.headers));
      if (P.search && P.search.body) localStorage.setItem(TKEY, JSON.stringify(P.search.body));
    } catch (e) { /* */ }
  }
  setInterval(remember, 3000);
  if (!P.headers) P.headers = load(HKEY);
  // Modèle de recherche par défaut (structure de la recherche SNCF Connect, 1 adulte sans carte) :
  // évite d'exiger une première recherche manuelle. Remplacé par la vraie recherche de l'utilisateur si elle existe.
  const DEFAULT_TPL = { schedule: { outward: { date: '', arrivalAt: false } }, mainJourney: { origin: { id: '', label: '', geolocation: false, isEditable: true, codes: [] }, destination: { id: '', label: '', geolocation: false, isEditable: true, codes: [] } },
    passengers: [{ id: '0', discountCards: [], typology: 'ADULT', displayName: '30 - 59 ans', withoutSeatAssignment: false, hasDisability: false, hasWheelchair: false }],
    pets: [], itineraryId: '', forceDisplayResults: true, trainExpected: true, wishBike: false, strictMode: false, directJourney: false, transporterLabels: [], metadataY: {}, userNavigation: ['IS_NOT_BUSINESS'] };
  const template = () => (P.search && P.search.body) || load(TKEY) || DEFAULT_TPL;
  P.ready = () => !!(P.headers && template());

  /* ---------- Gares et trains ---------- */
  async function places(q) {
    const r = await t.api('POST', '/bff/api/v2/autocomplete', { searchTerm: q, resultTypes: ['PLACE'], recentSearchTypes: [] });
    const out = [];
    for (const s of (r.j && r.j.places) || []) for (const x of s.results || []) if (/^(CITY|STATION|RESARAIL|UIC)/.test(x.id)) out.push({ id: x.id, label: x.label, codes: x.codes || [] });
    return out.slice(0, 8);
  }
  async function placeOf(v) { if (v && v.id) return v; const l = await places(String(v || '')); if (!l.length) throw new Error('Gare introuvable : ' + v); return l[0]; }

  async function search(from, to, dateISO, n, itId) {
    const tpl = template();
    if (!tpl || !P.headers) throw new Error('Fais une première recherche sur SNCF Connect (n\'importe quel trajet) pour activer Places libres.');
    const b = JSON.parse(JSON.stringify(tpl));
    b.mainJourney.origin = Object.assign({}, b.mainJourney.origin, { id: from.id, label: from.label, codes: from.codes || [] });
    b.mainJourney.destination = Object.assign({}, b.mainJourney.destination, { id: to.id, label: to.label, codes: to.codes || [] });
    if (b.mainJourney.via) delete b.mainJourney.via;
    b.schedule = { outward: { date: dateISO, arrivalAt: false } };
    b.passengers = Array.from({ length: n }, (_, i) => Object.assign({}, tpl.passengers[0], { id: String(i), discountCards: [] }));
    b.directJourney = false;
    b.itineraryId = itId || uuid();
    const r = await t.api('POST', '/bff/api/v1/itineraries', b);
    if (r.st !== 200) throw new Error('Recherche refusée par SNCF (' + ((r.j && (r.j.details || r.j.title)) || r.st) + ')');
    return { body: b, resp: r.j, itId: b.itineraryId };
  }
  const iso = (date, time) => date + 'T' + (time || '00:00') + ':00' + (() => { const o = -new Date(date + 'T12:00:00').getTimezoneOffset(); const s = o >= 0 ? '+' : '-'; const a = Math.abs(o); return s + String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0'); })();
  const brief = (p) => ({ travelId: p.travelId, no: t.trainNo(p), label: String(p.transporterDescription || '').replace(/^Direct\s*/i, ''), dep: p.departure && p.departure.timeLabel, arr: p.arrival && p.arrival.timeLabel,
    from: p.departure && p.departure.originStationLabel, to: p.arrival && p.arrival.destinationStationLabel, direct: t.isDirect(p), c2: !!t.offerFor(p, '2'), c1: !!t.offerFor(p, '1') });

  // Trains d'un trajet, à partir d'une heure (jusqu'à 3 pages de résultats)
  async function trains(q) {
    const from = await placeOf(q.from), to = await placeOf(q.to);
    const seen = new Map();
    let time = q.time || '00:00';
    for (let page = 0; page < 3; page++) {
      const s = await search(from, to, iso(q.date, time), 1);
      const ps = t.proposals(s.resp).filter((p) => String(p.travelId).startsWith(q.date));
      for (const p of ps) seen.set(p.travelId, brief(p));
      if (q.no && [...seen.values()].some((x) => x.no === String(q.no))) break;
      const last = ps[ps.length - 1];
      if (!last || page === 2 || !q.no) break;
      const lt = last.departure && last.departure.timeLabel;
      if (!lt || lt <= time) break;
      const [h, m] = lt.split(':').map(Number); time = String(h).padStart(2, '0') + ':' + String(Math.min(59, m + 1)).padStart(2, '0');
    }
    return { from, to, list: [...seen.values()].filter((x) => x.direct) };
  }

  /* ---------- Sondage rapide ---------- */
  async function fast(q, progress) {
    const T0 = Date.now(), budget = q.budget || 20000, maxHeld = q.maxHeld || 80;
    const until = T0 + budget - (q.seq === false || q.legacy ? 5000 : 4500);   // temps gardé pour vider le panier
    const say = (m, pct) => { try { progress && progress(m, pct == null ? Math.min(0.97, (Date.now() - T0) / budget) : pct); } catch (e) { /* */ } };
    const from = await placeOf(q.from), to = await placeOf(q.to);
    say('Recherche du train…');
    const s1 = await search(from, to, iso(q.day, q.time || '00:00'), 1);
    let p = t.proposals(s1.resp).find((x) => x.travelId === q.travelId || (q.no && t.trainNo(x) === String(q.no)));
    let itMain = s1.itId;
    if (!p && q.no) { const r = await trains({ from, to, date: q.day, no: q.no }); const hit = r.list.find((x) => x.no === String(q.no)); if (hit) { const s2 = await search(from, to, iso(q.day, hit.dep), 1); p = t.proposals(s2.resp).find((x) => x.travelId === hit.travelId); itMain = s2.itId; } }
    if (!p) throw new Error('Train introuvable sur ce trajet à cette date.');
    const cls = q.cls || '2';
    const off = t.offerFor(p, cls);
    if (!off) throw new Error('Plus aucune place vendue en ' + (cls === '1' ? '1re' : '2de') + ' sur ce train.');
    const number = t.trainNo(p), travelId = p.travelId;
    const train = { travelId, number, label: String(p.transporterDescription || '').replace(/^Direct\s*/i, ''), dep: p.departure && p.departure.originStationLabel, arr: p.arrival && p.arrival.destinationStationLabel,
      depTime: p.departure && p.departure.timeLabel, arrTime: p.arrival && p.arrival.timeLabel, date: String((p.departure && p.departure.dateLabel) || '').replace(/^Aller\s*:\s*/, ''), day: String(travelId).slice(0, 10) };
    const result = { v: 1, id: uuid(), ts: Date.now(), cls, train, layout: null, free: [], forward: null, notes: [], fast: true };

    // Plan : celui de la classe s'il existe, sinon celui de l'autre classe (même rame)
    const mapOffer = [off, t.offerFor(p, '1'), t.offerFor(p, '2')].find((o) => o && t.hasMap(o));
    if (mapOffer) {
      say('Lecture du plan…');
      try { const L = await t.getLayout(itMain, mapOffer); result.layout = L.layout; result.forward = L.dirHint || null; } catch (e) { /* plan indisponible */ }
    }
    const fromMap = mapOffer === off && result.layout && !q.forceProbe;
    const key = (c, n) => String(c) + '|' + normN(n);
    const freeKeys = new Set(), knownIn = {};
    const add = (s, src) => { const k = key(s.coach, s.num); if (freeKeys.has(k)) return false; freeKeys.add(k); knownIn[String(s.coach)] = (knownIn[String(s.coach)] || 0) + 1; result.free.push(Object.assign({ src }, s, { num: normN(s.num) })); return true; };
    if (fromMap) {
      result.mode = 'map';
      for (const co of result.layout.coaches) for (const d of co.decks) for (const c of d.cells.split(';')) { const x = c.split(','); if (x[4] === 'SEAT' && x[6] && x[7] === '1') add({ coach: co.n, num: x[6], desc: '' }, 'map'); }
    } else result.mode = 'probe';
    if (q.forceProbe && mapOffer === off && result.layout) { let n = 0; for (const co of result.layout.coaches) for (const d of co.decks) for (const c of d.cells.split(';')) { const x = c.split(','); if (x[4] === 'SEAT' && x[6] && x[7] === '1') n++; } result.truth = n; }
    const nMap = result.free.length;

    // Cibles « à côté d'un proche » : chaque zone de chaque voiture de la classe, dans un ordre qui alterne les voitures
    const seg0 = t.segsOf(off)[0];
    const closeTo = !!(seg0 && seg0.closeToPlacementMode);
    const lay = result.layout || (window.PLR && PLR.guessMaterial && (() => { const g = PLR.guessMaterial(Object.assign({}, result)); return g && g.coaches ? { coaches: g.coaches } : null; })());
    const seatsByCoach = new Map();
    if (lay) for (const co of lay.coaches) {
      if (!co.decks || !co.decks.length) continue;
      const nums = [];
      for (const d of co.decks) for (const c of d.cells.split(';')) { const x = c.split(','); if (x[4] === 'SEAT' && x[6]) nums.push(+normN(x[6])); }
      if (!nums.length) continue;
      const clsOk = String(co.cls) === cls || /OUIGO/i.test(train.label) || !co.cls;
      if (clsOk) seatsByCoach.set(String(co.n), nums.sort((a, b) => a - b));
    }
    const targets = [];
    {
      const per = [...seatsByCoach.entries()].map(([c, nums]) => { const step = Math.max(3, Math.round(nums.length / 10)); const l = []; for (let i = Math.floor(step / 2); i < nums.length; i += step) l.push({ coach: c, num: String(nums[i]), rank: i }); return l; });
      for (let i = 0; per.some((l) => l[i]); i++) for (const l of per) if (l[i]) targets.push(l[i]);
    }

    // Travailleurs en parallèle, chacun sur son propre itinéraire (le panier reste cohérent)
    const held = [], samples = [];
    let heldSeats = 0, stop = false, sims = 0, refused = 0;
    const errs = {};
    const codes = t.choiceCodes(off);
    const duplex = !!(lay && lay.coaches.some((co) => co.decks && co.decks.some((d) => d.t === 'T')));
    const prefPool = (codes.has ? ['BAS', 'HAUT'].filter((c) => codes.decks.includes(c)).concat(['FENETRE', 'COULOIR'].filter((c) => codes.seats.includes(c))) : (duplex ? ['BAS', 'HAUT'] : []).concat(['FENETRE', 'COULOIR']));
    async function book(itId, offer, sel, pax) {
      const segs = t.segsOf(offer);
      const body = { itineraryId: itId, selectedTravelId: offer.id, discountCardPushSelected: false,
        selectedPlacements: { inwardSelectedPlacement: [], outwardSelectedPlacement: segs.map((s) => Object.assign({ segmentId: s.segmentInfo.segmentId }, sel)) }, segmentSelectedAdditionalServices: [] };
      const r = await t.api('POST', '/bff/api/v1/book', body);
      sims++;
      if (r.st !== 200 || !r.j || !r.j.items) { const m = (r.j && (r.j.details || (r.j.description && r.j.description.message))) || ('erreur ' + r.st); throw new Error(m); }
      return r.j.items;
    }
    function harvest(items, mine, src, target) {
      const got = [];
      for (const it of items) {
        if (mine.has(it.id)) continue;
        const tsa = (it.trip && it.trip.outwardJourney && it.trip.outwardJourney.transportersSeatAssignments) || [];
        if (!tsa.some((x) => String(x.transporter && x.transporter.number) === number)) continue;
        mine.add(it.id); held.push(it.id); t.pendingSet(t.pendingGet().concat([it.id]));
        for (const x of tsa) for (const a of x.seatAssignments || []) for (const s of a.seats || []) {
          const seat = { coach: normN((a.coach && a.coach.number) || ''), num: normN(s.number), desc: String(s.description || '').replace(/\u00a0/g, ' '), deck: (a.deck && a.deck.position) || '' };
          if (!seat.num) continue;
          got.push(seat); add(seat, src);
        }
      }
      if (target && got[0]) samples.push({ target, got: got.find((g) => String(g.coach) === String(target.coach) && normN(g.num) === normN(target.num)) || got[0], heldNear: heldNear(target) });
      return got;
    }
    const heldRanks = new Map();   // voiture → rangs déjà bloqués (pour l'estimation)
    const spans = [];               // zones explorées par les groupes (rangs attribués)
    function rankOf(c, n) { const l = seatsByCoach.get(String(c)); if (!l) return -1; return l.indexOf(+normN(n)); }
    function heldNear(tg) { const l = heldRanks.get(tg.coach) || []; return l.some((r) => Math.abs(r - tg.rank) <= 3); }
    function noteHeld(seats) { for (const s of seats) { const r = rankOf(s.coach, s.num); if (r >= 0) { if (!heldRanks.has(s.coach)) heldRanks.set(s.coach, []); heldRanks.get(s.coach).push(r); } } }
    const room = (pax) => !stop && Date.now() < until && heldSeats + pax <= maxHeld;

    async function worker(kind, pax, pick) {
      // Chaque offre correspond à un tarif dont le stock est limité : quand il est épuisé (« dernières places »),
      // on relance la recherche pour obtenir l'offre suivante, et on réessaie la même simulation.
      let s, offer, refresh = 0;
      async function fresh() {
        try { s = await search(from, to, iso(train.day, train.depTime), pax); } catch (e) { return false; }
        const pw = t.proposals(s.resp).find((x) => x.travelId === travelId);
        offer = pw && t.offerFor(pw, cls);
        return !!offer;
      }
      if (!(await fresh())) return;
      const mine = new Set();
      let fails = 0, retry = null;
      while (room(pax) && fails < (q.release ? 6 : 3)) {
        const job = retry || pick();
        retry = null;
        if (!job) return;
        heldSeats += pax;
        try {
          const items = await book(s.itId, offer, job.sel, pax);
          const got = harvest(items, mine, job.src, job.target);
          if (q.release) {
            const ids = items.filter((it) => mine.has(it.id)).map((it) => it.id);
            await Promise.all(ids.map((id) => t.api('DELETE', '/bff/api/v1/carts/travels/' + id, null).catch(() => null)));
            t.pendingSet(t.pendingGet().filter((x) => !ids.includes(x)));
            heldSeats -= pax;
          } else { noteHeld(got); heldSeats += got.length - pax; }
          fails = 0;
          say((fromMap ? 'Places hors plan' : 'Places libres trouvées') + ' : ' + (result.free.length - nMap) + ' · ' + sims + ' simulations');
        } catch (e) {
          heldSeats -= pax;
          if (/robot/i.test(e.message)) { stop = true; result.notes.push(e.message); return; }
          refused++; errs[e.message.slice(0, 70)] = (errs[e.message.slice(0, 70)] || 0) + 1;
          if (!q.release && /derni[eè]res places/i.test(e.message) && !job.retried && refresh < 6 && room(pax)) {
            refresh++;
            if (await fresh()) { job.retried = true; retry = job; continue; }
            return;
          }
          fails++;
          if (job.onRefuse) job.onRefuse();
        }
      }
    }
    let ti = 0;
    const pickTarget = () => { while (ti < targets.length) { const tg = targets[ti++]; if (!freeKeys.has(key(tg.coach, tg.num)) || fromMap) return { sel: { selectedCloseToPlacementMode: { coachNumber: tg.coach, seatNumber: tg.num } }, src: 'probe', target: Object.assign({ k0: knownIn[String(tg.coach)] || 0 }, tg) }; } return null; };
    const pool = prefPool.slice();
    let pi = 0;
    const pickPref = (paxTag) => () => { if (!pool.length || (q.release && pi >= pool.length)) return null; const c = pool[pi++ % pool.length]; return { sel: { selectedPreferencesPlacementMode: { berthLevelChoices: [], placementChoices: [c], facingForward: false } }, src: fromMap ? 'extra' : 'probe', onRefuse: () => { const i = pool.indexOf(c); if (i >= 0 && paxTag === 1) pool.splice(i, 1); } }; };
    const pickNone = (() => { let used = false; return () => (used ? null : (used = true, { sel: { selectedPreferencesPlacementMode: { berthLevelChoices: [], placementChoices: [], facingForward: false } }, src: fromMap ? 'extra' : 'probe' })); })();
    const pickSquare = (() => { let n = 0; return () => (codes.seats.includes('CLUB_QUATRE') && n++ < 3 ? { sel: { selectedPreferencesPlacementMode: { berthLevelChoices: [], placementChoices: ['CLUB_QUATRE'], facingForward: false } }, src: fromMap ? 'extra' : 'probe' } : null); })();

    say(fromMap ? 'Plan lu : ' + nMap + ' places. Recherche des places hors plan…' : 'Simulations en cours…');
    const jobs = [];
    if (q.seq !== false && !q.legacy) {
      // Une seule simulation à la fois : envoyées en parallèle, SNCF réécrit le panier et certaines simulations
      // en disparaissent sans libérer leurs places (bloquées ensuite de longues minutes). En série, chaque
      // simulation reste au panier jusqu'à la fin (les suivantes trouvent donc d'autres places), puis tout est retiré.
      // Groupes de 9 voyageurs « à côté d'un proche » : 9 places libres par simulation, réparties dans les voitures.
      let pax = fromMap ? 4 : 9, sIt = null, offer = null;
      const refresh = async () => { try { sIt = await search(from, to, iso(train.day, train.depTime), pax); } catch (e) { offer = null; return; } const pw = t.proposals(sIt.resp).find((x) => x.travelId === travelId); offer = pw && t.offerFor(pw, cls); };
      await refresh();
      while (!offer && pax > 1) { pax = pax > 4 ? 4 : pax > 2 ? 2 : 1; await refresh(); }
      const mine = new Set();
      const tried = new Set();
      const ranksKnown = (c) => { const l = seatsByCoach.get(c) || []; const out = []; for (const k of freeKeys) { const [kc, kn] = k.split('|'); if (kc === c) { const i = l.indexOf(+kn); if (i >= 0) out.push(i); } } return out; };
      let lastC = -1;
      const coachesL = [...seatsByCoach.keys()];
      const nextTarget = () => {
        for (let k = 0; k < coachesL.length; k++) {
          lastC = (lastC + 1) % coachesL.length;
          const c = coachesL[lastC], l = seatsByCoach.get(c), kn = ranksKnown(c);
          let best = -1, bd = -1;
          for (let i = 0; i < l.length; i++) {
            const kk = c + '|' + l[i]; if (tried.has(kk) || freeKeys.has(kk)) continue;
            const d = kn.length ? Math.min(...kn.map((j) => Math.abs(j - i))) : 100 + Math.min(i + 1, l.length - i);
            if (d > bd) { bd = d; best = i; }
          }
          if (best >= 0 && bd >= 3) { tried.add(c + '|' + l[best]); return { coach: c, num: String(l[best]), rank: best, k0: knownIn[c] || 0 }; }
        }
        return null;
      };
      const prefs = prefPool.slice();
      let shot = 0, fails = 0;
      const roundHeld = new Set();
      // Libération vérifiée du panier (utilisée entre deux tranches de recherche prolongée)
      const releaseHeld = async () => {
        const ids0 = t.pendingGet(); let left = ids0.slice();
        for (let round = 0; round < 3; round++) {
          if (left.length) await Promise.all(left.map((id) => t.api('DELETE', '/bff/api/v1/carts/travels/' + id, null).catch(() => null)));
          let cart = null; try { cart = await t.api('GET', '/bff/api/v1/carts', null); } catch (e) { /* */ }
          left = ((cart && cart.j && cart.j.items) || []).map((it) => it.id).filter((id) => ids0.includes(id));
          if (!left.length) break;
        }
        t.pendingSet(left); heldSeats = 0; mine.clear(); roundHeld.clear();
      };
      // Recherche prolongée : après le premier résultat (≈ 17 s), tranches de ~15 s jusqu'à q.total,
      // en libérant le panier entre deux tranches. q.onPartial reçoit le résultat intermédiaire.
      const total = Math.max(budget, q.total || budget);
      let endAt = until, partialSent = false;
      for (;;) {
      while (offer && !stop && Date.now() < endAt && heldSeats + pax <= Math.max(maxHeld, 90)) {
        let sel, tg = null;
        if (shot === 0) sel = { selectedPreferencesPlacementMode: { berthLevelChoices: [], placementChoices: [], facingForward: false } };
        else if (closeTo && !fromMap && (tg = nextTarget())) sel = { selectedCloseToPlacementMode: { coachNumber: tg.coach, seatNumber: tg.num } };
        else if (prefs.length) sel = { selectedPreferencesPlacementMode: { berthLevelChoices: [], placementChoices: [prefs[shot % prefs.length]], facingForward: false } };
        else sel = { selectedPreferencesPlacementMode: { berthLevelChoices: [], placementChoices: [], facingForward: false } };
        shot++;
        say((fromMap ? 'Places hors plan' : 'Simulation ' + shot) + ' · ' + freeKeys.size + ' places trouvées');
        try {
          const items = await book(sIt.itId, offer, sel, pax);
          const got = harvest(items, mine, fromMap ? 'extra' : 'probe', tg);
          heldSeats += got.length; noteHeld(got);
          if (tg && got.length >= 3) {
            const rk = got.filter((g) => String(g.coach) === tg.coach).map((g) => rankOf(g.coach, g.num)).filter((r) => r >= 0);
            spans.push({ coach: tg.coach, ranks: rk, target: tg.rank, held: [...roundHeld].filter((k) => k.split('|')[0] === tg.coach).map((k) => rankOf(tg.coach, k.split('|')[1])).filter((r) => r >= 0) });
          }
          for (const g of got) roundHeld.add(String(g.coach) + '|' + normN(g.num));
          if (!got.length) fails++;
        } catch (e) {
          refused++; errs[e.message.slice(0, 40)] = (errs[e.message.slice(0, 40)] || 0) + 1;
          if (/derni|vendu|complet|plus de place/i.test(e.message)) {
            if (pax === 1) { result.complete = !fromMap; break; }
            pax = pax > 4 ? 4 : pax > 2 ? 2 : 1; await refresh();
            if (!offer) { result.complete = !fromMap; break; }
          } else if (++fails > 5) break;
        }
        if (fromMap && shot >= 6) break;
      }
      if (fromMap || result.complete || stop || !offer || Date.now() > T0 + total - 6000) break;
      await releaseHeld();
      if (!partialSent && q.onPartial) { partialSent = true; try { q.onPartial(JSON.parse(JSON.stringify(Object.assign({}, result, { partial: true, est: spans.length >= 3 ? estimateSpans(result, seatsByCoach, spans) : estimate(result, seatsByCoach, samples, fromMap, nMap) })))); } catch (e) { /* */ } }
      endAt = Math.min(T0 + total - 3500, Date.now() + 15000);
      }
      if (result.complete) result.notes.push('Toutes les places libres de cette classe ont été trouvées.');
    }
    else if (q.release) {
      // Mode léger : chaque simulation est retirée aussitôt (8 places bloquées au plus, quelques secondes).
      // SNCF attribue les places de façon déterministe : on rejoue d'abord les demandes les plus courantes
      // (1, 2 et 4 voyageurs, sans préférence puis par côté et par salle), puis on vise chaque zone « à côté d'un proche ».
      const pref = (c) => ({ sel: { selectedPreferencesPlacementMode: { berthLevelChoices: [], placementChoices: c, facingForward: false } }, src: fromMap ? 'extra' : 'probe' });
      const queue = (list) => { let k = 0; return () => (k < list.length ? list[k++] : null); };
      const base = [[]].concat(prefPool.map((c) => [c]));
      const four = [[]].concat(codes.seats.includes('CLUB_QUATRE') ? [['CLUB_QUATRE']] : []).concat(prefPool.filter((c) => c === 'BAS' || c === 'HAUT').map((c) => [c]));
      const first = queue(base.map(pref));
      jobs.push(worker('p1', 1, () => first() || (closeTo && !fromMap ? pickTarget() : null)));
      jobs.push(worker('p2', 2, queue(base.map(pref))));
      jobs.push(worker('p4', 4, queue(four.map(pref))));
      if (closeTo && targets.length && !fromMap) jobs.push(worker('close', 1, pickTarget), worker('close', 1, pickTarget), worker('close', 1, pickTarget));
      await Promise.all(jobs);
      jobs.length = 0;
      // Temps restant : groupes de 3, 6 et 8 (les petits trains épuisent vite les demandes courantes).
      if (!stop && Date.now() < until - 2500) {
        for (const n of [3, 6, 8]) jobs.push(worker('g' + n, n, queue(base.map(pref))));
        await Promise.all(jobs);
        jobs.length = 0;
      }
    }
    if (q.release || (q.seq !== false && !q.legacy)) { /* fait */ }
    else if (!fromMap) jobs.push(worker('none', 1, pickNone));
    if (!q.release && !(q.seq !== false && !q.legacy)) {
      if (closeTo && targets.length && !fromMap) { jobs.push(worker('close', 1, pickTarget), worker('close', 1, pickTarget), worker('close', 1, pickTarget)); }
      jobs.push(worker('pref', 4, pickPref(4)));
      if (!fromMap) jobs.push(worker('pref', 1, pickPref(1)), worker('square', 4, pickSquare));
      else jobs.push(worker('pref', 4, pickPref(4)), worker('pref', 9, pickPref(9)));
    }
    await Promise.all(jobs);

    // Retrait de toutes les simulations, en parallèle
    say('Retrait des simulations du panier…', 0.9);
    const ids = t.pendingGet();
    let left = ids.slice();
    for (let round = 0; round < 3; round++) {
      if (left.length) await Promise.all(left.map((id) => t.api('DELETE', '/bff/api/v1/carts/travels/' + id, null).catch(() => null)));
      // contrôle : ce qui reste réellement au panier (une suppression peut être annulée par une autre)
      let cart = null; try { cart = await t.api('GET', '/bff/api/v1/carts', null); } catch (e) { /* */ }
      const inCart = ((cart && cart.j && cart.j.items) || []).map((it) => it.id).filter((id) => ids.includes(id));
      left = inCart;
      if (!left.length) break;
    }
    t.pendingSet(left);
    if (left.length) result.notes.push('⚠ ' + left.length + ' simulation(s) encore au panier : retire-les dans « Panier » sur SNCF Connect.');

    // Estimation du nombre total de places libres
    // Relance sur le même train : nos propres simulations précédentes peuvent encore bloquer des places
    // quelques minutes. Les places trouvées lors du sondage précédent (< 20 min) sont reprises comme libres.
    try {
      const MK = '__pl_last', mem = JSON.parse(localStorage.getItem(MK) || '{}'), k = travelId + '|' + cls, prev = mem[k];
      if (prev && Date.now() - prev.ts < 20 * 60000) {
        let back = 0;
        for (const f of prev.free) if (!freeKeys.has(key(f.coach, f.num))) { add(Object.assign({}, f), 'prev'); back++; }
        if (back) result.notes.push(back + (back > 1 ? ' places reprises' : ' place reprise') + ' du sondage précédent sur ce train (il y a ' + Math.max(1, Math.round((Date.now() - prev.ts) / 60000)) + ' min).');
      }
      mem[k] = { ts: Date.now(), free: result.free.filter((f) => f.src !== 'prev').map((f) => { const o = Object.assign({}, f); delete o.src; return o; }) };
      for (const kk of Object.keys(mem)) if (Date.now() - mem[kk].ts > 3600000) delete mem[kk];
      localStorage.setItem(MK, JSON.stringify(mem));
    } catch (e) { /* stockage indisponible */ }
    result.est = (!fromMap && spans.length >= 3) ? estimateSpans(result, seatsByCoach, spans) : estimate(result, seatsByCoach, samples, fromMap, nMap);
    if (q.debug) {
      const mapFree = [];
      if (result.layout) for (const co of result.layout.coaches) for (const d of co.decks) for (const c of d.cells.split(';')) { const x = c.split(','); if (x[4] === 'SEAT' && x[6] && x[7] === '1') mapFree.push(co.n + '|' + x[6]); }
      result._dbg = { seats: Object.fromEntries(seatsByCoach), mapFree, samples: samples.map((x) => ({ c: x.target.coach, tn: x.target.num, tr: x.target.rank, gc: String(x.got.coach), gn: String(x.got.num), hn: !!x.heldNear })) };
    }
    result.stats = { sims, refused, ms: Date.now() - T0, held: held.length, targets: targets.length, errs };
    const extra = result.free.length - nMap;
    if (fromMap) result.notes.push('Plan officiel : ' + nMap + ' place(s) au choix.' + (extra ? ' ' + extra + ' autre(s) place(s) libre(s) que SNCF attribue sans les proposer sur le plan.' : ''));
    else result.notes.push(result.free.length + ' place(s) confirmée(s) libre(s) par ' + sims + ' simulations en ' + Math.round(result.stats.ms / 1000) + ' s. Les autres places ne sont pas forcément occupées.');
    if (!result.layout && !lay) result.notes.push('SNCF ne fournit pas le plan de ce train : affichage en liste.');
    say('Terminé', 1);
    return result;
  }

  // Estimation : dans chaque voiture, l'écart entre la place visée et la place libre donnée par SNCF mesure la densité de places libres.
  // Un groupe « à côté d'un proche » reçoit les places libres les plus proches de la cible : entre la première
  // et la dernière place attribuées, les places non attribuées (et pas déjà connues libres) sont occupées.
  // La densité de places libres mesurée dans ces zones s'applique aux zones jamais explorées.
  function estimateSpans(result, seatsByCoach, spans) {
    const norm = (n) => String(n).replace(/\D/g, '').replace(/^0+(?=\d)/, '');
    const freeBy = {};
    for (const f of result.free) { if (f.src === 'prev') continue; const l = seatsByCoach.get(String(f.coach)); if (!l) continue; const i = l.indexOf(+norm(f.num)); if (i >= 0) (freeBy[f.coach] = freeBy[f.coach] || new Set()).add(i); }
    const occBy = {}; let spanFree = 0, spanLen = 0;
    for (const sp of spans) {
      if (sp.ranks.length < 3) continue;
      // libres dans la zone : places attribuées à ce groupe + places que nous bloquions déjà à ce moment
      // la zone va de la cible aux places attribuées : tout ce qui est entre la cible et la place la plus
      // éloignée et n'a pas été attribué est occupé (SNCF donne les places libres les plus proches de la cible)
      const ext = sp.target >= 0 ? sp.ranks.concat([sp.target]) : sp.ranks;
      const lo = Math.min(...ext), hi = Math.max(...ext), fr = new Set(sp.ranks.concat(sp.held || []));
      const occ = (occBy[sp.coach] = occBy[sp.coach] || new Set());
      for (let i = lo; i <= hi; i++) { spanLen++; if (fr.has(i)) spanFree++; else occ.add(i); }
    }
    const d = spanLen ? spanFree / spanLen : 0.3;
    let known = 0, unknown = 0; const byCoach = {};
    for (const [c, l] of seatsByCoach) {
      const F = freeBy[c] ? freeBy[c].size : 0, O = occBy[c] ? [...occBy[c]].filter((i) => !(freeBy[c] && freeBy[c].has(i))).length : 0, U = Math.max(0, l.length - F - O);
      known += F; unknown += U; byCoach[c] = { est: Math.round(F + U * d), conf: F, seats: l.length };
    }
    const extra = result.free.filter((f) => f.src !== 'prev' && !seatsByCoach.has(String(f.coach))).length;
    known += extra;
    const total = Math.round(known + unknown * d);
    const sd = Math.sqrt(Math.max(d * (1 - d), 0.02) / Math.max(spanLen, 1));
    // Fourchette volontairement large : sur des plans 1re de contrôle, le vrai total était entre 0,6 et 1,3 fois l'estimation.
    const low = Math.max(known, Math.round(Math.min(known + unknown * Math.max(0, d - 1.64 * sd), total * 0.55)));
    const high = Math.round(Math.max(known + unknown * Math.min(1, d + 1.64 * sd), total * 1.35));
    return { total, low: Math.min(low, total), high: Math.max(high, total), byCoach, exact: false, note: 'Estimation à partir des zones explorées (' + Math.round(100 * (1 - unknown / Math.max(1, [...seatsByCoach.values()].reduce((a, l) => a + l.length, 0)))) + ' % de la classe)' };
  }

  function estimate(result, seatsByCoach, samples, fromMap, nMap) {
    const conf = {};
    for (const f of result.free) conf[f.coach] = (conf[f.coach] || 0) + 1;
    const byCoach = {};
    let total = 0, known = 0;
    if (fromMap) {
      for (const c of Object.keys(conf)) byCoach[c] = { est: conf[c], conf: conf[c], seats: (seatsByCoach.get(c) || []).length };
      return { total: result.free.length, low: result.free.length, high: result.free.length, byCoach, exact: true, note: 'Plan officiel' + (result.free.length > nMap ? ' + places hors plan' : '') };
    }
    // Chaque simulation « à côté d'un proche » vise une place encore inconnue : SNCF rend la place visée
    // si elle est libre. La part de places visées rendues telles quelles estime la proportion de places
    // libres parmi celles qu'on n'a pas encore trouvées (calibré sur des plans 1re : écart moyen ~10 %).
    const hit = {}, tried = {};
    for (const s of samples) {
      if (s.heldNear) continue;
      const c = s.target.coach;
      tried[c] = (tried[c] || 0) + 1;
      if (String(s.got.coach) === c && String(+s.got.num) === String(+s.target.num)) hit[c] = (hit[c] || 0) + 1;
    }
    const m = Object.values(tried).reduce((a, b) => a + b, 0), z = Object.values(hit).reduce((a, b) => a + b, 0);
    const pool = m ? (z + 0.5) / (m + 1) : null, A = 2;
    let U = 0;
    // Les places visées étaient inconnues au moment du tir : la proportion s'applique aux places
    // inconnues à ce moment-là (k0), pas à celles qui restent inconnues à la fin.
    const k0s = {};
    for (const s of samples) if (!s.heldNear) (k0s[s.target.coach] = k0s[s.target.coach] || []).push(s.target.k0 || 0);
    let K0 = 0;
    for (const [c, nums] of seatsByCoach) {
      const n = nums.length, cf = Math.min(n, conf[c] || 0), nc = tried[c] || 0;
      const k0 = k0s[c] ? Math.min(cf, Math.round(k0s[c].reduce((a, b) => a + b, 0) / k0s[c].length)) : cf;
      let est = cf;
      if (pool != null) {
        const pc = ((hit[c] || 0) + A * pool) / (nc + A), u = n - k0;
        est = Math.max(cf, Math.round(k0 + pc * u));
        U += u; K0 += k0;
      }
      byCoach[c] = { est, conf: conf[c] || 0, seats: n, sampled: nc };
      total += est; known += conf[c] || 0;
    }
    for (const c of Object.keys(conf)) if (!byCoach[c]) { byCoach[c] = { est: conf[c], conf: conf[c], seats: 0, sampled: 0 }; total += conf[c]; known += conf[c]; }
    // Fourchette : intervalle de Wilson (90 %) sur la proportion de places visées rendues libres.
    if (pool == null) return { total, low: total, high: total, byCoach, exact: false, note: 'Pas assez de simulations ciblées pour estimer' };
    const Zs = 1.64, ph = z / m, dd = 1 + Zs * Zs / m, cc = (ph + Zs * Zs / (2 * m)) / dd, hh = (Zs * Math.sqrt(ph * (1 - ph) / m + Zs * Zs / (4 * m * m))) / dd;
    const low = Math.max(known, Math.min(total, Math.round(K0 + Math.max(0, cc - hh) * U)));
    const high = Math.max(total, Math.round(K0 + Math.min(1, cc + hh) * U));
    return { total, low, high, byCoach, exact: false, note: 'Estimation à partir de ' + m + ' simulations ciblées' };
  }

  /* ---------- Fiche d'un train (lecture seule : aucune simulation) ---------- */
  // q = { no, date, from?, to?, time? }. Sans gares, on passe par la recherche SNCF Connect par numéro (P.byNumber),
  // disponible la veille et le jour du départ.
  // Fiche horaire SNCF Connect d'un numéro de train : arrêts, composition (quelques jours avant) et services à bord.
  async function byNumber(no, date) {
    const r = await t.api('POST', '/bff/api/v1/vehicle/detail', { number: String(no), date });
    if (r.st !== 200 || !r.j || !r.j.lineDetailStops) return null;
    const j = r.j, c = j.composition || null;
    const clean = (l) => String(l || '').replace(/\s+-\s+Hall.*$/i, '').trim();
    const txt = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    const stops = j.lineDetailStops.map((x) => ({
      name: x.locationLabel, time: x.timeLabel, newTime: x.timeDisruptionLabel || '', platform: x.platformLabel || '', stop: x.durationLabel || '',
      info: (x.informationDisruptionLabel && x.informationDisruptionLabel.message) || '', here: x.vehiclePosition ? txt(x.vehiclePosition.semanticLabel) : '', state: x.vehiclePosition ? x.vehiclePosition.state || '' : '',
    }));
    // Composition dans l'ordre de marche : la tête du train est le premier élément (flèche « vers la gauche » chez SNCF)
    const rames = [];
    if (c) { let off = 0; for (const v of c.vehiclesComposition || []) { rames.push({ start: off, len: v.lengthInCm || 0, cars: v.cars.map((y) => ({ n: y.number || '', type: y.genericCarType || '', at: off + (y.numberLabelPositionInCm || 0) })) }); off += v.lengthInCm || 0; } }
    return {
      ts: Date.now(), title: j.screenTitle || '', stops, from: clean(stops[0].name), to: clean(stops[stops.length - 1].name),
      composition: c ? String(c.vehiclesCompositionLabel || '').split('\n').filter(Boolean) : [],
      services: c && c.onBoardServices ? (c.onBoardServices.servicesWithAvailability || []).map((x) => String(x.accessibilityLabel || '').replace(/''/g, "'")) : [],
      cars: rames.map((rm) => rm.cars.filter((y) => y.n).map((y) => y.n)),
      rames, length: c ? c.vehiclesTotalLengthAsCm || 0 : 0,
      headLeft: !c || !c.vehiclesInformationHeader || !c.vehiclesInformationHeader.iconId || /left/.test(c.vehiclesInformationHeader.iconId.iconName || 'left'),
      departure: c && c.departurePositionInformation ? c.departurePositionInformation.description || '' : '',
      messages: ((j.disruptions && j.disruptions.messages) || []).map((m) => ({ title: m.title || '', text: txt(m.message), level: /PROBLEM/.test(m.disruptionType || '') ? 'warn' : 'info' })),
    };
  }
  P.byNumber = byNumber;

  async function info(q, progress) {
    const say = (m) => { try { progress && progress(m); } catch (e) { /* */ } };
    let from = q.from, to = q.to, detail = null;
    say('Fiche horaire du train ' + q.no + '…');
    try { detail = await byNumber(q.no, q.date); } catch (e) { /* fiche indisponible */ }
    if (!from || !to) {
      if (!detail) throw new Error('Train ' + q.no + ' introuvable le ' + q.date + '. Vérifie le numéro et la date, ou ajoute deux gares du parcours.');
      from = detail.from; to = detail.to;
    }
    say('Recherche du train…');
    const t0 = q.time || (detail && /^\d\d:\d\d$/.test(detail.stops[0].time) && !q.from ? detail.stops[0].time : '00:00');
    const r = await trains({ from, to, date: q.date, time: t0, no: q.no });
    const b = r.list.find((x) => x.no === String(q.no));
    if (!b && detail) return { v: 1, info: true, ts: Date.now(), q: { from: r.from.label, to: r.to.label, date: q.date, no: String(q.no) }, train: { no: String(q.no), label: detail.title.replace(/\s*\d+$/, ''), dep: detail.stops[0].time, arr: detail.stops[detail.stops.length - 1].time, from: detail.stops[0].name, to: detail.stops[detail.stops.length - 1].name }, detail, layout: null, forward: null, notes: ['Ce train n\'est pas en vente sur SNCF Connect pour ce trajet : pas de plan des places.'] };
    if (!b) throw new Error('Train ' + q.no + ' introuvable entre ' + r.from.label + ' et ' + r.to.label + ' le ' + q.date + '.');
    const s = await search(r.from, r.to, iso(q.date, b.dep), 1);
    const p = t.proposals(s.resp).find((x) => x.travelId === b.travelId);
    if (!p) throw new Error('Train introuvable.');
    const out = { v: 1, info: true, ts: Date.now(), q: { from: r.from.label, to: r.to.label, date: q.date, no: String(q.no) }, train: Object.assign({}, b, { day: String(b.travelId).slice(0, 10) }), detail, layout: null, forward: null, notes: [] };
    // Plan : toute offre qui en a un (1re puis 2de) ; la rame est la même, seule la disponibilité change.
    const offers = [t.offerFor(p, '1'), t.offerFor(p, '2')].filter(Boolean);
    const mo = offers.find((o) => t.hasMap(o));
    if (mo) {
      say('Lecture du plan…');
      out.mapCls = mo === t.offerFor(p, '1') ? '1' : '2';
      try { const L = await t.getLayout(s.itId, mo); out.layout = L.layout; out.forward = L.dirHint || null; } catch (e) { out.notes.push(e.message); }
    } else out.notes.push(offers.length ? 'SNCF ne fournit pas de plan pour ce train : plan type du matériel.' : 'Plus aucune place en vente : SNCF ne fournit pas le plan. Plan type du matériel.');
    return out;
  }

  // Comparer les trains directs d'un trajet (lecture seule) : matériel, sièges, services, places libres si plan
  async function compare(q, progress) {
    const say = (m) => { try { progress && progress(m); } catch (e) { /* */ } };
    say('Recherche des trains…');
    const r = await trains({ from: q.from, to: q.to, date: q.date, time: q.time || '00:00' });
    const list = r.list.slice(0, q.limit || 6), out = [];
    for (let i = 0; i < list.length; i++) {
      const x = list[i];
      say('Train ' + (i + 1) + '/' + list.length + ' · ' + x.label + ' ' + x.no + '…');
      const row = { no: x.no, label: x.label, dep: x.dep, arr: x.arr, c1: !!x.c1, c2: !!x.c2, travelId: x.travelId, from: x.from, to: x.to };
      try {
        const f = await info({ no: x.no, date: q.date, from: r.from.label, to: r.to.label, time: x.dep });
        row.detail = f.detail ? { composition: f.detail.composition, services: f.detail.services } : null;
        if (f.layout) {
          let free = 0, seats = 0;
          for (const co of f.layout.coaches) for (const d of co.decks || []) for (const c of d.cells.split(';')) { const y = c.split(','); if (y[4] === 'SEAT' && y[6]) { if (/OUIGO/i.test(x.label) || co.cls === f.mapCls) { seats++; if (y[7] === '1') free++; } } }
          // sièges de la classe : les voitures mixtes (1re + 2de) sont décomptées avec la bibliothèque de plans
          try { if (window.PLR && PLR.equip && !/OUIGO/i.test(x.label)) { const id = PLR.identify && PLR.identify(f.layout); const e = PLR.equip(f.layout, id && id.m); if (e.cls[f.mapCls]) seats = e.cls[f.mapCls]; } } catch (e) { /* */ }
          row.plan = { cls: /OUIGO/i.test(x.label) ? 'u' : f.mapCls, free, seats };
        }
        row.fiche = Object.assign({}, f, { layout: f.layout });
      } catch (e) { row.err = e.message; if (/robot/i.test(e.message)) { out.push(row); break; } }
      out.push(row);
    }
    return { q: { from: r.from.label, to: r.to.label, date: q.date }, rows: out, ts: Date.now() };
  }

  P.fast = fast; P.trains = trains; P.places = places; P.searchAt = search; P.info = info; P.compare = compare;
  P.detail = byNumber;
})();
