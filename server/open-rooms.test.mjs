import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createSupabaseAuth } from './auth.mjs';
import { openRoomSummary } from './auction.mjs';
import { createAppServer } from './index.mjs';
import { createPasswordRooms } from './password-rooms.mjs';
import { createStore } from './store.mjs';

test('public rooms enroll without a password and leave the directory when the auction starts', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'resenha-open-'));
  const auth = createSupabaseAuth({ env: {} });
  let server;
  let origin;
  async function start() {
    server = createAppServer({ dataDirectory: directory, auth, lookupRiot: async () => null });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = `http://127.0.0.1:${server.address().port}`;
  }
  const stop = () => new Promise((done) => server.close(done));
  await start();
  context.after(async () => {
    await stop();
    await rm(directory, { recursive: true, force: true });
  });

  async function request(path, { body, token } = {}) {
    const headers = {};
    if (body) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    const response = await fetch(origin + path, {
      headers,
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, data: await response.json() };
  }

  const founder = { nick: 'Dono', riotId: 'Dono#BR1', lane: 'top' };
  assert.deepEqual((await request('/api/open-rooms')).data, { rooms: [] });
  const legacy = await request('/api/rooms', { body: { name: 'Legado', visibility: 'open' } });
  assert.equal(legacy.status, 201);
  assert.deepEqual((await request(`/api/rooms/${legacy.data.roomId}/access`)).data, { mode: 'legacy' });
  const protectedRoom = await request('/api/password-rooms', {
    body: { name: 'Protegida', visibility: 'private', password: 'senha-qa', player: founder },
  });
  assert.equal(protectedRoom.status, 201);
  const protectedPath = '/api/rooms/' + protectedRoom.data.roomId;
  assert.deepEqual((await request(protectedPath + '/access')).data, { mode: 'password' });
  assert.equal((await request(protectedPath + '/join', {
    body: { player: { nick: 'Entrada sem senha', lane: 'mid' } },
  })).data.code, 'ROOM_PASSWORD_FORMAT');
  assert.deepEqual((await request('/api/open-rooms')).data, { rooms: [] });

  const created = await request('/api/password-rooms', {
    body: { name: 'Sala aberta', visibility: 'open', player: founder },
  });
  assert.equal(created.status, 201);
  const { roomId, token: organizerToken } = created.data;
  const roomPath = '/api/rooms/' + roomId;
  const joinPublic = (body) => request(roomPath + '/join', { body });
  const action = (body, token = organizerToken) => request(roomPath + '/actions', { token, body });
  const directoryEntry = { id: roomId, name: 'Sala aberta', playerCount: 1 };
  assert.deepEqual((await request('/api/open-rooms')).data, { rooms: [directoryEntry] });
  assert.deepEqual((await request(roomPath + '/access')).data, { mode: 'open', name: 'Sala aberta' });
  assert.equal((await request(roomPath)).data.code, 'ROOM_SESSION_REQUIRED');
  const stored = JSON.parse(await readFile(join(directory, roomId + '.json'), 'utf8'));
  assert.equal(stored.auth.password, undefined);

  const direct = await joinPublic({ player: { nick: 'Jogador', lane: 'support', fill: true } });
  assert.equal(direct.status, 201);
  assert.equal((await action({ type: 'rename', name: 'Mudança indevida' }, direct.data.token)).status, 403);
  const player = (await request(roomPath, { token: direct.data.token })).data;
  assert.equal(player.room.visibility, 'open');
  assert.equal(player.room.access, 'password');
  assert.equal(player.viewer.role, 'player');
  assert.equal(player.room.players[1].lane, 'support');
  assert.equal(player.room.players[1].fill, true);
  assert.equal(player.invites, undefined);
  const owner = (await request(roomPath, { token: organizerToken })).data;
  assert.equal((await joinPublic({ invite: owner.invites.join, player: { nick: 'Convidado' } })).status, 400);
  const byInvite = await joinPublic({
    invite: owner.invites.join,
    player: { nick: 'Convidado', riotId: 'Convidado#BR1', lane: 'adc' },
  });
  assert.equal(byInvite.status, 201);
  const fromInvite = (await request(roomPath, { token: byInvite.data.token })).data;
  assert.equal(fromInvite.room.players[2].lane, 'fill');
  assert.equal((await action({ type: 'rename', name: 'Sala renomeada' })).status, 200);
  const renamed = { id: roomId, name: 'Sala renomeada', playerCount: 3 };
  assert.deepEqual((await request('/api/open-rooms')).data, { rooms: [renamed] });

  await stop();
  await start();
  assert.deepEqual((await request('/api/open-rooms')).data, { rooms: [renamed] });
  for (const captain of owner.room.players) {
    assert.equal((await action({ type: 'upsertPlayer', player: { ...captain, captain: true } })).status, 200);
  }
  assert.equal((await action({ type: 'start' })).status, 200);
  assert.deepEqual((await request('/api/open-rooms')).data, { rooms: [] });
  assert.deepEqual((await request(roomPath + '/access')).data, { mode: 'open', name: 'Sala renomeada' });
  assert.equal((await joinPublic({ player: { nick: 'Atrasado', lane: 'mid' } })).data.code, 'ROOM_REGISTRATION_CLOSED');
  const spectator = await joinPublic({ spectator: true });
  assert.equal(spectator.status, 201);
  const audience = (await request(roomPath, { token: spectator.data.token })).data;
  assert.deepEqual(audience.viewer, { role: 'spectator' });
  assert.equal(audience.room.players.length, 3);
});

test('the open directory caps results, excludes full rooms, and limits public requests', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'resenha-open-index-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const store = createStore(directory, openRoomSummary);
  for (let index = 0; index < 43; index += 1) {
    const id = String(index).padStart(8, '0');
    store.save({
      createdAt: index,
      room: { id, name: 'Sala ' + index, access: 'password', visibility: 'open', status: 'setup', players: Array(index === 42 ? 60 : 1).fill({}) },
    });
  }
  const service = createPasswordRooms(store);
  const first = service.listOpen('fixture');
  assert.equal(first.length, 40);
  assert.deepEqual(first[0], { id: '00000041', name: 'Sala 41', playerCount: 1 });
  assert.deepEqual(first.at(-1), { id: '00000002', name: 'Sala 2', playerCount: 1 });
  for (let request = 1; request < 120; request += 1) service.listOpen('fixture');
  assert.throws(() => service.listOpen('fixture'), { status: 429, code: 'ROOM_TRY_LATER' });
});
