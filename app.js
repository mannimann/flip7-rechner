const TARGET_SCORE = 200;
const STORAGE_KEY = 'flip7-rechner-state-v2';
// Format from before parties existed. Only read to migrate, otherwise left alone as a backup.
const LEGACY_STORAGE_KEY = 'flip7-rechner-state-v1';
const FLIP7_BONUS = 15;
const MAX_SCORE_DIGITS = 3;
const ARCHIVE_PREVIEW_COUNT = 5;
const MAX_KNOWN_NAMES = 12;
// After a break this long the app asks whether the party goes on, so wins are not counted on by accident.
const LONG_BREAK_MS = 2 * 60 * 60 * 1000;

// Line colors in a fixed, colorblind-checked order. Past eight players the hues repeat with a dash pattern.
const PLAYER_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const PLAYER_DASHES = [[], [7, 4], [2, 3]];

/*
 * Round: everyone plays once and gets points or 0.
 * Game:  rounds until someone has 200 points, which counts as a win.
 * Party: several games of one group. Wins only count within it, and names mean nothing across parties.
 *
 * party.players   Seats at the table in seating order: { id, name, color, isAbsent, carriedWins }.
 *                 Wins belong to the seat, so they survive when someone is renamed or replaced.
 *                 carriedWins are wins from before parties existed, all others are counted from party.games.
 * party.rounds    The running game: { id, scores: { [playerId]: number, or null while not entered } }.
 * party.games     Finished games: { playedAt, players, rounds, winnerIds }. Players are copied as they were
 *                 then, rounds are plain score arrays in player order.
 * party.playedAt  Last score change, shown as the date of the party.
 */
const state = {
  party: createParty([]),
  // Earlier parties in the same shape as the current one.
  archive: [],
  // Last change of any kind, see LONG_BREAK_MS.
  activeAt: Date.now(),
};

let scoreChart;
let showFullArchive = false;
let prevGameOver = false;

// Replacing the table removes the focused input, which makes the browser fire "change" in the middle of a render.
let isRendering = false;

// Leaving a score field saves it while the mouse button is still down. Rendering right then would replace
// the element being clicked and swallow the click, so it waits until the button is released.
let isPointerDown = false;
let isRenderPending = false;

// Score cell being edited with the on-screen pad: { roundId, playerId, digits, bonus, fresh } or null.
let pad = null;

const el = {
  playersCard: document.getElementById('playersCard'),
  playerForm: document.getElementById('playerForm'),
  playerNameInput: document.getElementById('playerNameInput'),
  playersDetails: document.getElementById('playersDetails'),
  playersList: document.getElementById('playersList'),
  playersCount: document.getElementById('playersCount'),
  knownPlayers: document.getElementById('knownPlayers'),
  knownPlayersList: document.getElementById('knownPlayersList'),
  knownNames: document.getElementById('knownNames'),
  roundsCard: document.getElementById('roundsCard'),
  gameNumber: document.getElementById('gameNumber'),
  tableHead: document.getElementById('tableHead'),
  tableWrap: document.getElementById('tableWrap'),
  roundsThead: document.getElementById('roundsThead'),
  roundsTbody: document.getElementById('roundsTbody'),
  roundsTfoot: document.getElementById('roundsTfoot'),
  roundsActions: document.getElementById('roundsActions'),
  rankingList: document.getElementById('rankingList'),
  statusText: document.getElementById('statusText'),
  finishFromRankingBtn: document.getElementById('finishFromRankingBtn'),
  scoreChartCanvas: document.getElementById('scoreChart'),
  winsList: document.getElementById('winsList'),
  partyGames: document.getElementById('partyGames'),
  partyGamesCount: document.getElementById('partyGamesCount'),
  partyGamesList: document.getElementById('partyGamesList'),
  newPartyBtn: document.getElementById('newPartyBtn'),
  archiveList: document.getElementById('archiveList'),
  archiveMoreBtn: document.getElementById('archiveMoreBtn'),
  resetAllDataBtn: document.getElementById('resetAllDataBtn'),
  pad: document.getElementById('pad'),
  padName: document.getElementById('padName'),
  padMeta: document.getElementById('padMeta'),
  padValue: document.getElementById('padValue'),
  padBonus: document.getElementById('padBonus'),
  padNext: document.getElementById('padNext'),
  appDialog: document.getElementById('appDialog'),
  appDialogEyebrow: document.getElementById('appDialogEyebrow'),
  appDialogTitle: document.getElementById('appDialogTitle'),
  appDialogMessage: document.getElementById('appDialogMessage'),
  appDialogCancel: document.getElementById('appDialogCancel'),
  appDialogConfirm: document.getElementById('appDialogConfirm'),
  playerDialog: document.getElementById('playerDialog'),
  playerDialogStatus: document.getElementById('playerDialogStatus'),
  playerDialogName: document.getElementById('playerDialogName'),
  playerDialogInfo: document.getElementById('playerDialogInfo'),
  playerTakeOutNote: document.getElementById('playerTakeOutNote'),
  renameDialog: document.getElementById('renameDialog'),
  renamePlayerInput: document.getElementById('renamePlayerInput'),
  replaceDialog: document.getElementById('replaceDialog'),
  replaceDialogTitle: document.getElementById('replaceDialogTitle'),
  replaceNameInput: document.getElementById('replaceNameInput'),
  replaceWinsOption: document.getElementById('replaceWinsOption'),
  replaceWinsInput: document.getElementById('replaceWinsInput'),
  replaceWinsLabel: document.getElementById('replaceWinsLabel'),
  replacePointsOption: document.getElementById('replacePointsOption'),
  replacePointsInput: document.getElementById('replacePointsInput'),
  replacePointsLabel: document.getElementById('replacePointsLabel'),
  replaceNote: document.getElementById('replaceNote'),
  finishDialog: document.getElementById('finishDialog'),
  finishDialogStatus: document.getElementById('finishDialogStatus'),
  finishDialogTitle: document.getElementById('finishDialogTitle'),
  finishDialogMessage: document.getElementById('finishDialogMessage'),
  finishWithWinBtn: document.getElementById('finishWithWinBtn'),
  finishNoWinBtn: document.getElementById('finishNoWinBtn'),
  gameDialog: document.getElementById('gameDialog'),
  gameDialogStatus: document.getElementById('gameDialogStatus'),
  gameDialogTitle: document.getElementById('gameDialogTitle'),
  gameDialogInfo: document.getElementById('gameDialogInfo'),
  gameDialogRanking: document.getElementById('gameDialogRanking'),
  gameDialogCanvas: document.getElementById('gameDialogChart'),
  gameReopenBtn: document.getElementById('gameReopenBtn'),
  gameDeleteBtn: document.getElementById('gameDeleteBtn'),
  newPartyDialog: document.getElementById('newPartyDialog'),
  newPartyPlayers: document.getElementById('newPartyPlayers'),
  newPartyNameInput: document.getElementById('newPartyNameInput'),
  newPartyAddBtn: document.getElementById('newPartyAddBtn'),
  newPartyNote: document.getElementById('newPartyNote'),
  partyDialog: document.getElementById('partyDialog'),
  partyDialogTitle: document.getElementById('partyDialogTitle'),
  partyDialogWins: document.getElementById('partyDialogWins'),
  partyDialogGames: document.getElementById('partyDialogGames'),
  partyDialogNote: document.getElementById('partyDialogNote'),
  impressumMail: document.getElementById('impressumMail'),
  datenschutzMail: document.getElementById('datenschutzMail'),
  legalDialog: document.getElementById('legalDialog'),
  legalDialogOpenBtn: document.getElementById('legalDialogOpenBtn'),
};

const mobilePlayersQuery = window.matchMedia('(max-width: 640px)');
// Touch input uses the on-screen pad, mouse and keyboard type straight into the cell.
let usePad = window.matchMedia('(pointer: coarse)').matches;

const dateFormat = new Intl.DateTimeFormat('de-DE', {
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const listFormat = new Intl.ListFormat('de-DE');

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

function formatCount(count, singular, plural) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function formatNames(players) {
  return listFormat.format(players.map((player) => player.name));
}

// ---------- Data Factory ----------

function createPlayer(name, seatedPlayers = getPlayers()) {
  return {
    id: crypto.randomUUID(),
    name,
    color: nextFreeColor(seatedPlayers),
    isAbsent: false,
    carriedWins: 0,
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

function createRound(players = getPlayers()) {
  return {
    id: crypto.randomUUID(),
    scores: Object.fromEntries(players.map((player) => [player.id, null])),
  };
}

function createParty(names) {
  const players = [];
  for (const name of names) {
    players.push(createPlayer(name, players));
  }

  return {
    playedAt: Date.now(),
    players,
    rounds: [createRound(players)],
    games: [],
  };
}

// ---------- Storage ----------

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

function normalizeTimestamp(value) {
  return Number.isFinite(value) && value > 0 ? value : Date.now();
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

    // Only people at the table need distinct colors, see seatPlayer.
    const isAbsent = player.isAbsent === true;
    const seated = players.filter((entry) => !entry.isAbsent);
    const isColorFree = isAbsent || !seated.some((entry) => entry.color === player.color);
    const hasColor = Number.isInteger(player.color) && player.color >= 0 && isColorFree;

    players.push({
      id,
      name: normalizedName,
      color: hasColor ? player.color : nextFreeColor(seated),
      isAbsent,
      carriedWins: clampScore(player.carriedWins),
    });
  }

  return players;
}

function normalizeRounds(roundsInput, players) {
  if (!Array.isArray(roundsInput)) {
    return [createRound(players)];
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

  return rounds.length ? rounds : [createRound(players)];
}

function normalizeGames(gamesInput) {
  if (!Array.isArray(gamesInput)) {
    return [];
  }

  const games = [];
  for (const game of gamesInput) {
    const players = normalizePlayers(game?.players).map(({ id, name, color }) => ({ id, name, color }));
    // Scores are matched by position, so a game with unreadable players cannot be restored.
    if (!players.length || players.length !== game.players.length || !Array.isArray(game.rounds)) {
      continue;
    }

    games.push({
      playedAt: normalizeTimestamp(game.playedAt),
      players,
      rounds: game.rounds
        .filter(Array.isArray)
        .map((scores) => players.map((_, index) => normalizeScore(scores[index]))),
      winnerIds: Array.isArray(game.winnerIds)
        ? game.winnerIds.filter((id) => players.some((player) => player.id === id))
        : [],
    });
  }

  return games;
}

function normalizeParty(partyInput) {
  const players = normalizePlayers(partyInput?.players);
  return {
    playedAt: normalizeTimestamp(partyInput?.playedAt),
    players,
    rounds: normalizeRounds(partyInput?.rounds, players),
    games: normalizeGames(partyInput?.games),
  };
}

// The old format counted wins per name across all games and archived single games.
function migrateLegacyState(legacy) {
  const party = normalizeParty(legacy);

  for (const [name, count] of Object.entries(legacy.wins ?? {})) {
    const normalizedName = normalizePlayerName(name).slice(0, 20);
    const wins = clampScore(count);
    if (!normalizedName || !wins) {
      continue;
    }

    let player = findMember(normalizedName, party);
    if (!player) {
      player = { ...createPlayer(normalizedName, party.players), isAbsent: true };
      party.players.push(player);
    }
    player.carriedWins += wins;
  }

  // Every archived game becomes a small party of its own: finished ones as a game, open ones as the running game.
  const archive = normalizeGames(legacy.archive).map((game) => {
    const isFinished = game.winnerIds.length > 0;
    return {
      playedAt: game.playedAt,
      players: normalizePlayers(game.players),
      rounds: isFinished ? [createRound(game.players)] : expandRounds(game),
      games: isFinished ? [game] : [],
    };
  });

  return { party, archive, activeAt: party.playedAt };
}

function readStorage(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    // Corrupted or unavailable storage counts as empty.
    return null;
  }
}

function loadStateFromStorage() {
  const stored = readStorage(STORAGE_KEY);
  const legacy = stored ? null : readStorage(LEGACY_STORAGE_KEY);

  if (stored) {
    const archive = Array.isArray(stored.archive) ? stored.archive : [];
    state.party = normalizeParty(stored.party);
    state.archive = archive.map((party) => normalizeParty(party)).filter(hasProgress);
    state.activeAt = normalizeTimestamp(stored.activeAt);
  } else if (legacy) {
    Object.assign(state, migrateLegacyState(legacy));
  }

  prevGameOver = hasReachedTarget();
}

// A tab that was left open takes over what another tab has saved since. Its next change would overwrite it otherwise.
function syncWithOtherTabs() {
  const stored = readStorage(STORAGE_KEY);
  if (!(stored?.activeAt > state.activeAt)) {
    return;
  }

  // Open dialogs still refer to the outdated state.
  for (const dialog of document.querySelectorAll('dialog[open]')) {
    dialog.close();
  }
  loadStateFromStorage();
  render();
}

function saveStateToStorage() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage write errors (e.g. private mode/quota exceeded).
  }
}

// ---------- Scoring ----------

// Everyone who is playing right now, in seating order.
function getPlayers(party = state.party) {
  return party.players.filter((player) => !player.isAbsent);
}

function findMember(name, party = state.party) {
  return party.players.find((player) => player.name.toLowerCase() === name.toLowerCase());
}

// The scoring helpers take any { players, rounds } and default to the running game.
function getRunningGame(party = state.party) {
  return { players: getPlayers(party), rounds: party.rounds };
}

function getTotalsMap({ players, rounds } = getRunningGame()) {
  // Totals are recomputed from rounds on each render to keep state minimal.
  const totals = {};
  for (const player of players) {
    totals[player.id] = rounds.reduce((sum, round) => sum + (round.scores[player.id] ?? 0), 0);
  }

  return totals;
}

function getRanking(game = getRunningGame()) {
  const totals = getTotalsMap(game);
  return game.players
    .map((player) => ({ id: player.id, name: player.name, total: totals[player.id] }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'de'));
}

// Tie handling: every leader counts as a winner.
function getLeaders(game) {
  const ranking = getRanking(game);
  return ranking.filter((entry) => entry.total === ranking[0].total);
}

function getPositionMap(game) {
  const positions = {};
  let previousScore;
  let previousPosition = 0;

  getRanking(game).forEach((entry, index) => {
    const position = entry.total === previousScore ? previousPosition : index + 1;
    positions[entry.id] = position;
    previousScore = entry.total;
    previousPosition = position;
  });

  return positions;
}

function hasReachedTarget(game) {
  return Object.values(getTotalsMap(game)).some((total) => total >= TARGET_SCORE);
}

function hasPoints(game) {
  return Object.values(getTotalsMap(game)).some((total) => total > 0);
}

function isRoundEmpty(round, players) {
  return players.every((player) => (round.scores[player.id] ?? null) === null);
}

function getWins(player, party = state.party) {
  return player.carriedWins + party.games.filter((game) => game.winnerIds.includes(player.id)).length;
}

function getPoints(player) {
  return getTotalsMap({ players: [player], rounds: state.party.rounds })[player.id];
}

function hasPlayed(player) {
  const isInFinishedGame = state.party.games.some((game) => game.players.some((entry) => entry.id === player.id));
  return isInFinishedGame || getWins(player) > 0 || getPoints(player) > 0;
}

// A party with points or wins is worth keeping, absent players included.
function hasProgress({ players, rounds, games } = state.party) {
  return games.length > 0 || players.some((player) => player.carriedWins > 0) || hasPoints({ players, rounds });
}

// ---------- Dialog Helpers ----------

// Opens a dialog and resolves with the value of the button that closed it, or '' if it was dismissed.
function openDialog(dialog) {
  closePad();
  dialog.returnValue = '';
  dialog.showModal();

  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true });
  });
}

// Generic popup for info and confirmation. Resolves with true only if the confirm button was used.
async function showPopup({ eyebrow, title, message, confirmLabel, cancelLabel = '', isDanger = false }) {
  el.appDialogEyebrow.textContent = eyebrow;
  el.appDialogTitle.textContent = title;
  el.appDialogMessage.textContent = message;
  el.appDialogConfirm.textContent = confirmLabel;
  el.appDialogConfirm.classList.toggle('btn-danger', isDanger);
  el.appDialogCancel.textContent = cancelLabel;
  el.appDialogCancel.hidden = !cancelLabel;

  return (await openDialog(el.appDialog)) === 'confirm';
}

function showAlert(title, message) {
  return showPopup({ eyebrow: 'Hinweis', title, message, confirmLabel: 'Verstanden' });
}

// Wrapper for dangerous/irreversible actions requiring user confirmation.
function showConfirm(title, message, confirmLabel) {
  return showPopup({
    eyebrow: 'Bestätigung',
    title,
    message,
    confirmLabel,
    cancelLabel: 'Abbrechen',
    isDanger: true,
  });
}

// Lets the browser block a form while the name is missing or belongs to someone else in this party.
function watchNameInput(input, ownPlayer) {
  const validate = () => {
    const name = normalizePlayerName(input.value);
    const member = findMember(name);
    let message = '';
    if (!name) {
      message = 'Bitte gib einen Namen ein.';
    } else if (member?.isAbsent) {
      message = `${member.name} gehört schon zur Party und kann über die Spielerliste zurückkommen.`;
    } else if (member && member !== ownPlayer) {
      message = `${member.name} spielt schon mit.`;
    }
    input.setCustomValidity(message);
  };

  input.oninput = validate;
  validate();
}

// ---------- Players ----------

// Lets a new or returning player join the running game.
function seatPlayer(player) {
  const others = getPlayers().filter((entry) => entry !== player);
  if (others.some((entry) => entry.color === player.color)) {
    player.color = nextFreeColor(others);
  }

  player.isAbsent = false;
  fillMissingScores(player);
}

// Rounds played without someone count as 0, only the current one is still open.
function fillMissingScores(player) {
  state.party.rounds.forEach((round, index, rounds) => {
    round.scores[player.id] ??= index === rounds.length - 1 ? null : 0;
  });
}

function clearScores(player) {
  for (const round of state.party.rounds) {
    delete round.scores[player.id];
  }
}

async function addPlayer(name) {
  const normalized = normalizePlayerName(name);
  if (!normalized) {
    return false;
  }

  const member = findMember(normalized);
  if (member && !member.isAbsent) {
    await showAlert('Name schon vorhanden', 'Bitte wähle einen anderen Spielernamen.');
    return false;
  }

  // Someone who was taken out comes back with their wins.
  const player = member ?? createPlayer(normalized);
  if (!member) {
    state.party.players.push(player);
  }
  seatPlayer(player);
  commit();
  return true;
}

// The same person under another name, in finished games of this party as well.
function renamePlayer(player, name) {
  const oldName = player.name;
  player.name = name;

  for (const game of state.party.games) {
    // Someone else may have had this seat back then, their name stays.
    const entry = game.players.find(({ id }) => id === player.id);
    if (entry?.name === oldName) {
      entry.name = name;
    }
  }
}

function takeOutPlayer(player) {
  if (hasPlayed(player)) {
    // Keeps wins and points, so the player can come back.
    player.isAbsent = true;
  } else {
    deletePlayer(player);
  }
}

function deletePlayer(player) {
  state.party.players = state.party.players.filter((entry) => entry !== player);
  clearScores(player);
}

function replacePlayer(player, name, { takesWins, takesPoints }) {
  if (takesWins) {
    // Same seat, new name: the wins stay. Finished games still show who played them.
    player.name = name;
    if (!takesPoints) {
      clearScores(player);
    }
    seatPlayer(player);
    return;
  }

  const { players, rounds } = state.party;
  const successor = createPlayer(name);
  players.splice(players.indexOf(player) + 1, 0, successor);

  if (takesPoints) {
    for (const round of rounds) {
      round.scores[successor.id] = round.scores[player.id] ?? null;
    }
    clearScores(player);
  }

  takeOutPlayer(player);
  seatPlayer(successor);
}

async function openPlayerDialog(player) {
  const points = getPoints(player);
  const info = [formatCount(getWins(player), 'Sieg', 'Siege')];
  if (points > 0) {
    info.push(`${formatCount(points, 'Punkt', 'Punkte')} im laufenden Spiel`);
  }

  el.playerDialogStatus.textContent = player.isAbsent ? 'Gerade nicht dabei' : 'Spielt mit';
  el.playerDialogName.textContent = player.name;
  el.playerDialogInfo.textContent = info.join(' · ');
  el.playerTakeOutNote.textContent = hasPlayed(player)
    ? 'Siege und Punkte bleiben für später gespeichert'
    : 'Noch ohne Punkte und Siege, wird ganz entfernt';
  for (const button of el.playerDialog.querySelectorAll('[data-when]')) {
    button.hidden = (button.dataset.when === 'absent') !== player.isAbsent;
  }

  switch (await openDialog(el.playerDialog)) {
    case 'rename':
      await askToRename(player);
      break;
    case 'replace':
      await askToReplace(player);
      break;
    case 'take-out':
      takeOutPlayer(player);
      commit();
      break;
    case 'bring-back':
      seatPlayer(player);
      commit();
      break;
    case 'delete':
      await askToDelete(player);
      break;
  }
}

async function askToRename(player) {
  el.renamePlayerInput.value = player.name;
  watchNameInput(el.renamePlayerInput, player);

  const closed = openDialog(el.renameDialog);
  el.renamePlayerInput.select();
  if ((await closed) !== 'save') {
    return;
  }

  renamePlayer(player, normalizePlayerName(el.renamePlayerInput.value));
  commit();
}

async function askToReplace(player) {
  const wins = getWins(player);
  const winsLabel = formatCount(wins, 'Sieg', 'Siege');
  const points = getPoints(player);

  el.replaceDialogTitle.textContent = `Wer ersetzt ${player.name}?`;
  el.replaceNameInput.value = '';
  watchNameInput(el.replaceNameInput);

  // Hidden options stay checked: there is nothing to leave behind.
  el.replaceWinsOption.hidden = wins === 0;
  el.replaceWinsInput.checked = true;
  el.replaceWinsLabel.textContent = `${winsLabel} übernehmen`;
  el.replacePointsOption.hidden = points === 0;
  el.replacePointsInput.checked = true;
  el.replacePointsLabel.textContent = `${formatCount(points, 'Punkt', 'Punkte')} im laufenden Spiel übernehmen`;

  const updateNote = () => {
    if (!wins) {
      el.replaceNote.textContent = `${player.name} gehört danach nicht mehr zu dieser Party.`;
    } else if (el.replaceWinsInput.checked) {
      el.replaceNote.textContent = `${player.name} gibt ${winsLabel} ab und gehört danach nicht mehr zu dieser Party.`;
    } else {
      el.replaceNote.textContent = `${player.name} behält ${winsLabel} und kann später zurückkommen.`;
    }
  };
  el.replaceWinsInput.onchange = updateNote;
  updateNote();

  const closed = openDialog(el.replaceDialog);
  el.replaceNameInput.focus();
  if ((await closed) !== 'replace') {
    return;
  }

  replacePlayer(player, normalizePlayerName(el.replaceNameInput.value), {
    takesWins: el.replaceWinsInput.checked,
    takesPoints: el.replacePointsInput.checked,
  });
  commit();
}

async function askToDelete(player) {
  const wins = formatCount(getWins(player), 'Sieg', 'Siegen');
  const confirmed = await showConfirm(
    `${player.name} ganz entfernen`,
    `${player.name} wird mit ${wins} aus dieser Party gelöscht. Beendete Spiele bleiben erhalten.`,
    'Entfernen',
  );
  if (!confirmed) {
    return;
  }

  deletePlayer(player);
  commit();
}

// Names from earlier parties as a typing aid. Nothing else is carried over.
function getKnownNames() {
  const seenNames = new Set(state.party.players.map((player) => player.name.toLowerCase()));
  const candidates = [state.party, ...getArchiveNewestFirst()]
    .flatMap((party) => [party, ...party.games])
    .flatMap(({ players }) => players.map((player) => player.name));

  return candidates
    .filter((name) => {
      const key = name.toLowerCase();
      const isNew = !seenNames.has(key);
      seenNames.add(key);
      return isNew;
    })
    .slice(0, MAX_KNOWN_NAMES);
}

// ---------- Rounds ----------

async function addRound() {
  const players = getPlayers();
  if (!players.length) {
    await showAlert('Spieler fehlen', 'Bitte füge zuerst mindestens einen Spieler hinzu.');
    return;
  }

  const { rounds } = state.party;
  const round = createRound();
  rounds.push(round);
  commit();

  if (usePad) {
    openPad(round.id, players[0].id);
  } else {
    focusScoreInput((rounds.length - 1) * players.length);
  }
}

async function removeRound(roundId) {
  const confirmed = await showConfirm('Runde löschen', 'Möchtest du diese Runde wirklich löschen?', 'Löschen');
  if (!confirmed) {
    return;
  }

  state.party.rounds = state.party.rounds.filter((round) => round.id !== roundId);
  commit();
}

function updateScore(roundId, playerId, value) {
  const { party } = state;
  const round = party.rounds.find((item) => item.id === roundId);
  if (!round) {
    return;
  }

  // Score inputs are sanitized centrally: integer + non-negative, or null when left empty.
  const score = normalizeScore(value);
  if (score !== (round.scores[playerId] ?? null)) {
    party.playedAt = Date.now();
  }
  round.scores[playerId] = score;
  commit();
}

function focusScoreInput(order) {
  const target = el.roundsTbody.querySelector(`[data-score-order="${order}"]`);
  if (!target) {
    return;
  }

  target.focus();
  target.select();
}

// ---------- Games ----------

// Finished games are stored as plain score arrays in player order, which keeps the storage small.
function compactRounds({ players, rounds }) {
  return rounds
    .filter((round) => !isRoundEmpty(round, players))
    .map((round) => players.map((player) => round.scores[player.id] ?? null));
}

function expandRounds(game) {
  return game.rounds.map((scores) => ({
    id: crypto.randomUUID(),
    scores: Object.fromEntries(game.players.map((player, index) => [player.id, scores[index]])),
  }));
}

function getWinnerNames(game) {
  return formatNames(game.players.filter((player) => game.winnerIds.includes(player.id)));
}

// Ends the running game, adds it to the party and starts the next one with the same players.
function finishGame({ hasWinner }) {
  const { party } = state;
  const game = getRunningGame();

  party.games.push({
    playedAt: party.playedAt,
    players: game.players.map(({ id, name, color }) => ({ id, name, color })),
    rounds: compactRounds(game),
    winnerIds: hasWinner ? getLeaders(game).map((leader) => leader.id) : [],
  });
  party.rounds = [createRound()];
  prevGameOver = false;
}

function canReopenLastGame() {
  const { players, rounds } = getRunningGame();
  return state.party.games.length > 0 && rounds.every((round) => isRoundEmpty(round, players));
}

// Undoes finishGame. The win disappears with it, since wins are counted from the finished games.
function reopenLastGame() {
  const { party } = state;
  party.rounds = expandRounds(party.games.pop());
  getPlayers().forEach(fillMissingScores);
  prevGameOver = hasReachedTarget();
}

// Players without a score in a round that has already been started.
function getMissingPlayers() {
  const round = state.party.rounds.at(-1);
  const players = getPlayers();
  if (!round || isRoundEmpty(round, players)) {
    return [];
  }

  return players.filter((player) => (round.scores[player.id] ?? null) === null);
}

async function askToFinishGame() {
  const leaders = getLeaders();
  const names = formatNames(leaders);
  const { total } = leaders[0];
  const isTie = leaders.length > 1;
  const isOver = hasReachedTarget();
  const missing = getMissingPlayers();
  const message = [];

  if (isOver && isTie) {
    message.push(`${names} haben je ${total} Punkte und bekommen je einen Sieg.`);
  } else if (isOver) {
    message.push(`${names} hat ${total} Punkte und bekommt einen Sieg.`);
  } else {
    message.push(`Noch hat niemand ${TARGET_SCORE} Punkte. ${names} ${isTie ? 'führen' : 'führt'} mit ${total}.`);
  }
  if (missing.length) {
    message.push(`In der aktuellen Runde fehlen noch Punkte von ${formatNames(missing)}.`);
  }

  el.finishDialogStatus.textContent = `Spiel ${state.party.games.length + 1}`;
  el.finishDialogMessage.textContent = message.join(' ');
  if (isOver) {
    el.finishDialogTitle.textContent = isTie ? 'Gleichstand!' : `${names} gewinnt!`;
    el.finishWithWinBtn.textContent = 'Nächstes Spiel';
  } else {
    el.finishDialogTitle.textContent = 'Spiel vorzeitig beenden?';
    el.finishWithWinBtn.textContent = `Sieg für ${names}`;
  }
  // Without a win only as long as nobody has reached the target.
  el.finishNoWinBtn.hidden = isOver;

  const choice = await openDialog(el.finishDialog);
  if (!choice) {
    return;
  }

  finishGame({ hasWinner: choice === 'with-win' });
  commit();
  showTable();
}

// The games of a party as shown in lists, newest first.
function getGameEntries(party) {
  const entries = party.games.map((game, index) => ({
    game,
    number: index + 1,
    playedAt: game.playedAt,
    players: game.players,
    rounds: expandRounds(game),
    result: game.winnerIds.length ? `👑 ${getWinnerNames(game)}` : 'Ohne Sieg',
  }));

  // An earlier party may have stopped in the middle of a game.
  const running = getRunningGame(party);
  if (party !== state.party && hasPoints(running)) {
    entries.push({
      ...running,
      game: null,
      number: entries.length + 1,
      playedAt: party.playedAt,
      result: 'Läuft noch',
    });
  }

  return entries.reverse();
}

async function openGameDialog(entry) {
  const { party } = state;
  const playedRounds = entry.rounds.filter((round) => !isRoundEmpty(round, entry.players));
  const isInCurrentParty = party.games.includes(entry.game);

  el.gameDialogStatus.textContent = `Spiel ${entry.number}`;
  el.gameDialogTitle.textContent = entry.result;
  el.gameDialogInfo.textContent = `${dateFormat.format(entry.playedAt)} · ${formatCount(playedRounds.length, 'Runde', 'Runden')}`;
  renderRankingItems(el.gameDialogRanking, entry);
  el.gameReopenBtn.hidden = !(entry.game && entry.game === party.games.at(-1) && canReopenLastGame());
  el.gameDeleteBtn.hidden = !isInCurrentParty;

  const closed = openDialog(el.gameDialog);
  // The canvas needs its real size, so the chart is only drawn once the dialog is visible.
  const chart = createScoreChart(el.gameDialogCanvas);
  updateScoreChart(chart, entry, 'none');
  const choice = await closed;
  chart.destroy();

  if (choice === 'reopen') {
    reopenLastGame();
    commit();
    showTable();
  } else if (choice === 'delete') {
    await askToDeleteGame(entry);
  }
}

async function askToDeleteGame({ game, number }) {
  const { party } = state;
  const lostWin = game.winnerIds.length ? ` Der Sieg von ${getWinnerNames(game)} zählt dann nicht mehr.` : '';
  const confirmed = await showConfirm(
    `Spiel ${number} löschen`,
    `Möchtest du dieses Spiel wirklich aus der Party löschen?${lostWin}`,
    'Löschen',
  );
  if (!confirmed) {
    return;
  }

  party.games = party.games.filter((entry) => entry !== game);
  commit();
}

// ---------- Parties ----------

function getArchiveNewestFirst() {
  return [...state.archive].sort((a, b) => b.playedAt - a.playedAt);
}

// Makes another party the current one. The old one stays in the archive exactly as it is.
function switchParty(party) {
  if (hasProgress()) {
    state.archive.push(state.party);
  }

  state.archive = state.archive.filter((entry) => entry !== party);
  state.party = party;
  prevGameOver = hasReachedTarget();
}

async function askForNewParty(source = state.party) {
  el.newPartyPlayers.replaceChildren(...source.players.map((player) => createCheckItem(player.name, !player.isAbsent)));
  el.newPartyNameInput.value = '';
  el.newPartyNote.hidden = !hasProgress();

  if ((await openDialog(el.newPartyDialog)) !== 'start') {
    return false;
  }

  // A name that was typed but not added yet counts as well.
  addNameToNewParty();
  const checked = el.newPartyPlayers.querySelectorAll('input:checked');
  switchParty(createParty([...checked].map((input) => input.value)));
  commit();
  showTable();
  return true;
}

function createCheckItem(name, isChecked) {
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.value = name;
  input.checked = isChecked;

  const item = createNode('label', 'check-item');
  item.append(input, createNode('span', '', name));
  return item;
}

function addNameToNewParty() {
  const name = normalizePlayerName(el.newPartyNameInput.value);
  el.newPartyNameInput.value = '';
  if (!name) {
    return;
  }

  const inputs = [...el.newPartyPlayers.querySelectorAll('input')];
  const existing = inputs.find((input) => input.value.toLowerCase() === name.toLowerCase());
  if (existing) {
    existing.checked = true;
  } else {
    el.newPartyPlayers.append(createCheckItem(name, true));
  }
}

async function openPartyDialog(party) {
  el.partyDialogTitle.textContent = dateFormat.format(party.playedAt);
  renderWinsList(el.partyDialogWins, party);
  renderGamesList(el.partyDialogGames, party);
  el.partyDialogNote.hidden = !hasProgress();

  switch (await openDialog(el.partyDialog)) {
    case 'resume':
      switchParty(party);
      commit();
      showTable();
      break;
    case 'new':
      await askForNewParty(party);
      break;
    case 'delete':
      await askToDeleteParty(party);
      break;
  }
}

async function askToDeleteParty(party) {
  const confirmed = await showConfirm(
    'Party löschen',
    `Möchtest du die Party vom ${dateFormat.format(party.playedAt)} mit allen Spielen und Siegen wirklich löschen?`,
    'Löschen',
  );
  if (!confirmed) {
    return;
  }

  state.archive = state.archive.filter((entry) => entry !== party);
  commit();
}

async function askAfterLongBreak() {
  const isLongBreak = Date.now() - state.activeAt > LONG_BREAK_MS;
  if (!isLongBreak || !hasProgress() || document.querySelector('dialog[open]')) {
    return;
  }

  const { party } = state;
  const players = getPlayers();
  const wantsNewParty = await showPopup({
    eyebrow: 'Willkommen zurück',
    title: 'Geht die letzte Party weiter?',
    message:
      `Zuletzt gespielt am ${dateFormat.format(party.playedAt)} mit ` +
      `${formatNames(players.length ? players : party.players)}. ` +
      'Beim Fortsetzen zählen die Siege weiter, in einer neuen Party starten alle bei 0.',
    confirmLabel: 'Neue Party',
    cancelLabel: 'Fortsetzen',
  });

  if (wantsNewParty && (await askForNewParty())) {
    return;
  }

  // Going on counts as activity, so the question is not asked again.
  commit();
}

function clearAllData() {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Ignore storage access issues and still reset in-memory state.
  }

  state.party = createParty([]);
  state.archive = [];
  prevGameOver = false;
  commit();
}

// Every change made by the user ends here. Rendering alone never saves, see syncWithOtherTabs.
function commit() {
  state.activeAt = Date.now();
  saveStateToStorage();
  render();
}

// ---------- Score Pad ----------

function getPadValue() {
  if (pad.digits === '' && !pad.bonus) {
    return null;
  }

  return Number(pad.digits) + (pad.bonus ? FLIP7_BONUS : 0);
}

function openPad(roundId, playerId) {
  const round = state.party.rounds.find((item) => item.id === roundId);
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
  const round = state.party.rounds.find((item) => item.id === pad.roundId);
  const players = getPlayers();
  const start = players.findIndex((player) => player.id === pad.playerId);

  for (let step = 1; step < players.length; step += 1) {
    const player = players[(start + step) % players.length];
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
  const roundIndex = pad ? state.party.rounds.findIndex((round) => round.id === pad.roundId) : -1;
  const player = pad ? getPlayers().find((entry) => entry.id === pad.playerId) : undefined;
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

  el.pad.style.setProperty('--player-color', playerColor(player));
  el.padName.textContent = player.name;
  el.padMeta.textContent = `Runde ${roundIndex + 1} · Gesamt ${getPoints(player)}`;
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

function createNode(tag, className = '', text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function createColorSwatch(player) {
  const swatch = createNode('span', 'player-swatch');
  swatch.style.background = playerColor(player);
  swatch.setAttribute('aria-hidden', 'true');
  return swatch;
}

// Brings the score table into view. On a phone the player list above it is folded away.
function showTable() {
  const hasPlayers = getPlayers().length > 0;
  if (mobilePlayersQuery.matches) {
    el.playersDetails.open = !hasPlayers;
  }
  (hasPlayers ? el.roundsCard : el.playersCard).scrollIntoView();
}

function renderPlayers() {
  const players = getPlayers();
  const absentPlayers = state.party.players.filter((player) => player.isAbsent);
  el.playersCount.textContent = players.length ? `(${players.length})` : '';

  if (!state.party.players.length) {
    el.playersList.replaceChildren(createNode('li', '', 'Noch keine Spieler'));
    return;
  }

  el.playersList.replaceChildren(
    ...[...players, ...absentPlayers].map((player) => {
      const button = createNode('button', player.isAbsent ? 'player-chip player-chip--absent' : 'player-chip');
      button.type = 'button';
      button.append(createColorSwatch(player), createNode('span', 'player-name', player.name));
      if (player.isAbsent) {
        button.append(createNode('span', 'absent-note', 'nicht dabei'));
      }
      const icon = createNode('span', 'player-more', '⋯');
      icon.setAttribute('aria-hidden', 'true');
      button.append(icon);
      button.addEventListener('click', () => {
        void openPlayerDialog(player);
      });

      const item = document.createElement('li');
      item.append(button);
      return item;
    }),
  );
}

function renderKnownNames() {
  const names = getKnownNames();
  el.knownPlayers.hidden = names.length === 0;
  el.knownPlayersList.replaceChildren(
    ...names.map((name) => {
      const button = createNode('button', 'known-player-btn', `+ ${name}`);
      button.type = 'button';
      button.setAttribute('aria-label', `${name} hinzufügen`);
      button.addEventListener('click', () => {
        void addPlayer(name);
      });
      return button;
    }),
  );

  // The same names as suggestions for the text fields in the dialogs.
  el.knownNames.replaceChildren(
    ...names.map((name) => {
      const option = document.createElement('option');
      option.value = name;
      return option;
    }),
  );
}

function renderRoundsTable() {
  const players = getPlayers();
  const { rounds, games } = state.party;

  el.roundsThead.innerHTML = '';
  el.roundsTbody.innerHTML = '';
  el.roundsTfoot.innerHTML = '';
  el.gameNumber.textContent = `Spiel ${games.length + 1}`;
  // Drives the shared column widths of the header and body tables.
  el.roundsCard.style.setProperty('--player-count', String(players.length));

  const totals = getTotalsMap();
  const reachedTarget = hasReachedTarget();
  const winningPlayerIds = new Set(reachedTarget ? getLeaders().map((leader) => leader.id) : []);

  const headRow = document.createElement('tr');
  headRow.append(createNode('th', '', 'Runde'));

  for (const player of players) {
    const playerHead = document.createElement('th');
    const playerLabel = createNode('span', 'head-name', player.name);
    playerHead.title = player.name;
    if (winningPlayerIds.has(player.id)) {
      playerLabel.textContent = `👑 ${player.name}`;
      playerHead.classList.add('winner-column-head');
      playerHead.title = `${player.name} führt`;
    }
    playerHead.append(playerLabel, createColorSwatch(player));
    headRow.append(playerHead);
  }

  const actionHead = createNode('th', 'action-col');
  actionHead.setAttribute('aria-label', 'Aktion');
  headRow.append(actionHead);
  el.roundsThead.append(headRow);

  if (!players.length) {
    el.roundsTbody.append(createPlaceholderRow('Keine Spieler vorhanden.', 3));
    renderRoundsActions({ reachedTarget: false, canAddRound: false });
    prevGameOver = false;
    return;
  }

  if (!rounds.length) {
    el.roundsTbody.append(createPlaceholderRow('Noch keine Runde. Tippe auf „+ Neue Runde“.', players.length + 2));
  }

  for (let roundIndex = 0; roundIndex < rounds.length; roundIndex += 1) {
    const round = rounds[roundIndex];
    const isCurrentRound = roundIndex === rounds.length - 1;

    if (isCurrentRound && roundIndex > 0) {
      const dividerRow = createNode('tr', 'round-divider');
      const divider = document.createElement('td');
      divider.colSpan = players.length + 2;
      divider.append(createNode('span', '', 'Aktuelle Runde'));
      dividerRow.append(divider);
      el.roundsTbody.append(dividerRow);
    }

    const row = createNode('tr', isCurrentRound ? 'round-current' : 'round-past');
    const roundCell = createNode('td', '', String(roundIndex + 1));
    roundCell.setAttribute('aria-label', `Runde ${roundIndex + 1}`);
    row.append(roundCell);

    players.forEach((player, playerIndex) => {
      const scoreCell = document.createElement('td');
      if (winningPlayerIds.has(player.id)) {
        scoreCell.classList.add('winner-column-cell');
      }
      // Stable keyboard navigation order across the complete score grid.
      const scoreOrder = roundIndex * players.length + playerIndex;
      const input = createScoreInput(round, player, scoreOrder);
      input.setAttribute('aria-label', `${player.name}, Runde ${roundIndex + 1}`);
      scoreCell.append(input);
      row.append(scoreCell);
    });

    const deleteBtn = createNode('button', 'table-action-btn delete-round-btn', '−');
    deleteBtn.type = 'button';
    deleteBtn.title = `Runde ${roundIndex + 1} löschen`;
    deleteBtn.addEventListener('click', () => {
      void removeRound(round.id);
    });

    const actionWrap = createNode('div', 'round-cell-end');
    actionWrap.append(deleteBtn);
    const actionCell = createNode('td', 'action-col');
    actionCell.append(actionWrap);
    row.append(actionCell);

    el.roundsTbody.append(row);
  }

  const totalRow = createFooterRow('Gesamt', players, (cell, player) => {
    cell.textContent = totals[player.id];
    if (winningPlayerIds.has(player.id)) {
      cell.classList.add('winner-column-cell', 'winner-total-cell');
    }
  });
  el.roundsTfoot.append(totalRow);

  const positions = getPositionMap();
  const rankRow = createFooterRow('Platz', players, (cell, player) => {
    const badge = createNode('span', 'table-rank', `#${positions[player.id]}`);
    if (winningPlayerIds.has(player.id)) {
      cell.classList.add('winner-column-cell');
      badge.classList.add('winner-rank-badge');
    }
    cell.append(badge);
  });
  rankRow.classList.add('footer-rank-row');
  el.roundsTfoot.append(rankRow);

  if (games.length || players.some((player) => getWins(player) > 0)) {
    const winsRow = createFooterRow('Siege', players, (cell, player) => {
      cell.textContent = getWins(player);
    });
    winsRow.classList.add('footer-wins-row');
    el.roundsTfoot.append(winsRow);
  }

  renderRoundsActions({ reachedTarget, canAddRound: true });
  prevGameOver = reachedTarget;
}

function createPlaceholderRow(text, colSpan) {
  const cell = createNode('td', '', text);
  cell.colSpan = colSpan;
  const row = document.createElement('tr');
  row.append(cell);
  return row;
}

function createFooterRow(label, players, fillCell) {
  const row = document.createElement('tr');
  row.append(createNode('td', '', label));
  for (const player of players) {
    const cell = document.createElement('td');
    fillCell(cell, player);
    row.append(cell);
  }
  row.append(createNode('td', 'action-col'));
  return row;
}

function createScoreInput(round, player, scoreOrder) {
  const input = createNode('input', 'points-input');
  input.type = 'number';
  input.min = '0';
  input.step = '1';
  input.dataset.scoreOrder = String(scoreOrder);
  input.tabIndex = 100 + scoreOrder;
  input.value = round.scores[player.id] ?? '';
  input.placeholder = '–';
  input.readOnly = usePad;
  input.dataset.roundId = round.id;
  input.dataset.playerId = player.id;

  let wasFocused = false;
  input.addEventListener('pointerdown', (event) => {
    wasFocused = document.activeElement === input;
    // Decide before focus happens: a read-only field never opens the phone keyboard.
    setUsePad(event.pointerType !== 'mouse');
  });
  input.addEventListener('click', () => {
    if (usePad) {
      openPad(round.id, player.id);
    } else {
      closePad();
      // Typing replaces the old value. A second click places the cursor as usual.
      if (!wasFocused) {
        input.select();
      }
    }
  });
  input.addEventListener('change', () => {
    if (isRendering) {
      return;
    }
    updateScore(round.id, player.id, input.value);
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

    if (event.key !== 'Tab' && event.key !== 'Enter') {
      return;
    }

    event.preventDefault();
    const nextOrder = scoreOrder + (event.key === 'Tab' && event.shiftKey ? -1 : 1);
    if (nextOrder < 0) {
      input.blur();
      return;
    }

    // Persist current value before jumping to the next/previous field.
    updateScore(round.id, player.id, input.value);
    focusScoreInput(nextOrder);
  });

  return input;
}

function renderRoundsActions({ reachedTarget, canAddRound }) {
  const addRoundBtn = createNode('button', 'rounds-action-btn rounds-action-btn-secondary', '+ Neue Runde');
  addRoundBtn.type = 'button';
  addRoundBtn.disabled = !canAddRound;
  addRoundBtn.addEventListener('click', () => {
    void addRound();
  });
  el.roundsActions.replaceChildren(addRoundBtn);

  if (!reachedTarget) {
    return;
  }

  const nextGameBtn = createNode('button', 'rounds-action-btn next-game-btn', 'Nächstes Spiel');
  nextGameBtn.type = 'button';
  // Only draws attention right after the target was reached, not on every later render.
  nextGameBtn.classList.toggle('next-game-btn--new', !prevGameOver);
  nextGameBtn.addEventListener('click', () => {
    void askToFinishGame();
  });
  el.roundsActions.append(nextGameBtn);
}

function renderRanking() {
  el.finishFromRankingBtn.hidden = !hasPoints();
  el.finishFromRankingBtn.textContent = hasReachedTarget() ? 'Nächstes Spiel' : 'Spiel beenden';

  if (!getPlayers().length) {
    el.statusText.textContent = 'Noch kein Spielstand vorhanden.';
  } else if (hasReachedTarget()) {
    el.statusText.textContent = `${TARGET_SCORE} Punkte erreicht. Das nächste Spiel kann beginnen.`;
  } else {
    el.statusText.textContent = 'Live-Platzierung während des Spiels.';
  }

  renderRankingItems(el.rankingList, getRunningGame());
}

function renderRankingItems(list, game) {
  const positions = getPositionMap(game);
  list.replaceChildren(
    ...getRanking(game).map((entry) => {
      const item = createNode('li', positions[entry.id] === 1 ? 'top' : '');
      item.append(
        createNode('span', '', `${positions[entry.id]}. ${entry.name}`),
        createNode('strong', '', `${entry.total} Punkte`),
      );
      return item;
    }),
  );
}

function renderWinsList(list, party) {
  const entries = party.players
    .map((player) => ({ player, wins: getWins(player, party) }))
    .sort((a, b) => b.wins - a.wins || a.player.name.localeCompare(b.player.name, 'de'));

  if (!party.games.length && !entries.some(({ wins }) => wins > 0)) {
    list.replaceChildren(createNode('p', '', 'Noch kein Spiel beendet.'));
    return;
  }

  list.replaceChildren(
    ...entries.map(({ player, wins }) => {
      const label = createNode('span', '', player.name);
      if (player.isAbsent) {
        label.append(' ', createNode('span', 'absent-note', 'nicht dabei'));
      }
      const row = createNode('div', player.isAbsent ? 'win-row win-row--absent' : 'win-row');
      row.append(label, createNode('strong', '', String(wins)));
      return row;
    }),
  );
}

// A tappable row, used for earlier parties and finished games.
function createListButton({ title, detail, status, onClick }) {
  const info = createNode('span', 'archive-info');
  info.append(createNode('strong', '', title), createNode('span', 'archive-names', detail));

  const button = createNode('button', 'archive-item');
  button.type = 'button';
  button.append(info, createNode('span', 'archive-status', status));
  button.addEventListener('click', onClick);
  return button;
}

function renderGamesList(list, party) {
  const entries = getGameEntries(party);
  if (!entries.length) {
    list.replaceChildren(createNode('p', '', 'Keine Spiele gespeichert.'));
    return;
  }

  list.replaceChildren(
    ...entries.map((entry) =>
      createListButton({
        title: `Spiel ${entry.number}`,
        detail: getRanking(entry)
          .map(({ name, total }) => `${name} ${total}`)
          .join(', '),
        status: entry.result,
        onClick: () => {
          void openGameDialog(entry);
        },
      }),
    ),
  );
}

function renderParty() {
  const { party } = state;
  renderWinsList(el.winsList, party);
  el.partyGames.hidden = party.games.length === 0;
  el.partyGamesCount.textContent = `(${party.games.length})`;
  renderGamesList(el.partyGamesList, party);
  el.newPartyBtn.hidden = !hasProgress();
}

function describeGames(party) {
  const hasOpenGame = hasPoints(getRunningGame(party));
  if (!party.games.length) {
    return hasOpenGame ? '1 offenes Spiel' : '';
  }

  return formatCount(party.games.length, 'Spiel', 'Spiele') + (hasOpenGame ? ' + 1 offen' : '');
}

function renderArchive() {
  const parties = getArchiveNewestFirst();
  const visibleParties = showFullArchive ? parties : parties.slice(0, ARCHIVE_PREVIEW_COUNT);

  el.archiveMoreBtn.hidden = parties.length <= ARCHIVE_PREVIEW_COUNT;
  el.archiveMoreBtn.textContent = showFullArchive ? 'Weniger anzeigen' : `Alle ${parties.length} Partys anzeigen`;

  if (!parties.length) {
    const hint = 'Noch keine früheren Partys. Startest du eine neue, landet die aktuelle hier.';
    el.archiveList.replaceChildren(createNode('p', '', hint));
    return;
  }

  el.archiveList.replaceChildren(
    ...visibleParties.map((party) =>
      createListButton({
        title: dateFormat.format(party.playedAt),
        detail: party.players.map((player) => player.name).join(', '),
        status: describeGames(party),
        onClick: () => {
          void openPartyDialog(party);
        },
      }),
    ),
  );
}

// Running totals per player: one point for the start, then one after every round that has scores.
function getScoreHistory(game) {
  const lastRound = game.rounds[game.rounds.length - 1];
  const isLastRoundEmpty = !lastRound || isRoundEmpty(lastRound, game.players);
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
  updateScoreChart(scoreChart, getRunningGame(), pad ? 'none' : undefined);
}

function render() {
  if (isPointerDown) {
    isRenderPending = true;
    return;
  }

  isRenderPending = false;
  isRendering = true;
  renderPlayers();
  renderKnownNames();
  renderRoundsTable();
  isRendering = false;
  renderPad();
  renderRanking();
  renderParty();
  renderArchive();
  renderChart();
}

function renderPending() {
  if (!isRenderPending) {
    return;
  }

  // The click may have moved the focus to another score field, which is about to be replaced.
  const { scoreOrder } = document.activeElement.dataset;
  render();
  if (scoreOrder !== undefined) {
    focusScoreInput(scoreOrder);
  }
}

// ---------- Event Wiring ----------

document.addEventListener(
  'pointerdown',
  () => {
    isPointerDown = true;
  },
  true,
);

for (const type of ['pointerup', 'pointercancel']) {
  document.addEventListener(
    type,
    () => {
      isPointerDown = false;
      // Only for presses that do not end in a click, which would be handled below first.
      setTimeout(renderPending);
    },
    true,
  );
}

// Runs after the handlers of the clicked element, but before the next key press can reach an outdated field.
document.addEventListener('click', renderPending);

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

el.finishFromRankingBtn.addEventListener('click', () => {
  void askToFinishGame();
});

el.newPartyBtn.addEventListener('click', () => {
  void askForNewParty();
});

el.newPartyAddBtn.addEventListener('click', () => {
  addNameToNewParty();
  el.newPartyNameInput.focus();
});

el.newPartyNameInput.addEventListener('keydown', (event) => {
  // Enter adds the name instead of starting the party.
  if (event.key === 'Enter') {
    event.preventDefault();
    addNameToNewParty();
  }
});

el.archiveMoreBtn.addEventListener('click', () => {
  showFullArchive = !showFullArchive;
  renderArchive();
});

el.resetAllDataBtn.addEventListener('click', async () => {
  const confirmed = await showConfirm(
    'Alle Daten löschen',
    'Möchtest du wirklich alle Spieler, Punkte, Siege und früheren Partys löschen? Diese Aktion kann nicht rückgängig gemacht werden.',
    'Alles löschen',
  );
  if (confirmed) {
    clearAllData();
  }
});

el.legalDialogOpenBtn.addEventListener('click', () => {
  void openDialog(el.legalDialog);
});

// Buttons that only dismiss their dialog. They do not submit, so Enter in a text field never triggers them.
document.addEventListener('click', (event) => {
  event.target.closest('[data-close]')?.closest('dialog').close();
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

// Changes made in another tab while this one is visible as well.
window.addEventListener('storage', syncWithOtherTabs);

// Phones freeze background tabs instead of reloading them, so catch up when this one comes back.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    syncWithOtherTabs();
    void askAfterLongBreak();
  }
});

initImpressumMail();
loadStateFromStorage();
syncPlayersDetailsMode();
if (mobilePlayersQuery.matches && getPlayers().length && hasProgress()) {
  // Resuming a running party on a phone: show the score table first.
  el.playersDetails.open = false;
}
render();
void askAfterLongBreak();
