import { randomInt } from 'node:crypto';
import { EXTEND_MS, PACES, TEAM_SIZE, draftPool, maximumBid, openSlots, paceOf } from './auction-rules.mjs';
import { HttpError } from './errors.mjs';

// Nomination auction: captains take turns putting a player up with an opening bid, then any
// captain may outbid until the clock runs out. Every lot has a bid, so nobody is ever drawn.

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
  room.nominatorId = null;
  room.nominatedBy = null;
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

// Hands the clock to the next captain in the nomination order that still has a free slot.
function advance(room, now, afterCaptainId) {
  room.phase = 'nominate';
  room.currentId = null;
  room.bid = null;
  room.nominatedBy = null;
  const pool = draftPool(room);
  const open = room.teams.filter((team) => openSlots(team) > 0);
  if (!pool.length || !open.length) {
    for (const player of pool) room.history.push({ playerId: player.id, captainId: null, amount: 0 });
    finish(room);
    return;
  }
  if (open.length === 1) {
    // Nobody is left to bid against: the last team takes everyone remaining at the minimum price.
    for (const player of pool.slice(0, openSlots(open[0]))) award(room, player.id, open[0].captainId, 1, { assignment: 'lastTeam' });
    advance(room, now, afterCaptainId);
    return;
  }
  const order = room.nominationOrder;
  const start = order.indexOf(afterCaptainId);
  for (let step = 1; step <= order.length; step += 1) {
    const captainId = order[(start + step + order.length) % order.length];
    if (openSlots(teamOf(room, captainId)) > 0) {
      room.nominatorId = captainId;
      setClock(room, now, paceOf(room).nominateMs);
      return;
    }
  }
}

export function startDraft(record, now) {
  const { room } = record;
  const players = room.players.filter((player) => !player.captain);
  if (room.teams.length < 2 || players.length === 0) {
    throw new HttpError(409, 'Defina pelo menos dois capitães e cadastre um jogador para o leilão.');
  }
  if (players.length > room.teams.length * (TEAM_SIZE - 1)) {
    throw new HttpError(409, 'Há mais jogadores do que vagas. Defina mais capitães ou ajuste a lista.');
  }
  room.status = 'live';
  room.format = 'nomination';
  room.pace = PACES[room.pace] ? room.pace : 'normal';
  room.queue = [];
  room.history = [];
  room.paused = false;
  room.pausedRemainingMs = null;
  room.nominationOrder = shuffle(room.teams.map(({ captainId }) => captainId));
  advance(room, now, room.nominationOrder.at(-1));
}

function requireLive(room) {
  if (room.status !== 'live') throw new HttpError(409, 'O leilão não está em andamento.');
  if (room.paused) throw new HttpError(409, 'O leilão está pausado.');
}

function amountFor(team, amount, minimum) {
  if (!Number.isInteger(amount) || amount < minimum) {
    throw new HttpError(409, minimum > 1 ? `O lance precisa ser de pelo menos ${minimum} moedas.` : 'O lance mínimo é de 1 moeda.');
  }
  const limit = maximumBid(team);
  if (amount > limit) {
    throw new HttpError(409, `O máximo deste time é ${limit} ${limit === 1 ? 'moeda' : 'moedas'}, considerando as vagas restantes.`);
  }
  return amount;
}

export function nominate(room, { captainId, playerId, amount = 1 }, now) {
  requireLive(room);
  if (room.phase !== 'nominate' || captainId !== room.nominatorId) {
    throw new HttpError(409, 'A vez de indicar mudou. Confira quem está indicando.');
  }
  if (!draftPool(room).some(({ id }) => id === playerId)) {
    throw new HttpError(409, 'Este jogador não está mais disponível.');
  }
  const team = teamOf(room, captainId);
  room.bid = { captainId, amount: amountFor(team, amount, 1) };
  room.phase = 'bidding';
  room.currentId = playerId;
  room.nominatedBy = captainId;
  room.nominatorId = null;
  setClock(room, now, paceOf(room).lotMs);
}

export function bid(room, { captainId, playerId, amount }, now) {
  requireLive(room);
  if (room.phase !== 'bidding' || playerId !== room.currentId) {
    throw new HttpError(409, 'O jogador em leilão mudou. Confira o lote atual.');
  }
  if (now >= room.deadlineAt) throw new HttpError(409, 'O tempo deste lote acabou.');
  if (room.bid?.captainId === captainId) throw new HttpError(409, 'Seu time já tem o maior lance.');
  const team = teamOf(room, captainId);
  if (!team || openSlots(team) === 0) throw new HttpError(409, 'Este time já está completo.');
  const minimum = (room.bid?.amount ?? 0) + 1;
  if (Number.isInteger(amount) && amount < minimum) {
    throw new HttpError(409, `Alguém já ofertou ${minimum - 1}. O lance precisa ser de pelo menos ${minimum} moedas.`);
  }
  room.bid = { captainId, amount: amountFor(team, amount, minimum) };
  const { resetMs } = paceOf(room);
  if (room.deadlineAt - now < resetMs) setClock(room, now, resetMs);
}

// Prefer a player for a lane the captain still lacks, so an idle captain gets a useful pick.
function autoPick(room, captainId) {
  const team = teamOf(room, captainId);
  const players = new Map(room.players.map((player) => [player.id, player]));
  const covered = new Set([captainId, ...team.players.map(({ playerId }) => playerId)].map((id) => players.get(id)?.lane));
  const pool = draftPool(room);
  const needed = pool.filter((player) => !covered.has(player.lane) && player.lane !== 'fill');
  const choices = needed.length ? needed : pool;
  return choices[randomInt(choices.length)];
}

// Called when the clock runs out.
export function expire(room, now) {
  if (room.status !== 'live' || room.paused) return;
  if (room.phase === 'nominate') {
    const captainId = room.nominatorId;
    const player = autoPick(room, captainId);
    nominate(room, { captainId, playerId: player.id, amount: 1 }, now);
    room.autoNominated = true;
    return;
  }
  const extra = { nominatedBy: room.nominatedBy };
  if (room.autoNominated) extra.autoNominated = true;
  delete room.autoNominated;
  award(room, room.currentId, room.bid.captainId, room.bid.amount, extra);
  advance(room, now, extra.nominatedBy);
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

// Rooms that were live under the old turn-based rules continue as a nomination auction.
export function migrateLegacyDraft(room, now) {
  if (room.status !== 'live' || room.format === 'nomination') return false;
  room.format = 'nomination';
  room.pace = PACES[room.pace] ? room.pace : 'normal';
  room.queue = [];
  room.paused = false;
  room.pausedRemainingMs = null;
  room.nominationOrder ??= room.teams.map(({ captainId }) => captainId);
  for (const key of ['turnCaptainId', 'turnDirection', 'turnVersion']) delete room[key];
  if (room.currentId && room.bid) {
    room.phase = 'bidding';
    room.nominatedBy = room.bid.captainId;
    room.nominatorId = null;
    setClock(room, now, paceOf(room).lotMs);
  } else {
    room.currentId = null;
    advance(room, now, room.nominationOrder.at(-1));
  }
  return true;
}
