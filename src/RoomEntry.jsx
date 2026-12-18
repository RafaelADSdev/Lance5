import { useCallback, useEffect, useRef, useState } from 'react';
import { RoomPortal } from './RoomPortal.jsx';
import { request, roomPath, roomUrl } from './room.js';

const storageKey = 'resenha:room-access';
const demoReturnKey = 'resenha:demo-return';

function loadEntries() {
  try {
    const entries = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    return entries && typeof entries === 'object' && !Array.isArray(entries) ? entries : {};
  } catch {
    return {};
  }
}

function currentRoute() {
  const id = window.location.pathname.match(roomPath)?.[1].toUpperCase();
  return {
    id,
    legacy: window.location.pathname === '/salas-antigas',
    invite: id ? new URLSearchParams(window.location.hash.slice(1)).get('entrada') : null,
  };
}

export function RoomEntry({ renderRoom, renderLegacy }) {
  const [route, setRoute] = useState(currentRoute);
  const [entries, setEntries] = useState(loadEntries);
  const [lookup, setLookup] = useState(null);
  const [tab, setTab] = useState('create');
  const [directory, setDirectory] = useState({ rooms: null, error: '' });
  const [directoryRequest, refreshDirectory] = useState(0);
  const entriesRef = useRef(entries);
  const entry = route.id ? entries[route.id] : null;
  const quickInvite = route.invite !== null;
  const resolved = lookup?.id === route.id ? lookup : null;
  const portalHome = !route.id && !route.legacy;

  const storeEntries = useCallback((next) => {
    entriesRef.current = next;
    setEntries(next);
    localStorage.setItem(storageKey, JSON.stringify(next));
  }, []);

  function navigate(url, replace = false) {
    if (new URL(url, window.location.origin).href !== window.location.href) {
      if (replace) window.history.replaceState(null, '', url);
      else window.history.pushState(null, '', url);
    }
    setRoute(currentRoute());
  }

  function home(initialTab = 'create') {
    setTab(initialTab === 'join' ? 'join' : 'create');
    navigate('/');
  }

  function open(id, replace = false) {
    navigate(roomUrl(id), replace);
  }

  useEffect(() => {
    const onPop = () => { setTab('create'); setRoute(currentRoute()); };
    window.addEventListener('popstate', onPop);
    window.addEventListener('hashchange', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('hashchange', onPop);
    };
  }, []);

  useEffect(() => {
    const { id } = route;
    const previous = id && entriesRef.current[id];
    if (previous && !previous.demo) {
      storeEntries({ ...entriesRef.current, [id]: { ...previous, lastOpenedAt: Date.now() } });
    }
  }, [route.id, storeEntries]);

  useEffect(() => {
    if (!route.id || entry || route.legacy || quickInvite) return;
    const controller = new AbortController();
    request('/api/rooms/' + route.id + '/access', { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setLookup({ id: route.id, mode: data.mode, name: data.name });
    }).catch((error) => {
      if (!controller.signal.aborted) setLookup({ id: route.id, error: error.message });
    });
    return () => controller.abort();
  }, [route.id, route.legacy, Boolean(entry), quickInvite]);

  useEffect(() => {
    if (!portalHome) return;
    const controller = new AbortController();
    setDirectory((previous) => ({ rooms: previous.rooms, error: '', loading: true }));
    request('/api/open-rooms', { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setDirectory({ rooms: data.rooms, error: '', loading: false });
    }).catch(() => {
      if (!controller.signal.aborted) setDirectory({ rooms: null, error: 'Não foi possível listar as salas abertas.', loading: false });
    });
    return () => controller.abort();
  }, [portalHome, directoryRequest]);

  const updateEntry = useCallback((details) => {
    const previous = entriesRef.current[details.id];
    if (previous && (previous.name !== details.name || previous.role !== details.role || previous.demo !== details.demo)) {
      storeEntries({ ...entriesRef.current, [details.id]: { ...previous, ...details } });
    }
    const activeRoute = currentRoute();
    if (activeRoute.id === details.id && activeRoute.invite !== null) {
      window.history.replaceState(null, '', roomUrl(details.id));
      setRoute(currentRoute());
    }
  }, [storeEntries]);

  function remember(data, details, replace = false) {
    const item = { id: data.roomId, token: data.token, ...details };
    storeEntries({ ...entriesRef.current, [item.id]: item });
    open(item.id, replace);
  }

  async function create(body) {
    const { data } = await request('/api/password-rooms', { body });
    remember(data, { name: body.name, role: 'organizer', demo: false });
  }

  async function join({ roomId, password, ...registration }) {
    const id = String(roomId ?? '').trim().toUpperCase();
    if (!roomPath.test('/sala/' + id)) throw new Error('Informe o código de 8 caracteres da sala.');
    const fromInvite = quickInvite && route.id === id;
    const knownAccess = resolved?.id === id && resolved.mode ? resolved : null;
    const access = fromInvite ? null : knownAccess ?? (await request('/api/rooms/' + id + '/access')).data;
    if (access?.mode === 'legacy') {
      open(id);
      return;
    }
    if (access?.mode === 'password' && !password?.trim()) {
      const error = new Error('Informe a senha desta sala.');
      error.code = 'ROOM_PASSWORD_REQUIRED';
      throw error;
    }

    const body = {
      ...registration,
      ...(fromInvite && { invite: route.invite }),
      ...(access?.mode === 'password' && { password }),
    };
    const { data } = await request('/api/rooms/' + id + '/join', { body });
    remember(data, { name: access?.name ?? 'Sala ' + id, role: registration.spectator ? 'spectator' : 'player', demo: false }, fromInvite);
  }

  function rejoin(id) {
    const next = { ...entriesRef.current };
    delete next[id];
    setLookup(null);
    storeEntries(next);
  }

  function returnFromDemo() {
    const previous = sessionStorage.getItem(demoReturnKey);
    if (previous && entriesRef.current[previous]) open(previous);
    else home();
  }

  if (route.legacy || (!quickInvite && !entry && resolved?.mode === 'legacy')) return renderLegacy({ onPortal: home });
  if (entry) return renderRoom({ entry, onRooms: home, onReturnFromDemo: returnFromDemo, onRejoin: rejoin, onSnapshot: updateEntry });
  const recentRooms = Object.values(entries).reverse().filter((item) => !item.demo)
    .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))
    .map(({ id, name, role }) => ({ id, name, role }));
  return <RoomPortal key={route.id ? route.id + (quickInvite ? ':convite' : '') : tab} roomId={route.id} quickInvite={quickInvite} rooms={recentRooms}
    roomAccess={resolved?.mode ? resolved : undefined} openRooms={directory.rooms} openRoomsError={directory.error} openRoomsLoading={Boolean(directory.loading)}
    onRefreshOpenRooms={() => refreshDirectory((count) => count + 1)} initialTab={tab} onCreate={create} onJoin={join}
    onOpen={open} onHome={home} onLegacy={() => navigate('/salas-antigas')} error={quickInvite ? undefined : resolved?.error} />;
}
