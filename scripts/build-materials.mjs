// Construit places/materials.js : plans types de chaque matériel, relevés sur SNCF Connect (numérotation 2025),
// vérifiés contre les capacités publiées (voir places/SOURCES.md).
import { readFileSync, writeFileSync } from 'node:fs';
const raw = JSON.parse(readFileSync(new URL('../tests/fixtures/sncf-materials-raw.json', import.meta.url)));
const wc = new Map(readFileSync(new URL('../tests/fixtures/sncf-materials-wc.txt', import.meta.url), 'utf8').trim().split('\n').map((l) => { const [k, v] = l.split(':'); return [k, new Set(v.split(' '))]; }));
const expand = (s) => s ? s.split(',').flatMap((x) => { if (!x.includes('~')) return [x]; const [a, b] = x.split('~').map(Number); const st = a < b ? 1 : -1; const o = []; for (let n = a; n !== b + st; n += st) o.push(String(n)); return o; }) : [];
const TYPE = { '-': 'HALLWAY', '.': 'EMPTY_AREA', t: 'TABLE', b: 'LUGGAGE_RACK', z: 'WC', x: 'STAIRS', p: 'EXIT_HALL', k: 'TECH_ROOM', v: 'BIKE', n: 'NURSERY', '?': 'WC', o: 'SEAT' };
const SEAT = /[WCFARDUwcfardu]/;

// Métadonnées : nom, famille, classes par salle/places (voitures mixtes), sources.
const META = [
  { id: 'ouigo-duplex-644', name: 'OUIGO Duplex (644 places)', family: 'TGV Duplex', operator: 'OUIGO', note: 'Rame Duplex/Dasye réaménagée OUIGO, classe unique, voiture 4 (ex-bar) avec places en salle haute.', bar: false },
  { id: 'duplex-181', name: 'TGV Duplex (Dasye / Euroduplex)', family: 'TGV Duplex', operator: 'TGV INOUI', note: '181 places en 1re (voitures 1 à 3), voiture 4 = bar.', bar: true },
  { id: 'duplex-oceane-like', name: 'TGV Duplex rénové « Océane »', family: 'TGV Duplex', operator: 'TGV INOUI', note: 'Même aménagement que l\'Océane (556 places). Salle basse de la voiture 3 en 2de.', bar: true, mixed: { 3: { B: '2' } } },
  { id: 'reseau', name: 'TGV Réseau', family: 'TGV un niveau', operator: 'TGV INOUI', note: '8 voitures, 1re en voitures 1 à 3, voiture 4 = bar.', bar: true },
  { id: 'reseau-est', name: 'TGV Réseau / POS (aménagement Est)', family: 'TGV un niveau', operator: 'TGV INOUI', note: 'Voiture 1 mixte : 32 places de 1re et 12 places de 2de (140 à 151).', bar: true, mixedSeats: { 1: { '2': [140, 151] } } },
  { id: 'ouigo-duplex-653', name: 'OUIGO Duplex (653 places)', family: 'TGV Duplex', operator: 'OUIGO', note: 'Nouvel aménagement OUIGO, classe unique.', bar: false },
  { id: 'oceane', name: 'TGV Euroduplex Océane (2N2)', family: 'TGV Duplex', operator: 'TGV INOUI', note: '556 places : 158 en 1re, 398 en 2de. Salle basse de la voiture 3 en 2de.', bar: true, mixed: { 3: { B: '2' } } },
  { id: 'atlantique', name: 'TGV Atlantique', family: 'TGV un niveau', operator: 'TGV INOUI', note: '10 voitures. Voiture 1 mixte : 32 places de 1re et 12 places de 2de (140 à 151).', bar: true, mixedSeats: { 1: { '2': [140, 151] } } },
  { id: 'ouigo-classique', name: 'OUIGO Train Classique (Corail)', family: 'Voitures Corail', operator: 'OUIGO', note: 'Voitures Corail de 80 places, composition variable (6 à 9 voitures).', bar: false },
];

function decodeDeck(mi, n, s) {
  const t = s[0], [grid, nums] = s.slice(2).split('#');
  const rows = grid.split('|'); const W = wc.get(mi + '/' + n + '/' + t) || new Set();
  const R = rows.length, C = rows[0].length;
  const ch = rows.map((row, r) => [...row].map((x, c) => (W.has(r + '.' + c) ? 'z' : x)));
  const list = expand(nums);
  // sièges : ordre colonne puis rang
  const seats = [];
  for (let c = 0; c < C; c++) for (let r = 0; r < R; r++) if (SEAT.test(ch[r][c])) seats.push([r, c]);
  const numAt = new Map(seats.map(([r, c], i) => [r + '.' + c, list[i]]));
  const cells = [];
  const used = rows.map(() => Array(C).fill(false));
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    if (used[r][c]) continue;
    const x = ch[r][c];
    if (x === ' ') continue;
    if (SEAT.test(x)) {
      const up = x === x.toUpperCase(); const L = x.toUpperCase();
      const pos = 'WFD'.includes(L) ? 'W' : 'CAU'.includes(L) ? 'A' : '';
      const st = L === 'F' || L === 'A' ? 'S' : L === 'R' ? 'W' : 'R';
      cells.push([r, c, 1, 1, 'SEAT', up ? 'E' : 'W', numAt.get(r + '.' + c), 0, pos, st, 'DU'.includes(L) ? 'DUO' : ''].join(','));
      used[r][c] = true; continue;
    }
    // case technique : bloc rectangulaire maximal du même caractère
    let cs = 1; while (c + cs < C && !used[r][c + cs] && ch[r][c + cs] === x) cs++;
    let rs = 1; while (r + rs < R && ch[r + rs].slice(c, c + cs).every((y, j) => y === x && !used[r + rs][c + j])) rs++;
    if (x === '-') { rs = 1; }
    for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) used[r + i][c + j] = true;
    cells.push([r, c, rs, cs, TYPE[x] || 'TECH_ROOM', 'E', '', 0, '', '', ''].join(','));
  }
  return { t, R, C, cells: cells.join(';'), seats: list.length };
}

const out = raw.map((m, mi) => {
  const meta = META[mi];
  const coaches = m.coaches.map(([n, cls, decks]) => {
    const co = { n, cls: cls || '2', decks: decks.map((d) => decodeDeck(mi, n, d)) };
    if (meta.mixed && meta.mixed[n]) co.deckCls = meta.mixed[n];
    if (meta.mixedSeats && meta.mixedSeats[n]) co.seatCls = meta.mixedSeats[n];
    if (!co.decks.length) co.bar = true;
    return co;
  });
  let first = 0, second = 0;
  for (const co of coaches) for (const d of co.decks) {
    const deckCls = (co.deckCls && co.deckCls[d.t]) || co.cls;
    for (const s of d.cells.split(';')) { const p = s.split(','); if (p[4] !== 'SEAT' || !p[6]) continue;
      let k = deckCls; if (co.seatCls) for (const [cl, [a, b]] of Object.entries(co.seatCls)) if (+p[6] >= a && +p[6] <= b) k = cl;
      if (k === '1') first++; else second++; }
  }
  for (const co of coaches) for (const d of co.decks) delete d.seats;
  return Object.assign({}, meta, { sig: m.sig.replace(/¹/g, ''), seen: m.ex, first, second, total: first + second, coaches });
});
const js = '/* Places libres – plans types par matériel (généré par scripts/build-materials.mjs, ne pas éditer).\n   Relevés sur SNCF Connect en décembre 2026, numérotation à 3 chiffres. */\n(function (G) {\n  G.PL_MATERIALS = ' + JSON.stringify(out) + ';\n})(typeof globalThis !== \'undefined\' ? globalThis : window);\n';
writeFileSync(new URL('../places/materials.js', import.meta.url), js);
for (const m of out) console.log(m.id.padEnd(20), String(m.total).padStart(4), '=', m.first, '+', m.second, ' ', m.name);
