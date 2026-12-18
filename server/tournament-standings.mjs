// Shared by the server and the browser bundle: keep it free of Node imports.
// Tables, the playoff bracket and the champion are all derived from the stored results.
import { LEGACY_FORMAT, normalizeFormat } from './tournament-format.mjs';

export const played = (match) => match?.homeScore !== null && match?.homeScore !== undefined &&
  match?.awayScore !== null && match?.awayScore !== undefined;

export function winnerOf(match) {
  if (!played(match) || !match.home || !match.away) return null;
  return match.homeScore > match.awayScore ? match.home : match.away;
}

export function loserOf(match) {
  const winner = winnerOf(match);
  return winner && (winner === match.home ? match.away : match.home);
}

// Rooms drawn before formats existed stored { teamIds, matches, final }. They read as a league plus a final.
export function normalizeTournament(tournament) {
  if (!tournament) return null;
  if (tournament.version === 2) return tournament;
  const final = tournament.final;
  return {
    version: 2,
    format: LEGACY_FORMAT,
    teamIds: tournament.teamIds,
    drawnAt: tournament.drawnAt,
    groups: [{ id: 'L', teamIds: tournament.teamIds }],
    matches: tournament.matches.map((match) => ({ ...match, stage: 'group', group: 'L' })),
    playoffs: [{
      id: 'final', stage: 'bracket', label: 'Final', round: 1, bestOf: 3,
      homeFrom: { group: 'L', place: 1 }, awayFrom: { group: 'L', place: 2 },
      homeScore: final?.homeScore ?? null, awayScore: final?.awayScore ?? null,
    }],
  };
}

// Series wins rank the table. Ties: wins in the games among the tied teams, then game difference,
// then games won, then the order the teams were given in (the draw, or the seeding).
export function table(matches, teamIds) {
  const rows = new Map(teamIds.map((id) => [id, { captainId: id, played: 0, wins: 0, losses: 0, gamesFor: 0, gamesAgainst: 0 }]));
  const done = matches.filter((match) => played(match) && rows.has(match.home) && rows.has(match.away));
  for (const match of done) {
    const winner = winnerOf(match);
    for (const [id, own, other] of [[match.home, match.homeScore, match.awayScore], [match.away, match.awayScore, match.homeScore]]) {
      const row = rows.get(id);
      row.played += 1;
      row.gamesFor += own;
      row.gamesAgainst += other;
      if (id === winner) row.wins += 1;
      else row.losses += 1;
    }
  }

  const list = [...rows.values()];
  const winsAmong = (id, group) => done.filter((match) => group.has(match.home) && group.has(match.away) && winnerOf(match) === id).length;
  for (const tied of Map.groupBy(list, (row) => row.wins).values()) {
    const group = new Set(tied.map(({ captainId }) => captainId));
    for (const row of tied) row.tiebreak = tied.length > 1 ? winsAmong(row.captainId, group) : 0;
  }
  return list.sort((a, b) => b.wins - a.wins || b.tiebreak - a.tiebreak ||
    (b.gamesFor - b.gamesAgainst) - (a.gamesFor - a.gamesAgainst) || b.gamesFor - a.gamesFor ||
    teamIds.indexOf(a.captainId) - teamIds.indexOf(b.captainId));
}

export function groupMatches(tournament, groupId) {
  return tournament.matches.filter((match) => match.group === groupId);
}

export function groupTable(tournament, groupId) {
  const group = tournament.groups.find(({ id }) => id === groupId);
  return group ? table(groupMatches(tournament, groupId), group.teamIds) : [];
}

export function groupDone(tournament, groupId) {
  return groupMatches(tournament, groupId).every(played);
}

export function groupStageDone(tournament) {
  return tournament.matches.every(played);
}

// The single table of a league (kept for callers that only know leagues).
export function standings(tournament, teamIds) {
  const value = normalizeTournament(tournament);
  if (teamIds) return table(value.matches, teamIds);
  return value.groups.length ? groupTable(value, value.groups[0].id) : [];
}

function seedOf(tournament, source, resolved) {
  if (!source) return null;
  if (source.seed) return tournament.teamIds[source.seed - 1] ?? null;
  if (source.group) return groupDone(tournament, source.group) ? groupTable(tournament, source.group)[source.place - 1]?.captainId ?? null : null;
  if (source.winner) return winnerOf(resolved.get(source.winner));
  return null;
}

// Fills in home and away for every playoff match whose teams are known.
export function resolvePlayoffs(tournament) {
  const value = normalizeTournament(tournament);
  const resolved = new Map();
  for (const match of value.playoffs) {
    resolved.set(match.id, { ...match, home: seedOf(value, match.homeFrom, resolved), away: seedOf(value, match.awayFrom, resolved) });
  }
  return [...resolved.values()];
}

export function triangularTable(tournament) {
  const value = normalizeTournament(tournament);
  const matches = resolvePlayoffs(value).filter(({ stage }) => stage === 'triangular');
  if (!matches.length) return [];
  const seeds = [1, 2, 3].map((place) => seedOf(value, { group: value.groups[0].id, place }, new Map()));
  if (seeds.some((id) => !id)) return [];
  return table(matches, seeds);
}

// Where a team came from, in words: "1º do grupo A", "Vencedor da semifinal 1", "Cabeça 3".
export function sourceLabel(tournament, source) {
  const value = normalizeTournament(tournament);
  if (!source) return 'A definir';
  if (source.seed) return 'Cabeça ' + source.seed;
  if (source.group) return value.groups.length > 1 ? `${source.place}º do grupo ${source.group}` : `${source.place}º colocado`;
  if (source.winner) {
    const match = value.playoffs.find(({ id }) => id === source.winner);
    return 'Vencedor ' + (match ? matchName(value, match) : source.winner);
  }
  return 'A definir';
}

export function matchName(tournament, match) {
  const value = normalizeTournament(tournament);
  const siblings = value.playoffs.filter((other) => other.label === match.label);
  const name = 'da ' + match.label.toLowerCase();
  return siblings.length > 1 ? `${name} ${siblings.indexOf(match) + 1}` : name;
}

// The champion and runner-up once the last match of the format is played.
export function podium(tournament) {
  const value = normalizeTournament(tournament);
  if (!value) return null;
  const format = normalizeFormat(value.format) ?? LEGACY_FORMAT;
  const playoffs = resolvePlayoffs(value);
  if (format.finals === 'none' && format.structure === 'league') {
    if (!value.matches.length || !groupStageDone(value)) return null;
    const [first, second] = groupTable(value, value.groups[0].id);
    return { champion: first.captainId, runnerUp: second?.captainId ?? null, decider: null };
  }
  if (format.finals === 'triangular' && format.structure === 'league') {
    const matches = playoffs.filter(({ stage }) => stage === 'triangular');
    if (!matches.length || !matches.every(played)) return null;
    const [first, second] = triangularTable(value);
    return { champion: first.captainId, runnerUp: second.captainId, decider: null };
  }
  const final = playoffs.find(({ id }) => id === 'final');
  const champion = winnerOf(final);
  return champion ? { champion, runnerUp: loserOf(final), decider: final } : null;
}

export function playoffResults(tournament) {
  return normalizeTournament(tournament).playoffs.some(played);
}

export function hasResults(tournament) {
  const value = normalizeTournament(tournament);
  return Boolean(value) && (value.matches.some(played) || value.playoffs.some(played));
}
