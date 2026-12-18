// Shared by the server and the browser: keep this module free of Node-only imports.
// A room's settings: how many teams, the coins each captain starts with, and the tournament format.

import { STARTING_BALANCE } from './auction-rules.mjs';

export { STARTING_BALANCE };
export const TEAM_COUNT = { min: 2, max: 12, default: 4 };
export const BALANCE = { min: 10, max: 1000, presets: [50, 100, 200, 500] };
export const BEST_OF = [1, 3, 5];

// structure: league (everyone plays everyone), groups (two groups) or knockout (single elimination).
// finals: what follows the league or the groups.
export const STRUCTURES = {
  league: { label: 'Pontos corridos', short: 'Pontos corridos' },
  groups: { label: 'Dois grupos', short: 'Grupos' },
  knockout: { label: 'Mata-mata', short: 'Mata-mata' },
};

export const FINALS = {
  none: { label: 'Sem fase final', detail: 'Campeão é quem termina em 1º', teams: 0 },
  final: { label: 'Final', detail: 'Os 2 primeiros decidem o título', teams: 2 },
  semis: { label: 'Semifinais', detail: 'Top 4: 1º × 4º e 2º × 3º', teams: 4 },
  quarters: { label: 'Quartas de final', detail: 'Top 8 em mata-mata', teams: 8 },
  triangular: { label: 'Triangular final', detail: 'Top 3 jogam entre si', teams: 3 },
};

// The legacy format: every room drawn before formats existed used it.
export const LEGACY_FORMAT = { structure: 'league', legs: 1, finals: 'final', bestOf: { group: 1, playoff: 3, final: 3 } };

export const PRESETS = [
  { id: 'classic', label: 'Pontos corridos + final', detail: 'Todos contra todos em MD1. Os 2 primeiros fazem a final em MD3.',
    format: LEGACY_FORMAT },
  { id: 'playoffs', label: 'Pontos corridos + playoffs', detail: 'Todos contra todos. O top 4 joga semifinais em MD3 e a final em MD5.',
    format: { structure: 'league', legs: 1, finals: 'semis', bestOf: { group: 1, playoff: 3, final: 5 } } },
  { id: 'double', label: 'Ida e volta', detail: 'Cada dupla se enfrenta duas vezes. Os 2 primeiros fazem a final em MD3.',
    format: { structure: 'league', legs: 2, finals: 'final', bestOf: { group: 1, playoff: 3, final: 3 } } },
  { id: 'triangular', label: 'Triangular final', detail: 'Todos contra todos. Os 3 primeiros jogam um triangular em MD3.',
    format: { structure: 'league', legs: 1, finals: 'triangular', bestOf: { group: 1, playoff: 3, final: 3 } } },
  { id: 'groups', label: 'Grupos + semifinais', detail: 'Dois grupos. Os 2 melhores de cada grupo vão às semifinais em MD3 e à final em MD5.',
    format: { structure: 'groups', legs: 1, finals: 'semis', bestOf: { group: 1, playoff: 3, final: 5 } } },
  { id: 'knockout', label: 'Mata-mata', detail: 'Chaveamento sorteado: perdeu, saiu. Jogos em MD3 e final em MD5.',
    format: { structure: 'knockout', legs: 1, finals: 'final', bestOf: { group: 1, playoff: 3, final: 5 } } },
];

export const DEFAULT_FORMAT = LEGACY_FORMAT;

const finalsFor = { league: Object.keys(FINALS), groups: ['final', 'semis'], knockout: ['final'] };
export function finalsOptions(structure) {
  return finalsFor[structure] ?? finalsFor.league;
}

function pick(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

// Fills in missing fields; returns null when the input is not a format at all.
export function normalizeFormat(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const structure = pick(input.structure, Object.keys(STRUCTURES), null);
  if (!structure) return null;
  const finals = pick(input.finals, finalsOptions(structure), finalsOptions(structure)[0] === 'none' ? 'final' : finalsOptions(structure)[0]);
  const bestOf = input.bestOf && typeof input.bestOf === 'object' ? input.bestOf : {};
  return {
    structure,
    legs: structure === 'knockout' ? 1 : pick(input.legs, [1, 2], 1),
    finals: structure === 'knockout' ? 'final' : finals,
    bestOf: {
      group: pick(bestOf.group, [1, 3], 1),
      playoff: pick(bestOf.playoff, BEST_OF, 3),
      final: pick(bestOf.final, BEST_OF, 3),
    },
  };
}

export function sameFormat(a, b) {
  return JSON.stringify(normalizeFormat(a)) === JSON.stringify(normalizeFormat(b));
}

export function presetOf(format) {
  return PRESETS.find((preset) => sameFormat(preset.format, format))?.id ?? 'custom';
}

// The fewest teams a format makes sense with.
export function minimumTeams(format) {
  const { structure, finals } = normalizeFormat(format) ?? LEGACY_FORMAT;
  if (structure === 'knockout') return 2;
  if (structure === 'groups') return finals === 'semis' ? 6 : 4;
  return Math.max(3, { none: 3, final: 3, semis: 4, quarters: 8, triangular: 4 }[finals]);
}

export function formatProblem(format, teamCount) {
  const minimum = minimumTeams(format);
  if (teamCount < minimum) return `Este formato precisa de pelo menos ${minimum} times.`;
  return '';
}

// Settings of a room, with defaults for rooms created before settings existed.
export function startingBalanceOf(room) {
  return room?.settings?.startingBalance ?? STARTING_BALANCE;
}

export function teamCountOf(room) {
  return room?.settings?.teamCount ?? null;
}

export function tournamentFormatOf(room) {
  return normalizeFormat(room?.tournament?.format ?? room?.settings?.tournament) ?? LEGACY_FORMAT;
}

const series = (bestOf) => 'MD' + bestOf;

function groupGames(teams, legs) {
  const pairs = teams * (teams - 1) / 2;
  return pairs * legs;
}

// One line describing the format, e.g. "Pontos corridos (ida) MD1 · Semifinais MD3 · Final MD5".
export function formatSummary(format, teamCount) {
  const value = normalizeFormat(format) ?? LEGACY_FORMAT;
  const { structure, legs, finals, bestOf } = value;
  const parts = [];
  if (structure === 'knockout') {
    parts.push(`Mata-mata ${series(bestOf.playoff)}`, `Final ${series(bestOf.final)}`);
    return parts.join(' · ');
  }
  const leg = legs === 2 ? 'ida e volta' : 'só ida';
  parts.push(`${structure === 'groups' ? 'Dois grupos' : 'Pontos corridos'} (${leg}) ${series(bestOf.group)}`);
  if (finals === 'triangular') parts.push(`Triangular ${series(bestOf.playoff)}`);
  else if (finals === 'semis' || finals === 'quarters') {
    parts.push(`${finals === 'quarters' ? 'Quartas e semis' : 'Semifinais'} ${series(bestOf.playoff)}`, `Final ${series(bestOf.final)}`);
  } else if (finals === 'final') parts.push(`Final ${series(bestOf.final)}`);
  if (Number.isInteger(teamCount) && teamCount >= 2 && structure === 'league') {
    parts.push(`${groupGames(teamCount, legs)} jogos na fase de pontos`);
  }
  return parts.join(' · ');
}

// Who goes through, in words, for the legend under the tables.
export function advanceRule(format) {
  const { structure, finals, bestOf } = normalizeFormat(format) ?? LEGACY_FORMAT;
  if (structure === 'groups') {
    return finals === 'semis'
      ? `Os 2 primeiros de cada grupo vão às semifinais (${series(bestOf.playoff)}): 1º do A × 2º do B e 1º do B × 2º do A.`
      : `O 1º de cada grupo vai à final (${series(bestOf.final)}).`;
  }
  return {
    none: 'Quem terminar em 1º é o campeão.',
    final: `Os 2 primeiros vão para a final ${series(bestOf.final)}.`,
    semis: `O top 4 vai às semifinais ${series(bestOf.playoff)}: 1º × 4º e 2º × 3º. Final ${series(bestOf.final)}.`,
    quarters: `O top 8 vai às quartas ${series(bestOf.playoff)}. Final ${series(bestOf.final)}.`,
    triangular: `O top 3 joga um triangular ${series(bestOf.playoff)}: quem vencer mais séries é o campeão.`,
  }[finals];
}

export function advancingCount(format) {
  const { structure, finals } = normalizeFormat(format) ?? LEGACY_FORMAT;
  if (structure === 'groups') return finals === 'semis' ? 2 : 1;
  return FINALS[finals]?.teams ?? 0;
}

// A series result is valid when the winner reached the majority and the loser did not.
export function validSeries(bestOf, home, away) {
  const needed = Math.ceil(bestOf / 2);
  if (!Number.isInteger(home) || !Number.isInteger(away)) return false;
  const [high, low] = home > away ? [home, away] : [away, home];
  return high === needed && low >= 0 && low < needed;
}

export function seriesOptions(bestOf) {
  const needed = Math.ceil(bestOf / 2);
  const options = [];
  for (let low = 0; low < needed; low += 1) options.push([needed, low]);
  for (let low = needed - 1; low >= 0; low -= 1) options.push([low, needed]);
  return options;
}
