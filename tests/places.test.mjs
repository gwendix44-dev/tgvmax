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
