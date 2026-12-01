# Datacircle for Strapi

Find the best GTM APIs. We benchmark all the GTM APIs and we put the results on our website. See the results on [datacircle.dev](https://datacircle.dev).

This Strapi plugin gives your Strapi app our benchmark results. The plugin adds routes to your content API. Your own code can call the plugin's service too. The routes and the service load our open API at https://api.datacircle.dev/v1. You need no key and no account.

| Route | Service | Call |
| --- | --- | --- |
| `GET /api/datacircle/apis/:slug/best` | `best(slug, { limit, fields })` | `GET /apis/{slug}/best` |
| `GET /api/datacircle/plans` | `plans({ api, query, sort, limit, offset, fields })` | `GET /plans` |
| `GET /api/datacircle/providers/:slug` | `provider(slug, { fields })` | `GET /providers/{slug}` |
| `GET /api/datacircle/apis` | `apis()` | `GET /apis` |

## Install

You need Strapi 5.

```bash
npm install @datacircle/strapi-plugin
```

Then restart Strapi. The plugin needs no config.

## Routes

Each route starts closed. You open a route for a role. In the admin panel, go to Settings, then Roles under Users & Permissions. Pick a role, like Public. Under Datacircle, tick the routes for that role and save. Then call a route:

```bash
curl "http://localhost:1337/api/datacircle/apis/email-finder/best?limit=5&fields=provider,plan,score,page"
```

Each route gives the same JSON as our API. The [spec](https://api.datacircle.dev/v1/openapi.json) lists every field.

- **best** gives one API's plans, best first, by our score out of 100. An API slug looks like `email-finder`. Add `limit`, from 1 to 50 plans. The default is 10.
- **plans** searches the plans. Add `api` (a slug), `query` (words from the provider name or the plan name), `sort` (`score`, `provider` or `price`), `limit` (1 to 50) and `offset`.
- **providers** gives one provider's rank and plans on each API. A provider slug looks like `hunter`.
- **apis** gives every API on our sheet, with the best plan for each. The **best** and **plans** routes take an API `slug` from this list.

A plan has about 80 fields. Pick the fields to show with `fields`, like `fields=provider,plan,score,perThousand,page`. Add `fields` to a providers call too. A provider's answer holds the provider's plans on each API.

## Service

Call the service from your own code. This example calls the service from a Strapi controller:

```ts
// src/api/compare/controllers/compare.ts
import type { Core } from '@strapi/strapi';
import type { DatacircleService } from '@datacircle/strapi-plugin/strapi-server';

export default ({ strapi }: { strapi: Core.Strapi }): Core.Controller => ({
  async show(ctx) {
    const datacircle = strapi.plugin('datacircle').service('datacircle') as DatacircleService;
    const best = await datacircle.best(ctx.params.slug, { limit: 3, fields: ['provider', 'plan', 'score', 'page'] });
    const cheapest = await datacircle.plans({ api: ctx.params.slug, sort: 'price', limit: 3, fields: ['provider', 'plan', 'perThousand', 'page'] });
    ctx.body = { best: best.plans, cheapest: cheapest.plans, source: best.bestPage ?? best.sheetPage };
  },
});
```

```ts
// src/api/compare/routes/compare.ts
export default {
  routes: [{ method: 'GET', path: '/compare/:slug', handler: 'compare.show', config: { auth: false } }],
};
```

In a JavaScript app, drop the imports and the types. Write `module.exports =` in place of `export default`.

## Fresh data

The plugin keeps each answer 5 minutes. The plugin calls the Datacircle API at most once every 5 minutes for each answer. A page with many visitors still makes no extra calls. To keep each answer longer or shorter, set `keepSeconds` in `config/plugins.ts`:

```ts
export default () => ({
  datacircle: { config: { keepSeconds: 600 } },
});
```

## Errors

The API can refuse a call. The route then gives a 400 or a 404 with the API's error message, like `sort must be one of: score, provider, price`. The route gives a 502 if the API doesn't answer.

The API takes 60 calls a minute from one address. The route gives a 503 if your app calls more than 60 times a minute.

In your code, the service throws a `DatacircleError`. The error's `status` holds the API's status code, or 0 if the API didn't answer.

## Links

The data is under CC BY 4.0. Each API answer holds links to our pages on datacircle.dev, like `sheetPage` and each plan's `page`. Next to each plan's data, show that plan's `page` link. Next to a whole list, show `sheetPage`.

- Website: https://datacircle.dev
- API: https://api.datacircle.dev/v1
- Spec: https://api.datacircle.dev/v1/openapi.json

The code is under the MIT License.
