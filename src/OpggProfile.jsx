import { useEffect, useId, useRef, useState } from 'react';
import { Activity, BarChart3, ChevronDown, CircleAlert, Clock3, History, LoaderCircle, Shield, Swords, Trophy } from 'lucide-react';
import { LaneIcon, lanes } from './lanes.jsx';
import { OpggChampions } from './OpggChampions.jsx';
import { OpggMatchDetails } from './OpggMatchDetails.jsx';
import './opgg-profile.css';

const tabs = [
  { id: 'overview', label: 'Visão geral', icon: Activity },
  { id: 'champions', label: 'Campeões', icon: Shield },
  { id: 'matches', label: 'Partidas', icon: Swords },
];

const soloQueueLabel = 'Solo/Duo';
const queueLabels = {
  SOLORANKED: soloQueueLabel, RANKED_SOLO_5X5: soloQueueLabel, SOLO: soloQueueLabel, 420: soloQueueLabel,
  FLEXRANKED: 'Flex', RANKED_FLEX_SR: 'Flex', FLEX: 'Flex', 440: 'Flex',
  ARAM: 'ARAM', 450: 'ARAM', ARAM_MAYHEM: 'ARAM Caos',
  NORMAL: 'Normal', NORMALBLIND: 'Normal', NORMALDRAFT: 'Normal', DRAFT: 'Normal', 400: 'Normal', 430: 'Normal',
  QUICKPLAY: 'Partida rápida', SWIFTPLAY: 'Jogo veloz', 490: 'Partida rápida',
  ARENA: 'Arena', 1700: 'Arena', CLASH: 'Clash', 700: 'Clash',
  URF: 'URF', ONEFORALL: 'Todos por um', CUSTOM: 'Personalizada',
  ALL: 'Todas as filas', RANKED: 'Ranqueadas',
};

const positions = {
  TOP: 'top', JUNGLE: 'jungle', MID: 'mid', MIDDLE: 'mid',
  ADC: 'adc', BOTTOM: 'adc', BOT: 'adc', SUPPORT: 'support', UTILITY: 'support',
};

const maps = { SUMMONERS_RIFT: 'Summoner’s Rift', HOWLING_ABYSS: 'Howling Abyss', ARENA: 'Arena', TUTORIAL: 'Tutorial' };

const numeric = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const dates = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeZone: 'America/Sao_Paulo' });
const dateTimes = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
const matchHours = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const hasValue = (value) => value !== null && value !== undefined && value !== '';
const number = (value) => hasValue(value) ? numeric.format(value) : '—';
const percent = (value) => hasValue(value) ? `${number(value)}%` : '—';
const readableCode = (value) => String(value).toLowerCase().replaceAll('_', ' ').replace(/^./u, (first) => first.toUpperCase());
const queueName = (value) => queueLabels[String(value ?? '').toUpperCase()] ?? (hasValue(value) ? readableCode(value) : 'Fila indisponível');

function dateLabel(value, formatter = dates) {
  if (!hasValue(value)) return '';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? formatter.format(date) : '';
}

function matchTime(seconds) {
  if (!hasValue(seconds)) return '—';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

function scoreLine({ kills, deaths, assists } = {}) {
  return [kills, deaths, assists].some(hasValue) ? [kills, deaths, assists].map(number).join(' / ') : '—';
}

function gameResult(result) {
  const code = String(result).toUpperCase();
  if (['WIN', 'VICTORY', 'TRUE'].includes(code)) return { label: 'Vitória', className: 'opgg-win' };
  if (['LOSE', 'LOSS', 'DEFEAT', 'FALSE'].includes(code)) return { label: 'Derrota', className: 'opgg-loss' };
  if (['REMAKE', 'DRAW'].includes(code)) return { label: 'Partida anulada', className: '' };
  return { label: 'Sem resultado', className: '' };
}

async function getProfile(endpoint, headers, signal) {
  let response;
  try {
    response = await fetch(endpoint, { signal, headers });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error('A conexão com a sala foi interrompida.');
  }

  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || 'Os dados do OP.GG estão indisponíveis no momento.');
  return data;
}

function useProfile(endpoint, headers) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!endpoint) return;
    const controller = new AbortController();
    getProfile(endpoint, headers, controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ endpoint, attempt, data });
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({ endpoint, attempt, error: error.message });
    });
    return () => controller.abort();
  }, [endpoint, headers, attempt]);

  return {
    ...(result?.endpoint === endpoint && result.attempt === attempt ? result : {}),
    retry: () => setAttempt((current) => current + 1),
  };
}

function SectionState({ error, retry, message }) {
  if (error) {
    return (
      <div className="opgg-state opgg-state--error">
        <p role="alert"><CircleAlert size={17} aria-hidden="true" /> {error}</p>
        <button className="opgg-retry" type="button" onClick={retry}>Tentar novamente</button>
      </div>
    );
  }

  return <p className="opgg-state" role="status"><LoaderCircle size={17} className="opgg-spinner" aria-hidden="true" /> {message}</p>;
}

function EmptySection({ children }) {
  return <p className="opgg-empty">{children}</p>;
}

function GameImage({ source, className = '' }) {
  const [failed, setFailed] = useState(false);
  if (!source || failed) return <span className="opgg-art-empty"><Shield size={14} aria-hidden="true" /></span>;
  return <img className={className} src={source} width="32" height="32" loading="lazy" referrerPolicy="no-referrer" alt="" onError={() => setFailed(true)} />;
}

function Metrics({ values, className = '' }) {
  const available = values.filter(([, value]) => hasValue(value));
  if (!available.length) return null;
  return (
    <dl className={`opgg-metrics ${className}`}>
      {available.map(([label, value, tone]) => (
        <div key={label}><dt>{label}</dt><dd className={tone}>{typeof value === 'number' ? number(value) : value}</dd></div>
      ))}
    </dl>
  );
}

function winLossMetrics({ wins, losses }) {
  return [
    ['Vitórias', wins, wins > 0 ? 'opgg-win' : undefined],
    ['Derrotas', losses, losses > 0 ? 'opgg-loss' : undefined],
  ];
}

function winRateTone({ winRate, games }) {
  if (!Number.isFinite(winRate) || winRate === 50 || games === 0) return undefined;
  return winRate > 50 ? 'opgg-win' : 'opgg-loss';
}

function RankCard({ item }) {
  const rate = hasValue(item.winRate) ? Math.max(0, Math.min(100, item.winRate)) : undefined;
  const tone = winRateTone(item);
  const status = [
    item.isHotStreak && 'Sequência de vitórias', item.isInactive && 'Inativo',
    item.isFreshBlood && 'Novo na divisão', item.isVeteran && 'Veterano na divisão',
  ].filter(Boolean);
  return (
    <article className="opgg-ranked-card">
      <h3><Trophy size={16} aria-hidden="true" /> {queueName(item.queue)}</h3>
      <div className="opgg-ranked-card__rank"><strong>{item.rank ?? 'Elo indisponível'}</strong>{hasValue(item.lp) && <span>{number(item.lp)} PDL</span>}</div>
      <Metrics values={[...winLossMetrics(item), ['Partidas', item.games]]} />
      {rate !== undefined && (
        <div className="opgg-ranked-card__rate">
          <span>Taxa de vitória <strong className={tone}>{percent(item.winRate)}</strong></span>
          <div className="opgg-ranked-card__track" aria-hidden="true"><span className={tone} style={{ width: `${rate}%` }} /></div>
        </div>
      )}
      {item.peak?.rank && <p className="opgg-ranked-card__peak">Melhor elo <strong>{item.peak.rank}</strong>{hasValue(item.peak.lp) && ` · ${number(item.peak.lp)} PDL`}</p>}
      {!!status.length && <p className="opgg-ranked-card__peak">{status.join(' · ')}</p>}
    </article>
  );
}

function rankLabel(rank) {
  if (!rank) return '—';
  return [rank.rank, hasValue(rank.lp) ? `${number(rank.lp)} PDL` : null].filter(Boolean).join(' · ') || '—';
}

function HistoricalRank({ rank }) {
  return (
    <>
      {rankLabel(rank)}
      {hasValue(rank?.wins) && hasValue(rank?.losses) && (
        <small>
          <span className={rank.wins > 0 ? 'opgg-win' : undefined}>{number(rank.wins)} V</span>
          {' / '}
          <span className={rank.losses > 0 ? 'opgg-loss' : undefined}>{number(rank.losses)} D</span>
        </small>
      )}
      {rank?.date && <small>{dateLabel(rank.date)}</small>}
    </>
  );
}

function SeasonHistory({ seasons }) {
  const rows = seasons.flatMap((season) => (season.entries ?? [])
    .filter(({ queue }) => queueName(queue) === soloQueueLabel)
    .map((entry) => ({ season, ...entry })));
  return (
    <section className="opgg-section">
      <h3><History size={17} aria-hidden="true" /> Histórico de temporadas <span>{soloQueueLabel}</span></h3>
      {rows.length ? (
        <div className="opgg-table-scroll">
          <table className="opgg-table">
            <thead><tr><th scope="col">Temporada</th><th scope="col">Elo final</th><th scope="col">Pico de elo</th></tr></thead>
            <tbody>{rows.map(({ season, queue, end, peak }, index) => (
              <tr key={`${season.id}-${queue}-${index}`}>
                <th scope="row">{season.name ?? season.year ?? season.id}</th><td><HistoricalRank rank={end} /></td><td><HistoricalRank rank={peak} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <EmptySection>Sem histórico de temporadas na fila Solo/Duo.</EmptySection>}
    </section>
  );
}

function LadderHistory({ history }) {
  if (!history.length) return null;
  const hasElo = history.some((entry) => hasValue(entry.elo));
  return (
    <details className="opgg-fold opgg-ladder">
      <summary><span><BarChart3 size={17} aria-hidden="true" /> Histórico de PDL</span><ChevronDown size={16} className="opgg-caret" aria-hidden="true" /></summary>
      <div className="opgg-table-scroll">
        <table className="opgg-table">
          <thead><tr><th scope="col">Data</th><th scope="col">Elo</th><th scope="col">PDL</th>{hasElo && <th scope="col">Pontos na progressão</th>}</tr></thead>
          <tbody>{history.map(({ date, rank, lp, elo }, index) => (
            <tr key={`${date}-${index}`}><th scope="row">{dateLabel(date) || date}</th><td>{rank ?? '—'}</td><td>{number(lp)}</td>{hasElo && <td>{number(elo)}</td>}</tr>
          ))}</tbody>
        </table>
      </div>
    </details>
  );
}

function HistoryChart({ history }) {
  const ordered = history
    .map((entry) => ({ ...entry, stamp: Date.parse(entry.date) }))
    .filter(({ stamp }) => Number.isFinite(stamp))
    .sort((first, last) => first.stamp - last.stamp);
  const progression = ordered.filter(({ elo }) => Number.isFinite(elo));
  const rank = ordered.at(-1)?.rank;
  const lastDifferentRank = ordered.findLastIndex((entry) => entry.rank && entry.rank !== rank);
  const sameRank = ordered.slice(lastDifferentRank + 1).filter((entry) => rank && entry.rank === rank && Number.isFinite(entry.lp));
  const points = progression.length >= 2 ? progression : sameRank;
  if (points.length < 2) return null;

  const field = progression.length >= 2 ? 'elo' : 'lp';
  const first = points[0];
  const last = points.at(-1);
  const timespan = last.stamp - first.stamp;
  const values = points.map((point) => point[field]);
  const min = Math.min(...values);
  const range = Math.max(...values) - min;
  const coordinates = points.map((point, index) => [
    timespan ? (point.stamp - first.stamp) / timespan * 100 : index / (points.length - 1) * 100,
    range ? 86 - (point[field] - min) / range * 72 : 50,
  ]);
  const shape = coordinates.map(([x, y]) => x + '% ' + y + '%');
  const edge = [...coordinates].reverse().map(([x, y]) => x + '% ' + (y + 2) + '%');
  const label = 'Progressão ranqueada de ' + dateLabel(first.date) + ' a ' + dateLabel(last.date)
    + '. Registro inicial: ' + rankLabel(first) + '. Registro final: ' + rankLabel(last) + '.';

  return (
    <div className="opgg-progression">
      <div className="opgg-progression__head">
        <strong>Progressão ranqueada</strong><span>{rankLabel(last)}</span>
      </div>
      <div className="opgg-progression__chart" role="img" aria-label={label}>
        <div className="opgg-progression__fill" style={{ clipPath: 'polygon(' + [...shape, '100% 100%', '0 100%'].join(',') + ')' }} />
        <div className="opgg-progression__line" style={{ clipPath: 'polygon(' + [...shape, ...edge].join(',') + ')' }} />
      </div>
      <div className="opgg-progression__dates"><span>{dateLabel(first.date)}</span><span>{dateLabel(last.date)}</span></div>
    </div>
  );
}

function RecentChampions({ matches }) {
  const records = new Map();
  for (const match of matches) {
    const player = match.player;
    const key = player?.championId ?? player?.champion;
    if (!key) continue;
    const record = records.get(key) ?? { player, games: 0, wins: 0, losses: 0 };
    const outcome = gameResult(player.result).className;
    record.games++;
    if (outcome === 'opgg-win') record.wins++;
    if (outcome === 'opgg-loss') record.losses++;
    records.set(key, record);
  }
  const leaders = [...records.entries()].sort((left, right) => right[1].games - left[1].games).slice(0, 4);
  if (!leaders.length) return null;

  return (
    <section className="opgg-section opgg-recent-champs">
      <h3><Shield size={16} aria-hidden="true" /> Campeões recentes</h3>
      <ul>
        {leaders.map(([key, { player, games, wins, losses }]) => {
          const decided = wins + losses;
          const winRate = decided ? Math.round(wins / decided * 100) : undefined;
          return (
            <li key={key}>
              <span className="opgg-identity"><GameImage source={player.championImage} /><strong>{player.champion ?? 'Campeão ' + key}</strong></span>
              <span>{games} {games === 1 ? 'partida' : 'partidas'}</span>
              {hasValue(winRate) && <strong className={winRateTone({ winRate, games: decided })}>{percent(winRate)}</strong>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Dashboard({ overview, recent, endpoint, headers, onViewAll }) {
  const data = overview.data;
  const history = data?.lpHistory ?? [];
  const ranked = data?.ranked ?? (hasValue(data?.rank) ? [{ ...data, queue: 'SOLORANKED' }] : []);
  const updated = dateLabel(data?.updatedAt, dateTimes);
  const metadata = [['Nível', data?.level], ['Posição no ranking', data?.ladder?.rank], ['Jogadores no ranking', data?.ladder?.total]];
  return (
    <div className="opgg-dashboard">
      <div className="opgg-dashboard__aside">
        {data ? (
          <>
            {ranked.length ? <div className="opgg-ranked">{ranked.map((item, index) => <RankCard key={item.queue ?? index} item={item} />)}</div>
              : <EmptySection>O OP.GG não retornou dados das filas ranqueadas.</EmptySection>}
            <HistoryChart history={history} />
            <LadderHistory history={history} />
            {(updated || metadata.some(([, value]) => hasValue(value))) && (
              <div className="opgg-overview-meta">
                <Metrics values={metadata} />
                {updated && <p>Dados de {updated}</p>}
              </div>
            )}
          </>
        ) : <SectionState {...overview} message="Consultando o elo…" />}
      </div>
      <div className="opgg-dashboard__feed">
        {recent.data ? <Matches data={recent.data} endpoint={endpoint} headers={headers} onViewAll={onViewAll} />
          : <SectionState {...recent} message="Consultando as partidas…" />}
      </div>
      {!!recent.data?.matches?.length && (
        <div className="opgg-dashboard__champions"><RecentChampions matches={recent.data.matches} /></div>
      )}
      {!!data?.seasons?.length && <div className="opgg-dashboard__seasons"><SeasonHistory seasons={data.seasons} /></div>}
    </div>
  );
}

function MatchDetails({ endpoint, headers, player }) {
  const { data, error, retry } = useProfile(endpoint, headers);
  if (!data) return <SectionState error={error} retry={retry} message="Consultando o placar…" />;
  return <OpggMatchDetails data={data} player={player} />;
}

function MatchRow({ match, result, endpoint, headers }) {
  const [requested, setRequested] = useState(false);
  const player = match.player ?? {};
  const hour = dateLabel(match.createdAt, matchHours);
  const position = positions[String(player.position ?? '').toUpperCase()];
  const items = (player.items ?? []).filter((item) => item?.image);
  const detailQuery = new URLSearchParams({ view: 'match', gameId: match.id ?? '', createdAt: match.createdAt ?? '' });
  const summary = (
    <>
      <span className="opgg-identity opgg-game-champion">
        <span className="opgg-game-portrait"><GameImage source={player.championImage} /></span>
        <span className="opgg-played">
          <strong>{player.champion ?? (player.championId ? 'Campeão ' + player.championId : 'Campeão indisponível')}</strong>
          {position && <small className="opgg-position"><LaneIcon lane={position} /> {lanes[position]}</small>}
        </span>
      </span>
      <span className="opgg-game-context">
        <span>{queueName(match.queue)}</span>
        <span className="opgg-game-duration">
          <Clock3 size={12} aria-hidden="true" /> <span className="opgg-sr-only">Duração </span>{matchTime(match.durationSeconds)}
          {hour && <time dateTime={new Date(match.createdAt).toISOString()}> · {hour}</time>}
        </span>
      </span>
      <span className="opgg-game-kda">
        <span className="opgg-sr-only">Abates, mortes e assistências </span>
        <strong className="opgg-scoreline">{scoreLine(player)}</strong>
        {hasValue(player.kda) && <small>{number(player.kda)} KDA</small>}
      </span>
      <span className="opgg-game-build">
        {items.map((item, index) => (
          <span key={item.id + '-' + index} title={item.name ?? 'Item ' + item.id}>
            <img src={item.image} alt={item.name ?? 'Item ' + item.id} width="21" height="21" loading="lazy" referrerPolicy="no-referrer" />
          </span>
        ))}
      </span>
      <span className="opgg-game-score">
        {hasValue(player.opScore) && <strong>{number(player.opScore)} <abbr title="OP Score">OP</abbr></strong>}
        {hasValue(player.opScoreRank) && <small>{number(player.opScoreRank)}º no placar</small>}
      </span>
      <span className="opgg-game-result"><strong className={'opgg-result-badge ' + result.className}>{result.label}</strong></span>
    </>
  );

  if (!match.id || !match.createdAt) {
    return <li className="opgg-game opgg-game--static" data-result={result.className}><div className="opgg-game__row">{summary}</div></li>;
  }

  return (
    <li className="opgg-game" data-result={result.className}>
      <details className="opgg-fold" onToggle={(event) => { if (event.currentTarget.open) setRequested(true); }}>
        <summary className="opgg-game__row">
          {summary}
          <span className="opgg-game-expand"><ChevronDown size={16} className="opgg-caret" aria-hidden="true" /></span>
        </summary>
        {requested && (
          <div className="opgg-game-extra">
            <Metrics values={[[ 'Elo médio', match.averageRank ], ['Mapa', match.map && (maps[match.map] ?? readableCode(match.map))]]} />
            <MatchDetails endpoint={endpoint + '?' + detailQuery} headers={headers} player={player} />
          </div>
        )}
      </details>
    </li>
  );
}

function RecentRecord({ matches }) {
  const wins = matches.filter(({ result }) => result.className === 'opgg-win').length;
  const losses = matches.filter(({ result }) => result.className === 'opgg-loss').length;
  const decided = wins + losses;
  const winRate = decided ? Math.round(wins / decided * 100) : undefined;
  const combat = { kills: 0, deaths: 0, assists: 0, count: 0 };
  for (const { match: { player }, result } of matches) {
    if (!result.className || !player || ![player.kills, player.deaths, player.assists].every(Number.isFinite)) continue;
    combat.kills += player.kills;
    combat.deaths += player.deaths;
    combat.assists += player.assists;
    combat.count++;
  }
  const kda = combat.count ? (combat.kills + combat.assists) / Math.max(1, combat.deaths) : undefined;

  return (
    <header className="opgg-match-heading">
      <div className="opgg-match-heading__title">
        <h3><Swords size={19} aria-hidden="true" /> Partidas recentes</h3>
        <span>{number(matches.length)} no histórico</span>
      </div>
      {decided > 0 && (
        <div className="opgg-match-heading__body">
          <div className="opgg-match-form">
            <strong className={winRateTone({ winRate, games: decided })}>{percent(winRate)}</strong>
            <div><span>Taxa de vitória</span>
              <div className="opgg-match-form__track" aria-hidden="true">
                {[...matches].reverse().map(({ result }, index) => <i key={index} className={result.className} />)}
              </div>
            </div>
          </div>
          <Metrics className="opgg-match-record" values={[...winLossMetrics({ wins, losses }), ['KDA geral', kda]]} />
        </div>
      )}
    </header>
  );
}

function Matches({ data, endpoint, headers, onViewAll }) {
  const [queue, setQueue] = useState('');
  const [outcome, setOutcome] = useState('');
  const filterId = useId();
  const matches = (data.matches ?? []).map((match) => ({ match, result: gameResult(match.player?.result) }));
  if (!matches.length) return <EmptySection>Nenhuma partida recente disponível no OP.GG.</EmptySection>;
  const queues = new Set(matches.map(({ match }) => queueName(match.queue)));
  const listed = onViewAll ? matches.slice(0, 6) : matches.filter(({ match, result }) => (
    (!queue || queueName(match.queue) === queue) && (!outcome || result.className === outcome)
  ));
  const days = new Map();
  for (const record of listed) {
    const label = dateLabel(record.match.createdAt) || 'Data indisponível';
    if (!days.has(label)) days.set(label, []);
    days.get(label).push(record);
  }

  return (
    <section className="opgg-section opgg-matches">
      <RecentRecord matches={matches} />
      {!onViewAll && (
        <div className="opgg-match-filters">
          <div>
            <label htmlFor={filterId + '-queue'}>Fila</label>
            <select id={filterId + '-queue'} value={queue} onChange={(event) => setQueue(event.target.value)}>
              <option value="">Todas</option>
              {[...queues].map((name) => <option key={name}>{name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={filterId + '-result'}>Resultado</label>
            <select id={filterId + '-result'} value={outcome} onChange={(event) => setOutcome(event.target.value)}>
              <option value="">Todos</option>
              <option value="opgg-win">Vitória</option>
              <option value="opgg-loss">Derrota</option>
            </select>
          </div>
        </div>
      )}
      {[...days].map(([day, records]) => (
        <div className="opgg-match-day" key={day}>
          <h4>{day}</h4>
          <div className="opgg-match-table">
            <ul className="opgg-match-list" aria-label={'Partidas de ' + day}>
              {records.map(({ match, result }, index) => (
                <MatchRow key={match.id ?? index} match={match} result={result} endpoint={endpoint} headers={headers} />
              ))}
            </ul>
          </div>
        </div>
      ))}
      {!days.size && <EmptySection>Nenhuma partida corresponde aos filtros.</EmptySection>}
      {onViewAll && matches.length > listed.length && <button type="button" className="opgg-retry opgg-match-more" onClick={onViewAll}>Ver todas as partidas</button>}
    </section>
  );
}

export function OpggProfile({ roomId, player, headers }) {
  const [active, setActive] = useState('overview');
  const [visited, setVisited] = useState(() => new Set(['overview']));
  const tabId = useId();
  const buttons = useRef([]);
  const endpoint = `/api/rooms/${encodeURIComponent(roomId)}/players/${encodeURIComponent(player.id)}/opgg`;

  const overview = useProfile(endpoint + '?view=overview', headers);
  const recent = useProfile(endpoint + '?view=matches', headers);
  const champions = useProfile(visited.has('champions') ? endpoint + '?view=champions' : null, headers);

  function viewAll() {
    activate('matches');
    buttons.current[2]?.focus();
  }

  function activate(id) {
    setActive(id);
    setVisited((previous) => previous.has(id) ? previous : new Set([...previous, id]));
  }

  function moveFocus(event, index) {
    const next = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    buttons.current[next]?.focus();
    activate(tabs[next].id);
  }

  return (
    <div className="opgg-profile">
      <div className="opgg-tabs" role="tablist" aria-label="Estatísticas do OP.GG">
        {tabs.map(({ id, label, icon: Icon }, index) => (
          <button key={id} type="button" role="tab" id={`${tabId}-${id}`} aria-selected={active === id} aria-controls={`${tabId}-${id}-panel`}
            tabIndex={active === id ? 0 : -1} ref={(element) => { buttons.current[index] = element; }}
            onKeyDown={(event) => moveFocus(event, index)} onClick={() => activate(id)}>
            <Icon size={16} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>
      {tabs.map(({ id }) => (
        <div key={id} id={`${tabId}-${id}-panel`} role="tabpanel" className="opgg-panel" aria-labelledby={`${tabId}-${id}`} hidden={active !== id} tabIndex={0}>
          {id === 'overview' && <Dashboard overview={overview} recent={recent} endpoint={endpoint} headers={headers} onViewAll={viewAll} />}
          {id === 'champions' && visited.has(id) && (champions.data
            ? <OpggChampions data={champions.data} matches={recent.data?.matches} endpoint={endpoint} headers={headers} />
            : <SectionState {...champions} message="Consultando os campeões…" />)}
          {id === 'matches' && visited.has(id) && (recent.data
            ? <Matches data={recent.data} endpoint={endpoint} headers={headers} />
            : <SectionState {...recent} message="Consultando as partidas…" />)}
        </div>
      ))}
    </div>
  );
}
