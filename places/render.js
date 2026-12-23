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
    const hallRows = cells.filter((x) => x.type === 'HALLWAY' && x.cs >= 3).map((h) => h.r);
    const at = new Map();
    for (const x of cells) for (let i = 0; i < x.rs; i++) for (let j = 0; j < x.cs; j++) at.set((x.r + i) + ':' + (x.c + j), x);
    const seats = cells.filter((x) => x.type === 'SEAT' && x.num);
    const side = (r) => { if (!hallRows.length) return 0; const h = hallRows[0]; return r < h ? -1 : r > h ? 1 : 0; };
    for (const s of seats) {
      const sameCol = seats.filter((o) => o.c === s.c && side(o.r) === side(s.r));
      const ahead = at.get(s.r + ':' + (s.ang === 'E' ? s.c + 1 : s.c - 1));
      const table = ahead && ahead.type === 'TABLE';
      s.group = sameCol.length <= 1 ? (table ? 'isolé (face à face)' : 'isolé') : (table ? 'carré' : 'duo');
    }
    return (deck._seats = seats);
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
    c1: '#8a1538', c2: '#1f4e8c', ouigo: '#e6007e', bar: '#c98a1c', loco: '#5c6675',
    free: '#1fb36b', freeS: '#0f8a50', freeB: '#0b6e3f',
    unk: '#e4e9f0', unkS: '#c7d0dc', unkB: '#b7c2d1',
    unk1: '#f1e4ea', unk1S: '#d9bccb', unk1B: '#b98aa0',
    occ: '#cdd2da', occS: '#b4bbc6', occB: '#a3abb8',
  };

  /* ---------- Frise du train ---------- */
  function trainStrip(layout, scan, cur, mat) {
    const coaches = layout.coaches;
    const ouigo = mat ? /OUIGO/.test(mat.operator) : /ouigo/i.test((scan.train && scan.train.label) || '');
    const freeBy = {};
    for (const f of scan.free || []) freeBy[f.coach] = (freeBy[f.coach] || 0) + 1;
    const W = 44, Hs = 26, gap = 4, nose = 30;
    const groups = [];
    let g = [];
    coaches.forEach((c, i) => { g.push(c); const nx = coaches[i + 1]; if (!nx || (baseN(nx.n) < baseN(c.n))) { groups.push(g); g = []; } });
    let x = 4, svg = '';
    const loco = (x0, left) => '<path d="' + (left ? 'M' + (x0 + nose) + ' 8 L' + (x0 + 10) + ' 8 Q' + x0 + ' 8 ' + x0 + ' 22 L' + x0 + ' 34 L' + (x0 + nose) + ' 34 Z' : 'M' + x0 + ' 8 L' + (x0 + nose - 10) + ' 8 Q' + (x0 + nose) + ' 8 ' + (x0 + nose) + ' 22 L' + (x0 + nose) + ' 34 L' + x0 + ' 34 Z') + '" fill="' + COL.loco + '"/>';
    for (const grp of groups) {
      svg += loco(x, true); x += nose + gap;
      for (const c of grp) {
        const duplex = c.decks.length > 1 || (c.decks[0] && c.decks[0].t === 'T');
        const isBar = !c.decks.length;
        const cls1 = String(c.cls) === '1';
        const fill = isBar ? COL.bar : ouigo ? COL.ouigo : cls1 ? COL.c1 : COL.c2;
        const on = String(c.n) === String(cur);
        svg += '<g class="plr-cc" data-c="' + esc(c.n) + '">' +
          '<rect x="' + x + '" y="8" width="' + W + '" height="' + Hs + '" rx="5" fill="' + fill + '"' + (on ? ' stroke="#ff8a00" stroke-width="3"' : '') + '/>' +
          (duplex ? '<line x1="' + (x + 4) + '" y1="21" x2="' + (x + W - 4) + '" y2="21" stroke="rgba(255,255,255,.45)" stroke-width="1.5"/>' : '') +
          '<text x="' + (x + W / 2) + '" y="' + (duplex ? 18 : 25) + '" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">' + esc(c.n) + '</text>' +
          (isBar ? '<text x="' + (x + W / 2) + '" y="31" text-anchor="middle" font-size="8" fill="#fff">bar</text>' : '') +
          (freeBy[c.n] ? '<circle cx="' + (x + W - 3) + '" cy="8" r="8" fill="' + COL.free + '" stroke="#fff" stroke-width="1.5"/><text x="' + (x + W - 3) + '" y="11" text-anchor="middle" font-size="9" font-weight="700" fill="#fff">' + freeBy[c.n] + '</text>' : '') +
          '</g>';
        x += W + gap;
      }
      svg += loco(x, false); x += nose + 10;
    }
    return '<div class="plr-strip"><svg width="' + x + '" height="40" viewBox="0 0 ' + x + ' 40">' + svg + '</svg></div>';
  }

  /* ---------- Plan 2D d'une salle ---------- */
  const U = 30, V = 27, P = 9;
  function seatState(scan, co, s, freeSet, cls) {
    const k = co.n + '|' + s.num;
    if (freeSet.has(k)) return 'free';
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
      bg += '<rect x="' + (left ? 0.5 : Wd - 4.5) + '" y="' + (Y(c) + 4) + '" width="4" height="' + (V - 8) + '" rx="2" fill="#7fb6e6"/>';
    }
    for (const x of cells) {
      const x0 = X(x.r), y0 = Y(x.c), w = x.rs * U, h = x.cs * V;
      switch (x.type) {
        case 'HALLWAY': bg += '<rect x="' + x0 + '" y="' + y0 + '" width="' + w + '" height="' + h + '" fill="#e8ecf2"/>'; break;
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
            '<rect x="' + (-sw / 2) + '" y="' + (-sh / 2) + '" width="' + sw + '" height="' + sh + '" rx="6" fill="' + f + '" stroke="' + (sel ? '#ff8a00' : s) + '" stroke-width="' + (sel ? 3 : 1.2) + '"/>' +
            '<rect x="' + (-sw / 2 + 1) + '" y="' + (-sh / 2) + '" width="' + (sw - 2) + '" height="5" rx="2.5" fill="' + b + '"/>' +
            (cls === '1' ? '<rect x="' + (-sw / 2 + 4) + '" y="' + (-sh / 2 + 1.2) + '" width="' + (sw - 8) + '" height="1.6" rx=".8" fill="#e6c27a"/>' : '') +
            (fwd && x.ang === fwd ? '<path d="M -4 ' + (sh / 2 - 1) + ' L 4 ' + (sh / 2 - 1) + ' L 0 ' + (sh / 2 + 3) + ' Z" fill="#ffd400"/>' : '') +
            '</g>';
          txt += '<text class="plr-sn" data-k="' + esc(key) + '" x="' + cx + '" y="' + (cy + (rot ? -1 : 5)) + '" text-anchor="middle" font-size="' + (x.num.length > 2 ? 9 : 10) + '" font-weight="700" fill="' + (st === 'free' ? '#fff' : st === 'occ' ? '#8a93a1' : '#5e6d83') + '">' + esc(x.num) + '</text>';
          break;
        }
        default: break;
      }
    }
    const mc = mat && mat.coaches.find((c) => +c.n === baseN(co.n));
    const cls = mc && mc.deckCls && mc.deckCls[d.t] ? mc.deckCls[d.t] : String(co.cls);
    const ouigo = mat ? /OUIGO/.test(mat.operator) : /ouigo/i.test((scan.train && scan.train.label) || '');
    const badge = ouigo ? '<span class="plr-cl co">OUIGO</span>' : (mc && mc.seatCls ? '<span class="plr-cl c1">1re</span><span class="plr-cl c2">2de</span>' : '<span class="plr-cl c' + esc(cls) + '">' + (cls === '1' ? '1re' : '2de') + '</span>');
    const head = '<div class="plr-dh">' + badge + ' ' + esc(co.decks.length > 1 || d.t === 'T' ? (DECK_LABEL[d.t] || 'Salle') : 'Salle') + '</div>';
    return '<div class="plr-deck">' + head + '<svg class="plr-svg" width="' + Wd + '" height="' + Hd + '" viewBox="0 0 ' + Wd + ' ' + Hd + '">' +
      '<defs><pattern id="plrStairs" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="#eef1f5"/><rect width="6" height="2" fill="#c3cad6"/></pattern>' +
      '<pattern id="plrHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#e3e7ee"/><rect width="2" height="6" fill="#d2d8e1"/></pattern></defs>' +
      '<rect x="1.5" y="1.5" width="' + (Wd - 3) + '" height="' + (Hd - 3) + '" rx="16" fill="#f8fafc" stroke="#8d9bb0" stroke-width="3"/>' + bg + fg + txt + '</svg></div>';
  }

  function icon(name, cx, cy) {
    if (name === 'bag') return '<g transform="translate(' + (cx - 6) + ' ' + (cy - 6) + ')" fill="none" stroke="#7d8aa0" stroke-width="1.4"><rect x="1" y="3.5" width="10" height="8" rx="1.5"/><path d="M4 3.5 V2 H8 V3.5"/></g>';
    return '';
  }

  function barSvg() {
    return '<div class="plr-deck"><div class="plr-dh"><span class="plr-cl cb">Bar</span> Voiture-bar</div><svg class="plr-svg" width="168" height="300" viewBox="0 0 168 300">' +
      '<rect x="1.5" y="1.5" width="165" height="297" rx="16" fill="#fbf7ef" stroke="#8d9bb0" stroke-width="3"/>' +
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
.plr{--ink:#0f1b2d;--ink2:#5b6779;--ink3:#8a95a6;--line:#e3e7ee;--brand:#0b3d91;--ease:cubic-bezier(.23,1,.32,1);font:14px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink)}
.plr *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
.plr button{font:inherit;touch-action:manipulation;user-select:none;-webkit-user-select:none}
.plr .num,.plr-sn{font-variant-numeric:tabular-nums}
.plr-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 10px}
.plr-head b{font-size:16px;letter-spacing:-.01em}
.plr-badge{font-size:12px;font-weight:600;border-radius:999px;padding:3px 9px;background:#eef1f5;color:var(--ink2);white-space:nowrap}
.plr-badge.w{background:#fff3dc;color:#9a5b00}
.plr-strip{overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:none;padding:6px 2px 4px;margin:0 -2px 10px;background:#fff;border:1px solid var(--line);border-radius:14px}
.plr-strip::-webkit-scrollbar{display:none}
.plr-strip svg{display:block;margin:0 6px}
.plr-cc{cursor:pointer}
.plr-card{background:#fff;border:1px solid var(--line);border-radius:16px;padding:12px 14px;margin:0 0 10px;box-shadow:0 1px 2px rgba(15,27,45,.04),0 4px 14px rgba(15,27,45,.04)}
.plr-lbl{font-size:12px;font-weight:650;color:var(--ink2);text-transform:uppercase;letter-spacing:.05em;margin:0 0 8px;display:flex;justify-content:space-between;gap:8px}
.plr-lbl span{text-transform:none;letter-spacing:0;font-weight:500;color:var(--ink3)}
.plr-seg{position:relative;display:grid;grid-auto-columns:1fr;grid-auto-flow:column;background:#eef1f5;border-radius:11px;padding:3px}
.plr-seg button{position:relative;border:0;background:none;padding:7px 8px;border-radius:8px;font-size:13.5px;font-weight:600;color:var(--ink2);cursor:pointer;transition:color 200ms ease,background-color 200ms ease,box-shadow 200ms ease}
.plr-seg button.on{background:#fff;color:var(--ink);box-shadow:0 1px 3px rgba(15,27,45,.12)}
.plr-hint{font-size:12.5px;color:var(--ink2);margin:8px 0 0}
.plr-tools{display:flex;gap:8px;align-items:center;margin:0 0 10px}
.plr-tools .plr-seg{flex:1}
.plr-chip{flex:0 0 auto;border:1px solid var(--line);background:#fff;border-radius:999px;padding:6px 12px;font-size:13px;font-weight:600;color:var(--ink);cursor:pointer;transition:transform 160ms var(--ease),background-color 200ms ease,color 200ms ease,border-color 200ms ease}
.plr-chip:active{transform:scale(.96)}
.plr-chip.on{background:var(--brand);color:#fff;border-color:var(--brand)}
.plr-tabs{display:flex;gap:6px;overflow-x:auto;padding:2px 0 8px;scrollbar-width:none}
.plr-tabs::-webkit-scrollbar{display:none}
.plr-info{display:flex;align-items:center;gap:12px;min-height:56px}
.plr-info .plr-hint{margin:0}
.plr-seatno{flex:0 0 auto;min-width:52px;height:44px;border-radius:12px;display:grid;place-items:center;font-size:18px;font-weight:750;font-variant-numeric:tabular-nums;background:#e4e9f0;color:#4a5a70}
.plr-seatno.free{background:#1fb36b;color:#fff;box-shadow:0 2px 8px rgba(31,179,107,.35)}
.plr-seatno.occ{background:#cdd2da;color:#6e7887}
.plr-it{min-width:0}
.plr-it b{display:block;font-size:15px}
.plr-it .plr-tags{justify-content:flex-start;margin-top:4px}
.plr-decks{display:flex;gap:12px;overflow-x:auto;align-items:flex-start;justify-content:center;padding:2px 0 6px}
.plr-deck{flex:0 0 auto}
.plr-dh{font-size:12px;color:var(--ink2);font-weight:700;text-transform:uppercase;letter-spacing:.04em;margin:0 0 6px;display:flex;align-items:center;gap:6px}
.plr-cl{color:#fff;border-radius:6px;padding:1px 6px;font-size:11px;letter-spacing:0}
.plr-cl.c1{background:#8a1538}.plr-cl.c2{background:#1f4e8c}.plr-cl.cb{background:#c98a1c}.plr-cl.co{background:#e6007e}
.plr-svg{display:block;filter:drop-shadow(0 4px 12px rgba(15,27,45,.06))}
.plr-seat,.plr-sn{cursor:pointer}
.plr-top{font-size:11.5px;color:var(--ink3);text-align:center;margin:0 0 6px}
.plr-legend{display:flex;flex-wrap:wrap;gap:6px 12px;font-size:12px;color:var(--ink2);margin:10px 2px}
.plr-legend i{display:inline-block;width:11px;height:11px;border-radius:3px;vertical-align:-1px;margin-right:5px}
.plr-list{margin-top:14px}
.plr-row{display:flex;align-items:center;gap:12px;padding:10px 12px;border:1px solid var(--line);border-radius:14px;margin-bottom:8px;background:#fff;cursor:pointer;transition:transform 160ms var(--ease)}
.plr-row:active{transform:scale(.98)}
.plr-row .plr-seatno{min-width:46px;height:38px;font-size:16px}
.plr-row b{font-size:14.5px}
.plr-tags{display:flex;flex-wrap:wrap;gap:4px}
.plr-tag{font-size:11.5px;font-weight:600;background:#eef1f5;color:var(--ink2);border-radius:999px;padding:2px 8px}
.plr-tag.g{background:#e3f6ec;color:#0b6e3f}
.plr-note{font-size:12.5px;color:var(--ink2);margin:8px 2px}
.plr-3d{margin:4px 0}
.q3v{height:480px;perspective:1100px;overflow:hidden;position:relative;background:radial-gradient(ellipse at 50% 40%,#f4f7fb,#dfe6ef);border-radius:14px;touch-action:none;cursor:grab}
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
.q3c{display:flex;gap:6px;justify-content:center;margin-top:8px;flex-wrap:wrap}
.q3c button{border:1px solid var(--line);background:#fff;border-radius:999px;padding:7px 13px;font-size:13px;font-weight:600;color:var(--ink);cursor:pointer;transition:transform 160ms var(--ease)}
.q3c button:active{transform:scale(.96)}
.plr-3dhost{width:100%;min-height:380px;border-radius:16px;overflow:hidden;background:#e7edf4;border:1px solid var(--line)}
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
    let cur = (coaches.find((c) => c.decks.length && countFree(c) > 0) || coaches.find((c) => c.decks.length && String(c.cls) === String(scan.cls)) || coaches.find((c) => c.decks.length) || {}).n;
    let filters = new Set(), selKey = null, mode3d = false;
    let h3 = null, v3 = { stacked: false, allNums: false };

    const wrap = doc.createElement('div');
    wrap.className = 'plr';
    root.innerHTML = '';
    root.appendChild(wrap);

    function dirLabel() {
      const f = scan.forwardManual || scan.forward;
      const b = (v, l) => '<button data-a="dir" data-v="' + v + '" class="' + (f === v ? 'on' : '') + '">' + l + '</button>';
      const how = !f ? 'à indiquer une fois' : (scan.forwardManual ? (scan.forwardSaved ? 'retenu pour ce train' : 'indiqué') : 'fourni par SNCF');
      return '<div class="plr-card"><div class="plr-lbl">Sens de la marche<span>' + esc(how) + '</span></div><div class="plr-seg">' + b('W', 'Voiture 1 en tête') + b('E', 'Voiture 1 en queue') + '</div>' +
        '<div class="plr-hint">Haut du plan = côté voiture 1. Le triangle jaune marque les sièges dans le sens de la marche.</div></div>';
    }

    function listHtml() {
      let items = freeList(scan);
      const want = (i) => {
        for (const f of filters) {
          if (f === 'Fenêtre' && i.side !== 'Fenêtre') return false;
          if (f === 'Couloir' && i.side !== 'Couloir') return false;
          if (f === 'Sens' && i.sens !== 'Sens de la marche') return false;
          if (f === 'Carré' && !/carré/.test(i.group)) return false;
          if (f === 'Isolé' && !/isolé/.test(i.group)) return false;
          if (f === 'Haute' && i.deck !== 'Salle haute') return false;
          if (f === 'Basse' && i.deck !== 'Salle basse') return false;
        }
        return true;
      };
      items = items.filter(want).sort((a, b) => (+a.coach - +b.coach) || (+a.num - +b.num));
      const chips = ['Fenêtre', 'Couloir', 'Sens', 'Carré', 'Isolé', 'Haute', 'Basse'].map((f) => '<button class="plr-chip' + (filters.has(f) ? ' on' : '') + '" data-f="' + f + '">' + f + '</button>').join('');
      let h = '<div class="plr-list"><div class="plr-lbl">Places libres<span class="num">' + items.length + '</span></div><div class="plr-tabs">' + chips + '</div>';
      if (!items.length) h += '<div class="plr-note">Aucune place libre connue avec ces filtres.</div>';
      for (const i of items) {
        const tags = [i.cls === '1' ? '1re' : '', i.side, i.sens, i.group, i.deck].filter(Boolean).map((t) => '<span class="plr-tag' + (t === 'Sens de la marche' ? ' g' : '') + '">' + esc(t) + '</span>').join('');
        h += '<div class="plr-row" data-k="' + esc(i.coach + '|' + i.num) + '"><div class="plr-seatno free">' + esc(i.num) + '</div><div class="plr-it"><b>Voiture ' + esc(i.coach) + '</b><div class="plr-tags">' + tags + '</div></div></div>';
      }
      return h + '</div>';
    }

    function infoHtml() {
      if (!selKey) return '<div class="plr-info"><div class="plr-seatno">–</div><div class="plr-hint">Touche une place sur le plan ou dans la liste pour voir ses détails.</div></div>';
      const [c, n] = selKey.split('|');
      const f = (scan.free || []).find((x) => String(x.coach) === c && normNum(x.num) === n);
      const i = seatInfo(scan, c, n, f && f.desc);
      const catalog = scan.mode === 'catalog';
      const st = catalog ? '' : f ? 'free' : (scan.mode === 'map' && !ctx.template ? 'occ' : '');
      const word = catalog ? '' : f ? 'Libre' : st === 'occ' ? 'Occupée' : 'Non sondée';
      const tags = [i.cls === 'u' ? 'classe unique' : i.cls ? (i.cls === '1' ? '1re classe' : '2de classe') : '', i.side, i.sens, i.group, i.deck, i.tablette ? 'tablette' : '', i.pmr ? 'place PMR' : ''].filter(Boolean)
        .map((t) => '<span class="plr-tag' + (t === 'Sens de la marche' ? ' g' : '') + '">' + esc(t) + '</span>').join('');
      return '<div class="plr-info"><div class="plr-seatno ' + st + '">' + esc(n) + '</div><div class="plr-it"><b>Voiture ' + esc(c) + (word ? ' · ' + word : '') + '</b><div class="plr-tags">' + tags + '</div></div></div>';
    }

    function draw() {
      const co = coaches.find((c) => String(c.n) === String(cur));
      let h = '';
      if (coaches.length) {
        const m = ctx.mat;
        h += '<div class="plr-head"><b>' + esc(m ? m.name : 'Rame') + '</b>' + (m ? '<span class="plr-badge num">' + m.total + ' places' + (m.first ? ' · ' + m.first + ' en 1re' : '') + '</span>' : '') +
          (ctx.template && scan.mode !== 'catalog' ? '<span class="plr-badge w">plan type, SNCF n\'a pas fourni le plan</span>' : (m && !ctx.matExact ? '<span class="plr-badge">variante proche</span>' : '')) + '</div>';
        h += trainStrip(layout, scan, cur, m);
        h += dirLabel();
        h += '<div class="plr-card plr-infocard">' + infoHtml() + '</div>';
        h += '<div class="plr-tools"><div class="plr-seg"><button class="' + (!mode3d ? 'on' : '') + '" data-v3="0">Plan</button><button class="' + (mode3d ? 'on' : '') + '" data-v3="1">Vue 3D</button></div></div>';
        if (co && !co.decks.length) h += '<div class="plr-decks">' + barSvg() + '</div>';
        else if (co && mode3d && G.PL3D) {
          const two = co.decks.length > 1;
          h += '<div class="plr-3dhost"></div><div class="q3c">' + (two ? '<button data-o3="stack">' + (v3.stacked ? 'Côte à côte' : 'Empiler') + '</button>' : '') +
            '<button data-o3="nums">' + (v3.allNums ? 'Numéros : libres' : 'Numéros : tous') + '</button><button data-o3="reset">Recentrer</button></div>' +
            '<div class="plr-note">' + esc(G.PL3D.PAL[(m && G.PL3D.PAL_OF[m.id]) || 'oceane'].label) + ' · glisse pour tourner, pince pour zoomer, touche une place.</div>';
        }
        else if (co && mode3d) h += view3d(scan, co, freeSet, m);
        else if (co) h += '<div class="plr-top">↑ côté voiture 1 · voiture ' + esc(co.n) + '</div><div class="plr-decks">' + co.decks.slice().sort((a, b) => (a.t === 'T' ? -1 : 1) - (b.t === 'T' ? -1 : 1)).map((d) => deckSvg(scan, co, d, freeSet, selKey, m)).join('') + '</div>';
        if (co && co.decks.length && mode3d && G.PL3D) h += '<div class="plr-legend">' + (scan.mode === 'catalog' ? '<span>Sièges, racks, portes et escaliers aux couleurs réelles de l\'aménagement</span>' : '<span><i style="background:#22c46e;border-radius:50%"></i>Halo vert : place libre</span>' +
          (scan.mode === 'map' && !ctx.template ? '<span><i style="background:#8e98aa;border-radius:50%"></i>Silhouette : occupée</span>' : '<span><i style="background:#c9ced6;border-radius:50%"></i>Sans repère : non sondée</span>')) + '</div>';
        else if (scan.mode === 'catalog') h += '<div class="plr-legend"><span><i style="background:' + COL.unk1 + ';border:1px solid ' + COL.unk1S + '"></i>1re classe</span><span><i style="background:' + COL.unk + ';border:1px solid ' + COL.unkS + '"></i>2de classe</span><span><i style="background:#7fb6e6"></i>Fenêtre</span><span><i style="background:#f2b134"></i>Porte</span><span><i style="background:#c9a27a"></i>Tablette</span></div>';
        else h += '<div class="plr-legend"><span><i style="background:' + COL.free + '"></i>Libre' + (scan.mode === 'map' && !ctx.template ? '' : ' confirmée') + '</span>' +
          (scan.mode === 'map' && !ctx.template ? '<span><i style="background:' + COL.occ + '"></i>Occupée</span>' : '<span><i style="background:' + COL.unk + ';border:1px solid ' + COL.unkS + '"></i>Non sondée</span>') +
          '<span><i style="background:' + COL.unk1 + ';border:1px solid ' + COL.unk1S + '"></i>1re classe</span><span><i style="background:#7fb6e6"></i>Fenêtre</span><span><i style="background:#f2b134"></i>Porte</span></div>';
      } else {
        h += '<div class="plr-card plr-infocard">' + infoHtml() + '</div>';
      }
      if (scan.mode !== 'catalog') h += listHtml();
      if (h3) { const keep = h3.getView(); v3.cam = v3.reset ? null : keep.cam; v3.reset = false; h3.dispose(); h3 = null; }
      wrap.innerHTML = h;
      const host = wrap.querySelector('.plr-3dhost');
      if (host && co) {
        try {
          h3 = G.PL3D.mount(host, { scan, coach: co, freeSet, mat: ctx.mat, selKey, view: { stacked: v3.stacked, allNums: v3.allNums, cam: v3.cam },
            seatClass: (deck, num) => seatClass(co, deck, num, ctx.mat),
            onSelect: (k) => { selKey = k; const inf = wrap.querySelector('.plr-infocard'); if (inf) inf.innerHTML = infoHtml(); } });
        } catch (err) { host.innerHTML = '<div class="plr-note">Vue 3D indisponible sur cet appareil (' + esc(err.message) + ').</div>'; }
      }
      if (mode3d && !G.PL3D) bind3d();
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

  const API = { strip, parseCells, analyzeDeck, seatIndex, seatInfo, freeList, summary, render, CSS, normNum, identify, guessMaterial, sigOf };
  G.PLR = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : window);
