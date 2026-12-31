// Spiellogik: kennt keine Oberfläche. Jeder Dart ist {s,m,x,y,e}: Feld, Multiplikator, Position in mm ab Bull, e=1 genau angetippt.
// Der Spielstand wird immer komplett aus den Darts neu berechnet (replay). Rückgängig = letzten Dart entfernen.
(function (root) {
  const RING = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
  const R = { bull: 6.35, outer: 15.9, t0: 99, t1: 107, d0: 162, d1: 170 };
  const SIGMA = [[20, 43], [30, 28], [40, 21.2], [50, 16.4], [60, 13.5], [70, 11], [80, 9.4], [90, 7.8], [100, 6.5]];

  function segAt(x, y) {
    const r = Math.hypot(x, y);
    if (r <= R.bull) return { s: 25, m: 2 };
    if (r <= R.outer) return { s: 25, m: 1 };
    if (r > R.d1) return { s: 0, m: 0 };
    const a = (Math.atan2(x, -y) * 180 / Math.PI + 369) % 360;
    const s = RING[Math.floor(a / 18) % 20];
    return { s, m: r >= R.t0 && r <= R.t1 ? 3 : r >= R.d0 ? 2 : 1 };
  }
  function centre(s, m) {
    if (!s) return { x: 0, y: 190 };
    if (s === 25) return m === 2 ? { x: 0, y: 0 } : { x: 0, y: -11 };
    const a = RING.indexOf(s) * 18 * Math.PI / 180, r = m === 3 ? 103 : m === 2 ? 166 : 134;
    return { x: r * Math.sin(a), y: -r * Math.cos(a) };
  }
  // Zufällige Stelle im Feld, wenn nur per Taste eingegeben wurde
  function randomIn(s, m) {
    let r0, r1, a;
    if (!s) { r0 = 176; r1 = 200; a = Math.random() * 360; }
    else if (s === 25) { r0 = m === 2 ? 0 : 7; r1 = m === 2 ? 5.5 : 15; a = Math.random() * 360; }
    else {
      a = RING.indexOf(s) * 18 + (Math.random() - .5) * 15;
      if (m === 3) { r0 = 100; r1 = 106; } else if (m === 2) { r0 = 163; r1 = 169; }
      else if (Math.random() < .62) { r0 = 109; r1 = 160; } else { r0 = 30; r1 = 97; }
    }
    const r = Math.sqrt(r0 * r0 + Math.random() * (r1 * r1 - r0 * r0)), t = a * Math.PI / 180;
    return { x: r * Math.sin(t), y: -r * Math.cos(t) };
  }
  const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
  function sigmaFor(avg) {
    if (avg <= SIGMA[0][0]) return SIGMA[0][1];
    for (let i = 1; i < SIGMA.length; i++) if (avg <= SIGMA[i][0]) {
      const [a, b] = SIGMA[i - 1], [c, d] = SIGMA[i]; return b + (d - b) * (avg - a) / (c - a);
    }
    return SIGMA[SIGMA.length - 1][1];
  }
  const label = (s, m) => !s ? 'Daneben' : s === 25 ? (m === 2 ? 'Bull' : '25') : (m === 3 ? 'T' : m === 2 ? 'D' : '') + s;

  /* ---------- Checkout ---------- */
  const DPREF = [20, 16, 18, 12, 10, 8, 14, 6, 4, 19, 17, 2, 15, 13, 11, 9, 7, 5, 3, 1];
  const ALL = [];
  for (let s = 20; s; s--) for (const m of [1, 2, 3]) ALL.push({ s, m, v: s * m, c: m === 1 ? 1 : m === 3 ? 2.5 + (20 - s) * .12 : 5.5 });
  ALL.push({ s: 25, m: 1, v: 25, c: 3 }, { s: 25, m: 2, v: 50, c: 5 });
  const okOut = (m, out) => out === 'straight' || m === 2 || (out === 'master' && m === 3);
  const memo = {};
  function checkout(rem, darts, out, fav) {
    if (rem < 1 || rem > 180) return null;
    const k = rem + '|' + darts + '|' + out + '|' + (fav || 0);
    if (k in memo) return memo[k];
    const last = d => {
      if (!okOut(d.m, out)) return 1e9;
      if (d.m === 2) return d.s === 25 ? 6 : d.s === fav ? -3 : DPREF.indexOf(d.s) * .35;
      return d.m === 1 ? 0 : 3;
    };
    const rec = (r, n) => {
      let best = null;
      for (const d of ALL) if (d.v === r) { const c = last(d); if (c < 1e8 && (!best || c < best.c)) best = { c, p: [d] }; }
      if (n > 1) for (const d of ALL) if (d.v < r) {
        const q = rec2(r - d.v, n - 1); if (!q) continue;
        const c = 14 + d.c + q.c; if (!best || c < best.c) best = { c, p: [d, ...q.p] };
      }
      return best;
    };
    const inner = {};
    const rec2 = (r, n) => { const kk = r + '|' + n; return kk in inner ? inner[kk] : (inner[kk] = rec(r, n)); };
    const b = rec2(rem, darts);
    return memo[k] = b ? b.p.map(d => ({ s: d.s, m: d.m })) : null;
  }
  const oneDart = (rem, out) => ALL.some(d => d.v === rem && okOut(d.m, out));

  /* ---------- Spielmodi ---------- */
  const CN = [20, 19, 18, 17, 16, 15, 25];
  const HALVE = [[15, 0], [16, 0], ['D', 2], [17, 0], [18, 0], ['T', 3], [19, 0], [20, 0], [25, 0]];
  const LEGGED = { x01: 1, cricket: 1 };

  function init(cfg) {
    const o = cfg.o, n = cfg.pl.length;
    const S = { mode: cfg.mode, o, n, cur: 0, visit: [], set: 1, leg: 1, starter: 0, over: false, winner: null, turn: 0, darts: [], visits: [], legs: [], msg: null };
    S.P = cfg.pl.map((p, i) => ({ i, legs: 0, sets: 0, allLegs: 0, out: false, score: 0 }));
    resetLeg(S, cfg); return S;
  }
  function resetLeg(S, cfg) {
    const o = S.o;
    S.P.forEach((P, i) => {
      if (S.mode === 'x01') { P.rem = +(cfg.pl[i].start || o.start); P.in = o.in === 'straight'; }
      if (S.mode === 'cricket') { P.marks = {}; CN.forEach(c => P.marks[c] = 0); P.score = 0; }
      if (S.mode === 'atc') P.pos = 1;
      if (S.mode === 'killer') { P.lives = o.lives; P.k = false; P.num = o.nums[i]; }
      if (S.mode === 'halve') P.score = 40;
      if (S.mode === 'bob') P.score = 27;
      if (S.mode === 'c121') { P.target = 121; P.rem = 121; P.tv = 0; P.best = 121; P.made = 0; }
      P.r = 1; P.legDarts = 0;
    });
  }
  function rounds(S) {
    const o = S.o;
    return { shanghai: o.rounds, halve: HALVE.length, countup: o.rounds, baseball: 9, bob: 21, c121: o.rounds, precision: o.rounds }[S.mode] || 0;
  }
  function winLeg(S, cfg, p) {
    const P = S.P[p]; P.legs++; P.allLegs++;
    S.legs.push({ p, set: S.set, leg: S.leg, darts: S.P.map(q => q.legDarts) });
    S.msg = { t: 'leg', p };
    if (P.legs >= S.o.legs) {
      P.sets++; S.msg = { t: 'set', p };
      if (P.sets >= S.o.sets) { S.over = true; S.winner = p; S.msg = { t: 'match', p }; return; }
      S.P.forEach(q => q.legs = 0); S.set++;
    }
    S.leg++; S.starter = (S.starter + 1) % S.n; S.cur = S.starter; resetLeg(S, cfg);
  }
  function finish(S) {
    const best = Math.max(...S.P.map(p => p.score)), w = S.P.filter(p => p.score === best);
    S.over = true; S.winner = w.length === 1 ? w[0].i : -1; S.msg = { t: 'match', p: S.winner };
  }

  function apply(S, d, cfg) {
    if (S.over) return;
    const p = S.cur, P = S.P[p], o = S.o, i = S.visit.length;
    const a = { s: d.s, m: d.m, x: d.x, y: d.y, e: d.e, p, i, leg: S.leg, set: S.set, v: S.turn, pts: d.s * d.m, bust: false };
    if (!i) { S.before = JSON.parse(JSON.stringify(P)); S.msg = null; }
    S.visit.push(a); S.darts.push(a); P.legDarts++;
    let end = i === 2, won = false;
    const r = P.r;

    if (S.mode === 'x01' || S.mode === 'c121') {
      const out = S.mode === 'x01' ? o.out : 'double';
      a.rem = P.rem; a.isIn = S.mode === 'c121' || P.in;
      if (!a.isIn) { if (d.m === 2 || (o.in === 'master' && d.m === 3)) P.in = a.isIn = true; else a.pts = 0; }
      a.att = a.isIn && oneDart(a.rem, out);
      const nr = P.rem - a.pts;
      if (a.isIn && a.pts && (nr < 0 || (nr === 0 && !okOut(d.m, out)) || (nr === 1 && out !== 'straight'))) {
        S.visit.forEach(q => { q.bust = true; q.pts = 0; }); P.rem = S.before.rem; if (S.mode === 'x01') P.in = S.before.in; end = true;
      } else { P.rem = nr; if (nr === 0 && a.pts) { won = a.co = true; end = true; } }
      if (S.mode === 'c121' && end) {
        P.tv++;
        if (won) { P.made++; P.best = Math.max(P.best, P.target); P.target++; P.rem = P.target; P.tv = 0; P.r++; S.msg = { t: 'info', text: 'Gecheckt! Weiter mit ' + P.target }; }
        else if (P.tv >= 3) { P.target = Math.max(2, P.target - 1); P.rem = P.target; P.tv = 0; P.r++; S.msg = { t: 'info', text: 'Nicht geschafft. Weiter mit ' + P.target }; }
        P.score = P.target; won = false;
      }
    } else if (S.mode === 'cricket') {
      a.pts = 0; a.mk = 0;
      if (d.s in P.marks) for (let k = 0; k < d.m; k++) {
        if (P.marks[d.s] < 3) { P.marks[d.s]++; a.mk++; }
        else if (o.variant !== 'none') {
          const open = S.P.filter(q => q !== P && q.marks[d.s] < 3);
          if (open.length) { a.mk++; a.pts += d.s; if (o.variant === 'cut') open.forEach(q => q.score += d.s); else P.score += d.s; }
        }
      }
      if (CN.every(c => P.marks[c] >= 3)) {
        const oth = S.P.filter(q => q !== P);
        won = o.variant === 'none' || oth.every(q => o.variant === 'cut' ? P.score <= q.score : P.score >= q.score);
      }
    } else if (S.mode === 'atc') {
      const t = P.pos === 21 ? 25 : P.pos, last = o.bull ? 21 : 20;
      a.ts = t; a.hit = d.s === t && (o.hit === 'any' || o.hit === 'jump' || (o.hit === 'double' ? d.m === 2 : t === 25 ? d.m > 0 : d.m === 3));
      if (a.hit) { P.pos += o.hit === 'jump' ? d.m : 1; if (P.pos > last) { if (t >= last || o.hit !== 'jump' || t === 25) won = true; else P.pos = last; } }
      P.score = P.pos - 1;
    } else if (S.mode === 'shanghai') {
      a.ts = r; if (d.s === r) { P.score += a.pts; a.hit = true; } else a.pts = 0;
      if (end && new Set(S.visit.filter(q => q.s === r).map(q => q.m)).size === 3) { S.over = true; S.winner = p; S.msg = { t: 'match', p, text: 'Shanghai!' }; }
    } else if (S.mode === 'halve') {
      const [t] = HALVE[r - 1]; a.hit = t === 'D' ? d.m === 2 : t === 'T' ? d.m === 3 : d.s === t;
      if (a.hit) P.score += a.pts; else a.pts = 0;
      if (end && !S.visit.some(q => q.hit)) { P.score = Math.floor(P.score / 2); S.msg = { t: 'info', text: 'Halbiert!' }; }
    } else if (S.mode === 'countup' || S.mode === 'free') { P.score += a.pts; }
    else if (S.mode === 'baseball') { a.ts = r; a.hit = d.s === r; a.pts = a.hit ? d.m : 0; P.score += a.pts; }
    else if (S.mode === 'bob') {
      const t = r === 21 ? 25 : r; a.ts = t; a.tm = 2; a.hit = d.s === t && d.m === 2; a.pts = a.hit ? t * 2 : 0; P.score += a.pts;
      if (end && !S.visit.some(q => q.hit)) { P.score -= t * 2; if (P.score <= 0) { P.out = true; S.msg = { t: 'info', text: 'Unter null: raus!' }; } }
    } else if (S.mode === 'precision') {
      a.ts = o.ts; a.tm = o.tm; a.hit = d.s === o.ts && d.m === o.tm; a.pts = a.hit ? 1 : 0; P.score += a.pts;
    } else if (S.mode === 'killer') {
      a.pts = 0;
      if (d.m === 2 && !P.k && d.s === P.num) { P.k = true; a.hit = true; S.msg = { t: 'info', text: 'Killer!' }; }
      else if (d.m === 2 && P.k) {
        const q = S.P.find(z => z.num === d.s && !z.out);
        if (q) { q.lives--; a.hit = q !== P; if (q.lives <= 0) { q.out = true; if (q === P) end = true; S.msg = { t: 'info', text: cfg.pl[q.i].name + ' ist raus' }; } }
      }
      const alive = S.P.filter(q => !q.out);
      if (alive.length === 1) { S.over = true; S.winner = alive[0].i; S.msg = { t: 'match', p: S.winner }; end = true; }
    }
    if (won) end = true;
    if (!end && !S.over) return;

    // Aufnahme abschließen
    const vis = { p, leg: a.leg, set: a.set, v: S.turn, darts: S.visit, sum: S.visit.reduce((q, z) => q + z.pts, 0), bust: a.bust, co: !!a.co, before: S.before.rem, after: a.co ? 0 : P.rem };
    S.visits.push(vis); S.last = vis; S.visit = []; S.turn++;
    if (S.over) return;
    if (won) {
      if (LEGGED[S.mode]) return winLeg(S, cfg, p);
      S.over = true; S.winner = p; S.msg = { t: 'match', p }; return;
    }
    if (S.mode !== 'c121' && !LEGGED[S.mode]) P.r++;
    const max = rounds(S); if (max && P.r > max) P.done = true;
    if (max && S.P.every(q => q.done || q.out)) return finish(S);
    let g = 0; do S.cur = (S.cur + 1) % S.n; while ((S.P[S.cur].out || S.P[S.cur].done) && ++g <= S.n);
  }

  const parse = str => str ? str.split(';').map(t => { const [s, m, x, y, e] = t.split(',').map(Number); return { s, m, x, y, e }; }) : [];
  const pack = d => [d.s, d.m, Math.round(d.x * 10) / 10, Math.round(d.y * 10) / 10, d.e ? 1 : 0].join();
  function replay(cfg) { const S = init(cfg); parse(cfg.d).forEach(d => apply(S, d, cfg)); return S; }

  // Worauf soll der aktuelle Spieler werfen? -> Felder zum Hervorheben / Bot-Ziel
  function aim(S, fav) {
    const P = S.P[S.cur], o = S.o, left = 3 - S.visit.length;
    switch (S.mode) {
      case 'x01': case 'c121': {
        if (S.mode === 'x01' && !P.in) return { s: 20, m: 2 };
        const out = S.mode === 'x01' ? o.out : 'double', c = checkout(P.rem, left, out, fav);
        if (c) return c[0];
        if (P.rem > 62) return { s: 20, m: 3 };
        for (const l of [40, 32, 36, 24, 16, 20, 8, 12, 4, 2]) if (P.rem - l > 0 && P.rem - l <= 20) return { s: P.rem - l, m: 1 };
        return { s: 20, m: 1 };
      }
      case 'cricket': {
        const lead = S.P.every(q => q === P || (o.variant === 'cut' ? P.score <= q.score : P.score >= q.score));
        const mine = CN.find(c => P.marks[c] < 3), pt = CN.find(c => P.marks[c] >= 3 && S.P.some(q => q !== P && q.marks[c] < 3));
        const t = !lead && pt && o.variant !== 'none' ? pt : mine || pt || 20; return { s: t, m: t === 25 ? 2 : 3 };
      }
      case 'atc': return P.pos === 21 ? { s: 25, m: 1 } : { s: P.pos, m: o.hit === 'double' ? 2 : o.hit === 'triple' ? 3 : 1 };
      case 'shanghai': case 'baseball': return { s: P.r, m: 3 };
      case 'halve': { const t = HALVE[P.r - 1][0]; return t === 'D' ? { s: 20, m: 2 } : t === 'T' ? { s: 20, m: 3 } : { s: t, m: t === 25 ? 2 : 3 }; }
      case 'bob': return { s: P.r === 21 ? 25 : P.r, m: 2 };
      case 'precision': return { s: o.ts, m: o.tm };
      case 'killer': { if (!P.k) return { s: P.num, m: 2 }; const q = S.P.filter(z => z !== P && !z.out).sort((a, b) => a.lives - b.lives)[0]; return { s: q ? q.num : 20, m: 2 }; }
    }
    return { s: 20, m: 3 };
  }
  // Hervorgehobene Felder auf der Scheibe
  function targets(S) {
    if (S.over) return []; const P = S.P[S.cur], all = s => s === 25 ? [[25, 1], [25, 2]] : [[s, 1], [s, 2], [s, 3]];
    switch (S.mode) {
      case 'atc': { const t = P.pos === 21 ? 25 : P.pos; return t === 25 ? all(25) : S.o.hit === 'double' ? [[t, 2]] : S.o.hit === 'triple' ? [[t, 3]] : all(t); }
      case 'shanghai': case 'baseball': return all(P.r);
      case 'halve': { const t = HALVE[P.r - 1][0]; return t === 'D' || t === 'T' ? RING.map(s => [s, t === 'D' ? 2 : 3]) : all(t); }
      case 'bob': return [[P.r === 21 ? 25 : P.r, 2]];
      case 'precision': return [[S.o.ts, S.o.tm]];
      case 'killer': return P.k ? S.P.filter(q => q !== P && !q.out).map(q => [q.num, 2]) : [[P.num, 2]];
    }
    return [];
  }
  function throwAt(t, sigma) {
    const c = centre(t.s, t.m), x = c.x + gauss() * sigma, y = c.y + gauss() * sigma; return { ...segAt(x, y), x, y, e: 1 };
  }

  /* ---------- Statistik ---------- */
  // visits: Liste aus replay().visits (x01) plus offene Aufnahme
  function x01Stats(list, mode = 'x01') {
    // list: [{S, p}] – je Spiel der Zustand und der Spielerindex
    const r = { darts: 0, pts: 0, f9d: 0, f9p: 0, att: 0, co: 0, hiCo: 0, hi: 0, b: { '180': 0, '140': 0, '100': 0, '60': 0, '0': 0 }, visits: 0, bust: 0, legsW: 0, legsP: 0, best: 0, worst: 0, trip: 0, dbl: {}, pos: [[0, 0], [0, 0], [0, 0]], coList: [] };
    for (const { S, p } of list) {
      if (S.mode !== mode) continue;
      const cnt = {};
      for (const d of S.darts) if (d.p === p) {
        r.darts++; r.pts += d.pts; r.pos[d.i][0]++; r.pos[d.i][1] += d.pts; if (d.m === 3) r.trip++;
        const k = cnt[d.leg] = (cnt[d.leg] || 0) + 1; if (k <= 9) { r.f9d++; r.f9p += d.pts; }
        if (d.att) {
          r.att++; const c = checkout(d.rem, 1, S.o.out);
          if (c) { const l = label(c[0].s, c[0].m), q = r.dbl[l] = r.dbl[l] || { a: 0, h: 0 }; q.a++; if (d.co) q.h++; }
        }
      }
      for (const v of S.visits) if (v.p === p) {
        r.visits++; if (v.bust) r.bust++; r.hi = Math.max(r.hi, v.sum);
        r.b[v.sum === 180 ? '180' : v.sum >= 140 ? '140' : v.sum >= 100 ? '100' : v.sum >= 60 ? '60' : '0']++;
        if (v.co) { r.co++; r.coList.push(v.before); r.hiCo = Math.max(r.hiCo, v.before); }
      }
      for (const l of S.legs) { r.legsP++; if (l.p === p) { r.legsW++; const n = l.darts[p]; r.best = r.best ? Math.min(r.best, n) : n; r.worst = Math.max(r.worst, n); } }
    }
    r.avg = r.darts ? r.pts / r.darts * 3 : 0; r.f9 = r.f9d ? r.f9p / r.f9d * 3 : 0;
    r.coPct = r.att ? r.co / r.att * 100 : 0; r.tripPct = r.darts ? r.trip / r.darts * 100 : 0;
    return r;
  }
  function mpr(list) { let d = 0, m = 0; for (const { S, p } of list) if (S.mode === 'cricket') for (const q of S.darts) if (q.p === p) { d++; m += q.mk; } return d ? m / d * 3 : 0; }
  function liveAvg(S, p) { let d = 0, s = 0; for (const q of S.darts) if (q.p === p) { d++; s += q.pts; } return d ? s / d * 3 : 0; }

  // Bestes Ziel aus der eigenen Streuung: Versatz jedes Darts wird auf jeden Zielpunkt übertragen
  function bestTargets(off) {
    const res = [];
    for (const [s, m] of [...RING.map(q => [q, 3]), [25, 2]]) {
      const c = centre(s, m); let sum = 0, hit = 0;
      for (const o of off) { const g = segAt(c.x + o.x, c.y + o.y); sum += g.s * g.m; if (g.s === s && g.m === m) hit++; }
      res.push({ s, m, avg: sum / off.length * 3, hit: hit / off.length * 100 });
    }
    return res.sort((a, b) => b.avg - a.avg);
  }

  const E = { RING, R, CN, HALVE, LEGGED, SIGMA, segAt, centre, randomIn, sigmaFor, label, checkout, oneDart, init, apply, replay, parse, pack, aim, targets, throwAt, rounds, x01Stats, mpr, liveAvg, bestTargets, gauss };
  if (typeof module !== 'undefined') module.exports = E; root.E = E;
})(typeof window !== 'undefined' ? window : globalThis);
