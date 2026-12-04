// The 30-second start: create a client, type a query with gql, read the data.
import assert from 'node:assert/strict';
import { createClient, gql } from '@exponentialcms/client';
import { demo, mockSite, show } from '../_mock/site.js';

// The mock answers the operation "Home" like a real site would. Remove `fetch` to ask a real site.
const site = mockSite({
  operations: {
    Home: () => ({ data: { node: { name: demo.home.name, children: { totalCount: 3, nodes: demo.children } } }, cacheTags: demo.cacheTags }),
  },
});
const client = createClient({ url: 'https://demo.example.com', siteaccess: 'site', fetch: site.fetch });

interface HomeData {
  node: { name: string; children: { totalCount: number; nodes: { name: string; url: string | null }[] } } | null;
}

const Home = gql<HomeData>`
  query Home {
    node(urlAlias: "/") {
      name
      children(limit: 3) { totalCount nodes { name url } }
    }
  }
`;

const data = await client.request(Home);
show(data.node?.name, '-', data.node?.children.nodes.map((n) => n.name).join(', '));

assert.equal(data.node?.name, 'Fit & Healthy');
assert.equal(data.node?.children.totalCount, 3);
assert.equal(site.requests[0]?.url.pathname, '/api/graphql');
assert.equal(site.requests[0]?.headers.get('X-Siteaccess'), 'site');
