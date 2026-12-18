import { randomInt } from 'node:crypto';
import { EXTEND_MS, PACES, TEAM_SIZE, draftPool, maximumBid, openSlots, paceOf } from './auction-rules.mjs';
import { HttpError } from './errors.mjs';

// Open auction in random order: players come up in a shuffled order and any captain may bid
// until the clock runs out. A player nobody bids on is not free: they go for 1 coin to the team
// with the most coins left, so holding money back never pays off.

function shuffle(values) {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const pick = randomInt(index + 1);
    [result[index], result[pick]] = [result[pick], result[index]];
  }
  return result;
}

function teamOf(room, captainId) {
  return room.teams.find((team) => team.captainId === captainId);
}

function setClock(room, now, duration) {
  room.deadlineAt = now + duration;
  room.clockMs = duration;
}

function finish(room) {
  room.status = 'complete';
  room.phase = null;
  room.currentId = null;
  room.bid = null;
  room.queue = [];
  room.deadlineAt = null;
  room.clockMs = null;
  room.paused = false;
  room.pausedRemainingMs = null;
}

function award(room, playerId, captainId, amount, extra = {}) {
  const team = teamOf(room, captainId);
  team.balance -= amount;
  team.players.push({ playerId, price: amount });
  room.history.push({ playerId, captainId, amount, ...extra });
}

// Teams that would receive a player nobody bid on: open slots and the most coins left.
export function noBidCandidates(room) {
  const open = room.teams.filter((team) => openSlots(team) > 0);
  const richest = Math.max(...open.map(({ balance }) => balance));
  return open.filter(({ balance }) => balance === richest);
}

// Puts the next player from the shuffled queue up for auction.
function advance(room, now) {
  room.phase = 'bidding';
  room.currentId = null;
  room.bid = null;
  const waiting = new Set(draftPool(room).map(({ id }) => id));
  room.queue = room.queue.filter((id) => waiting.has(id));
  for (const id of waiting) if (!room.queue.includes(id)) room.queue.push(id);
  const open = room.teams.filter((team) => openSlots(team) > 0);
  if (!room.queue.length || !open.length) {
    for (const id of room.queue) room.history.push({ playerId: id, captainId: null, amount: 0 });
    finish(room);
    return;
  }
  if (open.length === 1) {
    // Nobody is left to bid against: the last team takes everyone remaining at the minimum price.
    for (const id of room.queue.splice(0, openSlots(open[0]))) award(room, id, open[0].captainId, 1, { assignment: 'lastTeam' });
    advance(room, now);
    return;
  }
  room.currentId = room.queue.shift();
  setClock(room, now, paceOf(room).lotMs);
}

export function startDraft(record, now) {
  const { room } = record;
  const players = room.players.filter((player) => !player.captain);
  const teamCount = room.settings?.teamCount;
  if (teamCount && room.teams.length !== teamCount) {
    const missing = teamCount - room.teams.length;
    throw new HttpError(409, `Esta sala tem ${teamCount} times: ${missing === 1 ? 'falta 1 capitão' : `faltam ${missing} capitães`}.`);
  }
  if (room.teams.length < 2 || players.length === 0) {
    throw new HttpError(409, 'Defina pelo menos dois capitães e cadastre um jogador para o leilão.');
  }
  if (players.length > room.teams.length * (TEAM_SIZE - 1)) {
    throw new HttpError(409, 'Há mais jogadores do que vagas. Defina mais capitães ou ajuste a lista.');
  }
  room.status = 'live';
  room.format = 'open';
  room.pace = PACES[room.pace] ? room.pace : 'normal';
  room.history = [];
  room.paused = false;
  room.pausedRemainingMs = null;
  room.currentId = null;
  room.queue = shuffle(players.map(({ id }) => id));
  advance(room, now);
}

function requireLive(room) {
  if (room.status !== 'live') throw new HttpError(409, 'O leilão não está em andamento.');
  if (room.paused) throw new HttpError(409, 'O leilão está pausado.');
}

export function bid(room, { captainId, playerId, amount }, now) {
  requireLive(room);
  if (playerId !== room.currentId) throw new HttpError(409, 'O jogador em leilão mudou. Confira o lote atual.');
  if (now >= room.deadlineAt) throw new HttpError(409, 'O tempo deste lote acabou.');
  if (room.bid?.captainId === captainId) throw new HttpError(409, 'Seu time já tem o maior lance.');
  const team = teamOf(room, captainId);
  if (!team || openSlots(team) === 0) throw new HttpError(409, 'Este time já está completo.');
  const minimum = (room.bid?.amount ?? 0) + 1;
  if (!Number.isInteger(amount) || amount < minimum) {
    throw new HttpError(409, room.bid
      ? `Alguém já ofertou ${minimum - 1}. O lance precisa ser de pelo menos ${minimum} moedas.`
      : 'O lance mínimo é de 1 moeda.');
  }
  const limit = maximumBid(team);
  if (amount > limit) {
    throw new HttpError(409, `O máximo deste time é ${limit} ${limit === 1 ? 'moeda' : 'moedas'}, considerando as vagas restantes.`);
  }
  room.bid = { captainId, amount };
  const { resetMs } = paceOf(room);
  if (room.deadlineAt - now < resetMs) setClock(room, now, resetMs);
}

// Called when the clock runs out.
export function expire(room, now) {
  if (room.status !== 'live' || room.paused || !room.currentId) return;
  if (room.bid) {
    award(room, room.currentId, room.bid.captainId, room.bid.amount);
  } else {
    const candidates = noBidCandidates(room);
    const team = candidates[randomInt(candidates.length)];
    award(room, room.currentId, team.captainId, 1, { assignment: 'noBid' });
  }
  advance(room, now);
}

export function pause(room, now) {
  if (room.status !== 'live' || room.paused) throw new HttpError(409, 'Não há leilão em andamento para pausar.');
  room.paused = true;
  room.pausedRemainingMs = Math.max(1000, room.deadlineAt - now);
  room.deadlineAt = null;
}

export function resume(room, now) {
  if (room.status !== 'live' || !room.paused) throw new HttpError(409, 'O leilão não está pausado.');
  room.paused = false;
  room.deadlineAt = now + room.pausedRemainingMs;
  room.clockMs = Math.max(room.clockMs ?? 0, room.pausedRemainingMs);
  room.pausedRemainingMs = null;
}

export function extend(room, now) {
  requireLive(room);
  room.deadlineAt += EXTEND_MS;
  room.clockMs = Math.max(room.clockMs ?? 0, room.deadlineAt - now);
}

export function setPace(room, pace) {
  if (room.status !== 'setup') throw new HttpError(409, 'O ritmo só pode mudar antes do leilão começar.');
  if (!Object.hasOwn(PACES, pace)) throw new HttpError(400, 'Escolha um ritmo válido.');
  room.pace = pace;
}

// Rooms that were live under earlier rules (captain turns or nominations) continue in random order.
export function migrateLegacyDraft(room, now) {
  if (room.status !== 'live' || room.format === 'open') return false;
  room.format = 'open';
  room.pace = PACES[room.pace] ? room.pace : 'normal';
  room.paused = false;
  room.pausedRemainingMs = null;
  for (const key of ['turnCaptainId', 'turnDirection', 'turnVersion', 'nominationOrder', 'nominatorId', 'nominatedBy', 'autoNominated']) delete room[key];
  const waiting = draftPool(room).map(({ id }) => id);
  room.queue = [...(room.queue ?? []).filter((id) => waiting.includes(id)), ...shuffle(waiting.filter((id) => !room.queue?.includes(id)))];
  if (room.currentId) {
    room.phase = 'bidding';
    setClock(room, now, paceOf(room).lotMs);
  } else {
    advance(room, now);
  }
  return true;
}
