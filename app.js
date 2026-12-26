const TARGET_SCORE = 200;
const STORAGE_KEY = 'flip7-rechner-state-v1';
const FLIP7_BONUS = 15;
const MAX_SCORE_DIGITS = 3;
const ARCHIVE_PREVIEW_COUNT = 5;
const MAX_KNOWN_PLAYERS = 12;

// Line colors in a fixed, colorblind-checked order. Past eight players the hues repeat with a dash pattern.
const PLAYER_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const PLAYER_DASHES = [[], [7, 4], [2, 3]];

// App state, mirrored to localStorage on every render.
const state = {
  gameId: crypto.randomUUID(),
  // Time of the last score change, shown as the date of the game in the archive.
  playedAt: Date.now(),
  players: [],
  rounds: [
    {
      id: crypto.randomUUID(),
      scores: {},
    },
  ],
  wins: {},
  // Earlier games: { id, playedAt, players, rounds, winnerIds, winCounted }.
  // rounds holds plain score arrays in player order; no winnerIds means the game is still open.
  archive: [],
};

let scoreChart;
let gameDialogChart;
let gameDialogId = null;
let showFullArchive = false;
let prevGameOver = false;

// Replacing the table removes the focused input, which makes the browser fire "change" in the middle of a render.
let isRendering = false;

// Score cell being edited with the on-screen pad: { roundId, playerId, digits, bonus, fresh } or null.
let pad = null;

const el = {
  playerForm: document.getElementById('playerForm'),
  playerNameInput: document.getElementById('playerNameInput'),
  playersDetails: document.getElementById('playersDetails'),
  playersList: document.getElementById('playersList'),
  playersCount: document.getElementById('playersCount'),
  tableHead: document.getElementById('tableHead'),
  tableWrap: document.getElementById('tableWrap'),
  pad: document.getElementById('pad'),
  padName: document.getElementById('padName'),
  padMeta: document.getElementById('padMeta'),
  padValue: document.getElementById('padValue'),
  padBonus: document.getElementById('padBonus'),
  padNext: document.getElementById('padNext'),
  roundsCard: document.getElementById('roundsCard'),
  roundsActions: document.getElementById('roundsActions'),
  roundsThead: document.getElementById('roundsThead'),
  roundsTbody: document.getElementById('roundsTbody'),
  roundsTfoot: document.getElementById('roundsTfoot'),
  rankingList: document.getElementById('rankingList'),
  statusText: document.getElementById('statusText'),
  restartFromRankingBtn: document.getElementById('restartFromRankingBtn'),
  appDialog: document.getElementById('appDialog'),
  appDialogEyebrow: document.getElementById('appDialogEyebrow'),
  appDialogTitle: document.getElementById('appDialogTitle'),
  appDialogMessage: document.getElementById('appDialogMessage'),
  appDialogCancel: document.getElementById('appDialogCancel'),
  appDialogConfirm: document.getElementById('appDialogConfirm'),
  renameDialog: document.getElementById('renameDialog'),
  renamePlayerInput: document.getElementById('renamePlayerInput'),
  renameCancelBtn: document.getElementById('renameCancelBtn'),
  renameSaveBtn: document.getElementById('renameSaveBtn'),
  restartDialog: document.getElementById('restartDialog'),
  restartDialogMessage: document.getElementById('restartDialogMessage'),
  restartCancelBtn: document.getElementById('restartCancelBtn'),
  restartNoWinBtn: document.getElementById('restartNoWinBtn'),
  restartWithWinBtn: document.getElementById('restartWithWinBtn'),
  winsList: document.getElementById('winsList'),
  resetWinsBtn: document.getElementById('resetWinsBtn'),
  resetAllDataBtn: document.getElementById('resetAllDataBtn'),
  scoreChartCanvas: document.getElementById('scoreChart'),
  impressumMail: document.getElementById('impressumMail'),
  datenschutzMail: document.getElementById('datenschutzMail'),
  knownPlayers: document.getElementById('knownPlayers'),
  knownPlayersList: document.getElementById('knownPlayersList'),
  archiveList: document.getElementById('archiveList'),
  archiveMoreBtn: document.getElementById('archiveMoreBtn'),
  gameDialog: document.getElementById('gameDialog'),
  gameDialogStatus: document.getElementById('gameDialogStatus'),
  gameDialogTitle: document.getElementById('gameDialogTitle'),
  gameDialogRanking: document.getElementById('gameDialogRanking'),
  gameDialogNote: document.getElementById('gameDialogNote'),
  gameResumeBtn: document.getElementById('gameResumeBtn'),
  gameRematchBtn: document.getElementById('gameRematchBtn'),
  gameDeleteBtn: document.getElementById('gameDeleteBtn'),
  gameCloseBtn: document.getElementById('gameCloseBtn'),
  gameDialogCanvas: document.getElementById('gameDialogChart'),
  legalDialog: document.getElementById('legalDialog'),
  legalDialogOpenBtn: document.getElementById('legalDialogOpenBtn'),
  legalDialogCloseBtn: document.getElementById('legalDialogCloseBtn'),
};

let dialogResolver;
let renameResolver;
let restartResolver;
const mobilePlayersQuery = window.matchMedia('(max-width: 640px)');
// Touch input uses the on-screen pad, mouse and keyboard type straight into the cell.
let usePad = window.matchMedia('(pointer: coarse)').matches;

function initImpressumMail() {
  const user = 'j-mann';
  const domain = 'mail.de';
  const address = `${user}@${domain}`;

  for (const link of [el.impressumMail, el.datenschutzMail]) {
    if (!link) {
      continue;
    }

    link.href = `mailto:${address}`;
    link.textContent = address;
  }
}

function syncPlayersDetailsMode() {
  if (!mobilePlayersQuery.matches) {
    el.playersDetails.open = true;
  }
}

// ---------- Data Factory ----------

// Returning players keep their id, name spelling and, if still free, their color.
function createPlayer(name) {
  const known = findKnownPlayers().find((entry) => entry.name.toLowerCase() === name.toLowerCase());
  const isFree = (key) => known?.[key] !== undefined && !state.players.some((player) => player[key] === known[key]);

  return {
    id: isFree('id') ? known.id : crypto.randomUUID(),
    name: known?.name ?? name,
    color: isFree('color') ? known.color : nextFreeColor(state.players),
  };
}

// The color slot is stored per player so removing someone never recolors the others.
function nextFreeColor(players) {
  const used = new Set(players.map((player) => player.color));
  let slot = 0;
  while (used.has(slot)) {
    slot += 1;
  }

  return slot;
}

function playerColor(player) {
  return PLAYER_COLORS[player.color % PLAYER_COLORS.length];
}

function createRound() {
  return createRoundForPlayers(state.players);
}

function normalizePlayerName(name) {
  return name.trim().replace(/\s+/g, ' ');
}

// Ensures score values are always non-negative integer numbers.
function clampScore(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return 0;
  }

  return Math.max(0, Math.trunc(parsed));
}

// null means "not entered yet", which is different from a round with 0 points.
function normalizeScore(value) {
  return value === null || value === undefined || value === '' ? null : clampScore(value);
}

function createRoundForPlayers(players) {
  const scores = {};
  for (const player of players) {
    scores[player.id] = null;
  }

  return {
    id: crypto.randomUUID(),
    scores,
  };
}

function normalizeWins(winsInput) {
  if (!winsInput || typeof winsInput !== 'object') {
    return {};
  }

  const wins = {};
  for (const [name, value] of Object.entries(winsInput)) {
    if (typeof name !== 'string') {
      continue;
    }

    const normalizedName = normalizePlayerName(name);
    if (!normalizedName) {
      continue;
    }

    wins[normalizedName] = clampScore(value);
  }

  return wins;
}

function normalizePlayers(playersInput) {
  if (!Array.isArray(playersInput)) {
    return [];
  }

  const players = [];
  const seenIds = new Set();

  for (const player of playersInput) {
    if (!player || typeof player !== 'object') {
      continue;
    }

    const normalizedName = normalizePlayerName(String(player.name || '')).slice(0, 20);
    if (!normalizedName) {
      continue;
    }

    let id = typeof player.id === 'string' && player.id ? player.id : crypto.randomUUID();
    if (seenIds.has(id)) {
      id = crypto.randomUUID();
    }

    seenIds.add(id);
    const hasFreeColor =
      Number.isInteger(player.color) && player.color >= 0 && !players.some((entry) => entry.color === player.color);
    players.push({ id, name: normalizedName, color: hasFreeColor ? player.color : nextFreeColor(players) });
  }

  return players;
}

function normalizeRounds(roundsInput, players) {
  if (!Array.isArray(roundsInput)) {
    return [createRoundForPlayers(players)];
  }

  const rounds = [];
  const seenIds = new Set();

  for (const round of roundsInput) {
    if (!round || typeof round !== 'object') {
      continue;
    }

    const scores = {};
    const rawScores = round.scores && typeof round.scores === 'object' ? round.scores : {};
    for (const player of players) {
      scores[player.id] = normalizeScore(rawScores[player.id]);
    }

    let id = typeof round.id === 'string' && round.id ? round.id : crypto.randomUUID();
    if (seenIds.has(id)) {
      id = crypto.randomUUID();
    }

    seenIds.add(id);
    rounds.push({ id, scores });
  }

  return rounds.length ? rounds : [createRoundForPlayers(players)];
}

function normalizeArchive(archiveInput) {
  if (!Array.isArray(archiveInput)) {
    return [];
  }

  const games = [];
  for (const game of archiveInput) {
    const players = normalizePlayers(game?.players);
    // Scores are matched by position, so a game with unreadable players cannot be restored.
    if (!players.length || players.length !== game.players.length || !Array.isArray(game.rounds)) {
      continue;
    }

    const winnerIds = Array.isArray(game.winnerIds)
      ? game.winnerIds.filter((id) => players.some((player) => player.id === id))
      : [];
    games.push({
      id: typeof game.id === 'string' && game.id ? game.id : crypto.randomUUID(),
      playedAt: normalizeTimestamp(game.playedAt),
      players,
      rounds: game.rounds.filter(Array.isArray).map((scores) => players.map((_, index) => normalizeScore(scores[index]))),
      winnerIds,
      winCounted: winnerIds.length > 0 && game.winCounted === true,
    });
  }

  return games;
}

function normalizeTimestamp(value) {
  return Number.isFinite(value) && value > 0 ? value : Date.now();
}

function saveStateToStorage() {
  try {
    const snapshot = {
      gameId: state.gameId,
      playedAt: state.playedAt,
      players: state.players.map((player) => ({
        id: player.id,
        name: player.name,
        color: player.color,
      })),
      rounds: state.rounds.map((round) => {
        const scores = {};
        for (const player of state.players) {
          scores[player.id] = normalizeScore(round.scores[player.id]);
        }

        return {
          id: round.id,
          scores,
        };
      }),
      wins: normalizeWins(state.wins),
      archive: state.archive,
    };

    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage write errors (e.g. private mode/quota exceeded).
  }
}

function loadStateFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return;
    }

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return;
    }

    const players = normalizePlayers(parsed.players);
    const rounds = normalizeRounds(parsed.rounds, players);
    const wins = normalizeWins(parsed.wins);

    state.players = players;
    state.rounds = rounds;
    state.wins = wins;
    state.archive = normalizeArchive(parsed.archive);
    state.gameId = typeof parsed.gameId === 'string' && parsed.gameId ? parsed.gameId : crypto.randomUUID();
    state.playedAt = normalizeTimestamp(parsed.playedAt);
    prevGameOver = anyPlayerReachedTarget();
  } catch {
    // Ignore corrupted or unavailable storage data and continue with defaults.
  }
}

// ---------- Dialog Helpers ----------

function showPopup({
  title,
  message,
  confirmLabel = 'OK',
  cancelLabel = 'Abbrechen',
  variant = 'info',
  showCancel = false,
}) {
  // Generic modal helper used for both info and confirmation dialogs.
  el.appDialogEyebrow.textContent = variant === 'danger' ? 'Bestätigung' : 'Hinweis';
  el.appDialogTitle.textContent = title;
  el.appDialogMessage.textContent = message;
  el.appDialogConfirm.textContent = confirmLabel;
  el.appDialogCancel.textContent = cancelLabel;
  el.appDialogCancel.hidden = !showCancel;
  el.appDialogConfirm.className = variant === 'danger' ? 'btn btn-danger' : 'btn';

  return new Promise((resolve) => {
    dialogResolver = resolve;
    el.appDialog.showModal();
  });
}

function showAlert(title, message) {
  return showPopup({
    title,
    message,
    confirmLabel: 'Verstanden',
    showCancel: false,
  });
}

// Wrapper for dangerous/irreversible actions requiring user confirmation.
function showConfirm(title, message, options = {}) {
  return showPopup({
    title,
    message,
    confirmLabel: options.confirmLabel || 'Bestätigen',
    cancelLabel: options.cancelLabel || 'Abbrechen',
    variant: options.variant || 'danger',
    showCancel: true,
  });
}

function showRenameDialog(currentName) {
  el.renamePlayerInput.value = currentName;

  return new Promise((resolve) => {
    renameResolver = resolve;
    el.renameDialog.showModal();
    el.renamePlayerInput.focus();
    el.renamePlayerInput.select();
  });
}

function allPlayersBelowTarget() {
  const totals = getTotalsMap();
  return Object.values(totals).every((score) => score < TARGET_SCORE);
}

function showRestartDialog() {
  // "Ohne Sieg" is only available before any player reaches target score.
  const canRestartWithoutWin = allPlayersBelowTarget();
  el.restartDialogMessage.textContent = canRestartWithoutWin
    ? 'Das Spiel kommt ins Archiv. Du kannst es offen lassen und später fortsetzen oder jetzt beenden: Dann erhält der aktuelle Führende einen Siegpunkt.'
    : 'Das Spiel kommt ins Archiv und der aktuelle Führende erhält einen Siegpunkt.';
  el.restartNoWinBtn.hidden = !canRestartWithoutWin;
  el.restartNoWinBtn.style.display = canRestartWithoutWin ? '' : 'none';

  return new Promise((resolve) => {
    restartResolver = resolve;
    el.restartDialog.showModal();
  });
}

// ---------- Game State + Scoring ----------

function getWins() {
  return state.wins;
}

function setWins(wins) {
  state.wins = wins;
}

// Tie handling: every leader counts as a winner.
function getLeaders() {
  const ranking = getRanking();
  return ranking.filter((entry) => entry.total === ranking[0].total);
}

function changeWins(names, delta) {
  const wins = getWins();
  for (const name of names) {
    const count = (wins[name] || 0) + delta;
    if (count > 0) {
      wins[name] = count;
    } else {
      delete wins[name];
    }
  }

  setWins(wins);
}

// The scoring helpers take any { players, rounds } and default to the running game.
function getRanking(game = state) {
  const totals = getTotalsMap(game);
  return game.players
    .map((player) => ({
      id: player.id,
      name: player.name,
      total: totals[player.id] || 0,
    }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'de'));
}

function getTotalsMap(game = state) {
  // Totals are recomputed from rounds on each render to keep state minimal.
  const totals = {};
  for (const player of game.players) {
    totals[player.id] = 0;
  }

  for (const round of game.rounds) {
    for (const playerId of Object.keys(round.scores)) {
      const value = Number(round.scores[playerId]);
      if (!Number.isNaN(value)) {
        totals[playerId] = (totals[playerId] || 0) + value;
      }
    }
  }

  return totals;
}

function anyPlayerReachedTarget() {
  const totals = getTotalsMap();
  return Object.values(totals).some((score) => score >= TARGET_SCORE);
}

function hasAnyData() {
  if (!state.players.length || !state.rounds.length) {
    return false;
  }

  return state.rounds.some((round) => Object.values(round.scores).some((value) => Number(value) !== 0));
}

function resetCurrentGame() {
  state.gameId = crypto.randomUUID();
  state.playedAt = Date.now();
  state.rounds = [createRound()];
  prevGameOver = false;
}

function startNewGame({ shouldCountWin }) {
  // Winner points are only awarded when explicitly requested.
  archiveCurrentGame({ shouldCountWin });
  resetCurrentGame();
  render();
}

// ---------- Game Archive ----------

function archiveCurrentGame({ shouldCountWin }) {
  if (!hasAnyData()) {
    return;
  }

  const leaders = shouldCountWin ? getLeaders() : [];
  changeWins(
    leaders.map((leader) => leader.name),
    1,
  );

  state.archive.push({
    id: state.gameId,
    playedAt: state.playedAt,
    players: state.players.map((player) => ({ ...player })),
    rounds: state.rounds
      .map((round) => state.players.map((player) => normalizeScore(round.scores[player.id])))
      .filter((scores) => scores.some((score) => score !== null)),
    winnerIds: leaders.map((leader) => leader.id),
    winCounted: leaders.length > 0,
  });
}

function getArchiveNewestFirst() {
  return [...state.archive].sort((a, b) => b.playedAt - a.playedAt);
}

// Turns the compact score arrays back into the round objects used by the running game.
function expandRounds(game) {
  return game.rounds.map((scores) => ({
    id: crypto.randomUUID(),
    scores: Object.fromEntries(game.players.map((player, index) => [player.id, scores[index]])),
  }));
}

function resumeGame(game) {
  archiveCurrentGame({ shouldCountWin: anyPlayerReachedTarget() });

  // The game is open again: its win is counted anew once it ends.
  if (game.winCounted) {
    const winners = game.players.filter((player) => game.winnerIds.includes(player.id));
    changeWins(
      winners.map((player) => player.name),
      -1,
    );
  }

  state.archive = state.archive.filter((entry) => entry.id !== game.id);
  state.gameId = game.id;
  state.playedAt = game.playedAt;
  state.players = game.players;
  state.rounds = expandRounds(game);
  prevGameOver = anyPlayerReachedTarget();
  render();
}

function startRematch(game) {
  archiveCurrentGame({ shouldCountWin: anyPlayerReachedTarget() });
  state.players = game.players.map((player) => ({ ...player }));
  resetCurrentGame();
  render();
}

// Everyone from earlier games who is not playing right now, most recent first.
function findKnownPlayers() {
  const seenNames = new Set(state.players.map((player) => player.name.toLowerCase()));
  const candidates = [
    ...getArchiveNewestFirst().flatMap((game) => game.players),
    // Wins from before the archive existed only have a name.
    ...Object.keys(getWins()).map((name) => ({ name })),
  ];

  return candidates.filter((player) => {
    const key = player.name.toLowerCase();
    if (seenNames.has(key)) {
      return false;
    }
    seenNames.add(key);
    return true;
  });
}

function clearAllData() {
  state.players = [];
  state.rounds = [createRound()];
  state.wins = {};
  state.archive = [];
  state.gameId = crypto.randomUUID();
  state.playedAt = Date.now();
  prevGameOver = false;

  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage access issues and still reset in-memory state.
  }

  render();
}

// ---------- Mutations ----------

async function addPlayer(name) {
  const normalized = normalizePlayerName(name);
  if (!normalized) {
    return false;
  }

  const isDuplicate = state.players.some((player) => player.name.toLowerCase() === normalized.toLowerCase());
  if (isDuplicate) {
    await showAlert('Name schon vorhanden', 'Bitte wähle einen anderen Spielernamen.');
    return false;
  }

  const player = createPlayer(normalized);
  state.players.push(player);
  // Rounds played before someone joined count as 0, only the current one is still open.
  state.rounds.forEach((round, index) => {
    round.scores[player.id] = index === state.rounds.length - 1 ? null : 0;
  });
  render();
  return true;
}

async function renamePlayer(playerId) {
  const player = state.players.find((entry) => entry.id === playerId);
  if (!player) {
    return;
  }

  const renamedValue = await showRenameDialog(player.name);
  if (renamedValue === null) {
    return;
  }

  const normalized = normalizePlayerName(renamedValue);
  if (!normalized) {
    await showAlert('Name fehlt', 'Bitte gib einen gültigen Spielernamen ein.');
    return;
  }

  const isDuplicate = state.players.some(
    (entry) => entry.id !== playerId && entry.name.toLowerCase() === normalized.toLowerCase(),
  );
  if (isDuplicate) {
    await showAlert('Name schon vorhanden', 'Bitte wähle einen anderen Spielernamen.');
    return;
  }

  const oldName = player.name;
  if (oldName !== normalized) {
    // Keep historical wins attached when a player gets renamed.
    const wins = getWins();
    if (Object.prototype.hasOwnProperty.call(wins, oldName)) {
      wins[normalized] = (wins[normalized] || 0) + wins[oldName];
      delete wins[oldName];
      setWins(wins);
    }
  }

  player.name = normalized;
  // Same person in earlier games, unless someone else there already has that name.
  for (const game of state.archive) {
    const archived = game.players.find((entry) => entry.id === playerId);
    if (archived && !game.players.some((entry) => entry.name.toLowerCase() === normalized.toLowerCase())) {
      archived.name = normalized;
    }
  }
  render();
}

function removePlayer(playerId) {
  state.players = state.players.filter((player) => player.id !== playerId);
  for (const round of state.rounds) {
    delete round.scores[playerId];
  }
  render();
}

async function addRound() {
  if (!state.players.length) {
    await showAlert('Spieler fehlen', 'Bitte füge zuerst mindestens einen Spieler hinzu.');
    return;
  }

  const round = createRound();
  state.rounds.push(round);
  render();

  if (usePad) {
    openPad(round.id, state.players[0].id);
  } else {
    focusScoreInput((state.rounds.length - 1) * state.players.length);
  }
}

function updateScore(roundId, playerId, value) {
  const round = state.rounds.find((item) => item.id === roundId);
  if (!round) {
    return;
  }

  // Score inputs are sanitized centrally: integer + non-negative, or null when left empty.
  const score = normalizeScore(value);
  if (score !== (round.scores[playerId] ?? null)) {
    state.playedAt = Date.now();
  }
  round.scores[playerId] = score;
  render();
}

function focusScoreInput(order) {
  const target = el.roundsTbody.querySelector(`[data-score-order="${order}"]`);
  if (!target) {
    return;
  }

  target.focus();
  target.select();
}

// ---------- Score Pad ----------

function getPadValue() {
  if (pad.digits === '' && !pad.bonus) {
    return null;
  }

  return Number(pad.digits) + (pad.bonus ? FLIP7_BONUS : 0);
}

function openPad(roundId, playerId) {
  const round = state.rounds.find((item) => item.id === roundId);
  if (!round) {
    return;
  }

  const score = round.scores[playerId] ?? null;
  // "fresh": the first digit replaces the stored value, like typing over a selection.
  pad = { roundId, playerId, digits: score === null ? '' : String(score), bonus: false, fresh: true };
  renderPad();
  revealActiveCell();
}

function closePad() {
  pad = null;
  renderPad();
}

// Next player of the round without a score, searching onwards from the active one.
function findNextOpenPlayer() {
  const round = state.rounds.find((item) => item.id === pad.roundId);
  const start = state.players.findIndex((player) => player.id === pad.playerId);

  for (let step = 1; step < state.players.length; step += 1) {
    const player = state.players[(start + step) % state.players.length];
    if ((round.scores[player.id] ?? null) === null) {
      return player;
    }
  }

  return null;
}

function goToNextOpenPlayer() {
  const next = findNextOpenPlayer();
  if (next) {
    openPad(pad.roundId, next.id);
  } else {
    closePad();
  }
}

function commitPad() {
  updateScore(pad.roundId, pad.playerId, getPadValue());
}

function handlePadKey(key) {
  if (!pad) {
    return;
  }

  if (/^\d$/.test(key)) {
    const digits = pad.fresh ? key : String(Number(pad.digits + key));
    if (digits.length > MAX_SCORE_DIGITS) {
      return;
    }
    pad.digits = digits;
    pad.fresh = false;
    commitPad();
    return;
  }

  switch (key) {
    case 'back':
      if (pad.digits === '') {
        pad.bonus = false;
      }
      pad.digits = pad.digits.slice(0, -1);
      pad.fresh = false;
      commitPad();
      break;
    case 'bonus':
      pad.bonus = !pad.bonus;
      commitPad();
      break;
    case 'bust':
      pad.digits = '0';
      pad.bonus = false;
      commitPad();
      goToNextOpenPlayer();
      break;
    case 'next':
      goToNextOpenPlayer();
      break;
    case 'close':
      closePad();
      break;
  }
}

function renderPad() {
  const roundIndex = pad ? state.rounds.findIndex((round) => round.id === pad.roundId) : -1;
  const player = pad ? state.players.find((entry) => entry.id === pad.playerId) : undefined;
  if (roundIndex < 0 || !player) {
    // Also covers a round or player that was removed while the pad was open.
    pad = null;
  }

  for (const input of el.roundsTbody.querySelectorAll('.points-input')) {
    const isActive = pad !== null && input.dataset.roundId === pad.roundId && input.dataset.playerId === pad.playerId;
    input.classList.toggle('points-input--active', isActive);
  }

  el.pad.hidden = pad === null;
  // Reserves room for the pad so the page can scroll clear of it (see body.pad-open).
  document.body.classList.toggle('pad-open', pad !== null);
  document.body.style.setProperty('--pad-height', `${el.pad.offsetHeight}px`);
  if (!pad) {
    return;
  }

  const total = getTotalsMap()[player.id] ?? 0;
  el.pad.style.setProperty('--player-color', playerColor(player));
  el.padName.textContent = player.name;
  el.padMeta.textContent = `Runde ${roundIndex + 1} · Gesamt ${total}`;
  el.padValue.textContent = getPadValue() ?? '–';
  el.padBonus.setAttribute('aria-pressed', String(pad.bonus));
  el.padNext.textContent = findNextOpenPlayer() ? 'Weiter' : 'Fertig';
}

// Keeps the edited cell between the sticky names and the pad, and right of the sticky round column.
function revealActiveCell() {
  const input = el.roundsTbody.querySelector('.points-input--active');
  if (!input) {
    return;
  }

  const cell = input.closest('td').getBoundingClientRect();
  const top = el.tableHead.offsetHeight + 8;
  // In landscape the pad sits beside the table and covers nothing below it.
  const padTop = el.pad.getBoundingClientRect().top;
  const bottom = (padTop > 0 ? padTop : window.innerHeight) - 8;
  if (cell.top < top) {
    window.scrollBy({ top: cell.top - top });
  } else if (cell.bottom > bottom) {
    window.scrollBy({ top: cell.bottom - bottom });
  }

  const wrap = el.tableWrap.getBoundingClientRect();
  const left = wrap.left + input.closest('tr').firstElementChild.offsetWidth;
  if (cell.left < left) {
    el.tableWrap.scrollLeft += cell.left - left;
  } else if (cell.right > wrap.right) {
    el.tableWrap.scrollLeft += cell.right - wrap.right;
  }
}

function setUsePad(value) {
  usePad = value;
  for (const input of el.roundsTbody.querySelectorAll('.points-input')) {
    input.readOnly = usePad;
  }
}

// ---------- UI Rendering ----------

function createColorSwatch(player) {
  const swatch = document.createElement('span');
  swatch.className = 'player-swatch';
  swatch.style.background = playerColor(player);
  swatch.setAttribute('aria-hidden', 'true');
  return swatch;
}

async function removeRound(roundId) {
  const confirmed = await showConfirm('Runde löschen', 'Möchtest du diese Runde wirklich löschen?', {
    confirmLabel: 'Löschen',
  });
  if (!confirmed) {
    return;
  }

  state.rounds = state.rounds.filter((round) => round.id !== roundId);
  render();
}

function getPositionMap(game = state) {
  const ranking = getRanking(game);
  const positions = {};
  let previousScore;
  let previousPosition = 0;

  ranking.forEach((entry, index) => {
    const position = entry.total === previousScore ? previousPosition : index + 1;
    positions[entry.id] = position;
    previousScore = entry.total;
    previousPosition = position;
  });

  return positions;
}

function renderKnownPlayers() {
  const known = findKnownPlayers().slice(0, MAX_KNOWN_PLAYERS);
  el.knownPlayers.hidden = known.length === 0;
  el.knownPlayersList.replaceChildren(
    ...known.map(({ name }) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'known-player-btn';
      button.textContent = `+ ${name}`;
      button.setAttribute('aria-label', `${name} hinzufügen`);
      button.addEventListener('click', () => {
        void addPlayer(name);
      });
      return button;
    }),
  );
}

function renderPlayers() {
  el.playersList.innerHTML = '';
  el.playersCount.textContent = state.players.length ? `(${state.players.length})` : '';
  if (!state.players.length) {
    const empty = document.createElement('li');
    empty.textContent = 'Noch keine Spieler';
    el.playersList.append(empty);
    return;
  }

  for (const player of state.players) {
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'player-name';
    name.textContent = player.name;

    const actions = document.createElement('span');
    actions.className = 'player-actions';

    const editBtn = document.createElement('button');
    editBtn.className = 'player-chip-btn edit-player';
    editBtn.type = 'button';
    editBtn.textContent = '✎';
    editBtn.title = `${player.name} bearbeiten`;
    editBtn.addEventListener('click', () => {
      void renamePlayer(player.id);
    });

    const removeBtn = document.createElement('button');
    removeBtn.className = 'player-chip-btn remove-player';
    removeBtn.type = 'button';
    removeBtn.textContent = 'x';
    removeBtn.title = `${player.name} entfernen`;
    removeBtn.addEventListener('click', async () => {
      const confirmed = await showConfirm(
        'Spieler entfernen',
        `Möchtest du ${player.name} wirklich entfernen? Alle Punkte dieses Spielers werden aus den Runden gelöscht.`,
        { confirmLabel: 'Entfernen' },
      );
      if (!confirmed) {
        return;
      }
      removePlayer(player.id);
    });

    actions.append(editBtn, removeBtn);
    name.prepend(createColorSwatch(player));
    item.append(name, actions);
    el.playersList.append(item);
  }
}

function renderRoundsTable() {
  el.roundsThead.innerHTML = '';
  el.roundsTbody.innerHTML = '';
  el.roundsTfoot.innerHTML = '';
  el.roundsActions.innerHTML = '';
  // Drives the shared column widths of the header and body tables.
  el.roundsCard.style.setProperty('--player-count', String(state.players.length));

  const totals = getTotalsMap();
  const reachedTarget = Object.values(totals).some((score) => score >= TARGET_SCORE);
  const winningPlayerIds = new Set();

  if (reachedTarget && state.players.length) {
    const topTotal = Math.max(...state.players.map((player) => totals[player.id] ?? 0));
    for (const player of state.players) {
      if ((totals[player.id] ?? 0) === topTotal) {
        winningPlayerIds.add(player.id);
      }
    }
  }

  const headRow = document.createElement('tr');
  const firstHead = document.createElement('th');
  firstHead.textContent = 'Runde';
  headRow.append(firstHead);

  for (const player of state.players) {
    const playerHead = document.createElement('th');
    const playerLabel = document.createElement('span');
    playerLabel.className = 'head-name';
    playerLabel.textContent = player.name;
    playerHead.title = player.name;
    if (winningPlayerIds.has(player.id)) {
      playerLabel.textContent = `👑 ${player.name}`;
      playerHead.classList.add('winner-column-head');
      playerHead.title = `${player.name} führt`;
    }
    playerHead.append(playerLabel, createColorSwatch(player));
    headRow.append(playerHead);
  }

  const actionHead = document.createElement('th');
  actionHead.className = 'action-col';
  actionHead.setAttribute('aria-label', 'Aktion');
  headRow.append(actionHead);

  el.roundsThead.append(headRow);

  if (!state.players.length) {
    const placeholderRow = document.createElement('tr');
    const placeholder = document.createElement('td');
    placeholder.colSpan = 3;
    placeholder.textContent = 'Keine Spieler vorhanden.';
    placeholderRow.append(placeholder);
    el.roundsTbody.append(placeholderRow);
    renderRoundsActions({ reachedTarget: false, canAddRound: false });
    prevGameOver = false;
    return;
  }

  if (!state.rounds.length) {
    const placeholderRow = document.createElement('tr');
    const placeholder = document.createElement('td');
    placeholder.colSpan = state.players.length + 2;
    placeholder.textContent = 'Noch keine Runde. Klicke auf "Runde hinzufügen".';
    placeholderRow.append(placeholder);
    el.roundsTbody.append(placeholderRow);
  }

  for (let roundIndex = 0; roundIndex < state.rounds.length; roundIndex += 1) {
    const round = state.rounds[roundIndex];
    const isCurrentRound = roundIndex === state.rounds.length - 1;

    if (isCurrentRound && roundIndex > 0) {
      const dividerRow = document.createElement('tr');
      dividerRow.className = 'round-divider';
      const divider = document.createElement('td');
      divider.colSpan = state.players.length + 2;
      const dividerLabel = document.createElement('span');
      dividerLabel.textContent = 'Aktuelle Runde';
      divider.append(dividerLabel);
      dividerRow.append(divider);
      el.roundsTbody.append(dividerRow);
    }

    const row = document.createElement('tr');
    row.className = isCurrentRound ? 'round-current' : 'round-past';
    const roundCell = document.createElement('td');
    roundCell.textContent = String(roundIndex + 1);
    roundCell.setAttribute('aria-label', `Runde ${roundIndex + 1}`);
    row.append(roundCell);

    for (let playerIndex = 0; playerIndex < state.players.length; playerIndex += 1) {
      const player = state.players[playerIndex];
      const scoreCell = document.createElement('td');
      if (winningPlayerIds.has(player.id)) {
        scoreCell.classList.add('winner-column-cell');
      }
      const input = document.createElement('input');
      input.className = 'points-input';
      input.type = 'number';
      input.min = '0';
      input.step = '1';
      // Stable keyboard navigation order across the complete score grid.
      const scoreOrder = roundIndex * state.players.length + playerIndex;
      input.dataset.scoreOrder = String(scoreOrder);
      input.tabIndex = 100 + scoreOrder;
      input.value = round.scores[player.id] ?? '';
      input.placeholder = '–';
      input.readOnly = usePad;
      input.dataset.roundId = round.id;
      input.dataset.playerId = player.id;
      input.setAttribute('aria-label', `${player.name}, Runde ${roundIndex + 1}`);
      input.addEventListener('pointerdown', (event) => {
        // Decide before focus happens: a read-only field never opens the phone keyboard.
        setUsePad(event.pointerType !== 'mouse');
      });
      input.addEventListener('click', () => {
        if (usePad) {
          openPad(round.id, player.id);
        } else {
          closePad();
        }
      });
      input.addEventListener('change', (event) => {
        if (isRendering) {
          return;
        }
        updateScore(round.id, player.id, event.target.value);
      });
      input.addEventListener('keydown', (event) => {
        if (input.readOnly) {
          if (event.key === 'Enter' && !pad) {
            event.preventDefault();
            event.stopPropagation();
            openPad(round.id, player.id);
          }
          return;
        }

        if (event.key === 'Tab') {
          event.preventDefault();

          const currentOrder = Number(input.dataset.scoreOrder || 0);
          const delta = event.shiftKey ? -1 : 1;
          const nextOrder = currentOrder + delta;

          if (nextOrder < 0) {
            input.blur();
            return;
          }

          // Persist current value before jumping to the next/previous field.
          updateScore(round.id, player.id, input.value);
          focusScoreInput(nextOrder);
          return;
        }

        if (event.key !== 'Enter') {
          return;
        }

        event.preventDefault();
        const currentOrder = Number(input.dataset.scoreOrder || 0);
        updateScore(round.id, player.id, input.value);
        focusScoreInput(currentOrder + 1);
      });
      scoreCell.append(input);
      row.append(scoreCell);
    }

    const actionCell = document.createElement('td');
    actionCell.className = 'action-col';
    const actionWrap = document.createElement('div');
    actionWrap.className = 'round-cell-end';

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'table-action-btn delete-round-btn';
    deleteBtn.textContent = '−';
    deleteBtn.title = `Runde ${roundIndex + 1} löschen`;
    deleteBtn.addEventListener('click', () => {
      void removeRound(round.id);
    });

    actionWrap.append(deleteBtn);
    actionCell.append(actionWrap);
    row.append(actionCell);

    el.roundsTbody.append(row);
  }

  const footerRow = document.createElement('tr');
  const totalLabel = document.createElement('td');
  totalLabel.textContent = 'Gesamt';
  footerRow.append(totalLabel);

  for (const player of state.players) {
    const playerTotalCell = document.createElement('td');
    const total = totals[player.id] ?? 0;
    playerTotalCell.textContent = total;
    if (winningPlayerIds.has(player.id)) {
      playerTotalCell.classList.add('winner-column-cell', 'winner-total-cell');
    }
    footerRow.append(playerTotalCell);
  }

  const footerActionCell = document.createElement('td');
  footerActionCell.className = 'action-col';
  footerRow.append(footerActionCell);
  el.roundsTfoot.append(footerRow);

  const positions = getPositionMap();
  const rankRow = document.createElement('tr');
  rankRow.className = 'footer-rank-row';

  const rankLabel = document.createElement('td');
  rankLabel.textContent = 'Platz';
  rankRow.append(rankLabel);

  for (const player of state.players) {
    const rankCell = document.createElement('td');
    if (winningPlayerIds.has(player.id)) {
      rankCell.classList.add('winner-column-cell');
    }
    const rankBadge = document.createElement('span');
    rankBadge.className = 'table-rank';
    if (winningPlayerIds.has(player.id)) {
      rankBadge.classList.add('winner-rank-badge');
    }
    rankBadge.textContent = `#${positions[player.id] ?? '–'}`;
    rankCell.append(rankBadge);
    rankRow.append(rankCell);
  }

  const rankActionCell = document.createElement('td');
  rankActionCell.className = 'action-col';
  rankRow.append(rankActionCell);

  el.roundsTfoot.append(rankRow);
  renderRoundsActions({ reachedTarget, canAddRound: true });
  prevGameOver = reachedTarget;
}

function renderRoundsActions({ reachedTarget, canAddRound }) {
  el.roundsActions.innerHTML = '';

  const addRoundBtn = document.createElement('button');
  addRoundBtn.type = 'button';
  addRoundBtn.className = 'rounds-action-btn rounds-action-btn-secondary';
  addRoundBtn.textContent = '+ Neue Runde';
  addRoundBtn.disabled = !canAddRound;
  addRoundBtn.addEventListener('click', () => {
    void addRound();
  });
  el.roundsActions.append(addRoundBtn);

  if (!reachedTarget) {
    return;
  }

  const isNewlyOver = !prevGameOver;
  const restartBtn = document.createElement('button');
  restartBtn.type = 'button';
  restartBtn.className = isNewlyOver
    ? 'rounds-action-btn rounds-action-btn-danger restart-round-btn'
    : 'rounds-action-btn rounds-action-btn-danger restart-round-btn restart-round-btn--static';
  restartBtn.textContent = 'Neues Spiel starten';
  restartBtn.addEventListener('click', async () => {
    const choice = await showRestartDialog();
    if (choice === 'cancel' || choice === null) {
      return;
    }
    startNewGame({ shouldCountWin: choice === 'with-win' });
  });
  el.roundsActions.append(restartBtn);
}

function renderRanking() {
  const ranking = getRanking();
  el.rankingList.innerHTML = '';

  const allowRestart = hasAnyData();
  el.restartFromRankingBtn.hidden = !allowRestart;

  if (!ranking.length) {
    el.statusText.textContent = 'Noch kein Spielstand vorhanden.';
    return;
  }

  const reachedTarget = anyPlayerReachedTarget();
  if (reachedTarget) {
    el.statusText.textContent = `${TARGET_SCORE} Punkte erreicht. Ein neues Spiel startest du unter der Tabelle.`;
  } else {
    el.statusText.textContent = 'Live-Platzierung während des Spiels.';
  }

  renderRankingItems(el.rankingList, state);
}

function renderRankingItems(list, game) {
  const positions = getPositionMap(game);
  const items = getRanking(game).map((entry) => {
    const item = document.createElement('li');
    if (positions[entry.id] === 1) {
      item.classList.add('top');
    }

    const name = document.createElement('span');
    name.textContent = `${positions[entry.id]}. ${entry.name}`;
    const total = document.createElement('strong');
    total.textContent = `${entry.total} Punkte`;
    item.append(name, total);
    return item;
  });
  list.replaceChildren(...items);
}

const dateFormat = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });

function getWinnerNames(game) {
  return game.players
    .filter((player) => game.winnerIds.includes(player.id))
    .map((player) => player.name)
    .join(' & ');
}

function renderArchive() {
  const games = getArchiveNewestFirst();
  const visibleGames = showFullArchive ? games : games.slice(0, ARCHIVE_PREVIEW_COUNT);

  el.archiveMoreBtn.hidden = games.length <= ARCHIVE_PREVIEW_COUNT;
  el.archiveMoreBtn.textContent = showFullArchive ? 'Weniger anzeigen' : `Alle ${games.length} Spiele anzeigen`;

  if (!games.length) {
    const empty = document.createElement('p');
    empty.textContent = 'Noch keine Spiele im Archiv. Sobald du ein neues Spiel startest, landet das alte hier.';
    el.archiveList.replaceChildren(empty);
    return;
  }

  el.archiveList.replaceChildren(
    ...visibleGames.map((game) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'archive-item';

      const info = document.createElement('span');
      info.className = 'archive-info';
      const date = document.createElement('strong');
      date.textContent = dateFormat.format(game.playedAt);
      const names = document.createElement('span');
      names.className = 'archive-names';
      names.textContent = game.players.map((player) => player.name).join(', ');
      info.append(date, names);

      const status = document.createElement('span');
      const isOpen = game.winnerIds.length === 0;
      status.className = isOpen ? 'archive-status archive-status--open' : 'archive-status';
      status.textContent = isOpen ? 'Offen' : `👑 ${getWinnerNames(game)}`;

      button.append(info, status);
      button.addEventListener('click', () => {
        openGameDialog(game);
      });
      return button;
    }),
  );
}

function openGameDialog(game) {
  const view = { players: game.players, rounds: expandRounds(game) };
  const isOpen = game.winnerIds.length === 0;
  const roundsLabel = game.rounds.length === 1 ? '1 Runde' : `${game.rounds.length} Runden`;

  closePad();
  gameDialogId = game.id;
  el.gameDialogStatus.textContent = isOpen ? 'Offenes Spiel' : `Gewonnen: ${getWinnerNames(game)}`;
  el.gameDialogTitle.textContent = `${dateFormat.format(game.playedAt)} · ${roundsLabel}`;
  renderRankingItems(el.gameDialogRanking, view);

  const notes = [];
  if (hasAnyData()) {
    notes.push('Das laufende Spiel wird vorher im Archiv gespeichert.');
  }
  if (game.winCounted) {
    notes.push('Beim Fortsetzen wird der Siegpunkt zurückgenommen, bis das Spiel wieder beendet ist.');
  }
  el.gameDialogNote.textContent = notes.join(' ');

  el.gameDialog.showModal();
  // The canvas needs its real size, so the chart is only drawn once the dialog is visible.
  gameDialogChart = createScoreChart(el.gameDialogCanvas);
  updateScoreChart(gameDialogChart, view, 'none');
}

// Runs an action on the game shown in the dialog and brings the score table into view.
function playFromGameDialog(action) {
  const game = state.archive.find((entry) => entry.id === gameDialogId);
  el.gameDialog.close();
  if (!game) {
    return;
  }

  action(game);
  if (mobilePlayersQuery.matches) {
    el.playersDetails.open = false;
  }
  el.roundsCard.scrollIntoView();
}

function renderWinsPanel() {
  const wins = getWins();
  const entries = Object.entries(wins).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'));
  el.resetWinsBtn.hidden = entries.length === 0;
  el.resetAllDataBtn.hidden = false;

  el.winsList.innerHTML = '';
  if (!entries.length) {
    const empty = document.createElement('p');
    empty.textContent = 'Noch keine abgeschlossenen Spiele.';
    el.winsList.append(empty);
    return;
  }

  for (const [name, winsCount] of entries) {
    const row = document.createElement('div');
    row.className = 'win-row';
    const label = document.createElement('span');
    label.textContent = name;
    const count = document.createElement('strong');
    count.textContent = String(winsCount);
    row.append(label, count);
    el.winsList.append(row);
  }
}

// Running totals per player: one point for the start, then one after every round that has scores.
function getScoreHistory(game) {
  const lastRound = game.rounds[game.rounds.length - 1];
  const isLastRoundEmpty =
    !lastRound || game.players.every((player) => (lastRound.scores[player.id] ?? null) === null);
  const rounds = isLastRoundEmpty ? game.rounds.slice(0, -1) : game.rounds;

  const series = game.players.map((player) => {
    let total = 0;
    const data = [0];
    for (const round of rounds) {
      const score = round.scores[player.id] ?? null;
      total += score ?? 0;
      // A score still missing in the current round ends the line one round earlier.
      data.push(score === null && round === lastRound ? null : total);
    }
    return { player, data };
  });

  return { labels: ['Start', ...rounds.map((_, index) => String(index + 1))], series };
}

const targetLinePlugin = {
  id: 'targetLine',
  beforeDatasetsDraw(chart) {
    const { ctx, chartArea, scales } = chart;
    const y = scales.y.getPixelForValue(TARGET_SCORE);
    ctx.save();
    ctx.strokeStyle = '#6a6259';
    ctx.fillStyle = '#6a6259';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(chartArea.left, y);
    ctx.lineTo(chartArea.right, y);
    ctx.stroke();
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`Ziel ${TARGET_SCORE}`, chartArea.left + 6, y - 3);
    ctx.restore();
  },
};

function createScoreChart(canvas) {
  return new Chart(canvas, {
    type: 'line',
    data: { labels: [], datasets: [] },
    plugins: [targetLinePlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            usePointStyle: true,
            pointStyleWidth: 22,
            padding: 12,
            // The default takes the point border, which is the card color here.
            generateLabels: (chart) =>
              chart.data.datasets.map((dataset, datasetIndex) => ({
                datasetIndex,
                text: dataset.label,
                fontColor: '#1d1b1a',
                pointStyle: 'line',
                strokeStyle: dataset.borderColor,
                lineWidth: 3,
                lineDash: dataset.borderDash,
                hidden: !chart.isDatasetVisible(datasetIndex),
              })),
          },
        },
        tooltip: {
          itemSort: (a, b) => b.parsed.y - a.parsed.y,
          callbacks: {
            labelColor: ({ dataset }) => ({ borderColor: dataset.borderColor, backgroundColor: dataset.borderColor }),
            title: ([item]) => (!item || item.dataIndex === 0 ? 'Start' : `Nach Runde ${item.dataIndex}`),
            label: ({ dataset, dataIndex, parsed }) => {
              const gained = dataIndex > 0 ? ` (+${parsed.y - dataset.data[dataIndex - 1]})` : '';
              return ` ${dataset.label}: ${parsed.y}${gained}`;
            },
          },
        },
      },
      scales: {
        x: {
          title: { display: true, text: 'Runde', color: '#6a6259' },
          ticks: { color: '#6a6259', maxRotation: 0 },
          grid: { display: false },
        },
        y: {
          beginAtZero: true,
          // Leaves room for the target label above its line.
          suggestedMax: TARGET_SCORE + 20,
          ticks: { precision: 0, stepSize: 50, color: '#6a6259' },
          grid: { color: 'rgba(50, 42, 30, 0.1)' },
        },
      },
    },
  });
}

function updateScoreChart(chart, game, mode) {
  const { labels, series } = getScoreHistory(game);

  // Reuse dataset objects so lines hidden via the legend stay hidden across renders.
  const existing = new Map(chart.data.datasets.map((dataset) => [dataset.playerId, dataset]));
  chart.data.labels = labels;
  chart.data.datasets = series.map(({ player, data }) => {
    const color = playerColor(player);
    const dash = PLAYER_DASHES[Math.floor(player.color / PLAYER_COLORS.length) % PLAYER_DASHES.length];
    return Object.assign(existing.get(player.id) ?? { playerId: player.id }, {
      label: player.name,
      data,
      borderColor: color,
      backgroundColor: color,
      borderDash: dash,
      borderWidth: 2,
      borderJoinStyle: 'round',
      pointRadius: 4,
      pointHoverRadius: 6,
      pointBorderColor: '#fffdf6',
      pointBorderWidth: 1.5,
    });
  });
  chart.update(mode);
}

function renderChart() {
  scoreChart ??= createScoreChart(el.scoreChartCanvas);
  // No animation while typing on the pad, otherwise the lines wobble with every digit.
  updateScoreChart(scoreChart, state, pad ? 'none' : undefined);
}

function render() {
  // Single render entry point after each state mutation.
  isRendering = true;
  renderPlayers();
  renderKnownPlayers();
  renderRoundsTable();
  isRendering = false;
  renderPad();
  renderRanking();
  renderWinsPanel();
  renderArchive();
  renderChart();
  saveStateToStorage();
}

// ---------- Event Wiring ----------

el.playerForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const added = await addPlayer(el.playerNameInput.value);
  if (added) {
    el.playerNameInput.value = '';
  }
  el.playerNameInput.focus();
});

if (typeof mobilePlayersQuery.addEventListener === 'function') {
  mobilePlayersQuery.addEventListener('change', syncPlayersDetailsMode);
} else if (typeof mobilePlayersQuery.addListener === 'function') {
  mobilePlayersQuery.addListener(syncPlayersDetailsMode);
}

el.restartFromRankingBtn.addEventListener('click', async () => {
  const choice = await showRestartDialog();
  if (choice === 'cancel' || choice === null) {
    return;
  }
  startNewGame({ shouldCountWin: choice === 'with-win' });
});

el.resetWinsBtn.addEventListener('click', async () => {
  const confirmed = await showConfirm('Siege zurücksetzen', 'Möchtest du wirklich alle gespeicherten Siege löschen?', {
    confirmLabel: 'Zurücksetzen',
  });
  if (!confirmed) {
    return;
  }
  setWins({});
  // Resuming an old game must not take away a win that no longer exists.
  for (const game of state.archive) {
    game.winCounted = false;
  }
  render();
});

el.resetAllDataBtn.addEventListener('click', async () => {
  const confirmed = await showConfirm(
    'Alle Daten löschen',
    'Möchtest du wirklich alle Spielerdaten, Runden, Siege und das Spielarchiv löschen? Diese Aktion kann nicht rückgängig gemacht werden.',
    { confirmLabel: 'Alles löschen' },
  );
  if (!confirmed) {
    return;
  }

  clearAllData();
});

el.appDialogConfirm.addEventListener('click', () => {
  el.appDialog.close('confirm');
  dialogResolver?.(true);
  dialogResolver = undefined;
});

el.appDialogCancel.addEventListener('click', () => {
  el.appDialog.close('cancel');
  dialogResolver?.(false);
  dialogResolver = undefined;
});

el.appDialog.addEventListener('close', () => {
  if (dialogResolver) {
    dialogResolver(false);
    dialogResolver = undefined;
  }
});

el.renameSaveBtn.addEventListener('click', () => {
  el.renameDialog.close('save');
  renameResolver?.(el.renamePlayerInput.value);
  renameResolver = undefined;
});

el.renamePlayerInput.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') {
    return;
  }

  event.preventDefault();
  el.renameSaveBtn.click();
});

el.renameCancelBtn.addEventListener('click', () => {
  el.renameDialog.close('cancel');
  renameResolver?.(null);
  renameResolver = undefined;
});

el.renameDialog.addEventListener('close', () => {
  if (renameResolver) {
    renameResolver(null);
    renameResolver = undefined;
  }
});

el.restartNoWinBtn.addEventListener('click', () => {
  el.restartDialog.close('no-win');
  restartResolver?.('no-win');
  restartResolver = undefined;
});

el.restartWithWinBtn.addEventListener('click', () => {
  el.restartDialog.close('with-win');
  restartResolver?.('with-win');
  restartResolver = undefined;
});

el.restartCancelBtn.addEventListener('click', () => {
  el.restartDialog.close('cancel');
  restartResolver?.('cancel');
  restartResolver = undefined;
});

el.restartDialog.addEventListener('close', () => {
  if (restartResolver) {
    restartResolver(null);
    restartResolver = undefined;
  }
});

el.gameResumeBtn.addEventListener('click', () => {
  playFromGameDialog(resumeGame);
});

el.gameRematchBtn.addEventListener('click', () => {
  playFromGameDialog(startRematch);
});

el.gameDeleteBtn.addEventListener('click', async () => {
  const confirmed = await showConfirm(
    'Spiel löschen',
    'Möchtest du dieses Spiel wirklich aus dem Archiv löschen? Gezählte Siege bleiben erhalten.',
    { confirmLabel: 'Löschen' },
  );
  if (!confirmed) {
    return;
  }

  state.archive = state.archive.filter((game) => game.id !== gameDialogId);
  el.gameDialog.close();
  render();
});

el.gameCloseBtn.addEventListener('click', () => {
  el.gameDialog.close();
});

el.gameDialog.addEventListener('close', () => {
  gameDialogChart?.destroy();
  gameDialogChart = undefined;
});

el.archiveMoreBtn.addEventListener('click', () => {
  showFullArchive = !showFullArchive;
  renderArchive();
});

el.legalDialogOpenBtn.addEventListener('click', () => {
  el.legalDialog.showModal();
});

el.legalDialogCloseBtn.addEventListener('click', () => {
  el.legalDialog.close('close');
});

el.pad.addEventListener('click', (event) => {
  const button = event.target.closest('[data-key]');
  if (button) {
    handlePadKey(button.dataset.key);
  }
});

// Tablets with a physical keyboard can type while the pad is open.
document.addEventListener('keydown', (event) => {
  const isTextField = event.target.matches('input:not([readonly])');
  if (!pad || isTextField || document.querySelector('dialog[open]') || event.ctrlKey || event.metaKey || event.altKey) {
    return;
  }

  const isOnButton = event.target.closest('button') !== null;
  const keyMap = { Backspace: 'back', Escape: 'close', ...(isOnButton ? {} : { Enter: 'next' }) };
  const key = /^\d$/.test(event.key) ? event.key : keyMap[event.key];
  if (key) {
    event.preventDefault();
    handlePadKey(key);
  }
});

el.tableWrap.addEventListener('scroll', () => {
  el.tableHead.scrollLeft = el.tableWrap.scrollLeft;
});

el.tableHead.addEventListener('scroll', () => {
  el.tableWrap.scrollLeft = el.tableHead.scrollLeft;
});

initImpressumMail();
loadStateFromStorage();
syncPlayersDetailsMode();
if (mobilePlayersQuery.matches && hasAnyData()) {
  // Resuming a running game on a phone: show the score table first.
  el.playersDetails.open = false;
}
render();
