const listEl = document.getElementById('orderList');
const eur = v => v.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });

function render(orders) {
  listEl.textContent = '';
  if (!orders.length) {
    listEl.innerHTML = '<div class="empty">Keine Bestellungen vorhanden.</div>';
    return;
  }
  orders.forEach((o, n) => {
    const el = document.createElement('div');
    el.className = 'order';
    const lines = (o.items || []).map(i => `${i.count}x ${i.name}`).join(', ');
    const pf = (o.pfand || []).map(p => `${p.count}x ${p.text}`).join(', ');
    const details = document.createElement('div');
    details.className = 'details';
    details.textContent =
      `${o.status === 'postponed' ? '⏸ ' : ''}Nr. ${o.orderNo ?? '?'}: ${lines}${pf ? ' | ' + pf : ''} – ${eur(o.total || 0)}`;
    const actions = document.createElement('div');
    actions.className = 'actions';
    [['Verarbeiten', 'done'], ['Verschieben', 'postponed'], ['Stornieren', 'cancelled']].forEach(([txt, st]) => {
      const b = document.createElement('button');
      b.textContent = txt;
      b.addEventListener('click', () => {
        if (st === 'cancelled' && !confirm('Bestellung wirklich stornieren?')) return;
        FWSync.setStatus(o.id, st).catch(console.error);
      });
      actions.appendChild(b);
    });
    el.append(details, actions);
    listEl.appendChild(el);
  });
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