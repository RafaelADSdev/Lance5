import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Activity, ArrowLeftRight, Check, CircleAlert, CircleCheck, Coins, Crown, Download, ExternalLink,
  ImagePlus, Info, LoaderCircle, Pencil, Plus, RefreshCw, Search, Swords,
  Trash2, UserPlus, Users, X,
} from 'lucide-react';
import { STARTING_BALANCE } from '../server/auction-rules.mjs';
import { teamCountOf } from '../server/tournament-format.mjs';
import { LaneIcon, LanePicker, lanes } from './lanes.jsx';
import { OpggProfile } from './OpggProfile.jsx';
import { TeamDialog } from './TeamDialog.jsx';
import { TeamLogo, teamName } from './TeamIdentity.jsx';
import { roomHeaders } from './room.js';
import './roster.css';

const teamSize = 5;

function PlayerImage({ photo }) {
  const [failed, setFailed] = useState(false);

  return failed ? null : <img src={photo} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

export function Avatar({ player, className = '' }) {
  const nick = player?.nick?.trim() || '';
  const initials = nick.split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join('');

  return (
    <span className={`roster-avatar ${className}`} aria-hidden="true">
      {initials || <Users size={19} />}
      {player?.photo && <PlayerImage key={player.photo} photo={player.photo} />}
    </span>
  );
}

export function LaneBadge({ lane, fill }) {
  const position = Object.hasOwn(lanes, lane) ? lane : 'fill';

  return (
    <span className={`roster-lane roster-lane--${position}`}>
      <LaneIcon lane={position} />
      <span>{lanes[position]}{fill && position !== 'fill' ? ' + Fill' : ''}</span>
    </span>
  );
}

function CaptainBadge() {
  return <span className="roster-captain" title="Capitão"><Crown size={14} aria-hidden="true" /> <span>Capitão</span></span>;
}

function RosterEmpty({ icon: Icon, title, description }) {
  return (
    <div className="roster-empty">
      <span className="roster-empty__icon"><Icon size={22} aria-hidden="true" /></span>
      <h2>{title}</h2>
      <p>{description}</p>
    </div>
  );
}

function DialogFrame({ title, children, onClose, locked = false, className = '' }) {
  const dialog = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    element.querySelector('[data-dialog-focus]')?.focus();
    return () => element.close();
  }, []);

  return (
    <dialog
      className={`roster-dialog ${className}`}
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!locked) onClose();
      }}
    >
      <div className="roster-dialog__heading">
        <h2 id={titleId}>{title}</h2>
        <button className="roster-icon-button" type="button" onClick={onClose} disabled={locked} aria-label="Fechar">
          <X size={19} aria-hidden="true" />
        </button>
      </div>
      {children}
    </dialog>
  );
}

function RemoveDialog({ player, onClose, onRemove }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function remove() {
    setBusy(true);
    setError('');

    try {
      await onRemove(player.id);
      onClose();
    } catch (reason) {
      setError(reason.message || 'Não foi possível remover o jogador.');
      setBusy(false);
    }
  }

  return (
    <DialogFrame title="Remover jogador" onClose={onClose} locked={busy}>
      <p className="roster-dialog__description"><strong>{player.nick}</strong> será removido desta sala.</p>
      {error && <p className="roster-form__error" role="alert">{error}</p>}
      <div className="roster-dialog__actions">
        <button className="roster-button" type="button" onClick={onClose} disabled={busy} data-dialog-focus>Cancelar</button>
        <button className="roster-button roster-button--danger" type="button" onClick={remove} disabled={busy}>
          {busy ? 'Removendo…' : 'Remover'}
        </button>
      </div>
    </DialogFrame>
  );
}

function opggUrl(riotId) {
  const split = riotId.lastIndexOf('#');
  const name = encodeURIComponent(riotId.slice(0, split));
  const tag = encodeURIComponent(riotId.slice(split + 1));
  return `https://op.gg/pt/lol/summoners/br/${name}-${tag}`;
}

export function ProfileDialog({ roomId, player, token, sessionToken, canRefresh, onClose }) {
  const headers = useMemo(() => roomHeaders(token, sessionToken), [token, sessionToken]);
  const endpoint = `/api/rooms/${encodeURIComponent(roomId)}/players/${encodeURIComponent(player.id)}/opgg`;
  const refreshRequest = useRef(null);
  const [refresh, setRefresh] = useState({ busy: false, revision: 0 });

  useEffect(() => () => refreshRequest.current?.abort(), []);

  async function refreshProfile() {
    if (refreshRequest.current) return;
    const request = new AbortController();
    refreshRequest.current = request;
    setRefresh((current) => ({ ...current, busy: true, message: undefined, error: undefined }));

    try {
      const response = await fetch(endpoint + '/refresh', { method: 'POST', headers, signal: request.signal });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) throw new Error(data?.error || 'Não foi possível consultar o OP.GG agora.');
      if (!request.signal.aborted) {
        setRefresh((current) => ({ busy: false, revision: current.revision + 1, message: 'Dados consultados no OP.GG.' }));
      }
    } catch (error) {
      if (!request.signal.aborted) {
        setRefresh((current) => ({
          ...current,
          busy: false,
          error: error instanceof TypeError ? 'A conexão com a sala foi interrompida.' : error.message,
        }));
      }
    } finally {
      refreshRequest.current = null;
    }
  }

  return (
    <DialogFrame className="roster-dialog--opgg" title="Perfil no OP.GG" onClose={onClose}>
      <div className="roster-profile">
        <header className="roster-profile__identity">
          <div className="roster-profile__player">
            <Avatar player={player} />
            <div className="roster-profile__name">
              <strong>{player.nick}</strong>
              <div className="roster-profile__details">
                <span>{player.riotId}</span>
                <LaneBadge lane={player.lane} fill={player.fill} />
              </div>
            </div>
          </div>
          <div className="roster-profile__actions">
            {canRefresh && (
              <button type="button" className="roster-button roster-button--primary roster-profile__refresh"
                aria-disabled={refresh.busy} aria-busy={refresh.busy} onClick={() => void refreshProfile()}>
                {refresh.busy ? <LoaderCircle className="roster-spinner" size={15} aria-hidden="true" /> : <RefreshCw size={15} aria-hidden="true" />}
                {refresh.busy ? 'Consultando…' : 'Atualizar perfil'}
              </button>
            )}
            <a className="roster-button roster-profile__link" href={opggUrl(player.riotId)} target="_blank" rel="noopener noreferrer">
              Abrir no OP.GG <ExternalLink size={15} aria-hidden="true" />
            </a>
          </div>
          {(refresh.message || refresh.error) && (
            <p className="roster-profile__notice" role={refresh.error ? 'alert' : 'status'}>
              {refresh.error ? <CircleAlert size={15} aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}
              {refresh.error || refresh.message}
            </p>
          )}
        </header>
        <OpggProfile endpoint={endpoint} headers={headers} refreshRevision={refresh.revision} />
      </div>
    </DialogFrame>
  );
}

const laneOrder = Object.keys(lanes);
const sortOptions = [
  { id: 'signup', label: 'Cadastro' },
  { id: 'lane', label: 'Lane' },
  { id: 'nick', label: 'Nick' },
];

function readiness(room) {
  const captains = room.players.filter((player) => player.captain).length;
  const players = room.players.length - captains;
  const teamCount = teamCountOf(room);
  const slots = (teamCount ?? captains) * (teamSize - 1);
  if (teamCount && captains !== teamCount) {
    const missing = teamCount - captains;
    return { tone: 'warn', players, slots, text: missing > 0
      ? `Esta sala tem ${teamCount} times: marque ${missing === 1 ? 'mais 1 capitão' : `mais ${missing} capitães`}.`
      : `Há ${captains} capitães para ${teamCount} times. Desmarque ${-missing}.` };
  }
  if (captains < 2) {
    return { tone: 'warn', players, slots, text: captains ? 'Marque mais um capitão: o leilão precisa de pelo menos 2 times.' : 'Marque pelo menos 2 capitães para formar os times.' };
  }
  if (!players) return { tone: 'warn', players, slots, text: 'Cadastre os jogadores que vão a leilão.' };
  if (players > slots) {
    const extra = players - slots;
    return { tone: 'warn', players, slots, text: `${extra} ${extra === 1 ? 'jogador a mais' : 'jogadores a mais'} que vagas. ${teamCount ? 'Aumente o número de times' : 'Marque mais um capitão'} ou remova alguém.` };
  }
  if (players < slots) {
    const missing = slots - players;
    return { tone: 'info', players, slots, text: `Dá para começar, mas ${missing === 1 ? 'falta 1 jogador' : `faltam ${missing} jogadores`} para completar todos os times.` };
  }
  return { tone: 'ok', players, slots, text: `Tudo pronto: ${captains} times completos de ${teamSize}.` };
}

function ReadinessBoard({ room, canEdit, onAdd }) {
  const state = readiness(room);
  const captains = room.players.length - state.players;
  const progress = state.slots ? Math.min(100, Math.round((state.players / state.slots) * 100)) : 0;
  const ToneIcon = state.tone === 'ok' ? CircleCheck : state.tone === 'warn' ? CircleAlert : Info;

  return (
    <div className="roster-ready">
      <dl className="roster-ready__figures">
        <div><dt><Users size={15} aria-hidden="true" /> Inscritos</dt><dd>{room.players.length}</dd></div>
        <div><dt><Crown size={15} aria-hidden="true" /> Capitães</dt><dd>{captains}{teamCountOf(room) ? <small>/{teamCountOf(room)}</small> : null}</dd></div>
        <div className="roster-ready__slots">
          <dt><Swords size={15} aria-hidden="true" /> Vagas no leilão</dt>
          <dd>{state.players}<small>/{state.slots}</small></dd>
          <span className={`roster-ready__bar is-${state.tone}`} aria-hidden="true"><span style={{ width: `${progress}%` }} /></span>
        </div>
      </dl>
      {room.status === 'setup' && (
        <p className={`roster-ready__status is-${state.tone}`} role="status"><ToneIcon size={16} aria-hidden="true" /> {state.text}</p>
      )}
      {canEdit && (
        <button type="button" className="roster-button roster-button--primary roster-ready__add" onClick={onAdd}>
          <UserPlus size={17} aria-hidden="true" /> Cadastrar jogador
        </button>
      )}
    </div>
  );
}

function sortPlayers(players, order) {
  const list = [...players];
  if (order === 'nick') return list.sort((a, b) => a.nick.localeCompare(b.nick, 'pt-BR', { sensitivity: 'base' }));
  if (order === 'lane') return list.sort((a, b) => laneOrder.indexOf(a.lane) - laneOrder.indexOf(b.lane) || Number(b.captain) - Number(a.captain));
  return list.sort((a, b) => Number(b.captain) - Number(a.captain));
}

function teamPlacements(room) {
  const byId = new Map(room.players.map((player) => [player.id, player]));
  const placements = new Map();
  for (const team of room.teams) {
    const captain = byId.get(team.captainId);
    const name = teamName(team, captain);
    placements.set(team.captainId, { team, captain, name, price: null });
    for (const { playerId, price } of team.players) placements.set(playerId, { team, captain, name, price });
  }
  return placements;
}

function TeamPlacement({ placement }) {
  if (!placement) return <span className="roster-table__none">Sem time</span>;
  return (
    <span className="roster-placement">
      <TeamLogo team={placement.team} className="roster-placement__logo" fallback={<Avatar player={placement.captain} className="roster-placement__logo" />} />
      <span><strong>{placement.name}</strong><small>{placement.price == null ? 'Capitão' : `${placement.price} ${placement.price === 1 ? 'moeda' : 'moedas'}`}</small></span>
    </span>
  );
}

function RiotLink({ player, onOpen, empty = null }) {
  if (!player.riotId) return empty;
  return (
    <button className="roster-profile-button" type="button" onClick={onOpen} aria-label={`Ver perfil de ${player.nick} no OP.GG`}>
      <Activity size={14} aria-hidden="true" /><span>{player.riotId}</span><span className="roster-profile-button__label">OP.GG</span>
    </button>
  );
}

export function PlayersView({ room, viewer, token, sessionToken, busy, onEdit, onSetCaptain, onRemove }) {
  const canEdit = viewer?.role === 'organizer' && room.status === 'setup';
  const [lane, setLane] = useState('');
  const [query, setQuery] = useState('');
  const [order, setOrder] = useState('signup');
  const [removeId, setRemoveId] = useState(null);
  const [profileId, setProfileId] = useState(null);
  const selectedForRemoval = room.players.find((player) => player.id === removeId);
  const selectedProfile = room.players.find((player) => player.id === profileId);
  const playerCount = room.players.length;
  const captainCount = room.players.filter((player) => player.captain).length;
  const teamsNeeded = room.status !== 'setup' ? 0 : teamCountOf(room) ?? (captainCount >= 2 ? captainCount : 0);
  const fillCount = room.players.filter((player) => player.fill || player.lane === 'fill').length;
  const text = query.trim().toLocaleLowerCase('pt-BR');
  const visiblePlayers = sortPlayers(room.players.filter((player) => (!lane || player.lane === lane)
    && (!text || player.nick.toLocaleLowerCase('pt-BR').includes(text) || player.riotId?.toLocaleLowerCase('pt-BR').includes(text))), order);
  const laneCounts = Object.fromEntries(laneOrder.map((id) => [id, room.players.filter((player) => player.lane === id).length]));
  const drafted = room.status !== 'setup';
  const placements = useMemo(() => (drafted ? teamPlacements(room) : null), [drafted, room]);
  const shortLanes = teamsNeeded ? laneOrder.filter((id) => id !== 'fill' && laneCounts[id] < teamsNeeded) : [];

  function clearFilters() {
    setLane('');
    setQuery('');
  }

  return (
    <section className="roster-players" aria-label="Lista de jogadores">
      <ReadinessBoard room={room} canEdit={canEdit} onAdd={() => onEdit(null)} />
      {playerCount > 0 && (
        <div className="roster-filters">
          <div className="roster-lane-filter" role="group" aria-label="Filtrar jogadores por lane principal">
            <button type="button" aria-pressed={!lane} onClick={() => setLane('')}>Todos <span>{playerCount}</span></button>
            {Object.entries(lanes).map(([id, label]) => {
              const short = shortLanes.includes(id);
              return (
                <button key={id} type="button" aria-pressed={lane === id} onClick={() => setLane(lane === id ? '' : id)} className={short ? 'is-short' : undefined}
                  title={short ? `${laneCounts[id]} de ${teamsNeeded}: falta ${label} para ter um por time` : undefined}>
                  <LaneIcon lane={id} /> {label} <span>{laneCounts[id]}{teamsNeeded && id !== 'fill' ? `/${teamsNeeded}` : ''}</span>
                </button>
              );
            })}
          </div>
          <div className="roster-filters__tools">
            {playerCount > 6 && (
              <label className="roster-search">
                <Search size={15} aria-hidden="true" />
                <input type="search" placeholder="Buscar nick ou Riot ID" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Buscar jogador" />
              </label>
            )}
            <div className="roster-sort" role="group" aria-label="Ordenar jogadores">
              <span aria-hidden="true">Ordem</span>
              {sortOptions.map(({ id, label }) => (
                <button key={id} type="button" aria-pressed={order === id} onClick={() => setOrder(id)}>{label}</button>
              ))}
            </div>
          </div>
          {shortLanes.length > 0 && (
            <p className="roster-filters__note">
              <CircleAlert size={14} aria-hidden="true" />
              <span>Para {teamsNeeded} times, falta gente de <strong>{shortLanes.map((id) => lanes[id]).join(', ')}</strong>.
                {fillCount > 0 && ` ${fillCount} ${fillCount === 1 ? 'jogador aceita' : 'jogadores aceitam'} Fill e ${fillCount === 1 ? 'pode' : 'podem'} cobrir.`}</span>
            </p>
          )}
        </div>
      )}
      <div className="roster-panel roster-player-list">
        {visiblePlayers.length > 0 ? (
          <table className={`roster-table${drafted ? ' roster-table--drafted' : ''}`}>
            <thead>
              <tr>
                <th scope="col">Jogador</th>
                <th scope="col">Lane</th>
                <th scope="col" className="roster-table__riot">Riot ID</th>
                {drafted && <th scope="col" className="roster-table__team">Time</th>}
                {canEdit && <th scope="col" className="roster-table__actions">Ações</th>}
              </tr>
            </thead>
            <tbody>
              {visiblePlayers.map((player, index) => (
                <Fragment key={player.id}>
                {order === 'lane' && player.lane !== visiblePlayers[index - 1]?.lane && (
                  <tr className="roster-table__group">
                    <th scope="colgroup" colSpan={3 + Number(canEdit) + Number(drafted)}>
                      <LaneIcon lane={player.lane} /> {lanes[player.lane] ?? 'Fill'}
                      <span>{visiblePlayers.filter((item) => item.lane === player.lane).length}</span>
                    </th>
                  </tr>
                )}
                <tr className={player.captain ? 'roster-table__captain' : undefined}>
                  <th scope="row">
                    <div className="roster-person">
                      <Avatar player={player} />
                      <div className="roster-person__name">
                        <span className="roster-person__line">
                          <strong>{player.nick}</strong>
                          {player.captain && <CaptainBadge />}
                        </span>
                        <span className="roster-person__mobile-riot"><RiotLink player={player} onOpen={() => setProfileId(player.id)} /></span>
                      </div>
                    </div>
                  </th>
                  <td className="roster-table__lane"><LaneBadge lane={player.lane} fill={player.fill} /></td>
                  <td className="roster-table__riot">
                    <RiotLink player={player} onOpen={() => setProfileId(player.id)} empty={<span className="roster-table__none" title="Sem Riot ID" aria-label="Sem Riot ID">—</span>} />
                  </td>
                  {drafted && <td className="roster-table__team"><TeamPlacement placement={placements.get(player.id)} /></td>}
                  {canEdit && (
                    <td className="roster-table__actions">
                      <div>
                        <button className={'roster-icon-button' + (player.captain ? ' roster-icon-button--captain' : '')} type="button" aria-pressed={player.captain}
                          onClick={() => onSetCaptain(player)} disabled={busy} title={player.captain ? 'Retirar capitania' : 'Tornar capitão'}
                          aria-label={player.captain ? `Retirar capitania de ${player.nick}` : `Tornar ${player.nick} capitão`}>
                          <Crown size={16} aria-hidden="true" />
                        </button>
                        <button className="roster-icon-button" type="button" onClick={() => onEdit(player)} title="Editar" aria-label={`Editar ${player.nick}`}>
                          <Pencil size={16} aria-hidden="true" />
                        </button>
                        <button className="roster-icon-button roster-icon-button--danger" type="button" onClick={() => setRemoveId(player.id)} title="Remover" aria-label={`Remover ${player.nick}`}>
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        ) : lane || text ? (
          <div className="roster-empty">
            <span className="roster-empty__icon"><Search size={22} aria-hidden="true" /></span>
            <h2>{text ? `Ninguém encontrado para “${query.trim()}”` : `Sem jogadores de ${lanes[lane]}`}</h2>
            <p>{text ? 'Confira o nick ou o Riot ID digitado.' : 'Escolha outra lane para ver os participantes.'}</p>
            <button type="button" className="roster-button" onClick={clearFilters}><X size={15} aria-hidden="true" /> Limpar filtros</button>
          </div>
        ) : (
          <div className="roster-empty">
            <span className="roster-empty__icon"><Users size={22} aria-hidden="true" /></span>
            <h2>Nenhum jogador cadastrado</h2>
            <p>{canEdit ? 'Cadastre a galera aqui ou mande o convite para cada um se inscrever.' : 'Aguardando o cadastro dos participantes.'}</p>
            {canEdit && <button type="button" className="roster-button roster-button--primary" onClick={() => onEdit(null)}><UserPlus size={16} aria-hidden="true" /> Cadastrar o primeiro</button>}
          </div>
        )}
      </div>
      {selectedForRemoval && canEdit && <RemoveDialog player={selectedForRemoval} onClose={() => setRemoveId(null)} onRemove={onRemove} />}
      {selectedProfile?.riotId && <ProfileDialog key={selectedProfile.id + ':' + selectedProfile.riotId} roomId={room.id} player={selectedProfile}
        token={token} sessionToken={sessionToken} canRefresh={viewer.role !== 'spectator'} onClose={() => setProfileId(null)} />}
    </section>
  );
}

const coreLanes = ['top', 'jungle', 'mid', 'adc', 'support'];

function teamLanes(members) {
  const covered = new Set(members.map(({ player }) => player.lane));
  const flexible = members.filter(({ player }) => player.lane === 'fill' || player.fill).length;
  return { covered, missing: coreLanes.filter((lane) => !covered.has(lane)), flexible };
}

function LaneCoverage({ members, full }) {
  const { covered, missing, flexible } = teamLanes(members);
  return (
    <div className="roster-team__lanes">
      <ul aria-label="Lanes do time">
        {coreLanes.map((lane) => (
          <li key={lane} className={covered.has(lane) ? 'is-covered' : undefined} title={`${lanes[lane]}: ${covered.has(lane) ? 'coberta' : 'sem jogador'}`}>
            <LaneIcon lane={lane} /><span className="visually-hidden">{lanes[lane]} {covered.has(lane) ? 'coberta' : 'sem jogador'}</span>
          </li>
        ))}
      </ul>
      <p className={missing.length && full ? 'is-warn' : undefined}>
        {missing.length ? <>Falta {missing.map((lane) => lanes[lane]).join(', ')}</> : 'Todas as lanes cobertas'}
        {flexible > 0 && <span> · {flexible} {flexible === 1 ? 'aceita' : 'aceitam'} Fill</span>}
      </p>
    </div>
  );
}

function TeamCard({ team, playerById, onEdit, swap, mine }) {
  const captain = playerById.get(team.captainId);
  if (!captain) return null;

  const picks = team.players.map((pick) => ({ player: playerById.get(pick.playerId), price: pick.price }))
    .filter((pick) => pick.player && pick.player.id !== captain.id);
  const members = [{ player: captain }, ...picks];
  const lineup = [...members].sort((a, b) => laneOrder.indexOf(a.player.lane) - laneOrder.indexOf(b.player.lane)
    || Number(b.player.id === captain.id) - Number(a.player.id === captain.id));
  const vacancies = Math.max(0, teamSize - members.length);
  const name = teamName(team, captain);
  const full = members.length === teamSize;
  const spent = picks.reduce((total, pick) => total + (pick.price ?? 0), 0);
  const missingRiot = members.filter(({ player }) => !/^[^#,]+#[^#,\s]+$/u.test(player.riotId?.trim() ?? '')).length;
  const search = full && !missingRiot
    ? new URLSearchParams({ summoners: members.map(({ player }) => player.riotId.trim()).join(',') })
    : null;
  const selectedHere = swap?.selected?.captainId === team.captainId;

  return (
    <article className={`roster-panel roster-team${mine ? ' is-mine' : ''}${swap?.selected && !selectedHere ? ' is-swap-target' : ''}`}>
      <header className="roster-team__heading">
        <div className="roster-team__identity">
          <TeamLogo team={team} className="roster-team__logo" fallback={<Avatar player={captain} />} />
          <div className="roster-team__name">
            <h2 title={name}>{name}</h2>
            <span><Crown size={12} aria-hidden="true" /> {captain.nick}{mine && <b className="roster-team__mine">Seu time</b>}</span>
          </div>
        </div>
        {onEdit && <button className="roster-icon-button" type="button" title="Editar nome e escudo" aria-label={`Editar ${name}`} onClick={() => onEdit(team)}><Pencil size={15} aria-hidden="true" /></button>}
      </header>
      <dl className="roster-team__figures">
        <div><dt>Saldo</dt><dd><Coins size={14} aria-hidden="true" /> {team.balance}</dd></div>
        <div><dt>Gasto</dt><dd>{spent}</dd></div>
        <div className="roster-team__squad">
          <dt>Elenco</dt><dd>{members.length}<small>/{teamSize}</small></dd>
          <span className="roster-team__meter" aria-hidden="true">
            {Array.from({ length: teamSize }, (_, index) => <span key={index} data-filled={index < members.length} />)}
          </span>
        </div>
      </dl>
      <LaneCoverage members={members} full={full} />
      <ul className="roster-team__members">
        {lineup.map(({ player, price }) => (
          <li key={player.id} className={swap?.selected?.playerId === player.id ? 'is-swap-selected' : undefined}>
            <div className="roster-person">
              <Avatar player={player} />
              <div className="roster-person__name">
                <strong>{player.nick}</strong>
                {player.id === captain.id && <CaptainBadge />}
              </div>
            </div>
            <LaneBadge lane={player.lane} fill={player.fill} />
            <span className="roster-team__price" title={price === undefined ? 'Capitão' : `Comprado por ${price} ${price === 1 ? 'moeda' : 'moedas'}`}>
              {price !== undefined && <><Coins size={14} aria-hidden="true" /><span aria-label={`${price} moedas`}>{price}</span></>}
            </span>
            {swap && <SwapButton swap={swap} player={player} team={team} name={name} captain={player.id === captain.id} />}
          </li>
        ))}
        {Array.from({ length: vacancies }, (_, index) => (
          <li className="roster-team__vacancy" key={index}>
            <span className="roster-team__vacancy-icon"><Users size={16} aria-hidden="true" /></span> Vaga livre
          </li>
        ))}
      </ul>
      {full && (
        <footer className="roster-team__actions">
          {search ? (
            <a className="roster-button" href={`https://op.gg/pt/lol/multisearch/br?${search}`} target="_blank" rel="noopener noreferrer"
              aria-label={`Ver time no OP.GG · ${name} (abre em nova aba)`}>
              Ver time no OP.GG <ExternalLink size={15} aria-hidden="true" />
            </a>
          ) : <p><ExternalLink size={13} aria-hidden="true" /> Multi-Busca do OP.GG: falta o Riot ID de {missingRiot} {missingRiot === 1 ? 'jogador' : 'jogadores'}.</p>}
        </footer>
      )}
    </article>
  );
}

function SwapButton({ swap, player, team, name, captain }) {
  const { selected, busy, onPick } = swap;
  if (captain) return <span className="roster-team__swap-spacer" aria-hidden="true" />;
  if (selected?.playerId === player.id) {
    return <button className="roster-icon-button roster-icon-button--captain" type="button" disabled={busy} title="Cancelar troca"
      aria-label={`Cancelar troca de ${player.nick}`} onClick={() => onPick(null)}><X size={15} aria-hidden="true" /></button>;
  }
  if (selected && selected.captainId === team.captainId) return <span className="roster-team__swap-spacer" aria-hidden="true" />;
  const label = selected ? `Trocar ${selected.nick} por ${player.nick}` : `Trocar ${player.nick} de time`;
  return <button className={'roster-icon-button' + (selected ? ' roster-icon-button--swap-target' : '')} type="button" disabled={busy}
    title={selected ? `Trocar por ${selected.nick}` : 'Escolher para trocar'} aria-label={label}
    onClick={() => onPick({ playerId: player.id, captainId: team.captainId, nick: player.nick, team: name })}><ArrowLeftRight size={15} aria-hidden="true" /></button>;
}

export function TeamsView({ room, viewer, onSave, onSwap }) {
  const [editor, setEditor] = useState(null);
  const [swapMode, setSwapMode] = useState(false);
  const [swapFrom, setSwapFrom] = useState(null);
  const [swapping, setSwapping] = useState(false);
  const [swapNotice, setSwapNotice] = useState('');
  const canSwap = viewer?.role === 'organizer' && Boolean(onSwap) && room.status === 'complete';

  async function pickSwap(choice) {
    setSwapNotice('');
    if (!choice || !swapFrom) { setSwapFrom(choice); return; }
    setSwapping(true);
    try {
      if (await onSwap([swapFrom.playerId, choice.playerId])) {
        setSwapNotice(`${swapFrom.nick} e ${choice.nick} trocaram de time.`);
        setSwapFrom(null);
      }
    } finally {
      setSwapping(false);
    }
  }

  function toggleSwapMode() {
    setSwapMode((on) => !on);
    setSwapFrom(null);
    setSwapNotice('');
  }

  const swap = canSwap && swapMode ? { selected: swapFrom, busy: swapping, onPick: (choice) => void pickSwap(choice) } : undefined;
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const playerById = new Map(room.players.map((player) => [player.id, player]));
  const teamsReady = room.teams.length >= 2 && room.teams.every((team) => playerById.has(team.captainId)
    && 1 + team.players.filter((pick) => playerById.has(pick.playerId) && pick.playerId !== team.captainId).length >= teamSize);
  const ownId = viewer?.role === 'organizer' ? viewer.playerId : viewer?.captainId;

  async function exportImage() {
    setExporting(true);
    setExportError('');
    try {
      const { downloadLineupImage } = await import('./lineupImage.js');
      await downloadLineupImage(room);
    } catch (error) {
      setExportError(error?.message || 'Não foi possível gerar a imagem.');
    } finally {
      setExporting(false);
    }
  }
  const captains = new Set(room.teams.map((team) => team.captainId));
  const eligible = room.players.filter((player) => !player.captain && !captains.has(player.id));
  const canEdit = viewer?.role === 'organizer' && Boolean(onSave);
  const canCreate = canEdit && room.status === 'setup';
  const openSlots = room.teams.reduce((total, team) => total + Math.max(0, teamSize - 1 - team.players.length), 0);
  const spent = room.teams.reduce((total, team) => total + team.players.reduce((sum, pick) => sum + (pick.price ?? 0), 0), 0);

  async function save(team) {
    setSaving(true);
    try {
      await onSave(team);
      setEditor(null);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="roster-teams-section" aria-label="Times">
      {(canCreate || room.teams.length > 0) && (
        <div className="roster-panel__toolbar roster-teams__toolbar">
          <div>
            <div className="roster-panel__stats">
              <span className="roster-panel__count"><Swords size={17} aria-hidden="true" /><b>{room.teams.length}</b> {room.teams.length === 1 ? 'time' : 'times'}</span>
              <span className="roster-panel__count"><Users size={17} aria-hidden="true" /><b>{openSlots}</b> {openSlots === 1 ? 'vaga livre' : 'vagas livres'}</span>
              {room.status !== 'setup' && <span className="roster-panel__count"><Coins size={17} aria-hidden="true" /><b>{spent}</b> {spent === 1 ? 'moeda gasta' : 'moedas gastas'}</span>}
            </div>
            {canCreate && !eligible.length && room.teams.length > 0 && <p>Cadastre um jogador sem time para criar outro.</p>}
            {exportError && <p className="roster-form__error" role="alert">{exportError}</p>}
          </div>
          <div className="roster-teams__actions">
            {canSwap && (
              <button className={'roster-button' + (swapMode ? ' roster-button--active' : '')} type="button" aria-pressed={swapMode} onClick={toggleSwapMode}>
                {swapMode ? <Check size={17} aria-hidden="true" /> : <ArrowLeftRight size={17} aria-hidden="true" />} {swapMode ? 'Concluir trocas' : 'Trocar jogadores'}
              </button>
            )}
            {teamsReady && (
              <button className="roster-button" type="button" disabled={exporting} onClick={() => void exportImage()}>
                {exporting ? <LoaderCircle className="roster-spinner" size={17} aria-hidden="true" /> : <Download size={17} aria-hidden="true" />}
                {exporting ? 'Gerando imagem…' : 'Exportar imagem'}
              </button>
            )}
            {canCreate && (
              <button className="roster-button roster-button--primary" type="button" disabled={!eligible.length} onClick={() => setEditor({ team: null })}>
                <Plus size={17} aria-hidden="true" /> Criar time
              </button>
            )}
          </div>
        </div>
      )}
      {swap && (
        <div className={`roster-swapbar${swapFrom ? ' is-picking' : ''}`} role="status">
          <ArrowLeftRight size={17} aria-hidden="true" />
          <p>
            {swapping ? 'Trocando…' : swapFrom
              ? <>Trocando <strong>{swapFrom.nick}</strong>{swapFrom.team ? ` (${swapFrom.team})` : ''}. Agora escolha um jogador de outro time.</>
              : swapNotice || 'Escolha o primeiro jogador da troca. Capitães ficam no próprio time.'}
          </p>
          {swapFrom && <button type="button" className="roster-button" onClick={() => setSwapFrom(null)} disabled={swapping}>Cancelar</button>}
        </div>
      )}
      {room.teams.length ? (
        <section className="roster-teams" aria-label="Composição dos times">
          {room.teams.map((team) => <TeamCard key={team.captainId} team={team} playerById={playerById} swap={swap} mine={team.captainId === ownId}
            onEdit={canEdit ? (current) => setEditor({ team: current }) : undefined} />)}
        </section>
      ) : (
        <div className="roster-panel"><RosterEmpty icon={Swords} title="Nenhum time formado" description={canCreate && !eligible.length ? 'Cadastre um jogador para criar o primeiro time.' : 'Os times aparecem assim que os capitães forem definidos.'} /></div>
      )}
      {canEdit && editor && (editor.team || canCreate) && (
        <DialogFrame title={editor.team ? 'Editar time' : 'Criar time'} className="roster-dialog--team" onClose={() => setEditor(null)} locked={saving}>
          <TeamDialog existing={editor.team} captain={playerById.get(editor.team?.captainId)} captains={eligible} saving={saving}
            onUpload={(file) => resizePhoto(file, { logo: true })} onSave={save} onClose={() => setEditor(null)} />
        </DialogFrame>
      )}
    </section>
  );
}

async function resizePhoto(file, { logo = false } = {}) {
  const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
  const description = logo ? 'um logo' : 'uma foto';
  if (!validTypes.includes(file.type)) throw new Error(`Selecione ${description} em PNG, JPG ou WebP.`);
  if (file.size > 10 * 1024 * 1024) throw new Error(`Selecione ${description} de até 10 MB.`);

  const image = await createImageBitmap(file).catch(() => { throw new Error(logo ? 'Não foi possível abrir esse logo.' : 'Não foi possível abrir essa foto.'); });
  try {
    const sourceSize = logo ? Math.max(image.width, image.height) : Math.min(image.width, image.height);
    const size = Math.min(sourceSize, 240);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d');
    if (logo) {
      const scale = size / sourceSize;
      const width = image.width * scale;
      const height = image.height * scale;
      context.drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
      return canvas.toDataURL('image/webp', 0.9);
    }
    context.fillStyle = '#242731';
    context.fillRect(0, 0, size, size);
    context.drawImage(image, (image.width - sourceSize) / 2, (image.height - sourceSize) / 2, sourceSize, sourceSize, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', 0.86);
  } finally {
    image.close();
  }
}

function PlayerForm({ existing, roomId, token, sessionToken, onClose, onSave, startingBalance = STARTING_BALANCE }) {
  const [nick, setNick] = useState(existing?.nick ?? '');
  const [riotId, setRiotId] = useState(existing?.riotId ?? '');
  const [photo, setPhoto] = useState(existing?.photo ?? '');
  const [lane, setLane] = useState(existing?.lane ?? '');
  const [fill, setFill] = useState(Boolean(existing?.fill));
  const [captain, setCaptain] = useState(Boolean(existing?.captain));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const uploadInput = useRef(null);
  const riotHelp = useId();

  async function importProfile() {
    const value = riotId.trim().replace(/\s*#\s*/, '#');
    if (!/^[^#]+#[^#]+$/.test(value)) {
      setNotice('');
      setError('Digite o Riot ID com a tag, como Nome#BR1.');
      return;
    }

    setError('');
    setNotice('');
    setBusy('profile');

    try {
      const query = new URLSearchParams({ riotId: value, room: roomId });
      const response = await fetch(`/api/riot/profile?${query}`, { headers: roomHeaders(token, sessionToken) });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result) throw new Error(result?.error || 'Não foi possível consultar o perfil da Riot.');
      setRiotId(result.riotId);
      setPhoto(result.photo);
      setNick((current) => current.trim() ? current : result.riotId.split('#')[0]);
      setNotice('Ícone do perfil importado.');
    } catch (reason) {
      setError(reason.message || 'Não foi possível consultar o perfil da Riot.');
    } finally {
      setBusy('');
    }
  }

  async function uploadPhoto(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setError('');
    setNotice('');
    setBusy('upload');

    try {
      setPhoto(await resizePhoto(file));
      setNotice('Foto pronta para salvar.');
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy('');
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    if (!nick.trim()) {
      setError('Informe o nick do jogador.');
      return;
    }

    setError('');
    setBusy('save');
    try {
      await onSave({
        id: existing?.id,
        nick: nick.trim(),
        riotId: riotId.trim().replace(/\s*#\s*/, '#'),
        photo: photo === (existing?.photo ?? '') ? undefined : photo,
        lane,
        fill: fill || lane === 'fill',
        captain,
      });
    } catch (reason) {
      setError(reason.message || 'Não foi possível salvar o jogador.');
    } finally {
      setBusy('');
    }
  }

  return (
    <DialogFrame title={existing ? 'Editar jogador' : 'Cadastrar jogador'} className="roster-dialog--player" onClose={onClose} locked={busy === 'save'}>
      <form className="roster-form" onSubmit={submit}>
        <div className="roster-form__photo">
          <Avatar player={{ nick, photo }} />
          <div>
            <label className="roster-form__label" htmlFor={riotHelp + '-photo'}>Foto do jogador</label>
            <div className="roster-form__photo-actions">
              <input id={riotHelp + '-photo'} hidden ref={uploadInput} type="file" accept="image/png,image/jpeg,image/webp" onChange={uploadPhoto} />
              <button className="roster-button" type="button" onClick={() => uploadInput.current.click()} disabled={Boolean(busy)}>
                {busy === 'upload' ? <LoaderCircle className="roster-spinner" size={17} aria-hidden="true" /> : <ImagePlus size={17} aria-hidden="true" />} Enviar foto
              </button>
              {photo && (
                <button className="roster-icon-button roster-icon-button--danger" type="button" onClick={() => { setPhoto(''); setNotice(''); }} disabled={Boolean(busy)} aria-label="Remover foto">
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>
        <label className="roster-form__field">
          <span className="roster-form__label">Nick</span>
          <input name="nick" value={nick} onChange={(event) => setNick(event.target.value)} placeholder="Nick do jogador" maxLength={32} required data-dialog-focus disabled={busy === 'save'} />
        </label>
        <LanePicker value={lane} onChange={setLane} disabled={busy === 'save'} />
        <div className="roster-form__field">
          <label className="roster-form__label" htmlFor={riotHelp + '-id'}>Riot ID <span>Opcional</span></label>
          <div className="roster-form__riot">
            <input id={riotHelp + '-id'} name="riotId" value={riotId} onChange={(event) => setRiotId(event.target.value)} onBlur={() => setRiotId((value) => value.trim().replace(/\s*#\s*/, '#'))} placeholder="Nome#BR1" maxLength={50} aria-describedby={riotHelp} disabled={busy === 'save' || busy === 'profile'} />
            <button className="roster-button" type="button" onClick={importProfile} disabled={Boolean(busy)}>
              {busy === 'profile' ? <LoaderCircle className="roster-spinner" size={16} aria-hidden="true" /> : <Search size={16} aria-hidden="true" />}
              {busy === 'profile' ? 'Buscando…' : 'Buscar ícone'}
            </button>
          </div>
          <p id={riotHelp} className="roster-form__help">Importe o ícone oficial de um perfil no servidor BR.</p>
        </div>
        <div className="roster-form__options">
          <label className="roster-form__option">
            <input type="checkbox" name="fill" checked={fill || lane === 'fill'} onChange={(event) => setFill(event.target.checked)} disabled={busy === 'save' || lane === 'fill'} />
            <span><strong>Aceita Fill</strong><small>Joga em outras lanes</small></span>
          </label>
          <label className="roster-form__option">
            <input type="checkbox" name="captain" checked={captain} onChange={(event) => setCaptain(event.target.checked)} disabled={busy === 'save'} />
            <span><strong>Capitão</strong><small>Começa com {startingBalance} moedas</small></span>
          </label>
        </div>
        {error && <p className="roster-form__error" role="alert">{error}</p>}
        {!error && notice && <p className="roster-form__notice" role="status"><Check size={17} aria-hidden="true" /> {notice}</p>}
        <div className="roster-dialog__actions">
          <button className="roster-button" type="button" onClick={onClose} disabled={busy === 'save'}>Cancelar</button>
          <button className="roster-button roster-button--primary" type="submit" disabled={Boolean(busy)}>
            {busy === 'save' ? 'Salvando…' : existing ? 'Salvar alterações' : 'Cadastrar jogador'}
          </button>
        </div>
      </form>
    </DialogFrame>
  );
}

export function PlayerDialog({ open, existing, roomId, token, sessionToken, onClose, onSave, startingBalance }) {
  if (!open) return null;

  return <PlayerForm key={existing?.id ?? 'new'} existing={existing} roomId={roomId} token={token} sessionToken={sessionToken} onClose={onClose} onSave={onSave} startingBalance={startingBalance} />;
}
