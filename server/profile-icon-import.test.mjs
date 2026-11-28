import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { createSupabaseAuth } from './auth.mjs';
import { createAppServer } from './index.mjs';

const officialIcon = 'https://ddragon.leagueoflegends.com/cdn/16.23.1/img/profileicon/42.png';
const manualIcon = 'https://example.invalid/avatar.webp';

test('modern registration saves before the Riot lookup and imports only for unchanged, empty profiles', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'resenha-icons-'));
  const pending = new Map();
  const lookupCalls = [];
  const server = createAppServer({
    dataDirectory: directory,
    auth: createSupabaseAuth({ env: {} }),
    lookupRiot(riotId) {
      const deferred = Promise.withResolvers();
      lookupCalls.push(riotId);
      pending.set(riotId, deferred);
      return deferred.promise;
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  context.after(async () => {
    await new Promise((done) => server.close(done));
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
      signal: AbortSignal.timeout(2500),
    });
    return { status: response.status, data: await response.json() };
  }
  function create(player, options) {
    return request('/api/password-rooms', { body: { name: player.nick, player, ...options } });
  }
  function snapshot(room) {
    return request(`/api/rooms/${room.roomId}`, { token: room.token }).then(({ data }) => data);
  }
  function action(room, body) {
    return request(`/api/rooms/${room.roomId}/actions`, { token: room.token, body });
  }
  function joinRoom(room, body) {
    return request(`/api/rooms/${room.roomId}/join`, { body });
  }
  const player = (nick) => ({ nick, riotId: nick + '#BR1', lane: 'mid' });

  assert.equal((await create({ ...player('Inválido'), riotId: 'inválido' }, { visibility: 'open' })).status, 400);
  const opened = await create(player('Fundador'), { visibility: 'open' });
  assert.equal(opened.status, 201);
  assert.deepEqual(Object.keys(opened.data).sort(), ['roomId', 'token']);
  const open = opened.data;
  const initial = await snapshot(open);
  assert.equal(initial.room.players[0].photo, '');

  const closed = await create(player('Privado'), { password: 'senha-qa' });
  assert.equal(closed.status, 201);
  const protectedRoom = closed.data;
  assert.equal((await joinRoom(protectedRoom, { player: player('SenhaNegada'), password: 'senha-errada' })).status, 401);
  assert.equal((await joinRoom(open, { spectator: true, player: player('Espectador') })).status, 201);
  assert.equal((await joinRoom(open, { player: { nick: 'Sem Riot ID', lane: 'top' } })).status, 201);
  assert.equal((await joinRoom(open, { player: { ...player('FotoPronta'), photo: manualIcon } })).status, 201);
  assert.equal((await action(open, { type: 'upsertPlayer', player: player('Manual') })).status, 200);

  const openDirect = await joinRoom(open, { player: player('Aberto') });
  const override = await joinRoom(open, { player: player('ComManual') });
  assert.equal(openDirect.status, 201);
  assert.equal(override.status, 201);
  assert.equal((await joinRoom(open, { player: player('Aberto') })).status, 409);
  const direct = await joinRoom(protectedRoom, { player: player('Direto'), password: 'senha-qa' });
  assert.equal(direct.status, 201);
  const invite = (await snapshot(protectedRoom)).invites.join;
  const signed = await joinRoom(protectedRoom, { player: player('Convite'), invite });
  assert.equal(signed.status, 201);
  const lookupPath = '/api/riot/profile?' + new URLSearchParams({ room: open.roomId, riotId: 'Outro#BR1' });
  assert.equal((await request(lookupPath, { token: openDirect.data.token })).status, 403);
  await setImmediate();
  assert.deepEqual(lookupCalls.sort(), [
    'Aberto#BR1', 'ComManual#BR1', 'Convite#BR1', 'Direto#BR1', 'Fundador#BR1', 'Privado#BR1',
  ]);

  let current = await snapshot(open);
  const founder = current.room.players.find(({ nick }) => nick === 'Fundador');
  const changeRiotId = current.room.players.find(({ nick }) => nick === 'Aberto');
  const changePhoto = current.room.players.find(({ nick }) => nick === 'ComManual');
  assert.equal(changeRiotId.photo, '');
  assert.equal(changePhoto.photo, '');
  assert.equal((await action(open, {
    type: 'upsertPlayer', player: { ...changeRiotId, riotId: 'Alterado#BR1' },
  })).status, 200);
  assert.equal((await action(open, {
    type: 'upsertPlayer', player: { ...changePhoto, photo: manualIcon },
  })).status, 200);
  current = await snapshot(open);
  pending.get('Fundador#BR1').resolve({ photo: officialIcon });
  pending.get('Aberto#BR1').resolve({ photo: officialIcon });
  pending.get('ComManual#BR1').resolve({ photo: officialIcon });
  await setImmediate();
  const enriched = await snapshot(open);
  assert.equal(enriched.revision, current.revision + 1);
  assert.equal(enriched.room.players.find(({ id }) => id === founder.id).photo, officialIcon);
  assert.equal(enriched.room.players.find(({ id }) => id === changeRiotId.id).photo, '');
  assert.equal(enriched.room.players.find(({ id }) => id === changePhoto.id).photo, manualIcon);

  const { photo: _photo, ...founderEdit } = founder;
  const saved = await action(open, { type: 'upsertPlayer', player: { ...founderEdit, lane: 'jungle' } });
  const updatedFounder = saved.data.room.players.find(({ id }) => id === founder.id);
  assert.equal(updatedFounder.photo, officialIcon);
  assert.equal(updatedFounder.lane, 'jungle');
  const cleared = await action(open, { type: 'upsertPlayer', player: { ...founderEdit, photo: '' } });
  assert.equal(cleared.data.room.players.find(({ id }) => id === founder.id).photo, '');

  const previous = await snapshot(protectedRoom);
  pending.get('Privado#BR1').reject(new Error('Riot temporarily unavailable'));
  pending.get('Direto#BR1').resolve({ photo: 'https://example.invalid/icon.png' });
  await setImmediate();
  assert.equal((await snapshot(protectedRoom)).revision, previous.revision);
  for (const captain of previous.room.players.slice(0, 2)) {
    assert.equal((await action(protectedRoom, { type: 'upsertPlayer', player: { ...captain, captain: true } })).status, 200);
  }
  const started = await action(protectedRoom, { type: 'start' });
  assert.equal(started.status, 200);
  const { room, revision } = started.data;
  pending.get('Convite#BR1').resolve({ photo: officialIcon });
  await setImmediate();
  const live = await snapshot(protectedRoom);
  assert.equal(live.revision, revision + 1);
  assert.deepEqual(live.room, {
    ...room,
    players: room.players.map((entry) => entry.riotId === 'Convite#BR1' ? { ...entry, photo: officialIcon } : entry),
  });
});
