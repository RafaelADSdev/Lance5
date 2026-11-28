import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownWideNarrow, BarChart3, Check, ChevronDown, Clock3, Shield, Swords, Target, Users } from 'lucide-react';
import './opgg-champions.css';

const matchupLimit = 5;
const relationLimit = 8;
const format = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const has = Number.isFinite;
const number = (value) => has(value) ? format.format(value) : '—';
const percent = (value) => has(value) ? number(value) + '%' : '—';
const outcomeClass = (value) => value > 0 ? 'opgg-win' : value < 0 ? 'opgg-loss' : undefined;
const rateClass = (rate) => has(rate) ? outcomeClass(rate - 50) : undefined;
const textKey = (value) => String(value ?? '').trim().toLocaleLowerCase('pt-BR');
const currentChampion = (player) => ({ id: player?.championId, name: player?.champion, image: player?.championImage });
const championName = (champion) => champion.name || (champion.id ? 'Campeão ' + champion.id : 'Campeão indisponível');
const laneKey = (value) => ({
  top: 'top', jungle: 'jungle', mid: 'mid', middle: 'mid', adc: 'adc', bot: 'adc', bottom: 'adc', support: 'support', utility: 'support',
})[textKey(value)];
const queueNames = {
  ALL: 'Todas as filas', RANKED: 'Ranqueadas', SOLORANKED: 'Solo/Duo', RANKED_SOLO_5X5: 'Solo/Duo',
  FLEXRANKED: 'Flex', RANKED_FLEX_SR: 'Flex', ARAM: 'ARAM', NORMAL: 'Normal',
};

const baseFields = [
  ['Abates', 'kills'], ['Mortes', 'deaths'], ['Assistências', 'assists'], ['Farm', 'cs'],
  ['Farm na rota', 'laneCs'], ['Farm na selva', 'jungleCs'], ['Ouro', 'gold'],
  ['Dano a campeões', 'damage'], ['Dano recebido', 'damageTaken'], ['Cura', 'healing'], ['Pontuação de visão', 'vision'],
  ['Sentinelas posicionadas', 'wards'], ['Sentinelas compradas', 'boughtWards'],
  ['MVP', 'mvp'], ['ACE', 'ace'], ['Double kills', 'doubleKills'], ['Triple kills', 'tripleKills'],
  ['Quadra kills', 'quadraKills'], ['Penta kills', 'pentaKills'],
];

const advancedFields = [
  ['Distribuição de dano', 'damageShare'], ['Participação no dano', 'damageParticipation'], ['Participação nos abates', 'killParticipation'],
  ['Vantagem na rota', 'laneLead'], ['Pontuação na rota', 'laneScore'], ['Partidas com pontuação de rota', 'laneScoreCount'],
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

const columns = [
  { key: 'games', label: 'Partidas' },
  { key: 'winRate', label: 'Taxa de vitória', short: 'Vitórias %' },
  { key: 'kda', label: 'KDA' },
  { key: 'kp', label: 'Participação nos abates', short: 'Part. abates' },
  { key: 'damagePerMinute', label: 'Dano a campeões por minuto', short: 'Dano/min' },
  { key: 'farmPerMinute', label: 'Farm por minuto', short: 'Farm/min' },
];

const views = [
  ['performance', 'Desempenho'],
  ['allies', 'Companheiros'],
  ['opponents', 'Adversários'],
];

function sameChampion(champion, player) {
  if (!player) return false;
  if (champion.id && player.championId) return champion.id === player.championId;
  return Boolean(champion.name && textKey(champion.name) === textKey(player.champion));
}

function gameResult(value) {
  const result = textKey(value);
  if (['win', 'victory', 'true'].includes(result)) return 'win';
  if (['lose', 'loss', 'defeat', 'false'].includes(result)) return 'loss';
  if (['remake', 'draw'].includes(result)) return 'remake';
  return undefined;
}

function lastMatches(matches) {
  return [...matches].sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
}

function matchSample(matches, limit) {
  const seen = new Set();
  const result = [];
  for (const match of matches) {
    if (!match.id || !match.createdAt || seen.has(match.id)) continue;
    const outcome = gameResult(match.player?.result);
    if (outcome !== 'win' && outcome !== 'loss') continue;
    seen.add(match.id);
    result.push(match);
    if (result.length === limit) break;
  }
  return result;
}

function perMinute(value, seconds) {
  return has(value) && seconds > 0 ? value * 60 / seconds : undefined;
}

function seasonRow(champion) {
  const participation = champion.metrics?.killParticipation;
  // OP.GG adds each game's fractional contribution into this season total.
  const kp = champion.games > 0 && has(participation) && participation >= 0 && participation <= champion.games
    ? participation / champion.games * 100 : undefined;
  return {
    ...champion,
    kp,
    damagePerMinute: perMinute(champion.damage, champion.timePlayedSeconds),
    farmPerMinute: perMinute(champion.cs, champion.timePlayedSeconds),
  };
}

function compareBy(key) {
  return (a, b) => (has(b[key]) ? b[key] : -Infinity) - (has(a[key]) ? a[key] : -Infinity)
    || (b.games ?? 0) - (a.games ?? 0)
    || championName(a).localeCompare(championName(b), 'pt-BR');
}

function ChampionSort({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const control = useRef(null);
  const trigger = useRef(null);
  const menu = useRef(null);
  const options = useRef([]);
  const selected = columns.findIndex(({ key }) => key === value);

  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      const anchor = trigger.current.getBoundingClientRect();
      const dialog = control.current.closest('dialog')?.getBoundingClientRect();
      const above = anchor.top - Math.max(dialog?.top ?? 0, 0);
      const below = Math.min(dialog?.bottom ?? window.innerHeight, window.innerHeight) - anchor.bottom;
      const opensAbove = below < menu.current.scrollHeight + 8 && above > below;
      menu.current.dataset.placement = opensAbove ? 'above' : 'below';
      menu.current.style.setProperty('--sort-menu-height', Math.max(88, (opensAbove ? above : below) - 8) + 'px');
    };
    position();
    window.addEventListener('resize', position);
    return () => window.removeEventListener('resize', position);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    options.current[selected]?.focus();
    const closeOutside = (event) => {
      if (!control.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open, selected]);

  function close() {
    trigger.current?.focus();
    setOpen(false);
  }

  function navigate(event) {
    if (event.key === 'Tab') {
      close();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }

    const length = columns.length;
    const current = options.current.indexOf(event.target);
    const next = {
      ArrowDown: (current + 1) % length,
      ArrowUp: (current + length - 1) % length,
      Home: 0,
      End: length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    options.current[next]?.focus();
  }

  return (
    <div className="opgg-champions-sort" ref={control} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <button className="opgg-champions-sort__trigger" ref={trigger} type="button" aria-haspopup="menu"
        aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
          }
        }}>
        <ArrowDownWideNarrow size={16} aria-hidden="true" />
        <span><small>Ordenar por</small><strong>{columns[selected].label}</strong></span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className="opgg-champions-sort__menu" id={menuId} ref={menu} role="menu" aria-label="Ordenar campeões" onKeyDown={navigate}>
          {columns.map(({ key, label }, index) => (
            <button key={key} ref={(node) => { options.current[index] = node; }} type="button" role="menuitemradio"
              aria-checked={key === value} tabIndex={-1} onClick={() => {
                onChange(key);
                close();
              }}>
              {label}{key === value && <Check size={15} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function DisplayStats({ values, className = '' }) {
  const shown = values.filter(([, value]) => has(value) || typeof value === 'string');
  if (!shown.length) return null;
  return (
    <dl className={'opgg-metrics ' + className}>
      {shown.map(([label, value, tone]) => <div key={label}><dt>{label}</dt><dd className={tone}>{has(value) ? number(value) : value}</dd></div>)}
    </dl>
  );
}

function ChampionImage({ champion, className = '' }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={'opgg-champion-art ' + className} aria-hidden="true">
      {champion.image && !failed
        ? <img src={champion.image} loading="lazy" alt="" width="42" height="42" onError={() => setFailed(true)} referrerPolicy="no-referrer" />
        : <Shield size={16} />}
    </span>
  );
}

function Highlight({ icon: Icon, caption, champion, value, tone, sample = champion?.games, sampleLabel }) {
  if (!champion) return null;
  return (
    <article className="opgg-champions-highlight">
      <span><Icon size={14} aria-hidden="true" /> {caption}</span>
      <div className="opgg-champions-highlight__data">
        <ChampionImage champion={champion} />
        <strong>{championName(champion)}</strong>
        <strong className={tone}>{value}</strong>
      </div>
      {sampleLabel ? <small>{sampleLabel}</small> : has(sample) && <small>{number(sample)} {sample === 1 ? 'partida' : 'partidas'}</small>}
    </article>
  );
}

function FormTicks({ matches }) {
  const recent = matches.slice(0, 5).map((match, index) => ({ result: gameResult(match.player?.result), key: match.id || index }));
  if (!recent.length) return <span className="opgg-champion-form-empty">—</span>;
  const labels = {
    win: ['V', 'Vitória'], loss: ['D', 'Derrota'], remake: ['–', 'Partida anulada'], unknown: ['–', 'Resultado indisponível'],
  };
  return (
    <span className="opgg-champion-form" role="img" aria-label={'Resultados recentes: ' + recent.map(({ result }) => labels[result ?? 'unknown'][1]).join(', ')}>
      {recent.map(({ result, key }) => {
        const [symbol, label] = labels[result ?? 'unknown'];
        return <span key={key} title={label} aria-hidden="true" className={result ? 'opgg-' + result : undefined}>{symbol}</span>;
      })}
    </span>
  );
}

async function readDetails(matches, endpoint, headers, cache, signal, publish) {
  const requests = matches.map((recent) => ({ recent, url: endpoint + '?' + new URLSearchParams({ view: 'match', gameId: recent.id, createdAt: recent.createdAt }) }));
  const readCache = () => requests.flatMap(({ recent, url }) => cache.has(url) ? [{ recent, match: cache.get(url) }] : []);
  let failed = 0;
  const progress = () => {
    const details = readCache();
    publish({ details, failed, checked: details.length + failed });
  };
  progress();
  for (const { url } of requests) {
    if (signal.aborted) return;
    if (cache.has(url)) continue;
    try {
      const response = await fetch(url, { signal, headers });
      if (!response.ok) throw new Error('A partida está indisponível.');
      const { match } = await response.json();
      if (!match?.teams?.length) throw new Error('O placar está indisponível.');
      if (signal.aborted) return;
      cache.set(url, match);
    } catch {
      if (signal.aborted) return;
      failed += 1;
    }
    progress();
  }
}

function useSample(matches, endpoint, headers, cache) {
  const [attempt, setAttempt] = useState(0);
  const [sample, setSample] = useState(null);
  useEffect(() => {
    if (!endpoint || !matches.length) return;
    const controller = new AbortController();
    void readDetails(matches, endpoint, headers, cache, controller.signal, (result) => {
      if (!controller.signal.aborted) setSample({ matches, attempt, ...result });
    });
    return () => controller.abort();
  }, [matches, endpoint, headers, cache, attempt]);
  return {
    data: sample?.matches === matches && sample.attempt === attempt ? sample : null,
    retry: () => setAttempt((current) => current + 1),
  };
}

function ownTeam(teams, target) {
  const targetId = textKey(target?.riotId);
  const matching = teams.filter((side) => side.players?.some((player) => player.isTarget || (targetId && textKey(player.riotId) === targetId)));
  if (matching.length === 1) return matching[0];
  if (matching.length || !target?.team) return undefined;
  const announced = teams.filter((side) => textKey(side.key) === textKey(target.team));
  return announced.length === 1 ? announced[0] : undefined;
}

function matchupPairs(details) {
  return details.flatMap(({ match, recent }) => {
    const teams = match.teams ?? [];
    const profile = match.player ?? recent.player;
    const side = ownTeam(teams, profile);
    const targetId = textKey(profile?.riotId);
    const target = side?.players?.find((player) => player.isTarget || (targetId && textKey(player.riotId) === targetId)) ?? match.player;
    const lane = laneKey(target?.position) ?? laneKey(recent.player?.position);
    if (!side || !lane || teams.length !== 2 || !target) return [];
    const other = teams.find((team) => team !== side)?.players?.filter((player) => laneKey(player.position) === lane) ?? [];
    if (other.length !== 1 || !other[0].champion) return [];
    const opponent = other[0];
    const checkpoint = match.timeline?.laneAt15;
    const checkpointBelongsTo = (point, player) => {
      if (!point) return false;
      if (point.riotId && player.riotId) return textKey(point.riotId) === textKey(player.riotId);
      return Boolean(point.champion && textKey(point.champion) === textKey(player.champion));
    };
    const at15 = checkpoint && checkpointBelongsTo(checkpoint.player, target) && checkpointBelongsTo(checkpoint.opponent, opponent) ? checkpoint : undefined;
    return [{ target, opponent, at15, won: gameResult(recent.player.result) === 'win' }];
  });
}

function comparisonGroups(pairs) {
  const groups = new Map();
  for (const pair of pairs) {
    const opponent = currentChampion(pair.opponent);
    const key = opponent.id || textKey(opponent.name);
    const group = groups.get(key) ?? { ...opponent, pairs: [], wins: 0 };
    group.pairs.push(pair);
    if (pair.won) group.wins += 1;
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.pairs.length - a.pairs.length || championName(a).localeCompare(championName(b), 'pt-BR'));
}

function averageDifference(pairs, metric, useCheckpoint = false) {
  const values = pairs.flatMap(({ target, opponent, at15 }) => {
    const ownValue = (useCheckpoint ? at15?.player : target)?.[metric];
    const otherValue = (useCheckpoint ? at15?.opponent : opponent)?.[metric];
    return has(ownValue) && has(otherValue) ? [ownValue - otherValue] : [];
  });
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : undefined;
}

function differenceLabel(value) {
  return has(value) ? (value > 0 ? '+' : '') + number(value) : '—';
}

function SampleState({ matches, endpoint, data, retry, empty, showCompleted = false }) {
  if (!matches.length || !endpoint) return <p className="opgg-champion-note">{empty}</p>;
  const count = data?.details.length ?? 0;
  const summary = number(count) + ' de ' + number(matches.length) + (matches.length === 1 ? ' placar consultado.' : ' placares consultados.');
  if (!data || data.checked < matches.length) {
    return <p className="opgg-champion-note" role="status">Consultando os placares recentes… {summary}</p>;
  }
  if (data.failed > 0) return (
    <div className="opgg-champion-note" role="status">
      {count === 0 ? 'Os placares desta amostra estão indisponíveis.' : summary}
      <button type="button" onClick={retry}>Tentar novamente</button>
    </div>
  );
  return showCompleted ? <p className="opgg-champion-note" role="status">{summary}</p> : null;
}

function Matchups({ matches, endpoint, headers, cache }) {
  const sample = useMemo(() => matchSample(matches, matchupLimit), [matches]);
  const { data, retry } = useSample(sample, endpoint, headers, cache);
  const pairs = matchupPairs(data?.details ?? []);
  const groups = comparisonGroups(pairs);
  return (
    <div className="opgg-champion-sample">
      <p>Amostra de até {matchupLimit} partidas recentes na mesma rota. Diferenças aos 15 min dependem da linha do tempo.</p>
      <SampleState matches={sample} endpoint={endpoint} data={data} retry={retry} empty="Não há partidas recentes com resultado para comparar." />
      {data?.checked === sample.length && data.failed < sample.length && <p className="opgg-champion-note">{number(pairs.length)} de {number(sample.length)} {sample.length === 1 ? 'partida com adversário identificado' : 'partidas com adversário identificado'}.</p>}
      {!!groups.length && (
        <ul className="opgg-champion-comparisons" aria-label="Adversários da mesma rota">
          {groups.map((group) => {
            const losses = group.pairs.length - group.wins;
            const farm = averageDifference(group.pairs, 'cs');
            const gold = averageDifference(group.pairs, 'gold');
            const damage = averageDifference(group.pairs, 'damage');
            const farmAt15 = averageDifference(group.pairs, 'cs', true);
            const goldAt15 = averageDifference(group.pairs, 'gold', true);
            const recordedAt15 = group.pairs.filter(({ at15 }) => at15).length;
            return (
              <li key={group.id || group.name}>
                <div className="opgg-champions-person"><ChampionImage champion={group} /><span><strong>{championName(group)}</strong>
                  {recordedAt15 > 0 && <small>{number(recordedAt15)} {recordedAt15 === 1 ? 'partida com dados aos 15 min' : 'partidas com dados aos 15 min'}</small>}
                </span></div>
                <DisplayStats values={[
                  ['Partidas', group.pairs.length], ['Vitórias', group.wins, outcomeClass(group.wins)], ['Derrotas', losses, outcomeClass(-losses)],
                  ['Dif. farm aos 15 min', has(farmAt15) && differenceLabel(farmAt15), outcomeClass(farmAt15)],
                  ['Dif. ouro aos 15 min', has(goldAt15) && differenceLabel(goldAt15), outcomeClass(goldAt15)],
                  ['Dif. média de farm no fim', differenceLabel(farm), outcomeClass(farm)], ['Dif. média de ouro no fim', differenceLabel(gold), outcomeClass(gold)],
                  ['Dif. média de dano no fim', differenceLabel(damage), outcomeClass(damage)],
                ]} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function ChampionCard({ champion, matches, group, endpoint, headers, cache }) {
  const [compare, setCompare] = useState(false);
  const base = baseFields.map(([label, key]) => [label, champion[key]]);
  const played = champion.timePlayedSeconds;
  if (has(played)) base.push(['Tempo jogado', number(Math.floor(played / 60)) + ' min']);
  const advanced = advancedFields.flatMap(([label, key]) => {
    if (key === 'killParticipation') return has(champion.kp) ? [[label, percent(champion.kp)]] : [];
    const value = champion.metrics?.[key];
    return has(value) ? [[label, value]] : [];
  });
  return (
    <li className="opgg-champions-row">
      <details className="opgg-fold" name={group} onToggle={(event) => { if (event.target === event.currentTarget && !event.currentTarget.open) setCompare(false); }}>
        <summary className="opgg-champions-grid">
          <span className="opgg-champions-person">
            <ChampionImage champion={champion} />
            <span><strong>{championName(champion)}</strong><small>
              {has(champion.wins) && <span className={outcomeClass(champion.wins)}>{number(champion.wins)} V</span>}
              {has(champion.losses) && <span className={outcomeClass(-champion.losses)}>{number(champion.losses)} D</span>}
            </small></span>
          </span>
          {columns.map(({ key, label, short }) => {
            const value = champion[key];
            const isRate = key === 'winRate' || key === 'kp';
            return (
              <span key={key} className="opgg-champions-cell">
                <small>{short || label}</small><strong className={key === 'winRate' && champion.games > 0 ? rateClass(value) : undefined}>{isRate ? percent(value) : number(value)}</strong>
              </span>
            );
          })}
          <span className="opgg-champions-last"><small>Últimas 5</small><FormTicks matches={matches} /></span>
          <ChevronDown className="opgg-caret" size={16} aria-hidden="true" />
        </summary>
        <div className="opgg-champions-expanded">
          <DisplayStats values={base} />
          {!!advanced.length && <div><h4>Métricas adicionais</h4><DisplayStats values={advanced} /></div>}
          <details className="opgg-champion-matchups" open={compare} onToggle={(event) => setCompare(event.currentTarget.open)}>
            <summary><span><Swords size={16} aria-hidden="true" /> Confrontos na rota</span><ChevronDown size={15} className="opgg-caret" aria-hidden="true" /></summary>
            {compare && <Matchups matches={matches} endpoint={endpoint} headers={headers} cache={cache} />}
          </details>
        </div>
      </details>
    </li>
  );
}

function relatedPlayers(details, mode) {
  const players = new Map();
  for (const { match, recent } of details) {
    const team = ownTeam(match.teams, match.player ?? recent.player);
    if (!team || match.teams.length !== 2) continue;
    const side = mode === 'allies' ? team : match.teams.find((item) => item !== team);
    const focusId = textKey(match.player?.riotId ?? recent.player?.riotId);
    const seen = new Set();
    for (const player of side.players ?? []) {
      const name = player.riotId;
      const key = textKey(name);
      if (!key || seen.has(key) || player.isTarget || key === focusId) continue;
      seen.add(key);
      const current = players.get(key) ?? { name, games: 0, wins: 0 };
      current.games += 1;
      if (gameResult(recent.player.result) === 'win') current.wins += 1;
      players.set(key, current);
    }
  }
  return [...players.values()].sort((a, b) => b.games - a.games || a.name.localeCompare(b.name, 'pt-BR'));
}

function Relations({ matches, mode, endpoint, headers, cache }) {
  const sample = useMemo(() => matchSample(matches, relationLimit), [matches]);
  const { data, retry } = useSample(sample, endpoint, headers, cache);
  const players = relatedPlayers(data?.details ?? [], mode);
  return (
    <section className="opgg-champions-relations" aria-label={mode === 'allies' ? 'Companheiros recentes' : 'Adversários recentes'}>
      <p>Até {relationLimit} partidas recentes com resultado. As vitórias e derrotas são do jogador deste perfil.</p>
      <SampleState matches={sample} endpoint={endpoint} data={data} retry={retry} empty="Não há partidas recentes com resultado nesta amostra." showCompleted />
      {data?.checked === sample.length && data.details.length > 0 && !players.length && <p className="opgg-champion-note">Não foi possível identificar os participantes desta amostra.</p>}
      {!!players.length && (
        <ul className="opgg-champion-relations-list">
          {players.map(({ name, games, wins }) => (
            <li key={name}>
              <strong>{name}</strong>
              <DisplayStats values={[
                ['Partidas', games], ['Vitórias', wins, outcomeClass(wins)], ['Derrotas', games - wins, outcomeClass(wins - games)],
                ['Taxa de vitória', percent(wins / games * 100), rateClass(wins / games * 100)],
              ]} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function OpggChampions({ data, matches = [], endpoint, headers }) {
  const [view, setView] = useState('performance');
  const [sort, setSort] = useState('games');
  const group = useId();
  const cache = useRef(new Map()).current;
  const ranked = useMemo(() => (data.champions ?? []).map(seasonRow), [data.champions]);
  const recent = useMemo(() => lastMatches(matches), [matches]);
  const sorted = useMemo(() => [...ranked].sort(compareBy(sort)), [ranked, sort]);
  const sampleByChampion = useMemo(() => new Map(ranked.map((champion) => [
    champion.id || champion.name,
    recent.filter((match) => sameChampion(champion, match.player)),
  ])), [recent, ranked]);
  const mostPlayed = [...ranked].sort(compareBy('games')).find(({ games }) => games > 0);
  const bestRate = [...ranked].sort(compareBy('winRate')).find(({ winRate, games }) => has(winRate) && games > 0);
  const latest = recent.find(({ player }) => (player?.champion || player?.championId) && ['win', 'loss'].includes(gameResult(player.result)));
  const recentChampion = latest ? currentChampion(latest.player) : undefined;
  const form = recentChampion ? recent.filter((match) => sameChampion(recentChampion, match.player)).slice(0, 5) : [];
  const formWins = form.filter((match) => gameResult(match.player?.result) === 'win').length;
  const formLosses = form.filter((match) => gameResult(match.player?.result) === 'loss').length;
  const summary = data.summary;
  const queue = queueNames[String(data.queue ?? '').toUpperCase()];
  return (
    <section className="opgg-champions-board">
      <div className="opgg-champions-top">
        <div>
          <h3><Shield size={19} aria-hidden="true" /> {data.year ? 'Campeões em ' + data.year : 'Campeões na temporada'}</h3>
          {queue && <p>{queue}</p>}
        </div>
        {summary && <DisplayStats className="opgg-champions-record" values={[
          ['Partidas', summary.games], ['Vitórias', summary.wins, outcomeClass(summary.wins)],
          ['Derrotas', summary.losses, outcomeClass(-summary.losses)],
          ['Taxa de vitória', has(summary.winRate) && percent(summary.winRate), summary.games > 0 ? rateClass(summary.winRate) : undefined],
        ]} />}
      </div>
      {!!(mostPlayed || bestRate || recentChampion) && (
        <div className="opgg-champions-highlights">
          <Highlight icon={Clock3} caption="Mais jogado" champion={mostPlayed} value={number(mostPlayed?.games)} sampleLabel="Partidas na temporada" />
          <Highlight icon={Target} caption="Melhor taxa de vitória" champion={bestRate} value={percent(bestRate?.winRate)} tone={rateClass(bestRate?.winRate)} />
          <Highlight icon={Swords} caption="Forma recente" champion={recentChampion} value={number(formWins) + ' V / ' + number(formLosses) + ' D'}
            tone={outcomeClass(formWins - formLosses)} sample={formWins + formLosses} />
        </div>
      )}
      <div className="opgg-champions-controls">
        <div className="opgg-champions-views" role="group" aria-label="Análise de campeões">
          {views.map(([id, label]) => <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>{id === 'performance' ? <BarChart3 size={15} aria-hidden="true" /> : id === 'allies' ? <Users size={15} aria-hidden="true" /> : <Swords size={15} aria-hidden="true" />}{label}</button>)}
        </div>
        {view === 'performance' && !!sorted.length && <ChampionSort value={sort} onChange={setSort} />}
      </div>
      {view === 'performance' ? (
        sorted.length ? <div className="opgg-champions-table">
          <div className="opgg-champions-grid opgg-champions-columns" aria-hidden="true"><span>Campeão</span>{columns.map(({ key, label, short }) => (
            <span key={key} data-sorted={sort === key || undefined}>{short || label}{sort === key && <ArrowDownWideNarrow size={12} />}</span>
          ))}<span>Últimas 5</span></div>
          <ul className="opgg-champions-list" aria-label="Estatísticas por campeão">
            {sorted.map((champion) => <ChampionCard key={champion.id || champion.name} champion={champion} matches={sampleByChampion.get(champion.id || champion.name)}
              group={group} endpoint={endpoint} headers={headers} cache={cache} />)}
          </ul>
        </div> : <p className="opgg-empty">Nenhuma estatística de campeão disponível nesta temporada.</p>
      ) : <Relations key={view} matches={recent} mode={view} endpoint={endpoint} headers={headers} cache={cache} />}
    </section>
  );
}
