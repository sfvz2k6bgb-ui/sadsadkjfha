(() => {
  const form = document.getElementById('configForm');
  const listEl = document.getElementById('articleList');
  const adminBox = document.getElementById('adminBox');
  const devInfo = document.getElementById('devInfo');
  let list = [];

  const cfg = FWStore.getConfig();
  if (FWStore.isConfigured()) {
    devInfo.textContent = `Aktuell: ${cfg.role === 'kasse' ? 'Kasse' : 'Anzeige'} ${cfg.deviceNo}`;
  }

  // Gerät starten: Rolle speichern und zur passenden Seite wechseln
  document.querySelectorAll('.start button').forEach(b =>
    b.addEventListener('click', () => {
      FWStore.saveConfig({ role: b.dataset.role, deviceNo: +b.dataset.no });
      location.href = b.dataset.role === 'kasse' ? './input.html' : './output.html';
    })
  );

  // Artikelliste zeichnen
  const render = () => {
    listEl.innerHTML = '';
    list.forEach((a, i) => {
      const row = document.createElement('div');
      row.className = 'art-row';
      if (a.separator) {
        row.innerHTML = '<hr>';
      } else {
        const name = document.createElement('input');
        name.dataset.f = 'name';
        name.placeholder = 'Name';
        name.value = a.name || '';
        name.addEventListener('input', () => { a.name = name.value; });
        row.appendChild(name);

        [['price', 'Preis'], ['pfand', 'Pfand']].forEach(([f, ph]) => {
          const inp = document.createElement('input');
          inp.type = 'number'; inp.step = '0.01'; inp.min = '0';
          inp.placeholder = ph; inp.value = a[f] ?? 0;
          inp.addEventListener('input', () => { a[f] = parseFloat(inp.value) || 0; });
          row.appendChild(inp);
        });

        // Kassen K1-K3 (Mehrfachauswahl)
        [1, 2, 3].forEach(n => {
          const t = document.createElement('button');
          t.type = 'button'; t.textContent = 'K' + n;
          t.className = 'tg' + ((a.registers || []).includes(n) ? ' on' : '');
          t.addEventListener('click', () => {
            const r = new Set(a.registers || []);
            r.has(n) ? r.delete(n) : r.add(n);
            a.registers = [...r].sort();
            t.classList.toggle('on');
          });
          row.appendChild(t);
        });
        // Anzeige A1-A3 (genau eine)
        [1, 2, 3].forEach(n => {
          const t = document.createElement('button');
          t.type = 'button'; t.textContent = 'A' + n;
          t.className = 'tg' + (a.display === n ? ' on' : '');
          t.addEventListener('click', () => { a.display = n; render(); });
          row.appendChild(t);
        });
      }
      const mk = (txt, fn) => {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = txt;
        b.addEventListener('click', fn);
        row.appendChild(b);
      };
      mk('↑', () => move(i, -1));
      mk('↓', () => move(i, 1));
      mk('✕', () => { list.splice(i, 1); render(); });
      listEl.appendChild(row);
    });

    const bar = document.createElement('div');
    bar.className = 'art-bar';
    const add = (txt, fn) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = txt;
      b.addEventListener('click', fn);
      bar.appendChild(b);
    };
    add('+ Artikel', () => {
      list.push({ name: '', price: 0, pfand: 0, registers: [1, 2, 3], display: 1 });
      render();
    });
    add('+ Trennlinie', () => { list.push({ separator: true }); render(); });
    listEl.appendChild(bar);
  };

  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    render();
  };

  // Administration entsperren
  document.getElementById('unlock').addEventListener('click', async () => {
    if (!await FWStore.requireAdmin()) return;
    adminBox.hidden = false;
    list = FWStore.getArticles();
    render();
  });

  // Verbindungstest
  document.getElementById('dbTest').addEventListener('click', async () => {
    if (!await FWStore.requireAdmin()) return;
    if (!window.FWSync) { alert('Firebase noch nicht geladen.'); return; }
    try {
      await Promise.race([
        FWSync.test(),
        new Promise((_, rej) => setTimeout(() => rej(new Error('Zeitüberschreitung (offline oder Regeln prüfen)')), 8000))
      ]);
      alert('Verbindung OK: Testdokument wurde geschrieben.');
    } catch (e) {
      alert('Fehler: ' + e.message);
    }
  });

  // Speichern: zentral in Firestore, danach lokal
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!window.FWSync) { alert('Firebase noch nicht geladen.'); return; }
    const clean = list.filter(a => a.separator || (a.name && a.name.trim()));
    try {
      const pin = form.adminPin.value.trim();
      if (pin) await FWStore.setAdminPin(pin);
      await FWSync.saveArticles(clean);
      FWStore.saveArticles(clean);
      form.adminPin.value = '';
      alert('Gespeichert.');
    } catch (err) {
      alert('Fehler beim Speichern: ' + err.message);
    }
  });
})();
