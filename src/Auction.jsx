import { useEffect, useMemo, useState } from 'react';
import {
  Activity, ArrowRight, Check, ChevronDown, ChevronRight, Clock3, Coins, Crown, Gavel, Hand, Link2, Minus,
  Pause, Play, Plus, Radio, Search, Shuffle, TimerReset, Trophy, Users, UserRoundPlus, Volume2, VolumeX, Zap,
} from 'lucide-react';
import { PACES, TEAM_SIZE, draftPool, maximumBid, openSlots, paceOf } from '../server/auction-rules.mjs';
import { LaneIcon, lanes } from './lanes.jsx';
import { Avatar, LaneBadge, ProfileDialog } from './Roster.jsx';
import { TeamLogo, teamName } from './TeamIdentity.jsx';
import { useAuctionSound } from './useAuctionSound.js';
import './auction-turns.css';
import './auction-nomination.css';

const bidIncrements = [1, 2, 5, 10];
const coreLanes = ['top', 'jungle', 'mid', 'adc', 'support'];
const laneFilters = ['all', ...coreLanes, 'fill'];

function coins(amount) {
  return amount + (amount === 1 ? ' moeda' : ' moedas');
}

function numberLabel(value) {
  return String(value).padStart(2, '0');
}

function seconds(ms) {
  return Math.round(ms / 1000) + 's';
}

function missingLanes(team, find) {
  if (!team) return [];
  const covered = new Set([team.captainId, ...team.players.map(({ playerId }) => playerId)].map((id) => find(id)?.lane));
  return coreLanes.filter((lane) => !covered.has(lane));
}

function ownCaptainId(room, viewer) {
  const id = viewer.role === 'organizer' ? viewer.playerId : viewer.captainId;
  return room.teams.some((team) => team.captainId === id) ? id : null;
}

function useClock(room, clockOffset) {
  const [localTime, setLocalTime] = useState(Date.now);
  const { deadlineAt } = room;
  useEffect(() => {
    if (!Number.isFinite(deadlineAt)) return;
    const tick = () => setLocalTime(Date.now());
    tick();
    const timer = setInterval(tick, 100);
    return () => clearInterval(timer);
  }, [deadlineAt]);

  if (room.paused) return { remaining: room.pausedRemainingMs ?? 0, total: room.clockMs || room.pausedRemainingMs || 1, paused: true };
  const total = room.clockMs || paceOf(room).lotMs;
  const remaining = Number.isFinite(deadlineAt) ? Math.max(0, Math.min(total, deadlineAt - localTime - clockOffset)) : 0;
  return { remaining, total, paused: false };
}

function Clock({ clock, label = 'Tempo restante' }) {
  const value = Math.ceil(clock.remaining / 1000);
  return (
    <div className={'auction-clock' + (value <= 3 && !clock.paused ? ' is-urgent' : '') + (clock.paused ? ' is-paused' : '')} role="timer" aria-label={label}>
      <span>{clock.paused ? <Pause size={15} aria-hidden="true" /> : <Clock3 size={15} aria-hidden="true" />} {clock.paused ? 'Pausado' : label}</span>
      <strong>{numberLabel(value)}<small> s</small></strong>
      <div className="auction-clock__track" aria-hidden="true" style={{ '--clock-progress': (clock.remaining / clock.total) * 100 + '%' }}><span /></div>
    </div>
  );
}

function StageBar({ room, sound, organizer, onAction, busy }) {
  const live = room.status === 'live';
  const ModeIcon = room.paused ? Pause : live ? Radio : room.status === 'complete' ? Trophy : Gavel;
  const SoundIcon = sound.enabled ? Volume2 : VolumeX;
  const mode = room.paused ? 'Pausado' : !live ? { setup: 'Preparação', complete: 'Leilão encerrado' }[room.status]
    : room.phase === 'nominate' ? 'Indicação' : 'Em leilão';
  const done = room.history.length;
  const total = done + (room.upcomingCount ?? 0) + (room.currentId ? 1 : 0);
  const position = Math.min(total, done + 1);
  return (
    <header className="auction-stagebar">
      <span className="auction-stagebar__mode"><ModeIcon size={15} aria-hidden="true" /> {mode}</span>
      {live && total > 0 && (
        <div className="auction-stagebar__progress">
          <span>Jogador <strong>{numberLabel(position)}</strong> <span className="auction-stagebar__divider">/</span> {numberLabel(total)}</span>
          <span className="auction-stagebar__progress-track" style={{ '--lot-progress': done / total * 100 + '%' }} aria-hidden="true"><span /></span>
        </div>
      )}
      <div className="auction-stagebar__tools">
        {live && organizer && (
          <>
            <button className="auction-sound" type="button" disabled={busy || room.paused} onClick={() => onAction({ type: 'extendClock' })} title="Dar mais 15 segundos">
              <TimerReset size={15} aria-hidden="true" /><span>+15s</span>
            </button>
            <button className="auction-sound" type="button" disabled={busy} aria-pressed={Boolean(room.paused)}
              onClick={() => onAction({ type: room.paused ? 'resumeAuction' : 'pauseAuction' })}>
              {room.paused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}<span>{room.paused ? 'Retomar' : 'Pausar'}</span>
            </button>
          </>
        )}
        <button className="auction-sound" type="button" aria-label="Som do leilão" aria-pressed={sound.enabled}
          disabled={!sound.available} title={!sound.available ? 'Som indisponível neste navegador' : undefined} onClick={sound.toggle}>
          <SoundIcon size={15} aria-hidden="true" /><span>Som <strong>{sound.enabled ? 'ativo' : 'mudo'}</strong></span>
        </button>
      </div>
    </header>
  );
}

function PacePicker({ room, onAction, busy }) {
  return (
    <div className="auction-pace" role="radiogroup" aria-label="Ritmo do leilão">
      {Object.entries(PACES).map(([id, pace]) => {
        const selected = (room.pace ?? 'normal') === id;
        return (
          <button key={id} type="button" role="radio" aria-checked={selected} className={'auction-pace__option' + (selected ? ' is-selected' : '')}
            disabled={busy} onClick={() => !selected && onAction({ type: 'setPace', pace: id })}>
            <strong>{pace.label}</strong>
            <small>{seconds(pace.nominateMs)} para indicar · {seconds(pace.lotMs)} por lote · volta a {seconds(pace.resetMs)}</small>
          </button>
        );
      })}
    </div>
  );
}

function Welcome({ room, viewer, onAdd, onRegister, onInvite, onTeams, onAction, busy, sound }) {
  const organizer = viewer.role === 'organizer';
  const complete = room.status === 'complete';
  const count = room.players.length - room.teams.length;
  const slots = room.teams.length * (TEAM_SIZE - 1);
  const ready = room.teams.length >= 2 && count > 0 && count <= slots;
  const waitingForPlayers = room.players.every(({ id }) => id === viewer.playerId);
  const pace = paceOf(room);
  let button;
  let secondary;
  let instruction;

  if (complete) {
    button = <button className="button primary" onClick={onTeams}><Trophy size={17} aria-hidden="true" /> Ver os times <ArrowRight size={16} aria-hidden="true" /></button>;
    instruction = 'Confira os resultados e as escalações.';
  } else if (organizer && room.teams.length >= 2 && count > slots) {
    button = <button className="button primary" onClick={onAdd}><Users size={17} aria-hidden="true" /> Revisar jogadores <ArrowRight size={16} aria-hidden="true" /></button>;
    instruction = 'Há mais jogadores que vagas. Ajuste a lista ou indique mais capitães.';
  } else if (organizer && ready) {
    button = <button className="button primary" disabled={busy} onClick={() => onAction({ type: 'start' })}><Play size={17} aria-hidden="true" /> Iniciar leilão <ArrowRight size={16} aria-hidden="true" /></button>;
    instruction = `Os capitães se revezam indicando jogadores. Quem indica já abre com 1 moeda, e qualquer capitão pode cobrir. Escolha o ritmo:`;
  } else if (organizer && room.access === 'password' && !room.demo && waitingForPlayers) {
    button = <button className="button primary" onClick={onInvite}><Link2 size={17} aria-hidden="true" /> Convidar jogadores <ArrowRight size={16} aria-hidden="true" /></button>;
    secondary = <button className="button secondary" onClick={onRegister}><UserRoundPlus size={17} aria-hidden="true" /> Cadastrar jogador</button>;
    instruction = room.visibility === 'open'
      ? 'Compartilhe o link ou envie o código da sala para a galera entrar.'
      : 'Compartilhe o link ou envie o código e a senha da sala.';
  } else if (organizer) {
    button = <button className="button primary" onClick={onAdd}>{room.players.length ? <Users size={17} aria-hidden="true" /> : <UserRoundPlus size={17} aria-hidden="true" />} {room.players.length ? 'Gerenciar jogadores' : 'Cadastrar jogadores'} <ArrowRight size={16} aria-hidden="true" /></button>;
    instruction = 'Cadastre a galera e escolha pelo menos dois capitães para liberar o leilão.';
  } else {
    instruction = `O leilão começa quando o organizador iniciar. Cada capitão terá ${seconds(pace.nominateMs)} para indicar um jogador.`;
  }

  const paid = room.history.filter((entry) => entry.captainId);
  const figures = complete ? [
    { label: 'Jogadores comprados', value: paid.length },
    { label: 'Moedas gastas', value: paid.reduce((total, entry) => total + entry.amount, 0) },
    { label: 'Maior compra', value: paid.reduce((top, entry) => Math.max(top, entry.amount), 0) },
  ] : [
    { label: 'Jogadores', value: room.players.length },
    { label: 'Capitães', value: room.teams.length },
    { label: 'Vagas no draft', value: slots },
  ];

  return (
    <section className="auction-welcome" aria-labelledby="auction-welcome-heading">
      <StageBar room={room} sound={sound} />
      <div className="auction-welcome__body">
        <h2 id="auction-welcome-heading">{complete ? <>Times <em>definidos.</em></> : <>O draft <em>começa aqui.</em></>}</h2>
        <p>{instruction}</p>
        {organizer && ready && room.status === 'setup' && <PacePicker room={room} onAction={onAction} busy={busy} />}
        {button && <div className="auction-welcome__actions">{button}{secondary}</div>}
      </div>
      <dl className="auction-welcome__figures">
        {figures.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{numberLabel(value)}</dd></div>)}
      </dl>
    </section>
  );
}

function AmountStepper({ value, min, max, onChange, disabled }) {
  return (
    <div className="auction-stepper" role="group" aria-label="Valor do lance">
      <button type="button" disabled={disabled || value <= min} onClick={() => onChange(value - 1)} aria-label="Diminuir"><Minus size={15} /></button>
      <input type="number" inputMode="numeric" min={min} max={max} value={value} disabled={disabled}
        onChange={(event) => onChange(Math.max(min, Math.min(max, Number.parseInt(event.target.value, 10) || min)))} aria-label="Moedas" />
      <button type="button" disabled={disabled || value >= max} onClick={() => onChange(value + 1)} aria-label="Aumentar"><Plus size={15} /></button>
    </div>
  );
}

function PoolPicker({ room, find, canPick, team, busy, onNominate, onProfile }) {
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [amount, setAmount] = useState(1);
  const pool = draftPool(room);
  const needed = missingLanes(team, find);
  const max = maximumBid(team);
  const text = query.trim().toLocaleLowerCase('pt-BR');
  const visible = pool.filter((player) => (filter === 'all' || player.lane === filter || (filter === 'fill' && player.fill)) &&
    (!text || player.nick.toLocaleLowerCase('pt-BR').includes(text) || player.riotId?.toLocaleLowerCase('pt-BR').includes(text)));
  const choice = selected && pool.find(({ id }) => id === selected);
  const counts = Object.fromEntries(laneFilters.map((lane) => [lane, lane === 'all' ? pool.length : pool.filter((player) => player.lane === lane || (lane === 'fill' && player.fill)).length]));

  return (
    <div className="auction-pool">
      <div className="auction-pool__toolbar">
        <div className="auction-pool__filters" role="group" aria-label="Filtrar por rota">
          {laneFilters.map((lane) => (
            <button key={lane} type="button" aria-pressed={filter === lane} className={needed.includes(lane) && canPick ? 'is-needed' : undefined}
              onClick={() => setFilter(lane)} disabled={!counts[lane] && lane !== 'all'}>
              {lane === 'all' ? 'Todos' : <><LaneIcon lane={lane} /> {lanes[lane]}</>} <small>{counts[lane]}</small>
            </button>
          ))}
        </div>
        <label className="auction-pool__search">
          <Search size={15} aria-hidden="true" />
          <input type="search" placeholder="Buscar jogador" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
      </div>
      {canPick && needed.length > 0 && (
        <p className="auction-pool__hint">Seu time ainda não tem: {needed.map((lane) => lanes[lane]).join(' · ')}</p>
      )}
      <ul className="auction-pool__list">
        {visible.map((player) => {
          const isSelected = choice?.id === player.id;
          return (
            <li key={player.id} className={isSelected ? 'is-selected' : undefined}>
              <button type="button" className="auction-pool__player" disabled={!canPick || busy} aria-pressed={isSelected}
                onClick={() => { setSelected(isSelected ? null : player.id); setAmount(1); }}>
                <Avatar player={player} />
                <span className="auction-pool__name">
                  <strong>{player.nick}</strong>
                  <span className="auction-pool__meta"><LaneBadge lane={player.lane} fill={player.fill} />{player.riotId && <small>{player.riotId}</small>}</span>
                </span>
                {isSelected && <Check className="auction-pool__check" size={17} aria-hidden="true" />}
              </button>
              {player.riotId && <button type="button" className="auction-pool__opgg" onClick={() => onProfile(player)} aria-label={'Ver perfil de ' + player.nick + ' no OP.GG'}><Activity size={14} aria-hidden="true" /></button>}
            </li>
          );
        })}
        {!visible.length && <li className="auction-pool__empty">Nenhum jogador com esse filtro.</li>}
      </ul>
      {canPick && (
        <div className="auction-pool__confirm">
          {choice ? (
            <>
              <span className="auction-pool__confirm-label">Indicar <strong>{choice.nick}</strong> abrindo com</span>
              <AmountStepper value={amount} min={1} max={max} onChange={setAmount} disabled={busy} />
              <button className="button primary" type="button" disabled={busy} onClick={() => onNominate(choice.id, amount)}>
                <Hand size={17} aria-hidden="true" /> Indicar
              </button>
            </>
          ) : <span className="auction-pool__confirm-label">Escolha um jogador da lista para colocar em leilão.</span>}
        </div>
      )}
    </div>
  );
}

function NominationStage({ room, clock, find, viewer, actingId, busy, onAction, onProfile }) {
  const team = room.teams.find(({ captainId }) => captainId === room.nominatorId);
  const captain = find(room.nominatorId);
  const name = teamName(team, captain);
  const mine = actingId === room.nominatorId || viewer.role === 'organizer';
  const ownTurn = actingId === room.nominatorId;
  return (
    <>
      <div className="auction-nominate">
        <div className="auction-nominate__who">
          <TeamLogo team={team} className="auction-nominate__logo" fallback={<Avatar player={captain} className="auction-nominate__logo" />} />
          <div>
            <span>{ownTurn ? 'Sua vez' : 'Vez de indicar'}</span>
            <h2>{ownTurn ? 'Escolha quem vai a leilão' : name}</h2>
            <p>{ownTurn
              ? `Seu time abre com o lance. Se o tempo acabar, indicamos alguém por 1 moeda.`
              : viewer.role === 'organizer' ? `Você pode indicar por ${captain?.nick ?? 'este capitão'}.` : `${captain?.nick ?? 'O capitão'} está escolhendo. Planeje seus lances.`}</p>
          </div>
        </div>
        <Clock clock={clock} label="Tempo para indicar" />
      </div>
      <PoolPicker key={room.nominatorId + ':' + room.history.length} room={room} find={find} canPick={mine && !room.paused} team={team} busy={busy}
        onProfile={onProfile}
        onNominate={(playerId, amount) => onAction({ type: 'nominate', captainId: room.nominatorId, playerId, amount })} />
    </>
  );
}

function BidPanel({ room, team, organizer, actingId, setActingId, busy, onBid, find, remaining }) {
  const [custom, setCustom] = useState('');
  const current = room.bid?.amount ?? 0;
  const minimum = current + 1;
  const ceiling = maximumBid(team);
  const leading = team && room.bid?.captainId === team.captainId;
  let blocker = '';
  if (!team) blocker = organizer ? 'Escolha por qual time dar o lance.' : '';
  else if (openSlots(team) === 0) blocker = 'Este time já está completo.';
  else if (leading) blocker = 'Este time tem o maior lance. Se ninguém cobrir, leva o jogador.';
  else if (ceiling < minimum) blocker = `O saldo não cobre: o máximo deste time é ${coins(Math.max(0, ceiling))}.`;
  const disabled = Boolean(blocker) || busy || remaining <= 0 || room.paused;
  const customValue = Number.parseInt(custom, 10);
  const customValid = Number.isInteger(customValue) && customValue >= minimum && customValue <= ceiling;

  return (
    <div className="auction-bids">
      <div className="auction-bids__heading">
        {organizer ? (
          <label className="auction-bids__team">
            Lance por
            <select value={actingId ?? ''} onChange={(event) => setActingId(event.target.value || null)}>
              <option value="">Escolha um time</option>
              {room.teams.map((entry) => <option key={entry.captainId} value={entry.captainId}>{teamName(entry, find(entry.captainId))}</option>)}
            </select>
          </label>
        ) : <p aria-live="polite">{blocker || 'Cubra o lance para levar o jogador'}</p>}
        {team && <span><Coins size={15} aria-hidden="true" /> Saldo {team.balance} · máx. {Math.max(0, ceiling)}</span>}
      </div>
      {organizer && blocker && <p className="auction-bids__note">{blocker}</p>}
      <div className="auction-bids__actions">
        <div className="auction-bids__quick" role="group" aria-label="Lances rápidos">
          {bidIncrements.map((step) => {
            const next = current + step;
            return (
              <button key={step} className="auction-bids__option" type="button" onClick={() => onBid(next)}
                disabled={disabled || next > ceiling} aria-label={'+' + step + ': ofertar ' + coins(next)}>
                <strong>+{step}</strong><small>{coins(next)}</small>
              </button>
            );
          })}
          <button className="auction-bids__option auction-bids__option--max" type="button"
            disabled={disabled} onClick={() => onBid(ceiling)} aria-label={'Máximo: ofertar ' + coins(Math.max(0, ceiling))}>
            <strong>Máx.</strong><small>{coins(Math.max(0, ceiling))}</small>
          </button>
        </div>
        <form className="auction-bids__custom" onSubmit={(event) => { event.preventDefault(); if (customValid) { onBid(customValue); setCustom(''); } }}>
          <input type="number" inputMode="numeric" min={minimum} max={Math.max(minimum, ceiling)} placeholder={String(minimum)} value={custom}
            disabled={disabled} onChange={(event) => setCustom(event.target.value)} aria-label="Valor do lance" />
          <button className="button secondary" type="submit" disabled={disabled || !customValid}><Gavel size={16} aria-hidden="true" /> Ofertar</button>
        </form>
      </div>
    </div>
  );
}

function LotStage({ room, clock, player, find, viewer, actingId, setActingId, busy, onAction, onProfile }) {
  const organizer = viewer.role === 'organizer';
  const team = room.teams.find(({ captainId }) => captainId === actingId);
  const leadingTeam = room.teams.find(({ captainId }) => captainId === room.bid?.captainId);
  const nominatorTeam = room.teams.find(({ captainId }) => captainId === room.nominatedBy);
  const canBid = organizer || Boolean(team);

  function bid(amount) {
    if (!team || busy || clock.remaining <= 0) return;
    void onAction({ type: 'bid', captainId: team.captainId, playerId: player.id, amount });
  }

  return (
    <>
      <div className="auction-stage__showcase">
        <div className="auction-player">
          <div className="auction-player__portrait"><Avatar player={player} className="auction-player__avatar" /></div>
          <div className="auction-player__identity">
            <span className="auction-player__nominated">
              {room.autoNominated ? <><Zap size={13} aria-hidden="true" /> Indicação automática</> : <><Hand size={13} aria-hidden="true" /> Indicado por</>} {teamName(nominatorTeam, find(room.nominatedBy))}
            </span>
            <h2 id="lot-heading">{player.nick}</h2>
            <LaneBadge lane={player.lane} fill={player.fill} />
            {player.riotId && <div className="auction-player__riot">
              <span>{player.riotId}</span>
              <button className="auction-player__profile" type="button" onClick={() => onProfile(player)}
                aria-label={'Ver perfil de ' + player.nick + ' no OP.GG'}><Activity size={14} aria-hidden="true" /> OP.GG</button>
            </div>}
          </div>
        </div>
        <div className="auction-score">
          <div key={room.bid?.amount} className="auction-price is-fresh" aria-live="polite" aria-atomic="true">
            <span><Coins size={15} aria-hidden="true" /> Maior lance</span>
            <strong>{numberLabel(room.bid?.amount ?? 0)}</strong>
            <small>{leadingTeam ? teamName(leadingTeam, find(leadingTeam.captainId)) : '—'}</small>
          </div>
          <Clock clock={clock} />
        </div>
      </div>
      {canBid ? (
        <BidPanel room={room} team={team} organizer={organizer} actingId={actingId} setActingId={setActingId}
          busy={busy} onBid={bid} find={find} remaining={clock.remaining} />
      ) : (
        <p className="auction-stage__waiting" aria-live="polite">
          {clock.remaining <= 0 ? 'Encerrando o lote…' : `${leadingTeam ? teamName(leadingTeam, find(leadingTeam.captainId)) : 'Ninguém'} lidera. Quem der mais leva quando o tempo acabar.`}
        </p>
      )}
    </>
  );
}

function TeamStrip({ room, find, actingId }) {
  const order = room.nominationOrder?.length ? room.nominationOrder : room.teams.map(({ captainId }) => captainId);
  const teams = order.map((id) => room.teams.find(({ captainId }) => captainId === id)).filter(Boolean);
  return (
    <section className="auction-turns" aria-labelledby="auction-order-heading">
      <header className="auction-turns__heading">
        <h3 id="auction-order-heading">Ordem de indicação</h3>
        <span><Shuffle size={14} aria-hidden="true" /> Sorteada no início</span>
      </header>
      <ol className="auction-turns__order auction-strip" aria-labelledby="auction-order-heading">
        {teams.map((team, index) => {
          const captain = find(team.captainId);
          const name = teamName(team, captain);
          const nominating = room.phase === 'nominate' && team.captainId === room.nominatorId;
          const leading = room.phase === 'bidding' && team.captainId === room.bid?.captainId;
          const full = openSlots(team) === 0;
          const state = nominating ? 'Indicando' : leading ? 'Maior lance' : full ? 'Completo' : `máx. ${maximumBid(team)}`;
          return (
            <li key={team.captainId} className={'auction-turn' + (nominating || leading ? ' is-current' : '') + (full ? ' is-full' : '') + (team.captainId === actingId ? ' is-mine' : '')}
              aria-current={nominating ? 'step' : undefined}>
              <span className="auction-turn__index" aria-hidden="true">{numberLabel(index + 1)}</span>
              <TeamLogo team={team} className="auction-turn__avatar" fallback={<Avatar player={captain} className="auction-turn__avatar" />} />
              <div className="auction-turn__copy">
                <strong title={name}>{name}</strong>
                <span>{coins(team.balance)} · {state}</span>
              </div>
              <span className="auction-strip__slots" aria-label={`${team.players.length + 1} de ${TEAM_SIZE} jogadores`}>
                {Array.from({ length: TEAM_SIZE }, (_, slot) => <i key={slot} data-filled={slot <= team.players.length} />)}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function LiveStage({ room, clockOffset, find, viewer, onAction, onProfile, busy, sound }) {
  const clock = useClock(room, clockOffset);
  const own = ownCaptainId(room, viewer);
  const [picked, setPicked] = useState(own);
  const actingId = viewer.role === 'organizer' ? picked : own;
  const player = find(room.currentId);
  return (
    <section className={'auction-stage' + (room.paused ? ' is-paused' : '')} aria-labelledby="lot-heading">
      <StageBar room={room} sound={sound} organizer={viewer.role === 'organizer'} onAction={onAction} busy={busy} />
      {room.paused && <p className="auction-paused" role="status"><Pause size={16} aria-hidden="true" /> Leilão pausado pelo organizador.</p>}
      {room.phase === 'bidding' && player ? (
        <LotStage key={player.id} room={room} clock={clock} player={player} find={find} viewer={viewer} actingId={actingId}
          setActingId={setPicked} busy={busy} onAction={onAction} onProfile={onProfile} />
      ) : (
        <NominationStage room={room} clock={clock} find={find} viewer={viewer} actingId={actingId} busy={busy} onAction={onAction} onProfile={onProfile} />
      )}
      <TeamStrip room={room} find={find} actingId={actingId} />
    </section>
  );
}

function TeamsBoard({ room, find, onTeams }) {
  return (
    <section className="auction-teamboard" aria-labelledby="auction-teamboard-heading">
      <div className="auction-rail-heading">
        <h2 id="auction-teamboard-heading"><Crown size={17} aria-hidden="true" /> {room.status === 'live' ? 'Times no leilão' : 'Times'}</h2>
        {room.teams.length > 0 && <button className="auction-teamboard__link" type="button" onClick={onTeams}>Ver times <ChevronRight size={14} aria-hidden="true" /></button>}
      </div>
      {room.teams.length ? (
        <div className="auction-teamboard__list">
          {room.teams.map((team) => {
            const captain = find(team.captainId);
            const name = teamName(team, captain);
            const active = room.status === 'live' && (team.captainId === room.nominatorId || team.captainId === room.bid?.captainId);
            const selected = team.players.length + 1;
            const missing = room.status === 'live' && openSlots(team) > 0 ? missingLanes(team, find) : [];
            return (
              <details key={team.captainId} className={'auction-team' + (active ? ' is-current' : '')}>
                <summary>
                  <TeamLogo team={team} fallback={<Avatar player={captain} />} />
                  <span className="auction-team__name">
                    <strong>{name}</strong>
                    <small>{selected} / {TEAM_SIZE} no time{missing.length > 0 && <> · falta {missing.map((lane) => lanes[lane]).join(', ')}</>}</small>
                  </span>
                  <span className="auction-team__balance"><Coins size={15} aria-hidden="true" /> {coins(team.balance)}</span>
                  <ChevronDown className="auction-team__chevron" size={16} aria-hidden="true" />
                </summary>
                <ul className="auction-team__slots" aria-label={'Escalação · ' + name}>
                  <li>
                    <div className="auction-team__member"><Crown size={15} aria-hidden="true" /><strong>{captain?.nick}</strong></div>
                    <LaneBadge lane={captain?.lane} fill={captain?.fill} />
                  </li>
                  {team.players.map(({ playerId, price }) => {
                    const member = find(playerId);
                    return (
                      <li key={playerId}>
                        <div className="auction-team__member"><Avatar player={member} /><strong>{member?.nick}</strong></div>
                        <LaneBadge lane={member?.lane} fill={member?.fill} />
                        <small>{coins(price)}</small>
                      </li>
                    );
                  })}
                  {Array.from({ length: Math.max(0, TEAM_SIZE - selected) }, (_, index) => (
                    <li key={'vacancy-' + index} className="auction-team__vacancy"><span aria-hidden="true" /> Vaga livre</li>
                  ))}
                </ul>
              </details>
            );
          })}
        </div>
      ) : (
        <div className="auction-teamboard__empty">
          <strong>Nenhum capitão definido</strong>
          <p>Marque quem vai liderar cada time no cadastro dos jogadores.</p>
        </div>
      )}
    </section>
  );
}

function Results({ room, find }) {
  const teams = new Map(room.teams.map((team) => [team.captainId, team]));
  return (
    <section className="auction-ledger" aria-labelledby="history-heading">
      <div className="auction-rail-heading">
        <h2 id="history-heading"><Gavel size={17} aria-hidden="true" /> Compras</h2>
        <span className="auction-ledger__total">{numberLabel(room.history.length)}</span>
      </div>
      {room.history.length ? (
        <ul className="results-list auction-ledger__list">
          {[...room.history].reverse().map((entry, index) => {
            const detail = entry.assignment === 'lastTeam' ? 'Último time com vaga'
              : entry.autoNominated ? 'Indicação automática'
                : entry.nominatedBy && entry.nominatedBy !== entry.captainId ? 'Indicado por ' + teamName(teams.get(entry.nominatedBy), find(entry.nominatedBy)) : '';
            return (
              <li key={entry.playerId}>
                <span className="auction-ledger__index" aria-hidden="true">{numberLabel(room.history.length - index)}</span>
                <Avatar player={find(entry.playerId)} />
                <div className="auction-ledger__entry">
                  <strong>{find(entry.playerId)?.nick}</strong>
                  <span>{entry.captainId ? teamName(teams.get(entry.captainId), find(entry.captainId)) : 'Sem time'}{detail && <em> · {detail}</em>}</span>
                </div>
                {entry.assignment === 'random' ? (
                  <span className="auction-ledger__badge auction-ledger__badge--draw"><Shuffle size={14} aria-hidden="true" /> Sorteio</span>
                ) : entry.captainId && (
                  <span className="auction-ledger__badge"><Coins size={14} aria-hidden="true" /> {entry.amount}</span>
                )}
              </li>
            );
          })}
        </ul>
      ) : <p className="auction-ledger__empty">As compras aparecem aqui quando cada lote termina.</p>}
    </section>
  );
}

export function Auction({ room, clockOffset = 0, viewer, token, sessionToken, onAdd, onRegister, onInvite, onTeams, onAction, busy }) {
  const [profile, setProfile] = useState(null);
  const sound = useAuctionSound({ room, clockOffset });
  const players = useMemo(() => new Map(room.players.map((player) => [player.id, player])), [room.players]);
  const find = (id) => players.get(id);
  const live = room.status === 'live';

  return (
    <div className="auction-floor">
      {live ?
        <LiveStage room={room} clockOffset={clockOffset} find={find} viewer={viewer} onAction={onAction} onProfile={setProfile} busy={busy} sound={sound} /> :
        <Welcome room={room} viewer={viewer} onAdd={onAdd} onRegister={onRegister} onInvite={onInvite} onTeams={onTeams} onAction={onAction} busy={busy} sound={sound} />}
      <aside className="auction-floor__side" aria-label="Times e compras">
        <TeamsBoard room={room} find={find} onTeams={onTeams} />
        <Results room={room} find={find} />
      </aside>
      {profile && <ProfileDialog roomId={room.id} player={profile} token={token} sessionToken={sessionToken}
        canRefresh={viewer.role !== 'spectator'} onClose={() => setProfile(null)} />}
    </div>
  );
}
