import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { synchronizeAuction } from './auction.mjs';
import { createAppServer } from './index.mjs';
import { createRiotLookup } from './riot.mjs';

const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2ioAAAAASUVORK5CYII=';

async function startServer(dataDirectory, lookupRiot, clock) {
  const server = createAppServer({ dataDirectory, lookupRiot, clock });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  return {
    baseUrl,
    close: () => new Promise((done) => server.close(done)),
  };
}

async function request(baseUrl, path, { token, body, headers } = {}) {
  const options = { headers: new Headers(headers) };
  if (token) options.headers.set('Authorization', `Bearer ${token}`);
  if (body !== undefined) {
    options.method = 'POST';
    options.headers.set('Content-Type', 'application/json');
    options.body = JSON.stringify(body);
  }
  const response = await fetch(baseUrl + path, options);
  return {
    status: response.status,
    headers: response.headers,
    data: response.status === 304 ? null : await response.json(),
  };
}

function fakeClock() {
  let time = 1_800_000_000_000;
  const timers = new Set();
  return {
    now: () => time,
    setTimeout(callback, delay) {
      const timer = { callback, due: time + delay };
      timers.add(timer);
      return timer;
    },
    clearTimeout(timer) {
      timers.delete(timer);
    },
    jumpTo(target) {
      time = target;
    },
    advanceTo(target) {
      while (true) {
        const next = [...timers].sort((a, b) => a.due - b.due)[0];
        if (!next || next.due > target) break;
        time = Math.max(time, next.due);
        timers.delete(next);
        next.callback();
      }
      time = target;
    },
  };
}


test('organizers can create teams during setup and edit their identity throughout the draft', async (testContext) => {
  const directory = await mkdtemp(join(tmpdir(), 'resenha-team-'));
  const clock = fakeClock();
  const lookupRiot = async () => null;
  let app = await startServer(directory, lookupRiot, clock);
  testContext.after(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });
  const { data: setup } = await request(app.baseUrl, '/api/password-rooms', {
    body: { name: 'Times', password: 'senha-z9', player: { nick: 'Dono', riotId: 'Dono#BR1', lane: 'top' } },
  });
  const roomPath = `/api/rooms/${setup.roomId}`;
  const roomRequest = (token = setup.token) => request(app.baseUrl, roomPath, { token });
  const action = (body, token = setup.token) => request(app.baseUrl, `${roomPath}/actions`, { token, body });
  const joinRoom = (nick) => request(app.baseUrl, `${roomPath}/join`, {
    body: { password: 'senha-z9', player: { nick, lane: 'mid' } },
  });
  const { data: member } = await joinRoom('Jogador');
  const { data: first } = await roomRequest();
  const [founder, captain] = first.room.players;
  const team = { captainId: captain.id, name: '  Time azul  ' };
  const catalog = JSON.parse(await readFile(new URL('./team-logos.json', import.meta.url), 'utf8'));
  const officialLogo = Object.values(catalog).flatMap(({ teams }) => teams)[0].id;

  assert.equal((await action({ type: 'upsertTeam', team }, member.token)).status, 403);
  assert.equal((await action({ type: 'upsertTeam', team: { ...team, captainId: 'inexistente' } })).status, 404);
  for (const invalid of [
    { name: '   ' },
    { name: 'x'.repeat(49) },
    { logoId: 'escudo-inexistente' },
    { logoId: officialLogo, logo: `data:image/png;base64,${PIXEL}` },
    { logo: 'https://example.invalid/logo.png' },
    { logo: `/api/rooms/${setup.roomId}-foreign/photos/logo.png` },
    { logo: 'data:image/svg+xml;base64,PHN2Zz4=' },
  ]) {
    assert.equal((await action({ type: 'upsertTeam', team: { ...team, ...invalid } })).status, 400);
  }
  assert.deepEqual((await roomRequest()).data.room.teams, []);

  const official = await action({ type: 'upsertTeam', team: { ...team, logoId: officialLogo } });
  assert.equal(official.status, 200);
  assert.deepEqual(official.data.room.teams[0], {
    captainId: captain.id, balance: 50, players: [], name: 'Time azul', logoId: officialLogo,
  });
  assert.deepEqual((await roomRequest(member.token)).data.viewer, {
    role: 'captain', captainId: captain.id, playerId: captain.id,
  });
  assert.equal((await action({ type: 'upsertTeam', team }, member.token)).status, 403);
  assert.equal((await joinRoom('Terceiro')).status, 201);
  const implied = await action({ type: 'upsertPlayer', player: { ...founder, captain: true } });
  assert.deepEqual(implied.data.room.teams[0], { captainId: founder.id, balance: 50, players: [] });
  assert.deepEqual(implied.data.room.teams[1], official.data.room.teams[0]);

  const renamed = await action({ type: 'upsertTeam', team: { ...team, name: 'Time renomeado' } });
  assert.equal(renamed.data.room.teams[1].logoId, officialLogo);
  const roomFile = join(directory, setup.roomId + '.json');
  const previous = JSON.parse(await readFile(roomFile, 'utf8'));
  previous.room.teams[1].logoId = 'qa-outdated-logo';
  await writeFile(roomFile, JSON.stringify(previous));
  const oldLogo = await action({ type: 'upsertTeam', team: { ...team, name: 'Time de escudo antigo' } });
  assert.equal(oldLogo.status, 200);
  assert.equal(oldLogo.data.room.teams[1].logoId, 'qa-outdated-logo');
  const cleared = await action({ type: 'upsertTeam', team: { ...team, logo: '', logoId: '' } });
  assert.equal(cleared.data.room.teams[1].logoId, undefined);
  const uploaded = await action({ type: 'upsertTeam', team: { ...team, logo: `data:image/png;base64,${PIXEL}` } });
  const logo = uploaded.data.room.teams[1].logo;
  assert.match(logo, new RegExp(`^${roomPath}/photos/[a-f0-9]{64}\\.png$`));
  assert.equal(uploaded.data.room.teams[1].logoId, undefined);
  const savedFromPath = await action({ type: 'upsertTeam', team: { ...team, name: 'Time final', logo } });
  assert.equal(savedFromPath.status, 200);
  const media = await fetch(app.baseUrl + logo);
  assert.equal(media.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await media.arrayBuffer()), Buffer.from(PIXEL, 'base64'));

  await app.close();
  const oldSetup = JSON.parse(await readFile(roomFile, 'utf8'));
  for (const team of oldSetup.room.teams) team.balance = 25;
  await writeFile(roomFile, JSON.stringify(oldSetup));
  app = await startServer(directory, lookupRiot, clock);
  const updatedSetup = (await roomRequest()).data;
  const persisted = updatedSetup.room.teams[1];
  assert.equal(updatedSetup.revision, oldSetup.revision + 1);
  assert.deepEqual(updatedSetup.room.teams.map(({ balance }) => balance), [50, 50]);
  assert.deepEqual(persisted, { captainId: captain.id, balance: 50, players: [], name: 'Time final', logo });
  const started = await action({ type: 'start' });
  assert.equal(started.status, 200);
  assert.deepEqual(started.data.room.teams[1], persisted);

  const opening = started.data.room;
  assert.equal(opening.phase, 'nominate');
  const [prospect] = opening.players.filter((player) => !player.captain);
  const memberNominates = opening.nominatorId === captain.id;
  const nomination = await action({ type: 'nominate', captainId: opening.nominatorId, playerId: prospect.id, amount: 3 },
    memberNominates ? member.token : setup.token);
  assert.equal(nomination.status, 200);
  if (memberNominates) {
    assert.equal((await action({ type: 'bid', captainId: founder.id, playerId: prospect.id, amount: 5 })).status, 200);
  }
  const winner = await action({ type: 'bid', captainId: captain.id, playerId: prospect.id, amount: 7 }, member.token);
  assert.equal(winner.status, 200);
  const beforeLiveEdit = winner.data.room;
  assert.deepEqual(beforeLiveEdit.bid, { captainId: captain.id, amount: 7 });
  const newTeam = { captainId: beforeLiveEdit.currentId, name: 'Time novo' };
  const liveTeam = { ...team, name: 'Time ao vivo', logoId: officialLogo, balance: 0, players: [] };
  assert.equal((await action({ type: 'upsertTeam', team: liveTeam }, member.token)).status, 403);
  assert.equal((await action({ type: 'upsertTeam', team: newTeam })).status, 409);
  const liveEdit = await action({ type: 'upsertTeam', team: liveTeam });
  assert.equal(liveEdit.status, 200);
  assert.deepEqual(liveEdit.data.room, {
    ...beforeLiveEdit,
    teams: [beforeLiveEdit.teams[0], { captainId: captain.id, balance: 50, players: [], name: 'Time ao vivo', logoId: officialLogo }],
  });

  clock.advanceTo(beforeLiveEdit.deadlineAt);
  const completed = (await roomRequest()).data.room;
  assert.equal(completed.status, 'complete');
  const award = { playerId: beforeLiveEdit.currentId, price: 7 };
  assert.deepEqual(completed.history, [{ playerId: award.playerId, captainId: captain.id, amount: award.price, nominatedBy: opening.nominatorId }]);
  const finishedTeam = { ...team, name: 'Time campeão', logo, balance: 0, players: [] };
  assert.equal((await action({ type: 'upsertTeam', team: finishedTeam }, member.token)).status, 403);
  assert.equal((await action({ type: 'upsertTeam', team: newTeam })).status, 409);
  const finishedEdit = await action({ type: 'upsertTeam', team: finishedTeam });
  assert.equal(finishedEdit.status, 200);
  assert.deepEqual(finishedEdit.data.room, {
    ...completed,
    teams: [completed.teams[0], { captainId: captain.id, balance: 43, players: [award], name: 'Time campeão', logo }],
  });
});

test('runs a nomination auction over HTTP, with captain permissions, races and no viewers', async (testContext) => {
  const directory = await mkdtemp(join(tmpdir(), 'resenha-draft-'));
  const clock = fakeClock();
  let app = await startServer(directory, createRiotLookup(), clock);
  testContext.after(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  const { status, data } = await request(app.baseUrl, '/api/rooms', { body: { demo: true } });
  assert.equal(status, 201);
  const roomPath = `/api/rooms/${data.roomId}`;
  const roomFile = join(directory, data.roomId + '.json');
  const roomRequest = (options) => request(app.baseUrl, roomPath, options);
  const action = (body, token = data.token) => request(app.baseUrl, `${roomPath}/actions`, { token, body });

  const setup = await roomRequest({ token: data.token });
  const { room, invites } = setup.data;
  const tokenOf = (captainId) => invites.captains[captainId];
  assert.equal(room.players.length, 10);
  assert.equal(room.pace, 'normal');
  assert.equal(room.upcomingCount, 0);
  assert.equal((await roomRequest()).data.invites, undefined);
  const [firstCaptain] = room.teams.map(({ captainId }) => captainId);
  assert.equal((await action({ type: 'start' }, tokenOf(firstCaptain))).status, 403);
  assert.equal((await action({ type: 'setPace', pace: 'fast' }, tokenOf(firstCaptain))).status, 403);
  assert.equal((await action({ type: 'setPace', pace: 'calm' })).data.room.pace, 'calm');
  assert.equal((await action({ type: 'setPace', pace: 'normal' })).status, 200);

  const { data: opening } = await action({ type: 'start' });
  const nominator = opening.room.nominatorId;
  const rival = opening.room.teams.map(({ captainId }) => captainId).find((id) => id !== nominator);
  assert.equal(opening.room.status, 'live');
  assert.equal(opening.room.phase, 'nominate');
  assert.equal(opening.room.deadlineAt, clock.now() + 30_000);
  assert.equal(opening.room.upcomingCount, 8);
  assert.equal((await action({ type: 'setPace', pace: 'fast' })).status, 409);
  const pool = opening.room.players.filter((player) => !player.captain);
  const nominateBody = { type: 'nominate', captainId: nominator, playerId: pool[0].id, amount: 2 };
  assert.equal((await action(nominateBody, tokenOf(rival))).status, 403);
  assert.equal((await action({ ...nominateBody, captainId: rival }, tokenOf(rival))).status, 409);
  assert.equal((await request(app.baseUrl, `${roomPath}/actions`, { body: nominateBody })).status, 403);

  const { data: lot } = await action(nominateBody, tokenOf(nominator));
  assert.equal(lot.room.phase, 'bidding');
  assert.equal(lot.room.currentId, pool[0].id);
  assert.deepEqual(lot.room.bid, { captainId: nominator, amount: 2 });
  assert.equal(lot.room.deadlineAt, clock.now() + 20_000);
  assert.equal(lot.room.upcomingCount, 7);

  clock.advanceTo(lot.room.deadlineAt - 3000);
  const raise = { type: 'bid', captainId: rival, playerId: pool[0].id, amount: 5 };
  const races = await Promise.all([action(raise, tokenOf(rival)), action(raise, tokenOf(rival))]);
  assert.deepEqual(races.map((response) => response.status).sort(), [200, 409]);
  const raised = races.find((response) => response.status === 200).data.room;
  assert.equal(raised.deadlineAt, clock.now() + 10_000);
  assert.equal((await action({ ...raise, captainId: nominator, amount: 4 }, tokenOf(nominator))).status, 409);

  clock.jumpTo(raised.deadlineAt);
  const late = await action({ ...raise, captainId: nominator, amount: 9 }, tokenOf(nominator));
  assert.equal(late.status, 409);
  clock.advanceTo(clock.now());
  const { room: awarded } = JSON.parse(await readFile(roomFile, 'utf8'));
  assert.deepEqual(awarded.history, [{ playerId: pool[0].id, captainId: rival, amount: 5, nominatedBy: nominator }]);
  assert.equal(awarded.teams.find(({ captainId }) => captainId === rival).balance, 45);
  assert.equal(awarded.phase, 'nominate');
  assert.equal(awarded.nominatorId, rival);
  assert.equal(awarded.deadlineAt, clock.now() + 30_000);

  // Pausing freezes the clock, even across a restart, and resuming restores the remaining time.
  clock.advanceTo(awarded.deadlineAt - 12_000);
  assert.equal((await action({ type: 'pauseAuction' }, tokenOf(rival))).status, 403);
  const paused = (await action({ type: 'pauseAuction' })).data.room;
  assert.equal(paused.paused, true);
  assert.equal(paused.deadlineAt, null);
  await app.close();
  clock.advanceTo(clock.now() + 600_000);
  app = await startServer(directory, createRiotLookup(), clock);
  assert.equal((await roomRequest()).data.room.phase, 'nominate');
  const resumed = (await action({ type: 'resumeAuction' })).data.room;
  assert.equal(resumed.deadlineAt, clock.now() + 12_000);
  const extended = (await action({ type: 'extendClock' })).data.room;
  assert.equal(extended.deadlineAt, clock.now() + 27_000);

  // With nobody acting, idle nominations still sell every player at 1 coin and the draft ends.
  clock.advanceTo(clock.now() + 20 * 60_000);
  const finished = (await roomRequest()).data.room;
  assert.equal(finished.status, 'complete');
  assert.equal(finished.deadlineAt, null);
  assert.equal(finished.upcomingCount, 0);
  assert.equal(finished.history.length, 8);
  assert.deepEqual(finished.teams.map((team) => team.players.length), [4, 4]);
  assert.ok(finished.history.slice(1).every((entry) => entry.captainId && entry.amount === 1));
  assert.ok(finished.history.every((entry) => entry.assignment !== 'random'));
});

test('continues a room that was live under the old turn rules after a restart', async (testContext) => {
  const directory = await mkdtemp(join(tmpdir(), 'resenha-draft-'));
  const clock = fakeClock();
  let app = await startServer(directory, createRiotLookup(), clock);
  testContext.after(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  const { data } = await request(app.baseUrl, '/api/rooms', { body: { demo: true } });
  const roomPath = `/api/rooms/${data.roomId}`;
  const roomFile = join(directory, data.roomId + '.json');
  await app.close();
  const record = JSON.parse(await readFile(roomFile, 'utf8'));
  const [first, second] = record.room.teams.map(({ captainId }) => captainId);
  const pool = record.room.players.filter((player) => !player.captain).map(({ id }) => id);
  delete record.room.format;
  Object.assign(record.room, {
    status: 'live', currentId: pool[0], queue: pool.slice(1), bid: { captainId: first, amount: 8 },
    deadlineAt: clock.now() - 5000, turnCaptainId: second, turnVersion: 4, turnDirection: -1,
  });
  record.turn = { index: 1, passed: [] };
  record.requeuedPlayerIds = [];
  await writeFile(roomFile, JSON.stringify(record));

  app = await startServer(directory, createRiotLookup(), clock);
  const stored = JSON.parse(await readFile(roomFile, 'utf8'));
  assert.equal(stored.turn, undefined);
  assert.equal(stored.requeuedPlayerIds, undefined);
  assert.equal(stored.room.format, 'nomination');
  assert.equal(stored.room.phase, 'bidding');
  assert.equal(stored.room.turnCaptainId, undefined);
  assert.equal(stored.room.deadlineAt, clock.now() + 20_000);
  assert.deepEqual(stored.room.queue, []);

  clock.advanceTo(stored.room.deadlineAt);
  const room = (await request(app.baseUrl, roomPath)).data.room;
  assert.deepEqual(room.history, [{ playerId: pool[0], captainId: first, amount: 8, nominatedBy: first }]);
  assert.equal(room.phase, 'nominate');
  assert.equal(room.upcomingCount, pool.length - 1);
});

test('imports a BR profile icon without a Riot key and stores uploaded photos separately', async (testContext) => {
  const directory = await mkdtemp(join(tmpdir(), 'resenha-draft-'));
  const app = await startServer(directory, createRiotLookup({
    lookupOpgg: async (riotId) => {
      assert.equal(riotId, 'amigo#br1');
      return { riotId: 'Amigo#BR1', profileIconId: 42, level: 81 };
    },
    fetcher: async (url, options) => {
      assert.equal(url, 'https://ddragon.leagueoflegends.com/realms/br.json');
      assert.equal(options.headers, undefined);
      return Response.json({ n: { profileicon: '16.23.1' } });
    },
  }));
  testContext.after(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  const { data } = await request(app.baseUrl, '/api/rooms', { body: { name: 'Resenha' } });
  const { roomId, token } = data;
  const findRiot = '/api/riot/profile?' + new URLSearchParams({ room: roomId, riotId: 'amigo #br1' });
  assert.equal((await request(app.baseUrl, findRiot)).status, 403);
  const imported = await request(app.baseUrl, findRiot, { token });
  assert.equal(imported.status, 200);
  assert.deepEqual(imported.data, {
    riotId: 'Amigo#BR1',
    photo: 'https://ddragon.leagueoflegends.com/cdn/16.23.1/img/profileicon/42.png',
    level: 81,
  });

  const player = {
    nick: 'Amigo', riotId: 'Amigo#BR1', lane: 'fill', photo: `data:image/png;base64,${PIXEL}`,
  };
  const action = (body) => request(app.baseUrl, `/api/rooms/${roomId}/actions`, { token, body });
  const saved = await action({ type: 'upsertPlayer', player });
  assert.equal(saved.status, 200);
  const [registered] = saved.data.room.players;
  assert.equal(registered.fill, true);
  assert.equal((await action({ type: 'upsertPlayer', player })).status, 409);
  assert.equal((await action({ type: 'upsertPlayer', player: { ...registered, captain: true } })).status, 200);

  const media = await fetch(app.baseUrl + registered.photo);
  assert.equal(media.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await media.arrayBuffer()), Buffer.from(PIXEL, 'base64'));
});

test('resolves a Riot ID through Americas, BR1 and Data Dragon', async () => {
  const calls = [];
  const lookupRiot = createRiotLookup({
    apiKey: 'test',
    fetcher: async (url, options) => {
      calls.push([url, options.headers?.['X-Riot-Token']]);
      if (url.includes('account/v1')) return Response.json({ puuid: 'player-puuid', gameName: 'Amigo do Mid', tagLine: 'BR1' });
      if (url.includes('summoner/v4')) return Response.json({ profileIconId: 42, summonerLevel: 81 });
      return Response.json({ n: { profileicon: '16.23.1' } });
    },
  });

  const profile = await lookupRiot('amigo do mid#br1');
  assert.deepEqual(calls, [
    ['https://americas.api.riotgames.com/riot/account/v1/accounts/by-riot-id/amigo%20do%20mid/br1', 'test'],
    ['https://br1.api.riotgames.com/lol/summoner/v4/summoners/by-puuid/player-puuid', 'test'],
    ['https://ddragon.leagueoflegends.com/realms/br.json', undefined],
  ]);
  assert.deepEqual(profile, {
    riotId: 'Amigo do Mid#BR1', photo: 'https://ddragon.leagueoflegends.com/cdn/16.23.1/img/profileicon/42.png', level: 81,
  });
  assert.equal(await lookupRiot('Amigo do Mid#BR1'), profile);
  assert.equal(calls.length, 3);
});
