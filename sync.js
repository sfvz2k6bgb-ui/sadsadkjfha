import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, addDoc, doc, getDoc, getDocs, getDocFromServer, updateDoc, setDoc, query, where, onSnapshot, serverTimestamp,
  runTransaction, deleteField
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
// Offline-Cache: Bestellungen werden bei fehlendem Netz später gesendet
const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});
const ordersCol = collection(db, 'orders');
const devicesCol = collection(db, 'devices');
const deviceId = (role, no) => `${role}-${no}`;
const articlesDoc = doc(db, 'config', 'articles');
const settingsDoc = doc(db, 'config', 'settings');
const counterDoc = doc(db, 'counters', 'orders');

const isDemo = () => localStorage.getItem('fw-kasse-articles-real') !== '1';

window.FWSync = {
  // Eindeutige, fortlaufende Bestellnummer (benötigt Verbindung)
  nextOrderNo() {
    return runTransaction(db, async tx => {
      const snap = await tx.get(counterDoc);
      const n = (snap.exists() ? snap.data().value : 0) + 1;
      tx.set(counterDoc, { value: n });
      return n;
    });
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