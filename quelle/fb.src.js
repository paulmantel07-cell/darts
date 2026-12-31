// Quelle von fb.js. Bauen: npm i firebase esbuild && npx esbuild fb.src.js --bundle --minify --format=esm --outfile=fb.js
import { initializeApp } from 'firebase/app';
import { initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, inMemoryPersistence, EmailAuthProvider, reauthenticateWithCredential, updatePassword, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from 'firebase/auth';
import { getFirestore, collection, doc, setDoc, updateDoc, deleteDoc, getDocFromServer, getDocsFromServer, onSnapshot, query, where, orderBy, serverTimestamp, Timestamp, writeBatch, limit } from 'firebase/firestore';
export function start(cfg) {
  // Eigener App-Name: Die Anmeldung hier ist von der in Vorratsmaster getrennt.
  const app = initializeApp(cfg, 'darts'), auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] }), fs = getFirestore(app);
  // at: Zeitpunkt der Anmeldung in Sekunden, bleibt beim Erneuern des Tokens gleich
  const u = async x => x && { uid: x.uid, mail: x.email || '', at: await x.getIdTokenResult().then(r => +r.claims.auth_time || 0).catch(() => 0) }, D = (c, id) => doc(fs, c, id);
  return {
    onUser: cb => onAuthStateChanged(auth, async x => { const r = await u(x); if (auth.currentUser?.uid === x?.uid) cb(r); }),
    login: (m, p) => signInWithEmailAndPassword(auth, m, p).then(r => u(r.user)),
    register: (m, p) => createUserWithEmailAndPassword(auth, m, p).then(r => u(r.user)),
    logout: () => signOut(auth),
    changePin: (old, neu) => reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(auth.currentUser.email, old)).then(() => updatePassword(auth.currentUser, neu)).then(() => auth.currentUser.getIdToken(true)).then(() => u(auth.currentUser)),
    // Neue Anmeldungen: Anfrage in dartsJoin, Code in dartsCodes (liest nur der Admin)
    join: (uid, o) => setDoc(D('dartsJoin', uid), { ...o, n: 0, guess: '', ready: false, t: serverTimestamp() }),
    mine: (uid, cb, err) => onSnapshot(D('dartsJoin', uid), s => { if (!s.metadata.hasPendingWrites && !s.metadata.fromCache) cb(s.data() || null); }, err),
    guess: (uid, n, guess) => updateDoc(D('dartsJoin', uid), { n, guess }),
    joins: (cb, err) => onSnapshot(query(collection(fs, 'dartsJoin'), orderBy('t', 'desc'), limit(20)), s => cb(s.docs.map(d => ({ ...d.data(), id: d.id, t: d.data({ serverTimestamps: 'estimate' }).t?.toMillis?.() || 0 }))), err),
    codes: (cb, err) => onSnapshot(collection(fs, 'dartsCodes'), s => cb(s.docs.map(d => ({ id: d.id, code: d.data().code, t: d.data({ serverTimestamps: 'estimate' }).t?.toMillis?.() || 0 }))), err),
    code: (id, code) => { const b = writeBatch(fs); b.set(D('dartsCodes', id), { code, t: serverTimestamp() }); b.update(D('dartsJoin', id), { ready: true, n: 0, guess: '' }); return b.commit(); },
    unjoin: id => { const b = writeBatch(fs); b.delete(D('dartsJoin', id)); b.delete(D('dartsCodes', id)); return b.commit(); },
    // Neues PIN-Konto anlegen, ohne die eigene Anmeldung zu verlieren
    aside: async (m, p) => { const b = initializeApp(cfg, 'neu' + Date.now()), r = await createUserWithEmailAndPassword(initializeAuth(b, { persistence: inMemoryPersistence }), m, p); return r.user.uid; },
    swap: (pid, o, c) => { const b = writeBatch(fs); b.update(D('dartsRoster', pid), o); if (c) b.update(D('dartsConfig', 'main'), c); return b.commit(); },
    lock: async () => { const keep = +(await auth.currentUser.getIdTokenResult(true)).claims.auth_time; await updateDoc(D('dartsConfig', 'main'), { lock: true, lockT: serverTimestamp(), keep }); return keep; },
    hello: (sid, o) => setDoc(D('dartsAdmins', sid), { ...o, t: serverTimestamp() }),
    admins: (cb, err) => onSnapshot(query(collection(fs, 'dartsAdmins'), orderBy('t', 'desc'), limit(20)), s => cb(s.docs.map(d => ({ ...d.data(), id: d.id, t: d.data({ serverTimestamps: 'estimate' }).t?.toMillis?.() || 0 }))), err),
    log: (id, o) => setDoc(D('dartsLog', id), { ...o, t: serverTimestamp() }),
    logs: (n, cb, err) => onSnapshot(query(collection(fs, 'dartsLog'), orderBy('t', 'desc'), limit(n)), s => cb(s.docs.map(d => ({ ...d.data(), id: d.id, t: d.data({ serverTimestamps: 'estimate' }).t?.toMillis?.() || 0 }))), err),
    beat: (pid, o) => setDoc(D('dartsOnline', pid), { ...o, t: serverTimestamp() }),
    online: (cb, err) => onSnapshot(collection(fs, 'dartsOnline'), s => cb(s.docs.map(d => ({ ...d.data(), id: d.id, t: d.data({ serverTimestamps: 'estimate' }).t?.toMillis?.() || 0 }))), err),
    set: (c, id, o) => setDoc(D(c, id), o, { merge: true }), update: (c, id, o) => updateDoc(D(c, id), o), del: (c, id) => deleteDoc(D(c, id)),
    one: (c, id) => getDocFromServer(D(c, id)).then(d => d.data() || null),
    write: (id, o) => setDoc(D('dartsData', id), { ...o, u: serverTimestamp() }),
    approve: r => { const b = writeBatch(fs); b.update(D('dartsRoster', r.pid), { uid: r.id, mail: r.mail }); b.delete(D('dartsResets', r.id)); return b.commit(); },
    conf: (cb, err) => onSnapshot(D('dartsConfig', 'main'), s => cb(s.data() || null, s.metadata.fromCache), err),
    all: (c, cb, err) => onSnapshot(collection(fs, c), s => cb(s.docs.map(d => ({ ...d.data(), id: d.id })), s.metadata.fromCache), err),
    old: uid => getDocsFromServer(collection(fs, 'users', uid, 'darts')).then(s => s.docs.map(d => ({ id: d.id, v: d.data().v }))),
    listen: (since, cb, err) => onSnapshot(query(collection(fs, 'dartsData'), where('u', '>', Timestamp.fromMillis(since)), orderBy('u')),
      s => cb(s.docs.map(d => ({ id: d.id, v: d.data().v, u: d.data().u?.toMillis() || 0, by: d.data().by, pending: d.metadata.hasPendingWrites })), s.metadata.fromCache), err)
  };
}
