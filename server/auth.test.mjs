import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createSupabaseAuth } from './auth.mjs';
import { createAppServer } from './index.mjs';

const PUBLIC_URL = 'https://resenha.example';
const AUTH_URL = 'http://resenha-auth:9999';
const PUBLIC_KEY = 'sb_publishable_test-key';
const ACCOUNTS = [
  'ed2d1758-d5e1-415a-8b74-fa624554269f',
  'ebe5ce45-c2d4-4ae2-92da-70612b714357',
  '157ac9f3-d769-4ba9-aa6b-046bd8276d18',
];

function fixtureJwt(claims, signature = 'test-valid') {
  const encoded = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return 'eyJhbGciOiJIUzI1NiJ9.' + encoded + '.' + signature;
}

function activeJwt(sub, signature) {
  return fixtureJwt({ sub, exp: Math.floor(Date.now() / 1000) + 300 }, signature);
}

async function listen(options) {
  const server = createAppServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;

  return {
    async request(path, { body, token, session } = {}) {
      const headers = {};
      if (body) headers['Content-Type'] = 'application/json';
      if (token) headers.Authorization = 'Bearer ' + token;
      if (session) headers['X-Resenha-Session'] = session;
      const response = await fetch(origin + path, {
        headers,
        method: body ? 'POST' : 'GET',
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: response.status, data: await response.json() };
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('requires configured auth and exposes only a public Supabase key', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'resenha-auth-'));
  const app = await listen({
    dataDirectory: directory,
    deployRevision: 'test-deploy',
    auth: createSupabaseAuth({
      env: { AUTH_REQUIRED: 'true', SUPABASE_URL: PUBLIC_URL, SUPABASE_PUBLISHABLE_KEY: 'sb_secret_private-key' },
    }),
  });
  context.after(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  assert.deepEqual(await app.request('/api/auth/config'), {
    status: 200, data: { enabled: false, required: true },
  });
  assert.deepEqual(await app.request('/api/health'), {
    status: 503,
    data: { ok: false, status: 'unavailable', revision: 'test-deploy', auth: { enabled: false, required: true } },
  });
  const result = await app.request('/api/rooms', { body: {} });
  assert.equal(result.status, 503);
  assert.equal(result.data.code, 'AUTH_UNAVAILABLE');
  assert.equal(createSupabaseAuth({
    env: { SUPABASE_URL: PUBLIC_URL, SUPABASE_PUBLISHABLE_KEY: fixtureJwt({ role: 'anon' }) },
  }).config.enabled, true);
  assert.equal(createSupabaseAuth({
    env: { SUPABASE_URL: PUBLIC_URL, SUPABASE_PUBLISHABLE_KEY: fixtureJwt({ role: 'service_role' }) },
  }).config.enabled, false);
});

test('verifies session identity and binds valid room invites to only one Supabase account', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'resenha-auth-'));
  let app = await listen({ dataDirectory: directory, auth: createSupabaseAuth({ env: {} }) });
  context.after(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  const { data: legacy } = await app.request('/api/rooms', { body: { demo: true } });
  const roomPath = '/api/rooms/' + legacy.roomId;
  const setup = await app.request(roomPath, { token: legacy.token });
  const [firstCaptain, secondCaptain] = setup.data.room.teams.map(({ captainId }) => captainId);
  const firstInvite = setup.data.invites.captains[firstCaptain];
  const secondInvite = setup.data.invites.captains[secondCaptain];
  await app.close();

  const sessions = ACCOUNTS.map((id) => activeJwt(id));
  let userChecks = 0;
  const auth = createSupabaseAuth({
    env: {
      AUTH_REQUIRED: 'true',
      SUPABASE_URL: PUBLIC_URL,
      SUPABASE_AUTH_URL: AUTH_URL,
      SUPABASE_PUBLISHABLE_KEY: PUBLIC_KEY,
    },
    fetcher: async (url, { headers }) => {
      assert.equal(url, AUTH_URL + '/user');
      assert.equal(headers.apikey, PUBLIC_KEY);
      userChecks += 1;
      const index = sessions.findIndex((session) => headers.Authorization === 'Bearer ' + session);
      return index === -1 ? new Response(null, { status: 401 }) : Response.json({ id: ACCOUNTS[index] });
    },
  });
  const opgg = { lookupOpggStats: async (riotId, options) => ({ riotId, ...options }) };
  app = await listen({ dataDirectory: directory, auth, opgg, deployRevision: 'test-deploy' });

  assert.deepEqual(await app.request('/api/auth/config'), {
    status: 200, data: { enabled: true, required: true, url: PUBLIC_URL, publishableKey: PUBLIC_KEY },
  });
  assert.deepEqual(await app.request('/api/health'), {
    status: 200, data: { ok: true, status: 'ok', revision: 'test-deploy', auth: { enabled: true, required: true } },
  });
  const noSession = await app.request(roomPath, { token: legacy.token });
  assert.equal(noSession.status, 401);
  assert.equal(noSession.data.code, 'AUTH_REQUIRED');
  assert.equal((await app.request('/api/rooms', { body: {} })).status, 401);
  assert.equal((await app.request('/api/riot/profile?' + new URLSearchParams({ room: legacy.roomId }))).status, 401);
  assert.equal(userChecks, 0);

  const forged = activeJwt(ACCOUNTS[0], 'forged');
  const denied = await app.request(roomPath, { token: legacy.token, session: forged });
  assert.equal(denied.status, 401);
  assert.equal(denied.data.code, 'AUTH_INVALID');
  assert.equal(userChecks, 1);

  const [organizer, ...contenders] = sessions;
  const linked = await app.request(roomPath, { token: legacy.token, session: organizer });
  assert.deepEqual(linked.data.viewer, { role: 'organizer' });
  assert.deepEqual((await app.request(roomPath, { session: organizer })).data.viewer, { role: 'organizer' });
  assert.equal(userChecks, 2);
  const replay = await app.request(roomPath, { token: legacy.token, session: contenders[0] });
  assert.equal(replay.status, 403);
  assert.equal(replay.data.code, 'INVITE_CLAIMED');
  assert.deepEqual((await app.request(roomPath, { session: contenders[0] })).data.viewer, { role: 'spectator' });
  const badInvite = await app.request(roomPath, { session: organizer, token: 'incorrect' });
  assert.equal(badInvite.status, 401);
  assert.equal(badInvite.data.code, 'INVITE_INVALID');

  const attempts = await Promise.all(contenders.map((session) => app.request(roomPath, { token: firstInvite, session })));
  assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 403]);
  const captain = contenders[attempts.findIndex(({ status }) => status === 200)];
  const rival = contenders.find((session) => session !== captain);
  const conflict = await app.request(roomPath, { token: secondInvite, session: captain });
  assert.equal(conflict.status, 403);
  assert.equal(conflict.data.code, 'ROOM_ROLE_CONFLICT');
  assert.equal((await app.request(roomPath, { token: secondInvite, session: rival })).status, 200);
  assert.deepEqual((await app.request(roomPath, { session: captain })).data.viewer, { role: 'captain', captainId: firstCaptain });
  const rooms = (await app.request('/api/rooms', { session: captain })).data.rooms;
  assert.deepEqual(rooms, [{
    id: legacy.roomId, name: setup.data.room.name, status: 'setup', demo: true, role: 'captain', captainId: firstCaptain,
  }]);

  const player = { nick: 'Jogador BR', lane: 'mid', riotId: 'JogadorBR#BR1' };
  const saved = await app.request(roomPath + '/actions', {
    session: organizer, body: { type: 'upsertPlayer', player },
  });
  assert.equal(saved.status, 200);
  const linkedPlayer = saved.data.room.players.at(-1);
  const detailsPath = `${roomPath}/players/${linkedPlayer.id}/opgg?view=overview`;
  assert.equal((await app.request(detailsPath)).status, 401);
  assert.deepEqual((await app.request(detailsPath, { session: captain })).data, { riotId: player.riotId, view: 'overview' });

  const { data: created } = await app.request('/api/rooms', { session: organizer, body: {} });
  const newPath = '/api/rooms/' + created.roomId;
  assert.equal((await app.request(newPath, { session: captain, token: created.token })).status, 403);
  assert.deepEqual((await app.request(newPath, { session: organizer })).data.viewer, { role: 'organizer' });

  await app.close();
  app = await listen({ dataDirectory: directory, auth });
  assert.deepEqual((await app.request(roomPath, { session: captain })).data.viewer, { role: 'captain', captainId: firstCaptain });
  assert.deepEqual((await app.request(newPath, { session: organizer })).data.viewer, { role: 'organizer' });
});
