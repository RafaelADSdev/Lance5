import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createAuctionClock } from './auction-clock.mjs';
import { applyAction, createRoom, findMembership, getViewer, openRoomSummary, requireOrganizer, snapshot } from './auction.mjs';
import { createSupabaseAuth } from './auth.mjs';
import { createCopaResenha } from './copa-resenha.mjs';
import { HttpError } from './errors.mjs';
import * as opggService from './opgg.mjs';
import { createPasswordRooms } from './password-rooms.mjs';
import { createRiotMatchEnricher } from './riot-match.mjs';
import { createProfileIconImporter, createRiotLookup } from './riot.mjs';
import { createStore, normalizeRoomId } from './store.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const JSON_LIMIT = 360 * 1024;
const OPGG_VIEWS = new Set(['overview', 'champions', 'matches', 'match']);
const STATIC_MIME_TYPES = {
  '.avif': 'image/avif',
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function json(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    ...headers,
  });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  if (!/^application\/json\s*(?:;|$)/i.test(req.headers['content-type'] ?? '')) {
    req.resume();
    throw new HttpError(415, 'Envie os dados em JSON.');
  }
  if (Number(req.headers['content-length']) > JSON_LIMIT) {
    req.resume();
    throw new HttpError(413, 'O envio ultrapassou o limite de tamanho.');
  }

  return new Promise((done, reject) => {
    const chunks = [];
    let received = 0;
    req.on('data', (chunk) => {
      const previous = received;
      received += chunk.length;
      if (received <= JSON_LIMIT) chunks.push(chunk);
      if (previous <= JSON_LIMIT && received > JSON_LIMIT) {
        chunks.length = 0;
        reject(new HttpError(413, 'O envio ultrapassou o limite de tamanho.'));
      }
    });
    req.once('error', reject);
    req.once('end', () => {
      if (received > JSON_LIMIT) return;
      try {
        const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
        done(data);
      } catch {
        reject(new HttpError(400, 'O corpo do pedido precisa ser um objeto JSON válido.'));
      }
    });
  });
}

async function serveFile(req, res, path, mime, cacheControl) {
  let file;
  try {
    file = await stat(path);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
    throw error;
  }
  if (!file.isFile()) return false;
  res.writeHead(200, {
    'Cache-Control': cacheControl,
    'Content-Length': file.size,
    'Content-Type': mime ?? 'application/octet-stream',
  });
  if (req.method === 'HEAD') res.end();
  else {
    const stream = createReadStream(path);
    stream.once('error', () => res.destroy());
    res.once('close', () => stream.destroy());
    stream.pipe(res);
  }
  return true;
}

async function serveSite(req, res, pathname, distDirectory) {
  if (!['GET', 'HEAD'].includes(req.method)) {
    throw new HttpError(405, 'Método indisponível.');
  }

  let requested;
  try {
    requested = decodeURIComponent(pathname);
  } catch {
    throw new HttpError(400, 'Endereço inválido.');
  }
  if (/[\\:\0]/.test(requested)) throw new HttpError(404, 'Página não encontrada.');

  const copaPage = requested === '/resenha' || requested === '/resenha/';
  const path = resolve(distDirectory, copaPage ? 'resenha.html' : `.${requested}`);
  const local = relative(distDirectory, path);
  if (local === '..' || local.startsWith(`..${sep}`) || isAbsolute(local)) {
    throw new HttpError(404, 'Página não encontrada.');
  }

  if (local.toLowerCase() === 'resenha.html') {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    if (await serveFile(req, res, path, STATIC_MIME_TYPES['.html'], 'no-store')) return;
    throw new HttpError(404, 'Página não encontrada.');
  }

  const extension = extname(path);
  if (extension) {
    const cache = requested.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
    if (await serveFile(req, res, path, STATIC_MIME_TYPES[extension], cache)) return;
    throw new HttpError(404, 'Arquivo não encontrado.');
  }
  if (await serveFile(req, res, resolve(distDirectory, 'index.html'), STATIC_MIME_TYPES['.html'], 'no-cache')) return;
  throw new HttpError(404, 'Interface indisponível. Execute npm run build ou use o servidor de desenvolvimento.');
}

function roomSnapshot(req, res, record, viewer, serverTime) {
  const etag = `W/"v3-${record.room.id}-${record.revision}-${viewer.role}-${viewer.playerId ?? viewer.captainId ?? ''}"`;
  const includesJoinInvite = record.room.access === 'password' && viewer.role === 'organizer';
  const headers = {
    'Cache-Control': includesJoinInvite ? 'private, no-store' : 'private, no-cache',
    ETag: etag,
    Vary: 'Authorization, X-Resenha-Session',
    'X-Server-Time': String(serverTime),
  };
  const matches = req.headers['if-none-match']?.split(',').some((value) => value.trim() === etag);
  if (matches) {
    res.writeHead(304, headers).end();
    return;
  }
  json(res, 200, snapshot(record, viewer, serverTime), headers);
}

function opggOptions(params) {
  if (params.size === 0) return null;

  const view = params.get('view');
  if (!OPGG_VIEWS.has(view)) throw new HttpError(400, 'Escolha uma seção válida do OP.GG.');
  const expected = view === 'match' ? ['view', 'gameId', 'createdAt'] : ['view'];
  if (expected.some((key) => params.getAll(key).length !== 1) || params.size !== expected.length) {
    throw new HttpError(400, 'Parâmetros inválidos para esta seção do OP.GG.');
  }
  if (view !== 'match') return { view };

  const gameId = params.get('gameId');
  const createdAt = params.get('createdAt');
  if (!/^[A-Za-z0-9_=%-]{1,256}$/.test(gameId) ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(createdAt) ||
      !Number.isFinite(Date.parse(createdAt))) {
    throw new HttpError(400, 'Selecione uma partida do histórico para ver os detalhes.');
  }
  return { view, gameId, createdAt };
}

function linkedRooms(store, userId) {
  if (!userId) return [];
  const rooms = [];
  for (const roomId of store.listIds()) {
    let record;
    try {
      record = store.get(roomId);
    } catch {
      console.error(`Não foi possível carregar a sala ${roomId}.`);
      continue;
    }
    const membership = findMembership(record, userId);
    if (!membership) continue;
    const { id, name, status, demo } = record.room;
    rooms.push({ id, name, status, demo, ...membership });
  }
  return rooms.sort((first, second) => first.name.localeCompare(second.name, 'pt-BR'));
}

export function createAppServer({
  dataDirectory = resolve(ROOT, process.env.ROOM_DATA_DIR || '.data'),
  distDirectory = resolve(ROOT, 'dist'),
  auth = createSupabaseAuth(),
  copaResenhaInviteToken = process.env.COPA_RESENHA_INVITE_TOKEN,
  copaResenhaAdminToken = process.env.COPA_RESENHA_ADMIN_TOKEN,
  deployRevision = process.env.DEPLOY_REVISION || 'local',
  lookupRiot = createRiotLookup({ apiKey: process.env.RIOT_API_KEY?.trim() }),
  enrichRiotMatch = createRiotMatchEnricher({ apiKey: process.env.RIOT_API_KEY?.trim() }),
  opgg = opggService,
  clock,
} = {}) {
  const store = createStore(dataDirectory, openRoomSummary);
  const auctionClock = createAuctionClock(store, clock);
  const passwordRooms = createPasswordRooms(store, { onRegistered: createProfileIconImporter(store, lookupRiot) });
  const copaResenha = createCopaResenha(dataDirectory, { inviteToken: copaResenhaInviteToken, adminToken: copaResenhaAdminToken });

  async function roomAccountId(id, session) {
    if (store.get(id).room.access === 'password') return undefined;
    return (await auth.authenticate(session))?.id;
  }

  const server = createServer(async (req, res) => {
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    try {
      const url = new URL(req.url, 'http://localhost');
      const { pathname } = url;
      const authorization = req.headers.authorization;
      const session = req.headers['x-resenha-session'];

      if (pathname === '/api/resenha/admin/inscricoes' && req.method === 'GET') {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        json(res, 200, { registrations: copaResenha.listRegistrations(authorization) });
        return;
      }

      if (pathname === '/api/resenha/inscricoes') {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        copaResenha.requireInvite(authorization);
        if (req.method === 'GET') {
          json(res, 200, copaResenha.calendar);
          return;
        }
        if (req.method === 'POST') {
          const created = copaResenha.register(await readJson(req));
          json(res, created ? 201 : 200, { registered: true });
          return;
        }
        res.setHeader('Allow', 'GET, POST');
        throw new HttpError(405, 'Método indisponível.');
      }

      if (pathname === '/api/health' && req.method === 'GET') {
        const { enabled, required } = auth.config;
        const ok = enabled || !required;
        json(res, ok ? 200 : 503, { ok, status: ok ? 'ok' : 'unavailable', revision: deployRevision, auth: { enabled, required } });
        return;
      }

      if (pathname === '/api/auth/config' && req.method === 'GET') {
        json(res, 200, auth.config);
        return;
      }

      if (pathname === '/api/password-rooms' && req.method === 'POST') {
        const input = await readJson(req);
        json(res, 201, await passwordRooms.create(input, req.socket.remoteAddress));
        return;
      }

      if (pathname === '/api/open-rooms' && req.method === 'GET') {
        json(res, 200, { rooms: passwordRooms.listOpen(req.socket.remoteAddress) });
        return;
      }

      if (pathname === '/api/rooms' && req.method === 'POST') {
        const input = await readJson(req);
        const user = await auth.authenticate(session);
        json(res, 201, createRoom(store, input, { userId: user?.id }));
        return;
      }

      if (pathname === '/api/rooms' && req.method === 'GET') {
        const user = await auth.authenticate(session);
        json(res, 200, { rooms: linkedRooms(store, user?.id) });
        return;
      }

      if (pathname === '/api/riot/profile' && req.method === 'GET') {
        const id = normalizeRoomId(url.searchParams.get('room'));
        const userId = await roomAccountId(id, session);
        requireOrganizer(getViewer(store, store.get(id), authorization, userId));
        json(res, 200, await lookupRiot(url.searchParams.get('riotId')));
        return;
      }

      const roomRoute = /^\/api\/rooms\/([^/]+)(\/.*)?$/.exec(pathname);
      if (roomRoute) {
        const id = normalizeRoomId(roomRoute[1]);
        const route = roomRoute[2] ?? '';
        if (route === '/access' && req.method === 'GET') {
          const { room } = store.get(id);
          const access = room.visibility === 'open' ? { mode: 'open', name: room.name }
            : { mode: room.access === 'password' ? 'password' : 'legacy' };
          json(res, 200, access);
          return;
        }
        if (route === '/join' && req.method === 'POST') {
          const input = await readJson(req);
          json(res, 201, await passwordRooms.join(id, input, req.socket.remoteAddress));
          return;
        }
        if (route === '/actions' && req.method === 'POST') {
          const action = await readJson(req);
          const userId = await roomAccountId(id, session);
          const { record, serverTime } = auctionClock.refresh(id);
          const viewer = getViewer(store, record, authorization, userId);
          const result = applyAction(store, record, viewer, action, serverTime);
          auctionClock.watch(record);
          json(res, 200, result);
          return;
        }
        if (!route && req.method === 'GET') {
          const userId = await roomAccountId(id, session);
          const { record, serverTime } = auctionClock.refresh(id);
          roomSnapshot(req, res, record, getViewer(store, record, authorization, userId), serverTime);
          return;
        }
        if (route.startsWith('/photos/') && ['GET', 'HEAD'].includes(req.method)) {
          const photo = store.photoPath(id, route.slice('/photos/'.length));
          if (await serveFile(req, res, photo.path, photo.mime, 'public, max-age=31536000, immutable')) return;
          throw new HttpError(404, 'Foto não encontrada.');
        }
        const opggRoute = /^\/players\/([0-9a-f-]{36})\/opgg(\/refresh)?$/.exec(route);
        const refreshOpgg = Boolean(opggRoute?.[2]);
        if (opggRoute && req.method === (refreshOpgg ? 'POST' : 'GET')) {
          const userId = await roomAccountId(id, session);
          const record = store.get(id);
          const viewer = getViewer(store, record, authorization, userId);
          if (refreshOpgg && viewer.role === 'spectator') {
            throw new HttpError(403, 'Entre na sala para atualizar o perfil.');
          }
          const player = record.room.players.find(({ id: playerId }) => playerId === opggRoute[1]);
          if (!player) throw new HttpError(404, 'Jogador não encontrado.');
          if (!player.riotId) throw new HttpError(409, 'Vincule um Riot ID ao jogador para consultar o OP.GG.');
          if (refreshOpgg) {
            if (url.searchParams.size) throw new HttpError(400, 'Parâmetros inválidos para atualizar o perfil.');
            await opgg.refreshOpggProfile(player.riotId);
            json(res, 200, {});
            return;
          }
          const options = opggOptions(url.searchParams);
          const data = options ? await opgg.lookupOpggStats(player.riotId, options) : await opgg.lookupOpggProfile(player.riotId);
          json(res, 200, options?.view === 'match' ? await enrichRiotMatch(player.riotId, data) : data);
          return;
        }
      }

      if (pathname === '/api' || pathname.startsWith('/api/')) {
        throw new HttpError(404, 'Endpoint não encontrado.');
      }
      await serveSite(req, res, pathname, distDirectory);
    } catch (error) {
      if (res.headersSent || res.destroyed) return;
      if (error instanceof HttpError) {
        json(res, error.status, { error: error.message, code: error.code });
        return;
      }
      console.error(error);
      json(res, 500, { error: 'O servidor encontrou um problema. Tente novamente.' });
    }
  });
  server.once('listening', auctionClock.restore);
  server.once('close', auctionClock.stop);
  return server;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    process.loadEnvFile(resolve(ROOT, '.env'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 4173);
  createAppServer().listen(port, host, () => {
    const address = host.includes(':') ? `[${host}]` : host;
    console.log(`Resenha Draft rodando em http://${address}:${port}`);
  });
}
