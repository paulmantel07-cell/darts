{
const $ = q => document.querySelector(q), app = $('#app'), dlg = $('#dlg');
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const f1 = n => (Math.round(n * 10) / 10).toFixed(1).replace('.', ','), pc = n => Math.round(n) + ' %';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const L = E.label;

/* ================= Speicher: sofort im Browser, mit Konto zusätzlich online ================= */
let DV = 0;
const DB = { players: {}, matches: {}, votes: {}, tours: {} }, KINDS = Object.keys(DB);
const wipe = () => { for (const k of KINDS) DB[k] = {}; };
let cfgS = { caller: true, lang: 'en', sound: true, wide: true, input: 'board', last: {} }, full = false;
try { const c = JSON.parse(localStorage.getItem('wl1') || '{}'); for (const k of KINDS) Object.assign(DB[k], c[k]); Object.assign(cfgS, JSON.parse(localStorage.getItem('wl1s') || '{}')); } catch {}
const local = () => { try { DV++; localStorage.setItem('wl1', JSON.stringify(DB)); full = false; } catch { full = true; note('Speicher voll: Das konnte nicht gespeichert werden.'); } };
const saveS = () => { try { localStorage.setItem('wl1s', JSON.stringify(cfgS)); } catch {} };
function put(kind, id, val) {
  if (kind === 'matches' && val && !val.by) val.by = C.pid;
  if (val) DB[kind][id] = val; else delete DB[kind][id];
  local(); mark(kind + '/' + id); saveC(); later(2500);
}

/* ================= Online: alle Geräte teilen sich eine Datenbank in Firebase =================
   dartsRoster/{pid}  Nutzerliste für die Anmeldung · dartsConfig/main  wer Admin ist · dartsResets/{uid}  PIN-Anfragen
   dartsData/{players_ID | matches_ID} = { v: JSON oder null (gelöscht), u: Serverzeit, by: Spieler, fin: fertig }
   Die Rechte setzt Firebase durch (firestore.rules), die Prüfungen hier blenden nur Knöpfe aus.
   C.q[spieler] merkt sich, was dieser Spieler auf diesem Gerät noch hochladen muss. */
const CFG = { apiKey: 'AIzaSyD1VGUBvS3QiCmi8G-uXzCM6vtAXhfibAM', authDomain: 'vorratsmasteclaude.firebaseapp.com', projectId: 'vorratsmasteclaude', storageBucket: 'vorratsmasteclaude.firebasestorage.app', messagingSenderId: '212471932839', appId: '1:212471932839:web:4240770aa0bae180c03882' };
let C = { pid: null, adm: false, last: 0, q: {}, g: 0 }, fb = null, user, conf, roster = null, resets = [], unsub = null, unres = null, net = 'warten', cerr = '', busy = false, ft = 0, flushing = false, known = new Map(), setupU = null;
try { C = { ...C, ...JSON.parse(localStorage.getItem('wl1g') || '{}') }; } catch {}
// Einmal alles neu laden, um zu wissen, welche Spiele schon vor der Bestätigungspflicht auf dem Server lagen
if (C.v !== 2) { C.v = 2; C.last = 0; C.old = Object.fromEntries(Object.values(DB.matches).filter(m => m.t0 < Date.UTC(2026, 11, 31, 23)).map(m => [m.id, 1])); }
const saveC = () => { try { localStorage.setItem('wl1g', JSON.stringify(C)); } catch {} };
const Q = () => C.q[C.pid] ||= {}, mark = k => { Q()[k] = Date.now() + Math.random(); }, waiting = k => Object.values(C.q).some(q => q[k]);
const later = ms => { clearTimeout(ft); ft = setTimeout(flush, ms); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const typing = () => /INPUT|SELECT/.test(document.activeElement?.tagName || '');
const okId = /^[a-z0-9]{6,24}$/, inUse = p => !!p?.uid;
/* Trainieren darf jeder nur für sich selbst: Trainings und Spiele mit nur einem Menschen gehören dem angemeldeten Nutzer. */
const humans = l => l.filter(p => !p.bot), forOther = (mode, l) => { const h = humans(l); return M[mode].tr ? h.some(p => p.id !== C.pid) : h.length === 1 && h[0].id !== C.pid; };
const canEdit = m => !forOther(m.mode, m.pl) && (C.adm || (m.by === C.pid && (!m.done || Date.now() - m.t1 < 480000)));
const adminName = () => roster?.[conf?.admin]?.name || 'dem Admin';
/* Fremde Daten prüfen: Außer in Namen (werden immer maskiert) sind keine HTML-Zeichen erlaubt. */
const safe = (v, k) => typeof v === 'string' ? k === 'name' || !/[<>"'&`]/.test(v) : !v || typeof v !== 'object' || Object.entries(v).every(([a, b]) => !/[<>"'&`]/.test(a) && safe(b, a));
const num = (x, a, b) => Number.isFinite(x) && x >= a && x <= b;
const plOk = l => Array.isArray(l) && l.every(p => p && typeof p.id === 'string' && p.id.length < 40 && typeof p.name === 'string' && p.name.length <= 40), oOk = o => o && typeof o === 'object' && Object.values(o).every(x => typeof x !== 'number' || num(x, 0, 9999));
function check(kind, id, v) {
  if (kind === 'votes') return /^[a-z0-9]{6,24}-[a-z0-9]{6,24}$/.test(id) && v?.id === id && safe(v) && v.m + '-' + v.p === id && typeof v.ok === 'boolean' && typeof v.h === 'string' && v.h.length < 40;
  if (kind === 'tours') return okId.test(id) && v?.id === id && safe(v) && typeof v.name === 'string' && v.name.length <= 40 && ['ko', 'rr'].includes(v.kind) && TMODES.includes(v.mode) && oOk(v.o) && plOk(v.pl) && num(v.pl.length, 3, 16) && v.pl.every(p => okId.test(p.id)) && new Set(v.pl.map(p => p.id)).size === v.pl.length && num(v.t0, 0, 1e14) && (!v.wo || typeof v.wo === 'object');
  if (!okId.test(id) || v?.id !== id || !safe(v)) return false;
  if (kind === 'players') return typeof v.name === 'string' && v.name.length <= 40 && num(v.t ?? 0, 0, 1e14) && (!v.photo || /^data:image\/[a-z]+;base64,/.test(v.photo));
  if (!Object.hasOwn(M, v.mode) || !Array.isArray(v.pl) || !num(v.pl.length, 1, 16) || typeof v.d !== 'string' || !num(v.t0, 0, 1e14) || !num(v.t1, 0, 1e14)) return false;
  if (v.w != null && !(Number.isInteger(v.w) && num(v.w, -1, v.pl.length - 1))) return false;
  if (!v.o || typeof v.o !== 'object' || !Object.values(v.o).every(x => typeof x !== 'number' || num(x, 0, 9999))) return false;
  if (!v.pl.every(p => p && typeof p.id === 'string' && p.id.length < 40 && typeof p.name === 'string' && (p.start == null || num(p.start, 0, 9999)))) return false;
  try { return !!E.replay(v); } catch { return false; }
}
function status() {
  if (net === 'recht') return 'Firebase lehnt den Zugriff ab. Sind die neuen Regeln eingetragen?';
  const n = Object.keys(Q()).length;
  if (net === 'ok' && !n && !C.neu) return 'Alles online gesichert.';
  return navigator.onLine === false ? `Kein Internet. ${n ? 'Neue Einträge werden später hochgeladen.' : 'Der Abgleich läuft weiter, sobald du online bist.'}` : net === 'fehler' ? 'Der Abgleich klappt gerade nicht und wird wiederholt. Deine Spiele sind auf diesem Gerät gespeichert.' : 'Wird abgeglichen …';
}
const showStatus = () => { const e = $('#cst2'); if (e) e.textContent = status(); };
const redraw = () => { showStatus(); if (view !== 'game' && !dlg.open && !typing()) render(); };
const netErr = e => { net = e?.code === 'permission-denied' ? 'recht' : 'fehler'; showStatus(); };
async function cloud() {
  if (fb) return fb;
  fb = (await import('./fb.js')).start(CFG);
  fb.onUser(u => { user = u; verify(); }); watch(); return fb;
}
function watch() {
  cerr = ''; const bad = e => { cerr = e?.code === 'permission-denied' ? 'recht' : 'fehler'; if (!C.pid) redraw(); else netErr(e); };
  fb.conf((c, cached) => { if (cached && !c) return; conf = c; verify(); }, bad);
  fb.all('dartsRoster', (l, cached) => {
    if (cached && !l.length) return;
    roster = {}; for (const p of l) if (okId.test(p.id) && typeof p.name === 'string' && p.name.length <= 40 && safe(p)) roster[p.id] = p;
    verify();
  }, bad);
}
/* Passt die Anmeldung noch zur Nutzerliste? */
function verify() {
  if (busy || user === undefined || conf === undefined || !roster) return;
  if (C.wait) {
    if (user?.uid === C.wait.uid && roster[C.wait.pid]?.uid === user.uid) { const p = C.wait.pid; delete C.wait; note('Deine neue PIN ist freigegeben.'); return enter(p); }
    if (!user || user.uid !== C.wait.uid) { delete C.wait; saveC(); }
  }
  if (C.join) {
    if (!user || user.uid !== C.join.uid) { unm?.(); unm = null; J = null; delete C.join; saveC(); }
    else if (roster[C.join.pid]?.uid === user.uid) { const j = C.join; delete C.join; enter(j.pid); if (j.me && !DB.players[j.pid]) put('players', j.pid, j.me); return; }
    else watchMine();
  }
  if (C.pid) {
    const own = user && conf && user.uid === conf.owner, out = kicked(), ok = user && !out && (own || roster[C.pid]?.uid === user.uid);
    if (!ok) { if (user && !Object.values(C.q).some(q => Object.keys(q).length)) { wipe(); C.last = 0; local(); } leaveUser(); note(out ? 'Der Admin hat alle Anmeldungen vorübergehend gesperrt.' : user ? 'Deine Anmeldung gilt nicht mehr. Bitte melde dich neu an.' : 'Bitte melde dich an.'); if (user) fb.logout().catch(() => {}); return; }
    if (conf?.admin && C.ap !== conf.admin) { C.ap = conf.admin; saveC(); }
    const a = !!(own || conf?.admin === C.pid); if (a !== C.adm) { C.adm = a; saveC(); }
    if (!unsub) { listen(); beat(true); }
    if (C.adm) { watchJoins(); tidyJoins(); watchAdmins(); }
    if (C.adm && !unres) unres = fb.all('dartsResets', l => { resets = l.filter(r => roster[r.pid]); redraw(); }, () => { unres = null; });
  }
  redraw();
}
function stop() { unsub?.(); unsub = null; unres?.(); unres = null; resets = []; unj?.(); unc?.(); unj = unc = null; una?.(); una = null; admins = []; joins = []; codes = null; }
function leaveUser() { stop(); clearTimeout(bt); C.pid = null; C.adm = false; saveC(); if (dlg.open) dlg.close(); view = 'home'; su = null; render(); }
function enter(pid) {
  stop(); C.pid = pid; C.adm = !!conf && (conf.admin === pid || user?.uid === conf.owner);
  if (!C.g) { // Spiele aus der Zeit vor der gemeinsamen Datenbank
    if (C.adm) C.neu = 1; else if (pList().length) { try { localStorage.setItem('wl1alt', localStorage.getItem('wl1')); } catch {} wipe(); local(); }
    C.g = 1; C.last = 0;
  }
  A.p = pid; su = null; saveC(); if (dlg.open) dlg.close(); view = 'home'; verify(); render();
}
function listen() {
  unsub?.(); known = new Map(); net = 'warten';
  unsub = fb.listen(Math.max(0, C.last - 60000), take, e => { unsub = null; netErr(e); });
}
function take(docs, cached) {
  if (cached) return;
  let ch = false; const seen = new Set();
  for (const d of docs) {
    if (d.pending || known.get(d.id) === d.u) continue;
    const i = d.id.indexOf('_'), kind = d.id.slice(0, i), id = d.id.slice(i + 1), k = kind + '/' + id; if (!KINDS.includes(kind)) continue;
    let v; try { v = d.v ? JSON.parse(d.v) : null; } catch { continue; }
    if (v && kind === 'matches' && v.d === '') v = null;
    if (v && !check(kind, id, v)) continue;
    if (v && d.by && (kind === 'matches' || kind === 'tours')) v.by = d.by; // zählt, was Firebase geprüft hat
    if (kind === 'matches') { if (v && d.u < CUT) (C.old ||= {})[id] = 1; else if (C.old) delete C.old[id]; }
    const mine = DB[kind][id];
    if (C.neu) { seen.add(k); if (mine && (!v || (kind === 'matches' && mine.d.length > v.d.length))) { mark(k); continue; } }
    else if (waiting(k)) { known.set(d.id, 0); continue; }
    known.set(d.id, d.u); C.last = Math.max(C.last, d.u);
    if (v ? !same(v, mine) : mine) { if (v) DB[kind][id] = v; else delete DB[kind][id]; ch = true; }
  }
  if (C.neu) { for (const kind of KINDS) for (const id of Object.keys(DB[kind])) if (!seen.has(kind + '/' + id)) { if (kind === 'matches' && !DB.matches[id].by) DB.matches[id].by = C.pid; mark(kind + '/' + id); } delete C.neu; ch = true; }
  net = 'ok'; if (ch) local(); saveC(); if (Object.keys(Q()).length) later(300);
  if (ch && view === 'game') { const m = DB.matches[G.id]; if (m && m.d !== G.c.d && !G.S.visit.length) openGame(G.id); }
  if (ch) redraw(); else showStatus();
}
async function send(kind, id) {
  const v = DB[kind][id], key = kind + '_' + id;
  if (kind === 'matches') {
    if (v && !v.d) return; // noch kein Dart geworfen
    if (v) return fb.write(key, { v: JSON.stringify(v), by: v.by || C.pid, fin: !!v.done });
    if (C.adm) return fb.write(key, { v: null, by: C.pid, fin: true });
    if (known.has(key)) return fb.write(key, { v: JSON.stringify({ id, d: '' }), by: C.pid, fin: true });
    return;
  }
  if (kind === 'votes' || kind === 'tours') return fb.write(key, v ? { v: JSON.stringify(v), by: kind === 'votes' ? v.p : v.by, fin: false } : { v: null, by: C.pid, fin: true });
  if (!v) { await fb.write(key, { v: null, by: id, fin: true }); fb.del('dartsOnline', id).catch(() => {}); return fb.del('dartsRoster', id); }
  await fb.write(key, { v: JSON.stringify(v), by: id, fin: false });
  const r = { name: v.name, av: v.av || 'fuchs', col: v.col }; return C.adm ? fb.set('dartsRoster', id, { ...r, t: v.t || 0 }) : fb.update('dartsRoster', id, r);
}
async function flush() {
  const pid = C.pid; if (flushing || !fb || !user || !unsub || C.neu || !pid) return;
  flushing = true; let bad = false; const q = Q();
  for (const k of Object.keys(q)) {
    const m = q[k], [kind, id] = k.split('/');
    try { await send(kind, id); if (q[k] === m) delete q[k]; net = 'ok'; }
    catch (e) {
      if (e?.code !== 'permission-denied') { bad = true; netErr(e); break; }
      // Diese eine Änderung ist nicht erlaubt: Stand vom Server zurückholen.
      try { const d = await fb.one('dartsData', kind + '_' + id), v = d?.v ? JSON.parse(d.v) : null; if (v && v.d !== '' && check(kind, id, v)) DB[kind][id] = v; else delete DB[kind][id]; delete q[k]; local(); note('Diese Änderung darf nur ' + adminName() + ' machen.'); redraw(); }
      catch (x) { bad = true; netErr(x); break; }
    }
    saveC(); if (C.pid !== pid) break;
  }
  flushing = false; saveC(); showStatus(); if (C.pid && Object.keys(Q()).length) later(bad ? 30000 : 2500);
}

/* ---------- Admin-Geräte und Notfall ----------
   Jedes Gerät, das als Admin angemeldet ist, trägt sich in dartsAdmins/{sid} ein.
   Notfall: conf.lock sperrt alle Anmeldungen, die neuer als conf.lockT sind. Admin bleibt nur die Anmeldung conf.keep.
   Das Besitzer-Konto (E-Mail) kommt immer rein, damit man sich nicht selbst aussperren kann. */
let admins = [], una = null;
const locked = () => conf?.lock === true, isOwner = () => !!user && user.uid === conf?.owner;
const kicked = () => locked() && !isOwner() && !!user?.at && user.at !== conf.keep && (C.pid === conf.admin || user.at * 1000 > (conf.lockT?.toMillis?.() ?? conf.lockT ?? Infinity));
const device = () => { const a = navigator.userAgent; return (/iPhone/.test(a) ? 'iPhone' : /iPad/.test(a) ? 'iPad' : /Android/.test(a) ? /Mobile/.test(a) ? 'Android-Handy' : 'Android-Tablet' : /Windows/.test(a) ? 'Windows-PC' : /Mac OS/.test(a) ? 'Mac' : /Linux/.test(a) ? 'Linux-PC' : 'Unbekanntes Gerät') + (/Edg\//.test(a) ? ', Edge' : /Firefox\//.test(a) ? ', Firefox' : /SamsungBrowser/.test(a) ? ', Samsung Internet' : /Chrome\//.test(a) ? ', Chrome' : /Safari\//.test(a) ? ', Safari' : ''); };
function hello() {
  if (!C.adm || !user || navigator.onLine === false) return;
  if (!C.sid || C.sat !== user.at) { if (C.sid) fb.del('dartsAdmins', C.sid).catch(() => {}); C.sid = uid() + uid(); C.sat = user.at; C.since = Date.now(); saveC(); logA('Admin angemeldet', DB.players[C.pid]?.name || ''); }
  flushLog();
  fb.hello(C.sid, { uid: user.uid, dev: device(), since: C.since, mail: isOwner() }).catch(() => {});
}
function watchAdmins() { if (!una) { hello(); una = fb.admins(l => { admins = l.filter(a => typeof a.dev === 'string' && Number.isFinite(a.since)); redraw(); }, () => { una = null; }); } }
const others = () => admins.filter(a => a.id !== C.sid), strange = () => others().filter(a => !(C.ok || []).includes(a.id));
const devLine = a => `<b>${esc(a.dev.slice(0, 60))}</b><span class="mut sm">Angemeldet ${ago(a.since)}${a.mail === true ? ', mit E-Mail' : ''} · ${Date.now() - a.t < 150000 ? 'gerade aktiv' : 'zuletzt aktiv ' + ago(a.t)}</span>`;
function guard() {
  if (locked()) return `<section class="ask"><h2>Notfall-Sperre ist aktiv</h2><p style="margin:6px 0 12px">Niemand kann sich neu anmelden. Wer schon angemeldet war, kann weiterspielen. Leg eine neue Admin-PIN fest, um die Sperre aufzuheben. Die alte PIN gilt dann nicht mehr.</p><button class="red" data-unlock>Neue PIN festlegen und entsperren</button></section>`;
  const s = strange(); if (!s.length) return '';
  return `<section class="ask"><h2>${s.length === 1 ? 'Ein weiterer Admin ist angemeldet' : s.length + ' weitere Admins sind angemeldet'}</h2>${s.map(a => `<div class="jn">${devLine(a)}<div class="row"><button data-mine="${esc(a.id)}">Das bin ich</button></div></div>`).join('')}${panic()}</section>`;
}
const panic = () => `<button class="red" data-panic style="width:100%;min-height:58px;margin-top:12px">Notfall: Andere Admins abmelden und alles sperren</button>`;
function adminDevices() {
  const l = others().filter(a => !strange().includes(a));
  return `<section><h2>Admin-Geräte</h2><div class="jn">${`<b>${esc(device())}</b><span class="mut sm">Dieses Gerät${isOwner() ? ', mit E-Mail' : ''}</span>`}</div>${l.map(a => `<div class="jn">${devLine(a)}</div>`).join('')}${locked() || strange().length ? '' : `<p class="mut" style="margin-top:12px">Stimmt etwas nicht? Der Notfall-Knopf meldet alle anderen Admins ab und sperrt neue Anmeldungen, bis du sie wieder freigibst.</p>${panic()}`}</section>`;
}
/* Neues PIN-Konto für den Admin. Das alte Konto verliert damit sofort jeden Zugriff. */
async function adminPin(pin, patch) {
  const pid = conf.admin, mail = mailFor(pid), id = await fb.aside(mail, secret(pin)), own = isOwner();
  await fb.swap(pid, { uid: id, mail }, patch); roster[pid] = { ...roster[pid], uid: id, mail }; if (patch) conf = { ...conf, ...patch };
  if (!own) { stop(); user = await fb.login(mail, secret(pin)); }
}

/* ---------- Neue Anmeldungen mit Code ----------
   Neue Nutzer (und Nutzer ohne PIN) stellen eine Anfrage. Das Gerät des Admins erzeugt dazu einen Code, den nur er sieht.
   Firebase prüft ihn: 5 Versuche, 30 Minuten gültig. */
let joins = [], codes = null, unj = null, unc = null, unm = null, J = null, jerr = '';
const CODEMS = 18e5, making = new Set();
const openJoins = () => joins.filter(j => typeof j.name === 'string' && okId.test(j.pid) && !inUse(roster?.[j.pid]));
const joinName = j => roster?.[j.pid]?.name || j.name.slice(0, 18);
function newCode(id) {
  if (making.has(id)) return; making.add(id);
  const code = String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000);
  return fb.code(id, code).catch(() => note('Der Code konnte nicht erstellt werden.')).finally(() => making.delete(id));
}
function tidyJoins() {
  if (!codes || !C.adm || !roster) return;
  for (const j of joins) {
    if (inUse(roster[j.pid]) || Date.now() - j.t > 864e5) { if (!making.has(j.id)) { making.add(j.id); if (roster[j.pid]?.uid === j.id) logA('Neuer Nutzer beigetreten', joinName(j), 'join' + j.id); fb.unjoin(j.id).catch(() => {}).finally(() => making.delete(j.id)); } }
    else if (!j.ready) newCode(j.id);
    else if (!codes[j.id]) setTimeout(() => { if (C.adm && codes && !codes[j.id] && joins.some(x => x.id === j.id && x.ready)) newCode(j.id); }, 4000);
  }
}
function watchJoins() {
  if (unj) return;
  unj = fb.joins(l => { joins = l; tidyJoins(); redraw(); }, () => { unj = null; onerr = true; });
  unc = fb.codes(l => { codes = Object.fromEntries(l.map(c => [c.id, c])); tidyJoins(); redraw(); }, () => { unc = null; });
}
function watchMine() {
  if (unm || !C.join) return;
  unm = fb.mine(C.join.uid, d => {
    if (!C.join) return;
    if (!d) { if (J && !busy) { dropJoin(); note(adminName() + ' hat die Anfrage abgelehnt oder sie ist abgelaufen.'); } return; }
    if (J && d.ready && d.n === 0 && J.n) jerr = 'Du hast einen neuen Code bekommen. Frag noch einmal nach.';
    const f = !J || J.ready !== d.ready || J.n !== d.n; J = d; if (f && !busy && !C.pid) redraw();
  }, () => { unm = null; });
}
function dropJoin() { unm?.(); unm = null; J = null; jerr = ''; delete C.join; saveC(); fb.logout().catch(() => {}); render(); }
async function askJoin(pid, name, pin, me) {
  const mail = mailFor(pid); user = await fb.register(mail, secret(pin));
  await fb.join(user.uid, { pid, name, mail });
  C.join = { pid, uid: user.uid, mail, me }; J = null; jerr = ''; saveC(); dlg.close(); watchMine(); render();
}
async function useCode() {
  const c = $('#jc').value.replace(/\D/g, ''), j = C.join; if (c.length !== 6) throw { msg: 'Der Code hat 6 Ziffern.' };
  if (!J?.ready) throw { msg: 'Es gibt noch keinen Code.' }; if (J.n >= 5) throw { msg: 'Zu viele Versuche.' };
  const n = J.n + 1; await fb.guess(j.uid, n, c); J = { ...J, n };
  try {
    if (j.me) { const r = { name: j.me.name, av: j.me.av, col: j.me.col, t: j.me.t, uid: j.uid, mail: j.mail }; await fb.set('dartsRoster', j.pid, r); roster[j.pid] = { ...r, id: j.pid }; }
    else { await fb.update('dartsRoster', j.pid, { uid: j.uid, mail: j.mail }); roster[j.pid] = { ...roster[j.pid], uid: j.uid, mail: j.mail }; }
  } catch (e) {
    if (e?.code !== 'permission-denied') throw e;
    jerr = n >= 5 ? '' : `Der Code stimmt nicht oder ist abgelaufen. Noch ${5 - n} ${5 - n === 1 ? 'Versuch' : 'Versuche'}.`; busy = false; $('#jc').blur(); render(); throw { msg: jerr };
  }
  unm?.(); unm = null; J = null; jerr = ''; delete C.join; enter(j.pid); if (j.me) { put('players', j.pid, j.me); render(); later(300); }
}
function joinGate(box) {
  const a = esc(adminName()), nm = esc(C.join.me?.name || roster[C.join.pid]?.name || ''), cancel = '<button type="button" class="ghost" data-unjoin>Abbrechen</button>';
  if (!J?.ready) return box(`<h2>Fast geschafft, ${nm}</h2><p class="mut" role="status" style="margin:8px 0 18px">Deine Anfrage ist bei ${a}. Sobald ${a} die App öffnet, bekommt er oder sie dort einen 6-stelligen Code für dich. Sag am besten kurz Bescheid. Hier geht es dann automatisch weiter.</p>${cancel}`);
  if (J.n >= 5) return box(`<h2>Zu viele Versuche</h2><p class="mut" role="status" style="margin:8px 0 18px">Bitte ${a} im Admin-Fenster um einen neuen Code. Danach kannst du es hier noch einmal versuchen.</p>${cancel}`);
  return box(`<h2>Code eingeben</h2><p class="mut" style="margin:8px 0 14px">${a} sieht im Admin-Fenster einen 6-stelligen Code für ${nm}. Frag danach und gib ihn hier ein. Er gilt 30 Minuten.</p><form id="jf" novalidate><label for="jc" class="sm mut">Code</label><input id="jc" class="pin" inputmode="numeric" maxlength="7" autocomplete="one-time-code">${alertP.replace('></p>', '>' + jerr + '</p>')}<div class="row"><button class="red gr">Bestätigen</button>${cancel}</div></form>`);
}
function joinList() {
  const l = openJoins(); if (!l.length) return '';
  return `<section class="ask"><h2>Neue Anmeldungen</h2><p class="mut" style="margin:6px 0">Gib den Code nur Leuten, die du kennst, am besten persönlich oder am Telefon. Ohne Code kommt niemand rein.</p>${l.map(j => { const c = codes?.[j.id], old = c && Date.now() - c.t > CODEMS, no = j.n >= 5; return `<div class="jn"><div class="row sp"><b>${esc(joinName(j))}</b><span class="mut sm">${ago(j.t)}</span></div>${roster[j.pid] ? '<span class="mut sm">Übernimmt einen Nutzer, den es schon gibt</span>' : ''}<span class="cd ${old || no ? 'off' : ''}">${c && j.ready ? c.code.slice(0, 3) + ' ' + c.code.slice(3) : '… …'}</span><span class="mut sm">${no ? 'Gesperrt nach 5 falschen Versuchen' : old ? 'Abgelaufen' : j.n ? `${j.n} von 5 Versuchen falsch` : 'Gilt 30 Minuten'}</span><div class="row"><button data-jnew="${esc(j.id)}">Neuer Code</button><button class="ghost" data-jno="${esc(j.id)}">Ablehnen</button></div></div>`; }).join('')}${l.length > 2 ? '<button class="ghost" data-jall style="margin-top:12px">Alle ablehnen</button>' : ''}</section>`;
}

/* ---------- Anmelden ---------- */
const ERR = { 'auth/invalid-credential': 'Das stimmt leider nicht.', 'auth/wrong-password': 'Das stimmt leider nicht.', 'auth/user-not-found': 'Das stimmt leider nicht.', 'auth/too-many-requests': 'Zu viele Versuche. Warte ein paar Minuten.', 'auth/network-request-failed': 'Keine Verbindung zum Internet.', 'unavailable': 'Keine Verbindung zum Internet.', 'auth/operation-not-allowed': 'Neue Konten sind in Firebase gerade ausgeschaltet.', 'auth/admin-restricted-operation': 'Neue Konten sind in Firebase gerade ausgeschaltet.', 'permission-denied': 'Firebase hat das abgelehnt.' };
const tell = t => { const e = $('#ae'); if (e) e.textContent = t; };
async function attempt(f) { if (busy) return; busy = true; tell('Einen Moment …'); try { await f(); busy = false; } catch (e) { busy = false; tell(ERR[e?.code] || e?.msg || 'Das hat nicht geklappt (' + (e?.code || 'unbekannt') + ').'); return; } verify(); }
const isOpen = () => conf?.open !== false && !conf?.lock;
const mailFor = pid => pid + '-' + Math.random().toString(36).slice(2, 10) + '@wurflinie.example.com', secret = pin => 'darts-' + pin;
const pinIn = (id, l, max = 4) => `<label for="${id}" class="sm mut" style="display:block;margin-top:12px">${l}</label><input id="${id}" class="pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="${max}" autocomplete="off" required>`;
const alertP = '<p id="ae" role="alert" style="color:var(--yl);margin:12px 0"></p>';
/* Der Admin darf eine längere PIN nehmen, weil sein Konto mehr kann. */
const newPin = adm => { const a = $('#p1').value; if (!(adm ? /^\d{4,12}$/ : /^\d{4}$/).test(a)) throw { msg: adm ? 'Die PIN braucht 4 bis 12 Ziffern.' : 'Die PIN braucht genau 4 Ziffern.' }; if (a !== $('#p2').value) throw { msg: 'Die beiden PINs sind verschieden.' }; return a; };
const nameOk = n => { if (!n) throw { msg: 'Bitte gib einen Namen ein.' }; if (Object.values(roster).some(p => p.name.toLowerCase() === n.toLowerCase())) throw { msg: 'Diesen Namen gibt es schon. Wähle ihn in der Liste aus.' }; return n; };
function gate() {
  const box = t => `<main class="gate"><div class="hero" style="min-height:300px"><svg viewBox="${VB}" aria-hidden="true">${board()}</svg><h1>Wer steht an der Wurflinie?</h1></div><section>${t}</section></main>`;
  if (cerr === 'recht') { app.innerHTML = box('<h2>Fast fertig</h2><p class="mut" style="margin-top:8px">In Firebase fehlen noch die neuen Regeln für die Darts-App. Trag sie ein und lade die App dann neu.</p>'); return; }
  if (conf === undefined || !roster || user === undefined) { app.innerHTML = box(`<p class="mut" role="status">${navigator.onLine === false || cerr ? 'Zum Anmelden brauchst du Internet.' : 'Nutzer werden geladen …'}</p>`); return; }
  if (!conf) return gateSetup(box);
  if (C.wait) { app.innerHTML = box(`<h2>Warte auf Freigabe</h2><p class="mut" style="margin:8px 0 18px">${esc(adminName())} muss deine neue PIN für ${esc(roster[C.wait.pid]?.name || '')} freigeben. Danach geht es hier automatisch weiter.</p><button class="ghost" data-unwait>Anfrage zurückziehen</button>`); return; }
  if (C.join) { app.innerHTML = joinGate(box); if ($('#jf')) $('#jf').onsubmit = e => { e.preventDefault(); attempt(useCode); }; return; }
  const l = Object.values(roster).sort((a, b) => (a.t || 0) - (b.t || 0));
  app.innerHTML = box(`${locked() ? '<h2>Gerade gesperrt</h2><p class="mut" style="margin-top:8px">Der Admin hat alle Anmeldungen vorübergehend gesperrt. Versuch es später noch einmal.</p><button class="lnk" data-owner>Admin: mit E-Mail anmelden</button>' : ''}<div ${locked() ? 'hidden' : ''}><h2>Nutzer auswählen</h2><div class="pick" style="margin-top:14px">${l.map(p => `<button data-who="${p.id}">${av(p)}${esc(p.name)}</button>`).join('')}${isOpen() ? '<button data-who=""><span class="av" style="display:grid;place-content:center;font-size:26px">+</span>Neu</button>' : ''}</div><button class="lnk" data-owner>Admin: mit E-Mail anmelden</button></div>`);
}
function sheet(h, sub, body, btn, f, extra = '') {
  dlg.innerHTML = `<h2>${h}</h2><p class="mut" style="margin:8px 0 4px">${sub}</p><form id="af" novalidate>${body}${alertP}<div class="row"><button class="red gr">${btn}</button><button type="button" class="ghost gr" data-close>Abbrechen</button></div></form>${extra}`;
  if (!dlg.open) dlg.showModal(); $('#af').onsubmit = e => { e.preventDefault(); attempt(f); }; $('#af input')?.focus();
}
const twoPins = pid => { const a = pid === conf?.admin; return pinIn('p1', a ? 'Neue PIN (4 bis 12 Ziffern, besser 8 oder mehr)' : 'Neue PIN (4 Ziffern)', a ? 12 : 4) + pinIn('p2', 'PIN wiederholen', a ? 12 : 4); };
function pick(pid) {
  const p = roster[pid];
  if (locked()) return note('Alle Anmeldungen sind vorübergehend gesperrt.');
  if (p && !inUse(p) && pid === conf.admin) return note('Bitte unten „Admin: mit E-Mail anmelden“ nutzen und dort die PIN festlegen.');
  if (!inUse(p) && !isOpen()) return note(adminName() + ' lässt gerade keine neuen Anmeldungen zu.');
  if (!p) return sheet('Neuer Nutzer', `Dein Name erscheint für alle in der Nutzerliste. Danach brauchst du einen Code von ${esc(adminName())}.`, '<label for="nn" class="sm mut" style="display:block;margin-top:12px">Name</label><input id="nn" maxlength="18" autocomplete="off">' + pinIn('p1', 'Neue PIN (4 Ziffern)') + pinIn('p2', 'PIN wiederholen'), 'Code anfordern', async () => {
    const n = nameOk($('#nn').value.trim()), pin = newPin(), id = uid(), i = Object.keys(roster).length;
    await askJoin(id, n, pin, { id, name: n, av: Object.keys(AV)[i % 12], col: COL[i % 8], fav: 0, t: Date.now() });
  });
  if (!inUse(p)) return sheet(esc(p.name), `Dieser Nutzer hat noch keine PIN. Leg jetzt eine fest. Danach brauchst du einen Code von ${esc(adminName())}.`, twoPins(pid), 'Code anfordern', () => askJoin(pid, p.name, newPin(), null));
  sheet(esc(p.name), 'Gib deine PIN ein.', pinIn('p1', 'PIN', pid === conf.admin ? 12 : 4), 'Anmelden', async () => {
    const pin = $('#p1').value; if (!(pid === conf.admin ? /^\d{4,12}$/ : /^\d{4}$/).test(pin)) throw { msg: 'Die PIN hat 4 Ziffern.' };
    try { user = await fb.login(p.mail, secret(pin)); } catch (e) { $('#p1').value = ''; throw /credential|password|not-found/.test(e?.code) ? { msg: 'Falsche PIN.' } : e; } enter(pid);
  }, `<button class="lnk" data-forgot="${pid}">PIN zurücksetzen</button>`);
}
function forgot(pid) {
  const own = pid === conf.admin;
  sheet('PIN zurücksetzen', own ? 'Als Admin gibst du die Anfrage selbst frei: auf einem Gerät, auf dem du noch angemeldet bist, oder über „Admin: mit E-Mail anmelden“.' : `Wähle eine neue PIN. Sie gilt, sobald ${esc(adminName())} sie freigegeben hat.`, twoPins(pid), 'Anfrage senden', async () => {
    const pin = newPin(own), mail = mailFor(pid); user = await fb.register(mail, secret(pin)); await fb.set('dartsResets', user.uid, { pid, mail, t: Date.now() });
    C.wait = { pid, uid: user.uid }; saveC(); dlg.close(); render();
  });
}
function owner() {
  sheet('Admin-Anmeldung', 'Nur mit dem Konto, mit dem die App eingerichtet wurde (E-Mail und Passwort von Vorratsmaster).', '<label for="am" class="sm mut" style="display:block;margin-top:12px">E-Mail</label><input id="am" type="email" autocomplete="username"><label for="ap" class="sm mut" style="display:block;margin-top:12px">Passwort</label><input id="ap" type="password" autocomplete="current-password">', 'Anmelden', async () => {
    const u = await fb.login($('#am').value.trim(), $('#ap').value); user = u;
    if (conf && u.uid !== conf.owner) { await fb.logout(); user = null; throw { msg: 'Dieses Konto ist nicht der Admin.' }; }
    if (conf) return enter(conf.admin);
    for (const d of await fb.old(u.uid).catch(() => [])) { const i = d.id.indexOf('_'), kind = d.id.slice(0, i), id = d.id.slice(i + 1); try { const v = JSON.parse(d.v); if (v && DB[kind] && !DB[kind][id] && check(kind, id, v)) DB[kind][id] = v; } catch {} }
    local(); setupU = u; dlg.close(); render();
  });
}
function gateSetup(box) {
  if (!setupU) { app.innerHTML = box('<h2>Einmalig einrichten</h2><p class="mut" style="margin:8px 0 18px">Das macht nur der Admin, am besten auf dem Gerät mit den bisherigen Spielen. Danach können sich alle anmelden.</p><button class="red" data-owner>Als Admin einrichten</button>'); return; }
  const l = pList(), d = l.find(p => /^paul/i.test(p.name)) || l[0];
  app.innerHTML = box(`<h2>Wer ist der Admin?</h2><p class="mut" style="margin:8px 0 14px">${l.length ? `${l.length} Spieler und ${mList().length} Spiele werden übernommen.` : 'Auf diesem Gerät liegen keine Spieler. Hast du eine Sicherung, lies sie zuerst ein.'}</p><form id="sf" novalidate>${l.length ? `<label for="sp" class="sm mut">Dein Nutzer</label><select id="sp">${l.map(p => `<option value="${p.id}" ${p === d ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : '<label for="sn" class="sm mut">Dein Name</label><input id="sn" maxlength="18" value="Paul">'}${pinIn('p1', 'Deine PIN (4 bis 12 Ziffern, besser 8 oder mehr)', 12)}${pinIn('p2', 'PIN wiederholen', 12)}${alertP}<div class="row wrap"><button class="red">Einrichten</button><button type="button" class="ghost" data-imp>Sicherung einlesen</button></div></form><input type="file" id="impf" accept=".json,application/json" hidden>`);
  $('#sf').onsubmit = e => { e.preventDefault(); attempt(async () => {
    const pin = newPin(true); let pid = $('#sp')?.value;
    if (!pid) { const n = $('#sn').value.trim(); if (!n) throw { msg: 'Bitte gib einen Namen ein.' }; pid = uid(); DB.players[pid] = { id: pid, name: n, av: 'fuchs', col: COL[0], fav: 0, t: Date.now() }; local(); }
    const c = { owner: setupU.uid, admin: pid }; await fb.set('dartsConfig', 'main', c); conf = c;
    for (const p of pList()) { const r = { name: p.name, av: p.av || 'fuchs', col: p.col, t: p.t || 0 }; await fb.set('dartsRoster', p.id, r); roster[p.id] = { ...roster[p.id], ...r, id: p.id }; }
    C.g = 0; user = setupU; const m2 = mailFor(pid), id2 = await fb.aside(m2, secret(pin)); await fb.swap(pid, { uid: id2, mail: m2 }); roster[pid] = { ...roster[pid], uid: id2, mail: m2 }; user = await fb.login(m2, secret(pin)); setupU = null; enter(pid);
  }); };
}
const again = () => { if (!fb) return void cloud().catch(() => { cerr = 'fehler'; redraw(); }); if (cerr) watch(); if (C.pid) { verify(); flush(); } showStatus(); };
addEventListener('online', again); addEventListener('offline', redraw);
document.addEventListener('visibilitychange', () => { document.hidden ? flush() : again(); beat(true); awake(); });
document.addEventListener('input', e => { if (e.target.id === 'tn' && su) su.name = e.target.value; });
addEventListener('pointerdown', () => { if (view === 'game') awake(); });
const cache = {};
function stateOf(id) { const m = DB.matches[id], c = cache[id]; if (c && c.d === m.d) return c.S; const S = E.replay(m); cache[id] = { d: m.d, S }; return S; }
const mList = () => Object.values(DB.matches).sort((a, b) => b.t0 - a.t0), pList = () => Object.values(DB.players).sort((a, b) => (b.id === C.pid) - (a.id === C.pid) || a.t - b.t);
const who = p => ({ ...p, ...(DB.players[p.id] || {}), name: DB.players[p.id]?.name || p.name });

/* ================= Figuren ================= */
const COL = ['#e1303f', '#2f7de1', '#f0a51d', '#8b4fd0', '#19a7a0', '#ef6fa8', '#8fbf3a', '#d9dde0'];
const eyes = (y = 33, c = '#171717') => `<circle cx="25" cy="${y}" r="2.6" fill="${c}"/><circle cx="39" cy="${y}" r="2.6" fill="${c}"/>`;
const smile = (y = 41) => `<path d="M26 ${y}q6 6 12 0" fill="none" stroke="#171717" stroke-width="2.2" stroke-linecap="round"/>`;
const face = (skin, x) => `<path d="M10 64q2-14 22-14t22 14z" fill="#33475b"/><circle cx="32" cy="34" r="17" fill="${skin}"/>${x}`;
const AV = {
  fuchs: ['#9ed0c4', '<path d="M12 14l13 9h14l13-9-2 24-18 18-18-18z" fill="#e8702a"/><path d="M14 38l12 1 6 10 6-10 12-1-18 18z" fill="#fff"/><circle cx="32" cy="50" r="3" fill="#171717"/>' + eyes(35)],
  baer: ['#f0c36b', '<circle cx="17" cy="19" r="8" fill="#7a4a2b"/><circle cx="47" cy="19" r="8" fill="#7a4a2b"/><circle cx="32" cy="35" r="20" fill="#8f5a35"/><ellipse cx="32" cy="42" rx="9" ry="7" fill="#e2c09a"/><ellipse cx="32" cy="39" rx="3.4" ry="2.4" fill="#171717"/>' + eyes(31)],
  katze: ['#d9a3c7', '<path d="M13 12l12 9h14l12-9 1 24a20 18 0 0 1-40 0z" fill="#3a3a44"/><circle cx="24" cy="34" r="5" fill="#c9ec5a"/><circle cx="40" cy="34" r="5" fill="#c9ec5a"/><path d="M24 30v8M40 30v8" stroke="#171717" stroke-width="2.4"/><path d="M30 42h4l-2 3z" fill="#ef8fa0"/><path d="M8 40l12 2M8 47l12-2M56 40l-12 2M56 47l-12-2" stroke="#fff" stroke-width="1.3"/>'],
  eule: ['#28456b', '<path d="M14 14q18 8 36 0v26a18 18 0 0 1-36 0z" fill="#a9713f"/><circle cx="24" cy="30" r="9" fill="#fff"/><circle cx="40" cy="30" r="9" fill="#fff"/><circle cx="25" cy="30" r="4.2" fill="#171717"/><circle cx="39" cy="30" r="4.2" fill="#171717"/><path d="M29 36h6l-3 7z" fill="#f0a51d"/><path d="M24 47l4 3 4-3 4 3 4-3" stroke="#e8c79a" stroke-width="2" fill="none"/>'],
  robo: ['#f08a5d', '<path d="M32 6v9" stroke="#445" stroke-width="3"/><circle cx="32" cy="6" r="3.5" fill="#e1303f"/><rect x="12" y="15" width="40" height="33" rx="7" fill="#b8c6d1"/><rect x="17" y="22" width="30" height="13" rx="6" fill="#16303c"/><circle cx="25" cy="28.500" r="3.200" fill="#62f0e0"/><circle cx="39" cy="28.500" r="3.200" fill="#62f0e0"/><path d="M23 41h18" stroke="#16303c" stroke-width="3" stroke-dasharray="3 2"/><rect x="24" y="48" width="16" height="16" fill="#8b9aa6"/>'],
  pirat: ['#5fb0c9', face('#e9b48a', '<path d="M14 28q18-22 36 0z" fill="#171717"/><path d="M12 27h40v4H12z" fill="#e1303f"/><path d="M44 31l-14 0" stroke="#171717" stroke-width="2"/><circle cx="39" cy="34" r="5.500" fill="#171717"/><circle cx="25" cy="35" r="2.600" fill="#171717"/><path d="M20 41q12 20 24 0-6-2-12 1-6-3-12-1z" fill="#4a2c1a"/>')],
  astro: ['#1c2350', '<circle cx="10" cy="12" r="1.500" fill="#fff"/><circle cx="54" cy="16" r="1.500" fill="#fff"/><circle cx="50" cy="6" r="1" fill="#fff"/><path d="M10 64q2-14 22-14t22 14z" fill="#e9edf2"/><circle cx="32" cy="32" r="21" fill="#e9edf2"/><rect x="16" y="20" width="32" height="24" rx="12" fill="#c98b62"/><path d="M20 26q3-4 9-4" stroke="#fff" stroke-width="2.400" fill="none" stroke-linecap="round"/>' + eyes(32) + smile(37)],
  wiki: ['#b9c98e', face('#f3c7a2', '<path d="M8 10q-2 14 10 17l3-7q-8-2-8-10zM56 10q2 14-10 17l-3-7q8-2 8-10z" fill="#f4e8ca"/><path d="M15 29a17 17 0 0 1 34 0z" fill="#8b97a3"/><path d="M13 27h38v5H13zM30 12h4v22h-4z" fill="#c9a24a"/><path d="M17 40q15 32 30 0-7-3-15 1-8-4-15-1z" fill="#c8612a"/>') + eyes(36)],
  koenig: ['#7a2f4d', face('#a9704a', '<path d="M15 23l-2-15 10 7 9-10 9 10 10-7-2 15z" fill="#f2c230"/><circle cx="32" cy="17" r="2.600" fill="#e1303f"/>' + smile(42)) + eyes(34)],
  ninja: ['#d8584f', '<path d="M10 64q2-14 22-14t22 14z" fill="#1d2230"/><circle cx="32" cy="34" r="19" fill="#262c3d"/><path d="M14 28h36v11H14z" fill="#f0c7a0"/><path d="M13 21h38v6H13z" fill="#e1303f"/><path d="M50 22l10-5-3 7 5 4-12-1z" fill="#e1303f"/><path d="M20 30l8 2M44 30l-8 2" stroke="#171717" stroke-width="2.400"/>' + eyes(35)],
  alien: ['#3d2c66', '<ellipse cx="32" cy="32" rx="19" ry="23" fill="#8ed64f"/><ellipse cx="23" cy="31" rx="5" ry="8" fill="#171717" transform="rotate(-20 23 31)"/><ellipse cx="41" cy="31" rx="5" ry="8" fill="#171717" transform="rotate(20 41 31)"/><circle cx="22" cy="28" r="1.500" fill="#fff"/><circle cx="40" cy="28" r="1.500" fill="#fff"/><path d="M28 46q4 3 8 0" stroke="#2c5312" stroke-width="2" fill="none"/>'],
  pilotin: ['#f3d9a0', '<path d="M13 58q-3-44 19-44t19 44z" fill="#6b3420"/>' + face('#f0be96', '<path d="M15 30q4-18 17-18t17 18q-12-9-22-8-6 2-12 8z" fill="#6b3420"/><circle cx="25" cy="34" r="6" fill="#bfe6ef" stroke="#171717" stroke-width="2"/><circle cx="39" cy="34" r="6" fill="#bfe6ef" stroke="#171717" stroke-width="2"/><path d="M31 34h2" stroke="#171717" stroke-width="2"/>' + smile(43)) + eyes(34)]
};
const avSvg = k => { const a = AV[k] || AV.fuchs; return `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M0 0h64v64H0z" fill="${a[0]}"/>${a[1]}</svg>`; };
const av = p => p.photo && /^data:image\/jpeg;base64,[\w+/=]+$/.test(p.photo) ? `<img class="av" alt="" style="--c:${colOf(p)}" src="${p.photo}">` : `<span class="av" style="--c:${colOf(p)}">${avSvg(p.bot ? 'robo' : p.av)}</span>`;
const colOf = p => COL.includes(p.col) ? p.col : '#8b9aa6';

/* ================= Dartscheibe ================= */
const WP = [[0, 0], [6.35, 9], [15.9, 21], [99, 90], [107, 110], [162, 150], [170, 174], [230, 214]];
const lerp = (r, a, b) => { for (let i = 1; i < WP.length; i++) if (r <= WP[i][a] || i === WP.length - 1) { const p = WP[i - 1], q = WP[i]; return p[b] + (r - p[a]) * (q[b] - p[b]) / (q[a] - p[a]); } };
const warp = (x, y, w, back) => { if (!w) return [x, y]; const r = Math.hypot(x, y); if (!r) return [0, 0]; const k = (back ? lerp(r, 1, 0) : lerp(r, 0, 1)) / r; return [x * k, y * k]; };
const pol = (r, a) => { a *= Math.PI / 180; return (r * Math.sin(a)).toFixed(2) + ' ' + (-r * Math.cos(a)).toFixed(2); };
const ring = (r0, r1, a) => `M${pol(r1, a - 9)}A${r1} ${r1} 0 0 1 ${pol(r1, a + 9)}L${pol(r0, a + 9)}A${r0} ${r0} 0 0 0 ${pol(r0, a - 9)}z`;
function segPath(s, m, w) {
  const q = r => w ? lerp(r, 0, 1) : r, R = E.R;
  if (s === 25) { const a = q(R.bull), b = q(R.outer); return m === 2 ? `M0 ${-a}a${a} ${a} 0 1 1-.01 0z` : `M0 ${-b}a${b} ${b} 0 1 1-.01 0zM0 ${-a}a${a} ${a} 0 1 0 .01 0z`; }
  const a = E.RING.indexOf(s) * 18;
  return m === 3 ? ring(q(R.t0), q(R.t1), a) : m === 2 ? ring(q(R.d0), q(R.d1), a) : ring(q(R.outer), q(R.t0), a) + ring(q(R.t1), q(R.d0), a);
}
function board({ w = 0, mute = 0, fill = null } = {}) {
  const c = mute ? ['#13211c', '#1d3129', '#2d463b', '#253c33'] : ['#17181a', '#efdfb6', '#d62b39', '#12814f'], d1 = w ? 174 : 170;
  let h = `<circle r="211" fill="${mute ? '#0a1511' : '#0b0c0d'}"/>`;
  const seg = (s, m, col) => `<path d="${segPath(s, m, w)}" fill="${fill ? fill(s, m) || col : col}" stroke="${mute ? '#4b665a' : '#c5c9c6'}" stroke-width="${mute ? .6 : .9}"/>`;
  E.RING.forEach((s, i) => { const k = i % 2; h += seg(s, 1, c[k]) + seg(s, 3, c[2 + k]) + seg(s, 2, c[2 + k]); });
  h += seg(25, 1, c[3]) + seg(25, 2, c[2]);
  E.RING.forEach((s, i) => { const [x, y] = pol((d1 + 211) / 2, i * 18).split(' '); h += `<text x="${x}" y="${y}" dy=".35em" text-anchor="middle" font-family="Barlow Condensed,Arial Narrow,sans-serif" font-weight="700" font-size="24" fill="${mute ? '#b7cdbb' : '#fff'}">${s}</text>`; });
  return h;
}
const VB = '-213 -213 426 426';
const dot = (d, w, col, big) => { const [x, y] = warp(d.x, d.y, w), r = big ? 6.5 : 3.1; return d.e ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${col}" stroke="${big ? '#fff' : '#000'}" stroke-width="${big ? 2.4 : .7}"/>` : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${big ? col : 'none'}" fill-opacity=".45" stroke="${col}" stroke-width="${big ? 2.5 : 1.3}"/>`; };

/* ================= Ton ================= */
let ac;
function thud(m) { if (!cfgS.sound) return; try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime; o.type = 'triangle'; o.frequency.setValueAtTime(m > 1 ? 260 : 170, t); o.frequency.exponentialRampToValueAtTime(55, t + .09); g.gain.setValueAtTime(.35, t); g.gain.exponentialRampToValueAtTime(.001, t + .12); o.connect(g).connect(ac.destination); o.start(); o.stop(t + .13); } catch {} }
function say(en, de) {
  if (!cfgS.caller) return; const t = cfgS.lang === 'de' ? de : en, lg = cfgS.lang === 'de' ? 'de' : 'en'; if (!t) return;
  try { const v = window.speechSynthesis?.getVoices() || []; if (v.length) { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = lg === 'de' ? 'de-DE' : 'en-GB'; const q = v.find(z => z.lang.replace('_', '-') === u.lang); if (q) u.voice = q; u.rate = 1.05; return speechSynthesis.speak(u); } } catch {}
}
try { window.speechSynthesis?.getVoices(); } catch {}

/* ================= Modi ================= */
const yn = [[true, 'Ja'], [false, 'Nein']], lgs = [1, 2, 3, 4, 5, 7].map(n => [n, n]);
const LS = [['legs', 'Legs zum Satzgewinn', lgs], ['sets', 'Sätze zum Sieg', lgs.slice(0, 5)]];
const io = [['straight', 'Beliebig'], ['double', 'Doppel'], ['master', 'Master (D/T)']];
const M = {
  x01: { n: '501 & Co.', t: 'Von 101 bis 1001 auf null, mit Legs und Sätzen', ic: '501', o: { start: 501, in: 'straight', out: 'double', legs: 3, sets: 1 }, f: [['start', 'Startpunkte', [101, 170, 301, 501, 701, 1001].map(n => [n, n])], ['in', 'Einstieg', io], ['out', 'Ausstieg', io], ...LS] },
  cricket: { n: 'Cricket', t: '15 bis 20 und Bull dreimal treffen und schließen', ic: 'X', o: { variant: 'std', legs: 1, sets: 1 }, f: [['variant', 'Wertung', [['std', 'Standard'], ['cut', 'Cut Throat'], ['none', 'Ohne Punkte']]], ...LS] },
  atc: { n: 'Around the Clock', t: 'Der Reihe nach von 1 bis 20', ic: '1–20', o: { hit: 'any', bull: true }, f: [['hit', 'Was zählt', [['any', 'Jedes Feld'], ['jump', 'D und T springen weiter'], ['double', 'Nur Doppel'], ['triple', 'Nur Triple']]], ['bull', 'Zum Schluss Bull', yn]] },
  killer: { n: 'Killer', t: 'Nimm den anderen mit ihrem Doppel die Leben', ic: 'D7', min: 2, o: { lives: 3 }, f: [['lives', 'Leben', [1, 3, 5, 7].map(n => [n, n])]] },
  shanghai: { n: 'Shanghai', t: 'Runde für Runde ein neues Feld, S + D + T gewinnt sofort', ic: 'SDT', o: { rounds: 7 }, f: [['rounds', 'Runden', [7, 10, 20].map(n => [n, n])]] },
  halve: { n: 'Halve-It', t: 'Ziel verfehlt? Dann wird dein Stand halbiert', ic: '½', o: {}, f: [] },
  countup: { n: 'High Score', t: 'So viele Punkte wie möglich', ic: '180', o: { rounds: 8 }, f: [['rounds', 'Aufnahmen', [5, 8, 10, 20].map(n => [n, n])]] },
  baseball: { n: 'Baseball', t: 'Neun Innings, Single, Double und Triple sind Runs', ic: '9', o: {}, f: [] },
  free: { n: 'Freies Training', t: 'Einfach werfen und eintippen, ohne Ziel und ohne Gegner', ic: '∞', tr: 1, o: {}, f: [] },
  precision: { n: 'Präzisionstest', t: 'Ein Feld, viele Darts: misst deine Streuung in mm', ic: '◎', tr: 1, o: { ts: 20, tm: 3, rounds: 10 }, f: [['rounds', 'Aufnahmen', [5, 10, 20, 33].map(n => [n, n])]] },
  bob: { n: "Bob's 27", t: 'Das klassische Doppel-Training von D1 bis Bull', ic: '27', tr: 1, o: {}, f: [] },
  c121: { n: '121 Checkout', t: 'Neun Darts pro Finish, bei Erfolg geht es höher', ic: '121', tr: 1, o: { rounds: 10 }, f: [['rounds', 'Versuche', [5, 10, 20].map(n => [n, n])]] }
};
const mName = m => m.mode === 'x01' ? String(m.o.start) : m.mode === 'precision' ? 'Präzision ' + L(m.o.ts, m.o.tm) : M[m.mode].n;
const dt = t => new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
const hm = t => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/* ================= Ansichten ================= */
let view = 'home', G = null, su = null, A = { gr: 'd', cat: 'all', p: null, scope: 'all', mode: 'all', v: 'pts', di: 'all', ex: false, leg: 'all' }, resId = null, resP = 0;
const NAV = [['home', 'Spielen', '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 12l8-8"/>'], ['ana', 'Analyse', '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'], ['hist', 'Verlauf', '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>'], ['pl', 'Spieler', '<circle cx="12" cy="8" r="4"/><path d="M4 21q1-7 8-7t8 7"/>']];
const NAVA = ['adm', 'Admin', '<path d="M12 3l8 3v6q0 6-8 9-8-3-8-9V6z"/><path d="M8.500 12l2.500 2.500 4.500-5"/>'];
const nav = () => `<nav>${(C.adm ? [...NAV, NAVA] : NAV).map(([k, n, i]) => `<button data-go="${k}" ${view === k ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${i}</svg>${n}</button>`).join('')}</nav>`;
function note(t) { $('#note')?.remove(); const d = document.createElement('div'); d.id = 'note'; d.setAttribute('role', 'status'); d.textContent = t; document.body.append(d); setTimeout(() => d.remove(), 3200); }
function go(v) { view = v; render(); app.scrollIntoView(); scrollTo(0, 0); }
function render() {
  beatSoon(); watchOnline(); awake();
  if (view === 'game') return drawGame();
  if (!C.pid) return gate();
  if (view === 'adm' && !C.adm) view = 'home';
  if (!pList().length) { app.innerHTML = '<main><h1>Wurflinie</h1><p class="mut" role="status">Spieler und Spiele werden geladen …</p></main>'; return; }
  app.innerHTML = `<main>${{ home, setup, ana, hist, pl: players, res: result, adm: admin, tours, tnew: tourNew, tour, abz: badges_ }[view]()}</main>` + nav();
  if (view === 'ana') anaDraw(); if (view === 'res') resDraw();
}
const icon = m => { const t = M[m].ic; return `<svg viewBox="0 0 46 46" aria-hidden="true"><circle cx="23" cy="23" r="23" fill="${M[m].tr ? '#f4e8ca' : '#08271e'}"/><circle cx="23" cy="23" r="19.500" fill="none" stroke="${M[m].tr ? '#12814f' : '#d62b39'}" stroke-width="3"/><text x="23" y="23" dy=".36em" text-anchor="middle" font-family="Barlow Condensed,sans-serif" font-weight="700" font-size="${t.length > 3 ? 14 : 18}" fill="${M[m].tr ? '#0a1f18' : '#f4e8ca'}">${t}</text></svg>`; };
function home() {
  const op = mList().find(m => !m.done && m.by === C.pid && canEdit(m)), last = mList()[0];
  const dots = last ? stateOf(last.id).darts.slice(-40).map(d => dot(d, 0, '#ffd84a', 1)).join('') : '';
  const li = tr => Object.keys(M).filter(k => !!M[k].tr === tr).map(k => `<button data-mode="${k}">${icon(k)}<span><b>${M[k].n}</b><span class="mut sm">${M[k].t}</span></span></button>`).join('');
  return `<div class="hero"><svg viewBox="${VB}" aria-hidden="true">${board()}${dots}</svg><h1>Game on</h1>${C.adm && (locked() || strange().length) ? `<button class="red" data-go="adm" style="margin-bottom:10px;position:relative;z-index:2">${locked() ? 'Notfall-Sperre ist aktiv' : 'Achtung: Weiterer Admin angemeldet'}</button>` : ''}${C.adm && openJoins().length ? `<button class="red" data-go="adm" style="margin-bottom:10px;position:relative;z-index:2">${openJoins().length === 1 ? 'Neue Anmeldung: Code ansehen' : openJoins().length + ' neue Anmeldungen'}</button>` : ''}${resets.length ? `<button class="red" data-go="pl" style="margin-bottom:10px;position:relative;z-index:2">${resets.length === 1 ? '1 PIN-Anfrage' : resets.length + ' PIN-Anfragen'} freigeben</button>` : ''}${toConfirm().length ? `<button class="red" data-hk="duel" data-goh style="margin-bottom:10px;position:relative;z-index:2">${toConfirm().length === 1 ? '1 Spiel bestätigen' : toConfirm().length + ' Spiele bestätigen'}</button>` : ''}<div class="row wrap">${op ? `<button class="red" data-resume="${op.id}">Weiterspielen: ${esc(mName(op))}</button>` : ''}<button class="crm" data-mode="x01">Neues 501</button><button data-mode="free">Nur trainieren</button></div></div>
  ${lvHome()}
  ${tourHome()}
  <section><h2>Spiele</h2><div class="modes">${li(false)}</div></section><section><h2>Training</h2><div class="modes">${li(true)}</div></section>`;
}

/* ---------- Spiel einrichten ---------- */
function openSetup(mode) {
  const l = cfgS.last[mode] || {}, ps = (cfgS.last.pl || []).filter(p => p.bot || DB.players[p.id]);
  su = { mode, o: { ...M[mode].o, ...l }, pl: ps.length && !M[mode].tr && !forOther(mode, ps) ? ps.map(p => ({ id: p.id, bot: p.bot, name: p.name })) : [{ id: C.pid }], bot: su?.bot || 50 }; go('setup');
}
const ownAvg = id => { const c = Date.now() - 30 * 864e5, l = mList().filter(m => m.mode === 'x01' && m.t0 > c && m.pl.some(p => p.id === id)).map(m => ({ S: stateOf(m.id), p: m.pl.findIndex(p => p.id === id) })); const s = E.x01Stats(l); return s.darts >= 30 ? s.avg : 0; };
function setup() {
  const m = M[su.mode], hum = su.pl.find(p => !p.bot);
  const f = m.f.map(([k, n, v]) => `<div class="opt"><span>${n}</span><div class="chips">${v.map(([x, t]) => `<button data-opt="${k}" data-val='${JSON.stringify(x)}' aria-pressed="${su.o[k] === x}">${t}</button>`).join('')}${k === 'start' ? `<input id="cst" type="number" inputmode="numeric" min="2" max="9999" style="width:104px" placeholder="Eigene" aria-label="Eigene Startpunkte" value="${v.some(q => q[0] === su.o.start) ? '' : su.o.start}">` : ''}</div></div>`).join('');
  const tg = su.mode === 'precision' ? `<div class="opt row"><label class="gr">Zielfeld<select id="ts">${[...E.RING].sort((a, b) => b - a).concat(25).map(s => `<option value="${s}" ${su.o.ts === s ? 'selected' : ''}>${s === 25 ? 'Bull' : s}</option>`).join('')}</select></label><label class="gr">Ring<select id="tm">${[[3, 'Triple'], [2, 'Doppel'], [1, 'Single']].filter(q => su.o.ts !== 25 || q[0] < 3).map(([v, t]) => `<option value="${v}" ${su.o.tm === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>` : '';
  return `<div class="row"><button class="ghost" data-go="home" aria-label="Zurück">‹</button><h1>${m.n}</h1></div><p class="mut" style="margin-top:8px">${m.t}.</p>
  ${m.tr ? `<section><div class="row">${av(who({ id: C.pid }))}<b>${esc(who({ id: C.pid }).name)} trainiert</b></div></section>` : `<section><h2>Wer spielt?</h2><div class="pick">${pList().map(p => `<button data-tog="${p.id}" aria-pressed="${su.pl.some(q => q.id === p.id)}">${av(p)}${esc(p.name)}</button>`).join('')}${C.adm ? '<button data-newp><span class="av" style="display:grid;place-content:center;font-size:26px">+</span>Neu</button>' : ''}</div></section>
  <section><h2>Computergegner</h2><div class="row"><input id="bl" type="range" min="20" max="100" step="5" value="${su.bot}" aria-label="Spielstärke" style="accent-color:var(--red);padding:0"><b style="flex:none;width:92px" id="blt">Ø ca. ${su.bot}</b><button data-bot>Dazu</button></div>${hum ? `<button class="ghost" style="margin-top:8px;width:100%" data-ghost="${hum.id}">Gegen den eigenen Geist spielen</button><p class="mut sm" style="margin-top:6px">Der Geist wirft so stark wie ${esc(DB.players[hum.id]?.name)} in den letzten 30 Tagen.</p>` : ''}</section>`}
  ${su.pl.length && !m.tr ? `<section><div class="row sp"><h2>Reihenfolge</h2>${su.pl.length > 1 ? '<button class="ghost" data-shuf>Auslosen</button>' : ''}</div><div class="ord">${su.pl.map((p, i) => { const q = who(p); return `<div class="row"><b class="n" style="font-size:24px;width:20px">${i + 1}</b>${av(q)}<span class="gr">${esc(q.name)}</span>${su.mode === 'x01' ? `<input type="number" inputmode="numeric" data-hc="${i}" min="2" max="9999" aria-label="Startpunkte ${esc(q.name)}" style="width:84px" placeholder="${su.o.start}" value="${p.start || ''}">` : ''}${i ? `<button class="ghost" data-up="${i}" aria-label="${esc(q.name)} nach oben">↑</button>` : ''}<button class="ghost" data-rm="${i}" aria-label="${esc(q.name)} entfernen">×</button></div>`; }).join('')}</div>${su.mode === 'x01' ? '<p class="mut sm" style="margin-top:8px">Die Zahl ist ein Handicap: Wer weniger Startpunkte hat, ist schneller fertig.</p>' : ''}</section>` : ''}
  ${f || tg ? `<section><h2>Regeln</h2>${tg}${f}</section>` : ''}<button class="red go" data-start ${su.pl.length < (m.min || 1) || forOther(su.mode, su.pl) ? 'disabled' : ''}>${su.pl.length < (m.min || 1) ? 'Mindestens ' + (m.min || 1) + ' Spieler' : forOther(su.mode, su.pl) ? 'Allein spielst du nur für dich selbst' : m.tr ? 'Training starten' : 'Spiel starten'}</button>`;
}
function start() {
  const o = { ...su.o }; if (su.mode === 'killer') { const r = [...E.RING].sort(() => Math.random() - .5); o.nums = su.pl.map((_, i) => r[i % 20]); }
  cfgS.last[su.mode] = { ...su.o }; if (!M[su.mode].tr) cfgS.last.pl = su.pl.map(p => ({ id: p.id, bot: p.bot || 0, name: p.name || '' })); saveS();
  newGame({ mode: su.mode, o, pl: su.pl.map(p => { const w = who(p), r = { id: p.id, name: w.name, col: w.col || '' }; if (p.bot) r.bot = p.bot; if (p.start && su.mode === 'x01') r.start = p.start; return r; }) });
}
const mePl = () => { const p = who({ id: C.pid }); return { id: C.pid, name: p.name, col: p.col || '' }; };
const freeStart = () => newGame({ mode: 'free', o: {}, pl: [mePl()] });
function newGame(c) {
  if (M[c.mode].tr) c.pl = [mePl()]; else if (forOther(c.mode, c.pl)) c.pl = c.pl.map(p => p.bot ? p : mePl());
  const id = uid(); put('matches', id, { ...c, id, t0: Date.now(), t1: Date.now(), done: false, d: '' }); openGame(id); }

/* ================= Spielbildschirm ================= */
let bt = 0;
function openGame(id) {
  clearTimeout(bt); const c = DB.matches[id]; G = { id, c, S: E.replay(c), mult: 1 }; view = 'game'; beatSoon(); watchOnline(); awake();
  app.innerHTML = `<div id="game"><div class="top"><button data-leave aria-label="Spiel verlassen"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><b class="gr" id="ttl"></b><button data-call aria-label="Ansager"></button><button data-live>Statistik</button>${c.mode === 'free' ? '<button data-fin class="end">Fertig</button>' : ''}</div><div id="pan"></div><div id="vis"></div><div id="hint" aria-live="polite"></div><div id="inp"></div><div class="ft"><button class="ghost" data-miss>Daneben</button><button class="ghost" data-inp></button><button class="crm" data-undo>Rückgängig</button></div></div>`;
  drawInput(); drawGame(); botCheck(700);
}
const human = () => !G.S.over && !G.c.pl[G.S.cur].bot;
function drawInput() {
  const b = $('#inp'), w = cfgS.wide; $('[data-inp]').textContent = cfgS.input === 'board' ? 'Tasten' : 'Scheibe';
  if (cfgS.input === 'board') { b.innerHTML = `<svg id="gb" viewBox="${VB}" role="img" aria-label="Dartscheibe: Treffer antippen"><g id="gbd">${board({ w })}</g><g id="gtg"></g><g id="gdt"></g></svg>`; bindBoard($('#gb')); }
  else b.innerHTML = `<div id="keys"><div class="m">${['Single', 'Doppel', 'Triple'].map((t, i) => `<button data-mu="${i + 1}" aria-pressed="${G.mult === i + 1}">${t}</button>`).join('')}</div><div class="k">${Array.from({ length: 20 }, (_, i) => `<button data-k="${i + 1}">${i + 1}</button>`).join('')}<button data-k="25" style="grid-column:span 2">25</button><button data-k="50" style="grid-column:span 3">Bull (50)</button></div></div>`;
}
function bindBoard(sv) {
  let on = false, cur = null;
  const pos = e => { const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(sv.getScreenCTM().inverse()); return [q.x, q.y]; };
  const show = e => {
    const [px, py] = pos(e), [x, y] = warp(px, py, cfgS.wide, 1), r = Math.hypot(x, y), g = E.segAt(x, y); cur = { ...g, x: r > 205 ? x * 205 / r : x, y: r > 205 ? y * 205 / r : y, e: 1 };
    let l = $('#lp'); if (!l) { l = document.createElement('div'); l.id = 'lp'; l.innerHTML = '<svg><use href="#gbd"/><use href="#gtg"/><path fill="none" stroke="#000" stroke-width="2.400"/><path fill="none" stroke="#fff" stroke-width="1"/></svg><b></b>'; document.body.append(l); }
    l.firstChild.setAttribute('viewBox', `${px - 26} ${py - 26} 52 52`); l.querySelectorAll('path').forEach(p => p.setAttribute('d', `M${px - 8} ${py}h16M${px} ${py - 8}v16`)); l.lastChild.textContent = L(g.s, g.m);
    const up = e.clientY > 175; l.style.left = Math.max(6, Math.min(innerWidth - 138, e.clientX - 66)) + 'px'; l.style.top = (up ? e.clientY - 170 : e.clientY + 44) + 'px';
  };
  const end = ok => { if (!on) return; on = false; $('#lp')?.remove(); if (ok && cur) hit(cur); };
  sv.onpointerdown = e => { if (!human() || e.button) return; on = true; try { sv.setPointerCapture(e.pointerId); } catch {} show(e); };
  sv.onpointermove = e => on && show(e); sv.onpointerup = () => end(true); sv.onpointercancel = () => end(false);
}
const MK = ['', '<path d="M4 16L16 4"/>', '<path d="M4 16L16 4M4 4l12 12"/>', '<circle cx="10" cy="10" r="8"/><path d="M5 15L15 5M5 5l10 10"/>'];
function panel(i) {
  const S = G.S, P = S.P[i], p = who(G.c.pl[i]), on = S.cur === i && !S.over, m = S.mode, lv = [...S.visits].reverse().find(v => v.p === i);
  let big = P.score, sub = '', av1 = 'Ø ' + f1(E.liveAvg(S, i)), x = '';
  if (m === 'x01') { big = P.rem; sub = `${P.legDarts} Darts${lv ? ' · zuletzt ' + (lv.bust ? 'Bust' : lv.sum) : ''}`; }
  if (m === 'cricket') { av1 = 'MPR ' + f1(E.mpr([{ S, p: i }])); x = `<div class="mk">${E.CN.map(c => `<span>${c === 25 ? 'B' : c}<svg viewBox="0 0 20 20" aria-label="${P.marks[c]} Treffer">${MK[P.marks[c]]}</svg></span>`).join('')}</div>`; }
  if (m === 'atc') { big = P.pos > 20 ? (P.pos === 21 && S.o.bull && !(S.over && S.winner === i) ? 'Bull' : 'Fertig') : P.pos; av1 = P.legDarts + ' Darts'; sub = P.score + ' von ' + (S.o.bull ? 21 : 20) + ' geschafft'; }
  if (['shanghai', 'halve', 'countup', 'baseball', 'bob', 'precision'].includes(m)) { sub = `Runde ${Math.min(P.r, E.rounds(S))} von ${E.rounds(S)}`; if (m !== 'countup') av1 = lv ? 'zuletzt ' + lv.sum : ''; if (m === 'precision') av1 = pc(P.legDarts ? P.score / P.legDarts * 100 : 0); }
  if (m === 'c121') { big = P.rem; av1 = 'Ziel ' + P.target; sub = `Aufnahme ${Math.min(P.tv + 1, 3)}/3 · Versuch ${Math.min(P.r, S.o.rounds)}/${S.o.rounds}`; }
  if (m === 'free') { const d = S.darts, t = E.x01Stats([{ S, p: i }], 'free'); big = '<span style="font-size:.5em">Ø </span>' + f1(t.avg); av1 = d.length + (d.length === 1 ? ' Dart' : ' Darts'); sub = `Beste Aufnahme ${t.hi} · Triple ${pc(t.tripPct)} · Doppel ${pc(d.length ? d.filter(q => q.m === 2 && q.s < 25).length / d.length * 100 : 0)}`; }
  if (m === 'killer') { big = 'D' + P.num; av1 = P.k ? 'Killer' : ''; sub = P.out ? 'Raus' : P.lives + (P.lives === 1 ? ' Leben' : ' Leben') + ' übrig'; }
  return `<div class="pn ${on ? 'on' : ''} ${P.out ? 'x' : ''}"><div class="row" style="gap:7px">${av(p)}<span class="nm gr">${esc(p.name)}</span>${E.LEGGED[m] ? `<span class="lg" title="Sätze und Legs">${S.o.sets > 1 ? P.sets + ' | ' : ''}${P.legs}</span>` : ''}</div><div class="row sp" style="align-items:end;margin-top:4px"><span class="big">${big}</span><span class="avg">${av1}</span></div><div class="sm mut" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${sub}</div>${x}</div>`;
}
function hintText() {
  const S = G.S, P = S.P[S.cur], p = who(G.c.pl[S.cur]); if (S.over) return '';
  if (S.mode === 'x01' && !P.in) return 'Einstieg: ' + (S.o.in === 'double' ? 'Doppel' : 'Doppel oder Triple') + ' treffen';
  if (S.mode === 'x01' || S.mode === 'c121') { const c = E.checkout(P.rem, 3 - S.visit.length, S.mode === 'x01' ? S.o.out : 'double', p.fav); return c ? 'Checkout: ' + c.map(d => L(d.s, d.m)).join('  ›  ') : P.rem <= 170 && P.rem > 1 ? 'Kein Finish, stell dir ein Doppel' : ''; }
  if (S.mode === 'halve') { const t = E.HALVE[P.r - 1][0]; return 'Ziel: ' + (t === 'D' ? 'jedes Doppel' : t === 'T' ? 'jedes Triple' : t === 25 ? 'Bull' : t); }
  if (S.mode === 'killer') return P.k ? 'Triff die Doppel der anderen, nicht dein eigenes' : `Triff D${P.num}, um Killer zu werden`;
  const t = E.targets(S); if (!t.length) return S.mode === 'cricket' || S.mode === 'free' ? '' : 'Volle Punkte!';
  return 'Ziel: ' + (t.length === 1 ? L(...t[0]) : t[0][0] === 25 ? 'Bull' : t[0][0]);
}
function drawGame() {
  const S = G.S, c = G.c, el = $('#pan'); if (!el) return openGame(G.id);
  $('#ttl').textContent = mName(c) + (E.LEGGED[S.mode] ? (S.o.sets > 1 ? ` · Satz ${S.set}` : '') + ` · Leg ${S.legs.filter(l => l.set === S.set).length + (S.over ? 0 : 1)}` : '');
  $('[data-call]').innerHTML = `<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/>${cfgS.caller ? '<path d="M17 9q2 3 0 6M20 6q4 6 0 12"/>' : '<path d="M17 9l5 6M22 9l-5 6"/>'}</svg>`; $('[data-call]').setAttribute('aria-pressed', cfgS.caller);
  el.className = c.pl.length > 2 ? 'many' : ''; el.innerHTML = c.pl.map((_, i) => panel(i)).join('');
  if (c.pl.length > 2) { const q = el.children[S.cur]; el.scrollLeft = q.offsetLeft - el.offsetLeft - 30; }
  const old = !S.visit.length && S.last, v = old ? S.last.darts : S.visit, sum = v.reduce((a, d) => a + d.pts, 0);
  $('#vis').innerHTML = [0, 1, 2].map(i => `<span class="${v[i] ? old ? 'old' : '' : 'h'}">${v[i] ? L(v[i].s, v[i].m) : i + 1}</span>`).join('') + `<span class="${old ? 'old' : ''}">${v.length ? old && S.last.bust ? 'Bust' : S.mode === 'cricket' ? v.reduce((a, d) => a + d.mk, 0) : sum : '–'}</span>`;
  $('#hint').textContent = hintText(); $('[data-undo]').disabled = !c.d; $('[data-miss]').disabled = !human();
  const g = $('#gb');
  if (g) { $('#gtg').innerHTML = E.targets(S).map(([s, m]) => `<path class="tg" d="${segPath(s, m, cfgS.wide)}"/>`).join(''); const pi = old ? S.last.p : S.cur; $('#gdt').innerHTML = `<g opacity="${old ? .55 : 1}">${v.map(d => dot(d, cfgS.wide, colOf(who(c.pl[pi])) === '#8b9aa6' ? '#fff' : colOf(who(c.pl[pi])), 1)).join('')}</g>`; }
  else { const t = E.targets(S); document.querySelectorAll('[data-k]').forEach(b => { const k = +b.dataset.k; b.classList.toggle('hl', t.some(q => q[0] === (k === 50 ? 25 : k)) && t.length < 9); b.disabled = !human(); }); }
}
function pop(big, small, mx) { $('#pop')?.remove(); const d = document.createElement('div'); d.id = 'pop'; if (mx) d.className = 'mx'; d.innerHTML = `${esc(big)}${small ? `<small>${esc(small)}</small>` : ''}`; $('#inp')?.append(d); setTimeout(() => d.remove(), 1300); }
function hit(d) {
  const S = G.S, c = G.c, p = S.cur, n = S.visits.length; if (S.over) return; thud(d.m);
  c.d += (c.d ? ';' : '') + E.pack(d); E.apply(S, E.parse(E.pack(d))[0], c); c.t1 = Date.now();
  if (S.visits.length > n || S.over) {
    if (S.over) { c.done = true; c.w = S.winner; }
    put('matches', G.id, c); delete cache[G.id]; ended(p);
  } else local();
  drawGame(); if (S.over) { clearTimeout(bt); setTimeout(() => { if (view === 'game' && G.S.over) { resId = G.id; resP = Math.max(0, G.S.winner); go('res'); } }, 1700); } else botCheck(d.b || 1100);
}
function ended(p) {
  const S = G.S, v = S.last, nm = who(G.c.pl[p]).name, g = S.msg, x = S.mode === 'x01';
  if (g?.t === 'match') { const w = g.p < 0 ? '' : who(G.c.pl[g.p]).name; pop(w || 'Remis', g.text || (w ? 'gewinnt das Spiel' : 'Gleichstand'), 0); return say(w ? `Game shot, and the match, ${w}!` : "It's a draw!", w ? `Spiel gewonnen, ${w}!` : 'Unentschieden!'); }
  if (g?.t === 'leg' || g?.t === 'set') { pop(g.t === 'leg' ? 'Leg' : 'Satz', `${nm} · Finish ${x ? v.before : ''}`); return say(`Game shot, and the ${g.t}, ${nm}!`, `${g.t === 'leg' ? 'Leg' : 'Satz'} für ${nm}!`); }
  if (g?.t === 'info') { pop('', g.text); return say('', g.text); }
  if (v.bust) { pop('Bust'); return say('No score', 'Überworfen'); }
  const m = v.darts.reduce((a, d) => a + (d.mk || 0), 0);
  if (S.mode === 'cricket') { pop(m, m === 1 ? 'Mark' : 'Marks', m === 9); return say(m === 9 ? 'Nine marks!' : '', m === 9 ? 'Neun Marks!' : ''); }
  if (['x01', 'countup', 'shanghai', 'halve', 'c121', 'free'].includes(S.mode)) {
    pop(v.sum, '', v.sum === 180); let e = v.sum === 180 ? 'One hundred and eighty!' : v.sum ? v.sum + '.' : 'No score.', d = v.sum === 180 ? 'Einhundertachtzig!' : v.sum ? v.sum + '.' : 'Keine Punkte.';
    if (x && S.n > 0) { const q = S.P[S.cur], w = who(G.c.pl[S.cur]).name; if (q.in && E.checkout(q.rem, 3, S.o.out)) { e += ` ${w}, you require ${q.rem}.`; d += ` ${w}, Rest ${q.rem}.`; } } say(e, d);
  }
}
function botCheck(ms) { clearTimeout(bt); if (view !== 'game' || G.S.over) return; const b = G.c.pl[G.S.cur].bot; if (b) bt = setTimeout(() => { if (view === 'game' && !G.S.over && !dlg.open) hit({ ...E.throwAt(E.aim(G.S), E.sigmaFor(b)), b: 750 }); else botCheck(600); }, ms); }
function undo() {
  clearTimeout(bt); $('#pop')?.remove(); const c = G.c; let a = c.d ? c.d.split(';') : []; if (!a.length) return;
  do { a.pop(); c.d = a.join(';'); G.S = E.replay(c); } while (a.length && c.pl[G.S.cur].bot && c.pl.some(p => !p.bot));
  c.done = false; delete c.w; delete cache[G.id]; put('matches', G.id, c); drawGame(); botCheck(900);
}

/* ================= Vergleichstabelle, Ergebnis, Live ================= */
function cmpTable(S, c) {
  const n = c.pl.length, st = c.pl.map((_, i) => E.x01Stats([{ S, p: i }])), rows = [];
  const add = (t, f, hi = 1, fm = v => v) => { const v = c.pl.map((_, i) => f(i)), ok = v.filter(q => q), b = ok.length ? hi ? Math.max(...ok) : Math.min(...ok) : null; rows.push(`<tr><td>${t}</td>${v.map(q => `<td class="${n > 1 && q === b && ok.length && v.some(z => z !== q) ? 'w' : ''}">${q || (q === 0 && hi) ? fm(q) : '–'}</td>`).join('')}</tr>`); };
  if (S.mode === 'x01') {
    if (S.o.sets > 1) add('Sätze', i => S.P[i].sets); add('Legs', i => S.P[i].allLegs); add('Durchschnitt', i => st[i].avg, 1, f1); add('Erste 9 Darts', i => st[i].f9, 1, f1); add('Checkout-Quote', i => st[i].att ? st[i].coPct : 0, 1, pc); add('Doppel (Treffer/Versuche)', i => 0, 1); rows.pop();
    rows.push(`<tr><td>Checkouts / Versuche</td>${st.map(q => `<td>${q.co}/${q.att}</td>`).join('')}</tr>`); add('Höchstes Finish', i => st[i].hiCo); add('Höchste Aufnahme', i => st[i].hi); add('180er', i => st[i].b['180']); add('140+', i => st[i].b['140']); add('100+', i => st[i].b['100']); add('60+', i => st[i].b['60']); add('Triple-Quote', i => st[i].tripPct, 1, pc); add('Bestes Leg (Darts)', i => st[i].best, 0);
  } else if (S.mode === 'free') {
    const t = c.pl.map((_, i) => E.x01Stats([{ S, p: i }], 'free')), sh = (i, f) => { const d = S.darts.filter(q => q.p === i); return d.length ? d.filter(f).length / d.length * 100 : 0; };
    add('Average (3 Darts)', i => t[i].avg, 1, f1); add('Erste 9 Darts', i => t[i].f9, 1, f1); add('Beste Aufnahme', i => t[i].hi); add('180er', i => t[i].b['180']); add('140+', i => t[i].b['140']); add('100+', i => t[i].b['100']); add('60+', i => t[i].b['60']);
    add('Triple-Quote', i => t[i].tripPct, 1, pc); add('Doppel-Quote', i => sh(i, q => q.m === 2 && q.s < 25), 1, pc); add('Bull-Quote (25 und 50)', i => sh(i, q => q.s === 25), 1, pc); add('Daneben', i => sh(i, q => !q.s), 1, pc);
  } else {
    if (S.mode === 'cricket') { add('Legs', i => S.P[i].allLegs); add('Marks pro Runde', i => E.mpr([{ S, p: i }]), 1, f1); }
    if (S.mode === 'c121') add('Finishes geschafft', i => S.P[i].made); if (S.mode === 'killer') add('Leben', i => S.P[i].lives); else add(S.mode === 'c121' ? 'Ziel zuletzt' : S.mode === 'atc' ? 'Felder geschafft' : S.mode === 'precision' ? 'Treffer' : 'Punkte', i => S.P[i].score);
    add('Punkte pro Aufnahme', i => { const d = S.darts.filter(q => q.p === i); return d.length ? d.reduce((a, q) => a + q.s * q.m, 0) / d.length * 3 : 0; }, 1, f1);
    if (S.mode === 'precision') add('Ø Abstand (mm)', i => { const d = S.darts.filter(q => q.p === i && q.e), z = E.centre(S.o.ts, S.o.tm); return d.length ? d.reduce((a, q) => a + Math.hypot(q.x - z.x, q.y - z.y), 0) / d.length : 0; }, 0, f1);
  }
  add('Darts geworfen', i => S.darts.filter(q => q.p === i).length, 0, v => v); rows.push(rows.pop().replace(/ class="w"/g, ''));
  return `<div class="scroll"><table class="cmp"><tr><th></th>${c.pl.map(p => `<th>${esc(who(p).name)}</th>`).join('')}</tr>${rows.join('')}</table></div>`;
}
function result() {
  const c = DB.matches[resId]; if (!c) { view = 'hist'; return hist(); }
  const S = stateOf(resId), fr = c.mode === 'free', w = fr ? who(c.pl[0]) : c.done && S.winner >= 0 ? who(c.pl[S.winner]) : null;
  return `<div class="row"><button class="ghost" data-go="hist" aria-label="Zum Verlauf">‹</button><span class="mut">${esc(mName(c))} · ${dt(c.t0)}, ${hm(c.t0)}</span></div>
  <div class="row" style="margin:18px 0;gap:16px">${w ? `<div style="zoom:1.9;flex:none">${av(w)}</div>` : ''}<h1>${fr ? 'Training von ' + esc(w.name) : w ? esc(w.name) + (c.pl.length > 1 ? ' gewinnt' : ' hat es geschafft') : c.done ? 'Unentschieden' : 'Noch nicht fertig'}</h1></div>
  ${standBox(S, c)}
  <div class="row wrap">${c.tn && DB.tours[c.tn.id] ? `<button class="red" data-tid="${c.tn.id}">Zum Turnier</button>` : ''}${c.done && c.tn ? '' : c.done ? `<button class="red" data-again="${c.id}">${fr ? 'Neues Training' : 'Revanche'}</button>${fr && canEdit(c) ? `<button data-resume="${c.id}">Weiter trainieren</button>` : ''}` : canEdit(c) ? `<button class="red" data-resume="${c.id}">Weiterspielen</button>` : ''}${c.pl.some(p => DB.players[p.id]) ? `<button class="crm" data-mana="${c.id}">Genau analysieren</button>` : ''}${c.done && !fr && canEdit(c) && mList()[0]?.id === c.id ? `<button class="ghost" data-undoend="${c.id}">Letzten Dart zurücknehmen</button>` : ''}</div>
  ${gained(c)}${voteInfo(c)}
  <div class="split" style="margin-top:26px"><div><div class="chips" style="margin-bottom:10px">${c.pl.map((p, i) => `<button data-resp="${i}" aria-pressed="${resP === i}">${esc(who(p).name)}</button>`).join('')}</div>${hitView()}</div><div>${cmpTable(S, c)}${S.legs.length > 1 ? `<h3 style="margin:22px 0 8px">Legs</h3>${S.legs.map((l, i) => `<div class="row sp" style="padding:6px 0;border-bottom:1px solid var(--ln)"><span class="mut sm">${S.o.sets > 1 ? 'Satz ' + l.set + ', ' : ''}Leg ${i + 1}</span><span>${esc(who(c.pl[l.p]).name)} mit ${l.darts[l.p]} Darts</span></div>`).join('')}` : ''}</div></div>
  ${C.adm ? `<button class="ghost" style="margin-top:28px" data-delm="${c.id}">Spiel löschen</button>` : ''}`;
}
function resDraw() { hitD = stateOf(resId).darts.filter(d => d.p === resP).map(d => ({ d, c: '#ffd84a' })); hitDraw(); }
/* ================= Spiele bestätigen =================
   DB.votes['spiel-spieler'] = { m, p, ok, h, all? }. Ein Spiel zählt für Rangliste und Bilanz, wenn alle Mitspieler
   außer dem, der es eingetragen hat, zustimmen. h ist der Fingerabdruck des Ergebnisses: Ändert es sich, gilt die Stimme nicht mehr.
   all: Entscheidung des Admins für alle. Spiele, die vor CUT auf dem Server lagen (C.old), zählen ohne Bestätigung. */
const CUT = Date.UTC(2026, 11, 31, 23);
const sigs = new Map();
function sig(m) {
  const t = m.d + '|' + m.w + '|' + m.pl.map(p => p.id).join(), c = sigs.get(m.id); if (c && c.t === t) return c.h;
  let a = 5381, b = 52711; for (let i = 0; i < t.length; i++) { const x = t.charCodeAt(i); a = (a * 33 ^ x) >>> 0; b = (b * 31 + x) >>> 0; }
  const h = a.toString(36) + b.toString(36); sigs.set(m.id, { t, h }); return h;
}
const vote = (m, id) => { const v = DB.votes[m.id + '-' + id]; return v && v.h === sig(m) ? v : null; };
const need = m => humans(m.pl).map(p => p.id).filter((id, i, l) => id !== m.by && DB.players[id] && l.indexOf(id) === i);
function vstate(m) {
  if (!m.done || humans(m.pl).length < 2 || C.old?.[m.id]) return { s: 'ok' };
  const a = vote(m, C.ap); if (a?.all) return a.ok ? { s: 'ok' } : { s: 'no', by: C.ap };
  const n = need(m), no = n.find(id => vote(m, id)?.ok === false); if (no) return { s: 'no', by: no };
  const l = n.filter(id => !vote(m, id)); return l.length ? { s: 'wait', l } : { s: 'ok' };
}
const counts = m => vstate(m).s === 'ok', rated = m => !!m.d && (humans(m.pl).length < 2 || (m.done && counts(m)));
const nameOf = id => who({ id, name: roster?.[id]?.name || 'Unbekannt' }).name;
const andList = l => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' und ' + l.at(-1);
const toConfirm = () => mList().filter(m => { const v = vstate(m); return v.s === 'wait' && v.l.includes(C.pid); });
function cast(m, ok, all) {
  const id = m.id + '-' + C.pid; put('votes', id, { id, m: m.id, p: C.pid, ok, h: sig(m), t: Date.now(), ...(all ? { all: true } : {}) });
  if (all) logA(ok ? 'Spiel als Admin bestätigt' : 'Spiel als Admin abgelehnt', gameText(m));
}
const gameText = m => `${mName(m)}: ${m.pl.map(p => who(p).name).join(' gegen ')}, ${dt(m.t0)}, ${hm(m.t0)}`;
const voteBtns = m => `<div class="row"><button class="red gr" data-cfy="${m.id}">Stimmt</button><button class="ghost gr" data-cfn="${m.id}">Stimmt nicht</button></div>`;
function confirmList() {
  const l = toConfirm(); if (!l.length) return '';
  return `<section class="ask"><h2>Bitte bestätigen</h2><p class="mut" style="margin:6px 0 12px">Diese Spiele haben andere mit dir eingetragen. Sie zählen erst, wenn du zustimmst.</p>${l.slice(0, 10).map(m => `<div class="cf">${gameCard(m)}${voteBtns(m)}</div>`).join('')}${l.length > 1 ? `<button class="ghost" style="width:100%;margin-top:6px" data-cfall>Alle ${l.length} bestätigen</button>` : ''}</section>`;
}
/* Status auf der Ergebnisseite */
function voteInfo(m) {
  if (!m.done || humans(m.pl).length < 2 || C.old?.[m.id]) return '';
  const v = vstate(m), t = v.s === 'ok' ? 'Bestätigt. Das Spiel zählt für Rangliste und Bilanz.' : v.s === 'no' ? `${esc(nameOf(v.by))} hat das Ergebnis abgelehnt. Das Spiel zählt nicht.` : `Zählt noch nicht. Es fehlt die Bestätigung von ${esc(andList(v.l.map(nameOf)))}.`;
  const mine = need(m).includes(C.pid) && !vote(m, C.ap)?.all ? vote(m, C.pid) : undefined;
  return `<section class="${v.s === 'ok' ? '' : 'ask'}" style="margin-top:18px"><p>${t}</p>${mine === null ? `<div style="margin-top:10px">${voteBtns(m)}</div>` : mine ? `<button class="ghost" style="margin-top:10px" data-${mine.ok ? 'cfn' : 'cfy'}="${m.id}">${mine.ok ? 'Doch ablehnen' : 'Doch bestätigen'}</button>` : ''}${C.adm && v.s !== 'ok' && mine !== null ? `<div class="row wrap" style="margin-top:10px"><button data-cadm="${m.id}">Als Admin bestätigen</button></div>` : ''}</section>`;
}

/* ================= Turnier =================
   DB.tours[id] = { id, name, kind: 'ko' | 'rr', mode, o, pl, t0, by, wo }. pl steht schon in ausgeloster Reihenfolge.
   Ergebnisse stehen nicht im Turnier, sondern kommen aus den Spielen mit m.tn = { id, k }. wo: kampflose Siege. */
let TI = '';
const TMODES = ['x01', 'cricket'], tList = () => Object.values(DB.tours).sort((a, b) => b.t0 - a.t0);
function pairing(t, k, a, b) {
  const r = { k, a, b, win: null, m: null, run: null, wo: false }; if (!a || !b) return r;
  const l = mList().filter(m => m.tn?.id === t.id && m.tn.k === k && m.pl.length === 2 && has(m, a) && has(m, b) && [a, b, t.by, C.ap].includes(m.by)).reverse();
  r.m = l.find(m => m.done && m.w >= 0 && vstate(m).s !== 'no') || null; r.run = r.m ? null : l.filter(m => !m.done).at(-1) || null;
  if (r.m) { r.win = r.m.pl[r.m.w].id; const S = stateOf(r.m.id); r.sc = [a, b].map(id => points(S, r.m.pl.findIndex(p => p.id === id))); }
  else if (t.wo?.[k] === a || t.wo?.[k] === b) { r.win = t.wo[k]; r.wo = true; }
  return r;
}
const RN = { 1: 'Finale', 2: 'Halbfinale', 3: 'Viertelfinale', 4: 'Achtelfinale' };
function tourState(t) {
  const ids = t.pl.map(p => p.id), n = ids.length, rounds = [];
  if (t.kind === 'ko') {
    let s = [0]; while (s.length < n) s = s.flatMap(x => [x, s.length * 2 - 1 - x]);
    let cur = s.map(i => i < n ? ids[i] : 'bye'); const R = Math.log2(s.length);
    for (let r = 0; r < R; r++) {
      const g = []; for (let i = 0; i < cur.length; i += 2) { const [a, b] = [cur[i], cur[i + 1]]; g.push(a === 'bye' || b === 'bye' ? { bye: true, a: a === 'bye' ? b : a, win: a === 'bye' ? b : a } : pairing(t, `r${r}m${i / 2}`, a, b)); }
      rounds.push({ n: RN[R - r] || `Runde ${r + 1}`, g }); cur = g.map(x => x.win);
    }
    const all = rounds.flatMap(r => r.g).filter(g => !g.bye);
    return { rounds, all, done: !!cur[0], champ: cur[0] ? [cur[0]] : [], now: rounds.find(r => r.g.some(g => !g.win))?.n };
  }
  let c = n % 2 ? [...ids, null] : [...ids]; const N = c.length;
  for (let r = 0; r < N - 1; r++) {
    const g = []; let free = null;
    for (let i = 0; i < N / 2; i++) { let a = c[i], b = c[N - 1 - i]; if (!a || !b) { free = a || b; continue; } if (r % 2) [a, b] = [b, a]; g.push(pairing(t, `r${r}m${i}`, a, b)); }
    rounds.push({ n: `Runde ${r + 1}`, g, free }); c = [c[0], c[N - 1], ...c.slice(1, N - 1)];
  }
  const all = rounds.flatMap(r => r.g), done = all.every(g => g.win);
  const tab = ids.map(id => { const l = all.filter(g => g.win && (g.a === id || g.b === id)); return { id, n: l.length, s: l.filter(g => g.win === id).length, d: l.reduce((x, g) => x + (g.sc ? (g.a === id ? g.sc[0] - g.sc[1] : g.sc[1] - g.sc[0]) : 0), 0) }; });
  const tied = (a, b) => a.s === b.s && a.d === b.d, h2h = (a, b) => { const g = all.find(x => (x.a === a.id && x.b === b.id) || (x.a === b.id && x.b === a.id)); return !g?.win ? 0 : g.win === a.id ? -1 : 1; };
  tab.sort((a, b) => b.s - a.s || b.d - a.d);
  for (let i = 0; i < tab.length - 1; i++) if (tied(tab[i], tab[i + 1]) && !(tab[i + 2] && tied(tab[i], tab[i + 2])) && !(i && tied(tab[i - 1], tab[i])) && h2h(tab[i], tab[i + 1]) > 0) [tab[i], tab[i + 1]] = [tab[i + 1], tab[i]];
  let pos = 0; tab.forEach((x, i) => { const p = tab[i - 1], multi = p && tied(p, x) && ((tab[i - 2] && tied(tab[i - 2], x)) || (tab[i + 1] && tied(tab[i + 1], x))); if (!multi) pos = i + 1; x.pos = pos; });
  return { rounds, all, tab, done, champ: done ? tab.filter(x => x.pos === 1).map(x => x.id) : [], now: rounds.find(r => r.g.some(g => !g.win))?.n };
}
const tWho = (t, id) => who(t.pl.find(p => p.id === id) || { id, name: '?' });
function tourRow(t) {
  const s = tourState(t), p = s.all.filter(g => g.win).length;
  return `<button class="tc" data-tid="${t.id}">${s.done ? av(tWho(t, s.champ[0])) : `<span class="n tq">${p}/${s.all.length}</span>`}<span class="gr"><b>${esc(t.name)}</b><span class="mut sm">${s.done ? `${esc(andList(s.champ.map(i => tWho(t, i).name)))} ${s.champ.length > 1 ? 'teilen sich den Sieg' : 'hat gewonnen'} · ${dt(t.t0)}` : `${s.now} · ${t.pl.length} Spieler`}</span></span></button>`;
}
function tours() {
  const l = tList(), a = l.filter(t => !tourState(t).done), b = l.filter(t => !a.includes(t));
  return `<div class="row"><button class="ghost" data-go="home" aria-label="Zurück">‹</button><h1>Turniere</h1></div><button class="red" data-tnew style="margin-top:16px;width:100%">Neues Turnier</button>
  ${a.length ? `<section><h2>Laufend</h2>${a.map(tourRow).join('')}</section>` : ''}${b.length ? `<section><h2>Beendet</h2>${b.map(tourRow).join('')}</section>` : ''}${l.length ? '' : '<section><p class="mut">Noch gab es kein Turnier. Ab drei Spielern kann es losgehen.</p></section>'}`;
}
function tourNew() {
  const n = su.pl.length, ko = su.kind === 'ko', games = ko ? n - 1 : n * (n - 1) / 2, m = M[su.mode];
  const f = m.f.map(([k, t, v]) => `<div class="opt"><span>${t}</span><div class="chips">${v.map(([x, l]) => `<button data-opt="${k}" data-val='${JSON.stringify(x)}' aria-pressed="${su.o[k] === x}">${l}</button>`).join('')}</div></div>`).join('');
  return `<div class="row"><button class="ghost" data-go="tours" aria-label="Zurück">‹</button><h1>Neues Turnier</h1></div>
  <section><label for="tn" class="sm mut">Name</label><input id="tn" maxlength="30" autocomplete="off" value="${esc(su.name)}"></section>
  <section><h2>Wer macht mit?</h2><div class="pick">${pList().map(p => `<button data-tog="${p.id}" aria-pressed="${su.pl.some(q => q.id === p.id)}">${av(p)}${esc(p.name)}</button>`).join('')}</div></section>
  <section><h2>Turnierform</h2><div class="seg3 two">${[['ko', 'K.-o.'], ['rr', 'Jeder gegen jeden']].map(([k, t]) => `<button data-tkind="${k}" aria-pressed="${su.kind === k}">${t}</button>`).join('')}</div><p class="mut sm" style="margin-top:8px">${ko ? 'Wer verliert, ist raus. Geht es nicht genau auf, bekommen Ausgeloste in der ersten Runde ein Freilos.' : 'Alle spielen einmal gegeneinander. Es zählen Siege, dann der Unterschied an Legs, dann das direkte Duell.'}</p></section>
  <section><h2>Regeln</h2><div class="opt"><span>Spiel</span><div class="chips">${TMODES.map(k => `<button data-tmode="${k}" aria-pressed="${su.mode === k}">${M[k].n}</button>`).join('')}</div></div>${f}</section>
  <button class="red go" data-tmake ${n < 3 || n > 16 ? 'disabled' : ''}>${n < 3 ? 'Mindestens 3 Spieler' : n > 16 ? 'Höchstens 16 Spieler' : `Auslosen und starten (${games} Spiele)`}</button>`;
}
function pairCard(t, g) {
  const line = (id, i) => id ? `<div class="hr ${g.win === id ? 'won' : ''}">${av(tWho(t, id))}<span class="gr"><b>${esc(tWho(t, id).name)}</b>${g.win === id ? `<i>${g.wo ? 'Kampflos weiter' : 'Sieger'}</i>` : ''}</span><span class="n">${g.sc ? g.sc[i] : ''}</span></div>` : '<div class="hr"><span class="av"></span><span class="gr mut">Steht noch nicht fest</span></div>';
  const boss = C.adm || t.by === C.pid, may = boss || g.a === C.pid || g.b === C.pid, fresh = g.run && g.run.by !== C.pid && Date.now() - g.run.t1 < 18e5; let act = '';
  if (g.m) act = `<button class="ghost" data-res="${g.m.id}">Details</button>${vstate(g.m).s === 'wait' ? '<span class="mut sm">Noch nicht bestätigt</span>' : ''}`;
  else if (g.a && g.b && !g.win) act = `${g.run && canEdit(g.run) && g.run.by === C.pid ? `<button class="red" data-resume="${g.run.id}">Weiterspielen</button>` : fresh ? `<b class="live">Läuft gerade</b><button class="ghost" data-res="${g.run.id}">Ansehen</button>` : may ? `<button class="red" data-tgo="${g.k}">Spiel starten</button>` : ''}${boss ? `<button class="ghost" data-two="${g.k}">Kampflos</button>` : ''}`;
  else if (g.wo && boss) act = `<button class="ghost" data-two="${g.k}">Kampflos ändern</button>`;
  return `<div class="pc">${line(g.a, 0)}${line(g.b, 1)}${act ? `<div class="row wrap">${act}</div>` : ''}</div>`;
}
function tour() {
  const t = DB.tours[TI]; if (!t) { view = 'tours'; return tours(); }
  const s = tourState(t), c = s.champ.map(i => tWho(t, i)), o = t.mode === 'x01' ? `${t.o.start}, ` : `${M[t.mode].n}, `;
  return `<div class="row"><button class="ghost" data-go="tours" aria-label="Zurück">‹</button><h1>${esc(t.name)}</h1></div><p class="mut" style="margin-top:8px">${t.kind === 'ko' ? 'K.-o.' : 'Jeder gegen jeden'} · ${o}${t.o.sets > 1 ? t.o.sets + ' Sätze zum Sieg' : t.o.legs === 1 ? '1 Leg' : t.o.legs + ' Legs zum Sieg'} · ${s.all.filter(g => g.win).length} von ${s.all.length} Spielen fertig</p>
  ${s.done ? `<section class="champ"><div class="row wrap">${c.map(p => av(p)).join('')}</div><h2>${esc(andList(c.map(p => p.name)))} ${c.length > 1 ? 'teilen sich den Turniersieg' : 'gewinnt das Turnier'}</h2></section>` : ''}
  ${s.tab ? `<section><h2>Tabelle</h2><div class="tt"><div class="mut sm"><span></span><span>Spieler</span><span>Sp.</span><span>Siege</span><span>Legs</span></div>${s.tab.map(x => `<div><b class="n">${x.pos}</b><span class="row">${av(tWho(t, x.id))}<b>${esc(tWho(t, x.id).name)}</b></span><span>${x.n}</span><b class="n">${x.s}</b><span>${x.d > 0 ? '+' : ''}${x.d}</span></div>`).join('')}</div></section>` : ''}
  ${s.rounds.map(r => `<section><h2>${r.n}</h2><div class="gcs">${r.g.filter(g => !g.bye).map(g => pairCard(t, g)).join('')}</div>${r.g.some(g => g.bye) ? `<p class="mut sm" style="margin-top:8px">Freilos: ${esc(andList(r.g.filter(g => g.bye).map(g => tWho(t, g.a).name)))}</p>` : ''}${r.free ? `<p class="mut sm" style="margin-top:8px">${esc(tWho(t, r.free).name)} setzt aus.</p>` : ''}</section>`).join('')}
  ${C.adm ? `<button class="ghost" style="margin-top:28px" data-tdel="${t.id}">Turnier löschen</button>` : ''}`;
}
const tourHome = () => { const a = tList().filter(t => !tourState(t).done); return `<section><h2>Turnier</h2>${a.slice(0, 3).map(tourRow).join('')}<div class="row wrap" style="margin-top:12px"><button data-tnew>Neues Turnier</button>${tList().length ? '<button class="ghost" data-go="tours">Alle Turniere</button>' : ''}</div></section>`; };
const TACT = {
  abz: id => { abzP = id; abzL = false; go('abz'); }, abzd: id => { dlg.close(); ACT.abz(id); }, abzl: () => { abzL = true; go('abz'); }, tid: id => { TI = id; go('tour'); }, tnew: () => { su = { kind: 'ko', mode: 'x01', o: { ...M.x01.o, legs: 2 }, pl: [{ id: C.pid }], bot: 50, name: 'Turnier vom ' + new Date().toLocaleDateString('de-DE', { day: 'numeric', month: 'long' }) }; go('tnew'); },
  tkind: k => { su.kind = k; render(); }, tmode: k => { su.mode = k; su.o = { ...M[k].o, legs: 2 }; render(); },
  tmake: () => {
    const name = ($('#tn').value.trim() || su.name || 'Turnier').slice(0, 30), id = uid(), l = su.pl.map(p => { const w = who(p); return { id: p.id, name: w.name, col: w.col || '' }; });
    for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
    put('tours', id, { id, name, kind: su.kind, mode: su.mode, o: { ...su.o }, pl: l, t0: Date.now(), by: C.pid, wo: {} }); TI = id; go('tour');
  },
  tgo: k => { const t = DB.tours[TI], g = tourState(t).all.find(x => x.k === k); if (!g?.a || !g.b || g.win) return render(); const l = [g.a, g.b].map(i => { const w = tWho(t, i); return { id: i, name: w.name, col: w.col || '' }; }); if (Math.random() < .5) l.reverse(); newGame({ mode: t.mode, o: { ...t.o }, pl: l, tn: { id: t.id, k } }); },
  two: k => { const t = DB.tours[TI], g = tourState(t).all.find(x => x.k === k); if (!g) return; dlg.innerHTML = `<h2>Kampfloser Sieg</h2><p class="mut" style="margin:8px 0 14px">Wer kommt ohne Spiel weiter?</p>${[g.a, g.b].map(i => `<button class="tc" data-twin="${i}" data-twk="${k}">${av(tWho(t, i))}<b class="gr">${esc(tWho(t, i).name)}</b></button>`).join('')}<div class="row" style="margin-top:14px">${g.wo ? `<button class="gr" data-twin="" data-twk="${k}">Doch spielen</button>` : ''}<button class="ghost gr" data-close>Abbrechen</button></div>`; if (!dlg.open) dlg.showModal(); },
  twin: (id, b) => { const t = DB.tours[TI], wo = { ...t.wo }; if (id) wo[b.dataset.twk] = id; else delete wo[b.dataset.twk]; put('tours', t.id, { ...t, wo }); if (C.adm && t.by !== C.pid) logA('Turnier geändert', t.name); dlg.close(); render(); },
  tdel: id => { const n = DB.tours[id].name; ask('Turnier löschen?', 'Die gespielten Spiele bleiben im Verlauf.', 'Löschen', () => { put('tours', id, null); logA('Turnier gelöscht', n); go('tours'); }); },
  cfy: id => { cast(DB.matches[id], true); note('Spiel bestätigt'); render(); }, cfn: id => ask('Ergebnis ablehnen?', 'Das Spiel zählt dann nicht für Rangliste, Bilanz und Turnier. Du kannst es dir später anders überlegen.', 'Ablehnen', () => { cast(DB.matches[id], false); render(); }),
  cfall: () => { const l = toConfirm(); l.forEach(m => cast(m, true)); note(l.length + ' Spiele bestätigt'); render(); }, cadm: id => { cast(DB.matches[id], true, true); note('Als Admin bestätigt'); render(); },
  lgm: () => { LN += 50; unlog?.(); unlog = null; watchOnline(); }
};

/* ================= Admin-Protokoll =================
   dartsLog/{id} kann nur der Admin schreiben und lesen. Ändern oder löschen kann es niemand, auch der Admin nicht. */
let LG = null, LN = 20, unlog = null, logging = false;
function logA(a, x = '', id = uid() + uid()) { if (!C.adm) return; (C.lg ||= []).push({ id, a, x: String(x).slice(0, 200) }); saveC(); flushLog(); }
async function flushLog() {
  if (logging || !fb || !user || !C.adm || !C.lg?.length || navigator.onLine === false) return; logging = true;
  while (C.adm && user && C.lg?.length) { const { id, a, x } = C.lg[0]; try { await fb.log(id, { uid: user.uid, own: isOwner(), dev: device(), a, x }); } catch (e) { if (e?.code !== 'permission-denied') break; } C.lg.shift(); saveC(); }
  logging = false;
}
function logView() {
  return `<section><h2>Protokoll</h2><p class="mut">Was als Admin geändert wurde. Einträge kann niemand löschen.</p>${LG === null ? '<p class="mut" style="margin-top:10px">Wird geladen …</p>' : LG.length ? LG.map(l => `<div class="jn"><b>${esc(String(l.a).slice(0, 60))}</b>${l.x ? `<span>${esc(String(l.x).slice(0, 200))}</span>` : ''}<span class="mut sm">${ago(l.t)} · ${esc(String(l.dev).slice(0, 80))}${l.own === true ? ', mit E-Mail' : ''}</span></div>`).join('') : '<p style="margin-top:10px">Noch keine Einträge.</p>'}${LG && LG.length >= LN ? '<button class="ghost" data-lgm style="margin-top:12px">Ältere anzeigen</button>' : ''}</section>`;
}

/* ================= Bildschirm anlassen =================
   Nur im laufenden Spiel. Nach 10 Minuten ohne Eingabe darf das Handy wieder ausgehen. */
let wl = null, wlb = false, wlt = 0;
const unwake = () => { clearTimeout(wlt); wl?.release?.().catch(() => {}); wl = null; };
async function awake() {
  if (view !== 'game' || document.hidden) return unwake();
  clearTimeout(wlt); wlt = setTimeout(unwake, 6e5); if (wl || wlb || !navigator.wakeLock) return;
  wlb = true; try { const w = await navigator.wakeLock.request('screen'); w.addEventListener('release', () => { if (wl === w) wl = null; }); wl = w; if (view !== 'game') unwake(); } catch {} wlb = false;
}

/* ================= Level und Abzeichen =================
   Nichts davon wird gespeichert: Alles wird aus den Spielen berechnet, die zählen (rated). Darum gelten alte Spiele mit,
   und ein gelöschtes oder abgelehntes Spiel nimmt seine Punkte wieder mit.
   Punkte: 1 pro Dart (höchstens TAGMAX am Tag), SIEG pro Sieg gegen andere Nutzer, dazu Punkte für jede Abzeichenstufe. */
const TAGMAX = 300, SIEG = 25, STP = [30, 100, 300], STN = ['Bronze', 'Silber', 'Gold'];
// [Schlüssel, Name, Stufen, Text für ein Ziel, Zeichnung, kleiner ist besser]
const BADGES = [
  ['darts', 'Dauerwerfer', [500, 5000, 25000], n => `${nf(n)} Darts geworfen`, '<path d="M6 18L16 8M14 5l1 4 4 1 2-3-4-1-1-3z"/><path d="M6 18l-2 2"/>'],
  ['win', 'Siegertyp', [5, 25, 100], n => `${n} Spiele gegen andere gewonnen`, '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 5H5q0 4 3 4M16 5h3q0 4-3 4M12 13v4M8.500 20h7l-1-3h-5z"/>'],
  ['max', 'Hundertachtzig', [1, 10, 50], n => `${n}-mal die 180 geworfen`, '<path d="M4 9l2-1v8M10.500 8a2 2 0 1 0 .01 0M10.500 12a2 2 0 1 0 .01 0M17.500 8q-2.500 0-2.500 4t2.500 4 2.500-4-2.500-4z"/>'],
  ['trip', 'Triple-Jäger', [50, 500, 2500], n => `${nf(n)} Triples getroffen`, '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4.500"/><path d="M12 12l6-6"/>'],
  ['dbl', 'Doppelkönig', [50, 500, 2500], n => `${nf(n)} Doppel getroffen`, '<path d="M4 17l-1-9 5 4 4-6 4 6 5-4-1 9zM5 20h14"/>'],
  ['bull', 'Volltreffer', [10, 100, 500], n => `${n}-mal genau ins Bull`, '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>'],
  ['co', 'Hohes Finish', [60, 100, 150], n => `Ein Finish von ${n} oder mehr`, '<path d="M5 21V4M5 5q4-2 7 0t7 0v8q-4 2-7 0t-7 0"/>'],
  ['avg', 'In Form', [40, 60, 80], n => `Average von ${n} in einem Spiel`, '<path d="M3 18l6-6 4 3 8-9M15 6h6v6"/>'],
  ['leg', 'Blitzleg', [30, 21, 15], n => `Ein 501-Leg mit höchstens ${n} Darts`, '<path d="M13 2L5 13h6l-1 9 8-12h-6z"/>', 1],
  ['tag', 'Dranbleiber', [3, 7, 30], n => `${n} Tage hintereinander geworfen`, '<path d="M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M9 15l2 2 4-4"/>'],
  ['mode', 'Allrounder', [4, 8, 12], n => `${n} verschiedene Spielarten gespielt`, '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4z"/><circle cx="16.500" cy="16.500" r="3.500"/>'],
  ['tour', 'Turniersieger', [1, 3, 10], n => n === 1 ? 'Ein Turnier gewonnen' : `${n} Turniere gewonnen`, '<path d="M4 4v4h5M4 16v4h5M9 6v12M9 12h6M15 9h6v6h-6z"/>'],
  ['train', 'Trainingsweltmeister', [10, 50, 200], n => `${n} Trainings mit mindestens 9 Darts`, '<path d="M3 10v4M6 7v10M18 7v10M21 10v4M6 12h12"/>'],
  ['f26', 'Der Klassiker', [1, 10, 50], n => `${n}-mal 20, 5 und 1 geworfen: die berühmte 26`, '<path d="M5 9a3 3 0 1 1 5 2l-5 5h6M19 8q-5 1-5 5.500a2.500 2.500 0 1 0 2.500-2.500q-2 0-2.500 2"/>']
];
const nf = n => n.toLocaleString('de-DE'), TITEL = ['Anfänger', 'Kneipenspieler', 'Hobbyspieler', 'Vereinsspieler', 'Ligaspieler', 'Scheibenprofi', 'Titeljäger', 'Meister', 'Legende'];
const lvAb = l => 50 * l * (l - 1), lvOf = x => Math.floor((1 + Math.sqrt(1 + x / 12.5)) / 2), titel = l => TITEL[Math.min(TITEL.length - 1, Math.floor(l / 5))];
const pcache = new Map(); // DV zählt hoch, sobald sich Daten ändern
/* ohne: Spiel, das nicht mitgerechnet wird. So sieht man, was genau dieses Spiel gebracht hat. */
function progress(pid, ohne = '') {
  const key = pid + '|' + ohne, old = pcache.get(key); if (old && old.v === DV && old.o === C.old && old.t === day0()) return old.r;
  const s = { darts: 0, win: 0, max: 0, trip: 0, dbl: 0, bull: 0, co: 0, avg: 0, leg: 0, tag: 0, mode: 0, tour: 0, train: 0, f26: 0 }, days = new Map(), modes = new Set();
  for (const m of Object.values(DB.matches)) {
    if (m.id === ohne || !rated(m)) continue; const i = m.pl.findIndex(p => p.id === pid); if (i < 0) continue;
    const S = stateOf(m.id); let n = 0, pts = 0;
    for (const d of S.darts) if (d.p === i) { n++; pts += d.pts; if (d.m === 3) s.trip++; else if (d.m === 2) { s.dbl++; if (d.s === 25) s.bull++; } }
    if (!n) continue; s.darts += n; modes.add(m.mode); const t = new Date(m.t0).setHours(0, 0, 0, 0); days.set(t, (days.get(t) || 0) + n);
    if (m.done && !M[m.mode].tr && humans(m.pl).length > 1 && m.pl[m.w]?.id === pid) s.win++; if (M[m.mode].tr && n >= 9) s.train++;
    for (const v of S.visits) if (v.p === i && v.darts.length === 3) { const q = v.darts; if (q.every(d => d.s === 20 && d.m === 3)) s.max++; if (q.every(d => d.m === 1) && q.map(d => d.s).sort((a, b) => a - b).join() === '1,5,20') s.f26++; }
    if (m.mode === 'x01') {
      if (m.done && n >= 30) s.avg = Math.max(s.avg, pts / n * 3);
      for (const v of S.visits) if (v.p === i && v.co) s.co = Math.max(s.co, v.before);
      if (m.o.start === 501) for (const l of S.legs) if (l.p === i) s.leg = s.leg ? Math.min(s.leg, l.darts[i]) : l.darts[i];
    }
  }
  const dl = [...days.keys()].sort((a, b) => a - b); let run = 0, prev = 0; for (const t of dl) { run = prev && Math.round((t - prev) / 864e5) === 1 ? run + 1 : 1; prev = t; s.tag = Math.max(s.tag, run); }
  const serie = prev && Math.round((day0() - prev) / 864e5) <= 1 ? run : 0; s.mode = modes.size; s.avg = Math.floor(s.avg * 10) / 10;
  const tn = ohne && DB.matches[ohne]?.tn?.id; for (const t of Object.values(DB.tours)) if (t.id !== tn && t.pl.some(p => p.id === pid)) { const q = tourState(t); if (q.done && q.champ.includes(pid)) s.tour++; }
  const b = BADGES.map(([k, , st, , , kl]) => st.filter(x => kl ? s[k] && s[k] <= x : s[k] >= x).length);
  const xp = [...days.values()].reduce((a, n) => a + Math.min(n, TAGMAX), 0) + s.win * SIEG + b.reduce((a, n) => a + STP.slice(0, n).reduce((x, y) => x + y, 0), 0), lv = lvOf(xp);
  const r = { s, b, xp, lv, von: lvAb(lv), bis: lvAb(lv + 1), serie, heute: days.get(day0()) || 0 }; if (pcache.size > 60) pcache.clear(); pcache.set(key, { v: DV, o: C.old, t: day0(), r }); return r;
}
const medal = (i, st, cls = '') => `<span class="md s${st} ${cls}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${BADGES[i][4]}</svg>${st ? `<i>${'●'.repeat(st)}</i>` : ''}</span>`;
const lvBar = r => `<div class="lvb" role="img" aria-label="${r.xp - r.von} von ${r.bis - r.von} Punkten bis Level ${r.lv + 1}"><i style="width:${Math.round((r.xp - r.von) / (r.bis - r.von) * 100)}%"></i></div>`;
function lvHome() {
  const r = progress(C.pid), g = topB(r, 5);
  return `<section><button class="lvh" data-abz="${C.pid}"><span class="lvn n">${r.lv}</span><span class="gr"><span class="row sp"><b>${titel(r.lv)}</b><span class="mut sm">noch ${nf(r.bis - r.xp)} Punkte</span></span>${lvBar(r)}${g.length ? `<span class="row mds">${g.map(x => medal(x.i, x.st)).join('')}</span>` : '<span class="mut sm">Hol dir dein erstes Abzeichen</span>'}</span></button>${r.serie > 1 ? `<p class="mut sm" style="margin-top:8px">${r.heute ? `Du hast ${r.serie} Tage hintereinander geworfen.` : `Wirf heute noch, dann sind es ${r.serie + 1} Tage hintereinander.`}</p>` : ''}${pList().length > 1 ? '<button style="margin-top:10px" data-abzl>Abzeichen der anderen</button>' : ''}</section>`;
}
let abzP = '', abzL = false;
const topB = (r, n) => BADGES.map((b, i) => ({ i, st: r.b[i] })).filter(x => x.st).sort((a, b) => b.st - a.st).slice(0, n);
const offen = pid => Object.values(DB.matches).filter(m => has(m, pid) && vstate(m).s === 'wait').length;
function badges_() {
  const pid = DB.players[abzP] ? abzP : C.pid, p = who({ id: pid }), r = progress(pid), num = (k, x) => k === 'avg' ? f1(x) : nf(x);
  const row = ([k, n, st, t, , kl], i) => { const z = r.b[i], nx = st[z], v = r.s[k], part = z > 2 ? 100 : kl ? (v ? Math.min(99, nx / v * 100) : 0) : Math.min(100, v / nx * 100); return `<div class="bd">${medal(i, z)}<div class="gr"><div class="row sp"><b>${n}</b><span class="mut sm">${z ? STN[z - 1] : ''}</span></div><p class="sm">${z > 2 ? t(st[2]) : STN[z] + ': ' + t(nx)}</p>${z > 2 ? '<p class="mut sm">Höchste Stufe erreicht</p>' : `<div class="lvb"><i style="width:${Math.round(part)}%"></i></div><p class="mut sm">${kl ? v ? `Dein bestes: ${v} Darts` : 'Noch kein 501-Leg gewonnen' : `${num(k, v)} von ${num(k, nx)}`}</p>`}</div></div>`; };
  const tab = `<h1>Level und Abzeichen</h1><div class="seg3 two" style="margin-top:14px"><button data-abz="${abzL ? pid : C.pid}" aria-pressed="${!abzL && pid === C.pid}">Meine</button><button data-abzl aria-pressed="${abzL || pid !== C.pid}">Alle Spieler</button></div>`;
  if (abzL) return tab + `<section>${pList().map(q => ({ q, r: progress(q.id) })).sort((a, b) => b.r.xp - a.r.xp).map(({ q, r }) => { const g = topB(r, 5); return `<button class="tc abl" data-abz="${q.id}">${av(q)}<span class="gr"><span class="row sp"><b>${esc(q.name)}</b><span class="mut sm">Level ${r.lv}, ${titel(r.lv)}</span></span>${g.length ? `<span class="row mds">${g.map(x => medal(x.i, x.st)).join('')}</span>` : `<span class="mut sm">${offen(q.id) ? 'Wartet auf Bestätigung' : 'Noch kein Abzeichen'}</span>`}</span><span class="mut" aria-hidden="true">›</span></button>`; }).join('')}</section>`;
  const w = offen(pid);
  return tab + `
  <section class="lvt"><span style="zoom:1.9">${av(p)}</span><div class="gr">${pid === C.pid ? '' : `<b>${esc(p.name)}</b>`}<h2>Level ${r.lv}: ${titel(r.lv)}</h2>${lvBar(r)}<p class="mut sm">${nf(r.xp)} Punkte, noch ${nf(r.bis - r.xp)} bis Level ${r.lv + 1}</p></div></section>${w ? `<p class="mut" style="margin-top:14px">${w === 1 ? 'Ein Spiel wartet' : w + ' Spiele warten'} noch auf Bestätigung und ${w === 1 ? 'zählt' : 'zählen'} erst danach.</p>` : ''}
  <section><h2>Abzeichen: ${r.b.reduce((a, x) => a + x, 0)} von ${BADGES.length * 3} Stufen</h2><div class="bds">${BADGES.map(row).join('')}</div></section>
  <section><h2>So sammelst du Punkte</h2><p>1 Punkt pro Dart, höchstens ${TAGMAX} am Tag. ${SIEG} Punkte für einen Sieg gegen andere Nutzer. Für Abzeichen gibt es ${STP[0]} (Bronze), ${STP[1]} (Silber) und ${STP[2]} Punkte (Gold).</p><p class="mut" style="margin-top:6px">Spiele gegen andere zählen erst, wenn alle Mitspieler sie bestätigt haben.</p></section>`;
}
/* Was hat dieses Spiel gebracht? Steht auf der Ergebnisseite. */
function gained(c) {
  if (!c.done) return ''; const l = humans(c.pl).filter(p => DB.players[p.id]); if (!l.length) return '';
  if (!rated(c)) return vstate(c).s === 'wait' ? '<p class="mut" style="margin-top:14px">Punkte und Abzeichen gibt es, sobald das Spiel bestätigt ist.</p>' : '';
  return `<section style="margin-top:22px">${l.map(q => { const a = progress(q.id, c.id), b = progress(q.id), neu = b.b.map((z, i) => ({ i, z, n: z > a.b[i] })).filter(x => x.n), up = b.lv > a.lv; return `<button class="gn" data-abz="${q.id}">${av(who(q))}<span class="gr"><span class="row sp"><b>${esc(who(q).name)}</b><b class="pts">+${nf(Math.max(0, b.xp - a.xp))} Punkte</b></span>${up ? `<span class="up">Aufgestiegen auf Level ${b.lv}!</span>` : ''}${lvBar(b)}${neu.map(x => `<span class="row nb">${medal(x.i, x.z, 'pop')}<span><b>Neues Abzeichen: ${BADGES[x.i][1]}</b><span class="mut sm">${STN[x.z - 1]}: ${BADGES[x.i][3](BADGES[x.i][2][x.z - 1])}</span></span></span>`).join('')}</span></button>`; }).join('')}</section>`;
}

/* Verlauf: Wer hat wann gegen wen gespielt? H.k Spiele oder Training, H.p Spieler, H.q Gegner, H.n Anzahl */
let H = { k: 'duel', p: '', q: '', n: 30 };
const solo = m => !!M[m.mode].tr || m.pl.length < 2, has = (m, id) => m.pl.some(p => p.id === id);
const UNIT = { killer: 'Leben', atc: 'Felder', baseball: 'Runs' };
const unit = S => S.o.sets > 1 && E.LEGGED[S.mode] ? 'Sätze' : E.LEGGED[S.mode] ? 'Legs' : UNIT[S.mode] || 'Punkte';
const points = (S, i) => { const P = S.P[i]; return S.o.sets > 1 && E.LEGGED[S.mode] ? P.sets : E.LEGGED[S.mode] ? P.allLegs : S.mode === 'killer' ? P.lives : P.score; };
const dayName = t => { const n = Math.round((day0() - new Date(t).setHours(0, 0, 0, 0)) / 864e5); return n === 0 ? 'Heute' : n === 1 ? 'Gestern' : new Date(t).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', ...(new Date(t).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }); };
const avgOf = (m, S, i) => m.mode === 'x01' || m.mode === 'free' ? 'Ø ' + f1(E.liveAvg(S, i)) : '';
/* Siege von a und b in Spielen, die nur die beiden gegeneinander hatten */
function duels(a, b) { const l = mList().filter(m => m.done && !solo(m) && counts(m) && m.pl.length === 2 && has(m, a) && has(m, b)), w = id => l.filter(m => m.pl[m.w]?.id === id).length; return { n: l.length, a: w(a), b: w(b) }; }
function gameCard(m) {
  const S = stateOf(m.id), w = m.done ? S.winner : null, live = !m.done && Date.now() - m.t1 < 9e5;
  const vs = vstate(m).s, tag = m.done ? vs === 'wait' ? 'Nicht bestätigt' : vs === 'no' ? 'Abgelehnt' : w === -1 ? 'Unentschieden' : '' : live ? 'Läuft gerade' : 'Nicht beendet';
  const top = `<span class="hm"><span>${hm(m.t0)} Uhr · ${esc(mName(m))}${m.pl.length > 2 ? ` · ${m.pl.length} Spieler` : ''}</span>${tag ? `<b class="${live ? 'live' : ''}">${tag}</b>` : ''}</span>`;
  if (m.pl.length > 2) {
    const o = m.pl.map((p, i) => i).sort((a, b) => (b === w) - (a === w) || points(S, b) - points(S, a));
    return `<button class="gc" data-res="${m.id}">${top}${o.map(i => { const p = who(m.pl[i]); return `<span class="hr ${i === w ? 'won' : ''}">${av(p)}<span class="gr"><b>${esc(p.name)}</b>${i === w ? '<i>Sieger</i>' : ''}</span><span class="mut sm">${avgOf(m, S, i)}</span><span class="n">${points(S, i)}</span></span>`; }).join('')}<span class="hu">${unit(S)}</span></button>`;
  }
  const side = i => { const p = who(m.pl[i]); return `<span class="hs ${i === w ? 'won' : ''}">${av(p)}<b>${esc(p.name)}</b><span class="mut sm">${!m.done && m.mode === 'x01' ? `Rest ${S.P[i].rem} · ` : ''}${avgOf(m, S, i)}</span>${i === w ? '<i>Sieger</i>' : ''}</span>`; };
  return `<button class="gc" data-res="${m.id}">${top}<span class="hv">${side(0)}<span class="hx"><span class="n">${points(S, 0)} : ${points(S, 1)}</span><span class="hu">${unit(S)}</span></span>${side(1)}</span></button>`;
}
/* Anzeigetafel auf der Spielseite: laufend zählt der Stand im Leg (501: Rest), am Ende das Ergebnis */
function standBox(S, m) {
  if (m.mode === 'free') return '';
  const x = m.mode === 'x01', rest = x || m.mode === 'c121', lg = E.LEGGED[m.mode], live = !m.done && Date.now() - m.t1 < 9e5, many = m.pl.length !== 2;
  const now = i => rest ? S.P[i].rem : m.mode === 'killer' ? S.P[i].lives : S.P[i].score, val = i => m.done ? points(S, i) : now(i);
  const u = m.done ? unit(S) : rest ? 'Rest' : UNIT[m.mode] || 'Punkte', legs = i => `${S.o.sets > 1 ? `Sätze ${S.P[i].sets} · ` : ''}Legs ${S.P[i].legs}`;
  const inf = i => { const v = [...S.visits].reverse().find(q => q.p === i); return [!m.done && lg && S.o.legs * S.o.sets > 1 ? legs(i) : '', m.done && x && m.pl.length > 1 ? 'Rest ' + S.P[i].rem : '', !m.done && x && v ? 'Zuletzt ' + (v.bust ? 'Bust' : v.sum) : '', avgOf(m, S, i)].filter(Boolean).map(t => `<span class="mut sm">${t}</span>`).join(''); };
  const on = i => !m.done && S.cur === i && m.pl.length > 1, turn = i => on(i) ? '<i>Am Wurf</i>' : '';
  const head = m.done ? '' : `<span class="hm"><span>${lg && S.o.legs * S.o.sets > 1 ? `${S.o.sets > 1 ? `Satz ${S.set}, ` : ''}Leg ${S.legs.filter(l => l.set === S.set).length + 1}` : 'Spielstand'}</span><b class="${live ? 'live' : ''}">${live ? 'Läuft gerade' : 'Unterbrochen'}</b></span>`;
  if (many) return `<section class="gc st">${head}${m.pl.map((q, i) => { const p = who(q); return `<div class="hr ${on(i) ? 'won' : ''}">${av(p)}<span class="gr"><b>${esc(p.name)}</b>${turn(i)}<span class="si">${inf(i)}</span></span><span class="n">${val(i)}</span></div>`; }).join('')}<span class="hu">${u}</span></section>`;
  const side = i => { const p = who(m.pl[i]); return `<span class="hs ${on(i) || (m.done && S.winner === i) ? 'won' : ''}">${av(p)}<b>${esc(p.name)}</b>${inf(i)}${turn(i)}</span>`; };
  return `<section class="gc st">${head}<div class="hv">${side(0)}<span class="hx"><span class="n" aria-label="${val(0)} zu ${val(1)}">${val(0)} : ${val(1)}</span><span class="hu">${u}</span></span>${side(1)}</div></section>`;
}
function trainCard(m) {
  const S = stateOf(m.id), p = who(m.pl[0]), n = S.darts.length, a = avgOf(m, S, 0), v = a || (m.mode === 'c121' ? S.P[0].made : points(S, 0)), u = a ? '' : m.mode === 'c121' ? 'Finishes' : m.mode === 'precision' ? 'Treffer' : unit(S);
  return `<button class="tc" data-res="${m.id}">${av(p)}<span class="gr"><b>${esc(p.name)}</b><span class="mut sm">${hm(m.t0)} Uhr · ${m.mode === 'x01' ? esc(mName(m)) + ' allein' : esc(mName(m))} · ${n} ${n === 1 ? 'Dart' : 'Darts'}${m.done ? '' : ' · nicht beendet'}</span></span><span class="hx"><span class="n">${v}</span>${u ? `<span class="hu">${u}</span>` : ''}</span></button>`;
}
function balance() {
  if (H.k !== 'duel' || !H.p) return '';
  const me = who({ id: H.p }), l = mList().filter(m => m.done && !solo(m) && counts(m) && has(m, H.p));
  if (H.q) { const o = who({ id: H.q }), d = duels(H.p, H.q); return `<section class="hb2"><div class="hv"><span class="hs">${av(me)}<b>${esc(me.name)}</b></span><span class="hx"><span class="n">${d.a} : ${d.b}</span><span class="hu">Siege</span></span><span class="hs">${av(o)}<b>${esc(o.name)}</b></span></div><button class="ghost" data-hq="">Alle Gegner von ${esc(me.name)}</button></section>`; }
  if (!l.length) return '';
  const won = l.filter(m => m.pl[m.w]?.id === H.p).length, op = pList().filter(p => p.id !== H.p).map(p => ({ p, d: duels(H.p, p.id) })).filter(q => q.d.n).sort((a, b) => b.d.n - a.d.n);
  return `<section><h2>Bilanz von ${esc(me.name)}</h2><p class="mut">${won} von ${l.length} ${l.length === 1 ? 'Spiel' : 'Spielen'} gewonnen.${op.length ? ' Tippe auf einen Gegner, um nur eure Duelle zu sehen.' : ''}</p>${op.map(({ p, d }) => `<button class="tc" data-hq="${p.id}">${av(p)}<span class="gr"><b>gegen ${esc(p.name)}</b><span class="mut sm">${d.n} ${d.n === 1 ? 'Duell' : 'Duelle'}</span></span><span class="n">${d.a} : ${d.b}</span></button>`).join('')}</section>`;
}
function hist() {
  if (H.p && !DB.players[H.p]) H.p = H.q = ''; if (H.q && !DB.players[H.q]) H.q = '';
  const all = mList().filter(m => m.d), t = H.k === 'train', l = all.filter(m => solo(m) === t && (!H.p || has(m, H.p)) && (!H.q || (has(m, H.q) && m.pl.length === 2))), days = [];
  for (const m of l.slice(0, H.n)) { const d = dayName(m.t0); if (days.at(-1)?.d !== d) days.push({ d, l: [] }); days.at(-1).l.push(m); }
  const nm = H.p ? esc(who({ id: H.p }).name) : '', none = t ? `${nm || 'Hier'} hat noch nicht trainiert.` : `${nm} hat noch gegen niemanden gespielt.`;
  return `<h1>Verlauf</h1><p class="mut" style="margin:6px 0 16px">${t ? 'Wer hat wann trainiert?' : 'Wer hat wann gegen wen gespielt?'} Tippe auf einen Eintrag für alle Details.</p>
  <div class="seg3 two">${[['duel', 'Spiele', 0], ['train', 'Training', 1]].map(([k, n, s]) => `<button data-hk="${k}" aria-pressed="${H.k === k}">${n} (${all.filter(m => solo(m) === !!s).length})</button>`).join('')}</div>
  <div class="chips sc hp" style="margin-top:12px"><button data-hp="" aria-pressed="${!H.p}">Alle</button>${pList().map(p => `<button data-hp="${p.id}" class="row" aria-pressed="${H.p === p.id}">${av(p)}${esc(p.name)}</button>`).join('')}</div>
  ${t ? '' : confirmList()}${balance()}
  ${days.map(q => `<section class="hd"><h2>${q.d}</h2><div class="${t ? '' : 'gcs'}">${q.l.map(t ? trainCard : gameCard).join('')}</div></section>`).join('') || `<section><p>${H.p ? none : t ? 'Noch hat niemand trainiert.' : 'Noch hat niemand gegeneinander gespielt.'}</p><button class="red" style="margin-top:14px" data-mode="${t ? 'free' : 'x01'}">${t ? 'Training starten' : 'Spiel starten'}</button></section>`}
  ${l.length > H.n ? `<button class="ghost" style="width:100%;margin-top:20px" data-hn>Ältere anzeigen (${l.length - H.n})</button>` : ''}`;
}

/* ================= Analyse ================= */
const day0 = () => new Date().setHours(0, 0, 0, 0), mkey = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const inCat = (m, c) => !c || c === 'all' || !!M[m.mode].tr === (c === 'train');
function collect(pid, scope, mode, leg, cat) {
  let ms = mList().filter(m => m.d && m.pl.some(p => p.id === pid) && vote(m, pid)?.ok !== false && (mode === 'all' || m.mode === mode) && inCat(m, cat)); const now = Date.now();
  if (/^m:/.test(scope)) ms = mList().filter(m => m.id === scope.slice(2) && m.pl.some(p => p.id === pid));
  else if (/^\d{4}-/.test(scope)) ms = ms.filter(m => mkey(m.t0) === scope);
  else if (scope === 'today') ms = ms.filter(m => m.t0 >= day0()); else if (scope === '7' || scope === '30') ms = ms.filter(m => m.t0 >= now - scope * 864e5);
  else if (['leg', 'set', 'match'].includes(scope)) ms = ms.filter(m => stateOf(m.id).darts.some(d => m.pl[d.p].id === pid)).slice(0, 1);
  return ms.map(m => {
    let S = stateOf(m.id); const p = m.pl.findIndex(q => q.id === pid); let ok = null;
    const mine = S.darts.filter(d => d.p === p), la = mine[mine.length - 1];
    if (scope === 'leg' && la) ok = q => q.leg === la.leg; if (scope === 'set' && la) ok = q => q.set === la.set;
    if (/^m:/.test(scope) && leg !== 'all') ok = leg[0] === 's' ? q => q.set === +leg.slice(1) : q => q.leg === +leg;
    if (ok) S = { ...S, darts: S.darts.filter(ok), visits: S.visits.filter(ok), legs: S.legs.filter(ok) };
    return { S, p, t: m.t0, id: m.id };
  });
}
let AD = null;
/* Rangliste: R.on sichtbar, R.m Monat (JJJJ-MM), 'all' oder '' für den neuesten, R.s Wertung */
let R = { on: false, m: '', s: 'win' };
const MIND = 30; // so viele Darts braucht man für die Average-Wertung
const anaTabs = () => `<h1>Analyse</h1><div class="seg3 two" style="margin-top:14px"><button data-rk="" aria-pressed="${!R.on}">Spieler</button><button data-rk="1" aria-pressed="${R.on}">Rangliste</button></div>`;
const monthName = k => new Date(k + '-15').toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
function ranking() {
  const ms = mList().filter(rated), months = [...new Set(ms.map(m => mkey(m.t0)))], sel = R.m === 'all' || months.includes(R.m) ? R.m : months[0] || 'all', l = sel === 'all' ? ms : ms.filter(m => mkey(m.t0) === sel);
  const rows = pList().map(p => {
    const mine = l.filter(m => has(m, p.id)), g = mine.filter(m => m.done && !M[m.mode].tr && humans(m.pl).length > 1);
    const st = E.x01Stats(mine.filter(m => m.mode === 'x01').map(m => ({ S: stateOf(m.id), p: m.pl.findIndex(q => q.id === p.id) })));
    return { p, n: g.length, win: g.filter(m => m.pl[m.w]?.id === p.id).length, avg: st.avg, darts: st.darts, max: st.b['180'] };
  });
  const k = R.s, ok = r => k === 'avg' ? r.darts >= MIND : k === 'win' ? r.n > 0 : r.darts > 0, val = r => k === 'avg' ? Math.round(r.avg * 10) : r[k];
  const l1 = rows.filter(ok).sort((a, b) => val(b) - val(a) || (k === 'win' ? a.n - b.n : 0) || b.avg - a.avg), l2 = rows.filter(r => !ok(r));
  const tie = (a, b) => val(a) === val(b) && (k !== 'win' || a.n === b.n); let pos = 0;
  const line = r => [k !== 'win' && `${r.win} ${r.win === 1 ? 'Sieg' : 'Siege'}`, k === 'win' && `aus ${r.n} ${r.n === 1 ? 'Spiel' : 'Spielen'}`, k !== 'avg' && r.darts > 0 && 'Ø ' + f1(r.avg), k === 'avg' && r.darts + ' Darts', k !== 'max' && `${r.max}× 180`].filter(Boolean).join(' · ');
  const row = (r, i) => { if (i === 0 || !tie(l1[i - 1], r)) pos = i + 1; return `<button class="tc rk ${pos === 1 && val(r) > 0 ? 'first' : ''}" data-rp="${r.p.id}" data-rpm="${sel}"><span class="n pl">${pos}</span>${av(r.p)}<span class="gr"><b>${esc(r.p.name)}</b><span class="mut sm">${line(r)}</span></span><span class="n v">${k === 'avg' ? f1(r.avg) : r[k]}</span></button>`; };
  const why = { win: 'Gezählt werden beendete Spiele gegen andere Nutzer, die alle Mitspieler bestätigt haben. Training und Spiele nur gegen den Computer zählen nicht. Bei gleich vielen Siegen liegt vorne, wer dafür weniger Spiele gebraucht hat.', avg: `Average pro 3 Darts aus 501 & Co. Dafür braucht man mindestens ${MIND} Darts in diesem Zeitraum.`, max: 'Gezählt werden alle 180er aus 501 & Co., auch allein gespielt.' }[k];
  return `${anaTabs()}<select id="rmon" aria-label="Zeitraum" style="margin-top:12px">${months.map(m => `<option value="${m}" ${m === sel ? 'selected' : ''}>${monthName(m)}</option>`).join('')}<option value="all" ${sel === 'all' ? 'selected' : ''}>Gesamte Zeit</option></select>
  <div class="chips" style="margin-top:12px">${[['win', 'Siege'], ['avg', 'Average'], ['max', '180er']].map(([q, t]) => `<button data-rs="${q}" aria-pressed="${k === q}">${t}</button>`).join('')}</div>
  <section>${l1.map(row).join('') || '<p>In diesem Zeitraum gibt es dafür noch keine Spiele.</p>'}${l2.length && l1.length ? `<p class="mut sm" style="margin-top:14px">Noch nicht in der Wertung: ${l2.map(r => esc(r.p.name)).join(', ')}</p>` : ''}<p class="mut sm" style="margin-top:14px">${why}</p></section>`;
}
function ana() {
  if (R.on) return ranking();
  if (!DB.players[A.p]) A.p = pList()[0].id;
  if (/^m:/.test(A.scope) && !DB.matches[A.scope.slice(2)]?.pl.some(p => p.id === A.p)) A.scope = 'all';
  const all = mList().filter(m => m.pl.some(p => p.id === A.p)), months = [...new Set(all.map(m => mkey(m.t0)))], modes = [...new Set(all.filter(m => inCat(m, A.cat)).map(m => m.mode))], tn = A.cat === 'train', one = /^m:/.test(A.scope);
  const list = collect(A.p, A.scope, one ? 'all' : A.mode, A.leg, A.cat), raw = list.flatMap(({ S, p }) => S.darts.filter(d => d.p === p)), st = E.x01Stats(list), fs = E.x01Stats(list, 'free'), T = st.darts ? st : fs;
  const D = raw.filter(d => (A.di === 'all' || d.i === +A.di) && (!A.ex || d.e)); AD = { D, list, raw };
  const cnt = {}; D.forEach(d => { const k = d.s + '|' + d.m; cnt[k] = (cnt[k] || 0) + 1; }); AD.cnt = cnt; AD.top = Object.entries(cnt).sort((a, b) => b[1] - a[1]);
  const chip = (k, t) => `<button data-sc="${k}" aria-pressed="${A.scope === k}">${t}</button>`, mn = k => new Date(k + '-15').toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
  let legs = ''; if (one) { const S = stateOf(A.scope.slice(2)), ls = [...new Set(S.darts.map(d => d.set + '|' + d.leg))], ss = [...new Set(S.darts.map(d => d.set))]; if (ls.length > 1) legs = `<select id="aleg" aria-label="Leg oder Satz"><option value="all">Ganzes Spiel</option>${ss.length > 1 ? ss.map(s => `<option value="s${s}" ${A.leg === 's' + s ? 'selected' : ''}>Satz ${s}</option>`).join('') : ''}${ls.map(q => { const [s, l] = q.split('|'); return `<option value="${l}" ${A.leg === l ? 'selected' : ''}>${ss.length > 1 ? 'Satz ' + s + ', ' : ''}Leg ${l}</option>`; }).join('')}</select>`; }
  const est = D.filter(d => !d.e).length, bar = (t, v, mx, r, col) => `<div class="hb"><b>${t}</b><div class="bar"><i style="width:${mx ? v / mx * 100 : 0}%;${col ? 'background:' + col : ''}"></i></div><span>${r}</span></div>`;
  const head = `${/^m:/.test(A.scope) ? '<h1>Analyse</h1>' : anaTabs()}<div class="chips sc" style="margin-top:14px">${pList().map(p => `<button data-ap="${p.id}" aria-pressed="${A.p === p.id}" class="row">${av(p)}${esc(p.name)}</button>`).join('')}</div>
  ${one ? '' : `<div class="seg3" style="margin-top:12px">${[['all', 'Alles'], ['game', 'Spiele'], ['train', 'Training']].map(([k, t]) => `<button data-cat="${k}" aria-pressed="${A.cat === k}">${t}</button>`).join('')}</div>`}
  <div class="chips sc" style="margin-top:10px">${one ? `<button aria-pressed="true" data-sc="all">${esc(mName(DB.matches[A.scope.slice(2)]))} vom ${dt(DB.matches[A.scope.slice(2)].t0)} ×</button>` : ''}${tn && !one ? '' : chip('leg', 'Letztes Leg') + chip('set', 'Letzter Satz')}${chip('match', tn ? 'Letztes Training' : 'Letztes Spiel')}${chip('today', 'Heute')}${chip('7', '7 Tage')}${chip('30', '30 Tage')}${chip('all', 'Alles')}</div>
  <div class="row" style="margin-top:10px">${one ? legs : `<select id="amon" aria-label="Monat"><option value="">Monat wählen</option>${months.map(k => `<option value="${k}" ${A.scope === k ? 'selected' : ''}>${mn(k)}</option>`).join('')}</select><select id="amode" aria-label="Spielmodus"><option value="all">${tn ? 'Alle Trainings' : 'Alle Modi'}</option>${modes.map(k => `<option value="${k}" ${A.mode === k ? 'selected' : ''}>${M[k].n}</option>`).join('')}</select>`}</div>`;
  if (!raw.length) return head + `<section class="split"><div class="bw"><svg viewBox="${VB}">${board({ mute: 1 })}</svg></div><div><h2>Hier landen deine Darts</h2><p class="mut">Für diese Auswahl gibt es noch keine Würfe. Sobald du spielst, siehst du jeden Treffer auf der Scheibe.</p></div></section>` + trendSec();
  const [t0] = AD.top, x = st.darts > 0, dr = drift(D), adv = advice(list);
  const boardSec = `<section class="split"><div><div class="chips" style="margin-bottom:10px">${[['pts', 'Alle Treffer'], ['heat', 'Heatmap'], ['seg', 'Felder']].map(([k, t]) => `<button data-av="${k}" aria-pressed="${A.v === k}">${t}</button>`).join('')}</div><div class="bw" id="abw"><svg viewBox="${VB}" id="ab" role="img" aria-label="Dartscheibe mit ${D.length} Treffern"></svg><canvas id="hc" width="426" height="426"></canvas></div><p class="mut sm" id="asel" style="margin-top:8px;min-height:21px">Tippe auf ein Feld, um die Treffer zu zählen.</p>
  <div class="chips" style="margin-top:8px">${[['all', 'Alle Darts'], ['0', '1.'], ['1', '2.'], ['2', '3.']].map(([k, t]) => `<button data-di="${k}" aria-pressed="${A.di === k}">${t}</button>`).join('')}${raw.some(d => !d.e) ? `<button data-ex aria-pressed="${A.ex}">Nur genaue</button>` : ''}</div>${est ? `<p class="mut sm" style="margin-top:8px">${est} von ${D.length} Darts kamen über die Tasten. Ihr Feld stimmt, die Stelle darin ist geschätzt (offener Ring).</p>` : ''}</div>
  <div>${t0 ? `<h2>${L(...t0[0].split('|').map(Number)).replace(/^(\d+)$/, 'Single $1')} triffst du am häufigsten</h2><p class="mut" style="margin:6px 0 12px">${D.length} Darts. ${dr}</p>${AD.top.slice(0, 10).map(([k, v]) => bar(L(...k.split('|').map(Number)), v, t0[1], `${v} · ${f1(v / D.length * 100)} %`)).join('')}` : '<p class="mut">Kein Dart passt zu diesem Filter.</p>'}</div></section>`;
  const mc = list.some(q => q.S.mode === 'cricket') ? `<div><b>${f1(E.mpr(list))}</b><span>Marks pro Runde (Cricket)</span></div>` : '';
  const key = `<section><h2>Kennzahlen</h2><div class="kp">${x ? `<div class="hi"><b>${f1(st.avg)}</b><span>3-Dart-Average</span></div><div><b>${f1(st.f9)}</b><span>Erste 9 Darts</span></div><div><b>${pc(st.coPct)}</b><span>Checkout (${st.co}/${st.att})</span></div><div><b>${st.hiCo || '–'}</b><span>Höchstes Finish</span></div><div><b>${st.hi}</b><span>Höchste Aufnahme</span></div><div><b>${st.best || '–'}</b><span>Bestes Leg (Darts)</span></div><div><b>${st.legsW}/${st.legsP}</b><span>Legs gewonnen</span></div><div><b>${pc(st.visits ? st.bust / st.visits * 100 : 0)}</b><span>Überworfen</span></div>` : ''}${fs.darts ? `<div class="${x ? '' : 'hi'}"><b>${f1(fs.avg)}</b><span>Average im freien Training</span></div>${x ? '' : `<div><b>${f1(fs.f9)}</b><span>Erste 9 Darts</span></div><div><b>${fs.hi}</b><span>Beste Aufnahme</span></div><div><b>${fs.b['180']}</b><span>180er</span></div>`}` : ''}${mc}<div><b>${pc(raw.filter(d => d.m === 3).length / raw.length * 100)}</b><span>Triple-Quote</span></div><div><b>${raw.length}</b><span>Darts geworfen</span></div></div>${T.darts ? '' : '<p class="mut sm" style="margin-top:10px">Average und Checkout-Quote gibt es in 501 & Co., den Average auch im freien Training.</p>'}</section>`;
  const mx = Math.max(...Object.values(T.b)), pos = T.pos.map(q => q[0] ? q[1] / q[0] : 0), db1 = Object.entries(st.dbl).sort((a, b) => b[1].a - a[1].a).slice(0, 10);
  const more = T.darts ? `<section class="split"><div><h2>Aufnahmen</h2>${[['180', '180'], ['140+', '140'], ['100+', '100'], ['60+', '60'], ['unter 60', '0']].map(([t, k]) => bar(t.replace('unter ', '< '), T.b[k], mx, `${T.b[k]} · ${pc(T.visits ? T.b[k] / T.visits * 100 : 0)}`)).join('')}</div><div><h2>Welcher Dart sitzt?</h2>${pos.map((v, i) => bar(i + 1 + '. Dart', v, Math.max(...pos), 'Ø ' + f1(v), v === Math.max(...pos) ? 'var(--yl)' : '')).join('')}</div></section>${db1.length ? `<section><h2>Deine Doppel</h2><p class="mut sm" style="margin-bottom:8px">Trefferquote, wenn du das Leg mit einem Dart beenden konntest</p>${db1.map(([k, v]) => bar(k, v.h / v.a, 1, `${pc(v.h / v.a * 100)} · ${v.h}/${v.a}`)).join('')}</section>` : ''}` : '';
  return head + boardSec + trendSec() + key + more + adv + duel() + badges();
}
function drift(D) {
  const q = offsets(collectOff(D)); if (q.length < 15) return '';
  const x = q.reduce((a, d) => a + d.x, 0) / q.length, y = q.reduce((a, d) => a + d.y, 0) / q.length, p = [];
  if (Math.abs(x) >= 3) p.push(Math.round(Math.abs(x)) + ' mm zu weit ' + (x < 0 ? 'links' : 'rechts')); if (Math.abs(y) >= 3) p.push(Math.round(Math.abs(y)) + ' mm zu ' + (y < 0 ? 'hoch' : 'tief'));
  return p.length ? 'Beim Punktewerfen landest du im Schnitt ' + p.join(' und ') + '.' : 'Deine Würfe ziehen in keine Richtung.';
}
// Zielpunkt: im Präzisionstest bekannt, in X01 beim Punktewerfen aus der Nähe zu T20/T19 erschlossen
const collectOff = D => D.filter(d => d.e && (d.tm && d.tm !== undefined && d.ts || d.rem > 180));
const offsets = D => D.map(d => { const c = d.rem ? [[20, 3], [19, 3]].map(q => E.centre(...q)).sort((a, b) => Math.hypot(d.x - a.x, d.y - a.y) - Math.hypot(d.x - b.x, d.y - b.y))[0] : E.centre(d.ts, d.tm); return { x: d.x - c.x, y: d.y - c.y, k: !d.rem }; }).filter(o => o.k || Math.hypot(o.x, o.y) < 95);
function advice(list) {
  let D = list.filter(q => q.S.mode === 'precision').flatMap(({ S, p }) => S.darts.filter(d => d.p === p && d.e)), sure = D.length >= 30;
  if (!sure) D = collectOff(list.flatMap(({ S, p }) => S.darts.filter(d => d.p === p)));
  const o = offsets(D); if (o.length < 30) return `<section><h2>Dein bestes Ziel</h2><p class="mut">Ab 30 genau angetippten Darts im Präzisionstest oder in 501 rechnet die App aus, ob sich für dich T20, T19 oder ein anderes Feld mehr lohnt. Freies Training zählt hier nicht mit, weil die App dein Ziel dort nicht kennt.</p></section>`;
  const r = E.bestTargets(o).slice(0, 5), sp = Math.sqrt(o.reduce((a, d) => a + d.x * d.x + d.y * d.y, 0) / o.length);
  return `<section><h2>Ziel am besten auf ${L(r[0].s, r[0].m)}</h2><p class="mut" style="margin:4px 0 10px">Berechnet aus deiner Streuung (${Math.round(sp)} mm, ${o.length} Darts): so viele Punkte pro Aufnahme bringt dir jedes Ziel.${sure ? '' : ' Dein Ziel ist hier geschätzt. Der Präzisionstest macht es genauer.'}</p>${r.map((q, i) => `<div class="hb"><b>${L(q.s, q.m)}</b><div class="bar"><i style="width:${q.avg / r[0].avg * 100}%;${i ? '' : 'background:var(--yl)'}"></i></div><span>${f1(q.avg)} Pkt.</span></div>`).join('')}</section>`;
}
function duel() {
  const o = pList().filter(p => p.id !== A.p).map(p => { const ms = mList().filter(m => m.done && m.w >= 0 && counts(m) && m.pl.length > 1 && m.pl.some(q => q.id === p.id) && m.pl.some(q => q.id === A.p)); return { p, a: ms.filter(m => m.pl[m.w].id === A.p).length, b: ms.filter(m => m.pl[m.w].id === p.id).length, n: ms.length }; }).filter(q => q.n);
  return o.length ? `<section><h2>Direkte Duelle, insgesamt</h2>${o.map(q => `<div class="row" style="padding:8px 0;border-bottom:1px solid var(--ln)">${av(q.p)}<span class="gr">gegen ${esc(q.p.name)}</span><b class="n" style="font-size:28px">${q.a} : ${q.b}</b></div>`).join('')}</section>` : '';
}
function badges() {
  const l = collect(A.p, 'all', 'all', 'all'), s = E.x01Stats(l), w = l.filter(q => { const m = DB.matches[q.id]; return m.done && m.pl.length > 1 && m.w === q.p; }).length, dn = l.reduce((a, q) => a + q.S.darts.filter(d => d.p === q.p).length, 0), modes = new Set(l.map(q => q.S.mode)).size;
  const sh = l.some(({ S, p }) => S.mode === 'shanghai' && S.msg?.text === 'Shanghai!' && S.winner === p), rh = l.some(({ S, p }) => S.visits.some(v => v.p === p && v.darts.filter(d => d.s === 25 && d.m === 2).length === 3));
  const B = [['Erster Sieg', 'Gewinne ein Spiel', w > 0], ['Ton', 'Wirf 100 oder mehr', s.hi >= 100], ['Maximum', 'Wirf eine 180', s.b['180'] > 0], ['Großes Finish', 'Checke 100 oder mehr', s.hiCo >= 100], ['Big Fish', 'Checke 170', s.hiCo === 170], ['Bullseye-Trio', 'Dreimal Bull in einer Aufnahme', rh], ['Shanghai', 'Gewinne mit Single, Doppel, Triple', sh], ['Kurzes Leg', 'Gewinne 501 mit 21 Darts oder weniger', l.some(({ S, p }) => S.mode === 'x01' && S.o.start >= 501 && S.legs.some(q => q.p === p && q.darts[p] <= 21))], ['Vielseitig', 'Spiele 6 verschiedene Modi', modes >= 6], ['1000 Darts', `${Math.min(dn, 1000)} von 1000 geworfen`, dn >= 1000]];
  return `<section><h2>Erfolge: ${B.filter(b => b[2]).length} von ${B.length}</h2><div class="bad">${B.map(b => `<div class="${b[2] ? 'ok' : ''}"><b>${b[0]}</b><span class="sm">${b[1]}</span></div>`).join('')}</div></section>`;
}
const ramp = t => { const c = [[29, 49, 41], [122, 32, 44], [226, 60, 48], [255, 190, 60], [255, 246, 214]], p = Math.min(.999, t) * 4, i = p | 0, f = p - i; return c[i].map((v, k) => Math.round(v + (c[i + 1][k] - v) * f)); };
function heat(g, D) {
  if (!D.length) return;
    const N = 142, a = new Float32Array(N * N), sg = D.length > 300 ? 2.6 : D.length > 60 ? 3.4 : 4.4, R = Math.ceil(sg * 3);
    for (const d of D) { const cx = (d.x + 213) / 3, cy = (d.y + 213) / 3; for (let y = Math.max(0, cy - R | 0); y < Math.min(N, cy + R); y++) for (let x = Math.max(0, cx - R | 0); x < Math.min(N, cx + R); x++) a[y * N + x] += Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * sg * sg)); }
    let m = 0; for (const v of a) if (v > m) m = v; const o = document.createElement('canvas'); o.width = o.height = N; const h = o.getContext('2d'), im = h.createImageData(N, N);
    a.forEach((v, i) => { const t = v / m, c = ramp(t); im.data.set([...c, Math.min(1, t * 3) * 225], i * 4); }); h.putImageData(im, 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(o, 0, 0, 426, 426);
}
let hv = 'pts', hitD = [];
const hitView = () => `<div class="chips" style="margin-bottom:10px">${[['pts', 'Alle Treffer'], ['heat', 'Heatmap']].map(([k, t]) => `<button data-hv="${k}" aria-pressed="${hv === k}">${t}</button>`).join('')}</div><div class="bw"><svg viewBox="${VB}" id="rb" role="img" aria-label="Dartscheibe mit Treffern"></svg><canvas id="rc" width="426" height="426"></canvas></div>`;
function hitDraw() { if (!$('#rb')) return; $('#rb').innerHTML = board({ mute: 1 }) + (hv === 'pts' ? hitD.map(q => dot(q.d, 0, q.c)).join('') : ''); const g = $('#rc').getContext('2d'); g.clearRect(0, 0, 426, 426); if (hv === 'heat') heat(g, hitD.map(q => q.d)); }
function anaDraw() {
  drawTrend(); const s = $('#ab'); if (!s) return; const { D, cnt, top } = AD, mx = top[0]?.[1] || 1;
  s.innerHTML = board({ mute: 1, fill: A.v === 'seg' ? (a, m) => { const n = cnt[a + '|' + m]; return n ? `rgb(${ramp(.12 + .88 * Math.sqrt(n / mx))})` : null; } : null }) + (A.v === 'pts' ? D.slice(-4000).map(d => dot(d, 0, '#ffd84a')).join('') : '');
  const cv = $('#hc'), g = cv.getContext('2d'); g.clearRect(0, 0, 426, 426);
  if (A.v === 'heat') heat(g, D);
  s.onclick = e => { const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(s.getScreenCTM().inverse()), z = E.segAt(q.x, q.y), n = cnt[z.s + '|' + z.m] || 0, all = D.filter(d => d.s === z.s).length; $('#asel').textContent = `${L(z.s, z.m)}: ${n} Treffer (${f1(D.length ? n / D.length * 100 : 0)} %)` + (z.s && z.s < 25 ? `, die ${z.s} insgesamt ${all}` : ''); };
}
// Average über die Zeit: Punkte und Darts je Zeitraum zusammengezählt, nicht der Mittelwert der Spiel-Averages
const GR = { d: ['Tage', 14, 'Tag'], w: ['Wochen', 12, 'Woche'], m: ['Monate', 12, 'Monat'], e: ['Einzeln', 30, 'Mal'] };
const back = (g, i) => { const n = new Date(); return g === 'd' ? new Date(n.getFullYear(), n.getMonth(), n.getDate() - i) : g === 'w' ? new Date(n.getFullYear(), n.getMonth(), n.getDate() - (n.getDay() + 6) % 7 - i * 7) : new Date(n.getFullYear(), n.getMonth() - i, 1); };
function trendData() {
  const ser = [['x01', 'Spiele (501 & Co.)', '#f4e8ca', 'game'], ['free', 'Freies Training', '#ffd84a', 'train']].filter(q => A.cat === 'all' || A.cat === q[3]).map(([k, n, c]) => ({ n, c, l: collect(A.p, 'all', k, 'all').map(({ S, p, t }) => { const d = S.darts.filter(q => q.p === p); return { t, d: d.length, p: d.reduce((s, q) => s + q.pts, 0) }; }).filter(q => q.d) }));
  const g = A.gr; let B;
  if (g === 'e') B = ser.flatMap(s => s.l.filter(q => q.d >= 9).map(q => ({ s, q }))).sort((x, y) => x.q.t - y.q.t).slice(-GR.e[1]).map(({ s, q }) => ({ t: q.t, lb: new Date(q.t).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' }), full: dt(q.t) + ', ' + hm(q.t), of: s, q }));
  else {
    B = Array.from({ length: GR[g][1] }, (_, i) => { const k = GR[g][1] - 1 - i, a = back(g, k), b = back(g, k - 1), sh = d => d.toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' }); return { t: +a, e: +b, lb: g === 'm' ? a.toLocaleDateString('de-DE', { month: 'short' }) : sh(a), full: g === 'd' ? dt(a) : g === 'w' ? 'Woche ab ' + dt(a) : a.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }) }; });
    const f = B.findIndex(b => ser.some(s => s.l.some(q => q.t >= b.t && q.t < b.e))); if (f > 0) B = B.slice(Math.min(f, B.length - 7));
  }
  for (const s of ser) s.pt = B.map((b, i) => { const l = g === 'e' ? b.of === s ? [b.q] : [] : s.l.filter(q => q.t >= b.t && q.t < b.e), d = l.reduce((x, q) => x + q.d, 0); return d ? { i, d, n: l.length, v: l.reduce((x, q) => x + q.p, 0) / d * 3 } : null; }).filter(Boolean);
  return { ser, B, any: ser.some(s => s.l.length) };
}
function trendSec() {
  const T = AD.T = trendData(); if (!T.any) return '';
  const s = T.ser.find(q => q.pt.length > 1) || T.ser.find(q => q.pt.length), p = s?.pt || [], z = p[p.length - 1], y = p[p.length - 2], df = y ? Math.round((z.v - y.v) * 10) / 10 : 0;
  const tx = !z ? 'In diesem Zeitraum hast du nicht geworfen. Wähle Wochen oder Monate.' : !y ? 'Bisher gibt es hier erst einen Wert. Ab dem zweiten siehst du die Entwicklung.' : `${s.n}: zuletzt ${f1(z.v)}, ${df ? f1(Math.abs(df)) + (df > 0 ? ' besser' : ' schlechter') + ' als' : 'genauso wie'} beim Wert davor. Bester Wert: ${f1(Math.max(...p.map(q => q.v)))}.`;
  return `<section id="trsec"><h2>So entwickelt sich dein Average</h2><div class="seg3 four" style="margin-bottom:10px">${Object.entries(GR).map(([k, v]) => `<button data-gr="${k}" aria-pressed="${A.gr === k}">${v[0]}</button>`).join('')}</div><p class="mut">${tx}</p>
  <div class="row wrap sm" style="margin-top:8px;gap:4px 18px">${T.ser.filter(q => q.pt.length).map(q => `<span class="row" style="gap:7px"><i style="width:18px;height:4px;border-radius:2px;background:${q.c}"></i>${q.n}</span>`).join('')}</div>
  <svg id="tr" style="width:100%;height:230px;display:block;margin-top:6px;cursor:pointer" role="img" aria-label="Verlauf des Averages"></svg><p class="sm" id="trs" style="min-height:42px" aria-live="polite"><span class="mut">Tippe auf den Graphen für die genauen Werte.</span></p></section>`;
}
function drawTrend(sel = -1) {
  const s = $('#tr'), T = AD?.T; if (!s || !T) return; const v = T.ser.flatMap(q => q.pt.map(p => p.v)), n = T.B.length; if (!v.length) { s.style.display = 'none'; $('#trs').textContent = ''; return; }
  const W = s.clientWidth, H = 230, hi = Math.ceil((Math.max(...v) + 3) / 10) * 10, lo = Math.max(0, Math.floor((Math.min(...v) - 3) / 10) * 10), X = i => n < 2 ? W / 2 : 40 + i * (W - 62) / (n - 1), Y = q => H - 32 - (q - lo) / (hi - lo) * (H - 56), st = Math.max(1, Math.ceil(n * 46 / (W - 62)));
  let o = [lo, (lo + hi) / 2, hi].map(q => `<path d="M34 ${Y(q)}H${W}" stroke="#2b6350"/><text x="0" y="${Y(q) + 5}" fill="#b7cdbb" font-size="13">${Math.round(q)}</text>`).join('');
  if (sel >= 0) o += `<path d="M${X(sel)} 10V${H - 28}" stroke="#b7cdbb" stroke-dasharray="3 4"/>`;
  T.B.forEach((b, i) => { if ((n - 1 - i) % st === 0) o += `<text x="${X(i)}" y="${H - 8}" text-anchor="middle" fill="#b7cdbb" font-size="13">${b.lb}</text>`; });
  for (const q of T.ser) if (q.pt.length) {
    const z = q.pt[q.pt.length - 1];
    o += `<path d="M${q.pt.map(p => X(p.i).toFixed(1) + ' ' + Y(p.v).toFixed(1)).join('L')}" fill="none" stroke="${q.c}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>` + q.pt.map(p => `<circle cx="${X(p.i)}" cy="${Y(p.v)}" r="${p === z || p.i === sel ? 6 : 4}" fill="${q.c}" stroke="#0e3a2d" stroke-width="2"/>`).join('');
  }
  s.innerHTML = o;
  if (sel >= 0) $('#trs').innerHTML = `<b>${T.B[sel].full}</b><br>` + (T.ser.map(q => [q, q.pt.find(p => p.i === sel)]).filter(q => q[1]).map(([q, p]) => `${q.n}: Ø ${f1(p.v)} aus ${p.d} Darts`).join(' · ') || 'Nicht geworfen');
  s.onclick = e => { const x = e.clientX - s.getBoundingClientRect().left; let b = 0; T.B.forEach((_, i) => { if (Math.abs(X(i) - x) < Math.abs(X(b) - x)) b = i; }); drawTrend(b); };
}
let rz = 0; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => view === 'ana' && drawTrend(), 150); });

/* ================= Online-Anzeige und Admin-Fenster =================
   Jedes Gerät meldet jede Minute und bei jedem Wechsel, was offen ist (dartsOnline/{pid}). Lesen darf das nur der Admin. */
let bk = '', bto = 0, ON = {}, unon = null, onerr = false;
function beat(force) {
  if (!fb || !user || !C.pid || !unsub || navigator.onLine === false) return;
  const o = { on: !document.hidden, v: view, m: view === 'game' ? G.id : '' }, k = JSON.stringify(o); if (!force && k === bk) return;
  bk = k; fb.beat(C.pid, o).catch(() => {}); if (force) hello();
}
function beatSoon() { clearTimeout(bto); bto = setTimeout(beat, 1200); }
setInterval(() => { if (!document.hidden) beat(true); }, 60000);
setInterval(() => { if (view === 'adm' && !document.hidden) redraw(); }, 15000);
function watchOnline() {
  if (view !== 'adm' || !C.adm || !fb) { unon?.(); unon = null; unlog?.(); unlog = null; return; }
  if (!unlog) unlog = fb.logs(LN, l => { LG = l; redraw(); }, () => { onerr = true; LG = []; redraw(); });
  if (!unon) unon = fb.online(l => { onerr = false; ON = {}; for (const o of l) if (okId.test(o.id)) ON[o.id] = o; redraw(); }, () => { onerr = true; redraw(); });
}
const isOn = p => ON[p.id]?.on === true && Date.now() - ON[p.id].t < 150000;
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 2 ? 'gerade eben' : m < 60 ? `vor ${m} Minuten` : m < 1440 && new Date(t).getDate() === new Date().getDate() ? `heute um ${hm(t)}` : `${dt(t)}, ${hm(t)}`; };
function doing(p) {
  const o = ON[p.id], T = { home: 'Auf der Startseite', setup: 'Richtet ein Spiel ein', ana: 'Schaut die Analyse an', hist: 'Im Verlauf', res: 'Schaut ein Ergebnis an', pl: 'Bei Spielern und Einstellungen', adm: 'Im Admin-Fenster', tour: 'Schaut ein Turnier an', tours: 'Bei den Turnieren', tnew: 'Plant ein Turnier', abz: 'Schaut Abzeichen an' };
  if (o.v !== 'game') return `<span class="mut sm">${Object.hasOwn(T, o.v) ? T[o.v] : 'In der App'}</span>`;
  const m = okId.test(o.m) ? DB.matches[o.m] : null; if (!m) return '<span class="mut sm">Startet gerade ein Spiel</span>';
  const S = stateOf(m.id), st = m.pl.map((q, i) => { const d = S.darts.filter(x => x.p === i), a = d.length ? 'Ø ' + f1(d.reduce((s, x) => s + x.pts, 0) / d.length * 3) : 'noch kein Dart'; return `<span class="row sp sm"><span>${esc(who(q).name)}</span><span>${m.mode === 'x01' ? `Rest <b>${S.P[i].rem}</b> · ${a}` : m.mode === 'free' ? `${d.length} Darts · ${a}` : `${d.length} Darts`}</span></span>`; }).join('');
  return `<span class="sm">Spielt gerade <b>${esc(mName(m))}</b>${M[m.mode].tr ? ' (Training)' : ''}</span>${st}`;
}
function admin() {
  const l = pList(), on = l.filter(isOn), d0 = new Date().setHours(0, 0, 0, 0);
  const row = (p, body, btn = '') => `<div class="ar">${av(p)}<div class="gr"><b class="n" style="font-size:22px">${esc(p.name)}</b>${body}</div>${btn}</div>`;
  return `<h1>Admin</h1>${resets.length ? `<button class="red" data-go="pl" style="margin-top:14px">${resets.length === 1 ? '1 PIN-Anfrage' : resets.length + ' PIN-Anfragen'} ansehen</button>` : ''}
  ${guard()}${joinList()}
  <section><h2>Jetzt online: ${on.length}</h2>${onerr ? '<p class="mut">Die Online-Anzeige ist gesperrt. Trag die neuen Regeln in Firebase ein und lade die App neu.</p>' : on.length ? on.map(p => row(p, doing(p), ON[p.id].v === 'game' && DB.matches[ON[p.id].m] ? `<button data-res="${ON[p.id].m}">Ansehen</button>` : '')).join('') : '<p class="mut">Gerade ist niemand online.</p>'}</section>
  <section><h2>Alle Nutzer</h2>${l.map(p => { const n = mList().filter(m => m.pl.some(q => q.id === p.id)), h = n.filter(m => m.t0 >= d0).length; return row(p, `<span class="mut sm">${isOn(p) ? 'Online' : ON[p.id]?.t ? 'Zuletzt online: ' + ago(ON[p.id].t) : 'War noch nicht online'}</span><span class="mut sm">${h} heute, ${n.length} Spiele insgesamt · ${inUse(roster?.[p.id]) ? 'PIN festgelegt' : 'noch keine PIN'}</span>`, `<button class="ghost" data-edit="${p.id}">Ändern</button>`); }).join('')}</section>
  ${adminDevices()}
  ${logView()}
  ${locked() ? '' : `<section><h2>Anmeldungen erlauben</h2><p class="mut">${isOpen() ? 'Offen: Wer den Link hat, kann eine Anmeldung anfragen. Rein kommt nur, wer den Code von dir bekommt. Schicken Trolle viele Anfragen, sperre sie hier ganz.' : 'Gesperrt: Nur bestehende Nutzer mit PIN kommen in die App. PIN-Anfragen funktionieren weiter.'}</p><button class="${isOpen() ? 'red' : ''}" data-open style="margin-top:12px">${isOpen() ? 'Neue Anmeldungen sperren' : 'Neue Anmeldungen erlauben'}</button></section>`}`;
}

/* ================= Spieler & Einstellungen ================= */
function players() {
  const sw = (k, t) => `<label class="sw">${t}<input type="checkbox" id="s-${k}" data-set="${k}" ${cfgS[k] ? 'checked' : ''}></label>`;
  const S = full ? 'Der Speicher ist voll. Erstelle eine Sicherung und lösche alte Spiele im Verlauf.' : C.adm ? 'Zusätzlich kannst du alles als Datei sichern oder eine frühere Sicherung einlesen.' : 'Zusätzlich kannst du alles als Datei sichern.';
  return `<div class="row sp"><h1>Spieler</h1>${C.adm ? '<button class="red" data-newp>Neuer Spieler</button>' : ''}</div>${resets.length ? `<section class="ask"><h2>PIN-Anfragen</h2><p class="mut" style="margin:6px 0">Frag kurz nach, ob die Anfrage wirklich von der Person kommt.</p>${resets.map(r => `<div class="row wrap" style="padding:10px 0;border-top:1px solid var(--ln)"><span class="gr"><b>${esc(roster[r.pid].name)}</b> <span class="mut sm">${dt(+r.t || 0)}, ${hm(+r.t || 0)}</span></span><button class="red" data-yesr="${esc(r.id)}">Freigeben</button><button class="ghost" data-nor="${esc(r.id)}">Ablehnen</button></div>`).join('')}</section>` : ''}<div class="pcs" style="margin-top:14px">${pList().map(p => { const s = E.x01Stats(collect(p.id, 'all', 'x01', 'all')), w = mList().filter(m => m.done && m.pl.length > 1 && m.pl[m.w]?.id === p.id).length; return `<button data-edit="${p.id}">${av(p)}<span class="gr"><b class="n" style="font-size:25px">${esc(p.name)}</b><br><span class="mut sm">${s.darts ? `Ø ${f1(s.avg)} · ` : ''}${w} ${w === 1 ? 'Sieg' : 'Siege'}${s.b['180'] ? ` · ${s.b['180']}× 180` : ''}</span></span><span class="mut sm">${C.adm || p.id === C.pid ? 'Ändern' : ''}</span></button>`; }).join('')}</div>
  <section><h2>Einstellungen</h2>${sw('caller', 'Ansager liest Punkte vor')}<label class="sw">Sprache des Ansagers<select id="s-lang" data-set="lang"><option value="en">Englisch</option><option value="de" ${cfgS.lang === 'de' ? 'selected' : ''}>Deutsch</option></select></label>${sw('sound', 'Geräusch beim Einschlag')}${sw('wide', 'Doppel- und Triple-Ringe zum Tippen breiter zeichnen')}</section>
  <section><h2>Angemeldet als ${esc(DB.players[C.pid]?.name || '')}${C.adm ? ' (Admin)' : ''}</h2><p class="mut" id="cst2" role="status">${esc(status())}</p><p class="mut sm" style="margin-top:6px">${C.adm ? 'Im Admin-Fenster siehst du, wer online ist.' : esc(adminName()) + ' sieht als Admin, wann du online bist und was du gerade spielst.'}</p><div class="row wrap" style="margin-top:12px"><button data-newpin>PIN ändern</button><button class="ghost" data-out>Abmelden</button></div></section>
  <section><h2>Sicherungsdatei</h2><p class="mut">${S}</p><div class="row wrap" style="margin-top:12px"><button data-exp="json">Sicherung erstellen</button><button data-exp="csv">Alle Würfe als Tabelle (CSV)</button>${C.adm ? '<button class="ghost" data-imp>Sicherung einlesen</button><input type="file" id="impf" accept=".json,application/json" hidden>' : ''}</div></section>`;
}
let ed = null;
function editP(id) { ed = id ? { ...DB.players[id] } : { id: uid(), name: '', av: Object.keys(AV)[pList().length % 12], col: COL[pList().length % 8], fav: 0, t: Date.now(), neu: 1 }; drawEd(); if (!dlg.open) dlg.showModal(); }
function drawEd() {
  dlg.innerHTML = `<div class="row" style="gap:14px"><div style="zoom:1.7">${av(ed)}</div><div class="gr"><label for="en" class="sm mut">Name</label><input id="en" maxlength="18" value="${esc(ed.name)}"></div></div>
  <div class="row wrap" style="margin:16px 0"><button class="crm gr" data-ph>Eigenes Foto</button>${ed.photo ? '<button class="ghost" data-phx>Foto entfernen</button>' : ''}${ed.id === C.pid && !ed.neu ? '<button data-newpin>PIN ändern</button>' : ''}${ed.neu ? '' : `<button data-abzd="${ed.id}">Abzeichen</button>`}<input type="file" id="phf" accept="image/*" hidden></div>
  <h3>Figur</h3><div class="avs" style="margin:8px 0 16px">${Object.keys(AV).map(k => `<button data-fig="${k}" aria-label="Figur ${k}" aria-pressed="${!ed.photo && ed.av === k}"><span class="av" style="--c:transparent">${avSvg(k)}</span></button>`).join('')}</div>
  <h3>Farbe der Darts</h3><div class="cols" style="margin:8px 0 16px">${COL.map((c, i) => `<button data-col="${c}" style="--c:${c}" aria-label="Farbe ${i + 1}" aria-pressed="${ed.col === c}"></button>`).join('')}</div>
  <label for="ef"><h3>Lieblingsdoppel</h3></label><select id="ef" style="margin:8px 0 4px"><option value="0">Keins</option>${Array.from({ length: 20 }, (_, i) => `<option ${ed.fav === i + 1 ? 'selected' : ''} value="${i + 1}">D${i + 1}</option>`).join('')}</select><p class="mut sm">Die Checkout-Tipps führen dich bevorzugt auf dieses Doppel.</p>
  <div class="row" style="margin-top:18px"><button class="red gr" data-esave>Speichern</button><button class="ghost" data-close>Abbrechen</button></div>${ed.neu || !C.adm || ed.id === conf?.admin ? '' : `${inUse(roster?.[ed.id]) ? '<button class="ghost" style="width:100%;margin-top:8px" data-free>PIN entfernen</button>' : ''}<button class="ghost" style="width:100%;margin-top:8px" data-edel>Spieler löschen</button>`}`;
}
const keep = () => { if ($('#en')) { ed.name = $('#en').value; ed.fav = +$('#ef').value; } };
async function photo(f) {
  try { const u = URL.createObjectURL(f), i = new Image(); await new Promise((r, j) => { i.onload = r; i.onerror = j; i.src = u; }); const s = Math.min(i.naturalWidth, i.naturalHeight), c = document.createElement('canvas'); c.width = c.height = 176; c.getContext('2d').drawImage(i, (i.naturalWidth - s) / 2, (i.naturalHeight - s) / 2.6, s, s, 0, 0, 176, 176); URL.revokeObjectURL(u); keep(); ed.photo = c.toDataURL('image/jpeg', .8); drawEd(); }
  catch { note('Dieses Bild konnte nicht gelesen werden. Nimm ein JPG oder PNG.'); }
}
function ask(t, sub, btn, fn) { dlg.innerHTML = `<h2>${esc(t)}</h2><p class="mut" style="margin:8px 0 18px">${esc(sub)}</p><div class="row"><button class="red gr" data-yes>${btn}</button><button class="ghost gr" data-close>Abbrechen</button></div>`; if (!dlg.open) dlg.showModal(); $('[data-yes]').onclick = () => { dlg.close(); fn(); }; }
async function exp(k) {
  let data, filename;
  if (k === 'json') { data = JSON.stringify({ app: 'wurflinie', v: 1, ...DB }); filename = 'wurflinie-sicherung.json'; }
  else { const q = t => '"' + String(t).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""') + '"'; data = '\ufeffDatum;Spiel;Spieler;Satz;Leg;Aufnahme;Dart;Feld;Punkte;x_mm;y_mm;Position\n' + mList().reverse().flatMap(m => stateOf(m.id).darts.map(d => [new Date(m.t0).toLocaleString('de-DE'), q(mName(m)), q(who(m.pl[d.p]).name), d.set, d.leg, d.v + 1, d.i + 1, L(d.s, d.m), d.s * d.m, String(d.x).replace('.', ','), String(d.y).replace('.', ','), d.e ? 'genau' : 'geschätzt'].join(';'))).join('\n'); filename = 'wurflinie-wuerfe.csv'; }
  const u = URL.createObjectURL(new Blob([data], { type: k === 'json' ? 'application/json' : 'text/csv;charset=utf-8' })), l = document.createElement('a');
  l.href = u; l.download = filename; document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 10000);
}
async function imp(f) {
  try { const j = JSON.parse(await f.text()); if (j.app !== 'wurflinie') throw 0; let n = 0; if (!C.pid && !setupU) return; const add = (k, id, v) => { if (C.pid) put(k, id, v); else { DB[k][id] = v; local(); } n++; };
    for (const p of Object.values(j.players || {})) if (!DB.players[p.id] && check('players', p.id, p)) add('players', p.id, p);
    for (const m of Object.values(j.matches || {})) if (!DB.matches[m.id] && check('matches', m.id, m)) add('matches', m.id, m);
    for (const k of ['votes', 'tours']) for (const v of Object.values(j[k] || {})) if (!DB[k][v.id] && check(k, v.id, v)) add(k, v.id, v);
    if (C.pid) { for (const m of Object.values(j.matches || {})) { const q = DB.matches[m.id]; if (q && q.t0 < CUT && !C.old?.[m.id] && vstate(q).s === 'wait') put('votes', q.id + '-' + C.pid, { id: q.id + '-' + C.pid, m: q.id, p: C.pid, ok: true, all: true, h: sig(q), t: Date.now() }); } logA('Sicherung eingelesen', n + ' Einträge'); }
    note(n + ' Einträge eingelesen'); render();
  } catch { note('Das ist keine Sicherung aus dieser App.'); }
}

/* ================= Klicks ================= */
const ACT = {
  go: k => go(k), mode: k => k === 'free' ? freeStart() : openSetup(k), resume: id => { const c = DB.matches[id]; if (c.mode === 'free') c.done = false; openGame(id); }, fin: () => { if (!G.c.d) return ACT.leave(); clearTimeout(bt); G.c.done = true; G.c.t1 = Date.now(); put('matches', G.id, G.c); resId = G.id; resP = 0; go('res'); }, hv: k => { hv = k; document.querySelectorAll('[data-hv]').forEach(b => b.setAttribute('aria-pressed', b.dataset.hv === k)); hitDraw(); }, cat: k => { A.cat = k; A.mode = 'all'; if (k === 'train' && (A.scope === 'leg' || A.scope === 'set')) A.scope = 'match'; render(); }, res: id => { resId = id; resP = Math.max(0, DB.matches[id].w || 0); go('res'); },
  opt: (k, b) => { su.o[k] = JSON.parse(b.dataset.val); render(); },
  tog: id => { const i = su.pl.findIndex(p => p.id === id); i < 0 ? su.pl.push({ id }) : su.pl.splice(i, 1); render(); },
  newp: () => editP(), edit: id => { if (C.adm || id === C.pid) editP(id); else ACT.abz(id); }, bot: () => { su.pl.push({ id: 'bot' + su.pl.length + Math.random().toString(36).slice(2, 5), name: 'Bot ' + su.bot, bot: su.bot }); render(); },
  ghost: id => { const a = ownAvg(id); if (!a) return note('Dafür brauchst du mindestens 30 Darts in 501 & Co. in den letzten 30 Tagen.'); su.pl.push({ id: 'ghost' + uid(), name: 'Geist von ' + DB.players[id].name, bot: Math.round(a) }); render(); },
  shuf: () => { for (let i = su.pl.length - 1; i; i--) { const j = Math.random() * (i + 1) | 0; [su.pl[i], su.pl[j]] = [su.pl[j], su.pl[i]]; } render(); note('Es beginnt ' + who(su.pl[0]).name); },
  up: i => { i = +i; [su.pl[i - 1], su.pl[i]] = [su.pl[i], su.pl[i - 1]]; render(); }, rm: i => { su.pl.splice(+i, 1); render(); }, start,
  leave: () => { clearTimeout(bt); if (G.c.d) put('matches', G.id, G.c); else put('matches', G.id, null); go('home'); }, call: () => { cfgS.caller = !cfgS.caller; saveS(); try { speechSynthesis.cancel(); } catch {} drawGame(); },
  live: () => { dlg.innerHTML = `<div class="row sp"><h2>Zwischenstand</h2><button data-close>Schließen</button></div><div style="max-width:330px;margin:12px auto">${hitView()}</div>${cmpTable(G.S, G.c)}`; dlg.showModal(); hitD = G.S.darts.map(d => ({ d, c: G.c.pl.length > 1 ? colOf(who(G.c.pl[d.p])) : '#ffd84a' })); hitDraw(); },
  inp: () => { cfgS.input = cfgS.input === 'board' ? 'keys' : 'board'; saveS(); drawInput(); drawGame(); }, undo,
  miss: () => human() && hit({ s: 0, m: 0, ...E.randomIn(0, 0), e: 0 }),
  mu: k => { G.mult = +k; document.querySelectorAll('[data-mu]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mu === k)); },
  k: k => { if (!human()) return; let s = +k, m = G.mult; if (s === 50) { s = 25; m = 2; } else if (s === 25) m = m === 2 ? 2 : 1; hit({ s, m, ...E.randomIn(s, m), e: 0 }); ACT.mu('1'); },
  again: id => { const c = DB.matches[id], o = { ...c.o }; if (c.mode === 'killer') { const r = [...E.RING].sort(() => Math.random() - .5); o.nums = c.pl.map((_, i) => r[i % 20]); } newGame({ mode: c.mode, o, pl: [...c.pl.slice(1), c.pl[0]] }); },
  undoend: id => { openGame(id); undo(); }, mana: id => { R.on = false; const c = DB.matches[id]; A = { ...A, p: (DB.players[c.pl[resP]?.id] ? c.pl[resP] : c.pl.find(p => DB.players[p.id])).id, scope: 'm:' + id, leg: 'all', di: 'all' }; go('ana'); },
  resp: i => { resP = +i; render(); }, delm: id => ask('Spiel löschen?', 'Alle Würfe daraus verschwinden auch aus der Analyse.', 'Löschen', () => { logA('Spiel gelöscht', gameText(DB.matches[id])); for (const v of Object.values(DB.votes)) if (v.m === id) put('votes', v.id, null); put('matches', id, null); go('hist'); }),
  gr: k => { A.gr = k; $('#trsec').outerHTML = trendSec(); drawTrend(); },
  rk: k => { R.on = !!k; render(); }, rs: k => { R.s = k; render(); }, rp: (id, b) => { R.on = false; A.p = id; A.scope = b.dataset.rpm; A.mode = 'all'; A.cat = 'all'; A.leg = 'all'; go('ana'); },
  ...TACT,
  hk: (k, b) => { if (b && 'goh' in b.dataset) view = 'hist'; H.k = k; H.n = 30; H.q = ''; render(); }, hp: k => { H.p = k; H.q = ''; H.n = 30; render(); }, hq: k => { H.q = k; H.n = 30; render(); scrollTo(0, 0); }, hn: () => { H.n += 30; render(); }, ap: k => { A.p = k; render(); }, sc: k => { A.scope = k; A.leg = 'all'; render(); }, av: k => { A.v = k; document.querySelectorAll('[data-av]').forEach(b => b.setAttribute('aria-pressed', b.dataset.av === k)); anaDraw(); }, di: k => { A.di = k; render(); }, ex: () => { A.ex = !A.ex; render(); },
  close: () => dlg.close(), ph: () => $('#phf').click(), phx: () => { keep(); delete ed.photo; drawEd(); }, fig: k => { keep(); ed.av = k; delete ed.photo; drawEd(); }, col: k => { keep(); ed.col = k; drawEd(); },
  esave: () => { keep(); ed.name = ed.name.trim(); if (!ed.name) { note('Bitte gib einen Namen ein.'); return $('#en').focus(); } const nw = ed.neu, on = DB.players[ed.id]?.name; delete ed.neu; if (nw) logA('Spieler angelegt', ed.name); else if (on !== ed.name) logA('Nutzer umbenannt', `${on} heißt jetzt ${ed.name}`); else if (ed.id !== C.pid) logA('Profil geändert', ed.name); put('players', ed.id, ed); dlg.close(); if (nw && view === 'setup') su.pl.push({ id: ed.id }); render(); },
  edel: () => { const id = ed.id; ask('Spieler löschen?', 'Die gespielten Spiele bleiben im Verlauf, die Analyse des Spielers verschwindet.', 'Löschen', () => { logA('Nutzer gelöscht', DB.players[id]?.name); put('players', id, null); if (su) su.pl = su.pl.filter(p => p.id !== id); render(); }); },
  exp, who: id => pick(id), forgot, owner, unwait: async () => { const w = C.wait; delete C.wait; saveC(); try { await fb.del('dartsResets', w.uid); await fb.logout(); } catch {} render(); },
  out: async () => { await Promise.race([flush(), new Promise(r => setTimeout(r, 1500))]); if (!C.pid) return; const n = Object.keys(Q()).length, go2 = async () => { if (C.adm && C.sid) { logA('Admin abgemeldet'); fb.del('dartsAdmins', C.sid).catch(() => {}); await Promise.race([flushLog(), new Promise(r => setTimeout(r, 1200))]); } try { await Promise.race([fb.beat(C.pid, { on: false, v: '', m: '' }), new Promise(r => setTimeout(r, 1200))]); } catch {} leaveUser(); try { await fb?.logout(); } catch {} }; if (!n) return go2(); ask('Noch nicht alles hochgeladen', 'Der Rest bleibt auf diesem Gerät und wird hochgeladen, wenn du dich hier wieder anmeldest.', 'Trotzdem abmelden', go2); },
  yesr: async id => { const r = resets.find(q => q.id === id); if (!r) return; try { await fb.approve(r); logA('Neue PIN freigegeben', roster[r.pid]?.name); note('Neue PIN freigegeben'); } catch { note('Freigeben hat nicht geklappt.'); } },
  nor: async id => { const r = resets.find(q => q.id === id); try { await fb.del('dartsResets', id); logA('PIN-Anfrage abgelehnt', roster[r?.pid]?.name); note('Anfrage abgelehnt'); } catch { note('Ablehnen hat nicht geklappt.'); } },
  mine: id => { C.ok = [...(C.ok || []), id].slice(-30); saveC(); render(); },
  panic: () => ask('Notfall auslösen?', 'Alle anderen Admins werden sofort abgemeldet und niemand kann sich neu anmelden, bis du die Sperre aufhebst. Wer schon als normaler Nutzer spielt, bleibt angemeldet.', 'Jetzt sperren', async () => {
    try { const l = others(), keep = await fb.lock(); user = { ...user, at: keep }; conf = { ...conf, lock: true, keep }; logA('Notfall-Sperre ausgelöst', l.length === 1 ? '1 anderes Gerät abgemeldet' : l.length + ' andere Geräte abgemeldet'); l.forEach(a => fb.del('dartsAdmins', a.id).catch(() => {})); note('Gesperrt. Alle anderen Admins sind abgemeldet.'); go('adm'); } catch { note('Das hat nicht geklappt. Prüfe dein Internet und die Regeln in Firebase.'); }
  }),
  unlock: () => sheet('Neue Admin-PIN', 'Nimm eine PIN, die du noch nie benutzt hast. Danach sind Anmeldungen wieder möglich.', twoPins(conf.admin), 'Festlegen und entsperren', async () => { const pin = newPin(true), pid = conf.admin; await adminPin(pin, { lock: false, keep: 0 }); if (!isOwner()) enter(pid); else { dlg.close(); render(); } logA('Notfall-Sperre aufgehoben', 'Mit neuer Admin-PIN'); note('Neue PIN gilt, Anmeldungen sind wieder offen'); }),
  newpin: () => { if (!user) return note('Dafür brauchst du Internet.'); if (locked()) return note('Während der Notfall-Sperre geht das nicht.');
    if (isOwner()) return sheet('PIN neu festlegen', `Neue PIN für ${esc(adminName())}. Alle Geräte, die mit der alten PIN angemeldet sind, werden abgemeldet.`, twoPins(conf.admin), 'Festlegen', async () => { await adminPin(newPin(true)); logA('Admin-PIN geändert'); dlg.close(); note('PIN geändert'); }); const a = C.pid === conf?.admin; sheet('PIN ändern', 'Auf deinen anderen Geräten meldest du dich danach neu an.', pinIn('p0', 'Bisherige PIN', a ? 12 : 4) + twoPins(C.pid), 'Ändern', async () => {
    const neu = newPin(a); try { user = await fb.changePin(secret($('#p0').value), secret(neu)); } catch (e) { throw /credential|password/.test(e?.code) ? { msg: 'Die bisherige PIN stimmt nicht.' } : e; } dlg.close(); note('PIN geändert');
  }); },
  open: async () => { const o = !isOpen(); try { await fb.update('dartsConfig', 'main', { open: o }); conf = { ...conf, open: o }; logA(o ? 'Neue Anmeldungen erlaubt' : 'Neue Anmeldungen gesperrt'); note(o ? 'Neue Anmeldungen sind erlaubt' : 'Neue Anmeldungen sind gesperrt'); } catch { note('Das hat nicht geklappt. Sind die neuen Regeln eingetragen?'); } render(); },
  unjoin: () => { const u = C.join.uid; if (J && !J.ready) fb.del('dartsJoin', u).catch(() => {}); dropJoin(); },
  jnew: id => newCode(id)?.then(() => note('Neuer Code erstellt')), jno: async id => { const j = joins.find(q => q.id === id); try { await fb.unjoin(id); logA('Anmeldung abgelehnt', j && joinName(j)); note('Anmeldung abgelehnt'); } catch { note('Ablehnen hat nicht geklappt.'); } },
  jall: async () => { try { const l = openJoins(); await Promise.all(l.map(j => fb.unjoin(j.id))); logA('Alle Anmeldungen abgelehnt', l.map(joinName).join(', ')); note('Alle Anmeldungen abgelehnt'); } catch { note('Ablehnen hat nicht geklappt.'); } },
  free: () => { const p = ed; ask('PIN entfernen?', `${p.name} wird abgemeldet. Wer diesen Nutzer danach wieder nutzen will, legt eine neue PIN fest und braucht einen Code von dir.`, 'PIN entfernen', async () => { try { await fb.set('dartsRoster', p.id, { uid: '', mail: '' }); logA('PIN entfernt', p.name); note('PIN entfernt'); } catch { note('Das hat nicht geklappt.'); } }); },
  imp: () => $('#impf').click()
};
document.addEventListener('click', e => { const b = e.target.closest('button'); if (!b || b.disabled) return; for (const k in b.dataset) if (ACT[k]) return ACT[k](b.dataset[k], b); });
document.addEventListener('change', e => {
  const t = e.target, v = t.value;
  if (t.id === 'phf' && t.files[0]) photo(t.files[0]); else if (t.id === 'impf' && t.files[0]) imp(t.files[0]);
  else if (t.id === 'cst') { const n = Math.round(+v); if (n >= 2 && n <= 9999) su.o.start = n; render(); } else if (t.dataset.hc) { const n = Math.round(+v); su.pl[t.dataset.hc].start = n >= 2 && n <= 9999 ? n : 0; }
  else if (t.id === 'ts') { su.o.ts = +v; if (su.o.ts === 25 && su.o.tm > 2) su.o.tm = 2; render(); } else if (t.id === 'tm') su.o.tm = +v;
  else if (t.id === 'rmon') { R.m = v; render(); } else if (t.id === 'amon') { A.scope = v || 'all'; render(); } else if (t.id === 'amode') { A.mode = v; render(); } else if (t.id === 'aleg') { A.leg = v; render(); }
  else if (t.dataset.set) { cfgS[t.dataset.set] = t.type === 'checkbox' ? t.checked : v; saveS(); if (t.dataset.set !== 'wide' && cfgS.caller) say('Game on!', 'Los geht es!'); }
});
document.addEventListener('input', e => { if (e.target.id === 'bl') { su.bot = +e.target.value; $('#blt').textContent = 'Ø ca. ' + su.bot; } });

/* ================= Start ================= */
render();
again();
navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
