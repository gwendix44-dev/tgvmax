/* Places libres – moteur d'affichage partagé (extension + appli), v2 : plans dessinés 2D + vue 3D.
   Un « scan » = { train, cls, mode: 'map' | 'probe', layout, free[], forward, ts, material? }.
   layout.coaches[] = { n, cls, decks: [{ t: 'T'|'B', R, C, cells: 'r,c,rs,cs,TYPE,E|W,num,av,W|A,R|W|S,svc;...' }] }
   Les plans types par matériel (PL_MATERIALS, fichier materials.js) servent à nommer la rame et à dessiner
   le plan quand SNCF n'en fournit pas. */
(function (G) {
  'use strict';

  const DECK_LABEL = { T: 'Salle haute', B: 'Salle basse' };
  const MATS = () => G.PL_MATERIALS || [];

  /* ---------- Données ---------- */
  function parseCells(str) {
    if (!str) return [];
    return str.split(';').filter(Boolean).map((s) => {
      const p = s.split(',');
      return { r: +p[0], c: +p[1], rs: +p[2] || 1, cs: +p[3] || 1, type: p[4], ang: p[5] || 'E', num: p[6] || '', av: p[7] === '1', pos: p[8] || '', st: p[9] || '', svc: p[10] || '' };
    });
  }

  // Analyse géométrique d'une salle : isolé / duo / carré.
  function analyzeDeck(deck) {
    if (deck._seats) return deck._seats;
    const cells = deck._cells || (deck._cells = parseCells(deck.cells));
    const at = new Map();
    for (const x of cells) for (let i = 0; i < x.rs; i++) for (let j = 0; j < x.cs; j++) at.set((x.r + i) + ':' + (x.c + j), x);
    const seats = cells.filter((x) => x.type === 'SEAT' && x.num);
    // Couloir local : sa rangée peut changer le long de la voiture (Intercités, allée en zigzag).
    const hallAt = (c) => {
      for (const dc of [0, -1, 1, -2, 2, -3, 3]) {
        const rows = [];
        for (let r = 0; r < deck.R; r++) { const x = at.get(r + ':' + (c + dc)); if (x && x.type === 'HALLWAY') rows.push(r); }
        if (rows.length) return rows.reduce((a, b) => (Math.abs(b - (deck.R - 1) / 2) < Math.abs(a - (deck.R - 1) / 2) ? b : a));
      }
      return null;
    };
    const side = (r, c) => { const h = hallAt(c); return h == null ? 0 : r < h ? -1 : r > h ? 1 : 0; };
    // Face à face : une table devant, ou un siège tourné vers lui à une ou deux cases
    // (Duplex : la tablette n'existe que côté fenêtre, la place couloir est pourtant en carré).
    const facing = (s) => {
      const dir = s.ang === 'E' ? 1 : s.ang === 'W' ? -1 : 0;
      if (!dir) return false;
      for (let k = 1; k <= 2; k++) {
        const x = at.get(s.r + ':' + (s.c + k * dir));
        if (!x) return false;
        if (x.type === 'TABLE') return true;
        if (x.type === 'SEAT') return x.ang && x.ang !== s.ang;
      }
      return false;
    };
    // Siège d'en face (même rangée, tourné vers lui, au-delà d'une table ou d'un vide)
    const opposite = (s) => {
      const dir = s.ang === 'E' ? 1 : s.ang === 'W' ? -1 : 0;
      if (!dir) return null;
      for (let k = 1; k <= 3; k++) {
        const x = at.get(s.r + ':' + (s.c + k * dir));
        if (!x) return null;
        if (x.type === 'SEAT') return x.ang && x.ang !== s.ang ? x : null;
      }
      return null;
    };
    for (const s of seats) {
      const sameCol = seats.filter((o) => o.c === s.c && side(o.r, o.c) === side(s.r, s.c));
      const table = sameCol.some(facing);
      // Places côte à côte (même rangée de sièges, même côté du couloir) et carré complet
      s.pairNums = sameCol.map((o) => o.num);
      const opp = sameCol.map(opposite).find(Boolean);
      s.bayNums = table ? [...new Set(s.pairNums.concat(opp ? seats.filter((o) => o.c === opp.c && side(o.r, o.c) === side(opp.r, opp.c)).map((o) => o.num) : []))] : null;
      s.group = sameCol.length <= 1 ? (table ? 'isolé (face à face)' : 'isolé') : (table ? 'carré' : 'duo');
      // Fenêtre / couloir d'après la géométrie : le plan SNCF inverse parfois l'indication
      // (Océane voiture 3 salle basse, places 332-337, contredites par la réservation).
      const h = hallAt(s.c);
      if (h != null && sameCol.length >= 2) {
        const dist = (o) => Math.abs(o.r - h);
        const far = Math.max(...sameCol.map(dist)), near = Math.min(...sameCol.map(dist));
        const g = dist(s) === far ? 'W' : dist(s) === near ? 'A' : '';
        if (g && (s.pos === 'W' || s.pos === 'A')) s.pos = g;
      }
    }
    return (deck._seats = seats);
  }

  // Inventaire d'une rame : places par classe, voiture et salle, aménagements et équipements.
  function equip(layout, mat) {
    const res = { total: 0, cls: { 1: 0, 2: 0 }, coaches: [], wc: 0, bike: 0, nursery: 0, racks: 0, stairs: 0, pmr: 0, tablette: 0, carre: 0, duo: 0, isole: 0, bar: 0, tables: 0 };
    const ouigo = !!(mat && /OUIGO/.test(mat.operator));
    for (const co of (layout && layout.coaches) || []) {
      const row = { n: co.n, decks: [], cls: {}, bar: false, nomap: !!co.nomap };
      if (!co.decks || !co.decks.length) { row.bar = !co.nomap; if (row.bar) res.bar++; res.coaches.push(row); continue; }
      for (const d of co.decks) {
        const cells = d._cells || (d._cells = parseCells(d.cells));
        const seats = analyzeDeck(d);
        for (const x of cells) {
          if (x.type === 'WC') res.wc++; else if (x.type === 'BIKE') res.bike++; else if (x.type === 'NURSERY') res.nursery++;
          else if (x.type === 'LUGGAGE_RACK') res.racks++; else if (x.type === 'STAIRS') res.stairs++; else if (x.type === 'TABLE') res.tables++;
        }
        for (const st of seats) {
          const cl = ouigo ? 'u' : seatClass(co, d, st.num, mat);
          row.cls[cl] = (row.cls[cl] || 0) + 1;
          if (cl === '1' || cl === '2') res.cls[cl]++;
          if (st.st === 'W') res.pmr++; if (st.st === 'S') res.tablette++;
          if (/carré/.test(st.group)) res.carre++; else if (st.group === 'duo') res.duo++; else res.isole++;
        }
        row.decks.push({ t: d.t, seats: seats.length });
        res.total += seats.length;
      }
      res.coaches.push(row);
    }
    res.stairs = Math.round(res.stairs / 2);   // un escalier occupe en général deux cases
    res.ouigo = ouigo;
    return res;
  }

  const seatCount = (d) => (d.cells || '').split(';').filter((s) => { const p = s.split(','); return p[4] === 'SEAT' && p[6]; }).length;
  const baseN = (n) => (+n > 10 && +n <= 20 ? +n - 10 : +n);
  function sigOf(coaches) { return coaches.map((c) => baseN(c.n) + '[' + c.decks.map((d) => d.t + seatCount(d)).join('/') + ']').join(' '); }

  // Reconnaît le matériel d'un plan SNCF (par rame, voitures 1-8 / 11-18).
  function identify(layout) {
    if (!layout || !layout.coaches || !MATS().length) return null;
    if (layout._mat !== undefined) return layout._mat;
    const first = layout.coaches.filter((c) => +c.n <= 10 || layout.coaches.every((x) => +x.n > 10));
    const sig = sigOf(first);
    let best = null, bestD = 1e9;
    for (const m of MATS()) {
      if (m.sig === sig) { best = m; bestD = 0; break; }
      const a = sig.match(/\d+/g) || [], b = m.sig.match(/\d+/g) || [];
      if (a.length !== b.length) continue;
      const d = a.reduce((s, x, i) => s + Math.abs(+x - +b[i]), 0);
      if (d < bestD) { bestD = d; best = m; }
    }
    const res = best && bestD <= 12 ? { m: best, exact: bestD === 0 } : null;
    Object.defineProperty(layout, '_mat', { value: res, writable: true, enumerable: false });
    return res;
  }

  // Sans plan SNCF : choisit le plan type le plus compatible avec les places trouvées.
  function guessMaterial(scan) {
    const ms = MATS();
    if (!ms.length) return null;
    if (scan.material) return ms.find((m) => m.id === scan.material) || null;
    const want = (scan.free || []).map((f) => ({ c: baseN(f.coach), n: normNum(f.num), deck: /haute/i.test(f.desc || f.deck || '') ? 'T' : /basse/i.test(f.desc || f.deck || '') ? 'B' : '' }));
    const ouigo = /ouigo/i.test((scan.train && scan.train.label) || '');
    let best = null, bestS = -1;
    for (const m of ms) {
      if (ouigo !== /OUIGO/.test(m.operator)) continue;
      let s = 0;
      for (const w of want) {
        const co = m.coaches.find((c) => +c.n === w.c);
        if (!co) { s -= 2; continue; }
        const d = co.decks.find((dk) => (dk.cells || '').split(';').some((x) => x.split(',')[6] === w.n));
        if (!d) { s -= 1; continue; }
        s += 1 + (w.deck && d.t === w.deck ? 1 : 0);
        // la place sondée est forcément de la classe demandée
        if (scan.cls && seatClass(co, d, w.n, m) !== String(scan.cls)) s -= 3;
      }
      if (s > bestS) { bestS = s; best = m; }
    }
    return best;
  }

  function effectiveLayout(scan) {
    if (scan.layout && scan.layout.coaches && scan.layout.coaches.length) return { layout: scan.layout, template: false };
    const m = guessMaterial(scan);
    if (!m) return { layout: null, template: false };
    // plan type : voitures 1-8, renumérotées 11-18 si les places trouvées sont dans la 2e rame
    const second = (scan.free || []).some((f) => +f.coach > 10 && +f.coach <= 20);
    const coaches = m.coaches.map((c) => Object.assign({}, c, { n: String(second ? +c.n + 10 : +c.n), decks: c.decks.map((d) => Object.assign({}, d)) }));
    return { layout: { coaches }, template: true, material: m };
  }

  function seatIndex(layout) {
    const idx = new Map();
    if (!layout) return idx;
    for (const co of layout.coaches || []) for (const d of co.decks || []) for (const s of analyzeDeck(d)) idx.set(co.n + '|' + s.num, { coach: co, deck: d, seat: s });
    return idx;
  }

  function normNum(n) { return String(n || '').replace(/[^0-9]/g, ''); }

  // Classe d'une place (voitures mixtes : Océane voiture 3, Atlantique voiture 1…)
  function seatClass(co, deck, num, mat) {
    const mc = mat && mat.coaches.find((c) => +c.n === baseN(co.n));
    if (mc && mc.seatCls) for (const [cl, [a, b]] of Object.entries(mc.seatCls)) if (+num >= a && +num <= b) return cl;
    if (mc && mc.deckCls && mc.deckCls[deck.t]) return mc.deckCls[deck.t];
    return String(co.cls || '2');
  }

  function ctxOf(scan) {
    if (scan._ctx) return scan._ctx;
    const e = effectiveLayout(scan);
    const id = e.material ? { m: e.material, exact: !!scan.material } : identify(e.layout);
    const ctx = { layout: e.layout, template: e.template, mat: id && id.m, matExact: id && id.exact };
    Object.defineProperty(scan, '_ctx', { value: ctx, writable: true, enumerable: false, configurable: true });
    return ctx;
  }

  // Infos lisibles d'une place, à partir du plan et/ou de la description SNCF.
  function seatInfo(scan, coachN, num, desc) {
    const ctx = ctxOf(scan);
    const ix = scan._idx || (scan._idx = seatIndex(ctx.layout));
    const hit = ix.get(coachN + '|' + num);
    const d = (desc || '').toLowerCase();
    const info = { coach: coachN, num, deck: '', side: '', group: '', facing: '', sens: '', cls: '' };
    if (hit) {
      info.deck = hit.coach.decks.length > 1 ? (DECK_LABEL[hit.deck.t] || '') : '';
      info.side = hit.seat.pos === 'W' ? 'Fenêtre' : hit.seat.pos === 'A' ? 'Couloir' : '';
      info.group = hit.seat.group;
      info.pair = hit.seat.pairNums || [];
      info.bay = hit.seat.bayNums || null;
      info.facing = hit.seat.ang;
      info.tablette = hit.seat.st === 'S';
      info.pmr = hit.seat.st === 'W';
      info.cls = ctx.mat && /OUIGO/.test(ctx.mat.operator) ? 'u' : seatClass(hit.coach, hit.deck, num, ctx.mat);
    }
    if (!info.side) info.side = d.includes('fenêtre') ? 'Fenêtre' : d.includes('couloir') ? 'Couloir' : '';
    if (d.includes('club quatre') || d.includes('carré')) info.group = 'carré';
    else if (d.includes('isolé') || d.includes('solo')) info.group = 'isolé';
    else if (d.includes('duo') && !info.group) info.group = 'duo';
    if (!info.deck) info.deck = d.includes('salle haute') ? 'Salle haute' : d.includes('salle basse') ? 'Salle basse' : '';
    const fwd = scan.forwardManual || scan.forward;
    if (fwd && info.facing) info.sens = info.facing === fwd ? 'Sens de la marche' : 'Dos à la marche';
    return info;
  }

  function freeList(scan) {
    return (scan.free || []).map((f) => Object.assign(seatInfo(scan, String(f.coach), normNum(f.num), f.desc), { desc: f.desc || '', src: f.src }));
  }

  function summary(scan) {
    const n = (scan.free || []).length;
    if (scan.mode === 'map') return n + ' place' + (n > 1 ? 's' : '') + ' libre' + (n > 1 ? 's' : '') + ' (plan complet)';
    return n + ' place' + (n > 1 ? 's' : '') + ' libre' + (n > 1 ? 's' : '') + ' confirmée' + (n > 1 ? 's' : '') + ' (sondage)';
  }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  /* ---------- Couleurs ---------- */
  const COL = {
    free: '#00a650', freeS: '#00863f', freeB: '#006c33',
    unk: '#e9ecea', unkS: '#cdd4d0', unkB: '#bac3be',
    unk1: '#efe8da', unk1S: '#d6c9ad', unk1B: '#bba985',
    occ: '#d5dad7', occS: '#bec5c1', occB: '#a8b0ac',
    dim: '#d6f1e2', dimS: '#8fd3ad', dimB: '#a8dcbf',
  };

  /* ---------- Frise du train ---------- */
  function trainStrip(layout, scan, cur, mat) {
    const coaches = layout.coaches;
    const freeBy = {};
    for (const f of scan.free || []) freeBy[f.coach] = (freeBy[f.coach] || 0) + 1;
    const W = 44, Hs = 30, gap = 3, nose = 34, top = 22;
    const groups = [];
    let g = [];
    coaches.forEach((c, i) => { g.push(c); const nx = coaches[i + 1]; if (!nx || (baseN(nx.n) < baseN(c.n))) { groups.push(g); g = []; } });
    let x = 2, svg = '', ind = null;
    const y0 = top, y1 = top + Hs;
    const loco = (x0, left) => '<path class="st-loco" d="' + (left
      ? 'M' + (x0 + nose) + ' ' + y0 + ' L' + (x0 + 16) + ' ' + y0 + ' C' + (x0 + 4) + ' ' + y0 + ' ' + x0 + ' ' + (y0 + 14) + ' ' + x0 + ' ' + (y1 - 3) + ' L' + x0 + ' ' + y1 + ' L' + (x0 + nose) + ' ' + y1 + ' Z'
      : 'M' + x0 + ' ' + y0 + ' L' + (x0 + nose - 16) + ' ' + y0 + ' C' + (x0 + nose - 4) + ' ' + y0 + ' ' + (x0 + nose) + ' ' + (y0 + 14) + ' ' + (x0 + nose) + ' ' + (y1 - 3) + ' L' + (x0 + nose) + ' ' + y1 + ' L' + x0 + ' ' + y1 + ' Z') + '"/>' +
      '<rect class="st-glass" x="' + (left ? x0 + 9 : x0 + nose - 21) + '" y="' + (y0 + 5) + '" width="12" height="6" rx="2"/>';
    for (const grp of groups) {
      svg += loco(x, true); x += nose + gap;
      for (const c of grp) {
        const isBar = !c.decks.length && !c.nomap;
        const on = String(c.n) === String(cur);
        const k = isBar ? 'st-bar' : c.nomap ? 'st-nomap' : String(c.cls) === '1' && !/OUIGO/.test((mat && mat.operator) || '') ? 'st-1' : 'st-2';
        if (on) ind = x;
        svg += '<g class="plr-cc" data-c="' + esc(c.n) + '">' +
          '<rect class="st-c ' + k + (on ? ' st-on' : '') + '" x="' + x + '" y="' + y0 + '" width="' + W + '" height="' + Hs + '" rx="4"/>' +
          '<text class="st-n ' + k + (on ? ' st-on' : '') + '" x="' + (x + W / 2) + '" y="' + (y0 + Hs / 2 + 5) + '" text-anchor="middle">' + (isBar ? 'Bar' : esc(c.n)) + '</text>' +
          (freeBy[c.n] ? '<text class="st-free" x="' + (x + W / 2) + '" y="' + (top - 7) + '" text-anchor="middle">' + freeBy[c.n] + '</text>' : '') +
          '<rect x="' + x + '" y="0" width="' + W + '" height="' + (y1 + 10) + '" fill="transparent"/></g>';
        x += W + gap;
      }
      svg += loco(x, false); x += nose + 12;
    }
    if (ind != null) svg += '<rect class="st-ind" x="' + ind + '" y="' + (y1 + 5) + '" width="' + W + '" height="3" rx="1.5"/>';
    return '<div class="plr-strip"><svg width="' + x + '" height="' + (y1 + 10) + '" viewBox="0 0 ' + x + ' ' + (y1 + 10) + '">' + svg + '</svg></div>';
  }

  /* ---------- Plan 2D d'une salle ---------- */
  const U = 30, V = 27, P = 9;
  function seatState(scan, co, s, freeSet, cls) {
    const k = co.n + '|' + s.num;
    if (freeSet.has(k)) return scan._dim && scan._dim.has(k) ? 'dim' : 'free';
    if (scan.mode === 'map' && String(cls) === String(scan.cls) && !scan._template) return 'occ';
    return cls === '1' ? 'unk1' : 'unk';
  }

  function deckSvg(scan, co, d, freeSet, selKey, mat) {
    const cells = d._cells || (d._cells = parseCells(d.cells));
    analyzeDeck(d);
    const Wd = d.R * U + 2 * P, Hd = d.C * V + 2 * P;
    const fwd = scan.forwardManual || scan.forward;
    let bg = '', fg = '', txt = '';
    const X = (r) => P + r * U, Y = (c) => P + c * V;
    // vitrages : là où une place côté fenêtre touche la paroi
    const win = new Set();
    for (const x of cells) if (x.type === 'SEAT' && (x.r === 0 || x.r + x.rs === d.R)) win.add((x.r === 0 ? 'L' : 'R') + x.c);
    for (const k of win) {
      const c = +k.slice(1), left = k[0] === 'L';
      bg += '<rect x="' + (left ? 0.5 : Wd - 4.5) + '" y="' + (Y(c) + 4) + '" width="4" height="' + (V - 8) + '" rx="2" fill="#8fb9d6"/>';
    }
    for (const x of cells) {
      const x0 = X(x.r), y0 = Y(x.c), w = x.rs * U, h = x.cs * V;
      switch (x.type) {
        case 'HALLWAY': bg += '<rect x="' + x0 + '" y="' + y0 + '" width="' + w + '" height="' + h + '" fill="#f0f2f1"/>'; break;
        case 'TABLE': fg += '<rect x="' + (x0 + 3) + '" y="' + (y0 + 6) + '" width="' + (w - 6) + '" height="' + (h - 12) + '" rx="4" fill="#c9a27a" stroke="#a57c52"/>'; break;
        case 'LUGGAGE_RACK': case 'LUGGAGE_ROOM':
          fg += '<rect x="' + (x0 + 2) + '" y="' + (y0 + 2) + '" width="' + (w - 4) + '" height="' + (h - 4) + '" rx="4" fill="#dfe5ee" stroke="#b9c3d1"/>' + icon('bag', x0 + w / 2, y0 + h / 2); break;
        case 'WC': case 'DISABLED_WC_NURSERY':
          fg += '<rect x="' + (x0 + 2) + '" y="' + (y0 + 2) + '" width="' + (w - 4) + '" height="' + (h - 4) + '" rx="5" fill="#e2e8f7" stroke="#b6c1dd"/>'; txt += '<text x="' + (x0 + w / 2) + '" y="' + (y0 + h / 2 + 4) + '" text-anchor="middle" font-size="11" font-weight="700" fill="#5a6c96">WC</text>'; break;
        case 'STAIRS': case 'STAIR_UP': case 'STAIR_DOWN':
          fg += '<rect x="' + (x0 + 2) + '" y="' + (y0 + 2) + '" width="' + (w - 4) + '" height="' + (h - 4) + '" rx="4" fill="url(#plrStairs)" stroke="#9aa6b8"/>'; txt += '<text x="' + (x0 + w / 2) + '" y="' + (y0 + h / 2 + 4) + '" text-anchor="middle" font-size="9" font-weight="700" fill="#4a5568">escalier</text>'; break;
        case 'EXIT_HALL':
          bg += '<rect x="' + x0 + '" y="' + y0 + '" width="' + w + '" height="' + h + '" fill="#fbf3dc"/>';
          if (x.r === 0) bg += '<rect x="-1" y="' + (y0 + 3) + '" width="7" height="' + (h - 6) + '" rx="2" fill="#f2b134"/>';
          if (x.r + x.rs === d.R) bg += '<rect x="' + (Wd - 6) + '" y="' + (y0 + 3) + '" width="7" height="' + (h - 6) + '" rx="2" fill="#f2b134"/>';
          txt += '<text x="' + (x0 + w / 2) + '" y="' + (y0 + h / 2 + 3) + '" text-anchor="middle" font-size="9" fill="#9a7a2a">porte</text>'; break;
        case 'TECH_ROOM': fg += '<rect x="' + (x0 + 1) + '" y="' + (y0 + 1) + '" width="' + (w - 2) + '" height="' + (h - 2) + '" rx="3" fill="url(#plrHatch)"/>'; break;
        case 'BIKE': fg += '<rect x="' + (x0 + 2) + '" y="' + (y0 + 2) + '" width="' + (w - 4) + '" height="' + (h - 4) + '" rx="4" fill="#e3f0e6" stroke="#b5d3bc"/>'; txt += '<text x="' + (x0 + w / 2) + '" y="' + (y0 + h / 2 + 3) + '" text-anchor="middle" font-size="9" fill="#3d7a4f">vélos</text>'; break;
        case 'NURSERY': fg += '<rect x="' + (x0 + 2) + '" y="' + (y0 + 2) + '" width="' + (w - 4) + '" height="' + (h - 4) + '" rx="4" fill="#fde8ef" stroke="#f2bfd0"/>'; txt += '<text x="' + (x0 + w / 2) + '" y="' + (y0 + h / 2 + 3) + '" text-anchor="middle" font-size="9" fill="#b0476f">bébé</text>'; break;
        case 'SEAT': {
          const cx = x0 + w / 2, cy = y0 + h / 2;
          if (!x.num) { fg += '<rect x="' + (x0 + 4) + '" y="' + (y0 + 4) + '" width="' + (w - 8) + '" height="' + (h - 8) + '" rx="5" fill="#eef1f5" stroke="#d3dae4" stroke-dasharray="3 2"/>'; txt += '<text x="' + cx + '" y="' + (cy + 3) + '" text-anchor="middle" font-size="7" fill="#8996a8">s/n</text>'; break; }
          const cls = seatClass(co, d, x.num, mat);
          const st = seatState(scan, co, x, freeSet, cls);
          const key = co.n + '|' + x.num;
          const sel = selKey === key;
          const f = COL[st], s = COL[st + 'S'], b = COL[st + 'B'];
          const rot = x.ang === 'E' ? 0 : 180;
          const sw = U - 6, sh = V - 5;
          fg += '<g class="plr-seat" data-k="' + esc(key) + '" transform="translate(' + cx + ' ' + cy + ') rotate(' + rot + ')">' +
            '<rect x="' + (-sw / 2) + '" y="' + (-sh / 2) + '" width="' + sw + '" height="' + sh + '" rx="6" fill="' + f + '" stroke="' + (sel ? '#0d1110' : s) + '" stroke-width="' + (sel ? 2.6 : 1.2) + '"/>' +
            '<rect x="' + (-sw / 2 + 1) + '" y="' + (-sh / 2) + '" width="' + (sw - 2) + '" height="5" rx="2.5" fill="' + b + '"/>' +
            (cls === '1' ? '<rect x="' + (-sw / 2 + 4) + '" y="' + (-sh / 2 + 1.2) + '" width="' + (sw - 8) + '" height="1.6" rx=".8" fill="#e6c27a"/>' : '') +
            (fwd && x.ang === fwd ? '<path d="M -3.5 ' + (sh / 2 - 1.5) + ' L 3.5 ' + (sh / 2 - 1.5) + ' L 0 ' + (sh / 2 + 2) + ' Z" fill="' + (st === 'free' ? '#ffffff' : '#0d1110') + '" opacity="' + (st === 'free' ? 1 : 0.55) + '"/>' : '') +
            '</g>';
          txt += '<text class="plr-sn" data-k="' + esc(key) + '" x="' + cx + '" y="' + (cy + (rot ? -1 : 5)) + '" text-anchor="middle" font-size="' + (x.num.length > 2 ? 9 : 10) + '" font-weight="700" font-family="Barlow Condensed, Barlow, system-ui, sans-serif" fill="' + (st === 'free' ? '#fff' : st === 'occ' ? '#8f9894' : '#56605b') + '">' + esc(x.num) + '</text>';
          break;
        }
        default: break;
      }
    }
    const mc = mat && mat.coaches.find((c) => +c.n === baseN(co.n));
    const cls = mc && mc.deckCls && mc.deckCls[d.t] ? mc.deckCls[d.t] : String(co.cls);
    const ouigo = mat ? /OUIGO/.test(mat.operator) : /ouigo/i.test((scan.train && scan.train.label) || '');
    const badge = ouigo ? 'classe unique' : (mc && mc.seatCls ? '1re et 2de' : (cls === '1' ? '1re classe' : '2de classe'));
    const head = '<div class="plr-dh">' + esc(co.decks.length > 1 || d.t === 'T' ? (DECK_LABEL[d.t] || 'Salle') : 'Salle') + ' <span>' + badge + '</span></div>';
    return '<div class="plr-deck">' + head + '<svg class="plr-svg" width="' + Wd + '" height="' + Hd + '" viewBox="0 0 ' + Wd + ' ' + Hd + '">' +
      '<defs><pattern id="plrStairs" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="#eef1f5"/><rect width="6" height="2" fill="#c3cad6"/></pattern>' +
      '<pattern id="plrHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#e3e7ee"/><rect width="2" height="6" fill="#d2d8e1"/></pattern></defs>' +
      '<rect x="1.5" y="1.5" width="' + (Wd - 3) + '" height="' + (Hd - 3) + '" rx="16" fill="#fcfdfc" stroke="#2a302d" stroke-width="2.4"/>' + bg + fg + txt + '</svg></div>';
  }

  function icon(name, cx, cy) {
    if (name === 'bag') return '<g transform="translate(' + (cx - 6) + ' ' + (cy - 6) + ')" fill="none" stroke="#7d8aa0" stroke-width="1.4"><rect x="1" y="3.5" width="10" height="8" rx="1.5"/><path d="M4 3.5 V2 H8 V3.5"/></g>';
    return '';
  }

  function barSvg() {
    return '<div class="plr-deck"><div class="plr-dh">Voiture-bar</div><svg class="plr-svg" width="168" height="300" viewBox="0 0 168 300">' +
      '<rect x="1.5" y="1.5" width="165" height="297" rx="16" fill="#fbf7ef" stroke="#2a302d" stroke-width="2.4"/>' +
      '<rect x="20" y="40" width="40" height="140" rx="8" fill="#c9a27a" stroke="#a57c52"/><text x="40" y="115" text-anchor="middle" font-size="11" font-weight="700" fill="#5d3f20" transform="rotate(-90 40 110)">comptoir</text>' +
      [70, 120, 170, 220].map((y) => '<circle cx="118" cy="' + y + '" r="14" fill="#e0c9a8" stroke="#a57c52"/>').join('') +
      '<text x="84" y="270" text-anchor="middle" font-size="12" fill="#7a5a2a">Café · espace bar</text></svg></div>';
  }

  /* ---------- Vue 3D (CSS 3D, sans bibliothèque) ---------- */
  function view3d(scan, co, freeSet, mat) {
    const u = 19, v = 15;
    const decks = co.decks.slice().sort((a, b) => (a.t === 'B' ? -1 : 1) - (b.t === 'B' ? -1 : 1));
    let h = '';
    decks.forEach((d, i) => {
      const cells = d._cells || (d._cells = parseCells(d.cells));
      const W = d.R * u, H = d.C * v, z = i * 78;
      let inner = '';
      for (const x of cells) {
        const st = 'left:' + (x.r * u) + 'px;top:' + (x.c * v) + 'px;width:' + (x.rs * u) + 'px;height:' + (x.cs * v) + 'px';
        if (x.type === 'SEAT' && x.num) {
          const cls = seatClass(co, d, x.num, mat);
          const s = seatState(scan, co, x, freeSet, cls);
          const c = COL[s], b = COL[s + 'B'];
          inner += '<div class="q3s" style="' + st + '"><i style="background:' + c + '"></i><b class="' + (x.ang === 'E' ? 'e' : 'w') + '" style="background:' + b + '"></b></div>';
        } else if (x.type === 'TABLE') inner += '<div class="q3t" style="' + st + '"><i></i></div>';
        else if (x.type === 'LUGGAGE_RACK' || x.type === 'TECH_ROOM' || x.type === 'WC' || x.type === 'STAIRS' || x.type === 'DISABLED_WC_NURSERY') inner += '<div class="q3b ' + (x.type === 'WC' ? 'wc' : x.type === 'STAIRS' ? 'sx' : '') + '" style="' + st + '"><i></i></div>';
        else if (x.type === 'EXIT_HALL') inner += '<div class="q3d" style="' + st + '"></div>';
      }
      h += '<div class="q3f' + (i ? ' up' : '') + '" style="width:' + W + 'px;height:' + H + 'px;margin:' + (-H / 2) + 'px 0 0 ' + (-W / 2) + 'px;transform:translateZ(' + z + 'px)">' +
        '<div class="q3w l" style="height:' + H + 'px"></div><div class="q3w r" style="height:' + H + 'px;left:' + W + 'px"></div>' + inner +
        '</div>';
    });
    return '<div class="plr-3d"><div class="q3v" data-rz="-28" data-rx="56" data-sc="1"><div class="q3s0" style="transform:scale(1) rotateX(56deg) rotateZ(-28deg)">' + h + '</div></div>' +
      '<div class="q3c"><button data-r="-15">↺</button><button data-r="15">↻</button><button data-t="-8">▼</button><button data-t="8">▲</button><button data-z="0.1">+</button><button data-z="-0.1">−</button></div>' +
      '<div class="plr-note">Glisse pour tourner.' + (decks.length > 1 ? ' En bas : salle basse, au-dessus : salle haute.' : '') + ' Vert = libre.</div></div>';
  }

  const CSS = `
.plr{--go:var(--pl-go,#00a650);--go-ink:var(--pl-go-ink,#00743a);--go-soft:var(--pl-go-soft,#e7f6ee);--ink:var(--pl-ink,#0d1110);--ink2:var(--pl-ink2,#59615d);--ink3:var(--pl-ink3,#8c948f);--line:var(--pl-line,#e3e7e5);--bg:var(--pl-bg,#fff);--bg2:var(--pl-bg2,#f3f5f4);--ease:cubic-bezier(.23,1,.32,1);
  font:15px/1.4 Barlow,"PL Barlow",system-ui,sans-serif;color:var(--ink);font-variant-numeric:tabular-nums}
.plr *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
.plr button{font:inherit;color:inherit;touch-action:manipulation;user-select:none;-webkit-user-select:none;cursor:pointer}
.plr .num{font-variant-numeric:tabular-nums}
.plr-head{margin:0 0 6px}
.plr-head b{display:block;font:700 22px/1.1 "Barlow Condensed","PL Barlow Condensed",Barlow,sans-serif;letter-spacing:.005em}
.plr-head span{font-size:14px;color:var(--ink2)}
.plr-strip{overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:none;margin:0 -20px;padding:6px 20px 2px;border-bottom:1px solid var(--line)}
.plr-strip::-webkit-scrollbar{display:none}
.plr-strip svg{display:block}
.plr-cc{cursor:pointer}
.st-loco{fill:var(--ink2)}.st-glass{fill:var(--bg)}
.st-c{stroke-width:1.2}.st-c.st-2{fill:var(--bg2);stroke:var(--line)}.st-c.st-1{fill:var(--ink);stroke:var(--ink)}.st-c.st-bar{fill:var(--bg);stroke:var(--ink3);stroke-dasharray:3 2}
.st-c.st-nomap{fill:var(--bg);stroke:var(--ink3);stroke-dasharray:2 2}
.st-c.st-on{fill:var(--go);stroke:var(--go)}
.st-dl{stroke:var(--ink3);stroke-width:1;opacity:.6}.st-dl.st-on{stroke:#fff}
.st-n{font:700 15px "Barlow Condensed","PL Barlow Condensed",sans-serif;fill:var(--ink)}.st-n.st-1{fill:var(--bg)}.st-n.st-bar{font-size:12px;fill:var(--ink2)}.st-n.st-on{fill:#fff}
.st-free{font:700 14px "Barlow Condensed","PL Barlow Condensed",sans-serif;fill:var(--go-ink)}
.st-ind{fill:var(--go)}
.plr-sec{padding:16px 0;border-bottom:1px solid var(--line)}
.plr-lbl{display:flex;justify-content:space-between;align-items:baseline;gap:10px;font-weight:600;font-size:15px;margin:0 0 10px}
.plr-lbl span{font-weight:500;font-size:13.5px;color:var(--ink3)}
.plr-seg{position:relative;display:grid;grid-auto-flow:column;grid-auto-columns:1fr;border:1px solid var(--line);border-radius:10px;padding:3px;isolation:isolate}
.plr-seg button{position:relative;z-index:1;border:0;background:none;border-radius:7px;padding:9px 8px;font-weight:600;font-size:14.5px;color:var(--ink2);transition:color 200ms ease}
.plr-seg button.on{color:var(--bg)}
.plr-thumb{position:absolute;z-index:0;top:3px;bottom:3px;left:3px;width:calc(50% - 3px);border-radius:7px;background:var(--ink)}
.plr-seg button:nth-child(2).on~.plr-thumb{transform:translateX(100%)}
.plr-seg.none .plr-thumb{opacity:0}.plr-seg.none button{color:var(--ink)}
.plr-seg.sm{display:inline-grid;min-width:132px}.plr-seg.sm button{padding:6px 12px;font-size:14px}
.plr-hint{font-size:13.5px;color:var(--ink3);margin:10px 0 0;line-height:1.4}
.plr-infocard{padding:14px 0;border-bottom:1px solid var(--line)}
.plr-info{display:flex;align-items:center;gap:14px;min-height:56px}
.plr-plate{flex:none;min-width:62px;height:56px;padding:0 8px;border-radius:8px;display:grid;place-items:center;font:700 30px/1 "Barlow Condensed","PL Barlow Condensed",sans-serif;border:1.5px solid var(--line);color:var(--ink3)}
.plr-plate.free{background:var(--go);border-color:var(--go);color:#fff}
.plr-plate.occ{background:var(--bg2);color:var(--ink3)}
.plr-plate:not(.free):not(.occ):not(:empty){color:var(--ink);border-color:var(--ink)}
.plr-it{min-width:0;flex:1;display:block;text-align:left}
.plr-it b{display:block;font-weight:600;font-size:16px}
.plr-it b em{font-style:normal;font-weight:600;margin-left:8px;color:var(--ink3)}
.plr-it b em.free{color:var(--go-ink)}
.plr-it small{display:block;font-size:14px;color:var(--ink2);margin-top:2px}
.plr-tools{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 0 10px}
.plr-tools .plr-lbl{margin:0;font:700 20px "Barlow Condensed","PL Barlow Condensed",sans-serif}
.plr-chip{flex:0 0 auto;border:1px solid var(--line);background:var(--bg);border-radius:8px;padding:7px 12px;font-size:14px;font-weight:600;transition:transform 160ms var(--ease),background-color 200ms ease,color 200ms ease,border-color 200ms ease}
.plr-chip:active{transform:scale(.96)}
.plr-chip.on{background:var(--ink);color:var(--bg);border-color:var(--ink)}
.plr-tabs{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin:0 -20px 4px;padding:0 20px 8px}
.plr-filt .plr-tabs{flex-wrap:wrap;overflow:visible;margin:0 0 4px;padding:0 0 8px;gap:8px}
.plr-tabs::-webkit-scrollbar{display:none}
.plr-decks{display:flex;gap:14px;overflow-x:auto;align-items:flex-start;justify-content:center;padding:2px 0 6px}
.plr-deck{flex:0 0 auto}
.plr-dh{font-weight:600;font-size:14px;margin:0 0 6px;color:var(--ink)}
.plr-dh span{font-weight:500;color:var(--ink3);margin-left:4px}
.plr-svg{display:block}
.plr-seat,.plr-sn{cursor:pointer}
.plr-top{font-size:12.5px;color:var(--ink3);text-align:center;margin:0 0 6px}
.plr-top:before{content:"";display:inline-block;width:0;height:0;border:4px solid transparent;border-bottom:6px solid var(--ink3);border-top:0;margin-right:6px;vertical-align:1px}
.plr-legend{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:13px;color:var(--ink2);margin:12px 0 4px}
.plr-legend i{display:inline-block;width:10px;height:10px;border-radius:2px;vertical-align:-1px;margin-right:6px}
.plr-list{padding:16px 0 0;border-top:1px solid var(--line);margin-top:12px}
.plr-filt{padding:16px 0 6px;border-bottom:1px solid var(--line)}
.plr-est{display:flex;align-items:center;gap:14px;padding:4px 0 14px}
.plr-big{font:800 44px/1 "Barlow Condensed","PL Barlow Condensed",sans-serif;color:var(--go-ink);white-space:nowrap}
.plr-est .plr-it b em{color:var(--ink3);font-weight:500;margin-left:4px}
.plr-row{display:flex;align-items:center;gap:14px;width:100%;border:0;border-bottom:1px solid var(--line);background:none;padding:12px 0;transition:transform 160ms var(--ease)}
.plr-row:active{transform:scale(.985)}
.plr-row svg{flex:none;color:var(--ink3)}
.plr-no{flex:none;width:56px;font:700 28px/1 "Barlow Condensed","PL Barlow Condensed",sans-serif;color:var(--go-ink);text-align:left}
.plr-note{font-size:14px;color:var(--ink2);margin:10px 0}
.plr-3d{margin:4px 0}
.q3v{height:480px;perspective:1100px;overflow:hidden;position:relative;background:var(--bg2);border-radius:12px;touch-action:none;cursor:grab}
.q3s0{position:absolute;left:50%;top:50%;width:0;height:0;transform-style:preserve-3d}
.q3f{position:absolute;left:0;top:0;transform-style:preserve-3d;background:#eef1f5;border:2px solid #8d9bb0;border-radius:10px}
.q3f.up{background:rgba(238,241,245,.82)}
.q3w{position:absolute;top:0;left:0;width:30px;background:linear-gradient(90deg,rgba(127,182,230,.35),rgba(200,215,232,.18));transform-origin:0 0;transform:rotateY(-90deg);border:1px solid rgba(110,130,160,.25);pointer-events:none}
.q3s,.q3t,.q3b,.q3d{position:absolute;transform-style:preserve-3d}
.q3s i{position:absolute;inset:1px;border-radius:3px;transform:translateZ(5px);box-shadow:0 0 0 1px rgba(0,0,0,.12)}
.q3s b{position:absolute;left:1px;right:1px;height:14px;transform-origin:0 0;border-radius:2px}
.q3s b.e{top:1px;transform:translateZ(5px) rotateX(-90deg)}
.q3s b.w{top:calc(100% - 2px);transform:translateZ(5px) rotateX(-90deg)}
.q3t i{position:absolute;inset:3px 2px;background:#c9a27a;border-radius:3px;transform:translateZ(9px)}
.q3b i{position:absolute;inset:1px;background:#cfd6e0;border-radius:3px;transform:translateZ(14px)}
.q3b.wc i{background:#c9d3ec}.q3b.sx i{background:repeating-linear-gradient(0deg,#dfe4ec 0 3px,#b9c2cf 3px 5px)}
.q3d{background:#f6e3b0}
.q3c{display:flex;gap:6px;justify-content:center;margin-top:10px;flex-wrap:wrap}
.q3c button{border:1px solid var(--line);background:var(--bg);border-radius:8px;padding:7px 12px;font-size:14px;font-weight:600;transition:transform 160ms var(--ease)}
.q3c button:active{transform:scale(.96)}
.plr-3dhost{width:100%;min-height:380px;border-radius:12px;overflow:hidden;background:var(--bg2)}
@media (prefers-reduced-motion:reduce){.plr-chip:active,.plr-row:active,.q3c button:active{transform:none}}
`;

  /* ---------- Rendu complet ---------- */
  function render(root, scan, opts) {
    opts = opts || {};
    const doc = root.ownerDocument;
    scan._idx = null; scan._ctx = null;
    const ctx = ctxOf(scan);
    scan._template = ctx.template;
    const layout = ctx.layout;
    const freeSet = new Set((scan.free || []).map((f) => String(f.coach) + '|' + normNum(f.num)));
    const coaches = (layout && layout.coaches) || [];
    const countFree = (co) => (scan.free || []).filter((f) => String(f.coach) === String(co.n)).length;
    let cur = (coaches.find((c) => c.decks.length && countFree(c) > 0) || coaches.find((c) => c.nomap && countFree(c) > 0) || coaches.find((c) => c.decks.length && String(c.cls) === String(scan.cls)) || coaches.find((c) => c.decks.length) || {}).n;
    let filters = new Set(), selKey = null, mode3d = false;
    let h3 = null, v3 = { stacked: false, allNums: false };

    const wrap = doc.createElement('div');
    wrap.className = 'plr';
    root.innerHTML = '';
    root.appendChild(wrap);

    function dirLabel() {
      const f = scan.forwardManual || scan.forward;
      const b = (v, l) => '<button data-a="dir" data-v="' + v + '" class="' + (f === v ? 'on' : '') + '">' + l + '</button>';
      const how = !f ? 'À indiquer une fois' : (scan.forwardManual ? (scan.forwardSaved ? 'Retenu pour ce train' : 'Indiqué') : 'Fourni par SNCF');
      return '<section class="plr-sec"><div class="plr-lbl">Sens de la marche<span>' + esc(how) + '</span></div><div class="plr-seg' + (f ? '' : ' none') + '">' + b('W', 'Voiture 1 en tête') + b('E', 'Voiture 1 en queue') + '<i class="plr-thumb"></i></div>' +
        '<div class="plr-hint">Le haut du plan est côté voiture 1. Le petit triangle marque les sièges tournés vers l\'avant.</div></section>';
    }

    // Filtres à choix multiples : « ou » à l'intérieur d'une famille (fenêtre ou couloir…), « et » entre familles.
    const FAM = { Fenêtre: 'side', Couloir: 'side', Sens: 'sens', Haute: 'deck', Basse: 'deck', CarreLibre: 'grp', Paire: 'grp', Isolé: 'grp' };
    let freeKeys = null;
    const isFree = (c, n) => { if (!freeKeys) freeKeys = new Set((scan.free || []).map((f) => String(f.coach) + '|' + normNum(f.num))); return freeKeys.has(String(c) + '|' + normNum(n)); };
    const test = (f, i) => {
      if (f === 'Fenêtre') return i.side === 'Fenêtre';
      if (f === 'Couloir') return i.side === 'Couloir';
      if (f === 'Sens') return i.sens === 'Sens de la marche';
      if (f === 'Haute') return i.deck === 'Salle haute';
      if (f === 'Basse') return i.deck === 'Salle basse';
      if (f === 'Isolé') return /isolé/.test(i.group);
      if (f === 'Paire') return (i.pair || []).length >= 2 && i.pair.every((n) => isFree(i.coach, n));
      if (f === 'CarreLibre') return /carré/.test(i.group) && !!i.bay && i.bay.length >= 2 && i.bay.every((n) => isFree(i.coach, n));
      return true;
    };
    const want = (i) => {
      const fams = {};
      for (const f of filters) (fams[FAM[f] || f] = fams[FAM[f] || f] || []).push(f);
      return Object.values(fams).every((fs) => fs.some((f) => test(f, i)));
    };
    function filterBar() {
      const lab = { Sens: 'Sens de la marche', Haute: 'Salle haute', Basse: 'Salle basse', CarreLibre: 'Carré entièrement libre', Paire: '2 places côte à côte' };
      freeKeys = null;
      const all = freeList(scan), n = all.filter(want).length;
      const chips = ['Fenêtre', 'Couloir', 'Sens', 'CarreLibre', 'Paire', 'Isolé', 'Haute', 'Basse'].map((f) => '<button class="plr-chip' + (filters.has(f) ? ' on' : '') + '" data-f="' + f + '">' + (lab[f] || f) + '</button>').join('');
      return '<section class="plr-filt"><div class="plr-lbl">Filtrer<span class="num">' + (filters.size ? n + ' place' + (n > 1 ? 's' : '') + ' sur ' + all.length : all.length + ' place' + (all.length > 1 ? 's' : '') + ' libre' + (all.length > 1 ? 's' : '')) + '</span></div><div class="plr-tabs">' + chips + '</div>' +
        (filters.has('Sens') && !(scan.forwardManual || scan.forward) ? '<div class="plr-hint">Indique d\'abord si la voiture 1 est en tête ou en queue.</div>' : '') +
        (filters.size > 1 ? '<div class="plr-hint">Plusieurs choix d\'un même type s\'additionnent (fenêtre ou couloir) ; des types différents se combinent (fenêtre et sens de la marche).</div>' : '') + '</section>';
    }
    function estHtml() {
      const e = scan.est;
      if (!e) return '';
      const conf = (scan.free || []).length;
      if (!e.exact && e.high <= e.low) {
        return '<section class="plr-est"><div class="plr-big">' + conf + '</div><div class="plr-it"><b>places libres au moins</b><small>' + esc('Confirmées par ' + ((scan.stats && scan.stats.sims) || '?') + ' simulations · ce train ne permet pas d\'estimer le total') + '</small></div></section>';
      }
      return '<section class="plr-est"><div class="plr-big">' + (e.exact ? '' : '≈ ') + e.total + '</div><div class="plr-it"><b>' + (e.exact ? 'places libres' : 'places libres estimées') + (e.exact ? '' : ' <em>(' + e.low + ' à ' + e.high + ')</em>') + '</b><small>' +
        esc(e.exact ? e.note : conf + ' confirmées par ' + ((scan.stats && scan.stats.sims) || '?') + ' simulations · ' + (e.note || '').toLowerCase()) + '</small></div></section>';
    }

    function listHtml() {
      let items = freeList(scan);
      items = items.filter(want).sort((a, b) => (+a.coach - +b.coach) || (+a.num - +b.num));
      let h = '<section class="plr-list"><div class="plr-lbl">Places libres<span class="num">' + items.length + (filters.size ? ' sur ' + (scan.free || []).length : '') + '</span></div>';
      if (!items.length) h += '<div class="plr-note">Aucune place libre connue avec ces critères.</div>';
      for (const i of items) {
        const sub = [i.side, i.sens === 'Sens de la marche' ? 'vers l\'avant' : i.sens ? 'dos à la marche' : '', i.group, i.cls === '1' ? '1re classe' : ''].filter(Boolean).map(esc).join(' · ');
        h += '<button class="plr-row" data-k="' + esc(i.coach + '|' + i.num) + '"><span class="plr-no">' + esc(i.num) + '</span><span class="plr-it"><b>Voiture ' + esc(i.coach) + (i.deck ? ' · ' + esc(i.deck.toLowerCase()) : '') + '</b><small>' + sub + '</small></span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></button>';
      }
      return h + '</section>';
    }

    function infoHtml() {
      if (!selKey) return '<div class="plr-info"><div class="plr-plate">–</div><div class="plr-it"><b>Aucune place choisie</b><small>Touche une place sur le plan ou dans la liste.</small></div></div>';
      const [c, n] = selKey.split('|');
      const f = (scan.free || []).find((x) => String(x.coach) === c && normNum(x.num) === n);
      const i = seatInfo(scan, c, n, f && f.desc);
      const catalog = scan.mode === 'catalog';
      const st = catalog ? '' : f ? 'free' : (scan.mode === 'map' && !ctx.template ? 'occ' : '');
      const word = catalog ? '' : f ? 'Libre' : st === 'occ' ? 'Occupée' : 'Non sondée';
      const sub = [i.side, i.sens === 'Sens de la marche' ? 'vers l\'avant' : i.sens ? 'dos à la marche' : '', i.group, i.cls === 'u' ? 'classe unique' : i.cls ? (i.cls === '1' ? '1re classe' : '2de classe') : '', i.tablette ? 'tablette' : '', i.pmr ? 'place PMR' : ''].filter(Boolean).map(esc).join(' · ');
      return '<div class="plr-info"><div class="plr-plate ' + st + '">' + esc(n) + '</div><div class="plr-it"><b>Voiture ' + esc(c) + (i.deck ? ' · ' + esc(i.deck.toLowerCase()) : '') + (word ? '<em class="' + st + '">' + word + '</em>' : '') + '</b><small>' + sub + '</small></div></div>';
    }

    function draw() {
      const co = coaches.find((c) => String(c.n) === String(cur));
      scan._dim = null; freeKeys = null;
      if (filters.size) { scan._dim = new Set(); for (const i of freeList(scan)) if (!want(i)) scan._dim.add(String(i.coach) + '|' + normNum(i.num)); }
      let h = '';
      if (coaches.length) {
        const m = ctx.mat;
        if (!opts.noHead) h += '<div class="plr-head"><b>' + esc(m ? m.name : 'Rame') + '</b><span>' + [m ? m.total + ' places' + (m.first ? ', dont ' + m.first + ' en 1re' : '') : '', ctx.template && scan.mode !== 'catalog' ? 'plan type, SNCF ne fournit pas le plan' : (m && !ctx.matExact ? 'variante proche' : '')].filter(Boolean).map(esc).join(' · ') + '</span></div>';
        h += estHtml();
        h += trainStrip(layout, scan, cur, m);
        if (scan.mode !== 'catalog') h += dirLabel() + filterBar();
        h += '<div class="plr-infocard">' + infoHtml() + '</div>';
        h += '<div class="plr-tools"><div class="plr-lbl">Voiture ' + esc(cur) + '<span>' + (co && co.decks.length > 1 ? co.decks.length + ' salles' : '') + '</span></div><div class="plr-seg sm">' + '<button class="' + (!mode3d ? 'on' : '') + '" data-v3="0">Plan</button><button class="' + (mode3d ? 'on' : '') + '" data-v3="1">3D</button><i class="plr-thumb"></i></div></div>';
        if (co && !co.decks.length) h += co.nomap ? '<div class="plr-note">SNCF ne fournit pas le plan de cette voiture. Ses places libres trouvées sont dans la liste ci-dessous.</div>' : '<div class="plr-decks">' + barSvg() + '</div>';
        else if (co && mode3d && G.PL3D) {
          const two = co.decks.length > 1;
          h += '<div class="plr-3dhost"></div><div class="q3c">' + (two ? '<button data-o3="stack">' + (v3.stacked ? 'Côte à côte' : 'Empiler') + '</button>' : '') +
            '<button data-o3="nums">' + (v3.allNums ? 'Numéros : libres' : 'Numéros : tous') + '</button><button data-o3="reset">Recentrer</button></div>' +
            '<div class="plr-note">' + esc(G.PL3D.PAL[(m && G.PL3D.PAL_OF[m.id]) || 'oceane'].label) + ' · glisse pour tourner, pince pour zoomer, touche une place.</div>';
        }
        else if (co && mode3d) h += view3d(scan, co, freeSet, m);
        else if (co) h += '<div class="plr-top">Côté voiture 1</div><div class="plr-decks">' + co.decks.slice().sort((a, b) => (a.t === 'T' ? -1 : 1) - (b.t === 'T' ? -1 : 1)).map((d) => deckSvg(scan, co, d, freeSet, selKey, m)).join('') + '</div>';
        if (co && co.decks.length && mode3d && G.PL3D) h += '<div class="plr-legend">' + (scan.mode === 'catalog' ? '<span>Sièges, racks, portes et escaliers aux couleurs réelles de l\'aménagement</span>' : '<span><i style="background:#00a650;border-radius:50%"></i>Halo vert : place libre</span>' +
          (scan.mode === 'map' && !ctx.template ? '<span><i style="background:#8e98aa;border-radius:50%"></i>Silhouette : occupée</span>' : '<span><i style="background:#c9ced6;border-radius:50%"></i>Sans repère : non sondée</span>')) + '</div>';
        else if (scan.mode === 'catalog') h += '<div class="plr-legend"><span><i style="background:' + COL.unk1 + ';border:1px solid ' + COL.unk1S + '"></i>1re classe</span><span><i style="background:' + COL.unk + ';border:1px solid ' + COL.unkS + '"></i>2de classe</span><span><i style="background:#8fb9d6"></i>Fenêtre</span><span><i style="background:#f2b134"></i>Porte</span><span><i style="background:#c9a27a"></i>Table</span></div>';
        else h += '<div class="plr-legend"><span><i style="background:' + COL.free + '"></i>Libre' + (scan.mode === 'map' && !ctx.template ? '' : ' confirmée') + '</span>' +
          (scan.mode === 'map' && !ctx.template ? '<span><i style="background:' + COL.occ + '"></i>Occupée</span>' : '<span><i style="background:' + COL.unk + ';border:1px solid ' + COL.unkS + '"></i>Non sondée</span>') +
          '<span><i style="background:' + COL.unk1 + ';border:1px solid ' + COL.unk1S + '"></i>1re classe</span><span><i style="background:#8fb9d6"></i>Fenêtre</span><span><i style="background:#f2b134"></i>Porte</span></div>';
      } else {
        h += estHtml() + filterBar();
        h += '<div class="plr-infocard">' + infoHtml() + '</div>';
      }
      if (scan.mode !== 'catalog') h += listHtml();
      if (h3) { const keep = h3.getView(); v3.cam = v3.reset ? null : keep.cam; v3.reset = false; h3.dispose(); h3 = null; }
      const before = snap();
      wrap.innerHTML = h;
      settle(before);
      const host = wrap.querySelector('.plr-3dhost');
      if (host && co) {
        try {
          h3 = G.PL3D.mount(host, { bg: (G.getComputedStyle ? G.getComputedStyle(host).backgroundColor : '') || '', scan, coach: co, freeSet, mat: ctx.mat, selKey, view: { stacked: v3.stacked, allNums: v3.allNums, cam: v3.cam },
            seatClass: (deck, num) => seatClass(co, deck, num, ctx.mat),
            onSelect: (k) => { selKey = k; const inf = wrap.querySelector('.plr-infocard'); if (inf) inf.innerHTML = infoHtml(); } });
        } catch (err) { host.innerHTML = '<div class="plr-note">Vue 3D indisponible sur cet appareil (' + esc(err.message) + ').</div>'; }
      }
      if (mode3d && !G.PL3D) bind3d();
    }

    // micro-interactions : l'indicateur de voiture et les sélecteurs glissent, la plaque de la place apparaît
    function snap() {
      const st = wrap.querySelector('.plr-strip'), ind = wrap.querySelector('.st-ind');
      return { sl: st ? st.scrollLeft : null, ix: ind ? +ind.getAttribute('x') : null, seg: [...wrap.querySelectorAll('.plr-seg')].map((g) => [...g.children].findIndex((b) => b.classList && b.classList.contains('on'))), sel: selKey };
    }
    function settle(b) {
      const reduce = G.matchMedia && G.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const st = wrap.querySelector('.plr-strip');
      if (st && b.sl != null) st.scrollLeft = b.sl;
      if (reduce) return;
      const ind = wrap.querySelector('.st-ind');
      if (ind && b.ix != null && ind.animate) { const dx = b.ix - +ind.getAttribute('x'); if (dx) ind.animate([{ transform: 'translateX(' + dx + 'px)' }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.23,1,.32,1)' }); }
      [...wrap.querySelectorAll('.plr-seg')].forEach((g, i) => {
        const now = [...g.children].findIndex((x) => x.classList && x.classList.contains('on')), th = g.querySelector('.plr-thumb');
        if (th && th.animate && b.seg[i] != null && b.seg[i] >= 0 && now >= 0 && now !== b.seg[i]) th.animate([{ transform: 'translateX(' + (b.seg[i] * 100) + '%)' }, { transform: 'translateX(' + (now * 100) + '%)' }], { duration: 220, easing: 'cubic-bezier(.23,1,.32,1)' });
      });
      const pl = wrap.querySelector('.plr-plate');
      if (pl && pl.animate && selKey && selKey !== b.sel) pl.animate([{ transform: 'scale(.9)', opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: 200, easing: 'cubic-bezier(.23,1,.32,1)' });
    }

    function bind3d() {
      const v = wrap.querySelector('.q3v');
      if (!v) return;
      const sc = v.querySelector('.q3s0');
      const apply = () => { sc.style.transform = 'scale(' + v.dataset.sc + ') rotateX(' + v.dataset.rx + 'deg) rotateZ(' + v.dataset.rz + 'deg)'; };
      let drag = null;
      v.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, rz: +v.dataset.rz, rx: +v.dataset.rx }; v.setPointerCapture(e.pointerId); });
      v.addEventListener('pointermove', (e) => { if (!drag) return; v.dataset.rz = drag.rz + (e.clientX - drag.x) * 0.5; v.dataset.rx = Math.max(10, Math.min(80, drag.rx - (e.clientY - drag.y) * 0.3)); apply(); });
      v.addEventListener('pointerup', () => { drag = null; });
      wrap.querySelector('.q3c').addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.r) v.dataset.rz = +v.dataset.rz + +b.dataset.r;
        if (b.dataset.t) v.dataset.rx = Math.max(10, Math.min(80, +v.dataset.rx + +b.dataset.t));
        if (b.dataset.z) v.dataset.sc = Math.max(0.4, Math.min(2, +v.dataset.sc + +b.dataset.z));
        apply();
      });
    }

    wrap.addEventListener('click', (e) => {
      const t = e.target.closest('[data-c],[data-k],[data-f],[data-a],[data-v3],[data-o3]');
      if (!t || t.disabled) return;
      const ds = t.dataset || {};
      if (ds.c) { cur = ds.c; selKey = null; v3.reset = true; }
      else if (ds.v3) { mode3d = ds.v3 === '1'; v3.cam = null; }
      else if (ds.o3) { if (ds.o3 === 'stack') { v3.stacked = !v3.stacked; v3.reset = true; } if (ds.o3 === 'nums') v3.allNums = !v3.allNums; if (ds.o3 === 'reset') v3.reset = true; }
      else if (ds.k) {
        selKey = ds.k;
        const c = selKey.split('|')[0];
        if (c !== String(cur) && coaches.some((x) => String(x.n) === c)) cur = c;
        if (t.classList.contains('plr-row') && wrap.scrollIntoView) wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      else if (ds.f) { filters.has(ds.f) ? filters.delete(ds.f) : filters.add(ds.f); }
      else if (ds.a === 'dir') {
        scan.forwardManual = ds.v;
        scan.forwardSaved = false;
        scan._idx = null;
        if (opts.onChange) opts.onChange(scan);
      }
      draw();
    });
    draw();
    return { destroy() { if (h3) { h3.dispose(); h3 = null; } root.innerHTML = ''; } };
  }

  function strip(m) { const L = { coaches: m.coaches }; const html = trainStrip(L, { free: [], train: { label: m.operator } }, null, m); return html.replace(/^<div class="plr-strip">/, '').replace(/<\/div>$/, ''); }

  const API = { strip, parseCells, analyzeDeck, equip, ctxOf, seatIndex, seatInfo, freeList, summary, render, CSS, normNum, identify, guessMaterial, sigOf };
  G.PLR = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : window);
