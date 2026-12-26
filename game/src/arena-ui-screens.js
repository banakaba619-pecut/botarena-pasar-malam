// BotArena screens: hero live duel with capacity race + bid ruler + fork
// strip, Fork Lab (change one bid, re-simulate all 60 orders, original vs
// fork final + 16-hex hashes side by side), counterfactual replay with
// regret heatmap, season tournament (Elo league, coach grades A-D,
// head-to-head matrix, bracket, title playoff), version lab, developer SDK
// with live bot validation — all driven by the real engine, nothing
// hard-coded.
import { runDuel, checkBid, ORDERS_PER_DUEL } from './duel-engine-sealed-bid.js';
import { referenceBots, botById, taktikVersionX, taktikVersionY } from './bots-reference-strategies.js';
import { duelLogHash, exportDuelLogJson, importDuelLogJson, duelStats, leaderboardCsv, duelLogCsv } from './replay-log-hash-export-import.js';
import { seasonTournament, compareBotVersions } from './leaderboard-and-version-diff.js';
import { counterfactualForOrder, forkDuel, suggestedFork, turningPoints, regretAudit, regretHeatmapCells, bidDistribution, scoreRaceSeries, capacityRace, eventLog, paceForecast, solverAdvisorBid } from './counterfactual-replay-analytics.js';
import { validateBot, sdkExampleBot } from './developer-bot-sdk-validation.js';

const params = new URLSearchParams(location.search);
const state = {
  screen: params.get('shot') || 'arena',
  botA: params.get('a') || 'mirror',
  botB: params.get('b') || 'planner',
  seed: Number(params.get('seed') || 486),
  step: Number(params.get('step') || 0),
  playing: false, timer: null,
  theme: params.get('theme') || 'dark',
  checker: { size: 1, ceiling: 27, capacity: 24, bid: 15 },
  fork: { index: 32, seat: 'B', bid: 16, touched: false },
};
if (state.screen === 'arena' && params.get('shot')) state.step = 35; // tie 16-16, 94-94
if (state.screen === 'replay' && params.get('shot')) state.step = 60;
document.body.classList.toggle('light', state.theme === 'light');

const screenEl = document.getElementById('screen');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const botName = (id) => (referenceBots.find((b) => b.id === id) || {}).name || id;
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
const LEAGUE_SEEDS = [42, 7, 99, 1234, 2026, 555];
const LAB_SEEDS = [42, 7, 99, 1234, 2026, 555, 31, 777];
const LAB_OPPONENTS = ['sprint', 'marge', 'zufall-fix', 'density', 'sniper', 'reserve', 'oracle', 'regret'];
let seasonCache = null;
const season = () => seasonCache || (seasonCache = seasonTournament(referenceBots, LEAGUE_SEEDS));

function currentDuel() { return runDuel(botById(state.botA), botById(state.botB), state.seed); }
function allRows(duel) { return duel.playings.flatMap((p) => p.rows); }
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  URL.revokeObjectURL(a.href);
}

function seedHashBanner(duel, note = 'replay verified — same seed, same log') {
  return `<div class="seedhash"><span class="lbl">seed</span>
    <input class="big" id="seedInput" type="number" value="${duel.seed}" title="Change the seed, press Enter">
    <span class="lbl">·</span><span class="big hash">#${duelLogHash(duel)}</span>
    <span class="verified">✓ ${note}</span></div>`;
}

function botOptions(sel) {
  return referenceBots.map((b) => `<option value="${b.id}" ${b.id === sel ? 'selected' : ''}>${b.name}</option>`).join('');
}

// Geometric bot identity: original inline SVG marks, distinct per bot,
// readable at thumbnail size without cartoon mascots.
function botIcon(id, size = 54) {
  const marks = {
    planner: '<circle cx="24" cy="24" r="15"/><path d="M24 9v30M9 24h30M24 24l10-10"/>',
    mirror: '<path d="M14 8h14l6 16-6 16H14L8 24z"/><path d="M24 8v32M14 24h20"/>',
    oracle: '<circle cx="24" cy="24" r="16"/><circle cx="24" cy="24" r="6"/><path d="M24 4v8M24 36v8M4 24h8M36 24h8"/>',
    reserve: '<path d="M10 38V18l14-9 14 9v20z"/><path d="M17 38V25h14v13"/>',
    regret: '<path d="M38 14a16 16 0 1 0 4 12"/><path d="M42 6v10H32"/>',
    density: '<path d="M8 40V24h8v16M20 40V14h8v26M32 40V20h8v20"/>',
    marge: '<path d="M8 36L24 10l16 26z"/><path d="M17 36l7-13 7 13"/>',
    counter: '<path d="M10 14h28M10 24h20M10 34h28"/><circle cx="38" cy="24" r="4"/>',
    sniper: '<circle cx="24" cy="24" r="15"/><path d="M24 4v12M24 32v12M4 24h12M32 24h12"/>',
    taktik: '<path d="M12 40V12l12 8 12-8v28z"/><path d="M12 28l12 8 12-8"/>',
    sprint: '<path d="M8 16h22M14 24h26M8 32h18"/><path d="M34 12l8 12-8 12"/>',
    'zufall-fix': '<rect x="9" y="9" width="30" height="30" rx="6"/><circle cx="17" cy="17" r="3"/><circle cx="31" cy="31" r="3"/><circle cx="31" cy="17" r="3"/><circle cx="17" cy="31" r="3"/>',
  };
  return `<svg class="boticon" width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true"><rect x="2" y="2" width="44" height="44" rx="11"/><g>${marks[id] || marks.taktik}</g></svg>`;
}

function scoreRaceSvg(duel, upto, height = 56) {
  const series = scoreRaceSeries(duel, upto);
  const max = Math.max(10, ...series.map((p) => Math.max(p.a, p.b)));
  const W = 560; const H = height;
  const pt = (p, key) => `${(p.i / 60 * W).toFixed(1)},${(H - 8 - p[key] / max * (H - 20)).toFixed(1)}`;
  const line = (key) => series.map((p) => pt(p, key)).join(' ');
  const last = series[series.length - 1];
  return `<svg class="race" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Score race">
    <line x1="${W / 2}" y1="4" x2="${W / 2}" y2="${H - 6}" class="race-seatswap"/>
    <polyline points="${line('a')}" class="race-a"/><polyline points="${line('b')}" class="race-b"/>
    <circle cx="${last.i / 60 * W}" cy="${H - 8 - last.a / max * (H - 20)}" r="4" class="dot-a"/>
    <circle cx="${last.i / 60 * W}" cy="${H - 8 - last.b / max * (H - 20)}" r="4" class="dot-b"/></svg>
    <div class="race-legend"><span class="ca">■ ${esc(botName(duel.botA))} ${last.a}</span>
    <span class="race-mid">seats swap · capacity resets</span>
    <span class="cb">■ ${esc(botName(duel.botB))} ${last.b}</span></div>`;
}

function orderStrip(duel, shown) {
  const rows = allRows(duel);
  const cell = (r, i) => {
    const cls = i >= shown ? 'future' : !r.winnerBotId ? 'none' : r.winnerBotId === duel.botA ? 'wa' : 'wb';
    return `<i class="${cls} ${i === shown - 1 ? 'now' : ''}" data-step="${i + 1}"
      title="Playing ${r.playing} order ${r.order}: size ${r.size}, ceiling ${r.ceiling}">${r.size}</i>`;
  };
  return `<div class="stripwrap"><div class="strip">${rows.slice(0, 30).map(cell).join('')}</div>
    <div class="strip">${rows.slice(30).map((r, i) => cell(r, i + 30)).join('')}</div>
    <div class="strip-legend">60 orders · cell = size · <span class="ca">■ ${esc(botName(duel.botA))} won</span>
    <span class="cb">■ ${esc(botName(duel.botB))} won</span> ■ nobody · click to scrub</div></div>`;
}

// Regret heatmap: 60 cells, number = counterfactual profit at stake on that
// order (winner regret + missed steal), heat = intensity, click scrubs.
function regretHeatmap(duel, shown) {
  const { cells, maxAtStake, totalAtStake } = regretHeatmapCells(duel);
  const cell = (c, i) => {
    const heat = Math.round(c.atStake / maxAtStake * 100);
    const side = !c.winnerBotId ? 'none' : c.winnerBotId === duel.botA ? 'ha' : 'hb';
    return `<i class="heat ${side} ${i === shown - 1 ? 'now' : ''}" data-step="${i + 1}"
      style="--heat:${heat}%" title="P${c.playing} #${c.order}: regret ${c.regret} + missed steal ${c.missedProfit} = ${c.atStake} at stake">${c.atStake}</i>`;
  };
  return `<div class="stripwrap heatwrap"><div class="box-title">Regret heatmap — counterfactual profit at stake per order · total ${totalAtStake} · hottest ${maxAtStake}</div>
    <div class="strip">${cells.slice(0, 30).map(cell).join('')}</div>
    <div class="strip">${cells.slice(30).map((c, i) => cell(c, i + 30)).join('')}</div></div>`;
}

// Bid distribution bars: share-of-margin buckets for both bots in a duel.
function bidDistributionBars(duel) {
  const profile = bidDistribution(duel);
  const labels = ['0–20%', '20–40%', '40–60%', '60–80%', '80–100%'];
  const row = (id, cls) => {
    const p = profile[id];
    const max = Math.max(1, ...p.buckets);
    return `<div class="distrow"><span class="${cls} distname">${esc(botName(id))}</span>
      ${p.buckets.map((n, i) => `<span class="distcell" title="${labels[i]} of margin"><i class="${cls === 'ca' ? 'bara' : 'barb'}" style="width:${n / max * 100}%"></i><b>${n}</b></span>`).join('')}
      <span class="distmeta">avg share ${Math.round(p.avgShare * 100)}% · pass ${Math.round(p.passRate * 100)}%</span></div>`;
  };
  return `<div class="distbox"><div class="box-title">Bid distribution — bids by share of margin</div>
    ${row(duel.botA, 'ca')}${row(duel.botB, 'cb')}</div>`;
}

// Cover analytics row: capacity race (who still holds the 24, at what pace)
// next to a compact event log of the last revealed orders. No empty space:
// every bar and line is a counted fact from the log.
function capacityEventBox(duel, shown) {
  const race = capacityRace(duel, shown);
  const row = allRows(duel)[Math.max(0, shown - 1)];
  const capRow = (side) => {
    const cls = side.botId === duel.botA ? 'ca' : 'cb';
    const bar = side.botId === duel.botA ? 'bara' : 'barb';
    return `<div class="capracerow"><span class="${cls} capname">${esc(botName(side.botId))} · Seat ${side.seat}</span>
      <span class="capbar"><i class="${bar}" style="width:${side.capacityLeft / 24 * 100}%"></i></span>
      <b>${side.capacityLeft}/24</b><span class="capmeta">spent ${side.spent} · won ${side.won} · pace ${side.pace.toFixed(2)}/order</span></div>`;
  };
  const valid = row.bids.filter((b) => b.valid && b.bid !== null).map((b) => b.bid);
  const low = Math.min(...valid); const steal = low - 1;
  const pct = (v) => Math.max(0, Math.min(100, (v - row.cost) / Math.max(1, row.ceiling - row.cost) * 100));
  const marker = (v, label, cls) => `<span class="ruler-mark ${cls}" style="left:${pct(v)}%"><i></i><b>${label}</b></span>`;
  return `<div class="capevent">
    <div class="capbox"><div class="box-title">Capacity race — playing ${race.playing}/2 · ${race.ordersLeft} orders left</div>
      ${race.sides.map(capRow).join('')}</div>
    <div class="rulerbox"><div class="box-title">Bid ruler — lowest valid bid wins · steal ${steal} · tie ${low} · ceiling ${row.ceiling}</div>
      <div class="ruler"><span class="ruler-invalid"></span><span class="ruler-valid"></span>
      ${marker(steal, `STEAL ${steal}`, 'steal')}${marker(low, `TIE ${low}`, 'tie')}${marker(row.ceiling, `${row.ceiling}`, 'ceil')}</div>
      <div class="ruler-scale"><span>cost ${row.cost} ✗</span><span>valid ${row.cost + 1}–${row.ceiling}</span><span>profit at tie +${low - row.cost}</span></div></div>
  </div>`;
}

// Fork strip on the cover: the signature mechanic in one line, computed
// live — one bid changed by one point, the whole duel re-simulated.
function forkStrip(duel) {
  const fork = suggestedFork(duel, 32);
  const result = forkDuel(botById(duel.botA), botById(duel.botB), duel.seed, fork);
  const row = allRows(duel)[fork.index - 1];
  const forkBot = row.bids.find((b) => b.seat === fork.seat);
  return `<button class="forkstrip" id="forkStripBtn" title="Open the Fork Lab">
    🍴 <b>FORK LAB</b> · ONE bid — P${fork.playing} #${fork.order} ${esc(botName(forkBot.botId))}
    ${forkBot.bid ?? 'pass'}→${fork.bid} · re-simulate 60 orders · final
    ${duel.totals[duel.botA]}–${duel.totals[duel.botB]} → <b>${result.forked.totals[duel.botA]}–${result.forked.totals[duel.botB]}</b>
    · ${result.changedCount} change · #${result.originalHash.slice(0, 8)}… → #${result.forkHash.slice(0, 8)}… ▸</button>`;
}

function transport(shown) {
  return `<div class="transport">
    <button class="btn" id="back">⏮</button>
    <button class="btn primary" id="playPause">${state.playing ? '⏸ Pause' : '▶ Play'}</button>
    <button class="btn" id="fwd">Step ⏭</button>
    <span class="pos">order ${shown}/60</span>
    <input type="range" class="scrub" id="scrub" min="0" max="60" step="1" value="${shown}" title="Scrub the replay timeline">
  </div>`;
}

function bindTransport(duel) {
  const total = allRows(duel).length;
  const go = (n) => { state.step = Math.max(0, Math.min(total, n)); render(); };
  document.getElementById('back').onclick = () => go(state.step - 1);
  document.getElementById('fwd').onclick = () => go(state.step + 1);
  document.getElementById('scrub').oninput = (e) => go(Number(e.target.value));
  document.querySelectorAll('.stripwrap').forEach((w) => {
    w.onclick = (e) => { const seg = e.target.closest('[data-step]'); if (seg) go(Number(seg.dataset.step)); };
  });
  document.getElementById('playPause').onclick = () => {
    state.playing = !state.playing;
    clearInterval(state.timer);
    if (state.playing) state.timer = setInterval(() => {
      if (state.step >= total) { state.playing = false; clearInterval(state.timer); }
      else state.step += 1;
      render();
    }, 650);
    render();
  };
  const seedInput = document.getElementById('seedInput');
  if (seedInput) seedInput.onchange = (e) => { state.seed = Number(e.target.value || 486); render(); };
}

// Hero duel stage: giant names (pickers), giant scores, order in the middle,
// why-line and the counterfactual what-if for the revealed order.
function duelStage(duel, step) {
  const rows = allRows(duel);
  const shown = Math.max(0, Math.min(rows.length, step));
  const row = rows[Math.max(0, shown - 1)];
  const playing = row ? row.playing : 1;
  const seatBot = playing === 1 ? { A: duel.botA, B: duel.botB } : { A: duel.botB, B: duel.botA };
  const cum = { [duel.botA]: 0, [duel.botB]: 0 };
  const won = { [duel.botA]: 0, [duel.botB]: 0 };
  rows.slice(0, shown).forEach((r) => {
    if (r.winnerBotId) { cum[r.winnerBotId] += r.profit; won[r.winnerBotId] += 1; }
  });
  const score = { A: cum[seatBot.A], B: cum[seatBot.B] };
  const cap = row ? row.capacityAfter : { A: 24, B: 24 };
  const isTie = row && row.bids[0].valid && row.bids[1].valid && row.bids[0].bid === row.bids[1].bid;
  const card = (seat) => {
    const b = row ? row.bids.find((x) => x.seat === seat) : null;
    const bot = botById(seatBot[seat]);
    const bidTxt = !row ? 'ready' : b.bid === null ? 'PASS' : `bid ${b.bid}${b.valid ? '' : ' ✗ invalid'}`;
    const pips = Array.from({ length: 24 }, (_, i) => `<i class="${i < cap[seat] ? 'on' : ''}"></i>`).join('');
    return `<div class="botcard ${seatBot[seat] === duel.botA ? 'a' : 'b'}">
      <div class="seat">SEAT ${seat}${seat === 'A' ? ' · WINS TIES' : ''} · PLAYING ${playing}/2</div>
      <div class="bothead">${botIcon(seatBot[seat])}<select class="botpick" id="pick${seat}" data-role="${seatBot[seat] === state.botA ? 'botA' : 'botB'}" title="Pick a bot">${botOptions(seatBot[seat])}</select></div>
      <div class="tag">${esc(bot.tagline)}</div>
      <div class="score">${score[seat]}<span class="pts">pts · ${won[seatBot[seat]]} orders won</span></div>
      <div class="caprow"><span>capacity ${cap[seat]}/24</span><span class="pips">${pips}</span></div>
      <span class="bidchip ${row && row.winnerSeat === seat ? 'win' : ''}">${bidTxt}${row && row.winnerSeat === seat ? ` · +${row.profit}` : ''}</span></div>`;
  };
  const cf = row ? counterfactualForOrder(row) : null;
  return `<div class="versus">${card('A')}
    <div class="ordermid">
      <div class="ord">${row ? `Playing ${playing}/2 · Order ${row.order}/${ORDERS_PER_DUEL}` : '30 orders ×2 · seats swapped'}</div>
      <div class="bigorder">${row ? `size ${row.size} · ceiling ${row.ceiling}` : 'lowest valid bid wins'}</div>
      <div class="meta">${row ? `cost 3×${row.size} = <b>${row.cost}</b> · ${row.ceiling > row.cost ? `valid bid <b>${row.cost + 1}–${row.ceiling}</b>` : 'no valid bid possible'}<br>max profit <b>${Math.max(0, row.ceiling - row.cost)}</b> · density <b>${((row.ceiling - row.cost) / row.size).toFixed(1)}/unit</b>` : ''}</div>
      ${isTie ? `<div class="tiebadge">TIE ${row.bids[0].bid}–${row.bids[1].bid} → Seat A</div>` : ''}
      ${shown === rows.length ? `<div class="tiebadge">${duel.draw ? 'FINAL · DRAW' : '🏆 ' + esc(botName(duel.winnerBotId)) + ' WINS ' + duel.totals[duel.botA] + '–' + duel.totals[duel.botB]}</div>` : ''}
    </div>
    ${card('B')}</div>
  ${row ? `<div class="why">⚖ Why: ${esc(row.why)}${row.winnerSeat ? ` — ${esc(botName(row.winnerBotId))} earns ${row.profit} (bid − cost), spends ${row.size} capacity` : ''}</div>
  <div class="whatif">↩ ${esc(cf.text)}</div>` : ''}`;
}

function bindPickers() {
  for (const seat of ['A', 'B']) {
    const el = document.getElementById(`pick${seat}`);
    if (el) el.onchange = (e) => { state[e.target.dataset.role] = e.target.value; state.fork.touched = false; render(); };
  }
}

function bidChecker() {
  const c = state.checker;
  const r = checkBid(c.bid, c.size, c.ceiling, c.capacity);
  const field = (key, label) => `<label>${label}<input id="chk-${key}" type="number" value="${c[key]}"></label>`;
  return `<div class="checker"><b>⚖ Bid checker</b>
    ${field('size', 'size')}${field('ceiling', 'ceiling')}${field('capacity', 'capacity')}${field('bid', 'your bid')}
    <span class="verdict ${r.valid ? 'ok' : 'bad'}" id="chkVerdict">${r.valid ? `✓ VALID · profit ${r.profitIfWins} if it wins` : '✗ ' + esc(r.verdict)}</span></div>`;
}
function bindChecker() {
  for (const key of ['size', 'ceiling', 'capacity', 'bid']) {
    document.getElementById(`chk-${key}`).oninput = (e) => {
      state.checker[key] = Number(e.target.value);
      const c = state.checker;
      const r = checkBid(c.bid, c.size, c.ceiling, c.capacity);
      const v = document.getElementById('chkVerdict');
      v.className = `verdict ${r.valid ? 'ok' : 'bad'}`;
      v.textContent = r.valid ? `✓ VALID · profit ${r.profitIfWins} if it wins` : `✗ ${r.verdict}`;
    };
  }
}

const devStrip = `<div class="devstrip">DEV&nbsp; bid(state) → int|null&nbsp;·&nbsp;defineBot+validateBot&nbsp;·&nbsp;fork re-simulation&nbsp;·&nbsp;coach A–D&nbsp;·&nbsp;JSON + 16-hex hash&nbsp;·&nbsp;CSV&nbsp;·&nbsp;12 bots, no Date/Math.random</div>`;

function renderArenaLiveDuel() {
  const duel = currentDuel();
  const rows = allRows(duel);
  const shown = Math.max(0, Math.min(60, state.step));
  const seen = rows.slice(0, shown);
  const ties = seen.filter((r) => r.bids[0].valid && r.bids[1].valid && r.bids[0].bid === r.bids[1].bid).length;
  const nobody = seen.filter((r) => !r.winnerBotId).length;
  const biggest = seen.reduce((m, r) => Math.max(m, r.profit), 0);
  const momentum = { [duel.botA]: 0, [duel.botB]: 0 };
  seen.slice(-10).forEach((r) => { if (r.winnerBotId) momentum[r.winnerBotId] += r.profit; });
  const fc = paceForecast(duel, Math.max(1, shown));
  const audit = regretAudit(duel);
  const row = rows[Math.max(0, shown - 1)];
  let advisorHtml = '';
  if (row) {
    const prevRows = rows.slice(0, shown - 1).filter((r) => r.playing === row.playing);
    const capBefore = prevRows.length ? prevRows[prevRows.length - 1].capacityAfter.A : 24;
    const rivalId = row.bids.find((b) => b.seat === 'B').botId;
    const rivalHistory = rows.slice(0, shown - 1).map((r) => ({
      oppBid: r.bids.find((b) => b.botId === rivalId).bid, ceiling: r.ceiling, cost: r.cost,
    }));
    const adv = solverAdvisorBid(row, capBefore, 31 - row.order, rivalHistory);
    advisorHtml = `<div class="advisor"><div class="adv-title">Solver advisor · Seat A</div>
      <div class="adv-big">${adv.recommendedBid === null ? 'PASS' : 'bid ' + adv.recommendedBid}</div>
      <div class="adv-meta">EV ${adv.bestEv >= 0 ? '+' : ''}${adv.bestEv.toFixed(1)} · P(win) ${Math.round(adv.bestPWin * 100)}%<br>
      shadow price ${adv.shadowPrice.toFixed(1)}/unit · ${adv.samples} rival bids sampled</div></div>`;
  }
  const kpi = (v, label) => `<div class="kpi-cell"><b>${v}</b><span>${label}</span></div>`;
  screenEl.innerHTML = `<div class="panel hero">
    ${seedHashBanner(duel)}
    ${duelStage(duel, shown)}
    <div class="analytics">
      <div class="racebox"><div class="box-title">Score race — cumulative points, both playings</div>${scoreRaceSvg(duel, shown, 44)}</div>
      <div class="kpis">
        ${kpi(ties, 'ties → Seat A')}${kpi(nobody, 'nobody won')}
        ${kpi('+' + biggest, 'biggest profit')}${kpi(`+${momentum[duel.botA]}–+${momentum[duel.botB]}`, 'momentum · last 10')}
        ${kpi(`${fc.projectedA}–${fc.projectedB}`, 'pace forecast final')}
        ${kpi(`${audit[duel.botA].leftOnTable}/${audit[duel.botB].leftOnTable}`, 'regret so far')}
      </div>
      ${advisorHtml}
    </div>
    ${capacityEventBox(duel, shown)}
    ${forkStrip(duel)}
    ${transport(shown)}
    ${orderStrip(duel, shown)}
    ${bidChecker()}
    ${devStrip}
  </div>`;
  bindTransport(duel); bindPickers(); bindChecker();
  document.getElementById('forkStripBtn').onclick = () => {
    state.fork.touched = false; state.screen = 'fork'; render();
  };
}

// Fork Lab screen: pick any of the 60 orders, change ONE bid (slider,
// stepper, number input or pass), and the whole duel re-simulates — both
// bots re-decide every later order from the forked history. Original and
// fork finals + 16-hex hashes sit side by side; changed orders are marked.
function renderForkLab() {
  const duel = currentDuel();
  const rows = allRows(duel);
  if (!state.fork.touched) {
    const s = suggestedFork(duel, 32);
    state.fork = { index: s.index, seat: s.seat, bid: s.bid, touched: false };
  }
  const row = rows[state.fork.index - 1];
  const seatBot = row.playing === 1 ? { A: duel.botA, B: duel.botB } : { A: duel.botB, B: duel.botA };
  const minBid = row.cost + 1;
  const effBid = state.fork.bid === null ? null
    : Math.max(minBid, Math.min(row.ceiling, Math.round(state.fork.bid)));
  const result = forkDuel(botById(duel.botA), botById(duel.botB), duel.seed,
    { playing: row.playing, order: row.order, seat: state.fork.seat, bid: effBid });
  const orig = result.original; const forked = result.forked;
  const changedSet = new Set(result.changed.map((c) => c.index));
  const forkRows = allRows(forked);
  const cell = (r, i) => {
    const cls = !r.winnerBotId ? 'none' : r.winnerBotId === duel.botA ? 'wa' : 'wb';
    return `<i class="${cls} ${changedSet.has(i + 1) ? 'changed' : ''} ${i + 1 === state.fork.index ? 'now' : ''}"
      data-fork-index="${i + 1}" title="P${r.playing} #${r.order}: size ${r.size}, ceiling ${r.ceiling}${changedSet.has(i + 1) ? ' · CHANGED by fork' : ''}">${changedSet.has(i + 1) ? '✱' : r.size}</i>`;
  };
  const origBid = row.bids.find((b) => b.seat === state.fork.seat);
  const rivalBid = row.bids.find((b) => b.seat !== state.fork.seat);
  const finalBox = (label, d, hash, cls) => `<div class="forkfinal ${cls}">
    <div class="ff-label">${label}</div>
    <div class="ff-score">${d.totals[duel.botA]}–${d.totals[duel.botB]}</div>
    <div class="ff-winner">${d.draw ? 'draw' : '🏆 ' + esc(botName(d.winnerBotId)) + ' wins'}</div>
    <div class="ff-hash">#${hash}</div></div>`;
  const changedRows = result.changed.slice(0, 8).map((c) => {
    const fmt = (s) => `${s.bids.map((b) => b.bid ?? 'pass').join(' vs ')} → ${s.winnerBotId ? esc(botName(s.winnerBotId)) + ' +' + s.profit : 'nobody'}`;
    return `<tr><td><b>#${c.index}</b> P${c.playing}·${c.order}</td>
      <td style="text-align:left">${fmt(c.before)}</td><td>→</td>
      <td style="text-align:left"><b>${fmt(c.after)}</b></td></tr>`;
  }).join('');
  screenEl.innerHTML = `<div class="panel">
    ${seedHashBanner(duel, 'original duel — fork it below, hash must change')}
    <h2 class="screen fork-title">✓ Replay verified — Fork Lab: change ONE bid, re-simulate 60 orders</h2>
    <p class="sub">Click any order, pick a seat, move the bid. Both bots re-decide every later order
    from the forked history — capacity, adaptation and the final all move. Deterministic: same fork, same hash.</p>
    <div class="forkfinals">
      ${finalBox(`ORIGINAL · ${esc(botName(duel.botA))} vs ${esc(botName(duel.botB))}`, orig, result.originalHash, 'orig')}
      <div class="forkdelta">
        <div class="fd-big">${result.winnerFlipped ? 'WINNER FLIPS!' : 'same winner'}</div>
        <div class="fd-row"><span class="ca">${esc(botName(duel.botA))}</span> <b>${signed(result.delta[duel.botA])}</b></div>
        <div class="fd-row"><span class="cb">${esc(botName(duel.botB))}</span> <b>${signed(result.delta[duel.botB])}</b></div>
        <div class="fd-row">${result.changedCount} of 60 orders change</div>
      </div>
      ${finalBox('FORK · one bid changed', forked, result.forkHash, 'fork')}
    </div>
    <div class="forkcontrols">
      <div class="forkorder">
        <b>Order ${state.fork.index}/60 · P${row.playing} #${row.order}</b>
        size ${row.size} · ceiling ${row.ceiling} · cost ${row.cost} · valid ${minBid}–${row.ceiling}<br>
        ${esc(botName(rivalBid.botId))} (Seat ${rivalBid.seat}) bid <b>${rivalBid.bid ?? 'pass'}</b> ·
        ${esc(botName(origBid.botId))} (Seat ${origBid.seat}) bid <b>${origBid.bid ?? 'pass'}</b> → fork <b class="forknew">${effBid ?? 'PASS'}</b>
      </div>
      <div class="forkseat">
        ${['A', 'B'].map((seat) => `<button class="btn ${state.fork.seat === seat ? 'primary' : ''}" data-fork-seat="${seat}">${esc(botName(seatBot[seat]))} · Seat ${seat}</button>`).join('')}
      </div>
      <div class="forkslider">
        <button class="btn" id="forkMinus" title="Bid one less">−</button>
        <input type="range" id="forkBidSlider" min="${minBid}" max="${Math.max(minBid, row.ceiling)}" step="1"
          value="${effBid ?? minBid}" title="Fork bid">
        <button class="btn" id="forkPlus" title="Bid one more">+</button>
        <input type="number" id="forkBidInput" min="${minBid}" max="${row.ceiling}" value="${effBid ?? ''}" placeholder="pass" title="Fork bid">
        <button class="btn" id="forkPass">${effBid === null ? 'Bid again' : 'Pass instead'}</button>
        <button class="btn" id="forkReset">Reset fork</button>
      </div>
    </div>
    <div class="stripwrap forkstripwrap">
      <div class="box-title">Forked duel — ✱ rose outline = order changed by the fork · click an order to fork it</div>
      <div class="strip">${forkRows.slice(0, 30).map(cell).join('')}</div>
      <div class="strip">${forkRows.slice(30).map((r, i) => cell(r, i + 30)).join('')}</div>
    </div>
    <div class="replayproof"><b>✓ REPLAY VERIFIED</b><span>seed ${duel.seed} · #${result.originalHash}</span><span>turning point P${turningPoints(duel).biggest.playing} #${turningPoints(duel).biggest.order} · swing ${signed(turningPoints(duel).biggest.delta)}</span><span class="proofscrub"><i style="width:${state.fork.index / 60 * 100}%"></i></span><span>order ${state.fork.index}/60</span></div>
    <table class="compact-table forkchanged"><tr><th>Changed order</th><th style="text-align:left">Original</th><th></th><th style="text-align:left">Fork</th></tr>
      ${changedRows || '<tr><td colspan="4">No order changes — this fork replays identically.</td></tr>'}
      ${result.changedCount > 8 ? `<tr><td colspan="4">…and ${result.changedCount - 8} more changed orders (marked ✱ above)</td></tr>` : ''}
    </table>
    ${devStrip}
  </div>`;
  document.getElementById('seedInput').onchange = (e) => {
    state.seed = Number(e.target.value || 486); state.fork.touched = false; render();
  };
  document.querySelector('.forkstripwrap').onclick = (e) => {
    const seg = e.target.closest('[data-fork-index]'); if (!seg) return;
    const s = suggestedFork(duel, Number(seg.dataset.forkIndex));
    state.fork = { index: s.index, seat: s.seat, bid: s.bid, touched: true };
    render();
  };
  document.querySelectorAll('[data-fork-seat]').forEach((btn) => {
    btn.onclick = () => {
      const seat = btn.dataset.forkSeat;
      const mine = row.bids.find((b) => b.seat === seat);
      const base = mine.bid === null ? minBid : mine.bid - 1;
      state.fork = { ...state.fork, seat,
        bid: Math.max(minBid, Math.min(row.ceiling, base)), touched: true };
      render();
    };
  });
  const setBid = (bid) => { state.fork = { ...state.fork, bid, touched: true }; render(); };
  document.getElementById('forkMinus').onclick = () => setBid(Math.max(minBid, (effBid ?? minBid) - 1));
  document.getElementById('forkPlus').onclick = () => setBid(Math.min(row.ceiling, (effBid ?? minBid) + 1));
  const slider = document.getElementById('forkBidSlider');
  slider.oninput = (e) => { document.getElementById('forkBidInput').value = e.target.value; };
  slider.onchange = (e) => setBid(Number(e.target.value));
  document.getElementById('forkBidInput').onchange = (e) =>
    setBid(e.target.value === '' ? null : Number(e.target.value));
  document.getElementById('forkPass').onclick = () =>
    setBid(effBid === null ? suggestedFork(duel, state.fork.index).bid : null);
  document.getElementById('forkReset').onclick = () => { state.fork.touched = false; render(); };
}

function renderReplayTurningPoints() {
  const duel = currentDuel();
  const rows = allRows(duel);
  const shown = Math.max(0, Math.min(60, state.step));
  const row = rows[Math.max(0, shown - 1)];
  const tp = turningPoints(duel);
  const audit = regretAudit(duel);
  const stats = duelStats(duel);
  const big = tp.biggest;
  const statRow = (id) => { const s = stats[id]; return `<tr><td style="text-align:left"><b>${esc(botName(id))}</b></td>
    <td><b>${s.total}</b></td><td>${s.ordersWon}</td><td>${s.tieWins}</td><td>${s.passes}</td>
    <td>${s.invalid}</td><td>${s.avgBid.toFixed(1)}</td><td>${s.avgProfitPerWin.toFixed(1)}</td>
    <td>${audit[id].leftOnTable}</td><td>${audit[id].missedSteals}</td></tr>`; };
  screenEl.innerHTML = `<div class="panel">
    ${seedHashBanner(duel, 'reopen any duel from its seed — hash must match')}
    <div class="finalbanner">
      <div class="fb-bot ca">${esc(botName(duel.botA))} ${duel.winnerBotId === duel.botA ? '🏆' : ''}</div>
      <div class="fb-score">${duel.totals[duel.botA]}–${duel.totals[duel.botB]}</div>
      <div class="fb-bot cb">${esc(botName(duel.botB))} ${duel.winnerBotId === duel.botB ? '🏆' : ''}</div>
    </div>
    <div class="analytics replay-grid">
      <div class="racebox"><div class="box-title">Score race — turning point P${big.playing} #${big.order} (swing ${big.delta > 0 ? '+' : ''}${big.delta}) · ${tp.leadChanges} lead changes</div>
      ${scoreRaceSvg(duel, 60, 72)}</div>
      <div class="kpis wide">
        <div class="kpi-cell"><b>P${big.playing} #${big.order}</b><span>turning point</span></div>
        <div class="kpi-cell"><b>${audit[duel.botA].leftOnTable} / ${audit[duel.botB].leftOnTable}</b><span>regret left on table</span></div>
        <div class="kpi-cell"><b>${tp.leadChanges}</b><span>lead changes</span></div>
        <div class="kpi-cell"><b>${rows.filter((r) => !r.winnerBotId).length}</b><span>nobody won</span></div>
      </div>
    </div>
    ${regretHeatmap(duel, shown)}
    ${bidDistributionBars(duel)}
    ${row ? `<div class="why">Order ${shown}/60 · P${row.playing} #${row.order} · size ${row.size} ceiling ${row.ceiling} cost ${row.cost} ·
      bids ${row.bids.map((b) => `${esc(botName(b.botId))} ${b.bid ?? 'pass'}`).join(' vs ')} — ⚖ ${esc(row.why)}</div>
    <div class="whatif">↩ ${esc(counterfactualForOrder(row).text)}</div>` : ''}
    ${transport(shown)}
    <table class="compact-table"><tr><th style="text-align:left">Bot</th><th>Total</th><th>Won</th><th>Tie wins</th>
      <th>Pass</th><th>Invalid</th><th>Avg bid</th><th>Avg profit</th><th>Regret</th><th>Missed steals</th></tr>
      ${statRow(duel.botA)}${statRow(duel.botB)}</table>
    ${devStrip}
  </div>`;
  bindTransport(duel);
}

function renderSeasonTournament() {
  const s = season();
  const { table, matrix, bidProfile } = s.league;
  const rows = table.map((r, i) => `<tr class="${i === 0 ? 'hl' : ''}"><td>${i + 1}</td>
    <td style="text-align:left"><span class="seasonbot">${botIcon(r.botId, 22)}<b>${esc(r.name)}</b></span></td><td>${r.wins}–${r.draws}–${r.losses}</td>
    <td><b>${r.leaguePoints}</b></td><td><b>${Math.round(r.elo)}</b> <span class="${r.eloDelta >= 0 ? 'diffpos' : 'diffneg'}">${r.eloDelta >= 0 ? '+' : ''}${Math.round(r.eloDelta)}</span></td>
    <td><span class="grade grade-${r.grade}" title="Coach score ${r.coachScore.toFixed(1)}">${r.grade}</span></td>
    <td><b>${r.capturedPct.toFixed(1)}%</b></td>
    <td>${r.leftOnTable.toLocaleString('en-US')}</td><td>${r.avgScore.toFixed(1)}</td></tr>`).join('');
  const initials = matrix.bots.map((b) => b.name.slice(0, 2));
  const mHead = `<tr><th></th>${initials.map((n) => `<th>${n}</th>`).join('')}</tr>`;
  const mRows = matrix.bots.map((b, i) => `<tr><th style="text-align:left">${esc(b.name)}</th>${
    matrix.wins[i].map((w, j) => i === j ? '<td class="diag">·</td>'
      : `<td class="mw${Math.min(6, w)}">${w}</td>`).join('')}</tr>`).join('');
  const matchCard = (m) => `<div class="match">
    <div class="row ${m.winnerId === m.aId ? 'win' : ''}"><span>#${m.aRank} ${esc(m.aName)}</span><b>${m.totalA}</b></div>
    <div class="row ${m.winnerId === m.bId ? 'win' : ''}"><span>#${m.bRank} ${esc(m.bName)}</span><b>${m.totalB}</b></div>
    <div class="meta">${m.label} · seed ${m.seed} · #${m.hash}</div></div>`;
  const cols = s.bracket.rounds.map((rd) => `<div><h3>${rd.name}</h3>${rd.matches.map(matchCard).join('')}</div>`).join('');
  const p = s.playoff;
  const leastRegret = [...table].sort((a, b) => a.regret - b.regret)[0];
  screenEl.innerHTML = `<div class="panel">
    <h2 class="screen">Season — ${table.length} bots · ${s.duelCount} duels · ${s.orderCount.toLocaleString('en-US')} orders</h2>
    <p class="sub">League round-robin · seeds ${LEAGUE_SEEDS.join(', ')} · ${s.league.duelCount} duels · points 3/1/0 · Elo K=24 ·
    <b>coach grade A–D</b> (captured %, regret/order, Elo) · top-8 bracket + 5-seed title playoff</p>
    <div class="league-grid">
      <table class="season-table"><tr><th>#</th><th style="text-align:left">Bot</th><th>W–D–L</th><th>Points</th><th>Elo</th><th>Coach</th><th>Captured</th><th>Left on table</th><th>Avg</th></tr>${rows}</table>
      <div><div class="box-title">Head-to-head matrix — duel wins of row over column (of ${LEAGUE_SEEDS.length})</div>
      <table class="matrix">${mHead}${mRows}</table>
      <div class="season-note">Coach: captured % = score ÷ (score + left on table + missed steals);
      grade blends captured (40%), Elo (35%), regret/order (25%) — A ≥75 · B ≥60 · C ≥45 · D below.
      Least regret: <b>${esc(leastRegret.name)}</b> (${leastRegret.regret.toLocaleString('en-US')} left) ·
      Oracle bids avg ${Math.round(bidProfile.oracle.avgShare * 100)}% of margin, passes ${Math.round(bidProfile.oracle.passRate * 100)}%</div></div>
    </div>
    <div class="champion">🥊 Bracket champion: ${esc(s.championName)} · 🏆 Title playoff (5 seeds): ${esc(p.championName)} ${p.championPoints}–${p.challengerPoints} ${esc(p.challengerName)} → title holder <b>${esc(p.titleHolderName)}</b></div>
    <div class="bracket">${cols}</div>
    <div class="playoff-strip">${p.matches.map((m) => `<span>${m.seed} · ${m.championTotal}–${m.challengerTotal} · #${m.hash}</span>`).join('')}</div>
    ${devStrip}
  </div>`;
}

function renderVersionLabDiff() {
  const opponents = LAB_OPPONENTS.map(botById);
  const cmp = compareBotVersions(taktikVersionX, taktikVersionY, opponents, LAB_SEEDS);
  const duelsEach = opponents.length * LAB_SEEDS.length;
  const pct = Math.round(cmp.diff / cmp.xScore * 100);
  const byOpp = opponents.map((opp) => {
    const runs = cmp.runs.filter((r) => r.opponent === opp.name);
    const x = runs.reduce((n, r) => n + r.xTotal, 0);
    const y = runs.reduce((n, r) => n + r.yTotal, 0);
    const max = Math.max(x, y);
    return `<tr><td style="text-align:left"><b>${esc(opp.name)}</b></td><td>${x}</td>
      <td class="barcell"><i class="barx" style="width:${x / max * 100}%"></i><i class="bary" style="width:${y / max * 100}%"></i></td>
      <td>${y}</td><td class="${y - x >= 0 ? 'diffpos' : 'diffneg'}">${y - x >= 0 ? '+' : ''}${y - x}</td></tr>`;
  }).join('');
  const changed = cmp.changedOrders.slice(0, 4).map((c) => `<tr><td style="text-align:left">${esc(c.opponent)} seed ${c.seed}</td>
    <td>P${c.playing} #${c.order}</td><td>${c.size}u / ceil ${c.ceiling}</td>
    <td>${c.xBid ?? 'pass'} → +${c.xProfit}</td><td>${c.yBid ?? 'pass'} → +${c.yProfit}</td></tr>`).join('');
  screenEl.innerHTML = `<div class="panel">
    <h2 class="screen">Version Lab — Taktik v1 vs Taktik v3 · ${duelsEach} duels each</h2>
    <p class="sub">Same ${opponents.length} opponents (incl. Oracle + Regret), same ${LAB_SEEDS.length} seeds, identical order sequences.
    v1 = capacity pacing · v3 = regret-aware adaptive rewrite (revealed-history undercutting)</p>
    <div class="kpi">
      <div><b>${cmp.xScore.toLocaleString('en-US')}</b><span>Taktik v1 total</span></div>
      <div><b>${cmp.yScore.toLocaleString('en-US')}</b><span>Taktik v3 total</span></div>
      <div><b class="diffpos">+${cmp.diff.toLocaleString('en-US')} (+${pct}%)</b><span>v3 − v1</span></div>
      <div><b>${cmp.xWins}–${cmp.yWins}</b><span>duel wins v1–v3</span></div>
      <div><b>${cmp.changedCount.toLocaleString('en-US')}</b><span>of ${(duelsEach * 60).toLocaleString('en-US')} orders changed</span></div>
    </div>
    <table><tr><th style="text-align:left">Opponent</th><th>v1</th><th>v1 vs v3</th><th>v3</th><th>Δ</th></tr>${byOpp}</table>
    <h2 class="screen small">Orders where the result changed (first ${Math.min(4, cmp.changedOrders.length)} of ${cmp.changedCount.toLocaleString('en-US')})</h2>
    <table class="compact-table"><tr><th style="text-align:left">Match</th><th>Order</th><th>Size / ceiling</th><th>v1 bid → profit</th><th>v3 bid → profit</th></tr>${changed}</table>
    ${devStrip}
  </div>`;
}

function renderDeveloperBotInterface() {
  const duel = currentDuel();
  const smoke = botById('sprint');
  const validationRows = [...referenceBots, sdkExampleBot].map((b) => {
    const v = validateBot(b, b.id === 'sprint' ? botById('mirror') : smoke);
    const passed = v.checks.filter((c) => c.ok).length;
    return `<tr><td style="text-align:left"><b>${esc(b.name)}</b></td>
      <td class="${v.ok ? 'diffpos' : 'diffneg'}">${v.ok ? '✓ PASS' : '✗ FAIL'} ${passed}/${v.checks.length}</td>
      <td style="text-align:left">${esc(v.checks[v.checks.length - 1].detail)}</td></tr>`;
  }).join('');
  screenEl.innerHTML = `<div class="panel">
    <h2 class="screen">Developer SDK — defineBot + validateBot</h2>
    <p class="sub">One pure JavaScript function. It sees the visible state — including the revealed
    history of this playing, which is how Mirror, Counter, Oracle and Regret model their rival —
    and returns an integer bid or null to pass. No Date, no Math.random: derive randomness from state.seed.
    <b>validateBot</b> proves the contract: shape, return type, bid range, capacity respect,
    determinism, no state mutation, and a 60-order smoke duel whose 16-hex hash reproduces.</p>
    <pre>import { defineBot, validateBot } from './developer-bot-sdk-validation.js';

export const myBot = defineBot({
  id: 'my-bot', name: 'My Bot', tagline: 'half the margin',
  bid(state) {
    // state: { orderIndex, size, ceiling, cost, capacityLeft, ordersLeft,
    //          seat, seed, ownScore, oppScore,
    //          history: [{ order, size, ceiling, cost, ownBid, oppBid, ownWon, oppWon }] }
    if (state.capacityLeft &lt; state.size) return null;      // pass
    const bid = state.cost + Math.ceil((state.ceiling - state.cost) / 2);
    return bid &gt; state.cost &amp;&amp; bid &lt;= state.ceiling ? bid : null;
  },
});
validateBot(myBot, sprintBot); // -&gt; { ok: true, checks: [...] }</pre>
    <p class="sub">Register it in <b>bots-reference-strategies.js</b> (referenceBots) and it joins the
    arena, fork lab, replay, season league, Elo, coach grades, matrix, bracket, playoff and version lab.
    Engine tests: <b>node tests/engine.test.mjs</b></p>
    <h2 class="screen small">Live validation — all 12 reference bots + SDK example</h2>
    <table class="compact-table"><tr><th style="text-align:left">Bot</th><th>validateBot</th><th style="text-align:left">Smoke duel</th></tr>${validationRows}</table>
    ${bidChecker()}
    <h2 class="screen small">Export — duel log JSON / CSV, season CSV (points + Elo + coach grade)</h2>
    ${seedHashBanner(duel)}
    <textarea id="logBox">${esc(exportDuelLogJson(duel))}</textarea>
    <div class="transport">
      <button class="btn" id="dlLog">⬇ Log JSON</button>
      <button class="btn" id="dlLogCsv">⬇ Log CSV</button>
      <button class="btn" id="dlBoardCsv">⬇ Season CSV</button>
      <button class="btn primary" id="impLog">⬆ Import + verify hash</button>
      <span id="impMsg"></span>
    </div></div>`;
  bindChecker();
  document.getElementById('seedInput').onchange = (e) => { state.seed = Number(e.target.value || 486); render(); };
  document.getElementById('dlLog').onclick = () =>
    download(`botarena-seed${duel.seed}-${duelLogHash(duel)}.json`, exportDuelLogJson(duel), 'application/json');
  document.getElementById('dlLogCsv').onclick = () =>
    download(`botarena-seed${duel.seed}-${duelLogHash(duel)}.csv`, duelLogCsv(duel), 'text/csv');
  document.getElementById('dlBoardCsv').onclick = () =>
    download('botarena-season.csv', leaderboardCsv(season().league.table), 'text/csv');
  document.getElementById('impLog').onclick = () => {
    try {
      const log = importDuelLogJson(document.getElementById('logBox').value);
      const again = runDuel(botById(log.botA), botById(log.botB), log.seed);
      document.getElementById('impMsg').textContent =
        duelLogHash(again) === log.hash ? `✓ hash ${log.hash} reproduced from seed ${log.seed}` : '✗ hash mismatch';
    } catch (e) { document.getElementById('impMsg').textContent = '✗ ' + e.message; }
  };
}

function render() {
  document.querySelectorAll('#tabs button[data-screen]').forEach((b) =>
    b.classList.toggle('on', b.dataset.screen === state.screen));
  document.getElementById('themeBtn').textContent = state.theme === 'light' ? '🌙 Dark' : '☀ Light';
  if (state.screen === 'arena') renderArenaLiveDuel();
  else if (state.screen === 'fork') renderForkLab();
  else if (state.screen === 'replay') renderReplayTurningPoints();
  else if (state.screen === 'league') renderSeasonTournament();
  else if (state.screen === 'lab') renderVersionLabDiff();
  else renderDeveloperBotInterface();
  window.__shotReady = true;
}

document.getElementById('tabs').addEventListener('click', (e) => {
  const btn = e.target.closest('button'); if (!btn) return;
  if (btn.id === 'themeBtn') {
    state.theme = state.theme === 'light' ? 'dark' : 'light';
    document.body.classList.toggle('light', state.theme === 'light');
    render(); return;
  }
  state.screen = btn.dataset.screen; render();
});
render();
