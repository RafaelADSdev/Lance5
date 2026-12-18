import { createHmac, randomUUID } from 'node:crypto';
import { bid, expire, extend, migrateLegacyDraft, nominate, pause, resume, setPace, startDraft } from './auction-draft.mjs';
import { DEFAULT_PACE, STARTING_BALANCE, TEAM_SIZE, draftPool } from './auction-rules.mjs';
import { HttpError } from './errors.mjs';
import { hash, token } from './store.mjs';
import logoCatalog from './team-logos.json' with { type: 'json' };
import { clearTournament, drawTournament, setMatchResult, syncTournamentTeams } from './tournament.mjs';

const MAX_PLAYERS = 60;
const MAX_SPECTATOR_SESSIONS = 140;
const LANES = new Set(['top', 'jungle', 'mid', 'adc', 'support', 'fill']);
const TEAM_LOGO_IDS = new Set(Object.values(logoCatalog).flatMap(({ teams }) => teams.map(({ id }) => id)));
const DEMO_PLAYERS = [
  ['Vex do Barão', 'mid', 'Vex', true, false],
  ['Maré de Noxus', 'support', 'Nami', true, true],
  ['Bardo do Zap', 'support', 'Bard', false, false],
  ['Farol do Topo', 'top', 'Sett', false, false],
  ['Gank de Pijama', 'jungle', 'Ekko', false, true],
  ['Sentinela do Mid', 'mid', 'Ahri', false, false],
  ['Mira de Padaria', 'adc', 'Jhin', false, false],
  ['Tormenta do Rift', 'jungle', 'Vi', false, false],
  ['Dona do Topo', 'top', 'Irelia', false, false],
  ['Toca Qualquer Lane', 'fill', 'Jinx', false, true],
];

function roomName(value, defaultName) {
  if (value === undefined && defaultName) return defaultName;
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 60) {
    throw new HttpError(400, 'Informe um nome de sala com até 60 caracteres.');
  }
  return value.trim();
}

export function playerNick(value) {
  const nick = typeof value === 'string' ? value.trim() : '';
  if (!nick || nick.length > 32 || /[\p{Cc}]/u.test(nick)) {
    throw new HttpError(400, 'Informe um nick com até 32 caracteres.');
  }
  return nick;
}

export function playerLane(value) {
  if (!LANES.has(value)) throw new HttpError(400, 'Escolha a lane principal do jogador.');
  return value;
}

function prepareTeams(record) {
  const captains = record.room.players.filter((player) => player.captain);
  const existing = new Map(record.room.teams.map((team) => [team.captainId, team]));
  record.room.teams = captains.map((player) => existing.get(player.id) ?? {
    captainId: player.id,
    balance: STARTING_BALANCE,
    players: [],
  });
  syncTournamentTeams(record.room);
  if (record.room.access === 'password') return;
  record.auth.captains = Object.fromEntries(captains.map(({ id }) => [
    id, record.auth.captains[id] ?? token(),
  ]));
  const memberships = record.auth.captainUserIds ?? {};
  record.auth.captainUserIds = Object.fromEntries(captains
    .filter(({ id }) => memberships[id])
    .map(({ id }) => [id, memberships[id]]));
}

export function openRoomSummary(room) {
  if (room.access !== 'password' || room.visibility !== 'open' ||
      room.status !== 'setup' || room.players.length >= MAX_PLAYERS) return null;
  return { id: room.id, name: room.name, playerCount: room.players.length };
}

export function createRoom(store, input, { userId = null, password, open = false, onRegistered } = {}) {
  const organizerToken = token();
  const sessionRoom = open || Boolean(password);
  const demo = !sessionRoom && input.demo === true;
  const players = demo ? DEMO_PLAYERS.map(([nick, lane, champion, captain, fill]) => ({
    id: randomUUID(),
    nick,
    lane,
    captain,
    fill,
    riotId: '',
    photo: `https://ddragon.leagueoflegends.com/cdn/16.23.1/img/champion/${champion}.png`,
  })) : [];
  const record = {
    room: {
      name: roomName(input.name, sessionRoom ? undefined : (demo ? 'Demonstração da Resenha' : 'Leilão da Resenha')),
      demo,
      status: 'setup',
      players,
      teams: [],
      queue: [],
      currentId: null,
      bid: null,
      history: [],
      deadlineAt: null,
      format: 'nomination',
      pace: DEFAULT_PACE,
    },
    auth: { organizerHash: hash(organizerToken), organizerUserId: userId, captains: {}, captainUserIds: {} },
    revision: 1,
  };
  let organizer;
  if (sessionRoom) {
    record.room.access = 'password';
    if (open) {
      record.room.visibility = 'open';
      record.createdAt = Date.now();
    } else {
      record.auth.password = password;
    }
    record.auth.roomSessions = {};
    organizer = upsertPlayer(store, record, participantProfile(input.player), { requireRiotId: true });
    record.room.organizerNick = organizer.nick;
    record.auth.organizerPlayerId = organizer.id;
  } else {
    prepareTeams(record);
  }
  const roomId = store.create(record);
  if (organizer) onRegistered?.(roomId, organizer);
  return { roomId, token: organizerToken };
}

function getInviteViewer(record, authorization) {
  const key = /^Bearer ([\w-]{43})$/i.exec(authorization)?.[1];
  if (!key) throw new HttpError(401, 'Este convite é inválido.', 'INVITE_INVALID');

  if (hash(key) === record.auth.organizerHash) return { role: 'organizer' };

  const captain = Object.entries(record.auth.captains).find(([, value]) => value === key);
  if (captain) return { role: 'captain', captainId: captain[0] };

  throw new HttpError(401, 'Este convite é inválido ou foi revogado.', 'INVITE_INVALID');
}

export function findMembership(record, userId) {
  if (!userId) return null;
  if (record.auth.organizerUserId === userId) return { role: 'organizer' };
  const captain = Object.entries(record.auth.captainUserIds ?? {}).find(([, owner]) => owner === userId);
  return captain ? { role: 'captain', captainId: captain[0] } : null;
}

function getRoomSessionViewer(record, authorization) {
  if (!authorization) throw new HttpError(401, 'Entre na sala com o código e a senha.', 'ROOM_SESSION_REQUIRED');
  const key = /^Bearer ([\w-]{43})$/i.exec(authorization)?.[1];
  if (key) {
    const fingerprint = hash(key);
    if (fingerprint === record.auth.organizerHash) return { role: 'organizer' };
    const playerId = record.auth.roomSessions[fingerprint];
    if (playerId === null) return { role: 'spectator' };
    const player = playerId && record.room.players.find(({ id }) => id === playerId);
    if (player) {
      return player.captain ? { role: 'captain', playerId, captainId: playerId } : { role: 'player', playerId };
    }
  }
  throw new HttpError(401, 'Seu acesso a esta sala é inválido ou foi removido.', 'ROOM_SESSION_INVALID');
}

export function getViewer(store, record, authorization, userId) {
  if (record.room.access === 'password') return getRoomSessionViewer(record, authorization);
  const membership = findMembership(record, userId);
  if (!authorization) return membership ?? { role: 'spectator' };

  const invited = getInviteViewer(record, authorization);
  const auth = record.auth;
  const ownerId = invited.role === 'organizer' ? auth.organizerUserId : auth.captainUserIds?.[invited.captainId];
  if (ownerId && !userId) throw new HttpError(401, 'Entre com a conta que vinculou este convite.', 'AUTH_REQUIRED');
  if (ownerId && ownerId !== userId) {
    throw new HttpError(403, 'Este convite já foi vinculado a outra conta.', 'INVITE_CLAIMED');
  }
  if (membership && (membership.role !== invited.role || membership.captainId !== invited.captainId)) {
    throw new HttpError(403, 'Sua conta já tem uma função nesta sala.', 'ROOM_ROLE_CONFLICT');
  }

  if (!ownerId && userId) {
    if (invited.role === 'organizer') auth.organizerUserId = userId;
    else {
      auth.captainUserIds ??= {};
      auth.captainUserIds[invited.captainId] = userId;
    }
    record.revision += 1;
    store.save(record);
  }
  return invited;
}

export function joinInviteToken(record) {
  return createHmac('sha256', record.auth.organizerHash)
    .update('resenha:room-join:v1:' + record.room.id)
    .digest('base64url');
}

export function snapshot(record, viewer, serverTime) {
  const room = {
    ...record.room,
    queue: [],
    upcomingCount: record.room.status === 'live' ? draftPool(record.room).length : 0,
  };
  const organizerPlayerId = viewer.role === 'organizer' ? record.auth.organizerPlayerId : undefined;
  const publicViewer = organizerPlayerId ? { ...viewer, playerId: organizerPlayerId } : viewer;
  const result = { room, viewer: publicViewer, revision: record.revision, serverTime };
  if (viewer.role === 'organizer') {
    result.invites = room.access === 'password' ? { join: joinInviteToken(record) } : { captains: record.auth.captains };
  }
  return result;
}

export function requireOrganizer(viewer) {
  if (viewer.role !== 'organizer') {
    throw new HttpError(403, 'Somente quem organiza a sala pode fazer isso.');
  }
}

export function parseRiotId(value) {
  const split = typeof value === 'string' ? value.trim().split('#') : [];
  const gameName = split[0]?.trim();
  const tagLine = split[1]?.trim();
  if (split.length !== 2 || !gameName || !tagLine || gameName.length > 32 || tagLine.length > 16 ||
      !gameName.isWellFormed() || !tagLine.isWellFormed() || /^\.{1,2}$/.test(gameName) || /^\.{1,2}$/.test(tagLine) ||
      /[\p{Cc}]/u.test(gameName) || /[\s\p{Cc}]/u.test(tagLine)) {
    throw new HttpError(400, 'Informe o Riot ID no formato Nome#TAG.');
  }
  return { gameName, tagLine, riotId: `${gameName}#${tagLine}` };
}

function requireSetup(room) {
  if (room.status !== 'setup') {
    throw new HttpError(409, 'O cadastro fica fechado depois que o leilão começa.');
  }
}

function upsertTeam(store, record, input) {
  const { room } = record;
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpError(400, 'Informe os dados do time.');
  }

  const existing = room.teams.find(({ captainId }) => captainId === input.captainId);
  if (!existing) requireSetup(room);
  const player = room.players.find(({ id }) => id === input.captainId);
  if (!player) throw new HttpError(404, 'Escolha um capitão cadastrado nesta sala.');
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > 48) {
    throw new HttpError(400, 'Informe um nome de time com até 48 caracteres.');
  }

  const team = existing ?? { captainId: player.id, balance: STARTING_BALANCE, players: [] };
  if (Object.hasOwn(input, 'logoId') || Object.hasOwn(input, 'logo')) {
    const { logoId = '', logo = '' } = input;
    if (typeof logoId !== 'string' || typeof logo !== 'string' || (logoId && logo)) {
      throw new HttpError(400, 'Escolha um escudo do catálogo ou envie uma imagem.');
    }
    if (logoId && !TEAM_LOGO_IDS.has(logoId)) {
      throw new HttpError(400, 'Este escudo não está disponível no catálogo.');
    }
    if (logo && !logo.startsWith('data:image/') && !logo.startsWith(`/api/rooms/${room.id}/photos/`)) {
      throw new HttpError(400, 'Envie um arquivo de imagem para usar como escudo.');
    }
    const storedLogo = logo ? store.savePhoto(logo, room.id) : '';
    if (logoId) team.logoId = logoId;
    else delete team.logoId;
    if (storedLogo) team.logo = storedLogo;
    else delete team.logo;
  }

  team.name = name;
  if (!existing) {
    player.captain = true;
    room.teams.push(team);
    prepareTeams(record);
  }
}

function upsertPlayer(store, record, player, { requireRiotId = false } = {}) {
  const { room } = record;
  requireSetup(room);
  if (!player || typeof player !== 'object' || Array.isArray(player)) {
    throw new HttpError(400, 'Informe os dados do jogador.');
  }

  const nick = playerNick(player.nick);
  const lane = playerLane(player.lane);

  const existing = player.id === undefined ? -1 : room.players.findIndex(({ id }) => id === player.id);
  if (player.id !== undefined && existing === -1) {
    throw new HttpError(404, 'Jogador não encontrado.');
  }
  if (existing === -1 && room.players.length >= MAX_PLAYERS) {
    throw new HttpError(409, 'A sala já atingiu o limite de 60 jogadores.');
  }
  const riotId = (requireRiotId || player.riotId) ? parseRiotId(player.riotId).riotId : '';
  const riotIdKey = riotId.toLowerCase();
  if (riotId && room.players.some((other) => (
    other.id !== player.id && other.riotId?.toLowerCase() === riotIdKey
  ))) {
    throw new HttpError(409, 'Este Riot ID já está cadastrado na sala.');
  }

  const nickKey = nick.toLocaleLowerCase('pt-BR');
  if (room.access === 'password' && room.players.some((other) =>
    other.id !== player.id && (!riotId || !other.riotId) && other.nick.toLocaleLowerCase('pt-BR') === nickKey,
  )) {
    throw new HttpError(409, 'Já existe um jogador com este nick nesta sala.', 'ROOM_NICK_TAKEN');
  }

  const result = {
    id: player.id ?? randomUUID(),
    nick,
    riotId,
    photo: player.photo === undefined ? (room.players[existing]?.photo ?? '') : store.savePhoto(player.photo, room.id),
    lane,
    fill: lane === 'fill' || player.fill === true,
    captain: player.captain === true,
  };
  if (existing === -1) room.players.push(result);
  else room.players[existing] = result;
  if (record.auth.organizerPlayerId === result.id) room.organizerNick = result.nick;
  prepareTeams(record);
  return result;
}

function participantProfile(player) {
  if (!player || typeof player !== 'object' || Array.isArray(player)) {
    throw new HttpError(400, 'Informe os dados do jogador.');
  }
  const { nick, riotId, lane, fill } = player;
  return { nick, riotId, lane, fill };
}

export function joinPasswordRoom(store, record, input, { invited = false, onRegistered } = {}) {
  const { room, auth } = record;
  let member;
  if (input.spectator === true) {
    if (Object.values(auth.roomSessions).filter((member) => member === null).length >= MAX_SPECTATOR_SESSIONS) {
      throw new HttpError(409, 'A sala atingiu o limite de espectadores.', 'ROOM_ACCESS_LIMIT');
    }
  } else {
    if (room.status !== 'setup') {
      throw new HttpError(409, 'O leilão já começou. Você pode entrar como espectador.', 'ROOM_REGISTRATION_CLOSED');
    }
    const player = participantProfile(input.player);
    const registration = invited
      ? { nick: player.nick, riotId: player.riotId, lane: 'fill', fill: true }
      : { ...player, photo: input.player.photo };
    member = upsertPlayer(store, record, registration, { requireRiotId: invited });
    record.revision += 1;
  }
  const privateToken = token();
  auth.roomSessions[hash(privateToken)] = member?.id ?? null;
  store.save(record);
  if (member) onRegistered?.(room.id, member);
  return { roomId: room.id, token: privateToken };
}

function removePlayer(record, playerId) {
  requireSetup(record.room);
  const index = record.room.players.findIndex(({ id }) => id === playerId);
  if (index === -1) throw new HttpError(404, 'Jogador não encontrado.');
  record.room.players.splice(index, 1);
  if (record.auth.organizerPlayerId === playerId) delete record.auth.organizerPlayerId;
  if (record.auth.roomSessions) {
    for (const [fingerprint, joinedPlayerId] of Object.entries(record.auth.roomSessions)) {
      if (joinedPlayerId === playerId) delete record.auth.roomSessions[fingerprint];
    }
  }
  prepareTeams(record);
}

// After the draft, the organizer may trade two players between teams. Each player keeps the
// price paid for them, and the balances absorb the difference so coins are never created.
function swapPlayers(room, input) {
  if (room.status !== 'complete') {
    throw new HttpError(409, 'As trocas ficam disponíveis depois que o leilão termina.');
  }
  const ids = Array.isArray(input) ? input : [];
  const picks = ids.map((playerId) => {
    const team = room.teams.find(({ players }) => players.some((pick) => pick.playerId === playerId));
    return team && { team, index: team.players.findIndex((pick) => pick.playerId === playerId) };
  });
  if (ids.length !== 2 || picks.some((pick) => !pick)) {
    throw new HttpError(404, 'Escolha dois jogadores comprados no leilão.');
  }
  const [first, second] = picks;
  if (first.team === second.team) throw new HttpError(409, 'Escolha jogadores de times diferentes.');
  const firstPick = first.team.players[first.index];
  const secondPick = second.team.players[second.index];
  first.team.players[first.index] = secondPick;
  second.team.players[second.index] = firstPick;
  const difference = (firstPick.price ?? 0) - (secondPick.price ?? 0);
  first.team.balance += difference;
  second.team.balance -= difference;
}

export function synchronizeAuction(store, record, now) {
  const { room } = record;
  const updateBalances = room.status === 'setup' && room.teams.some(({ balance }) => balance !== STARTING_BALANCE);
  let changed = migrateLegacyDraft(room, now);
  if (record.turn !== undefined || record.requeuedPlayerIds !== undefined) {
    delete record.turn;
    delete record.requeuedPlayerIds;
    changed = true;
  }
  if (!changed && room.status === 'live' && !room.paused && now >= room.deadlineAt) {
    expire(room, now);
    changed = true;
  }
  if (updateBalances) {
    for (const team of room.teams) team.balance = STARTING_BALANCE;
    changed = true;
  }
  if (!changed) return;
  record.revision += 1;
  store.save(record);
}

const CAPTAIN_ACTIONS = new Set(['nominate', 'bid']);

function requireCaptain(viewer, action) {
  if (viewer.role === 'organizer') return;
  if (viewer.role !== 'captain' || action.captainId !== viewer.captainId) {
    throw new HttpError(403, 'Apenas capitães podem agir pelo próprio time.');
  }
}

export function applyAction(store, record, viewer, action, now) {
  if (CAPTAIN_ACTIONS.has(action.type)) requireCaptain(viewer, action);
  else requireOrganizer(viewer);
  const { room } = record;

  switch (action.type) {
    case 'upsertPlayer':
      upsertPlayer(store, record, action.player);
      break;
    case 'upsertTeam':
      upsertTeam(store, record, action.team);
      break;
    case 'removePlayer':
      removePlayer(record, action.id);
      break;
    case 'start':
      requireSetup(room);
      startDraft(record, now);
      break;
    case 'setPace':
      setPace(room, action.pace);
      break;
    case 'nominate':
      nominate(room, action, now);
      break;
    case 'bid':
      bid(room, action, now);
      break;
    case 'pauseAuction':
      pause(room, now);
      break;
    case 'resumeAuction':
      resume(room, now);
      break;
    case 'extendClock':
      extend(room, now);
      break;
    case 'rename':
      room.name = roomName(action.name);
      break;
    case 'swapPlayers':
      swapPlayers(room, action.playerIds);
      break;
    case 'drawTournament':
      drawTournament(room, now);
      break;
    case 'clearTournament':
      clearTournament(room);
      break;
    case 'setMatchResult':
      setMatchResult(room, action.result);
      break;
    default:
      throw new HttpError(400, 'Ação inválida.');
  }

  record.revision += 1;
  store.save(record);
  return snapshot(record, viewer, now);
}
