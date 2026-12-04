// Anonymous reads, a personal API key, an OAuth token refreshed once after a 401, and an AuthStrategy of your own.
import assert from 'node:assert/strict';
import { anonymous, apiKey, bearerToken, createClient, gql, type AuthStrategy } from '@exponentialcms/client';
import { mockSite, show } from '../_mock/site.js';

const validTokens = new Set(['expk_1_secret', 'fresh-token', 'signed-by-proxy']);
const site = mockSite({
  operations: {
    Me: (request) => {
      const auth = request.headers.get('Authorization');
      if (auth === null) return { data: { currentUser: { name: 'Anonymous User', signedInBy: 'anonymous' } } };
      const token = auth.replace(/^Bearer /, '');
      if (!validTokens.has(token)) return { status: 401, errors: [{ message: 'The token has expired.', extensions: { code: 'FORBIDDEN' } }] };
      return { data: { currentUser: { name: 'Front end', signedInBy: token.startsWith('expk_') ? 'apikey' : 'token' } } };
    },
  },
});
const Me = gql<{ currentUser: { name: string; signedInBy: string } }>`query Me { currentUser { name signedInBy } }`;
const url = 'https://demo.example.com';

// 1. anonymous (the default): what the role Anonymous may read
const visitor = createClient({ url, auth: anonymous(), fetch: site.fetch });
assert.equal((await visitor.request(Me)).currentUser.signedInBy, 'anonymous');

// 2. a personal API key: servers and build steps only, never in a browser
const server = createClient({ url, auth: apiKey('expk_1_secret'), fetch: site.fetch });
assert.equal((await server.request(Me)).currentUser.signedInBy, 'apikey');
assert.throws(() => apiKey('not-a-key'), TypeError);

// 3. an OAuth token that expired: the client calls refresh() once and sends the request again
const session = { accessToken: 'stale-token', refreshes: 0 };
const member = createClient({
  url,
  fetch: site.fetch,
  auth: bearerToken(
    () => session.accessToken,
    async () => {
      session.refreshes++;
      session.accessToken = 'fresh-token';
      return true; // true: retry with the new token
    },
  ),
});
const me = await member.request(Me);
show(me.currentUser, 'refreshes:', session.refreshes);
assert.equal(me.currentUser.signedInBy, 'token');
assert.equal(session.refreshes, 1);

// 4. your own strategy: any headers, any source
const fromProxy: AuthStrategy = { headers: () => ({ Authorization: 'Bearer signed-by-proxy' }) };
const proxied = createClient({ url, auth: fromProxy, fetch: site.fetch });
assert.equal((await proxied.request(Me)).currentUser.signedInBy, 'token');
