import { useRef } from 'react';
import { Check, Crown, GitFork, Medal, RotateCcw, Settings2, Shuffle, Swords, Trophy, X } from 'lucide-react';
import {
  PRESETS, advanceRule, advancingCount, formatProblem, formatSummary, presetOf, seriesOptions, tournamentFormatOf,
} from '../server/tournament-format.mjs';
import {
  groupDone, groupTable, normalizeTournament, played, podium, resolvePlayoffs, sourceLabel, triangularTable,
} from '../server/tournament-standings.mjs';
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

function PendingBadge({ label, align = 'start' }) {
  return (
    <span className={'tournament-team tournament-team--tbd tournament-team--' + align}>
      <span className="tournament-team__mark" aria-hidden="true">?</span>
      <span className="tournament-team__text"><strong>A definir</strong><small>{label}</small></span>
    </span>
  );
}

const nameOf = (lookup, id) => teamName(lookup(id).team, lookup(id).captain);

function SeriesButtons({ match, bestOf, lookup, busy, onSave }) {
  const home = nameOf(lookup, match.home);
  const away = nameOf(lookup, match.away);
  return (
    <div className="tournament-series-pick" role="group" aria-label={`Resultado MD${bestOf}: ${home} × ${away}`}>
      {seriesOptions(bestOf).map(([homeScore, awayScore]) => (
        <button key={homeScore + '-' + awayScore} type="button" disabled={busy} aria-pressed={match.homeScore === homeScore && match.awayScore === awayScore}
          aria-label={`${home} ${homeScore} × ${awayScore} ${away}`} onClick={() => void onSave({ matchId: match.id, homeScore, awayScore })}>
          {homeScore}×{awayScore}
        </button>
      ))}
    </div>
  );
}

// A group game: MD1 is decided by tapping the winner; longer series pick the final score.
function GroupMatch({ match, bestOf, lookup, canEdit, busy, onSave, index, next, locked }) {
  const homeTeam = lookup(match.home);
  const awayTeam = lookup(match.away);
  const isPlayed = played(match);
  const winner = isPlayed ? (match.homeScore > match.awayScore ? 'home' : 'away') : null;
  const names = `${nameOf(lookup, match.home)} contra ${nameOf(lookup, match.away)}`;
  const tap = bestOf === 1 && canEdit && !isPlayed;
  const pick = (side) => onSave({ matchId: match.id, homeScore: side === 'home' ? 1 : 0, awayScore: side === 'home' ? 0 : 1 });

  function Side({ side, entry }) {
    const won = winner === side;
    const className = 'tournament-match__side' + (side === 'away' ? ' tournament-match__side--away' : '') + (won ? ' is-winner' : '');
    const badge = <><TeamBadge {...entry} align={side === 'away' ? 'end' : 'start'} />{won && <span className="tournament-match__win"><Check size={11} aria-hidden="true" /> Venceu</span>}</>;
    if (!tap) return <div className={className}>{badge}</div>;
    return (
      <button type="button" className={className + ' tournament-match__pick'} disabled={busy}
        aria-label={'Marcar vitória de ' + teamName(entry.team, entry.captain)} title="Marcar vitória" onClick={() => void pick(side)}>
        {badge}
      </button>
    );
  }

  return (
    <li className={'tournament-match' + (isPlayed ? ' is-played' : '') + (next ? ' is-next' : '')} style={{ '--i': index }}>
      <Side side="home" entry={homeTeam} />
      <div className="tournament-score" aria-label={isPlayed ? `Resultado: ${names}, ${match.homeScore} a ${match.awayScore}` : `Jogo a disputar: ${names}`}>
        {isPlayed ? <span className="tournament-score__value"><b>{match.homeScore}</b><span aria-hidden="true">×</span><b>{match.awayScore}</b></span>
          : <span className="tournament-score__pending">{next ? 'Próximo' : 'MD' + bestOf}</span>}
        {tap && <small className="tournament-score__hint">Toque no vencedor</small>}
        {canEdit && isPlayed && !locked && (
          <button className="tournament-score__undo" type="button" disabled={busy} aria-label={'Desfazer resultado de ' + names} onClick={() => void onSave({ matchId: match.id, homeScore: null, awayScore: null })}>
            <RotateCcw size={12} aria-hidden="true" /> Desfazer
          </button>
        )}
      </div>
      <Side side="away" entry={awayTeam} />
      {canEdit && !isPlayed && bestOf > 1 && (
        <div className="tournament-match__series"><SeriesButtons match={match} bestOf={bestOf} lookup={lookup} busy={busy} onSave={onSave} /></div>
      )}
    </li>
  );
}

// A playoff series: teams may still be unknown, shown by where they will come from.
function SeriesCard({ match, tournament, lookup, canEdit, busy, onSave, locked, title }) {
  const isPlayed = played(match);
  const known = Boolean(match.home && match.away);
  const winner = isPlayed ? (match.homeScore > match.awayScore ? match.home : match.away) : null;
  const rows = [[match.home, match.homeScore, match.homeFrom], [match.away, match.awayScore, match.awayFrom]];
  const tap = match.bestOf === 1 && canEdit && known && !isPlayed;
  return (
    <article className={'tournament-card' + (isPlayed ? ' is-played' : '') + (known && !isPlayed ? ' is-ready' : '') + (match.id === 'final' ? ' is-final' : '')}>
      <header><span>{title}</span><span className="tournament-card__format">MD{match.bestOf}</span></header>
      {rows.map(([id, value, source], index) => {
        const side = index === 0 ? 'home' : 'away';
        const content = id ? <TeamBadge {...lookup(id)} /> : <PendingBadge label={sourceLabel(tournament, source)} />;
        const className = 'tournament-card__team' + (winner ? (winner === id ? ' is-winner' : ' is-loser') : '');
        return tap ? (
          <button key={side} type="button" className={className + ' tournament-card__pick'} disabled={busy} title="Marcar vitória"
            aria-label={'Marcar vitória de ' + nameOf(lookup, id)}
            onClick={() => void onSave({ matchId: match.id, homeScore: side === 'home' ? 1 : 0, awayScore: side === 'home' ? 0 : 1 })}>
            {content}<b className="tournament-card__score">–</b>
          </button>
        ) : (
          <div key={side} className={className}>{content}<b className="tournament-card__score">{isPlayed ? value : '–'}</b></div>
        );
      })}
      {canEdit && known && !isPlayed && match.bestOf > 1 && <SeriesButtons match={match} bestOf={match.bestOf} lookup={lookup} busy={busy} onSave={onSave} />}
      {canEdit && isPlayed && !locked && (
        <button className="tournament-score__undo" type="button" disabled={busy} onClick={() => void onSave({ matchId: match.id, homeScore: null, awayScore: null })}>
          <RotateCcw size={12} aria-hidden="true" /> Apagar resultado
        </button>
      )}
      {tap && <small className="tournament-card__hint">Toque no vencedor</small>}
    </article>
  );
}

function Standings({ tournament, groupId, title, lookup, advancing, legend }) {
  const rows = groupTable(tournament, groupId);
  const showGames = rows.some((row) => row.gamesFor !== row.wins || row.gamesAgainst !== row.losses);
  return (
    <section className="panel tournament-table" aria-label={title}>
      <div className="panel-head">
        <div className="section-name"><span className="section-icon"><Medal size={17} aria-hidden="true" /></span><h2>{title}</h2></div>
      </div>
      <table>
        <thead><tr><th scope="col"><abbr title="Posição">#</abbr></th><th scope="col">Time</th><th scope="col"><abbr title="Jogos">J</abbr></th><th scope="col"><abbr title="Vitórias">V</abbr></th><th scope="col"><abbr title="Derrotas">D</abbr></th>{showGames && <th scope="col"><abbr title="Saldo de partidas">SP</abbr></th>}</tr></thead>
        <tbody>
          {rows.map((row, position) => {
            const { team, captain } = lookup(row.captainId);
            const through = position < advancing;
            return (
              <tr key={row.captainId} className={through ? 'is-finalist' : ''}>
                <td><span className="tournament-table__pos">{position + 1}</span></td>
                <th scope="row">
                  <span className="tournament-table__team">
                    <TeamLogo team={team} className="tournament-table__logo" fallback={<Avatar player={captain} className="tournament-table__logo" />} />
                    <span>{teamName(team, captain)}</span>
                    {through && groupDone(tournament, groupId) && <em className="tournament-table__tag">Classificado</em>}
                  </span>
                </th>
                <td>{row.played}</td><td><b>{row.wins}</b></td><td>{row.losses}</td>
                {showGames && <td>{row.gamesFor - row.gamesAgainst > 0 ? '+' : ''}{row.gamesFor - row.gamesAgainst}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
      {legend && <p className="tournament-table__legend">{advancing > 0 && <span aria-hidden="true" />} {legend} Empate em vitórias: confronto direto, depois saldo de partidas.</p>}
    </section>
  );
}

function ChampionCard({ tournament, lookup, format }) {
  const result = podium(tournament);
  const playoffs = resolvePlayoffs(tournament);
  const winner = result && lookup(result.champion);
  const remainingGroup = tournament.matches.filter((match) => !played(match)).length;
  const nextPlayoff = playoffs.find((match) => match.home && match.away && !played(match));
  const decider = result?.decider;

  let waiting = null;
  if (!result) {
    if (remainingGroup) waiting = `${remainingGroup === 1 ? 'Falta 1 jogo' : `Faltam ${remainingGroup} jogos`} na fase de ${tournament.groups.length > 1 ? 'grupos' : 'pontos'}.`;
    else if (nextPlayoff) waiting = `Próximo: ${nextPlayoff.label.toLowerCase()} · ${nameOf(lookup, nextPlayoff.home)} × ${nameOf(lookup, nextPlayoff.away)}.`;
  }
  const previewCount = !result && remainingGroup && tournament.groups.length === 1 ? advancingCount(format) : 0;
  const preview = previewCount && tournament.matches.some(played) ? groupTable(tournament, tournament.groups[0].id).slice(0, Math.max(previewCount, 1)) : [];

  return (
    <section className={'panel tournament-final' + (result ? ' has-champion' : '')} aria-labelledby="tournament-final-heading">
      <div className="panel-head">
        <div className="section-name"><span className="section-icon"><Trophy size={17} aria-hidden="true" /></span><h2 id="tournament-final-heading">Campeão</h2></div>
      </div>
      {winner ? (
        <div className="tournament-champion" role="status">
          <span className="tournament-champion__logo"><TeamLogo team={winner.team} fallback={<Avatar player={winner.captain} />} /></span>
          <small><Trophy size={13} aria-hidden="true" /> Campeão</small>
          <strong>{teamName(winner.team, winner.captain)}</strong>
          <span>
            Capitão {winner.captain?.nick ?? '—'}
            {decider ? ` · final ${Math.max(decider.homeScore, decider.awayScore)}×${Math.min(decider.homeScore, decider.awayScore)}` : ''}
            {result.runnerUp ? ` · vice: ${nameOf(lookup, result.runnerUp)}` : ''}
          </span>
        </div>
      ) : (
        <div className="tournament-final__waiting">
          <p>{waiting ?? 'Lance os resultados para definir o campeão.'}</p>
          {preview.length > 0 && (
            <p className="tournament-final__preview">
              <span>Se terminasse agora</span>
              <span className="tournament-final__pair">
                {preview.map((row, index) => <span key={row.captainId}><small>{index + 1}º</small> <strong>{nameOf(lookup, row.captainId)}</strong></span>)}
              </span>
            </p>
          )}
        </div>
      )}
    </section>
  );
}

const roundTitles = { Final: 'Final', Semifinal: 'Semifinais', 'Quarta de final': 'Quartas de final', 'Oitava de final': 'Oitavas de final' };

function Bracket({ tournament, playoffs, lookup, canEdit, busy, onSave }) {
  const rounds = Map.groupBy(playoffs, ({ round }) => round);
  // Seeds that skip the first round of a knockout bracket.
  const byes = playoffs.filter(({ round }) => round > 1)
    .flatMap((match) => [[match.homeFrom, match.home], [match.awayFrom, match.away]])
    .filter(([source, id]) => source?.seed && id).map(([, id]) => id);
  const dependentPlayed = (match) => tournament.playoffs.some((other) => played(other) &&
    [other.homeFrom, other.awayFrom].some((source) => source?.winner === match.id));
  return (
    <section className="panel tournament-bracket" aria-labelledby="tournament-bracket-heading">
      <div className="panel-head">
        <div className="section-name"><span className="section-icon"><GitFork size={17} aria-hidden="true" /></span><h2 id="tournament-bracket-heading">{tournament.matches.length ? 'Fase final' : 'Chaveamento'}</h2></div>
      </div>
      <div className="tournament-bracket__rounds">
        {[...rounds].map(([round, matches], index) => (
          <div className="tournament-bracket__round" key={round}>
            <h3>{roundTitles[matches[0].label] ?? matches[0].label}</h3>
            {index === 0 && byes.length > 0 && <p className="tournament-bracket__byes">Avançam direto: {byes.map((id) => nameOf(lookup, id)).join(', ')}</p>}
            <div className="tournament-bracket__cards">
              {matches.map((match, position) => (
                <SeriesCard key={match.id} match={match} tournament={tournament} lookup={lookup} canEdit={canEdit} busy={busy} onSave={onSave}
                  locked={dependentPlayed(match)} title={matches.length > 1 ? `${match.label} ${position + 1}` : match.label} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Triangular({ tournament, playoffs, lookup, canEdit, busy, onSave }) {
  const rows = triangularTable(tournament);
  return (
    <section className="panel tournament-bracket" aria-labelledby="tournament-triangular-heading">
      <div className="panel-head">
        <div className="section-name"><span className="section-icon"><GitFork size={17} aria-hidden="true" /></span><h2 id="tournament-triangular-heading">Triangular final</h2></div>
      </div>
      <div className="tournament-bracket__rounds tournament-bracket__rounds--triangular">
        {playoffs.map((match) => (
          <SeriesCard key={match.id} match={match} tournament={tournament} lookup={lookup} canEdit={canEdit} busy={busy} onSave={onSave}
            locked={false} title={`Jogo ${match.round}`} />
        ))}
      </div>
      {rows.length > 0 && (
        <ol className="tournament-triangle">
          {rows.map((row) => (
            <li key={row.captainId}><span>{nameOf(lookup, row.captainId)}</span><b>{row.wins}V</b><small>{row.gamesFor}–{row.gamesAgainst}</small></li>
          ))}
        </ol>
      )}
    </section>
  );
}

function GroupRounds({ tournament, group, format, lookup, canEdit, busy, onSave, nextId, locked }) {
  const matches = tournament.matches.filter((match) => match.group === group.id);
  const rounds = Map.groupBy(matches, ({ round }) => round);
  const firstLeg = format.legs === 2 ? rounds.size / 2 : rounds.size;
  return [...rounds].map(([round, list]) => {
    const playing = new Set(list.flatMap(({ home, away }) => [home, away]));
    const resting = group.teamIds.filter((id) => !playing.has(id));
    return (
      <div className="tournament-round" key={group.id + round}>
        <h3>
          <span>{tournament.groups.length > 1 ? `Grupo ${group.id} · ` : ''}Rodada {round}{format.legs === 2 ? (round > firstLeg ? ' · volta' : ' · ida') : ''}</span>
          {resting.length > 0 && <small>Folga: {resting.map((id) => nameOf(lookup, id)).join(', ')}</small>}
        </h3>
        <ul className="tournament-matches">
          {list.map((match) => (
            <GroupMatch key={match.id} match={match} bestOf={format.bestOf.group} lookup={lookup} canEdit={canEdit} busy={busy}
              onSave={onSave} index={tournament.matches.indexOf(match)} next={match.id === nextId} locked={locked} />
          ))}
        </ul>
      </div>
    );
  });
}

export function TournamentView({ room, viewer, busy, onAction, onSettings }) {
  const canEdit = viewer?.role === 'organizer';
  const tournament = normalizeTournament(room.tournament);
  const format = tournamentFormatOf(room);
  const seenDraw = useRef(tournament?.drawnAt);
  const fresh = tournament && tournament.drawnAt !== seenDraw.current;
  const playerById = new Map(room.players.map((player) => [player.id, player]));
  const teamById = new Map(room.teams.map((team) => [team.captainId, team]));
  const lookup = (id) => ({ team: teamById.get(id), captain: playerById.get(id) });
  const presetLabel = PRESETS.find((preset) => preset.id === presetOf(format))?.label ?? 'Formato personalizado';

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
    const problem = formatProblem(format, room.teams.length);
    const ready = !problem;
    return (
      <section className="panel tournament-empty" aria-labelledby="tournament-empty-heading">
        <span className="tournament-empty__icon"><Shuffle size={26} aria-hidden="true" /></span>
        <h2 id="tournament-empty-heading">{ready ? 'Pronto para o sorteio' : 'Defina os capitães'}</h2>
        <div className="tournament-format">
          <strong>{presetLabel}</strong>
          <span>{formatSummary(format, room.teams.length || undefined)}</span>
          <small>{advanceRule(format)}</small>
        </div>
        <p>{ready ? `O sorteio monta os jogos entre os ${room.teams.length} times.` : `${problem} Hoje a sala tem ${room.teams.length} ${room.teams.length === 1 ? 'capitão' : 'capitães'}: marque-os na aba Jogadores.`}</p>
        {room.teams.length > 0 && (
          <ul className="tournament-empty__teams" aria-label="Times no sorteio">
            {room.teams.map((team) => <li key={team.captainId}><TeamBadge {...lookup(team.captainId)} /></li>)}
          </ul>
        )}
        {canEdit && (
          <div className="tournament-empty__actions">
            {ready && <button className="button primary" type="button" disabled={busy} onClick={() => void draw()}><Shuffle size={17} aria-hidden="true" /> Sortear jogos</button>}
            {onSettings && <button className="button secondary" type="button" onClick={onSettings}><Settings2 size={17} aria-hidden="true" /> Mudar formato</button>}
          </div>
        )}
        {!canEdit && ready && <p className="tournament-empty__note">Aguardando a organização sortear os jogos.</p>}
      </section>
    );
  }

  const playoffs = resolvePlayoffs(tournament);
  const bracketMatches = playoffs.filter(({ stage }) => stage === 'bracket');
  const triangle = playoffs.filter(({ stage }) => stage === 'triangular');
  const all = [...tournament.matches, ...playoffs];
  const playedCount = all.filter(played).length;
  const nextId = tournament.matches.find((match) => !played(match))?.id;
  const playoffPlayed = tournament.playoffs.some(played);
  const hasResults = playedCount > 0;
  const advancing = advancingCount(format);

  return (
    <div className="tournament">
      <div className="tournament-toolbar">
        <div className="tournament-toolbar__stats">
          <span className="tournament-toolbar__progress">
            <Swords size={17} aria-hidden="true" /><span><b>{playedCount}</b>/{all.length}</span> jogos com resultado
            <i aria-hidden="true"><span style={{ width: `${all.length ? playedCount / all.length * 100 : 0}%` }} /></i>
          </span>
          <span><Trophy size={17} aria-hidden="true" />{presetLabel}</span>
        </div>
        {canEdit && (
          <div className="tournament-toolbar__actions">
            <button className="button secondary compact" type="button" disabled={busy || hasResults} title={hasResults ? 'Apague os placares para sortear de novo' : undefined} onClick={() => void draw()}><RotateCcw size={15} aria-hidden="true" /> Sortear de novo</button>
            <button className="button secondary compact" type="button" disabled={busy || hasResults} onClick={() => void cancel()}><X size={15} aria-hidden="true" /> Cancelar sorteio</button>
          </div>
        )}
      </div>
      <div className={'tournament-layout' + (tournament.matches.length ? '' : ' tournament-layout--bracket')}>
        <div className="tournament-main">
          {tournament.matches.length > 0 && (
            <section className="panel tournament-rounds" aria-labelledby="tournament-rounds-heading">
              <div className="panel-head">
                <div className="section-name"><span className="section-icon"><Swords size={17} aria-hidden="true" /></span>
                  <h2 id="tournament-rounds-heading">{tournament.groups.length > 1 ? 'Fase de grupos' : 'Fase de pontos'}</h2>
                  <span className="tournament-final__format">MD{format.bestOf.group}</span>
                </div>
              </div>
              <div key={tournament.drawnAt} className={'tournament-rounds__body' + (fresh ? ' is-fresh' : '')}>
                {tournament.groups.map((group) => (
                  <GroupRounds key={group.id} tournament={tournament} group={group} format={format} lookup={lookup} canEdit={canEdit}
                    busy={busy} onSave={saveResult} nextId={nextId} locked={playoffPlayed} />
                ))}
              </div>
            </section>
          )}
          {bracketMatches.length > 0 && <Bracket tournament={tournament} playoffs={bracketMatches} lookup={lookup} canEdit={canEdit} busy={busy} onSave={saveResult} />}
          {triangle.length > 0 && <Triangular tournament={tournament} playoffs={triangle} lookup={lookup} canEdit={canEdit} busy={busy} onSave={saveResult} />}
        </div>
        <div className="tournament-side">
          <ChampionCard tournament={tournament} lookup={lookup} format={format} />
          {tournament.groups.map((group) => (
            <Standings key={group.id} tournament={tournament} groupId={group.id} lookup={lookup} advancing={advancing}
              title={tournament.groups.length > 1 ? `Grupo ${group.id}` : 'Classificação'}
              legend={group === tournament.groups.at(-1) ? advanceRule(format) : ''} />
          ))}
        </div>
      </div>
    </div>
  );
}
