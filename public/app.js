'use strict';

/* ===== Configuratie ===== */
const STORE_KEY = 'wisselschema.v1';
const DEFAULT_PLAYERS = []; // spelers voegt de coach zelf toe (tab Team)

// Wedstrijdvormen. field = spelers tegelijk in het veld (incl. keeper),
// periods = kwarten/helften, periodMin = minuten per periode, blocks = wisselblokken per periode.
const PRESETS = {
  6: { field: 6, periods: 4, periodMin: 10, blocks: 2, label: '6 tegen 6 (JO8–JO9)' },
  8: { field: 8, periods: 2, periodMin: 30, blocks: 3, label: '8 tegen 8 (JO10–JO12)' },
  11: { field: 11, periods: 2, periodMin: 35, blocks: 2, label: '11 tegen 11 (JO13 en ouder)' }
};
const LEGACY_FORMAT = { field: 6, periods: 4, periodMin: 10, blocks: 2 }; // formaat van het Excel-formulier
// Taken en Ridder (tab Team): wastas (elke wedstrijd), spelbegeleider (thuis), rijbeurten (uit), Ridder (laatste man).
const DEFAULT_OPTS = { wastas: true, coach: true, drive: true, ridder: true, ridderMin: 0, cars: 3, meetHome: 30, meetAway: 45 };

// Fluitje (spelbegeleider): er bestaat geen fluitje-emoji, daarom een klein SVG-icoon.
const WHISTLE = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 8h13a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-7.34A6 6 0 1 1 8 8z" fill="#c7cdd4" stroke="#374151" stroke-width="1.6" stroke-linejoin="round"/><circle cx="8" cy="14" r="2" fill="#374151"/><path d="M16 8V5.5" stroke="#374151" stroke-width="1.6" stroke-linecap="round"/></svg>';

/* ===== Hulpfuncties ===== */
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = document) => root.querySelector(sel);
const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const fmtDate = (d) => { if (!d) return 'Zonder datum'; try { return new Date(d + 'T12:00').toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); } catch { return d; } };
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const norm = (s) => String(s).trim().toLowerCase();
const fmt1 = (x) => (Math.round(x * 100) / 100).toLocaleString('nl-NL');
const fmtMin = (x) => (Number.isInteger(x) ? String(x) : (Math.round(x * 10) / 10).toLocaleString('nl-NL'));
const sortJitter = (list, key, j = 0.04) => list.map((r) => ({ r, k: r[key] + Math.random() * j })).sort((a, b) => a.k - b.k).map((x) => x.r);

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 2600);
}

/* ===== Tijden en adres =====
   Speeltijd = aftrap. Aanvangstijd = hoe laat iedereen er moet zijn; standaard x minuten voor de speeltijd
   (instelbaar bij Opties, apart voor thuis en uit), per wedstrijd zelf aan te passen. */
const isTime = (t) => /^\d{1,2}:\d{2}$/.test(t || '');
function minusMin(t, min) {
  if (!isTime(t)) return '';
  const [h, m] = t.split(':').map(Number);
  const x = ((h * 60 + m - min) % 1440 + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
}
const defaultMeet = (kickoff, home) => minusMin(kickoff, home ? db.opts.meetHome : db.opts.meetAway);
const mapsUrl = (a) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(a);
const fmtTime = (t) => (isTime(t) ? t.replace(/^0(\d)/, '$1') : '');
// Regel met aanvangstijd, speeltijd en (uit) adres; voor historie, gedeeld schema en print.
function timesLine(m, links = true) {
  const parts = [];
  if (isTime(m.meet)) parts.push(`⏰ Aanvang <b>${fmtTime(m.meet)}</b>`);
  if (isTime(m.kickoff)) parts.push(`⚽ Speeltijd <b>${fmtTime(m.kickoff)}</b>`);
  if (m.home === false && m.address) {
    parts.push(links
      ? `📍 <a href="${esc(mapsUrl(m.address))}" target="_blank" rel="noopener">${esc(m.address)}</a>`
      : `📍 ${esc(m.address)}`);
  }
  return parts.join(' · ');
}

/* ===== Wedstrijdvorm ===== */
function cleanFormat(f) {
  const n = (v, lo, hi, d) => { v = Math.round(+v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
  f = f || {};
  return {
    field: [6, 8, 11].includes(+f.field) ? +f.field : 6,
    periods: n(f.periods, 1, 4, 4),
    periodMin: n(f.periodMin, 5, 60, 10),
    blocks: n(f.blocks, 1, 6, 2)
  };
}
const getFmt = (x) => cleanFormat((x && x.format) || LEGACY_FORMAT);
function fmtInfo(f) {
  const P = f.periods, B = f.blocks;
  return {
    ...f, P, B, T: P * B,
    blockMin: f.periodMin / B,
    total: P * f.periodMin,
    periodName: P === 4 ? 'Kwart' : P === 2 ? 'Helft' : P === 1 ? 'Wedstrijd' : 'Periode',
    periodShort: P === 4 ? 'K' : P === 2 ? 'H' : 'P',
    blockLabel: (i) => `${fmtMin(i * f.periodMin / B)}-${fmtMin((i + 1) * f.periodMin / B)} min`
  };
}
const playerRange = (f) => [f.field, f.field + Math.ceil(f.field / 2)];
function cleanOpts(o) {
  o = { ...DEFAULT_OPTS, ...(o || {}) };
  const n = (v, lo, hi, d) => { v = Math.round(+v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
  return {
    wastas: !!o.wastas, coach: !!o.coach, drive: !!o.drive, ridder: !!o.ridder,
    ridderMin: o.ridderMin === '' || o.ridderMin == null ? 0 : n(o.ridderMin, 0, 60, 0), // 0 = één kwart/helft
    cars: n(o.cars, 1, 8, 3),
    meetHome: n(o.meetHome, 0, 180, 30), meetAway: n(o.meetAway, 0, 180, 45)
  };
}
const sameFormat = (a, b) => a.field === b.field && a.periods === b.periods && a.periodMin === b.periodMin && a.blocks === b.blocks;

/* ===== Opslag (alleen lokaal op dit apparaat) ===== */
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE_KEY));
    if (d && Array.isArray(d.players) && Array.isArray(d.matches)) return d;
  } catch { /* leeg of corrupt */ }
  return { players: DEFAULT_PLAYERS.map((name) => ({ id: uid(), name })), matches: [], draft: null };
}
let db = load();
db.format = cleanFormat(db.format || LEGACY_FORMAT);
db.opts = cleanOpts(db.opts);
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(db)); }
  catch { toast('Opslaan op dit apparaat is mislukt'); }
}

const activePlayers = () => db.players.filter((p) => !p.archived);
const playerById = (id) => db.players.find((p) => p.id === id);

/* ===== Concept-wedstrijd ===== */
function newDraft() {
  return {
    id: null, date: today(), opponent: '', played: false, selected: activePlayers().map((p) => p.id), guests: [], schedule: null,
    home: true, wastas: '', coach: '', cars: db.opts.cars, drivers: [],
    kickoff: '', meet: '', meetAuto: true, address: ''
  };
}
// Oudere concepten aanvullen met de velden voor thuis/uit en taken.
function fixDraft(d) {
  if (d.home === undefined) d.home = true;
  d.kickoff ||= ''; d.meet ||= ''; d.address ||= '';
  if (d.meetAuto === undefined) d.meetAuto = true;
  d.wastas ||= ''; d.coach ||= '';
  d.cars = Math.min(8, Math.max(1, Math.round(+d.cars) || db.opts.cars));
  d.drivers = Array.from({ length: d.cars }, (_, i) => (Array.isArray(d.drivers) && d.drivers[i]) || '');
  return d;
}
if (!db.draft) db.draft = newDraft();
fixDraft(db.draft);
const draft = () => db.draft;

function draftRoster() {
  const d = draft();
  const sel = activePlayers().filter((p) => d.selected.includes(p.id)).map((p) => ({ id: p.id, name: p.name, guest: false, fk: !!p.keeper, c: !!p.coach, dv: !!p.driver }));
  return [...sel, ...d.guests.map((g) => ({ id: g.id, name: g.name, guest: true, fk: !!g.keeper }))];
}

/* ===== Statistiek =====
   Per vaste speler: m = gespeelde wedstrijden, k = periodes op doel, w = wisselbeurten,
   min = minuten in het veld (keepen telt niet mee), kf/ff = aandeel keepen/veldtijd per wedstrijd
   (als fractie, zodat wedstrijden met een andere wedstrijdvorm eerlijk meetellen).
   rmin/rf = minuten / aandeel als Ridder (alleen gespeelde wedstrijden).
   Taken: wt = wastas, sb = spelbegeleider, dr = rijbeurten; die tellen voor alle opgeslagen wedstrijden
   (ook geplande), zodat bij vooruit plannen niet steeds dezelfde aan de beurt is. */
function computeStats(excludeMatchId = null) {
  const st = {};
  const empty = () => ({ m: 0, k: 0, w: 0, min: 0, kf: 0, ff: 0, rmin: 0, rf: 0, wt: 0, sb: 0, dr: 0 });
  for (const p of db.players) st[p.id] = empty();
  for (const m of db.matches) {
    if (m.id === excludeMatchId) continue;
    const inc = (id, key) => { if (id && st[id]) st[id][key]++; };
    inc(m.wastas, 'wt');
    if (m.home !== false) inc(m.coach, 'sb');
    else (m.drivers || []).forEach((id) => inc(id, 'dr'));
    if (!m.played) continue;
    const fi = fmtInfo(getFmt(m));
    const regular = new Set();
    for (const r of m.roster) {
      if (r.guest) continue;
      regular.add(r.id);
      const s = (st[r.id] ||= empty());
      s.m++; s.ff += 1; s.min += fi.total;
    }
    m.keepers.forEach((id) => { if (regular.has(id)) { const s = st[id]; s.k++; s.kf += 1 / fi.P; s.ff -= 1 / fi.P; s.min -= fi.periodMin; } });
    m.subs.flat().forEach((id) => { if (regular.has(id)) { const s = st[id]; s.w++; s.ff -= 1 / fi.T; s.min -= fi.blockMin; } });
    if (Array.isArray(m.ridder)) {
      const slots = ridderSlots(fi, m.ridderMin);
      m.ridder.forEach((id, i) => {
        if (!regular.has(id) || !slots[i]) return;
        const len = slots[i].b - slots[i].a;
        st[id].rmin += len; st[id].rf += len / fi.total;
      });
    }
  }
  return st;
}

/* ===== Ridder (laatste man) =====
   Standaard is er één Ridder per kwart/helft; bij Opties kan een ander aantal minuten worden ingesteld
   (ridderMin). Een Ridder-beurt die over een wisselmoment heen loopt, mag alleen naar iemand die in al die
   wisselblokken in het veld staat. */
const ridderMinFor = (fi, opts = db.opts) => (opts.ridderMin > 0 ? Math.min(opts.ridderMin, fi.periodMin) : fi.periodMin);
function ridderSlots(fi, rm) {
  const eps = 1e-6;
  const out = [];
  if (!(+rm > 0) || Math.abs(rm - fi.blockMin) < eps) {
    for (let b = 0; b < fi.T; b++) {
      const i = b % fi.B;
      out.push({ q: Math.floor(b / fi.B), a: i * fi.blockMin, b: (i + 1) * fi.blockMin, blocks: [b] });
    }
    return out;
  }
  rm = Math.max(1, +rm);
  for (let q = 0; q < fi.P; q++) {
    for (let a = 0; a < fi.periodMin - eps; a += rm) {
      const b = Math.min(a + rm, fi.periodMin);
      const i0 = Math.floor(a / fi.blockMin + eps);
      const i1 = Math.min(fi.B - 1, Math.ceil(b / fi.blockMin - eps) - 1);
      const blocks = [];
      for (let i = i0; i <= i1; i++) blocks.push(q * fi.B + i);
      out.push({ q, a, b, blocks });
    }
  }
  return out;
}
const ridderAligned = (sc, fi) => Array.isArray(sc.ridder) && (!(+sc.ridderMin > 0) || Math.abs(sc.ridderMin - fi.blockMin) < 1e-6);
const canRidder = (id, sl, keepers, subs) => keepers[sl.q] !== id && sl.blocks.every((b) => !(subs[b] || []).includes(id));

// Verdeel de Ridder-beurten zo gelijk mogelijk (in minuten) over de veldspelers; bij gelijke stand gaat
// wie historisch het minst Ridder was voor. Nooit twee beurten achter elkaar als het anders kan.
function assignRidder(keepers, subs, rated, fi, rm) {
  const slots = ridderSlots(fi, rm);
  let best = null;
  for (let t = 0; t < 120; t++) {
    const mins = new Map(rated.map((r) => [r.id, 0]));
    const tie = new Map(rated.map((r) => [r.id, (r.rr || 0) + Math.random() * 0.03]));
    const out = [];
    for (const sl of slots) {
      let cand = rated.filter((r) => canRidder(r.id, sl, keepers, subs));
      if (!cand.length) {
        // Niemand staat het hele tijdvak in het veld: kies wie het kortst wissel staat (het schema toont een waarschuwing).
        const off = (r) => sl.blocks.filter((b) => (subs[b] || []).includes(r.id)).length;
        cand = rated.filter((r) => keepers[sl.q] !== r.id).sort((x, y) => off(x) - off(y)).slice(0, 1);
        if (!cand.length) { out.push(''); continue; }
      }
      const prev = out[out.length - 1];
      if (cand.length > 1) cand = cand.filter((r) => r.id !== prev);
      cand.sort((x, y) => mins.get(x.id) - mins.get(y.id) || tie.get(x.id) - tie.get(y.id));
      out.push(cand[0].id);
      mins.set(cand[0].id, mins.get(cand[0].id) + (sl.b - sl.a));
    }
    let cost = 0;
    for (const r of rated) cost += mins.get(r.id) ** 2 + mins.get(r.id) * (r.rr || 0) * 20;
    for (let i = 1; i < out.length; i++) if (out[i] && out[i] === out[i - 1]) cost += 1000;
    if (!best || cost < best.cost) best = { cost, out };
  }
  return best.out;
}

/* ===== Schema-generator =====
   - Vaste keepers aanwezig: alleen zij keepen, eerlijk verdeeld (wie het minst keepte krijgt een extra periode).
     Geen vaste keeper aanwezig: het hele team rouleert; wie per wedstrijd het minst keepte gaat op doel.
   - Elke keeper die niet de hele wedstrijd keept, staat minimaal 1× wissel.
   - Overige wissels: zo verdeeld dat iedereen evenveel speeltijd in het veld krijgt (keepen telt niet als speeltijd);
     bij een restbeurt zit wie historisch de meeste speeltijd per wedstrijd had.
   - De keeper van een periode staat in die periode nooit wissel.
   - Invallers en nieuwe spelers krijgen het teamgemiddelde, zodat ze eerlijk meedoen.
   - Twee keer achter elkaar wissel wordt zoveel mogelijk voorkomen. */
function generateSchedule(roster, stats, format, opts = db.opts) {
  const fi = fmtInfo(format);
  const { P, B, T } = fi;
  const n = roster.length;
  const s = n - fi.field;
  const known = roster.filter((r) => !r.guest && stats[r.id] && stats[r.id].m > 0);
  const avg = (f) => (known.length ? known.reduce((a, r) => a + f(stats[r.id]), 0) / known.length : 0);
  const avgK = avg((x) => x.kf / x.m);
  const avgF = avg((x) => x.ff / x.m);
  const avgR = avg((x) => x.rf / x.m);
  const rated = roster.map((r) => {
    const x = !r.guest && stats[r.id];
    return x && x.m > 0 ? { ...r, kr: x.kf / x.m, fr: x.ff / x.m, rr: x.rf / x.m } : { ...r, kr: avgK, fr: avgF, rr: avgR };
  });
  const pool = rated.filter((r) => r.fk);

  const rm = ridderMinFor(fi, opts);
  const rSlots = opts.ridder ? ridderSlots(fi, rm) : [];
  let best = null;
  for (let attempt = 0; attempt < 600; attempt++) {
    // Keepers per periode
    let keepers;
    if (pool.length) {
      const chosen = sortJitter(pool, 'kr').slice(0, Math.min(P, pool.length));
      const base = Math.floor(P / chosen.length);
      const extra = P % chosen.length;
      const count = new Map(chosen.map((r, i) => [r.id, base + (i < extra ? 1 : 0)]));
      keepers = [];
      for (const r of shuffle(chosen)) for (let i = 0; i < count.get(r.id); i++) keepers.push(r.id);
    } else {
      keepers = shuffle(sortJitter(rated, 'kr').slice(0, P).map((r) => r.id));
    }
    const keptPeriods = (id) => keepers.filter((k) => k === id).length;

    const subs = [];
    let ok = true;
    if (s > 0) {
      const field = new Map(rated.map((r) => [r.id, T - B * keptPeriods(r.id)]));
      const rem = new Map(rated.map((r) => [r.id, 0]));
      const tie = new Map(rated.map((r) => [r.id, r.fr + Math.random() * 0.3]));
      let t = 0;
      // Elke keeper die niet de hele wedstrijd keept staat minimaal 1× wissel.
      for (const k of new Set(keepers)) {
        if (t >= T * s || field.get(k) <= 0) continue;
        field.set(k, field.get(k) - 1);
        rem.set(k, rem.get(k) + 1);
        t++;
      }
      // Overige beurten: steeds naar wie nu de meeste veldblokken heeft.
      for (; t < T * s; t++) {
        let pick = null;
        for (const r of rated) {
          if (field.get(r.id) <= 0) continue;
          if (!pick || field.get(r.id) > field.get(pick.id) || (field.get(r.id) === field.get(pick.id) && tie.get(r.id) > tie.get(pick.id))) pick = r;
        }
        if (!pick) { ok = false; break; }
        field.set(pick.id, field.get(pick.id) - 1);
        rem.set(pick.id, rem.get(pick.id) + 1);
      }
      const availFrom = (id, b) => { let c = 0; for (let bb = b; bb < T; bb++) if (keepers[Math.floor(bb / B)] !== id) c++; return c; };

      for (let b = 0; b < T && ok; b++) {
        const q = Math.floor(b / B);
        const blk = [];
        for (let j = 0; j < s; j++) {
          const cand = rated.filter((r) => rem.get(r.id) > 0 && keepers[q] !== r.id && !blk.includes(r.id));
          if (!cand.length) { ok = false; break; }
          for (const r of cand) {
            r._sc = rem.get(r.id) / Math.max(1, availFrom(r.id, b))
              - (b > 0 && subs[b - 1].includes(r.id) ? 0.7 : 0)
              + Math.random() * 0.35;
          }
          cand.sort((a, c) => c._sc - a._sc);
          blk.push(cand[0].id);
          rem.set(cand[0].id, rem.get(cand[0].id) - 1);
        }
        subs.push(blk);
      }
      if (!ok || [...rem.values()].some((v) => v > 0)) continue;
    } else {
      for (let b = 0; b < T; b++) subs.push([]);
    }

    // Strafpunten: achter elkaar wissel, keeper direct voor/na zijn periode aan de kant
    let pen = 0;
    for (let b = 1; b < T; b++) for (const id of subs[b]) if (subs[b - 1].includes(id)) pen += 1;
    for (let q = 0; q < P; q++) {
      const k = keepers[q];
      if (q > 0 && subs[q * B - 1].includes(k)) pen += 0.3;
      if (q < P - 1 && subs[(q + 1) * B].includes(k)) pen += 0.3;
    }
    // Ridder: per tijdvak moet er iemand zijn die het hele tijdvak in het veld staat, en liefst juist wie
    // (historisch) het minst Ridder was, zodat het over het seizoen eerlijk blijft.
    if (rSlots.length) {
      const used = new Set();
      for (const sl of rSlots) {
        const free = rated.filter((r) => keepers[sl.q] !== r.id && !used.has(r.id));
        const ok = free.filter((r) => canRidder(r.id, sl, keepers, subs));
        if (!ok.length) { pen += 50; continue; }
        const best = (list) => list.reduce((a, r) => (r.rr < a.rr ? r : a));
        const pick = best(ok);
        pen += (pick.rr - best(free).rr) * 8;
        used.add(pick.id);
        if (used.size >= rated.length - 1) used.clear();
      }
    }
    if (!best || pen < best.pen) best = { pen, keepers, subs };
    if (best.pen === 0 && attempt > 40) break;
  }
  return best && {
    format: { ...format },
    roster: roster.map((r) => ({ id: r.id, name: r.name, guest: !!r.guest })),
    keepers: best.keepers, subs: best.subs,
    ridder: opts.ridder ? assignRidder(best.keepers, best.subs, rated, fi, rm) : null,
    ridderMin: rm
  };
}

/* ===== Controle van (handmatig aangepast) schema ===== */
function validate(sc) {
  const fi = fmtInfo(getFmt(sc));
  const ids = new Set(sc.roster.map((r) => r.id));
  const nm = (id) => sc.roster.find((r) => r.id === id)?.name ?? '?';
  const res = { k: [], s: [], list: [] };
  sc.keepers.forEach((id, q) => {
    if (!id || !ids.has(id)) { res.k[q] = 1; res.list.push(`${fi.periodName} ${q + 1}: geen keeper gekozen`); }
  });
  sc.subs.forEach((blk, b) => {
    const q = Math.floor(b / fi.B);
    const when = `${fi.periodName} ${q + 1} (${fi.blockLabel(b % fi.B)})`;
    res.s[b] = [];
    blk.forEach((id, j) => {
      if (!id || !ids.has(id)) { res.s[b][j] = 1; res.list.push(`${when}: wissel ontbreekt`); }
      else if (id === sc.keepers[q]) { res.s[b][j] = 1; res.list.push(`${when}: ${nm(id)} is keeper én wissel`); }
      else if (blk.indexOf(id) !== j) { res.s[b][j] = 1; res.list.push(`${when}: ${nm(id)} staat dubbel als wissel`); }
    });
  });
  res.r = [];
  if (Array.isArray(sc.ridder)) {
    const slots = ridderSlots(fi, sc.ridderMin);
    sc.ridder.forEach((id, i) => {
      const sl = slots[i];
      if (!sl) return;
      const when = `${fi.periodName} ${sl.q + 1} (${fmtMin(sl.a)}-${fmtMin(sl.b)} min)`;
      if (!id || !ids.has(id)) { res.r[i] = 1; res.list.push(`${when}: geen Ridder gekozen`); }
      else if (id === sc.keepers[sl.q]) { res.r[i] = 1; res.list.push(`${when}: ${nm(id)} is keeper én Ridder`); }
      else if (!canRidder(id, sl, sc.keepers, sc.subs)) { res.r[i] = 1; res.list.push(`${when}: ${nm(id)} staat wissel maar is Ridder`); }
    });
  }
  return res;
}

/* ===== Weergave schema ===== */
function scheduleHTML(sc, editable) {
  const fi = fmtInfo(getFmt(sc));
  const { roster, keepers, subs } = sc;
  const s = roster.length - fi.field;
  const nm = (id) => roster.find((r) => r.id === id)?.name ?? '—';
  const issues = validate(sc);
  const opts = (sel) => '<option value="">—</option>' + roster.map((r) =>
    `<option value="${esc(r.id)}"${r.id === sel ? ' selected' : ''}>${esc(r.name)}${r.guest ? ' (inv.)' : ''}</option>`).join('');

  const hasR = Array.isArray(sc.ridder);
  const slots = hasR ? ridderSlots(fi, sc.ridderMin) : [];
  const aligned = ridderAligned(sc, fi);
  const ridderRow = (i, label, pname) => {
    const bad = issues.r[i];
    return `<div class="row rid"><span class="lbl">${label}</span>` +
      (editable
        ? `<select data-r="${i}" class="${bad ? 'bad' : ''}" aria-label="Ridder ${pname}">${opts(sc.ridder[i])}</select>`
        : `<b class="${bad ? 'badtxt' : ''}">${esc(nm(sc.ridder[i]))}</b>`) + '</div>';
  };
  const perPeriod = hasR && !aligned && slots.length === fi.P;
  const ridderText = !hasR ? '' : aligned ? ' · Ridder wisselt mee met de wissels' : perPeriod ? ` · Ridder per ${fi.periodName.toLowerCase()}` : ` · Ridder wisselt elke ${fmtMin(sc.ridderMin)} min`;
  let h = `<p class="muted" style="margin-top:-6px">${fi.field} tegen ${fi.field} · ${fi.P}× ${fi.periodMin} min · wissel elke ${fmtMin(fi.blockMin)} min${ridderText}</p>`;
  h += '<div class="quarters">';
  for (let q = 0; q < fi.P; q++) {
    const pname = fi.P === 1 ? 'Wedstrijd' : `${fi.periodName} ${q + 1}`;
    h += `<section class="quarter"><h3>${pname}</h3>`;
    h += `<div class="row keeper"><span class="lbl">🧤 Keeper</span>` +
      (editable
        ? `<select data-k="${q}" class="${issues.k[q] ? 'bad' : ''}" aria-label="Keeper ${pname}">${opts(keepers[q])}</select>`
        : `<b class="${issues.k[q] ? 'badtxt' : ''}">${esc(nm(keepers[q]))}</b>`) + '</div>';
    if (perPeriod) h += ridderRow(q, '🛡️ Ridder', pname).replace('class="row rid"', 'class="row rid top"');
    for (let i = 0; i < fi.B; i++) {
      const b = q * fi.B + i;
      h += `<div class="block"><div class="blabel">${fi.blockLabel(i)}</div>`;
      if (s === 0) h += '<div class="veld">Geen wissels</div>';
      for (let j = 0; j < s; j++) {
        const id = subs[b][j];
        const bad = issues.s[b] && issues.s[b][j];
        h += `<div class="row"><span class="lbl">🔁 Wissel${s > 1 ? ' ' + (j + 1) : ''}</span>` +
          (editable
            ? `<select data-b="${b}" data-j="${j}" class="${bad ? 'bad' : ''}" aria-label="Wissel ${pname} ${fi.blockLabel(i)}">${opts(id)}</select>`
            : `<b class="${bad ? 'badtxt' : ''}">${esc(nm(id))}</b>`) + '</div>';
      }
      if (aligned) h += ridderRow(b, '🛡️ Ridder', `${pname} ${fi.blockLabel(i)}`);
      const veld = roster.filter((r) => r.id !== keepers[q] && !subs[b].includes(r.id)).map((r) => esc(r.name));
      h += `<div class="veld">⚽ ${veld.join(', ')}</div></div>`;
    }
    if (hasR && !aligned && !perPeriod) {
      h += '<div class="block ridder"><div class="blabel">🛡️ Ridder (laatste man)</div>';
      slots.forEach((sl, i) => { if (sl.q === q) h += ridderRow(i, `${fmtMin(sl.a)}-${fmtMin(sl.b)} min`, `${pname} ${fmtMin(sl.a)}-${fmtMin(sl.b)} min`); });
      h += '</div>';
    }
    h += '</section>';
  }
  h += '</div>';
  if (issues.list.length) h += `<div class="warn">⚠️ ${[...new Set(issues.list)].map(esc).join('<br>⚠️ ')}</div>`;

  if (!editable) return h; // gedeeld schema: zonder tabel met speeltijden
  // Overzicht per speler voor deze wedstrijd
  h += '<div class="tablewrap" style="margin-top:14px"><table class="tbl"><thead><tr><th>Speler</th><th>Keeper</th><th class="num">Wissel</th><th class="num">Speeltijd</th>' + (hasR ? '<th class="num">Ridder</th>' : '') + '</tr></thead><tbody>';
  for (const r of roster) {
    const kq = keepers.map((id, q) => (id === r.id ? fi.periodShort + (q + 1) : null)).filter(Boolean);
    const w = subs.flat().filter((id) => id === r.id).length;
    const minutes = fi.total - kq.length * fi.periodMin - w * fi.blockMin;
    const kText = fi.P > 1 && kq.length === fi.P ? 'hele wedstrijd' : kq.join(', ');
    h += `<tr class="${r.guest ? 'guest' : ''}"><td>${esc(r.name)}</td><td>${kText || '—'}</td><td class="num">${w}×</td><td class="num">${fmtMin(minutes)} min</td>${hasR ? `<td class="num">${fmtMin(sc.ridder.reduce((a, id, i) => a + (id === r.id && slots[i] ? slots[i].b - slots[i].a : 0), 0))} min</td>` : ''}</tr>`;
  }
  h += '</tbody></table></div><p class="muted" style="margin-top:6px">Speeltijd = minuten in het veld, keepen telt niet mee.</p>';
  return h;
}

/* ===== Compacte printweergave (één A4) =====
   Per periode één tabel: tijdvak, wissels en Ridder (bij oudere schema's met een eigen Ridder-interval volgen
   de tijdvakken ook de Ridder-wissels). Alleen zichtbaar bij afdrukken. */
function printHTML(m) {
  const fi = fmtInfo(getFmt(m));
  const eps = 1e-6;
  const nm = (id) => { const r = m.roster.find((x) => x.id === id); return r ? esc(r.name) : '—'; };
  const hasR = Array.isArray(m.ridder);
  const slots = hasR ? ridderSlots(fi, m.ridderMin) : [];
  const perPeriod = hasR && slots.length === fi.P && !ridderAligned(m, fi);
  const s = m.roster.length - fi.field;
  let same = false;

  const duties = [m.home === false ? 'Uit' : 'Thuis'];
  if (m.wastas) duties.push(`Wastas: <b>${nm(m.wastas)}</b>`);
  if (m.home !== false && m.coach) duties.push(`Spelbegeleider: <b>${nm(m.coach)}</b>`);
  if (m.home === false && (m.drivers || []).filter(Boolean).length) duties.push(`Rijden: <b>${m.drivers.filter(Boolean).map(nm).join(', ')}</b>`);

  let h = `<div class="pr-head"><div><b class="pr-title">Wisselschema ${esc(fmtDate(m.date))}${m.opponent ? ' – ' + esc(m.opponent) : ''}</b>
    <div>${fi.field} tegen ${fi.field} · ${fi.P}× ${fi.periodMin} min · wissel elke ${fmtMin(fi.blockMin)} min</div>
    ${timesLine(m, false) ? `<div>${timesLine(m, false)}</div>` : ''}
    <div>${duties.join(' · ')}</div></div><div class="pr-club">S.V. Den Hoorn</div></div><div class="pr-periods pr-p${fi.P}">`;

  for (let q = 0; q < fi.P; q++) {
    const cuts = new Set([0, fi.periodMin]);
    for (let i = 1; i < fi.B; i++) cuts.add(Math.round(i * fi.blockMin * 1000) / 1000);
    slots.forEach((sl) => { if (sl.q === q) { cuts.add(Math.round(sl.a * 1000) / 1000); cuts.add(Math.round(sl.b * 1000) / 1000); } });
    const pts = [...cuts].sort((a, b) => a - b);
    const pname = fi.P === 1 ? 'Wedstrijd' : `${fi.periodName} ${q + 1}`;
    const col = hasR && !perPeriod;
    h += `<table class="pr-tbl"><thead><tr><th colspan="${col ? 3 : 2}">${pname} <span class="pr-keeper">🧤 ${nm(m.keepers[q])}${perPeriod ? ` · 🛡️ ${nm(m.ridder[q])}` : ''}</span></th></tr>
      <tr><th class="pr-t">Min</th><th>Wissel${s > 1 ? 's' : ''}</th>${col ? '<th>🛡️ Ridder</th>' : ''}</tr></thead><tbody>`;
    let prevB = -1;
    for (let i = 0; i < pts.length - 1; i++) {
      if (pts[i + 1] - pts[i] < eps) continue;
      const a = pts[i], e = pts[i + 1];
      const b = q * fi.B + Math.min(fi.B - 1, Math.floor(a / fi.blockMin + eps));
      const sl = slots.findIndex((x) => x.q === q && x.a <= a + eps && a < x.b - eps);
      const subs = s === 0 ? '—' : (m.subs[b] || []).map(nm).join(', ');
      h += `<tr class="${b !== prevB && i > 0 ? 'pr-new' : ''}"><td class="pr-t">${fmtMin(a)}-${fmtMin(e)}</td><td>${b === prevB ? (same = true, '<span class="pr-same">〃</span>') : subs}</td>${col ? `<td>${sl >= 0 ? nm(m.ridder[sl]) : '—'}</td>` : ''}</tr>`;
      prevB = b;
    }
    h += '</tbody></table>';
  }
  h += '</div>';
  if (same) h += '<p class="pr-note">〃 = zelfde wissels als erboven.</p>';
  return `<div class="print-only">${h}</div>`;
}

/* ===== Delen via unieke URL (schema zit in de link zelf) ===== */
function b64urlEncode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}
function encodeMatch(m) {
  const idx = (id) => m.roster.findIndex((r) => r.id === id);
  const f = getFmt(m);
  const payload = {
    v: 1, i: m.id, d: m.date, o: m.opponent, p: m.played ? 1 : 0,
    f: [f.field, f.periods, f.periodMin, f.blocks],
    n: m.roster.map((r) => r.name),
    g: m.roster.map((r, i) => (r.guest ? i : -1)).filter((i) => i >= 0),
    k: m.keepers.map(idx),
    s: m.subs.map((blk) => blk.map(idx)),
    h: m.home === false ? 0 : 1,
    w: idx(m.wastas), c: idx(m.coach), dv: (m.drivers || []).map(idx), cars: m.cars,
    t: m.kickoff || '', a: m.meet || '', ad: m.home === false ? m.address || '' : ''
  };
  if (Array.isArray(m.ridder)) { payload.r = m.ridder.map(idx); payload.rm = m.ridderMin; }
  return b64urlEncode(JSON.stringify(payload));
}
function decodeShared(code) {
  const p = JSON.parse(b64urlDecode(code));
  if (p.v !== 1 || !Array.isArray(p.n) || !Array.isArray(p.k) || !Array.isArray(p.s)) throw new Error('Onbekend formaat');
  const format = Array.isArray(p.f) ? cleanFormat({ field: p.f[0], periods: p.f[1], periodMin: p.f[2], blocks: p.f[3] }) : { ...LEGACY_FORMAT };
  const fi = fmtInfo(format);
  if (p.k.length !== fi.P || p.s.length !== fi.T) throw new Error('Schema klopt niet');
  const roster = p.n.map((name, i) => ({ id: 'x' + i, name: String(name), guest: (p.g || []).includes(i) }));
  const id = (i) => (roster[i] ? roster[i].id : '');
  const ridderMin = +p.rm > 0 && +p.rm <= 60 ? +p.rm : fi.blockMin;
  const ridder = Array.isArray(p.r) && p.r.length === ridderSlots(fi, ridderMin).length ? p.r.map(id) : null;
  return {
    id: String(p.i || uid()), date: p.d || '', opponent: p.o || '', played: !!p.p, format,
    roster, keepers: p.k.map(id), subs: p.s.map((blk) => blk.map(id)),
    ridder, ridderMin,
    home: p.h !== 0, wastas: id(p.w), coach: id(p.c),
    drivers: (Array.isArray(p.dv) ? p.dv : []).map(id).filter(Boolean), cars: +p.cars || undefined,
    kickoff: isTime(p.t) ? p.t : '', meet: isTime(p.a) ? p.a : '', address: String(p.ad || '').slice(0, 200)
  };
}
const shareUrl = (m) => location.origin + location.pathname + '#s=' + encodeMatch(m);
const matchTitle = (m) => `Wisselschema ${fmtDate(m.date)}${m.opponent ? ' – ' + m.opponent : ''}`;

async function shareMatch(m) {
  const url = shareUrl(m);
  const title = matchTitle(m);
  if (navigator.share) {
    try { await navigator.share({ title, text: title, url }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); toast('Link gekopieerd – plak hem in de app-groep'); }
  catch { window.prompt('Kopieer deze link:', url); }
}

// Gedeeld schema opslaan in de eigen historie; namen koppelen aan eigen spelerslijst.
function importShared(sm) {
  const unknown = [];
  const map = {};
  const roster = sm.roster.map((r) => {
    if (!r.guest) {
      const p = db.players.find((pl) => norm(pl.name) === norm(r.name));
      if (p) { map[r.id] = p.id; return { id: p.id, name: p.name, guest: false }; }
      unknown.push(r.name);
    }
    const gid = 'g' + uid();
    map[r.id] = gid;
    return { id: gid, name: r.name, guest: true };
  });
  const m = {
    id: sm.id, date: sm.date, opponent: sm.opponent, played: sm.played, format: { ...sm.format }, roster,
    keepers: sm.keepers.map((id) => map[id] || ''),
    subs: sm.subs.map((blk) => blk.map((id) => map[id] || '')),
    ridder: sm.ridder ? sm.ridder.map((id) => map[id] || '') : null, ridderMin: sm.ridderMin,
    home: sm.home, wastas: map[sm.wastas] || '', coach: map[sm.coach] || '',
    drivers: sm.drivers.map((id) => map[id] || '').filter(Boolean), cars: sm.cars,
    kickoff: sm.kickoff, meet: sm.meet, address: sm.address,
    updatedAt: Date.now()
  };
  const existing = db.matches.findIndex((x) => x.id === m.id);
  if (existing >= 0) db.matches[existing] = { ...m, played: db.matches[existing].played || m.played };
  else db.matches.push(m);
  save();
  return { unknown, updated: existing >= 0 };
}

/* ===== Taken: wastas, spelbegeleider, rijbeurten ===== */
// Taken gaan alleen naar vaste spelers (geen invallers) die bij deze wedstrijd zijn.
const dutyRoster = () => draftRoster().filter((r) => !r.guest);
function cleanDuties(d) {
  fixDraft(d);
  const ids = new Set(dutyRoster().map((r) => r.id));
  if (!ids.has(d.wastas)) d.wastas = '';
  if (!ids.has(d.coach)) d.coach = '';
  d.drivers = d.drivers.map((id) => (ids.has(id) ? id : ''));
}
// Wie een taak het minst vaak had komt eerst; bij gelijke stand willekeurig.
const leastFirst = (list, stats, key) => sortJitter(list.map((r) => ({ ...r, cnt: stats[r.id]?.[key] || 0 })), 'cnt', 0.5);

// Vul spelbegeleider (thuis) en chauffeurs (uit) aan; met overwrite opnieuw kiezen.
function suggestDuties(d, stats, overwrite) {
  cleanDuties(d);
  const o = db.opts;
  const reg = dutyRoster();
  if (o.coach && d.home && (overwrite || !d.coach)) {
    d.coach = leastFirst(reg.filter((r) => r.c), stats, 'sb')[0]?.id || '';
  }
  if (o.drive && !d.home) {
    if (overwrite) d.drivers = d.drivers.map(() => '');
    const picks = leastFirst(reg.filter((r) => r.dv && !d.drivers.includes(r.id)), stats, 'dr').map((r) => r.id);
    d.drivers = d.drivers.map((id) => id || picks.shift() || '');
  }
}

function dutiesCard(d, stats) {
  const o = db.opts;
  const reg = dutyRoster();
  const show = { wastas: o.wastas, coach: o.coach && d.home, drive: o.drive && !d.home };
  if (!show.wastas && !show.coach && !show.drive) return '';
  const cnt = (id, key) => stats[id]?.[key] || 0;
  const options = (cur, key, flag, exclude = []) => {
    const list = reg.filter((r) => !exclude.includes(r.id) || r.id === cur);
    const opt = (r) => `<option value="${esc(r.id)}"${r.id === cur ? ' selected' : ''}>${esc(r.name)} (${cnt(r.id, key)}×)</option>`;
    let h = '<option value="">—</option>';
    if (!flag) return h + list.map(opt).join('');
    const yes = list.filter((r) => r[flag]), no = list.filter((r) => !r[flag]);
    if (yes.length) h += `<optgroup label="${flag === 'c' ? 'Kan spelbegeleider zijn' : 'Kan rijden'}">${yes.map(opt).join('')}</optgroup>`;
    if (no.length) h += `<optgroup label="Overig">${no.map(opt).join('')}</optgroup>`;
    return h;
  };
  let h = `<div class="card"><h2>Taken<span class="hint">${d.home ? '🏠 thuiswedstrijd' : '🚌 uitwedstrijd'} · tussen haakjes: aantal keer</span></h2>`;
  if (!reg.length) return h + '<p class="muted">Selecteer eerst spelers.</p></div>';
  h += '<div class="grid2">';
  if (show.wastas) {
    const min = Math.min(...reg.map((r) => cnt(r.id, 'wt')));
    const least = reg.filter((r) => cnt(r.id, 'wt') === min).map((r) => esc(r.name));
    h += `<label class="field">🧺 Wastas<select id="dWastas">${options(d.wastas, 'wt')}</select>
      <span class="muted small">Minst vaak (${min}×): ${least.join(', ')}</span></label>`;
  }
  if (show.coach) {
    h += `<label class="field">${WHISTLE} Spelbegeleider<select id="dCoach">${options(d.coach, 'sb', 'c')}</select>
      ${reg.some((r) => r.c) ? '' : '<span class="muted small">Niemand aangevinkt bij Team (' + WHISTLE + ')</span>'}</label>`;
  }
  h += '</div>';
  if (show.drive) {
    const able = reg.filter((r) => r.dv).length;
    h += `<div class="grid2" style="margin-top:8px"><label class="field">🚗 Aantal auto's<input type="number" id="dCars" min="1" max="8" inputmode="numeric" value="${d.cars}"></label></div><div class="grid2">`;
    d.drivers.forEach((id, i) => {
      h += `<label class="field">Auto ${i + 1}<select data-drv="${i}">${options(id, 'dr', 'dv', d.drivers)}</select></label>`;
    });
    h += '</div>';
    if (able < d.cars) h += `<p class="muted small">⚠️ Maar ${able} speler${able === 1 ? '' : 's'} bij deze wedstrijd ${able === 1 ? 'heeft' : 'hebben'} een rijder (🚗 bij Team).</p>`;
  }
  if (show.coach || show.drive) h += `<div class="actions"><button class="btn ghost small" data-act="suggestDuties">✨ Stel ${show.coach ? 'spelbegeleider' : 'chauffeurs'} voor</button></div>`;
  return h + '</div>';
}

// Korte samenvatting van thuis/uit en taken (historie, gedeeld schema).
function dutiesSummary(m) {
  const nm = (id) => m.roster.find((r) => r.id === id)?.name;
  const parts = [m.home === false ? '🚌 Uit' : '🏠 Thuis'];
  if (nm(m.wastas)) parts.push(`🧺 ${esc(nm(m.wastas))}`);
  if (m.home !== false && nm(m.coach)) parts.push(`${WHISTLE} ${esc(nm(m.coach))}`);
  if (m.home === false) { const dr = (m.drivers || []).map(nm).filter(Boolean); if (dr.length) parts.push(`🚗 ${dr.map(esc).join(', ')}`); }
  return parts.join(' · ');
}

/* ===== Navigatie ===== */
let view = 'match';
let shared = null;      // gedeeld schema uit de URL
let sharedError = null;

function readHash() {
  shared = null; sharedError = null;
  const m = location.hash.match(/^#s=([A-Za-z0-9_-]+)/);
  if (m) {
    try { shared = decodeShared(m[1]); }
    catch { sharedError = 'Deze link bevat geen geldig schema.'; }
  }
}
function clearHash() {
  history.replaceState(null, '', location.pathname + location.search);
  shared = null; sharedError = null;
}

function render() {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', !shared && !sharedError && b.dataset.view === view));
  const app = $('#app');
  if (shared || sharedError) app.innerHTML = renderShared();
  else app.innerHTML = { match: renderMatch, players: renderPlayers, history: renderHistory, stats: renderStats, options: renderOptions }[view]();
}

/* ===== Scherm: Wedstrijd ===== */
function renderMatch() {
  const d = draft();
  const f = db.format;
  const roster = draftRoster();
  const n = roster.length;
  const [minP, maxP] = playerRange(f);
  const okCount = n >= minP && n <= maxP;
  const players = activePlayers();
  const fkPresent = roster.filter((r) => r.fk).map((r) => r.name);
  cleanDuties(d);
  let h = '';

  if (d.id) {
    h += `<div class="banner"><span>✏️ Je bewerkt een opgeslagen wedstrijd.</span><button class="btn small ghost" data-act="newDraft">Nieuwe wedstrijd</button></div>`;
  }

  h += `<div class="card"><h2>Wedstrijd<span class="hint">${f.field} tegen ${f.field} · ${f.periods}× ${f.periodMin} min</span></h2><div class="grid2">
    <label class="field">Datum<input type="date" id="fDate" value="${esc(d.date)}"></label>
    <label class="field">Tegenstander<input type="text" id="fOpp" value="${esc(d.opponent)}" placeholder="bijv. Wilhelmus JO8-2" autocomplete="off"></label>
  </div>
  <div class="seg" style="margin:0 0 10px">
    <button class="btn small ${d.home ? '' : 'ghost'}" data-act="setHome" data-id="1">🏠 Thuis</button>
    <button class="btn small ${d.home ? 'ghost' : ''}" data-act="setHome" data-id="0">🚌 Uit</button>
  </div>
  <div class="grid2">
    <label class="field">⚽ Speeltijd (aftrap)<input type="time" id="fKick" value="${esc(d.kickoff)}"></label>
    <label class="field">⏰ Aanvangstijd (aanwezig)<input type="time" id="fMeet" value="${esc(d.meet)}">
      <span class="muted small">${d.meetAuto
        ? `Standaard ${d.home ? db.opts.meetHome : db.opts.meetAway} min voor de speeltijd (${d.home ? 'thuis' : 'uit'})`
        : `Zelf ingesteld · <a href="#" data-act="meetDefault">standaard gebruiken</a>`}</span></label>
  </div>
  ${d.home ? '' : `<label class="field">📍 Adres<input type="text" id="fAddr" value="${esc(d.address)}" placeholder="Sportpark, straat, plaats" autocomplete="street-address"></label>
  <p id="mapsWrap" style="margin:-4px 0 0"${d.address ? '' : ' hidden'}><a id="mapsLink" class="btn small ghost" href="${esc(mapsUrl(d.address))}" target="_blank" rel="noopener">🗺️ Open in Google Maps</a></p>`}
  </div>`;

  h += `<div class="card"><h2>Wie spelen er mee?<span class="hint">tik om te selecteren</span></h2>`;
  if (!players.length) h += '<p class="muted">Nog geen spelers. Voeg ze toe bij <b>Team</b>.</p>';
  h += '<div class="chips">';
  for (const p of players) {
    const on = d.selected.includes(p.id);
    h += `<label class="chip ${on ? 'on' : ''}"><input type="checkbox" data-sel="${esc(p.id)}" ${on ? 'checked' : ''}>${esc(p.name)}${p.keeper ? ' 🧤' : ''}</label>`;
  }
  h += '</div>';
  h += `<h2 style="margin-top:18px">Invallers<span class="hint">spelen volledig mee in dit schema</span></h2>`;
  h += '<div class="chips">';
  for (const g of d.guests) {
    h += `<span class="chip guest">${esc(g.name)}<button class="x gk ${g.keeper ? 'on' : ''}" data-act="toggleGuestKeeper" data-id="${esc(g.id)}" title="Vaste keeper" aria-pressed="${!!g.keeper}">🧤</button><button class="x" data-act="rmGuest" data-id="${esc(g.id)}" aria-label="Verwijder ${esc(g.name)}">×</button></span>`;
  }
  if (!d.guests.length) h += '<span class="muted">Geen invallers</span>';
  h += '</div>';
  h += `<form class="addrow" data-form="guest"><input type="text" id="guestName" placeholder="Naam invaller" autocomplete="off" maxlength="30"><button class="btn ghost" type="submit">+ Toevoegen</button></form>`;
  h += `<div class="count ${okCount ? 'good' : 'bad'}">${n} speler${n === 1 ? '' : 's'} · ${okCount ? `${n - f.field} wissel${n - f.field === 1 ? '' : 's'} per blok` : `kies ${minP} t/m ${maxP} spelers`}</div>`;
  h += `<p class="muted" style="margin:6px 0 0">🧤 ${fkPresent.length ? `Vaste keeper${fkPresent.length > 1 ? 's' : ''}: ${fkPresent.map(esc).join(', ')}` : 'Geen vaste keeper aanwezig: het team rouleert op doel'}</p>`;
  h += `<div class="actions"><button class="btn" data-act="gen" ${okCount ? '' : 'disabled'}>${d.schedule ? '🔄 Opnieuw genereren' : '✨ Genereer schema'}</button></div>`;
  h += '</div>';

  h += dutiesCard(d, computeStats(d.id));

  if (d.schedule) {
    h += `<div class="card"><h2>Schema<span class="hint">pas aan door een naam te kiezen</span></h2>${scheduleHTML(d.schedule, true)}
      <label class="toggle" style="margin-top:14px"><input type="checkbox" id="fPlayed" ${d.played ? 'checked' : ''}> Gespeeld (telt mee in statistiek)</label>
      <div class="actions">
        <button class="btn" data-act="saveDraft">💾 Opslaan</button>
        <button class="btn ghost" data-act="shareDraft">🔗 Delen</button>
        <button class="btn ghost" data-act="print">🖨️ Print</button>
      </div></div>`;
    h += printHTML({ ...draftToMatch(), drivers: d.drivers });
  }
  return h;
}

/* ===== Scherm: Team (wedstrijdvorm + spelers) ===== */
function formatCard() {
  const f = db.format;
  const fi = fmtInfo(f);
  const [minP, maxP] = playerRange(f);
  const preset = Object.values(PRESETS).find((p) => sameFormat(f, p));
  const sel = (id, vals, cur, label = (v) => v) => `<select id="${id}">${vals.map((v) => `<option value="${v}"${v === cur ? ' selected' : ''}>${label(v)}</option>`).join('')}</select>`;
  return `<div class="card"><h2>Wedstrijdvorm<span class="hint">${preset ? esc(preset.label) : 'aangepast'}</span></h2>
    <div class="seg">${Object.entries(PRESETS).map(([k, p]) => `<button class="btn small ${preset === p ? '' : 'ghost'}" data-act="preset" data-id="${k}">${p.field} tegen ${p.field}</button>`).join('')}</div>
    <div class="grid2" style="margin-top:12px">
      <label class="field">Spelers in het veld (incl. keeper)${sel('fmtField', [6, 8, 11], f.field)}</label>
      <label class="field">Periodes${sel('fmtPeriods', [1, 2, 3, 4], f.periods, (v) => ({ 1: '1 (geen rust)', 2: '2 helften', 3: '3 periodes', 4: '4 kwarten' })[v])}</label>
      <label class="field">Minuten per periode<input type="number" id="fmtMin" min="5" max="60" step="1" inputmode="numeric" value="${f.periodMin}"></label>
      <label class="field">Wisselblokken per periode${sel('fmtBlocks', [1, 2, 3, 4, 5, 6], f.blocks, (v) => (v === 1 ? '1 (alleen wisselen in de rust)' : `${v} blokken van ${fmtMin(f.periodMin / v)} min`))}</label>
    </div>
    <p class="muted" style="margin:0">Totaal ${fi.total} min · ${minP} t/m ${maxP} spelers · keeper wisselt per ${fi.P === 1 ? 'wedstrijd' : fi.periodName.toLowerCase()}.</p></div>`;
}

function optsCard() {
  const o = db.opts;
  const tg = (id, on, label) => `<label class="toggle"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}> ${label}</label>`;
  return `<div class="card"><h2>Taken en Ridder</h2>
    <div class="optlist">
      ${tg('optWastas', o.wastas, '🧺 Wastas – 1 kind per wedstrijd, zelf aanwijzen')}
      ${tg('optCoach', o.coach, '' + WHISTLE + ' Spelbegeleider – bij thuiswedstrijden')}
      ${tg('optDrive', o.drive, '🚗 Rijbeurten – bij uitwedstrijden')}
      ${o.drive ? `<label class="field inline">Standaard aantal auto's<input type="number" id="optCars" min="1" max="8" inputmode="numeric" value="${o.cars}"></label>` : ''}
      ${tg('optRidder', o.ridder, '🛡️ Ridder (laatste man) – rouleert tussen de veldspelers')}
      ${o.ridder ? `<label class="field inline">Ridder wisselt elke<input type="number" id="optRidderMin" min="1" max="60" inputmode="numeric" placeholder="${db.format.periodMin}" value="${o.ridderMin || ''}"> min</label>
      <p class="muted small" style="margin:-4px 0 0 28px">Leeg = één Ridder per ${fmtInfo(db.format).periodName.toLowerCase()} (nu ${db.format.periodMin} min).</p>` : ''}
    </div>
    <p class="muted" style="margin:8px 0 0">Spelbegeleider en chauffeurs worden voorgesteld op basis van wie het minst vaak was; je kunt ze altijd zelf wijzigen.</p></div>`;
}

function renderPlayers() {
  const st = computeStats();
  const o = db.opts;
  let h = '';
  h += `<div class="card"><h2>Spelerslijst<span class="hint">${activePlayers().length} spelers</span></h2>
    <p class="muted" style="margin-top:-6px">Tik op 🧤 om iemand <b>vaste keeper</b> te maken. Zijn er vaste keepers bij een wedstrijd, dan keepen alleen zij (bij meerdere eerlijk verdeeld).${o.coach ? ' ' + WHISTLE + ' = ouder kan <b>spelbegeleider</b> zijn.' : ''}${o.drive ? ' 🚗 = ouder kan <b>rijden</b>.' : ''}</p><ul class="plist">`;
  for (const p of activePlayers()) {
    h += `<li><input type="text" value="${esc(p.name)}" data-rename="${esc(p.id)}" maxlength="30" aria-label="Naam">
      <span class="muted" title="Gespeelde wedstrijden">${st[p.id]?.m || 0}×</span>
      <button class="btn icon gk ${p.keeper ? 'on' : ''}" data-act="toggleKeeper" data-id="${esc(p.id)}" title="Vaste keeper" aria-pressed="${!!p.keeper}">🧤</button>
      ${o.coach ? `<button class="btn icon tg ${p.coach ? 'on' : ''}" data-act="toggleCoach" data-id="${esc(p.id)}" title="Kan spelbegeleider zijn" aria-pressed="${!!p.coach}">${WHISTLE}</button>` : ''}
      ${o.drive ? `<button class="btn icon tg ${p.driver ? 'on' : ''}" data-act="toggleDriver" data-id="${esc(p.id)}" title="Kan rijden" aria-pressed="${!!p.driver}">🚗</button>` : ''}
      <button class="btn icon danger" data-act="rmPlayer" data-id="${esc(p.id)}" aria-label="Verwijder ${esc(p.name)}">🗑️</button></li>`;
  }
  h += `</ul><form class="addrow" data-form="player"><input type="text" id="newPlayer" placeholder="Nieuwe speler" autocomplete="off" maxlength="30"><button class="btn" type="submit">+ Toevoegen</button></form></div>`;

  const arch = db.players.filter((p) => p.archived);
  if (arch.length) {
    h += `<div class="card"><h2>Oud-spelers<span class="hint">blijven in de historie staan</span></h2><ul class="plist">`;
    for (const p of arch) h += `<li><span style="flex:1">${esc(p.name)}</span><button class="btn small ghost" data-act="restorePlayer" data-id="${esc(p.id)}">Terugzetten</button></li>`;
    h += '</ul></div>';
  }

  h += `<div class="card"><h2>Gegevens</h2>
    <p class="muted">Alles wordt alleen op dit apparaat bewaard. Maak af en toe een back-up, of zet hem over naar een ander apparaat.</p>
    <div class="actions"><button class="btn ghost" data-act="export">⬇️ Back-up maken</button>
    <label class="btn ghost" style="cursor:pointer">⬆️ Back-up terugzetten<input type="file" id="importFile" accept="application/json,.json" hidden></label></div></div>`;
  return h;
}

/* ===== Scherm: Opties (wedstrijdvorm + taken en Ridder) ===== */
function timesCard() {
  const o = db.opts;
  return `<div class="card"><h2>Aanvangstijd<span class="hint">standaard, per wedstrijd aan te passen</span></h2>
    <div class="grid2">
      <label class="field">🏠 Thuis: minuten voor de speeltijd<input type="number" id="optMeetHome" min="0" max="180" step="5" inputmode="numeric" value="${o.meetHome}"></label>
      <label class="field">🚌 Uit: minuten voor de speeltijd<input type="number" id="optMeetAway" min="0" max="180" step="5" inputmode="numeric" value="${o.meetAway}"></label>
    </div></div>`;
}

function renderOptions() {
  return formatCard() + timesCard() + optsCard();
}

/* ===== Scherm: Historie ===== */
function renderHistory() {
  const list = [...db.matches].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.updatedAt || 0) - (a.updatedAt || 0));
  if (!list.length) return '<div class="card empty">Nog geen opgeslagen wedstrijden.<br>Maak een schema bij <b>Wedstrijd</b> en sla het op.</div>';
  let h = '';
  for (const m of list) {
    const fi = fmtInfo(getFmt(m));
    const nm = (id) => m.roster.find((r) => r.id === id)?.name ?? '?';
    h += `<div class="card match">
      <div class="head"><b>${esc(fmtDate(m.date))}${m.opponent ? ' – ' + esc(m.opponent) : ''}</b>
        <span class="badge ${m.played ? 'played' : ''}">${m.played ? 'Gespeeld' : 'Gepland'}</span></div>
      <div class="meta">${dutiesSummary(m)}</div>
      ${timesLine(m) ? `<div class="meta">${timesLine(m)}</div>` : ''}
      <div class="meta">🧤 ${m.keepers.map((id, q) => `${fi.periodShort}${q + 1} ${esc(nm(id))}`).join(' · ')}</div>
      <div class="meta">👥 ${m.roster.length} spelers · ${fi.field} tegen ${fi.field}${m.roster.some((r) => r.guest) ? ' · invallers: ' + m.roster.filter((r) => r.guest).map((r) => esc(r.name)).join(', ') : ''}</div>
      <label class="toggle"><input type="checkbox" data-played="${esc(m.id)}" ${m.played ? 'checked' : ''}> Gespeeld (telt mee in statistiek)</label>
      <div class="actions">
        <button class="btn small" data-act="openMatch" data-id="${esc(m.id)}">Bekijk / bewerk</button>
        <button class="btn small ghost" data-act="shareMatch" data-id="${esc(m.id)}">🔗 Delen</button>
        <button class="btn small icon danger" data-act="rmMatch" data-id="${esc(m.id)}" aria-label="Verwijder wedstrijd">🗑️</button>
      </div></div>`;
  }
  return h;
}

/* ===== Scherm: Statistiek ===== */
function renderStats() {
  const st = computeStats();
  const played = db.matches.filter((m) => m.played).length;
  const o = db.opts;
  const rows = db.players.filter((p) => !p.archived || st[p.id]?.m || st[p.id]?.wt || st[p.id]?.sb || st[p.id]?.dr).map((p) => ({ p, ...st[p.id] }));
  rows.sort((a, b) => a.p.name.localeCompare(b.p.name, 'nl'));
  let h = `<div class="card"><h2>Statistiek<span class="hint">${played} gespeelde wedstrijd${played === 1 ? '' : 'en'}</span></h2>
    <p class="muted">Alleen wedstrijden die als <b>gespeeld</b> zijn gemarkeerd tellen mee. De generator kiest keepers en wissels op basis van het gemiddelde per gespeelde wedstrijd.</p>
    <div class="tablewrap"><table class="tbl"><thead><tr><th>Speler</th><th class="num">Wedstr.</th><th class="num">Keeper</th><th class="num">Wissel</th><th class="num">K / wedstr.</th><th class="num">W / wedstr.</th><th class="num">Min / wedstr.</th>${o.ridder ? '<th class="num">🛡️ Ridder min / wedstr.</th>' : ''}${o.wastas ? '<th class="num">🧺</th>' : ''}${o.coach ? '<th class="num">' + WHISTLE + '</th>' : ''}${o.drive ? '<th class="num">🚗</th>' : ''}</tr></thead><tbody>`;
  for (const r of rows) {
    h += `<tr><td>${esc(r.p.name)}${r.p.keeper ? ' 🧤' : ''}${r.p.archived ? ' <span class="muted">(oud)</span>' : ''}</td><td class="num">${r.m}</td><td class="num">${r.k}</td><td class="num">${r.w}</td>
      <td class="num">${r.m ? fmt1(r.k / r.m) : '–'}</td><td class="num">${r.m ? fmt1(r.w / r.m) : '–'}</td><td class="num">${r.m ? Math.round(r.min / r.m) : '–'}</td>${o.ridder ? `<td class="num">${r.m ? fmt1(r.rmin / r.m) : '–'}</td>` : ''}${o.wastas ? `<td class="num">${r.wt}</td>` : ''}${o.coach ? `<td class="num">${r.sb}</td>` : ''}${o.drive ? `<td class="num">${r.dr}</td>` : ''}</tr>`;
  }
  h += '</tbody></table></div><p class="muted" style="margin-top:10px">Keeper = aantal periodes op doel · Wissel = aantal wisselblokken aan de kant · Min = gemiddelde speeltijd in het veld (keepen telt niet mee).' +
    (o.ridder ? ' · Ridder = gemiddeld aantal minuten laatste man per gespeelde wedstrijd.' : '') +
    (o.wastas || o.coach || o.drive ? ' · 🧺 wastas, ' + WHISTLE + ' spelbegeleider, 🚗 rijbeurten: aantal keer, over alle opgeslagen wedstrijden (ook geplande).' : '') + '</p></div>';
  return h;
}

/* ===== Scherm: Gedeeld schema ===== */
function renderShared() {
  if (sharedError) return `<div class="card empty">${esc(sharedError)}<div class="actions"><button class="btn" data-act="closeShared">Naar de app</button></div></div>`;
  const m = shared;
  const exists = db.matches.some((x) => x.id === m.id);
  return `<div class="banner"><span>🔗 Gedeeld schema</span></div>
    <div class="card"><h2>${esc(fmtDate(m.date))}${m.opponent ? ' – ' + esc(m.opponent) : ''}</h2><p class="meta">${dutiesSummary(m)}</p>${timesLine(m) ? `<p class="meta">${timesLine(m)}</p>` : ''}${scheduleHTML(m, false)}
    <div class="actions no-print">
      <button class="btn" data-act="importShared">${exists ? '🔄 Bijwerken in mijn historie' : '💾 Opslaan in mijn historie'}</button>
      <button class="btn ghost" data-act="print">🖨️ Print</button>
      <button class="btn ghost" data-act="closeShared">Sluiten</button>
    </div></div>${printHTML(m)}`;
}

/* ===== Acties ===== */
function setSchedule(sc) { draft().schedule = sc; save(); render(); }

function draftToMatch() {
  const d = draft();
  return {
    id: d.id || uid(), date: d.date, opponent: d.opponent.trim(), played: !!d.played,
    format: getFmt(d.schedule),
    roster: d.schedule.roster, keepers: [...d.schedule.keepers], subs: d.schedule.subs.map((b) => [...b]),
    ridder: d.schedule.ridder ? [...d.schedule.ridder] : null, ridderMin: d.schedule.ridderMin,
    home: !!d.home, wastas: d.wastas || '', coach: d.home ? d.coach || '' : '',
    drivers: d.home ? [] : d.drivers.filter(Boolean), cars: d.cars,
    kickoff: d.kickoff || '', meet: d.meet || '', address: d.home ? '' : (d.address || '').trim(),
    updatedAt: Date.now()
  };
}
function saveDraft() {
  const m = draftToMatch();
  const i = db.matches.findIndex((x) => x.id === m.id);
  if (i >= 0) db.matches[i] = m; else db.matches.push(m);
  draft().id = m.id;
  save();
  return m;
}

function openMatch(id) {
  const m = db.matches.find((x) => x.id === id);
  if (!m) return;
  const existing = new Set(activePlayers().map((p) => p.id));
  db.draft = {
    id: m.id, date: m.date, opponent: m.opponent, played: m.played,
    selected: m.roster.filter((r) => !r.guest && existing.has(r.id)).map((r) => r.id),
    // spelers die inmiddels verwijderd zijn blijven als invaller in dit schema staan
    guests: m.roster.filter((r) => r.guest || !existing.has(r.id)).map((r) => ({ id: r.id, name: r.name })),
    schedule: {
      format: getFmt(m),
      roster: m.roster.map((r) => ({ ...r, guest: r.guest || !existing.has(r.id) })),
      keepers: [...m.keepers], subs: m.subs.map((b) => [...b]),
      ridder: Array.isArray(m.ridder) ? [...m.ridder] : null, ridderMin: m.ridderMin
    },
    home: m.home !== false, wastas: m.wastas || '', coach: m.coach || '',
    cars: m.cars || Math.max(db.opts.cars, (m.drivers || []).length), drivers: [...(m.drivers || [])],
    kickoff: m.kickoff || '', meet: m.meet || '', address: m.address || '',
    meetAuto: !m.meet || m.meet === defaultMeet(m.kickoff, m.home !== false)
  };
  fixDraft(db.draft);
  save();
  view = 'match';
  render();
  window.scrollTo(0, 0);
}

function rosterChanged() {
  const d = draft();
  if (d.schedule && !confirm('De selectie is gewijzigd. Het huidige schema wordt gewist. Doorgaan?')) return false;
  d.schedule = null;
  return true;
}

function setFormat(f) {
  db.format = cleanFormat(f);
  save(); render();
}

document.addEventListener('click', async (e) => {
  const tab = e.target.closest('#tabs button');
  if (tab) {
    if (shared || sharedError) clearHash();
    view = tab.dataset.view;
    render();
    window.scrollTo(0, 0);
    return;
  }
  const el = e.target.closest('[data-act]');
  if (!el) return;
  e.preventDefault();
  const act = el.dataset.act;
  const id = el.dataset.id;
  const d = draft();

  switch (act) {
    case 'gen': {
      const stats = computeStats(d.id);
      const sc = generateSchedule(draftRoster(), stats, db.format);
      if (!sc) { toast('Geen geldig schema gevonden'); return; }
      suggestDuties(d, stats, false);
      setSchedule(sc);
      toast('Schema gegenereerd');
      break;
    }
    case 'rmGuest':
      if (!rosterChanged()) return;
      d.guests = d.guests.filter((g) => g.id !== id);
      save(); render();
      break;
    case 'toggleGuestKeeper': {
      const g = d.guests.find((x) => x.id === id);
      if (g) { g.keeper = !g.keeper; save(); render(); toast(g.keeper ? `${g.name} is vaste keeper – genereer opnieuw` : `${g.name} is geen vaste keeper meer`); }
      break;
    }
    case 'toggleKeeper': {
      const p = playerById(id);
      if (p) { p.keeper = !p.keeper; save(); render(); toast(p.keeper ? `${p.name} is vaste keeper` : `${p.name} is geen vaste keeper meer`); }
      break;
    }
    case 'toggleCoach':
    case 'toggleDriver': {
      const p = playerById(id);
      const key = act === 'toggleCoach' ? 'coach' : 'driver';
      if (p) {
        p[key] = !p[key]; save(); render();
        toast(`${p.name}: ${key === 'coach' ? 'spelbegeleider' : 'rijden'} ${p[key] ? 'aan' : 'uit'}`);
      }
      break;
    }
    case 'setHome':
      d.home = id === '1';
      if (d.meetAuto) d.meet = defaultMeet(d.kickoff, d.home);
      if (!d.home) suggestDuties(d, computeStats(d.id), false);
      else if (!d.coach) suggestDuties(d, computeStats(d.id), false);
      save(); render();
      break;
    case 'meetDefault':
      d.meetAuto = true; d.meet = defaultMeet(d.kickoff, d.home); save(); render();
      break;
    case 'suggestDuties':
      suggestDuties(d, computeStats(d.id), true);
      save(); render(); toast(d.home ? 'Spelbegeleider voorgesteld' : 'Chauffeurs voorgesteld');
      break;
    case 'preset':
      setFormat(PRESETS[id]);
      toast(`Wedstrijdvorm: ${PRESETS[id].label}`);
      break;
    case 'saveDraft': {
      const issues = validate(d.schedule).list;
      if (issues.length && !confirm('Het schema bevat nog fouten. Toch opslaan?')) return;
      saveDraft(); render(); toast('Opgeslagen in historie');
      break;
    }
    case 'shareDraft': {
      const m = saveDraft(); render();
      await shareMatch(m);
      break;
    }
    case 'newDraft':
      db.draft = newDraft(); save(); render();
      break;
    case 'print':
      window.print();
      break;
    case 'rmPlayer': {
      const p = playerById(id);
      if (!p || !confirm(`${p.name} verwijderen uit de spelerslijst?`)) return;
      const used = db.matches.some((m) => m.roster.some((r) => r.id === id && !r.guest));
      if (used) p.archived = true; else db.players = db.players.filter((x) => x.id !== id);
      d.selected = d.selected.filter((x) => x !== id);
      if (d.schedule && d.schedule.roster.some((r) => r.id === id)) d.schedule = null;
      save(); render();
      toast(used ? `${p.name} staat nu bij oud-spelers` : `${p.name} verwijderd`);
      break;
    }
    case 'restorePlayer': {
      const p = playerById(id);
      if (p) { delete p.archived; save(); render(); }
      break;
    }
    case 'openMatch':
      if (d.schedule && !d.id && !confirm('Het huidige (niet opgeslagen) schema wordt vervangen. Doorgaan?')) return;
      openMatch(id);
      break;
    case 'shareMatch': {
      const m = db.matches.find((x) => x.id === id);
      if (m) await shareMatch(m);
      break;
    }
    case 'rmMatch': {
      const m = db.matches.find((x) => x.id === id);
      if (!m || !confirm(`Wedstrijd van ${fmtDate(m.date)} verwijderen?`)) return;
      db.matches = db.matches.filter((x) => x.id !== id);
      if (d.id === id) d.id = null;
      save(); render();
      break;
    }
    case 'importShared': {
      const r = importShared(shared);
      clearHash();
      view = 'history';
      render();
      toast(r.unknown.length ? `Opgeslagen. Niet in jouw lijst (als invaller): ${r.unknown.join(', ')}` : (r.updated ? 'Bijgewerkt in historie' : 'Opgeslagen in historie'));
      break;
    }
    case 'closeShared':
      clearHash(); render();
      break;
    case 'export': {
      const data = JSON.stringify({ app: 'wisselschema', version: 3, exportedAt: new Date().toISOString(), format: db.format, opts: db.opts, players: db.players, matches: db.matches }, null, 2);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
      a.download = `wisselschema-backup-${today()}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      break;
    }
  }
});

document.addEventListener('change', (e) => {
  const t = e.target;
  const d = draft();
  if (t.dataset.sel) {
    if (!rosterChanged()) { t.checked = !t.checked; return; }
    const pid = t.dataset.sel;
    d.selected = t.checked ? [...d.selected, pid] : d.selected.filter((x) => x !== pid);
    save(); render();
  } else if (t.dataset.k !== undefined) {
    d.schedule.keepers[+t.dataset.k] = t.value; save(); render();
  } else if (t.dataset.b !== undefined) {
    d.schedule.subs[+t.dataset.b][+t.dataset.j] = t.value; save(); render();
  } else if (t.dataset.r !== undefined) {
    d.schedule.ridder[+t.dataset.r] = t.value; save(); render();
  } else if (t.dataset.drv !== undefined) {
    d.drivers[+t.dataset.drv] = t.value; save(); render();
  } else if (t.id === 'dWastas') {
    d.wastas = t.value; save(); render();
  } else if (t.id === 'dCoach') {
    d.coach = t.value; save(); render();
  } else if (t.id === 'dCars') {
    d.cars = t.value; fixDraft(d); suggestDuties(d, computeStats(d.id), false); save(); render();
  } else if (t.id === 'optRidderMin') {
    db.opts = cleanOpts({ ...db.opts, ridderMin: t.value }); save(); render();
    toast('Genereer het schema opnieuw om de Ridder bij te werken');
  } else if (['optWastas', 'optCoach', 'optDrive', 'optRidder'].includes(t.id)) {
    const key = { optWastas: 'wastas', optCoach: 'coach', optDrive: 'drive', optRidder: 'ridder' }[t.id];
    db.opts = cleanOpts({ ...db.opts, [key]: t.checked }); save(); render();
    if (key === 'ridder') toast('Genereer het schema opnieuw om de Ridder bij te werken');
  } else if (t.id === 'optCars') {
    db.opts = cleanOpts({ ...db.opts, cars: t.value });
    if (!d.schedule && !d.id) { d.cars = db.opts.cars; fixDraft(d); }
    save(); render();

  } else if (t.id === 'fDate') {
    d.date = t.value; save();
  } else if (t.id === 'fOpp') {
    d.opponent = t.value; save();
  } else if (t.id === 'fKick') {
    d.kickoff = t.value;
    if (d.meetAuto) d.meet = defaultMeet(d.kickoff, d.home);
    save(); render();
  } else if (t.id === 'fMeet') {
    d.meet = t.value;
    d.meetAuto = !t.value || t.value === defaultMeet(d.kickoff, d.home);
    if (!t.value) d.meet = defaultMeet(d.kickoff, d.home);
    save(); render();
  } else if (t.id === 'fAddr') {
    d.address = t.value.trim(); save();
  } else if (t.id === 'optMeetHome' || t.id === 'optMeetAway') {
    db.opts = cleanOpts({ ...db.opts, [t.id === 'optMeetHome' ? 'meetHome' : 'meetAway']: t.value });
    if (d.meetAuto) d.meet = defaultMeet(d.kickoff, d.home);
    save(); render();
  } else if (t.id === 'fmtField') {
    setFormat({ ...db.format, field: +t.value });
  } else if (t.id === 'fmtPeriods') {
    setFormat({ ...db.format, periods: +t.value });
  } else if (t.id === 'fmtMin') {
    setFormat({ ...db.format, periodMin: +t.value });
  } else if (t.id === 'fmtBlocks') {
    setFormat({ ...db.format, blocks: +t.value });
  } else if (t.id === 'fPlayed') {
    d.played = t.checked; save();
    if (d.id) { const m = db.matches.find((x) => x.id === d.id); if (m) { m.played = d.played; save(); } }
  } else if (t.dataset.played) {
    const m = db.matches.find((x) => x.id === t.dataset.played);
    if (m) { m.played = t.checked; if (d.id === m.id) d.played = m.played; save(); render(); }
  } else if (t.dataset.rename) {
    const p = playerById(t.dataset.rename);
    const name = t.value.trim();
    if (!p) return;
    if (!name || db.players.some((x) => x !== p && norm(x.name) === norm(name))) { toast('Naam is leeg of bestaat al'); t.value = p.name; return; }
    p.name = name;
    // naam ook bijwerken in opgeslagen schema's
    for (const m of db.matches) for (const r of m.roster) if (r.id === p.id) r.name = name;
    if (d.schedule) for (const r of d.schedule.roster) if (r.id === p.id) r.name = name;
    save(); toast('Naam opgeslagen');
  } else if (t.id === 'importFile' && t.files[0]) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!Array.isArray(data.players) || !Array.isArray(data.matches)) throw new Error();
        if (!confirm(`Back-up terugzetten met ${data.players.length} spelers en ${data.matches.length} wedstrijden? De huidige gegevens worden vervangen.`)) return;
        db = { players: data.players, matches: data.matches, format: cleanFormat(data.format || LEGACY_FORMAT), opts: cleanOpts(data.opts), draft: null };
        db.draft = newDraft();
        save(); render(); toast('Back-up teruggezet');
      } catch { toast('Dit is geen geldig back-upbestand'); }
    };
    reader.readAsText(t.files[0]);
  }
});

// Tekstvelden direct bij elke toets opslaan, zonder het scherm opnieuw op te bouwen. Zo gaat er niets verloren
// als iemand meteen op Delen of Opslaan tikt (op iPhone verliest het invoerveld dan niet altijd eerst de focus).
document.addEventListener('input', (e) => {
  const t = e.target;
  const d = draft();
  if (t.id === 'fOpp') {
    d.opponent = t.value; save();
  } else if (t.id === 'fAddr') {
    d.address = t.value.trim(); save();
    const wrap = $('#mapsWrap');
    if (wrap) { wrap.hidden = !d.address; $('#mapsLink').href = mapsUrl(d.address); }
  }
});

document.addEventListener('submit', (e) => {
  const f = e.target.dataset.form;
  if (!f) return;
  e.preventDefault();
  if (f === 'player') {
    const inp = $('#newPlayer');
    const name = inp.value.trim();
    if (!name) return;
    if (db.players.some((p) => norm(p.name) === norm(name) && !p.archived)) { toast(`${name} staat al in de lijst`); return; }
    const arch = db.players.find((p) => norm(p.name) === norm(name) && p.archived);
    if (arch) delete arch.archived; else db.players.push({ id: uid(), name });
    if (!draft().schedule) draft().selected.push(arch ? arch.id : db.players[db.players.length - 1].id);
    save(); render();
    $('#newPlayer').focus();
  } else if (f === 'guest') {
    const name = $('#guestName').value.trim();
    if (!name) return;
    if (!rosterChanged()) return;
    draft().guests.push({ id: 'g' + uid(), name });
    save(); render();
    $('#guestName').focus();
  }
});

window.addEventListener('hashchange', () => { readHash(); render(); window.scrollTo(0, 0); });

/* ===== PWA: installeren + offline ===== */
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('#installBtn').hidden = false; });
$('#installBtn').addEventListener('click', async () => {
  if (!installEvt) return;
  installEvt.prompt();
  await installEvt.userChoice;
  installEvt = null;
  $('#installBtn').hidden = true;
});
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

readHash();
render();
