/* Places libres – moteur d'affichage partagé (extension + appli).
   Un « scan » = { train, cls, mode: 'map' | 'probe', layout, free[], forward, ts }.
   layout.coaches[] = { n, cls, decks: [{ t: 'T'|'B'|..., R, C, cells: 'r,c,rs,cs,TYPE,E|W,num,av,W|A,R|W|S,svc;...' }] } */
(function (G) {
  'use strict';

  const DECK_LABEL = { T: 'Salle haute', B: 'Salle basse' };
  const ICON = { WC: 'WC', LUGGAGE_RACK: 'Bag.', LUGGAGE_ROOM: 'Bag.', STAIRS: 'Esc.', STAIR_UP: 'Esc.', STAIR_DOWN: 'Esc.', EXIT_HALL: 'Porte', TECH_ROOM: '', BIKE: 'Vélo', NURSERY: 'Bébé', TABLE: '' };

  function parseCells(str) {
    if (!str) return [];
    return str.split(';').filter(Boolean).map((s) => {
      const p = s.split(',');
      return { r: +p[0], c: +p[1], rs: +p[2] || 1, cs: +p[3] || 1, type: p[4], ang: p[5] || 'E', num: p[6] || '', av: p[7] === '1', pos: p[8] || '', st: p[9] || '', svc: p[10] || '' };
    });
  }

  // Analyse géométrique d'une salle : côté couloir/fenêtre, isolé/duo/carré, orientation.
  function analyzeDeck(deck) {
    const cells = deck._cells || (deck._cells = parseCells(deck.cells));
    const halls = cells.filter((x) => x.type === 'HALLWAY' && x.cs >= 3);
    const hallRows = halls.map((h) => h.r);
    const at = new Map();
    for (const x of cells) for (let i = 0; i < x.rs; i++) for (let j = 0; j < x.cs; j++) at.set((x.r + i) + ':' + (x.c + j), x);
    const seats = cells.filter((x) => x.type === 'SEAT' && x.num);
    const side = (r) => { if (!hallRows.length) return 0; const h = hallRows[0]; return r < h ? -1 : r > h ? 1 : 0; };
    for (const s of seats) {
      const sameCol = seats.filter((o) => o.c === s.c && side(o.r) === side(s.r));
      const ahead = at.get(s.r + ':' + (s.ang === 'E' ? s.c + 1 : s.c - 1));
      const table = ahead && ahead.type === 'TABLE';
      s.group = sameCol.length <= 1 ? 'isolé' : (table ? 'carré' : 'duo');
      if (sameCol.length <= 1 && table) s.group = 'isolé (face à face)';
    }
    return seats;
  }

  function seatIndex(layout) {
    const idx = new Map();
    if (!layout) return idx;
    for (const co of layout.coaches || []) for (const d of co.decks || []) for (const s of analyzeDeck(d)) idx.set(co.n + '|' + s.num, { coach: co, deck: d, seat: s });
    return idx;
  }

  function normNum(n) { return String(n || '').replace(/[^0-9]/g, ''); }

  // Infos lisibles d'une place, à partir du plan et/ou de la description SNCF.
  function seatInfo(scan, coachN, num, desc) {
    const ix = scan._idx || (scan._idx = seatIndex(scan.layout));
    const hit = ix.get(coachN + '|' + num);
    const d = (desc || '').toLowerCase();
    const info = { coach: coachN, num, deck: '', side: '', group: '', facing: '', sens: '' };
    if (hit) {
      info.deck = DECK_LABEL[hit.deck.t] || '';
      info.side = hit.seat.pos === 'W' ? 'Fenêtre' : hit.seat.pos === 'A' ? 'Couloir' : '';
      info.group = hit.seat.group;
      info.facing = hit.seat.ang;
      info.tablette = hit.seat.st === 'S';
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

  const CSS = `
.plr{font:14px/1.35 system-ui,-apple-system,Roboto,sans-serif;color:#13233a}
.plr *{box-sizing:border-box}
.plr-top{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0}
.plr-tabs{display:flex;gap:6px;overflow-x:auto;padding:4px 0 8px;-webkit-overflow-scrolling:touch}
.plr-chip{flex:0 0 auto;border:1px solid #c9d3e0;background:#fff;border-radius:16px;padding:5px 10px;font-size:13px;color:#13233a;cursor:pointer}
.plr-chip b{color:#0a7a3d}
.plr-chip.on{background:#0b3d91;color:#fff;border-color:#0b3d91}
.plr-chip.on b{color:#9ff0c0}
.plr-chip[disabled]{opacity:.45}
.plr-dir{font-size:13px;margin:2px 0 8px;color:#0b3d91;font-weight:600}
.plr-dir .plr-note{font-weight:400}
.plr-decks{display:flex;gap:14px;overflow-x:auto;align-items:flex-start}
.plr-deck h4{margin:0 0 4px;font-size:12px;color:#51627a;text-transform:uppercase;letter-spacing:.04em}
.plr-grid{display:grid;gap:2px;background:#eef2f7;border:2px solid #b8c4d4;border-radius:14px;padding:6px}
.plr-c{border-radius:5px;font-size:10px;display:flex;align-items:center;justify-content:center;color:#51627a;overflow:hidden;min-height:22px;position:relative}
.plr-s{background:#dfe5ee;color:#7a8aa0;border:1px solid #cfd8e4;font-weight:600;cursor:pointer}
.plr-s.free{background:#18a058;color:#fff;border-color:#0f7a42}
.plr-s.occ{background:#c9ced6;color:#8a93a1;border-color:#b9c0ca;text-decoration:line-through}
.plr-s.sel{outline:3px solid #ff9f1a;outline-offset:1px}
.plr-s .ar{position:absolute;font-size:8px;line-height:1;opacity:.85}
.plr-s .ar.E{bottom:1px}.plr-s .ar.W{top:1px}
.plr-s.fwd .ar{color:#fff200}
.plr-tab{background:#a57c52}
.plr-f{background:#d6dde8;font-size:9px}
.plr-legend{display:flex;flex-wrap:wrap;gap:10px;font-size:12px;color:#51627a;margin:8px 0}
.plr-legend i{display:inline-block;width:12px;height:12px;border-radius:3px;vertical-align:-2px;margin-right:4px}
.plr-info{background:#13233a;color:#fff;border-radius:12px;padding:10px 12px;margin:6px 0 10px;font-size:14px;min-height:20px}
.plr-list{margin-top:12px}
.plr-row{display:flex;justify-content:space-between;gap:8px;padding:8px 10px;border:1px solid #e1e7ef;border-radius:10px;margin-bottom:6px;background:#fff}
.plr-row b{font-size:15px}
.plr-tags{display:flex;flex-wrap:wrap;gap:4px;justify-content:flex-end}
.plr-tag{font-size:11px;background:#eef2f7;border-radius:8px;padding:2px 6px}
.plr-tag.g{background:#dcf5e7;color:#0a6a35}
.plr-note{font-size:12px;color:#51627a;margin:6px 0}
`;

  // Affiche un scan dans `root` (élément DOM). Retourne { destroy }.
  function render(root, scan, opts) {
    opts = opts || {};
    const doc = root.ownerDocument;
    scan._idx = null;
    const freeSet = new Set((scan.free || []).map((f) => String(f.coach) + '|' + normNum(f.num)));
    const coaches = (scan.layout && scan.layout.coaches) || [];
    const countFree = (co) => (scan.free || []).filter((f) => String(f.coach) === String(co.n)).length;
    const freeCoaches = [...new Set((scan.free || []).map((f) => String(f.coach)))];
    let cur = (coaches.find((c) => c.decks.length && countFree(c) > 0) || coaches.find((c) => c.decks.length && String(c.cls) === String(scan.cls)) || coaches.find((c) => c.decks.length) || {}).n;
    let filters = new Set();
    let selKey = null;

    const wrap = doc.createElement('div');
    wrap.className = 'plr';
    root.innerHTML = '';
    root.appendChild(wrap);

    // Sens de la marche : SNCF ne le fournit pas. Convention du plan : haut = côté voiture 1.
    // « Voiture 1 en tête » ⇒ le train roule vers le haut du plan ⇒ les sièges tournés vers le haut (W) sont dans le sens de la marche.
    function dirLabel() {
      const f = scan.forwardManual || scan.forward;
      const b = (v, l) => '<button data-a="dir" data-v="' + v + '" class="plr-chip' + (f === v ? ' on' : '') + '">' + l + '</button>';
      const how = !f ? 'inconnu — indique-le une fois, il sera retenu pour ce train' : (scan.forwardManual ? (scan.forwardSaved ? 'retenu pour ce train' : 'indiqué') : 'fourni par SNCF');
      return 'Sens de la marche : ' + esc(how) + '<div class="plr-tabs" style="padding-bottom:2px">' + b('W', 'Voiture 1 en tête') + b('E', 'Voiture 1 en queue') + '</div><div class="plr-note">Haut du plan = côté voiture 1. Sièges en jaune ▲▼ = sens de la marche. Si c\'est l\'inverse à bord, touche l\'autre bouton.</div>';
    }

    function deckHtml(co, d) {
      const cells = d._cells || (d._cells = parseCells(d.cells));
      analyzeDeck(d);
      const fwd = scan.forwardManual || scan.forward;
      let h = '<div class="plr-deck"><h4>' + esc(DECK_LABEL[d.t] || 'Salle') + '</h4><div class="plr-grid" style="grid-template-columns:repeat(' + d.R + ',30px);grid-template-rows:repeat(' + d.C + ',minmax(22px,auto))">';
      for (const x of cells) {
        const pos = 'grid-column:' + (x.r + 1) + '/span ' + x.rs + ';grid-row:' + (x.c + 1) + '/span ' + x.cs;
        if (x.type === 'SEAT') {
          if (!x.num) { h += '<div class="plr-c plr-f" style="' + pos + '"></div>'; continue; }
          const key = co.n + '|' + x.num;
          const isFree = freeSet.has(key);
          const cls = isFree ? 'free' : (scan.mode === 'map' && String(co.cls) === String(scan.cls) ? 'occ' : '');
          const f = fwd && x.ang === fwd ? ' fwd' : '';
          h += '<div class="plr-c plr-s ' + cls + f + (selKey === key ? ' sel' : '') + '" data-k="' + esc(key) + '" style="' + pos + (x.num.length > 2 ? ';font-size:9px' : '') + '">' + esc(x.num) + '<span class="ar ' + x.ang + '">' + (x.ang === 'E' ? '▼' : '▲') + '</span></div>';
        } else if (x.type === 'HALLWAY' || x.type === 'EMPTY_AREA') {
          h += '<div style="' + pos + '"></div>';
        } else if (x.type === 'TABLE') {
          h += '<div class="plr-c plr-tab" style="' + pos + '"></div>';
        } else {
          h += '<div class="plr-c plr-f" style="' + pos + '">' + esc(ICON[x.type] != null ? ICON[x.type] : '') + '</div>';
        }
      }
      return h + '</div></div>';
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
      let h = '<div class="plr-list"><div class="plr-tabs">' + chips + '</div>';
      if (!items.length) h += '<div class="plr-note">Aucune place libre connue avec ces filtres.</div>';
      for (const i of items) {
        const tags = [i.side, i.sens, i.group, i.deck].filter(Boolean).map((t) => '<span class="plr-tag' + (t === 'Sens de la marche' ? ' g' : '') + '">' + esc(t) + '</span>').join('');
        h += '<div class="plr-row" data-k="' + esc(i.coach + '|' + i.num) + '"><div><b>Voiture ' + esc(i.coach) + ' · ' + esc(i.num) + '</b></div><div class="plr-tags">' + tags + '</div></div>';
      }
      return h + '</div>';
    }

    function infoHtml() {
      if (!selKey) return 'Touche une place pour voir ses détails.';
      const [c, n] = selKey.split('|');
      const f = (scan.free || []).find((x) => String(x.coach) === c && normNum(x.num) === n);
      const i = seatInfo(scan, c, n, f && f.desc);
      const st = f ? '<b style="color:#6ee7a0">LIBRE</b>' : (scan.mode === 'map' ? '<b style="color:#ffb4b4">occupée</b>' : '<b style="color:#c9d3e0">non sondée (inconnue)</b>');
      return 'Voiture ' + esc(c) + ' · Place ' + esc(n) + ' — ' + st + '<br>' + [i.side, i.sens, i.group, i.deck, i.tablette ? 'avec tablette' : ''].filter(Boolean).map(esc).join(' · ');
    }

    function draw() {
      const co = coaches.find((c) => String(c.n) === String(cur));
      let h = '';
      if (coaches.length) {
        h += '<div class="plr-tabs">' + coaches.map((c) => {
          const n = countFree(c);
          const dis = !c.decks.length;
          return '<button class="plr-chip' + (String(c.n) === String(cur) ? ' on' : '') + '" data-c="' + esc(c.n) + '"' + (dis ? ' disabled' : '') + '>V' + esc(c.n) + (dis ? ' bar' : '') + (n ? ' <b>' + n + '</b>' : '') + '</button>';
        }).join('') + '</div>';
        h += '<div class="plr-dir">' + dirLabel() + '</div>';
        h += '<div class="plr-info">' + infoHtml() + '</div>';
        if (co) h += '<div class="plr-decks">' + co.decks.map((d) => deckHtml(co, d)).join('') + '</div>';
        h += '<div class="plr-legend"><span><i style="background:#18a058"></i>Libre ' + (scan.mode === 'map' ? '' : 'confirmée') + '</span>' + (scan.mode === 'map' ? '<span><i style="background:#c9ced6"></i>Occupée</span>' : '<span><i style="background:#dfe5ee;border:1px solid #cfd8e4"></i>Non sondée</span>') + '<span>▼▲ orientation du siège' + ((scan.forwardManual || scan.forward) ? ' (jaune = sens de la marche)' : '') + '</span></div>';
      } else if (freeCoaches.length) {
        h += '<div class="plr-note">Plan de la voiture non disponible pour ce train : liste des places libres ci-dessous.</div>';
      }
      if (!coaches.length) h += '<div class="plr-info">' + infoHtml() + '</div>';
      h += listHtml();
      wrap.innerHTML = h;
    }

    wrap.addEventListener('click', (e) => {
      const t = e.target.closest('[data-c],[data-k],[data-f],[data-a]');
      if (!t || t.disabled) return;
      if (t.dataset.c) { cur = t.dataset.c; selKey = null; }
      else if (t.dataset.k) {
        selKey = t.dataset.k;
        const c = selKey.split('|')[0];
        if (c !== String(cur) && coaches.some((x) => String(x.n) === c)) cur = c;
        if (t.classList.contains('plr-row')) wrap.scrollIntoView && wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      else if (t.dataset.f) { filters.has(t.dataset.f) ? filters.delete(t.dataset.f) : filters.add(t.dataset.f); }
      else if (t.dataset.a === 'dir') {
        scan.forwardManual = t.dataset.v;
        scan.forwardSaved = false;
        scan._idx = null;
        if (opts.onChange) opts.onChange(scan);
      }
      draw();
    });
    draw();
    return { destroy() { root.innerHTML = ''; } };
  }

  const API = { parseCells, analyzeDeck, seatIndex, seatInfo, freeList, summary, render, CSS, normNum };
  G.PLR = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : window);
