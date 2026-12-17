// Shared by the server and the browser bundle: keep it free of Node imports.
// Group games are best of one, so a played match is always 1×0 and the table ranks by wins.
// Ties are broken by the games among the tied teams, then by the order of the draw.
export function standings(tournament, teamIds = tournament.teamIds) {
  const table = new Map(teamIds.map((id) => [id, { captainId: id, played: 0, wins: 0, losses: 0 }]));
  const played = tournament.matches.filter((match) => match.homeScore !== null && match.awayScore !== null);
  for (const match of played) {
    const winner = match.homeScore > match.awayScore ? match.home : match.away;
    for (const id of [match.home, match.away]) {
      const row = table.get(id);
      if (!row) continue;
      row.played += 1;
      if (id === winner) row.wins += 1;
      else row.losses += 1;
    }
  }

  const rows = [...table.values()];
  const winsAmong = (id, group) => played.filter((match) => group.has(match.home) && group.has(match.away) &&
    (match.homeScore > match.awayScore ? match.home : match.away) === id).length;
  const byWins = Map.groupBy(rows, (row) => row.wins);
  for (const tied of byWins.values()) {
    const group = new Set(tied.map(({ captainId }) => captainId));
    for (const row of tied) row.tiebreak = tied.length > 1 ? winsAmong(row.captainId, group) : 0;
  }
  return rows.sort((a, b) => b.wins - a.wins || b.tiebreak - a.tiebreak ||
    teamIds.indexOf(a.captainId) - teamIds.indexOf(b.captainId));
}
