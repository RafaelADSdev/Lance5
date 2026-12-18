import assert from 'node:assert/strict';
import test from 'node:test';
import { bid, expire, extend, migrateLegacyDraft, noBidCandidates, pause, resume, setPace, startDraft } from './auction-draft.mjs';
import { PACES, draftPool } from './auction-rules.mjs';

const T0 = 1_000_000;
const { lotMs, resetMs } = PACES.normal;

function makeRoom(teamCount = 3, playersPerTeam = 4) {
  const players = [];
  const teams = [];
  for (let team = 0; team < teamCount; team += 1) {
    players.push({ id: 'cap' + team, nick: 'Capitão ' + team, lane: 'mid', captain: true });
    teams.push({ captainId: 'cap' + team, balance: 50, players: [] });
  }
  const lanes = ['top', 'jungle', 'adc', 'support'];
  for (let index = 0; index < teamCount * playersPerTeam; index += 1) {
    players.push({ id: 'p' + index, nick: 'Jogador ' + index, lane: lanes[index % lanes.length], captain: false });
  }
  return { room: { status: 'setup', players, teams, queue: [], history: [], currentId: null, bid: null, pace: 'normal' } };
}

function started(...args) {
  const record = makeRoom(...args);
  startDraft(record, T0);
  return record.room;
}

const teamOf = (room, captainId) => room.teams.find((team) => team.captainId === captainId);

test('starts with a random player up for open bidding', () => {
  const room = started();
  assert.equal(room.status, 'live');
  assert.equal(room.phase, 'bidding');
  assert.equal(room.format, 'open');
  assert.match(room.currentId, /^p\d+$/);
  assert.equal(room.bid, null);
  assert.equal(room.queue.length, 11);
  assert.deepEqual(new Set([room.currentId, ...room.queue]).size, 12);
  assert.equal(room.deadlineAt, T0 + lotMs);
  assert.equal(room.clockMs, lotMs);
});

test('the player order is shuffled', () => {
  const orders = new Set(Array.from({ length: 20 }, () => {
    const room = started();
    return [room.currentId, ...room.queue].join();
  }));
  assert.ok(orders.size > 1);
});

test('any captain may bid, and a late bid puts the clock back to the reset window', () => {
  const room = started();
  const player = room.currentId;
  assert.throws(() => bid(room, { captainId: 'cap0', playerId: player, amount: 0 }, T0), /mínimo é de 1 moeda/);
  assert.throws(() => bid(room, { captainId: 'cap0', playerId: 'outro', amount: 1 }, T0), /mudou/);
  assert.throws(() => bid(room, { captainId: 'cap0', playerId: player, amount: 48 }, T0), /máximo deste time é 47/);
  bid(room, { captainId: 'cap0', playerId: player, amount: 1 }, T0 + 1000);
  assert.throws(() => bid(room, { captainId: 'cap0', playerId: player, amount: 2 }, T0), /já tem o maior lance/);
  assert.throws(() => bid(room, { captainId: 'cap1', playerId: player, amount: 1 }, T0), /pelo menos 2/);
  bid(room, { captainId: 'cap2', playerId: player, amount: 3 }, T0 + 2000);
  assert.equal(room.deadlineAt, T0 + lotMs, 'an early bid keeps the longer clock');
  bid(room, { captainId: 'cap1', playerId: player, amount: 6 }, T0 + lotMs - 2000);
  assert.equal(room.deadlineAt, T0 + lotMs - 2000 + resetMs);
  assert.equal(room.clockMs, resetMs);
  assert.throws(() => bid(room, { captainId: 'cap2', playerId: player, amount: 7 }, room.deadlineAt), /tempo deste lote acabou/);

  const next = room.queue[0];
  expire(room, room.deadlineAt);
  assert.deepEqual(room.history, [{ playerId: player, captainId: 'cap1', amount: 6 }]);
  assert.equal(teamOf(room, 'cap1').balance, 44);
  assert.equal(room.currentId, next);
  assert.equal(room.bid, null);
});

test('a player nobody bids on goes for 1 coin to the team with the most coins left', () => {
  const room = started();
  bid(room, { captainId: 'cap0', playerId: room.currentId, amount: 10 }, T0);
  expire(room, room.deadlineAt);
  bid(room, { captainId: 'cap1', playerId: room.currentId, amount: 4 }, T0);
  expire(room, room.deadlineAt);
  assert.deepEqual(noBidCandidates(room).map(({ captainId }) => captainId), ['cap2']);
  const idle = room.currentId;
  expire(room, room.deadlineAt);
  assert.deepEqual(room.history.at(-1), { playerId: idle, captainId: 'cap2', amount: 1, assignment: 'noBid' });
  assert.equal(teamOf(room, 'cap2').balance, 49);
});

test('a tie for the most coins is settled at random among the tied teams', () => {
  const winners = new Set(Array.from({ length: 30 }, () => {
    const room = started();
    expire(room, room.deadlineAt);
    return room.history[0].captainId;
  }));
  assert.ok(winners.size > 1);
});

test('every player is bought, full teams stop bidding, and the last open team fills up at 1 coin', () => {
  const room = started(3, 4);
  let guard = 0;
  while (room.status === 'live' && guard++ < 100) {
    const buyer = teamOf(room, 'cap0').players.length < 4 ? 'cap0' : 'cap1';
    if (teamOf(room, 'cap0').players.length === 4) {
      assert.throws(() => bid(room, { captainId: 'cap0', playerId: room.currentId, amount: 1 }, T0), /completo/);
    }
    bid(room, { captainId: buyer, playerId: room.currentId, amount: 1 }, T0);
    expire(room, room.deadlineAt);
  }
  assert.equal(room.status, 'complete');
  assert.equal(draftPool(room).length, 0);
  assert.deepEqual(room.teams.map(({ players }) => players.length), [4, 4, 4]);
  assert.ok(room.history.every((entry) => entry.captainId && entry.amount >= 1));
  assert.equal(room.history.filter((entry) => entry.assignment === 'lastTeam').length, 4);
  assert.equal(room.history.length, 12);
  assert.equal(room.deadlineAt, null);
});

test('budgets always keep 1 coin per open slot', () => {
  const room = started(2, 4);
  bid(room, { captainId: 'cap0', playerId: room.currentId, amount: 47 }, T0);
  expire(room, room.deadlineAt);
  assert.equal(teamOf(room, 'cap0').balance, 3);
  bid(room, { captainId: 'cap1', playerId: room.currentId, amount: 1 }, T0);
  assert.throws(() => bid(room, { captainId: 'cap0', playerId: room.currentId, amount: 2 }, T0), /máximo deste time é 1/);
});

test('organizers can pause, resume and add time', () => {
  const room = started();
  pause(room, T0 + 5000);
  assert.equal(room.paused, true);
  assert.equal(room.deadlineAt, null);
  assert.equal(room.pausedRemainingMs, lotMs - 5000);
  assert.throws(() => bid(room, { captainId: 'cap0', playerId: room.currentId, amount: 1 }, T0), /pausado/);
  expire(room, T0 + 999_999);
  assert.equal(room.history.length, 0);
  resume(room, T0 + 60_000);
  assert.equal(room.deadlineAt, T0 + 60_000 + lotMs - 5000);
  extend(room, T0 + 60_000);
  assert.equal(room.deadlineAt, T0 + 60_000 + lotMs - 5000 + 15_000);
});

test('the pace can change only during setup', () => {
  const record = makeRoom();
  setPace(record.room, 'calm');
  assert.throws(() => setPace(record.room, 'turbo'), /ritmo válido/);
  startDraft(record, T0);
  assert.equal(record.room.deadlineAt, T0 + PACES.calm.lotMs);
  assert.throws(() => setPace(record.room, 'fast'), /antes do leilão/);
});

test('rooms live under the turn or nomination rules continue in random order', () => {
  const { room } = makeRoom();
  Object.assign(room, { status: 'live', currentId: 'p0', queue: ['p1'], bid: { captainId: 'cap1', amount: 4 }, turnCaptainId: 'cap2', turnVersion: 3, turnDirection: 1, deadlineAt: 1 });
  assert.equal(migrateLegacyDraft(room, T0), true);
  assert.equal(room.phase, 'bidding');
  assert.equal(room.queue[0], 'p1');
  assert.equal(room.queue.length, 11);
  assert.equal(room.turnCaptainId, undefined);
  assert.equal(room.deadlineAt, T0 + lotMs);
  assert.equal(migrateLegacyDraft(room, T0), false);

  const nominating = makeRoom().room;
  Object.assign(nominating, { status: 'live', format: 'nomination', phase: 'nominate', nominatorId: 'cap1', nominationOrder: ['cap1', 'cap0', 'cap2'], currentId: null, queue: [] });
  migrateLegacyDraft(nominating, T0);
  assert.equal(nominating.phase, 'bidding');
  assert.match(nominating.currentId, /^p\d+$/);
  assert.equal(nominating.queue.length, 11);
  assert.equal(nominating.nominatorId, undefined);
  assert.equal(nominating.nominationOrder, undefined);
});
