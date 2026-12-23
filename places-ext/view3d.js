/* Places libres – vue 3D réaliste d'une voiture (maquette vue du dessus, toit enlevé).
   Nécessite three.bundle.js (window.PL3). Sièges modélisés d'après les aménagements réels :
   Océane (tissu gris chiné à fines rayures rouges, têtière marine), Christian Lacroix (TGV Réseau, Atlantique, Duplex :
   prune / orange en 2de, chocolat / anis en 1re, coques crème), OUIGO (bleu marine, têtière rose).
   API : PL3D.mount(host, opts) → { select(key), getView(), dispose() } */
(function (G) {
  'use strict';
  if (!G.PL3) return;
  const T = G.PL3;

  /* ---------- Aménagements (couleurs relevées sur photos d'intérieur) ---------- */
  const PAL = {
    oceane: {
      label: 'Aménagement Océane',
      c2: { fabric: '#68707c', stripe: '#b62a3c', accent: '#1d3f82', accentStripe: '#c8102e', shell: '#68707c', shellFabric: true, frame: '#202328', alt: null },
      c1: { fabric: '#3c3f46', stripe: '#a3283a', accent: '#2f3238', accentStripe: '#a3283a', shell: '#16181c', frame: '#2b2e35', alt: null, wings: true },
      table: '#cba97b', carpet: '#5a5f66', hall: '#6a7078', wall: '#ecebe7', livery: '#5b6069', liveryStripe: '#a6192e',
    },
    lacroix: {
      label: 'Aménagement Christian Lacroix',
      c2: { fabric: '#8b4b6d', stripe: '#7a3f5d', accent: null, shell: '#d9d0be', frame: '#3c3c42', alt: '#e2582f', altEvery: 5 },
      c1: { fabric: '#4c3b32', stripe: '#3f3029', accent: null, shell: '#d0c6b2', frame: '#3c3c42', alt: '#aab52f', altEvery: 6, wings: true },
      table: '#a3a8af', carpet: '#4d5157', hall: '#5c6168', wall: '#e7e5e0', livery: '#5b6069', liveryStripe: '#a6192e',
    },
    ouigo: {
      label: 'Aménagement OUIGO',
      c2: { fabric: '#29326c', stripe: '#3a4687', accent: '#ec4d73', accentStripe: '#f27a96', shell: '#c9ccd3', frame: '#5b6170', alt: null },
      c1: null,
      table: '#bcc1c9', carpet: '#6e4b3b', hall: '#7c5847', wall: '#ebebee', livery: '#2aa3dc', liveryStripe: '#e6007e',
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
  function seatParts(first, wings) {
    const W = first ? 0.56 : 0.48, D = 0.5;
    const o = new T.Object3D();
    const at = (geo, x, y, z, rx) => { o.position.set(x, y, z); o.rotation.set(rx || 0, 0, 0); o.updateMatrix(); return geo.applyMatrix4(o.matrix); };
    const RB = (w, h, d, r) => new T.RoundedBoxGeometry(w, h, d, 3, r);
    const tilt = -0.2;
    const cushion = at(RB(W, 0.14, D * 0.92, 0.05), 0, 0.46, 0.03);
    const back = at(RB(W, 0.74, 0.12, 0.05), 0, 0.88, -D / 2 + 0.1, tilt);
    const head = at(RB(W * (first ? 0.86 : 0.92), 0.2, 0.13, 0.05), 0, 1.33, -D / 2 + 0.01, tilt);
    const shell = at(RB(W + 0.04, 1.02, 0.05, 0.02), 0, 0.88, -D / 2 + 0.02, tilt);
    const ped = at(new T.BoxGeometry(W * 0.5, 0.36, D * 0.45), 0, 0.18, 0);
    const armL = at(RB(0.06, 0.06, D * 0.78, 0.02), -W / 2 - 0.02, 0.66, 0.02);
    const armR = at(RB(0.06, 0.06, D * 0.78, 0.02), W / 2 + 0.02, 0.66, 0.02);
    const fr = [ped, armL, armR];
    if (wings) {
      fr.push(at(RB(0.06, 0.26, 0.16, 0.02), -W * 0.45, 1.33, -D / 2 + 0.04, tilt));
      fr.push(at(RB(0.06, 0.26, 0.16, 0.02), W * 0.45, 1.33, -D / 2 + 0.04, tilt));
    }
    return { fabric: merge([cushion, back]), head, shell, frame: merge(fr) };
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
    scene.background = new T.Color('#e7edf4');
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

    const deckW = (d) => d.R * U, deckL = (d) => d.C * V;
    const maxL = Math.max(...decks.map(deckL));

    function buildDeck(d, gx, gy) {
      const grp = new T.Group(); grp.position.set(gx, gy, 0); root.add(grp);
      const cells = d._cells || [];
      const Wd = deckW(d), Ld = deckL(d);
      const X = (x) => (x.r + x.rs / 2) * U - Wd / 2, Z = (x) => (x.c + x.cs / 2) * V - Ld / 2;
      // caisse + plancher
      const body = new T.Mesh(new T.RoundedBoxGeometry(Wd + 0.34, 0.5, Ld + 0.5, 3, 0.12), M(pal.livery));
      body.position.y = -0.31; body.receiveShadow = true; grp.add(body);
      const stripe = new T.Mesh(new T.BoxGeometry(Wd + 0.36, 0.08, Ld + 0.3), M(pal.liveryStripe));
      stripe.position.y = -0.2; grp.add(stripe);
      const floor = new T.Mesh(new T.BoxGeometry(Wd, 0.05, Ld), M('#ffffff', { map: carpetTex(pal.carpet) }));
      floor.position.y = -0.025; floor.receiveShadow = true; grp.add(floor);
      // parois basses + bandeau vitré + tablettes à bagages hautes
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
      const seats = { c1: [], c2: [] };
      for (const x of cells) {
        const cx = X(x), cz = Z(x), w = x.rs * U, l = x.cs * V;
        switch (x.type) {
          case 'HALLWAY': add('hall', new T.BoxGeometry(w, 0.012, l), cx, 0.006, cz); break;
          case 'TABLE': {
            add('table', new T.RoundedBoxGeometry(Math.max(0.2, w - 0.1), 0.035, Math.min(l, V) * 0.5, 2, 0.012), cx, 0.72, cz);
            add('frame', new T.BoxGeometry(0.05, 0.7, 0.05), cx, 0.35, cz); break;
          }
          case 'LUGGAGE_RACK': case 'LUGGAGE_ROOM': {
            add('rack', new T.BoxGeometry(w - 0.08, 0.04, l - 0.08), cx, 0.25, cz);
            add('rack', new T.BoxGeometry(w - 0.08, 0.04, l - 0.08), cx, 0.85, cz);
            add('rack', new T.BoxGeometry(w - 0.08, 0.04, l - 0.08), cx, 1.35, cz);
            add('frame', new T.BoxGeometry(0.04, 1.36, l - 0.08), cx - w / 2 + 0.06, 0.68, cz);
            add('bag', new T.RoundedBoxGeometry(Math.min(0.4, w - 0.16), 0.5, Math.min(0.28, l - 0.2), 2, 0.04), cx, 0.52, cz); break;
          }
          case 'WC': case 'DISABLED_WC_NURSERY': add('wc', new T.BoxGeometry(w - 0.06, 1.45, l - 0.06), cx, 0.725, cz); grp.add(at3(labelSprite('WC', { bg: 'rgba(90,108,150,.9)', size: 40 }), cx, 1.75, cz)); break;
          case 'STAIRS': case 'STAIR_UP': case 'STAIR_DOWN': {
            const n = Math.max(3, Math.round(l / 0.22));
            for (let i = 0; i < n; i++) add('stairs', new T.BoxGeometry(w - 0.06, 0.18 * (i + 1), l / n), cx, 0.09 * (i + 1), cz - l / 2 + (i + 0.5) * (l / n));
            break;
          }
          case 'EXIT_HALL': {
            add('door', new T.BoxGeometry(w, 0.014, l), cx, 0.008, cz);
            if (x.r === 0) add('doorP', new T.BoxGeometry(0.1, 1.55, Math.min(l - 0.1, 0.95)), -Wd / 2 - 0.04, 0.78, cz);
            if (x.r + x.rs === d.R) add('doorP', new T.BoxGeometry(0.1, 1.55, Math.min(l - 0.1, 0.95)), Wd / 2 + 0.04, 0.78, cz);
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
      const mats = {
        hall: M(pal.hall), table: M(pal.table, { roughness: 0.5 }), frame: M('#3a3d44', { metalness: 0.3, roughness: 0.5 }), rack: M('#b9c0ca', { metalness: 0.5, roughness: 0.35 }),
        bag: M('#7a5a3f'), wc: M('#dfe5f3'), stairs: M('#4b4f56'), door: M('#efe0b2'), doorP: M('#f2b134', { roughness: 0.5 }), tech: M('#d5d9e0'), bike: M('#cfe3d4'), nurs: M('#fbe3ec'), pmr: M('#9aa6b8'),
      };
      for (const [k, list] of Object.entries(boxes)) {
        const g = merge(list); disposables.push(g);
        const m = new T.Mesh(g, mats[k]); m.castShadow = !['hall', 'door', 'pmr'].includes(k); m.receiveShadow = true; grp.add(m);
      }
      // sièges instanciés
      for (const ck of ['c1', 'c2']) {
        const list = seats[ck]; if (!list.length) continue;
        const style = pal[ck] || pal.c2;
        const parts = seatParts(ck === 'c1', style.wings);
        Object.values(parts).forEach((g) => disposables.push(g));
        const variants = {
          base: list.filter((s, i) => !freeSet.has(co.n + '|' + s.num) && !(style.alt && (+s.num % style.altEvery === 0)) && !occ(s)),
          alt: list.filter((s) => !freeSet.has(co.n + '|' + s.num) && style.alt && (+s.num % style.altEvery === 0) && !occ(s)),
          occ: list.filter((s) => !freeSet.has(co.n + '|' + s.num) && occ(s)),
          free: list.filter((s) => freeSet.has(co.n + '|' + s.num)),
        };
        const fab = {
          base: M('#ffffff', { map: fabricTex(style.fabric, style.stripe, palKey === 'oceane') }),
          alt: M('#ffffff', { map: fabricTex(style.alt || style.fabric, style.alt || style.stripe, false) }),
          occ: M('#ffffff', { map: fabricTex(shade(style.fabric, -0.35), style.stripe, false), roughness: 1 }),
          free: M('#2fc06f', { emissive: '#0b5e33', emissiveIntensity: 0.35, roughness: 0.7 }),
        };
        const headM = style.accent ? M('#ffffff', { map: fabricTex(style.accent, style.accentStripe || style.accent, !!style.accentStripe) }) : null;
        const shellM = style.shellFabric ? M('#ffffff', { map: fabricTex(style.shell, style.stripe, true) }) : M(style.shell, { roughness: 0.45 }), frameM = M(style.frame, { roughness: 0.5, metalness: 0.2 });
        const dummy = new T.Object3D();
        const place = (mesh, arr) => { arr.forEach((s, i) => { dummy.position.set(X(s), 0, Z(s)); dummy.rotation.set(0, s.ang === 'E' ? 0 : Math.PI, 0); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); }); mesh.instanceMatrix.needsUpdate = true; mesh.castShadow = true; mesh.receiveShadow = true; grp.add(mesh); };
        const all = list.slice();
        place(new T.InstancedMesh(parts.shell, shellM, all.length), all);
        place(new T.InstancedMesh(parts.frame, frameM, all.length), all);
        for (const [vk, arr] of Object.entries(variants)) {
          if (!arr.length) continue;
          const fm = new T.InstancedMesh(parts.fabric, fab[vk], arr.length); place(fm, arr);
          keysByMesh.set(fm, arr.map((s) => co.n + '|' + s.num)); fabricMeshes.push(fm);
          const hm = new T.InstancedMesh(parts.head, vk === 'free' ? fab.free : vk === 'occ' ? fab.occ : (headM || fab[vk]), arr.length); place(hm, arr);
          keysByMesh.set(hm, arr.map((s) => co.n + '|' + s.num)); fabricMeshes.push(hm);
        }
      }
      // étiquette de salle
      const lab = labelSprite('Voiture ' + co.n + (decks.length > 1 ? ' · ' + (d.t === 'T' ? 'salle haute' : 'salle basse') : ''), { size: 40, scale: 0.008 });
      lab.position.set(0, 2.0, -Ld / 2 - 0.6); grp.add(lab);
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
