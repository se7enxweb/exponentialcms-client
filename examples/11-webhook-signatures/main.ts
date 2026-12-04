// Signs and verifies webhook requests: HMAC-SHA-256 over "<timestamp>.<body>", a fresh timestamp, constant-time compare.
import assert from 'node:assert/strict';
import { signWebhook, verifyWebhook, type WebhookPayload } from '@exponentialcms/client';
import { show } from '../_mock/site.js';

const secret = 'the-signing-secret-shown-once-by-exp:graphql:webhooks';
const payload: WebhookPayload = {
  data: { contentEvent: { id: '1761815702120381-5b0c2e7a', event: 'publish', time: '2026-10-30T09:15:02.120Z', objectId: 312, nodeIds: [868], parentNodeIds: [556] } },
  extensions: { schema: 'exp-graphql-webhook/1', webhook: 'front', delivery: '1761815760004112-c41d9e02', attempt: 1 },
};
const body = JSON.stringify(payload);
const timestamp = String(Math.floor(Date.now() / 1000));
const signature = await signWebhook(secret, timestamp, body);
show('X-Exponential-Signature:', signature);
assert.match(signature, /^sha256=[0-9a-f]{64}$/);

// the receiving side: the raw body, exactly as it came
assert.deepEqual(await verifyWebhook({ secret, timestamp, signature, body }), { ok: true });
// bytes work too (and are what you should pass when you have them)
assert.deepEqual(await verifyWebhook({ secret, timestamp, signature, body: new TextEncoder().encode(body) }), { ok: true });

// what is refused
assert.deepEqual(await verifyWebhook({ secret, timestamp, signature: undefined, body }), { ok: false, reason: 'missing' });
assert.deepEqual(await verifyWebhook({ secret, timestamp, signature, body: body.replace('312', '313') }), { ok: false, reason: 'bad_signature' });
assert.deepEqual(await verifyWebhook({ secret: 'another-secret', timestamp, signature, body }), { ok: false, reason: 'bad_signature' });
const sixMinutesLater = Date.now() + 6 * 60 * 1000;
assert.deepEqual(await verifyWebhook({ secret, timestamp, signature, body, now: sixMinutesLater }), { ok: false, reason: 'stale_timestamp' });
// a wider window, when clocks drift (keep it small: it is the replay window)
assert.deepEqual(await verifyWebhook({ secret, timestamp, signature, body, now: sixMinutesLater, toleranceSeconds: 600 }), { ok: true });
