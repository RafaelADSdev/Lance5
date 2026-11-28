import assert from 'node:assert/strict';
import test from 'node:test';
import { createRiotMatchEnricher } from './riot-match.mjs';

const API = 'https://americas.api.riotgames.com';
const MATCH = '/lol/match/v5/matches';
const ID = 'BR1_1234567890';
const OTHER_ID = 'BR1_1234567891';
const RIVAL_ID = 'Adversário#BR1';
const RIOT_ID = 'Jogador Teste#BR1';
const CREATED = '2026-11-28T13:02:04+09:00';
const START = Date.parse(CREATED);
const END = 1_687;
const TARGET_PUUID = 'registered-puuid';
const RIVAL_PUUID = 'adversary-puuid';
const ASSET = { id: 1056, name: 'Anel de Doran', image: 'example.png' };

const player = {
  riotId: RIOT_ID,
  championId: 103,
  champion: 'Ahri',
  damage: 15400,
  runeAssets: [{ id: 8112, name: 'Eletrocutar' }],
};
const rival = { riotId: RIVAL_ID, championId: 38, champion: 'Kassadin' };

function baseDetail(id = ID) {
  return { match: { id, createdAt: CREATED, durationSeconds: END, player, teams: [{ players: [player] }, { players: [rival] }] } };
}

function riotDetail(id = ID) {
  return {
    metadata: { matchId: id, participants: [TARGET_PUUID, RIVAL_PUUID] },
    info: {
      platformId: 'BR1',
      gameCreation: START - 300,
      gameStartTimestamp: START + 500,
      gameDuration: END + 1,
      mapId: 11,
      participants: [{
        puuid: TARGET_PUUID,
        participantId: 3,
        riotIdGameName: 'Jogador Teste',
        riotIdTagline: 'BR1',
        championId: 103,
        championName: 'Ahri',
        teamId: 100,
        teamPosition: 'MIDDLE',
        spell1Casts: 80,
        spell2Casts: 52,
        spell3Casts: 0,
        spell4Casts: 15,
        summoner1Casts: 4,
        summoner2Casts: 3,
        visionScore: 18,
        wardsPlaced: 10,
        wardsKilled: 2,
        visionWardsBoughtInGame: 3,
        detectorWardsPlaced: 2,
        onMyWayPings: 7,
        enemyMissingPings: 0,
        unrecognizedPings: 999,
        perks: {
          styles: [
            { description: 'primaryStyle', style: 8100, selections: [8112, 8139, 8137, 8106].map((perk) => ({ perk })) },
            { description: 'subStyle', style: 8200, selections: [{ perk: 8210 }, { perk: 8237 }] },
          ],
          statPerks: { offense: 5008, flex: 5008, defense: 5011 },
        },
      }, {
        puuid: RIVAL_PUUID,
        participantId: 8,
        riotIdGameName: 'Adversário',
        riotIdTagline: 'BR1',
        championId: 38,
        championName: 'Kassadin',
        teamId: 200,
        teamPosition: 'MIDDLE',
        spell4Casts: 88,
      }],
    },
  };
}

function riotTimeline(id = ID) {
  return {
    metadata: { matchId: id, participants: [TARGET_PUUID, RIVAL_PUUID] },
    info: {
      frameInterval: 60_000,
      frames: [
        { events: [
          { type: 'ITEM_PURCHASED', itemId: 1056, participantId: 3, timestamp: 25_000 },
          { type: 'ITEM_PURCHASED', itemId: 9999, participantId: 8, timestamp: 30_000 },
          { type: 'SKILL_LEVEL_UP', skillSlot: 1, levelUpType: 'NORMAL', participantId: 3, timestamp: 35_000 },
          { type: 'SKILL_LEVEL_UP', skillSlot: 3, levelUpType: 'EVOLVE', participantId: 3, timestamp: 40_000 },
        ] },
        { events: [
          { type: 'ITEM_SOLD', itemId: 1056, participantId: 3, timestamp: 200_000 },
          { type: 'ITEM_UNDO', beforeId: 0, afterId: 1056, participantId: 3, timestamp: 201_000 },
          { type: 'ITEM_DESTROYED', itemId: 2003, participantId: 3, timestamp: 205_000 },
          { type: 'SKILL_LEVEL_UP', skillSlot: 4, levelUpType: 'NORMAL', participantId: 3, timestamp: 400_000 },
        ] },
        { timestamp: 900_220, participantFrames: {
          3: { participantId: 3, minionsKilled: 102, jungleMinionsKilled: 4, totalGold: 5200, xp: 6672, level: 10 },
          8: { participantId: 8, minionsKilled: 94, jungleMinionsKilled: 0, totalGold: 4700, xp: 6320, level: 9 },
        } },
      ],
    },
  };
}

function setup(handler, options = {}) {
  const requests = [];
  const enrich = createRiotMatchEnricher({
    apiKey: 'test-only',
    getAssets: () => ({ items: new Map([[ASSET.id, ASSET]]), runes: new Map([[8139, { id: 8139, name: 'Gosto de Sangue' }]]) }),
    fetcher: async (address, init) => {
      const url = new URL(address);
      assert.equal(url.origin, API);
      assert.equal(init.headers['X-Riot-Token'], 'test-only');
      assert.equal(init.redirect, 'error');
      assert.ok(init.signal instanceof AbortSignal);
      requests.push({ url, signal: init.signal });
      const response = handler(url);
      return response instanceof Response ? response : Response.json(response);
    },
    ...options,
  });
  return { enrich, requests };
}

test('normalizes a verified BR match using one timeout and only actual timeline and counter fields', async () => {
  const { enrich, requests } = setup((url) => (
    url.pathname.endsWith('/timeline') ? riotTimeline() : riotDetail()
  ));
  const data = baseDetail();
  const [result, repeated] = await Promise.all([enrich(RIOT_ID, data), enrich(RIOT_ID, data)]);
  assert.deepEqual(repeated, result);
  assert.deepEqual(requests.map(({ url }) => url.pathname), [MATCH + '/' + ID, MATCH + '/' + ID + '/timeline']);
  assert.equal(requests[0].signal, requests[1].signal);
  const { match } = result;
  assert.equal(match.riotMatchId, ID);
  assert.equal(match.player.damage, 15400);
  assert.deepEqual(match.player.perks, {
    primary: { styleId: 8100, idList: [8112, 8139, 8137, 8106] },
    secondary: { styleId: 8200, idList: [8210, 8237] },
    shards: [5008, 5008, 5011],
  });
  assert.deepEqual(match.player.runeAssets.map(({ id }) => id), [8112, 8139]);
  assert.deepEqual(match.player.spellCasts, { Q: 80, W: 52, E: 0, R: 15 });
  assert.deepEqual(match.player.summonerSpellCasts, [4, 3]);
  assert.deepEqual(match.player.pings, { onMyWayPings: 7, enemyMissingPings: 0 });
  assert.deepEqual(match.player.vision, { visionScore: 18, wardsPlaced: 10, wardsKilled: 2, controlWardsBought: 3, controlWardsPlaced: 2 });
  assert.deepEqual(match.teams[0].players[0], match.player);
  assert.deepEqual(match.teams[1].players[0].spellCasts, { R: 88 });
  assert.deepEqual(match.teams[1].players[0].itemEvents, [
    { timeMs: 30_000, type: 'buy', itemId: 9999, item: undefined },
  ]);
  assert.deepEqual(match.timeline.itemEvents, [
    { timeMs: 25_000, type: 'buy', itemId: 1056, item: ASSET },
    { timeMs: 200_000, type: 'sell', itemId: 1056, item: ASSET },
    { timeMs: 201_000, type: 'undo', beforeId: 0, afterId: 1056 },
    { timeMs: 205_000, type: 'destroy', itemId: 2003, item: undefined },
  ]);
  assert.deepEqual(match.timeline.skillEvents, [{ timeMs: 35_000, slot: 'Q' }, { timeMs: 400_000, slot: 'R' }]);
  assert.deepEqual(match.timeline.laneAt15, {
    timeMs: 900_220,
    player: { riotId: RIOT_ID, champion: 'Ahri', cs: 106, gold: 5200, xp: 6672, level: 10 },
    opponent: { riotId: RIVAL_ID, champion: 'Kassadin', cs: 94, gold: 4700, xp: 6320, level: 9 },
  });
  assert.doesNotMatch(JSON.stringify(result), /registered-puuid|adversary-puuid|unrecognizedPings/);
  assert.equal(data.match.timeline, undefined);
  const freshBase = { match: { ...data.match, player: { ...player, opScore: 10 } } };
  assert.equal((await enrich(RIOT_ID, freshBase)).match.player.opScore, 10);
  assert.equal(requests.length, 2);
});

test('correlates an opaque OP.GG ID with one official candidate, and skips ambiguous or unrelated matches', async () => {
  const opaque = baseDetail('opaque_OPGG_id=');
  const account = { gameName: 'Jogador Teste', tagLine: 'BR1', puuid: TARGET_PUUID };
  function scenario(change) {
    return setup((url) => {
      if (url.pathname.includes('/by-riot-id/')) return account;
      if (url.pathname.endsWith('/ids')) return [ID, OTHER_ID, 'NA1_999'];
      if (url.pathname.endsWith('/timeline')) return riotTimeline();
      const isOther = url.pathname.endsWith(OTHER_ID);
      const raw = riotDetail(isOther ? OTHER_ID : ID);
      if (isOther) change(raw);
      return raw;
    });
  }
  const unique = scenario((raw) => { raw.info.participants[0].championId = 99; });
  assert.equal((await unique.enrich(RIOT_ID, opaque)).match.riotMatchId, ID);
  assert.equal(unique.requests[0].url.pathname, '/riot/account/v1/accounts/by-riot-id/Jogador%20Teste/BR1');
  const ids = unique.requests[1].url;
  assert.equal(ids.pathname, MATCH + '/by-puuid/' + TARGET_PUUID + '/ids');
  assert.deepEqual([...ids.searchParams], [['startTime', String(START / 1_000 - 300)], ['endTime', String(START / 1_000 + 300)], ['count', '5']]);
  assert.ok(unique.requests.every(({ url }) => !url.pathname.includes('NA1')));

  const ambiguous = scenario(() => {});
  assert.strictEqual(await ambiguous.enrich(RIOT_ID, opaque), opaque);
  assert.ok(ambiguous.requests.every(({ url }) => !url.pathname.endsWith('/timeline')));

  const wrongAccount = setup((url) => {
    if (url.pathname.includes('/by-riot-id/')) return { ...account, puuid: 'different-account' };
    if (url.pathname.endsWith('/ids')) return [ID];
    return riotDetail();
  });
  assert.strictEqual(await wrongAccount.enrich(RIOT_ID, opaque), opaque);
});

test('keeps the OP.GG result without a key or proof and retains verified stats when timeline is unavailable', async () => {
  const data = baseDetail();
  const disabled = setup(() => { throw new Error('unexpected request'); }, { apiKey: '' });
  assert.strictEqual(await disabled.enrich(RIOT_ID, data), data);
  assert.deepEqual(disabled.requests, []);

  const mismatch = setup(() => {
    const raw = riotDetail();
    raw.info.gameDuration += 20;
    return raw;
  });
  assert.strictEqual(await mismatch.enrich(RIOT_ID, data), data);
  assert.equal(mismatch.requests.length, 1);

  const unavailable = setup((url) => url.pathname.endsWith('/timeline') ? new Response(null, { status: 503 }) : riotDetail());
  const { match } = await unavailable.enrich(RIOT_ID, data);
  assert.equal(match.player.vision.visionScore, 18);
  assert.equal(match.timeline, undefined);

  const noRival = setup((url) => {
    if (url.pathname.endsWith('/timeline')) return riotTimeline();
    const raw = riotDetail();
    raw.info.participants.push({ ...raw.info.participants[1], participantId: 9, puuid: 'extra-puuid' });
    return raw;
  });
  const ambiguousLane = (await noRival.enrich(RIOT_ID, data)).match.timeline;
  assert.equal(ambiguousLane.itemEvents.length, 4);
  assert.equal(ambiguousLane.laneAt15, undefined);
});
