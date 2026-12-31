// Quelle von fb.js. Bauen: npm i firebase esbuild && npx esbuild fb.src.js --bundle --minify --format=esm --outfile=fb.js
import { initializeApp } from 'firebase/app';
import { initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, EmailAuthProvider, reauthenticateWithCredential, updatePassword, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from 'firebase/auth';
import { getFirestore, collection, doc, setDoc, updateDoc, deleteDoc, getDocFromServer, getDocsFromServer, onSnapshot, query, where, orderBy, serverTimestamp, Timestamp, writeBatch } from 'firebase/firestore';
export function start(cfg) {
  // Eigener App-Name: Die Anmeldung hier ist von der in Vorratsmaster getrennt.
  const app = initializeApp(cfg, 'darts'), auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] }), fs = getFirestore(app);
  const u = x => x && { uid: x.uid, mail: x.email || '' }, D = (c, id) => doc(fs, c, id);
  return {
    onUser: cb => onAuthStateChanged(auth, x => cb(u(x))),
    login: (m, p) => signInWithEmailAndPassword(auth, m, p).then(r => u(r.user)),
    register: (m, p) => createUserWithEmailAndPassword(auth, m, p).then(r => u(r.user)),
    logout: () => signOut(auth),
    changePin: (old, neu) => reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(auth.currentUser.email, old)).then(() => updatePassword(auth.currentUser, neu)),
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
      s => cb(s.docs.map(d => ({ id: d.id, v: d.data().v, u: d.data().u?.toMillis() || 0, pending: d.metadata.hasPendingWrites })), s.metadata.fromCache), err)
  };
}
