import { useRef } from 'react';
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

function GroupMatch({ match, lookup, canEdit, busy, onSave, index, next, locked }) {
  const homeTeam = lookup(match.home);
  const awayTeam = lookup(match.away);
  const played = match.homeScore !== null;
  const winner = played ? (match.homeScore > match.awayScore ? 'home' : 'away') : null;
  const names = `${teamName(homeTeam.team, homeTeam.captain)} contra ${teamName(awayTeam.team, awayTeam.captain)}`;
  const pick = (side) => onSave({ matchId: match.id, homeScore: side === 'home' ? 1 : 0, awayScore: side === 'home' ? 0 : 1 });

  function Side({ side, entry }) {
    const won = winner === side;
    const className = 'tournament-match__side' + (side === 'away' ? ' tournament-match__side--away' : '') + (won ? ' is-winner' : '');
    const badge = <><TeamBadge {...entry} align={side === 'away' ? 'end' : 'start'} />{won && <span className="tournament-match__win"><Check size={11} aria-hidden="true" /> Venceu</span>}</>;
    if (!canEdit || played) return <div className={className}>{badge}</div>;
    return (
      <button type="button" className={className + ' tournament-match__pick'} disabled={busy}
        aria-label={'Marcar vitória de ' + teamName(entry.team, entry.captain)} title="Marcar vitória" onClick={() => void pick(side)}>
        {badge}
      </button>
    );
  }

  return (
    <li className={'tournament-match' + (played ? ' is-played' : '') + (next ? ' is-next' : '')} style={{ '--i': index }}>
      <Side side="home" entry={homeTeam} />
      <div className="tournament-score" aria-label={played ? `Resultado: ${names}, ${match.homeScore} a ${match.awayScore}` : `Jogo a disputar: ${names}`}>
        {played ? <span className="tournament-score__value"><b>{match.homeScore}</b><span aria-hidden="true">×</span><b>{match.awayScore}</b></span>
          : <span className="tournament-score__pending">{next ? 'Próximo' : 'MD1'}</span>}
        {canEdit && !played && <small className="tournament-score__hint">Toque no vencedor</small>}
        {canEdit && played && !locked && (
          <button className="tournament-score__undo" type="button" disabled={busy} aria-label={'Desfazer resultado de ' + names} onClick={() => void onSave({ matchId: match.id, homeScore: null, awayScore: null })}>
            <RotateCcw size={12} aria-hidden="true" /> Desfazer
          </button>
        )}
      </div>
      <Side side="away" entry={awayTeam} />
    </li>
  );
}

function Standings({ tournament, lookup }) {
  const rows = standings(tournament);
  const finalSet = Boolean(tournament.final);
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
                <th scope="row">
                  <span className="tournament-table__team">
                    <TeamLogo team={team} className="tournament-table__logo" fallback={<Avatar player={captain} className="tournament-table__logo" />} />
                    <span>{teamName(team, captain)}</span>
                    {finalSet && position < 2 && <em className="tournament-table__tag">Na final</em>}
                  </span>
                </th>
                <td>{row.played}</td><td><b>{row.wins}</b></td><td>{row.losses}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="tournament-table__legend"><span aria-hidden="true" /> Os 2 primeiros vão para a final MD3. Empate em vitórias: vale o confronto direto, depois a ordem do sorteio.</p>
    </section>
  );
}

const seriesResults = [[2, 0], [2, 1], [1, 2], [0, 2]];

function FinalCard({ tournament, lookup, canEdit, busy, onSave }) {
  const { final } = tournament;
  const remaining = tournament.matches.filter((match) => match.homeScore === null).length;
  const playedGroup = tournament.matches.length - remaining;
  const played = Boolean(final) && final.homeScore !== null;
  const championId = played ? (final.homeScore > final.awayScore ? final.home : final.away) : null;
  const winner = championId && lookup(championId);
  const [leader, runnerUp] = standings(tournament);
  const homeName = final && teamName(lookup(final.home).team, lookup(final.home).captain);
  const awayName = final && teamName(lookup(final.away).team, lookup(final.away).captain);

  return (
    <section className={'panel tournament-final' + (championId ? ' has-champion' : '')} aria-labelledby="tournament-final-heading">
      <div className="panel-head">
        <div className="section-name"><span className="section-icon"><Trophy size={17} aria-hidden="true" /></span><h2 id="tournament-final-heading">Grande final</h2><span className="tournament-final__format">MD3</span></div>
      </div>
      {winner && (
        <div className="tournament-champion" role="status">
          <span className="tournament-champion__logo"><TeamLogo team={winner.team} fallback={<Avatar player={winner.captain} />} /></span>
          <small><Trophy size={13} aria-hidden="true" /> Campeão</small>
          <strong>{teamName(winner.team, winner.captain)}</strong>
          <span>Capitão {winner.captain?.nick ?? '—'} · série {Math.max(final.homeScore, final.awayScore)}×{Math.min(final.homeScore, final.awayScore)}</span>
        </div>
      )}
      {final ? (
        <div className="tournament-series">
          {[[final.home, final.homeScore], [final.away, final.awayScore]].map(([id, score]) => (
            <div key={id} className={'tournament-series__team' + (played ? (id === championId ? ' is-winner' : ' is-loser') : '')}>
              <TeamBadge {...lookup(id)} />
              <b className="tournament-series__score">{played ? score : '–'}</b>
            </div>
          ))}
          {canEdit ? (
            <div className="tournament-series__pick">
              <span>Resultado da série <small>{homeName} × {awayName}</small></span>
              <div role="group" aria-label="Resultado da final">
                {seriesResults.map(([home, away]) => (
                  <button key={home + '-' + away} type="button" disabled={busy} aria-pressed={final.homeScore === home && final.awayScore === away}
                    aria-label={`${homeName} ${home} × ${away} ${awayName}`} onClick={() => void onSave({ matchId: 'final', homeScore: home, awayScore: away })}>
                    {home} × {away}
                  </button>
                ))}
              </div>
              {played && (
                <button className="tournament-score__undo" type="button" disabled={busy} onClick={() => void onSave({ matchId: 'final', homeScore: null, awayScore: null })}>
                  <RotateCcw size={12} aria-hidden="true" /> Apagar resultado da final
                </button>
              )}
            </div>
          ) : !played && <p className="tournament-final__waiting">Série melhor de 3: quem vencer 2 jogos fica com a taça.</p>}
        </div>
      ) : (
        <div className="tournament-final__waiting">
          <p>{remaining === 1 ? 'Falta 1 jogo' : `Faltam ${remaining} jogos`} para definir os finalistas.</p>
          {playedGroup > 0 && leader && runnerUp && (
            <p className="tournament-final__preview">
              <span>Se terminasse agora</span>
              <span className="tournament-final__pair"><strong>{teamName(lookup(leader.captainId).team, lookup(leader.captainId).captain)}</strong> × <strong>{teamName(lookup(runnerUp.captainId).team, lookup(runnerUp.captainId).captain)}</strong></span>
            </p>
          )}
        </div>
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
  const playedCount = tournament ? tournament.matches.filter((match) => match.homeScore !== null).length : 0;
  const nextId = tournament?.matches.find((match) => match.homeScore === null)?.id;
  const finalPlayed = tournament?.final?.homeScore != null;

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
          <span className="tournament-toolbar__progress">
            <Swords size={17} aria-hidden="true" /><span><b>{playedCount}</b>/{tournament.matches.length}</span> jogos com resultado
            <i aria-hidden="true"><span style={{ width: `${tournament.matches.length ? playedCount / tournament.matches.length * 100 : 0}%` }} /></i>
          </span>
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
            {[...rounds].map(([round, matches]) => {
              const playing = new Set(matches.flatMap(({ home, away }) => [home, away]));
              const resting = tournament.teamIds.filter((id) => !playing.has(id));
              return (
              <div className="tournament-round" key={round}>
                <h3>
                  <span>Rodada {round}</span>
                  {resting.length > 0 && <small>Folga: {resting.map((id) => teamName(lookup(id).team, lookup(id).captain)).join(', ')}</small>}
                </h3>
                <ul className="tournament-matches">
                  {matches.map((match) => (
                    <GroupMatch key={match.id} match={match} lookup={lookup} canEdit={canEdit} busy={busy}
                      onSave={saveResult} index={tournament.matches.indexOf(match)} next={match.id === nextId} locked={finalPlayed} />
                  ))}
                </ul>
              </div>
              );
            })}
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
