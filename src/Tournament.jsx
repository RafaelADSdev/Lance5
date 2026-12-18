import { useRef, useState } from 'react';
import { Check, Crown, Medal, RotateCcw, Shuffle, Swords, Trophy, X } from 'lucide-react';
import { standings } from '../server/tournament-standings.mjs';
import { Avatar } from './Roster.jsx';
import { TeamLogo, teamName } from './TeamIdentity.jsx';
import './tournament.css';

function TeamBadge({ team, captain, align = 'start' }) {
  const fallback = captain?.photo
    ? <Avatar player={captain} className="tournament-team__logo" />
    : <span className="tournament-team__mark" aria-hidden="true">{(team?.name || captain?.nick || '?').slice(0, 1)}</span>;
  return (
    <span className={'tournament-team tournament-team--' + align}>
      <TeamLogo team={team} fallback={fallback} className="tournament-team__logo" />
      <span className="tournament-team__text">
        <strong>{teamName(team, captain)}</strong>
        <small><Crown size={11} aria-hidden="true" /> {captain?.nick ?? 'Capitão'}</small>
      </span>
    </span>
  );
}

function ScoreInput({ label, value, onChange, disabled }) {
  return (
    <input className="tournament-score__input" type="number" inputMode="numeric" min={0} max={2} aria-label={label}
      value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
  );
}

function GroupMatch({ match, lookup, canEdit, busy, onSave, index }) {
  const homeTeam = lookup(match.home);
  const awayTeam = lookup(match.away);
  const played = match.homeScore !== null;
  const winner = played ? (match.homeScore > match.awayScore ? 'home' : 'away') : null;
  const names = `${teamName(homeTeam.team, homeTeam.captain)} contra ${teamName(awayTeam.team, awayTeam.captain)}`;
  const pick = (side) => onSave({ matchId: match.id, homeScore: side === 'home' ? 1 : 0, awayScore: side === 'home' ? 0 : 1 });

  function Side({ side, entry }) {
    const won = winner === side;
    const className = 'tournament-match__side' + (side === 'away' ? ' tournament-match__side--away' : '') + (won ? ' is-winner' : '');
    const badge = <><TeamBadge {...entry} align={side === 'away' ? 'end' : 'start'} />{won && <span className="tournament-match__win">Venceu</span>}</>;
    if (!canEdit) return <div className={className}>{badge}</div>;
    return (
      <button type="button" className={className + ' tournament-match__pick'} aria-pressed={won} disabled={busy || won}
        aria-label={'Vitória de ' + teamName(entry.team, entry.captain)} title={won ? undefined : 'Marcar vitória'} onClick={() => void pick(side)}>
        {badge}
      </button>
    );
  }

  return (
    <li className={'tournament-match' + (played ? ' is-played' : '')} style={{ '--i': index }}>
      <Side side="home" entry={homeTeam} />
      <div className="tournament-score" aria-label={played ? `Resultado: ${names}, ${match.homeScore} a ${match.awayScore}` : `Jogo a disputar: ${names}`}>
        {played ? <span className="tournament-score__value"><b>{match.homeScore}</b><span aria-hidden="true">×</span><b>{match.awayScore}</b></span>
          : <span className="tournament-score__pending">MD1</span>}
        {canEdit && played && <button className="icon-button tournament-score__clear" type="button" disabled={busy} aria-label={'Apagar resultado de ' + names} title="Apagar resultado" onClick={() => void onSave({ matchId: match.id, homeScore: null, awayScore: null })}><X size={15} /></button>}
      </div>
      <Side side="away" entry={awayTeam} />
    </li>
  );
}

function MatchCard({ match, lookup, canEdit, busy, onSave, final = false, index = 0 }) {
  const initial = (value) => (value === null ? '' : String(value));
  const [home, setHome] = useState(initial(match.homeScore));
  const [away, setAway] = useState(initial(match.awayScore));
  const homeTeam = lookup(match.home);
  const awayTeam = lookup(match.away);
  const played = match.homeScore !== null;
  const changed = home !== initial(match.homeScore) || away !== initial(match.awayScore);
  const filled = home !== '' && away !== '';
  const winner = played && match.homeScore !== match.awayScore ? (match.homeScore > match.awayScore ? 'home' : 'away') : null;
  const names = `${teamName(homeTeam.team, homeTeam.captain)} contra ${teamName(awayTeam.team, awayTeam.captain)}`;

  async function save(homeScore, awayScore) {
    const saved = await onSave({ matchId: match.id, homeScore, awayScore });
    if (!saved) { setHome(initial(match.homeScore)); setAway(initial(match.awayScore)); }
    else if (homeScore === null) { setHome(''); setAway(''); }
  }

  return (
    <li className={'tournament-match' + (final ? ' tournament-match--final' : '') + (played ? ' is-played' : '')} style={{ '--i': index }}>
      <div className={'tournament-match__side' + (winner === 'home' ? ' is-winner' : '')}>
        <TeamBadge {...homeTeam} />
      </div>
      <div className="tournament-score" aria-label={played ? `Série: ${names}, ${match.homeScore} a ${match.awayScore}` : `Jogo a disputar: ${names}`}>
        {canEdit ? (
          <form onSubmit={(event) => { event.preventDefault(); if (filled) void save(Number(home), Number(away)); }}>
            <ScoreInput label={'Placar de ' + teamName(homeTeam.team, homeTeam.captain)} value={home} onChange={setHome} disabled={busy} />
            <span className="tournament-score__versus" aria-hidden="true">×</span>
            <ScoreInput label={'Placar de ' + teamName(awayTeam.team, awayTeam.captain)} value={away} onChange={setAway} disabled={busy} />
            <span className="tournament-score__actions">
              {changed && filled && <button className="icon-button tournament-score__save" disabled={busy} aria-label={'Salvar placar de ' + names} title="Salvar placar"><Check size={16} /></button>}
              {!changed && played && <button className="icon-button tournament-score__clear" type="button" disabled={busy} aria-label={'Apagar placar de ' + names} title="Apagar placar" onClick={() => void save(null, null)}><X size={15} /></button>}
            </span>
          </form>
        ) : played ? (
          <span className="tournament-score__value"><b>{match.homeScore}</b><span aria-hidden="true">×</span><b>{match.awayScore}</b></span>
        ) : <span className="tournament-score__pending">MD3</span>}
      </div>
      <div className={'tournament-match__side tournament-match__side--away' + (winner === 'away' ? ' is-winner' : '')}>
        <TeamBadge {...awayTeam} align="end" />
      </div>
    </li>
  );
}

function Standings({ tournament, lookup }) {
  const rows = standings(tournament);
  return (
    <section className="panel tournament-table" aria-labelledby="tournament-table-heading">
      <div className="panel-head">
        <div className="section-name"><span className="section-icon"><Medal size={17} aria-hidden="true" /></span><h2 id="tournament-table-heading">Classificação</h2></div>
      </div>
      <table>
        <thead><tr><th scope="col"><abbr title="Posição">#</abbr></th><th scope="col">Time</th><th scope="col"><abbr title="Jogos">J</abbr></th><th scope="col"><abbr title="Vitórias">V</abbr></th><th scope="col"><abbr title="Derrotas">D</abbr></th></tr></thead>
        <tbody>
          {rows.map((row, position) => {
            const { team, captain } = lookup(row.captainId);
            return (
              <tr key={row.captainId} className={position < 2 ? 'is-finalist' : ''}>
                <td><span className="tournament-table__pos">{position + 1}</span></td>
                <th scope="row">{teamName(team, captain)}</th>
                <td>{row.played}</td><td><b>{row.wins}</b></td><td>{row.losses}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="tournament-table__legend"><span aria-hidden="true" /> Os 2 primeiros vão para a final MD3 · Desempate: confronto direto, depois a ordem do sorteio</p>
    </section>
  );
}

function FinalCard({ tournament, lookup, canEdit, busy, onSave }) {
  const { final } = tournament;
  const remaining = tournament.matches.filter((match) => match.homeScore === null).length;
  const champion = final && final.homeScore !== null ? (final.homeScore > final.awayScore ? final.home : final.away) : null;
  const winner = champion && lookup(champion);
  return (
    <section className={'panel tournament-final' + (champion ? ' has-champion' : '')} aria-labelledby="tournament-final-heading">
      <div className="panel-head">
        <div className="section-name"><span className="section-icon"><Trophy size={17} aria-hidden="true" /></span><h2 id="tournament-final-heading">Grande final</h2><span className="tournament-final__format">MD3</span></div>
      </div>
      {champion ? (
        <div className="tournament-champion" role="status">
          <Trophy size={34} aria-hidden="true" />
          <small>Campeão da Copa</small>
          <strong>{teamName(winner.team, winner.captain)}</strong>
        </div>
      ) : null}
      {final ? (
        <ul className="tournament-matches"><MatchCard key={final.home + final.away + final.homeScore} match={final} lookup={lookup} canEdit={canEdit} busy={busy} onSave={onSave} final /></ul>
      ) : (
        <p className="tournament-final__waiting">{remaining === 1 ? 'Falta 1 jogo' : `Faltam ${remaining} jogos`} para definir os finalistas da série MD3.</p>
      )}
    </section>
  );
}

export function TournamentView({ room, viewer, busy, onAction }) {
  const canEdit = viewer?.role === 'organizer';
  const tournament = room.tournament;
  const seenDraw = useRef(tournament?.drawnAt);
  const fresh = tournament && tournament.drawnAt !== seenDraw.current;
  const playerById = new Map(room.players.map((player) => [player.id, player]));
  const teamById = new Map(room.teams.map((team) => [team.captainId, team]));
  const lookup = (id) => ({ team: teamById.get(id), captain: playerById.get(id) });
  const hasResults = tournament && [...tournament.matches, tournament.final].some((match) => match && match.homeScore !== null);
  const rounds = tournament ? Map.groupBy(tournament.matches, ({ round }) => round) : new Map();

  async function draw() {
    if (tournament && !window.confirm('Sortear os jogos de novo? A tabela atual será substituída.')) return;
    await onAction({ type: 'drawTournament' });
  }

  async function cancel() {
    if (!window.confirm('Cancelar o sorteio dos jogos?')) return;
    await onAction({ type: 'clearTournament' });
  }

  const saveResult = async (result) => Boolean(await onAction({ type: 'setMatchResult', result }));

  if (!tournament) {
    const ready = room.teams.length >= 3;
    return (
      <section className="panel tournament-empty" aria-labelledby="tournament-empty-heading">
        <span className="tournament-empty__icon"><Shuffle size={26} aria-hidden="true" /></span>
        <h2 id="tournament-empty-heading">{ready ? 'Pronto para o sorteio' : 'Defina os capitães'}</h2>
        <p>{ready
          ? `Todos contra todos entre ${room.teams.length} times, em ${room.teams.length % 2 ? room.teams.length : room.teams.length - 1} rodadas. Jogos em MD1, e os 2 primeiros disputam a final em MD3.`
          : 'O sorteio precisa de pelo menos 3 capitães. Marque-os na aba Jogadores.'}</p>
        {room.teams.length > 0 && (
          <ul className="tournament-empty__teams" aria-label="Times no sorteio">
            {room.teams.map((team) => <li key={team.captainId}><TeamBadge {...lookup(team.captainId)} /></li>)}
          </ul>
        )}
        {canEdit && ready && <button className="button primary" type="button" disabled={busy} onClick={() => void draw()}><Shuffle size={17} aria-hidden="true" /> Sortear jogos</button>}
        {!canEdit && ready && <p className="tournament-empty__note">Aguardando a organização sortear os jogos.</p>}
      </section>
    );
  }

  return (
    <div className="tournament">
      <div className="tournament-toolbar">
        <div className="tournament-toolbar__stats">
          <span><Swords size={17} aria-hidden="true" /><b>{tournament.matches.length}</b> jogos</span>
          <span><Shuffle size={17} aria-hidden="true" /><b>{rounds.size}</b> rodadas</span>
          <span><Trophy size={17} aria-hidden="true" />Todos contra todos em MD1 · Final MD3 com os 2 primeiros</span>
        </div>
        {canEdit && (
          <div className="tournament-toolbar__actions">
            <button className="button secondary compact" type="button" disabled={busy || hasResults} title={hasResults ? 'Apague os placares para sortear de novo' : undefined} onClick={() => void draw()}><RotateCcw size={15} aria-hidden="true" /> Sortear de novo</button>
            <button className="button secondary compact" type="button" disabled={busy || hasResults} onClick={() => void cancel()}><X size={15} aria-hidden="true" /> Cancelar sorteio</button>
          </div>
        )}
      </div>
      <div className="tournament-layout">
        <section className="panel tournament-rounds" aria-labelledby="tournament-rounds-heading">
          <div className="panel-head">
            <div className="section-name"><span className="section-icon"><Swords size={17} aria-hidden="true" /></span><h2 id="tournament-rounds-heading">Jogos sorteados</h2></div>
          </div>
          <div key={tournament.drawnAt} className={'tournament-rounds__body' + (fresh ? ' is-fresh' : '')}>
            {[...rounds].map(([round, matches]) => (
              <div className="tournament-round" key={round}>
                <h3>Rodada {round}</h3>
                <ul className="tournament-matches">
                  {matches.map((match) => (
                    <GroupMatch key={match.id} match={match} lookup={lookup} canEdit={canEdit} busy={busy}
                      onSave={saveResult} index={tournament.matches.indexOf(match)} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
        <div className="tournament-side">
          <Standings tournament={tournament} lookup={lookup} />
          <FinalCard tournament={tournament} lookup={lookup} canEdit={canEdit} busy={busy} onSave={saveResult} />
        </div>
      </div>
    </div>
  );
}
