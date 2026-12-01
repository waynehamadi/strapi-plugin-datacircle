import type { Core } from '@strapi/strapi';
import type { DatacircleService } from '../services/datacircle';

const NAMES: Record<number, string> = {
  400: 'BadRequestError',
  404: 'NotFoundError',
  502: 'BadGatewayError',
  503: 'ServiceUnavailableError',
};

function reply(ctx: any, status: number, message: string, details: Record<string, unknown> = {}) {
  ctx.status = status;
  ctx.body = { data: null, error: { status, name: NAMES[status], message, details } };
}

// One value of the query string. A list where one value goes is a mistake.
function one(ctx: any, name: string): string | undefined {
  const value = ctx.query?.[name];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw Object.assign(new Error(`${name} must be one value`), { name: 'DatacircleError', status: 400, details: {} });
  return value;
}

function fields(ctx: any): string[] | string | undefined {
  const value = ctx.query?.fields;
  if (value && typeof value === 'object') return Object.values(value).map(String);
  return value;
}

const controller = ({ strapi }: { strapi: Core.Strapi }) => {
  const service = () => strapi.plugin('datacircle').service('datacircle') as DatacircleService;

  async function run(ctx: any, call: (s: DatacircleService) => Promise<unknown>) {
    try {
      ctx.body = await call(service());
    } catch (e: any) {
      if (e?.name !== 'DatacircleError') throw e;
      if (e.status === 400 || e.status === 404) return reply(ctx, e.status, e.message, e.details);
      strapi.log.warn(`[datacircle] ${e.url}: ${e.status ? `${e.status} ` : ''}${e.message}`);
      if (e.status === 429) {
        if (e.retryAfter) ctx.set('Retry-After', String(e.retryAfter));
        return reply(ctx, 503, "Datacircle's API takes 60 calls a minute from one address. Try again in a minute.");
      }
      return reply(ctx, 502, "Datacircle's API did not answer. Try again later.");
    }
  }

  return {
    apis: (ctx: any) => run(ctx, (s) => s.apis()),
    best: (ctx: any) => run(ctx, (s) => s.best(ctx.params.slug, { limit: one(ctx, 'limit'), fields: fields(ctx) })),
    plans: (ctx: any) =>
      run(ctx, (s) =>
        s.plans({
          api: one(ctx, 'api'),
          query: one(ctx, 'query'),
          sort: one(ctx, 'sort') as any,
          limit: one(ctx, 'limit'),
          offset: one(ctx, 'offset'),
          fields: fields(ctx),
        })
      ),
    provider: (ctx: any) => run(ctx, (s) => s.provider(ctx.params.slug, { fields: fields(ctx) })),
  };
};

export default controller;
