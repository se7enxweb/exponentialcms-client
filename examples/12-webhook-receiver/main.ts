// A complete webhook route: verify, drop duplicates, purge the event's cache tags, answer.
import assert from 'node:assert/strict';
import { createWebhookReceiver, sdkEventName, signWebhook, tagsForEvent, webhookResponse, type ContentEvent } from '@exponentialcms/client';
import { show } from '../_mock/site.js';

const secret = 'the-signing-secret';
const purged: string[][] = [];
const receive = createWebhookReceiver({
  secret,
  tagPrefix: 'site:',
  invalidate: (tags) => {
    purged.push(tags);
  },
  onEvent: (event, info) => show(`${info.name} (${event.event}) for object ${event.objectId ?? '-'}: purged ${info.tags.join(' ')}`),
});

// What a framework route does with it (Next.js, Nuxt, Astro, Hono, Workers ... all hand you a Web Request):
async function POST(request: Request): Promise<Response> {
  return webhookResponse(await receive(request));
}

async function delivery(event: ContentEvent, deliveryId: string): Promise<Request> {
  const body = JSON.stringify({ data: { contentEvent: event }, extensions: { schema: 'exp-graphql-webhook/1', webhook: 'front', delivery: deliveryId, attempt: 1 } });
  const timestamp = String(Math.floor(Date.now() / 1000));
  return new Request('https://front.example.com/api/revalidate', {
    method: 'POST',
    body,
    headers: {
      'Content-Type': 'application/json',
      'X-Exponential-Event': event.event,
      'X-Exponential-Delivery': deliveryId,
      'X-Exponential-Timestamp': timestamp,
      'X-Exponential-Signature': await signWebhook(secret, timestamp, body),
    },
  });
}

const moved: ContentEvent = { id: 'e1', event: 'move', time: '2026-10-30T09:15:02Z', objectId: 312, nodeIds: [868], oldParentNodeId: 556, newParentNodeId: 557 };
const first = await POST(await delivery(moved, 'd1'));
assert.equal(first.status, 204);
assert.deepEqual(purged[0], ['site:c312', 'site:l868', 'site:pl556', 'site:l556', 'site:p556', 'site:pl557', 'site:l557', 'site:p557', 'site:dq']);

// at-least-once delivery: the same delivery id again is answered 200 and purges nothing
const again = await POST(await delivery(moved, 'd1'));
assert.equal(again.status, 200);
assert.equal(purged.length, 1);

// a forged request
const forged = await POST(new Request('https://front.example.com/api/revalidate', { method: 'POST', body: '{}', headers: { 'X-Exponential-Timestamp': '1', 'X-Exponential-Signature': 'sha256=00' } }));
assert.equal(forged.status, 401);
assert.equal(await forged.text(), 'stale_timestamp');

// the building blocks on their own
assert.equal(sdkEventName('update'), 'content.published');
assert.equal(sdkEventName('shop.order.paid'), 'shop.order.paid');
assert.deepEqual(tagsForEvent({ event: 'clear' }), ['ez-all']);
assert.deepEqual(tagsForEvent({ objectId: 5, mainNodeId: 7, parentNodeIds: [2] }), ['c5', 'l7', 'pl2', 'l2', 'p2']);
