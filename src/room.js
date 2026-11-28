import { useCallback, useEffect, useRef, useState } from 'react';

const activeKey = 'resenha:active';
const homeKey = 'resenha:home';
const demoKey = 'resenha:demo';
const localTokenKey = (id) => 'resenha:organizer:' + id;
const inviteKey = (id) => 'resenha:invite:' + id;
export const roomPath = /^\/sala\/([0-9a-hjkmnp-tv-z]{8})\/?$/i;
const scoped = (key, accountId) => accountId ? key + ':' + accountId : key;

function savedToken(id, accountId) {
  return sessionStorage.getItem(scoped(inviteKey(id), accountId)) ||
    localStorage.getItem(scoped(localTokenKey(id), accountId)) || '';
}

export function roomUrl(id, token) {
  const url = new URL('/sala/' + id, window.location.origin);
  if (token) url.hash = new URLSearchParams({ convite: token }).toString();
  return url.href;
}

function readLocation(accountId) {
  const match = window.location.pathname.match(roomPath);
  const id = match?.[1].toUpperCase() || (!accountId && localStorage.getItem(activeKey));
  if (!id) return null;

  const invite = new URLSearchParams(window.location.hash.slice(1)).get('convite');
  if (invite && match) {
    sessionStorage.setItem(scoped(inviteKey(id), accountId), invite);
    window.history.replaceState(null, '', roomUrl(id));
  }

  const legacyOwner = accountId && !localStorage.getItem(scoped('resenha:discard-legacy:' + id, accountId)) &&
    localStorage.getItem(localTokenKey(id));
  return { id, token: savedToken(id, accountId) || legacyOwner || '' };
}

export function roomHeaders(token, sessionToken) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (sessionToken) headers['X-Resenha-Session'] = sessionToken;
  return headers;
}

export async function request(path, { token, sessionToken, body, signal, etag } = {}) {
  const headers = roomHeaders(token, sessionToken);
  if (body) headers['Content-Type'] = 'application/json';
  if (etag) headers['If-None-Match'] = etag;
  const timeout = AbortSignal.timeout(10_000);
  const sentAt = Date.now();
  const response = await fetch(path, {
    headers,
    method: body ? 'POST' : 'GET',
    body: body && JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  }).catch((error) => {
    if (error.name === 'TimeoutError') throw new Error('A sala demorou para responder. Tente novamente.');
    throw error;
  });
  const receivedAt = Date.now();
  if (response.status === 304) return { etag };

  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const error = new Error(data?.error || 'Não foi possível conectar à sala.');
    error.status = response.status;
    error.code = data?.code;
    throw error;
  }
  const clockOffset = Number.isFinite(data.serverTime) ? data.serverTime - (sentAt + receivedAt) / 2 : 0;
  return { data, etag: response.headers.get('etag'), clockOffset };
}

let initialRoom;

function createRoom(demo, accountId, sessionToken) {
  return request('/api/rooms', { sessionToken, body: { name: demo ? 'Resenha de teste' : 'Resenha Draft', demo } }).then(({ data }) => {
    const { roomId: id, token } = data;
    if (token) localStorage.setItem(scoped(localTokenKey(id), accountId), token);
    localStorage.setItem(scoped(demo ? demoKey : homeKey, accountId), id);
    return { id, token };
  });
}

export async function listJoinedRooms(sessionToken, signal) {
  const { data } = await request('/api/rooms', { sessionToken, signal });
  return data.rooms;
}

export function useRoom({ accountId, sessionToken, entry } = {}) {
  const passwordRoom = Boolean(entry);
  const [location, setLocation] = useState(() => entry ? { id: entry.id, token: entry.token } : readLocation(accountId));
  const [snapshot, setSnapshot] = useState(null);
  const [connectionError, setConnectionError] = useState('');
  const [accessNote, setAccessNote] = useState('');
  const [switching, setSwitching] = useState(false);
  const [accessExpired, setAccessExpired] = useState(false);
  const current = useRef(location);
  const session = useRef(sessionToken);
  session.current = sessionToken;
  const activeRequest = useRef(0);
  const live = snapshot?.room.status === 'live';

  const switchTo = useCallback((next, replace = false) => {
    current.current = next;
    activeRequest.current += 1;
    setSnapshot(null);
    setConnectionError('');
    setAccessNote('');
    setLocation(next);
    if (next && !accountId) localStorage.setItem(activeKey, next.id);
    const url = next ? roomUrl(next.id) : accountId ? '/salas-antigas' : '/';
    if (replace) window.history.replaceState(null, '', url);
    else window.history.pushState(null, '', url);
  }, [accountId]);

  useEffect(() => {
    if (passwordRoom) return;
    function onPop() {
      const next = readLocation(accountId);
      if (next?.id !== current.current?.id || next?.token !== current.current?.token) switchTo(next, true);
    }
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [accountId, switchTo, passwordRoom]);

  useEffect(() => {
    if (location || accountId || passwordRoom) return;
    let ignore = false;
    initialRoom ||= createRoom(false).finally(() => { initialRoom = null; });
    initialRoom.then((next) => {
      if (!ignore && !current.current) switchTo(next, true);
    }).catch((error) => {
      if (!ignore) setConnectionError(error.message);
    });
    return () => { ignore = true; };
  }, [accountId, location, switchTo, passwordRoom]);

  const accept = useCallback(({ data, clockOffset }) => {
    if (!data || data.room.id !== current.current?.id) return;
    setSnapshot((previous) => previous?.revision > data.revision ? previous : { ...data, clockOffset });
    setConnectionError('');
  }, []);

  useEffect(() => {
    if (!location) return;
    const controller = new AbortController();
    let etag;
    let timer;

    async function refresh() {
      const requestNumber = activeRequest.current;
      try {
        const result = await request('/api/rooms/' + location.id, {
          token: location.token, sessionToken: session.current, signal: controller.signal, etag,
        });
        if (!controller.signal.aborted && requestNumber === activeRequest.current) {
          etag = result.etag;
          if (result.data) accept(result);
          else setConnectionError('');
        }
      } catch (error) {
        if (!controller.signal.aborted && requestNumber === activeRequest.current) {
          if (passwordRoom && (error.status === 404 || ['ROOM_SESSION_REQUIRED', 'ROOM_SESSION_INVALID'].includes(error.code))) {
            setSnapshot(null);
            setConnectionError(error.message);
            setAccessExpired(true);
            controller.abort();
            return;
          }
          const rejectedInvite = ['INVITE_INVALID', 'INVITE_CLAIMED', 'ROOM_ROLE_CONFLICT'].includes(error.code) ||
            (!accountId && error.status === 401);
          if (rejectedInvite && location.token) {
            const invite = scoped(inviteKey(location.id), accountId);
            const owner = scoped(localTokenKey(location.id), accountId);
            if (sessionStorage.getItem(invite) === location.token) sessionStorage.removeItem(invite);
            if (localStorage.getItem(owner) === location.token) localStorage.removeItem(owner);
            if (accountId) localStorage.setItem(scoped('resenha:discard-legacy:' + location.id, accountId), '1');
            const token = savedToken(location.id, accountId);
            switchTo({ id: location.id, token }, true);
            setAccessNote(error.message);
          } else {
            setConnectionError(error.message);
          }
        }
      } finally {
        if (!controller.signal.aborted) {
          const interval = live && !document.hidden ? 450 : document.hidden && !live ? 3500 : 1250;
          timer = setTimeout(refresh, interval);
        }
      }
    }

    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [accountId, location, accept, switchTo, live, passwordRoom]);

  const act = useCallback(async (body) => {
    const from = current.current;
    if (!from) return;
    activeRequest.current += 1;
    const result = await request('/api/rooms/' + from.id + '/actions', { token: from.token, sessionToken: session.current, body });
    if (from === current.current) accept(result);
    return result.data;
  }, [accept]);

  const openRoom = useCallback(async (mode) => {
    setSwitching(true);
    try {
      const key = mode === 'demo' ? demoKey : mode === 'home' ? homeKey : '';
      const saved = key && localStorage.getItem(scoped(key, accountId));
      const token = saved && savedToken(saved, accountId);
      if (saved && (token || accountId)) {
        try {
          await request('/api/rooms/' + saved, { token, sessionToken: session.current });
          switchTo({ id: saved, token });
          return;
        } catch (error) {
          if (error.status !== 404 && !['INVITE_CLAIMED', 'INVITE_INVALID'].includes(error.code)) throw error;
          localStorage.removeItem(scoped(localTokenKey(saved), accountId));
        }
      }
      switchTo(await createRoom(mode === 'demo' || mode === 'fresh-demo', accountId, session.current));
    } finally {
      setSwitching(false);
    }
  }, [accountId, switchTo]);

  function enterRoom(value) {
    const input = value.trim();
    const url = new URL(/^[0-9a-hjkmnp-tv-z]{8}$/i.test(input) ? '/sala/' + input : input, window.location.origin);
    const match = url.pathname.match(roomPath);
    if (url.origin !== window.location.origin || !match) throw new Error('Informe o código da sala ou um convite do Resenha Draft.');
    const id = match[1].toUpperCase();
    const invite = new URLSearchParams(url.hash.slice(1)).get('convite');
    if (invite) sessionStorage.setItem(scoped(inviteKey(id), accountId), invite);
    switchTo({ id, token: savedToken(id, accountId) });
  }

  return { snapshot, token: location?.token, act, connectionError, accessNote, accessExpired, openRoom, switching, enterRoom,
    inRoom: Boolean(location), leaveRoom: () => switchTo(null) };
}
