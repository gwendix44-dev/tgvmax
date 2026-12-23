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
