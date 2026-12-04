import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseRiotId, playerLane, playerNick } from './auction.mjs';
import { HttpError } from './errors.mjs';
import { writeJsonFile } from './store.mjs';

const calendar = { year: 2026, blockedDays: [1, 2, 3, 4, 5, 6, 24, 25, 31] };

export function createCopaResenha(directory, inviteToken) {
  const secret = /^[\w-]{43}$/.test(inviteToken) ? Buffer.from(inviteToken) : null;
  const file = join(directory, `copa-resenha-${calendar.year}.json`);

  function requireInvite(authorization) {
    const provided = /^Bearer ([\w-]{43})$/i.exec(authorization)?.[1];
    if (!secret || !provided || !timingSafeEqual(secret, Buffer.from(provided))) {
      throw new HttpError(404, 'Abra o link de convite completo que você recebeu.');
    }
  }

  function register(input) {
    const nick = playerNick(input.nick);
    const { riotId } = parseRiotId(input.riotId);
    const lane = playerLane(input.lane);
    const { days, playsForMoney, captainInterest } = input;
    if (!Array.isArray(days) || days.length > 31 - calendar.blockedDays.length ||
        days.some((day) => !Number.isInteger(day) || day < 1 || day > 31 || calendar.blockedDays.includes(day))) {
      throw new HttpError(400, 'Selecione apenas as datas disponíveis no calendário.');
    }
    if (typeof playsForMoney !== 'boolean' || typeof captainInterest !== 'boolean') {
      throw new HttpError(400, 'Confira as respostas sobre o campeonato e o interesse em ser capitão.');
    }

    const registration = {
      nick, riotId, lane, days: [...new Set(days)].sort((a, b) => a - b), playsForMoney, captainInterest,
    };
    let registrations;
    try {
      registrations = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      registrations = [];
    }

    const existing = registrations.find((entry) => entry.riotId.toLowerCase() === riotId.toLowerCase());
    if (existing) {
      const { submittedAt, ...previous } = existing;
      if (JSON.stringify(previous) === JSON.stringify(registration)) return false;
      throw new HttpError(409, 'Já existe uma inscrição para este Riot ID.');
    }

    registrations.push({ ...registration, submittedAt: new Date().toISOString() });
    writeJsonFile(file, registrations);
    return true;
  }

  return { calendar, requireInvite, register };
}
