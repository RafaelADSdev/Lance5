import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createAppServer } from './index.mjs';
import { token } from './store.mjs';

test('Copa Resenha serves a separate noindex page and requires the invitation to register', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'copa-resenha-'));
  const invite = token();
  const dataDirectory = join(directory, 'data');
  const distDirectory = join(directory, 'dist');
  await mkdir(distDirectory);
  await writeFile(join(distDirectory, 'index.html'), '<title>Portal</title>');
  await writeFile(join(distDirectory, 'resenha.html'), '<title>Convite</title>');
  const server = createAppServer({ dataDirectory, distDirectory, copaResenhaInviteToken: invite });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(async () => {
    await new Promise((done) => server.close(done));
    await rm(directory, { recursive: true, force: true });
  });

  const origin = `http://127.0.0.1:${server.address().port}`;
  const endpoint = origin + '/api/resenha/inscricoes';
  const headers = { Authorization: 'Bearer ' + invite };
  const body = {
    nick: ' Amigão ',
    riotId: 'Amigão#BR1',
    lane: 'mid',
    days: [22, 7],
    playsForMoney: true,
    captainInterest: false,
  };
  const register = (input, authorization = headers.Authorization) => fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: authorization, 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });

  const home = await fetch(origin);
  assert.equal(await home.text(), '<title>Portal</title>');
  assert.equal(home.headers.has('X-Robots-Tag'), false);
  const page = await fetch(origin + '/resenha');
  assert.equal(await page.text(), '<title>Convite</title>');
  assert.match(page.headers.get('X-Robots-Tag'), /noindex/);
  assert.equal(page.headers.get('Cache-Control'), 'no-store');

  assert.equal((await fetch(endpoint)).status, 404);
  assert.equal((await register(body, 'Bearer ' + token())).status, 404);
  const calendar = await fetch(endpoint, { headers });
  assert.equal(calendar.status, 200);
  assert.deepEqual(await calendar.json(), { year: 2026, blockedDays: [1, 2, 3, 4, 5, 6, 24, 25, 31] });

  for (const day of [1, 6, 24, 25, 31, 32]) {
    assert.equal((await register({ ...body, days: [day] })).status, 400);
  }
  assert.equal((await register({ ...body, riotId: 'Amigão' })).status, 400);
  assert.equal((await register({ ...body, lane: 'unknown' })).status, 400);
  assert.equal((await register({ ...body, playsForMoney: 'true' })).status, 400);

  const retries = await Promise.all([register(body), register(body)]);
  assert.deepEqual(retries.map(({ status }) => status).sort(), [200, 201]);
  assert.equal((await register({ ...body, riotId: 'amigão#br1', days: [8] })).status, 409);
  const [registration, ...duplicates] = JSON.parse(await readFile(join(dataDirectory, 'copa-resenha-2026.json'), 'utf8'));
  const { submittedAt, ...details } = registration;
  assert.ok(Number.isFinite(Date.parse(submittedAt)));
  assert.deepEqual(details, { ...body, nick: 'Amigão', days: [7, 22] });
  assert.deepEqual(duplicates, []);
  assert.equal((await fetch(origin + '/copa-resenha-2026.json')).status, 404);
  assert.deepEqual(await (await fetch(endpoint, { headers })).json(), {
    year: 2026, blockedDays: [1, 2, 3, 4, 5, 6, 24, 25, 31],
  });
});

test('only the organizer link can list registrations saved before the panel was enabled', async (context) => {
  const dataDirectory = await mkdtemp(join(tmpdir(), 'copa-resenha-admin-'));
  const invite = token();
  const admin = token();
  const server = createAppServer({ dataDirectory, copaResenhaInviteToken: invite, copaResenhaAdminToken: admin });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(async () => {
    await new Promise((done) => server.close(done));
    await rm(dataDirectory, { recursive: true, force: true });
  });

  const origin = `http://127.0.0.1:${server.address().port}`;
  const endpoint = origin + '/api/resenha/admin/inscricoes';
  const adminHeaders = { Authorization: 'Bearer ' + admin };
  assert.equal((await fetch(endpoint)).status, 404);
  assert.equal((await fetch(endpoint, { headers: { Authorization: 'Bearer ' + invite } })).status, 404);
  assert.equal((await fetch(origin + '/api/resenha/inscricoes', { headers: adminHeaders })).status, 404);

  const empty = await fetch(endpoint, { headers: adminHeaders });
  assert.equal(empty.status, 200);
  assert.equal(empty.headers.get('Cache-Control'), 'no-store');
  assert.match(empty.headers.get('X-Robots-Tag'), /noindex/);
  assert.deepEqual(await empty.json(), { registrations: [] });

  const registrations = [
    { nick: 'Amigão', riotId: 'Amigão#BR1', lane: 'mid', days: [7, 22], playsForMoney: true, captainInterest: false, submittedAt: '2026-12-04T12:00:00Z' },
    { nick: 'Parceiro', riotId: 'Parceiro#BR1', lane: 'fill', days: [], playsForMoney: false, captainInterest: true, submittedAt: '2026-12-04T13:00:00Z' },
  ];
  await writeFile(join(dataDirectory, 'copa-resenha-2026.json'), JSON.stringify(registrations));
  const listing = await fetch(endpoint, { headers: adminHeaders });
  assert.equal(listing.status, 200);
  assert.deepEqual(await listing.json(), { registrations: registrations.toReversed() });
});
