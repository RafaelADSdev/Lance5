// Shared by the server and the browser: keep this module free of Node-only imports.
export const STARTING_BALANCE = 50;
export const TEAM_SIZE = 5;
export const EXTEND_MS = 15_000;

// nominateMs: time the captain on the clock has to put a player up.
// lotMs: time a freshly nominated lot runs. resetMs: every bid leaves at least this much on the clock.
export const PACES = {
  fast: { label: 'Rápido', nominateMs: 20_000, lotMs: 15_000, resetMs: 8_000 },
  normal: { label: 'Padrão', nominateMs: 30_000, lotMs: 20_000, resetMs: 10_000 },
  calm: { label: 'Com calma', nominateMs: 45_000, lotMs: 30_000, resetMs: 15_000 },
};
export const DEFAULT_PACE = 'normal';

export function paceOf(room) {
  return PACES[room?.pace] ?? PACES[DEFAULT_PACE];
}

export function openSlots(team) {
  return team ? Math.max(0, TEAM_SIZE - 1 - team.players.length) : 0;
}

// A team must keep 1 coin for every other slot it still has to fill.
export function maximumBid(team) {
  const available = openSlots(team);
  return available > 0 ? team.balance - (available - 1) : 0;
}

export function draftedIds(room) {
  return new Set(room.teams.flatMap((team) => [team.captainId, ...team.players.map(({ playerId }) => playerId)]));
}

// Players still waiting to be nominated, in registration order.
export function draftPool(room) {
  const taken = draftedIds(room);
  return room.players.filter((player) => !player.captain && !taken.has(player.id) && player.id !== room.currentId);
}
