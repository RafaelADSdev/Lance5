import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createRoom } from './auction.mjs';
import { createStore } from './store.mjs';

test('room creation retries a code claimed by another writer and keeps both rooms on disk', (context) => {
  const directory = fs.mkdtempSync(join(tmpdir(), 'resenha-room-code-'));
  const originalWrite = fs.writeFileSync;
  let alreadyCreated;

  const write = context.mock.method(fs, 'writeFileSync', (file, contents, options) => {
    if (!alreadyCreated) {
      const record = JSON.parse(contents);
      alreadyCreated = { ...record, room: { ...record.room, name: 'Outra sala' } };
      originalWrite(join(directory, `${record.room.id}.json`), JSON.stringify(alreadyCreated), { flag: 'wx' });
    }
    return originalWrite(file, contents, options);
  });
  syncBuiltinESMExports();
  context.after(() => {
    write.mock.restore();
    syncBuiltinESMExports();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const { roomId } = createRoom(createStore(directory), {
    name: 'Sala nova',
    player: { nick: 'Organizador', riotId: 'Organizador#BR1', lane: 'top' },
  }, { open: true });
  assert.notEqual(roomId, alreadyCreated.room.id);
  assert.match(roomId, /^[0-9A-HJKMNP-TV-Z]{8}$/);

  const reopened = createStore(directory);
  assert.deepEqual(reopened.get(alreadyCreated.room.id), alreadyCreated);
  assert.equal(reopened.get(roomId).room.name, 'Sala nova');
  assert.deepEqual(new Set(reopened.listIds()), new Set([roomId, alreadyCreated.room.id]));
});
