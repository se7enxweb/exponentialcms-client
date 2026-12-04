// The whole loop: cache answers by their cache tags, then purge exactly what a webhook event concerns.
import assert from 'node:assert/strict';
import { createClient, createWebhookReceiver, gql, signWebhook, type ClientResult } from '@exponentialcms/client';
import { mockSite, show } from '../_mock/site.js';

// A tiny tag-aware cache (in production: Next.js revalidateTag, a KV store, a CDN purge API ...).
class TagCache {
  private entries = new Map<string, { value: unknown; tags: Set<string> }>();
  set(key: string, value: unknown, tags: string[]): void {
    this.entries.set(key, { value, tags: new Set(tags) });
  }
  get<T>(key: string): T | undefined {
    return this.entries.get(key)?.value as T | undefined;
  }
  purge(tags: string[]): number {
    let removed = 0;
    for (const [key, entry] of this.entries) {
      if (tags.some((t) => entry.tags.has(t))) {
        this.entries.delete(key);
        removed++;
      }
    }
    return removed;
  }
}

let title = 'Ten minutes of mobility';
const site = mockSite({
  operations: {
    Article: () => ({ data: { node: { name: title } }, cacheTags: ['ez-all', 'c312', 'ct16', 's1', 'l868', 'pl556', 'p2', 'p556', 'p868'] }),
    Other: () => ({ data: { node: { name: 'About us' } }, cacheTags: ['ez-all', 'c58', 'l60', 'pl2'] }),
  },
});
const client = createClient({ url: 'https://cms.example.com', fetch: site.fetch });
const cache = new TagCache();

async function cached<T>(key: string, run: () => Promise<ClientResult<T>>): Promise<T> {
  const hit = cache.get<T>(key);
  if (hit !== undefined) return hit;
  const result = await run();
  cache.set(key, result.data, result.cacheTags);
  return result.data;
}

const Article = gql<{ node: { name: string } }>`query Article { node(id: 868) { name } }`;
const Other = gql<{ node: { name: string } }>`query Other { node(id: 60) { name } }`;
await cached('article', () => client.execute(Article));
await cached('about', () => client.execute(Other));
assert.equal(site.requests.length, 2);
await cached('article', () => client.execute(Article));
assert.equal(site.requests.length, 2, 'served from the cache');

// An editor publishes the article; Exponential sends a webhook.
title = 'Twelve minutes of mobility';
const receive = createWebhookReceiver({ secret: 's3cret', invalidate: (tags) => void cache.purge(tags) });
const body = JSON.stringify({ data: { contentEvent: { id: 'e9', event: 'update', time: '2026-10-30T10:00:00Z', objectId: 312, nodeIds: [868], parentNodeIds: [556] } }, extensions: { schema: 'exp-graphql-webhook/1', webhook: 'front', delivery: 'd9', attempt: 1 } });
const ts = String(Math.floor(Date.now() / 1000));
const outcome = await receive(new Request('https://front.example.com/api/revalidate', { method: 'POST', body, headers: { 'X-Exponential-Timestamp': ts, 'X-Exponential-Signature': await signWebhook('s3cret', ts, body), 'X-Exponential-Delivery': 'd9' } }));
assert.equal(outcome.status, 204);

// Only the article was purged; the other page is still cached.
const fresh = await cached('article', () => client.execute(Article));
await cached('about', () => client.execute(Other));
show(fresh.node.name, 'requests:', site.requests.length);
assert.equal(fresh.node.name, 'Twelve minutes of mobility');
assert.equal(site.requests.length, 3);
