import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  backoffDelay,
  createClient,
  parseCacheTags,
  parseRetryAfter,
  readEventStream,
  sdkEventName,
  signWebhook,
  tagsForEvent,
  verifyWebhook,
  type FetchLike,
} from '../src/index.js';
import { resolveRetryOptions } from '../src/retry.js';

test('parseRetryAfter reads seconds and HTTP dates', () => {
  assert.equal(parseRetryAfter('120'), 120_000);
  assert.equal(parseRetryAfter(' 0 '), 0);
  const now = Date.parse('2026-12-03T10:00:00Z');
  assert.equal(parseRetryAfter('Thu, 03 Dec 2026 10:00:30 GMT', now), 30_000);
  assert.equal(parseRetryAfter('soon'), undefined);
  assert.equal(parseRetryAfter(null), undefined);
});

test('backoffDelay grows exponentially under its cap, with jitter', () => {
  const options = resolveRetryOptions({ baseDelayMs: 100, maxDelayMs: 1000 });
  assert.equal(backoffDelay(1, options, () => 1), 100);
  assert.equal(backoffDelay(3, options, () => 1), 400);
  assert.equal(backoffDelay(10, options, () => 1), 1000);
  assert.equal(backoffDelay(3, options, () => 0), 0);
  assert.equal(resolveRetryOptions(false).attempts, 1);
});

test('parseCacheTags keeps tags only, once each', () => {
  assert.deepEqual(parseCacheTags('ez-all c1 l2 c1, pl1 BAD x;y p2'), ['ez-all', 'c1', 'l2', 'pl1', 'p2']);
  assert.deepEqual(parseCacheTags(null), []);
});

test('tagsForEvent names the object, its nodes, their parents, the paths and search answers', () => {
  assert.deepEqual(
    tagsForEvent({ event: 'publish', objectId: 312, nodeIds: [868], mainNodeId: 868, parentNodeIds: [556] }).sort(),
    ['c312', 'dq', 'l556', 'l868', 'p556', 'pl556'],
  );
  assert.deepEqual(tagsForEvent({ event: 'move', objectId: 5, nodeIds: [9], oldParentNodeId: 2, newParentNodeId: 3 }).sort(), [
    'c5',
    'dq',
    'l2',
    'l3',
    'l9',
    'p2',
    'p3',
    'pl2',
    'pl3',
  ]);
  // the ancestors of a path purge the lists deeper than the children
  assert.ok(tagsForEvent({ event: 'update', objectId: 7, pathStrings: ['/1/2/89/92/107/'] }).includes('p89'));
  assert.ok(!tagsForEvent({ event: 'update', objectId: 7, pathStrings: ['/1/2/107/'] }).includes('p1'), 'never the top node');
  // the server's own tags come first, and only well-formed ones
  assert.deepEqual(tagsForEvent({ event: 'trash', objectId: 7, purgeTags: ['c7', 'p2', 'dq', '<b>'] }).sort(), ['c7', 'dq', 'p2']);
  assert.deepEqual(tagsForEvent({ event: 'mutation', objectIds: [8, 9] }).sort(), ['c8', 'c9', 'dq']);
  assert.deepEqual(tagsForEvent({ event: 'clear' }), ['ez-all']);
  assert.deepEqual(tagsForEvent({ event: 'ping' }), []);
  assert.deepEqual(tagsForEvent({ event: 'shop.order.paid', objectId: 5 }), ['c5'], 'a package kind: its object, no dq');
});

test('sdkEventName maps the kinds of the journal', () => {
  assert.equal(sdkEventName('publish'), 'content.published');
  assert.equal(sdkEventName('update'), 'content.published');
  assert.equal(sdkEventName('move'), 'node.moved');
  assert.equal(sdkEventName('hide'), 'node.hidden');
  assert.equal(sdkEventName('trash'), 'node.deleted');
  assert.equal(sdkEventName('delete'), 'node.deleted');
  assert.equal(sdkEventName('clear'), 'cache.cleared');
  assert.equal(sdkEventName('shop.order.paid'), 'shop.order.paid');
  assert.equal(sdkEventName('toString'), 'toString', 'no prototype key is a kind');
});

test('a webhook signature is the server\'s HMAC-SHA-256 over timestamp.body', async () => {
  const secret = 'f3c1d2';
  const body = '{"data":{"contentEvent":{"id":"1","event":"publish"}}}';
  const timestamp = '1764756000';
  const expected = 'sha256=' + createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  assert.equal(await signWebhook(secret, timestamp, body), expected);
  const now = 1764756000 * 1000 + 10_000;
  assert.deepEqual(await verifyWebhook({ secret, timestamp, signature: expected, body, now }), { ok: true });
  assert.deepEqual(await verifyWebhook({ secret, timestamp, signature: expected, body: new TextEncoder().encode(body), now }), { ok: true });
  assert.deepEqual(await verifyWebhook({ secret, timestamp, signature: expected, body: body + ' ', now }), { ok: false, reason: 'bad_signature' });
  assert.deepEqual(await verifyWebhook({ secret, timestamp, signature: expected, body, now: now + 600_000 }), { ok: false, reason: 'stale_timestamp' });
  assert.deepEqual(await verifyWebhook({ secret, timestamp: 'x', signature: expected, body, now }), { ok: false, reason: 'stale_timestamp' });
  assert.deepEqual(await verifyWebhook({ secret, timestamp, signature: undefined, body, now }), { ok: false, reason: 'missing' });
});

function stream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

test('readEventStream splits events, joins data lines and skips comments', async () => {
  const events = [];
  for await (const event of readEventStream(stream([': subscribed\n\nevent: next\nid: 4.1\nda', 'ta: {"a":\ndata: 1}\n\n: heartbeat\r\n\r\nevent: complete\ndata:\n\n']))) {
    events.push(event);
  }
  assert.deepEqual(events, [
    { event: 'next', data: '{"a":\n1}', id: '4.1' },
    { event: 'complete', data: '', id: '4.1' },
  ]);
});

test('subscribe yields events and reconnects with Last-Event-ID', async () => {
  const requests: Record<string, string>[] = [];
  const bodies = [
    'event: next\nid: 1.1\ndata: {"data":{"contentPublished":{"objectId":1}}}\n\n',
    'event: next\nid: 1.2\ndata: {"data":{"contentPublished":{"objectId":2}}}\n\nevent: complete\ndata:\n\n',
  ];
  const fetch: FetchLike = async (_url, init) => {
    requests.push(init.headers as Record<string, string>);
    return new Response(stream([bodies.shift() ?? '']), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  };
  const client = createClient({ url: 'https://example.com', fetch });
  const ids: number[] = [];
  for await (const event of client.subscribe<{ contentPublished: { objectId: number } }>('subscription { contentPublished { objectId } }')) {
    ids.push(event.data.contentPublished.objectId);
  }
  assert.deepEqual(ids, [1, 2]);
  assert.equal(requests.length, 2);
  assert.equal(requests[0]?.['Last-Event-ID'], undefined);
  assert.equal(requests[1]?.['Last-Event-ID'], '1.1');
  assert.equal(requests[1]?.['Accept'], 'text/event-stream');
});

test('a stream that ends at once again and again is given up after the retry attempts', async () => {
  let opened = 0;
  const fetch: FetchLike = async () => {
    opened++;
    return new Response(stream([': subscribed\n\n']), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  };
  const client = createClient({ url: 'https://example.com', fetch, retry: { attempts: 3, baseDelayMs: 1, maxDelayMs: 5 } });
  await assert.rejects(async () => {
    for await (const event of client.subscribe('subscription { contentPublished { objectId } }')) {
      void event;
    }
  }, /ended at once/);
  assert.equal(opened, 3);
});

test('a CRLF split between two chunks is one line end', async () => {
  const events = [];
  for await (const event of readEventStream(stream(['event: next\r', '\ndata: {"a":1}\r\n\r\n']))) {
    events.push(event);
  }
  assert.deepEqual(events, [{ event: 'next', data: '{"a":1}', id: undefined }]);
});

test('leaving the loop cancels the body', async () => {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('event: next\ndata: 1\n\n'));
    },
    cancel() {
      cancelled = true;
    },
  });
  for await (const event of readEventStream(body)) {
    void event;
    break;
  }
  assert.equal(cancelled, true);
});

test('a stream that drops in the middle is opened again with Last-Event-ID', async () => {
  const headers: Record<string, string>[] = [];
  let n = 0;
  const fetch: FetchLike = async (_url, init) => {
    headers.push(init.headers as Record<string, string>);
    n++;
    if (n === 1) {
      const encoder = new TextEncoder();
      let pulls = 0;
      return new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            if (pulls++ === 0) {
              controller.enqueue(encoder.encode('event: next\nid: 7.1\ndata: {"data":{"x":1}}\n\n'));
            } else {
              controller.error(new TypeError('terminated'));
            }
          },
        }),
        { status: 200 },
      );
    }
    return new Response(stream(['event: next\nid: 7.2\ndata: {"data":{"x":2}}\n\nevent: complete\ndata:\n\n']), { status: 200 });
  };
  const client = createClient({ url: 'https://example.com', fetch, retry: { attempts: 3, baseDelayMs: 1, maxDelayMs: 5 } });
  const xs: number[] = [];
  for await (const event of client.subscribe<{ x: number }>('subscription { x }')) {
    xs.push(event.data.x);
  }
  assert.deepEqual(xs, [1, 2]);
  assert.equal(headers[1]?.['Last-Event-ID'], '7.1');
});

test('during a rotation grace period either of two signatures is enough', async () => {
  const fresh = await signWebhook('new', '100', 'b');
  const old = await signWebhook('old', '100', 'b');
  const header = `${fresh}, ${old}`;
  assert.deepEqual(await verifyWebhook({ secret: 'new', timestamp: '100', signature: header, body: 'b', now: 100_000 }), { ok: true });
  assert.deepEqual(await verifyWebhook({ secret: 'old', timestamp: '100', signature: header, body: 'b', now: 100_000 }), { ok: true });
  assert.deepEqual(await verifyWebhook({ secret: 'other', timestamp: '100', signature: header, body: 'b', now: 100_000 }), { ok: false, reason: 'bad_signature' });
});

test('an upper-case signature is the same signature', async () => {
  const sig = await signWebhook('s', '100', 'b');
  assert.deepEqual(await verifyWebhook({ secret: 's', timestamp: '100', signature: sig.toUpperCase().replace('SHA256=', 'sha256='), body: 'b', now: 100_000 }), { ok: true });
});
