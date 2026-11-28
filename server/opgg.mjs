import { randomUUID } from 'node:crypto';
import { HttpError } from './errors.mjs';
import { fetchStats, normalizeRank, validateStatsRequest } from './opgg-stats.mjs';

const MCP_ENDPOINT = 'https://mcp-api.op.gg/mcp';
const PROTOCOL_VERSION = '2025-06-18';
const CLIENT_NAME = 'Resenha Draft';
const CLIENT_VERSION = '1.0.0';
const PROFILE_FIELDS = [
  'data.summoner.{game_name,tagline,level,updated_at,profile_image_url}',
  'data.summoner.league_stats[].{game_type,win,lose,updated_at}',
  'data.summoner.league_stats[].tier_info.{tier,division,lp}',
];
const CACHE_TTL = 5 * 60 * 1000;
const CACHE_LIMIT = 200;
const REFRESH_INTERVAL = 20_000;
const CONCURRENT_REFRESH_LIMIT = 6;
const MAX_PAYLOAD = 256 * 1024;
const cache = new Map();
const pendingRequests = new Map();
const refreshRequests = new Map();
const refreshCooldown = new Map();
let sessionPromise;

class ExpiredSession extends Error {}

function parseRiotId(riotId) {
  const parts = typeof riotId === 'string' ? riotId.split('#') : [];
  const [name, tag] = parts.map((part) => part.trim().toWellFormed());
  if (parts.length !== 2 || !name || !tag || name.length > 32 || tag.length > 16) {
    throw new HttpError(400, 'Informe um Riot ID no formato Nick#TAG.');
  }
  return { name, tag };
}

export function getOpggProfileUrl(riotId) {
  const { name, tag } = parseRiotId(riotId);
  return 'https://op.gg/pt/lol/summoners/br/' + encodeURIComponent(name) + '-' + encodeURIComponent(tag);
}

async function readEnvelope(response, id) {
  if (!response.headers.get('content-type')?.startsWith('text/event-stream')) {
    return response.json();
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) throw new Error('MCP response ended before the result');
      pending += value;
      if (pending.length > MAX_PAYLOAD) throw new Error('MCP event too large');
      let separator = /\r?\n\r?\n/.exec(pending);
      while (separator) {
        const event = pending.slice(0, separator.index);
        pending = pending.slice(separator.index + separator[0].length);
        const data = event.split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join('\n');
        if (data) {
          const envelope = JSON.parse(data);
          if (envelope.id === id) return envelope;
        }
        separator = /\r?\n\r?\n/.exec(pending);
      }
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

async function sendMcp(method, params, headers = {}) {
  const notification = method === 'notifications/initialized';
  const id = notification ? undefined : randomUUID();
  const response = await fetch(MCP_ENDPOINT, {
    method: 'POST',
    headers: {
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    signal: AbortSignal.timeout(6_000),
    redirect: 'error',
  });
  if (!response.ok || response.status === 202) {
    await response.body?.cancel();
    if (response.status === 202 && notification) return {};
    if (response.status === 404 && headers['Mcp-Session-Id']) throw new ExpiredSession();
    if (response.status === 429) {
      throw new HttpError(503, 'O OP.GG recebeu muitas consultas. Tente novamente em instantes.');
    }
    throw new Error('Unexpected MCP response status ' + response.status);
  }
  const envelope = await readEnvelope(response, id);
  if (envelope?.jsonrpc !== '2.0' || envelope.id !== id) throw new Error('Invalid MCP response');
  if (envelope.error || envelope.result?.isError) {
    const message = envelope.error?.message ?? envelope.result?.content?.[0]?.text;
    if (method === 'tools/call' && /summoner not found/i.test(message ?? '')) {
      throw new HttpError(404, 'Riot ID não encontrado no OP.GG no servidor BR.');
    }
    if (method === 'tools/call' && /(?:game|match) not found/i.test(message ?? '')) {
      throw new HttpError(404, 'Partida não encontrada no OP.GG.');
    }
    throw new Error('MCP request failed');
  }
  return { result: envelope.result, sessionId: response.headers.get('mcp-session-id') };
}

function getSession() {
  sessionPromise ??= (async () => {
    const { result, sessionId } = await sendMcp('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: CLIENT_NAME, version: CLIENT_VERSION },
    });
    if (![PROTOCOL_VERSION, '2025-03-26'].includes(result?.protocolVersion)) {
      throw new Error('Unsupported MCP protocol version');
    }
    const headers = { 'MCP-Protocol-Version': result.protocolVersion };
    if (sessionId) headers['Mcp-Session-Id'] = sessionId;
    await sendMcp('notifications/initialized', undefined, headers);
    return headers;
  })().catch((error) => {
    sessionPromise = undefined;
    throw error;
  });
  return sessionPromise;
}

function parseCompactResult(source) {
  const boundary = /\r?\n\r?\n/.exec(source);
  if (!boundary || source.length > MAX_PAYLOAD) throw new Error('Invalid OP.GG compact response');
  const classes = new Map();
  for (const line of source.slice(0, boundary.index).split(/\r?\n/)) {
    const declaration = /^class (\w+): ([\w, ]+)$/.exec(line);
    if (!declaration) throw new Error('Invalid OP.GG compact declaration');
    classes.set(declaration[1], declaration[2].split(',').map((field) => field.trim()));
  }
  const expression = source.slice(boundary.index + boundary[0].length);
  // The service emits typed positional records. Translate the syntax outside quoted strings.
  const json = expression.replace(/"(?:[^"\\]|\\.)*"|([A-Za-z_]\w*)\(\s*(\))?|\)/g, (token, name, empty) => {
    if (name) return '{"$record":"' + name + '","$values":[' + (empty ? ']}' : '');
    return token === ')' ? ']}' : token;
  });
  return JSON.parse(json, (_key, value) => {
    if (!value?.$record) return value;
    const fields = classes.get(value.$record);
    if (!fields || fields.length !== value.$values.length) throw new Error('Invalid OP.GG compact record');
    return Object.fromEntries(fields.map((field, index) => [field, value.$values[index]]));
  });
}

function readToolData(result) {
  const structured = result?.structuredContent?.data;
  if (structured) return structured;

  const content = result?.content?.find((entry) => entry.type === 'text');
  if (typeof content?.text !== 'string') throw new Error('Missing OP.GG tool response');
  const source = content.text.trim();
  const data = source.startsWith('class ') ? parseCompactResult(source) : JSON.parse(source);
  return data?.data ?? {};
}

function nonNegativeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function readProfileIcon(value) {
  const image = typeof value === 'string' && URL.parse(value);
  if (image?.origin !== 'https://opgg-static.akamaized.net') return undefined;
  const match = /^\/meta\/images\/profile_icons\/profileIcon(\d+)\.(?:jpg|jpeg|png|webp)$/.exec(image.pathname);
  return nonNegativeInteger(Number(match?.[1]));
}

function profileSummary(raw, { name, tag }) {
  if (!raw || typeof raw !== 'object') throw new Error('Missing OP.GG player record');
  const riotId = (raw.game_name ?? name) + '#' + (raw.tagline ?? tag);
  const solo = Array.isArray(raw.league_stats) ? raw.league_stats.find((entry) => entry?.game_type === 'SOLORANKED') : undefined;
  const { rank, tier, lp } = normalizeRank(solo?.tier_info);
  const wins = nonNegativeInteger(solo?.win ?? solo?.match_record?.win);
  const losses = nonNegativeInteger(solo?.lose ?? solo?.match_record?.lose);
  const ratedGames = (wins ?? 0) + (losses ?? 0);
  const winRate = wins !== undefined && losses !== undefined && ratedGames > 0
    ? Math.round((wins / ratedGames) * 100)
    : undefined;
  const updatedAt = Date.parse(solo?.updated_at ?? raw.updated_at);
  return {
    riotId,
    url: getOpggProfileUrl(riotId),
    profileIconId: readProfileIcon(raw.profile_image_url),
    rank: rank ?? (solo && !tier ? 'Sem elo' : undefined),
    lp,
    wins,
    losses,
    winRate,
    level: nonNegativeInteger(raw.level),
    updatedAt: Number.isFinite(updatedAt) ? new Date(updatedAt).toISOString() : undefined,
  };
}

function identityArgs({ name, tag }) {
  return { game_name: name, tag_line: tag };
}

async function callTool(name, fields, desiredOutputFields) {
  const args = {
    name,
    arguments: {
      ...fields,
      region: 'BR',
      lang: 'pt_BR',
      desired_output_fields: desiredOutputFields,
      client_app: CLIENT_NAME + '/' + CLIENT_VERSION,
    },
  };
  const session = getSession();
  let call;
  try {
    call = await sendMcp('tools/call', args, await session);
  } catch (error) {
    if (!(error instanceof ExpiredSession)) throw error;
    if (sessionPromise === session) sessionPromise = undefined;
    call = await sendMcp('tools/call', args, await getSession());
  }
  return readToolData(call.result);
}

function cacheScope({ name, tag }) {
  return JSON.stringify((name + '#' + tag).toLowerCase()) + ':';
}

function statsKey(identity, { view, id, createdAt }) {
  return cacheScope(identity) + JSON.stringify([view, id, createdAt]);
}

function cachedLookup(key, loader, fresh = false) {
  const cached = cache.get(key);
  if (!fresh && cached?.expiresAt > Date.now()) return cached.value;
  if (cached?.expiresAt <= Date.now()) cache.delete(key);
  if (pendingRequests.has(key)) return pendingRequests.get(key);

  const pending = loader().then((value) => {
    if (pendingRequests.get(key) === pending) {
      cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL });
      if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
    }
    return value;
  }).catch((error) => {
    if (error instanceof HttpError && error.status !== 400) throw error;
    throw new HttpError(502, 'O OP.GG está indisponível no momento. Tente novamente ou abra o perfil no site.');
  }).finally(() => {
    if (pendingRequests.get(key) === pending) pendingRequests.delete(key);
  });
  pendingRequests.set(key, pending);
  return pending;
}

export async function lookupOpggProfile(riotId) {
  const identity = parseRiotId(riotId);
  const key = cacheScope(identity) + 'profile';
  return cachedLookup(key, async () => {
    const { summoner } = await callTool('lol_get_summoner_profile', identityArgs(identity), PROFILE_FIELDS);
    return profileSummary(summoner, identity);
  });
}

function readOpggStats(identity, request, fresh = false) {
  const canonical = identity.name + '#' + identity.tag;
  return cachedLookup(statsKey(identity, request), async () => {
    const detail = await fetchStats(request, {
      riotId: canonical,
      args: identityArgs(identity),
      callTool,
      summarize: (source) => profileSummary(source, identity),
    });
    return { riotId: canonical, url: getOpggProfileUrl(canonical), ...detail };
  }, fresh);
}

export async function lookupOpggStats(riotId, options) {
  return readOpggStats(parseRiotId(riotId), validateStatsRequest(options));
}

export async function refreshOpggProfile(riotId) {
  const identity = parseRiotId(riotId);
  const scope = cacheScope(identity);
  if (refreshRequests.has(scope)) return refreshRequests.get(scope);

  const now = Date.now();
  if (refreshCooldown.get(scope) > now) {
    throw new HttpError(429, 'Aguarde alguns segundos antes de atualizar o perfil novamente.');
  }
  for (const [key, until] of refreshCooldown) {
    if (until <= now) refreshCooldown.delete(key);
  }
  if (refreshRequests.size >= CONCURRENT_REFRESH_LIMIT || refreshCooldown.size >= CACHE_LIMIT) {
    throw new HttpError(429, 'Muitas atualizações em andamento. Tente novamente em instantes.');
  }
  refreshCooldown.set(scope, now + REFRESH_INTERVAL);

  const request = { view: 'overview' };
  const overviewKey = statsKey(identity, request);
  const pending = Promise.resolve(readOpggStats(identity, request, true)).then(() => {
    for (const entries of [cache, pendingRequests]) {
      for (const key of entries.keys()) {
        if (key !== overviewKey && key.startsWith(scope)) entries.delete(key);
      }
    }
  }).finally(() => refreshRequests.delete(scope));
  refreshRequests.set(scope, pending);
  return pending;
}
