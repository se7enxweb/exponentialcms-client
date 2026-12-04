import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWebhookReceiver, signWebhook, webhookResponse } from '../src/index.js';

async function request(event: Record<string, unknown>, delivery: string, secret = 's'): Promise<Request> {
  const body = JSON.stringify({ data: { contentEvent: { id: '1', time: 't', ...event } }, extensions: {} });
  const ts = String(Math.floor(Date.now() / 1000));
  return new Request('https://x/hook', {
    method: 'POST',
    body,
    headers: { 'X-Exponential-Timestamp': ts, 'X-Exponential-Signature': await signWebhook(secret, ts, body), 'X-Exponential-Delivery': delivery },
  });
}

test('the receiver hands the tags of an event to the cache, once per delivery', async () => {
  const dropped: string[][] = [];
  let fail = true;
  const receive = createWebhookReceiver({
    secret: 's',
    tagPrefix: 'a:',
    invalidate: (tags) => {
      if (fail) throw new Error('down');
      dropped.push(tags);
    },
  });
  await assert.rejects(receive(await request({ event: 'publish', objectId: 3, nodeIds: [4], parentNodeIds: [2] }, 'd1')), /down/);
  fail = false;
  const ok = await receive(await request({ event: 'publish', objectId: 3, nodeIds: [4], parentNodeIds: [2] }, 'd1'));
  assert.equal(ok.status, 204);
  assert.deepEqual(dropped[0]?.sort(), ['a:c3', 'a:dq', 'a:l2', 'a:l4', 'a:p2', 'a:pl2']);
  assert.deepEqual(await receive(await request({ event: 'publish', objectId: 3 }, 'd1')), { status: 200, duplicate: true });
  assert.deepEqual(await receive(await request({ event: 'publish', objectId: 3 }, 'd2', 'wrong')), { status: 401, reason: 'bad_signature' });
  assert.equal(webhookResponse({ status: 401, reason: 'bad_signature' }).status, 401);
  assert.equal(webhookResponse({ status: 204, tags: [], name: 'x' }).status, 204);
});
