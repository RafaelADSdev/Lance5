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

function turnAction(room, type, extra = {}) {
  return {
    type,
    captainId: room.turnCaptainId,
    playerId: room.currentId,
    turnVersion: room.turnVersion,
    ...extra,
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

  const firstBid = await action(turnAction(started.data.room, 'bid', { amount: 3 }));
  assert.equal(firstBid.status, 200);
  const winner = await action(turnAction(firstBid.data.room, 'bid', { amount: 7 }), member.token);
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
  assert.deepEqual(completed.history, [{ playerId: award.playerId, captainId: captain.id, amount: award.price }]);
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

test('resets only for accepted bids, rejects stale turns, and advances with no viewers', async (testContext) => {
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
  const roomRequest = (options) => request(app.baseUrl, roomPath, options);
  const action = (body, token = data.token) => request(app.baseUrl, `${roomPath}/actions`, { token, body });

  const setup = await roomRequest({ token: data.token });
  const { room, invites } = setup.data;
  const [first, second] = room.teams.map(({ captainId }) => captainId);
  const captainTokens = [invites.captains[first], invites.captains[second]];
  assert.equal(room.demo, true);
  assert.equal(room.players.length, 10);
  assert.equal(room.upcomingCount, 0);
  assert.deepEqual(room.teams.map((team) => team.balance), [50, 50]);
  assert.equal((await roomRequest()).data.invites, undefined);
  assert.equal((await roomRequest({ token: captainTokens[0] })).data.viewer.captainId, first);
  assert.equal((await action({ type: 'start' }, captainTokens[0])).status, 403);
  assert.equal((await roomRequest({
    token: data.token, headers: { 'If-None-Match': setup.headers.get('etag') },
  })).headers.get('x-server-time'), String(clock.now()));

  const { data: opening } = await action({ type: 'start' });
  const roomFile = join(directory, data.roomId + '.json');
  const { room: storedOpening } = JSON.parse(await readFile(roomFile, 'utf8'));
  const order = [storedOpening.currentId, ...storedOpening.queue];
  assert.equal(opening.room.currentId, order[0]);
  assert.deepEqual(new Set(order), new Set(room.players.filter((player) => !player.captain).map(({ id }) => id)));
  assert.equal(order.length, new Set(order).size);
  assert.deepEqual(opening.room.queue, []);
  assert.equal(opening.room.upcomingCount, order.length - 1);
  for (const options of [
    {},
    { token: captainTokens[0] },
    { token: data.token, headers: { 'If-None-Match': `W/"${data.roomId}-${opening.revision}-organizer-"` } },
  ]) {
    const visible = await roomRequest(options);
    assert.equal(visible.status, 200);
    assert.deepEqual(visible.data.room.queue, []);
    assert.equal(visible.data.room.upcomingCount, order.length - 1);
  }
  assert.equal(opening.serverTime, clock.now());
  assert.equal(opening.room.deadlineAt, clock.now() + 10_000);
  assert.equal(opening.room.turnCaptainId, first);
  assert.equal((await action(turnAction(opening.room, 'bid', { captainId: second, amount: 1 }), captainTokens[0])).status, 403);
  assert.equal((await action(turnAction(opening.room, 'bid', { captainId: second, amount: 1 }))).status, 409);
  assert.equal((await action(turnAction(opening.room, 'bid', { amount: 48 }), captainTokens[0])).status, 409);
  assert.equal((await request(app.baseUrl, `${roomPath}/actions`, {
    body: turnAction(opening.room, 'passTurn'),
  })).status, 403);
  assert.equal((await roomRequest()).data.room.deadlineAt, opening.room.deadlineAt);

  clock.advanceTo(opening.room.deadlineAt - 1000);
  const firstBid = turnAction(opening.room, 'bid', { amount: 4 });
  const sameAmount = await Promise.all([
    action(firstBid, captainTokens[0]),
    action(firstBid, captainTokens[0]),
  ]);
  assert.deepEqual(sameAmount.map((response) => response.status).sort(), [200, 409]);
  const bidRoom = sameAmount.find((response) => response.status === 200).data.room;
  assert.deepEqual(bidRoom.queue, []);
  assert.equal(bidRoom.upcomingCount, order.length - 1);
  assert.deepEqual(bidRoom.bid, { captainId: first, amount: 4 });
  assert.equal(bidRoom.deadlineAt, clock.now() + 10_000);
  assert.equal(bidRoom.turnCaptainId, second);
  assert.equal((await action({ type: 'award', playerId: order[0] })).status, 409);
  assert.equal((await action({ type: 'pass', playerId: order[0] })).status, 409);
  assert.equal((await action(turnAction(bidRoom, 'passTurn'), captainTokens[0])).status, 403);

  clock.advanceTo(bidRoom.deadlineAt - 500);
  const { data: passed } = await action(turnAction(bidRoom, 'passTurn'), captainTokens[1]);
  assert.equal(passed.room.turnCaptainId, null);
  assert.equal(passed.room.deadlineAt, bidRoom.deadlineAt);

  clock.advanceTo(bidRoom.deadlineAt);
  const { room: awarded } = JSON.parse(await readFile(roomFile, 'utf8'));
  assert.equal(awarded.teams[0].balance, 46);
  assert.equal(awarded.currentId, order[1]);
  assert.equal(awarded.turnCaptainId, first);
  assert.equal(awarded.deadlineAt, clock.now() + 10_000);
  assert.deepEqual(awarded.history, [{ playerId: order[0], captainId: first, amount: 4 }]);
  const afterAward = (await roomRequest()).data.room;
  assert.deepEqual(afterAward.queue, []);
  assert.equal(afterAward.upcomingCount, order.length - 2);

  let passing = afterAward;
  for (const captainToken of captainTokens) {
    const pass = await action(turnAction(passing, 'passTurn'), captainToken);
    assert.equal(pass.status, 200);
    passing = pass.data.room;
    assert.equal(passing.deadlineAt, awarded.deadlineAt);
  }
  assert.equal(passing.turnCaptainId, null);
  assert.equal(passing.bid, null);
  assert.equal(passing.currentId, order[1]);
  assert.deepEqual(passing.history, awarded.history);

  clock.advanceTo(awarded.deadlineAt);
  const storedDeferral = JSON.parse(await readFile(roomFile, 'utf8'));
  assert.deepEqual(storedDeferral.requeuedPlayerIds, [order[1]]);
  assert.deepEqual(storedDeferral.room.queue, [...order.slice(3), order[1]]);
  const deferred = (await roomRequest()).data.room;
  assert.equal(deferred.currentId, order[2]);
  assert.equal(deferred.currentWasRequeued, false);
  assert.equal(deferred.deadlineAt, clock.now() + 10_000);
  assert.deepEqual(deferred.history, awarded.history);
  assert.deepEqual(deferred.teams, awarded.teams);
  assert.deepEqual(deferred.queue, []);
  assert.equal(deferred.upcomingCount, order.length - 2);
  assert.equal(Object.hasOwn(deferred, 'requeuedPlayerIds'), false);

  await app.close();
  app = await startServer(directory, createRiotLookup(), clock);
  assert.deepEqual((await roomRequest()).data.room, deferred);
  clock.advanceTo(awarded.deadlineAt + (order.length - 2) * 10_000);
  const secondPass = (await roomRequest()).data.room;
  assert.equal(secondPass.currentId, order[1]);
  assert.equal(secondPass.currentWasRequeued, true);
  assert.deepEqual(secondPass.history, awarded.history);

  clock.advanceTo(secondPass.deadlineAt + (order.length - 2) * 10_000);
  const finished = await roomRequest();
  assert.equal(finished.data.room.status, 'complete');
  assert.equal(finished.data.room.deadlineAt, null);
  assert.equal(finished.data.room.turnCaptainId, null);
  assert.equal(finished.data.room.currentWasRequeued, false);
  assert.deepEqual(finished.data.room.queue, []);
  assert.equal(finished.data.room.upcomingCount, 0);
  assert.deepEqual(finished.data.room.history.map(({ playerId: id }) => id), order);
  assert.deepEqual(finished.data.room.teams.map((team) => team.balance), [46, 50]);
  assert.deepEqual(finished.data.room.teams.map((team) => team.players.length), [4, 4]);
  for (const entry of finished.data.room.history.slice(1)) {
    assert.equal(entry.assignment, 'random');
    assert.equal(entry.amount, 0);
    const team = finished.data.room.teams.find(({ captainId }) => captainId === entry.captainId);
    assert.deepEqual(team.players.find(({ playerId }) => playerId === entry.playerId), { playerId: entry.playerId, price: 0 });
  }
});

test('bounces between captains, reopens passed teams after a bid, and rejects deadline races', async (testContext) => {
  const directory = await mkdtemp(join(tmpdir(), 'resenha-draft-'));
  const clock = fakeClock();
  const app = await startServer(directory, createRiotLookup(), clock);
  testContext.after(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  const { data } = await request(app.baseUrl, '/api/rooms', { body: {} });
  const roomPath = `/api/rooms/${data.roomId}`;
  const action = (body) => request(app.baseUrl, `${roomPath}/actions`, { token: data.token, body });
  for (const nick of ['A', 'B', 'C', 'Jogador 1', 'Jogador 2']) {
    const player = { nick, lane: 'mid', captain: nick.length === 1 };
    assert.equal((await action({ type: 'upsertPlayer', player })).status, 200);
  }
  let { data: { room } } = await action({ type: 'start' });
  const [a, b, c] = room.teams.map((team) => team.captainId);

  async function move(type, amount, expected, direction) {
    const result = await action(turnAction(room, type, amount === undefined ? {} : { amount }));
    assert.equal(result.status, 200);
    room = result.data.room;
    assert.equal(room.turnCaptainId, expected);
    assert.equal(room.turnDirection, direction);
  }

  assert.equal(room.turnCaptainId, a);
  const startDeadline = room.deadlineAt;
  await move('bid', 1, b, 1);
  await move('passTurn', undefined, c, -1);
  assert.equal(room.deadlineAt, startDeadline);
  await move('bid', 2, b, -1);
  await move('bid', 3, a, 1);
  await move('passTurn', undefined, c, -1);
  await move('passTurn', undefined, null, -1);
  assert.equal(room.deadlineAt, startDeadline);

  clock.advanceTo(startDeadline);
  room = (await request(app.baseUrl, roomPath)).data.room;
  assert.equal(room.turnCaptainId, b);
  assert.equal(room.turnDirection, -1);
  assert.equal(room.history[0].captainId, b);

  const late = turnAction(room, 'bid', { amount: 1 });
  clock.jumpTo(room.deadlineAt);
  const lateRequests = await Promise.all([action(late), action(late)]);
  assert.deepEqual(lateRequests.map((entry) => entry.status), [409, 409]);
  clock.advanceTo(clock.now());
  const retry = (await request(app.baseUrl, roomPath)).data.room;
  assert.equal(retry.currentId, late.playerId);
  assert.equal(retry.currentWasRequeued, true);
  assert.equal(retry.deadlineAt, clock.now() + 10_000);
  assert.equal(retry.history.length, 1);
  assert.equal((await action(turnAction(retry, 'bid', { amount: 1, turnVersion: late.turnVersion }))).status, 409);
  clock.advanceTo(retry.deadlineAt);
  const finished = (await request(app.baseUrl, roomPath)).data.room;
  assert.equal(finished.status, 'complete');
  assert.equal(finished.history.length, 2);
  const drawn = finished.history[1];
  assert.equal(drawn.playerId, late.playerId);
  assert.equal(drawn.assignment, 'random');
  assert.equal(drawn.amount, 0);
  assert.ok([a, b, c].includes(drawn.captainId));
  assert.deepEqual(finished.teams.map((team) => team.balance), [50, 47, 50]);
});

test('skips teams that cannot match the next bid or have no slots', async (testContext) => {
  const directory = await mkdtemp(join(tmpdir(), 'resenha-draft-'));
  const clock = fakeClock();
  const app = await startServer(directory, createRiotLookup(), clock);
  testContext.after(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  const { data } = await request(app.baseUrl, '/api/rooms', { body: { demo: true } });
  const roomPath = `/api/rooms/${data.roomId}`;
  const action = (body) => request(app.baseUrl, `${roomPath}/actions`, { token: data.token, body });
  let room = (await action({ type: 'start' })).data.room;
  const [first, second] = room.teams.map((team) => team.captainId);

  room = (await action(turnAction(room, 'bid', { amount: 47 }))).data.room;
  assert.equal(room.turnCaptainId, null);
  clock.advanceTo(room.deadlineAt);
  room = (await request(app.baseUrl, roomPath)).data.room;
  assert.equal(room.turnCaptainId, second);

  for (let pick = 0; pick < 3; pick += 1) {
    if (room.turnCaptainId === second) room = (await action(turnAction(room, 'passTurn'))).data.room;
    assert.equal(room.turnCaptainId, first);
    room = (await action(turnAction(room, 'bid', { amount: 1 }))).data.room;
    assert.equal(room.turnCaptainId, second);
    room = (await action(turnAction(room, 'passTurn'))).data.room;
    clock.advanceTo(room.deadlineAt);
    room = (await request(app.baseUrl, roomPath)).data.room;
  }

  assert.equal(room.teams[0].players.length, 4);
  assert.equal(room.teams[0].balance, 0);
  assert.equal(room.turnCaptainId, second);

  const free = room.currentId;
  clock.advanceTo(room.deadlineAt + room.upcomingCount * 10_000);
  room = (await request(app.baseUrl, roomPath)).data.room;
  assert.equal(room.currentId, free);
  assert.equal(room.currentWasRequeued, true);
  assert.equal(room.teams[1].players.length, 0);

  clock.advanceTo(room.deadlineAt);
  room = (await request(app.baseUrl, roomPath)).data.room;
  assert.deepEqual(room.history.at(-1), { playerId: free, captainId: second, amount: 0, assignment: 'random' });
  assert.equal(room.teams[0].players.length, 4);
  assert.equal(room.teams[1].balance, 50);
  assert.deepEqual(room.teams[1].players, [{ playerId: free, price: 0 }]);

  const nextBid = await action(turnAction(room, 'bid', { amount: 48 }));
  assert.equal(nextBid.status, 200);
  assert.deepEqual(nextBid.data.room.bid, { captainId: second, amount: 48 });
  const retryId = room.currentId;
  clock.advanceTo(nextBid.data.room.deadlineAt);
  room = (await request(app.baseUrl, roomPath)).data.room;
  assert.deepEqual(room.history.at(-1), { playerId: retryId, captainId: second, amount: 48 });
  assert.equal(room.teams[1].balance, 2);
});

test('draws into free slots even at zero balance and retains unassigned history when no slot remains', () => {
  const legacyResult = { playerId: 'legacy', captainId: null, amount: 0 };
  const record = {
    revision: 1,
    requeuedPlayerIds: ['draw'],
    turn: { index: 0, passed: [] },
    room: {
      status: 'live',
      currentId: 'draw',
      queue: ['excess'],
      bid: null,
      deadlineAt: 10_000,
      turnVersion: 1,
      turnDirection: 1,
      history: [legacyResult],
      teams: [
        { captainId: 'full', balance: 10, players: [1, 2, 3, 4].map((id) => ({ playerId: 'a' + id, price: 1 })) },
        { captainId: 'free', balance: 0, players: [1, 2, 3].map((id) => ({ playerId: 'b' + id, price: 1 })) },
      ],
    },
  };
  const store = { save() {} };
  const { room } = record;

  synchronizeAuction(store, record, room.deadlineAt);
  assert.deepEqual(room.history[1], { playerId: 'draw', captainId: 'free', amount: 0, assignment: 'random' });
  assert.deepEqual(room.teams[1].players.at(-1), { playerId: 'draw', price: 0 });
  assert.equal(room.teams[1].balance, 0);

  synchronizeAuction(store, record, room.deadlineAt);
  assert.equal(room.status, 'complete');
  assert.deepEqual(room.history[0], legacyResult);
  assert.deepEqual(room.history[2], { playerId: 'excess', captainId: null, amount: 0 });
  assert.deepEqual(room.teams.map((team) => team.players.length), [4, 4]);
});

test('recovers live deadlines and migrates a legacy lot on startup', async (testContext) => {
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
  const action = (body) => request(app.baseUrl, `${roomPath}/actions`, { token: data.token, body });
  const opening = (await action({ type: 'start' })).data.room;
  const firstBid = (await action(turnAction(opening, 'bid', { amount: 8 }))).data.room;
  await app.close();
  clock.jumpTo(firstBid.deadlineAt - 250);
  app = await startServer(directory, createRiotLookup(), clock);
  assert.deepEqual((await request(app.baseUrl, roomPath)).data.room, firstBid);

  await app.close();
  const record = JSON.parse(await readFile(roomFile, 'utf8'));
  for (const team of record.room.teams) team.balance = 25;
  delete record.turn;
  for (const key of ['deadlineAt', 'turnCaptainId', 'turnVersion', 'turnDirection']) delete record.room[key];
  await writeFile(roomFile, JSON.stringify(record));
  clock.jumpTo(firstBid.deadlineAt + 5000);
  app = await startServer(directory, createRiotLookup(), clock);
  const migrated = JSON.parse(await readFile(roomFile, 'utf8')).room;
  assert.deepEqual(migrated.teams.map(({ balance }) => balance), [25, 25]);
  assert.equal(migrated.currentId, firstBid.currentId);
  assert.deepEqual(migrated.bid, firstBid.bid);
  assert.equal(migrated.turnCaptainId, firstBid.turnCaptainId);
  assert.equal(migrated.deadlineAt, clock.now() + 10_000);

  await app.close();
  clock.jumpTo(migrated.deadlineAt + 15_000);
  app = await startServer(directory, createRiotLookup(), clock);
  const restored = JSON.parse(await readFile(roomFile, 'utf8')).room;
  assert.deepEqual(restored.history, [{ playerId: opening.currentId, captainId: opening.turnCaptainId, amount: 8 }]);
  assert.deepEqual(restored.teams.map(({ balance }) => balance), [17, 25]);
  assert.equal(restored.currentId, record.room.queue[0]);
  assert.equal(restored.deadlineAt, clock.now() + 10_000);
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
