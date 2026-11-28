import { parseRiotId } from './auction.mjs';
import { HttpError } from './errors.mjs';
import { lookupOpggProfile } from './opgg.mjs';

const ACCOUNT_HOST = 'https://americas.api.riotgames.com';
const PLATFORM_HOST = 'https://br1.api.riotgames.com';
const DATA_DRAGON = 'https://ddragon.leagueoflegends.com';
const PROFILE_ICON_PATH = /^\/cdn\/\d+\.\d+\.\d+\/img\/profileicon\/\d+\.png$/;

export function createProfileIconImporter(store, lookupRiot) {
  async function importIcon(roomId, playerId, riotId) {
    const profile = await lookupRiot(riotId);
    const icon = typeof profile?.photo === 'string' ? URL.parse(profile.photo) : null;
    if (icon?.origin !== DATA_DRAGON || icon.username || icon.password || icon.search || icon.hash ||
        !PROFILE_ICON_PATH.test(icon.pathname)) return;

    const record = store.get(roomId);
    const player = record.room.players.find(({ id }) => id === playerId);
    if (!player || player.riotId !== riotId || player.photo) return;

    player.photo = icon.href;
    record.revision += 1;
    store.save(record);
  }

  return (roomId, player) => {
    const { id, riotId, photo } = player;
    if (!riotId || photo) return;
    setImmediate(() => {
      void importIcon(roomId, id, riotId).catch(() => {
        // Registration remains usable when a profile or its source is unavailable.
      });
    });
  };
}

export function createRiotLookup({ apiKey, fetcher = fetch, lookupOpgg = lookupOpggProfile } = {}) {
  const cache = new Map();
  const pending = new Map();
  let recentRequests = [];
  let versions;

  async function request(url, missing, headers) {
    let response;
    try {
      response = await fetcher(url, {
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new HttpError(502, 'Não foi possível conectar à Riot. Tente novamente em instantes.');
    }

    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 404 && missing) throw new HttpError(404, missing);
      if ((response.status === 401 || response.status === 403) && headers) {
        throw new HttpError(503, 'A chave da Riot foi recusada. Confira se ela ainda está ativa.');
      }
      if (response.status === 429) {
        throw new HttpError(429, 'A Riot limitou as buscas. Aguarde um pouco e tente novamente.');
      }
      throw new HttpError(502, 'A Riot não conseguiu responder à busca. Tente novamente em instantes.');
    }

    try {
      return await response.json();
    } catch {
      throw new HttpError(502, 'A Riot retornou uma resposta inesperada.');
    }
  }

  async function getIconVersion() {
    if (versions?.expires > Date.now()) return versions.value;
    try {
      const realm = await request(`${DATA_DRAGON}/realms/br.json`);
      const value = realm?.n?.profileicon ?? realm?.v;
      if (typeof value !== 'string' || !/^\d+\.\d+\.\d+$/.test(value)) {
        throw new HttpError(502, 'Não foi possível localizar a versão dos ícones da Riot.');
      }
      versions = { value, expires: Date.now() + 60 * 60 * 1000 };
      return value;
    } catch (error) {
      if (versions) return versions.value;
      throw error;
    }
  }

  async function iconProfile(riotId, iconId, level) {
    if (!Number.isSafeInteger(iconId) || iconId < 0) {
      throw new HttpError(502, 'Não foi possível identificar o ícone deste perfil.');
    }
    const version = await getIconVersion();
    return {
      riotId,
      photo: `${DATA_DRAGON}/cdn/${version}/img/profileicon/${iconId}.png`,
      level,
    };
  }

  async function lookupOfficial({ gameName, tagLine }) {
    const headers = { 'X-Riot-Token': apiKey };
    const idPath = `${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`;
    const account = await request(
      `${ACCOUNT_HOST}/riot/account/v1/accounts/by-riot-id/${idPath}`,
      'Riot ID não encontrado. Confira o nome e a tag.',
      headers,
    );
    if (typeof account?.puuid !== 'string' || !account.puuid) {
      throw new HttpError(502, 'A Riot não identificou a conta.');
    }
    const normalized = parseRiotId(`${account.gameName ?? gameName}#${account.tagLine ?? tagLine}`);

    const summoner = await request(
      `${PLATFORM_HOST}/lol/summoner/v4/summoners/by-puuid/${encodeURIComponent(account.puuid)}`,
      'Esta conta não tem um perfil de League of Legends no servidor brasileiro.',
      headers,
    );
    return iconProfile(normalized.riotId, summoner?.profileIconId ?? 0, summoner?.summonerLevel ?? 0);
  }

  async function lookup(identity) {
    if (apiKey) {
      try {
        return await lookupOfficial(identity);
      } catch (error) {
        if (!(error instanceof HttpError) || ![429, 502, 503].includes(error.status)) throw error;
      }
    }
    const profile = await lookupOpgg(identity.riotId);
    return iconProfile(profile.riotId, profile.profileIconId, profile.level);
  }

  return async function lookupRiotId(value) {
    const identity = parseRiotId(value);
    const key = identity.riotId.toLowerCase();
    const now = Date.now();
    const saved = cache.get(key);
    if (saved?.expires > now) return saved.value;
    if (pending.has(key)) return pending.get(key);

    recentRequests = recentRequests.filter((date) => date > now - 120_000);
    if (recentRequests.length >= 80 || recentRequests.filter((date) => date > now - 1000).length >= 12) {
      throw new HttpError(429, 'Muitas buscas em sequência. Aguarde um pouco e tente novamente.');
    }
    recentRequests.push(now);

    const search = lookup(identity).then((profile) => {
      if (cache.size >= 120) cache.delete(cache.keys().next().value);
      cache.set(key, { value: profile, expires: Date.now() + 15 * 60 * 1000 });
      return profile;
    }).finally(() => pending.delete(key));
    pending.set(key, search);
    return search;
  };
}
