import { useEffect, useId, useRef, useState } from 'react';
import { Activity, ChevronDown, CircleAlert, Clock3, History, LoaderCircle, Shield, Swords, Trophy } from 'lucide-react';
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

function useProfile(endpoint, headers, revision = 0) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!endpoint) return;
    const controller = new AbortController();
    getProfile(endpoint, headers, controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ endpoint, attempt, data });
    }).catch((error) => {
      if (!controller.signal.aborted) {
        setResult((previous) => ({
          endpoint,
          attempt,
          data: previous?.endpoint === endpoint ? previous.data : undefined,
          error: error.message,
        }));
      }
    });
    return () => controller.abort();
  }, [endpoint, headers, attempt, revision]);

  const current = result?.endpoint === endpoint ? result : null;
  return {
    data: current?.data,
    error: current?.attempt === attempt ? current.error : undefined,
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

function championRecords(matches) {
  const records = new Map();
  for (const match of matches) {
    const player = match.player;
    const key = player?.championId ?? player?.champion;
    if (!key) continue;
    const record = records.get(key) ?? { key, player, games: 0, wins: 0, losses: 0 };
    const outcome = gameResult(player.result).className;
    record.games++;
    if (outcome === 'opgg-win') record.wins++;
    if (outcome === 'opgg-loss') record.losses++;
    records.set(key, record);
  }
  return [...records.values()].sort((left, right) => right.games - left.games);
}

function laneRecords(matches) {
  const counts = new Map();
  for (const match of matches) {
    const lane = positions[String(match.player?.position ?? '').toUpperCase()];
    if (lane) counts.set(lane, (counts.get(lane) ?? 0) + 1);
  }
  const total = [...counts.values()].reduce((sum, value) => sum + value, 0);
  return { total, lanes: [...counts.entries()].sort((left, right) => right[1] - left[1]) };
}

function isUnranked(item) {
  return !hasValue(item.games) && !hasValue(item.lp) && (!item.rank || /sem elo|unranked/iu.test(item.rank));
}

function ScoutSummary({ ranked, matches }) {
  const solo = ranked.find((item) => queueName(item.queue) === soloQueueLabel && !isUnranked(item));
  const recent = matches.slice(0, 10).map((match) => gameResult(match.player?.result).className);
  const wins = recent.filter((value) => value === 'opgg-win').length;
  const losses = recent.filter((value) => value === 'opgg-loss').length;
  const lanePlay = laneRecords(matches);
  const champions = championRecords(matches).slice(0, 3);
  const combat = matches.slice(0, 10).reduce((sum, { player }) => {
    if (![player?.kills, player?.deaths, player?.assists].every(Number.isFinite)) return sum;
    return { kills: sum.kills + player.kills, deaths: sum.deaths + player.deaths, assists: sum.assists + player.assists, count: sum.count + 1 };
  }, { kills: 0, deaths: 0, assists: 0, count: 0 });
  const kda = combat.count ? (combat.kills + combat.assists) / Math.max(1, combat.deaths) : undefined;
  if (!solo && !matches.length) return null;

  return (
    <section className="opgg-scout" aria-label="Resumo do jogador">
      <div className="opgg-scout__card opgg-scout__rank">
        <span className="opgg-scout__label"><Trophy size={14} aria-hidden="true" /> Elo Solo/Duo</span>
        {solo ? (
          <>
            <strong>{solo.rank}{hasValue(solo.lp) && <small>{number(solo.lp)} PDL</small>}</strong>
            <p>
              {hasValue(solo.winRate) && <span className={winRateTone(solo)}>{percent(solo.winRate)}</span>}
              {hasValue(solo.games) && <> em {number(solo.games)} partidas</>}
              {hasValue(solo.wins) && hasValue(solo.losses) && <> (<span className="opgg-win">{number(solo.wins)}V</span> <span className="opgg-loss">{number(solo.losses)}D</span>)</>}
              {solo.peak?.rank && <> · pico {solo.peak.rank}</>}
            </p>
          </>
        ) : <strong className="opgg-scout__none">Sem elo</strong>}
      </div>
      <div className="opgg-scout__card">
        <span className="opgg-scout__label"><Swords size={14} aria-hidden="true" /> Lanes jogadas</span>
        {lanePlay.total ? (
          <ul className="opgg-scout__lanes">
            {lanePlay.lanes.slice(0, 3).map(([lane, count]) => {
              const share = Math.round(count / lanePlay.total * 100);
              return (
                <li key={lane}>
                  <LaneIcon lane={lane} /><span>{lanes[lane]}</span><b>{share}%</b>
                  <i aria-hidden="true"><span style={{ width: `${share}%` }} /></i>
                </li>
              );
            })}
          </ul>
        ) : <p className="opgg-scout__none">Sem partidas com lane</p>}
      </div>
      <div className="opgg-scout__card">
        <span className="opgg-scout__label"><Shield size={14} aria-hidden="true" /> Mais jogados</span>
        {champions.length ? (
          <ul className="opgg-scout__champions">
            {champions.map(({ key, player, games, wins: won, losses: lost }) => {
              const decided = won + lost;
              const rate = decided ? Math.round(won / decided * 100) : undefined;
              return (
                <li key={key} title={`${player.champion ?? 'Campeão'} · ${games} ${games === 1 ? 'partida' : 'partidas'}`}>
                  <GameImage source={player.championImage} />
                  <span><strong>{player.champion ?? 'Campeão ' + key}</strong><small>{games} {games === 1 ? 'jogo' : 'jogos'}{hasValue(rate) && <> · <em className={winRateTone({ winRate: rate, games: decided })}>{rate}%</em></>}</small></span>
                </li>
              );
            })}
          </ul>
        ) : <p className="opgg-scout__none">Sem partidas recentes</p>}
      </div>
      <div className="opgg-scout__card">
        <span className="opgg-scout__label"><Activity size={14} aria-hidden="true" /> Últimas {recent.length}</span>
        {recent.length ? (
          <>
            <ol className="opgg-scout__form" aria-label={`${wins} vitórias e ${losses} derrotas, da mais recente para a mais antiga`}>
              {recent.map((value, index) => <li key={index} className={value || 'is-void'}>{value === 'opgg-win' ? 'V' : value === 'opgg-loss' ? 'D' : '–'}</li>)}
            </ol>
            <p><span className="opgg-win">{wins}V</span> <span className="opgg-loss">{losses}D</span>{hasValue(kda) && <> · KDA {number(kda)}</>}</p>
          </>
        ) : <p className="opgg-scout__none">Sem partidas recentes</p>}
      </div>
    </section>
  );
}

function OtherQueues({ ranked }) {
  const others = ranked.filter((item) => queueName(item.queue) !== soloQueueLabel || isUnranked(item));
  const playing = others.filter((item) => !isUnranked(item));
  const idle = others.filter(isUnranked).map((item) => queueName(item.queue));
  if (!others.length) return null;
  return (
    <div className="opgg-ranked">
      {playing.map((item, index) => <RankCard key={item.queue ?? index} item={item} />)}
      {idle.length > 0 && <p className="opgg-ranked__idle"><Trophy size={14} aria-hidden="true" /> Sem elo em {idle.join(', ')}</p>}
    </div>
  );
}

function Dashboard({ overview, recent, endpoint, headers, onViewAll }) {
  const data = overview.data;
  const ranked = data?.ranked ?? (hasValue(data?.rank) ? [{ ...data, queue: 'SOLORANKED' }] : []);
  const updated = dateLabel(data?.updatedAt, dateTimes);
  const metadata = [['Nível', data?.level], ['Posição no ranking', data?.ladder?.rank], ['Jogadores no ranking', data?.ladder?.total]];
  return (
    <div className="opgg-dashboard">
      {data && <div className="opgg-dashboard__scout"><ScoutSummary ranked={ranked} matches={recent.data?.matches ?? []} /></div>}
      <div className="opgg-dashboard__aside">
        {data ? (
          <>
            {overview.error && <SectionState {...overview} />}
            {ranked.length ? <OtherQueues ranked={ranked} />
              : <EmptySection>O OP.GG não retornou dados das filas ranqueadas.</EmptySection>}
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
        {recent.data && recent.error && <SectionState {...recent} />}
        {recent.data ? <Matches data={recent.data} endpoint={endpoint} headers={headers} onViewAll={onViewAll} />
          : <SectionState {...recent} message="Consultando as partidas…" />}
      </div>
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

export function OpggProfile({ endpoint, headers, refreshRevision }) {
  const [active, setActive] = useState('overview');
  const [visited, setVisited] = useState(() => new Set(['overview']));
  const tabId = useId();
  const buttons = useRef([]);
  const overview = useProfile(endpoint + '?view=overview', headers, refreshRevision);
  const recent = useProfile(endpoint + '?view=matches', headers, refreshRevision);
  const champions = useProfile(visited.has('champions') ? endpoint + '?view=champions' : null, headers, refreshRevision);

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
          {id === 'champions' && champions.data && champions.error && <SectionState {...champions} />}
          {id === 'champions' && visited.has(id) && (champions.data
            ? <OpggChampions data={champions.data} matches={recent.data?.matches} endpoint={endpoint} headers={headers} />
            : <SectionState {...champions} message="Consultando os campeões…" />)}
          {id === 'matches' && recent.data && recent.error && <SectionState {...recent} />}
          {id === 'matches' && visited.has(id) && (recent.data
            ? <Matches data={recent.data} endpoint={endpoint} headers={headers} />
            : <SectionState {...recent} message="Consultando as partidas…" />)}
        </div>
      ))}
    </div>
  );
}
