// Construit l'extension Firefox « Places libres » : places-ext/ → places/places-libres.xpi
// (render.js est partagé avec l'appli : copié depuis places/).
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const ext = new URL('../places-ext/', import.meta.url).pathname;
copyFileSync(new URL('../places/render.js', import.meta.url), ext + 'render.js');
copyFileSync(new URL('../places/materials.js', import.meta.url), ext + 'materials.js');
for (const f of ['three.bundle.js', 'view3d.js']) copyFileSync(new URL('../places/' + f, import.meta.url), ext + f);
// polices Barlow intégrées (data URI) : la page SNCF Connect ne peut pas charger les fichiers de l'extension
const font = (file, fam, w) => '@font-face{font-family:"' + fam + '";src:url(data:font/woff2;base64,' + readFileSync(new URL('../places/fonts/' + file, import.meta.url)).toString('base64') + ') format("woff2");font-weight:' + w + ';font-display:swap}';
const css = [font('barlow-500.woff2', 'PL Barlow', 500), font('barlow-600.woff2', 'PL Barlow', 600), font('barlow-700.woff2', 'PL Barlow', 700), font('barlowc-700.woff2', 'PL Barlow Condensed', 700), font('barlowc-800.woff2', 'PL Barlow Condensed', 800)].join('');
writeFileSync(ext + 'fonts.js', '/* Polices Barlow (SIL Open Font License) */\nwindow.PL_FONTS_CSS = ' + JSON.stringify(css) + ';\n');
const m = JSON.parse(readFileSync(ext + 'manifest.json'));
const out = new URL('../places/places-libres.xpi', import.meta.url).pathname;
try { execFileSync('rm', ['-f', out]); } catch { /* */ }
execFileSync('zip', ['-X', '-q', '-r', out, 'manifest.json', 'fonts.js', 'materials.js', 'three.bundle.js', 'view3d.js', 'render.js', 'inject.js', 'fast.js', 'panel.js', 'background.js', 'bridge.js', 'pwa-bridge.js', 'icon-48.png', 'icon-96.png'], { cwd: ext });
writeFileSync(new URL('../places/version.json', import.meta.url), JSON.stringify({ version: m.version }) + '\n');
console.log('places-libres.xpi', m.version);
