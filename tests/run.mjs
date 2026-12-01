// Tests @datacircle/strapi-plugin in a Strapi app, as its users call it.
// node tests/run.mjs --site <app folder> [--live] [--dev] [--port 41337] [--standin 41338]
// Starts the app on 127.0.0.1 (strapi start, or strapi develop --no-open with --dev), on a stand-in API
// or on live, opens the plugin's routes to the Public role through the admin API as the Roles page does,
// calls each route and the app's own controller that uses the service, then stops everything.
import { spawn } from 'node:child_process';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name, dflt) => (args.includes(name) ? args[args.indexOf(name) + 1] : dflt);
const SITE = path.resolve(opt('--site'));
const LIVE = args.includes('--live');
const DEV = args.includes('--dev');
const PORT = Number(opt('--port', 41337));
const SPORT = Number(opt('--standin', 41338));
const KEEP = opt('--keep');
const BASE = `http://127.0.0.1:${PORT}`;
const STANDIN = `http://127.0.0.1:${SPORT}`;
const ADMIN = { firstname: 'Test', lastname: 'Run', email: 'test-run@example.com', password: 'Test-run-1234' };

let failed = 0, passed = 0;
function check(name, ok, detail) {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail !== undefined ? `: ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 600)}` : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const children = [];
function start(cmd, argv, env, cwd, log) {
  const child = spawn(cmd, argv, { cwd, env: { ...process.env, ...env }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  child.out = '';
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { child.out += d; if (log) process.stdout.write(d); });
  children.push(child);
  return child;
}
function stopAll() {
  for (const c of children) { try { process.kill(-c.pid, 'SIGTERM'); } catch {} }
}
process.on('exit', stopAll);
process.on('SIGINT', () => process.exit(130));

async function get(p, headers = {}) {
  const res = await fetch(BASE + p, { headers });
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { body = text; }
  return { status: res.status, body, headers: res.headers };
}
async function admin(method, p, token, body) {
  const res = await fetch(BASE + p, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${p}: ${res.status} ${JSON.stringify(json).slice(0, 300)}`);
  return json;
}
const hits = async () => (await fetch(`${STANDIN}/__hits`)).json();
const mode = (m) => fetch(`${STANDIN}/__mode?m=${m}`);
const keys = (o) => Object.keys(o).sort().join(',');

async function waitUp(child, seconds) {
  for (let i = 0; i < seconds; i++) {
    if (child.exitCode !== null) return false;
    try { const r = await fetch(`${BASE}/_health`); if (r.status === 204) return true; } catch {}
    await sleep(1000);
  }
  return false;
}

// Open the given actions of the plugin to the Public role, the rest closed: what the Roles page saves.
async function openToPublic(token, actions) {
  const { roles } = await admin('GET', '/users-permissions/roles', token);
  const pub = roles.find((r) => r.type === 'public');
  const { role } = await admin('GET', `/users-permissions/roles/${pub.id}`, token);
  const ours = role.permissions['plugin::datacircle'].controllers.datacircle;
  for (const a of Object.keys(ours)) ours[a].enabled = actions.includes(a);
  await admin('PUT', `/users-permissions/roles/${pub.id}`, token, { name: role.name, description: role.description, type: role.type, permissions: role.permissions });
}

async function main() {
  const env = { HOST: '127.0.0.1', PORT: String(PORT), STRAPI_TELEMETRY_DISABLED: 'true', BROWSER: 'none', NODE_ENV: DEV ? 'development' : 'production' };
  if (!LIVE) {
    const s = start('node', [path.join(import.meta.dirname, 'standin.mjs'), String(SPORT)], {}, import.meta.dirname);
    await sleep(500);
    env.DATACIRCLE_API = `${STANDIN}/v1`;
  } else if (opt('--api')) env.DATACIRCLE_API = opt('--api');
  if (KEEP !== undefined) env.DATACIRCLE_KEEP = KEEP;
  const strapiArgs = DEV ? ['strapi', 'develop', '--no-open'] : ['strapi', 'start'];
  const app = start('npx', strapiArgs, env, SITE, args.includes('--log'));
  const up = await waitUp(app, 600);
  if (opt('--expect-fail')) {
    await sleep(2000);
    check(`the app refuses to start: ${opt('--expect-fail')}`, !up && app.out.includes(opt('--expect-fail')), app.out.slice(-1500));
    return;
  }
  check(`strapi ${DEV ? 'develop' : 'start'} answers on ${BASE}`, up, app.out.slice(-3000));
  if (!up) return;
  check('the app read the plugin with no error or warning of ours', !/datacircle/i.test(app.out.split('\n').filter((l) => /error|warn/i.test(l)).join('\n')), app.out.slice(-2000));

  // The admin: the first one registers, as on a new app's first page.
  const init = await admin('GET', '/admin/init');
  const login = init.data.hasAdmin
    ? await admin('POST', '/admin/login', null, { email: ADMIN.email, password: ADMIN.password })
    : await admin('POST', '/admin/register-admin', null, ADMIN);
  const token = login.data.token ?? login.data.accessToken;
  check('admin signed in', !!token, login);

  const tree = await admin('GET', '/users-permissions/permissions', token);
  const actions = Object.keys(tree.permissions?.['plugin::datacircle']?.controllers?.datacircle ?? {}).sort();
  check('the Roles page lists Datacircle: apis, best, plans, provider', actions.join(',') === 'apis,best,plans,provider', tree.permissions?.['plugin::datacircle']);

  await openToPublic(token, []);
  const closed = await get('/api/datacircle/apis');
  check('a route is closed to Public until its role allows it (403)', closed.status === 403, closed);
  await openToPublic(token, ['apis', 'best', 'provider']);
  const stillClosed = await get('/api/datacircle/plans');
  check('a route the role leaves out stays closed (plans 403)', stillClosed.status === 403, stillClosed);
  await openToPublic(token, ['apis', 'best', 'plans', 'provider']);

  if (KEEP === '0') return keepNone();
  return LIVE ? live() : standIn();
}

async function keepNone() {
  await get('/api/datacircle/apis');
  await get('/api/datacircle/apis');
  const h = await hits();
  check('keepSeconds 0: each call goes to the API', h.length === 2, h);
}

async function standIn() {
  const UA = '@datacircle/strapi-plugin/0.1.0';
  let r = await get('/api/datacircle/apis');
  check('GET /api/datacircle/apis gives the API\'s list', r.status === 200 && Array.isArray(r.body) && r.body[0].slug === 'email-finder' && r.body[0].best.provider === 'Alpha', r);
  let h = await hits();
  check('it called GET /v1/apis once, as @datacircle/strapi-plugin/0.1.0', h.length === 1 && h[0].path === '/v1/apis' && h[0].ua === UA, h);
  r = await get('/api/datacircle/apis');
  check('a second call is kept: no new call', r.status === 200 && (await hits()).length === 1);

  r = await get('/api/datacircle/apis/email-finder/best?limit=2');
  h = await hits();
  check('best?limit=2 gives 2 plans, best first', r.status === 200 && r.body.plans.length === 2 && r.body.plans[0].rank === 1 && r.body.bestPage.startsWith('https://datacircle.dev/'), r);
  check('best passed limit', h.at(-1).path === '/v1/apis/email-finder/best' && h.at(-1).search === '?limit=2', h.at(-1));

  r = await get('/api/datacircle/apis/email-finder/best?fields=provider,score');
  check('fields=provider,score keeps those two', r.status === 200 && r.body.plans.length === 3 && r.body.plans.every((p) => keys(p) === 'provider,score') && r.body.total === 3, r);
  const n = (await hits()).length;
  check('fields is not sent to the API', (await hits()).at(-1).search === '');
  r = await get('/api/datacircle/apis/email-finder/best?fields[0]=provider&fields[1]=plan');
  check('fields[0]=provider&fields[1]=plan keeps those two, from the kept answer', r.status === 200 && r.body.plans.every((p) => keys(p) === 'plan,provider') && (await hits()).length === n, r);
  r = await get('/api/datacircle/apis/email-finder/best?fields=provider,nope');
  check('an unknown field: 400 naming it, with the fields a plan has', r.status === 400 && r.body.error.message === 'a plan has no field nope' && r.body.error.details.fields.includes('perThousand'), r);
  r = await get('/api/datacircle/apis/nope/best');
  check('an unknown API: 404 with the API\'s words and its slugs', r.status === 404 && r.body.error.message === 'no API has the slug nope' && r.body.error.details.slugs.includes('email-finder') && r.body.error.name === 'NotFoundError', r);
  r = await get('/api/datacircle/apis/email-finder/best?limit=99');
  check('limit=99: 400 with the API\'s words', r.status === 400 && r.body.error.message === 'limit must be 1 or more and 50 or less' && r.body.data === null, r);

  r = await get('/api/datacircle/plans?api=email-finder&query=a&sort=price&limit=2&offset=1');
  h = await hits();
  const sp = new URLSearchParams(h.at(-1).search);
  check('plans passed api, query, sort, limit and offset', h.at(-1).path === '/v1/plans' && sp.get('api') === 'email-finder' && sp.get('query') === 'a' && sp.get('sort') === 'price' && sp.get('limit') === '2' && sp.get('offset') === '1', h.at(-1));
  check('plans gives the API\'s answer', r.status === 200 && r.body.offset === 1 && r.body.plans.length === 2 && r.body.sheetPage === 'https://datacircle.dev/email-finder-api-pricing', r);
  r = await get('/api/datacircle/plans?sort=bad');
  check('sort=bad: 400 with the API\'s words', r.status === 400 && r.body.error.message === 'sort must be one of: score, provider, price', r);
  r = await get('/api/datacircle/plans?api=a&api=b');
  check('api given twice: 400', r.status === 400 && r.body.error.message === 'api must be one value', r);
  const before = (await hits()).length;
  r = await get('/api/datacircle/plans?populate=*&pagination[page]=2&locale=en');
  h = await hits();
  check('Strapi\'s own query params are left out', r.status === 200 && h.length === before + 1 && h.at(-1).search === '', h.at(-1));

  r = await get('/api/datacircle/providers/beta?fields=provider,plan');
  check('providers/beta?fields=provider,plan trims each API\'s plans', r.status === 200 && r.body.provider === 'Beta' && r.body.apis.length === 2 && r.body.apis.every((a) => a.rank && a.plans.every((p) => keys(p) === 'plan,provider')), r);
  r = await get('/api/datacircle/providers/nope-xyz');
  check('an unknown provider: 404 with the API\'s words', r.status === 404 && r.body.error.message.startsWith('no provider has the slug nope-xyz'), r);
  r = await get('/api/datacircle/providers/a%20b');
  check('a slug is sent encoded', r.status === 404 && (await hits()).at(-1).path === '/v1/providers/a%20b', (await hits()).at(-1));

  // The app's own controller, which calls the service as the README shows.
  r = await get('/api/compare/email-finder');
  check('the README\'s controller: best 3 and the 3 cheapest, trimmed, with the source', r.status === 200 && r.body.best.length === 3 && r.body.best.every((p) => keys(p) === 'page,plan,provider,score') && r.body.cheapest[0].provider === 'Beta' && keys(r.body.cheapest[0]) === 'page,perThousand,plan,provider' && r.body.source === 'https://datacircle.dev/best-email-finder-api', r);
  const k = (await hits()).length;
  r = await get('/api/datacircle/apis/email-finder/best?limit=3');
  check('the route and the service share what is kept', r.status === 200 && (await hits()).length === k);

  await mode('429');
  r = await get('/api/datacircle/plans?query=q429');
  check('a 429 from the API: 503 with Retry-After', r.status === 503 && r.headers.get('retry-after') === '17' && r.body.error.name === 'ServiceUnavailableError', { status: r.status, body: r.body, ra: r.headers.get('retry-after') });
  await mode('500');
  let m = (await hits()).length;
  r = await get('/api/datacircle/plans?query=q500');
  check('a 500 from the API: one more try, then 502', r.status === 502 && (await hits()).length === m + 2 && r.body.error.message === "Datacircle's API did not answer. Try again later.", r);
  await mode('reset');
  m = (await hits()).length;
  r = await get('/api/datacircle/plans?query=qreset');
  check('no answer: one more try, then 502', r.status === 502 && (await hits()).length === m + 2, r);
  await mode('garbage');
  r = await get('/api/datacircle/plans?query=qgarbage');
  check('an answer that is not JSON: 502', r.status === 502, r);
  await mode('ok');
  r = await get('/api/datacircle/plans?query=q500');
  check('a failed call is not kept: the next one calls again and answers', r.status === 200, r);
  const app = children.find((c) => c.spawnargs.includes('strapi'));
  check('each failure is logged as a warning', /\[datacircle\].*q500.*did not answer|\[datacircle\].*429/s.test(app.out), app.out.slice(-2000));
}

async function live() {
  let r = await get('/api/datacircle/apis');
  check(`live apis: ${r.body.length} APIs, each with a slug and a page on datacircle.dev`, r.status === 200 && r.body.length > 50 && r.body.every((a) => a.slug && a.sheetPage.startsWith('https://datacircle.dev/')), r);
  const unscored = r.body.find((a) => a.bestPage === null);
  const slug = r.body.find((a) => a.slug === 'email-finder') ? 'email-finder' : r.body[0].slug;
  r = await get(`/api/datacircle/apis/${slug}/best?limit=3&fields=provider,plan,score,perThousand,page`);
  check(`live best ${slug}: 3 plans, best first, trimmed`, r.status === 200 && r.body.plans.length === 3 && r.body.plans.every((p) => keys(p) === 'page,perThousand,plan,provider,score') && r.body.plans[0].score >= r.body.plans[2].score, r);
  const provider = r.body.plans[0].provider;
  r = await get(`/api/datacircle/plans?api=${slug}&sort=price&limit=5&fields=provider,plan,perThousand,page`);
  check(`live plans ${slug} by price: 5, cheapest first`, r.status === 200 && r.body.plans.length === 5 && r.body.total > 5 && r.body.plans[0].perThousand <= r.body.plans[4].perThousand, r);
  r = await get(`/api/datacircle/plans?query=${encodeURIComponent(provider)}&limit=1`);
  check(`live plans query=${provider}: a full plan`, r.status === 200 && r.body.plans[0].provider === provider && Object.keys(r.body.plans[0]).length > 40, r);
  r = await get('/api/datacircle/providers/hunter?fields=provider,plan,score,page');
  check('live providers/hunter: its APIs with their ranks, plans trimmed', r.status === 200 && r.body.provider === 'Hunter' && r.body.apis.length > 0 && r.body.apis.every((a) => a.plans.every((p) => keys(p) === 'page,plan,provider,score')), r);
  r = await get('/api/compare/email-finder');
  check('live, the README\'s controller', r.status === 200 && r.body.best.length === 3 && r.body.cheapest.length === 3 && r.body.cheapest[0].perThousand <= r.body.cheapest[2].perThousand && r.body.source === 'https://datacircle.dev/best-email-finder-api', r);
  if (unscored) {
    r = await get(`/api/compare/${unscored.slug}`);
    check(`live, the README's controller on ${unscored.slug}, an API with no best page yet: its sheet is the source`, r.status === 200 && r.body.source === unscored.sheetPage, r);
  }
  r = await get('/api/datacircle/plans?sort=bad');
  check('live sort=bad: 400 with the API\'s words', r.status === 400 && r.body.error.message === 'sort must be one of: score, provider, price', r);
  r = await get('/api/datacircle/apis/nope/best');
  check('live unknown API: 404 with its slugs', r.status === 404 && r.body.error.message === 'no API has the slug nope' && r.body.error.details.slugs.includes('email-finder'), r);
}

main()
  .catch((e) => { failed++; console.log(`FAIL ${e.stack}`); })
  .finally(() => {
    console.log(`${passed} passed, ${failed} failed`);
    stopAll();
    setTimeout(() => process.exit(failed ? 1 : 0), 1500);
  });
