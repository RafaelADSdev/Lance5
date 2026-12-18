import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, createRoom } from './auction.mjs';

function memoryStore() {
  const rooms = new Map();
  return {
    rooms,
    create(record) { record.room.id = 'R' + rooms.size; rooms.set(record.room.id, record); return record.room.id; },
    save(record) { rooms.set(record.room.id, record); },
    savePhoto: () => '',
  };
}

const host = { nick: 'Anfitrião', lane: 'mid', riotId: 'Host#BR1', fill: false };
const act = (store, record, action) => applyAction(store, record, { role: 'organizer' }, action, 1000);
const addPlayer = (store, record, nick, captain = false) => act(store, record, { type: 'upsertPlayer', player: { nick, lane: 'top', captain } });

test('a room keeps the team count, coins and format chosen at creation', () => {
  const store = memoryStore();
  const settings = { teamCount: 3, startingBalance: 120, tournament: { structure: 'league', legs: 2, finals: 'semis', bestOf: { group: 1, playoff: 3, final: 5 } } };
  const { roomId } = createRoom(store, { name: 'Copa', player: host, settings }, { open: true });
  const record = store.rooms.get(roomId);
  assert.deepEqual(record.room.settings, settings);

  addPlayer(store, record, 'Capitão A', true);
  addPlayer(store, record, 'Capitão B', true);
  addPlayer(store, record, 'Capitão C', true);
  assert.ok(record.room.teams.every(({ balance }) => balance === 120));
  assert.throws(() => addPlayer(store, record, 'Capitão D', true), /3 times/);
  addPlayer(store, record, 'Jogador');

  act(store, record, { type: 'updateSettings', settings: { startingBalance: 80 } });
  assert.ok(record.room.teams.every(({ balance }) => balance === 80));
  assert.throws(() => act(store, record, { type: 'updateSettings', settings: { teamCount: 2 } }), /3 capitães/);
  assert.throws(() => act(store, record, { type: 'updateSettings', settings: { startingBalance: 5 } }), /10 a 1000/);
  assert.throws(() => act(store, record, { type: 'updateSettings', settings: { tournament: { structure: 'x' } } }), /formato/);

  act(store, record, { type: 'updateSettings', settings: { teamCount: 4 } });
  assert.throws(() => act(store, record, { type: 'start' }), /falta 1 capitão/);
  act(store, record, { type: 'updateSettings', settings: { teamCount: 3 } });
  act(store, record, { type: 'start' });
  assert.equal(record.room.status, 'live');
  assert.throws(() => act(store, record, { type: 'updateSettings', settings: { startingBalance: 60 } }), /cadastro fica fechado/);
});

test('the format is fixed while a draw exists and rooms without settings behave as before', () => {
  const store = memoryStore();
  const { roomId } = createRoom(store, { name: 'Antiga', player: host }, { open: true });
  const record = store.rooms.get(roomId);
  assert.equal(record.room.settings.teamCount, undefined);
  assert.equal(record.room.settings.startingBalance, 50);
  for (const nick of ['A', 'B', 'C', 'D']) addPlayer(store, record, nick, true);
  act(store, record, { type: 'drawTournament' });
  assert.equal(record.room.tournament.playoffs.at(-1).id, 'final');
  assert.throws(() => act(store, record, { type: 'updateSettings', settings: { tournament: { structure: 'knockout' } } }), /Cancele o sorteio/);
  act(store, record, { type: 'clearTournament' });
  act(store, record, { type: 'updateSettings', settings: { tournament: { structure: 'knockout' } } });
  act(store, record, { type: 'drawTournament' });
  assert.deepEqual(record.room.tournament.playoffs.map(({ id }) => id), ['sf1', 'sf2', 'final']);
});
