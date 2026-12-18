import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, Check, ChevronDown, CircleAlert, Clock3, Coins, Copy, Crown, DoorOpen, FlaskConical, Gavel, Link2, LoaderCircle,
  Lock, LogOut, MessageCircle, Pencil, Plus, Radio, Settings2, Share2, Shield, Shuffle, Trophy, UserRound, Users, X,
} from 'lucide-react';
import { paceOf } from '../server/auction-rules.mjs';
import { formatSummary, startingBalanceOf, teamCountOf, tournamentFormatOf } from '../server/tournament-format.mjs';
import { Auction } from './Auction.jsx';
import { AuthProvider, AuthScreen, useAuth } from './Auth.jsx';
import { BrandIdentity } from './BrandIdentity.jsx';
import { BRAND_NAME, brandTitle } from './brand.js';
import { Avatar, PlayerDialog, PlayersView, TeamsView } from './Roster.jsx';
import './invites.css';
import { RoomEntry } from './RoomEntry.jsx';
import { TournamentView } from './Tournament.jsx';
import { SettingsFields, formatProblemFor, roomSettings } from './RoomSettings.jsx';
import { listJoinedRooms, roomHeaders, roomInviteUrl, roomUrl, useRoom } from './room.js';

const tabs = [
  { id: 'auction', label: 'Sala de leilão', icon: Gavel, description: 'Ordem sorteada, lance livre: monte os times no leilão.' },
  { id: 'players', label: 'Jogadores', icon: Users, description: 'Cadastre a galera, indique as rotas e escolha os capitães.' },
  { id: 'teams', label: 'Times', icon: Shield, description: 'Veja as escalações e o saldo de cada capitão.' },
  { id: 'tournament', label: 'Jogos', icon: Trophy, description: 'Sorteie os confrontos: todos contra todos, e os 2 primeiros vão para a final.' },
];

const statusLabels = { setup: 'Em preparação', live: 'Leilão ao vivo', complete: 'Leilão encerrado' };
const viewerLabels = { captain: 'Capitão', player: 'Jogador', spectator: 'Espectador' };

function Brand({ onClick }) {
  return (
    <button type="button" className="brand" onClick={onClick} aria-label={BRAND_NAME + ', sala de leilão'}>
      <BrandIdentity />
    </button>
  );
}

function Header({ room, viewer, tab, setTab, onInvite, onRename, onSettings, onNew, user, passwordRoom, onRooms, onSignOut }) {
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
        {(room || user || passwordRoom) && (
          <div className="top-actions">
            {organizer ? <details className="room-menu" ref={menu}>
              <summary title={room.name} aria-label={'Opções da sala ' + room.id}><span className="room-code"><Radio size={14} /> {room.id}</span><ChevronDown size={14} /></summary>
              <div className="room-dropdown">
                <strong>{room.name}</strong>
                <button onClick={() => { menu.current.open = false; onRename(); }}><Pencil size={16} /> Renomear sala</button>
                <button onClick={() => { menu.current.open = false; onSettings(); }}><Settings2 size={16} /> Times, moedas e formato</button>
                <button onClick={() => { menu.current.open = false; onNew(); }}><Plus size={16} /> Nova sala</button>
              </div>
            </details> : room && <span className="room-code spectator-code"><Radio size={14} /> {room.id}</span>}
            {room && (!passwordRoom || !room.demo) && <button className="button secondary invite-button" aria-label="Convidar" onClick={onInvite}><Link2 size={17} /><span>Convidar</span></button>}
            {passwordRoom && <button className="icon-button account-menu rooms-shortcut" type="button" aria-label="Minhas salas" title="Minhas salas" onClick={() => onRooms()}><DoorOpen size={18} /></button>}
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

function ShellDialog({ title, onClose, children, className = '' }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);

  return (
    <dialog className={'shell-dialog ' + className} ref={dialog} aria-label={title} onCancel={onClose} onClick={(event) => { if (event.target === dialog.current) onClose(); }}>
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

function spacedCode(id) {
  return id.length === 8 ? id.slice(0, 4) + ' ' + id.slice(4) : id;
}

function inviteMessage(room, { link, joinInvite }) {
  const header = `Bora montar os times no ${BRAND_NAME}! Sala "${room.name || BRAND_NAME}".`;
  if (room.access !== 'password') return `${header}\nAcompanhe o leilão por aqui: ${link}`;
  if (room.visibility === 'open') return `${header}\nEntre pelo link: ${link}\nOu use o código ${room.id} em ${window.location.origin}`;
  if (joinInvite) return `${header}\nEntre pelo link (só pede nick e Riot ID): ${link}\nPelo código ${room.id}, peça a senha para o organizador.`;
  return `${header}\nCódigo da sala: ${room.id}\nLink: ${link}\nA senha eu mando separado.`;
}

function CopyButton({ id, copied, onCopy, label, ariaLabel, primary = false }) {
  const done = copied === id;
  return (
    <button className={'button compact ' + (primary ? 'primary' : 'secondary') + (done ? ' is-copied' : '')} type="button" aria-label={ariaLabel} onClick={onCopy}>
      {done ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
      <span aria-live="polite">{done ? 'Copiado' : label}</span>
    </button>
  );
}

function Invites({ room, invites, onClose }) {
  const [copied, setCopied] = useState('');
  const [manual, setManual] = useState(null);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const passwordRoom = room.access === 'password';
  const openRoom = room.visibility === 'open';
  const joinInvite = passwordRoom && invites?.join;
  const link = passwordRoom && joinInvite ? roomInviteUrl(room.id, joinInvite) : roomUrl(room.id);
  const message = inviteMessage(room, { link, joinInvite });
  const canShare = typeof navigator.share === 'function';
  const captains = invites?.captains
    ? room.players.filter((person) => person.captain && invites.captains[person.id])
    : [];
  const signedUp = room.players.length;

  async function copy(id, text, label) {
    if (await copyLink(text).catch(() => false)) {
      setManual(null);
      setCopied(id);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(''), 2500);
    } else {
      setManual({ label, text });
    }
  }

  async function share() {
    try { await navigator.share({ title: room.name || BRAND_NAME, text: message }); } catch { /* The user closed the share sheet. */ }
  }

  const description = !passwordRoom
    ? 'Mande um link para cada capitão e o link de espectador para quem quiser acompanhar.'
    : openRoom ? 'Sala aberta: quem tiver o link ou o código entra sem senha.'
      : joinInvite ? 'Quem recebe o link entra sem senha. Pelo código, a pessoa também precisa da senha da sala.'
        : 'Envie o código ou o link junto com a senha da sala.';

  return (
    <ShellDialog title="Convidar para a sala" onClose={onClose}>
      <p className="dialog-description">{description}</p>

      {passwordRoom && (
        <section className="invite-code" aria-label="Código da sala">
          <div className="invite-code__value">
            <span>Código da sala</span>
            <strong aria-label={room.id.split('').join(' ')}>{spacedCode(room.id)}</strong>
          </div>
          <span className={'invite-code__access' + (openRoom ? ' is-open' : '')}>
            {openRoom ? <><DoorOpen size={15} aria-hidden="true" /> Sem senha</> : <><Lock size={15} aria-hidden="true" /> Precisa da senha</>}
          </span>
          <CopyButton id="code" copied={copied} label="Copiar código" ariaLabel="Copiar código da sala" onCopy={() => void copy('code', room.id, 'Código da sala')} />
        </section>
      )}

      <section className="invite-link">
        <div className="invite-link__head">
          {passwordRoom ? <Link2 size={18} aria-hidden="true" /> : <Users size={18} aria-hidden="true" />}
          <span>
            <strong>{!passwordRoom ? 'Link de espectador' : joinInvite || openRoom ? 'Link de convite' : 'Link da sala'}</strong>
            <small>{!passwordRoom ? 'Acompanha os lances e as escalações' : joinInvite || openRoom ? 'Abre direto o cadastro: só pede nick, lane e Riot ID' : 'Abre o cadastro com o código preenchido'}</small>
          </span>
        </div>
        <div className="invite-link__row">
          <input className="invite-link__url" value={link} readOnly aria-label="Link" onFocus={(event) => event.target.select()} />
          <CopyButton id="link" copied={copied} primary label="Copiar link" ariaLabel="Copiar link" onCopy={() => void copy('link', link, 'Link')} />
        </div>
        <div className="invite-share" role="group" aria-label="Enviar convite">
          {canShare && <button className="button secondary compact" type="button" onClick={() => void share()}><Share2 size={15} aria-hidden="true" /> Compartilhar</button>}
          <a className="button secondary compact" href={'https://wa.me/?text=' + encodeURIComponent(message)} target="_blank" rel="noopener noreferrer">
            <MessageCircle size={15} aria-hidden="true" /> WhatsApp
          </a>
          <CopyButton id="message" copied={copied} label="Copiar mensagem" ariaLabel="Copiar mensagem de convite" onCopy={() => void copy('message', message, 'Mensagem')} />
        </div>
      </section>

      {captains.length > 0 && (
        <section className="invite-captains" aria-labelledby="invite-captains-heading">
          <h3 id="invite-captains-heading"><Crown size={15} aria-hidden="true" /> Links dos capitães</h3>
          <p>Cada link entra como capitão e dá lances pelo time. Envie só para a própria pessoa.</p>
          <ul>
            {captains.map((player) => (
              <li key={player.id}>
                <Avatar player={player} />
                <strong>{player.nick}</strong>
                <CopyButton id={player.id} copied={copied} label="Copiar link" ariaLabel={'Copiar link de ' + player.nick}
                  onCopy={() => void copy(player.id, roomUrl(room.id, invites.captains[player.id]), 'Link de ' + player.nick)} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {manual && <label className="field invite-manual">{manual.label}: copie manualmente<textarea value={manual.text} readOnly autoFocus rows={manual.text.includes('\n') ? 5 : 1} onFocus={(event) => event.target.select()} /></label>}

      {room.status === 'setup' && passwordRoom && (
        <p className="invite-count"><Users size={15} aria-hidden="true" /> {signedUp === 1 ? 'Só você na sala por enquanto' : `${signedUp} jogadores já entraram`}</p>
      )}
      {['localhost', '127.0.0.1'].includes(window.location.hostname) && <p className="dialog-hint"><CircleAlert size={16} /> Este endereço é local. Abra a sala por um endereço acessível aos convidados para compartilhar.</p>}
    </ShellDialog>
  );
}

function SettingsDialog({ room, busy, onSave, onClose }) {
  const captains = room.players.filter((player) => player.captain).length;
  const initial = roomSettings(room);
  const [value, setValue] = useState({ ...initial, teamCount: initial.teamCount ?? Math.max(captains, 2) });
  const [error, setError] = useState('');
  const draftLocked = room.status !== 'setup';
  const formatLocked = Boolean(room.tournament);

  async function save(event) {
    event.preventDefault();
    const problem = formatLocked ? '' : formatProblemFor(value);
    if (problem) { setError(problem); return; }
    const settings = {
      ...(draftLocked ? {} : { teamCount: value.teamCount, startingBalance: value.startingBalance }),
      ...(formatLocked ? {} : { tournament: value.tournament }),
    };
    if (!Object.keys(settings).length) { onClose(); return; }
    if (await onSave(settings)) onClose();
  }

  return (
    <ShellDialog title="Times, moedas e formato" onClose={onClose} className="settings-dialog">
      <form onSubmit={save}>
        <SettingsFields value={value} onChange={(next) => { setValue(next); setError(''); }} minimumTeams={captains}
          locks={{
            draft: draftLocked, format: formatLocked,
            draftReason: draftLocked ? 'O leilão já começou: o número de times e as moedas ficaram fixos.' : captains ? `A sala já tem ${captains} ${captains === 1 ? 'capitão' : 'capitães'}.` : '',
            formatReason: formatLocked ? 'Os jogos já foram sorteados. Cancele o sorteio na aba Jogos para mudar o formato.' : '',
          }} />
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="settings-dialog__actions">
          <button className="button secondary" type="button" onClick={onClose}>Cancelar</button>
          <button className="button primary" disabled={busy || (draftLocked && formatLocked)}>Salvar</button>
        </div>
      </form>
    </ShellDialog>
  );
}

function Rules({ room }) {
  const startingBalance = startingBalanceOf(room);
  const teamCount = teamCountOf(room);
  const pace = paceOf(room);
  return <div className="rules-strip" aria-label="Regras do leilão">
    <div><Shuffle size={19} /><span><strong>Ordem sorteada</strong><small>Qualquer capitão dá lance</small></span></div>
    <div><Clock3 size={19} /><span><strong>{pace.lotMs / 1000}s por lote</strong><small>Cada lance garante {pace.resetMs / 1000}s</small></span></div>
    <div><Coins size={19} /><span><strong>{startingBalance} moedas</strong><small>Por capitão</small></span></div>
    <div><Users size={19} /><span><strong>{teamCount ? `${teamCount} times de 5` : '5 por time'}</strong><small>Capitão + 4 jogadores</small></span></div>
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

function DraftApp({ auth, entry, onRooms, onReturnFromDemo, onRejoin, onSnapshot, onPortal }) {
  const sessionToken = auth?.session?.access_token;
  const user = auth?.user;
  const { snapshot, token, act, connectionError, accessNote, accessExpired, openHomeRoom, switching, inRoom, enterRoom, leaveRoom } = useRoom({ accountId: user?.id, sessionToken, entry });
  const [tab, setTab] = useState('auction');
  const [modal, setModal] = useState(null);
  const [player, setPlayer] = useState(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const content = useRef(null);
  const room = snapshot?.room;
  const viewer = snapshot?.viewer;
  const page = tabs.find((item) => item.id === tab);
  const pageDescription = tab === 'tournament' && room ? formatSummary(tournamentFormatOf(room), room.teams.length || teamCountOf(room)) + '.' : page.description;
  const liveAuction = tab === 'auction' && room?.status === 'live';

  useEffect(() => { document.title = brandTitle(user && !inRoom ? 'Minhas salas' : page.label); }, [inRoom, page, user]);
  useEffect(() => {
    if (room && viewer) onSnapshot?.({ id: room.id, name: room.name, role: viewer.role, demo: room.demo });
  }, [onSnapshot, room, viewer]);

  function edit(p) {
    setPlayer(p);
    setModal('player');
  }

  function navigate(next) {
    setNotice('');
    setTab(next);
  }

  function showRooms(initialTab) {
    setModal(null);
    navigate('auction');
    if (entry) onRooms(initialTab);
    else leaveRoom();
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

  async function returnHome() {
    setNotice('');
    try {
      if (entry) onReturnFromDemo();
      else await openHomeRoom();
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
        headers: roomHeaders(token, sessionToken),
      }).catch(() => {});
    }
  }

  return (
    <>
      <a className="skip-link" href="#main" onClick={(event) => { event.preventDefault(); content.current.focus(); }}>Ir para o conteúdo</a>
      <Header room={room} viewer={viewer} tab={tab} setTab={navigate} onInvite={() => setModal('invite')} onRename={() => { setName(room.name); setModal('rename'); }} onSettings={() => setModal('settings')} onNew={() => entry ? showRooms('create') : onPortal('create')} user={user} passwordRoom={Boolean(entry)} onRooms={showRooms} onSignOut={() => void auth.signOut().catch((error) => setNotice(error.message))} />
      <main className="page-shell" id="main" ref={content} tabIndex={-1}>
        {room ? <>
          <div className={'page-heading' + (liveAuction ? ' page-heading-live' : '')}>
            <div>
              <h1>{page.label}</h1>
              <div className="page-context">
                <p className="room-label"><Trophy size={14} aria-hidden="true" /> {room.name}</p>
                {!liveAuction && <p className="page-description">{pageDescription}</p>}
              </div>
            </div>
            <div className="heading-actions">
              {room.demo && <button className="button secondary compact" disabled={switching} onClick={() => void returnHome()}><ArrowLeft size={16} /> Voltar à minha sala</button>}
              {viewer.role !== 'organizer' && <span className="viewer-badge"><UserRound size={15} /> {viewerLabels[viewer.role]}</span>}
              <span className={'status status-' + room.status}><span aria-hidden="true" />{statusLabels[room.status]}</span>
            </div>
          </div>
          {room.demo && <div className="connection-note demo-note"><FlaskConical size={17} /> Esta é uma sala de demonstração com jogadores fictícios.</div>}
          {accessNote && <div className="connection-note" role="status"><CircleAlert size={17} /> {accessNote}</div>}
          {connectionError && <div className="connection-note" role="status"><CircleAlert size={17} /> Conexão interrompida. Tentando reconectar.</div>}
          {tab === 'auction' && <><Auction room={room} clockOffset={snapshot.clockOffset} viewer={viewer} token={token} sessionToken={sessionToken} onAdd={auctionPlayers} onRegister={() => edit(null)} onInvite={() => setModal('invite')} onTeams={() => navigate('teams')} onSettings={() => setModal('settings')} onAction={action} busy={busy} /><Rules room={room} /></>}
          {tab === 'players' && <PlayersView room={room} viewer={viewer} token={token} sessionToken={sessionToken} busy={busy} onEdit={edit}
            onSetCaptain={({ id, nick, riotId, lane, fill, captain }) => action({
              type: 'upsertPlayer', player: { id, nick, riotId, lane, fill, captain: !captain },
            })}
            onRemove={(id) => act({ type: 'removePlayer', id })} />}
          {tab === 'teams' && <TeamsView room={room} viewer={viewer} onSave={(team) => act({ type: 'upsertTeam', team })}
            onSwap={(playerIds) => action({ type: 'swapPlayers', playerIds })} />}
          {tab === 'tournament' && <TournamentView room={room} viewer={viewer} busy={busy} onAction={action} onSettings={() => setModal('settings')} />}
        </> : user && !inRoom ? (
          <RoomLobby sessionToken={sessionToken} switching={switching} onCreate={() => onPortal('create')} onEnter={joinRoom} />
        ) : (
          <div className="boot panel">
            {connectionError ? <><CircleAlert size={29} /><h1>Sala indisponível</h1><p>{connectionError}</p><button className="button primary" disabled={switching}
              onClick={() => accessExpired && entry ? onRejoin(entry.id) : user || entry ? showRooms() : void returnHome()}>
              {accessExpired && entry ? 'Entrar novamente' : user || entry ? 'Voltar às minhas salas' : 'Abrir minha sala'}</button></> : <><LoaderCircle className="spinner" size={27} /><h1>Carregando a sala</h1></>}
          </div>
        )}
      </main>
      <footer className="site-footer"><div><span className="footer-brand"><BrandIdentity /></span><span>Projeto da comunidade, sem patrocínio ou endosso da Riot Games. Ícones de rota © Riot Games.</span></div></footer>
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
      {room && modal === 'settings' && <SettingsDialog room={room} busy={busy} onClose={() => setModal(null)}
        onSave={(settings) => action({ type: 'updateSettings', settings })} />}
      {room && modal === 'player' && <PlayerDialog open existing={player} roomId={room.id} startingBalance={startingBalanceOf(room)} token={token} sessionToken={sessionToken} onClose={() => setModal(null)} onSave={savePlayer} />}
    </>
  );
}

function DraftAccess({ onPortal }) {
  const auth = useAuth();
  if (auth.status === 'disabled' || auth.status === 'signedIn') return <DraftApp key={auth.user?.id ?? 'local'} auth={auth} onPortal={onPortal} />;
  return <AuthScreen auth={auth} onBack={onPortal} />;
}

export function App() {
  return <RoomEntry renderRoom={(props) => <DraftApp key={props.entry.id} {...props} />}
    renderLegacy={({ onPortal }) => <AuthProvider><DraftAccess onPortal={onPortal} /></AuthProvider>} />;
}
