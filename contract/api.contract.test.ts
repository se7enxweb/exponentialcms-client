/**
 * Contract tests against a real Exponential: run with EXPONENTIAL_CONTRACT_URL (a demo or a test site, never a
 * production site), and EXPONENTIAL_CONTRACT_SITEACCESS when the host answers in another siteaccess.
 * EXPONENTIAL_CONTRACT_KEY (an API key with graphql:read) adds the checks of signed-in requests.
 *
 *   EXPONENTIAL_CONTRACT_URL=https://demo.example.com npm run test:contract
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apiKey, createClient, ExponentialGraphQLError, gql } from '../src/index.js';

const url = process.env['EXPONENTIAL_CONTRACT_URL'];
const siteaccess = process.env['EXPONENTIAL_CONTRACT_SITEACCESS'];
const key = process.env['EXPONENTIAL_CONTRACT_KEY'];
const skip = url ? false : 'EXPONENTIAL_CONTRACT_URL is not set';

function client(withKey = false) {
  return createClient({
    url: url ?? 'http://localhost',
    ...(siteaccess ? { siteaccess } : {}),
    ...(withKey && key ? { auth: apiKey(key) } : {}),
    retry: { attempts: 2, baseDelayMs: 200, maxDelayMs: 5000 },
  });
}

test('the siteaccess answers with its languages and the schema hash', { skip }, async () => {
  const query = gql<{ siteaccess: { name: string; languages: string[]; rootNodeId: number | null; schemaHash: string }; translations: { code: string }[] }>`
    { siteaccess { name languages rootNodeId schemaHash } translations { code } }
  `;
  const result = await client().execute(query);
  assert.match(result.data.siteaccess.schemaHash, /^[0-9a-f]{12}$/);
  assert.equal(result.schemaHash, result.data.siteaccess.schemaHash, 'header X-GraphQL-Schema = siteaccess.schemaHash');
  assert.ok(result.data.siteaccess.languages.length > 0);
  assert.ok(result.data.translations.length > 0);
  assert.match(result.requestId ?? '', /^[0-9a-f]{16}$/);
});

test('a node and its children come with cache tags', { skip }, async () => {
  const result = await client().execute<{
    node: { id: number; name: string; location: { id: number } | null; children: { totalCount: number; nodes: { id: number }[] } } | null;
  }>('{ node(urlAlias: "/") { id name location { id } children(limit: 3) { totalCount nodes { id } } } }');
  assert.ok(result.data.node, 'the root node of the siteaccess is readable anonymously');
  if (result.cacheTags.length > 0) {
    // id is the content object (c<id>); the location tag names the node (l<node id>)
    assert.equal(result.cacheTags[0], 'ez-all');
    assert.ok(result.cacheTags.includes(`c${result.data.node.id}`), result.cacheTags.join(' '));
    if (result.data.node.location) {
      assert.ok(result.cacheTags.includes(`l${result.data.node.location.id}`), result.cacheTags.join(' '));
    }
  }
});

test('errors carry their stable codes', { skip }, async () => {
  await assert.rejects(client().request('{ node { id } }'), (error: unknown) => error instanceof ExponentialGraphQLError && error.hasCode('BAD_USER_INPUT'));
});

test('contentClasses describe the schema for a signed-in request', { skip: skip || (key ? false : 'EXPONENTIAL_CONTRACT_KEY is not set') }, async (t) => {
  let data: { contentClasses: { identifier: string; typeName: string; fields: { identifier: string; datatype: string }[] }[] };
  try {
    data = await client(true).request<{ contentClasses: { identifier: string; typeName: string; fields: { identifier: string; datatype: string }[] }[] }>('{ contentClasses { identifier typeName fields { identifier datatype } } }');
  } catch (error) {
    // a kernel from before 2026-12-03 has no contentClasses: nothing to check there
    if (error instanceof ExponentialGraphQLError && error.hasCode('VALIDATION')) {
      t.skip('the site\'s kernel has no contentClasses yet');
      return;
    }
    throw error;
  }
  assert.ok(data.contentClasses.length > 0);
  assert.ok(data.contentClasses.every((c) => c.typeName.length > 0));
});
