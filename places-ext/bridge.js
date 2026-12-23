/* Places libres – relais (monde isolé) sur sncf-connect.com : enregistre les sondages et fait le lien page ↔ extension. */
(() => {
  const api = typeof browser !== 'undefined' ? browser : chrome;
  window.addEventListener('message', async (e) => {
    if (e.source !== window || !e.data) return;
    const d = e.data;
    if (d.__pl === 'save' && d.scan) {
      try {
        const got = await api.storage.local.get('scans');
        const scans = (got && got.scans) || [];
        const i = scans.findIndex((x) => x.id === d.scan.id);
        if (i >= 0) scans[i] = d.scan; else scans.unshift(d.scan);
        await api.storage.local.set({ scans: scans.slice(0, 40) });
      } catch (err) { /* stockage indisponible */ }
      return;
    }
    if (d.__pl === 'hello') { api.runtime.sendMessage({ __plbg: 'hello', ready: !!d.ready }).catch(() => {}); return; }
    if (d.__pl === 'ev') api.runtime.sendMessage({ __plbg: 'ev', rid: d.rid, data: d.data }).catch(() => {});
  });
  api.runtime.onMessage.addListener((m) => {
    if (m && m.__plcmd) window.postMessage({ __pl: 'cmd', rid: m.rid, cmd: m.cmd, req: m.req }, location.origin);
  });
})();
