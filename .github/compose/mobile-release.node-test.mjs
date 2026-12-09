import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACCOUNT, configureRouter, mode, smoke } from './mobile-release.mjs';

test('router rollout fails closed and preserves every existing service and variable', () => {
  const config = { account_id: ACCOUNT, env: { production: { name: 'ghfind-router', services: [{ binding: 'API', service: 'ghfind-api' }], vars: { ROUTER_FORCE_LEGACY: '0' } } } };
  assert.throws(() => mode('auto'));
  assert.throws(() => configureRouter({ ...config, account_id: 'other' }, 'off'));
  const first = configureRouter(config, 'opt-in');
  assert.equal(first.env.production.vars.MOBILE_MODE, 'opt-in');
  assert.equal(first.env.production.vars.ROUTER_FORCE_LEGACY, '0');
  const second = configureRouter(first, 'off');
  assert.deepEqual(second.env.production.services, [{ binding: 'API', service: 'ghfind-api' }, { binding: 'MOBILE', service: 'ghfind-mobile' }]);
  assert.equal(second.env.production.vars.MOBILE_MODE, 'off');
});

function server({ mode = 'opt-in', fallback = false, mixed = false, cacheable = false, assetStatus = 200, apiOrigin = 'api', islands = false } = {}) {
  return async (url, init) => {
    const path = url.pathname;
    if (url.searchParams.has('frontend')) return new Response(null, { status: 303, headers: { location: 'https://ghfind.com/en?rollout=check', 'set-cookie': 'ghfind_frontend=mobile; Path=/' } });
    if (path === '/api/me') return Response.json({ user: null, oauth: true }, { headers: { 'x-ghfind-origin': apiOrigin } });
    if (path.startsWith('/_mobile/')) return new Response('export {}', { status: assetStatus, headers: { 'x-ghfind-origin': 'mobile', 'content-type': 'text/javascript' } });
    const mobile = mode === 'opt-in' && init.headers.cookie.includes('=mobile') && !fallback;
    const prefix = mixed ? '_astro' : '_mobile';
    const body = islands
      ? `<astro-island component-url="/${prefix}/SearchIsland.js" renderer-url="/${prefix}/client.js"></astro-island>`
      : `<script src="/${prefix}/test.js"></script>`;
    return new Response(body, { headers: { 'x-ghfind-origin': mobile ? 'mobile' : 'web', 'cache-control': cacheable ? 'public' : 'private, no-store' } });
  };
}

test('live smoke validates opt-in and disabled states', async () => {
  await smoke('https://ghfind.com', 'opt-in', server());
  await smoke('https://ghfind.com', 'off', server({ mode: 'off' }));
});
test('smoke accepts island-only mobile pages and still rejects mixed islands', async () => {
  // Production mobile HTML (v0.1.0) has no <script src>; its JS is only in island attributes.
  await smoke('https://ghfind.com', 'opt-in', server({ islands: true }));
  await assert.rejects(smoke('https://ghfind.com', 'opt-in', server({ islands: true, mixed: true })), /namespace/);
});
test('a successful desktop fallback must not mask a broken mobile release', async () => {
  await assert.rejects(smoke('https://ghfind.com', 'opt-in', server({ fallback: true })), /Page route/);
});
test('smoke rejects mixed assets, failed JS, cacheable HTML and changed API routing', async () => {
  for (const options of [{ mixed: true }, { assetStatus: 404 }, { cacheable: true }, { apiOrigin: 'mobile' }]) {
    await assert.rejects(smoke('https://ghfind.com', 'opt-in', server(options)));
  }
});
