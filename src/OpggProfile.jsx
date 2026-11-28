import { useEffect, useId, useRef, useState } from 'react';
import { Activity, BarChart3, ChevronDown, CircleAlert, Clock3, History, LoaderCircle, Shield, Swords, Trophy } from 'lucide-react';
import { LaneIcon, lanes } from './lanes.jsx';
import './opgg-profile.css';

const tabs = [
  { id: 'overview', label: 'Visão geral', icon: Activity },
  { id: 'champions', label: 'Campeões', icon: Shield },
  { id: 'matches', label: 'Partidas', icon: Swords },
];

const queueLabels = {
  SOLORANKED: 'Solo/Duo', RANKED_SOLO_5X5: 'Solo/Duo', SOLO: 'Solo/Duo', 420: 'Solo/Duo',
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

function totalTime(seconds) {
  if (!hasValue(seconds)) return undefined;
  const minutes = Math.floor(seconds / 60);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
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
  if (!source || failed) return null;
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

function winRateMetric(result) {
  const rate = hasValue(result.winRate) ? percent(result.winRate) : undefined;
  return ['Taxa de vitória', rate, winRateTone(result)];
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
  const rows = seasons.flatMap((season) => (season.entries ?? []).map((entry) => ({ season, ...entry })));
  return (
    <section className="opgg-section">
      <h3><History size={17} aria-hidden="true" /> Histórico de temporadas</h3>
      {rows.length ? (
        <div className="opgg-table-scroll">
          <table className="opgg-table">
            <thead><tr><th scope="col">Temporada</th><th scope="col">Fila</th><th scope="col">Elo final</th><th scope="col">Pico de elo</th></tr></thead>
            <tbody>{rows.map(({ season, queue, end, peak }, index) => (
              <tr key={`${season.id}-${queue}-${index}`}>
                <th scope="row">{season.name ?? season.year ?? season.id}</th><td>{queueName(queue)}</td><td><HistoricalRank rank={end} /></td><td><HistoricalRank rank={peak} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <EmptySection>O OP.GG não retornou temporadas anteriores para este perfil.</EmptySection>}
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

function Overview({ data }) {
  const ranked = data.ranked ?? (hasValue(data.rank) ? [{ ...data, queue: 'SOLORANKED' }] : []);
  const updated = dateLabel(data.updatedAt, dateTimes);
  const metadata = [['Nível', data.level], ['Posição no ranking', data.ladder?.rank], ['Jogadores no ranking', data.ladder?.total]];
  return (
    <div className="opgg-content">
      {(updated || metadata.some(([, value]) => hasValue(value))) && (
        <div className="opgg-overview-meta">
          <Metrics values={metadata} />
          {updated && <p>Dados de {updated}</p>}
        </div>
      )}
      {ranked.length ? <div className="opgg-ranked">{ranked.map((item, index) => <RankCard key={item.queue ?? index} item={item} />)}</div>
        : <EmptySection>O OP.GG não retornou dados das filas ranqueadas.</EmptySection>}
      <SeasonHistory seasons={data.seasons ?? []} />
      <LadderHistory history={data.lpHistory ?? []} />
    </div>
  );
}

const championExtra = [
  ['Abates', 'kills'], ['Mortes', 'deaths'], ['Assistências', 'assists'], ['Farm', 'cs'],
  ['Farm na rota', 'laneCs'], ['Farm na selva', 'jungleCs'], ['Ouro', 'gold'],
  ['Dano a campeões', 'damage'], ['Dano recebido', 'damageTaken'], ['Cura', 'healing'], ['Pontuação de visão', 'vision'],
  ['Sentinelas posicionadas', 'wards'], ['Sentinelas compradas', 'boughtWards'], ['OP Score médio', 'opScore'],
  ['MVP', 'mvp'], ['ACE', 'ace'], ['Double kills', 'doubleKills'], ['Triple kills', 'tripleKills'],
  ['Quadra kills', 'quadraKills'], ['Penta kills', 'pentaKills'],
];

const championAdvanced = [
  ['Distribuição de dano', 'damageShare'], ['Participação no dano', 'damageParticipation'], ['Participação nos abates', 'killParticipation'],
  ['Vantagem na rota', 'laneLead'], ['Pontuação na rota', 'laneScore'], ['Partidas com pontuação de rota', 'laneScoreCount'], ['Posição no OP Score', 'opScoreRank'],
  ['Sentinelas destruídas', 'wardsDestroyed'], ['Partidas com double kill', 'doubleKillGames'], ['Partidas com triple kill', 'tripleKillGames'],
  ['Partidas com quadra kill', 'quadraKillGames'], ['Partidas com penta kill', 'pentaKillGames'],
  ['Pontuação de controle', 'crowdControl'], ['Tempo de controle de grupo', 'crowdControlTime'], ['Abates após controle', 'takedownsAfterControl'],
  ['Dano físico a campeões', 'physicalDamage'], ['Dano mágico a campeões', 'magicDamage'], ['Dano verdadeiro a campeões', 'trueDamage'],
  ['Dano mitigado', 'mitigatedDamage'], ['Cura a aliados', 'healingAllies'], ['Escudos a aliados', 'shieldingAllies'],
  ['Dano a estruturas', 'damageToBuildings'], ['Dano a objetivos', 'damageToObjectives'], ['Dano a torres', 'damageToTurrets'],
  ['Torres', 'towers'], ['Inibidores', 'inhibitors'], ['Placas de torre', 'turretPlates'], ['Abates solo', 'soloKills'],
  ['Farm na selva inimiga', 'enemyJungleCs'], ['Primeiros aronguejos', 'firstScuttleCrabs'], ['Roubos de objetivo', 'objectiveSteals'],
  ['Monstros épicos perto do caçador inimigo', 'epicMonsterKills'], ['Roubos de monstro épico sem Golpear', 'epicMonsterStealsWithoutSmite'],
];

function Champion({ champion }) {
  const stats = championExtra.map(([label, key]) => [label, champion[key]]);
  stats.push(['Tempo jogado', totalTime(champion.timePlayedSeconds)]);
  const advanced = championAdvanced.map(([label, key]) => [label, champion.metrics?.[key]]).filter(([, value]) => hasValue(value));
  const expandable = advanced.length || stats.some(([, value]) => hasValue(value));
  const overview = (
    <>
      <span className="opgg-identity"><GameImage source={champion.image} /><strong className="opgg-row-name">{champion.name || `Campeão ${champion.id}`}</strong></span>
      <Metrics values={[['Partidas', champion.games], ...winLossMetrics(champion), winRateMetric(champion), ['KDA', champion.kda]]} />
    </>
  );

  if (!expandable) return <li className="opgg-champion opgg-champion--static">{overview}</li>;
  return (
    <li className="opgg-champion">
      <details className="opgg-fold">
        <summary>{overview}<ChevronDown size={16} className="opgg-caret" aria-hidden="true" /></summary>
        <div className="opgg-champion-detail">
          <Metrics values={stats} />
          {!!advanced.length && <><h4>Métricas adicionais</h4><Metrics values={advanced} /></>}
        </div>
      </details>
    </li>
  );
}

function Champions({ data }) {
  const champions = data.champions ?? [];
  if (!champions.length) return <EmptySection>Nenhuma estatística de campeão disponível nesta temporada.</EmptySection>;
  const heading = data.year ? `Campeões em ${data.year}` : 'Campeões na temporada';
  return (
    <section className="opgg-content opgg-section">
      <h3><Shield size={17} aria-hidden="true" /> {heading}{data.queue && <span>{queueName(data.queue)}</span>}</h3>
      {data.summary && (
        <Metrics className="opgg-metrics--summary" values={[['Partidas', data.summary.games], ...winLossMetrics(data.summary), winRateMetric(data.summary)]} />
      )}
      <ul className="opgg-list" aria-label="Estatísticas por campeão">{champions.map((champion) => <Champion key={champion.id ?? champion.name} champion={champion} />)}</ul>
    </section>
  );
}

const combat = [
  ['KDA', 'kda'], ['Nível do campeão', 'championLevel'], ['Farm', 'cs'], ['Farm na rota', 'laneCs'], ['Farm na selva', 'jungleCs'],
  ['Farm na selva inimiga', 'enemyJungleCs'], ['Farm na própria selva', 'teamJungleCs'],
  ['Ouro', 'gold'], ['Dano a campeões', 'damage'], ['Dano recebido', 'damageTaken'], ['Cura', 'healing'],
  ['Sentinelas', 'wards'], ['Sentinelas compradas', 'boughtWards'], ['Maior crítico', 'largestCrit'],
  ['Maior sequência de abates', 'largestKillingSpree'], ['Maior multiabate', 'largestMultiKill'],
  ['OP Score', 'opScore'], ['Posição no OP Score', 'opScoreRank'],
];

const objectives = [
  ['Abates', 'kills'], ['Ouro', 'gold'], ['Torres', 'towers'], ['Dragões', 'dragons'], ['Barões', 'barons'],
  ['Arautos', 'heralds'], ['Inibidores', 'inhibitors'], ['Atakhan', 'atakhan'], ['Vastilarvas', 'voidGrubs'],
];

function combatValues(player) {
  return [...combat.map(([label, key]) => [label, player[key]]),
    ['Tempo de controle de grupo', hasValue(player.crowdControlTime) ? `${number(player.crowdControlTime)} s` : undefined]];
}

function itemName(item, fallback) {
  if (typeof item === 'string') return item;
  const id = item?.id ?? item;
  return item?.name || (Number.isInteger(id) && id > 0 ? `${fallback} ${id}` : undefined);
}

function ItemList({ label, items, fallback = 'Item' }) {
  const available = (items ?? []).map((item) => ({ name: itemName(item, fallback), image: item?.image })).filter((item) => item.name);
  if (!available.length) return null;
  return (
    <div className="opgg-items">
      <span>{label}</span>
      <ul>{available.map(({ image, name }, index) => <li key={index}><GameImage source={image} /><span>{name}</span></li>)}</ul>
    </div>
  );
}

function ScoreTimeline({ timeline }) {
  if (!timeline?.length) return null;
  return (
    <details className="opgg-fold opgg-timeline">
      <summary><span><BarChart3 size={16} aria-hidden="true" /> OP Score ao longo da partida</span><ChevronDown size={15} className="opgg-caret" aria-hidden="true" /></summary>
      <div className="opgg-table-scroll">
        <table className="opgg-table">
          <thead><tr><th scope="col">Tempo</th><th scope="col">OP Score</th></tr></thead>
          <tbody>{timeline.map((entry, index) => <tr key={`${entry.second}-${index}`}><th scope="row">{matchTime(entry.second)}</th><td>{number(entry.score)}</td></tr>)}</tbody>
        </table>
      </div>
    </details>
  );
}

function PlayerLoadout({ player }) {
  const runeData = player.runes;
  const runes = [...new Set([runeData?.primary, runeData?.primaryPage, runeData?.secondaryPage])];
  return (
    <>
      <ItemList label="Itens" items={player.items} />
      <ItemList label="Item de função" items={[player.roleBoundItemAsset ?? player.roleBoundItem]} />
      <ItemList label="Feitiços" items={player.spellAssets ?? player.spells} fallback="Feitiço" />
      <ItemList label="Runas" items={player.runeAssets ?? runes} fallback="Runa" />
    </>
  );
}

function PlayerLine({ player }) {
  const values = combatValues(player);
  const name = player.riotId || player.champion || `Campeão ${player.championId ?? '—'}`;
  return (
    <li className={player.isTarget ? 'opgg-player-score opgg-player-score--focus' : 'opgg-player-score'}>
      <details className="opgg-fold">
        <summary>
          <span className="opgg-identity"><GameImage source={player.championImage} /><span className="opgg-played"><strong className="opgg-row-name">{name}</strong>{player.champion && player.champion !== name && <small>{player.champion}</small>}</span></span>
          <strong className="opgg-scoreline">{scoreLine(player)}</strong>
          <ChevronDown size={14} className="opgg-caret" aria-hidden="true" />
        </summary>
        <div className="opgg-player-extra">
          <Metrics values={values} />
          <PlayerLoadout player={player} />
          {!values.some(([, value]) => hasValue(value)) && !player.items?.length && !player.spells?.length && !player.runes && <EmptySection>Detalhes individuais indisponíveis.</EmptySection>}
        </div>
      </details>
    </li>
  );
}

function Scoreboard({ team }) {
  const key = String(team.key ?? '').toUpperCase();
  const name = ['BLUE', '100', 'BLUE_TEAM'].includes(key) ? 'Time azul' : ['RED', '200', 'RED_TEAM'].includes(key) ? 'Time vermelho' : 'Time';
  return (
    <article className="opgg-team">
      <header><h5>{name}</h5>{typeof team.win === 'boolean' && (
        <span className={`opgg-result-badge ${team.win ? 'opgg-win' : 'opgg-loss'}`}>{team.win ? 'Vitória' : 'Derrota'}</span>
      )}</header>
      <Metrics values={[...objectives.map(([label, field]) => [label, team[field]]), ['Primeiro abate', team.firstBlood === true ? 'Sim' : team.firstBlood === false ? 'Não' : undefined]]} />
      <ItemList label="Banimentos" items={team.bans} fallback="Campeão" />
      {!!team.players?.length && <ul className="opgg-list">{team.players.map((player, index) => <PlayerLine key={player.riotId || player.championId || index} player={player} />)}</ul>}
    </article>
  );
}

function MatchDetails({ endpoint, headers }) {
  const { data, error, retry } = useProfile(endpoint, headers);
  if (!data) return <SectionState error={error} retry={retry} message="Consultando o placar…" />;
  const match = data.match;
  if (!match?.teams?.length) return <EmptySection>O placar detalhado está indisponível para esta partida.</EmptySection>;

  return (
    <div className="opgg-match-detail">
      <h4 className="opgg-match-detail__heading">Placar da partida</h4>
      {match.focusError && <p className="opgg-subdued">A identificação do jogador está indisponível neste placar.</p>}
      <div className="opgg-team-grid">{match.teams.map((team, index) => <Scoreboard key={team.key ?? index} team={team} />)}</div>
    </div>
  );
}

function MatchRow({ match, result, endpoint, headers }) {
  const [requested, setRequested] = useState(false);
  const player = match.player ?? {};
  const date = dateLabel(match.createdAt, dateTimes);
  const position = positions[String(player.position ?? '').toUpperCase()];
  const detailQuery = new URLSearchParams({ view: 'match', gameId: match.id ?? '', createdAt: match.createdAt ?? '' });
  const summary = (
    <>
      <span className="opgg-identity opgg-game-champion">
        <span className="opgg-game-portrait"><GameImage source={player.championImage} /></span>
        <span className="opgg-played">
          <strong>{player.champion ?? (player.championId ? `Campeão ${player.championId}` : 'Campeão indisponível')}</strong>
          {position && <small className="opgg-position"><LaneIcon lane={position} /> {lanes[position]}</small>}
        </span>
      </span>
      <span className="opgg-game-context">
        <span>{queueName(match.queue)}</span>
        {date && <time dateTime={new Date(match.createdAt).toISOString()}>{date}</time>}
      </span>
      <span className="opgg-game-numbers">
        <span className="opgg-game-kda">
          <span className="opgg-game-kda__label" aria-hidden="true">KDA</span>
          <span className="opgg-sr-only">Abates, mortes e assistências </span>
          <strong className="opgg-scoreline">{scoreLine(player)}</strong>
        </span>
        <span className="opgg-game-duration">
          <span className="opgg-sr-only">Duração </span>
          <Clock3 size={13} aria-hidden="true" /> {matchTime(match.durationSeconds)}
        </span>
      </span>
      <span className="opgg-game-result"><strong className={`opgg-result-badge ${result.className}`}>{result.label}</strong></span>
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
        <div className="opgg-game-extra">
          <Metrics values={[[ 'Elo médio', match.averageRank ], ['Mapa', match.map && (maps[match.map] ?? readableCode(match.map))], ...combatValues(player)]} />
          <PlayerLoadout player={player} />
          <ScoreTimeline timeline={player.opScoreTimeline} />
          {requested && <MatchDetails endpoint={`${endpoint}?${detailQuery}`} headers={headers} />}
        </div>
      </details>
    </li>
  );
}

function Matches({ data, endpoint, headers }) {
  const matches = (data.matches ?? []).map((match) => ({ match, result: gameResult(match.player?.result) }));
  if (!matches.length) return <EmptySection>Nenhuma partida recente disponível no OP.GG.</EmptySection>;
  const wins = matches.filter(({ result }) => result.className === 'opgg-win').length;
  const losses = matches.filter(({ result }) => result.className === 'opgg-loss').length;
  const decided = wins + losses;
  const winRate = decided ? Math.round(wins / decided * 100) : undefined;

  return (
    <section className="opgg-section opgg-matches">
      <header className="opgg-match-heading">
        <div>
          <h3><Swords size={19} aria-hidden="true" /> Partidas recentes</h3>
          <p>{number(matches.length)} {matches.length === 1 ? 'partida no histórico' : 'partidas no histórico'}</p>
        </div>
        {decided > 0 && <Metrics className="opgg-match-record" values={[...winLossMetrics({ wins, losses }), winRateMetric({ winRate, games: decided })]} />}
      </header>
      <div className="opgg-match-table">
        <div className="opgg-match-columns" aria-hidden="true">
          <span>Campeão</span><span>Fila e data</span><span>KDA</span><span>Duração</span><span>Resultado</span>
        </div>
        <ul className="opgg-match-list" aria-label="Partidas recentes">
          {matches.map(({ match, result }, index) => (
            <MatchRow key={match.id ?? index} match={match} result={result} endpoint={endpoint} headers={headers} />
          ))}
        </ul>
      </div>
    </section>
  );
}

function ProfilePanel({ view, endpoint, headers }) {
  const { data, error, retry } = useProfile(`${endpoint}?view=${view}`, headers);
  if (!data) return <SectionState error={error} retry={retry} message="Consultando o OP.GG…" />;
  if (view === 'champions') return <Champions data={data} />;
  if (view === 'matches') return <Matches data={data} endpoint={endpoint} headers={headers} />;
  return <Overview data={data} />;
}

export function OpggProfile({ roomId, player, headers }) {
  const [active, setActive] = useState('overview');
  const [visited, setVisited] = useState(() => new Set(['overview']));
  const tabId = useId();
  const buttons = useRef([]);
  const endpoint = `/api/rooms/${encodeURIComponent(roomId)}/players/${encodeURIComponent(player.id)}/opgg`;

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
          {visited.has(id) && <ProfilePanel key={`${endpoint}/${id}`} view={id} endpoint={endpoint} headers={headers} />}
        </div>
      ))}
    </div>
  );
}
