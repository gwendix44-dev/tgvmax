// Télécharge le jeu de données SNCF « tgvmax » et le compacte en data/max.json.
// Usage : node scripts/build-data.mjs [--input export.json] [--out data/max.json]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const API = 'https://data.sncf.com/api/explore/v2.1/catalog/datasets/tgvmax';
// On récupère TOUS les trains (od_happy_card OUI = place MAX vue au moment de la mise à jour, NON = train qui circule sans place MAX à ce moment).
const URL_EXPORT = `${API}/exports/json?select=date,train_no,axe,origine,destination,heure_depart,heure_arrivee,od_happy_card`;

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const input = arg('--input'), ouigoFile = arg('--ouigo');
const out = arg('--out', 'data/max.json');

const hm = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

let raw;
if (input) raw = JSON.parse(readFileSync(input, 'utf8'));
else {
  const res = await fetch(URL_EXPORT, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`Export SNCF : HTTP ${res.status}`);
  raw = await res.json();
}
if (!Array.isArray(raw) || raw.length < 1000) throw new Error(`Jeu de données suspect (${raw?.length} lignes) : abandon`);

// Trains « possibles » (sans place MAX ce matin) : on garde tous les TGV INOUI et Intercités à réservation (SNCF peut y ouvrir des places
// jusqu'au départ, y compris sur une relation sans aucune place ce matin, ex. Paris → Dunkerque). On écarte les cars, les Intercités sans réservation
// et les trains internationaux, sauf relation où une place MAX est apparue au moins un jour (Luxembourg, etc.).
const hasFlag0 = raw.some((r) => r.od_happy_card !== undefined);
if (hasFlag0) {
  const okPair = new Set(raw.filter((r) => r.od_happy_card === 'OUI').map((r) => `${r.origine}>${r.destination}`));
  const NOT_MAX = new Set(['AUTOCAR SNCF', 'IC SRO']);
  raw = raw.filter((r) => r.od_happy_card === 'OUI' || (!NOT_MAX.has(r.axe) && (r.axe !== 'INTERNATIONAL' || okPair.has(`${r.origine}>${r.destination}`))));
}
const dates = [...new Set(raw.map((r) => r.date))].sort();
const dIdx = new Map(dates.map((d, i) => [d, i]));
const stations = [...new Set(raw.flatMap((r) => [r.origine, r.destination]))].sort();
const sIdx = new Map(stations.map((s, i) => [s, i]));
const axes = [...new Set(raw.map((r) => r.axe))].sort();
const aIdx = new Map(axes.map((a, i) => [a, i]));
const trains = []; const tIdx = new Map();
// Un « motif » = un train + une origine/destination + des horaires ; deux masques de dates : il circule / place MAX vue.
const pats = new Map();
const hasFlag = raw.some((r) => r.od_happy_card !== undefined);
if (dates.length > 52) throw new Error('Trop de dates pour les masques');
for (const r of raw) {
  const tk = `${r.train_no}|${r.axe}`;
  let ti = tIdx.get(tk);
  if (ti === undefined) { ti = trains.length; tIdx.set(tk, ti); trains.push([r.train_no, aIdx.get(r.axe)]); }
  const dep = hm(r.heure_depart); let arr = hm(r.heure_arrivee);
  if (arr <= dep) arr += 1440; // arrivée le lendemain (trains de nuit, etc.)
  const k = [ti, sIdx.get(r.origine), sIdx.get(r.destination), dep, arr].join(',');
  let p = pats.get(k); if (!p) { p = { f: k.split(',').map(Number), all: 0, ok: 0 }; pats.set(k, p); }
  const bit = 2 ** dIdx.get(r.date);
  if (Math.floor(p.all / bit) % 2 === 0) p.all += bit;
  const sure = !hasFlag || r.od_happy_card === 'OUI';
  if (sure && Math.floor(p.ok / bit) % 2 === 0) p.ok += bit;
}
const list = [...pats.values()].sort((a, b) => a.f[3] - b.f[3] || a.f[0] - b.f[0]);
const rowsN = list.length;
const pat = list.flatMap((p) => [...p.f, p.all, p.ok]);
// Date de la dernière mise à jour du jeu de données par la SNCF (quotidienne, début de matinée).
let sourceUpdated = null;
try { const m = await (await fetch(API, { headers: { accept: 'application/json' } })).json(); sourceUpdated = m?.metas?.default?.data_processed || m?.metas?.default?.modified || null; } catch {}
// Relations desservies par OUIGO (jeu de données SNCF des tarifs) : l'horaire et les places OUIGO n'existent pas en données ouvertes,
// mais on peut au moins indiquer qu'un OUIGO circule aussi sur la liaison (à vérifier dans le Max Planner).
const OUIGO_ALIAS = { 'AEROPORT CDG2 TGV ROISSY': 'AEROPORT ROISSY CDG 2 TGV', 'ANGERS ST LAUD': 'ANGERS SAINT LAUD', 'BOURG ST MAURICE': 'BOURG SAINT MAURICE', 'LES AUBRAIS': 'LES AUBRAIS ORLEANS',
  'LILLE FLANDRES': 'LILLE (intramuros)', 'LYON PART DIEU': 'LYON (intramuros)', 'LYON PERRACHE': 'LYON (intramuros)', 'LYON-SAINT EXUPERY TGV': 'LYON ST EXUPERY TGV.', 'MONTPELLIER SAINT-ROCH': 'MONTPELLIER SAINT ROCH',
  'MOUTIERS SALINS BRIDES L BAINS': 'MOUTIERS SALINS BRIDES LES BAINS', NIMES: 'NIMES CENTRE', 'VALENCE TGV RHONE-ALPES SUD': 'VALENCE TGV AUVERGNE RHONE ALPES' };
const ouigoName = (n) => (/^PARIS /.test(n) ? 'PARIS (intramuros)' : OUIGO_ALIAS[n] || n);
let ouigo = [];
try {
  const oraw = ouigoFile ? JSON.parse(readFileSync(ouigoFile, 'utf8')) : await (await fetch(`https://data.sncf.com/api/explore/v2.1/catalog/datasets/tarifs-tgv-inoui-ouigo/exports/json?select=transporteur,gare_origine,gare_destination&where=${encodeURIComponent('transporteur like "OUIGO"')}`)).json();
  const seenO = new Set();
  for (const r of oraw) {
    const o = sIdx.get(ouigoName(r.gare_origine)), d = sIdx.get(ouigoName(r.gare_destination)); if (o === undefined || d === undefined || o === d) continue;
    const k = r.transporteur === 'OUIGO' ? 0 : 1, key = `${o},${d},${k}`; if (seenO.has(key)) continue; seenO.add(key); ouigo.push([o, d, k]);
  }
} catch (e) { console.warn('OUIGO : relations indisponibles', e.message); }
const snap = { v: 2, generated: new Date().toISOString(), sourceUpdated, source: 'data.sncf.com/tgvmax', dates, stations, axes, trains, pat, ouigo: ouigo.flat() };
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(snap));
console.log(`OK ${rowsN} motifs (dont places MAX vues ce matin : ${list.filter((p) => p.ok).length}), ${stations.length} gares, ${dates.length} jours (${dates[0]} → ${dates.at(-1)}) → ${out}`);
