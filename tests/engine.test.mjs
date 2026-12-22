import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Network, destinations, journeys, roundTrips, evalAlert, search, searchT, DAY } from '../js/engine.js';
import { answer } from '../js/chat.js';
import { encryptJSON, decryptJSON } from '../js/crypto.js';
import { COORDS, parisTransfer } from '../js/stations.js';

// Jeu de données figé (format v1) pour des tests reproductibles ; les tests « possibles » utilisent le vrai snapshot v2.
const net = new Network(JSON.parse(readFileSync(new URL('./fixture-max-v1.json', import.meta.url), 'utf8')));
const net2 = new Network(JSON.parse(readFileSync(new URL('../data/max.json', import.meta.url), 'utf8')));
const di = net.dates.indexOf('2026-12-04') >= 0 ? net.dates.indexOf('2026-12-04') : 8;

test('toutes les gares du jeu de données ont des coordonnées', () => {
  const missing = net.stations.filter((s) => !COORDS[s]);
  assert.deepEqual(missing, []);
});

test('chaque tronçon d’un trajet a une place MAX et chaque correspondance respecte le minimum', () => {
  const ds = destinations(net, { from: 'NANTES', di, cfg: { minConn: 60, maxChanges: 2 } });
  assert.ok(ds.length > 10);
  for (const d of ds) for (const j of d.journeys) {
    j.legs.forEach((l, i) => {
      assert.ok(net.hasRow(l.di, l.ti, l.o, l.d), 'tronçon sans place MAX');
      const p = j.legs[i - 1];
      if (p && !(p.ti === l.ti && p.di === l.di)) assert.ok(l.s - p.e >= 60, `correspondance trop courte (${l.s - p.e} min)`);
      if (p) assert.ok(p.d === l.o || net.cl[p.d] === net.cl[l.o], 'changement de gare hors pôle');
    });
    assert.ok(j.changes <= 2);
  }
});

test('changement de gare à Paris : temps de transfert allongé automatiquement', () => {
  assert.ok(parisTransfer('MP', 'GL') >= 40);
  const js = search(net, { origins: [net.id('NANTES')], di, maxChanges: 2, minConn: 30, depFrom: 240, depTo: 1439 });
  for (const j of js) j.legs.forEach((l, i) => {
    const p = j.legs[i - 1];
    if (p && p.ptD && l.ptO && p.ptD !== l.ptO) assert.ok(l.s - p.e >= parisTransfer(p.ptD, l.ptO) + 30);
  });
});

test('allers-retours dans la journée : 4 tronçons possibles, temps sur place respecté, retour le même jour', () => {
  const plans = roundTrips(net, { from: 'NANTES', di, cfg: { minStay: 180 }, maxChanges: 1 });
  assert.ok(plans.length > 0);
  for (const p of plans) for (const it of p.items) {
    assert.ok(it.stay >= 180);
    assert.ok(it.back.e < (di + 1) * DAY);
  }
});

test('trains de nuit pris en compte et enchaînés avec un train de jour', () => {
  let found = null;
  for (let d = 0; d < net.dates.length && !found; d++) {
    const ds = destinations(net, { from: 'NANTES', di: d, cfg: { maxChanges: 2 } });
    for (const x of ds) for (const j of x.journeys) if (j.night && j.legs.some((l) => !l.night)) { found = j; break; }
  }
  assert.ok(found, 'aucun voyage jour + nuit trouvé');
});

test('heure de départ minimum par défaut : 4 h', () => {
  const ds = destinations(net, { from: 'NANTES', di, cfg: {} });
  for (const d of ds) for (const j of d.journeys) assert.ok(j.legs.every((l) => l.dep >= 240));
});

test('alerte : seul le créneau exact déclenche, les alternatives sont marquées', () => {
  const a = { mode: 'weekday', weekday: -1, from: 'NANTES', to: 'PARIS (intramuros)', alts: false, timeMode: 'depart', from1: 480, from2: 600, maxChanges: 1 };
  const r = evalAlert(net, a, {});
  for (const m of r) {
    const clock = m.journey.s % DAY;
    assert.equal(m.exact, clock >= 480 && clock <= 600);
  }
});

test('alerte en mode « arrivée visée »', () => {
  const a = { mode: 'weekday', weekday: -1, from: 'NANTES', to: 'PARIS (intramuros)', alts: false, timeMode: 'arrive', to1: 600, to2: 780, maxChanges: 1 };
  for (const m of evalAlert(net, a, {})) {
    const clock = m.journey.e % DAY;
    assert.equal(m.exact, clock >= 600 && clock <= 780);
  }
});

test('chat : ne renvoie que de vrais trajets et le dit quand il n’y en a pas', () => {
  const ctx = { today: '2026-11-24' };
  const r = answer(net, 'Donne-moi trois destinations pour le 4 décembre, accessibles en 100 % TGV MAX, aller-retour dans la journée.', {}, ctx);
  assert.ok(r.cards.length > 0 && r.cards.length <= 3);
  for (const c of r.cards) { assert.ok(c.plan.stay >= 120); assert.ok(c.plan.out.legs.every((l) => net.hasRow(l.di, l.ti, l.o, l.d))); }
  const far = answer(net, 'trois destinations pour le 10 mars', {}, ctx);
  assert.equal(far.cards.length, 0);
  assert.match(far.text, /pas encore ouvert/);
});

test('chiffrement des alertes (aller-retour)', async () => {
  const p = await encryptJSON({ a: 1, b: 'é' }, 'secret');
  assert.deepEqual(await decryptJSON(p, 'secret'), { a: 1, b: 'é' });
  await assert.rejects(decryptJSON(p, 'autre'));
});

test('Le Havre / Rouen via Massy TGV → Massy Palaiseau, pas de détour Pont du Gard, prochaines dates', async () => {
  const { journeys, nextDates, cfgOf } = await import('../js/engine.js');
  const cfg = cfgOf({});
  const di = net.dayIndex('2026-11-26');
  const lh = journeys(net, { cfg, from: 'NANTES', to: 'LE HAVRE', di, depFrom: 240, depTo: 1439, nearby: 0, maxChanges: 2 });
  assert.ok(lh.some((j) => j.legs.some((l) => net.name(l.d) === 'MASSY TGV') && j.legs.some((l) => net.name(l.o) === 'MASSY PALAISEAU')));
  const nm = journeys(net, { cfg, from: 'NANTES', to: 'NIMES CENTRE', di, depFrom: 240, depTo: 1439, nearby: 0, maxChanges: 2 });
  for (const j of nm) assert.ok(!j.legs.slice(0, -1).some((l) => /NIMES/.test(net.name(l.o))), 'pas de détour par Nîmes');
  assert.ok(nextDates(net, { cfg, from: 'LILLE (intramuros)', to: 'BORDEAUX ST JEAN', di: 0, depFrom: 240, depTo: 1439 }).length > 0);
});

test('gares de secours au départ : uniquement des TER directs ≤ durée max ; pôle Île-de-France regroupé', async () => {
  const { resolveStations } = await import('../js/engine.js');
  const names = (n, o) => resolveStations(net, n, { role: 'origin', maxTer: 90, ...o }).map((r) => r.name);
  assert.ok(!names('ANGERS SAINT LAUD').includes('RENNES') && !names('ANGERS SAINT LAUD').includes('POITIERS'));
  assert.ok(names('NANTES').includes('ANGERS SAINT LAUD'));
  assert.ok(!names('NANTES', { maxTer: 30 }).includes('ANGERS SAINT LAUD'));
  const paris = resolveStations(net, 'PARIS (intramuros)', { role: 'dest' }).map((r) => r.name);
  for (const s of ['MASSY TGV', 'MASSY PALAISEAU', 'MARNE LA VALLEE CHESSY', 'AEROPORT ROISSY CDG 2 TGV']) assert.ok(paris.includes(s), s);
});

test('A/R « nuit + journée » : départ la veille, arrivée le lendemain matin, retour en train de nuit J+1, arrivée J+2 avant 14h30', () => {
  const di = net.dayIndex(net.dates[4]);
  const r = roundTrips(net, { cfg: {}, from: 'PARIS (intramuros)', di, nights: 1, nightOut: true, depFrom: 720, depTo: 1439, backFrom: 960, minStay: 360, maxChanges: 1 });
  for (const p of r) for (const it of p.items) {
    assert.ok(it.out.e >= (di + 1) * DAY && it.out.e <= (di + 1) * DAY + 13 * 60, 'arrivée le lendemain matin');
    assert.ok(it.back.s >= (di + 1) * DAY + 960, 'retour le soir de la journée sur place'); assert.ok(it.back.e >= (di + 2) * DAY && it.back.e <= (di + 2) * DAY + 870, 'arrivée J+2 avant 14h30');
  }
});
test('A/R vers une destination précise', () => {
  const r = roundTrips(net, { cfg: {}, from: 'NANTES', to: 'PARIS (intramuros)', di: net.dayIndex(net.dates[4]), nights: 0, minStay: 240, maxChanges: 1 });
  assert.ok(r.length >= 1);
});

test('départ Paris : une gare précise ne montre que ses trains', () => {
  const di = net.dayIndex(net.dates[5]);
  const all = destinations(net, { cfg: {}, from: 'PARIS (intramuros)', di, depFrom: 240, depTo: 1439, maxChanges: 0 });
  const gn = destinations(net, { cfg: { useAlts: false }, from: 'PARIS (intramuros)', pt: 'GN', di, depFrom: 240, depTo: 1439, maxChanges: 0 });
  assert.ok(gn.length > 0 && gn.length < all.length);
  for (const d of gn) for (const j of d.journeys) assert.equal(j.legs[0].ptO, 'GN');
});

test('v2 : trains « possibles » = circulent sans place MAX vue ce matin ; les trajets sûrs restent identiques', () => {
  assert.ok(net2.possible);
  const di2 = net2.dayIndex('2027-01-08');
  const base = { from: 'NANTES', to: 'PARIS (intramuros)', di: di2, nearby: 0, maxChanges: 0, cfg: { useAlts: false } };
  const sure = journeys(net2, base), all = journeys(net2, { ...base, poss: true });
  assert.ok(all.length > sure.length + 5, 'il doit y avoir beaucoup de trains possibles en plus');
  assert.ok(sure.every((j) => j.sure));
  const keys = new Set(all.filter((j) => j.sure).map((j) => j.legs.map((l) => l.no).join()));
  for (const j of sure) assert.ok(keys.has(j.legs.map((l) => l.no).join()), 'un trajet sûr ne disparaît pas quand on ajoute les possibles');
  // trains cités par le Planner SNCF (22/12 à 18h) pour le 08/01 : 8860 (05h08), 8888 (20h09), 8826 (21h00)
  const nos = new Set(all.flatMap((j) => j.legs.map((l) => l.no)));
  for (const n of ['8860', '8888', '8826']) assert.ok(nos.has(n), `train ${n} attendu parmi les possibles`);
  assert.ok(all.filter((j) => !j.sure).every((j) => j.legs.some((l) => !l.sure)));
});
test('v2 : jamais de car ni d’Intercités sans réservation parmi les possibles', () => {
  for (const a of net2.fromAll) for (const l of a) assert.ok(!['AUTOCAR SNCF', 'IC SRO'].includes(l.ax) || l.sure);
});
test('v2 : destinations avec possibles — les destinations sûres passent d’abord', () => {
  const di2 = net2.dayIndex('2027-01-08');
  const ds = destinations(net2, { from: 'NANTES', di: di2, poss: true, cfg: {} });
  assert.ok(ds.length > 20);
  const i = ds.findIndex((d) => d.onlyPoss);
  assert.ok(i < 0 || ds.slice(i).every((d) => d.onlyPoss), 'sûres d’abord');
  assert.ok(destinations(net2, { from: 'NANTES', di: di2, cfg: {} }).every((d) => !d.onlyPoss));
});

test('v2 : toutes les liaisons — chaque train direct du jeu de données est retrouvé (Paris → Dunkerque, Bordeaux → Biarritz…)', () => {
  const di2 = net2.dayIndex('2027-01-05');
  let expected = 0, found = 0;
  for (let o = 0; o < net2.stations.length; o++) {
    const legs = net2.fromAll[o].filter((l) => l.di === di2 && (l.s % DAY) >= 240 && net2.cl[l.d] !== net2.cl[o]);
    if (!legs.length) continue;
    const ds = destinations(net2, { from: net2.stations[o], di: di2, poss: true, cfg: { useAlts: false }, depFrom: 240, depTo: 1439, maxChanges: 0 });
    const have = new Set(ds.flatMap((d) => d.journeys.map((j) => `${j.legs[0].o}>${j.legs[0].d}@${j.legs[0].s}`)));
    for (const l of legs) { expected++; if (have.has(`${l.o}>${l.d}@${l.s}`)) found++; }
  }
  assert.ok(expected > 1000);
  assert.equal(found, expected);
  assert.ok(net2.id('DUNKERQUE') !== undefined && net2.fromAll[net2.id('PARIS (intramuros)')].some((l) => l.d === net2.id('DUNKERQUE')), 'Paris → Dunkerque présent');
});
test('v2 : tous les trajets (0 à 2 correspondances) sont cohérents — gares liées, aucune boucle, pas de tronçon dans la même ville', () => {
  for (const day of [5, 13]) for (const from of ['NANTES', 'LILLE (intramuros)', 'PARIS (intramuros)', 'BORDEAUX ST JEAN', 'MARSEILLE ST CHARLES']) {
    const ds = destinations(net2, { from, di: day, poss: true, cfg: { useAlts: false }, maxChanges: 2 });
    for (const d of ds) for (const j of d.journeys) {
      const L = j.legs; const cities = L.map((l) => net2.cl[l.o]); cities.push(net2.cl[L.at(-1).d]);
      assert.equal(new Set(cities).size, cities.length, 'boucle');
      L.forEach((l, i) => { const p = L[i - 1]; assert.ok(net2.hasRow(l.di, l.ti, l.o, l.d, true)); if (p) assert.ok(p.d === l.o || net2.cl[p.d] === net2.cl[l.o], 'changement de gare hors pôle'); });
    }
  }
});

test('OUIGO : la liaison est signalée quand un OUIGO circule aussi (Nantes → Paris)', () => {
  const l = net2.fromAll[net2.id('NANTES')].find((x) => x.d === net2.id('PARIS (intramuros)'));
  assert.equal(l.og & 1, 1);
  assert.ok(!net2.fromAll[net2.id('PARIS (intramuros)')].find((x) => x.d === net2.id('DUNKERQUE')).og);
});
