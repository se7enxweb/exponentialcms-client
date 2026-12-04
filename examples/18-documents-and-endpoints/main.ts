// Small helpers: the end point of a URL, mutation detection, named operations, GET queries, forcing mutation mode.
import assert from 'node:assert/strict';
import { createClient, endpointOf, gql, isMutationDocument, type TypedDocument } from '@exponentialcms/client';
import { mockSite, show } from '../_mock/site.js';

assert.equal(endpointOf('https://www.example.com'), 'https://www.example.com/api/graphql');
assert.equal(endpointOf('https://www.example.com/api/graphql/'), 'https://www.example.com/api/graphql');

assert.equal(isMutationDocument('{ node(id: 2) { name } }'), false);
assert.equal(isMutationDocument('# a comment\nmutation Publish { publishDraft(id: 1, version: 2) { status } }'), true);
assert.equal(isMutationDocument('fragment F on Content { name }\nmutation M { a }'), true);
assert.equal(isMutationDocument('query Q { a(text: "mutation") }'), false);

const site = mockSite({ operations: { Second: () => ({ data: { which: 'second' } }), Menu: () => ({ data: { menu: [] } }), Custom: () => ({ data: { ok: true } }) } });
const client = createClient({ url: 'https://www.example.com', fetch: site.fetch });

// a document with several operations: choose one by operationName
const both: TypedDocument<{ which: string }> = gql`
  query First { which: siteaccess { name } }
  query Second { which: siteaccess { name } }
`;
const second = await client.request(both, undefined, { operationName: 'Second' });
assert.equal(second.which, 'second');

// a query as GET (a proxy may cache it; keep variables small and free of secrets)
await client.request(gql`query Menu { menu: children(parentId: 2) { nodes { name } } }`, undefined, { method: 'GET' });
assert.equal(site.requests[1]?.method, 'GET');

// a schema-extension field that changes state but is written as a query: force mutation mode (POST, no retries)
await client.request(gql`query Custom { ok }`, undefined, { mutation: true, method: 'GET' });
assert.equal(site.requests[2]?.method, 'POST');

// per-request headers
await client.request(gql`query Custom { ok }`, undefined, { headers: { 'X-Debug': '1' } });
assert.equal(site.requests[3]?.headers.get('X-Debug'), '1');
show('done');
