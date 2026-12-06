(() => {
  const form = document.getElementById('configForm');
  const listEl = document.getElementById('articleList');
  const adminBox = document.getElementById('adminBox');
  const devInfo = document.getElementById('devInfo');
  let list = [];

  const cfg = FWStore.getConfig();
  if (FWStore.isConfigured()) {
    devInfo.textContent = `Aktuell: ${cfg.role === 'kasse' ? 'Kasse' : 'Anzeige'} ${cfg.deviceNo}`;
    const back = document.getElementById('backLink');
    back.href = cfg.role === 'kasse' ? './input.html' : './output.html';
    back.hidden = false;
  }

  // Gerät starten: nur mit Datenbankverbindung und gültigem Code
  document.querySelectorAll('.start button').forEach(b =>
    b.addEventListener('click', async () => {
      if (!window.FWSync) { alert('Firebase noch nicht geladen.'); return; }
      const key = `${b.dataset.role}-${b.dataset.no}`;
      let codes;
      try {
        codes = await Promise.race([
          FWSync.getDeviceCodes(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('Zeitüberschreitung')), 8000))
        ]);
      } catch (e) {
        alert('Keine Verbindung zur Datenbank. Start nicht möglich.');
        return;
      }
      if (!codes[key]) { alert('Für dieses Gerät ist kein Code festgelegt (Admin-Bereich).'); return; }
      const input = prompt('Gerätecode eingeben:');
      if (input === null) return;
      if (input.trim() !== codes[key]) { alert('Falscher Code.'); return; }
      const nameIn = prompt('Gerätename (z. B. iPad Theke):', cfg.deviceName || '');
      if (nameIn === null) return;
      const deviceName = nameIn.trim();
      // Name sofort in die Datenbank schreiben (max. 3 s warten)
      try {
        await Promise.race([
          FWSync.heartbeat(b.dataset.role, +b.dataset.no, deviceName),
          new Promise(res => setTimeout(res, 3000))
        ]);
      } catch { /* Heartbeat der Zielseite schreibt erneut */ }
      FWStore.saveConfig({ role: b.dataset.role, deviceNo: +b.dataset.no, deviceName });
      location.href = b.dataset.role === 'kasse' ? './input.html' : './output.html';
    })
  );

  // Gerätecodes im Admin-Bereich
  const codeEl = document.getElementById('codeList');
  const DEVICES = [
    ['kasse-1', 'Kasse 1'], ['kasse-2', 'Kasse 2'], ['kasse-3', 'Kasse 3'],
    ['ausgabe-1', 'Anzeige 1'], ['ausgabe-2', 'Anzeige 2'], ['ausgabe-3', 'Anzeige 3']
  ];
  let codes = {};
  let codesLoaded = false;
  const newCode = () => {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return String(a[0] % 1000000).padStart(6, '0');
  };
  const renderCodes = () => {
    codeEl.innerHTML = '';
    DEVICES.forEach(([key, label]) => {
      const row = document.createElement('div');
      row.className = 'code-row';
      const lbl = document.createElement('span');
      lbl.textContent = label;
      const inp = document.createElement('input');
      inp.type = 'text'; inp.inputMode = 'numeric'; inp.maxLength = 6;
      inp.placeholder = '6 Ziffern'; inp.value = codes[key] || '';
      const save = async () => {
        codes[key] = inp.value;
        try {
          await FWSync.saveDeviceCode(key, inp.value);
          inp.style.outline = '';
        } catch (e) {
          inp.style.outline = '2px solid #e74c3c';
          alert('Code konnte nicht gespeichert werden: ' + e.message);
        }
      };
      inp.addEventListener('input', () => {
        inp.value = inp.value.replace(/\D/g, '').slice(0, 6);
        if (inp.value.length === 6 || inp.value === '') save();
      });
      const gen = document.createElement('button');
      gen.type = 'button'; gen.textContent = 'Neu';
      gen.addEventListener('click', () => { inp.value = newCode(); save(); });
      row.append(lbl, inp, gen);
      codeEl.appendChild(row);
    });
  };
  const loadCodes = async () => {
    if (!window.FWSync) { codeEl.textContent = 'Firebase noch nicht geladen.'; return; }
    try {
      codes = await FWSync.getDeviceCodes();
      codesLoaded = true;
      renderCodes();
    } catch {
      codeEl.textContent = 'Codes konnten nicht geladen werden (keine Verbindung).';
    }
  };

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

  // Verbundene Geräte anzeigen (online = Heartbeat jünger als 2 Minuten)
  const deviceEl = document.getElementById('deviceList');
  let devices = [];
  let devSub = null;
  const renderDevices = () => {
    deviceEl.innerHTML = '';
    const now = Date.now();
    DEVICES.forEach(([key, label]) => {
      const d = devices.find(x => `${x.role}-${x.no}` === key);
      const online = !!d && now - d.lastSeen < 120000;
      const row = document.createElement('div');
      row.className = 'dev' + (online ? ' on' : '');
      const dot = document.createElement('span');
      dot.className = 'dot';
      const name = document.createElement('span');
      name.textContent = label + (d && d.name ? ` – ${d.name}` : '');
      const seen = document.createElement('span');
      seen.className = 'seen';
      seen.textContent = d
        ? (online ? 'online' : 'offline') + ' · ' + new Date(d.lastSeen).toLocaleString('de-DE')
        : 'noch nie verbunden';
      row.append(dot, name, seen);
      deviceEl.appendChild(row);
    });
  };
  const startDevices = () => {
    if (devSub) return;
    const run = () => {
      renderDevices();
      devSub = FWSync.subscribeDevices(list => { devices = list; renderDevices(); });
      setInterval(renderDevices, 30000);
    };
    if (window.FWSync) run();
    else window.addEventListener('fwsync-ready', run, { once: true });
  };

  // Alle Gerätenamen zurücksetzen
  document.getElementById('resetNames').addEventListener('click', async () => {
    if (!window.FWSync) { alert('Firebase noch nicht geladen.'); return; }
    if (!confirm('Alle Gerätenamen wirklich zurücksetzen?')) return;
    try {
      await Promise.race([
        FWSync.resetDeviceNames(),
        new Promise((_, rej) => setTimeout(() => rej(new Error('Zeitüberschreitung')), 8000))
      ]);
      // Lokalen Namen dieses Geräts ebenfalls entfernen
      const c = FWStore.getConfig();
      delete c.deviceName;
      FWStore.saveConfig(c);
      alert('Gerätenamen zurückgesetzt.');
    } catch (e) {
      alert('Fehler: ' + e.message);
    }
  });

  // Bestellhistorie löschen
  document.getElementById('clearOrders').addEventListener('click', async e => {
    if (!window.FWSync) { alert('Firebase noch nicht geladen.'); return; }
    if (!confirm('Die KOMPLETTE Bestellhistorie wird unwiderruflich gelöscht und die Nummern starten neu bei A001. Fortfahren?')) return;
    if (!confirm('Wirklich sicher?')) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await FWSync.clearOrders();
      alert('Bestellhistorie gelöscht.');
    } catch (err) {
      alert('Fehler: ' + err.message);
    } finally {
      btn.disabled = false;
    }
  });

  // Administration entsperren
  document.getElementById('unlock').addEventListener('click', async () => {
    if (!await FWStore.requireAdmin()) return;
    adminBox.hidden = false;
    list = FWStore.getArticles();
    render();
    startDevices();
    loadCodes();
  });

  // Verbindungstest (ungeschützt)
  document.getElementById('dbTest').addEventListener('click', async () => {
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
