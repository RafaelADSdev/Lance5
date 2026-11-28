import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownRight, ArrowRight, ChevronLeft, ChevronRight, Clock3, Coins, Crown, Gavel, ListOrdered, Play,
  Shuffle, SkipForward, Trophy, Users, UserRoundPlus,
} from 'lucide-react';
import { Avatar, LaneBadge } from './Roster.jsx';
import './auction-turns.css';

const teamSize = 5;
const lotDurationMs = 10_000;

function Spotlight({ room, viewer, onAdd, onTeams, onAction, busy }) {
  const organizer = viewer.role === 'organizer';
  const count = room.players.length - room.teams.length;
  const ready = room.teams.length >= 2 && count > 0 && count <= room.teams.length * (teamSize - 1);
  let button;
  let instruction;

  if (room.status === 'complete') {
    button = <button className="button primary" onClick={onTeams}><Trophy size={17} /> Ver os times <ArrowRight size={16} /></button>;
    instruction = 'Confira quem foi arrematado e veja as escalações da resenha.';
  } else if (organizer && room.teams.length >= 2 && count > room.teams.length * (teamSize - 1)) {
    button = <button className="button primary" onClick={onAdd}><Users size={17} /> Revisar jogadores <ArrowRight size={16} /></button>;
    instruction = 'Há mais jogadores que vagas. Ajuste a lista ou indique mais capitães.';
  } else if (organizer && ready) {
    button = <button className="button primary" disabled={busy} onClick={() => onAction({ type: 'start' })}><Play size={17} /> Sortear e iniciar <ArrowRight size={16} /></button>;
    instruction = 'A fila será sorteada. O relógio volta a 10 segundos a cada lance.';
  } else if (organizer) {
    button = <button className="button primary" onClick={onAdd}>{room.players.length ? <Users size={17} /> : <UserRoundPlus size={17} />} {room.players.length ? 'Gerenciar jogadores' : 'Cadastrar jogadores'} <ArrowRight size={16} /></button>;
    instruction = 'Cadastre a galera e escolha pelo menos dois capitães para liberar o leilão.';
  } else {
    instruction = 'O leilão começa assim que o organizador sortear a fila de jogadores.';
  }

  return (
    <section className="spotlight" aria-labelledby="spotlight-heading">
      <div className="spotlight-content">
        <div className="spotlight-label">{room.status === 'complete' ? <Trophy size={15} /> : <Gavel size={15} />} {room.status === 'complete' ? 'LEILÃO ENCERRADO' : 'PREPARAÇÃO DO DRAFT'}</div>
        <h2 id="spotlight-heading">{room.status === 'complete' ? <>TIMES<br /><em>DEFINIDOS.</em></> : <>O DRAFT<br /><em>COMEÇA AQUI.</em></>}</h2>
        <p>{instruction}</p>
        {button}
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
          const theirTurn = team.captainId === room.turnCaptainId;
          const isLeading = team.captainId === room.bid?.captainId;
          return (
            <li key={team.captainId} ref={theirTurn ? active : undefined} className={'turn-slot' + (theirTurn ? ' is-current' : '')} aria-current={theirTurn ? 'step' : undefined}>
              <Avatar player={captain} className="turn-avatar" />
              <div className="turn-slot-copy"><strong className="turn-slot-name" title={captain?.nick}>{captain?.nick}</strong>
                <span className="turn-slot-state">{theirTurn ? 'Na vez' : isLeading ? 'Maior lance' : team.balance + ' moedas'}</span>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Lot({ room, clockOffset, player, find, viewer, onAction, busy }) {
  const [amount, setAmount] = useState('');
  const remaining = useLotTimer(room.deadlineAt, clockOffset);
  const minimum = (room.bid?.amount ?? 0) + 1;
  const currentTeam = room.teams.find((team) => team.captainId === room.turnCaptainId);
  const captain = find(room.turnCaptainId);
  const maximum = currentTeam ? currentTeam.balance - (teamSize - 2 - currentTeam.players.length) : 0;
  const leader = room.bid && find(room.bid.captainId);
  const myTurn = viewer.role === 'captain' && viewer.captainId === room.turnCaptainId;
  const canAct = Boolean(currentTeam && (myTurn || viewer.role === 'organizer') && maximum >= minimum);
  const controlsDisabled = busy || remaining <= 0;
  const lotNumber = room.history.length + 1;
  const lotTotal = lotNumber + room.queue.length;
  let statusMessage = 'Aguardando o fim da contagem.';
  if (remaining <= 0) statusMessage = 'Encerrando o lote…';
  else if (captain) statusMessage = 'Vez de ' + captain.nick + '.';

  useEffect(() => {
    setAmount('');
  }, [room.turnVersion]);

  function actOnTurn(type, bidAmount) {
    if (!canAct || controlsDisabled) return;
    void onAction({ type, captainId: currentTeam.captainId, playerId: player.id, turnVersion: room.turnVersion, amount: bidAmount });
  }

  function submit(event) {
    event.preventDefault();
    const next = amount === '' ? minimum : Number(amount);
    if (Number.isInteger(next) && next >= minimum && next <= maximum) actOnTurn('bid', next);
  }

  return (
    <section className="lot panel" aria-labelledby="lot-heading">
      <div className="lot-top"><span><Gavel size={15} /> EM LEILÃO</span><div className="lot-round-info"><span>LOTE {String(lotNumber).padStart(2, '0')} / {String(lotTotal).padStart(2, '0')}</span><LotClock remaining={remaining} /></div></div>
      <div className="lot-feature">
        <div className="lot-profile"><Avatar player={player} /><div><h2 id="lot-heading">{player.nick}</h2><div className="lot-tags"><LaneBadge lane={player.lane} fill={player.fill} />{player.riotId && <span>{player.riotId}</span>}</div></div></div>
        <div className="lot-bid" aria-live="polite"><span>MAIOR LANCE</span><strong><Coins size={24} /> {room.bid?.amount ?? 0}</strong><span>{leader ? 'Time de ' + leader.nick : 'Aguardando lances'}</span></div>
      </div>
      <TurnBoard room={room} find={find} />
      {canAct ? (
        <form className="bid-form" onSubmit={submit}>
          <p className="bid-turn" aria-live="polite">{remaining <= 0 ? 'Encerrando o lote…' : myTurn ? 'Sua vez de dar lance' : 'Vez de ' + captain?.nick}</p>
          <label>Lance em moedas<input type="number" min={minimum} max={maximum} step="1" value={amount} placeholder={String(minimum)} disabled={controlsDisabled} aria-describedby="bid-limit" onChange={(event) => setAmount(event.target.value)} /></label>
          <div className="turn-actions">
            <button className="button primary" type="submit" disabled={controlsDisabled}><Gavel size={17} /> Dar lance</button>
            <button className="button secondary" type="button" disabled={controlsDisabled} onClick={() => actOnTurn('passTurn')}><SkipForward size={17} /> Passar a vez</button>
          </div>
          <p id="bid-limit" className="bid-limit">Lance de {minimum} a {maximum} moedas</p>
        </form>
      ) : (
        <p className="lot-message" aria-live="polite">{statusMessage}</p>
      )}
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
              <Avatar player={player} />
              <div className="captain-identity"><strong>{player?.nick}</strong><span>{team.players.length + 1} / 5 no time</span></div>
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

function Queue({ room, find, onAdd, organizer }) {
  const setup = room.status === 'setup';
  const queued = setup ? room.players.filter((player) => !player.captain) : room.queue.map(find).filter(Boolean);

  return (
    <section className="panel queue" aria-labelledby="queue-heading">
      <div className="panel-head"><div className="section-name"><div className="section-icon"><ListOrdered size={17} /></div><h2 id="queue-heading">Fila do leilão</h2></div><span className="tally">{queued.length} {queued.length === 1 ? 'jogador' : 'jogadores'}</span></div>
      {queued.length ? (
        <>
          {setup && <div className="queue-info"><Shuffle size={15} /> A ordem será sorteada ao iniciar.</div>}
          <ol className="queue-list">
            {queued.map((player, index) => <li key={player.id}><span className="position">{setup ? '·' : String(room.history.length + index + 2).padStart(2, '0')}</span><Avatar player={player} /><strong>{player.nick}</strong><LaneBadge lane={player.lane} fill={player.fill} /></li>)}
          </ol>
        </>
      ) : (
        <div className="queue-empty"><div className="empty-icon"><Shuffle size={24} strokeWidth={1.55} /></div><div><strong>{setup ? 'A fila ainda está vazia' : 'Nenhum jogador aguardando'}</strong><p>{setup ? 'Os jogadores cadastrados entram no sorteio da fila.' : 'A fila do leilão chegou ao fim.'}</p></div>{setup && organizer && room.players.length > 0 && <button type="button" className="button secondary" onClick={onAdd}>Ver jogadores <ArrowRight size={15} /></button>}</div>
      )}
    </section>
  );
}

function Results({ room, find }) {
  return (
    <section className="panel results" aria-labelledby="history-heading">
      <div className="panel-head"><div className="section-name"><div className="section-icon"><Gavel size={17} /></div><h2 id="history-heading">Arremates</h2></div><span className="tally">{room.history.filter((entry) => entry.captainId).length}</span></div>
      {room.history.length ? (
        <ul className="results-list">
          {[...room.history].reverse().map((entry) => <li key={entry.playerId}><Avatar player={find(entry.playerId)} /><div><strong>{find(entry.playerId)?.nick}</strong><span>{entry.captainId ? 'Time de ' + find(entry.captainId)?.nick : 'Sem lance'}</span></div>{entry.captainId && <span className="captain-balance"><Coins size={14} /> {entry.amount}</span>}</li>)}
        </ul>
      ) : <div className="results-empty">Quem for arrematado aparece aqui.</div>}
    </section>
  );
}

export function Auction({ room, clockOffset = 0, viewer, onAdd, onTeams, onAction, busy }) {
  const players = new Map(room.players.map((player) => [player.id, player]));
  const find = (id) => players.get(id);
  const current = find(room.currentId);

  return (
    <div className="arena">
      <div className="arena-main">
        {room.status === 'live' && current ?
          <Lot key={current.id} room={room} clockOffset={clockOffset} player={current} find={find} viewer={viewer} onAction={onAction} busy={busy} /> :
          <Spotlight room={room} viewer={viewer} onAdd={onAdd} onTeams={onTeams} onAction={onAction} busy={busy} />}
        <Queue room={room} find={find} onAdd={onAdd} organizer={viewer.role === 'organizer'} />
      </div>
      <aside className="arena-side" aria-label="Capitães e arremates">
        <Captains room={room} find={find} onTeams={onTeams} />
        <Results room={room} find={find} />
      </aside>
    </div>
  );
}
