'use strict';
// CARD FEED CORE (Dec 27 2026): one ESPN scoreboard event -> one feed game. Pure, no requires, so the SAME file sits in Oddable (odds-api/cardfeed-core.js,
// served by /cardfeed) and on the games server (LONE-STAR-LINKS server/sx-espn.js, used only when Oddable cannot be reached). Keep the two copies identical.
const LG = {
  nfl: { p: 'football/nfl', q: '', name: 'NFL', sport: 'football' },
  ncaaf: { p: 'football/college-football', q: '&groups=80', name: 'College football', sport: 'football' },
  nba: { p: 'basketball/nba', q: '', name: 'NBA', sport: 'basketball' },
  ncaab: { p: 'basketball/mens-college-basketball', q: '&groups=50', name: 'College basketball', sport: 'basketball' },
  nhl: { p: 'hockey/nhl', q: '', name: 'NHL', sport: 'hockey' },
  mlb: { p: 'baseball/mlb', q: '', name: 'MLB', sport: 'baseball' },
};
const LGS = Object.keys(LG);
const num = (v) => { if (v == null || v === '') return null; const n = Number(String(v).replace(/^[ou]/i, '').replace(/^\+/, '')); return Number.isFinite(n) ? n : null; };
const am = (v) => { const n = typeof v === 'string' ? Number(String(v).replace(/^\+/, '').replace(/^EVEN$/i, '100')) : Number(v); return Number.isFinite(n) && (n <= -100 || n >= 100) && Math.abs(n) <= 100000 ? n : null; };
// ESPN pregame odds (competitions[0].odds[0]): classic fields and the newer moneyline / pointSpread / total blocks. Spread = the HOME team's line.
function odds(c, habbr, aabbr) {
  const o = (c && Array.isArray(c.odds) && c.odds[0]) || null; if (!o) return null;
  const pick = (blk, k) => blk && (blk.close && blk.close[k] != null ? blk.close[k] : blk.open && blk.open[k] != null ? blk.open[k] : null);
  const H = o.homeTeamOdds || {}, A = o.awayTeamOdds || {}, out = { sp: null, ou: null, ml: null };
  const mh = am(pick(o.moneyline && o.moneyline.home, 'odds')) || am(H.moneyLine), ma = am(pick(o.moneyline && o.moneyline.away, 'odds')) || am(A.moneyLine);
  if (mh || ma) out.ml = { home: mh, away: ma };
  let hl = num(pick(o.pointSpread && o.pointSpread.home, 'line'));
  if (hl == null && typeof o.details === 'string') { const m = /^([A-Z0-9&]{2,6})\s+([+-]?\d+(?:\.\d+)?)$/.exec(o.details.trim()); if (m) { const v = Number(m[2]); hl = m[1] === habbr ? v : m[1] === aabbr ? -v : null; } else if (/^(EVEN|PK|PICK)/i.test(o.details.trim())) hl = 0; }
  if (hl == null && Number.isFinite(Number(o.spread)) && (H.favorite != null || A.favorite != null)) { const v = Math.abs(Number(o.spread)); hl = H.favorite ? -v : A.favorite ? v : null; }
  if (hl != null) out.sp = { home: hl };
  const tl = num(pick(o.total && o.total.over, 'line')) || num(o.overUnder);
  if (tl) out.ou = { line: tl };
  return out.sp || out.ou || out.ml ? out : null;
}
function shape(e, lg) {
  const c = (e.competitions || [])[0] || {}, st = e.status || c.status || {}, ty = st.type || {}, cs = c.competitors || [];
  const h = cs.find((x) => x.homeAway === 'home'), a = cs.find((x) => x.homeAway === 'away'), start = Date.parse(e.date || c.date || '');
  if (!e.id || !h || !a || !Number.isFinite(start) || !LG[lg]) return null;
  const name = String(ty.name || ''), off = /POSTPON|CANCEL|SUSPEND|FORFEIT|ABANDON|DELAY/i.test(name) && !/FINAL|FULL_TIME/i.test(name);
  const side = (x) => { const sc = parseInt(x.score, 10); return { abbr: String((x.team && x.team.abbreviation) || '').toUpperCase(), name: String((x.team && x.team.displayName) || ''), short: String((x.team && x.team.shortDisplayName) || ''), score: Number.isFinite(sc) ? sc : null,
    ls: (x.linescores || []).map((q) => { const v = Number(q && (q.value != null ? q.value : q.displayValue)); return Number.isFinite(v) ? v : 0; }) }; };
  const H = side(h), A = side(a);
  return { lg, id: String(e.id), start, state: String(ty.state || 'pre'), done: !!ty.completed && String(ty.state) === 'post' && !off, off, period: Number(st.period) || 0, clock: String(st.displayClock || ''), home: H, away: A, odds: odds(c, H.abbr, A.abbr) };
}
const url = (lg, day) => 'https://site.api.espn.com/apis/site/v2/sports/' + LG[lg].p + '/scoreboard?dates=' + String(day).replace(/-/g, '') + '&limit=400' + LG[lg].q;
module.exports = { LG, LGS, shape, odds, url };
