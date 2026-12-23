/* Places libres – relais (monde isolé) sur l'appli : historique des sondages + recherches lancées depuis l'appli. */
(() => {
  const api = typeof browser !== 'undefined' ? browser : chrome;
  const get = async () => ((await api.storage.local.get('scans')) || {}).scans || [];
  const send = async () => window.postMessage({ __plx: 'scans', scans: await get() }, location.origin);
  window.addEventListener('message', async (e) => {
    if (e.source !== window || !e.data) return;
    const d = e.data;
    try {
      if (d.__plx === 'req') return send();
      if (d.__plx === 'del' && d.id) { await api.storage.local.set({ scans: (await get()).filter((x) => x.id !== d.id) }); return send(); }
      if (d.__plx === 'upd' && d.scan) { const s = await get(); const i = s.findIndex((x) => x.id === d.scan.id); if (i >= 0) { s[i] = d.scan; await api.storage.local.set({ scans: s }); } }
      if (d.__plx === 'cmd' && d.rid) api.runtime.sendMessage({ __plbg: 'cmd', rid: d.rid, cmd: d.cmd, req: d.req }).catch((err) => window.postMessage({ __plx: 'ev', rid: d.rid, data: { type: 'error', msg: String(err && err.message || err) } }, location.origin));
    } catch (err) { /* */ }
  });
  api.runtime.onMessage.addListener(async (m) => {
    if (!m || m.__plpwa !== 'ev') return;
    if (m.data && m.data.type === 'done' && m.data.scan) {
      const s = await get(); s.unshift(m.data.scan); await api.storage.local.set({ scans: s.slice(0, 40) });
    }
    window.postMessage({ __plx: 'ev', rid: m.rid, data: m.data }, location.origin);
  });
  document.documentElement.setAttribute('data-pl-ext', '0.7.1');
  send();
})();
