import type { Core } from '@strapi/strapi';
import { client, DatacircleError } from '../api';
import type { DatacircleConfig } from '../config';

/** One plan of one call. The API's spec lists all its fields. */
export interface Plan {
  provider: string;
  api: string;
  plan: string;
  /** null when the plan has no score yet. */
  rank?: number | null;
  score: number | null;
  perThousand: number | null;
  page: string;
  [field: string]: unknown;
}

export interface Api {
  api: string;
  slug: string;
  plans: number;
  providers: number;
  sheetPage: string;
  /** null when no plan of the API has a score yet. */
  bestPage: string | null;
  best: { provider: string; plan: string; score: number | null; perThousand: number | null } | null;
}

export interface Best {
  api: string;
  slug: string;
  sheetPage: string;
  bestPage: string | null;
  total: number;
  plans: Plan[];
}

export interface Plans {
  total: number;
  offset: number;
  sheetPage?: string;
  bestPage?: string | null;
  plans: Plan[];
}

export interface Provider {
  provider: string;
  slug: string;
  website: string;
  apis: { api: string; slug: string; rank: number | null; sheetPage: string; bestPage: string | null; plans: Plan[] }[];
}

/** The fields of each plan to keep, as a list or comma separated. All of them when left out. */
type Fields = string[] | string;

export interface PlansSearch {
  /** An API's slug, like email-finder. */
  api?: string;
  /** Words from the provider's name or the plan's name. */
  query?: string;
  sort?: 'score' | 'provider' | 'price';
  /** 1 to 50. */
  limit?: number | string;
  offset?: number | string;
  fields?: Fields;
}

function fieldList(fields: Fields | undefined): string[] | undefined {
  if (fields === undefined || fields === null || fields === '') return undefined;
  const list = (Array.isArray(fields) ? fields : String(fields).split(','))
    .map((f) => String(f).trim())
    .filter(Boolean);
  return list.length ? list : undefined;
}

// Keeps the listed fields of each plan. A field no plan has is a mistake.
function trim<T>(answer: T, plans: Plan[][], fields: string[] | undefined, url: string): T {
  if (!fields) return answer;
  const all = plans.flat();
  if (all.length) {
    const known = new Set(all.flatMap((p) => Object.keys(p)));
    const unknown = fields.filter((f) => !known.has(f));
    if (unknown.length) {
      throw new DatacircleError(`a plan has no field ${unknown.join(', ')}`, 400, url, { fields: [...known] });
    }
  }
  for (const list of plans) {
    for (let i = 0; i < list.length; i++) {
      list[i] = Object.fromEntries(fields.filter((f) => f in list[i]).map((f) => [f, list[i][f]])) as Plan;
    }
  }
  return answer;
}

function slugOf(slug: unknown, what: string): string {
  if (typeof slug !== 'string' || !slug.trim()) throw new DatacircleError(`${what} must be a slug, like ${what === 'api' ? 'email-finder' : 'hunter'}`, 400, '');
  return encodeURIComponent(slug.trim());
}

function search(params: Record<string, unknown>): string {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') q.set(key, String(value));
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}

const service = ({ strapi }: { strapi: Core.Strapi }) => {
  const config = () => strapi.config.get('plugin::datacircle') as DatacircleConfig;
  const api = client(() => config().keepSeconds);
  const url = (path: string) => config().api.replace(/\/+$/, '') + path;

  return {
    /** Every API on Datacircle, with the best plan for each. GET /apis */
    async apis(): Promise<Api[]> {
      return api.get(url('/apis'));
    },

    /** One API's plans, best first, by Datacircle's score out of 100. GET /apis/{slug}/best */
    async best(slug: string, options: { limit?: number | string; fields?: Fields } = {}): Promise<Best> {
      const u = url(`/apis/${slugOf(slug, 'api')}/best${search({ limit: options.limit })}`);
      const answer: Best = await api.get(u);
      return trim(answer, [answer.plans], fieldList(options.fields), u);
    },

    /** The plans a search finds. GET /plans */
    async plans(options: PlansSearch = {}): Promise<Plans> {
      const { api: apiSlug, query, sort, limit, offset } = options;
      const u = url(`/plans${search({ api: apiSlug, query, sort, limit, offset })}`);
      const answer: Plans = await api.get(u);
      return trim(answer, [answer.plans], fieldList(options.fields), u);
    },

    /** One provider's rank and plans on each API it sells. GET /providers/{slug} */
    async provider(slug: string, options: { fields?: Fields } = {}): Promise<Provider> {
      const u = url(`/providers/${slugOf(slug, 'provider')}`);
      const answer: Provider = await api.get(u);
      return trim(answer, (answer.apis ?? []).map((a) => a.plans), fieldList(options.fields), u);
    },

    /** Forgets the answers kept. */
    clear() {
      api.clear();
    },
  };
};

export type DatacircleService = ReturnType<typeof service>;

export default service;
