// execute() returns the whole result: data, cache tags, schema hash, request id, response cache state, rate limit.
import assert from 'node:assert/strict';
import { createClient, gql } from '@exponentialcms/client';
import { demo, mockSite, show } from '../_mock/site.js';

const site = mockSite({
  schemaHash: '19deb36636de',
  operations: {
    About: () => ({
      data: { node: { name: 'About us', url: '/about' } },
      cacheTags: ['ez-all', 'c58', 'ct1', 's1', 'l60', 'pl2', 'p2', 'p60'],
      headers: { 'X-RateLimit-Limit': '120', 'X-RateLimit-Remaining': '119', 'X-RateLimit-Reset': '60', 'X-GraphQL-Cache': 'MISS' },
    }),
  },
});
const client = createClient({ url: 'https://demo.example.com', fetch: site.fetch });

const About = gql<{ node: { name: string; url: string | null } | null }>`
  query About { node(urlAlias: "about") { name url } }
`;

const result = await client.execute(About);
show('data', result.data);
show('cacheTags', result.cacheTags.join(' '));
show('schemaHash', result.schemaHash, 'requestId', result.requestId, 'cacheState', result.cacheState);
show('rateLimit', result.rateLimit, 'status', result.status);

assert.equal(result.data.node?.name, 'About us');
assert.deepEqual(result.cacheTags, demo.cacheTags);
assert.equal(result.schemaHash, '19deb36636de');
assert.match(result.requestId ?? '', /^[0-9a-f]{16}$/);
assert.equal(result.cacheState, 'MISS');
assert.deepEqual(result.rateLimit, { limit: 120, remaining: 119, resetSeconds: 60 });
assert.equal(result.status, 200);
assert.equal(result.errors, undefined);

// A code generator remembers the hash and regenerates when it changes:
const generatedFor = '19deb36636de';
assert.equal(result.schemaHash === generatedFor, true, 'types are current');
