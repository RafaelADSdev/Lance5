import { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CircleAlert, Clock3, Coins, Eye, EyeOff, Gavel, Hash, History, Link2, LoaderCircle, LockKeyhole, Plus, Swords, Users } from 'lucide-react';
import { LaneSelect } from './lanes.jsx';
import './room-portal.css';

const roomRoles = { organizer: 'Organizador', captain: 'Capitão', player: 'Jogador', spectator: 'Espectador' };
const roomCodePattern = '[0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{8}';
const validRoomCode = new RegExp(`^${roomCodePattern}$`);
const passwordMinimum = 6;
const auctionRules = [
  { icon: Coins, title: '25 moedas', detail: 'Saldo de cada capitão' },
  { icon: Users, title: '5 por time', detail: 'Capitão e 4 jogadores' },
  { icon: Clock3, title: '10 segundos', detail: 'O relógio reinicia a cada lance' },
];

function PortalHero() {
  return (
    <section className="room-portal__hero" aria-labelledby="portal-heading">
      <div className="room-portal__billboard">
        <h1 id="portal-heading">Monte seu <em>time.</em></h1>
        <p className="room-portal__description">Reúna a galera e monte as equipes em um leilão de League of Legends.</p>
      </div>
      <ul className="room-portal__rules" aria-label="Regras do leilão">
        {auctionRules.map(({ icon: Icon, title, detail }) => (
          <li key={title}>
            <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
            <strong>{title}</strong>
            <span>{detail}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PasswordField({ creating, disabled, autoFocus = false }) {
  const [visible, setVisible] = useState(false);
  const id = useId();

  return (
    <div className="room-portal__field">
      <label htmlFor={id}>Senha da sala</label>
      <div className="room-portal__input-wrap">
        <LockKeyhole size={16} aria-hidden="true" />
        <input id={id} name="password" type={visible ? 'text' : 'password'} placeholder={creating ? `Pelo menos ${passwordMinimum} caracteres` : 'Sua senha'}
          autoComplete={creating ? 'new-password' : 'off'} minLength={creating ? passwordMinimum : undefined} maxLength={128} required disabled={disabled} autoFocus={autoFocus} />
        <button className="room-portal__eye" type="button" aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'} disabled={disabled} onClick={() => setVisible((previous) => !previous)}>
          {visible ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

function RegistrationFields({ disabled, creating = false, quickInvite = false }) {
  const [lane, setLane] = useState('');
  const [fill, setFill] = useState(false);
  const requiresRiotId = creating || quickInvite;
  const nickField = (
    <label className="room-portal__field">
      <span>Seu nick</span>
      <input name="nick" placeholder={creating ? 'Nick no jogo' : 'Nick do jogador'} autoComplete="nickname" maxLength={32} required />
    </label>
  );

  return (
    <fieldset className="room-portal__registration" disabled={disabled}>
      {!quickInvite && <legend>Seu cadastro</legend>}
      {creating && <p className="room-portal__registration-note">Você entra como organizador e já aparece na lista de jogadores.</p>}
      {quickInvite ? nickField : (
        <>
          <div className="room-portal__row">
            {nickField}
            <label className="room-portal__field">
              <span>Lane principal</span>
              <LaneSelect value={lane} onChange={(event) => setLane(event.target.value)} placeholder="Selecione" />
            </label>
          </div>
          <label className="room-portal__fill">
            <input name="fill" type="checkbox" checked={lane === 'fill' || fill} disabled={lane === 'fill'} onChange={(event) => setFill(event.target.checked)} />
            <span>Aceita Fill</span>
          </label>
        </>
      )}
      <label className="room-portal__field">
        <span>Riot ID {!requiresRiotId && <small>Opcional</small>}</span>
        <input name="riotId" placeholder="Nome#TAG" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={50}
          required={requiresRiotId} pattern={requiresRiotId ? '[^#]+#[^#]+' : undefined} title={requiresRiotId ? 'Use o formato Nome#TAG' : undefined} />
      </label>
    </fieldset>
  );
}

function PortalForm({ mode, roomId, quickInvite, disabled, error, onSubmit, busy, spectatorAllowed, onCodeChange }) {
  const creating = mode === 'create';
  return (
    <form className="room-portal__form" onSubmit={onSubmit} aria-busy={busy || undefined}>
      {creating ? (
        <>
          <label className="room-portal__field">
            <span>Nome da sala</span>
            <input name="name" placeholder="Ex. Resenha de sexta" maxLength={60} required disabled={disabled} />
          </label>
          <PasswordField creating disabled={disabled} />
        </>
      ) : !quickInvite && (
        <div className="room-portal__row">
          <label className="room-portal__field">
            <span>Código da sala</span>
            <span className="room-portal__input-wrap room-portal__code">
              <Hash size={16} aria-hidden="true" />
              <input name="roomId" placeholder="QR7K3M5X" defaultValue={roomId || ''} readOnly={Boolean(roomId)} required pattern={roomCodePattern}
                maxLength={8} autoComplete="off" autoCapitalize="characters" spellCheck={false} disabled={disabled} onChange={onCodeChange} />
            </span>
          </label>
          <PasswordField disabled={disabled} autoFocus={Boolean(roomId)} />
        </div>
      )}
      <RegistrationFields disabled={disabled} creating={creating} quickInvite={quickInvite} />
      {error && <p className="room-portal__error" role="alert"><CircleAlert size={17} aria-hidden="true" /> {error}</p>}
      <button className="button primary room-portal__submit" type="submit" disabled={disabled}>
        {busy ? (creating ? 'Criando sala…' : 'Entrando…') : (creating ? 'Criar sala' : 'Entrar na sala')}
        {busy ? <LoaderCircle size={17} className="room-portal__spinner" aria-hidden="true" /> : <ArrowRight size={17} aria-hidden="true" />}
      </button>
      {spectatorAllowed && (
        <button className="button secondary room-portal__spectate" type="submit" name="intent" value="spectator" formNoValidate disabled={disabled}>
          <Eye size={16} aria-hidden="true" /> Entrar como espectador
        </button>
      )}
    </form>
  );
}

function RecentRooms({ rooms, onOpen, busy }) {
  if (!rooms.length || !onOpen) return null;
  return (
    <section className="room-portal__recent" aria-labelledby="portal-recent-rooms">
      <h2 id="portal-recent-rooms"><History size={17} aria-hidden="true" /> Salas recentes</h2>
      <ul>
        {rooms.map((room) => (
          <li key={room.id}>
            <button type="button" onClick={() => onOpen(room.id)} disabled={Boolean(busy)}>
              <span><strong>{room.name ?? room.id}</strong><small>{roomRoles[room.role] ?? 'Jogador'}{room.demo ? ' · Demonstração' : ''} · {room.id}</small></span>
              {busy === room.id ? <LoaderCircle size={16} className="room-portal__spinner" aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function RoomPortal({ roomId, quickInvite = false, rooms = [], onCreate, onJoin, onOpen, onHome, onLegacy, initialTab = 'create', error }) {
  const [selected, setSelected] = useState(initialTab);
  const [busy, setBusy] = useState('');
  const [issue, setIssue] = useState('');
  const [spectatorAllowed, setSpectatorAllowed] = useState(false);
  const id = useId();
  const mode = roomId ? 'join' : selected;
  const access = useRef(null);
  const joinTab = useRef(null);
  const createTab = useRef(null);
  const creating = mode === 'create';

  useEffect(() => {
    const title = document.title;
    document.title = 'Salas da resenha • Resenha Draft';
    return () => { document.title = title; };
  }, []);

  useEffect(() => {
    setSelected(initialTab);
    setIssue('');
    setSpectatorAllowed(false);
  }, [initialTab, roomId, quickInvite]);

  function select(next) {
    if (busy) return;
    setSelected(next);
    setIssue('');
    setSpectatorAllowed(false);
  }

  function navigateTabs(event) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || busy) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 'create' : event.key === 'End' ? 'join' : (creating ? 'join' : 'create');
    select(next);
    (next === 'create' ? createTab : joinTab).current?.focus();
  }

  async function run(key, callback) {
    if (busy) return;
    setBusy(key);
    setIssue('');
    try {
      await callback();
    } catch (reason) {
      setIssue(reason?.message || 'Não foi possível abrir a sala. Tente novamente.');
      if (reason?.code === 'ROOM_REGISTRATION_CLOSED') setSpectatorAllowed(true);
      if (reason?.code === 'ROOM_LINK_INVALID') setSpectatorAllowed(false);
    } finally {
      setBusy('');
    }
  }

  function submit(event) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const password = data.get('password');
    const selectedRoom = roomId || data.get('roomId')?.trim().toUpperCase();

    if (event.nativeEvent.submitter?.value === 'spectator' && spectatorAllowed) {
      if (!quickInvite && (!password || !validRoomCode.test(selectedRoom ?? ''))) {
        setIssue('Informe o código e a senha da sala.');
        return;
      }
      const access = quickInvite ? { roomId: selectedRoom } : { roomId: selectedRoom, password };
      void run('form', () => onJoin({ ...access, spectator: true }));
      return;
    }

    const nick = data.get('nick').trim();
    if (!nick) { setIssue('Informe seu nick.'); return; }
    const riotId = data.get('riotId').trim();
    if (quickInvite) {
      void run('form', () => onJoin({ roomId: selectedRoom, player: { nick, riotId } }));
      return;
    }
    const lane = data.get('lane');
    const player = { nick, lane, fill: lane === 'fill' || data.has('fill'), riotId };

    if (creating) {
      const name = data.get('name').trim();
      if (!name) { setIssue('Informe o nome da sala.'); return; }
      void run('form', () => onCreate({ name, password, player }));
      return;
    }

    void run('form', () => onJoin({ roomId: selectedRoom, password, player }));
  }

  const joinPrompt = quickInvite ? 'Informe seu nick e Riot ID para se inscrever.'
    : roomId ? 'Informe a senha da sala e faça seu cadastro.' : 'Use o código e a senha da sala para participar.';
  const form = <PortalForm key={`${mode}:${roomId ?? ''}:${quickInvite}`} mode={mode} roomId={roomId} quickInvite={quickInvite} disabled={Boolean(busy)} error={issue || error}
    onSubmit={submit} busy={busy === 'form'} spectatorAllowed={spectatorAllowed} onCodeChange={() => setSpectatorAllowed(false)} />;

  return (
    <div className={`room-portal${roomId ? ' room-portal--invite' : ''}`}>
      <a className="skip-link" href="#acesso" onClick={(event) => { event.preventDefault(); access.current.focus(); }}>Ir para o acesso à sala</a>
      <header className="room-portal__frame room-portal__top">
        <div className="room-portal__brand">
          <span className="brand-mark"><Swords size={21} strokeWidth={2} aria-hidden="true" /></span>
          <span className="brand-type">Resenha <em>Draft</em></span>
        </div>
        {roomId && onHome && <button type="button" className="room-portal__home" onClick={() => onHome()} disabled={Boolean(busy)}><ArrowLeft size={15} aria-hidden="true" /> Voltar ao início</button>}
      </header>
      <main className="room-portal__frame room-portal__main">
        <PortalHero />
        <div className="room-portal__column" id="acesso" ref={access} tabIndex={-1}>
          <section className="room-portal__card" aria-labelledby="portal-access-heading">
            {!roomId && (
              <div className="room-portal__tabs" role="tablist" aria-label="Acesso à sala" onKeyDown={navigateTabs}>
                <button id={`${id}-create-tab`} role="tab" aria-selected={creating} aria-controls={`${id}-create-panel`} tabIndex={creating ? 0 : -1}
                  ref={createTab} disabled={Boolean(busy)} onClick={() => select('create')} type="button"><Plus size={17} aria-hidden="true" /> Criar sala</button>
                <button id={`${id}-join-tab`} role="tab" aria-selected={!creating} aria-controls={`${id}-join-panel`} tabIndex={creating ? -1 : 0}
                  ref={joinTab} disabled={Boolean(busy)} onClick={() => select('join')} type="button"><Gavel size={16} aria-hidden="true" /> Entrar em uma sala</button>
              </div>
            )}
            <div className="room-portal__heading">
              {roomId && <p className="room-portal__invite"><Link2 size={15} aria-hidden="true" /> Convite de sala</p>}
              <h2 id="portal-access-heading">{roomId ? 'Entre pelo convite' : creating ? 'Organize a resenha' : 'Participe do leilão'}</h2>
              <p>{creating ? 'Defina uma senha para compartilhar com a galera.' : joinPrompt}</p>
            </div>
            {roomId ? form : ['create', 'join'].map((tab) => (
              <div key={tab} id={`${id}-${tab}-panel`} role="tabpanel" aria-labelledby={`${id}-${tab}-tab`} hidden={mode !== tab}>
                {mode === tab && form}
              </div>
            ))}
          </section>
          {!roomId && <RecentRooms rooms={rooms} onOpen={onOpen && ((room) => void run(room, () => onOpen(room)))} busy={busy} />}
        </div>
      </main>
      <footer className="room-portal__frame room-portal__footer">
        <p>Projeto da comunidade, sem patrocínio ou endosso da Riot Games. Ícones de rota © Riot Games.</p>
        {onLegacy && !roomId && <button type="button" onClick={onLegacy} disabled={Boolean(busy)}>Acessar salas antigas</button>}
      </footer>
    </div>
  );
}
