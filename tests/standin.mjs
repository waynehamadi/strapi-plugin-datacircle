// A stand-in for api.datacircle.dev/v1 on 127.0.0.1: node standin.mjs <port>
// GET /__hits gives the calls it had; GET /__mode?m=ok|429|500|reset|garbage sets how it answers next.
import http from 'node:http';

const port = Number(process.argv[2]);
const SITE = 'https://datacircle.dev';

const plan = (provider, api, name, score, perThousand, rank) => ({
  provider, api, plan: name, score, perThousand, rank,
  website: `https://${provider.toLowerCase()}.example`,
  pricingPage: `https://${provider.toLowerCase()}.example/pricing`,
  latencyMs: 300 + rank, docs: `https://${provider.toLowerCase()}.example/docs`,
  page: `${SITE}/${api.toLowerCase().replace(/ /g, '-')}-api-pricing/${provider.toLowerCase()}-${name.toLowerCase()}`,
});
const APIS = {
  'email-finder': { api: 'Employee email', plans: [plan('Alpha', 'Employee email', 'Pro', 81.5, 1.2, 1), plan('Beta', 'Employee email', 'Basic', 77, 0.4, 2), plan('Gamma', 'Employee email', 'Starter', 60.1, 3, 3)] },
  'phone-finder': { api: 'Employee phone', plans: [plan('Beta', 'Employee phone', 'Phone', 70, 20, 1)] },
};
const PROVIDERS = { beta: 'Beta', alpha: 'Alpha' };

const hits = [];
let mode = 'ok';

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

function limitOf(q) {
  const limit = q.has('limit') ? Number(q.get('limit')) : 10;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw [400, 'limit must be 1 or more and 50 or less'];
  return limit;
}

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const q = u.searchParams;
  if (u.pathname === '/__hits') return send(res, 200, hits);
  if (u.pathname === '/__mode') { mode = q.get('m'); return send(res, 200, { mode }); }
  hits.push({ path: u.pathname, search: u.search, ua: req.headers['user-agent'] });
  if (mode === '429') return send(res, 429, { error: 'too many calls: 60 a minute from one address' }, { 'retry-after': '17' });
  if (mode === '500') return send(res, 500, 'oops');
  if (mode === 'reset') return req.socket.destroy();
  if (mode === 'garbage') return send(res, 200, '<html>not json</html>');
  try {
    let m;
    if (u.pathname === '/v1/apis') {
      return send(res, 200, Object.entries(APIS).map(([slug, a]) => ({
        api: a.api, slug, plans: a.plans.length, providers: a.plans.length,
        sheetPage: `${SITE}/${slug}-api-pricing`, bestPage: `${SITE}/best-${slug}-api`,
        best: { provider: a.plans[0].provider, plan: a.plans[0].plan, score: a.plans[0].score, perThousand: a.plans[0].perThousand },
      })));
    }
    if ((m = u.pathname.match(/^\/v1\/apis\/([^/]+)\/best$/))) {
      const slug = decodeURIComponent(m[1]);
      const a = APIS[slug];
      if (!a) throw [404, `no API has the slug ${slug}`, { slugs: Object.keys(APIS) }];
      const limit = limitOf(q);
      return send(res, 200, { api: a.api, slug, sheetPage: `${SITE}/${slug}-api-pricing`, bestPage: `${SITE}/best-${slug}-api`, total: a.plans.length, plans: a.plans.slice(0, limit) });
    }
    if (u.pathname === '/v1/plans') {
      const sort = q.get('sort') ?? 'score';
      if (!['score', 'provider', 'price'].includes(sort)) throw [400, 'sort must be one of: score, provider, price'];
      const limit = limitOf(q);
      const offset = Number(q.get('offset') ?? 0);
      let plans = Object.entries(APIS).filter(([slug]) => !q.get('api') || slug === q.get('api')).flatMap(([, a]) => a.plans);
      if (q.get('query')) plans = plans.filter((p) => `${p.provider} ${p.plan}`.toLowerCase().includes(q.get('query').toLowerCase()));
      plans = [...plans].sort(sort === 'price' ? (x, y) => x.perThousand - y.perThousand : sort === 'provider' ? (x, y) => x.provider.localeCompare(y.provider) : (x, y) => y.score - x.score);
      const extra = q.get('api') ? { sheetPage: `${SITE}/${q.get('api')}-api-pricing`, bestPage: `${SITE}/best-${q.get('api')}-api` } : {};
      return send(res, 200, { total: plans.length, offset, ...extra, plans: plans.slice(offset, offset + limit) });
    }
    if ((m = u.pathname.match(/^\/v1\/providers\/([^/]+)$/))) {
      const slug = decodeURIComponent(m[1]);
      const name = PROVIDERS[slug];
      if (!name) throw [404, `no provider has the slug ${slug}: find one by name at /v1/plans?query=<its name>, each plan's provider`];
      const apis = Object.entries(APIS).map(([s, a]) => ({ api: a.api, slug: s, plans: a.plans.filter((p) => p.provider === name) }))
        .filter((a) => a.plans.length).map((a) => ({ ...a, rank: a.plans[0].rank, sheetPage: `${SITE}/${a.slug}-api-pricing`, bestPage: `${SITE}/best-${a.slug}-api` }));
      return send(res, 200, { provider: name, slug, website: `https://${slug}.example`, apis });
    }
    throw [404, 'no such path'];
  } catch (e) {
    if (!Array.isArray(e)) throw e;
    return send(res, e[0], { error: e[1], ...(e[2] ?? {}) });
  }
}).listen(port, '127.0.0.1', () => console.log(`stand-in on 127.0.0.1:${port}`));
