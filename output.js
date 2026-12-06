const listEl = document.getElementById('orderList');
const pendingEl = document.getElementById('pending');
const eur = v => v.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const MAX = 5;

// Manuelle Reihenfolge (IDs) je Anzeige
const orderKey = () => 'fw-order-seq-' + FWStore.getConfig().deviceNo;
const loadSeq = () => { try { return JSON.parse(localStorage.getItem(orderKey()) || '[]'); } catch { return []; } };
let lastOrders = [];

function sorted(orders) {
  const seq = loadSeq();
  const pos = id => { const i = seq.indexOf(id); return i < 0 ? Infinity : i; };
  return orders.map((o, n) => ({ o, n }))
    .sort((a, b) => (pos(a.o.id) - pos(b.o.id)) || (a.n - b.n))
    .map(x => x.o);
}

function moveRight(id) {
  const ids = sorted(lastOrders).map(o => o.id);
  const i = ids.indexOf(id);
  if (i < 0 || i >= ids.length - 1) return;
  [ids[i], ids[i + 1]] = [ids[i + 1], ids[i]];
  localStorage.setItem(orderKey(), JSON.stringify(ids));
  render(lastOrders);
}

function line(parent, count, text) {
  const l = document.createElement('div');
  l.className = 'line';
  const n = document.createElement('span');
  n.className = 'n';
  n.textContent = count + 'x';
  const t = document.createElement('span');
  t.textContent = text;
  l.append(n, t);
  parent.appendChild(l);
}

function btn(cls, sym, label, fn) {
  const b = document.createElement('button');
  b.className = cls;
  b.type = 'button';
  b.append(sym);
  if (label) {
    const s = document.createElement('small');
    s.textContent = label;
    b.appendChild(s);
  }
  b.addEventListener('click', fn);
  return b;
}

function render(orders) {
  lastOrders = orders;
  listEl.textContent = '';
  const list = sorted(orders);
  if (!list.length) {
    listEl.innerHTML = '<div class="empty">Keine Bestellungen vorhanden.</div>';
    pendingEl.hidden = true;
    return;
  }
  list.slice(0, MAX).forEach(o => {
    const el = document.createElement('div');
    el.className = 'ticket' + (o.status === 'postponed' ? ' postponed' : '');
    const h = document.createElement('h3');
    h.textContent = `${o.status === 'postponed' ? '⏸ ' : ''}Nr. ${o.orderNo ?? '?'}`;
    const body = document.createElement('div');
    body.className = 'body';
    (o.items || []).forEach(i => line(body, i.count, i.name));
    if ((o.pfand || []).length) {
      const pf = document.createElement('div');
      pf.className = 'pf';
      o.pfand.forEach(p => line(pf, p.count, p.text));
      body.appendChild(pf);
    }
    const sum = document.createElement('div');
    sum.className = 'sum';
    sum.textContent = eur(o.total || 0);
    const btns = document.createElement('div');
    btns.className = 'btns';
    btns.append(
      btn('b-ok', '✔', '', () => FWSync.setStatus(o.id, 'done').catch(console.error)),
      btn('b-next', '➜', '', () => moveRight(o.id)),
      btn('b-stop', '⛔', 'Storno', () => {
        if (confirm('Bestellung wirklich stornieren?')) FWSync.setStatus(o.id, 'cancelled').catch(console.error);
      })
    );
    el.append(h, body, sum, btns);
    listEl.appendChild(el);
  });
  const rest = list.length - MAX;
  pendingEl.hidden = rest <= 0;
  pendingEl.textContent = `+${rest} weitere`;
}

document.getElementById('settingsBtn').addEventListener('click', FWStore.openAdmin);

const cfg = FWStore.getConfig();
if (!FWStore.isConfigured()) {
  location.replace('./index.html');
} else if (cfg.role !== 'ausgabe') {
  location.replace('./input.html');
} else {
  document.getElementById('title').firstChild.textContent = `Ausgabe ${cfg.deviceNo} – Bestellungen `;
  const start = () => FWSync.subscribe(cfg.deviceNo, render);
  if (window.FWSync) start();
  else window.addEventListener('fwsync-ready', start, { once: true });
  FWStore.showDemoBanner();
  FWStore.startHeartbeat();
  FWStore.startArticleSync();
}