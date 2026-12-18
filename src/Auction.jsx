import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, ArrowRight, Check, ChevronDown, ChevronRight, Clock3, Coins, Crown, Gavel, Link2,
  Pause, Play, Radio, Settings2, Shuffle, TimerReset, Trophy, Users, UserRoundPlus, Volume2, VolumeX,
} from 'lucide-react';
import { PACES, TEAM_SIZE, draftPool, maximumBid, openSlots, paceOf } from '../server/auction-rules.mjs';
import { LaneIcon, lanes } from './lanes.jsx';
import { teamCountOf } from '../server/tournament-format.mjs';
import { Avatar, LaneBadge, ProfileDialog } from './Roster.jsx';
import { TeamLogo, teamName } from './TeamIdentity.jsx';
import { useAuctionSound } from './useAuctionSound.js';
import './auction-turns.css';
import './auction-live.css';

const bidIncrements = [1, 2, 5, 10];
const coreLanes = ['top', 'jungle', 'mid', 'adc', 'support'];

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

// True when the team has no one yet for the lane this player mains.
function needsLane(team, player, find) {
  return Boolean(team && player && openSlots(team) > 0 && missingLanes(team, find).includes(player.lane));
}

const reserveHint = 'O lance máximo guarda 1 moeda para cada outra vaga que o time ainda precisa preencher.';

function saleDetail(entry) {
  return { random: 'sorteio', noBid: 'sem lance', lastTeam: 'última vaga' }[entry.assignment] ?? '';
}

function ownCaptainId(room, viewer) {
  const id = viewer.role === 'organizer' ? viewer.playerId : viewer.captainId;
  return room.teams.some((team) => team.captainId === id) ? id : null;
}

// Mirrors the server: with no bid, the player goes to the open team with the most coins.
function noBidTeams(room) {
  const open = room.teams.filter((team) => openSlots(team) > 0);
  const richest = Math.max(...open.map(({ balance }) => balance));
  return open.filter(({ balance }) => balance === richest);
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
    <div className={'auction-clock' + (value <= 5 && !clock.paused ? ' is-urgent' : '') + (clock.paused ? ' is-paused' : '')} role="timer" aria-label={label}>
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
  const mode = room.paused ? 'Pausado' : !live ? { setup: 'Preparação', complete: 'Leilão encerrado' }[room.status] : 'Em leilão';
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
      <div className={'auction-stagebar__tools' + (live && organizer ? ' has-controls' : '')}>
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
        <button className="auction-sound auction-sound--toggle" type="button" aria-label="Som do leilão" aria-pressed={sound.enabled}
          disabled={!sound.available} title={!sound.available ? 'Som indisponível neste navegador' : undefined} onClick={sound.toggle}>
          <SoundIcon size={15} aria-hidden="true" /><span>Som <strong>{sound.enabled ? 'ativo' : 'mudo'}</strong></span>
        </button>
      </div>
    </header>
  );
}

function SetupDeck({ room, onAction, busy }) {
  const current = room.pace ?? 'normal';
  return (
    <div className="auction-setup">
      <div className="auction-setup__pace">
        <span className="auction-setup__label">Ritmo dos lances</span>
        <div className="auction-setup__options" role="radiogroup" aria-label="Ritmo do leilão">
          {Object.entries(PACES).map(([id, pace]) => {
            const selected = current === id;
            return (
              <button key={id} type="button" role="radio" aria-checked={selected} className="auction-setup__option"
                disabled={busy} onClick={() => !selected && onAction({ type: 'setPace', pace: id })}>
                <span className="auction-setup__option-name">{selected && <Check size={13} aria-hidden="true" />}{pace.label}</span>
                <strong>{pace.lotMs / 1000}<small>s</small></strong>
                <span className="auction-setup__option-detail">por jogador · lance garante {pace.resetMs / 1000}s</span>
              </button>
            );
          })}
        </div>
      </div>
      <button className="auction-setup__start" type="button" disabled={busy} onClick={() => onAction({ type: 'start' })}>
        <Play size={20} aria-hidden="true" /> Iniciar leilão
      </button>
    </div>
  );
}

function Welcome({ room, viewer, onAdd, onRegister, onInvite, onTeams, onSettings, onAction, busy, sound }) {
  const organizer = viewer.role === 'organizer';
  const complete = room.status === 'complete';
  const teamCount = teamCountOf(room);
  const count = room.players.length - room.teams.length;
  const slots = (teamCount ?? room.teams.length) * (TEAM_SIZE - 1);
  const captainsReady = teamCount ? room.teams.length === teamCount : room.teams.length >= 2;
  const missingCaptains = teamCount ? teamCount - room.teams.length : Math.max(0, 2 - room.teams.length);
  const ready = captainsReady && count > 0 && count <= slots;
  const waitingForPlayers = room.players.every(({ id }) => id === viewer.playerId);
  const pace = paceOf(room);
  let button;
  let secondary;
  let instruction;

  if (complete) {
    button = <button className="button primary" onClick={onTeams}><Trophy size={17} aria-hidden="true" /> Ver os times <ArrowRight size={16} aria-hidden="true" /></button>;
    instruction = 'Confira os resultados e as escalações.';
  } else if (organizer && captainsReady && count > slots) {
    button = <button className="button primary" onClick={onAdd}><Users size={17} aria-hidden="true" /> Revisar jogadores <ArrowRight size={16} aria-hidden="true" /></button>;
    instruction = teamCount
      ? `Há ${count} jogadores para ${slots} vagas (${teamCount} times de 4). Tire ${count - slots} da lista ou aumente o número de times.`
      : 'Há mais jogadores que vagas. Ajuste a lista ou indique mais capitães.';
  } else if (organizer && ready) {
    instruction = 'Os jogadores entram em ordem sorteada e qualquer capitão dá lance a qualquer momento. Sem lance, o jogador vai por 1 moeda para o time com mais saldo.';
  } else if (organizer && room.access === 'password' && !room.demo && waitingForPlayers) {
    button = <button className="button primary" onClick={onInvite}><Link2 size={17} aria-hidden="true" /> Convidar jogadores <ArrowRight size={16} aria-hidden="true" /></button>;
    secondary = <button className="button secondary" onClick={onRegister}><UserRoundPlus size={17} aria-hidden="true" /> Cadastrar jogador</button>;
    instruction = room.visibility === 'open'
      ? 'Compartilhe o link ou envie o código da sala para a galera entrar.'
      : 'Compartilhe o link ou envie o código e a senha da sala.';
  } else if (organizer) {
    button = <button className="button primary" onClick={onAdd}>{room.players.length ? <Users size={17} aria-hidden="true" /> : <UserRoundPlus size={17} aria-hidden="true" />} {room.players.length ? 'Gerenciar jogadores' : 'Cadastrar jogadores'} <ArrowRight size={16} aria-hidden="true" /></button>;
    instruction = teamCount
      ? `Esta sala tem ${teamCount} times. ${room.teams.length ? `Já são ${room.teams.length} capitães: ` : ''}${missingCaptains > 0 ? `falta${missingCaptains === 1 ? '' : 'm'} ${missingCaptains} para liberar o leilão.` : 'marque os capitães na lista de jogadores.'}`
      : 'Cadastre a galera e escolha pelo menos dois capitães para liberar o leilão.';
  } else {
    instruction = `O leilão começa quando o organizador iniciar. Cada jogador fica ${seconds(pace.lotMs)} em leilão, em ordem sorteada.`;
  }

  const paid = room.history.filter((entry) => entry.captainId);
  const top = paid.reduce((best, entry) => (!best || entry.amount > best.amount ? entry : best), null);
  const topNick = top && room.players.find(({ id }) => id === top.playerId)?.nick;
  const figures = complete ? [
    { label: 'Jogadores comprados', value: paid.length },
    { label: 'Moedas gastas', value: paid.reduce((total, entry) => total + entry.amount, 0) },
    { label: topNick ? 'Maior compra · ' + topNick : 'Maior compra', value: top?.amount ?? 0 },
  ] : [
    { label: 'Jogadores no leilão', value: count, warn: captainsReady && count > slots },
    { label: 'Capitães', value: room.teams.length, of: teamCount, warn: room.players.length > 0 && !captainsReady },
    { label: count > slots && captainsReady ? `Vagas no draft · sobram ${count - slots}` : 'Vagas no draft', value: slots },
  ];

  const showSetup = organizer && ready && room.status === 'setup';
  return (
    <section className={'auction-welcome' + (showSetup ? ' has-setup' : '')} aria-labelledby="auction-welcome-heading">
      <StageBar room={room} sound={sound} />
      <div className="auction-welcome__body">
        <h2 id="auction-welcome-heading">{complete ? <>Times <em>definidos.</em></> : <>O draft <em>começa aqui.</em></>}</h2>
        <p>{instruction}</p>
        {(button || (organizer && room.status === 'setup')) && (
          <div className="auction-welcome__actions">
            {button}{secondary}
            {organizer && room.status === 'setup' && onSettings && (
              <button className="button secondary" onClick={onSettings}><Settings2 size={17} aria-hidden="true" /> Times, moedas e formato</button>
            )}
          </div>
        )}
      </div>
      {showSetup && <SetupDeck room={room} onAction={onAction} busy={busy} />}
      <dl className="auction-welcome__figures">
        {figures.map(({ label, value, of, warn }) => <div key={label} className={warn ? 'is-warn' : undefined}><dt>{label}</dt><dd>{numberLabel(value)}{of ? <small>/{numberLabel(of)}</small> : null}</dd></div>)}
      </dl>
    </section>
  );
}

function bidState(room, team) {
  const minimum = (room.bid?.amount ?? 0) + 1;
  const ceiling = maximumBid(team);
  if (openSlots(team) === 0) return { blocker: 'Time completo', ceiling, minimum };
  if (room.bid?.captainId === team.captainId) return { blocker: 'Maior lance', leading: true, ceiling, minimum };
  if (ceiling < minimum) return { blocker: `Saldo não cobre (máx. ${Math.max(0, ceiling)})`, ceiling, minimum };
  return { blocker: '', ceiling, minimum };
}

// Lane icons for the captain's own team: covered, still missing, and the lane of the player on the block.
function LaneNeeds({ team, player, find }) {
  const missing = new Set(missingLanes(team, find));
  return (
    <span className="auction-needs" aria-label={missing.size ? 'Falta no seu time: ' + [...missing].map((lane) => lanes[lane]).join(', ') : 'Todas as lanes cobertas'}>
      {coreLanes.map((lane) => (
        <span key={lane} title={lanes[lane] + (missing.has(lane) ? ': falta' : ': coberta')}
          className={'auction-needs__lane' + (missing.has(lane) ? ' is-missing' : ' is-covered') + (player?.lane === lane ? ' is-current' : '')}>
          <LaneIcon lane={lane} />
        </span>
      ))}
    </span>
  );
}

// Captains bid for their own team.
function BidPanel({ room, team, player, find, busy, onBid, remaining }) {
  const [custom, setCustom] = useState('');
  const [outbid, setOutbid] = useState(false);
  const wasLeading = useRef(false);
  const current = room.bid?.amount ?? 0;
  const { blocker, leading, ceiling, minimum } = bidState(room, team);
  const leaderId = room.bid?.captainId;
  const leader = room.teams.find(({ captainId }) => captainId === leaderId);

  useEffect(() => {
    if (leaderId === team.captainId) {
      wasLeading.current = true;
      setOutbid(false);
    } else if (wasLeading.current && leaderId) {
      wasLeading.current = false;
      setOutbid(true);
    }
  }, [leaderId, team.captainId]);

  const covered = outbid && !leading && leader;
  const fits = needsLane(team, player, find);
  const message = leading ? 'Seu time tem o maior lance. Se ninguém cobrir, leva o jogador.'
    : blocker === 'Time completo' ? 'Seu time já está completo.'
      : blocker ? `O saldo não cobre este lance: seu máximo é ${coins(Math.max(0, ceiling))}.`
        : covered ? `Seu lance foi coberto: ${teamName(leader, find(leader.captainId))} ofereceu ${coins(current)}.`
          : room.bid ? 'Cubra o lance para levar o jogador' : 'Abra o lance a partir de 1 moeda';
  const disabled = Boolean(blocker) || busy || remaining <= 0 || room.paused;
  const customValue = Number.parseInt(custom, 10);
  const customValid = Number.isInteger(customValue) && customValue >= minimum && customValue <= ceiling;
  const name = teamName(team, find(team.captainId));

  return (
    <div className={'auction-bids' + (leading ? ' is-leading' : '') + (covered ? ' is-outbid' : '')}>
      <div className="auction-bids__team">
        <TeamLogo team={team} className="auction-bids__logo" fallback={<Avatar player={find(team.captainId)} className="auction-bids__logo" />} />
        <span className="auction-bids__name"><strong>{name}</strong><small>Seu time · {team.players.length + 1}/{TEAM_SIZE}</small></span>
        {openSlots(team) > 0 && <LaneNeeds team={team} player={player} find={find} />}
        {fits && <span className="auction-bids__fit"><LaneIcon lane={player.lane} /> Preenche {lanes[player.lane]}</span>}
        <span className="auction-bids__wallet" title={reserveHint}><Coins size={15} aria-hidden="true" /> Saldo <strong>{team.balance}</strong> · máx. <strong>{Math.max(0, ceiling)}</strong></span>
      </div>
      <p className="auction-bids__message" aria-live="polite">{message}</p>
      <div className="auction-bids__actions">
        <div className="auction-bids__quick" role="group" aria-label="Lances rápidos">
          {bidIncrements.map((step) => {
            const next = current + step;
            return (
              <button key={step} className="auction-bids__option" type="button" onClick={() => onBid(team, next)}
                disabled={disabled || next > ceiling} aria-label={'+' + step + ': ofertar ' + coins(next)}>
                <strong>+{step}</strong><small>{coins(next)}</small>
              </button>
            );
          })}
          <button className="auction-bids__option auction-bids__option--max" type="button"
            disabled={disabled} onClick={() => onBid(team, ceiling)} aria-label={'Máximo: ofertar ' + coins(Math.max(0, ceiling))}>
            <strong>Máx.</strong><small>{coins(Math.max(0, ceiling))}</small>
          </button>
        </div>
        <form className="auction-bids__custom" onSubmit={(event) => { event.preventDefault(); if (customValid) { onBid(team, customValue); setCustom(''); } }}>
          <input type="number" inputMode="numeric" min={minimum} max={Math.max(minimum, ceiling)} placeholder={String(minimum)} value={custom}
            disabled={disabled} onChange={(event) => setCustom(event.target.value)} aria-label={`Valor do lance, de ${minimum} a ${Math.max(minimum, ceiling)}`} />
          <button className="button secondary" type="submit" disabled={disabled || !customValid}><Gavel size={16} aria-hidden="true" /> Ofertar</button>
        </form>
      </div>
    </div>
  );
}

// The organizer can bid for any team in one click, e.g. for a captain on voice chat.
function OrganizerBids({ room, find, player, ownId, busy, onBid, remaining }) {
  const current = room.bid?.amount ?? 0;
  const teams = [...room.teams].sort((a, b) => Number(b.captainId === ownId) - Number(a.captainId === ownId));
  const closed = busy || remaining <= 0 || room.paused;
  return (
    <div className="auction-bids auction-bids--organizer">
      <div className="auction-bids__heading">
        <p>Dar lance por um time</p>
        <span>{room.bid ? `Próximo lance: ${coins(current + 1)} ou mais` : 'Abre com 1 moeda'}</span>
      </div>
      <ul className="auction-org">
        {teams.map((team) => {
          const captain = find(team.captainId);
          const { blocker, leading, ceiling } = bidState(room, team);
          const off = closed || Boolean(blocker);
          return (
            <li key={team.captainId} className={(leading ? 'is-leading' : '') + (blocker && !leading ? ' is-blocked' : '')}>
              <TeamLogo team={team} className="auction-org__logo" fallback={<Avatar player={captain} className="auction-org__logo" />} />
              <span className="auction-org__name">
                <strong>{teamName(team, captain)}{team.captainId === ownId && <em> · seu time</em>}</strong>
                <small>{blocker || `Saldo ${team.balance} · máx. ${ceiling}`}
                  {needsLane(team, player, find) && <span className="auction-need"><LaneIcon lane={player.lane} /> precisa de {lanes[player.lane]}</span>}</small>
              </span>
              <span className="auction-org__buttons" role="group" aria-label={'Lances por ' + teamName(team, captain)}>
                {[1, 2, 5].map((step) => (
                  <button key={step} type="button" disabled={off || current + step > ceiling} onClick={() => onBid(team, current + step)}
                    aria-label={`+${step}: ${teamName(team, captain)} oferta ${coins(current + step)}`}>+{step}</button>
                ))}
                <button type="button" className="auction-org__max" disabled={off} onClick={() => onBid(team, ceiling)}
                  aria-label={`Máximo: ${teamName(team, captain)} oferta ${coins(Math.max(0, ceiling))}`}>Máx. {Math.max(0, ceiling)}</button>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function LotStage({ room, clock, player, find, viewer, actingId, busy, onAction, onProfile }) {
  const organizer = viewer.role === 'organizer';
  const team = room.teams.find(({ captainId }) => captainId === actingId);
  const leadingTeam = room.teams.find(({ captainId }) => captainId === room.bid?.captainId);
  const fallback = noBidTeams(room);
  const fallbackLabel = fallback.length === 1
    ? 'Sem lance: vai por 1 moeda para ' + teamName(fallback[0], find(fallback[0].captainId))
    : 'Sem lance: vai por 1 moeda para um dos times com mais saldo';
  const canBid = organizer || Boolean(team);

  function bid(bidder, amount) {
    if (!bidder || busy || clock.remaining <= 0) return;
    void onAction({ type: 'bid', captainId: bidder.captainId, playerId: player.id, amount });
  }

  return (
    <>
      <div className="auction-stage__showcase">
        <div className="auction-player">
          <div className="auction-player__portrait"><Avatar player={player} className="auction-player__avatar" /></div>
          <div className="auction-player__identity">
            <span className="auction-player__nominated"><Shuffle size={13} aria-hidden="true" /> Sorteado para o leilão</span>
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
            {leadingTeam ? (
              <span className="auction-price__leader">
                <TeamLogo team={leadingTeam} className="auction-price__logo" fallback={<Avatar player={find(leadingTeam.captainId)} className="auction-price__logo" />} />
                <small>{teamName(leadingTeam, find(leadingTeam.captainId))}</small>
              </span>
            ) : <small>{fallbackLabel}</small>}
          </div>
          <Clock clock={clock} />
        </div>
      </div>
      {organizer ? (
        <OrganizerBids room={room} find={find} player={player} ownId={actingId} busy={busy} onBid={bid} remaining={clock.remaining} />
      ) : canBid ? (
        <BidPanel room={room} team={team} player={player} find={find} busy={busy} onBid={bid} remaining={clock.remaining} />
      ) : (
        <p className="auction-stage__waiting" aria-live="polite">
          {clock.remaining <= 0 ? 'Encerrando o lote…' : leadingTeam ? `${teamName(leadingTeam, find(leadingTeam.captainId))} lidera. Quem der mais leva quando o tempo acabar.` : 'Ninguém deu lance ainda. ' + fallbackLabel + '.'}
        </p>
      )}
    </>
  );
}

function TeamStrip({ room, find, actingId }) {
  const fallback = room.bid ? [] : noBidTeams(room).map(({ captainId }) => captainId);
  const player = find(room.currentId);
  return (
    <section className="auction-turns" aria-labelledby="auction-order-heading">
      <header className="auction-turns__heading">
        <h3 id="auction-order-heading">Times</h3>
        <span><Coins size={14} aria-hidden="true" /> Saldo e lance máximo</span>
      </header>
      <ol className="auction-turns__order auction-strip" aria-labelledby="auction-order-heading">
        {room.teams.map((team, index) => {
          const captain = find(team.captainId);
          const name = teamName(team, captain);
          const leading = team.captainId === room.bid?.captainId;
          const full = openSlots(team) === 0;
          const state = leading ? 'Maior lance' : full ? 'Completo' : `máx. ${maximumBid(team)}`;
          const needs = needsLane(team, player, find);
          return (
            <li key={team.captainId} className={'auction-turn' + (needs ? ' has-need' : '') + (leading ? ' is-current' : '') + (full ? ' is-full' : '') + (team.captainId === actingId ? ' is-mine' : '') + (fallback.includes(team.captainId) ? ' is-fallback' : '')}>
              <span className="auction-turn__index" aria-hidden="true">{numberLabel(index + 1)}</span>
              <TeamLogo team={team} className="auction-turn__avatar" fallback={<Avatar player={captain} className="auction-turn__avatar" />} />
              <div className="auction-turn__copy">
                <strong title={name}>{name}{team.captainId === actingId && <em> · você</em>}</strong>
                <span>{coins(team.balance)} · {state}</span>
              </div>
              {needs && <span className="auction-strip__need" title={'Precisa de ' + lanes[player.lane]}><LaneIcon lane={player.lane} /><span className="visually-hidden">Precisa de {lanes[player.lane]}</span></span>}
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

// The most recent sale; it flashes for a few seconds when a lot closes.
function LastSale({ room, find }) {
  const count = room.history.length;
  const seen = useRef(count);
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (count <= seen.current) return undefined;
    seen.current = count;
    setFresh(true);
    const timer = setTimeout(() => setFresh(false), 5000);
    return () => clearTimeout(timer);
  }, [count]);

  const entry = room.history.at(-1);
  if (!entry) return null;
  const player = find(entry.playerId);
  const team = room.teams.find(({ captainId }) => captainId === entry.captainId);
  const detail = saleDetail(entry);
  return (
    <p className={'auction-lastsale' + (fresh ? ' is-fresh' : '')} role="status">
      <span className="auction-lastsale__label">{fresh ? <><Check size={14} aria-hidden="true" /> Vendido</> : 'Último'}</span>
      <Avatar player={player} className="auction-lastsale__avatar" />
      <strong>{player?.nick}</strong>
      {team ? (
        <>
          <ArrowRight size={14} aria-hidden="true" className="auction-lastsale__arrow" />
          <TeamLogo team={team} className="auction-lastsale__avatar" fallback={<Avatar player={find(team.captainId)} className="auction-lastsale__avatar" />} />
          <strong>{teamName(team, find(team.captainId))}</strong>
          <span className="auction-lastsale__price">{entry.assignment === 'random' ? <><Shuffle size={13} aria-hidden="true" /> sorteio</> : coins(entry.amount)}</span>
          {detail && entry.assignment !== 'random' && <em>{detail}</em>}
        </>
      ) : <em>ficou sem time</em>}
    </p>
  );
}

// Players still waiting for their lot, grouped by lane. The draw order stays secret.
function Pool({ room, find }) {
  const pool = draftPool(room).sort((a, b) => Object.keys(lanes).indexOf(a.lane) - Object.keys(lanes).indexOf(b.lane) || a.nick.localeCompare(b.nick));
  const current = find(room.currentId);
  return (
    <section className="auction-pool" aria-labelledby="auction-pool-heading">
      <div className="auction-rail-heading">
        <h2 id="auction-pool-heading"><Users size={17} aria-hidden="true" /> Na fila</h2>
        <span className="auction-ledger__total">{numberLabel(pool.length)}</span>
      </div>
      {pool.length ? (
        <>
          <ul className="auction-pool__lanes" aria-label="Jogadores na fila por lane">
            {coreLanes.map((lane) => {
              const total = pool.filter((player) => player.lane === lane).length;
              return (
                <li key={lane} className={total ? undefined : 'is-empty'} title={lanes[lane]}>
                  <LaneIcon lane={lane} /><strong>{total}</strong><span className="visually-hidden"> {lanes[lane]}</span>
                </li>
              );
            })}
          </ul>
          <ul className="auction-pool__list">
            {pool.map((player) => (
              <li key={player.id}>
                <Avatar player={player} />
                <strong>{player.nick}</strong>
                <LaneBadge lane={player.lane} fill={player.fill} />
              </li>
            ))}
          </ul>
        </>
      ) : <p className="auction-ledger__empty">{current ? `${current.nick} é o último jogador do leilão.` : 'Ninguém mais na fila.'}</p>}
    </section>
  );
}

function LiveStage({ room, clockOffset, find, viewer, onAction, onProfile, busy, sound }) {
  const clock = useClock(room, clockOffset);
  const actingId = ownCaptainId(room, viewer);
  const player = find(room.currentId);
  return (
    <section className={'auction-stage' + (room.paused ? ' is-paused' : '')} aria-labelledby="lot-heading">
      <StageBar room={room} sound={sound} organizer={viewer.role === 'organizer'} onAction={onAction} busy={busy} />
      {room.paused && <p className="auction-paused" role="status"><Pause size={16} aria-hidden="true" /> Leilão pausado pelo organizador.</p>}
      <LastSale room={room} find={find} />
      {player ? (
        <LotStage key={player.id} room={room} clock={clock} player={player} find={find} viewer={viewer} actingId={actingId}
          busy={busy} onAction={onAction} onProfile={onProfile} />
      ) : <p className="auction-stage__waiting" aria-live="polite">Sorteando o próximo jogador…</p>}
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
            const active = room.status === 'live' && team.captainId === room.bid?.captainId;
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
            const detail = entry.assignment === 'random' ? '' : saleDetail(entry);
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

export function Auction({ room, clockOffset = 0, viewer, token, sessionToken, onAdd, onRegister, onInvite, onTeams, onSettings, onAction, busy }) {
  const [profile, setProfile] = useState(null);
  const sound = useAuctionSound({ room, clockOffset });
  const players = useMemo(() => new Map(room.players.map((player) => [player.id, player])), [room.players]);
  const find = (id) => players.get(id);
  const live = room.status === 'live';

  return (
    <div className="auction-floor">
      {live ?
        <LiveStage room={room} clockOffset={clockOffset} find={find} viewer={viewer} onAction={onAction} onProfile={setProfile} busy={busy} sound={sound} /> :
        <Welcome room={room} viewer={viewer} onAdd={onAdd} onRegister={onRegister} onInvite={onInvite} onTeams={onTeams} onSettings={onSettings} onAction={onAction} busy={busy} sound={sound} />}
      <aside className="auction-floor__side" aria-label="Times e compras">
        <TeamsBoard room={room} find={find} onTeams={onTeams} />
        {live && <Pool room={room} find={find} />}
        <Results room={room} find={find} />
      </aside>
      {profile && <ProfileDialog roomId={room.id} player={profile} token={token} sessionToken={sessionToken}
        canRefresh={viewer.role !== 'spectator'} onClose={() => setProfile(null)} />}
    </div>
  );
}
