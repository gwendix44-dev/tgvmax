/* Places libres – arrière-plan : relaie les demandes de l'appli vers un onglet SNCF Connect (ouvert au besoin, en arrière-plan),
   puis renvoie la progression et le résultat à l'onglet de l'appli. */
const api = typeof browser !== 'undefined' ? browser : chrome;
const routes = new Map();      // rid → onglet de l'appli
const ready = new Set();       // onglets SNCF Connect où le panneau est prêt
const waiting = [];            // résolutions en attente d'un onglet prêt

api.runtime.onMessage.addListener((m, sender) => {
  if (!m) return;
  const tab = sender && sender.tab && sender.tab.id;
  if (m.__plbg === 'hello' && tab != null) { ready.add(tab); while (waiting.length) waiting.shift()(tab); return; }
  if (m.__plbg === 'ev') {
    const to = routes.get(m.rid);
    if (to != null) api.tabs.sendMessage(to, { __plpwa: 'ev', rid: m.rid, data: m.data }).catch(() => {});
    if (m.data && (m.data.type === 'done' || m.data.type === 'error')) routes.delete(m.rid);
    return;
  }
  if (m.__plbg === 'cmd' && tab != null) { handle(m, tab); }
});
api.tabs.onRemoved.addListener((id) => ready.delete(id));

async function sncfTab() {
  const open = await api.tabs.query({ url: 'https://www.sncf-connect.com/*' }).catch(() => []);
  const hit = open.find((t) => ready.has(t.id));
  if (hit) return hit.id;
  const created = open[0] ? open[0] : await api.tabs.create({ url: 'https://www.sncf-connect.com/', active: false });
  if (open[0]) api.tabs.reload(open[0].id).catch(() => {});
  return await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('SNCF Connect ne répond pas. Ouvre sncf-connect.com dans Firefox Nightly puis réessaie.')), 25000);
    waiting.push((id) => { clearTimeout(to); resolve(id); });
  }).catch((e) => { throw e; }) || created.id;
}

async function handle(m, pwaTab) {
  routes.set(m.rid, pwaTab);
  try {
    const tab = await sncfTab();
    await api.tabs.sendMessage(tab, { __plcmd: true, rid: m.rid, cmd: m.cmd, req: m.req });
  } catch (e) {
    api.tabs.sendMessage(pwaTab, { __plpwa: 'ev', rid: m.rid, data: { type: 'error', msg: e.message } }).catch(() => {});
    routes.delete(m.rid);
  }
}
