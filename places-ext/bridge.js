/* Places libres – relais (monde isolé) sur sncf-connect.com : enregistre les sondages dans le stockage de l'extension. */
(() => {
  const api = typeof browser !== 'undefined' ? browser : chrome;
  window.addEventListener('message', async (e) => {
    if (e.source !== window || !e.data || e.data.__pl !== 'save' || !e.data.scan) return;
    try {
      const sc = e.data.scan;
      const got = await api.storage.local.get('scans');
      const scans = (got && got.scans) || [];
      const i = scans.findIndex((x) => x.id === sc.id);
      if (i >= 0) scans[i] = sc; else scans.unshift(sc);
      await api.storage.local.set({ scans: scans.slice(0, 40) });
    } catch (err) { /* stockage indisponible */ }
  });
})();
