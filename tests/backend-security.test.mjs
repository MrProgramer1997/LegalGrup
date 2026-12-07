import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { createContext, runInContext } from 'node:vm';
import { createHash } from 'node:crypto';
import test from 'node:test';

const source = stripTypeScriptTypes(readFileSync(new URL('../supabase/functions/legalgrup-api/index.ts', import.meta.url), 'utf8'), { mode: 'transform' }).replace(/^import[^\n]*\n/gm, '');
const token = 'a'.repeat(64);
const tokenHash = createHash('sha256').update(token).digest('hex');
const userId = '00000000-0000-4000-8000-000000000001';
const site = 'https://legalgrup-documentos.club-campest-8969.chatgpt.site';

function fixture(options = {}) {
  const state = { claimed: false, staff: null, authCalls: 0, deleted: 0, ...options };
  const ok = data => ({ data, error: null });
  const db = {
    async rpc(name, p) {
      if (name === 'lg_claim_setup') {
        const granted = p.p_hash === tokenHash && !state.claimed && !state.staff;
        if (granted) state.claimed = true;
        return ok(granted);
      }
      if (name === 'lg_finish_setup') {
        if (state.failFinish) return { data: null, error: { message: 'database unavailable' } };
        state.staff = { user_id: userId, role: 'admin', active: true };
        return ok(null);
      }
      if (name === 'lg_release_setup') {
        const allowed = p.p_hash === tokenHash && !state.staff;
        if (allowed) state.claimed = false;
        return ok(allowed);
      }
      if (name === 'lg_recover_invite_document') return ok(state.recovery ?? null);
      throw new Error(`Unexpected RPC: ${name}`);
    },
    from(table) {
      const query = {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() { return ok(table === 'lg_staff' ? state.staff : { expires_at: '2100-01-01T00:00:00Z', claimed_at: state.claimed ? 'claimed' : null }); },
      };
      return query;
    },
    auth: {
      admin: {
        async createUser(params) {
          state.authCalls += 1;
          state.authParams = params;
          if (state.authFailure) return { data: { user: null }, error: { status: 422 } };
          return ok({ user: { id: userId } });
        },
        async deleteUser(id) { assert.equal(id, userId); state.deleted += 1; return ok(null); },
      },
    },
  };
  let handler;
  const context = createContext({
    createClient: () => db, Deno: { env: { get: () => 'test-only' }, serve: h => { handler = h; } },
    TextEncoder, TextDecoder, Request, Response, crypto, Uint8Array, atob, btoa,
    strToU8: value => new TextEncoder().encode(value),
  });
  runInContext(source + '\nglobalThis.testApi = { recoverInvite };', context);
  const call = (body, origin = site) => handler(new Request('https://example.invalid', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: typeof body === 'string' ? body : JSON.stringify(body),
  }));
  return { state, call, handler, recoverInvite: context.testApi.recoverInvite };
}

test('untrusted origins cannot reach bootstrap and receive no CORS access header', async () => {
  const { call, state } = fixture();
  const response = await call({ action: 'setup', token, email: 'admin@example.test', password: 'Correct horse battery' }, 'https://attacker.example');
  assert.equal(response.status, 403);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(state.authCalls, 0);
});

test('both explicitly allowed hosts receive correct per-request CORS', async () => {
  const { call } = fixture();
  for (const origin of [site, 'https://mrprogramer1997.github.io']) {
    const response = await call({ action: 'health' }, origin);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
    assert.equal(response.headers.get('Vary'), 'Origin');
  }
});

test('invalid activation token and weak password never reach Auth Admin', async () => {
  const { call, state } = fixture();
  assert.equal((await call({ action: 'setup', token: 'b'.repeat(64), email: 'admin@example.test', password: 'Correct horse battery' })).status, 403);
  assert.equal((await call({ action: 'setup', token, email: 'admin@example.test', password: 'short' })).status, 400);
  assert.equal(state.authCalls, 0);
});

test('concurrent activation claims create exactly one administrator without email delivery', async () => {
  const { call, state } = fixture();
  const body = { action: 'setup', token, email: 'admin@example.test', password: 'Correct horse battery' };
  const results = await Promise.all([call(body), call(body)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 403]);
  assert.equal(state.authCalls, 1);
  assert.equal(state.staff.role, 'admin');
  assert.equal(state.authParams.email_confirm, true);
});

test('failure to enroll staff cleans up only the newly created user before releasing the claim', async () => {
  const { call, state } = fixture({ failFinish: true });
  const response = await call({ action: 'setup', token, email: 'admin@example.test', password: 'Correct horse battery' });
  assert.equal(response.status, 500);
  assert.equal(state.deleted, 1);
  assert.equal(state.claimed, false);
  assert.equal(state.staff, null);
});

test('definitive Auth rejection releases claim for a corrected retry', async () => {
  const { call, state } = fixture({ authFailure: true });
  const response = await call({ action: 'setup', token, email: 'admin@example.test', password: 'Correct horse battery' });
  assert.equal(response.status, 400);
  assert.equal(state.claimed, false);
  assert.equal(state.deleted, 0);
});

test('streamed input limit counts UTF-8 bytes and rejects oversized content', async () => {
  const { call } = fixture();
  const response = await call({ action: 'health', text: 'ñ'.repeat(51000) });
  assert.equal(response.status, 413);
  assert.equal((await call('[]')).status, 400);
  assert.equal((await call('{invalid')).status, 400);
});

test('retry sends persisted bytes and verifies their SHA-256 before release', async () => {
  const file = Buffer.from('persisted-test-file');
  const recovery = { id: userId, file: file.toString('base64'), sha256: createHash('sha256').update(file).digest('hex'), radicado: '1'.repeat(23) };
  const { recoverInvite } = fixture({ recovery });
  const result = await recoverInvite(tokenHash, userId);
  assert.equal(result.file, recovery.file);
  assert.equal(result.id, userId);
  const invalid = fixture({ recovery: { ...recovery, sha256: '0'.repeat(64) } });
  await assert.rejects(() => invalid.recoverInvite(tokenHash, userId), /Archivo no íntegro/);
});
