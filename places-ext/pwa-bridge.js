/* Places libres – relais (monde isolé) sur l'appli : lui transmet l'historique des sondages de l'extension. */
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
    } catch (err) { /* */ }
  });
  document.documentElement.setAttribute('data-pl-ext', '0.1');
  send();
})();
