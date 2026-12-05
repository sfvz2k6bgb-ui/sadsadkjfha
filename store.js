const CFG_KEY = 'fw-kasse-config';
const ART_KEY = 'fw-kasse-articles';
const DEMO_KEY = 'fw-kasse-articles-real'; // '1' = echte Daten aus Firebase im Cache
const SESSION_KEY = 'fw-admin-ok';
const ORDER_KEY = 'fw-kasse-orders';
const PINHASH_KEY = 'fw-kasse-pinhash'; // Cache des zentralen PIN-Hashes
const defaults = { role: '', deviceNo: 1 };

const getConfig = () => {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(CFG_KEY) || '{}') };
  } catch {
    return { ...defaults };
  }
};

const saveConfig = cfg => localStorage.setItem(CFG_KEY, JSON.stringify(cfg));

// Demo-Daten (Training) – nur wenn keine echten Daten gecacht sind
const getTemplate = () =>
  JSON.parse(JSON.stringify(typeof DEMO_ARTICLES !== 'undefined' ? DEMO_ARTICLES : []));

const isDemo = () => localStorage.getItem(DEMO_KEY) !== '1';

const getArticles = () => {
  if (!isDemo()) {
    try {
      const stored = JSON.parse(localStorage.getItem(ART_KEY) || 'null');
      if (Array.isArray(stored)) return stored;
    } catch { /* ignore */ }
  }
  return getTemplate();
};

// Lokaler Cache für echte Daten
const saveArticles = list => {
  localStorage.setItem(ART_KEY, JSON.stringify(list));
  localStorage.setItem(DEMO_KEY, '1');
};
const resetArticles = () => {
  localStorage.removeItem(ART_KEY);
  localStorage.removeItem(DEMO_KEY);
};

const getOrders = () => {
  try {
    const stored = JSON.parse(localStorage.getItem(ORDER_KEY) || 'null');
    if (Array.isArray(stored)) return stored;
  } catch { /* ignore */ }
  return [];
};

const saveOrders = orders => localStorage.setItem(ORDER_KEY, JSON.stringify(orders));
const resetOrders = () => localStorage.removeItem(ORDER_KEY);

const sha256 = async s => {
  if (!window.crypto || !crypto.subtle) {
    alert('Die PIN-Funktion braucht HTTPS oder localhost.');
    throw new Error('crypto.subtle nicht verfügbar');
  }
  return [...new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
    .map(b => b.toString(16).padStart(2, '0')).join('');
};

const waitSync = (ms = 4000) => new Promise(res => {
  if (window.FWSync) return res(true);
  window.addEventListener('fwsync-ready', () => res(true), { once: true });
  setTimeout(() => res(false), ms);
});

// Zentralen PIN-Hash laden (offline: letzter Cache)
const refreshPin = async () => {
  if (!await waitSync()) return;
  try {
    const s = await Promise.race([
      FWSync.getSettings(),
      new Promise((_, rej) => setTimeout(rej, 4000))
    ]);
    if (s && s.pinHash) localStorage.setItem(PINHASH_KEY, s.pinHash);
  } catch { /* offline: Cache nutzen */ }
};

// Admin-Zugang von jedem Gerät per zentraler PIN
const requireAdmin = async () => {
  if (sessionStorage.getItem(SESSION_KEY) === '1') return true;
  await refreshPin();
  const hash = localStorage.getItem(PINHASH_KEY);
  if (hash) {
    const input = prompt('Admin-PIN eingeben:');
    if (input === null) return false;
    try {
      if (await sha256(input) !== hash) { alert('Falsche PIN.'); return false; }
    } catch { return false; }
  }
  sessionStorage.setItem(SESSION_KEY, '1');
  return true;
};

const setAdminPin = async pin => {
  const hash = await sha256(pin);
  await FWSync.saveAdminPin(hash);
  localStorage.setItem(PINHASH_KEY, hash);
};

const openAdmin = () => { location.href = './index.html'; };

const isConfigured = () => ['kasse', 'ausgabe'].includes(getConfig().role);

const isAdminAuthorized = () =>
  !isConfigured() || !getConfig().adminPin || sessionStorage.getItem(SESSION_KEY) === '1';

// Heartbeat: meldet dieses Gerät regelmäßig an die Datenbank
const startHeartbeat = () => {
  const cfg = getConfig();
  if (!isConfigured()) return;
  const beat = () => window.FWSync && FWSync.heartbeat(cfg.role, cfg.deviceNo, cfg.deviceName).catch(() => {});
  if (window.FWSync) beat();
  else window.addEventListener('fwsync-ready', beat, { once: true });
  setInterval(beat, 60000);
};

// Zentrale Artikelliste aus Firestore übernehmen (Push an alle Geräte)
const startArticleSync = () => {
  const run = () => FWSync.subscribeArticles(remote => {
    if (!remote) return;
    const next = JSON.stringify(remote);
    if (!isDemo() && next === localStorage.getItem(ART_KEY)) return;
    saveArticles(remote);
    location.reload();
  });
  if (window.FWSync) run();
  else window.addEventListener('fwsync-ready', run, { once: true });
};

// Banner für Trainingsmodus
const showDemoBanner = () => {
  if (!isDemo()) return;
  const b = document.createElement('div');
  b.textContent = 'BEISPIELDATEN – TRAINING (keine Protokollierung)';
  b.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:200;background:#c0392b;color:#fff;' +
    'text-align:center;font-weight:bold;font-size:12px;padding:2px;pointer-events:none';
  document.body.appendChild(b);
};

window.FWStore = {
  getConfig, saveConfig, getArticles, saveArticles,
  getTemplate, resetArticles, openAdmin, isAdminAuthorized, isConfigured,
  getOrders, saveOrders, resetOrders,
  logout: () => sessionStorage.removeItem(SESSION_KEY),
  startHeartbeat, startArticleSync,
  isDemo, showDemoBanner,
  requireAdmin, setAdminPin,
};

// Global list of articles
window.articles = getArticles();