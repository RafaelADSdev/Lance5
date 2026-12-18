import assert from 'node:assert/strict';
import test from 'node:test';
import { bid, expire, extend, migrateLegacyDraft, nominate, pause, resume, setPace, startDraft } from './auction-draft.mjs';
import { PACES, draftPool } from './auction-rules.mjs';

const T0 = 1_000_000;
const { nominateMs, lotMs, resetMs } = PACES.normal;

function makeRoom(teamCount = 3, playersPerTeam = 4, { lanes } = {}) {
  const players = [];
  const teams = [];
  for (let team = 0; team < teamCount; team += 1) {
    players.push({ id: 'cap' + team, nick: 'Capitão ' + team, lane: 'mid', captain: true });
    teams.push({ captainId: 'cap' + team, balance: 50, players: [] });
  }
  const laneList = lanes ?? ['top', 'jungle', 'adc', 'support'];
  for (let index = 0; index < teamCount * playersPerTeam; index += 1) {
    players.push({ id: 'p' + index, nick: 'Jogador ' + index, lane: laneList[index % laneList.length], captain: false });
  }
  return { room: { status: 'setup', players, teams, queue: [], history: [], currentId: null, bid: null, pace: 'normal' } };
}

function started(...args) {
  const record = makeRoom(...args);
  startDraft(record, T0);
  return record.room;
}

test('starts on the nomination of a shuffled captain order', () => {
  const room = started();
  assert.equal(room.status, 'live');
  assert.equal(room.phase, 'nominate');
  assert.deepEqual([...room.nominationOrder].sort(), ['cap0', 'cap1', 'cap2']);
  assert.equal(room.nominatorId, room.nominationOrder[0]);
  assert.equal(room.deadlineAt, T0 + nominateMs);
  assert.equal(room.clockMs, nominateMs);
});

test('a nomination opens the lot with the nominator leading', () => {
  const room = started();
  const captainId = room.nominatorId;
  const other = room.nominationOrder[1];
  assert.throws(() => nominate(room, { captainId: other, playerId: 'p0' }, T0), /vez de indicar/);
  assert.throws(() => nominate(room, { captainId, playerId: 'cap1' }, T0), /não está mais disponível/);
  assert.throws(() => nominate(room, { captainId, playerId: 'p0', amount: 48 }, T0), /máximo deste time é 47/);
  nominate(room, { captainId, playerId: 'p0', amount: 3 }, T0 + 1000);
  assert.equal(room.phase, 'bidding');
  assert.equal(room.currentId, 'p0');
  assert.deepEqual(room.bid, { captainId, amount: 3 });
  assert.equal(room.deadlineAt, T0 + 1000 + lotMs);
  assert.ok(!draftPool(room).some(({ id }) => id === 'p0'));
});

test('anyone may outbid, and a late bid puts the clock back to the reset window', () => {
  const room = started();
  const [first, second, third] = room.nominationOrder;
  nominate(room, { captainId: first, playerId: 'p0' }, T0);
  assert.throws(() => bid(room, { captainId: first, playerId: 'p0', amount: 2 }, T0), /já tem o maior lance/);
  assert.throws(() => bid(room, { captainId: third, playerId: 'p0', amount: 1 }, T0), /pelo menos 2/);
  assert.throws(() => bid(room, { captainId: third, playerId: 'p1', amount: 2 }, T0), /mudou/);

  bid(room, { captainId: third, playerId: 'p0', amount: 2 }, T0 + 1000);
  assert.equal(room.deadlineAt, T0 + lotMs, 'an early bid keeps the longer clock');
  bid(room, { captainId: second, playerId: 'p0', amount: 6 }, T0 + lotMs - 2000);
  assert.equal(room.deadlineAt, T0 + lotMs - 2000 + resetMs);
  assert.equal(room.clockMs, resetMs);
  assert.throws(() => bid(room, { captainId: third, playerId: 'p0', amount: 7 }, room.deadlineAt), /tempo deste lote acabou/);

  expire(room, room.deadlineAt);
  assert.deepEqual(room.history, [{ playerId: 'p0', captainId: second, amount: 6, nominatedBy: first }]);
  assert.equal(room.teams.find(({ captainId }) => captainId === second).balance, 44);
  assert.equal(room.phase, 'nominate');
  assert.equal(room.nominatorId, second, 'the nomination passes to the next captain in order');
});

test('an idle nominator gets a 1-coin pick for a lane they still need, and others can still bid', () => {
  const room = started(3, 4);
  const captainId = room.nominatorId;
  expire(room, room.deadlineAt);
  assert.equal(room.phase, 'bidding');
  assert.deepEqual(room.bid, { captainId, amount: 1 });
  assert.equal(room.autoNominated, true);
  const player = room.players.find(({ id }) => id === room.currentId);
  assert.notEqual(player.lane, 'mid');
  const rival = room.nominationOrder[1];
  bid(room, { captainId: rival, playerId: room.currentId, amount: 2 }, room.deadlineAt - 1);
  expire(room, room.deadlineAt);
  assert.deepEqual(room.history[0], { playerId: player.id, captainId: rival, amount: 2, nominatedBy: captainId, autoNominated: true });
  assert.equal(room.autoNominated, undefined);
});

test('every player is bought, full teams are skipped, and the last open team fills up at 1 coin', () => {
  const room = started(3, 4);
  let guard = 0;
  // Captain cap0 buys everything it nominates; others only nominate.
  while (room.status === 'live' && guard++ < 100) {
    if (room.phase === 'nominate') {
      assert.ok(room.teams.find(({ captainId }) => captainId === room.nominatorId).players.length < 4);
      const [player] = draftPool(room);
      nominate(room, { captainId: room.nominatorId, playerId: player.id, amount: 1 }, T0);
    } else {
      expire(room, room.deadlineAt);
    }
  }
  assert.equal(room.status, 'complete');
  assert.equal(draftPool(room).length, 0);
  assert.deepEqual(room.teams.map(({ players }) => players.length), [4, 4, 4]);
  assert.ok(room.history.every((entry) => entry.captainId && entry.amount >= 1));
  assert.ok(room.history.some((entry) => entry.assignment === 'lastTeam'));
  assert.ok(room.teams.every((team) => team.balance >= 0));
  assert.equal(room.history.length, 12);
});

test('budgets always keep 1 coin per open slot', () => {
  const room = started(2, 4);
  const captainId = room.nominatorId;
  nominate(room, { captainId, playerId: draftPool(room)[0].id, amount: 47 }, T0);
  expire(room, room.deadlineAt);
  const team = room.teams.find((entry) => entry.captainId === captainId);
  assert.equal(team.balance, 3);
  const rival = room.nominatorId;
  nominate(room, { captainId: rival, playerId: draftPool(room)[0].id, amount: 1 }, T0);
  assert.throws(() => bid(room, { captainId, playerId: room.currentId, amount: 2 }, T0), /máximo deste time é 1/);
});

test('organizers can pause, resume and add time', () => {
  const room = started();
  pause(room, T0 + 5000);
  assert.equal(room.paused, true);
  assert.equal(room.deadlineAt, null);
  assert.equal(room.pausedRemainingMs, nominateMs - 5000);
  assert.throws(() => nominate(room, { captainId: room.nominatorId, playerId: 'p0' }, T0), /pausado/);
  expire(room, T0 + 999_999);
  assert.equal(room.phase, 'nominate');
  resume(room, T0 + 60_000);
  assert.equal(room.deadlineAt, T0 + 60_000 + nominateMs - 5000);
  extend(room, T0 + 60_000);
  assert.equal(room.deadlineAt, T0 + 60_000 + nominateMs - 5000 + 15_000);
});

test('the pace can change only during setup', () => {
  const record = makeRoom();
  setPace(record.room, 'calm');
  assert.throws(() => setPace(record.room, 'turbo'), /ritmo válido/);
  startDraft(record, T0);
  assert.equal(record.room.deadlineAt, T0 + PACES.calm.nominateMs);
  assert.throws(() => setPace(record.room, 'fast'), /antes do leilão/);
});

test('a room live under the old turn rules continues as a nomination auction', () => {
  const { room } = makeRoom();
  Object.assign(room, { status: 'live', currentId: 'p0', queue: ['p1'], bid: { captainId: 'cap1', amount: 4 }, turnCaptainId: 'cap2', turnVersion: 3, turnDirection: 1, deadlineAt: 1 });
  assert.equal(migrateLegacyDraft(room, T0), true);
  assert.equal(room.phase, 'bidding');
  assert.deepEqual(room.queue, []);
  assert.equal(room.turnCaptainId, undefined);
  assert.equal(room.deadlineAt, T0 + lotMs);
  assert.equal(migrateLegacyDraft(room, T0), false);

  const idle = makeRoom().room;
  Object.assign(idle, { status: 'live', currentId: 'p0', queue: ['p1'], bid: null });
  migrateLegacyDraft(idle, T0);
  assert.equal(idle.phase, 'nominate');
  assert.equal(idle.currentId, null);
  assert.ok(draftPool(idle).some(({ id }) => id === 'p0'));
});
