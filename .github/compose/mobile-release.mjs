// Deployment orchestration only. Private application source stays in components.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const ACCOUNT = '8f19bebe359e4ec1a24c68c5f49c1584';
const readConfig = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\s*\/\/.*$/gm, ''));
const writeConfig = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
export function mode(value) {
  if (!['off', 'opt-in'].includes(value)) throw Error('Mobile rollout mode must be off or opt-in');
  return value;
}

export function configureRouter(config, value) {
  if (config.account_id !== ACCOUNT || config.env.production.name !== 'ghfind-router') throw Error('Unexpected router target');
  const env = config.env.production;
  env.services = [...env.services.filter(s => s.binding !== 'MOBILE'), { binding: 'MOBILE', service: 'ghfind-mobile' }];
  env.vars = { ...env.vars, MOBILE_MODE: mode(value) };
  return config;
}

async function cloudflare(path, { allowMissing = false } = {}) {
  if (process.env.CLOUDFLARE_ACCOUNT_ID !== ACCOUNT || !process.env.CLOUDFLARE_API_TOKEN) throw Error('Production credentials/account missing');
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/workers/scripts/${path}`, {
    headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` }, signal: AbortSignal.timeout(30000),
  });
  if (response.status === 404 && allowMissing) return null;
  const data = await response.json();
  // Do not include API bodies or bindings in public workflow logs.
  if (!response.ok || !data.success) throw Error(`Cloudflare inventory failed: HTTP ${response.status}`);
  return data.result;
}

export async function snapshot(path) {
  const workers = {};
  for (const worker of ['ghfind-router', 'ghfind-mobile']) {
    const result = await cloudflare(`${worker}/deployments`, { allowMissing: worker === 'ghfind-mobile' });
    const deployment = result?.deployments?.[0];
    if (worker === 'ghfind-router' && !deployment?.versions?.length) throw Error('Cannot record active router version');
    workers[worker] = deployment ? { id: deployment.id, versions: deployment.versions } : null;
  }
  writeConfig(path, { capturedAt: new Date().toISOString(), release: process.env.RELEASE_SHA, workers });
  console.log('Saved Worker deployment IDs and traffic percentages; no bindings or secrets.');
}

async function configureMobile() {
  mode(process.env.MOBILE_MODE || 'off');
  const path = 'apps/mobile/apps/web/wrangler.production.jsonc';
  const config = readConfig(path);
  if (config.name !== 'ghfind-mobile' || config.account_id !== ACCOUNT) throw Error('Unexpected mobile target');
  const web = await cloudflare('ghfind-web/settings');
  const bindings = web.bindings ?? [];
  const key = process.env.PUBLIC_TURNSTILE_SITE_KEY || bindings.find(b =>
    b.type === 'plain_text' && ['PUBLIC_TURNSTILE_SITE_KEY', 'NEXT_PUBLIC_TURNSTILE_SITE_KEY'].includes(b.name))?.text;
  if (!key?.trim()) throw Error('Set Production variable PUBLIC_TURNSTILE_SITE_KEY to the existing production site key before rollout');
  config.vars.PUBLIC_TURNSTILE_SITE_KEY = key.trim();
  writeConfig(path, config);
  console.log('Prepared mobile public runtime settings. OAuth stays on API.');
}

export async function smoke(base, value, fetcher = fetch) {
  const selected = mode(value) === 'opt-in' ? 'mobile' : 'web';
  const origin = new URL(base);
  async function get(path, cookie = '') {
    return fetcher(new URL(path, origin), { headers: { cookie, 'User-Agent': 'ghfind-release-smoke', 'Accept': 'text/html' }, redirect: 'manual', signal: AbortSignal.timeout(30000) });
  }
  const switched = await get('/en?frontend=mobile&rollout=check');
  if (switched.status !== 303 || switched.headers.get('location') !== new URL('/en?rollout=check', origin).href ||
      !switched.headers.get('set-cookie')?.includes('ghfind_frontend=mobile;')) throw Error('Preference switch failed');
  for (const [cookie, expected] of [['', 'web'], ['ghfind_frontend=web', 'web'], ['ghfind_frontend=mobile', selected]]) {
    const response = await get('/en', cookie);
    if (response.status !== 200 || response.headers.get('x-ghfind-origin') !== expected) throw Error(`Page route failed for ${expected}`);
    if (value !== 'off' && !response.headers.get('cache-control')?.includes('no-store')) throw Error('Variant HTML is cacheable');
    const html = await response.text();
    if (expected === 'mobile') {
      // Astro islands reference their JS through component-url/renderer-url, not src.
      const asset = html.match(/(?:src|href|component-url|renderer-url)="(\/_mobile\/[^"?]+\.js)(?:\?[^"]*)?"/)?.[1];
      if (!asset || html.includes('/_astro/')) throw Error('Mobile asset namespace missing or mixed');
      const file = await get(asset, 'ghfind_frontend=web');
      if (file.status !== 200 || file.headers.get('x-ghfind-origin') !== 'mobile' || !/javascript/.test(file.headers.get('content-type') ?? '')) throw Error('Mobile JS asset failed');
    }
  }
  for (const cookie of ['', 'ghfind_frontend=mobile']) {
    const response = await get('/api/me', cookie);
    if (response.status !== 200 || response.headers.get('x-ghfind-origin') !== 'api') throw Error('Shared session API routing failed');
    const me = await response.json();
    if (me.user !== null || typeof me.oauth !== 'boolean') throw Error('Anonymous session response changed');
  }
  console.log(`Smoke passed: default Web, selected ${selected}, session API and resource routing.`);
}

/** A router deploy reaches every edge within seconds, not instantly; the
 * first v1.0.9 smoke ran <1s after activation and hit the previous mode.
 * Retry the full smoke so only a persistent failure triggers rollback. */
export async function smokeAfterPropagation(base, value, fetcher = fetch, { attempts = 6, delayMs = 10000, wait = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await smoke(base, value, fetcher);
    } catch (error) {
      if (attempt >= attempts) throw error;
      console.log(`Smoke attempt ${attempt}/${attempts} failed (${error.message}); waiting for propagation`);
      await wait(delayMs);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [command, arg] = process.argv.slice(2);
  if (command === 'snapshot') await snapshot(arg);
  else if (command === 'mobile-runtime') await configureMobile();
  else if (command === 'router') {
    const path = 'apps/router/wrangler.jsonc';
    writeConfig(path, configureRouter(readConfig(path), arg));
  } else if (command === 'smoke') await smokeAfterPropagation('https://ghfind.com', arg);
  else throw Error('Use snapshot <path>, mobile-runtime, router <mode>, or smoke <mode>');
}
