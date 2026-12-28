# SPORTS CARDS (working family name "Gameday Cards") — build spec, Dec 27 2026

Owner (Steve), 9:16 PM: "Build me games of poker and a black jack using games and prop bets. Use Oddable to pull lines and prop bets. This is an invention. Think outside the box. Multi player with wager." 9:28 PM: "Build them." / "All game. Not just football" (= every sport Oddable carries).

Five card games where the CARDS ARE REAL GAME LINES. A card "hits" or "misses" when its real game is decided. Hands are made only from cards that hit.

## Hard rules
- PLAY MONEY ONLY. A cash account (`p.mode === 'cash'`) is refused everywhere ("play money only for now"). No cash path, no switch.
- Our own names only, no real product, league or sportsbook logos or art. Team names and abbreviations as text are fine.
- Prices shown on cards are OUR fair price from our model off the Oddable line. Say so in the rules ("Our price, worked from the Oddable line"). Never call them sportsbook prices.
- Server decides everything (deal, settle, pots). The page only shows.
- No em dashes in any text a player reads. Short plain words. Phone first (390 wide), full width and height.
- Do not deploy, push or restart anything. Commit locally only. The manager ships.

## Feed (already written, do not change): `server/sx-espn.js`
`{ LG, LGS, shape(event, lg), url(lg, day) }`. Feed game:
`{ lg, id, start(ms), state:'pre'|'in'|'post', done, off, period, clock, home:{abbr,name,short,score,ls:[points per period]}, away:{...}, odds:{ sp:{home}|null, ou:{line}|null, ml:{home,away}|null } | null }`
Leagues: nfl, ncaaf, nba, ncaab, nhl, mlb.
`server/sx-feed.js` (to write): `createFeed({ fetch, now, oddsUrl })`:
- `slate(lg, day)` -> games. First `GET {oddsUrl}/cardfeed?lg=&day=` (Oddable; body `{games, fresh}`), 6 s timeout; on any failure read ESPN directly with `sx-espn.js` (`url` + `shape`). Cache 45 s when a game is live or starts within 30 min, else 5 min; keep the last good copy on failure.
- `game(lg, id, day)` -> the freshest copy of one game (via slate cache).
- `oddsUrl` default `process.env.ODDABLE_URL || 'https://calcutta-odds.onrender.com'`.
- PRACTICE league `demo` ("Practice games, made up"): no network. `demoSlate(seedKey, t0)` makes 6 made-up games (made-up team names, clearly fake, e.g. "Laredo Lobos") with lines; each kicks off at t0 + 60 s + i*15 s, has 4 periods of 30 s, scores from a seeded random walk, deterministic from (seed, now). Demo tables always use their own private demo slate seeded by the table code. Every screen that shows a demo game says PRACTICE.

## Deck: `server/sx-deck.js` (pure)
52 cards, ranks 2..14 (J=11,Q=12,K=13,A=14), suits by MARKET:
- `S` spread: "<Team> -6.5" (that team covers)
- `H` total: "Over 44.5" / "Under 44.5"
- `D` team total: "<Team> over 23.5 points" / under
- `C` first part: "<Team> -3.5 at the half" = margin after the first part. First part = periods 1-2 for nfl, ncaaf, nba; period 1 (first half) for ncaab; periods 1-2 for nhl ("after two periods"); innings 1-5 for mlb ("after five innings"); demo = periods 1-2.
Rank = how likely the card is to hit. Long shots are high cards:
`P = {2:.85, 3:.79, 4:.73, 5:.67, 6:.61, 7:.55, 8:.49, 9:.43, 10:.37, 11:.31, 12:.25, 13:.19, 14:.13}`.
Model (normal): home margin ~ N(-sp.home, SM), total ~ N(ou.line, ST), team total ~ N((ou ∓ sp.home)/2, ST*0.72) (home = (ou - sp.home)/2), first-part margin ~ N(-sp.home*F, SM*sqrt(F)) with F=0.5 (mlb 5/9, nhl 2/3).
`SIG = { nfl:[13.5,13.5], ncaaf:[16,17], nba:[12,18], ncaab:[11,17], nhl:[2.4,2.3], mlb:[4.2,4.4], demo:[12,14] }` = [SM, ST].
A game with no spread: derive from the moneyline when there is one (inverse normal of the no-vig home win chance * SM), else the game is left out. No total: left out.
`buildDeck(games, rand, now)`: only games with `state==='pre'`, not off, start > now + 5 min (demo: start > now + 20 s). For each of the 52 (rank, suit) pick a game (spread evenly, shuffled) and solve the line for chance P[rank]; round the line to the nearest .5 that is NOT a whole number (so no pushes), then store the chance recomputed from the rounded line (`p`) and keep the rank as dealt. Side (team / over-under) is random.
Card: `{ id:'r-s' e.g. '14S', r, s, lg, gid, day, mk:'sp'|'ou'|'tt'|'h1', side:'home'|'away'|'over'|'under', team (abbr, for sp/tt/h1), line, p, am (American fair price from p, e.g. +670 / -300), label, sub:'NBA · NOP @ TOR', start }`.
Fewer than 2 usable games -> `{ error:'Not enough games with lines on that day' }`.
`settle(card, game)` -> `'hit' | 'miss' | null` (null = not decided yet). sp/ou/tt decide when `game.done`. h1 decides as soon as the first-part periods are complete (period > last first-part period, or done) using `ls`. `game.off` and 36 h after start still not done -> `'miss'` with `card.void = true` (shown as "No game").
`bjValue(r)`: 2-10 face, J/Q/K 10, A 11.

## Poker value: reuse `casino-holdem.js` `best` / `cmp` / `handName` when they fit; they must work with FEWER than 5 cards (0 to 7 hit cards). If not, write `server/sx-poker.js` `bestOf(cards)` -> `{ rank:[category, ...tiebreak], name }`, categories high card < pair < two pair < trips < straight < flush < full house < quads < straight flush; straights and flushes need 5 cards; no cards = "Nothing" (lowest). Test it.

## Tables: `server/sx-tables.js` (pattern: `casino-holdem-tables.js`, read it first)
`makeSx({ db, rand, feed, now })` -> `{ handle(p, b), tables, stop, _tick }`. Persist every change with `db.setGst(0, 'sxt:' + code, tb)`; a player's open tables in `db.getGst(pid, 'sx:mine')` (list of codes, newest first, max 20). One lock per table, 1 s ticker for clocks, plus settle refresh: each table re-reads its games every 30 s while it has undecided cards (demo: every 2 s).
Wallet: `db.add(t, { balance: -amt })` (null = not enough), `db.log(pid, kind, amt, balance, {table})`, results with `db.spinAdd({player_id, game:'sx-<game>', mode:'play', bet, won, gain:0, bonus:'<text>', balance_after})`, house games `db.gameAdd('sx-line21', {bet, won, spins})`. Read how hold'em and blackjack tables do it and copy that bookkeeping.
Route in `casino.js`: `POST /casino/sx {t, a, ...}` next to `/casino/hdt` (same 100 ms throttle for non-state moves).
Stakes: `low` ante $1 (100), `mid` $5, `high` $25. Up to 8 players. Codes 5 letters like hold'em.

### Shared betting (games 1, 2, 3, 5): "bet or check" rounds
Everyone antes at START (host presses START, 2+ seated; a player who cannot pay is not dealt in). A betting round opens for all live players at once for `WIN` = 3 min (demo 20 s):
- nobody has bet: each player may CHECK or BET (one fixed size for the round). When all have checked or time runs out with no bet: round over, no money.
- once someone bets: every other live player must CALL (pay the same) or FOLD before the deadline; the deadline becomes max(deadline, now + 60 s (demo 10 s)). No answer = fold. No raises. A player who cannot cover calls all-in for what he has (side pot not needed: he can win at most his put * players matched; keep it simple and correct, test it).
- one player left = he wins the pot at once.
All money moves from the wallet when it is bet (no table stack): `db.add(t, {balance:-x})`.
Showdown: best poker hand made ONLY from that player's cards that HIT. Ties split (odd cent to the earliest seat). Pot paid to wallets, `spinAdd` per player. If every live player has "Nothing", they split.

### 1. `gameday` — "Gameday Hold'em"
2 hole cards each (private), 5 board cards face up for all, dealt from one deck at START. Rounds: R1 right after the deal (bet = 2 x ante); R2 "the flop" when 3 board cards are decided (2 x ante); R3 "the turn" when 4 are decided (4 x ante). Showdown when all 5 board cards and every live player's hole cards are decided. Hand = best 5 from hole + board that hit.
### 2. `stud` — "Parlay Stud"
5 cards each: cards 1-2 face down (private), 3-5 face up (all see). Rounds: R1 after the deal (2x); R2 when 40% of all live players' cards are decided (2x); R3 at 75% (4x). Showdown when all are decided. Down cards of live players turn up at showdown.
### 3. `squares` — "Scoreboard Poker"
Host picks ONE real game (not started). Each player gets 2 private hole cards = plain playing cards (random rank 2-14 and suit, no market). The game deals the board: at the end of each scoring part k (football and basketball: 4 quarters, ncaab: 2 halves, nhl: 3 periods, mlb: innings 3, 6, 9, demo: 4), two cards: home card = last digit of the home team's running score, away card = last digit of the away score. Digit to rank: 1 = Ace(14), 2-9 = 2-9, 0 = 10. Suits: home card S on odd parts, H on even; away card D on odd, C on even. Rounds: R1 after the deal (2x), then one round after each part except the last (2x, last one 4x). Showdown at the final: best 5 from hole + board. Overtime counts in the last part (use the final score).
### 4. `line21` — "Line 21" (against the house)
At OPEN the server builds the deck and deals the DEALER's hand face up: draw cards until the face total is 17 or more (A = 11, counted as 1 when over 21). Each seated player, before a card's game starts: picks 2 to 5 cards from the open deck (the same card may be picked by several players; face total of the pick at most 31) and a wager (ante x 1 to x 10), then LOCK IN (money leaves the wallet; no changes after). Table closes to new hands when the first dealer card's game starts. Score = blackjack points of the cards that HIT (A = 11, or 1 if over 21). Over 21 = bust, loses (even if the dealer busts). Dealer scored the same way. Higher wins even money; same = push (wager back); exactly 21 with two or more hit cards pays 3 to 2 (push if the dealer also has 21). A hand pays when all its cards and all dealer cards are decided. Book with `gameAdd('sx-line21')`.
### 5. `draw` — "Draw Duel"
2 to 8 players, 5 private cards each. DRAW window: 3 min (demo 20 s) after the deal: discard 0 to 3 cards once and get new ones (new cards only from games not yet started). Then one round R1 (2x). Showdown when all are decided. All live hands turn up at showdown; before that only your own.

### Moves (`b.a`)
`slate {lgs?:[..], day?}` -> `{ leagues:[{lg,name,games,open}], day, days:[today, tomorrow], games:[feed games with lines, open first] }` (always includes `demo`).
`mine` -> `{ tables:[{code, game, name, phase, players, pot, you:{in, folded}, next:'text'}] }`.
`create {game, stake, lgs:[..]|['demo'], day, gid? (squares)}`, `sit {code}`, `start {code}`, `check`, `bet`, `call`, `fold`, `draw {discard:[cardId]}`, `pick {cards:[cardId], wager}` (line21 lock in), `leave` (before START: seat freed; after: fold), `state {code, v}` (`{same:true, ver}` when unchanged).
### View (what `state` returns) — the page is built against this, keep the names
```
{ code, ver, game, name, stake:{key, ante}, demo:bool, lgs, day, phase:'open'|'play'|'done', host:bool, you:seatIndex|-1, now,
  pot, round:{ n, name, bet, open:bool, left(ms), toCall, canCheck, canBet, canCall, canFold } | null,
  draw:{ open:bool, left, max:3, done:bool } | null,
  board:[card], dealer:{ cards:[card], total, bust } | null, deck:[card] (line21 only, open cards to pick from),
  seats:[ null | { name, me, folded, out, put, won, acted, cards:[card or {hidden:true}], best:{name}|null (yours always; others at showdown), l21:{ wager, total, bust, result:'win'|'lose'|'push'|'21'|null, locked } | null } ],
  result:{ winners:[{seat, amt, hand}], text } | null, feed:[{at, s}] (last 8), games:{ '<lg>|<gid>': { home, away, hs, as, state, period, clock, start } }, next:'plain words: what we are waiting for' }
```
`card` in a view = the deck card plus `st:'hit'|'miss'|null` and `void?`. Squares board cards: `{ r, s, st:'hit', part:k, from:'home'|'away' }`; hole cards there `{ r, s, st:'hit', plain:true }`.

## Tests: `server/sx.test.js` (add to `npm test`)
Deck (52 unique, chance within 0.06 of the rank's target, no whole-number lines, settle for every market incl. first part per league, void), poker with 0-7 cards, each game end to end on the demo feed with a fake clock (deal, rounds, folds, all-in call, ties, showdown, money in = money out to the cent for the pot games, Line 21 payouts incl. bust, push, 3 to 2), cash account refused, restart mid-game (table reloaded from `sxt:` and finishes), `state` with `v`, feed falls back to ESPN when Oddable fails.
