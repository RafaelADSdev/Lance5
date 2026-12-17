import { randomInt } from 'node:crypto';
import { HttpError } from './errors.mjs';
import { standings } from './tournament-standings.mjs';

export { standings };

// Group games are best of one (1×0); the final is best of three (2×0 or 2×1).
const GROUP_SCORES = new Set(['1-0', '0-1']);
const FINAL_SCORES = new Set(['2-0', '2-1', '1-2', '0-2']);

function shuffle(items) {
  const list = [...items];
  for (let index = list.length - 1; index > 0; index -= 1) {
    const other = randomInt(index + 1);
    [list[index], list[other]] = [list[other], list[index]];
  }
  return list;
}

// Circle method: each team meets every other team once, at most one match per round.
export function roundRobin(teamIds) {
  const slots = shuffle(teamIds);
  if (slots.length % 2) slots.push(null);
  const rounds = slots.length - 1;
  const half = slots.length / 2;
  const matches = [];
  for (let round = 0; round < rounds; round += 1) {
    for (let index = 0; index < half; index += 1) {
      const first = slots[index];
      const second = slots[slots.length - 1 - index];
      if (!first || !second) continue;
      const [home, away] = randomInt(2) ? [first, second] : [second, first];
      matches.push({ id: `r${round + 1}m${matches.length + 1}`, round: round + 1, home, away, homeScore: null, awayScore: null });
    }
    slots.splice(1, 0, slots.pop());
  }
  return matches;
}

function groupFinished(tournament) {
  return tournament.matches.every((match) => match.homeScore !== null && match.awayScore !== null);
}

function syncFinal(tournament) {
  if (!groupFinished(tournament)) {
    tournament.final = null;
    return;
  }
  const [first, second] = standings(tournament);
  if (tournament.final?.home === first.captainId && tournament.final?.away === second.captainId) return;
  tournament.final = { id: 'final', home: first.captainId, away: second.captainId, homeScore: null, awayScore: null };
}

function hasResults(tournament) {
  return [...tournament.matches, tournament.final].some((match) => match && match.homeScore !== null);
}

export function drawTournament(room, now) {
  if (room.teams.length < 3) {
    throw new HttpError(409, 'Defina pelo menos 3 capitães para sortear os jogos.');
  }
  if (room.tournament && hasResults(room.tournament)) {
    throw new HttpError(409, 'Apague os resultados lançados antes de sortear de novo.');
  }
  const teamIds = shuffle(room.teams.map(({ captainId }) => captainId));
  room.tournament = { teamIds, matches: roundRobin(teamIds), final: null, drawnAt: now };
}

export function clearTournament(room) {
  if (room.tournament && hasResults(room.tournament)) {
    throw new HttpError(409, 'Apague os resultados lançados antes de cancelar o sorteio.');
  }
  room.tournament = null;
}

function result(input, allowed, message) {
  const { homeScore = null, awayScore = null } = input;
  if (homeScore === null && awayScore === null) return { homeScore, awayScore };
  if (!allowed.has(homeScore + '-' + awayScore)) throw new HttpError(400, message);
  return { homeScore, awayScore };
}

export function setMatchResult(room, input) {
  const tournament = room.tournament;
  if (!tournament) throw new HttpError(409, 'Sorteie os jogos antes de lançar resultados.');
  if (!input || typeof input !== 'object') throw new HttpError(400, 'Informe o resultado do jogo.');

  if (input.matchId === 'final') {
    if (!tournament.final) throw new HttpError(409, 'A final é definida quando todos os jogos tiverem resultado.');
    Object.assign(tournament.final, result(input, FINAL_SCORES, 'A final é MD3: informe 2×0 ou 2×1.'));
    return;
  }

  const match = tournament.matches.find(({ id }) => id === input.matchId);
  if (!match) throw new HttpError(404, 'Jogo não encontrado.');
  if (tournament.final?.homeScore !== null && tournament.final?.homeScore !== undefined) {
    throw new HttpError(409, 'Apague o resultado da final antes de alterar a fase de grupos.');
  }
  Object.assign(match, result(input, GROUP_SCORES, 'Os jogos são MD1: escolha o time vencedor.'));
  syncFinal(tournament);
}

// A draw is tied to the captains it was made with; changing them voids it.
export function syncTournamentTeams(room) {
  const tournament = room.tournament;
  if (!tournament) return;
  const current = room.teams.map(({ captainId }) => captainId).sort().join();
  if ([...tournament.teamIds].sort().join() !== current) room.tournament = null;
}
