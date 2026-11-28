import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createAppServer } from './index.mjs';
import { lookupOpggProfile, lookupOpggStats, refreshOpggProfile } from './opgg.mjs';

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
    async refreshOpggProfile(riotId) {
      calls.push({ riotId, refresh: true });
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

  async function request(path, { token, body, method = body ? 'POST' : 'GET' } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch(baseUrl + path, {
      headers,
      method,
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
  const refreshPath = playerPath + '/refresh';
  assert.equal((await request(refreshPath, { token })).status, 404);
  assert.equal((await request(refreshPath, { method: 'POST' })).status, 403);
  assert.equal((await request(refreshPath, { token: 'invalid', method: 'POST' })).status, 401);
  assert.equal((await request(refreshPath + '?view=matches', { token, method: 'POST' })).status, 400);
  assert.equal((await request(noRiotIdPath + '/refresh', { token, method: 'POST' })).status, 409);
  assert.deepEqual(await request(refreshPath, { token, method: 'POST' }), { status: 200, data: {} });
  assert.deepEqual(calls, [
    { riotId },
    { riotId, view: 'overview' },
    { riotId, view: 'champions' },
    { riotId, view: 'matches' },
    { riotId, ...detail },
    { riotId, refresh: true },
  ]);
  assert.deepEqual(riotCalls, [{ riotId, data: detail }]);
});

test('refreshes a registered Riot ID without reusing stale profile entries', { timeout: 5_000 }, async (context) => {
  const calls = [];
  let level = 1;
  const previousChampionRequestStarted = Promise.withResolvers();
  const previousChampionResponse = Promise.withResolvers();
  const newResponse = (id, result) => Response.json({ jsonrpc: '2.0', id, result });
  const snow = { game_name: 'Neve QA', tagline: 'BR1' };
  const summoner = (player, rank) => ({
    ...player,
    level: rank,
    league_stats: [{ game_type: 'SOLORANKED', tier_info: { tier: 'GOLD', division: 1, lp: 77 } }],
    current_season_high_tiers: { rank_entries: [{ game_type: 'SOLORANKED', high_rank_info: { tier: 'GOLD', division: 1, lp: 98 } }] },
    previous_season_tiers: [{ season_id: 15, rank_entries: [{ game_type: 'SOLORANKED', rank_info: { tier: 'SILVER', division: 2, lp: 14 } }] }],
    lp_histories: [{ elo_point: 2400 }],
    ranked_most_champions: { my_champion_stats: [{ id: 1, play: 3, basic: { op_score: 50, op_score_rank: 2 } }] },
  });

  context.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input);
    if (url.hostname === 'ddragon.leagueoflegends.com') return Response.json({});
    assert.equal(url.hostname, 'mcp-api.op.gg');
    const { id, method, params } = JSON.parse(init.body);
    if (method === 'initialize') return newResponse(id, { protocolVersion: '2025-06-18' });
    if (method === 'notifications/initialized') return new Response(null, { status: 202 });
    assert.equal(method, 'tools/call');
    const { desired_output_fields: fields, game_name: gameName, tag_line: tagline } = params.arguments;
    assert.equal(fields.some((field) => /op_score|lp_histories/.test(field)), false);
    const view = fields.some((field) => field.includes('my_champion_stats')) ? 'champions'
      : fields.some((field) => field.includes('current_season_high_tiers')) ? 'overview' : 'profile';
    calls.push({ view, gameName });
    const reply = (rank) => newResponse(id, {
      structuredContent: { data: { summoner: summoner({ game_name: gameName, tagline }, rank) } },
    });
    if (view === 'champions' && level === 1) {
      previousChampionRequestStarted.resolve(reply(1));
      return previousChampionResponse.promise;
    }
    return reply(level);
  });

  const riotId = snow.game_name + '#' + snow.tagline;
  const otherId = 'Gelo QA#BR1';
  const overview = await lookupOpggStats(riotId, { view: 'overview' });
  const { ranked, seasons } = overview;
  assert.equal(Object.hasOwn(overview, 'lpHistory'), false);
  assert.equal(ranked[0].lp, 77);
  assert.equal(ranked[0].peak.lp, 98);
  assert.equal(seasons[0].entries[0].end.lp, 14);
  assert.equal((await lookupOpggProfile(riotId)).level, 1);
  await lookupOpggProfile(otherId);
  const previous = lookupOpggStats(riotId, { view: 'champions' });
  const previousReply = await previousChampionRequestStarted.promise;

  level = 2;
  await Promise.all([refreshOpggProfile(riotId), refreshOpggProfile('neve qa#br1')]);
  await assert.rejects(refreshOpggProfile(riotId), { status: 429 });
  previousChampionResponse.resolve(previousReply);
  assert.equal((await previous).level, 1);
  assert.equal((await lookupOpggStats(riotId, { view: 'overview' })).level, 2);
  const champions = await lookupOpggStats(riotId, { view: 'champions' });
  assert.equal(champions.level, 2);
  assert.equal(Object.hasOwn(champions.champions[0], 'opScore'), false);
  assert.equal(Object.hasOwn(champions.champions[0].metrics, 'opScoreRank'), false);
  assert.equal((await lookupOpggProfile(riotId)).level, 2);
  assert.equal((await lookupOpggProfile(otherId)).level, 1);
  assert.deepEqual(calls.filter(({ gameName }) => gameName === snow.game_name).map(({ view }) => view),
    ['overview', 'profile', 'champions', 'overview', 'champions', 'profile']);
});
