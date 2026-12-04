// Every error the client throws, how to tell them apart, and partial answers.
import assert from 'node:assert/strict';
import {
  createClient,
  ExponentialError,
  ExponentialGraphQLError,
  ExponentialHttpError,
  ExponentialInvalidResponseError,
  ExponentialRateLimitError,
  ExponentialShieldChallengeError,
  gql,
} from '@exponentialcms/client';
import { mockSite, show } from '../_mock/site.js';

const site = mockSite({
  operations: {
    Missing: () => ({ data: { node: null }, errors: [{ message: 'node needs exactly one of id, remoteId, path and urlAlias.', path: ['node'], extensions: { code: 'BAD_USER_INPUT' } }] }),
    Partial: () => ({ data: { a: { name: 'Home' }, b: null }, errors: [{ message: 'Not allowed', path: ['b'], extensions: { code: 'FORBIDDEN' } }] }),
    Limited: () => ({ status: 429, headers: { 'Retry-After': '30' }, errors: [{ message: 'Too many requests', extensions: { code: 'RATE_LIMITED' } }] }),
    Shield: () => ({ status: 429, headers: { 'Request-Shield-Challenge': 'js' }, text: '<html>checking your browser</html>' }),
    Gateway: () => ({ status: 502, text: '<html>Bad gateway</html>' }),
    NotGraphQL: () => ({ status: 200, text: '<html>a login page</html>' }),
  },
});
const client = createClient({ url: 'https://demo.example.com', fetch: site.fetch, retry: false });

async function failure(operation: string): Promise<ExponentialError> {
  try {
    await client.request(gql`query ${operation} { x }`);
  } catch (error) {
    assert.ok(error instanceof ExponentialError);
    return error;
  }
  throw new Error('expected a failure');
}

const bad = await failure('Missing');
assert.ok(bad instanceof ExponentialGraphQLError);
assert.equal(bad.hasCode('BAD_USER_INPUT'), true);
assert.deepEqual(bad.codes, ['BAD_USER_INPUT']);
assert.match(bad.requestId ?? '', /^[0-9a-f]{16}$/);
show(bad.kind, bad.codes, bad.message);

const limited = await failure('Limited');
assert.ok(limited instanceof ExponentialRateLimitError);
assert.equal(limited.retryAfterMs, 30_000);

const shield = await failure('Shield');
assert.ok(shield instanceof ExponentialShieldChallengeError);
assert.equal(shield.kind, 'shield-challenge');

const gateway = await failure('Gateway');
assert.ok(gateway instanceof ExponentialHttpError);
assert.equal(gateway.status, 502);
assert.match(gateway.body, /Bad gateway/);

const html = await failure('NotGraphQL');
assert.ok(html instanceof ExponentialInvalidResponseError);

// allowPartial: keep what the server could answer, and read the errors yourself
const partial = await client.execute<{ a: { name: string } | null; b: unknown }>(gql`query Partial { a: node(id: 2) { name } b: node(id: 5) { name } }`, undefined, {
  allowPartial: true,
});
show('partial', partial.data, partial.errors?.map((e) => e.extensions?.code));
assert.equal(partial.data.a?.name, 'Home');
assert.equal(partial.errors?.[0]?.extensions?.code, 'FORBIDDEN');

// One switch over kind covers every case without importing every class:
const describe = (e: ExponentialError): string => {
  switch (e.kind) {
    case 'graphql': return 'the query was answered with errors';
    case 'rate-limited': return 'slow down';
    case 'shield-challenge': return 'exempt /api/** from the browser check';
    case 'http': return `HTTP ${e.status}`;
    case 'network': case 'timeout': case 'aborted': return 'no answer';
    case 'invalid-response': return 'not a GraphQL answer';
  }
};
assert.equal(describe(limited), 'slow down');
