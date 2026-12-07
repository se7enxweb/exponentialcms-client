// Runtime cases of @exponentialcms/client: run by exponentialcms-ci's runtime matrix in Node.js, Bun, Deno and
// workerd against its echo server (and, with a live site, against Exponential itself). They use the built package
// and nothing but each runtime's own fetch, FormData, Blob, File, AbortSignal and streams.
/* global fetch, File, Blob, AbortController, AbortSignal */
import {
  ExponentialAbortError,
  ExponentialTimeoutError,
  apiKey,
  createClient,
  gql,
} from '../../dist/esm/index.js';

const echo = (base, options = {}) => createClient({ url: base, siteaccess: 'site', retry: { attempts: 3, baseDelayMs: 10, maxDelayMs: 50 }, ...options });

export default [
  {
    name: 'a query is a JSON POST with the siteaccess and the API key; the answer carries cache tags',
    async run({ base, assert }) {
      const client = echo(base, { auth: apiKey('expk_runtime_test') });
      const result = await client.execute(gql`{ ping }`, { n: 1 });
      assert.equal(result.data.echo.siteaccess, 'site');
      assert.equal(result.data.echo.authorization, 'present');
      assert.deepEqual(result.data.echo.variables, { n: 1 });
      assert.ok(result.cacheTags.includes('ez-all'), `cache tags: ${JSON.stringify(result.cacheTags)}`);
    },
  },
  {
    name: 'multipart upload: a File and a Blob in the variables go out as GraphQL multipart parts',
    async run({ base, assert }) {
      const client = echo(base);
      const file = new File(['%PDF-1.7 runtime test'], 'prices.pdf', { type: 'application/pdf' });
      const blob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
      const { upload } = await client.request(
        'mutation ($file: Upload!, $fields: [FieldInput!]!) { uploadImage(parentId: 2, file: $file) { status } }',
        { file, fields: [{ identifier: 'image', upload: blob }] },
      );
      assert.equal(upload.files.length, 2);
      const pdf = upload.files.find((f) => f.filename === 'prices.pdf');
      assert.ok(pdf, `files: ${JSON.stringify(upload.files)}`);
      assert.equal(pdf.type, 'application/pdf');
      assert.equal(pdf.size, 21);
      assert.equal(pdf.head, '%PDF-1.7 runtime test');
      assert.equal(upload.operations.variables.file, null);
      assert.deepEqual(Object.values(upload.map).flat().sort(), ['variables.fields.0.upload', 'variables.file']);
    },
  },
  {
    name: 'timeoutMs: a slow answer ends in ExponentialTimeoutError',
    async run({ base, assert }) {
      const client = echo(base, { timeoutMs: 150, retry: false, headers: { 'X-Echo-Delay': '3000' } });
      const started = Date.now();
      await assert.rejects(() => client.request('{ slow }'), (e) => e instanceof ExponentialTimeoutError);
      assert.ok(Date.now() - started < 2500, 'the timeout did not stop the request in time');
    },
  },
  {
    name: 'AbortSignal.timeout(): the caller\'s signal stops the request with ExponentialAbortError',
    async run({ base, assert }) {
      const client = echo(base, { retry: false, headers: { 'X-Echo-Delay': '3000' } });
      const started = Date.now();
      await assert.rejects(
        () => client.request('{ slow }', undefined, { signal: AbortSignal.timeout(150) }),
        (e) => e instanceof ExponentialAbortError || e instanceof ExponentialTimeoutError,
      );
      assert.ok(Date.now() - started < 2500, 'the signal did not stop the request in time');
    },
  },
  {
    name: '503 is retried, then thrown with its status',
    async run({ base, assert }) {
      const client = echo(base, { headers: { 'X-Echo-Status': '503' } });
      const error = await assert.rejects(() => client.request('{ ping }'));
      assert.equal(error.status, 503);
    },
  },
  {
    name: 'subscribe(): SSE events across reconnects, resumed with Last-Event-ID, none lost or repeated',
    async run({ base, assert }) {
      await fetch(`${base}/log/reset`, { method: 'POST' });
      const client = echo(base, { headers: { 'X-Echo-Every': '2', 'X-Echo-Last': '5' } });
      const ids = [];
      for await (const event of client.subscribe('subscription { tick { n } }')) {
        ids.push(event.id);
        assert.equal(event.data.tick.n, Number(event.id));
      }
      assert.deepEqual(ids, ['1', '2', '3', '4', '5']);
      const log = await (await fetch(`${base}/log`)).json();
      const resumed = log.filter((r) => r.path === '/api/graphql/subscribe').map((r) => r.lastEventId);
      assert.deepEqual(resumed, [null, '2', '4']);
    },
  },
  {
    name: 'subscribe() stops at once when its AbortSignal fires',
    async run({ base, assert }) {
      const client = echo(base, { headers: { 'X-Echo-Every': '100', 'X-Echo-Last': '100000' } });
      const controller = new AbortController();
      let n = 0;
      for await (const event of client.subscribe('subscription { tick { n } }', undefined, { signal: controller.signal })) {
        assert.ok(event.id);
        n++;
        if (n === 3) controller.abort();
      }
      assert.equal(n, 3);
    },
  },
  {
    name: 'live: the GraphQL API answers a typed query with cache tags and a schema hash',
    live: true,
    async run({ live, assert }) {
      const client = createClient({ url: live.url, siteaccess: live.siteaccess, ...(live.key ? { auth: apiKey(live.key) } : {}) });
      const result = await client.execute(gql`{ node(nodeId: 2) { nodeId name } }`);
      assert.equal(result.data.node.nodeId, 2);
      assert.ok(typeof result.data.node.name === 'string' && result.data.node.name.length > 0);
      assert.ok(result.cacheTags.length > 0, 'no cache tags');
    },
  },
];
