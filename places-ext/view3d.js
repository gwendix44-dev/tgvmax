/* Places libres – vue 3D réaliste d'une voiture (maquette vue du dessus, toit enlevé).
   Nécessite three.bundle.js (window.PL3). Sièges, racks, portes et escaliers modélisés d'après des photos d'intérieur
   (Wikimedia Commons) :
   - Océane 2de : tissu gris chiné à rayures rouges, haut du dossier bleu marine à bandes rouges, oreilles noires ;
     Océane 1re : même tissu, appui-tête anthracite, coques latérales blanches liserées de rouge ;
   - Christian Lacroix (Réseau, Atlantique, Duplex) 2de : sièges prune, violine ou orange, coques champagne à hautes
     oreilles ; 1re : chocolat (quelques assises anis), coques gris-beige. Consoles de porte-bagages champagne.
   - OUIGO : assise et dossier bleu nuit, haut du dossier rose, dos de coque gris clair.
   - Duplex : escalier à marches gris foncé et nez de marche clairs, main courante inox ; plateformes au sol
     caoutchouc avec bande jaune devant les portes, barres de maintien jaunes.
   Places libres : halo vert au sol + numéro (le siège garde ses vraies couleurs) ; occupées : silhouette assise.
   API : PL3D.mount(host, opts) → { select(key), getView(), dispose() } */
(function (G) {
  'use strict';
  if (!G.PL3) return;
  const T = G.PL3;

  /* ---------- Aménagements ---------- */
  const PAL = {
    oceane: {
      label: 'Aménagement Océane',
      c2: { colors: ['#6b717a'], weights: [1], stripe: '#b8293c', top: '#2b3c70', topBand: '#c8102e', wings: '#1e2024', shell: 'fabric', trim: null, arm: '#2a2d33', width: 0.47,
        fabric: '#68707c', accentStripe: '#c8102e' },
      c1: { colors: ['#70757d'], weights: [1], stripe: '#c43a55', top: '#2c2f35', topBand: null, wings: '#24262b', shell: 'fabric', trim: '#e4e5e7', trimEdge: '#b62a3c', arm: '#2b2e35', width: 0.5,
        fabric: '#3c3f46' },
      table: '#cfae80', carpet: '#53585f', hall: '#5d636b', wall: '#eeeeec', cornice: null, rack: '#3a3d43', rackShelf: '#7d828a', bracket: '#3a3d43',
      platform: '#474c54', door: '#c6cad0', stair: '#45494f', nose: '#d8d2c2', rail: '#c9ced6', livery: '#5b6069', liveryStripe: '#a6192e',
    },
    lacroix: {
      label: 'Aménagement Christian Lacroix',
      c2: { colors: ['#7b3a5c', '#9a4a86', '#ee5a24'], weights: [2, 2, 1], stripe: null, top: null, wings: 'ears', shell: '#d6cdb9', trim: null, arm: '#4a2638', width: 0.47,
        fabric: '#8b4b6d', alt: '#e2582f', altEvery: 5 },
      c1: { colors: ['#40342e', '#b0bd3c'], weights: [5, 1], stripe: null, top: null, wings: 'ears', shell: '#cfc8ba', trim: '#cfc8ba', arm: '#3c3c42', width: 0.5,
        fabric: '#4c3b32' },
      table: '#b9bdc3', carpet: '#4b4f56', hall: '#575c63', wall: '#e9e5dc', cornice: null, rack: '#c9b98f', rackShelf: '#b9ad88', bracket: '#c9b98f',
      platform: '#4a3f42', door: '#c7c3ba', stair: '#4a4d52', nose: '#d9c9a0', rail: '#cfd3d9', livery: '#5b6069', liveryStripe: '#a6192e',
    },
    ouigo: {
      label: 'Aménagement OUIGO',
      c2: { colors: ['#2f3580'], weights: [1], stripe: null, top: '#e64a7b', topBand: null, wings: null, shell: '#cfd3da', trim: null, arm: '#5b6170', width: 0.45,
        fabric: '#29326c', accentStripe: '#f27a96' },
      c1: null,
      table: '#bcc1c9', carpet: '#4f5560', hall: '#5a606a', wall: '#ececef', cornice: null, rack: '#9aa1ab', rackShelf: '#aab0b9', bracket: '#9aa1ab',
      platform: '#3f444c', door: '#cfd2d8', stair: '#43474e', nose: '#cfd2d8', rail: '#d0d4da', livery: '#2aa3dc', liveryStripe: '#e6007e',
    },
  };
  const PAL_OF = { oceane: 'oceane', 'duplex-oceane-like': 'oceane', reseau: 'lacroix', 'reseau-est': 'lacroix', atlantique: 'lacroix', 'duplex-181': 'lacroix', 'ouigo-duplex-644': 'ouigo', 'ouigo-duplex-653': 'ouigo', 'ouigo-classique': 'ouigo' };

  const U = 0.58, V = 0.86;        // largeur d'une rangée, pas des sièges (mètres)

  /* ---------- Textures procédurales (tissus, moquette) ---------- */
  const texCache = new Map();
  function fabricTex(base, stripe, stripes) {
    const k = base + stripe + stripes;
    if (texCache.has(k)) return texCache.get(k);
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = base; g.fillRect(0, 0, 128, 128);
    // chiné
    for (let i = 0; i < 2200; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.09)'; g.fillRect(Math.random() * 128, Math.random() * 128, 1.5, 1.5); }
    if (stripes) { g.fillStyle = stripe; for (let y = 10; y < 128; y += 32) g.fillRect(0, y, 128, 2); }
    const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace;
    texCache.set(k, t); return t;
  }
  function bandTex(base, band) {
    const k = 'band' + base + band;
    if (texCache.has(k)) return texCache.get(k);
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = base; g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 1600; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.06)' : 'rgba(0,0,0,.08)'; g.fillRect(Math.random() * 128, Math.random() * 128, 1.5, 1.5); }
    if (band) { g.fillStyle = band; g.fillRect(10, 0, 7, 128); g.fillRect(111, 0, 7, 128); }
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace;
    texCache.set(k, t); return t;
  }
  function carpetTex(base) {
    const k = 'carpet' + base;
    if (texCache.has(k)) return texCache.get(k);
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'); g.fillStyle = base; g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 4000; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.08)'; g.fillRect(Math.random() * 128, Math.random() * 128, 1, 1); }
    const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(4, 12); t.colorSpace = T.SRGBColorSpace;
    texCache.set(k, t); return t;
  }
  function labelSprite(text, opts) {
    opts = opts || {};
    const c = document.createElement('canvas');
    const fs = opts.size || 44;
    const g = c.getContext('2d'); g.font = '700 ' + fs + 'px system-ui,Roboto,sans-serif';
    const w = Math.ceil(g.measureText(text).width) + 28, h = fs + 22;
    c.width = w; c.height = h;
    const g2 = c.getContext('2d');
    g2.fillStyle = opts.bg || 'rgba(19,35,58,.85)';
    const r = h / 2; g2.beginPath(); g2.moveTo(r, 0); g2.lineTo(w - r, 0); g2.arc(w - r, r, r, -Math.PI / 2, Math.PI / 2); g2.lineTo(r, h); g2.arc(r, r, r, Math.PI / 2, 1.5 * Math.PI); g2.fill();
    g2.font = '700 ' + fs + 'px system-ui,Roboto,sans-serif'; g2.fillStyle = opts.fg || '#fff'; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText(text, w / 2, h / 2 + 2);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace;
    const s = new T.Sprite(new T.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
    const sc = (opts.scale || 0.0062);
    s.scale.set(w * sc, h * sc, 1);
    s.renderOrder = 10;
    return s;
  }

  /* ---------- Modèle de siège (parties fusionnées, instanciées) ---------- */
  // Repère : assise vers +z, dossier vers -z, sol à y = 0.
  function seatParts(st) {
    const W = st.width, D = 0.5, tilt = -0.2;
    const o = new T.Object3D();
    const at = (geo, x, y, z, rx) => { o.position.set(x, y, z); o.rotation.set(rx || 0, 0, 0); o.updateMatrix(); return geo.applyMatrix4(o.matrix); };
    const RB = (w, h, d, r) => new T.RoundedBoxGeometry(w, h, d, 3, r);
    const cushion = at(RB(W, 0.14, D * 0.92, 0.05), 0, 0.46, 0.03);
    const back = at(RB(W, 0.52, 0.12, 0.05), 0, 0.78, -D / 2 + 0.1, tilt);
    const top = at(RB(W * 0.98, 0.42, 0.13, 0.06), 0, 1.24, -D / 2 + 0.01, tilt);
    const shell = at(RB(W + 0.04, 1.0, 0.05, 0.02), 0, 0.96, -D / 2 - 0.02, tilt);
    const parts = { fabric: merge([cushion, back]), top, shell };
    const fr = [at(new T.BoxGeometry(W * 0.5, 0.36, D * 0.45), 0, 0.18, 0)];
    const arms = [at(RB(0.06, 0.06, D * 0.78, 0.02), -W / 2 - 0.02, 0.66, 0.02), at(RB(0.06, 0.06, D * 0.78, 0.02), W / 2 + 0.02, 0.66, 0.02)];
    parts.frame = merge(fr); parts.arms = merge(arms);
    if (st.wings === 'ears') {        // Lacroix : coque à hautes oreilles
      parts.wings = merge([at(RB(0.05, 0.6, 0.17, 0.02), -W / 2 - 0.01, 1.12, -D / 2 + 0.05, tilt), at(RB(0.05, 0.6, 0.17, 0.02), W / 2 + 0.01, 1.12, -D / 2 + 0.05, tilt)]);
    } else if (st.wings) {            // Océane : oreilles d'appui-tête
      parts.wings = merge([at(RB(0.08, 0.3, 0.17, 0.03), -W / 2 + 0.02, 1.3, -D / 2 + 0.07, tilt), at(RB(0.08, 0.3, 0.17, 0.03), W / 2 - 0.02, 1.3, -D / 2 + 0.07, tilt)]);
    }
    if (st.trim) parts.trim = merge([at(RB(0.035, 0.98, 0.4, 0.015), -W / 2 - 0.035, 0.9, -D / 2 + 0.17, tilt), at(RB(0.035, 0.98, 0.4, 0.015), W / 2 + 0.035, 0.9, -D / 2 + 0.17, tilt)]);
    if (st.trimEdge) parts.edge = merge([at(new T.BoxGeometry(0.04, 0.98, 0.02), -W / 2 - 0.035, 0.9, -D / 2 + 0.37, tilt), at(new T.BoxGeometry(0.04, 0.98, 0.02), W / 2 + 0.035, 0.9, -D / 2 + 0.37, tilt)]);
    return parts;
  }
  // Silhouette assise (place occupée)
  function personGeo() {
    const o = new T.Object3D();
    const at = (geo, x, y, z, rx) => { o.position.set(x, y, z); o.rotation.set(rx || 0, 0, 0); o.updateMatrix(); return geo.applyMatrix4(o.matrix); };
    return merge([
      at(new T.CapsuleGeometry(0.15, 0.3, 4, 10), 0, 0.84, -0.04, -0.2),
      at(new T.SphereGeometry(0.105, 14, 10), 0, 1.2, -0.1),
      at(new T.CapsuleGeometry(0.065, 0.36, 3, 8), -0.08, 0.56, 0.16, Math.PI / 2),
      at(new T.CapsuleGeometry(0.065, 0.36, 3, 8), 0.08, 0.56, 0.16, Math.PI / 2),
    ]);
  }
  const seatHash = (n) => ((+String(n).replace(/\D/g, '') || 0) * 2654435761 >>> 0) % 997;
  function colorIdx(st, num) {
    const tot = st.weights.reduce((a, b) => a + b, 0);
    let h = seatHash(num) % tot;
    for (let i = 0; i < st.weights.length; i++) { if (h < st.weights[i]) return i; h -= st.weights[i]; }
    return 0;
  }

  /* ---------- Montage ---------- */
  function mount(host, opts) {
    const scan = opts.scan, co = opts.coach, freeSet = opts.freeSet, mat = opts.mat;
    const palKey = (mat && PAL_OF[mat.id]) || (/ouigo/i.test((scan.train && scan.train.label) || '') ? 'ouigo' : 'oceane');
    const pal = PAL[palKey];
    const view = Object.assign({ stacked: false, allNums: false }, opts.view || {});
    const seatClass = opts.seatClass || (() => String(co.cls));
    const decks = co.decks.slice().sort((a, b) => (a.t === 'T' ? -1 : 1) - (b.t === 'T' ? -1 : 1));

    host.innerHTML = '';
    host.style.position = 'relative';
    const W = host.clientWidth || 360, H = Math.round(Math.min(560, Math.max(380, W * 1.25)));
    const renderer = new T.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(G.devicePixelRatio || 1, 2));
    renderer.setSize(W, H);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.domElement.style.cssText = 'display:block;width:100%;border-radius:14px;touch-action:none';
    host.appendChild(renderer.domElement);

    const scene = new T.Scene();
    scene.background = new T.Color(/^rgb|^#/.test(opts.bg || '') && !/rgba\(0, 0, 0, 0\)/.test(opts.bg) ? opts.bg : '#e7edf4');
    const cam = new T.PerspectiveCamera(40, W / H, 0.1, 200);
    scene.add(new T.HemisphereLight('#ffffff', '#8b919c', 1.15));
    const sun = new T.DirectionalLight('#fff7ec', 1.7);
    sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02;
    scene.add(sun); scene.add(sun.target);

    const root = new T.Group(); scene.add(root);
    const disposables = [];
    const M = (color, extra) => { const m = new T.MeshStandardMaterial(Object.assign({ color, roughness: 0.85, metalness: 0.02 }, extra || {})); disposables.push(m); return m; };
    const keysByMesh = new Map();      // InstancedMesh → [clé de place]
    const seatPos = new Map();         // clé → {x,y,z,deckGroup}
    const fabricMeshes = [];

    const haloGeo = new T.CylinderGeometry(0.34, 0.34, 0.02, 28); haloGeo.translate(0, 0.022, 0.07); disposables.push(haloGeo);
    const haloM = M('#22c46e', { emissive: '#0f9a52', emissiveIntensity: 0.9, roughness: 0.6, transparent: true, opacity: 0.92 });
    const personG = personGeo(); disposables.push(personG);
    const personM = M('#8e98aa', { roughness: 0.9 });
    const deckW = (d) => d.R * U, deckL = (d) => d.C * V;
    const maxL = Math.max(...decks.map(deckL));

    function buildDeck(d, gx, gy) {
      const grp = new T.Group(); grp.position.set(gx, gy, 0); root.add(grp);
      const cells = d._cells || [];
      const Wd = deckW(d), Ld = deckL(d);
      const X = (x) => (x.r + x.rs / 2) * U - Wd / 2, Z = (x) => (x.c + x.cs / 2) * V - Ld / 2;
      const up = d.t === 'T';
      // caisse creuse (pour voir la trémie d'escalier) + bande de livrée
      const bodyM = M(pal.livery);
      for (const sx of [-1, 1]) { const b = new T.Mesh(new T.BoxGeometry(0.17, 0.62, Ld + 0.5), bodyM); b.position.set(sx * (Wd / 2 + 0.085), -0.31, 0); grp.add(b); }
      for (const sz of [-1, 1]) { const b = new T.Mesh(new T.BoxGeometry(Wd + 0.34, 0.62, 0.25), bodyM); b.position.set(0, -0.31, sz * (Ld / 2 + 0.125)); grp.add(b); }
      const bottom = new T.Mesh(new T.BoxGeometry(Wd, 0.04, Ld), M('#2a2d33')); bottom.position.y = -0.6; grp.add(bottom);
      const stripe = new T.Mesh(new T.BoxGeometry(Wd + 0.36, 0.08, Ld + 0.3), M(pal.liveryStripe));
      stripe.position.y = -0.2; grp.add(stripe);
      // plancher percé aux trémies d'escalier (salle haute)
      const holes = up ? cells.filter((x) => /^STAIR/.test(x.type)) : [];
      const sh = new T.Shape();
      sh.moveTo(-Wd / 2, -Ld / 2); sh.lineTo(Wd / 2, -Ld / 2); sh.lineTo(Wd / 2, Ld / 2); sh.lineTo(-Wd / 2, Ld / 2); sh.lineTo(-Wd / 2, -Ld / 2);
      for (const x of holes) {
        const x0 = x.r * U - Wd / 2 + 0.02, x1 = (x.r + x.rs) * U - Wd / 2 - 0.02, z0 = x.c * V - Ld / 2 + 0.02, z1 = (x.c + x.cs) * V - Ld / 2 - 0.02;
        const h = new T.Path(); h.moveTo(x0, -z0); h.lineTo(x0, -z1); h.lineTo(x1, -z1); h.lineTo(x1, -z0); h.lineTo(x0, -z0); sh.holes.push(h);
      }
      const fg = new T.ShapeGeometry(sh); fg.rotateX(-Math.PI / 2); disposables.push(fg);
      const uv = fg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + Wd / 2) / Wd, (uv.getY(i) + Ld / 2) / Ld);
      const floor = new T.Mesh(fg, M('#ffffff', { map: carpetTex(pal.carpet) })); floor.receiveShadow = true; grp.add(floor);
      // parois basses + bandeau vitré + main courante
      const wallM = M(pal.wall, { roughness: 0.7 });
      const glassM = M('#a9d0ef', { transparent: true, opacity: 0.28, roughness: 0.1, metalness: 0.1 });
      for (const sx of [-1, 1]) {
        const w = new T.Mesh(new T.BoxGeometry(0.07, 0.9, Ld), wallM); w.position.set(sx * (Wd / 2 + 0.035), 0.45, 0); w.castShadow = w.receiveShadow = true; grp.add(w);
        const gl = new T.Mesh(new T.BoxGeometry(0.03, 0.62, Ld), glassM); gl.position.set(sx * (Wd / 2 + 0.035), 1.21, 0); grp.add(gl);
        const rail = new T.Mesh(new T.BoxGeometry(0.08, 0.05, Ld), wallM); rail.position.set(sx * (Wd / 2 + 0.035), 1.54, 0); grp.add(rail);
      }
      for (const sz of [-1, 1]) { const e = new T.Mesh(new T.BoxGeometry(Wd + 0.14, 0.9, 0.07), wallM); e.position.set(0, 0.45, sz * (Ld / 2 + 0.035)); e.castShadow = true; grp.add(e); }

      const boxes = {};       // matériau → [géométries]
      const add = (key, geo, x, y, z) => { geo.translate(x, y, z); (boxes[key] = boxes[key] || []).push(geo); };
      const rot = (geo, ax, a) => { if (ax === 'x') geo.rotateX(a); else if (ax === 'y') geo.rotateY(a); else geo.rotateZ(a); return geo; };
      const seats = { c1: [], c2: [] };
      let rackN = 0;
      const BAGS = ['bagA', 'bagB', 'bagC', 'bagD'];
      for (const x of cells) {
        const cx = X(x), cz = Z(x), w = x.rs * U, l = x.cs * V;
        const atWall = x.r === 0 ? -1 : x.r + x.rs === d.R ? 1 : 0;
        switch (x.type) {
          case 'HALLWAY': add('hall', new T.BoxGeometry(w, 0.012, l), cx, 0.006, cz); break;
          case 'TABLE': {
            add('table', new T.RoundedBoxGeometry(Math.max(0.2, w - 0.1), 0.035, Math.min(l, V) * 0.5, 2, 0.012), cx, 0.72, cz);
            add('frame', new T.BoxGeometry(0.05, 0.7, 0.05), cx, 0.35, cz); break;
          }
          case 'LUGGAGE_RACK': case 'LUGGAGE_ROOM': {
            // rack à 3 niveaux (photo : étagères métalliques éclairées, montants sombres, valises debout en bas)
            const rw = w - 0.1, rl = l - 0.1;
            for (const y of [0.1, 0.74, 1.36]) add('rackShelf', new T.BoxGeometry(rw, 0.03, rl), cx, y, cz);
            for (const sx of [-1, 1]) for (const sz of [-1, 1]) add('rack', new T.BoxGeometry(0.04, 1.62, 0.04), cx + sx * (rw / 2 - 0.02), 0.81, cz + sz * (rl / 2 - 0.02));
            for (const y of [0.33, 0.97, 1.58]) for (const sz of [-1, 1]) add('rack', new T.BoxGeometry(rw, 0.025, 0.025), cx, y, cz + sz * (rl / 2 - 0.02));
            if (atWall) add('rackBack', new T.BoxGeometry(0.03, 1.62, rl), cx + atWall * (rw / 2 + 0.01), 0.81, cz);
            const nb = Math.max(1, Math.min(3, Math.floor(rl / 0.32)));
            for (let i = 0; i < nb; i++) {
              const k = BAGS[(rackN + i) % 4], bz = cz - rl / 2 + (i + 0.5) * (rl / nb);
              add(k, new T.RoundedBoxGeometry(Math.min(0.42, rw - 0.1), 0.52, Math.min(0.26, rl / nb - 0.06), 2, 0.04), cx, 0.38, bz);
              if ((rackN + i) % 2 === 0) add(BAGS[(rackN + i + 2) % 4], new T.RoundedBoxGeometry(Math.min(0.46, rw - 0.08), 0.2, Math.min(0.3, rl / nb - 0.04), 2, 0.06), cx, 0.86, bz);
            }
            rackN++;
            break;
          }
          case 'WC': case 'DISABLED_WC_NURSERY': add('wc', new T.BoxGeometry(w - 0.06, 1.45, l - 0.06), cx, 0.725, cz); grp.add(at3(labelSprite('WC', { bg: 'rgba(90,108,150,.9)', size: 40 }), cx, 1.75, cz)); break;
          case 'STAIRS': case 'STAIR_UP': case 'STAIR_DOWN': {
            // escalier Duplex (photo : marches gris foncé, nez de marche clairs, main courante inox, cloison grise)
            const n = Math.max(4, Math.round(l / 0.24)), sl = l / n;
            const toEnd = cz < 0 ? -1 : 1;           // l'escalier monte / descend vers le bout de voiture le plus proche
            for (let i = 0; i < n; i++) {
              const zc = cz - toEnd * (l / 2) + toEnd * (i + 0.5) * sl;
              if (up) {                              // salle haute : on descend dans la trémie
                const y = -(i + 1) * (0.55 / n);
                add('stair', new T.BoxGeometry(w - 0.08, 0.04, sl), cx, y, zc);
                add('nose', new T.BoxGeometry(w - 0.08, 0.012, 0.035), cx, y + 0.026, zc - toEnd * (sl / 2 - 0.02));
              } else {                               // salle basse : on monte
                const hgt = 0.17 * (i + 1);
                add('stair', new T.BoxGeometry(w - 0.08, hgt, sl), cx, hgt / 2, zc);
                add('nose', new T.BoxGeometry(w - 0.08, 0.014, 0.035), cx, hgt + 0.007, zc - toEnd * (sl / 2 - 0.02));
              }
            }
            const inner = atWall ? -atWall : 1;      // cloison côté intérieur de la voiture
            add('stairWall', new T.BoxGeometry(0.06, up ? 1.0 : 1.9, l), cx + inner * (w / 2 - 0.03), up ? 0.5 : 0.95, cz);
            const rail = rot(new T.CylinderGeometry(0.02, 0.02, l, 8), 'x', Math.PI / 2);
            add('rail', rail, cx - inner * (w / 2 - 0.08), up ? 0.95 : 1.05, cz);
            for (const sz of [-1, 1]) add('rail', new T.CylinderGeometry(0.018, 0.018, up ? 0.95 : 1.05, 8), cx - inner * (w / 2 - 0.08), (up ? 0.95 : 1.05) / 2, cz + sz * (l / 2 - 0.05));
            if (up) for (const sx of [-1, 1]) add('stairWall', new T.BoxGeometry(0.04, 0.55, l), cx + sx * (w / 2 - 0.02), -0.28, cz);
            break;
          }
          case 'EXIT_HALL': {
            // plateforme (photo : sol caoutchouc, bande jaune devant la porte, barres de maintien jaunes)
            add('platform', new T.BoxGeometry(w, 0.014, l), cx, 0.008, cz);
            if (atWall) {
              const dz = Math.min(l - 0.1, 0.9);
              add('mat', new T.BoxGeometry(0.5, 0.018, dz), cx + atWall * (w / 2 - 0.3), 0.01, cz);
              add('yellow', new T.BoxGeometry(0.06, 0.02, dz), cx + atWall * (w / 2 - 0.04), 0.012, cz);
              add('door', new T.BoxGeometry(0.09, 1.9, dz), atWall * (Wd / 2 + 0.04), 0.95, cz);
              add('doorGlass', new T.BoxGeometry(0.1, 0.55, dz * 0.42), atWall * (Wd / 2 + 0.04), 1.45, cz);
              add('doorGap', new T.BoxGeometry(0.1, 1.9, 0.02), atWall * (Wd / 2 + 0.04), 0.95, cz);
              for (const sz of [-1, 1]) add('yellow', new T.CylinderGeometry(0.02, 0.02, 1.3, 8), atWall * (Wd / 2 - 0.05), 0.95, cz + sz * (dz / 2 + 0.05));
            }
            break;
          }
          case 'TECH_ROOM': add('tech', new T.BoxGeometry(w - 0.04, 1.5, l - 0.04), cx, 0.75, cz); break;
          case 'BIKE': add('bike', new T.BoxGeometry(w - 0.08, 0.12, l - 0.08), cx, 0.06, cz); grp.add(at3(labelSprite('vélos', { bg: 'rgba(61,122,79,.9)', size: 34 }), cx, 0.6, cz)); break;
          case 'NURSERY': add('nurs', new T.BoxGeometry(w - 0.06, 1.3, l - 0.06), cx, 0.65, cz); break;
          case 'SEAT':
            if (!x.num) { add('pmr', new T.RoundedBoxGeometry(Math.max(0.2, w - 0.2), 0.06, Math.max(0.2, l - 0.4), 2, 0.02), cx, 0.42, cz); break; }
            x._cls = String(seatClass(d, x.num));
            seats[x._cls === '1' && pal.c1 ? 'c1' : 'c2'].push(x);
            seatPos.set(co.n + '|' + x.num, { x: gx + cx, y: gy, z: cz, ang: x.ang, deck: d.t });
            break;
          default: break;
        }
      }
      // porte-bagages au-dessus des baies, sur la longueur de la salle (consoles tous les 1,6 m)
      const sz0 = cells.filter((x) => x.type === 'SEAT');
      if (sz0.length) {
        const zA = Math.min(...sz0.map((x) => x.c * V)) - Ld / 2, zB = Math.max(...sz0.map((x) => (x.c + x.cs) * V)) - Ld / 2, len = zB - zA, zm = (zA + zB) / 2;
        for (const sx of [-1, 1]) {
          const xe = sx * (Wd / 2 - 0.15);
          add('overShelf', new T.BoxGeometry(0.32, 0.02, len), xe, 1.8, zm);
          add('bracketBar', new T.BoxGeometry(0.03, 0.05, len), sx * (Wd / 2 - 0.31), 1.81, zm);
          for (let z = zA + 0.3; z < zB; z += 1.6) add('bracket', rot(new T.BoxGeometry(0.34, 0.03, 0.04), 'z', sx * 0.45), sx * (Wd / 2 - 0.14), 1.72, z);
          if (pal.cornice) add('cornice', new T.BoxGeometry(0.14, 0.03, len), sx * (Wd / 2 - 0.02), 1.92, zm);
        }
      }
      const mats = {
        hall: M(pal.hall), table: M(pal.table, { roughness: 0.5 }), frame: M('#3a3d44', { metalness: 0.3, roughness: 0.5 }),
        rack: M(pal.rack, { metalness: 0.5, roughness: 0.35 }), rackShelf: M(pal.rackShelf, { metalness: 0.4, roughness: 0.4 }), rackBack: M(shade(pal.wall, -0.15), { roughness: 0.7 }),
        bagA: M('#2b4c7e', { roughness: 0.5 }), bagB: M('#7a2f3a', { roughness: 0.5 }), bagC: M('#39424e', { roughness: 0.5 }), bagD: M('#b9925f', { roughness: 0.6 }),
        wc: M('#dfe5f3'), stair: M(pal.stair, { roughness: 0.9 }), nose: M(pal.nose, { roughness: 0.5 }), stairWall: M(shade(pal.wall, -0.12), { roughness: 0.7 }), rail: M(pal.rail, { metalness: 0.8, roughness: 0.25 }),
        platform: M(pal.platform, { roughness: 0.95 }), mat: M('#24272c', { roughness: 1 }), yellow: M('#f2c200', { roughness: 0.45 }),
        door: M(pal.door, { roughness: 0.45, metalness: 0.2 }), doorGlass: M('#2a3442', { roughness: 0.1, metalness: 0.3 }), doorGap: M('#22252a'),
        tech: M('#d5d9e0'), bike: M('#cfe3d4'), nurs: M('#fbe3ec'), pmr: M('#9aa6b8'),
        overShelf: M(pal.rackShelf, { transparent: true, opacity: 0.45, roughness: 0.3, metalness: 0.3 }), bracketBar: M(pal.bracket, { metalness: 0.5, roughness: 0.35 }), bracket: M(pal.bracket, { metalness: 0.5, roughness: 0.35 }),
        cornice: M(pal.cornice || '#ccc', { roughness: 0.6 }),
      };
      for (const [k, list] of Object.entries(boxes)) {
        const g = merge(list); disposables.push(g);
        const m = new T.Mesh(g, mats[k]); m.castShadow = !['hall', 'platform', 'mat', 'pmr', 'overShelf', 'nose'].includes(k); m.receiveShadow = true; grp.add(m);
      }
      // sièges instanciés, aux couleurs réelles quel que soit leur état
      const dummy = new T.Object3D();
      const place = (mesh, arr, lift) => { arr.forEach((s, i) => { dummy.position.set(X(s), lift || 0, Z(s)); dummy.rotation.set(0, s.ang === 'E' ? 0 : Math.PI, 0); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); }); mesh.instanceMatrix.needsUpdate = true; mesh.castShadow = true; mesh.receiveShadow = true; grp.add(mesh); return mesh; };
      const keys = (arr) => arr.map((s) => co.n + '|' + s.num);
      for (const ck of ['c1', 'c2']) {
        const list = seats[ck]; if (!list.length) continue;
        const st = pal[ck] || pal.c2;
        const parts = seatParts(st);
        Object.values(parts).forEach((g) => disposables.push(g));
        const fabM = st.colors.map((c) => M('#ffffff', { map: fabricTex(c, st.stripe || c, !!st.stripe) }));
        const shellM = st.shell === 'fabric' ? fabM[0] : M(st.shell, { roughness: 0.45 });
        const topM = st.top ? M('#ffffff', { map: bandTex(st.top, st.topBand) }) : null;
        const all = list.slice();
        place(new T.InstancedMesh(parts.shell, shellM, all.length), all);
        place(new T.InstancedMesh(parts.frame, M('#3a3d44', { roughness: 0.5, metalness: 0.3 }), all.length), all);
        place(new T.InstancedMesh(parts.arms, M(st.arm, { roughness: 0.6 }), all.length), all);
        if (parts.wings) place(new T.InstancedMesh(parts.wings, st.wings === 'ears' ? shellM : M(st.wings, { roughness: 0.55 }), all.length), all);
        if (parts.trim) place(new T.InstancedMesh(parts.trim, M(st.trim, { roughness: 0.4 }), all.length), all);
        if (parts.edge) place(new T.InstancedMesh(parts.edge, M(st.trimEdge, { roughness: 0.5 }), all.length), all);
        st.colors.forEach((c, ci) => {
          const arr = list.filter((s) => colorIdx(st, s.num) === ci);
          if (!arr.length) return;
          const fm = place(new T.InstancedMesh(parts.fabric, fabM[ci], arr.length), arr); keysByMesh.set(fm, keys(arr)); fabricMeshes.push(fm);
          const tm = place(new T.InstancedMesh(parts.top, topM || fabM[ci], arr.length), arr); keysByMesh.set(tm, keys(arr)); fabricMeshes.push(tm);
        });
        // libres : halo vert au sol ; occupées : silhouette assise
        const fr = list.filter((s) => freeSet.has(co.n + '|' + s.num));
        if (fr.length) { const hm = place(new T.InstancedMesh(haloGeo, haloM, fr.length), fr); hm.castShadow = false; keysByMesh.set(hm, keys(fr)); fabricMeshes.push(hm); }
        const oc = list.filter(occ);
        if (oc.length) { const pm = place(new T.InstancedMesh(personG, personM, oc.length), oc); keysByMesh.set(pm, keys(oc)); fabricMeshes.push(pm); }
      }
      // étiquette de salle
      const lab = labelSprite('Voiture ' + co.n + (decks.length > 1 ? ' · ' + (d.t === 'T' ? 'salle haute' : 'salle basse') : ''), { size: 40, scale: 0.008 });
      lab.position.set(0, 2.2, -Ld / 2 - 0.6); grp.add(lab);
      return grp;
    }
    function occ(s) { return scan.mode === 'map' && !scan._template && s._cls === String(scan.cls) && !freeSet.has(co.n + '|' + s.num); }
    function shade(hex, f) { const c = new T.Color(hex); c.offsetHSL(0, -0.25, f * 0.4); return '#' + c.getHexString(); }

    // salles côte à côte (lisible) ou empilées (position réelle)
    const gap = 1.1;
    let offX = 0;
    const totalW = decks.reduce((s, d) => s + deckW(d) + 0.4, 0) + gap * (decks.length - 1);
    decks.forEach((d, i) => {
      if (view.stacked && decks.length > 1) buildDeck(d, 0, d.t === 'T' ? 2.35 : 0);
      else { const w = deckW(d) + 0.4; buildDeck(d, -totalW / 2 + offX + w / 2, 0); offX += w + gap; }
    });

    // numéros des places
    const nums = new T.Group(); root.add(nums);
    function drawNums() {
      nums.clear();
      for (const [k, p] of seatPos) {
        const free = freeSet.has(k);
        if (!view.allNums && !free && k !== selKey) continue;
        const s = labelSprite(k.split('|')[1], { bg: free ? 'rgba(15,138,80,.95)' : k === selKey ? 'rgba(255,138,0,.95)' : 'rgba(19,35,58,.72)', size: 40, scale: 0.0052 });
        s.position.set(p.x, p.y + 1.72, p.z); nums.add(s);
      }
    }
    // repère de la place choisie
    const ring = new T.Mesh(new T.CylinderGeometry(0.36, 0.36, 0.03, 32), M('#ff8a00', { emissive: '#ff6a00', emissiveIntensity: 0.6 }));
    ring.visible = false; root.add(ring);
    let selKey = opts.selKey || null;
    function select(k) {
      selKey = k; const p = seatPos.get(k);
      ring.visible = !!p; if (p) ring.position.set(p.x, p.y + 0.02, p.z);
      drawNums(); kick();
    }

    // caméra, lumière, ombres
    const ctr = new T.Vector3(0, view.stacked ? 1.2 : 0.4, 0);
    const v0 = opts.view && opts.view.cam;
    const radius = Math.hypot(maxL / 2 + 0.8, totalW / 2 + 0.6, 1.5);
    const fit = radius / Math.sin((cam.fov * Math.PI / 180) / 2) * (W / H < 1 ? 0.92 : 0.8);
    const dir = new T.Vector3(0.42, 0.78, 0.46).normalize();
    if (v0) cam.position.set(v0[0], v0[1], v0[2]); else cam.position.copy(ctr).addScaledVector(dir, fit);
    sun.position.set(6, 16, 9); sun.target.position.set(0, 0, 0);
    const sc = sun.shadow.camera; sc.left = -totalW; sc.right = totalW; sc.top = maxL / 2 + 2; sc.bottom = -maxL / 2 - 2; sc.near = 1; sc.far = 50; sc.updateProjectionMatrix();
    const controls = new T.OrbitControls(cam, renderer.domElement);
    controls.target.copy(v0 && v0[3] != null ? new T.Vector3(v0[3], v0[4], v0[5]) : ctr);
    controls.enableDamping = true; controls.dampingFactor = 0.08; controls.maxPolarAngle = 1.48; controls.minDistance = 2.5; controls.maxDistance = 70;
    controls.update();

    let raf = 0, idle = 0;
    function frame() { raf = 0; const moved = controls.update(); renderer.render(scene, cam); if (moved || idle++ < 30) raf = requestAnimationFrame(frame); }
    function kick() { idle = 0; if (!raf) raf = requestAnimationFrame(frame); }
    controls.addEventListener('change', kick);

    // toucher une place
    const ray = new T.Raycaster(), ptr = new T.Vector2();
    let down = null;
    const onDown = (e) => { down = { x: e.clientX, y: e.clientY }; };
    const onUp = (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) { down = null; return; }
      down = null;
      const r = renderer.domElement.getBoundingClientRect();
      ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ptr, cam);
      const hit = ray.intersectObjects(fabricMeshes, false)[0];
      if (hit && hit.instanceId != null) { const k = keysByMesh.get(hit.object)[hit.instanceId]; select(k); if (opts.onSelect) opts.onSelect(k); }
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);

    select(selKey);
    kick();

    return {
      select,
      getView() { return { stacked: view.stacked, allNums: view.allNums, cam: [cam.position.x, cam.position.y, cam.position.z, controls.target.x, controls.target.y, controls.target.z] }; },
      dispose() {
        cancelAnimationFrame(raf); controls.dispose();
        renderer.domElement.removeEventListener('pointerdown', onDown); renderer.domElement.removeEventListener('pointerup', onUp);
        scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.map && !texCacheHas(o.material.map)) o.material.map.dispose(); });
        disposables.forEach((x) => x.dispose && x.dispose());
        renderer.dispose(); if (renderer.forceContextLoss) renderer.forceContextLoss();
        host.innerHTML = '';
      },
      palette: pal.label,
    };
  }
  function merge(list) { return T.mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g))); }
  function at3(o, x, y, z) { o.position.set(x, y, z); return o; }
  function texCacheHas(t) { for (const v of texCache.values()) if (v === t) return true; return false; }

  G.PL3D = { mount, PAL, PAL_OF };
})(typeof globalThis !== 'undefined' ? globalThis : window);
