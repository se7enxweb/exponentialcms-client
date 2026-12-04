// Subscriptions over Server-Sent Events: follow events, resume with Last-Event-ID, stop with a signal.
import assert from 'node:assert/strict';
import { apiKey, createClient, readEventStream } from '@exponentialcms/client';
import { mockSite, show } from '../_mock/site.js';

let streams = 0;
const site = mockSite({
  operations: {
    NewArticles: (request) => {
      streams++;
      // the first stream ends after one event (as the server ends a stream after SubscriptionMaxDuration);
      // the client opens it again and the second stream continues after Last-Event-ID
      if (streams === 1) {
        return { events: [{ id: '4.100', data: { data: { contentPublished: { objectId: 312, event: 'publish' } } } }] };
      }
      assert.equal(request.headers.get('Last-Event-ID'), '4.100');
      return {
        events: [
          { id: '4.101', data: { data: { contentPublished: { objectId: 313, event: 'update' } } } },
          { event: 'complete' },
        ],
      };
    },
  },
});
const client = createClient({ url: 'https://demo.example.com', auth: apiKey('expk_1_secret'), fetch: site.fetch, retry: { baseDelayMs: 1 } });

const seen: number[] = [];
let last: string | undefined;
for await (const event of client.subscribe<{ contentPublished: { objectId: number; event: string } }>(
  'subscription NewArticles { contentPublished(classes: ["ng_article"]) { objectId event } }',
)) {
  seen.push(event.data.contentPublished.objectId);
  last = event.id;
}
show('objects', seen, 'resume after', last);
assert.deepEqual(seen, [312, 313]);
assert.equal(last, '4.101');
assert.equal(site.requests[0]?.url.pathname, '/api/graphql/subscribe');
assert.equal(site.requests[0]?.headers.get('Accept'), 'text/event-stream');

// Stopping: an AbortSignal, or break out of the loop.
const controller = new AbortController();
controller.abort();
for await (const event of client.subscribe('subscription NewArticles { contentPublished { objectId } }', undefined, { signal: controller.signal })) {
  assert.fail(`no event after an abort, got ${String(event.id)}`);
}

// The parser on its own, for a stream you opened yourself:
const body = new Response('event: next\nid: 7\ndata: {"a":1}\n\n: heartbeat\n\n').body;
assert.ok(body);
for await (const sse of readEventStream(body)) {
  assert.deepEqual(sse, { event: 'next', data: '{"a":1}', id: '7' });
}
