// Décode les plans relevés sur SNCF Connect et vérifie les nombres de places.
import { readFileSync } from 'node:fs';
const raw = JSON.parse(readFileSync(new URL('../tests/fixtures/sncf-materials-raw.json', import.meta.url)));
const wc = new Map(readFileSync(new URL('../tests/fixtures/sncf-materials-wc.txt', import.meta.url), 'utf8').trim().split('\n').map((l) => { const [k, v] = l.split(':'); return [k, new Set(v.split(' '))]; }));
const SEAT = /[WCFARDUwcfardu]/;
const expand = (s) => s ? s.split(',').flatMap((x) => { if (!x.includes('~')) return [x]; const [a, b] = x.split('~').map(Number); const st = a < b ? 1 : -1; const o = []; for (let n = a; n !== b + st; n += st) o.push(String(n)); return o; }) : [];
let bad = 0;
raw.forEach((m, mi) => {
  const counts = [];
  for (const [n, cls, decks] of m.coaches) {
    const ds = decks.map((d) => {
      const t = d[0], [grid, nums] = d.slice(2).split('#');
      const rows = grid.split('|'); const W = wc.get(mi + '/' + n + '/' + t) || new Set();
      let seats = 0; rows.forEach((row, r) => [...row].forEach((ch, c) => { if (SEAT.test(ch) && !W.has(r + '.' + c)) seats++; }));
      const list = expand(nums);
      const widths = new Set(rows.map((x) => x.length));
      if (seats !== list.length || widths.size > 1) { bad++; console.log('ÉCART', mi, n, t, 'sièges grille', seats, 'numéros', list.length, 'largeurs', [...widths]); }
      return t + list.length;
    });
    counts.push(n + '[' + ds.join('/') + ']');
  }
  const sig = m.sig.replace(/¹/g, '');
  const got = counts.join(' ');
  console.log(got === sig ? 'OK ' : 'DIFF', got, got === sig ? '' : ' attendu ' + sig);
});
console.log(bad ? bad + ' écart(s)' : 'tout est cohérent');
