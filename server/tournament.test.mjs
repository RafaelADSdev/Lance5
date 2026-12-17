import assert from 'node:assert/strict';
import test from 'node:test';
import { drawTournament, roundRobin, setMatchResult, standings, syncTournamentTeams } from './tournament.mjs';

const roomWith = (count) => ({ teams: Array.from({ length: count }, (_, index) => ({ captainId: 'c' + index })) });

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

const win = (room, match, winner) => setMatchResult(room, {
  matchId: match.id, homeScore: match.home === winner ? 1 : 0, awayScore: match.home === winner ? 0 : 1,
});

test('the top two of the group reach a best-of-three final once every MD1 game is played', () => {
  const room = roomWith(4);
  drawTournament(room, 1);
  const { tournament } = room;
  const strength = { c0: 4, c1: 3, c2: 2, c3: 1 };
  for (const [index, match] of tournament.matches.entries()) {
    assert.equal(tournament.final, null);
    win(room, match, strength[match.home] > strength[match.away] ? match.home : match.away);
    if (index < tournament.matches.length - 1) assert.equal(tournament.final, null);
  }
  assert.deepEqual(standings(tournament).map(({ captainId, wins }) => [captainId, wins]),
    [['c0', 3], ['c1', 2], ['c2', 1], ['c3', 0]]);
  assert.equal(tournament.final.home, 'c0');
  assert.equal(tournament.final.away, 'c1');

  for (const [homeScore, awayScore] of [[1, 1], [2, 2], [1, 0], [3, 1]]) {
    assert.throws(() => setMatchResult(room, { matchId: 'final', homeScore, awayScore }), /MD3/);
  }
  setMatchResult(room, { matchId: 'final', homeScore: 1, awayScore: 2 });
  assert.throws(() => win(room, tournament.matches[0], tournament.matches[0].home), /final/);
  assert.throws(() => drawTournament(room, 2), /resultados/);
});

test('group games only accept a winner', () => {
  const room = roomWith(3);
  drawTournament(room, 1);
  const matchId = room.tournament.matches[0].id;
  for (const [homeScore, awayScore] of [[1, 1], [2, 0], [0, 0], [1, undefined]]) {
    assert.throws(() => setMatchResult(room, { matchId, homeScore, awayScore }), /MD1/);
  }
  assert.throws(() => setMatchResult(room, { matchId: 'nope', homeScore: 1, awayScore: 0 }), /não encontrado/);
  assert.throws(() => drawTournament(roomWith(2), 1), /3 capitães/);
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

test('clearing a group result removes the final again', () => {
  const room = roomWith(3);
  drawTournament(room, 1);
  for (const match of room.tournament.matches) win(room, match, match.home);
  assert.ok(room.tournament.final);
  setMatchResult(room, { matchId: room.tournament.matches[0].id, homeScore: null, awayScore: null });
  assert.equal(room.tournament.final, null);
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
