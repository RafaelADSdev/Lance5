import { useEffect, useRef, useState } from 'react';
import {
  Activity, ArrowRight, ChevronDown, ChevronLeft, ChevronRight, Clock3, Coins, Crown, Gavel,
  Link2, Play, Radio, Shuffle, SkipForward, Trophy, Users, UserRoundPlus, Volume2, VolumeX,
} from 'lucide-react';
import { Avatar, LaneBadge, ProfileDialog } from './Roster.jsx';
import { TeamLogo, teamName } from './TeamIdentity.jsx';
import { useAuctionSound } from './useAuctionSound.js';
import './auction-turns.css';

const teamSize = 5;
const lotDurationMs = 10_000;
const bidIncrements = [1, 2, 5, 10];
const stageLabels = { setup: 'Preparação', live: 'Em leilão', complete: 'Leilão encerrado' };

function bidCeiling(team) {
  if (!team) return 0;
  const openSlots = teamSize - 1 - team.players.length;
  return openSlots > 0 ? team.balance - (openSlots - 1) : 0;
}

function coins(amount) {
  return amount + (amount === 1 ? ' moeda' : ' moedas');
}

function numberLabel(value) {
  return String(value).padStart(2, '0');
}

function StageBar({ state, lot, total, sound, requeued }) {
  const ModeIcon = state === 'live' ? Radio : state === 'complete' ? Trophy : Gavel;
  const SoundIcon = sound.enabled ? Volume2 : VolumeX;
  return (
    <header className="auction-stagebar">
      <span className="auction-stagebar__mode"><ModeIcon size={15} aria-hidden="true" /> {requeued ? 'Segunda chance' : stageLabels[state]}</span>
      {lot && (
        <div className="auction-stagebar__progress">
          <span>Lote <strong>{numberLabel(lot)}</strong> <span className="auction-stagebar__divider">/</span> {numberLabel(total)}</span>
          <span className="auction-stagebar__progress-track" style={{ '--lot-progress': lot / total * 100 + '%' }} aria-hidden="true"><span /></span>
        </div>
      )}
      <button className="auction-sound" type="button" aria-label="Som do leilão" aria-pressed={sound.enabled}
        disabled={!sound.available} title={!sound.available ? 'Som indisponível neste navegador' : undefined} onClick={sound.toggle}>
        <SoundIcon size={15} aria-hidden="true" /><span>Som <strong>{sound.enabled ? 'ativo' : 'mudo'}</strong></span>
      </button>
    </header>
  );
}

function Welcome({ room, viewer, onAdd, onRegister, onInvite, onTeams, onAction, busy, sound }) {
  const organizer = viewer.role === 'organizer';
  const complete = room.status === 'complete';
  const count = room.players.length - room.teams.length;
  const slots = room.teams.length * (teamSize - 1);
  const ready = room.teams.length >= 2 && count > 0 && count <= slots;
  const waitingForPlayers = room.players.every(({ id }) => id === viewer.playerId);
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
    button = <button className="button primary" disabled={busy} onClick={() => onAction({ type: 'start' })}><Play size={17} aria-hidden="true" /> Sortear e iniciar <ArrowRight size={16} aria-hidden="true" /></button>;
    instruction = 'A ordem dos jogadores será sorteada. O relógio volta a 10 segundos a cada lance.';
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
    instruction = 'O leilão começa assim que o organizador fizer o sorteio.';
  }

  const figures = complete ? [
    { label: 'Lotes encerrados', value: room.history.length },
    { label: 'Arrematados', value: room.history.filter((entry) => entry.captainId && entry.assignment !== 'random').length },
    { label: 'Sorteados', value: room.history.filter((entry) => entry.assignment === 'random').length },
  ] : [
    { label: 'Jogadores', value: room.players.length },
    { label: 'Capitães', value: room.teams.length },
    { label: 'Vagas no draft', value: slots },
  ];

  return (
    <section className="auction-welcome" aria-labelledby="auction-welcome-heading">
      <StageBar state={room.status} sound={sound} />
      <div className="auction-welcome__body">
        <h2 id="auction-welcome-heading">{complete ? <>Times <em>definidos.</em></> : <>O draft <em>começa aqui.</em></>}</h2>
        <p>{instruction}</p>
        {button && <div className="auction-welcome__actions">{button}{secondary}</div>}
      </div>
      <dl className="auction-welcome__figures">
        {figures.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{numberLabel(value)}</dd></div>)}
      </dl>
    </section>
  );
}

function useLotTimer(deadlineAt, clockOffset) {
  const [localTime, setLocalTime] = useState(Date.now);
  useEffect(() => {
    if (!Number.isFinite(deadlineAt)) return;
    const tick = () => setLocalTime(Date.now());
    tick();
    const timer = setInterval(tick, 100);
    return () => clearInterval(timer);
  }, [deadlineAt]);

  return Number.isFinite(deadlineAt)
    ? Math.max(0, Math.min(lotDurationMs, deadlineAt - localTime - clockOffset))
    : 0;
}

function LotClock({ remaining }) {
  const seconds = Math.ceil(remaining / 1000);
  return (
    <div className={'auction-clock' + (seconds <= 3 ? ' is-urgent' : '')} role="timer" aria-label="Tempo restante">
      <span><Clock3 size={15} aria-hidden="true" /> Tempo restante</span>
      <strong>{numberLabel(seconds)}<small> s</small></strong>
      <div className="auction-clock__track" aria-hidden="true" style={{ '--clock-progress': (remaining / lotDurationMs) * 100 + '%' }}><span /></div>
    </div>
  );
}

function TurnBoard({ room, find }) {
  const order = useRef(null);
  const active = useRef(null);
  const returning = room.turnDirection === -1;
  const DirectionIcon = returning ? ChevronLeft : ChevronRight;

  useEffect(() => {
    if (!active.current || !order.current) return;
    const slot = active.current.getBoundingClientRect();
    const row = order.current.getBoundingClientRect();
    if (slot.left < row.left) order.current.scrollLeft += slot.left - row.left;
    else if (slot.right > row.right) order.current.scrollLeft += slot.right - row.right;
  }, [room.turnCaptainId]);

  return (
    <section className="auction-turns" aria-labelledby="auction-order-heading">
      <header className="auction-turns__heading">
        <h3 id="auction-order-heading">Ordem dos capitães</h3>
        {room.turnCaptainId && <span><DirectionIcon size={16} aria-hidden="true" /> {returning ? 'Para a esquerda' : 'Para a direita'}</span>}
      </header>
      <ol className="auction-turns__order" ref={order} aria-labelledby="auction-order-heading" tabIndex={0}>
        {room.teams.map((team, index) => {
          const captain = find(team.captainId);
          const name = teamName(team, captain);
          const theirTurn = team.captainId === room.turnCaptainId;
          const isLeading = team.captainId === room.bid?.captainId;
          return (
            <li key={team.captainId} ref={theirTurn ? active : undefined} className={'auction-turn' + (theirTurn ? ' is-current' : '')} aria-current={theirTurn ? 'step' : undefined}>
              <span className="auction-turn__index" aria-hidden="true">{numberLabel(index + 1)}</span>
              <TeamLogo team={team} className="auction-turn__avatar" fallback={<Avatar player={captain} className="auction-turn__avatar" />} />
              <div className="auction-turn__copy">
                <strong title={name}>{name}</strong>
                <span>{theirTurn ? 'Na vez' : isLeading ? 'Maior lance' : coins(team.balance)}</span>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function BidControls({ room, captain, team, remaining, myTurn, busy, onBid, onPass }) {
  const current = room.bid?.amount ?? 0;
  const maximum = bidCeiling(team);
  const disabled = busy || remaining <= 0;

  return (
    <div className="auction-bids">
      <div className="auction-bids__heading">
        <p aria-live="polite">{remaining <= 0 ? 'Encerrando o lote…' : myTurn ? 'Sua vez de dar lance' : 'Vez de ' + captain?.nick}</p>
        <span><Coins size={15} aria-hidden="true" /> Saldo: {coins(team.balance)}</span>
      </div>
      <div className="auction-bids__actions">
        <div className="auction-bids__quick" role="group" aria-label="Lances rápidos">
          {bidIncrements.map((step) => {
            const next = current + step;
            return (
              <button key={step} className="auction-bids__option" type="button" onClick={() => onBid(next)}
                disabled={disabled || next > maximum} aria-label={'+' + step + ': ofertar ' + coins(next)}>
                <strong>+{step}</strong><small>{coins(next)}</small>
              </button>
            );
          })}
          <button className="auction-bids__option auction-bids__option--max" type="button"
            disabled={disabled} onClick={() => onBid(maximum)} aria-label={'Máximo: ofertar ' + coins(maximum)}>
            <strong>Máx.</strong><small>{coins(maximum)}</small>
          </button>
        </div>
        <button className="button secondary auction-bids__pass" type="button" disabled={disabled} onClick={onPass}>
          <SkipForward size={17} aria-hidden="true" /> Passar a vez
        </button>
      </div>
    </div>
  );
}

function Lot({ room, clockOffset, player, find, viewer, onAction, onProfile, busy, sound }) {
  const remaining = useLotTimer(room.deadlineAt, clockOffset);
  const minimum = (room.bid?.amount ?? 0) + 1;
  const currentTeam = room.teams.find((team) => team.captainId === room.turnCaptainId);
  const captain = find(room.turnCaptainId);
  const maximum = bidCeiling(currentTeam);
  const leadingTeam = room.bid && room.teams.find((team) => team.captainId === room.bid.captainId);
  const ownCaptainId = viewer.role === 'organizer' ? viewer.playerId : viewer.captainId;
  const myTurn = Boolean(ownCaptainId && ownCaptainId === room.turnCaptainId);
  const canAct = Boolean(currentTeam && (myTurn || viewer.role === 'organizer') && maximum >= minimum);
  const lotNumber = room.history.length + 1;
  const lotTotal = lotNumber + (room.upcomingCount ?? 0);
  const noBidMessage = room.currentWasRequeued
    ? 'Sem lance, vai para um time por sorteio.'
    : 'Sem lance, vai para o fim da fila.';
  let statusMessage = 'Aguardando o fim da contagem.';
  if (remaining <= 0) statusMessage = 'Encerrando o lote…';
  else if (captain) statusMessage = 'Vez de ' + captain.nick + '.';

  function actOnTurn(type, bidAmount) {
    if (!canAct || busy || room.deadlineAt <= Date.now() + clockOffset) return;
    if (type === 'bid' && (!Number.isInteger(bidAmount) || bidAmount < minimum || bidAmount > maximum)) return;
    void onAction({ type, captainId: currentTeam.captainId, playerId: player.id, turnVersion: room.turnVersion, amount: bidAmount });
  }

  return (
    <section className="auction-stage" aria-labelledby="lot-heading">
      <StageBar state="live" lot={lotNumber} total={lotTotal} sound={sound} requeued={room.currentWasRequeued} />
      <div className="auction-stage__showcase">
        <div className="auction-player">
          <div className="auction-player__portrait"><Avatar player={player} className="auction-player__avatar" /></div>
          <div className="auction-player__identity">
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
          <div className="auction-price" aria-live="polite" aria-atomic="true">
            <span><Coins size={15} aria-hidden="true" /> Maior lance</span>
            <strong>{numberLabel(room.bid?.amount ?? 0)}</strong>
            <small>{leadingTeam ? teamName(leadingTeam, find(leadingTeam.captainId)) : noBidMessage}</small>
          </div>
          <LotClock remaining={remaining} />
        </div>
      </div>
      {canAct ? (
        <BidControls room={room} captain={captain} team={currentTeam} remaining={remaining}
          myTurn={myTurn} busy={busy} onBid={(next) => actOnTurn('bid', next)} onPass={() => actOnTurn('passTurn')} />
      ) : (
        <p className="auction-stage__waiting" aria-live="polite">{statusMessage}</p>
      )}
      <TurnBoard room={room} find={find} />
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
            const theirTurn = team.captainId === room.turnCaptainId;
            const selected = team.players.length + 1;
            return (
              <details key={team.captainId} className={'auction-team' + (theirTurn ? ' is-current' : '')} open={theirTurn || undefined}>
                <summary>
                  <TeamLogo team={team} fallback={<Avatar player={captain} />} />
                  <span className="auction-team__name"><strong>{name}</strong><small>{selected} / {teamSize} no time</small></span>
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
                  {Array.from({ length: Math.max(0, teamSize - selected) }, (_, index) => (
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
        <h2 id="history-heading"><Gavel size={17} aria-hidden="true" /> Resultados dos lotes</h2>
        <span className="auction-ledger__total">{numberLabel(room.history.length)}</span>
      </div>
      {room.history.length ? (
        <ul className="results-list auction-ledger__list">
          {[...room.history].reverse().map((entry, index) => (
            <li key={entry.playerId}>
              <span className="auction-ledger__index" aria-hidden="true">{numberLabel(room.history.length - index)}</span>
              <Avatar player={find(entry.playerId)} />
              <div className="auction-ledger__entry">
                <strong>{find(entry.playerId)?.nick}</strong>
                <span>{entry.captainId ? teamName(teams.get(entry.captainId), find(entry.captainId)) : 'Sem lance'}</span>
              </div>
              {entry.assignment === 'random' ? (
                <span className="auction-ledger__badge auction-ledger__badge--draw"><Shuffle size={14} aria-hidden="true" /> Sorteio</span>
              ) : entry.captainId && (
                <span className="auction-ledger__badge"><Coins size={14} aria-hidden="true" /> {entry.amount}</span>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="auction-ledger__empty">O resultado aparece quando o lote termina.</p>}
    </section>
  );
}

export function Auction({ room, clockOffset = 0, viewer, token, sessionToken, onAdd, onRegister, onInvite, onTeams, onAction, busy }) {
  const [profile, setProfile] = useState(null);
  const sound = useAuctionSound({ room, clockOffset });
  const players = new Map(room.players.map((player) => [player.id, player]));
  const find = (id) => players.get(id);
  const current = find(room.currentId);
  const live = room.status === 'live' && current;

  return (
    <div className="auction-floor">
      {live ?
        <Lot key={current.id + (room.currentWasRequeued ? ':requeued' : '')} room={room} clockOffset={clockOffset} player={current} find={find} viewer={viewer} onAction={onAction} onProfile={setProfile} busy={busy} sound={sound} /> :
        <Welcome room={room} viewer={viewer} onAdd={onAdd} onRegister={onRegister} onInvite={onInvite} onTeams={onTeams} onAction={onAction} busy={busy} sound={sound} />}
      <aside className="auction-floor__side" aria-label="Times e resultados dos lotes">
        <TeamsBoard room={room} find={find} onTeams={onTeams} />
        <Results room={room} find={find} />
      </aside>
      {profile && <ProfileDialog roomId={room.id} player={profile} token={token} sessionToken={sessionToken}
        canRefresh={viewer.role !== 'spectator'} onClose={() => setProfile(null)} />}
    </div>
  );
}
