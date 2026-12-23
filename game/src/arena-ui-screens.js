// Arena / Replay / Leaderboard+Bracket / Version Lab / Developer screens.
// Every screen is driven by the real sealed-bid engine — no hard-coded results.
import { runDuel, checkBid, ORDERS_PER_DUEL } from './duel-engine-sealed-bid.js';
import { referenceBots, botById, taktikVersionX, taktikVersionY } from './bots-reference-strategies.js';
import { duelLogHash, exportDuelLogJson, importDuelLogJson, duelStats, leaderboardCsv, duelLogCsv } from './replay-log-hash-export-import.js';
import { roundRobinLeaderboard, compareBotVersions, knockoutBracket } from './leaderboard-and-version-diff.js';

const params = new URLSearchParams(location.search);
const state = {
  screen: params.get('shot') || 'arena',
  botA: params.get('a') || 'pasar',
  botB: params.get('b') || 'taktik',
  seed: Number(params.get('seed') || 42),
  step: Number(params.get('step') || 0), // rows revealed, 0..60
  playing: false, timer: null,
  theme: params.get('theme') || 'dark',
  checker: { size: 3, ceiling: 20, capacity: 24, bid: 12 },
};
if (state.screen === 'arena' && params.get('shot')) state.step = 31; // playing 2, tie bid 12, score 65–57
if (state.screen === 'replay' && params.get('shot')) state.step = 60; // final + stats
document.body.classList.toggle('light', state.theme === 'light');

const screenEl = document.getElementById('screen');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const botName = (id) => (referenceBots.find((b) => b.id === id) || {}).name || id;
const LEAGUE_SEEDS = [42, 7, 99, 1234, 2026];

function currentDuel() { return runDuel(botById(state.botA), botById(state.botB), state.seed); }
function allRows(duel) { return duel.playings.flatMap((p) => p.rows); }
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  URL.revokeObjectURL(a.href);
}

function seedHashBanner(duel) {
  return `<div class="seedhash"><span class="lbl">Seed</span>
    <input class="big" id="seedInput" type="number" value="${duel.seed}" title="Change the seed, press Enter">
    <span class="lbl">Log hash</span><span class="big">#${duelLogHash(duel)}</span></div>`;
}

function botOptions(sel) {
  return referenceBots.map((b) => `<option value="${b.id}" ${b.id === sel ? 'selected' : ''}>${b.name}</option>`).join('');
}

// Hero stage shared by Arena + Replay: two big bot cards (the name is the
// bot picker), order in the middle, why-line, transport + timeline scrub.
function duelStage(duel, step) {
  const rows = allRows(duel);
  const shown = Math.max(0, Math.min(rows.length, step));
  const row = rows[Math.max(0, shown - 1)];
  const playing = row ? row.playing : 1;
  const seatBot = playing === 1 ? { A: duel.botA, B: duel.botB } : { A: duel.botB, B: duel.botA };
  const cum = { [duel.botA]: 0, [duel.botB]: 0 };
  rows.slice(0, shown).forEach((r) => { if (r.winnerBotId) cum[r.winnerBotId] += r.profit; });
  const score = { A: cum[seatBot.A], B: cum[seatBot.B] };
  const cap = row ? row.capacityAfter : { A: 24, B: 24 };
  const isTie = row && row.bids[0].valid && row.bids[1].valid && row.bids[0].bid === row.bids[1].bid;
  const card = (seat, cls) => {
    const b = row ? row.bids.find((x) => x.seat === seat) : null;
    const bot = botById(seatBot[seat]);
    const bidTxt = !row ? 'ready' : b.bid === null ? 'PASS' : `bid ${b.bid}${b.valid ? '' : ' ✗'}`;
    return `<div class="botcard ${cls}">
      <div class="seat">SEAT ${seat}${seat === 'A' ? ' · WINS TIES' : ''}</div>
      <select class="botpick" id="pick${seat}" data-role="${seatBot[seat] === state.botA ? 'botA' : 'botB'}" title="Pick a bot">${botOptions(seatBot[seat])}</select>
      <div class="tag">${esc(bot.tagline)}</div>
      <div class="score">${score[seat]}</div>
      <div class="cap">capacity ${cap[seat]} / 24</div>
      <div class="capbar"><i style="width:${cap[seat] / 24 * 100}%"></i></div>
      <span class="bidchip ${row && row.winnerSeat === seat ? 'win' : ''}">${bidTxt}${row && row.winnerSeat === seat ? ` · +${row.profit}` : ''}</span></div>`;
  };
  const strip = rows.map((r, i) => {
    const cls = i >= shown ? 'future' : r.winnerSeat === 'A' ? 'wa' : r.winnerSeat === 'B' ? 'wb' : 'none';
    return `<i class="${cls} ${i === shown - 1 ? 'now' : ''}" data-step="${i + 1}" title="Playing ${r.playing} order ${r.order}"></i>`;
  }).join('');
  return `${seedHashBanner(duel)}
  <div class="versus">${card('A', 'a')}
    <div class="ordermid">
      <div class="ord">${row ? `Playing ${playing}/2<br>Order ${row.order}/${ORDERS_PER_DUEL}` : '30 orders ×2<br>seats swapped'}</div>
      <div class="meta">${row ? `size <b>${row.size}</b> · ceiling <b>${row.ceiling}</b><br>cost 3×${row.size} = <b>${row.cost}</b><br>${row.ceiling > row.cost ? `valid bid <b>${row.cost + 1}–${row.ceiling}</b>` : 'no valid bid possible'}` : 'lowest valid bid wins'}</div>
      ${isTie ? `<div class="tiebadge">TIE ${row.bids[0].bid}–${row.bids[1].bid} → Seat A</div>` : ''}
      ${shown === rows.length ? `<div class="tiebadge">${duel.draw ? 'FINAL · DRAW' : '🏆 ' + esc(botName(duel.winnerBotId)) + ' WINS'}</div>` : ''}
    </div>
    ${card('B', 'b')}</div>
  ${row ? `<div class="why">⚖ ${esc(row.why)}${row.winnerSeat ? ` — ${esc(botName(row.winnerBotId))} earns ${row.profit}` : ''}</div>` : ''}
  <div class="transport">
    <button class="btn" id="back">⏮</button>
    <button class="btn primary" id="playPause">${state.playing ? '⏸ Pause' : '▶ Play'}</button>
    <button class="btn" id="fwd">Step ⏭</button>
    <span class="pos">order ${shown}/60</span>
    <input type="range" class="scrub" id="scrub" min="0" max="60" step="1" value="${shown}" title="Scrub the replay timeline">
  </div>
  <div class="strip" id="strip">${strip}</div>`;
}

function bindStage(duel) {
  const rows = allRows(duel).length;
  const go = (n) => { state.step = Math.max(0, Math.min(rows, n)); render(); };
  document.getElementById('back').onclick = () => go(state.step - 1);
  document.getElementById('fwd').onclick = () => go(state.step + 1);
  document.getElementById('scrub').oninput = (e) => go(Number(e.target.value));
  document.getElementById('strip').onclick = (e) => {
    const seg = e.target.closest('[data-step]'); if (seg) go(Number(seg.dataset.step));
  };
  document.getElementById('playPause').onclick = () => {
    state.playing = !state.playing;
    clearInterval(state.timer);
    if (state.playing) state.timer = setInterval(() => {
      if (state.step >= rows) { state.playing = false; clearInterval(state.timer); }
      else state.step += 1;
      render();
    }, 650);
    render();
  };
  for (const seat of ['A', 'B']) {
    document.getElementById(`pick${seat}`).onchange = (e) => {
      state[e.target.dataset.role] = e.target.value; render();
    };
  }
  document.getElementById('seedInput').onchange = (e) => {
    state.seed = Number(e.target.value || 42); render();
  };
}

// Rules fidelity, live: type any bid, see exactly which rule passes/fails.
function bidChecker() {
  const c = state.checker;
  const r = checkBid(c.bid, c.size, c.ceiling, c.capacity);
  const field = (key, label) => `<label>${label}<input id="chk-${key}" type="number" value="${c[key]}"></label>`;
  return `<div class="checker"><b>⚖ Bid checker</b>
    ${field('size', 'size')}${field('ceiling', 'ceiling')}${field('capacity', 'capacity')}${field('bid', 'your bid')}
    <span class="verdict ${r.valid ? 'ok' : 'bad'}" id="chkVerdict" title="${esc(r.verdict)}">${r.valid ? `✓ VALID · profit ${r.profitIfWins} if it wins` : '✗ ' + esc(r.verdict)}</span></div>`;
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
      v.title = r.verdict;
    };
  }
}

function renderArena(replayMode) {
  const duel = currentDuel();
  let extra = '';
  if (replayMode) {
    const stats = duelStats(duel);
    const rowFor = (id) => { const s = stats[id]; return `<tr><td style="text-align:left"><b>${esc(botName(id))}</b></td>
      <td><b>${s.total}</b></td><td>${s.ordersWon}</td><td>${s.tieWins}</td><td>${s.passes}</td>
      <td>${s.invalid}</td><td>${s.avgBid.toFixed(1)}</td><td>${s.avgProfitPerWin.toFixed(1)}</td><td>${s.capacityUsed}/48</td></tr>`; };
    extra = `<h2 class="screen" style="font-size:23px;margin-top:10px">Bid statistics — scrub above, same seed = same duel — this duel</h2>
      <table><tr><th style="text-align:left">Bot</th><th>Total</th><th>Orders won</th><th>Tie wins</th>
      <th>Passes</th><th>Invalid</th><th>Avg bid</th><th>Avg profit/win</th><th>Capacity used</th></tr>
      ${rowFor(duel.botA)}${rowFor(duel.botB)}</table>`;
  }
  screenEl.innerHTML = `<div class="panel${replayMode ? ' compact' : ''}">
    ${duelStage(duel, state.step)}
    ${replayMode ? extra : bidChecker()}
  </div>`;
  bindStage(duel);
  if (!replayMode) bindChecker();
}

function renderLeague() {
  const table = roundRobinLeaderboard(referenceBots, LEAGUE_SEEDS);
  const duels = table.reduce((n, r) => n + r.played, 0) / 2;
  const rows = table.map((r, i) => `<tr class="${i === 0 ? 'hl' : ''}"><td>${i + 1}</td>
    <td style="text-align:left"><b>${esc(r.name)}</b></td><td>${r.played}</td><td>${r.wins}</td>
    <td>${r.draws}</td><td>${r.losses}</td><td><b>${r.leaguePoints}</b></td><td>${r.avgScore.toFixed(1)}</td></tr>`).join('');
  const bracket = knockoutBracket(table.map((r) => botById(r.botId)));
  const matchCard = (m) => `<div class="match">
    <div class="row ${m.winnerId === m.aId ? 'win' : ''}"><span>#${m.aRank} ${esc(m.aName)}</span><b>${m.totalA}</b></div>
    <div class="row ${m.winnerId === m.bId ? 'win' : ''}"><span>#${m.bRank} ${esc(m.bName)}</span><b>${m.totalB}</b></div>
    <div class="meta">${m.label} · seed ${m.seed} · #${m.hash}${m.note ? ' · ' + esc(m.note) : ''}</div></div>`;
  const cols = bracket.rounds.map((rd, i) => `<div><h3>${rd.name}</h3>
    ${i === 0 ? `<div class="match"><div class="row win"><span>#1 ${esc(bracket.byeName)}</span><b>bye</b></div><div class="meta">top seed rests</div></div>` : ''}
    ${rd.matches.map(matchCard).join('')}
    ${i === 2 ? `<div class="champion">🏆 Champion: ${esc(bracket.championName)}</div>` : ''}</div>`).join('');
  screenEl.innerHTML = `<div class="panel league">
    <h2 class="screen">🏆 Leaderboard — 7 bots, ${duels} duels, ${(duels * 60).toLocaleString('en-US')} orders</h2>
    <p class="sub">Round-robin, seeds ${LEAGUE_SEEDS.join(', ')}, both seat orders in every duel · points 3 win / 1 draw · Cermin is the adaptive bot</p>
    <table><tr><th>#</th><th style="text-align:left">Bot</th><th>Played</th><th>W</th><th>D</th><th>L</th><th>Points</th><th>Avg score</th></tr>${rows}</table>
    <h2 class="screen" style="font-size:24px;margin-top:10px">🥊 Knockout bracket — seeded from this table</h2>
    <div class="bracket">${cols}</div>
  </div>`;
}

function renderLab() {
  const opponents = [botById('sprint'), botById('marge'), botById('pasar')];
  const seeds = [42, 7, 99];
  const cmp = compareBotVersions(taktikVersionX, taktikVersionY, opponents, seeds);
  const runRows = cmp.runs.map((r) => `<tr><td style="text-align:left">${esc(r.opponent)}</td><td>${r.seed}</td>
    <td>${r.xTotal}</td><td>${r.yTotal}</td>
    <td class="${r.yTotal - r.xTotal >= 0 ? 'diffpos' : 'diffneg'}">${r.yTotal - r.xTotal >= 0 ? '+' : ''}${r.yTotal - r.xTotal}</td></tr>`).join('');
  const changed = cmp.changedOrders.slice(0, 4).map((c) => `<tr><td style="text-align:left">${esc(c.opponent)} seed ${c.seed}</td>
    <td>P${c.playing} #${c.order}</td><td>${c.size}u / ceil ${c.ceiling}</td>
    <td>${c.xBid ?? 'pass'} → +${c.xProfit}</td><td>${c.yBid ?? 'pass'} → +${c.yProfit}</td></tr>`).join('');
  screenEl.innerHTML = `<div class="panel">
    <h2 class="screen">🧪 Version Lab — Taktik X vs Taktik Y</h2>
    <p class="sub">Same three opponents, same seeds (${seeds.join(', ')}), identical order sequences. Y claims a richer margin share and guards capacity late.</p>
    <div class="kpi"><div><b>${cmp.xScore}</b><span>Taktik X total</span></div>
    <div><b>${cmp.yScore}</b><span>Taktik Y total</span></div>
    <div><b class="${cmp.diff >= 0 ? 'diffpos' : 'diffneg'}">${cmp.diff >= 0 ? '+' : ''}${cmp.diff}</b><span>Y − X (honest: Y not better yet)</span></div>
    <div><b>${cmp.xWins}–${cmp.yWins}</b><span>duel wins X–Y</span></div></div>
    <table><tr><th style="text-align:left">Opponent</th><th>Seed</th><th>X</th><th>Y</th><th>Δ</th></tr>${runRows}</table>
    <h2 class="screen" style="font-size:24px;margin-top:14px">Orders where the result changed</h2>
    <table><tr><th style="text-align:left">Match</th><th>Order</th><th>Size / ceiling</th><th>X bid → profit</th><th>Y bid → profit</th></tr>${changed}</table>
  </div>`;
}

function renderDev() {
  const duel = currentDuel();
  screenEl.innerHTML = `<div class="panel">
    <h2 class="screen">🛠 Developer — add your own bot</h2>
    <p class="sub">One JavaScript function. It sees the visible state — including the revealed
    history of this playing, which is how the adaptive Cermin bot mirrors its rival — and
    returns an integer bid or null to pass. No Date, no Math.random: derive randomness from state.seed.</p>
    <pre>export const myBot = {
  id: 'my-bot', name: 'My Bot',
  bid(state) {
    // state: { orderIndex, size, ceiling, cost, capacityLeft, ordersLeft,
    //          seat, seed, ownScore, oppScore,
    //          history: [{ order, size, ceiling, cost, ownBid, oppBid, ownWon, oppWon }] }
    if (state.capacityLeft &lt; state.size) return null;      // pass
    const bid = state.cost + Math.ceil((state.ceiling - state.cost) / 2);
    return bid &gt; state.cost &amp;&amp; bid &lt;= state.ceiling ? bid : null;
  },
};</pre>
    <p class="sub">Register it in <b>bots-reference-strategies.js</b> (referenceBots) and it joins the
    arena, replay, leaderboard, bracket and version lab. Engine tests: <b>node tests/engine.test.mjs</b></p>
    <h2 class="screen" style="font-size:24px">Export — duel log JSON / CSV, leaderboard CSV</h2>
    ${seedHashBanner(duel)}
    <textarea id="logBox">${esc(exportDuelLogJson(duel))}</textarea>
    <div class="transport">
      <button class="btn" id="dlLog">⬇ Log JSON</button>
      <button class="btn" id="dlLogCsv">⬇ Log CSV</button>
      <button class="btn" id="dlBoardCsv">⬇ Leaderboard CSV</button>
      <button class="btn primary" id="impLog">⬆ Import + verify hash</button>
      <span id="impMsg"></span>
    </div></div>`;
  document.getElementById('seedInput').onchange = (e) => { state.seed = Number(e.target.value || 42); render(); };
  document.getElementById('dlLog').onclick = () =>
    download(`botarena-seed${duel.seed}-${duelLogHash(duel)}.json`, exportDuelLogJson(duel), 'application/json');
  document.getElementById('dlLogCsv').onclick = () =>
    download(`botarena-seed${duel.seed}-${duelLogHash(duel)}.csv`, duelLogCsv(duel), 'text/csv');
  document.getElementById('dlBoardCsv').onclick = () =>
    download('botarena-leaderboard.csv', leaderboardCsv(roundRobinLeaderboard(referenceBots, LEAGUE_SEEDS)), 'text/csv');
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
  if (state.screen === 'arena') renderArena(false);
  else if (state.screen === 'replay') renderArena(true);
  else if (state.screen === 'league') renderLeague();
  else if (state.screen === 'lab') renderLab();
  else renderDev();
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
