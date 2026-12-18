import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction } from './auction.mjs';

function finishedRecord() {
  const team = (captainId, picks, balance) => ({ captainId, balance, players: picks.map(([playerId, price]) => ({ playerId, price })) });
  return {
    room: {
      status: 'complete', players: [], history: [], queue: [],
      teams: [team('ca', [['p1', 10], ['p2', 0]], 40), team('cb', [['p3', 25], ['p4', 5]], 20)],
    },
    auth: {}, revision: 1,
  };
}

const swap = (record, playerIds) => applyAction({ save() {} }, record, { role: 'organizer' }, { type: 'swapPlayers', playerIds }, 0);

test('the organizer trades two drafted players and the balances follow their prices', () => {
  const record = finishedRecord();
  swap(record, ['p1', 'p3']);
  const [a, b] = record.room.teams;
  assert.deepEqual(a.players, [{ playerId: 'p3', price: 25 }, { playerId: 'p2', price: 0 }]);
  assert.deepEqual(b.players, [{ playerId: 'p1', price: 10 }, { playerId: 'p4', price: 5 }]);
  assert.equal(a.balance, 25);
  assert.equal(b.balance, 35);
  assert.equal(record.revision, 2);
});

test('trades are refused before the draft ends, inside one team, for captains or for strangers', () => {
  const record = finishedRecord();
  assert.throws(() => swap(record, ['p1', 'p2']), /times diferentes/);
  assert.throws(() => swap(record, ['p1', 'cb']), /comprados/);
  assert.throws(() => swap(record, ['p1']), /comprados/);
  assert.throws(() => applyAction({ save() {} }, record, { role: 'captain', captainId: 'ca' }, { type: 'swapPlayers', playerIds: ['p1', 'p3'] }, 0), /organiza/);
  record.room.status = 'live';
  assert.throws(() => swap(record, ['p1', 'p3']), /termina/);
});
