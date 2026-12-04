// Persisted queries: stored on the server (exp:graphql:persist), called by name or SHA-256, as cacheable GETs.
import assert from 'node:assert/strict';
import { createClient } from '@exponentialcms/client';
import { mockSite, show } from '../_mock/site.js';

const site = mockSite({
  operations: {
    // the persisted query named "articles" (stored with exp:graphql:persist articles.graphql --apply)
    articles: (request) => ({
      data: { children: { nodes: [{ name: 'Ten minutes of mobility' }, { name: 'Breakfast that lasts' }].slice(0, Number(request.variables?.['limit'] ?? 10)) } },
      headers: { 'X-GraphQL-Cache': request.method === 'GET' ? 'HIT' : 'BYPASS' },
      cacheTags: ['ez-all', 'pl89', 'c312', 'l868'],
    }),
  },
});
const client = createClient({ url: 'https://demo.example.com', siteaccess: 'site', fetch: site.fetch });

const result = await client.persisted<{ children: { nodes: { name: string }[] } }>('articles', { limit: 1 });
show(result.data.children.nodes, result.cacheState, site.requests[0]?.url.search);

assert.equal(site.requests[0]?.method, 'GET');
assert.equal(site.requests[0]?.url.searchParams.get('id'), 'articles');
assert.equal(site.requests[0]?.url.searchParams.get('variables'), '{"limit":1}');
assert.equal(result.cacheState, 'HIT');
assert.equal(result.data.children.nodes.length, 1);

// POST when the variables are large or must not appear in access logs
const posted = await client.persisted('articles', { limit: 2 }, { method: 'POST' });
assert.equal(site.requests[1]?.method, 'POST');
assert.equal(posted.cacheState, 'BYPASS');
