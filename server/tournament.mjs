import { randomInt } from 'node:crypto';
import { HttpError } from './errors.mjs';
import { LEGACY_FORMAT, formatProblem, normalizeFormat, validSeries } from './tournament-format.mjs';
import {
  groupDone, groupStageDone, hasResults, normalizeTournament, played, playoffResults, resolvePlayoffs, standings,
} from './tournament-standings.mjs';

export { standings };

function shuffle(items) {
  const list = [...items];
  for (let index = list.length - 1; index > 0; index -= 1) {
    const other = randomInt(index + 1);
    [list[index], list[other]] = [list[other], list[index]];
  }
  return list;
}

// Circle method: each team meets every other team once, at most one match per round.
// With two legs the second half repeats the rounds with home and away swapped.
export function roundRobin(teamIds, { legs = 1, prefix = '' } = {}) {
  const slots = shuffle(teamIds);
  if (slots.length % 2) slots.push(null);
  const rounds = slots.length - 1;
  const half = slots.length / 2;
  const first = [];
  for (let round = 0; round < rounds; round += 1) {
    for (let index = 0; index < half; index += 1) {
      const a = slots[index];
      const b = slots[slots.length - 1 - index];
      if (!a || !b) continue;
      const [home, away] = randomInt(2) ? [a, b] : [b, a];
      first.push({ round: round + 1, home, away });
    }
    slots.splice(1, 0, slots.pop());
  }
  const all = legs === 2
    ? [...first, ...first.map(({ round, home, away }) => ({ round: round + rounds, home: away, away: home }))]
    : first;
  return all.map((match, index) => ({
    id: `${prefix}r${match.round}m${index + 1}`, ...match, homeScore: null, awayScore: null,
  }));
}

// Standard bracket order, so the top seeds meet as late as possible: 1, 8, 4, 5, 2, 7, 3, 6.
function seedOrder(size) {
  let order = [1];
  while (order.length < size) order = order.flatMap((seed) => [seed, order.length * 2 + 1 - seed]);
  return order;
}

const roundLabels = { 2: ['final', 'Final'], 4: ['sf', 'Semifinal'], 8: ['qf', 'Quarta de final'], 16: ['of', 'Oitava de final'] };

// Single elimination from sources ordered by seed. Missing seeds are byes: that team waits for the next round.
export function bracket(sources, bestOf) {
  let size = 1;
  while (size < sources.length) size *= 2;
  let slots = seedOrder(size).map((seed) => sources[seed - 1] ?? null);
  const matches = [];
  let round = 1;
  while (slots.length > 1) {
    const [prefix, label] = roundLabels[slots.length];
    const next = [];
    let count = 0;
    for (let index = 0; index < slots.length; index += 2) {
      const [home, away] = [slots[index], slots[index + 1]];
      if (home && away) {
        const id = slots.length === 2 ? 'final' : prefix + (count += 1);
        matches.push({ id, stage: 'bracket', label, round, bestOf: slots.length === 2 ? bestOf.final : bestOf.playoff,
          homeFrom: home, awayFrom: away, homeScore: null, awayScore: null });
        next.push({ winner: id });
      } else next.push(home ?? away);
    }
    slots = next;
    round += 1;
  }
  return matches;
}

function leaguePlayoffs(format, groupId) {
  const seed = (place) => ({ group: groupId, place });
  const { finals, bestOf } = format;
  if (finals === 'none') return [];
  if (finals === 'triangular') {
    return [[2, 3], [1, 3], [1, 2]].map(([home, away], index) => ({
      id: 'tri' + (index + 1), stage: 'triangular', label: 'Triangular', round: index + 1, bestOf: bestOf.playoff,
      homeFrom: seed(home), awayFrom: seed(away), homeScore: null, awayScore: null,
    }));
  }
  const teams = { final: 2, semis: 4, quarters: 8 }[finals];
  return bracket(Array.from({ length: teams }, (_, index) => seed(index + 1)), bestOf);
}

function groupPlayoffs(format) {
  const { finals, bestOf } = format;
  const match = (id, label, round, homeFrom, awayFrom, series) => ({
    id, stage: 'bracket', label, round, bestOf: series, homeFrom, awayFrom, homeScore: null, awayScore: null,
  });
  if (finals === 'final') return [match('final', 'Final', 1, { group: 'A', place: 1 }, { group: 'B', place: 1 }, bestOf.final)];
  return [
    match('sf1', 'Semifinal', 1, { group: 'A', place: 1 }, { group: 'B', place: 2 }, bestOf.playoff),
    match('sf2', 'Semifinal', 1, { group: 'B', place: 1 }, { group: 'A', place: 2 }, bestOf.playoff),
    match('final', 'Final', 2, { winner: 'sf1' }, { winner: 'sf2' }, bestOf.final),
  ];
}

export function buildTournament(teamIds, format, now) {
  const order = shuffle(teamIds);
  const base = { version: 2, format, teamIds: order, drawnAt: now };
  if (format.structure === 'knockout') {
    return { ...base, groups: [], matches: [], playoffs: bracket(order.map((_, index) => ({ seed: index + 1 })), format.bestOf) };
  }
  if (format.structure === 'groups') {
    const groups = [{ id: 'A', teamIds: order.filter((_, index) => index % 2 === 0) }, { id: 'B', teamIds: order.filter((_, index) => index % 2 === 1) }];
    const matches = groups.flatMap(({ id, teamIds: members }) => roundRobin(members, { legs: format.legs, prefix: id.toLowerCase() + '-' })
      .map((match) => ({ ...match, stage: 'group', group: id })));
    return { ...base, groups, matches, playoffs: groupPlayoffs(format) };
  }
  const matches = roundRobin(order, { legs: format.legs }).map((match) => ({ ...match, stage: 'group', group: 'L' }));
  return { ...base, groups: [{ id: 'L', teamIds: order }], matches, playoffs: leaguePlayoffs(format, 'L') };
}

export function drawTournament(room, now) {
  const format = normalizeFormat(room.settings?.tournament) ?? LEGACY_FORMAT;
  const problem = formatProblem(format, room.teams.length);
  if (problem) throw new HttpError(409, `${problem} A sala tem ${room.teams.length} ${room.teams.length === 1 ? 'capitão' : 'capitães'}.`);
  if (room.tournament && hasResults(room.tournament)) {
    throw new HttpError(409, 'Apague os resultados lançados antes de sortear de novo.');
  }
  room.tournament = buildTournament(room.teams.map(({ captainId }) => captainId), format, now);
}

export function clearTournament(room) {
  if (room.tournament && hasResults(room.tournament)) {
    throw new HttpError(409, 'Apague os resultados lançados antes de cancelar o sorteio.');
  }
  room.tournament = null;
}

function score(input, bestOf) {
  const { homeScore = null, awayScore = null } = input;
  if (homeScore === null && awayScore === null) return { homeScore, awayScore };
  if (!validSeries(bestOf, homeScore, awayScore)) {
    const needed = Math.ceil(bestOf / 2);
    throw new HttpError(400, bestOf === 1 ? 'Os jogos são MD1: escolha o time vencedor.' : `Série MD${bestOf}: o vencedor precisa de ${needed} vitórias.`);
  }
  return { homeScore, awayScore };
}

export function setMatchResult(room, input) {
  if (!room.tournament) throw new HttpError(409, 'Sorteie os jogos antes de lançar resultados.');
  if (!input || typeof input !== 'object') throw new HttpError(400, 'Informe o resultado do jogo.');
  const tournament = normalizeTournament(room.tournament);
  const format = normalizeFormat(tournament.format) ?? LEGACY_FORMAT;

  const playoff = tournament.playoffs.find(({ id }) => id === input.matchId);
  if (playoff) {
    const current = resolvePlayoffs(tournament).find(({ id }) => id === playoff.id);
    if (!current.home || !current.away) {
      throw new HttpError(409, playoff.id === 'final' && tournament.matches.length && !groupStageDone(tournament)
        ? 'A final é definida quando todos os jogos tiverem resultado.'
        : 'Os times deste jogo ainda não estão definidos.');
    }
    const dependent = tournament.playoffs.find((other) => played(other) &&
      [other.homeFrom, other.awayFrom].some((source) => source?.winner === playoff.id));
    if (dependent) throw new HttpError(409, `Apague o resultado da ${dependent.label.toLowerCase()} antes de alterar este jogo.`);
    Object.assign(playoff, score(input, playoff.bestOf));
    room.tournament = tournament;
    return;
  }

  const match = tournament.matches.find(({ id }) => id === input.matchId);
  if (!match) throw new HttpError(404, 'Jogo não encontrado.');
  if (playoffResults(tournament)) {
    throw new HttpError(409, tournament.playoffs.length === 1 && tournament.playoffs[0].id === 'final'
      ? 'Apague o resultado da final antes de alterar a fase de grupos.'
      : 'Apague os resultados da fase final antes de alterar a fase de grupos.');
  }
  Object.assign(match, score(input, format.bestOf.group));
  room.tournament = tournament;
}

// A draw is tied to the captains it was made with; changing them voids it.
export function syncTournamentTeams(room) {
  const tournament = room.tournament;
  if (!tournament) return;
  const current = room.teams.map(({ captainId }) => captainId).sort().join();
  if ([...tournament.teamIds].sort().join() !== current) room.tournament = null;
}

export { groupDone };
