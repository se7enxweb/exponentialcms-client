# Testing with the mock

**What this is.** How to test code that uses `@exponentialcms/client` without a running site: the `fetch` option, the
mock site of the examples, recording requests, simulating every failure, and contract tests against a real test
site. **When to use it.** Unit tests, CI, and trying the package before you have a site.

Quick example, a fake fetch in five lines:

```ts
import { createClient, type FetchLike } from '@exponentialcms/client';

const fetch: FetchLike = async () =>
  new Response(JSON.stringify({ data: { siteaccess: { name: 'site' } } }), { headers: { 'Content-Type': 'application/json' } });
const client = createClient({ url: 'https://test.invalid', fetch });
console.log(await client.request('{ siteaccess { name } }')); // { siteaccess: { name: 'site' } }
```

## The idea

The client never opens a connection itself: it calls the `fetch` you give it (`ClientOptions.fetch`). A test passes a
function that answers like the server. No network, no global patching, no timers to fake.

## The mock site of the examples

[`examples/_mock/site.ts`](../examples/_mock/site.ts) is a ready mock. Copy it into your tests (it is part of the
examples, not of the package). It:

- answers by operation name (or persisted query id) from handlers you give it;
- reads JSON, `GET` and multipart requests the way the server does, and records each one (`requests`);
- sends the headers of a real answer: `X-Request-Id`, `X-GraphQL-Schema`, `X-Exponential-Cache-Tags`;
- puts `requestId` into errors and `extensions` as the server does;
- streams Server-Sent Events for subscriptions;
- honors the request's abort signal like a real `fetch`;
- answers an unknown operation with a `VALIDATION` error, as the server answers an unknown field.

```ts
import { createClient, gql } from '@exponentialcms/client';
import { mockSite } from '../examples/_mock/site.js';

const site = mockSite({
  operations: {
    Article: (req) => ({
      data: { node: { name: `Article ${String(req.variables?.['id'])}` } },
      cacheTags: ['ez-all', 'c312', 'l868'],
    }),
  },
});
const client = createClient({ url: 'https://test.invalid', fetch: site.fetch });
const result = await client.execute(gql<{ node: { name: string } }>`query Article($id: Int!) { node(id: $id) { name } }`, { id: 868 });
// result.data.node.name === 'Article 868', result.cacheTags includes 'c312', site.requests.length === 1
```

## Simulating failures

| To test | Handler returns |
|---|---|
| a GraphQL error | `{ errors: [{ message: 'x', extensions: { code: 'FORBIDDEN' } }] }` |
| partial data | `{ data: { a: 1, b: null }, errors: [{ message: 'x', path: ['b'] }] }` |
| a rate limit | `{ status: 429, headers: { 'Retry-After': '2' }, errors: [{ message: 'x', extensions: { code: 'RATE_LIMITED' } }] }` |
| the request shield | `{ status: 429, headers: { 'Request-Shield-Challenge': 'js' }, text: '<html>' }` |
| a proxy error | `{ status: 502, text: 'Bad gateway' }` |
| a login page instead of the API | `{ status: 200, text: '<html>' }` |
| a network failure | `{ fail: new TypeError('fetch failed') }` |
| a slow server (timeouts) | a handler returning a promise that resolves later |
| a 401 then success | a handler that checks `request.headers.get('Authorization')` |
| a subscription | `{ events: [{ id: '1', data: { data: { ... } } }, { event: 'complete' }] }` |

Make retries fast in tests: `retry: { baseDelayMs: 1, maxDelayMs: 50 }`, or `retry: false` to see the first failure.

## Testing webhook routes

Sign a body with `signWebhook()` and send it to your route as a `Request`:

```ts
import { signWebhook } from '@exponentialcms/client';

async function signedRequest(body: string, secret: string): Promise<Request> {
  const timestamp = String(Math.floor(Date.now() / 1000));
  return new Request('https://front.test/api/revalidate', {
    method: 'POST',
    body,
    headers: {
      'X-Exponential-Timestamp': timestamp,
      'X-Exponential-Signature': await signWebhook(secret, timestamp, body),
      'X-Exponential-Delivery': crypto.randomUUID(),
    },
  });
}
```

Test the refusals too: a wrong secret, an old timestamp (`verifyWebhook({ ..., now })`), a missing header, a body
over the limit, the same delivery twice.

## Testing middleware and headers

`site.requests[n].headers` holds what was sent: assert `X-Siteaccess`, `Authorization` (without printing it),
`Accept-Language`, your trace headers.

## A test runner example

The package's own tests use `node:test`; any runner works (Vitest, Jest, Bun's, Deno's):

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient, ExponentialGraphQLError } from '@exponentialcms/client';
import { mockSite } from '../examples/_mock/site.js';

test('a forbidden mutation is reported with its code', async () => {
  const site = mockSite({ operations: { Publish: () => ({ errors: [{ message: 'no', extensions: { code: 'FORBIDDEN' } }] }) } });
  const client = createClient({ url: 'https://test.invalid', fetch: site.fetch });
  await assert.rejects(
    client.request('mutation Publish { publishDraft(id: 1, version: 2) { status } }'),
    (error) => error instanceof ExponentialGraphQLError && error.hasCode('FORBIDDEN'),
  );
});
```

## Contract tests against a real site

A mock only knows what you told it. Run a few tests against a **test** site too (never production): the package does
this in CI against a demo site in a container (`scripts/demo-site.sh`, `npm run test:contract`).

```bash
EXPONENTIAL_CONTRACT_URL=https://demo.example.com EXPONENTIAL_CONTRACT_KEY=expk_... npm run test:contract
```

Good contract tests check what the mock cannot: that your queries validate against the real schema, that the key has
the scopes you need, that CORS exposes the headers you read.

## Limits of the mock

- It does not validate queries against a schema; a typo in a field name passes. Use codegen types and a contract
  test.
- It does not enforce policies, rate limits or complexity limits unless your handler does.
- Its cache tags are whatever your handler says.
