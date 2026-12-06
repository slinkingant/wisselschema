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
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(db)); }
  catch { toast('Opslaan op dit apparaat is mislukt'); }
}

const activePlayers = () => db.players.filter((p) => !p.archived);
const playerById = (id) => db.players.find((p) => p.id === id);

/* ===== Concept-wedstrijd ===== */
function newDraft() {
  return { id: null, date: today(), opponent: '', played: false, selected: activePlayers().map((p) => p.id), guests: [], schedule: null };
}
if (!db.draft) db.draft = newDraft();
const draft = () => db.draft;

function draftRoster() {
  const d = draft();
  const sel = activePlayers().filter((p) => d.selected.includes(p.id)).map((p) => ({ id: p.id, name: p.name, guest: false, fk: !!p.keeper }));
  return [...sel, ...d.guests.map((g) => ({ id: g.id, name: g.name, guest: true, fk: !!g.keeper }))];
}

/* ===== Statistiek =====
   Per vaste speler: m = gespeelde wedstrijden, k = periodes op doel, w = wisselbeurten,
   min = minuten in het veld (keepen telt niet mee), kf/ff = aandeel keepen/veldtijd per wedstrijd
   (als fractie, zodat wedstrijden met een andere wedstrijdvorm eerlijk meetellen). */
function computeStats(excludeMatchId = null) {
  const st = {};
  const empty = () => ({ m: 0, k: 0, w: 0, min: 0, kf: 0, ff: 0 });
  for (const p of db.players) st[p.id] = empty();
  for (const m of db.matches) {
    if (!m.played || m.id === excludeMatchId) continue;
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
  }
  return st;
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
function generateSchedule(roster, stats, format) {
  const fi = fmtInfo(format);
  const { P, B, T } = fi;
  const n = roster.length;
  const s = n - fi.field;
  const known = roster.filter((r) => !r.guest && stats[r.id] && stats[r.id].m > 0);
  const avg = (f) => (known.length ? known.reduce((a, r) => a + f(stats[r.id]), 0) / known.length : 0);
  const avgK = avg((x) => x.kf / x.m);
  const avgF = avg((x) => x.ff / x.m);
  const rated = roster.map((r) => {
    const x = !r.guest && stats[r.id];
    return x && x.m > 0 ? { ...r, kr: x.kf / x.m, fr: x.ff / x.m } : { ...r, kr: avgK, fr: avgF };
  });
  const pool = rated.filter((r) => r.fk);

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
    if (!best || pen < best.pen) best = { pen, keepers, subs };
    if (best.pen === 0 && attempt > 40) break;
  }
  return best && {
    format: { ...format },
    roster: roster.map((r) => ({ id: r.id, name: r.name, guest: !!r.guest })),
    keepers: best.keepers, subs: best.subs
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

  let h = `<p class="muted" style="margin-top:-6px">${fi.field} tegen ${fi.field} · ${fi.P}× ${fi.periodMin} min · wissel elke ${fmtMin(fi.blockMin)} min</p>`;
  h += '<div class="quarters">';
  for (let q = 0; q < fi.P; q++) {
    const pname = fi.P === 1 ? 'Wedstrijd' : `${fi.periodName} ${q + 1}`;
    h += `<section class="quarter"><h3>${pname}</h3>`;
    h += `<div class="row keeper"><span class="lbl">🧤 Keeper</span>` +
      (editable
        ? `<select data-k="${q}" class="${issues.k[q] ? 'bad' : ''}" aria-label="Keeper ${pname}">${opts(keepers[q])}</select>`
        : `<b class="${issues.k[q] ? 'badtxt' : ''}">${esc(nm(keepers[q]))}</b>`) + '</div>';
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
      const veld = roster.filter((r) => r.id !== keepers[q] && !subs[b].includes(r.id)).map((r) => esc(r.name));
      h += `<div class="veld">⚽ ${veld.join(', ')}</div></div>`;
    }
    h += '</section>';
  }
  h += '</div>';
  if (issues.list.length) h += `<div class="warn">⚠️ ${[...new Set(issues.list)].map(esc).join('<br>⚠️ ')}</div>`;

  // Overzicht per speler voor deze wedstrijd
  h += '<div class="tablewrap" style="margin-top:14px"><table class="tbl"><thead><tr><th>Speler</th><th>Keeper</th><th class="num">Wissel</th><th class="num">Speeltijd</th></tr></thead><tbody>';
  for (const r of roster) {
    const kq = keepers.map((id, q) => (id === r.id ? fi.periodShort + (q + 1) : null)).filter(Boolean);
    const w = subs.flat().filter((id) => id === r.id).length;
    const minutes = fi.total - kq.length * fi.periodMin - w * fi.blockMin;
    const kText = fi.P > 1 && kq.length === fi.P ? 'hele wedstrijd' : kq.join(', ');
    h += `<tr class="${r.guest ? 'guest' : ''}"><td>${esc(r.name)}</td><td>${kText || '—'}</td><td class="num">${w}×</td><td class="num">${fmtMin(minutes)} min</td></tr>`;
  }
  h += '</tbody></table></div><p class="muted" style="margin-top:6px">Speeltijd = minuten in het veld, keepen telt niet mee.</p>';
  return h;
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
    s: m.subs.map((blk) => blk.map(idx))
  };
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
  return {
    id: String(p.i || uid()), date: p.d || '', opponent: p.o || '', played: !!p.p, format,
    roster, keepers: p.k.map(id), subs: p.s.map((blk) => blk.map(id))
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
    updatedAt: Date.now()
  };
  const existing = db.matches.findIndex((x) => x.id === m.id);
  if (existing >= 0) db.matches[existing] = { ...m, played: db.matches[existing].played || m.played };
  else db.matches.push(m);
  save();
  return { unknown, updated: existing >= 0 };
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
  else app.innerHTML = { match: renderMatch, players: renderPlayers, history: renderHistory, stats: renderStats }[view]();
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
  let h = '';

  if (d.id) {
    h += `<div class="banner"><span>✏️ Je bewerkt een opgeslagen wedstrijd.</span><button class="btn small ghost" data-act="newDraft">Nieuwe wedstrijd</button></div>`;
  }

  h += `<div class="card"><h2>Wedstrijd<span class="hint">${f.field} tegen ${f.field} · ${f.periods}× ${f.periodMin} min</span></h2><div class="grid2">
    <label class="field">Datum<input type="date" id="fDate" value="${esc(d.date)}"></label>
    <label class="field">Tegenstander<input type="text" id="fOpp" value="${esc(d.opponent)}" placeholder="bijv. Wilhelmus JO8-2" autocomplete="off"></label>
  </div></div>`;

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

  if (d.schedule) {
    h += `<div class="card"><h2>Schema<span class="hint">pas aan door een naam te kiezen</span></h2>${scheduleHTML(d.schedule, true)}
      <label class="toggle" style="margin-top:14px"><input type="checkbox" id="fPlayed" ${d.played ? 'checked' : ''}> Gespeeld (telt mee in statistiek)</label>
      <div class="actions">
        <button class="btn" data-act="saveDraft">💾 Opslaan</button>
        <button class="btn ghost" data-act="shareDraft">🔗 Delen</button>
        <button class="btn ghost" data-act="print">🖨️ Print</button>
      </div></div>`;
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

function renderPlayers() {
  const st = computeStats();
  let h = formatCard();
  h += `<div class="card"><h2>Spelerslijst<span class="hint">${activePlayers().length} spelers</span></h2>
    <p class="muted" style="margin-top:-6px">Tik op 🧤 om iemand <b>vaste keeper</b> te maken. Zijn er vaste keepers bij een wedstrijd, dan keepen alleen zij (bij meerdere eerlijk verdeeld).</p><ul class="plist">`;
  for (const p of activePlayers()) {
    h += `<li><input type="text" value="${esc(p.name)}" data-rename="${esc(p.id)}" maxlength="30" aria-label="Naam">
      <span class="muted" title="Gespeelde wedstrijden">${st[p.id]?.m || 0}×</span>
      <button class="btn icon gk ${p.keeper ? 'on' : ''}" data-act="toggleKeeper" data-id="${esc(p.id)}" title="Vaste keeper" aria-pressed="${!!p.keeper}">🧤</button>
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
  const rows = db.players.filter((p) => !p.archived || st[p.id]?.m).map((p) => ({ p, ...(st[p.id] || { m: 0, k: 0, w: 0, min: 0 }) }));
  rows.sort((a, b) => a.p.name.localeCompare(b.p.name, 'nl'));
  let h = `<div class="card"><h2>Statistiek<span class="hint">${played} gespeelde wedstrijd${played === 1 ? '' : 'en'}</span></h2>
    <p class="muted">Alleen wedstrijden die als <b>gespeeld</b> zijn gemarkeerd tellen mee. De generator kiest keepers en wissels op basis van het gemiddelde per gespeelde wedstrijd.</p>
    <div class="tablewrap"><table class="tbl"><thead><tr><th>Speler</th><th class="num">Wedstr.</th><th class="num">Keeper</th><th class="num">Wissel</th><th class="num">K / wedstr.</th><th class="num">W / wedstr.</th><th class="num">Min / wedstr.</th></tr></thead><tbody>`;
  for (const r of rows) {
    h += `<tr><td>${esc(r.p.name)}${r.p.keeper ? ' 🧤' : ''}${r.p.archived ? ' <span class="muted">(oud)</span>' : ''}</td><td class="num">${r.m}</td><td class="num">${r.k}</td><td class="num">${r.w}</td>
      <td class="num">${r.m ? fmt1(r.k / r.m) : '–'}</td><td class="num">${r.m ? fmt1(r.w / r.m) : '–'}</td><td class="num">${r.m ? Math.round(r.min / r.m) : '–'}</td></tr>`;
  }
  h += '</tbody></table></div><p class="muted" style="margin-top:10px">Keeper = aantal periodes op doel · Wissel = aantal wisselblokken aan de kant · Min = gemiddelde speeltijd in het veld (keepen telt niet mee).</p></div>';
  return h;
}

/* ===== Scherm: Gedeeld schema ===== */
function renderShared() {
  if (sharedError) return `<div class="card empty">${esc(sharedError)}<div class="actions"><button class="btn" data-act="closeShared">Naar de app</button></div></div>`;
  const m = shared;
  const exists = db.matches.some((x) => x.id === m.id);
  return `<div class="banner"><span>🔗 Gedeeld schema</span></div>
    <div class="card"><h2>${esc(fmtDate(m.date))}${m.opponent ? ' – ' + esc(m.opponent) : ''}</h2>${scheduleHTML(m, false)}
    <div class="actions no-print">
      <button class="btn" data-act="importShared">${exists ? '🔄 Bijwerken in mijn historie' : '💾 Opslaan in mijn historie'}</button>
      <button class="btn ghost" data-act="print">🖨️ Print</button>
      <button class="btn ghost" data-act="closeShared">Sluiten</button>
    </div></div>`;
}

/* ===== Acties ===== */
function setSchedule(sc) { draft().schedule = sc; save(); render(); }

function draftToMatch() {
  const d = draft();
  return {
    id: d.id || uid(), date: d.date, opponent: d.opponent.trim(), played: !!d.played,
    format: getFmt(d.schedule),
    roster: d.schedule.roster, keepers: [...d.schedule.keepers], subs: d.schedule.subs.map((b) => [...b]), updatedAt: Date.now()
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
      keepers: [...m.keepers], subs: m.subs.map((b) => [...b])
    }
  };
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
      const sc = generateSchedule(draftRoster(), computeStats(d.id), db.format);
      if (!sc) { toast('Geen geldig schema gevonden'); return; }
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
      const data = JSON.stringify({ app: 'wisselschema', version: 2, exportedAt: new Date().toISOString(), format: db.format, players: db.players, matches: db.matches }, null, 2);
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
  } else if (t.id === 'fDate') {
    d.date = t.value; save();
  } else if (t.id === 'fOpp') {
    d.opponent = t.value; save();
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
        db = { players: data.players, matches: data.matches, format: cleanFormat(data.format || LEGACY_FORMAT), draft: null };
        db.draft = newDraft();
        save(); render(); toast('Back-up teruggezet');
      } catch { toast('Dit is geen geldig back-upbestand'); }
    };
    reader.readAsText(t.files[0]);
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
