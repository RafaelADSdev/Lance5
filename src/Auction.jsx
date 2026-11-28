import { useEffect, useId, useRef, useState } from 'react';
import {
  Activity, ArrowDownRight, ArrowRight, ChevronDown, ChevronLeft, ChevronRight, Clock3, Coins, Crown, Gavel,
  Link2, Play, Radio, SkipForward, Trophy, Users, UserRoundPlus,
} from 'lucide-react';
import { Avatar, LaneBadge, ProfileDialog } from './Roster.jsx';
import { TeamLogo, teamName } from './TeamIdentity.jsx';
import './auction-turns.css';

const teamSize = 5;
const lotDurationMs = 10_000;
const bidIncrements = [1, 2, 5, 10];

function bidCeiling(team) {
  if (!team) return 0;
  const openSlots = teamSize - 1 - team.players.length;
  return openSlots > 0 ? team.balance - (openSlots - 1) : 0;
}

function coins(amount) {
  return amount + (amount === 1 ? ' moeda' : ' moedas');
}

function Spotlight({ room, viewer, onAdd, onRegister, onInvite, onTeams, onAction, busy }) {
  const organizer = viewer.role === 'organizer';
  const count = room.players.length - room.teams.length;
  const ready = room.teams.length >= 2 && count > 0 && count <= room.teams.length * (teamSize - 1);
  const waitingForPlayers = room.players.every(({ id }) => id === viewer.playerId);
  let button;
  let secondary;
  let instruction;

  if (room.status === 'complete') {
    button = <button className="button primary" onClick={onTeams}><Trophy size={17} /> Ver os times <ArrowRight size={16} /></button>;
    instruction = 'Confira quem foi arrematado e veja as escalações da resenha.';
  } else if (organizer && room.teams.length >= 2 && count > room.teams.length * (teamSize - 1)) {
    button = <button className="button primary" onClick={onAdd}><Users size={17} /> Revisar jogadores <ArrowRight size={16} /></button>;
    instruction = 'Há mais jogadores que vagas. Ajuste a lista ou indique mais capitães.';
  } else if (organizer && ready) {
    button = <button className="button primary" disabled={busy} onClick={() => onAction({ type: 'start' })}><Play size={17} /> Sortear e iniciar <ArrowRight size={16} /></button>;
    instruction = 'A ordem dos jogadores será sorteada. O relógio volta a 10 segundos a cada lance.';
  } else if (organizer && room.access === 'password' && !room.demo && waitingForPlayers) {
    button = <button className="button primary" onClick={onInvite}><Link2 size={17} /> Convidar jogadores <ArrowRight size={16} /></button>;
    secondary = <button className="button secondary" onClick={onRegister}><UserRoundPlus size={17} aria-hidden="true" /> Cadastrar jogador</button>;
    instruction = 'Compartilhe o código e a senha. A galera se cadastra ao entrar na sala.';
  } else if (organizer) {
    button = <button className="button primary" onClick={onAdd}>{room.players.length ? <Users size={17} /> : <UserRoundPlus size={17} />} {room.players.length ? 'Gerenciar jogadores' : 'Cadastrar jogadores'} <ArrowRight size={16} /></button>;
    instruction = 'Cadastre a galera e escolha pelo menos dois capitães para liberar o leilão.';
  } else {
    instruction = 'O leilão começa assim que o organizador fizer o sorteio.';
  }

  return (
    <section className="spotlight" aria-labelledby="spotlight-heading">
      <div className="spotlight-content">
        <div className="spotlight-label">{room.status === 'complete' ? <Trophy size={15} /> : <Gavel size={15} />} {room.status === 'complete' ? 'LEILÃO ENCERRADO' : 'PREPARAÇÃO DO DRAFT'}</div>
        <h2 id="spotlight-heading">{room.status === 'complete' ? <>TIMES<br /><em>DEFINIDOS.</em></> : <>O DRAFT<br /><em>COMEÇA AQUI.</em></>}</h2>
        <p>{instruction}</p>
        {secondary ? <div className="spotlight-actions">{button}{secondary}</div> : button}
      </div>
      <ArrowDownRight className="spotlight-corner" size={27} strokeWidth={1.4} aria-hidden="true" />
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
    <div className={'lot-clock' + (seconds <= 3 ? ' is-urgent' : '')} role="timer" aria-label="Tempo restante">
      <span className="lot-clock-label">TEMPO RESTANTE</span>
      <div className="lot-clock-count"><Clock3 size={17} aria-hidden="true" /><strong>{seconds} s</strong></div>
      <div className="lot-clock-track" aria-hidden="true" style={{ '--clock-progress': (remaining / lotDurationMs) * 100 + '%' }}><span /></div>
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
    <div className="turn-board">
      <div className="turn-board-heading">
        <h3 id="turn-order-heading">Ordem dos capitães</h3>
        {room.turnCaptainId && <span className="turn-direction"><DirectionIcon size={17} aria-hidden="true" /> {returning ? 'Para a esquerda' : 'Para a direita'}</span>}
      </div>
      <ol className="turn-order" ref={order} aria-labelledby="turn-order-heading" tabIndex={0}>
        {room.teams.map((team) => {
          const captain = find(team.captainId);
          const name = team.name || captain?.nick;
          const theirTurn = team.captainId === room.turnCaptainId;
          const isLeading = team.captainId === room.bid?.captainId;
          return (
            <li key={team.captainId} ref={theirTurn ? active : undefined} className={'turn-slot' + (theirTurn ? ' is-current' : '')} aria-current={theirTurn ? 'step' : undefined}>
              <TeamLogo team={team} className="turn-avatar" fallback={<Avatar player={captain} className="turn-avatar" />} />
              <div className="turn-slot-copy"><strong className="turn-slot-name" title={name}>{name}</strong>
                <span className="turn-slot-state">{theirTurn ? 'Na vez' : isLeading ? 'Maior lance' : team.balance + ' moedas'}</span>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function BidControls({ room, captain, team, remaining, myTurn, busy, onBid, onPass }) {
  const [amount, setAmount] = useState('');
  const limitId = useId();
  const current = room.bid?.amount ?? 0;
  const minimum = current + 1;
  const maximum = bidCeiling(team);
  const disabled = busy || remaining <= 0;

  function submit(event) {
    event.preventDefault();
    const next = amount === '' ? minimum : Number(amount);
    if (Number.isInteger(next) && next >= minimum && next <= maximum) onBid(next);
  }

  return (
    <form className="draft-bids" onSubmit={submit}>
      <div className="draft-bids__heading">
        <p aria-live="polite">{remaining <= 0 ? 'Encerrando o lote…' : myTurn ? 'Sua vez de dar lance' : 'Vez de ' + captain?.nick}</p>
        <span><Coins size={15} aria-hidden="true" /> Saldo: {coins(team.balance)}</span>
      </div>
      <div className="draft-bids__quick" role="group" aria-label="Lances rápidos" aria-describedby={limitId}>
        {bidIncrements.map((step) => {
          const next = current + step;
          return (
            <button key={step} className="draft-bids__quick-button" type="button" onClick={() => onBid(next)}
              disabled={disabled || next > maximum} aria-label={'+' + step + ': ofertar ' + coins(next)}>
              <strong>+{step}</strong><small>{coins(next)}</small>
            </button>
          );
        })}
        <button className="draft-bids__quick-button draft-bids__quick-button--max" type="button"
          disabled={disabled} onClick={() => onBid(maximum)} aria-label={'Máximo: ofertar ' + coins(maximum)}>
          <strong>Máximo</strong><small>{coins(maximum)}</small>
        </button>
      </div>
      <div className="draft-bids__custom">
        <label>Lance em moedas<input type="number" min={minimum} max={maximum} step="1" value={amount}
          placeholder={String(minimum)} disabled={disabled} aria-describedby={limitId} onChange={(event) => setAmount(event.target.value)} /></label>
        <button className="button primary" type="submit" disabled={disabled}><Gavel size={17} aria-hidden="true" /> Dar lance</button>
        <button className="button secondary" type="button" disabled={disabled} onClick={onPass}><SkipForward size={17} aria-hidden="true" /> Passar a vez</button>
      </div>
      <p id={limitId} className="draft-bids__limit">Lance de {minimum} a {maximum} moedas</p>
    </form>
  );
}

function Lot({ room, clockOffset, player, find, viewer, onAction, onProfile, busy }) {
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
  let statusMessage = 'Aguardando o fim da contagem.';
  if (remaining <= 0) statusMessage = 'Encerrando o lote…';
  else if (captain) statusMessage = 'Vez de ' + captain.nick + '.';

  function actOnTurn(type, bidAmount) {
    if (!canAct || busy || room.deadlineAt <= Date.now() + clockOffset) return;
    if (type === 'bid' && (!Number.isInteger(bidAmount) || bidAmount < minimum || bidAmount > maximum)) return;
    void onAction({ type, captainId: currentTeam.captainId, playerId: player.id, turnVersion: room.turnVersion, amount: bidAmount });
  }

  return (
    <section className="draft-stage" aria-labelledby="lot-heading">
      <header className="draft-stage__header">
        <span className="draft-stage__live"><Radio size={16} aria-hidden="true" /> Em leilão</span>
        <span>Lote {String(lotNumber).padStart(2, '0')} / {String(lotTotal).padStart(2, '0')}</span>
      </header>
      <div className="draft-stage__showcase">
        <div className="draft-stage__player">
          <div className="draft-stage__portrait"><Avatar player={player} className="draft-stage__avatar" /></div>
          <div className="draft-stage__identity">
            <h2 id="lot-heading">{player.nick}</h2>
            <LaneBadge lane={player.lane} fill={player.fill} />
            {player.riotId && <div className="draft-stage__riot">
              <span>{player.riotId}</span>
              <button className="draft-stage__profile" type="button" onClick={() => onProfile(player)}
                aria-label={'Ver perfil de ' + player.nick + ' no OP.GG'}><Activity size={14} aria-hidden="true" /> OP.GG</button>
            </div>}
          </div>
        </div>
        <div className="draft-stage__status">
          <div className="draft-stage__price" aria-live="polite" aria-atomic="true">
            <span>Maior lance</span>
            <strong>{room.bid?.amount ?? 0}<Coins size={26} aria-hidden="true" /></strong>
            <small>{leadingTeam ? teamName(leadingTeam, find(leadingTeam.captainId)) : 'Aguardando lances'}</small>
          </div>
          <LotClock remaining={remaining} />
        </div>
      </div>
      {canAct ? (
        <BidControls key={room.turnVersion} room={room} captain={captain} team={currentTeam} remaining={remaining}
          myTurn={myTurn} busy={busy} onBid={(next) => actOnTurn('bid', next)} onPass={() => actOnTurn('passTurn')} />
      ) : (
        <p className="draft-stage__waiting" aria-live="polite">{statusMessage}</p>
      )}
      <TurnBoard room={room} find={find} />
    </section>
  );
}

function LiveTeams({ room, find, onTeams }) {
  return (
    <section className="draft-teams" aria-labelledby="draft-teams-heading">
      <div className="draft-teams__header">
        <Crown size={18} aria-hidden="true" /><h2 id="draft-teams-heading">Times no leilão</h2>
        <button className="draft-teams__link" type="button" onClick={onTeams}>Ver times <ChevronRight size={14} aria-hidden="true" /></button>
      </div>
      <div className="draft-teams__list">
        {room.teams.map((team) => {
          const captain = find(team.captainId);
          const name = team.name || captain?.nick;
          const theirTurn = team.captainId === room.turnCaptainId;
          const selected = team.players.length + 1;
          return (
            <details key={team.captainId} className={theirTurn ? 'is-current' : undefined} open={theirTurn || undefined}>
              <summary>
                <TeamLogo team={team} fallback={<Avatar player={captain} />} />
                <span className="draft-teams__captain"><strong>{name}</strong><small>{selected} / {teamSize} no time</small></span>
                <span className="draft-teams__balance"><Coins size={15} aria-hidden="true" /> {coins(team.balance)}</span>
                <ChevronDown className="draft-teams__chevron" size={16} aria-hidden="true" />
              </summary>
              <ul className="draft-teams__slots" aria-label={'Escalação · ' + teamName(team, captain)}>
                <li>
                  <div className="draft-teams__member"><Crown size={15} aria-hidden="true" /><strong>{captain?.nick}</strong></div>
                  <LaneBadge lane={captain?.lane} fill={captain?.fill} />
                </li>
                {team.players.map(({ playerId, price }) => {
                  const member = find(playerId);
                  return (
                    <li key={playerId}>
                      <div className="draft-teams__member"><Avatar player={member} /><strong>{member?.nick}</strong></div>
                      <LaneBadge lane={member?.lane} fill={member?.fill} />
                      <small>{coins(price)}</small>
                    </li>
                  );
                })}
                {Array.from({ length: Math.max(0, teamSize - selected) }, (_, index) => (
                  <li key={'vacancy-' + index} className="draft-teams__vacancy"><span aria-hidden="true" /> Vaga livre</li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>
    </section>
  );
}

function Captains({ room, find, onTeams }) {
  return (
    <section className="panel captains" aria-labelledby="captains-heading">
      <div className="panel-head"><div className="section-name"><div className="section-icon"><Crown size={17} /></div><h2 id="captains-heading">Capitães</h2></div><span className="tally">{String(room.teams.length).padStart(2, '0')}</span></div>
      {room.teams.length ? (
        <ul className="captain-list">
          {room.teams.map((team) => {
            const player = find(team.captainId);
            return <li key={team.captainId}>
              <TeamLogo team={team} fallback={<Avatar player={player} />} />
              <div className="captain-identity"><strong>{team.name || player?.nick}</strong><span>{team.players.length + 1} / 5 no time</span></div>
              <span className="captain-balance" aria-label={team.balance + ' moedas'}><Coins size={16} /> {team.balance}</span>
            </li>;
          })}
        </ul>
      ) : (
        <div className="captain-empty"><div className="empty-icon"><Crown size={25} strokeWidth={1.45} /></div><strong>Nenhum capitão definido</strong><p>Marque quem vai liderar cada time no cadastro dos jogadores.</p></div>
      )}
      <div className="captain-footer"><span><Coins size={17} /> Saldo inicial <strong>25 moedas</strong></span>{room.teams.length > 0 && <button className="icon-button" aria-label="Ver times" onClick={onTeams}><ChevronRight size={19} /></button>}</div>
    </section>
  );
}

function Results({ room, find }) {
  const teams = new Map(room.teams.map((team) => [team.captainId, team]));
  return (
    <section className="panel results" aria-labelledby="history-heading">
      <div className="panel-head"><div className="section-name"><div className="section-icon"><Gavel size={17} /></div><h2 id="history-heading">Arremates</h2></div><span className="tally">{room.history.filter((entry) => entry.captainId).length}</span></div>
      {room.history.length ? (
        <ul className="results-list">
          {[...room.history].reverse().map((entry) => (
            <li key={entry.playerId}>
              <Avatar player={find(entry.playerId)} />
              <div>
                <strong>{find(entry.playerId)?.nick}</strong>
                <span>{entry.captainId ? teamName(teams.get(entry.captainId), find(entry.captainId)) : 'Sem lance'}</span>
              </div>
              {entry.captainId && <span className="captain-balance"><Coins size={14} /> {entry.amount}</span>}
            </li>
          ))}
        </ul>
      ) : <div className="results-empty">Quem for arrematado aparece aqui.</div>}
    </section>
  );
}

export function Auction({ room, clockOffset = 0, viewer, token, sessionToken, onAdd, onRegister, onInvite, onTeams, onAction, busy }) {
  const [profile, setProfile] = useState(null);
  const players = new Map(room.players.map((player) => [player.id, player]));
  const find = (id) => players.get(id);
  const current = find(room.currentId);
  const live = room.status === 'live' && current;

  return (
    <div className={'arena' + (live ? ' arena--live' : '')}>
      {live ?
        <Lot key={current.id} room={room} clockOffset={clockOffset} player={current} find={find} viewer={viewer} onAction={onAction} onProfile={setProfile} busy={busy} /> :
        <Spotlight room={room} viewer={viewer} onAdd={onAdd} onRegister={onRegister} onInvite={onInvite} onTeams={onTeams} onAction={onAction} busy={busy} />}
      <aside className="arena-side" aria-label="Capitães e arremates">
        {live ? <LiveTeams room={room} find={find} onTeams={onTeams} /> : <Captains room={room} find={find} onTeams={onTeams} />}
        <Results room={room} find={find} />
      </aside>
      {profile && <ProfileDialog roomId={room.id} player={profile} token={token} sessionToken={sessionToken} onClose={() => setProfile(null)} />}
    </div>
  );
}
