import { HttpError } from './errors.mjs';

const DATA_DRAGON = 'https://ddragon.leagueoflegends.com';
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const TIERS = {
  IRON: 'Ferro',
  BRONZE: 'Bronze',
  SILVER: 'Prata',
  GOLD: 'Ouro',
  PLATINUM: 'Platina',
  EMERALD: 'Esmeralda',
  DIAMOND: 'Diamante',
  MASTER: 'Mestre',
  GRANDMASTER: 'Grão-Mestre',
  CHALLENGER: 'Desafiante',
};
const DIVISIONLESS = new Set(['MASTER', 'GRANDMASTER', 'CHALLENGER']);
const DIVISIONS = ['I', 'II', 'III', 'IV'];
const CATALOG_TTL = 60 * 60 * 1000;
const RECENT_LIMIT = 20;

const SUMMONER = 'data.summoner';
const SEASON = SUMMONER + '.ranked_most_champions';
const LEGACY_SEASON = SUMMONER + '.most_champions';
const HISTORY = 'data.game_history[]';
const DETAIL = 'data.game_detail';
const RANK_FIELDS = '{tier,division,lp}';
const SEASON_RANK_FIELDS = '{tier,division,lp,win,lose,created_at,elo}';
const MATCH_FIELDS = '{created_at,game_length_second,game_map,game_type,id}';
const PLAYER_FIELDS = '{champion_id,champion_name,items[],items_names[],position,role_bound_item,spells[],team_key}';
const PLAYER_STATS_FIELDS = '{assist,champion_level,death,gold_earned,kill,largest_critical_strike,largest_killing_spree,largest_multi_kill,minion_kill,neutral_minion_kill,neutral_minion_kill_enemy_jungle,neutral_minion_kill_team_jungle,op_score,op_score_rank,result,time_ccing_others,total_damage_dealt_to_champions,total_damage_taken,total_heal,vision_wards_bought_in_game,ward_place}';

const OVERVIEW = [
  SUMMONER + '.{game_name,tagline,level,updated_at,profile_image_url}',
  SUMMONER + '.ladder_rank.{rank,total}',
  SUMMONER + '.league_stats[].{game_type,win,lose,updated_at,is_fresh_blood,is_hot_streak,is_inactive,is_veteran}',
  SUMMONER + '.league_stats[].tier_info.' + RANK_FIELDS,
  SUMMONER + '.league_stats[].match_record.{win,lose,play}',
  SUMMONER + '.current_season_high_tiers.season_id',
  SUMMONER + '.current_season_high_tiers.rank_entries[].game_type',
  SUMMONER + '.current_season_high_tiers.rank_entries[].high_rank_info.' + SEASON_RANK_FIELDS,
  SUMMONER + '.previous_season_tiers[].season_id',
  SUMMONER + '.previous_season_tiers[].rank_entries[].game_type',
  SUMMONER + '.previous_season_tiers[].rank_entries[].rank_info.' + SEASON_RANK_FIELDS,
  SUMMONER + '.previous_season_tiers[].rank_entries[].high_rank_info.' + SEASON_RANK_FIELDS,
  SUMMONER + '.lp_histories[].{created_at,elo_point}',
  SUMMONER + '.lp_histories[].tier_info.' + RANK_FIELDS,
];

const CHAMPION_DETAILS = {
  damageShare: 'damage_distribution',
  damageParticipation: 'damage_participation',
  killParticipation: 'kill_participation',
  laneLead: 'lane_lead',
  laneScore: 'lane_score',
  laneScoreCount: 'lane_score_count',
  opScoreRank: 'op_score_rank',
  wardsDestroyed: 'ward_kill',
  doubleKillGames: 'double_kill_play',
  tripleKillGames: 'triple_kill_play',
  quadraKillGames: 'quadra_kill_play',
  pentaKillGames: 'penta_kill_play',
};
const CHAMPION_EXTENDED = {
  damageTaken: 'damage_taken',
  healing: 'heal',
  jungleCs: 'neutral_cs',
  crowdControl: 'cc_score',
  crowdControlTime: 'cc',
  takedownsAfterControl: 'cc_make_kill',
  physicalDamage: 'physical_damage_to_champion',
  magicDamage: 'magic_damage_to_champion',
  trueDamage: 'true_damage_to_champion',
  mitigatedDamage: 'damage_self_mitigated',
  healingAllies: 'heal_to_team',
  shieldingAllies: 'shield_to_team',
  damageToBuildings: 'damage_to_building',
  damageToObjectives: 'damage_to_objective',
  damageToTurrets: 'damage_to_turret',
  towers: 'turret_kill',
  inhibitors: 'inhibitor_kill',
  turretPlates: 'turret_plate',
  soloKills: 'solo_kill',
  enemyJungleCs: 'enemy_jungle_monster_kill',
  firstScuttleCrabs: 'initial_crab_kill',
  objectiveSteals: 'object_steal',
  epicMonsterKills: 'epic_monster_kill_near_enemy_jungler',
  epicMonsterStealsWithoutSmite: 'epic_monster_steal_no_smite',
};
const CHAMPIONS = [
  SUMMONER + '.{game_name,tagline}',
  SEASON + '.{game_type,lose,play,season_id,win}',
  SEASON + '.my_champion_stats[].{champion_name,game_second,id,lose,play,win}',
  SEASON + '.my_champion_stats[].basic.{' + [
    'ace', 'assist', 'cs', 'damage_to_champion', 'death', 'double_kill', 'gold', 'kill',
    'mvp', 'op_score', 'penta_kill', 'quadra_kill', 'triple_kill', 'vision_score', 'vision_ward', 'ward_placed',
    ...Object.values(CHAMPION_DETAILS),
  ].join(',') + '}',
  SEASON + '.my_champion_stats[].extend.{' + Object.values(CHAMPION_EXTENDED).join(',') + '}',
  LEGACY_SEASON + '.{game_type,lose,play,season_id,win,year}',
  LEGACY_SEASON + '.champion_stats[].{assist,champion_name,damage_dealt_to_champions,damage_taken,death,double_kill,game_length_second,gold_earned,id,kill,lose,minion_kill,neutral_minion_kill,op_score,penta_kill,play,quadra_kill,triple_kill,vision_wards_bought_in_game,win}',
];

const MATCHES = [
  HISTORY + '.' + MATCH_FIELDS,
  HISTORY + '.average_tier_info.{tier,division}',
  HISTORY + '.participants[].' + PLAYER_FIELDS,
  HISTORY + '.participants[].summoner.{game_name,tagline}',
  HISTORY + '.participants[].rune.{primary_page_id,primary_rune_id,secondary_page_id}',
  HISTORY + '.participants[].stats.' + PLAYER_STATS_FIELDS,
  HISTORY + '.participants[].stats.op_score_timeline[].{score,second}',
];

const MATCH = [
  DETAIL + '.' + MATCH_FIELDS,
  DETAIL + '.average_tier_info.{tier,division}',
  DETAIL + '.teams[].{banned_champions[],banned_champions_names[],key}',
  DETAIL + '.teams[].game_stat.{atakhan_kill,baron_kill,champion_first,champion_kill,dragon_kill,gold_earned,horde_kill,inhibitor_kill,is_win,rift_herald_kill,tower_kill}',
  DETAIL + '.teams[].participants[].' + PLAYER_FIELDS.replace('{', '{is_target,'),
  DETAIL + '.teams[].participants[].summoner.{game_name,tagline}',
  DETAIL + '.teams[].participants[].rune.{primary_page_id,primary_rune_id,secondary_page_id}',
  DETAIL + '.teams[].participants[].stats.' + PLAYER_STATS_FIELDS,
];

const number = (value) => Number.isFinite(value) ? value : undefined;
const count = (value) => Number.isSafeInteger(value) && value >= 0 ? value : undefined;
const text = (value) => typeof value === 'string' && value.trim() ? value : undefined;
const flag = (value) => typeof value === 'boolean' ? value : undefined;
const list = (value) => Array.isArray(value) ? value.filter((item) => item != null) : [];
const date = (value) => DATE_TIME.test(value) && Number.isFinite(Date.parse(value)) ? value : undefined;
const gameId = (value) => typeof value === 'string' && /^[A-Za-z0-9_=%-]{1,160}$/.test(value) ? value : undefined;
let catalogCache;
let catalogPending;

function rounded(value) {
  return Math.round(value * 100) / 100;
}

function sum(left, right) {
  return left === undefined && right === undefined ? undefined : (left ?? 0) + (right ?? 0);
}

function outcome(wins, losses, games) {
  const known = wins !== undefined && losses !== undefined;
  const played = games ?? (known ? wins + losses : undefined);
  return {
    wins,
    losses,
    games: played,
    winRate: known && played > 0 ? Math.round(wins / played * 100) : undefined,
  };
}

export function normalizeRank(raw) {
  const tier = text(raw?.tier)?.toUpperCase();
  const tierName = Object.hasOwn(TIERS, tier) ? TIERS[tier] : undefined;
  const division = count(raw?.division);
  const suffix = tierName && !DIVISIONLESS.has(tier) ? DIVISIONS[division - 1] : undefined;
  return {
    tier,
    division,
    rank: tierName ? [tierName, suffix].filter(Boolean).join(' ') : undefined,
    lp: count(raw?.lp),
  };
}

function seasonRank(raw) {
  if (!raw?.tier) return undefined;
  return {
    ...normalizeRank(raw),
    ...outcome(count(raw.win), count(raw.lose)),
    date: date(raw.created_at),
    elo: number(raw.elo),
  };
}

function normalizeOverview(summoner) {
  const high = summoner.current_season_high_tiers;
  const peaks = new Map(list(high?.rank_entries).map((entry) => [entry.game_type, seasonRank(entry.high_rank_info)]));
  const ranked = list(summoner.league_stats).flatMap((entry) => {
    const queue = text(entry.game_type);
    if (!queue) return [];
    const rank = normalizeRank(entry.tier_info);
    return [{
      ...rank,
      queue,
      rank: rank.rank ?? (!rank.tier ? 'Sem elo' : undefined),
      ...outcome(count(entry.win ?? entry.match_record?.win), count(entry.lose ?? entry.match_record?.lose)),
      peak: peaks.get(queue),
      updatedAt: date(entry.updated_at),
      isHotStreak: flag(entry.is_hot_streak),
      isInactive: flag(entry.is_inactive),
      isFreshBlood: flag(entry.is_fresh_blood),
      isVeteran: flag(entry.is_veteran),
    }];
  });
  const seasons = list(summoner.previous_season_tiers).map((season) => ({
    id: count(season.season_id),
    entries: list(season.rank_entries).map((entry) => ({
      queue: text(entry.game_type),
      end: seasonRank(entry.rank_info),
      peak: seasonRank(entry.high_rank_info),
    })).filter((entry) => entry.queue && (entry.end || entry.peak)),
  })).filter((season) => season.id !== undefined && season.entries.length);
  const lpHistory = list(summoner.lp_histories).map((entry) => ({
    date: date(entry.created_at),
    ...normalizeRank(entry.tier_info),
    elo: number(entry.elo_point),
  })).filter((entry) => entry.date);
  const ladder = summoner.ladder_rank
    ? { rank: count(summoner.ladder_rank.rank), total: count(summoner.ladder_rank.total) }
    : undefined;
  return { ranked, seasons, lpHistory, ladder, currentSeason: count(high?.season_id) };
}

async function assetJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(2200), redirect: 'error' });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('Data Dragon asset catalog unavailable');
  }
  return response.json();
}

function manifestAssets(data, version, category, key) {
  const result = new Map();
  for (const [id, resource] of Object.entries(data?.data ?? {})) {
    const file = resource?.image?.full;
    const numericId = count(Number(key === 'key' ? resource.key : id));
    if (numericId !== undefined && typeof file === 'string' && /^[A-Za-z0-9_]+\.png$/.test(file)) {
      result.set(numericId, {
        id: numericId,
        name: text(resource.name),
        image: DATA_DRAGON + '/cdn/' + version + '/img/' + category + '/' + file,
      });
    }
  }
  return result;
}

function runeManifestAssets(data) {
  const result = new Map();
  for (const tree of list(data)) {
    const runes = list(tree.slots).flatMap((slot) => list(slot.runes));
    for (const asset of [tree, ...runes]) {
      const id = count(asset.id);
      const icon = text(asset.icon);
      if (id === undefined || !icon || !/^perk-images\/[A-Za-z0-9_/-]+\.png$/.test(icon)) continue;
      result.set(id, { id, name: text(asset.name), image: DATA_DRAGON + '/cdn/img/' + icon });
    }
  }
  return result;
}

function getCatalog() {
  if (catalogCache?.expiresAt > Date.now()) return Promise.resolve(catalogCache.value);
  catalogPending ??= (async () => {
    const realm = await assetJson(DATA_DRAGON + '/realms/br.json');
    const championVersion = realm?.n?.champion;
    const itemVersion = realm?.n?.item;
    const spellVersion = realm?.n?.summoner ?? championVersion;
    const runeVersion = realm?.v ?? championVersion;
    if (![championVersion, itemVersion, spellVersion, runeVersion].every((value) => /^\d+\.\d+\.\d+$/.test(value))) {
      throw new Error('Data Dragon asset versions unavailable');
    }
    const [championData, itemData, spellData, runeData] = await Promise.allSettled([
      assetJson(DATA_DRAGON + '/cdn/' + championVersion + '/data/pt_BR/champion.json'),
      assetJson(DATA_DRAGON + '/cdn/' + itemVersion + '/data/pt_BR/item.json'),
      assetJson(DATA_DRAGON + '/cdn/' + spellVersion + '/data/pt_BR/summoner.json'),
      assetJson(DATA_DRAGON + '/cdn/' + runeVersion + '/data/pt_BR/runesReforged.json'),
    ]);
    return {
      champions: manifestAssets(championData.value, championVersion, 'champion', 'key'),
      items: manifestAssets(itemData.value, itemVersion, 'item', 'id'),
      spells: manifestAssets(spellData.value, spellVersion, 'spell', 'key'),
      runes: runeManifestAssets(runeData.value),
    };
  })().then((value) => {
    const valid = Object.values(value).every((collection) => collection.size > 0);
    catalogCache = { value, expiresAt: Date.now() + (valid ? CATALOG_TTL : 30_000) };
    return value;
  }).catch(() => {
    const value = catalogCache?.value ?? { champions: new Map(), items: new Map(), spells: new Map(), runes: new Map() };
    catalogCache = { value, expiresAt: Date.now() + 30_000 };
    return value;
  }).finally(() => {
    catalogPending = undefined;
  });
  return catalogPending;
}

export function cachedMatchAssets() {
  return catalogCache?.value;
}

function metricRecord(source, aliases) {
  return Object.fromEntries(Object.entries(aliases)
    .map(([key, alias]) => [key, number(source?.[alias])])
    .filter(([, value]) => value !== undefined));
}

function kda(kills, deaths, assists) {
  if (kills === undefined || deaths === undefined || assists === undefined) return undefined;
  return rounded((kills + assists) / Math.max(1, deaths));
}

function championEntry(entry, catalog) {
  const id = count(entry.id);
  const basic = entry.basic;
  const extend = entry.extend;
  const kills = count(basic?.kill ?? entry.kill);
  const deaths = count(basic?.death ?? entry.death);
  const assists = count(basic?.assist ?? entry.assist);
  const laneCs = count(basic?.cs ?? entry.minion_kill);
  const jungleCs = count(extend?.neutral_cs ?? entry.neutral_minion_kill);
  const results = outcome(count(entry.win), count(entry.lose), count(entry.play));
  const score = number(basic?.op_score ?? entry.op_score);
  return {
    id,
    name: text(entry.champion_name),
    image: catalog.champions.get(id)?.image,
    ...results,
    kills,
    deaths,
    assists,
    kda: kda(kills, deaths, assists),
    cs: sum(laneCs, jungleCs),
    laneCs,
    jungleCs,
    gold: count(basic?.gold ?? entry.gold_earned),
    damage: count(basic?.damage_to_champion ?? entry.damage_dealt_to_champions),
    damageTaken: count(extend?.damage_taken ?? entry.damage_taken),
    healing: count(extend?.heal),
    vision: count(basic?.vision_score),
    wards: count(basic?.ward_placed),
    boughtWards: count(basic?.vision_ward ?? entry.vision_wards_bought_in_game),
    opScore: score !== undefined && results.games > 0 ? rounded(score / results.games) : undefined,
    mvp: count(basic?.mvp),
    ace: count(basic?.ace),
    doubleKills: count(basic?.double_kill ?? entry.double_kill),
    tripleKills: count(basic?.triple_kill ?? entry.triple_kill),
    quadraKills: count(basic?.quadra_kill ?? entry.quadra_kill),
    pentaKills: count(basic?.penta_kill ?? entry.penta_kill),
    timePlayedSeconds: count(entry.game_second ?? entry.game_length_second),
    metrics: { ...metricRecord(basic, CHAMPION_DETAILS), ...metricRecord(extend, CHAMPION_EXTENDED) },
  };
}

function normalizeChampions(summoner, catalog) {
  const ranked = summoner.ranked_most_champions;
  const legacy = summoner.most_champions;
  const rankedRows = list(ranked?.my_champion_stats);
  const entries = rankedRows.length ? rankedRows : list(legacy?.champion_stats);
  const season = rankedRows.length ? ranked : (legacy ?? ranked);
  const seasonId = count(season?.season_id);
  const year = season === legacy || legacy?.season_id === seasonId ? count(legacy?.year) : undefined;
  return {
    seasonId,
    year,
    queue: text(season?.game_type),
    summary: outcome(count(season?.win), count(season?.lose), count(season?.play)),
    champions: entries.map((entry) => championEntry(entry, catalog)).filter((entry) => entry.id !== undefined),
  };
}

function indexedAssets(ids, names, catalog) {
  if (!Array.isArray(ids)) return [];
  return ids.flatMap((value, index) => {
    const id = count(value);
    const asset = catalog.get(id);
    return id ? [{ id, name: text(names?.[index]) ?? asset?.name, image: asset?.image }] : [];
  });
}

function participantIdentity(participant) {
  const name = text(participant?.summoner?.game_name)?.trim();
  const tag = text(participant?.summoner?.tagline)?.trim();
  return name && tag ? name + '#' + tag : undefined;
}

function normalizeParticipant(source, catalog, target) {
  const stats = source.stats;
  const championId = count(source.champion_id);
  const kills = count(stats?.kill);
  const deaths = count(stats?.death);
  const assists = count(stats?.assist);
  const laneCs = count(stats?.minion_kill);
  const jungleCs = count(stats?.neutral_minion_kill);
  const runes = source.rune ? {
    primaryPage: count(source.rune.primary_page_id),
    primary: count(source.rune.primary_rune_id),
    secondaryPage: count(source.rune.secondary_page_id),
  } : undefined;
  const runeIds = [...new Set([runes?.primary, runes?.primaryPage, runes?.secondaryPage])];
  const spells = list(source.spells).map(count).filter((value) => value !== undefined);
  const roleBoundItem = count(source.role_bound_item);
  return {
    riotId: participantIdentity(source),
    isTarget: target,
    championId,
    champion: text(source.champion_name),
    championImage: catalog.champions.get(championId)?.image,
    championLevel: count(stats?.champion_level),
    position: text(source.position),
    team: text(source.team_key),
    result: text(stats?.result),
    kills,
    deaths,
    assists,
    kda: kda(kills, deaths, assists),
    cs: sum(laneCs, jungleCs),
    laneCs,
    jungleCs,
    gold: count(stats?.gold_earned),
    damage: count(stats?.total_damage_dealt_to_champions),
    damageTaken: count(stats?.total_damage_taken),
    healing: count(stats?.total_heal),
    wards: count(stats?.ward_place),
    boughtWards: count(stats?.vision_wards_bought_in_game),
    crowdControlTime: count(stats?.time_ccing_others),
    largestCrit: count(stats?.largest_critical_strike),
    largestKillingSpree: count(stats?.largest_killing_spree),
    largestMultiKill: count(stats?.largest_multi_kill),
    opScore: number(stats?.op_score),
    opScoreRank: count(stats?.op_score_rank),
    opScoreTimeline: Array.isArray(stats?.op_score_timeline) ? list(stats.op_score_timeline)
      .map((entry) => ({ score: number(entry.score), second: count(entry.second) }))
      .filter((entry) => entry.score !== undefined && entry.second !== undefined) : undefined,
    items: indexedAssets(source.items, source.items_names, catalog.items),
    roleBoundItem,
    roleBoundItemAsset: catalog.items.get(roleBoundItem),
    spells,
    spellAssets: indexedAssets(spells, undefined, catalog.spells),
    runes,
    runeAssets: indexedAssets(runeIds, undefined, catalog.runes),
  };
}

function matchMetadata(entry) {
  return {
    id: gameId(entry.id),
    createdAt: date(entry.created_at),
    queue: text(entry.game_type),
    durationSeconds: count(entry.game_length_second),
    map: text(entry.game_map),
    averageRank: normalizeRank(entry.average_tier_info).rank,
  };
}

function normalizeMatches(data, catalog, riotId) {
  const expectedId = riotId.toLowerCase();
  const matches = list(data.game_history).flatMap((entry) => {
    const metadata = matchMetadata(entry);
    if (!metadata.id || !metadata.createdAt) return [];
    const participants = list(entry.participants);
    const person = participants.find((part) => participantIdentity(part)?.toLowerCase() === expectedId);
    // The matches tool returns only the requested player even if their account name changed.
    const target = person ?? (participants.length === 1 ? participants[0] : undefined);
    return [{ ...metadata, player: target ? normalizeParticipant(target, catalog, true) : undefined }];
  });
  return { limit: RECENT_LIMIT, matches };
}

function normalizeMatch(data, catalog, riotId, id) {
  const entry = data.game_detail;
  const metadata = entry && matchMetadata(entry);
  if (metadata?.id !== id) throw new HttpError(404, 'Partida não encontrada no OP.GG.');
  const teams = list(entry.teams);
  const participants = teams.flatMap((team) => list(team.participants));
  const flagged = participants.filter((person) => person.is_target === true);
  const matched = participants.filter((person) => participantIdentity(person)?.toLowerCase() === riotId.toLowerCase());
  const target = flagged.length === 1 ? flagged[0] : (matched.length === 1 ? matched[0] : undefined);
  if (!target) throw new HttpError(404, 'Este Riot ID não foi encontrado no placar da partida.');

  return {
    match: {
      ...metadata,
      player: normalizeParticipant(target, catalog, true),
      teams: teams.map((team) => {
        const result = team.game_stat;
        return {
          key: text(team.key),
          win: flag(result?.is_win),
          kills: count(result?.champion_kill),
          firstBlood: flag(result?.champion_first),
          gold: count(result?.gold_earned),
          towers: count(result?.tower_kill),
          dragons: count(result?.dragon_kill),
          barons: count(result?.baron_kill),
          heralds: count(result?.rift_herald_kill),
          inhibitors: count(result?.inhibitor_kill),
          atakhan: count(result?.atakhan_kill),
          voidGrubs: count(result?.horde_kill),
          bans: indexedAssets(team.banned_champions, team.banned_champions_names, catalog.champions),
          players: list(team.participants).map((person) => normalizeParticipant(person, catalog, person === target)),
        };
      }),
    },
  };
}

export function validateStatsRequest({ view, gameId: id, createdAt } = {}) {
  if (!['overview', 'champions', 'matches', 'match'].includes(view)) {
    throw new HttpError(400, 'Escolha uma seção válida do perfil OP.GG.');
  }
  if (view === 'match' && (!gameId(id) || !date(createdAt))) {
    throw new HttpError(400, 'Informe o código e a data de uma partida do histórico.');
  }
  return { view, id, createdAt };
}

export async function fetchStats(request, { riotId, args, callTool, summarize }) {
  const { view, id, createdAt } = request;
  if (view === 'overview') {
    const { summoner } = await callTool('lol_get_summoner_profile', args, OVERVIEW);
    return { ...summarize(summoner), ...normalizeOverview(summoner) };
  }
  const catalog = getCatalog();
  if (view === 'champions') {
    const [{ summoner }, images] = await Promise.all([callTool('lol_get_summoner_profile', args, CHAMPIONS), catalog]);
    return { ...summarize(summoner), ...normalizeChampions(summoner, images) };
  }
  if (view === 'matches') {
    const [data, images] = await Promise.all([
      callTool('lol_list_summoner_matches', { ...args, limit: RECENT_LIMIT }, MATCHES),
      catalog,
    ]);
    return normalizeMatches(data, images, riotId);
  }
  const [data, images] = await Promise.all([
    callTool('lol_get_summoner_game_detail', { game_id: id, created_at: createdAt, focus_riot_id: riotId }, MATCH),
    catalog,
  ]);
  return normalizeMatch(data, images, riotId, id);
}
