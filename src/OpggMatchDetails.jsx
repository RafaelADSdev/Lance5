import { useId, useRef, useState } from 'react';
import { BarChart3, ChevronDown, Clock3, Gem, List, Package, Shield, Sparkles } from 'lucide-react';
import { LaneIcon, lanes } from './lanes.jsx';
import './opgg-match-details.css';

const views = [
  { id: 'score', label: 'Placar', icon: List },
  { id: 'analysis', label: 'Análise', icon: BarChart3 },
  { id: 'runes', label: 'Runas e itens', icon: Shield },
];

const positions = {
  TOP: 'top', JUNGLE: 'jungle', MID: 'mid', MIDDLE: 'mid',
  ADC: 'adc', BOTTOM: 'adc', BOT: 'adc', SUPPORT: 'support', UTILITY: 'support',
};
const objectives = [
  ['Abates', 'kills'], ['Ouro', 'gold'], ['Torres', 'towers'], ['Dragões', 'dragons'],
  ['Barões', 'barons'], ['Arautos', 'heralds'], ['Inibidores', 'inhibitors'],
  ['Atakhan', 'atakhan'], ['Vastilarvas', 'voidGrubs'],
];
const resourceFields = [['Farm', 'cs'], ['Ouro', 'gold'], ['Experiência', 'xp'], ['Nível', 'level']];
const pingLabels = [
  ['Avançar', 'allInPings'], ['Pedir ajuda', 'assistMePings'], ['Isca', 'baitPings'],
  ['Sinal básico', 'basicPings'], ['Comando', 'commandPings'], ['Perigo', 'dangerPings'],
  ['Inimigo desaparecido', 'enemyMissingPings'], ['Visão inimiga', 'enemyVisionPings'],
  ['Recuar', 'getBackPings'], ['Aguardar', 'holdPings'], ['Pedir visão', 'needVisionPings'],
  ['A caminho', 'onMyWayPings'], ['Pressionar', 'pushPings'], ['Visão removida', 'visionClearedPings'],
];
const eventLabels = { buy: 'Comprou', sell: 'Vendeu', undo: 'Desfez alteração', destroy: 'Item consumido ou removido' };
const shardImages = 'https://ddragon.leagueoflegends.com/cdn/img/perk-images/StatMods/';
const shardAssets = {
  5001: ['Escalamento de Vida', 'HealthPlus'],
  5002: ['Armadura', 'Armor'],
  5003: ['Resistência Mágica', 'MagicRes'],
  5005: ['Velocidade de Ataque', 'AttackSpeed'],
  5007: ['Aceleração de Habilidade', 'CDRScaling'],
  5008: ['Força Adaptativa', 'AdaptiveForce'],
  5010: ['Velocidade de Movimento', 'MovementSpeed'],
  5011: ['Vida', 'HealthScaling'],
  5012: ['Escalamento de Resistência', 'AdaptiveForceScaling'],
  5013: ['Tenacidade e Resistência a Lentidão', 'Tenacity'],
};
const shardSlots = ['Ofensivo', 'Flexível', 'Defensivo'];
const formatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
const list = (value) => Array.isArray(value) ? value.filter((entry) => entry != null) : [];
const finite = Number.isFinite;
const format = (value) => finite(value) ? formatter.format(value) : '—';
const perMinute = (value, duration) => finite(value) && finite(duration) && duration > 0 ? value / (duration / 60) : undefined;

function clock(ms) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function side(key) {
  const value = String(key ?? '').toUpperCase();
  if (['BLUE', '100', 'BLUE_TEAM'].includes(value)) return { name: 'Time azul', color: 'blue' };
  if (['RED', '200', 'RED_TEAM'].includes(value)) return { name: 'Time vermelho', color: 'red' };
  return { name: 'Time', color: undefined };
}

function killParticipation(player, team) {
  if (![player.kills, player.assists, team?.kills].every(finite) || team.kills <= 0) return undefined;
  const participated = player.kills + player.assists;
  return participated <= team.kills ? `${format(100 * participated / team.kills)}%` : undefined;
}

function asset(value, fallback) {
  if (typeof value === 'string' && value.trim()) return { name: value };
  const id = value?.id ?? value;
  const name = value?.name || (Number.isSafeInteger(id) && id > 0 ? `${fallback} ${id}` : undefined);
  return name ? { name, image: value?.image } : undefined;
}

function Artwork({ image, className = '', alt = '' }) {
  const [failed, setFailed] = useState(false);
  return !image || failed ? null : (
    <img src={image} className={className} loading="lazy" alt={alt} referrerPolicy="no-referrer" onError={() => setFailed(true)} />
  );
}

function Empty({ children }) {
  return <p className="opgg-md-empty">{children}</p>;
}

function Metrics({ values }) {
  const available = values.filter(([, value]) => finite(value) || typeof value === 'string');
  if (!available.length) return null;
  return <dl className="opgg-md-metrics">{available.map(([label, value]) => (
    <div key={label}><dt>{label}</dt><dd>{finite(value) ? format(value) : value}</dd></div>
  ))}</dl>;
}

function Assets({ label, values, fallback = label }) {
  const items = list(values).map((value) => asset(value, fallback)).filter(Boolean);
  if (!items.length) return null;
  return (
    <div className="opgg-md-assets">
      <h6>{label}</h6>
      <ul>{items.map(({ name, image }, index) => (
        <li key={`${name}-${index}`}><Artwork key={image} image={image} /><span>{name}</span></li>
      ))}</ul>
    </div>
  );
}

function loadout(player) {
  const spells = list(player.spellAssets).length ? player.spellAssets : player.spells;
  const roleItem = player.roleBoundItemAsset ?? player.roleBoundItem;
  return { items: list(player.items), roleItem, spells: list(spells) };
}

function spellMetrics(player) {
  const casts = player.spellCasts ?? {};
  return [...['Q', 'W', 'E', 'R'].map((slot) => [slot, casts[slot]]),
    ...list(player.summonerSpellCasts).map((casts, index) => [`Feitiço ${index + 1}`, casts])];
}

function Loadout({ player, showRunes = false }) {
  const { items, roleItem, spells } = loadout(player);
  const runes = showRunes ? list(player.runeAssets) : [];
  return (
    <div className="opgg-md-loadout">
      <Assets label="Inventário final" values={items} fallback="Item" />
      <Assets label="Item de função" values={[roleItem]} fallback="Item" />
      <Assets label="Feitiços" values={spells} fallback="Feitiço" />
      <Assets label="Runas registradas" values={runes} fallback="Runa" />
      {!items.length && !asset(roleItem, 'Item') && !spells.length && !runes.length && <Empty>O equipamento deste jogador está indisponível.</Empty>}
    </div>
  );
}

function Cell({ label, value, note, className = '' }) {
  return (
    <span className={`opgg-md-cell ${className}`}>
      <span className="opgg-md-cell__label">{label}</span>
      <strong>{value ?? '—'}</strong>
      {note && <small>{note}</small>}
    </span>
  );
}

function Participant({ player, team, duration, focused }) {
  const lane = positions[String(player.position ?? '').toUpperCase()];
  const champion = player.champion ?? (player.championId ? `Campeão ${player.championId}` : 'Jogador');
  const participation = killParticipation(player, team);
  const farmRate = perMinute(player.cs, duration);
  const damageRate = perMinute(player.damage, duration);
  const wards = player.vision?.wardsPlaced ?? player.wards;
  const vision = player.vision?.visionScore ?? player.visionScore;
  const items = list(player.items).map((value) => asset(value, 'Item')).filter((item) => item?.image);
  const individual = [
    ['KDA', player.kda], ['Nível do campeão', player.championLevel], ['Ouro', player.gold],
    ['Farm na rota', player.laneCs], ['Farm na selva', player.jungleCs], ['Farm na selva inimiga', player.enemyJungleCs],
    ['Farm na própria selva', player.teamJungleCs], ['Dano a campeões', player.damage], ['Dano recebido', player.damageTaken], ['Cura', player.healing],
    ['Maior crítico', player.largestCrit], ['Maior sequência de abates', player.largestKillingSpree], ['Maior multiabate', player.largestMultiKill],
    ['Tempo de controle de grupo', finite(player.crowdControlTime) ? `${format(player.crowdControlTime)} s` : undefined],
    ['Sentinelas colocadas', wards], ['Sentinelas destruídas', player.vision?.wardsKilled],
    ['Sentinelas de controle compradas', player.vision?.controlWardsBought ?? player.boughtWards],
    ['Sentinelas de controle colocadas', player.vision?.controlWardsPlaced],
  ];
  const kda = [player.kills, player.deaths, player.assists];
  return (
    <li className="opgg-md-participant" data-focus={focused || undefined}>
      <details>
        <summary>
          <span className="opgg-md-identity">
            <span className="opgg-md-portrait"><Artwork key={player.championImage} image={player.championImage} /></span>
            <span className="opgg-md-player-name">
              <strong>{player.riotId || champion}</strong>
              <small>{lane && <><LaneIcon lane={lane} />{lanes[lane]}{player.riotId && player.champion && ' · '}</>}{player.riotId && player.champion}</small>
            </span>
          </span>
          <Cell className="opgg-md-cell--kda" label="KDA" value={kda.some(finite) ? kda.map(format).join(' / ') : undefined}
            note={participation && `${participation} dos abates`} />
          <Cell label="Farm" value={finite(player.cs) ? format(player.cs) : undefined} note={finite(farmRate) ? `${format(farmRate)}/min` : undefined} />
          <Cell label="Dano" value={finite(player.damage) ? compact.format(player.damage) : undefined} note={finite(damageRate) ? `${format(damageRate)}/min` : undefined} />
          <Cell label="Visão" value={finite(vision) ? format(vision) : finite(wards) ? `${format(wards)} sent.` : undefined} />
          <span className="opgg-md-equipment">
            {items.map(({ name, image }, index) => <span key={`${image}-${index}`} title={name}><Artwork image={image} alt={name} /></span>)}
          </span>
          <ChevronDown size={15} className="opgg-md-caret" aria-hidden="true" />
        </summary>
        <div className="opgg-md-player-extra">
          <Metrics values={individual} />
          <Loadout player={player} showRunes />
        </div>
      </details>
    </li>
  );
}

function Scoreboard({ teams, duration, focus }) {
  return (
    <div className="opgg-md-panels">
      {teams.map((team, index) => {
        const { name, color } = side(team.key);
        const participants = list(team.players);
        return (
          <article key={`${team.key}-${index}`} className="opgg-md-team" data-side={color}>
            <header className="opgg-md-team__header">
              <h5>{name}</h5>
              {typeof team.win === 'boolean' && (
                <span className={`opgg-md-result ${team.win ? 'opgg-md-win' : 'opgg-md-loss'}`}>{team.win ? 'Vitória' : 'Derrota'}</span>
              )}
            </header>
            <Metrics values={[...objectives.map(([label, key]) => [label, team[key]]),
              ['Primeiro abate', typeof team.firstBlood === 'boolean' ? team.firstBlood ? 'Sim' : 'Não' : undefined]]} />
            {participants.length ? (
              <div>
                <div className="opgg-md-columns" aria-hidden="true"><span>Jogador</span><span>KDA</span><span>Farm</span><span>Dano</span><span>Visão</span><span>Itens</span></div>
                <ul className="opgg-md-score" aria-label={`Jogadores · ${name}`}>
                  {participants.map((player, position) => <Participant key={`${player.riotId ?? player.championId}-${position}`}
                    player={player} team={team} duration={duration} focused={player === focus || player.isTarget === true} />)}
                </ul>
              </div>
            ) : <Empty>O OP.GG não retornou os jogadores deste time.</Empty>}
            <Assets label="Banimentos" values={team.bans} fallback="Campeão" />
          </article>
        );
      })}
    </div>
  );
}

function Resources({ lane }) {
  if (!lane?.player && !lane?.opponent) {
    return <Empty>Dados de farm, ouro e experiência aos 15 minutos indisponíveis.</Empty>;
  }
  const { player, opponent } = lane;
  const rows = resourceFields.filter(([, key]) => finite(player?.[key]) || finite(opponent?.[key]));
  if (!rows.length) return <Empty>Não há métricas disponíveis aos 15 minutos.</Empty>;

  return (
    <table className="opgg-md-resource-table">
      {finite(lane.timeMs) && Math.abs(lane.timeMs - 900_000) >= 1000 && <caption>Amostra em {clock(lane.timeMs)}</caption>}
      <thead><tr><th scope="col">Recurso</th><th scope="col">{player?.champion ?? 'Jogador'}</th>
        {opponent && <><th scope="col">{opponent.champion ?? 'Adversário'}</th><th scope="col">Dif.</th></>}
      </tr></thead>
      <tbody>{rows.map(([label, key]) => {
        const delta = finite(player?.[key]) && finite(opponent?.[key]) ? player[key] - opponent[key] : undefined;
        return <tr key={key}><th scope="row">{label}</th><td>{format(player?.[key])}</td>{opponent && <>
          <td>{format(opponent[key])}</td>
          <td className={delta > 0 ? 'opgg-md-win' : delta < 0 ? 'opgg-md-loss' : undefined}>{delta > 0 ? '+' : ''}{format(delta)}</td>
        </>}</tr>;
      })}</tbody>
    </table>
  );
}

function ItemOrder({ events: recordedEvents, items }) {
  const [visible, setVisible] = useState(10);
  const assets = new Map(list(items).map((item) => [item.id, item]));
  const itemAt = (id, item) => asset(item ?? assets.get(id) ?? id, 'Item');
  const events = list(recordedEvents).flatMap((event) => {
    const label = eventLabels[event.type];
    if (typeof label !== 'string' || !finite(event.timeMs) || event.timeMs < 0) return [];
    if (event.type === 'undo') {
      if (!finite(event.beforeId) || !finite(event.afterId)) return [];
      const before = itemAt(event.beforeId, event.beforeItem);
      const after = itemAt(event.afterId, event.afterItem);
      return [{ ...event, label, name: `${before?.name ?? 'Slot vazio'} → ${after?.name ?? 'Slot vazio'}`, image: after?.image ?? before?.image }];
    }
    const item = itemAt(event.itemId, event.item);
    return item ? [{ ...event, label, ...item }] : [];
  }).sort((left, right) => left.timeMs - right.timeMs);

  if (!events.length) return <Empty>A ordem dos itens não está disponível para este jogador.</Empty>;
  return (
    <>
      <ol className="opgg-md-item-order" aria-label="Sequência de itens">
        {events.slice(0, visible).map(({ timeMs, label, name, image, type }, index) => (
          <li key={`${timeMs}-${index}`} data-type={type}>
            <time dateTime={`PT${timeMs / 1000}S`}><Clock3 size={13} aria-hidden="true" /> {clock(timeMs)}</time>
            <span className="opgg-md-item-icon">
              <Package size={16} aria-hidden="true" /><Artwork key={image} image={image} />
            </span>
            <span className="opgg-md-item-description"><small>{label}</small><strong>{name}</strong></span>
          </li>
        ))}
      </ol>
      {events.length > visible && (
        <button type="button" className="opgg-md-more" onClick={() => setVisible((count) => count + 12)}>Mostrar mais itens</button>
      )}
    </>
  );
}

function SkillOrder({ events }) {
  const skills = list(events).filter(({ timeMs, slot }) => finite(timeMs) && timeMs >= 0 && ['Q', 'W', 'E', 'R'].includes(slot))
    .sort((left, right) => left.timeMs - right.timeMs);
  if (!skills.length) return <Empty>A ordem de evolução das habilidades está indisponível.</Empty>;
  return (
    <ol className="opgg-md-skill-order" aria-label="Sequência de habilidades">
      {skills.map(({ timeMs, slot }, index) => <li key={`${timeMs}-${index}`}>
        <strong>{slot}</strong><time dateTime={`PT${timeMs / 1000}S`}>{clock(timeMs)}</time>
      </li>)}
    </ol>
  );
}

function Analysis({ match, focus, team }) {
  const duration = match.durationSeconds;
  const farmRate = perMinute(focus?.cs, duration);
  const damageRate = perMinute(focus?.damage, duration);
  const vision = focus?.vision;
  const pingValues = pingLabels.map(([label, key]) => [label, focus?.pings?.[key]]);
  const spellUses = focus ? spellMetrics(focus) : [];
  const resources = [
    ['Participação em abates', focus && killParticipation(focus, team)], ['Farm', focus?.cs], ['Farm / min', farmRate],
    ['Ouro', focus?.gold], ['Dano a campeões', focus?.damage], ['Dano / min', damageRate],
    ['Pontuação de visão', vision?.visionScore ?? focus?.visionScore], ['Sentinelas colocadas', vision?.wardsPlaced ?? focus?.wards],
    ['Sentinelas destruídas', vision?.wardsKilled], ['Sentinelas de controle compradas', vision?.controlWardsBought ?? focus?.boughtWards],
    ['Sentinelas de controle colocadas', vision?.controlWardsPlaced],
  ];
  return (
    <div className="opgg-md-panels opgg-md-analysis">
      {resources.some(([, value]) => finite(value) || typeof value === 'string') && <section className="opgg-md-section opgg-md-section--full">
        <h5>Desempenho individual</h5>
        <Metrics values={resources} />
      </section>}
      <section className="opgg-md-section"><h5>Comparação aos 15 min</h5><Resources lane={match.timeline?.laneAt15} /></section>
      <section className="opgg-md-section">
        <h5>Evolução das habilidades</h5>
        <SkillOrder events={match.timeline?.skillEvents} />
      </section>
      {spellUses.some(([, value]) => finite(value)) && (
        <section className="opgg-md-section"><h5>Usos de habilidades e feitiços</h5><Metrics values={spellUses} /></section>
      )}
      {pingValues.some(([, value]) => finite(value)) && <section className="opgg-md-section"><h5>Pings registrados</h5><Metrics values={pingValues} /></section>}
    </div>
  );
}

function RuneIcon({ value, keystone = false, shard = false }) {
  const Icon = shard ? Gem : Sparkles;
  return (
    <span className="opgg-md-rune-icon" data-keystone={keystone || undefined}>
      <Icon size={16} aria-hidden="true" />
      <Artwork key={value?.image} image={value?.image} />
    </span>
  );
}

function RuneTree({ label, styleId, tree, choices, primary = false }) {
  if (!tree && !choices.length) return null;
  return (
    <section className="opgg-md-rune-tree" data-path={styleId}>
      <header className="opgg-md-rune-tree__header">
        <RuneIcon value={tree} />
        <div>
          <h6>{label}</h6>
          <strong>{tree?.name ?? 'Árvore não identificada'}</strong>
        </div>
      </header>
      {choices.length ? (
        <ul className="opgg-md-rune-choices">
          {choices.map((choice, index) => {
            const keystone = primary && index === 0;
            return (
              <li key={choice.name + '-' + index} data-keystone={keystone || undefined}>
                <RuneIcon value={choice} keystone={keystone} />
                <span>{keystone && <small>Runa essencial</small>}<strong>{choice.name}</strong></span>
              </li>
            );
          })}
        </ul>
      ) : <p className="opgg-md-rune-tree__note">Seleções indisponíveis para esta árvore.</p>}
    </section>
  );
}

function RunePage({ player, itemEvents }) {
  if (!player) return <Empty>Não foi possível identificar o jogador para mostrar as runas.</Empty>;
  const perks = player.perks;
  const summary = player.runes;
  const known = new Map([...list(player.runeAssets), ...list(perks?.assets), ...list(player.perkAssets)].map((value) => [value.id, value]));
  const resolve = (id, fallback = 'Runa') => asset(known.get(id) ?? id, fallback);
  const primaryId = perks?.primary?.styleId ?? summary?.primaryPage;
  const secondaryId = perks?.secondary?.styleId ?? summary?.secondaryPage;
  const primary = list(perks?.primary?.idList ?? [summary?.primary]).map((id) => resolve(id)).filter(Boolean);
  const secondary = list(perks?.secondary?.idList).map((id) => resolve(id)).filter(Boolean);
  const primaryTree = resolve(primaryId, 'Árvore');
  const secondaryTree = resolve(secondaryId, 'Árvore');
  const shards = list(perks?.shards).flatMap((id, index) => {
    const staticAsset = shardAssets[id];
    const value = known.has(id) || !staticAsset
      ? resolve(id, 'Fragmento')
      : { name: staticAsset[0], image: shardImages + 'StatMods' + staticAsset[1] + 'Icon.png' };
    return value ? [{ ...value, slot: shardSlots[index] }] : [];
  });
  const groupsAvailable = primaryTree || secondaryTree || primary.length || secondary.length || shards.length;
  const fullRunePage = Boolean(primaryTree && secondaryTree && primary.length === 4 && secondary.length === 2 && shards.length === 3);
  return (
    <div className="opgg-md-panels">
      <section className="opgg-md-section">
        <h5>Runas do jogador</h5>
        {groupsAvailable ? (
          <>
            {!fullRunePage && <p className="opgg-md-rune-note">A partida disponibilizou apenas parte da página de runas.</p>}
            <div className="opgg-md-rune-grid">
              <RuneTree label="Árvore principal" styleId={primaryId} tree={primaryTree} choices={primary} primary />
              <RuneTree label="Árvore secundária" styleId={secondaryId} tree={secondaryTree} choices={secondary} />
            </div>
            {!!shards.length && (
              <section className="opgg-md-shards">
                <h6>Fragmentos</h6>
                <ul className="opgg-md-rune-choices">
                  {shards.map((shard, index) => (
                    <li key={index}>
                      <RuneIcon value={shard} shard />
                      <span><small>{shard.slot}</small><strong>{shard.name}</strong></span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        ) : known.size ? <Assets label="Runas registradas" values={[...known.values()]} fallback="Runa" /> : <Empty>As runas desta partida estão indisponíveis.</Empty>}
      </section>
      <section className="opgg-md-section">
        <h5>Ordem dos itens</h5>
        <ItemOrder events={itemEvents} items={player.items} />
      </section>
      <section className="opgg-md-section"><h5>Equipamento final</h5><Loadout player={player} /></section>
    </div>
  );
}

function Runes({ teams, focus, individual, timeline }) {
  const [selection, setSelection] = useState('');
  const pickerId = useId();
  const groups = teams.map((team, index) => ({
    id: index,
    name: side(team.key).name,
    members: list(team.players).map((player, slot) => ({ id: `${index}:${slot}`, player })),
  })).filter((team) => team.members.length);
  const options = groups.flatMap((team) => team.members);
  const selected = options.find((entry) => entry.id === selection) ?? options.find((entry) => entry.player === focus);
  const player = !selected || selected.player === focus ? individual : selected.player;
  const isFocus = !selected || selected.player === focus;
  const itemEvents = player?.itemEvents ?? (isFocus ? timeline?.itemEvents : undefined);

  return (
    <div className="opgg-md-panels">
      {!!options.length && (
        <div className="opgg-md-rune-picker">
          <label htmlFor={pickerId}>Selecionar jogador</label>
          <select id={pickerId} value={selected?.id ?? ''} onChange={(event) => setSelection(event.target.value)}>
            {!selected && <option value="" disabled>Escolha um jogador</option>}
            {groups.map(({ id, name, members }) => (
              <optgroup key={id} label={name}>
                {members.map(({ id: memberId, player: member }) => (
                  <option key={memberId} value={memberId}>{member.riotId || member.champion || 'Jogador'}
                    {member.riotId && member.champion ? ` · ${member.champion}` : ''}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      )}
      <RunePage key={selected?.id ?? 'focus'} player={player} itemEvents={itemEvents} />
    </div>
  );
}

export function OpggMatchDetails({ data, player }) {
  const match = data?.match;
  const teams = list(match?.teams);
  const participants = teams.flatMap((team) => list(team.players));
  const focus = participants.find((person) => person.isTarget) ?? participants.find((person) => person.riotId &&
    person.riotId.toLowerCase() === (match?.player?.riotId ?? player?.riotId)?.toLowerCase());
  const individual = focus || match?.player || player ? { ...player, ...match?.player, ...focus } : undefined;
  const team = teams.find((item) => list(item.players).includes(focus));
  const [active, setActive] = useState('score');
  const id = useId();
  const buttons = useRef([]);

  function arrowKey(event, index) {
    const next = { ArrowLeft: (index + views.length - 1) % views.length, ArrowRight: (index + 1) % views.length, Home: 0, End: views.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActive(views[next].id);
    buttons.current[next]?.focus();
  }

  if (!teams.length) return <Empty>O placar detalhado está indisponível para esta partida.</Empty>;

  return (
    <section className="opgg-match-dashboard" aria-labelledby={`${id}-heading`}>
      <h4 id={`${id}-heading`}>Detalhes da partida</h4>
      <div className="opgg-md-tabs" role="tablist" aria-label="Detalhes da partida">
        {views.map(({ id: view, label, icon: Icon }, index) => (
          <button key={view} ref={(node) => { buttons.current[index] = node; }} type="button" role="tab"
            id={`${id}-${view}-tab`} aria-selected={active === view} aria-controls={`${id}-${view}-panel`}
            tabIndex={active === view ? 0 : -1} onClick={() => setActive(view)} onKeyDown={(event) => arrowKey(event, index)}>
            <Icon size={15} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>
      {views.map(({ id: view }) => <div className="opgg-md-panel" key={view} role="tabpanel" id={`${id}-${view}-panel`}
        aria-labelledby={`${id}-${view}-tab`} tabIndex={0} hidden={active !== view}>
        {active === view && (view === 'score' ? <Scoreboard teams={teams} duration={match.durationSeconds} focus={focus} />
          : view === 'analysis' ? <Analysis match={match} focus={individual} team={team} />
            : <Runes teams={teams} focus={focus} individual={individual} timeline={match.timeline} />)}
      </div>)}
    </section>
  );
}
