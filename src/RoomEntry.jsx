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
  return {
    id: window.location.pathname.match(roomPath)?.[1].toUpperCase(),
    legacy: window.location.pathname === '/salas-antigas',
  };
}

export function RoomEntry({ renderRoom, renderLegacy }) {
  const [route, setRoute] = useState(currentRoute);
  const [entries, setEntries] = useState(loadEntries);
  const [lookup, setLookup] = useState(null);
  const [tab, setTab] = useState('create');
  const entriesRef = useRef(entries);
  const entry = route.id ? entries[route.id] : null;
  const resolved = lookup?.id === route.id ? lookup : null;

  const storeEntries = useCallback((next) => {
    entriesRef.current = next;
    setEntries(next);
    localStorage.setItem(storageKey, JSON.stringify(next));
  }, []);

  function navigate(url) {
    if (new URL(url, window.location.origin).href !== window.location.href) window.history.pushState(null, '', url);
    setRoute(currentRoute());
  }

  function home(initialTab = 'create') {
    setTab(initialTab === 'join' ? 'join' : 'create');
    navigate('/');
  }

  function open(id) {
    navigate(roomUrl(id));
  }

  useEffect(() => {
    const onPop = () => { setTab('create'); setRoute(currentRoute()); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    const { id } = route;
    const previous = id && entriesRef.current[id];
    if (previous && !previous.demo) {
      storeEntries({ ...entriesRef.current, [id]: { ...previous, lastOpenedAt: Date.now() } });
    }
  }, [route.id, storeEntries]);

  useEffect(() => {
    if (!route.id || entry || route.legacy) return;
    const controller = new AbortController();
    request('/api/rooms/' + route.id + '/access', { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setLookup({ id: route.id, mode: data.mode });
    }).catch((error) => {
      if (!controller.signal.aborted) setLookup({ id: route.id, error: error.message });
    });
    return () => controller.abort();
  }, [route.id, route.legacy, Boolean(entry)]);

  const updateEntry = useCallback((details) => {
    const previous = entriesRef.current[details.id];
    if (previous && (previous.name !== details.name || previous.role !== details.role || previous.demo !== details.demo)) {
      storeEntries({ ...entriesRef.current, [details.id]: { ...previous, ...details } });
    }
  }, [storeEntries]);

  function remember(data, details) {
    const item = { id: data.roomId, token: data.token, ...details };
    storeEntries({ ...entriesRef.current, [item.id]: item });
    open(item.id);
  }

  async function create(body) {
    const { data } = await request('/api/password-rooms', { body });
    remember(data, { name: body.name, role: 'organizer', demo: body.demo === true });
  }

  async function join({ roomId, ...body }) {
    const id = String(roomId ?? '').trim().toUpperCase();
    if (!roomPath.test('/sala/' + id)) throw new Error('Informe o código de 8 caracteres da sala.');
    const { data: roomAccess } = await request('/api/rooms/' + id + '/access');
    if (roomAccess.mode === 'legacy') {
      open(id);
      return;
    }
    const { data } = await request('/api/rooms/' + id + '/join', { body });
    remember(data, { name: 'Sala ' + id, role: body.spectator ? 'spectator' : 'player', demo: false });
  }

  function rejoin(id) {
    const next = { ...entriesRef.current };
    delete next[id];
    setLookup({ id, mode: 'password' });
    storeEntries(next);
  }

  async function switchRoom(mode, room) {
    if (mode === 'new') {
      home('create');
      return;
    }
    if (mode === 'home') {
      const previous = sessionStorage.getItem(demoReturnKey);
      if (previous && entriesRef.current[previous]) open(previous);
      else home();
      return;
    }
    if (!room.demo) sessionStorage.setItem(demoReturnKey, room.id);
    const demo = mode === 'demo' && Object.values(entriesRef.current).findLast((item) => item.demo && item.role === 'organizer');
    if (demo) open(demo.id);
    else await create({ name: 'Resenha de teste', nick: room.organizerNick || 'Organizador', password: crypto.randomUUID(), demo: true });
  }

  if (route.legacy || (!entry && resolved?.mode === 'legacy')) return renderLegacy({ onPortal: home });
  if (entry) return renderRoom({ entry, onRooms: home, onRoomSwitch: switchRoom, onRejoin: rejoin, onSnapshot: updateEntry });
  const recentRooms = Object.values(entries).reverse().filter((item) => !item.demo)
    .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))
    .map(({ id, name, role }) => ({ id, name, role }));
  return <RoomPortal key={route.id ?? tab} roomId={route.id} rooms={recentRooms}
    initialTab={tab} onCreate={create} onJoin={join} onOpen={open} onHome={home} onLegacy={() => navigate('/salas-antigas')} error={resolved?.error} />;
}
