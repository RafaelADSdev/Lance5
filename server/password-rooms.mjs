import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { createRoom, joinInviteToken, joinPasswordRoom } from './auction.mjs';
import { HttpError } from './errors.mjs';

const deriveKey = promisify(scrypt);
const SCRYPT = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const KEY_LENGTH = 32;
const MINUTE = 60_000;
const MAX_WORK = 2;
const MAX_WAITERS = 24;
const INVITE_FORMAT = /^[A-Za-z0-9_-]{43}$/;

function validPassword(password) {
  if (typeof password !== 'string' || password.length < 6 || password.length > 128 || !password.trim()) {
    throw new HttpError(400, 'Informe uma senha com 6 a 128 caracteres.', 'ROOM_PASSWORD_FORMAT');
  }
  return password;
}

function tooManyAttempts() {
  return new HttpError(429, 'Muitas tentativas. Aguarde um pouco e tente novamente.', 'ROOM_TRY_LATER');
}

function invalidInvite() {
  return new HttpError(401, 'Este link de convite é inválido.', 'ROOM_LINK_INVALID');
}

export function createPasswordRooms(store, { onRegistered } = {}) {
  const attempts = new Map();
  const waiters = [];
  let running = 0;

  function windowFor(key, duration) {
    const now = Date.now();
    const existing = attempts.get(key);
    if (existing?.until > now) return existing;
    if (attempts.size >= 4096) attempts.delete(attempts.keys().next().value);
    const next = { count: 0, until: now + duration };
    attempts.set(key, next);
    return next;
  }

  function consume(key, limit, duration) {
    const entry = windowFor(key, duration);
    if (entry.count >= limit) throw tooManyAttempts();
    entry.count += 1;
  }

  async function passwordWork(work) {
    if (running >= MAX_WORK) {
      if (waiters.length >= MAX_WAITERS) throw tooManyAttempts();
      await new Promise((resolve) => waiters.push(resolve));
    } else {
      running += 1;
    }
    try {
      return await work();
    } finally {
      const next = waiters.shift();
      if (next) next();
      else running -= 1;
    }
  }

  async function create(input, client) {
    const open = input.visibility === 'open';
    if (input.visibility !== undefined && input.visibility !== 'private' && !open) {
      throw new HttpError(400, 'Escolha uma sala pública ou privada.');
    }
    const password = open ? undefined : validPassword(input.password);
    if (input.demo === true) {
      throw new HttpError(400, 'A criação de salas de demonstração foi encerrada.', 'ROOM_DEMO_UNAVAILABLE');
    }
    consume('create:source:' + client, 12, MINUTE);
    consume('create:total', 60, MINUTE);
    if (open) return createRoom(store, input, { open, onRegistered });
    const salt = randomBytes(16);
    const digest = await passwordWork(() => deriveKey(password, salt, KEY_LENGTH, SCRYPT));
    const credentials = { salt: salt.toString('base64url'), digest: digest.toString('base64url') };
    return createRoom(store, input, { password: credentials, onRegistered });
  }

  async function join(roomId, input, client) {
    const invited = Object.hasOwn(input, 'invite');
    if (invited && (typeof input.invite !== 'string' || !INVITE_FORMAT.test(input.invite))) throw invalidInvite();
    consume('join:source:' + client, 60, MINUTE);
    const original = store.get(roomId);
    if (original.room.access !== 'password') {
      if (invited) throw invalidInvite();
      throw new HttpError(409, 'Esta sala usa o acesso anterior por conta e convite.', 'ROOM_LEGACY');
    }
    if (invited) {
      const expected = Buffer.from(joinInviteToken(original), 'ascii');
      const provided = Buffer.from(input.invite, 'ascii');
      if (!timingSafeEqual(expected, provided)) throw invalidInvite();
      return joinPasswordRoom(store, original, input, { invited, onRegistered });
    }
    if (original.room.visibility === 'open') return joinPasswordRoom(store, original, input, { onRegistered });

    const password = validPassword(input.password);
    const roomAttempts = windowFor('join:failures:' + roomId, MINUTE);
    if (roomAttempts.count >= 20) throw tooManyAttempts();
    const credentials = original.auth.password;
    const salt = Buffer.from(credentials.salt, 'base64url');
    const expected = Buffer.from(credentials.digest, 'base64url');
    const provided = await passwordWork(() => deriveKey(password, salt, KEY_LENGTH, SCRYPT));
    if (expected.length !== KEY_LENGTH || !timingSafeEqual(expected, provided)) {
      roomAttempts.count += 1;
      throw new HttpError(401, 'Senha incorreta para esta sala.', 'ROOM_PASSWORD_INVALID');
    }

    // The password check yields to other requests. Use the latest room before joining.
    const latest = store.get(roomId);
    return joinPasswordRoom(store, latest, input, { onRegistered });
  }

  function listOpen(client) {
    consume('list:source:' + client, 120, MINUTE);
    return store.listOpenRooms();
  }

  return { create, join, listOpen };
}
