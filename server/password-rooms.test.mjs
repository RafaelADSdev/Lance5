import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createSupabaseAuth } from './auth.mjs';
import { createAppServer } from './index.mjs';

test('opens password rooms without Supabase and ties auction permissions to the member who joined', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'resenha-password-'));
  const auth = createSupabaseAuth({ env: { AUTH_REQUIRED: 'true' } });
  const opgg = { lookupOpggProfile: async (riotId) => ({ riotId }) };
  const lookupRiot = async (riotId) => ({ riotId, photo: '', level: 123 });
  const server = createAppServer({ dataDirectory: directory, auth, opgg, lookupRiot });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });

  async function request(path, { token, body } = {}) {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch(origin + path, {
      headers,
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, data: await response.json() };
  }

  assert.equal((await request('/api/rooms', { body: {} })).status, 503);
  assert.equal((await request('/api/password-rooms', { body: { password: '123' } })).data.code, 'ROOM_PASSWORD_FORMAT');
  const password = '  uma senha exata ';
  const founderProfile = {
    nick: ' Dono ', riotId: 'Dono # BR1', lane: 'top', fill: true, captain: true, id: 'owner-spoofed',
  };
  const create = (body) => request('/api/password-rooms', { body: { name: 'Entre amigos', password, ...body } });
  for (const player of [
    undefined,
    { ...founderProfile, nick: ' ' },
    { ...founderProfile, riotId: '' },
    { ...founderProfile, riotId: 'inválido' },
    { ...founderProfile, lane: 'inválida' },
  ]) {
    assert.equal((await create({ player })).status, 400);
  }
  assert.equal((await create({ player: founderProfile, demo: true })).data.code, 'ROOM_DEMO_UNAVAILABLE');
  assert.deepEqual(await readdir(directory), []);
  const created = await create({ player: founderProfile });
  assert.equal(created.status, 201);
  const { roomId, token: organizerToken } = created.data;
  const roomPath = '/api/rooms/' + roomId;
  const roomFile = join(directory, roomId + '.json');
  const action = (body, token = organizerToken) => request(roomPath + '/actions', { body, token });
  const enter = (body) => request(roomPath + '/join', { body: { password, ...body } });

  assert.deepEqual((await request(roomPath + '/access')).data, { mode: 'password' });
  assert.equal((await request(roomPath)).data.code, 'ROOM_SESSION_REQUIRED');
  assert.equal((await request(roomPath, { token: password })).data.code, 'ROOM_SESSION_INVALID');
  assert.equal((await enter({ password: password.trim(), spectator: true })).data.code, 'ROOM_PASSWORD_INVALID');
  const organizer = (await request(roomPath, { token: organizerToken })).data;
  assert.equal(organizer.room.players.length, 1);
  const [founder] = organizer.room.players;
  assert.deepEqual(organizer.viewer, { role: 'organizer', playerId: founder.id });
  assert.equal(organizer.room.name, 'Entre amigos');
  assert.equal(organizer.room.organizerNick, 'Dono');
  assert.equal(organizer.room.access, 'password');
  assert.equal(founder.nick, 'Dono');
  assert.equal(founder.riotId, 'Dono#BR1');
  assert.equal(founder.lane, 'top');
  assert.equal(founder.fill, true);
  assert.equal(founder.captain, false);
  assert.notEqual(founder.id, founderProfile.id);
  assert.equal(organizer.invites, undefined);
  assert.equal(organizer.room.password, undefined);
  assert.equal((await enter({ player: { nick: ' DONO ', lane: 'top' } })).data.code, 'ROOM_NICK_TAKEN');
  assert.equal((await enter({ player: { nick: 'Outro dono', riotId: 'Dono#BR1', lane: 'top' } })).status, 409);

  const edited = await action({ type: 'upsertPlayer', player: { ...founder, nick: 'Anfitrião', captain: true } });
  assert.deepEqual(edited.data.viewer, { role: 'organizer', playerId: founder.id });
  assert.equal(edited.data.room.organizerNick, 'Anfitrião');
  assert.equal(edited.data.room.teams[0].captainId, founder.id);

  const attempts = await Promise.all([
    enter({ player: { nick: 'Mago', riotId: 'Mago#BR1', lane: 'mid', captain: true, id: 'spoofed' } }),
    enter({ player: { nick: ' MAGO ', riotId: 'Mago#BR1', lane: 'mid', captain: true } }),
  ]);
  assert.deepEqual(attempts.map(({ status }) => status).sort(), [201, 409]);
  assert.equal(attempts.find(({ status }) => status === 409).data.code, 'ROOM_NICK_TAKEN');
  const firstToken = attempts.find(({ status }) => status === 201).data.token;
  const secondToken = (await enter({ player: { nick: 'Atirador', lane: 'adc' } })).data.token;
  const thirdToken = (await enter({ player: { nick: 'Flex', lane: 'fill', fill: true } })).data.token;
  const first = (await request(roomPath, { token: firstToken })).data;
  const [, mage, carry, flex] = first.room.players;
  assert.deepEqual(first.viewer, { role: 'player', playerId: mage.id });
  assert.equal(mage.captain, false);
  assert.notEqual(mage.id, 'spoofed');
  assert.equal(flex.fill, true);
  assert.equal((await action({ type: 'upsertPlayer', player: { ...mage, captain: true } }, firstToken)).status, 403);

  const riotPath = '/api/riot/profile?' + new URLSearchParams({ room: roomId, riotId: mage.riotId });
  assert.equal((await request(riotPath)).data.code, 'ROOM_SESSION_REQUIRED');
  assert.equal((await request(riotPath, { token: firstToken })).status, 403);
  assert.equal((await request(riotPath, { token: organizerToken })).data.riotId, mage.riotId);
  const profilePath = `${roomPath}/players/${mage.id}/opgg`;
  assert.equal((await request(profilePath)).data.code, 'ROOM_SESSION_REQUIRED');
  assert.equal((await request(profilePath, { token: secondToken })).data.riotId, mage.riotId);

  for (const player of [mage, carry]) {
    assert.equal((await action({ type: 'upsertPlayer', player: { ...player, captain: true } })).status, 200);
  }
  const promoted = (await request(roomPath, { token: firstToken })).data;
  assert.deepEqual(promoted.viewer, { role: 'captain', captainId: mage.id, playerId: mage.id });

  const removed = await action({ type: 'removePlayer', id: founder.id });
  assert.equal(removed.status, 200);
  assert.deepEqual(removed.data.viewer, { role: 'organizer' });
  assert.equal(removed.data.room.teams.length, 2);

  const started = await action({ type: 'start' });
  assert.equal(started.status, 200);
  const { currentId, turnVersion, turnCaptainId } = started.data.room;
  const bid = { type: 'bid', playerId: currentId, turnVersion, captainId: turnCaptainId, amount: 4 };
  assert.equal((await action(bid, thirdToken)).status, 403);
  assert.equal((await action(bid, secondToken)).status, 403);
  assert.equal((await action(bid, firstToken)).status, 200);

  const late = await enter({ player: { nick: 'Atrasado', lane: 'top' } });
  assert.equal(late.status, 409);
  assert.equal(late.data.code, 'ROOM_REGISTRATION_CLOSED');
  const watch = await enter({ spectator: true });
  const audience = (await request(roomPath, { token: watch.data.token })).data;
  assert.deepEqual(audience.viewer, { role: 'spectator' });
  assert.equal(audience.room.players.length, 3);
  assert.equal((await action({ type: 'rename', name: 'Alterado' }, watch.data.token)).status, 403);

  const persisted = await readFile(roomFile, 'utf8');
  assert.ok(!persisted.includes(password));
  for (const token of [organizerToken, firstToken, secondToken, thirdToken, watch.data.token]) {
    assert.ok(!persisted.includes(token));
  }
  assert.match(JSON.parse(persisted).auth.password.salt, /^[\w-]{22}$/);
  assert.match(JSON.parse(persisted).auth.password.digest, /^[\w-]{43}$/);

  const { data: previous } = await create({ player: founderProfile, name: 'Sala anterior' });
  const previousFile = join(directory, previous.roomId + '.json');
  const previousRecord = JSON.parse(await readFile(previousFile, 'utf8'));
  delete previousRecord.auth.organizerPlayerId;
  previousRecord.room.players = [];
  await writeFile(previousFile, JSON.stringify(previousRecord));
  const oldRoom = '/api/rooms/' + previous.roomId;
  const oldOrganizer = (await request(oldRoom, { token: previous.token })).data;
  assert.deepEqual(oldOrganizer.viewer, { role: 'organizer' });
  assert.deepEqual(oldOrganizer.room.players, []);
  assert.equal((await request(oldRoom + '/actions', {
    token: previous.token, body: { type: 'rename', name: 'Sala reaberta' },
  })).status, 200);
});
