import { createHash } from 'node:crypto';
import { HttpError } from './errors.mjs';

const JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_CACHE_MS = 15_000;
const SESSION_CACHE_SIZE = 1000;

function readClaims(jwt) {
  if (typeof jwt !== 'string' || jwt.length > 8192 || !JWT.test(jwt)) return null;
  try {
    return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function configuredUrl(value, allowHttp) {
  const url = value && URL.parse(value);
  const acceptsHttp = allowHttp || ['localhost', '127.0.0.1', '[::1]'].includes(url?.hostname);
  if (!url || (url.protocol !== 'https:' && !(acceptsHttp && url.protocol === 'http:')) ||
      url.username || url.password || url.search || url.hash) return null;
  return url.href.replace(/\/+$/, '');
}

function isPublicKey(value) {
  return /^sb_publishable_[\w-]+$/.test(value) || readClaims(value)?.role === 'anon';
}

export function createSupabaseAuth({ env = process.env, fetcher = fetch } = {}) {
  const publicUrl = env.SUPABASE_URL?.trim() || '';
  const key = env.SUPABASE_PUBLISHABLE_KEY?.trim() || '';
  const internalUrl = env.SUPABASE_AUTH_URL?.trim() || '';
  const requiredValue = env.AUTH_REQUIRED?.trim();
  const required = Boolean(requiredValue && !/^(0|false|no|off)$/i.test(requiredValue)) ||
    Boolean(publicUrl || key || internalUrl);
  const url = configuredUrl(publicUrl, false);
  const authUrl = internalUrl ? configuredUrl(internalUrl, true) : url && url + '/auth/v1';
  const enabled = Boolean(url && authUrl && isPublicKey(key));
  const config = enabled ? { enabled, required, url, publishableKey: key } : { enabled, required };
  const sessions = new Map();
  const pending = new Map();

  async function verify(accessToken, claims) {
    let response;
    try {
      response = await fetcher(authUrl + '/user', {
        headers: { apikey: key, Authorization: 'Bearer ' + accessToken },
        signal: AbortSignal.timeout(6500),
        redirect: 'error',
      });
    } catch {
      throw new HttpError(503, 'Não foi possível consultar o Supabase. Tente novamente em instantes.', 'AUTH_UNAVAILABLE');
    }

    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      if ([400, 401, 403, 404, 422].includes(response.status)) {
        throw new HttpError(401, 'Sessão inválida ou expirada. Entre novamente.', 'AUTH_INVALID');
      }
      throw new HttpError(503, 'O Supabase Auth está indisponível. Tente novamente em instantes.', 'AUTH_UNAVAILABLE');
    }

    let user;
    try {
      user = await response.json();
    } catch {
      throw new HttpError(503, 'Não foi possível validar a sessão no Supabase.', 'AUTH_UNAVAILABLE');
    }
    if (user?.id !== claims.sub || user.is_anonymous === true || Date.now() >= claims.exp * 1000) {
      throw new HttpError(401, 'Sessão inválida ou expirada. Entre novamente.', 'AUTH_INVALID');
    }
    return { id: user.id };
  }

  async function authenticate(accessToken) {
    if (required && !enabled) throw new HttpError(503, 'O login ainda não está configurado.', 'AUTH_UNAVAILABLE');
    if (!enabled) return null;
    if (!accessToken) throw new HttpError(401, 'Entre na sua conta para acessar a sala.', 'AUTH_REQUIRED');

    const claims = readClaims(accessToken);
    const now = Date.now();
    if (typeof claims?.sub !== 'string' || !UUID.test(claims.sub) ||
        !Number.isSafeInteger(claims.exp) || claims.exp * 1000 <= now) {
      throw new HttpError(401, 'Sessão inválida ou expirada. Entre novamente.', 'AUTH_INVALID');
    }

    const fingerprint = createHash('sha256').update(accessToken).digest('hex');
    const session = sessions.get(fingerprint);
    if (session?.until > now) return session.user;
    if (session) sessions.delete(fingerprint);
    if (pending.has(fingerprint)) return pending.get(fingerprint);
    if (pending.size >= 64) {
      throw new HttpError(503, 'Muitas sessões em validação. Tente novamente em instantes.', 'AUTH_UNAVAILABLE');
    }

    const lookup = verify(accessToken, claims).then((user) => {
      if (sessions.size >= SESSION_CACHE_SIZE) sessions.delete(sessions.keys().next().value);
      sessions.set(fingerprint, { user, until: Math.min(Date.now() + SESSION_CACHE_MS, claims.exp * 1000) });
      return user;
    }).finally(() => pending.delete(fingerprint));
    pending.set(fingerprint, lookup);
    return lookup;
  }

  return { config, authenticate };
}
