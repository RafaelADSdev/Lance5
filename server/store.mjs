import { createHash, randomBytes } from 'node:crypto';
import { closeSync, existsSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HttpError } from './errors.mjs';

const ROOM_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ROOM_ID = /^[0-9A-HJKMNP-TV-Z]{8}$/;
const PHOTO_FILE = /^([a-f0-9]{64})\.(jpg|png|webp|gif|avif)$/;
const IMAGE_LIMIT = 240 * 1024;
const OPEN_ROOM_LIMIT = 40;
const MIME_TYPES = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
};

export function token() {
  return randomBytes(32).toString('base64url');
}

export function hash(value) {
  return createHash('sha256').update(value).digest('hex');
}

export function writeJsonFile(destination, value, { exclusive = false } = {}) {
  const contents = JSON.stringify(value);
  const temporary = `${destination}.${randomBytes(8).toString('hex')}.tmp`;
  const file = openSync(temporary, 'wx', 0o600);
  try {
    try {
      writeFileSync(file, contents);
    } finally {
      closeSync(file);
    }
    // Publish the complete file without replacing an existing room on creation.
    if (exclusive) linkSync(temporary, destination);
    else renameSync(temporary, destination);
  } finally {
    try {
      rmSync(temporary, { force: true });
    } catch (error) {
      console.error('Não foi possível limpar o arquivo temporário.', error);
    }
  }
}

export function normalizeRoomId(value) {
  const id = value?.toUpperCase();
  if (!id || !ROOM_ID.test(id)) {
    throw new HttpError(404, 'Sala não encontrada.');
  }
  return id;
}

function matchesImage(bytes, kind) {
  switch (kind) {
    case 'jpg':
      return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case 'png':
      return bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
    case 'gif':
      return ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6));
    case 'webp':
      return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
    case 'avif':
      return bytes.toString('ascii', 4, 12) === 'ftypavif';
  }
}

export function createStore(directory, summarizeOpenRoom = () => null) {
  mkdirSync(directory, { recursive: true });
  const roomFile = (id) => join(directory, `${id}.json`);
  const roomPhotos = (id) => join(directory, `${id}-photos`);
  const openById = new Map();
  const openNewestFirst = [];

  function indexOpenRoom(record) {
    const { room, createdAt = 0 } = record;
    const current = openById.get(room.id);
    const summary = summarizeOpenRoom(room);
    if (!summary) {
      if (current) {
        openById.delete(room.id);
        openNewestFirst.splice(openNewestFirst.indexOf(current), 1);
      }
      return;
    }
    if (current) {
      current.summary = summary;
      return;
    }

    const entry = { summary, createdAt };
    openById.set(room.id, entry);
    const firstOlder = openNewestFirst.findIndex((other) => other.createdAt <= createdAt);
    openNewestFirst.splice(firstOlder === -1 ? openNewestFirst.length : firstOlder, 0, entry);
  }

  function listOpenRooms() {
    return openNewestFirst.slice(0, OPEN_ROOM_LIMIT).map(({ summary }) => summary);
  }

  function listIds() {
    return readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map((entry) => entry.name.slice(0, -5))
      .filter((id) => ROOM_ID.test(id));
  }

  function get(id) {
    try {
      const record = JSON.parse(readFileSync(roomFile(id), 'utf8'));
      indexOpenRoom(record);
      return record;
    } catch (error) {
      if (error.code === 'ENOENT') throw new HttpError(404, 'Sala não encontrada.');
      throw error;
    }
  }

  function create(record) {
    while (true) {
      const id = Array.from(randomBytes(8), (byte) => ROOM_ALPHABET[byte & 31]).join('');
      record.room.id = id;
      try {
        writeJsonFile(roomFile(id), record, { exclusive: true });
      } catch (error) {
        if (error.code === 'EEXIST') continue;
        throw error;
      }
      indexOpenRoom(record);
      return id;
    }
  }

  function save(record) {
    writeJsonFile(roomFile(record.room.id), record);
    indexOpenRoom(record);
  }

  function photoPath(id, filename) {
    const match = PHOTO_FILE.exec(filename);
    if (!match) throw new HttpError(404, 'Foto não encontrada.');
    return { path: join(roomPhotos(id), filename), mime: MIME_TYPES[match[2]] };
  }

  function savePhoto(value, roomId) {
    if (value === undefined || value === null || value === '') return '';
    if (typeof value !== 'string') throw new HttpError(400, 'Informe uma foto válida.');

    const prefix = `/api/rooms/${roomId}/photos/`;
    if (value.startsWith(prefix)) {
      const photo = photoPath(roomId, value.slice(prefix.length));
      if (!existsSync(photo.path)) throw new HttpError(400, 'A foto enviada não foi encontrada.');
      return value;
    }

    if (value.startsWith('data:')) {
      const match = /^data:image\/(jpeg|png|gif|webp|avif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
      if (!match) throw new HttpError(400, 'Envie uma foto JPEG, PNG, GIF, WebP ou AVIF.');

      const kind = match[1] === 'jpeg' ? 'jpg' : match[1];
      const bytes = Buffer.from(match[2], 'base64');
      if (bytes.length > IMAGE_LIMIT) throw new HttpError(413, 'A foto pode ter até 240 KB.');
      if (!matchesImage(bytes, kind)) throw new HttpError(400, 'O arquivo enviado não é uma imagem válida.');

      const filename = `${hash(bytes)}.${kind}`;
      const { path } = photoPath(roomId, filename);
      mkdirSync(roomPhotos(roomId), { recursive: true });
      if (!existsSync(path)) writeFileSync(path, bytes, { flag: 'wx' });
      return prefix + filename;
    }

    if (value.length <= 2048) {
      const remote = URL.parse(value);
      if (remote?.protocol === 'https:' && !remote.username && !remote.password) return remote.href;
    }
    throw new HttpError(400, 'Envie uma foto ou use um endereço HTTPS para a imagem.');
  }

  return { listIds, listOpenRooms, create, get, save, savePhoto, photoPath };
}
