import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  apiKey,
  bearerToken,
  createClient,
  endpointOf,
  ExponentialAbortError,
  ExponentialGraphQLError,
  ExponentialHttpError,
  ExponentialNetworkError,
  ExponentialRateLimitError,
  ExponentialShieldChallengeError,
  ExponentialTimeoutError,
  gql,
  isMutationDocument,
  type FetchLike,
} from '../src/index.js';

interface Call {
  url: string;
  init: RequestInit;
}

type Reply = Response | (() => Response) | Error;

/** A fetch that answers from a list and records the requests. */
function fakeFetch(replies: Reply[]): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, init });
    const reply = replies.shift();
    if (reply === undefined) {
      throw new Error('no more replies');
    }
    if (reply instanceof Error) {
      throw reply;
    }
    return typeof reply === 'function' ? reply() : reply;
  };
  return { fetch, calls };
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

const fast = { attempts: 3, baseDelayMs: 1, maxDelayMs: 50 };

test('endpointOf accepts the site or the end point', () => {
  assert.equal(endpointOf('https://example.com'), 'https://example.com/api/graphql');
  assert.equal(endpointOf('https://example.com/'), 'https://example.com/api/graphql');
  assert.equal(endpointOf('https://example.com/api/graphql/'), 'https://example.com/api/graphql');
});

test('isMutationDocument reads the first operation', () => {
  assert.equal(isMutationDocument('{ node(id: 2) { name } }'), false);
  assert.equal(isMutationDocument('query Q { a }'), false);
  assert.equal(isMutationDocument('# a comment\nmutation M { publishDraft(id: 1, version: 2) { status } }'), true);
  assert.equal(isMutationDocument('fragment F on Content { name }\nmutation { a }'), true);
  assert.equal(isMutationDocument('fragment F on S { query }\nmutation M { a }'), true, 'a field named query in a fragment');
  assert.equal(isMutationDocument('query Q($s: String = "mutation") { a(s: $s) }'), false);
  assert.equal(isMutationDocument('{ mutationCount }'), false);
});

test('a query sends the siteaccess, the key and the language, and returns data with its headers', async () => {
  const { fetch, calls } = fakeFetch([
    json({ data: { node: { name: 'Home' } }, extensions: { schemaHash: 'abc' } }, 200, {
      'X-Exponential-Cache-Tags': 'ez-all c1 l2 pl1 p2',
      'X-GraphQL-Schema': 'abc123def456',
      'X-Request-Id': '0123456789abcdef',
      'X-RateLimit-Limit': '600',
      'X-RateLimit-Remaining': '599',
      'X-RateLimit-Reset': '60',
    }),
  ]);
  const client = createClient({ url: 'https://example.com', siteaccess: 'site', auth: apiKey('expk_1_secret'), acceptLanguage: 'de-DE', fetch });
  const query = gql<{ node: { name: string } | null }>`{ node(id: 2) { name } }`;
  const result = await client.execute(query);
  assert.equal(result.data.node?.name, 'Home');
  assert.deepEqual(result.cacheTags, ['ez-all', 'c1', 'l2', 'pl1', 'p2']);
  assert.equal(result.schemaHash, 'abc123def456');
  assert.equal(result.requestId, '0123456789abcdef');
  assert.deepEqual(result.rateLimit, { limit: 600, remaining: 599, resetSeconds: 60 });
  const call = calls[0];
  assert.ok(call);
  assert.equal(call.url, 'https://example.com/api/graphql');
  assert.equal(call.init.method, 'POST');
  const headers = call.init.headers as Record<string, string>;
  assert.equal(headers['X-Siteaccess'], 'site');
  assert.equal(headers['Authorization'], 'Bearer expk_1_secret');
  assert.equal(headers['Accept-Language'], 'de-DE');
  assert.deepEqual(JSON.parse(String(call.init.body)), { query: '{ node(id: 2) { name } }' });
});

test('errors are thrown with their codes, or returned with allowPartial', async () => {
  const answer = { data: { node: null }, errors: [{ message: 'No.', extensions: { code: 'FORBIDDEN', requestId: 'r' } }] };
  const { fetch } = fakeFetch([json(answer), json(answer)]);
  const client = createClient({ url: 'https://example.com', fetch, retry: fast });
  await assert.rejects(client.request('{ node(id: 5) { name } }'), (error: unknown) => {
    assert.ok(error instanceof ExponentialGraphQLError);
    assert.deepEqual(error.codes, ['FORBIDDEN']);
    assert.ok(error.hasCode('FORBIDDEN'));
    assert.deepEqual(error.data, { node: null });
    return true;
  });
  const partial = await client.execute('{ node(id: 5) { name } }', undefined, { allowPartial: true });
  assert.equal(partial.errors?.[0]?.extensions?.code, 'FORBIDDEN');
});

test('a 429 with Retry-After is retried after the wait it names, a query only', async () => {
  const { fetch, calls } = fakeFetch([
    json({ errors: [{ message: 'Too many', extensions: { code: 'RATE_LIMITED' } }] }, 429, { 'Retry-After': '0' }),
    json({ data: { a: 1 } }),
  ]);
  const client = createClient({ url: 'https://example.com', fetch, retry: fast });
  assert.deepEqual(await client.request('{ a }'), { a: 1 });
  assert.equal(calls.length, 2);

  const mutation = fakeFetch([json({ errors: [{ message: 'Too many' }] }, 429, { 'Retry-After': '0' }), json({ data: { a: 1 } })]);
  const writer = createClient({ url: 'https://example.com', fetch: mutation.fetch, retry: fast });
  await assert.rejects(writer.request('mutation { a }'), ExponentialRateLimitError);
  assert.equal(mutation.calls.length, 1, 'a mutation is never sent twice');
});

test('a Retry-After longer than maxDelayMs is thrown, not waited for', async () => {
  const { fetch, calls } = fakeFetch([json({}, 429, { 'Retry-After': '3600' })]);
  const client = createClient({ url: 'https://example.com', fetch, retry: fast });
  await assert.rejects(client.request('{ a }'), (error: unknown) => error instanceof ExponentialRateLimitError && error.retryAfterMs === 3_600_000);
  assert.equal(calls.length, 1);
});

test('the request shield check is reported, never retried', async () => {
  const { fetch, calls } = fakeFetch([json({ challenge: true }, 429, { 'Request-Shield-Challenge': '1' })]);
  const client = createClient({ url: 'https://example.com', fetch, retry: fast });
  await assert.rejects(client.request('{ a }'), ExponentialShieldChallengeError);
  assert.equal(calls.length, 1);
});

test('503 and network errors are retried, then thrown', async () => {
  const { fetch, calls } = fakeFetch([new Response('busy', { status: 503 }), new TypeError('fetch failed'), json({ data: { ok: true } })]);
  const client = createClient({ url: 'https://example.com', fetch, retry: fast });
  assert.deepEqual(await client.request('{ ok }'), { ok: true });
  assert.equal(calls.length, 3);

  const failing = fakeFetch([new TypeError('down'), new TypeError('down'), new TypeError('down')]);
  const offline = createClient({ url: 'https://example.com', fetch: failing.fetch, retry: fast });
  await assert.rejects(offline.request('{ ok }'), ExponentialNetworkError);
  assert.equal(failing.calls.length, 3);

  const notFound = fakeFetch([new Response('<html>', { status: 404 })]);
  await assert.rejects(createClient({ url: 'https://example.com', fetch: notFound.fetch, retry: fast }).request('{ ok }'), ExponentialHttpError);
  assert.equal(notFound.calls.length, 1, 'a 404 is final');
});

test('a slow answer times out', async () => {
  const fetch: FetchLike = (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    });
  const client = createClient({ url: 'https://example.com', fetch, timeoutMs: 20, retry: false });
  await assert.rejects(client.request('{ a }'), ExponentialTimeoutError);
});

test('an aborted request is reported as aborted', async () => {
  const fetch: FetchLike = (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    });
  const client = createClient({ url: 'https://example.com', fetch, retry: false });
  const controller = new AbortController();
  const pending = client.request('{ a }', undefined, { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, ExponentialAbortError);
});

test('a 401 refreshes the token once', async () => {
  let token = 'old';
  let refreshed = 0;
  const { fetch, calls } = fakeFetch([json({ errors: [{ message: 'expired' }] }, 401), json({ data: { a: 1 } })]);
  const client = createClient({
    url: 'https://example.com',
    fetch,
    retry: false,
    auth: bearerToken(
      () => token,
      () => {
        refreshed++;
        token = 'new';
        return true;
      },
    ),
  });
  assert.deepEqual(await client.request('{ a }'), { a: 1 });
  assert.equal(refreshed, 1);
  assert.equal((calls[1]?.init.headers as Record<string, string>)['Authorization'], 'Bearer new');
});

test('a persisted query is a GET with its id and variables', async () => {
  const { fetch, calls } = fakeFetch([json({ data: { articles: [] } }, 200, { 'X-GraphQL-Cache': 'HIT' })]);
  const client = createClient({ url: 'https://example.com', fetch });
  const result = await client.persisted('articles', { limit: 5 });
  assert.equal(result.cacheState, 'HIT');
  const url = new URL(calls[0]?.url ?? '');
  assert.equal(url.pathname, '/api/graphql');
  assert.equal(url.searchParams.get('id'), 'articles');
  assert.equal(url.searchParams.get('variables'), '{"limit":5}');
  assert.equal(calls[0]?.init.method, 'GET');
});

test('middleware sees each request and answer', async () => {
  const seen: string[] = [];
  const { fetch } = fakeFetch([json({ data: { a: 1 } })]);
  const client = createClient({
    url: 'https://example.com',
    fetch,
    middleware: [
      {
        onRequest: (context) => {
          context.headers['traceparent'] = '00-1-2-01';
          seen.push(`request ${context.method}`);
        },
        onResponse: (context) => {
          seen.push(`response ${context.status} ${context.request.headers['traceparent'] ?? ''}`);
        },
      },
    ],
  });
  await client.request('{ a }');
  assert.deepEqual(seen, ['request POST', 'response 200 00-1-2-01']);
});

test('meta reaches every middleware hook and is never sent', async () => {
  const seen: unknown[] = [];
  const { fetch, calls } = fakeFetch([json({ data: { a: 1 } }), json({ data: { a: 1 } })]);
  const client = createClient({
    url: 'https://example.com',
    fetch,
    middleware: [
      {
        onRequest: (context) => {
          seen.push(['request', context.meta]);
        },
        onResponse: (context) => {
          seen.push(['response', context.meta, context.request.meta]);
        },
      },
    ],
  });
  const meta = { component: 'ArticleList', label: 'news' };
  await client.request('{ a }', undefined, { meta });
  assert.deepEqual(seen, [['request', meta], ['response', meta, meta]]);
  assert.ok(!String(calls[0]?.init.body).includes('ArticleList'));
  assert.ok(!JSON.stringify(calls[0]?.init.headers).includes('ArticleList'));
  await client.request('{ a }', undefined, { meta, method: 'GET' });
  assert.ok(!(calls[1]?.url ?? '').includes('ArticleList'));
});

test('a request without meta gives middleware none, and a hook cannot change the caller\'s meta', async () => {
  const seen: unknown[] = [];
  const { fetch } = fakeFetch([json({ data: { a: 1 } }), json({ data: { a: 1 } })]);
  const client = createClient({
    url: 'https://example.com',
    fetch,
    middleware: [{ onRequest: (context) => { seen.push(context.meta); } }],
  });
  await client.request('{ a }');
  assert.deepEqual(seen, [undefined]);
  const meta = { component: 'A' };
  await client.request('{ a }', undefined, { meta });
  assert.ok(Object.isFrozen(seen[1]));
  assert.notEqual(seen[1], meta);
  assert.deepEqual(seen[1], meta);
});

test('apiKey refuses what is not a key', () => {
  assert.throws(() => apiKey('secret'), TypeError);
});

test('with() makes a client for another siteaccess', async () => {
  const { fetch, calls } = fakeFetch([json({ data: {} })]);
  const client = createClient({ url: 'https://example.com', siteaccess: 'site', fetch }).with({ siteaccess: 'ger' });
  await client.request('{ a }');
  assert.equal((calls[0]?.init.headers as Record<string, string>)['X-Siteaccess'], 'ger');
});

test('files in the variables go out as a multipart request', async () => {
  const { fetch, calls } = fakeFetch([json({ data: { m0: { status: 'PUBLISHED' } } })]);
  const client = createClient({ url: 'https://example.com', fetch });
  const file = new File([new Uint8Array([1, 2, 3])], 'harbour.jpg', { type: 'image/jpeg' });
  await client.request('mutation ($f: Upload!, $fields: [FieldInput!]!) { a }', { f: file, fields: [{ identifier: 'image', upload: file }, { identifier: 'name', value: 'x' }] });
  const init = calls[0]?.init;
  assert.ok(init?.body instanceof FormData);
  const headers = init.headers as Record<string, string>;
  assert.equal(headers['Content-Type'], undefined, 'fetch sets the boundary');
  const form = init.body as FormData;
  assert.deepEqual(JSON.parse(String(form.get('operations'))).variables, { f: null, fields: [{ identifier: 'image', upload: null }, { identifier: 'name', value: 'x' }] });
  assert.deepEqual(JSON.parse(String(form.get('map'))), { 0: ['variables.f'], 1: ['variables.fields.0.upload'] });
  const sent = form.get('0') as File;
  assert.equal(sent.name, 'harbour.jpg');
  assert.equal(sent.size, 3);
});

test('a request without files stays JSON, a date keeps its JSON form', async () => {
  const { fetch, calls } = fakeFetch([json({ data: {} })]);
  const when = new Date('2026-12-03T10:00:00Z');
  await createClient({ url: 'https://example.com', fetch }).request('mutation ($d: String) { a }', { d: when as unknown as string });
  assert.equal(typeof calls[0]?.init.body, 'string');
  assert.equal(JSON.parse(String(calls[0]?.init.body)).variables.d, '2026-12-03T10:00:00.000Z');
});

test('options.fetch is called as a plain function, never with the client as this (workerd refuses that)', async () => {
  const seen: unknown[] = [];
  const strictFetch = function (this: unknown, input: string, init: RequestInit): Promise<Response> {
    seen.push(this);
    assert.ok(input && init);
    return Promise.resolve(new Response(JSON.stringify({ data: { ok: true } }), { headers: { 'Content-Type': 'application/json' } }));
  };
  const client = createClient({ url: 'https://www.example.com', fetch: strictFetch });
  await client.request('{ ok }');
  assert.deepEqual(seen, [undefined]);
});

test('readEventStream yields nothing after its signal aborts, even from a chunk that holds several events', async () => {
  const { readEventStream } = await import('../src/index.js');
  const controller = new AbortController();
  const body = new Response('id: 1\nevent: next\ndata: {}\n\nid: 2\nevent: next\ndata: {}\n\nid: 3\nevent: next\ndata: {}\n\n').body;
  assert.ok(body);
  const ids: (string | undefined)[] = [];
  for await (const event of readEventStream(body, controller.signal)) {
    ids.push(event.id);
    controller.abort();
  }
  assert.deepEqual(ids, ['1']);
});
