import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, memoryLocalCache,
  collection, addDoc, doc, getDoc, getDocs, getDocsFromServer, getDocFromServer, updateDoc, setDoc,
  query, where, limit, writeBatch, onSnapshot, serverTimestamp,
  runTransaction, deleteField, enableNetwork
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBuE-KeZGKqCTkjwq8BIETcGflsuLzWcfA",
  authDomain: "ordering-adb7e.firebaseapp.com",
  projectId: "ordering-adb7e",
  storageBucket: "ordering-adb7e.firebasestorage.app",
  messagingSenderId: "1067929869424",
  appId: "1:1067929869424:web:50b997ab6135610b1ce8b5"
};

const app = initializeApp(firebaseConfig);
// Long-Polling-Autodetect: stabiler bei iOS/WLAN-Proxys; Fallback auf Memory-Cache bei IndexedDB-Problemen
let db;
try {
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    experimentalAutoDetectLongPolling: true
  });
} catch (e) {
  console.error('Persistenter Cache nicht verfügbar:', e);
  db = initializeFirestore(app, {
    localCache: memoryLocalCache(),
    experimentalAutoDetectLongPolling: true
  });
}
// Verbindung nach Netzwechsel/Rückkehr in die App erneut aufbauen
const reconnect = () => enableNetwork(db).catch(() => {});
window.addEventListener('online', reconnect);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') reconnect();
});

const ordersCol = collection(db, 'orders');
const devicesCol = collection(db, 'devices');
const deviceId = (role, no) => `${role}-${no}`;
const articlesDoc = doc(db, 'config', 'articles');
const settingsDoc = doc(db, 'config', 'settings');
const counterDoc = doc(db, 'counters', 'orders');

const isDemo = () => localStorage.getItem('fw-kasse-articles-real') !== '1';

// Format: Buchstabe + 3 Ziffern (A001 ... A999, B001 ...)
const fmtNo = n =>
  String.fromCharCode(65 + (Math.floor((n - 1) / 999) % 26)) + String(((n - 1) % 999) + 1).padStart(3, '0');

window.FWSync = {
  // Eindeutige, fortlaufende Bestellnummer (benötigt Verbindung)
  async nextOrderNo() {
    const n = await runTransaction(db, async tx => {
      const snap = await tx.get(counterDoc);
      const v = (snap.exists() ? snap.data().value : 0) + 1;
      tx.set(counterDoc, { value: v });
      return v;
    });
    return fmtNo(n);
  },

  // Komplette Bestellhistorie löschen und Nummernzähler zurücksetzen
  async clearOrders() {
    for (;;) {
      const snap = await getDocsFromServer(query(ordersCol, limit(400)));
      if (snap.empty) break;
      const batch = writeBatch(db);
      snap.docs.forEach(d => batch.delete(d.ref));
      await batch.commit();
    }
    await setDoc(counterDoc, { value: 0 });
  },

  // Nicht awaiten: offline löst das Promise erst bei Verbindung auf
  sendOrder(order) {
    if (isDemo()) return Promise.resolve(null); // Training: nie protokollieren
    return addDoc(ordersCol, { ...order, status: 'open', created: serverTimestamp() });
  },

  // Offene/verschobene Bestellungen einer Anzeige live empfangen (ohne Composite-Index)
  subscribe(display, callback) {
    const q = query(ordersCol, where('display', '==', display));
    return onSnapshot(q, snap => {
      const list = snap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(o => o.status === 'open' || o.status === 'postponed');
      list.sort((a, b) =>
        (a.created?.toMillis?.() ?? Date.now()) - (b.created?.toMillis?.() ?? Date.now()));
      callback(list);
    }, err => console.error('Firestore:', err));
  },

  setStatus(id, status) {
    return updateDoc(doc(db, 'orders', id), { status });
  },

  // Gerät als aktiv melden (auch im Trainingsmodus); name = zuletzt verwendeter Gerätename
  heartbeat(role, no, name) {
    const data = { role, no, lastSeen: serverTimestamp() };
    if (name) data.name = name;
    return setDoc(doc(db, 'devices', deviceId(role, no)), data, { merge: true });
  },

  // Alle gespeicherten Gerätenamen löschen
  async resetDeviceNames() {
    const snap = await getDocs(devicesCol);
    await Promise.all(snap.docs.map(d => updateDoc(d.ref, { name: deleteField() })));
  },

  // Aktive Geräte live empfangen
  subscribeDevices(callback) {
    return onSnapshot(devicesCol, snap => {
      callback(snap.docs.map(d => {
        const x = d.data();
        return { role: x.role, no: x.no, name: x.name || '', lastSeen: x.lastSeen?.toMillis?.() ?? Date.now() };
      }));
    }, err => console.error('Firestore:', err));
  },

  // Verbindungstest: schreibt eine Testbestellung (Status 'cancelled', erscheint nicht im Ausgabeterminal)
  test() {
    return addDoc(ordersCol, {
      items: [{ name: 'TEST', count: 1 }], pfand: [], total: 0,
      status: 'cancelled', created: serverTimestamp()
    });
  },

  // Artikelliste zentral speichern
  saveArticles(list) {
    return setDoc(articlesDoc, { list, updated: serverTimestamp() });
  },

  // Artikelliste live empfangen (callback bekommt Array oder null)
  subscribeArticles(callback) {
    return onSnapshot(articlesDoc, snap => {
      const d = snap.exists() ? snap.data() : null;
      callback(d && Array.isArray(d.list) ? d.list : null);
    }, err => console.error('Firestore:', err));
  },

  // Zentrale Einstellungen (Admin-PIN-Hash)
  async getSettings() {
    const snap = await getDoc(settingsDoc);
    return snap.exists() ? snap.data() : null;
  },
  saveAdminPin(pinHash) {
    return setDoc(settingsDoc, { pinHash, updated: serverTimestamp() }, { merge: true });
  },

  // Gerätecodes (nur live vom Server, kein Cache; wirft Fehler bei fehlender Verbindung)
  async getDeviceCodes() {
    const snap = await getDocFromServer(settingsDoc);
    return (snap.exists() && snap.data().deviceCodes) || {};
  },
  saveDeviceCodes(deviceCodes) {
    return setDoc(settingsDoc, { deviceCodes, updated: serverTimestamp() }, { merge: true });
  },
  // Einzelnen Gerätecode direkt speichern (leer = Code löschen)
  saveDeviceCode(key, code) {
    return setDoc(settingsDoc, { deviceCodes: { [key]: code }, updated: serverTimestamp() }, { merge: true });
  },
};

window.dispatchEvent(new Event('fwsync-ready'));