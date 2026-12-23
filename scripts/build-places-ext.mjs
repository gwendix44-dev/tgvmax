// Construit l'extension Firefox « Places libres » : places-ext/ → places/places-libres.xpi
// (render.js est partagé avec l'appli : copié depuis places/).
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const ext = new URL('../places-ext/', import.meta.url).pathname;
copyFileSync(new URL('../places/render.js', import.meta.url), ext + 'render.js');
copyFileSync(new URL('../places/materials.js', import.meta.url), ext + 'materials.js');
for (const f of ['three.bundle.js', 'view3d.js']) copyFileSync(new URL('../places/' + f, import.meta.url), ext + f);
const m = JSON.parse(readFileSync(ext + 'manifest.json'));
const out = new URL('../places/places-libres.xpi', import.meta.url).pathname;
try { execFileSync('rm', ['-f', out]); } catch { /* */ }
execFileSync('zip', ['-X', '-q', '-r', out, 'manifest.json', 'materials.js', 'three.bundle.js', 'view3d.js', 'render.js', 'inject.js', 'bridge.js', 'pwa-bridge.js', 'icon-48.png', 'icon-96.png'], { cwd: ext });
writeFileSync(new URL('../places/version.json', import.meta.url), JSON.stringify({ version: m.version }) + '\n');
console.log('places-libres.xpi', m.version);
