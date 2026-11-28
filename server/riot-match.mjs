import { parseRiotId } from './auction.mjs';
import { cachedMatchAssets } from './opgg-stats.mjs';

const API = 'https://americas.api.riotgames.com';
const MATCHES = '/lol/match/v5/matches';
const BR_MATCH_ID = /^BR1_\d{1,18}$/;
const MATCH_TIME_TOLERANCE = 5_000;
const DURATION_TOLERANCE = 3;
const SEARCH_WINDOW_SECONDS = 300;
const SEARCH_LIMIT = 5;
const LOOKUP_TIMEOUT = 4_000;
const MAX_LOOKUPS = 4;
const CACHE_LIMIT = 80;
const MATCH_TTL = 15 * 60_000;
const MISS_TTL = 20_000;
const LANE_POSITIONS = new Set(['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']);
const LANING_FRAME = 15 * 60_000;
const LANING_FRAME_TOLERANCE = 3_000;
const SPELL_SLOTS = ['Q', 'W', 'E', 'R'];
const ITEM_EVENT_TYPES = {
  ITEM_PURCHASED: 'buy',
  ITEM_SOLD: 'sell',
  ITEM_DESTROYED: 'destroy',
  ITEM_UNDO: 'undo',
};
const SPELL_FIELDS = { Q: 'spell1Casts', W: 'spell2Casts', E: 'spell3Casts', R: 'spell4Casts' };
const VISION_FIELDS = {
  visionScore: 'visionScore',
  wardsPlaced: 'wardsPlaced',
  wardsKilled: 'wardsKilled',
  controlWardsBought: 'visionWardsBoughtInGame',
  controlWardsPlaced: 'detectorWardsPlaced',
};
const PING_FIELDS = [
  'allInPings', 'assistMePings', 'baitPings', 'basicPings', 'commandPings', 'dangerPings',
  'enemyMissingPings', 'enemyVisionPings', 'getBackPings', 'holdPings', 'needVisionPings',
  'onMyWayPings', 'pushPings', 'visionClearedPings',
];

const list = (value) => Array.isArray(value) ? value : [];
const counter = (value) => Number.isSafeInteger(value) && value >= 0;
const positiveId = (value) => counter(value) && value > 0;
const optionalObject = (value) => Object.keys(value).length ? value : undefined;
const identity = ({ riotIdGameName: name, riotIdTagline: tag }) => (
  typeof name === 'string' && name && typeof tag === 'string' && tag ? name + '#' + tag : undefined
);
const idKey = (riotId) => typeof riotId === 'string' ? riotId.toLowerCase() : undefined;

function counterFields(source, fields) {
  return optionalObject(Object.fromEntries(Object.entries(fields).flatMap(([key, field]) => (
    counter(source[field]) ? [[key, source[field]]] : []
  ))));
}

function runePage(styles, description) {
  const style = styles.find((entry) => entry?.description === description);
  if (!positiveId(style?.style) || !Array.isArray(style.selections)) return undefined;
  const idList = style.selections.map((entry) => entry?.perk).filter(positiveId);
  return idList.length ? { styleId: style.style, idList } : undefined;
}

function participantStats(person, assets) {
  const styles = list(person.perks?.styles);
  const primary = runePage(styles, 'primaryStyle');
  const secondary = runePage(styles, 'subStyle');
  const statPerks = person.perks?.statPerks;
  const shards = [statPerks?.offense, statPerks?.flex, statPerks?.defense];
  const perks = optionalObject({
    ...(primary ? { primary } : {}),
    ...(secondary ? { secondary } : {}),
    ...(shards.every(positiveId) ? { shards } : {}),
  });
  const runeIds = [primary?.styleId, ...list(primary?.idList), secondary?.styleId, ...list(secondary?.idList)];
  const runeAssets = [...new Set(runeIds)].map((id) => assets?.runes?.get(id)).filter(Boolean);
  const pings = optionalObject(Object.fromEntries(PING_FIELDS.flatMap((field) => (
    counter(person[field]) ? [[field, person[field]]] : []
  ))));
  return {
    perks,
    runeAssets,
    spellCasts: counterFields(person, SPELL_FIELDS),
    summonerSpellCasts: [person.summoner1Casts, person.summoner2Casts].every(counter)
      ? [person.summoner1Casts, person.summoner2Casts]
      : undefined,
    vision: counterFields(person, VISION_FIELDS),
    pings,
  };
}

function resolveParticipant(person, participants) {
  const key = idKey(person?.riotId);
  if (!key) return undefined;
  const matches = participants.filter((participant) => (
    idKey(identity(participant)) === key
    && (!positiveId(person.championId) || person.championId === participant.championId)
  ));
  return matches.length === 1 ? matches[0] : undefined;
}

function withParticipantStats(person, participants) {
  const matched = participants.get(idKey(person?.riotId));
  if (!matched || (positiveId(person.championId) && person.championId !== matched.championId)) return person;
  const { runeAssets, ...stats } = matched.stats;
  const available = Object.fromEntries(Object.entries(stats).filter(([, value]) => value !== undefined));
  const mergedRunes = [...list(person.runeAssets).filter((item) => positiveId(item?.id)), ...runeAssets];
  return {
    ...person,
    ...available,
    ...(runeAssets.length ? { runeAssets: [...new Map(mergedRunes.map((item) => [item.id, item])).values()] } : {}),
  };
}

function mergeEnrichment(data, enrichment) {
  if (!enrichment) return data;
  const { id, participants, timeline } = enrichment;
  const base = data.match;
  return {
    ...data,
    match: {
      ...base,
      riotMatchId: id,
      player: withParticipantStats(base.player, participants),
      teams: list(base.teams).map((team) => ({
        ...team,
        players: list(team.players).map((person) => withParticipantStats(person, participants)),
      })),
      ...(timeline ? { timeline } : {}),
    },
  };
}

function verifiedMatch(data, id, expected, puuid) {
  const info = data?.info;
  if (data?.metadata?.matchId !== id || info?.platformId !== 'BR1') return undefined;
  const dates = [info.gameCreation, info.gameStartTimestamp];
  if (!dates.some((time) => counter(time) && Math.abs(time - expected.start) <= MATCH_TIME_TOLERANCE)
    || !counter(info.gameDuration) || Math.abs(info.gameDuration - expected.duration) > DURATION_TOLERANCE) return undefined;

  const participants = list(info.participants).filter((person) => person && typeof person === 'object');
  const target = resolveParticipant(expected.player, participants);
  if (!target || typeof target.puuid !== 'string' || !target.puuid || !positiveId(target.participantId)
    || !list(data.metadata.participants).includes(target.puuid) || (puuid && target.puuid !== puuid)) return undefined;
  return { id, participants, target, mapId: info.mapId };
}

function frameStats(frame, person) {
  const row = frame.participantFrames?.[person.participantId];
  const riotId = identity(person);
  if (!row || row.participantId !== person.participantId || !riotId || typeof person.championName !== 'string'
    || ![row.minionsKilled, row.jungleMinionsKilled, row.totalGold, row.xp, row.level].every(counter)) return undefined;
  return {
    riotId,
    champion: person.championName,
    cs: row.minionsKilled + row.jungleMinionsKilled,
    gold: row.totalGold,
    xp: row.xp,
    level: row.level,
  };
}

function timelineIncludes(data, person) {
  if (!list(data.metadata.participants).includes(person.puuid)) return false;
  return !Array.isArray(data.info?.participants) || data.info.participants.some((entry) => (
    entry?.participantId === person.participantId && entry.puuid === person.puuid
  ));
}

function laneAt15(data, { participants, target, mapId }) {
  if (mapId !== 11 || !LANE_POSITIONS.has(target.teamPosition) || ![100, 200].includes(target.teamId)) return undefined;
  const opponents = participants.filter((person) => (
    person.teamId === (target.teamId === 100 ? 200 : 100) && person.teamPosition === target.teamPosition
  ));
  const opponent = opponents[0];
  if (opponents.length !== 1 || !timelineIncludes(data, opponent)) return undefined;
  const frame = data.info.frames.reduce((closest, current) => {
    if (!counter(current?.timestamp) || Math.abs(current.timestamp - LANING_FRAME) > LANING_FRAME_TOLERANCE) return closest;
    return !closest || Math.abs(current.timestamp - LANING_FRAME) < Math.abs(closest.timestamp - LANING_FRAME)
      ? current
      : closest;
  }, undefined);
  if (!frame) return undefined;
  const player = frameStats(frame, target);
  const rival = frameStats(frame, opponent);
  return player && rival ? { timeMs: frame.timestamp, player, opponent: rival } : undefined;
}

function normalizeTimeline(data, match, assets) {
  if (data?.metadata?.matchId !== match.id) return undefined;
  if (!timelineIncludes(data, match.target)
    || !Array.isArray(data.info?.frames) || !data.info.frames.length) return undefined;
  const frames = data.info.frames;
  const lane = laneAt15(data, match);
  if (!frames.some((frame) => Array.isArray(frame?.events))) {
    return lane ? { timeline: { laneAt15: lane } } : undefined;
  }
  const itemsByParticipant = new Map(match.participants
    .filter((person) => positiveId(person.participantId) && timelineIncludes(data, person))
    .map((person) => [person.participantId, []]));
  const skillEvents = [];
  const events = frames.flatMap((frame) => list(frame?.events))
    .filter((event) => itemsByParticipant.has(event?.participantId) && counter(event.timestamp))
    .sort((a, b) => a.timestamp - b.timestamp);
  for (const event of events) {
    const timeMs = event.timestamp;
    const itemEvents = itemsByParticipant.get(event.participantId);
    const type = Object.hasOwn(ITEM_EVENT_TYPES, event.type) ? ITEM_EVENT_TYPES[event.type] : undefined;
    if (type === 'undo' && counter(event.beforeId) && counter(event.afterId)) {
      itemEvents.push({ timeMs, type, beforeId: event.beforeId, afterId: event.afterId });
    } else if (type && type !== 'undo' && positiveId(event.itemId)) {
      itemEvents.push({ timeMs, type, itemId: event.itemId, item: assets?.items?.get(event.itemId) });
    }
    if (event.participantId === match.target.participantId
      && event.type === 'SKILL_LEVEL_UP' && event.levelUpType === 'NORMAL' && positiveId(event.skillSlot)) {
      const slot = SPELL_SLOTS[event.skillSlot - 1];
      if (slot) skillEvents.push({ timeMs, slot });
    }
  }
  return {
    timeline: { itemEvents: itemsByParticipant.get(match.target.participantId), skillEvents, laneAt15: lane },
    itemsByParticipant,
  };
}

export function createRiotMatchEnricher({ apiKey, fetcher = fetch, getAssets = cachedMatchAssets } = {}) {
  const pending = new Map();
  const cache = new Map();
  let nextRequestAt = 0;

  async function get(path, signal) {
    if (Date.now() < nextRequestAt) throw new Error('Riot Match-V5 temporarily unavailable');
    const response = await fetcher(API + path, { headers: { 'X-Riot-Token': apiKey }, redirect: 'error', signal });
    if (!response.ok) {
      if (response.status === 429) {
        const wait = Number(response.headers.get('retry-after') || 10);
        nextRequestAt = Date.now() + (Number.isFinite(wait) ? Math.min(3600, Math.max(1, wait)) : 10) * 1_000;
      }
      await response.body?.cancel();
      throw new Error('Riot Match-V5 response unavailable');
    }
    return response.json();
  }

  async function findMatch(base, parsed, expected, signal) {
    if (BR_MATCH_ID.test(base.id)) {
      return verifiedMatch(await get(MATCHES + '/' + base.id, signal), base.id, expected);
    }

    const account = await get('/riot/account/v1/accounts/by-riot-id/'
      + encodeURIComponent(parsed.gameName) + '/' + encodeURIComponent(parsed.tagLine), signal);
    const puuid = account?.puuid;
    if (typeof puuid !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(puuid)
      || idKey(identity({ riotIdGameName: account.gameName, riotIdTagline: account.tagLine })) !== idKey(parsed.riotId)) return undefined;

    const timestamp = Math.floor(expected.start / 1_000);
    const query = new URLSearchParams({
      startTime: String(timestamp - SEARCH_WINDOW_SECONDS),
      endTime: String(timestamp + SEARCH_WINDOW_SECONDS),
      count: String(SEARCH_LIMIT),
    });
    const ids = await get(MATCHES + '/by-puuid/' + encodeURIComponent(puuid) + '/ids?' + query, signal);
    if (!Array.isArray(ids) || ids.length >= SEARCH_LIMIT) return undefined;
    const matches = await Promise.all([...new Set(ids.filter((id) => typeof id === 'string' && BR_MATCH_ID.test(id)))].map(async (id) => (
      verifiedMatch(await get(MATCHES + '/' + id, signal), id, expected, puuid)
    )));
    const confirmed = matches.filter(Boolean);
    return confirmed.length === 1 ? confirmed[0] : undefined;
  }

  async function enrich(base, parsed, expected) {
    const signal = AbortSignal.timeout(LOOKUP_TIMEOUT);
    const confirmed = await findMatch(base, parsed, expected, signal);
    if (!confirmed) return undefined;
    const assets = getAssets();
    let matchEvents;
    try {
      const raw = await get(MATCHES + '/' + confirmed.id + '/timeline', signal);
      matchEvents = normalizeTimeline(raw, confirmed, assets);
    } catch {
      // A verified scoreboard remains useful if the optional timeline is unavailable.
    }
    const participants = new Map();
    for (const person of confirmed.participants) {
      const key = idKey(identity(person));
      if (!key) continue;
      if (participants.has(key)) {
        participants.set(key, undefined);
      } else {
        const stats = participantStats(person, assets);
        if (person !== confirmed.target) {
          stats.itemEvents = matchEvents?.itemsByParticipant?.get(person.participantId);
        }
        participants.set(key, { championId: person.championId, stats });
      }
    }
    return { id: confirmed.id, participants, timeline: matchEvents?.timeline };
  }

  return async function enrichRiotMatch(riotId, data) {
    const base = data?.match;
    const parsed = apiKey && parseRiotId(riotId);
    const start = Date.parse(base?.createdAt);
    if (!parsed || typeof base?.id !== 'string' || !base.id
      || idKey(base.player?.riotId) !== idKey(parsed.riotId) || !positiveId(base.player?.championId)
      || !Number.isFinite(start) || !positiveId(base.durationSeconds)) return data;

    const key = JSON.stringify([idKey(parsed.riotId), base.id, base.createdAt, base.durationSeconds, base.player.championId]);
    const saved = cache.get(key);
    if (saved?.expiresAt > Date.now()) return mergeEnrichment(data, saved.enrichment);
    let work = pending.get(key);
    if (!work && pending.size < MAX_LOOKUPS && Date.now() >= nextRequestAt) {
      work = enrich(base, parsed, { start, duration: base.durationSeconds, player: base.player })
        .catch(() => undefined)
        .then((enrichment) => {
          if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
          cache.set(key, { enrichment, expiresAt: Date.now() + (enrichment ? MATCH_TTL : MISS_TTL) });
          return enrichment;
        })
        .finally(() => pending.delete(key));
      pending.set(key, work);
    }
    return mergeEnrichment(data, await work);
  };
}
