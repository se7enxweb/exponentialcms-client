import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCacheTags, BodyTooLargeError, createWebhookReceiver, isPrivateCacheControl, makePrivate, readBodyLimited, signWebhook, webhookResponse } from '../src/index.js';

test('readBodyLimited refuses large bodies, declared or streamed', async () => {
  assert.deepEqual([...(await readBodyLimited(new Request('https://s/', { method: 'POST', body: 'abc' }), 3))], [97, 98, 99]);
  await assert.rejects(readBodyLimited(new Request('https://s/', { method: 'POST', body: 'abcd' }), 3), BodyTooLargeError);
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(new Uint8Array(2));
      c.enqueue(new Uint8Array(2));
      c.close();
    },
  });
  await assert.rejects(readBodyLimited(new Request('https://s/', { method: 'POST', body: stream, duplex: 'half' } as RequestInit), 3), BodyTooLargeError);
  await assert.rejects(readBodyLimited(new Request('https://s/'), Number.NaN), /positive integer/);
  assert.equal((await readBodyLimited(new Request('https://s/'))).byteLength, 0);
});

test('makePrivate removes every CDN cache and tag header and varies on the cookie', () => {
  const h = new Headers({ 'Cache-Control': 'public, max-age=60', 'CDN-Cache-Control': 'max-age=3600', 'Cloudflare-CDN-Cache-Control': 'max-age=1', 'Surrogate-Control': 'x', 'Edge-Control': 'y', 'Cache-Tag': 'c1', Vary: 'Accept-Language' });
  makePrivate(h);
  assert.equal(h.get('Cache-Control'), 'private, no-store');
  for (const n of ['CDN-Cache-Control', 'Cloudflare-CDN-Cache-Control', 'Surrogate-Control', 'Edge-Control', 'Cache-Tag']) assert.equal(h.get(n), null, n);
  assert.equal(h.get('Vary'), 'Accept-Language, Cookie');
  assert.ok(isPrivateCacheControl('Private'));
  assert.ok(!isPrivateCacheControl('public, max-age=1'));
});

test('applyCacheTags merges, never makes an answer more public, and falls back to no-store', () => {
  const h = new Headers();
  assert.equal(applyCacheTags(h, ['c1', 'l2'], { cdn: 'cloudflare' }), 'tagged');
  assert.equal(applyCacheTags(h, ['c3'], { cdn: 'cloudflare' }), 'tagged');
  assert.equal(h.get('Cache-Tag'), 'c1,l2,c3');
  const priv = new Headers({ 'Cache-Control': 'private', 'Cache-Tag': 'c1' });
  assert.equal(applyCacheTags(priv, ['c1'], { cdn: 'cloudflare' }), 'private');
  assert.equal(priv.get('Cache-Tag'), null);
  assert.equal(applyCacheTags(new Headers({ 'Set-Cookie': 'a=1' }), ['c1']), 'private');
  assert.equal(applyCacheTags(new Headers(), ['c1'], { status: 500 }), 'skipped');
  const big = new Headers({ 'Cache-Control': 'no-cache', 'CDN-Cache-Control': 'max-age=3600' });
  assert.equal(applyCacheTags(big, Array.from({ length: 3000 }, (_, i) => `c${i}`), { cdn: 'cloudflare' }), 'overflow');
  assert.equal(big.get('Cache-Control'), 'no-store');
  assert.equal(big.get('CDN-Cache-Control'), null);
  assert.equal(big.get('Cache-Tag'), null);
  // no-store after the overflow: a later query of the page never tags it again
  assert.notEqual(applyCacheTags(big, ['c1'], { cdn: 'cloudflare' }), 'tagged');
  const custom = new Headers();
  assert.equal(applyCacheTags(custom, Array.from({ length: 3000 }, (_, i) => `c${i}`), { cdn: 'cloudflare', overflowCacheControl: 'public, max-age=30' }), 'overflow');
  assert.equal(applyCacheTags(custom, ['c1'], { cdn: 'cloudflare' }), 'overflow');
  assert.equal(custom.get('Cache-Tag'), null);
  assert.equal(big.get('Cache-Tag'), null);
  assert.throws(() => applyCacheTags(new Headers(), ['c1'], { prefix: 'a b' }), /prefix/);
});

test('the receiver verifies the exact bytes and limits the body', async () => {
  const secret = 'k';
  const ts = String(Math.floor(Date.now() / 1000));
  const json = JSON.stringify({ data: { contentEvent: { event: 'publish', objectId: 7 } } });
  const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(json)]); // a BOM is part of what was signed
  const sig = await signWebhook(secret, ts, bytes);
  const seen: string[][] = [];
  const receive = createWebhookReceiver({ secret, invalidate: (t) => void seen.push(t), maxBodyBytes: 10_000 });
  const ok = await receive(new Request('https://s/', { method: 'POST', body: bytes, headers: { 'X-Exponential-Timestamp': ts, 'X-Exponential-Signature': sig } }));
  // the signature over the raw bytes (BOM included) holds; the decoder drops the BOM for the JSON
  assert.equal(ok.status, 204);
  assert.deepEqual(seen, [['c7']]);
  const big = await createWebhookReceiver({ secret, invalidate: () => undefined, maxBodyBytes: 10 })(new Request('https://s/', { method: 'POST', body: json }));
  assert.equal(big.status, 413);
  assert.equal(webhookResponse(big).status, 413);
  assert.throws(() => createWebhookReceiver({ secret, invalidate: () => undefined, maxBodyBytes: Number.NaN }), /maxBodyBytes/);
});
