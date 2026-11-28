import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createAppServer } from './index.mjs';

test('routes OP.GG views for a registered player and rejects unsupported options', async (context) => {
  const calls = [];
  const riotCalls = [];
  const opgg = {
    async lookupOpggProfile(riotId) {
      calls.push({ riotId });
      return { riotId };
    },
    async lookupOpggStats(riotId, options) {
      calls.push({ riotId, ...options });
      return options;
    },
  };
  const directory = await mkdtemp(join(tmpdir(), 'resenha-opgg-'));
  const server = createAppServer({
    dataDirectory: directory,
    opgg,
    enrichRiotMatch: async (riotId, data) => {
      riotCalls.push({ riotId, data });
      return { ...data, enriched: true };
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });

  async function request(path, { token, body } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch(baseUrl + path, {
      headers,
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, data: await response.json() };
  }

  const { data: { roomId, token } } = await request('/api/rooms', { body: {} });
  const roomPath = `/api/rooms/${roomId}`;
  async function register(player) {
    const { status, data } = await request(roomPath + '/actions', {
      token,
      body: { type: 'upsertPlayer', player: { nick: 'Amigo', lane: 'mid', ...player } },
    });
    assert.equal(status, 200);
    return `${roomPath}/players/${data.room.players.at(-1).id}/opgg`;
  }

  const playerPath = await register({ riotId: 'Amigo # BR1' });
  const noRiotIdPath = await register({});
  const riotId = 'Amigo#BR1';
  assert.deepEqual(await request(playerPath), { status: 200, data: { riotId } });
  for (const view of ['overview', 'champions', 'matches']) {
    assert.deepEqual(await request(playerPath + '?view=' + view), { status: 200, data: { view } });
  }
  const detail = { view: 'match', gameId: 'S2Bt-dp95_xAV=', createdAt: '2026-11-28T13:02:04+09:00' };
  const detailPath = playerPath + '?' + new URLSearchParams(detail);
  assert.deepEqual(await request(detailPath), { status: 200, data: { ...detail, enriched: true } });
  assert.equal((await request(detailPath, { token: 'invalid' })).status, 401);
  for (const query of [
    'view=ranking',
    'view=overview&view=matches',
    'view=overview&riotId=OutraPessoa%23BR1',
    'view=matches&cursor=abc',
    'view=match&gameId=BR1_123456789',
    'view=match&gameId=BR1_123456789&createdAt=tomorrow',
    'view=match&gameId=not%20valid&createdAt=2026-11-28T14%3A00%3A00.000Z',
  ]) {
    assert.equal((await request(playerPath + '?' + query)).status, 400, query);
  }
  assert.equal((await request(noRiotIdPath + '?view=overview')).status, 409);
  assert.equal((await request(playerPath + '?view=overview', { token: 'invalid' })).status, 401);
  assert.equal((await request(playerPath + '?view=overview', { token, body: {} })).status, 404);
  assert.deepEqual(calls, [
    { riotId },
    { riotId, view: 'overview' },
    { riotId, view: 'champions' },
    { riotId, view: 'matches' },
    { riotId, ...detail },
  ]);
  assert.deepEqual(riotCalls, [{ riotId, data: detail }]);
});
