// Content API routes, under /api/datacircle. Each is closed until a role allows it:
// Settings > Users & Permissions > Roles, Datacircle.
// A router object, not a function: Strapi 5.0 calls no router function.
const route = (path: string, action: string) => ({
  method: 'GET',
  path,
  handler: `datacircle.${action}`,
  config: { policies: [] },
});

export default {
  'content-api': {
    type: 'content-api',
    routes: [
      route('/apis', 'apis'),
      route('/apis/:slug/best', 'best'),
      route('/plans', 'plans'),
      route('/providers/:slug', 'provider'),
    ],
  },
};
