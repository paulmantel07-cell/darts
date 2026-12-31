{
const $ = q => document.querySelector(q), app = $('#app'), dlg = $('#dlg');
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const f1 = n => (Math.round(n * 10) / 10).toFixed(1).replace('.', ','), pc = n => Math.round(n) + ' %';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const L = E.label;

/* ================= Speicher: sofort im Browser, mit Konto zusätzlich online ================= */
const DB = { players: {}, matches: {} };
let cfgS = { caller: true, lang: 'en', sound: true, wide: true, input: 'board', last: {} }, full = false;
try { const c = JSON.parse(localStorage.getItem('wl1') || '{}'); Object.assign(DB.players, c.players); Object.assign(DB.matches, c.matches); Object.assign(cfgS, JSON.parse(localStorage.getItem('wl1s') || '{}')); } catch {}
const local = () => { try { localStorage.setItem('wl1', JSON.stringify(DB)); full = false; } catch { full = true; note('Speicher voll: Das konnte nicht gespeichert werden.'); } };
const saveS = () => { try { localStorage.setItem('wl1s', JSON.stringify(cfgS)); } catch {} };
function put(kind, id, val) { if (val) DB[kind][id] = val; else delete DB[kind][id]; local(); if (C.uid) { mark(kind + '/' + id); saveC(); later(2500); } }

/* ================= Online-Speicherung (Firebase, dasselbe Projekt wie Vorratsmaster) =================
   Alles liegt unter users/{uid}/darts/{players_ID | matches_ID} als { v: JSON oder null (gelöscht), u: Serverzeit }.
   Geladen wird nur, was seit dem letzten Abgleich neu ist. C.dirty merkt sich, was noch hochgeladen werden muss. */
const CFG = { apiKey: 'AIzaSyD1VGUBvS3QiCmi8G-uXzCM6vtAXhfibAM', authDomain: 'vorratsmasteclaude.firebaseapp.com', projectId: 'vorratsmasteclaude', storageBucket: 'vorratsmasteclaude.firebasestorage.app', messagingSenderId: '212471932839', appId: '1:212471932839:web:4240770aa0bae180c03882' };
let C = { uid: null, mail: '', last: 0, dirty: {} }, fb = null, user = null, unsub = null, net = 'warten', ft = 0, flushing = false, known = new Map();
try { C = { ...C, ...JSON.parse(localStorage.getItem('wl1c') || '{}') }; } catch {}
const saveC = () => { try { localStorage.setItem('wl1c', JSON.stringify(C)); } catch {} };
const mark = k => { C.dirty[k] = Date.now() + Math.random(); };
const later = ms => { clearTimeout(ft); ft = setTimeout(flush, ms); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const typing = () => /INPUT|SELECT/.test(document.activeElement?.tagName || '');
function status() {
  if (!C.uid) return 'Noch nicht eingeschaltet. Deine Spiele liegen nur auf diesem Gerät.';
  if (fb && !user) return 'Du bist abgemeldet. Neue Spiele bleiben auf diesem Gerät, bis du dich wieder anmeldest.';
  if (net === 'recht') return 'Firebase lehnt den Zugriff ab. Prüfe die Regeln in Firestore. Deine Spiele bleiben auf diesem Gerät.';
  const n = Object.keys(C.dirty).length;
  if (net === 'ok' && !n && !C.neu) return `Alles online gesichert (${C.mail}).`;
  return navigator.onLine === false ? `Kein Internet. ${n ? 'Neue Einträge werden später hochgeladen.' : 'Der Abgleich läuft weiter, sobald du online bist.'}` : net === 'fehler' ? 'Der Abgleich klappt gerade nicht und wird wiederholt. Deine Spiele sind auf diesem Gerät gespeichert.' : 'Wird abgeglichen …';
}
const showStatus = () => { const e = $('#cst2'); if (e) e.textContent = status(); };
const redraw = () => { showStatus(); if (view !== 'game' && !dlg.open && !typing()) render(); };
const netErr = e => { net = e?.code === 'permission-denied' ? 'recht' : 'fehler'; showStatus(); };
async function cloud() {
  if (fb) return fb;
  fb = (await import('./fb.js')).start(CFG);
  await new Promise(ok => fb.onUser(u => { user = u; if (u && u.uid === C.uid) listen(); else { unsub?.(); unsub = null; } redraw(); ok(); }));
  return fb;
}
function listen() {
  unsub?.(); known = new Map(); net = 'warten';
  unsub = fb.listen(C.uid, Math.max(0, C.last - 60000), take, e => { unsub = null; netErr(e); });
}
function take(docs, cached) {
  if (cached) return;
  let ch = false; const seen = new Set();
  for (const d of docs) {
    if (d.pending || known.get(d.id) === d.u) continue;
    const i = d.id.indexOf('_'), kind = d.id.slice(0, i), id = d.id.slice(i + 1), k = kind + '/' + id; if (!DB[kind]) continue;
    let v; try { v = d.v ? JSON.parse(d.v) : null; } catch { continue; }
    if (kind === 'matches' && v && !M[v.mode]) continue;
    const mine = DB[kind][id];
    if (C.neu) { seen.add(k); if (mine && (!v || (kind === 'matches' && mine.d.length > v.d.length))) { mark(k); continue; } }
    else if (C.dirty[k]) continue;
    known.set(d.id, d.u); C.last = Math.max(C.last, d.u);
    if (v ? !same(v, mine) : mine) { if (v) DB[kind][id] = v; else delete DB[kind][id]; ch = true; }
  }
  if (C.neu) { for (const kind of ['players', 'matches']) for (const id of Object.keys(DB[kind])) if (!seen.has(kind + '/' + id)) mark(kind + '/' + id); delete C.neu; }
  net = 'ok'; if (ch) local(); saveC(); if (Object.keys(C.dirty).length) later(300);
  if (ch && view === 'game') { const m = DB.matches[G.id]; if (m && m.d !== G.c.d && !G.S.visit.length) openGame(G.id); }
  if (ch) redraw(); else showStatus();
}
async function flush() {
  if (flushing || !fb || !user || user.uid !== C.uid || C.neu) return;
  flushing = true; const uid = C.uid; let bad = false;
  try { for (const k of Object.keys(C.dirty)) {
    const m = C.dirty[k], [kind, id] = k.split('/'), v = DB[kind][id];
    await fb.write(uid, kind + '_' + id, v ? JSON.stringify(v) : null);
    if (C.uid !== uid) break; if (C.dirty[k] === m) delete C.dirty[k]; net = 'ok'; saveC();
  } } catch (e) { bad = true; netErr(e); }
  flushing = false; showStatus(); if (Object.keys(C.dirty).length) later(bad ? 30000 : 2500);
}
function link(u) {
  user = u; const on = () => { saveC(); if (dlg.open) dlg.close(); listen(); if (view === 'game') go('home'); else render(); };
  if (C.uid && C.uid !== u.uid) return ask('Anderes Konto', `Auf diesem Gerät liegen Spiele von ${C.mail}. Sie werden hier entfernt und durch die Spiele von ${u.mail} ersetzt.${Object.keys(C.dirty).length ? ' Achtung: Noch nicht alles davon ist hochgeladen und ginge verloren.' : ' Online bleiben sie erhalten.'}`, 'Wechseln', () => { DB.players = {}; DB.matches = {}; C = { uid: u.uid, mail: u.mail, last: 0, dirty: {} }; local(); on(); });
  if (!C.uid) C = { uid: u.uid, mail: u.mail, last: 0, dirty: {}, neu: 1 };
  on();
}
async function account() {
  dlg.innerHTML = '<p>Einen Moment …</p>'; if (!dlg.open) dlg.showModal();
  try { await cloud(); } catch { dlg.close(); return note('Dafür brauchst du Internet.'); }
  if (!dlg.open) return;
  const off = '<button class="ghost gr" data-close>Schließen</button>';
  if (user) {
    dlg.innerHTML = `<h2>Online speichern</h2><p class="mut" style="margin:8px 0 18px">Angemeldet als ${esc(user.mail)}. ${user.uid === C.uid ? 'Beim Abmelden bleiben deine Spiele auf diesem Gerät. Du wirst dann auch in Vorratsmaster abgemeldet.' : 'Das ist dein Konto aus Vorratsmaster. Du kannst es auch für deine Spiele nutzen.'}</p><div class="row">${user.uid === C.uid ? '' : '<button class="red gr" id="lk">Dieses Konto nutzen</button>'}${off}</div><button class="ghost" id="lo" style="width:100%;margin-top:8px">Abmelden</button>`;
    if ($('#lk')) $('#lk').onclick = () => link(user);
    $('#lo').onclick = async () => { try { await fb.logout(); } catch {} dlg.close(); redraw(); }; return;
  }
  dlg.innerHTML = `<h2>Online speichern</h2><p class="mut" style="margin:8px 0 14px">Nimm dieselbe E-Mail und dasselbe Passwort wie in Vorratsmaster oder leg ein neues Konto an.</p><form id="af"><label for="am" class="sm mut">E-Mail</label><input id="am" type="email" autocomplete="username" required><label for="ap" class="sm mut" style="display:block;margin-top:10px">Passwort</label><input id="ap" type="password" autocomplete="current-password" minlength="6" required><p id="ae" role="alert" style="color:var(--yl);margin:10px 0"></p><div class="row"><button class="red gr">Anmelden</button>${off.replace('<button', '<button type="button"')}</div></form><div class="row" style="margin-top:8px"><button class="ghost gr" id="an">Neues Konto</button><button class="ghost gr" id="av">Passwort vergessen</button></div>`;
  const T = { 'auth/invalid-credential': 'E-Mail oder Passwort stimmt nicht.', 'auth/wrong-password': 'E-Mail oder Passwort stimmt nicht.', 'auth/user-not-found': 'Dieses Konto gibt es nicht.', 'auth/email-already-in-use': 'Dieses Konto gibt es schon. Tippe auf „Anmelden“.', 'auth/weak-password': 'Das Passwort braucht mindestens 6 Zeichen.', 'auth/invalid-email': 'Diese E-Mail-Adresse ist ungültig.', 'auth/too-many-requests': 'Zu viele Versuche. Warte ein paar Minuten.', 'auth/network-request-failed': 'Keine Verbindung zum Internet.', 'auth/operation-not-allowed': 'Neue Konten sind in Firebase gerade ausgeschaltet.', 'auth/admin-restricted-operation': 'Neue Konten sind in Firebase gerade ausgeschaltet.' };
  const say2 = t => { if ($('#ae')) $('#ae').textContent = t; }, fail = e => say2(T[e.code] || 'Das hat nicht geklappt (' + (e.code || 'unbekannt') + ').');
  const run = async f => { if (!$('#af').reportValidity()) return; say2('Einen Moment …'); try { const u = await f($('#am').value.trim(), $('#ap').value); link(u); } catch (e) { fail(e); } };
  $('#af').onsubmit = e => { e.preventDefault(); run(fb.login); }; $('#an').onclick = () => run(fb.register);
  $('#av').onclick = async () => { const m = $('#am').value.trim(); if (!m) return say2('Trag zuerst deine E-Mail ein.'); try { await fb.reset(m); say2('Wenn es das Konto gibt, kommt gleich eine E-Mail zum Zurücksetzen. Schau auch im Spam nach.'); } catch (e) { fail(e); } };
}
const again = () => { if (!C.uid) return; if (!fb) cloud().catch(() => {}); else if (user?.uid === C.uid) { if (!unsub) listen(); flush(); } showStatus(); };
addEventListener('online', again); addEventListener('offline', showStatus);
document.addEventListener('visibilitychange', () => document.hidden ? flush() : again());
const cache = {};
function stateOf(id) { const m = DB.matches[id], c = cache[id]; if (c && c.d === m.d) return c.S; const S = E.replay(m); cache[id] = { d: m.d, S }; return S; }
const mList = () => Object.values(DB.matches).sort((a, b) => b.t0 - a.t0), pList = () => Object.values(DB.players).sort((a, b) => a.t - b.t);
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
let view = 'home', G = null, su = null, A = { gr: 'd', cat: 'all', p: null, scope: 'all', mode: 'all', v: 'pts', di: 'all', ex: false, leg: 'all' }, resId = null, resP = 0, hf = 'all';
const NAV = [['home', 'Spielen', '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 12l8-8"/>'], ['ana', 'Analyse', '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'], ['hist', 'Verlauf', '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>'], ['pl', 'Spieler', '<circle cx="12" cy="8" r="4"/><path d="M4 21q1-7 8-7t8 7"/>']];
const nav = () => `<nav>${NAV.map(([k, n, i]) => `<button data-go="${k}" ${view === k ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${i}</svg>${n}</button>`).join('')}</nav>`;
function note(t) { $('#note')?.remove(); const d = document.createElement('div'); d.id = 'note'; d.setAttribute('role', 'status'); d.textContent = t; document.body.append(d); setTimeout(() => d.remove(), 3200); }
function go(v) { view = v; render(); app.scrollIntoView(); scrollTo(0, 0); }
function render() {
  if (view === 'game') return drawGame();
  if (!pList().length) return welcome();
  app.innerHTML = `<main>${{ home, setup, ana, hist, pl: players, res: result }[view]()}</main>` + nav();
  if (view === 'ana') anaDraw(); if (view === 'res') resDraw();
}
function welcome() {
  app.innerHTML = `<main><div class="hero" style="min-height:430px"><svg viewBox="${VB}">${board()}</svg><h1>Wer steht an der Wurflinie?</h1></div>
  <section><p class="mut">Leg den ersten Spieler an. Weitere Spieler, Fotos und Figuren gehen danach unter „Spieler“.</p><form id="wf" class="row" style="margin-top:14px"><input id="wn" maxlength="18" placeholder="Dein Name" aria-label="Dein Name" required><button class="red">Los</button></form><p class="mut" style="margin:22px 0 10px">Du hast schon Spiele in der App?</p><div class="row wrap"><button class="ghost" data-acc>Mit Konto anmelden</button><button class="ghost" data-imp>Sicherung einlesen</button></div><input type="file" id="impf" accept=".json,application/json" hidden></section></main>`;
  $('#wf').onsubmit = e => { e.preventDefault(); const n = $('#wn').value.trim(); if (!n) return; const id = uid(); put('players', id, { id, name: n, av: 'fuchs', col: COL[0], fav: 0, t: Date.now() }); editP(id); };
}
const icon = m => { const t = M[m].ic; return `<svg viewBox="0 0 46 46" aria-hidden="true"><circle cx="23" cy="23" r="23" fill="${M[m].tr ? '#f4e8ca' : '#08271e'}"/><circle cx="23" cy="23" r="19.500" fill="none" stroke="${M[m].tr ? '#12814f' : '#d62b39'}" stroke-width="3"/><text x="23" y="23" dy=".36em" text-anchor="middle" font-family="Barlow Condensed,sans-serif" font-weight="700" font-size="${t.length > 3 ? 14 : 18}" fill="${M[m].tr ? '#0a1f18' : '#f4e8ca'}">${t}</text></svg>`; };
function home() {
  const op = mList().find(m => !m.done), last = mList()[0];
  const dots = last ? stateOf(last.id).darts.slice(-40).map(d => dot(d, 0, '#ffd84a', 1)).join('') : '';
  const li = tr => Object.keys(M).filter(k => !!M[k].tr === tr).map(k => `<button data-mode="${k}">${icon(k)}<span><b>${M[k].n}</b><span class="mut sm">${M[k].t}</span></span></button>`).join('');
  return `<div class="hero"><svg viewBox="${VB}" aria-hidden="true">${board()}${dots}</svg><h1>Game on</h1><div class="row wrap">${op ? `<button class="red" data-resume="${op.id}">Weiterspielen: ${esc(mName(op))}</button>` : ''}<button class="crm" data-mode="x01">Neues 501</button><button data-mode="free">Nur trainieren</button></div></div>
  <section><h2>Spiele</h2><div class="modes">${li(false)}</div></section><section><h2>Training</h2><div class="modes">${li(true)}</div></section>`;
}

/* ---------- Spiel einrichten ---------- */
function openSetup(mode) {
  const l = cfgS.last[mode] || {}, ps = (cfgS.last.pl || []).filter(p => p.bot || DB.players[p.id]);
  su = { mode, o: { ...M[mode].o, ...l }, pl: ps.length ? ps.map(p => ({ id: p.id, bot: p.bot, name: p.name })) : [{ id: pList()[0].id }], bot: su?.bot || 50 }; go('setup');
}
const ownAvg = id => { const c = Date.now() - 30 * 864e5, l = mList().filter(m => m.mode === 'x01' && m.t0 > c && m.pl.some(p => p.id === id)).map(m => ({ S: stateOf(m.id), p: m.pl.findIndex(p => p.id === id) })); const s = E.x01Stats(l); return s.darts >= 30 ? s.avg : 0; };
function setup() {
  const m = M[su.mode], hum = su.pl.find(p => !p.bot);
  const f = m.f.map(([k, n, v]) => `<div class="opt"><span>${n}</span><div class="chips">${v.map(([x, t]) => `<button data-opt="${k}" data-val='${JSON.stringify(x)}' aria-pressed="${su.o[k] === x}">${t}</button>`).join('')}${k === 'start' ? `<input id="cst" type="number" inputmode="numeric" min="2" max="9999" style="width:104px" placeholder="Eigene" aria-label="Eigene Startpunkte" value="${v.some(q => q[0] === su.o.start) ? '' : su.o.start}">` : ''}</div></div>`).join('');
  const tg = su.mode === 'precision' ? `<div class="opt row"><label class="gr">Zielfeld<select id="ts">${[...E.RING].sort((a, b) => b - a).concat(25).map(s => `<option value="${s}" ${su.o.ts === s ? 'selected' : ''}>${s === 25 ? 'Bull' : s}</option>`).join('')}</select></label><label class="gr">Ring<select id="tm">${[[3, 'Triple'], [2, 'Doppel'], [1, 'Single']].filter(q => su.o.ts !== 25 || q[0] < 3).map(([v, t]) => `<option value="${v}" ${su.o.tm === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>` : '';
  return `<div class="row"><button class="ghost" data-go="home" aria-label="Zurück">‹</button><h1>${m.n}</h1></div><p class="mut" style="margin-top:8px">${m.t}.</p>
  <section><h2>Wer spielt?</h2><div class="pick">${pList().map(p => `<button data-tog="${p.id}" aria-pressed="${su.pl.some(q => q.id === p.id)}">${av(p)}${esc(p.name)}</button>`).join('')}<button data-newp><span class="av" style="display:grid;place-content:center;font-size:26px">+</span>Neu</button></div></section>
  <section><h2>Computergegner</h2><div class="row"><input id="bl" type="range" min="20" max="100" step="5" value="${su.bot}" aria-label="Spielstärke" style="accent-color:var(--red);padding:0"><b style="flex:none;width:92px" id="blt">Ø ca. ${su.bot}</b><button data-bot>Dazu</button></div>${hum ? `<button class="ghost" style="margin-top:8px;width:100%" data-ghost="${hum.id}">Gegen den eigenen Geist spielen</button><p class="mut sm" style="margin-top:6px">Der Geist wirft so stark wie ${esc(DB.players[hum.id]?.name)} in den letzten 30 Tagen.</p>` : ''}</section>
  ${su.pl.length ? `<section><div class="row sp"><h2>Reihenfolge</h2>${su.pl.length > 1 ? '<button class="ghost" data-shuf>Auslosen</button>' : ''}</div><div class="ord">${su.pl.map((p, i) => { const q = who(p); return `<div class="row"><b class="n" style="font-size:24px;width:20px">${i + 1}</b>${av(q)}<span class="gr">${esc(q.name)}</span>${su.mode === 'x01' ? `<input type="number" inputmode="numeric" data-hc="${i}" min="2" max="9999" aria-label="Startpunkte ${esc(q.name)}" style="width:84px" placeholder="${su.o.start}" value="${p.start || ''}">` : ''}${i ? `<button class="ghost" data-up="${i}" aria-label="${esc(q.name)} nach oben">↑</button>` : ''}<button class="ghost" data-rm="${i}" aria-label="${esc(q.name)} entfernen">×</button></div>`; }).join('')}</div>${su.mode === 'x01' ? '<p class="mut sm" style="margin-top:8px">Die Zahl ist ein Handicap: Wer weniger Startpunkte hat, ist schneller fertig.</p>' : ''}</section>` : ''}
  ${f || tg ? `<section><h2>Regeln</h2>${tg}${f}</section>` : ''}<button class="red go" data-start ${su.pl.length < (m.min || 1) ? 'disabled' : ''}>${su.pl.length < (m.min || 1) ? 'Mindestens ' + (m.min || 1) + ' Spieler' : 'Spiel starten'}</button>`;
}
function start() {
  const o = { ...su.o }; if (su.mode === 'killer') { const r = [...E.RING].sort(() => Math.random() - .5); o.nums = su.pl.map((_, i) => r[i % 20]); }
  cfgS.last[su.mode] = { ...su.o }; cfgS.last.pl = su.pl.map(p => ({ id: p.id, bot: p.bot || 0, name: p.name || '' })); saveS();
  newGame({ mode: su.mode, o, pl: su.pl.map(p => { const w = who(p), r = { id: p.id, name: w.name, col: w.col || '' }; if (p.bot) r.bot = p.bot; if (p.start && su.mode === 'x01') r.start = p.start; return r; }) });
}
function freeGo(id) { const p = who({ id }); newGame({ mode: 'free', o: {}, pl: [{ id, name: p.name, col: p.col || '' }] }); }
function freeStart() {
  const l = pList(); if (l.length === 1) return freeGo(l[0].id);
  dlg.innerHTML = `<h2>Wer trainiert?</h2><div class="pick" style="margin:14px 0">${l.map(p => `<button data-freep="${p.id}">${av(p)}${esc(p.name)}</button>`).join('')}</div><button class="ghost" style="width:100%" data-close>Abbrechen</button>`; dlg.showModal();
}
function newGame(c) { const id = uid(); put('matches', id, { ...c, id, t0: Date.now(), t1: Date.now(), done: false, d: '' }); openGame(id); }

/* ================= Spielbildschirm ================= */
let bt = 0;
function openGame(id) {
  clearTimeout(bt); const c = DB.matches[id]; G = { id, c, S: E.replay(c), mult: 1 }; view = 'game';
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
  <div class="row" style="margin:18px 0;gap:16px">${w ? `<div style="zoom:1.9">${av(w)}</div>` : ''}<h1>${fr ? 'Training von ' + esc(w.name) : w ? esc(w.name) + (c.pl.length > 1 ? ' gewinnt' : ' hat es geschafft') : c.done ? 'Unentschieden' : 'Noch nicht fertig'}</h1></div>
  <div class="row wrap">${c.done ? `<button class="red" data-again="${c.id}">${fr ? 'Neues Training' : 'Revanche'}</button>${fr ? `<button data-resume="${c.id}">Weiter trainieren</button>` : ''}` : `<button class="red" data-resume="${c.id}">Weiterspielen</button>`}${c.pl.some(p => DB.players[p.id]) ? `<button class="crm" data-mana="${c.id}">Genau analysieren</button>` : ''}${c.done && !fr && mList()[0]?.id === c.id ? `<button class="ghost" data-undoend="${c.id}">Letzten Dart zurücknehmen</button>` : ''}</div>
  <div class="split" style="margin-top:26px"><div><div class="chips" style="margin-bottom:10px">${c.pl.map((p, i) => `<button data-resp="${i}" aria-pressed="${resP === i}">${esc(who(p).name)}</button>`).join('')}</div>${hitView()}</div><div>${cmpTable(S, c)}${S.legs.length > 1 ? `<h3 style="margin:22px 0 8px">Legs</h3>${S.legs.map((l, i) => `<div class="row sp" style="padding:6px 0;border-bottom:1px solid var(--ln)"><span class="mut sm">${S.o.sets > 1 ? 'Satz ' + l.set + ', ' : ''}Leg ${i + 1}</span><span>${esc(who(c.pl[l.p]).name)} mit ${l.darts[l.p]} Darts</span></div>`).join('')}` : ''}</div></div>
  <button class="ghost" style="margin-top:28px" data-delm="${c.id}">Spiel löschen</button>`;
}
function resDraw() { hitD = stateOf(resId).darts.filter(d => d.p === resP).map(d => ({ d, c: '#ffd84a' })); hitDraw(); }
function hist() {
  const l = mList().filter(m => hf === 'all' || m.mode === hf), ms = [...new Set(mList().map(m => m.mode))];
  return `<h1>Verlauf</h1>${ms.length > 1 ? `<div class="chips sc" style="margin-top:14px"><button data-hf="all" aria-pressed="${hf === 'all'}">Alle</button>${ms.map(k => `<button data-hf="${k}" aria-pressed="${hf === k}">${M[k].n}</button>`).join('')}</div>` : ''}
  <div class="hist" style="margin-top:12px">${l.slice(0, 150).map(m => { const w = m.done && m.w >= 0 ? who(m.pl[m.w]) : null, S = m.mode === 'x01' || m.mode === 'free' ? stateOf(m.id) : null; return `<button data-res="${m.id}">${icon(m.mode)}<span class="gr"><b style="font-weight:600">${m.pl.map(p => esc(who(p).name)).join(' – ')}</b><br><span class="mut sm">${esc(mName(m))} · ${dt(m.t0)}${S ? ' · Ø ' + m.pl.map((_, i) => f1(E.liveAvg(S, i))).join(' / ') : ''}</span></span><span class="sm" style="text-align:right">${m.done ? m.mode === 'free' ? stateOf(m.id).darts.length + ' Darts' : w ? 'Sieg<br>' + esc(w.name) : 'Remis' : 'offen'}</span></button>`; }).join('') || '<p class="mut">Noch kein Spiel gespielt. Starte eins unter „Spielen“.</p>'}</div>`;
}

/* ================= Analyse ================= */
const day0 = () => new Date().setHours(0, 0, 0, 0), mkey = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const inCat = (m, c) => !c || c === 'all' || !!M[m.mode].tr === (c === 'train');
function collect(pid, scope, mode, leg, cat) {
  let ms = mList().filter(m => m.d && m.pl.some(p => p.id === pid) && (mode === 'all' || m.mode === mode) && inCat(m, cat)); const now = Date.now();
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
function ana() {
  if (!DB.players[A.p]) A.p = pList()[0].id;
  if (/^m:/.test(A.scope) && !DB.matches[A.scope.slice(2)]?.pl.some(p => p.id === A.p)) A.scope = 'all';
  const all = mList().filter(m => m.pl.some(p => p.id === A.p)), months = [...new Set(all.map(m => mkey(m.t0)))], modes = [...new Set(all.filter(m => inCat(m, A.cat)).map(m => m.mode))], tn = A.cat === 'train', one = /^m:/.test(A.scope);
  const list = collect(A.p, A.scope, one ? 'all' : A.mode, A.leg, A.cat), raw = list.flatMap(({ S, p }) => S.darts.filter(d => d.p === p)), st = E.x01Stats(list), fs = E.x01Stats(list, 'free'), T = st.darts ? st : fs;
  const D = raw.filter(d => (A.di === 'all' || d.i === +A.di) && (!A.ex || d.e)); AD = { D, list, raw };
  const cnt = {}; D.forEach(d => { const k = d.s + '|' + d.m; cnt[k] = (cnt[k] || 0) + 1; }); AD.cnt = cnt; AD.top = Object.entries(cnt).sort((a, b) => b[1] - a[1]);
  const chip = (k, t) => `<button data-sc="${k}" aria-pressed="${A.scope === k}">${t}</button>`, mn = k => new Date(k + '-15').toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
  let legs = ''; if (one) { const S = stateOf(A.scope.slice(2)), ls = [...new Set(S.darts.map(d => d.set + '|' + d.leg))], ss = [...new Set(S.darts.map(d => d.set))]; if (ls.length > 1) legs = `<select id="aleg" aria-label="Leg oder Satz"><option value="all">Ganzes Spiel</option>${ss.length > 1 ? ss.map(s => `<option value="s${s}" ${A.leg === 's' + s ? 'selected' : ''}>Satz ${s}</option>`).join('') : ''}${ls.map(q => { const [s, l] = q.split('|'); return `<option value="${l}" ${A.leg === l ? 'selected' : ''}>${ss.length > 1 ? 'Satz ' + s + ', ' : ''}Leg ${l}</option>`; }).join('')}</select>`; }
  const est = D.filter(d => !d.e).length, bar = (t, v, mx, r, col) => `<div class="hb"><b>${t}</b><div class="bar"><i style="width:${mx ? v / mx * 100 : 0}%;${col ? 'background:' + col : ''}"></i></div><span>${r}</span></div>`;
  const head = `<h1>Analyse</h1><div class="chips sc" style="margin-top:14px">${pList().map(p => `<button data-ap="${p.id}" aria-pressed="${A.p === p.id}" class="row">${av(p)}${esc(p.name)}</button>`).join('')}</div>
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
  const o = pList().filter(p => p.id !== A.p).map(p => { const ms = mList().filter(m => m.done && m.w >= 0 && m.pl.length > 1 && m.pl.some(q => q.id === p.id) && m.pl.some(q => q.id === A.p)); return { p, a: ms.filter(m => m.pl[m.w].id === A.p).length, b: ms.filter(m => m.pl[m.w].id === p.id).length, n: ms.length }; }).filter(q => q.n);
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

/* ================= Spieler & Einstellungen ================= */
function players() {
  const sw = (k, t) => `<label class="sw">${t}<input type="checkbox" id="s-${k}" data-set="${k}" ${cfgS[k] ? 'checked' : ''}></label>`;
  const S = full ? 'Der Speicher ist voll. Erstelle eine Sicherung und lösche alte Spiele im Verlauf.' : 'Zusätzlich kannst du alles als Datei sichern oder eine frühere Sicherung einlesen.';
  return `<div class="row sp"><h1>Spieler</h1><button class="red" data-newp>Neuer Spieler</button></div><div class="pcs" style="margin-top:14px">${pList().map(p => { const s = E.x01Stats(collect(p.id, 'all', 'x01', 'all')), w = mList().filter(m => m.done && m.pl.length > 1 && m.pl[m.w]?.id === p.id).length; return `<button data-edit="${p.id}">${av(p)}<span class="gr"><b class="n" style="font-size:25px">${esc(p.name)}</b><br><span class="mut sm">${s.darts ? `Ø ${f1(s.avg)} · ` : ''}${w} ${w === 1 ? 'Sieg' : 'Siege'}${s.b['180'] ? ` · ${s.b['180']}× 180` : ''}</span></span><span class="mut sm">Ändern</span></button>`; }).join('')}</div>
  <section><h2>Einstellungen</h2>${sw('caller', 'Ansager liest Punkte vor')}<label class="sw">Sprache des Ansagers<select id="s-lang" data-set="lang"><option value="en">Englisch</option><option value="de" ${cfgS.lang === 'de' ? 'selected' : ''}>Deutsch</option></select></label>${sw('sound', 'Geräusch beim Einschlag')}${sw('wide', 'Doppel- und Triple-Ringe zum Tippen breiter zeichnen')}</section>
  <section><h2>Online speichern</h2><p class="mut" id="cst2" role="status">${esc(status())}</p><button class="${C.uid ? 'ghost' : 'red'}" data-acc style="margin-top:12px">${!C.uid ? 'Einschalten' : fb && !user ? 'Anmelden' : 'Konto'}</button></section>
  <section><h2>Sicherungsdatei</h2><p class="mut">${S}</p><div class="row wrap" style="margin-top:12px"><button data-exp="json">Sicherung erstellen</button><button data-exp="csv">Alle Würfe als Tabelle (CSV)</button><button class="ghost" data-imp>Sicherung einlesen</button><input type="file" id="impf" accept=".json,application/json" hidden></div></section>`;
}
let ed = null;
function editP(id) { ed = id ? { ...DB.players[id] } : { id: uid(), name: '', av: Object.keys(AV)[pList().length % 12], col: COL[pList().length % 8], fav: 0, t: Date.now(), neu: 1 }; drawEd(); if (!dlg.open) dlg.showModal(); }
function drawEd() {
  dlg.innerHTML = `<div class="row" style="gap:14px"><div style="zoom:1.7">${av(ed)}</div><div class="gr"><label for="en" class="sm mut">Name</label><input id="en" maxlength="18" value="${esc(ed.name)}"></div></div>
  <div class="row" style="margin:16px 0"><button class="crm gr" data-ph>Eigenes Foto</button>${ed.photo ? '<button class="ghost" data-phx>Foto entfernen</button>' : ''}<input type="file" id="phf" accept="image/*" hidden></div>
  <h3>Figur</h3><div class="avs" style="margin:8px 0 16px">${Object.keys(AV).map(k => `<button data-fig="${k}" aria-label="Figur ${k}" aria-pressed="${!ed.photo && ed.av === k}"><span class="av" style="--c:transparent">${avSvg(k)}</span></button>`).join('')}</div>
  <h3>Farbe der Darts</h3><div class="cols" style="margin:8px 0 16px">${COL.map((c, i) => `<button data-col="${c}" style="--c:${c}" aria-label="Farbe ${i + 1}" aria-pressed="${ed.col === c}"></button>`).join('')}</div>
  <label for="ef"><h3>Lieblingsdoppel</h3></label><select id="ef" style="margin:8px 0 4px"><option value="0">Keins</option>${Array.from({ length: 20 }, (_, i) => `<option ${ed.fav === i + 1 ? 'selected' : ''} value="${i + 1}">D${i + 1}</option>`).join('')}</select><p class="mut sm">Die Checkout-Tipps führen dich bevorzugt auf dieses Doppel.</p>
  <div class="row" style="margin-top:18px"><button class="red gr" data-esave>Speichern</button><button class="ghost" data-close>Abbrechen</button></div>${ed.neu ? '' : '<button class="ghost" style="width:100%;margin-top:8px" data-edel>Spieler löschen</button>'}`;
}
const keep = () => { if ($('#en')) { ed.name = $('#en').value; ed.fav = +$('#ef').value; } };
async function photo(f) {
  try { const u = URL.createObjectURL(f), i = new Image(); await new Promise((r, j) => { i.onload = r; i.onerror = j; i.src = u; }); const s = Math.min(i.naturalWidth, i.naturalHeight), c = document.createElement('canvas'); c.width = c.height = 176; c.getContext('2d').drawImage(i, (i.naturalWidth - s) / 2, (i.naturalHeight - s) / 2.6, s, s, 0, 0, 176, 176); URL.revokeObjectURL(u); keep(); ed.photo = c.toDataURL('image/jpeg', .8); drawEd(); }
  catch { note('Dieses Bild konnte nicht gelesen werden. Nimm ein JPG oder PNG.'); }
}
function ask(t, sub, btn, fn) { dlg.innerHTML = `<h2>${esc(t)}</h2><p class="mut" style="margin:8px 0 18px">${esc(sub)}</p><div class="row"><button class="red gr" data-yes>${btn}</button><button class="ghost gr" data-close>Abbrechen</button></div>`; if (!dlg.open) dlg.showModal(); $('[data-yes]').onclick = () => { dlg.close(); fn(); }; }
async function exp(k) {
  let data, filename;
  if (k === 'json') { data = JSON.stringify({ app: 'wurflinie', v: 1, players: DB.players, matches: DB.matches }); filename = 'wurflinie-sicherung.json'; }
  else { const q = t => '"' + String(t).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""') + '"'; data = '\ufeffDatum;Spiel;Spieler;Satz;Leg;Aufnahme;Dart;Feld;Punkte;x_mm;y_mm;Position\n' + mList().reverse().flatMap(m => stateOf(m.id).darts.map(d => [new Date(m.t0).toLocaleString('de-DE'), q(mName(m)), q(who(m.pl[d.p]).name), d.set, d.leg, d.v + 1, d.i + 1, L(d.s, d.m), d.s * d.m, String(d.x).replace('.', ','), String(d.y).replace('.', ','), d.e ? 'genau' : 'geschätzt'].join(';'))).join('\n'); filename = 'wurflinie-wuerfe.csv'; }
  const u = URL.createObjectURL(new Blob([data], { type: k === 'json' ? 'application/json' : 'text/csv;charset=utf-8' })), l = document.createElement('a');
  l.href = u; l.download = filename; document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 10000);
}
async function imp(f) {
  try { const j = JSON.parse(await f.text()); if (j.app !== 'wurflinie') throw 0; let n = 0; const okId = /^[a-z0-9]{6,24}$/;
    for (const p of Object.values(j.players || {})) if (okId.test(p.id) && !DB.players[p.id]) { put('players', p.id, p); n++; }
    for (const m of Object.values(j.matches || {})) if (okId.test(m.id) && !DB.matches[m.id] && M[m.mode]) { E.replay(m); put('matches', m.id, m); n++; }
    note(n + ' Einträge eingelesen'); render();
  } catch { note('Das ist keine Sicherung aus dieser App.'); }
}

/* ================= Klicks ================= */
const ACT = {
  go: k => go(k), mode: k => k === 'free' ? freeStart() : openSetup(k), resume: id => { const c = DB.matches[id]; if (c.mode === 'free') c.done = false; openGame(id); }, freep: id => { dlg.close(); freeGo(id); }, fin: () => { if (!G.c.d) return ACT.leave(); clearTimeout(bt); G.c.done = true; G.c.t1 = Date.now(); put('matches', G.id, G.c); resId = G.id; resP = 0; go('res'); }, hv: k => { hv = k; document.querySelectorAll('[data-hv]').forEach(b => b.setAttribute('aria-pressed', b.dataset.hv === k)); hitDraw(); }, cat: k => { A.cat = k; A.mode = 'all'; if (k === 'train' && (A.scope === 'leg' || A.scope === 'set')) A.scope = 'match'; render(); }, res: id => { resId = id; resP = Math.max(0, DB.matches[id].w || 0); go('res'); },
  opt: (k, b) => { su.o[k] = JSON.parse(b.dataset.val); render(); },
  tog: id => { const i = su.pl.findIndex(p => p.id === id); i < 0 ? su.pl.push({ id }) : su.pl.splice(i, 1); render(); },
  newp: () => editP(), edit: id => editP(id), bot: () => { su.pl.push({ id: 'bot' + su.pl.length + Math.random().toString(36).slice(2, 5), name: 'Bot ' + su.bot, bot: su.bot }); render(); },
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
  undoend: id => { openGame(id); undo(); }, mana: id => { const c = DB.matches[id]; A = { ...A, p: (DB.players[c.pl[resP]?.id] ? c.pl[resP] : c.pl.find(p => DB.players[p.id])).id, scope: 'm:' + id, leg: 'all', di: 'all' }; go('ana'); },
  resp: i => { resP = +i; render(); }, delm: id => ask('Spiel löschen?', 'Alle Würfe daraus verschwinden auch aus der Analyse.', 'Löschen', () => { put('matches', id, null); go('hist'); }),
  gr: k => { A.gr = k; $('#trsec').outerHTML = trendSec(); drawTrend(); },
  hf: k => { hf = k; render(); }, ap: k => { A.p = k; render(); }, sc: k => { A.scope = k; A.leg = 'all'; render(); }, av: k => { A.v = k; document.querySelectorAll('[data-av]').forEach(b => b.setAttribute('aria-pressed', b.dataset.av === k)); anaDraw(); }, di: k => { A.di = k; render(); }, ex: () => { A.ex = !A.ex; render(); },
  close: () => dlg.close(), ph: () => $('#phf').click(), phx: () => { keep(); delete ed.photo; drawEd(); }, fig: k => { keep(); ed.av = k; delete ed.photo; drawEd(); }, col: k => { keep(); ed.col = k; drawEd(); },
  esave: () => { keep(); ed.name = ed.name.trim(); if (!ed.name) { note('Bitte gib einen Namen ein.'); return $('#en').focus(); } const nw = ed.neu; delete ed.neu; put('players', ed.id, ed); dlg.close(); if (nw && view === 'setup') su.pl.push({ id: ed.id }); render(); },
  edel: () => { const id = ed.id; ask('Spieler löschen?', 'Die gespielten Spiele bleiben im Verlauf, die Analyse des Spielers verschwindet.', 'Löschen', () => { put('players', id, null); if (su) su.pl = su.pl.filter(p => p.id !== id); render(); }); },
  exp, acc: () => account(), imp: () => $('#impf').click()
};
document.addEventListener('click', e => { const b = e.target.closest('button'); if (!b || b.disabled) return; for (const k in b.dataset) if (ACT[k]) return ACT[k](b.dataset[k], b); });
document.addEventListener('change', e => {
  const t = e.target, v = t.value;
  if (t.id === 'phf' && t.files[0]) photo(t.files[0]); else if (t.id === 'impf' && t.files[0]) imp(t.files[0]);
  else if (t.id === 'cst') { const n = Math.round(+v); if (n >= 2 && n <= 9999) su.o.start = n; render(); } else if (t.dataset.hc) { const n = Math.round(+v); su.pl[t.dataset.hc].start = n >= 2 && n <= 9999 ? n : 0; }
  else if (t.id === 'ts') { su.o.ts = +v; if (su.o.ts === 25 && su.o.tm > 2) su.o.tm = 2; render(); } else if (t.id === 'tm') su.o.tm = +v;
  else if (t.id === 'amon') { A.scope = v || 'all'; render(); } else if (t.id === 'amode') { A.mode = v; render(); } else if (t.id === 'aleg') { A.leg = v; render(); }
  else if (t.dataset.set) { cfgS[t.dataset.set] = t.type === 'checkbox' ? t.checked : v; saveS(); if (t.dataset.set !== 'wide' && cfgS.caller) say('Game on!', 'Los geht es!'); }
});
document.addEventListener('input', e => { if (e.target.id === 'bl') { su.bot = +e.target.value; $('#blt').textContent = 'Ø ca. ' + su.bot; } });

/* ================= Start ================= */
render();
if (C.uid) cloud().catch(() => {});
navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
