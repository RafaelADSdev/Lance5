import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, ChevronDown, CircleAlert, Clock3, Coins, Copy, Crown, FlaskConical, Gavel, Link2, LoaderCircle,
  LogOut, Pencil, Plus, Radio, RotateCcw, Shield, Shuffle, Swords, Trophy, UserRound, Users, X,
} from 'lucide-react';
import { Auction } from './Auction.jsx';
import { AuthProvider, AuthScreen, useAuth } from './Auth.jsx';
import { PlayerDialog, PlayersView, TeamsView } from './Roster.jsx';
import { listJoinedRooms, roomUrl, useRoom } from './room.js';

const tabs = [
  { id: 'auction', label: 'Sala de leilão', icon: Gavel, description: 'Monte os times da resenha, um lance de cada vez.' },
  { id: 'players', label: 'Jogadores', icon: Users, description: 'Cadastre a galera, indique as rotas e escolha os capitães.' },
  { id: 'teams', label: 'Times', icon: Shield, description: 'Veja as escalações e o saldo de cada capitão.' },
];

const statusLabels = { setup: 'Em preparação', live: 'Leilão ao vivo', complete: 'Leilão encerrado' };

function Brand({ onClick }) {
  return (
    <button className="brand" onClick={onClick} aria-label="Resenha Draft, sala de leilão">
      <span className="brand-mark"><Swords size={22} strokeWidth={2.7} /></span>
      <span className="brand-type">RESENHA <em>DRAFT</em><small>LEAGUE OF LEGENDS</small></span>
    </button>
  );
}

function Header({ room, viewer, tab, setTab, onInvite, onRename, onNew, user, onRooms, onSignOut }) {
  const menu = useRef(null);
  const accountMenu = useRef(null);
  const organizer = viewer?.role === 'organizer';
  return (
    <header className="top-bar">
      <div className="top-inner">
        <Brand onClick={() => setTab('auction')} />
        {room && (
          <nav className="top-nav" aria-label="Navegação principal">
            {tabs.map(({ id, label, icon: Icon }) => <button key={id} className={id === tab ? 'selected' : ''} aria-current={id === tab ? 'page' : undefined} onClick={() => setTab(id)}><Icon size={17} />{label}</button>)}
          </nav>
        )}
        {(room || user) && (
          <div className="top-actions">
            {organizer ? <details className="room-menu" ref={menu}>
              <summary title={room.name} aria-label={'Opções da sala ' + room.id}><span className="room-code"><Radio size={14} /> {room.id}</span><ChevronDown size={14} /></summary>
              <div className="room-dropdown">
                <strong>{room.name}</strong>
                <button onClick={() => { menu.current.open = false; onRename(); }}><Pencil size={16} /> Renomear sala</button>
                <button onClick={() => { menu.current.open = false; onNew(); }}><Plus size={16} /> Nova sala</button>
              </div>
            </details> : room && <span className="room-code spectator-code"><Radio size={14} /> {room.id}</span>}
            {room && <button className="button primary invite-button" aria-label="Convidar" onClick={onInvite}><Link2 size={17} /><span>Convidar</span></button>}
            {user && <details className="room-menu account-menu" ref={accountMenu}>
              <summary aria-label="Minha conta" title="Minha conta"><UserRound size={17} /></summary>
              <div className="room-dropdown">
                <strong>{user.email}</strong>
                <button onClick={() => { accountMenu.current.open = false; onRooms(); }}><Users size={16} /> Minhas salas</button>
                <button onClick={() => { accountMenu.current.open = false; onSignOut(); }}><LogOut size={16} /> Sair</button>
              </div>
            </details>}
          </div>
        )}
      </div>
    </header>
  );
}

function ShellDialog({ title, onClose, children }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);

  return (
    <dialog className="shell-dialog" ref={dialog} aria-label={title} onCancel={onClose} onClick={(event) => { if (event.target === dialog.current) onClose(); }}>
      <div className="dialog-card">
        <header><h2>{title}</h2><button className="icon-button" type="button" aria-label="Fechar" onClick={onClose}><X size={21} /></button></header>
        {children}
      </div>
    </dialog>
  );
}

async function copyLink(text) {
  if (navigator.clipboard) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* Try copying from a selection. */ }
  }
  const field = document.createElement('textarea');
  field.value = text;
  field.className = 'clipboard-field';
  (document.querySelector('dialog[open]') ?? document.body).append(field);
  field.select();
  let copied = false;
  try { copied = document.execCommand('copy'); } finally { field.remove(); }
  return copied;
}

function Invites({ room, invites, onClose }) {
  const [copied, setCopied] = useState('');
  const [manual, setManual] = useState(null);
  const links = [{ id: 'spectator', label: 'Espectadores', caption: 'Acompanham os lances e as escalações', icon: Users, url: roomUrl(room.id) }];

  if (invites?.captains) {
    for (const player of room.players.filter((person) => person.captain)) {
      const token = invites.captains[player.id];
      if (token) links.push({ id: player.id, label: player.nick, caption: 'Capitão · pode dar lances pelo time', icon: Crown, url: roomUrl(room.id, token) });
    }
  }

  async function copy(link) {
    if (await copyLink(link.url).catch(() => false)) {
      setManual(null);
      setCopied(link.id);
    } else {
      setManual(link);
    }
  }

  return (
    <ShellDialog title="Convidar para a sala" onClose={onClose}>
      <p className="dialog-description">Envie um link a cada capitão e compartilhe o acesso de espectador com quem quiser acompanhar.</p>
      <ul className="invite-links">
        {links.map((link) => <li key={link.id}><link.icon size={19} /><div><strong>{link.label}</strong><small>{link.caption}</small></div><button className="button secondary compact" aria-label={'Copiar link de ' + link.label} onClick={() => void copy(link)}><Copy size={15} />{copied === link.id ? 'Copiado' : 'Copiar link'}</button></li>)}
      </ul>
      {manual && <label className="field">Link de {manual.label}<input value={manual.url} readOnly autoFocus onFocus={(event) => event.target.select()} /></label>}
      {['localhost', '127.0.0.1'].includes(window.location.hostname) && <p className="dialog-hint"><CircleAlert size={16} /> Este endereço é local. Abra a sala por um endereço acessível aos convidados para compartilhar.</p>}
    </ShellDialog>
  );
}

function Rules() {
  return <div className="rules-strip" aria-label="Regras do leilão">
    <div><Shuffle size={19} /><span><strong>Fila aleatória</strong><small>Sorteada ao iniciar</small></span></div>
    <div><Clock3 size={19} /><span><strong>10 segundos</strong><small>Reinicia a cada lance</small></span></div>
    <div><Coins size={19} /><span><strong>25 moedas</strong><small>Por capitão</small></span></div>
    <div><Users size={19} /><span><strong>5 por time</strong><small>Capitão + 4 jogadores</small></span></div>
  </div>;
}

function RoomLobby({ sessionToken, switching, onCreate, onEnter }) {
  const [rooms, setRooms] = useState(null);
  const [error, setError] = useState('');
  const [invite, setInvite] = useState('');
  const roles = { organizer: 'Organizador', captain: 'Capitão' };

  useEffect(() => {
    const controller = new AbortController();
    listJoinedRooms(sessionToken, controller.signal)
      .then((result) => { if (!controller.signal.aborted) { setRooms(result); setError(''); } })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [sessionToken]);

  return (
    <>
      <div className="page-heading">
        <div><h1>Minhas salas</h1><p className="page-description">Crie um leilão ou entre pelo convite da sua resenha.</p></div>
        <button className="button primary" disabled={switching} onClick={onCreate}><Plus size={17} /> Criar sala</button>
      </div>
      <div className="room-lobby">
        <section className="panel lobby-list" aria-labelledby="my-rooms">
          <div className="panel-head"><div className="section-name"><div className="section-icon"><Gavel size={17} /></div><h2 id="my-rooms">Suas salas</h2></div></div>
          {error ? <p className="lobby-state" role="alert">{error}</p> : rooms === null ? <p className="lobby-state" role="status">Carregando suas salas…</p> :
            rooms.length ? <ul>{rooms.map((item) => <li key={item.id}><button onClick={() => onEnter(item.id)}>
              <span><strong>{item.name}</strong><small>{roles[item.role] ?? 'Espectador'} · {statusLabels[item.status]}</small></span><ArrowRight size={17} />
            </button></li>)}</ul> : <p className="lobby-state">As salas que você criar ou vincular à sua conta aparecem aqui.</p>}
        </section>
        <section className="panel" aria-labelledby="join-room">
          <div className="panel-head"><div className="section-name"><div className="section-icon"><Link2 size={17} /></div><h2 id="join-room">Entrar em uma sala</h2></div></div>
          <form className="lobby-form" onSubmit={(event) => { event.preventDefault(); onEnter(invite); }}>
            <label className="field">Código ou link de convite<input autoComplete="off" spellCheck={false} placeholder="Cole o convite aqui" value={invite} onChange={(event) => setInvite(event.target.value)} required /></label>
            <button className="button primary" disabled={!invite.trim()}>Entrar na sala <ArrowRight size={17} /></button>
          </form>
        </section>
      </div>
    </>
  );
}

function DraftApp({ auth }) {
  const sessionToken = auth.session?.access_token;
  const user = auth.user;
  const { snapshot, token, act, connectionError, accessNote, openRoom, switching, inRoom, enterRoom, leaveRoom } = useRoom({ accountId: user?.id, sessionToken });
  const [tab, setTab] = useState('auction');
  const [modal, setModal] = useState(null);
  const [player, setPlayer] = useState(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const room = snapshot?.room;
  const viewer = snapshot?.viewer;
  const page = tabs.find((item) => item.id === tab);

  useEffect(() => { document.title = (user && !inRoom ? 'Minhas salas' : page.label) + ' • Resenha Draft'; }, [inRoom, page, user]);

  function edit(p) {
    setPlayer(p);
    setModal('player');
  }

  function navigate(next) {
    setNotice('');
    setTab(next);
  }

  function showRooms() {
    setModal(null);
    navigate('auction');
    leaveRoom();
  }

  function joinRoom(value) {
    setNotice('');
    try {
      enterRoom(value);
      setTab('auction');
    } catch (error) {
      setNotice(error.message);
    }
  }

  async function action(payload) {
    setBusy(true);
    setNotice('');
    try { return await act(payload); }
    catch (error) { setNotice(error.message); return null; }
    finally { setBusy(false); }
  }

  async function switchRoom(mode) {
    setNotice('');
    try {
      await openRoom(mode);
      setModal(null);
      setTab('auction');
    } catch (error) { setNotice(error.message); }
  }

  function auctionPlayers() {
    if (!room.players.length) edit(null);
    else navigate('players');
  }

  async function savePlayer(data) {
    const saved = await act({ type: 'upsertPlayer', player: data });
    setModal(null);
    setTab('players');
    if (data.riotId && saved) {
      const riotId = data.riotId.toLowerCase().split('#').map((part) => part.trim()).join('#');
      const profile = saved.room.players.find((entry) => entry.id === data.id || entry.riotId?.toLowerCase() === riotId);
      if (profile) void fetch('/api/rooms/' + saved.room.id + '/players/' + profile.id + '/opgg', {
        headers: sessionToken ? { 'X-Resenha-Session': sessionToken } : undefined,
      }).catch(() => {});
    }
  }

  return (
    <>
      <Header room={room} viewer={viewer} tab={tab} setTab={navigate} onInvite={() => setModal('invite')} onRename={() => { setName(room.name); setModal('rename'); }} onNew={() => setModal('new')} user={user} onRooms={showRooms} onSignOut={() => void auth.signOut().catch((error) => setNotice(error.message))} />
      <main className="page-shell" id="main">
        {room ? <>
          <div className="page-heading">
            <div>
              <p className="eyebrow"><Trophy size={14} /> {room.name}</p>
              <h1>{page.label}</h1>
              <p className="page-description">{page.description}</p>
            </div>
            <div className="heading-actions">
              {room.demo && room.status === 'complete' && viewer.role === 'organizer' && <button className="button secondary compact" disabled={switching} onClick={() => void switchRoom('fresh-demo')}><RotateCcw size={16} /> Reiniciar demonstração</button>}
              {room.demo && <button className="button secondary compact" disabled={switching} onClick={() => void switchRoom('home')}><ArrowLeft size={16} /> Voltar à minha sala</button>}
              {!room.demo && viewer.role === 'organizer' && room.status === 'setup' && tab === 'auction' && <button className="button demo-button compact" disabled={switching} onClick={() => void switchRoom('demo')}><FlaskConical size={15} /> Ver demonstração</button>}
              {viewer.role !== 'organizer' && <span className="viewer-badge"><UserRound size={15} /> {viewer.role === 'captain' ? 'Capitão' : 'Espectador'}</span>}
              <span className={'status status-' + room.status}><span aria-hidden="true" />{statusLabels[room.status]}</span>
            </div>
          </div>
          {room.demo && <div className="connection-note demo-note"><FlaskConical size={17} /> Esta é uma sala de demonstração com jogadores fictícios.</div>}
          {accessNote && <div className="connection-note" role="status"><CircleAlert size={17} /> {accessNote}</div>}
          {connectionError && <div className="connection-note" role="status"><CircleAlert size={17} /> Conexão interrompida. Tentando reconectar.</div>}
          {tab === 'auction' && <><Auction room={room} clockOffset={snapshot.clockOffset} viewer={viewer} onAdd={auctionPlayers} onTeams={() => navigate('teams')} onAction={action} busy={busy} /><Rules /></>}
          {tab === 'players' && <PlayersView room={room} viewer={viewer} sessionToken={sessionToken} onEdit={edit} onRemove={(id) => act({ type: 'removePlayer', id })} />}
          {tab === 'teams' && <TeamsView room={room} />}
        </> : user && !inRoom ? (
          <RoomLobby sessionToken={sessionToken} switching={switching} onCreate={() => void switchRoom('new')} onEnter={joinRoom} />
        ) : (
          <div className="boot panel">
            {connectionError ? <><CircleAlert size={29} /><h1>Sala indisponível</h1><p>{connectionError}</p><button className="button primary" disabled={switching} onClick={() => user ? showRooms() : void switchRoom('home')}>{user ? 'Voltar às minhas salas' : 'Abrir minha sala'}</button></> : <><LoaderCircle className="spinner" size={27} /><h1>Carregando a sala</h1></>}
          </div>
        )}
      </main>
      <footer className="site-footer"><div><span className="footer-brand"><Swords size={16} /> RESENHA DRAFT</span><span>Projeto da comunidade, sem afiliação à Riot Games.</span></div></footer>
      {notice && <div className="notice" role="alert"><CircleAlert size={18} /> <span>{notice}</span><button className="icon-button" onClick={() => setNotice('')} aria-label="Dispensar aviso"><X size={17} /></button></div>}
      {room && modal === 'invite' && <Invites room={room} invites={snapshot?.invites} onClose={() => setModal(null)} />}
      {room && modal === 'rename' && (
        <ShellDialog title="Renomear sala" onClose={() => setModal(null)}>
          <form className="dialog-form" onSubmit={async (event) => { event.preventDefault(); if (await action({ type: 'rename', name: name.trim() })) setModal(null); }}>
            <label className="field">Nome da sala<input autoFocus required maxLength={60} value={name} onChange={(event) => setName(event.target.value)} /></label>
            <button className="button primary" disabled={busy || !name.trim()}>Salvar nome</button>
            {notice && <p className="form-error" role="alert">{notice}</p>}
          </form>
        </ShellDialog>
      )}
      {room && modal === 'new' && (
        <ShellDialog title="Criar nova sala" onClose={() => setModal(null)}>
          <p className="dialog-description">A nova sala começa vazia. Você pode voltar para a sala anterior pelo botão Voltar do navegador ou pelo endereço dela.</p>
          <button className="button primary" disabled={switching} onClick={() => void switchRoom('new')}><Plus size={17} /> Criar sala</button>
          {notice && <p className="form-error" role="alert">{notice}</p>}
        </ShellDialog>
      )}
      {room && modal === 'player' && <PlayerDialog open existing={player} roomId={room.id} token={token} sessionToken={sessionToken} onClose={() => setModal(null)} onSave={savePlayer} />}
    </>
  );
}

function DraftAccess() {
  const auth = useAuth();
  if (auth.status === 'disabled' || auth.status === 'signedIn') return <DraftApp key={auth.user?.id ?? 'local'} auth={auth} />;
  return <AuthScreen auth={auth} />;
}

export function App() {
  return <AuthProvider><DraftAccess /></AuthProvider>;
}
