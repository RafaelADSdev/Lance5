import assert from 'node:assert/strict';
import test from 'node:test';
import { PRESETS, formatSummary, minimumTeams, normalizeFormat, seriesOptions, validSeries } from './tournament-format.mjs';
import { groupTable, podium, resolvePlayoffs, standings, triangularTable } from './tournament-standings.mjs';
import { bracket, drawTournament, roundRobin, setMatchResult, syncTournamentTeams } from './tournament.mjs';

const preset = (id) => PRESETS.find((entry) => entry.id === id).format;
const roomWith = (count, format) => ({
  teams: Array.from({ length: count }, (_, index) => ({ captainId: 'c' + index })),
  ...(format ? { settings: { tournament: format } } : {}),
});
// Lower index wins every series, so c0 is the strongest team.
const strength = (id) => -Number(id.slice(1));
const series = (bestOf, homeWins) => {
  const needed = Math.ceil(bestOf / 2);
  return homeWins ? [needed, 0] : [0, needed];
};
function play(room, match, bestOf) {
  const homeWins = strength(match.home) > strength(match.away);
  const [homeScore, awayScore] = series(bestOf, homeWins);
  setMatchResult(room, { matchId: match.id, homeScore, awayScore });
}
function playGroups(room) {
  for (const match of room.tournament.matches) play(room, match, room.tournament.format.bestOf.group);
}
function playPlayoffs(room) {
  for (;;) {
    const open = resolvePlayoffs(room.tournament).find((match) => match.home && match.away && match.homeScore === null);
    if (!open) return;
    play(room, open, open.bestOf);
  }
}

for (const count of [3, 4, 5, 6]) {
  test(`round robin with ${count} teams pairs everyone once, one match per team per round`, () => {
    const ids = Array.from({ length: count }, (_, index) => 'c' + index);
    const matches = roundRobin(ids);
    assert.equal(matches.length, count * (count - 1) / 2);
    const pairs = new Set(matches.map(({ home, away }) => [home, away].sort().join()));
    assert.equal(pairs.size, matches.length);
    const rounds = Map.groupBy(matches, ({ round }) => round);
    assert.equal(rounds.size, count % 2 ? count : count - 1);
    for (const games of rounds.values()) {
      const teams = games.flatMap(({ home, away }) => [home, away]);
      assert.equal(new Set(teams).size, teams.length);
    }
  });
}

test('a double round robin repeats every pairing with home and away swapped', () => {
  const ids = ['a', 'b', 'c', 'd'];
  const matches = roundRobin(ids, { legs: 2 });
  assert.equal(matches.length, 12);
  assert.equal(new Set(matches.map(({ id }) => id)).size, 12);
  const firstLeg = matches.slice(0, 6);
  for (const { home, away, round } of firstLeg) {
    const back = matches.find((match) => match.home === away && match.away === home);
    assert.ok(back && back.round === round + 3);
  }
});

test('the classic format: the top two reach a best-of-three final once every MD1 game is played', () => {
  const room = roomWith(4);
  drawTournament(room, 1);
  const final = () => resolvePlayoffs(room.tournament).find(({ id }) => id === 'final');
  for (const [index, match] of room.tournament.matches.entries()) {
    assert.equal(final().home, null);
    play(room, match, 1);
    if (index < room.tournament.matches.length - 1) assert.equal(final().home, null);
  }
  assert.deepEqual(standings(room.tournament).map(({ captainId, wins }) => [captainId, wins]),
    [['c0', 3], ['c1', 2], ['c2', 1], ['c3', 0]]);
  assert.equal(final().home, 'c0');
  assert.equal(final().away, 'c1');

  for (const [homeScore, awayScore] of [[1, 1], [2, 2], [1, 0], [3, 1]]) {
    assert.throws(() => setMatchResult(room, { matchId: 'final', homeScore, awayScore }), /MD3/);
  }
  setMatchResult(room, { matchId: 'final', homeScore: 1, awayScore: 2 });
  assert.deepEqual(podium(room.tournament), { champion: 'c1', runnerUp: 'c0', decider: final() });
  assert.throws(() => play(room, room.tournament.matches[0], 1), /final/);
  assert.throws(() => drawTournament(room, 2), /resultados/);
});

test('group games only accept a winner, and formats need enough teams', () => {
  const room = roomWith(3);
  drawTournament(room, 1);
  const matchId = room.tournament.matches[0].id;
  for (const [homeScore, awayScore] of [[1, 1], [2, 0], [0, 0], [1, undefined]]) {
    assert.throws(() => setMatchResult(room, { matchId, homeScore, awayScore }), /MD1/);
  }
  assert.throws(() => setMatchResult(room, { matchId: 'nope', homeScore: 1, awayScore: 0 }), /não encontrado/);
  assert.throws(() => drawTournament(roomWith(2), 1), /3 times/);
  assert.throws(() => drawTournament(roomWith(5, preset('groups')), 1), /6 times/);
  assert.throws(() => drawTournament(roomWith(7, { ...preset('playoffs'), finals: 'quarters' }), 1), /8 times/);
});

test('teams level on wins are split by the games between them', () => {
  const tournament = {
    teamIds: ['a', 'b', 'c', 'd'],
    matches: [['a', 'b', 'b'], ['c', 'd', 'c'], ['a', 'c', 'a'], ['b', 'd', 'b'], ['a', 'd', 'd'], ['b', 'c', 'c']]
      .map(([home, away, winner], index) => ({ id: 'm' + index, home, away, homeScore: +(winner === home), awayScore: +(winner === away) })),
  };
  const rows = standings(tournament);
  const wins = Object.fromEntries(rows.map(({ captainId, wins: count }) => [captainId, count]));
  assert.deepEqual(wins, { a: 1, b: 2, c: 2, d: 1 });
  assert.deepEqual(rows.map(({ captainId }) => captainId), ['c', 'b', 'd', 'a']);
});

test('clearing a group result takes the finalists away again', () => {
  const room = roomWith(3);
  drawTournament(room, 1);
  playGroups(room);
  assert.ok(resolvePlayoffs(room.tournament)[0].home);
  setMatchResult(room, { matchId: room.tournament.matches[0].id, homeScore: null, awayScore: null });
  assert.equal(resolvePlayoffs(room.tournament)[0].home, null);
});

test('changing the captains voids the draw', () => {
  const room = roomWith(4);
  drawTournament(room, 1);
  syncTournamentTeams(room);
  assert.ok(room.tournament);
  room.teams.pop();
  syncTournamentTeams(room);
  assert.equal(room.tournament, null);
});

test('a tournament drawn before formats keeps its results and goes on as a league with a final', () => {
  const legacy = {
    teamIds: ['a', 'b', 'c'],
    matches: [
      { id: 'r1m1', round: 1, home: 'a', away: 'b', homeScore: 1, awayScore: 0 },
      { id: 'r2m2', round: 2, home: 'c', away: 'a', homeScore: 0, awayScore: 1 },
      { id: 'r3m3', round: 3, home: 'b', away: 'c', homeScore: null, awayScore: null },
    ],
    final: null,
    drawnAt: 5,
  };
  const room = { teams: [{ captainId: 'a' }, { captainId: 'b' }, { captainId: 'c' }], tournament: legacy };
  assert.deepEqual(standings(legacy).map(({ captainId }) => captainId), ['a', 'b', 'c']);
  setMatchResult(room, { matchId: 'r3m3', homeScore: 1, awayScore: 0 });
  assert.equal(room.tournament.version, 2);
  assert.equal(room.tournament.drawnAt, 5);
  assert.deepEqual(room.tournament.matches.map(({ homeScore }) => homeScore), [1, 0, 1]);
  setMatchResult(room, { matchId: 'final', homeScore: 2, awayScore: 1 });
  assert.equal(podium(room.tournament).champion, 'a');
  assert.throws(() => setMatchResult(room, { matchId: 'r1m1', homeScore: null, awayScore: null }), /final/);
});

test('playoffs: the top four play MD3 semifinals (1×4, 2×3) and an MD5 final', () => {
  const room = roomWith(6, preset('playoffs'));
  drawTournament(room, 1);
  const before = resolvePlayoffs(room.tournament);
  assert.deepEqual(before.map(({ id, bestOf }) => [id, bestOf]), [['sf1', 3], ['sf2', 3], ['final', 5]]);
  assert.throws(() => setMatchResult(room, { matchId: 'sf1', homeScore: 2, awayScore: 0 }), /definidos/);
  playGroups(room);
  const [sf1, sf2] = resolvePlayoffs(room.tournament);
  assert.deepEqual([sf1.home, sf1.away, sf2.home, sf2.away], ['c0', 'c3', 'c1', 'c2']);
  assert.throws(() => setMatchResult(room, { matchId: 'sf1', homeScore: 3, awayScore: 0 }), /MD3/);
  setMatchResult(room, { matchId: 'sf1', homeScore: 1, awayScore: 2 });
  setMatchResult(room, { matchId: 'sf2', homeScore: 2, awayScore: 1 });
  const final = resolvePlayoffs(room.tournament).find(({ id }) => id === 'final');
  assert.deepEqual([final.home, final.away], ['c3', 'c1']);
  assert.throws(() => setMatchResult(room, { matchId: 'final', homeScore: 2, awayScore: 0 }), /MD5/);
  setMatchResult(room, { matchId: 'final', homeScore: 3, awayScore: 2 });
  assert.equal(podium(room.tournament).champion, 'c3');
  assert.throws(() => setMatchResult(room, { matchId: 'sf1', homeScore: null, awayScore: null }), /final/);
  assert.throws(() => setMatchResult(room, { matchId: room.tournament.matches[0].id, homeScore: null, awayScore: null }), /fase final/);
});

test('double round robin without a final crowns the leader', () => {
  const room = roomWith(4, { ...preset('double'), finals: 'none' });
  drawTournament(room, 1);
  assert.equal(room.tournament.matches.length, 12);
  assert.equal(room.tournament.playoffs.length, 0);
  assert.equal(podium(room.tournament), null);
  playGroups(room);
  assert.equal(groupTable(room.tournament, 'L')[0].wins, 6);
  assert.equal(podium(room.tournament).champion, 'c0');
});

test('triangular final: the top three play each other and the best record wins', () => {
  const room = roomWith(5, preset('triangular'));
  drawTournament(room, 1);
  playGroups(room);
  const triangle = resolvePlayoffs(room.tournament);
  assert.deepEqual(triangle.map(({ home, away }) => [home, away].sort().join()), ['c1,c2', 'c0,c2', 'c0,c1']);
  // c2 beats c1, c1 beats c0 (rock-paper-scissors would tie them all) – here c2 also beats c0.
  for (const match of triangle) {
    const winner = [match.home, match.away].includes('c2') ? 'c2' : 'c1';
    setMatchResult(room, { matchId: match.id, homeScore: match.home === winner ? 2 : 0, awayScore: match.home === winner ? 0 : 2 });
  }
  assert.deepEqual(triangularTable(room.tournament).map(({ captainId }) => captainId), ['c2', 'c1', 'c0']);
  assert.equal(podium(room.tournament).champion, 'c2');
});

test('two groups: winners and runners-up cross in the semifinals', () => {
  const room = roomWith(7, preset('groups'));
  drawTournament(room, 1);
  const [groupA, groupB] = room.tournament.groups;
  assert.deepEqual([groupA.teamIds.length, groupB.teamIds.length], [4, 3]);
  assert.ok(room.tournament.matches.every((match) => groupA.teamIds.includes(match.home) === groupA.teamIds.includes(match.away)));
  assert.equal(room.tournament.matches.length, 6 + 3);
  playGroups(room);
  const [sf1, sf2] = resolvePlayoffs(room.tournament);
  const first = (group) => groupTable(room.tournament, group)[0].captainId;
  const second = (group) => groupTable(room.tournament, group)[1].captainId;
  assert.deepEqual([sf1.home, sf1.away, sf2.home, sf2.away], [first('A'), second('B'), first('B'), second('A')]);
  playPlayoffs(room);
  assert.equal(podium(room.tournament).champion, 'c0');
});

test('knockout: byes go to the top seeds and the bracket ends in one final', () => {
  const matches = bracket([1, 2, 3, 4, 5, 6].map((seed) => ({ seed })), { playoff: 3, final: 5 });
  assert.deepEqual(matches.map(({ id }) => id), ['qf1', 'qf2', 'sf1', 'sf2', 'final']);
  assert.deepEqual(matches[0].homeFrom, { seed: 4 });
  assert.deepEqual(matches[0].awayFrom, { seed: 5 });
  assert.deepEqual(matches[2].homeFrom, { seed: 1 });
  assert.deepEqual(matches[2].awayFrom, { winner: 'qf1' });

  const room = roomWith(5, preset('knockout'));
  drawTournament(room, 1);
  assert.equal(room.tournament.matches.length, 0);
  assert.equal(room.tournament.playoffs.length, 4);
  playPlayoffs(room);
  assert.equal(podium(room.tournament).champion, 'c0');

  const pair = roomWith(2, preset('knockout'));
  drawTournament(pair, 1);
  assert.deepEqual(pair.tournament.playoffs.map(({ id }) => id), ['final']);
});

test('formats are normalized, summarized and checked against the team count', () => {
  assert.equal(normalizeFormat({ structure: 'nope' }), null);
  assert.deepEqual(normalizeFormat({ structure: 'knockout', legs: 2, finals: 'semis', bestOf: { final: 7 } }),
    { structure: 'knockout', legs: 1, finals: 'final', bestOf: { group: 1, playoff: 3, final: 3 } });
  assert.equal(minimumTeams(preset('groups')), 6);
  assert.equal(minimumTeams(preset('knockout')), 2);
  assert.equal(formatSummary(preset('playoffs'), 6), 'Pontos corridos (só ida) MD1 · Semifinais MD3 · Final MD5 · 15 jogos na fase de pontos');
  assert.ok(validSeries(5, 3, 2) && !validSeries(5, 2, 2) && !validSeries(3, 3, 0));
  assert.deepEqual(seriesOptions(3), [[2, 0], [2, 1], [1, 2], [0, 2]]);
});
