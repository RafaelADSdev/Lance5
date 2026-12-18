import { synchronizeAuction } from './auction.mjs';
import { HttpError } from './errors.mjs';

export function createAuctionClock(store, {
  now = Date.now,
  setTimeout = globalThis.setTimeout,
  clearTimeout = globalThis.clearTimeout,
} = {}) {
  const scheduled = new Map();

  function cancel(id) {
    const previous = scheduled.get(id);
    if (!previous) return;
    clearTimeout(previous.handle);
    scheduled.delete(id);
  }

  function arm(id, deadlineAt, delay) {
    const handle = setTimeout(() => {
      if (scheduled.get(id)?.handle !== handle) return;
      scheduled.delete(id);
      try {
        refresh(id);
      } catch (error) {
        if (error instanceof HttpError && error.status === 404) return;
        console.error(`Não foi possível avançar o leilão da sala ${id}.`, error);
        arm(id, deadlineAt, 1000);
      }
    }, delay);
    handle?.unref?.();
    scheduled.set(id, { deadlineAt, handle });
  }

  function watch({ room }) {
    if (scheduled.get(room.id)?.deadlineAt === room.deadlineAt) return;
    cancel(room.id);
    if (room.status === 'live' && Number.isFinite(room.deadlineAt)) {
      arm(room.id, room.deadlineAt, Math.max(0, room.deadlineAt - now()));
    }
  }

  function refresh(id) {
    // Storage and transitions are synchronous so bids and the expiry callback cannot interleave.
    const record = store.get(id);
    const serverTime = now();
    synchronizeAuction(store, record, serverTime);
    watch(record);
    return { record, serverTime };
  }

  function restore() {
    for (const id of store.listIds()) {
      try {
        refresh(id);
      } catch (error) {
        console.error(`Não foi possível restaurar o cronômetro da sala ${id}.`, error);
      }
    }
  }

  function stop() {
    for (const id of scheduled.keys()) cancel(id);
  }

  return { refresh, watch, restore, stop };
}
