// Tests du moteur d'affichage « Places libres » sur des plans réels capturés.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
await import('../places/render.js'); // script classique : s'attache à globalThis.PLR
const PLR = globalThis.PLR;
const fx = JSON.parse(readFileSync(new URL('./fixtures/sample-layouts.json', import.meta.url)));

test('analyse des places TGV 1re : carré, isolé face à face, duo', () => {
  const scan = { cls: '1', mode: 'map', layout: fx.tgv, free: [] };
  const i229 = PLR.seatInfo(scan, '2', '229');
  assert.equal(i229.group, 'carré'); assert.equal(i229.side, 'Fenêtre'); assert.equal(i229.deck, 'Salle basse');
  assert.equal(PLR.seatInfo(scan, '2', '227').group, 'isolé (face à face)');
  assert.equal(PLR.seatInfo(scan, '2', '221').group, 'isolé');
  assert.equal(PLR.seatInfo(scan, '1', '159').side, 'Couloir');
  assert.equal(PLR.seatInfo(scan, '2', '219').group, 'duo');
});

test('sens de la marche selon la direction', () => {
  const scan = { cls: '2', mode: 'map', layout: fx.ouigo, free: [], forward: 'W' };
  assert.equal(PLR.seatInfo(scan, '2', '74').sens, 'Sens de la marche');
  assert.equal(PLR.seatInfo(scan, '2', '14').sens, 'Dos à la marche');
  assert.equal(PLR.seatInfo(scan, '2', '30').group, 'carré');
  scan.forwardManual = 'E'; scan._idx = null;
  assert.equal(PLR.seatInfo(scan, '2', '14').sens, 'Sens de la marche');
});

test('description SNCF utilisée quand le plan manque', () => {
  const scan = { cls: '2', mode: 'probe', layout: null, free: [{ coach: '15', num: '534', desc: 'Couloir, Club quatre, Salle basse' }] };
  const l = PLR.freeList(scan);
  assert.equal(l[0].side, 'Couloir'); assert.equal(l[0].group, 'carré'); assert.equal(l[0].deck, 'Salle basse');
  assert.match(PLR.summary(scan), /1 place libre confirmée/);
});

test('places libres réelles du plan capturé', () => {
  let n = 0;
  for (const co of fx.tgv.coaches) for (const d of co.decks) n += PLR.parseCells(d.cells).filter((c) => c.type === 'SEAT' && c.av).length;
  assert.equal(n, 8); // 8 places libres en 1re le 23/12 (= « 8 places à ce prix »)
});

test('catalogue des rames : capacités publiées et reconnaissance', async () => {
  await import('../places/materials.js');
  const M = globalThis.PL_MATERIALS;
  const by = Object.fromEntries(M.map((m) => [m.id, m]));
  assert.equal(by['ouigo-duplex-644'].total, 644);            // seat61 : 644 places
  assert.equal(by['ouigo-duplex-653'].total, 653);            // ouigo.com : 644 à 653 places
  assert.deepEqual([by['duplex-oceane-like'].first, by['duplex-oceane-like'].second], [158, 398]); // Océane : 158 + 398
  assert.equal(by['duplex-181'].first, 181);                  // Euroduplex : 181 en 1re
  assert.equal(by.atlantique.first, 104);                     // Atlantique rénové : 104 en 1re
  assert.equal(by['reseau-est'].first, 110);                  // TGV Est : 110 en 1re
  for (const m of M) assert.equal(PLR.identify({ coaches: m.coaches })?.m.id, m.id, m.id);
  // double rame 11-18 reconnue aussi
  const dbl = { coaches: by.oceane.coaches.concat(by.oceane.coaches.map((c) => Object.assign({}, c, { n: String(+c.n + 10) }))) };
  assert.equal(PLR.identify(dbl).m.id, 'oceane');
});

test('plan type de secours quand SNCF ne fournit pas de plan', () => {
  const scan = { cls: '2', mode: 'probe', layout: null, train: { label: 'TGV INOUI' }, free: [{ coach: '3', num: '301', desc: 'Fenêtre, Duo côte à côte, Salle basse' }, { coach: '8', num: '887', desc: 'Salle haute' }] };
  const l = PLR.freeList(scan);
  assert.equal(l[0].cls, '2');          // voiture 3 salle basse = 2de sur Océane
  assert.equal(l[0].deck, 'Salle basse');
  assert.match(PLR.guessMaterial(scan).id, /oceane/);
});

test('couloir en zigzag (Intercités) : carré reconnu sur le couloir local', () => {
  // Colonnes 0-5 : couloir rangée 1. Colonnes 8-12 : couloir rangée 2 (comme la voiture 4 de l'Intercités 5971).
  const c = [];
  for (let k = 0; k < 6; k++) c.push('1,' + k + ',1,1,HALLWAY,E,,,,,');
  c.push('0,2,1,1,SEAT,E,12,1,W,R,', '2,2,1,1,SEAT,E,15,1,A,R,', '3,2,1,1,SEAT,E,16,1,W,R,', '2,3,1,1,TABLE,E,,,,,', '3,3,1,1,TABLE,E,,,,,', '2,4,1,1,SEAT,W,17,1,A,R,', '3,4,1,1,SEAT,W,18,1,W,R,');
  for (let k = 8; k < 13; k++) c.push('2,' + k + ',1,1,HALLWAY,E,,,,,');
  c.push('0,9,1,1,SEAT,E,42,1,W,R,', '1,9,1,1,SEAT,E,41,1,A,R,', '0,10,1,1,TABLE,E,,,,,', '1,10,1,1,TABLE,E,,,,,', '0,11,1,1,SEAT,W,44,1,W,R,', '1,11,1,1,SEAT,W,43,1,A,R,', '3,9,1,1,SEAT,E,46,1,W,R,');
  const seats = PLR.analyzeDeck({ t: 'B', R: 4, C: 13, cells: c.join(';') });
  const g = Object.fromEntries(seats.map((s) => [s.num, s.group]));
  assert.equal(g['41'], 'carré'); assert.equal(g['42'], 'carré'); assert.equal(g['43'], 'carré'); assert.equal(g['44'], 'carré');
  assert.equal(g['15'], 'carré'); assert.equal(g['18'], 'carré');
  assert.match(g['46'], /isolé/); assert.match(g['12'], /isolé/);
});

test('Duplex : place couloir en carré même sans tablette devant elle', () => {
  // Tablette seulement côté fenêtre (rangées 0 et 4) ; places couloir face à face à deux cases.
  const c = ['2,6,1,1,HALLWAY,E,,,,,', '2,7,1,1,HALLWAY,E,,,,,', '2,8,1,1,HALLWAY,E,,,,,', '2,9,1,1,HALLWAY,E,,,,,'];
  c.push('3,7,1,1,SEAT,E,742,0,A,R,', '4,7,1,1,SEAT,E,743,0,W,S,', '3,8,1,1,EMPTY,E,,,,,', '4,8,1,1,TABLE,E,,,,,', '3,9,1,1,SEAT,W,746,0,A,R,', '4,9,1,1,SEAT,W,747,0,W,S,');
  c.push('0,7,1,1,SEAT,E,740,0,W,R,', '1,7,1,1,SEAT,E,741,0,A,R,', '0,8,1,1,SEAT,E,744,0,W,R,', '1,8,1,1,SEAT,E,745,0,A,R,');
  const seats = PLR.analyzeDeck({ t: 'T', R: 5, C: 12, cells: c.join(';') });
  const g = Object.fromEntries(seats.map((s) => [s.num, s.group]));
  for (const n of ['742', '743', '746', '747']) assert.equal(g[n], 'carré', n);
  // dos à dos (même sens) : reste un duo
  assert.equal(g['740'], 'duo'); assert.equal(g['744'], 'duo');
});

test('fenêtre / couloir corrigés par la géométrie quand le plan SNCF les inverse', () => {
  const c = ['2,1,1,1,HALLWAY,E,,,,,', '2,2,1,1,HALLWAY,E,,,,,', '2,3,1,1,HALLWAY,E,,,,,'];
  // relevé réel TGV 6917 voiture 3 : rangée 3 marquée W, rangée 4 (bord) marquée A
  c.push('3,2,1,1,SEAT,E,337,0,W,R,', '4,2,1,1,SEAT,E,336,0,A,S,', '0,2,1,1,SEAT,E,339,0,W,R,', '1,2,1,1,SEAT,E,338,0,A,R,');
  const seats = PLR.analyzeDeck({ t: 'B', R: 5, C: 5, cells: c.join(';') });
  const p = Object.fromEntries(seats.map((s) => [s.num, s.pos]));
  assert.equal(p['337'], 'A'); assert.equal(p['336'], 'W'); assert.equal(p['339'], 'W'); assert.equal(p['338'], 'A');
});

test('filtres : carré entièrement libre et 2 places côte à côte', () => {
  const c = ['2,0,1,1,HALLWAY,E,,,,,', '2,1,1,1,HALLWAY,E,,,,,', '2,2,1,1,HALLWAY,E,,,,,', '2,3,1,1,HALLWAY,E,,,,,'];
  // carré 11/12 face à 13/14 (table), duo 21/22 côté opposé
  c.push('0,0,1,1,SEAT,E,11,1,W,R,', '1,0,1,1,SEAT,E,12,1,A,R,', '0,1,1,1,TABLE,E,,,,,', '1,1,1,1,TABLE,E,,,,,', '0,2,1,1,SEAT,W,13,1,W,R,', '1,2,1,1,SEAT,W,14,1,A,R,');
  c.push('3,0,1,1,SEAT,E,21,1,A,R,', '4,0,1,1,SEAT,E,22,1,W,R,');
  const seats = PLR.analyzeDeck({ t: 'B', R: 5, C: 4, cells: c.join(';') });
  const g = Object.fromEntries(seats.map((s) => [s.num, s]));
  assert.deepEqual([...g['11'].bayNums].sort(), ['11', '12', '13', '14']);
  assert.deepEqual([...g['21'].pairNums].sort(), ['21', '22']);
  assert.equal(g['21'].bayNums, null);
});
