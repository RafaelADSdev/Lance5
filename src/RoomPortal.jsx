import { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, AtSign, Check, CircleAlert, Clock3, Coins, Eye, EyeOff, Gavel, Globe, Hash, History, Link2, LoaderCircle, LockKeyhole, Plus, RefreshCw, Sparkles, UserCheck, Users } from 'lucide-react';
import { BrandIdentity } from './BrandIdentity.jsx';
import { brandTitle } from './brand.js';
import { LanePicker, lanes } from './lanes.jsx';
import { SettingsFields, defaultRoomSettings, formatProblemFor } from './RoomSettings.jsx';
import './room-portal.css';

const roomRoles = { organizer: 'Organizador', captain: 'Capitão', player: 'Jogador', spectator: 'Espectador' };
const roomCodePattern = '[0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{8}';
const validRoomCode = new RegExp(`^${roomCodePattern}$`);
const passwordMinimum = 6;
const auctionRules = [
  { icon: Coins, title: 'Suas regras', detail: 'Times, moedas e formato' },
  { icon: Users, title: '5 por time', detail: 'Capitão e 4 jogadores' },
  { icon: Clock3, title: 'Lance livre', detail: 'O relógio volta a cada lance' },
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

const profileKey = 'lance5:perfil';
const passwordAlphabet = 'abcdefghjkmnpqrstuvwxyz23456789';

function loadProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem(profileKey) ?? 'null');
    if (!saved || typeof saved !== 'object') return null;
    const profile = {
      nick: String(saved.nick ?? '').slice(0, 32),
      lane: Object.hasOwn(lanes, saved.lane) ? saved.lane : '',
      fill: saved.fill === true,
      riotId: String(saved.riotId ?? '').slice(0, 50),
    };
    return profile.nick ? profile : null;
  } catch {
    return null;
  }
}

function saveProfile(player) {
  try {
    localStorage.setItem(profileKey, JSON.stringify({ ...loadProfile(), ...player }));
  } catch { /* Saving the profile is a convenience only. */ }
}

function forgetProfile() {
  try { localStorage.removeItem(profileKey); } catch { /* Nothing to forget. */ }
}

function generatePassword(length = 8) {
  const values = crypto.getRandomValues(new Uint32Array(length));
  return Array.from(values, (value) => passwordAlphabet[value % passwordAlphabet.length]).join('');
}

function normalizeRiotId(value) {
  return value.trim().replace(/\s*#\s*/, '#');
}

function riotIdProblem(value, required) {
  const riotId = normalizeRiotId(value);
  if (!riotId) return required ? 'Informe seu Riot ID.' : '';
  if (!riotId.includes('#')) return 'Falta a #TAG. Exemplo: Nome#BR1';
  const [name, tag, extra] = riotId.split('#');
  if (extra !== undefined) return 'Use apenas um #, no formato Nome#TAG.';
  if (!name) return 'Falta o nome antes do #.';
  if (!tag) return 'Falta a TAG depois do #. Exemplo: Nome#BR1';
  return '';
}

function Step({ number, children }) {
  return <><span className="room-portal__step" aria-hidden="true">{number}</span>{children}</>;
}

function PasswordField({ creating, required, disabled, autoFocus = false }) {
  const [visible, setVisible] = useState(false);
  const [length, setLength] = useState(0);
  const input = useRef(null);
  const id = useId();
  const hintId = useId();
  const ready = length >= passwordMinimum;

  function suggest() {
    const value = generatePassword();
    input.current.value = value;
    setLength(value.length);
    setVisible(true);
    input.current.focus();
  }

  return (
    <div className="room-portal__field">
      <span className="room-portal__label-row">
        <label htmlFor={id}>Senha da sala</label>
        {creating && <button type="button" className="room-portal__inline-action" onClick={suggest} disabled={disabled}><Sparkles size={13} aria-hidden="true" /> Gerar senha</button>}
      </span>
      <div className="room-portal__input-wrap">
        <LockKeyhole size={16} aria-hidden="true" />
        <input id={id} ref={input} name="password" type={visible ? 'text' : 'password'} placeholder={creating ? `Pelo menos ${passwordMinimum} caracteres` : required ? 'Senha da sala' : 'Se houver'}
          autoComplete={creating ? 'new-password' : 'off'} minLength={creating ? passwordMinimum : undefined} maxLength={128} required={required} disabled={disabled} autoFocus={autoFocus}
          aria-describedby={creating ? hintId : undefined} onInput={(event) => setLength(event.currentTarget.value.length)} />
        <button className="room-portal__eye" type="button" aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'} disabled={disabled} onClick={() => setVisible((previous) => !previous)}>
          {visible ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
        </button>
      </div>
      {creating && (
        <p id={hintId} className={`room-portal__hint${ready ? ' is-valid' : ''}`}>
          {ready ? <><Check size={13} aria-hidden="true" /> Senha pronta. Anote para mandar para a galera.</> : `Mínimo de ${passwordMinimum} caracteres${length ? ` · faltam ${passwordMinimum - length}` : ''}.`}
        </p>
      )}
    </div>
  );
}

const visibilityOptions = [
  { value: 'private', icon: LockKeyhole, title: 'Privada', detail: 'Entra quem tiver o código e a senha, ou o link de convite.' },
  { value: 'open', icon: Globe, title: 'Aberta', detail: 'Aparece na lista de salas abertas e não pede senha.' },
];

function RoomVisibility({ visibility, onChange, disabled }) {
  return (
    <fieldset className="room-portal__visibility" disabled={disabled}>
      <legend>Quem pode entrar</legend>
      <div className="room-portal__choices">
        {visibilityOptions.map(({ value, icon: Icon, title, detail }) => (
          <label key={value} className="room-portal__choice">
            <input type="radio" name="visibility" value={value} checked={visibility === value} onChange={onChange} />
            <span className="room-portal__choice-icon"><Icon size={16} aria-hidden="true" /></span>
            <span className="room-portal__choice-text"><strong>{title}</strong><small>{detail}</small></span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function RiotIdField({ required, defaultValue, disabled }) {
  const [problem, setProblem] = useState('');
  const [valid, setValid] = useState(Boolean(defaultValue) && !riotIdProblem(defaultValue, required));
  const [touched, setTouched] = useState(false);
  const helpId = useId();

  function check(input, final) {
    const issue = riotIdProblem(input.value, required);
    setValid(!issue && Boolean(input.value.trim()));
    if (final) {
      const normalized = normalizeRiotId(input.value);
      if (normalized !== input.value) input.value = normalized;
      setTouched(true);
      setProblem(issue);
    } else if (touched) {
      setProblem(issue);
    }
    input.setCustomValidity(issue && (final || touched) ? issue : '');
  }

  return (
    <div className="room-portal__riot">
      <label className="room-portal__field">
        <span>Riot ID {!required && <small>Opcional</small>}</span>
        <span className={`room-portal__input-wrap${problem ? ' is-invalid' : valid ? ' is-valid' : ''}`}>
          <AtSign size={16} aria-hidden="true" />
          <input name="riotId" placeholder="Nome#TAG" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={50} defaultValue={defaultValue}
            required={required} disabled={disabled} aria-invalid={problem ? true : undefined} aria-describedby={helpId}
            onBlur={(event) => check(event.currentTarget, true)} onInput={(event) => check(event.currentTarget, false)} />
          {valid && !problem && <Check className="room-portal__valid-mark" size={16} aria-hidden="true" />}
        </span>
      </label>
      <p id={helpId} className={problem ? 'room-portal__field-error' : undefined} role={problem ? 'alert' : undefined}>
        {problem || 'O ícone do seu perfil no servidor BR entra sozinho depois do cadastro.'}
      </p>
    </div>
  );
}

function RegistrationFields({ disabled, creating = false, quickInvite = false, step, profile, onForget }) {
  const [lane, setLane] = useState(profile?.lane ?? '');
  const [fill, setFill] = useState(profile?.fill ?? false);
  const requiresRiotId = creating || quickInvite;
  const nickField = (
    <label className="room-portal__field">
      <span>Seu nick</span>
      <input name="nick" placeholder="Como a galera te chama" autoComplete="nickname" maxLength={32} required defaultValue={profile?.nick ?? ''} />
    </label>
  );

  return (
    <fieldset className="room-portal__registration" disabled={disabled}>
      {!quickInvite && <legend>{step ? <Step number={step}>Seu cadastro</Step> : 'Seu cadastro'}</legend>}
      {profile ? (
        <p className="room-portal__saved">
          <UserCheck size={15} aria-hidden="true" />
          <span>Preenchemos com os dados que você usou da última vez.</span>
          <button type="button" className="room-portal__inline-action" onClick={onForget}>Limpar</button>
        </p>
      ) : creating && <p className="room-portal__registration-note">Você entra como organizador e já aparece na lista de jogadores.</p>}
      {nickField}
      {!quickInvite && (
        <>
          <LanePicker value={lane} onChange={setLane} />
          <label className={`room-portal__fill${lane === 'fill' ? ' is-locked' : ''}`}>
            <input name="fill" type="checkbox" checked={lane === 'fill' || fill} disabled={lane === 'fill'} onChange={(event) => setFill(event.target.checked)} />
            <span><strong>Aceito jogar de Fill</strong><small>{lane === 'fill' ? 'Você escolheu Fill como lane principal.' : 'Topa ir para outra lane se o time precisar.'}</small></span>
          </label>
        </>
      )}
      <RiotIdField required={requiresRiotId} defaultValue={profile?.riotId ?? ''} />
    </fieldset>
  );
}

function PortalForm({ mode, roomId, openRoom, quickInvite, passwordRequired, disabled, error, onSubmit, busy, spectatorAllowed, onCodeChange, initialVisibility = 'private', focusName = false }) {
  const [visibility, setVisibility] = useState(initialVisibility);
  const [profile, setProfile] = useState(loadProfile);
  const [registrationKey, setRegistrationKey] = useState(0);
  const [settings, setSettings] = useState(defaultRoomSettings);
  const creating = mode === 'create';
  const showsRoomStep = creating || (!quickInvite && !openRoom);

  function forget() {
    forgetProfile();
    setProfile(null);
    setRegistrationKey((key) => key + 1);
  }

  function pasteCode(event) {
    const text = event.clipboardData.getData('text').trim();
    const match = /\/sala\/([0-9A-Za-z]{8})(?=[/?#]|$)/.exec(text);
    if (!match) return;
    event.preventDefault();
    try {
      const url = new URL(text, window.location.origin);
      if (url.origin === window.location.origin && /convite=/.test(url.hash)) {
        window.location.assign(url.href);
        return;
      }
    } catch { /* Not a full link: use the code alone. */ }
    event.currentTarget.value = match[1].toUpperCase();
    onCodeChange();
  }

  return (
    <form className="room-portal__form" onSubmit={onSubmit} aria-busy={busy || undefined}>
      {creating ? (
        <fieldset className="room-portal__section" disabled={disabled}>
          <legend><Step number={1}>A sala</Step></legend>
          <label className="room-portal__field">
            <span>Nome da sala</span>
            <input name="name" placeholder="Ex.: Resenha de sexta" maxLength={60} required autoFocus={focusName} />
          </label>
          <RoomVisibility visibility={visibility} onChange={(event) => setVisibility(event.target.value)} disabled={disabled} />
          {visibility === 'private' && <PasswordField creating required disabled={disabled} />}
        </fieldset>
      ) : showsRoomStep && (
        <fieldset className="room-portal__section" disabled={disabled}>
          <legend><Step number={1}>A sala</Step></legend>
          <div className="room-portal__row">
            <label className="room-portal__field">
              <span>Código da sala</span>
              <span className="room-portal__input-wrap room-portal__code">
                <Hash size={16} aria-hidden="true" />
                <input name="roomId" placeholder="QR7K3M5X" defaultValue={roomId || ''} readOnly={Boolean(roomId)} required pattern={roomCodePattern}
                  title="O código tem 8 letras e números." maxLength={8} autoComplete="off" autoCapitalize="characters" spellCheck={false}
                  onChange={onCodeChange} onPaste={roomId ? undefined : pasteCode} />
              </span>
            </label>
            <PasswordField required={passwordRequired} disabled={disabled} autoFocus={Boolean(roomId) && passwordRequired} />
          </div>
          {!roomId && <p className="room-portal__hint"><Link2 size={13} aria-hidden="true" /> Tem um link de convite? Cole no campo do código.</p>}
        </fieldset>
      )}
      {creating && (
        <fieldset className="room-portal__section" disabled={disabled}>
          <legend><Step number={2}>O campeonato</Step></legend>
          <SettingsFields value={settings} onChange={setSettings} />
          <input type="hidden" name="settings" value={JSON.stringify(settings)} />
        </fieldset>
      )}
      <RegistrationFields key={registrationKey} disabled={disabled} creating={creating} quickInvite={quickInvite} step={creating ? 3 : showsRoomStep ? 2 : undefined} profile={profile} onForget={forget} />
      {error && <p className="room-portal__error" role="alert"><CircleAlert size={17} aria-hidden="true" /> {error}</p>}
      <button className="button primary room-portal__submit" type="submit" disabled={disabled}>
        {busy ? (creating ? 'Criando sala…' : 'Entrando…') : (creating ? (visibility === 'open' ? 'Criar sala aberta' : 'Criar sala') : 'Entrar na sala')}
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

function OpenRooms({ rooms, error, loading, onOpen, onRefresh, onCreateOpen, busy, directory }) {
  return (
    <section className="room-portal__recent room-portal__directory" aria-labelledby="portal-open-rooms" ref={directory} tabIndex={-1}>
      <div className="room-portal__directory-heading">
        <h2 id="portal-open-rooms"><Globe size={17} aria-hidden="true" /> Salas abertas</h2>
        {!error && (
          <button type="button" onClick={onRefresh} disabled={rooms == null || loading || Boolean(busy)} aria-label="Atualizar lista de salas abertas">
            <RefreshCw size={13} className={loading ? 'room-portal__spinner' : undefined} aria-hidden="true" /> {loading ? 'Atualizando' : 'Atualizar'}
          </button>
        )}
      </div>
      {error ? (
        <div className="room-portal__directory-status">
          <p role="status">Não foi possível carregar as salas abertas.</p>
          <button type="button" onClick={onRefresh} disabled={Boolean(busy)}><RefreshCw size={14} aria-hidden="true" /> Tentar novamente</button>
        </div>
      ) : rooms == null ? (
        <ul className="room-portal__skeleton" aria-hidden="true"><li /><li /></ul>
      ) : rooms.length ? (
        <ul>
          {rooms.map(({ id, name, playerCount }) => (
            <li key={id}>
              <button type="button" onClick={() => onOpen(id)} disabled={Boolean(busy)} aria-label={`Entrar em ${name}`} aria-describedby={`open-room-count-${id}`}>
                <span className="room-portal__directory-badge" aria-hidden="true">{name.trim().charAt(0).toUpperCase() || '#'}</span>
                <span><strong>{name}</strong><small id={`open-room-count-${id}`}><Users size={13} aria-hidden="true" /> {playerCount} {playerCount === 1 ? 'inscrito' : 'inscritos'} · inscrições abertas</small></span>
                <span className="room-portal__directory-enter">Entrar {busy === id ? <LoaderCircle size={16} className="room-portal__spinner" aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="room-portal__empty">
          <p role="status"><strong>Nenhuma sala aberta agora.</strong> Abra a sua e ela aparece aqui para a galera entrar sem senha.</p>
          {onCreateOpen && <button type="button" onClick={onCreateOpen} disabled={Boolean(busy)}><Plus size={14} aria-hidden="true" /> Criar sala aberta</button>}
        </div>
      )}
    </section>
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

export function RoomPortal({ roomId, roomAccess, quickInvite = false, rooms = [], openRooms, openRoomsError, openRoomsLoading = false, onRefreshOpenRooms, onCreate, onJoin, onOpen, onHome, onLegacy, initialTab = 'create', error }) {
  const [selected, setSelected] = useState(initialTab);
  const [busy, setBusy] = useState('');
  const [issue, setIssue] = useState('');
  const [spectatorAllowed, setSpectatorAllowed] = useState(false);
  const [requirePassword, setRequirePassword] = useState(false);
  const [preset, setPreset] = useState({ visibility: 'private', focus: false });
  const id = useId();
  const refreshDirectory = useRef(onRefreshOpenRooms);
  refreshDirectory.current = onRefreshOpenRooms;
  const mode = roomId ? 'join' : selected;
  const access = useRef(null);
  const directory = useRef(null);
  const joinTab = useRef(null);
  const createTab = useRef(null);
  const creating = mode === 'create';
  const openRoom = !quickInvite && roomAccess?.mode === 'open';
  const passwordRequired = !quickInvite && (requirePassword || roomAccess?.mode === 'password');
  const checkingRoom = Boolean(roomId && !quickInvite && !roomAccess && !error);
  const showDirectory = !roomId && Boolean(onOpen && onRefreshOpenRooms);

  useEffect(() => {
    document.title = brandTitle(openRoom ? roomAccess.name || 'Sala aberta' : roomId ? 'Convite de sala' : 'Salas');
  }, [roomId, openRoom, roomAccess?.name]);

  useEffect(() => {
    if (!showDirectory) return undefined;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refreshDirectory.current?.();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [showDirectory]);

  useEffect(() => {
    setSelected(initialTab);
    setIssue('');
    setSpectatorAllowed(false);
    setRequirePassword(false);
  }, [initialTab, roomId, quickInvite]);

  function select(next) {
    if (busy) return;
    setPreset({ visibility: 'private', focus: false });
    setSelected(next);
    setIssue('');
    setSpectatorAllowed(false);
    setRequirePassword(false);
  }

  function createOpenRoom() {
    if (busy) return;
    select('create');
    setPreset({ visibility: 'open', focus: true });
    access.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
      if (reason?.code === 'ROOM_PASSWORD_REQUIRED') setRequirePassword(true);
    } finally {
      setBusy('');
    }
  }

  function submit(event) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const password = data.get('password') ?? '';
    const selectedRoom = roomId || data.get('roomId')?.trim().toUpperCase();

    if (event.nativeEvent.submitter?.value === 'spectator' && spectatorAllowed) {
      if (!validRoomCode.test(selectedRoom ?? '')) { setIssue('Informe o código de 8 caracteres da sala.'); return; }
      if (passwordRequired && !password) { setIssue('Informe a senha da sala.'); return; }
      const credentials = openRoom || quickInvite ? {} : { password };
      void run('form', () => onJoin({ roomId: selectedRoom, ...credentials, spectator: true }));
      return;
    }

    const nick = data.get('nick').trim();
    if (!nick) { setIssue('Informe seu nick.'); return; }
    const riotId = normalizeRiotId(data.get('riotId'));
    if (quickInvite) {
      void run('form', async () => { await onJoin({ roomId: selectedRoom, player: { nick, riotId } }); saveProfile({ nick, riotId }); });
      return;
    }
    const lane = data.get('lane');
    const player = { nick, lane, fill: lane === 'fill' || data.has('fill'), riotId };

    if (creating) {
      const name = data.get('name').trim();
      if (!name) { setIssue('Informe o nome da sala.'); return; }
      const accessOptions = data.get('visibility') === 'open' ? { visibility: 'open' } : { password };
      const settings = JSON.parse(data.get('settings'));
      const problem = formatProblemFor(settings);
      if (problem) { setIssue(problem); return; }
      void run('form', async () => { await onCreate({ name, ...accessOptions, settings, player }); saveProfile(player); });
      return;
    }

    const credentials = openRoom ? {} : { password };
    void run('form', async () => { await onJoin({ roomId: selectedRoom, ...credentials, player }); saveProfile(player); });
  }

  const joinPrompt = quickInvite ? 'Informe seu nick e Riot ID para se inscrever.'
    : openRoom ? 'Faça seu cadastro para participar.'
      : roomId ? 'Informe a senha da sala e faça seu cadastro.' : 'Informe o código da sala. Salas privadas pedem senha.';
  const form = <PortalForm key={`${mode}:${roomId ?? ''}:${quickInvite}:${preset.visibility}`} initialVisibility={preset.visibility} focusName={preset.focus} mode={mode} roomId={roomId} openRoom={openRoom} quickInvite={quickInvite} passwordRequired={passwordRequired} disabled={Boolean(busy)} error={issue || error}
    onSubmit={submit} busy={busy === 'form'} spectatorAllowed={spectatorAllowed} onCodeChange={() => { setSpectatorAllowed(false); setRequirePassword(false); setIssue(''); }} />;
  const openRoomItem = onOpen && ((id) => void run(id, () => onOpen(id)));

  return (
    <div className={`room-portal${roomId ? ' room-portal--invite' : ''}`}>
      <a className="skip-link" href="#acesso" onClick={(event) => { event.preventDefault(); access.current.focus(); }}>Ir para o acesso à sala</a>
      <header className="room-portal__frame room-portal__top">
        <BrandIdentity />
        {showDirectory && <button type="button" className="room-portal__home" onClick={() => directory.current?.focus()} disabled={Boolean(busy)}><Globe size={15} aria-hidden="true" /> Salas abertas</button>}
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
              {roomId && <p className="room-portal__invite">{openRoom ? <><Globe size={15} aria-hidden="true" /> Sala aberta</> : <><Link2 size={15} aria-hidden="true" /> Convite de sala</>}</p>}
              <h2 id="portal-access-heading">{openRoom ? roomAccess.name || 'Entre na sala' : roomId ? 'Entre pelo convite' : creating ? 'Organize a resenha' : 'Participe do leilão'}</h2>
              {!checkingRoom && !error && <p>{creating ? 'Três passos: a sala, o campeonato e o seu cadastro.' : joinPrompt}</p>}
            </div>
            {checkingRoom ? <p className="room-portal__directory-status" role="status"><LoaderCircle size={15} className="room-portal__spinner" aria-hidden="true" /> Buscando a sala…</p>
              : roomId && error ? <p className="room-portal__error" role="alert"><CircleAlert size={17} aria-hidden="true" /> {error}</p>
                : roomId ? form : ['create', 'join'].map((tab) => (
              <div key={tab} id={`${id}-${tab}-panel`} role="tabpanel" aria-labelledby={`${id}-${tab}-tab`} hidden={mode !== tab}>
                {mode === tab && form}
              </div>
            ))}
          </section>
          {showDirectory && <OpenRooms rooms={openRooms} error={openRoomsError} loading={openRoomsLoading} onCreateOpen={createOpenRoom} onOpen={openRoomItem} onRefresh={onRefreshOpenRooms} busy={busy} directory={directory} />}
          {!roomId && <RecentRooms rooms={rooms} onOpen={openRoomItem} busy={busy} />}
        </div>
      </main>
      <footer className="room-portal__frame room-portal__footer">
        <p>Projeto da comunidade, sem patrocínio ou endosso da Riot Games. Ícones de rota © Riot Games.</p>
        {onLegacy && !roomId && <button type="button" onClick={onLegacy} disabled={Boolean(busy)}>Acessar salas antigas</button>}
      </footer>
    </div>
  );
}
